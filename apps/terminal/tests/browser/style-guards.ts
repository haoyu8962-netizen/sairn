import type { Locator } from "@playwright/test";

export interface StyleRuleFinding {
	selector: string;
	property: string;
	conditions: string[];
	/** Where the rule lives: `document` or `adopted`, then its cascade layer path (empty when unlayered). */
	source: string;
	/** The declared value, with ` !important` when it has that priority. */
	value: string;
}

export interface StyleRuleAllowance {
	selector: string;
	property: string;
	/** The enclosing conditional rules, as the guard labels them; an allowance never covers another condition. */
	conditions?: string[];
	/** The rule's source as the guard labels it (`document` plus its layer path); never covers another source. */
	source: string;
	/**
	 * The exact declared value; an allowance never covers another value. A longhand set through a shorthand that
	 * holds `var()` has no value of its own, so it reads as `<shorthand>: <shorthand value>`.
	 */
	value: string;
	reason: string;
}

const BORDER_LONGHANDS = [
	...["top", "right", "bottom", "left"].flatMap((side) => ["color", "style", "width"].map((part) => `border-${side}-${part}`)),
	...["outset", "repeat", "slice", "source", "width"].map((part) => `border-image-${part}`),
];

/** One allowance per border longhand, each with the value the rule declares for it. */
export function borderAllowances(
	selector: string,
	source: string,
	valueFor: (property: string) => string,
	reason: string,
): StyleRuleAllowance[] {
	return BORDER_LONGHANDS.map((property) => ({ selector, property, source, value: valueFor(property), reason }));
}

/**
 * Lists every style rule in the page's stylesheets that can set one of `properties` on the element (or on its
 * `pseudo` element), whatever its `@media`, `@supports`, `@container` or other condition, except rules written
 * for one of the element's own classes and the registered `allowed` rules.
 *
 * Every grouping rule is entered unconditionally, so a rule limited to some viewport, container or feature
 * range is found without sampling that range. A selector is matched against the real element after removing
 * pseudo-elements and the state pseudo-classes `:hover`, `:active`, `:focus`, `:focus-visible`,
 * `:focus-within` and `:visited` (so a rule for the hovered or pressed state is found while the pointer is
 * elsewhere); nested rules are resolved against their parent selector. A rule counts as written for the
 * element's own class when it sits in the `utilities` layer of a document sheet, the selector item has no
 * top-level combinator and it names a class the element carries (a vendor, base or components rule on one of the
 * element's classes is reported like any other);
 * inside a condition such a class must itself carry a variant (`max-[1000px]:…`), so a hand-written override of
 * an existing utility under a media query is still reported. A selector the browser refuses to match is
 * reported as unreadable instead of being skipped. Declarations that follow a nested rule
 * (`CSSNestedDeclarations`) belong to their parent selector, and `document.adoptedStyleSheets` are walked too.
 * An allowance covers one selector, property, condition list, source (document or adopted sheet, and the
 * cascade layer path) and exact value.
 */
export function styleRuleOffenders(
	target: Locator,
	options: { properties: string[]; pseudo?: string; allowed: StyleRuleAllowance[] },
): Promise<StyleRuleFinding[]> {
	return target.evaluate(
		(element, { properties, pseudo, allowed }) => {
			const findings: {
				selector: string;
				property: string;
				conditions: string[];
				source: string;
				value: string;
			}[] = [];
			const normalize = (selector: string) => selector.replace(/\s+/g, " ").trim();
			const key = (selector: string, property: string, conditions: string[], source: string, value: string) =>
				[normalize(selector), property, conditions.join("|"), source, value].join("\u0000");
			const allowedKeys = new Set(
				allowed.map((entry) => key(entry.selector, entry.property, entry.conditions ?? [], entry.source, entry.value)),
			);
			const protects = (property: string) =>
				properties.some((pattern) =>
					pattern.endsWith("*") ? property.startsWith(pattern.slice(0, -1)) : property === pattern,
				);
			const splitTopLevel = (text: string) => {
				const parts: string[] = [];
				let depth = 0;
				let start = 0;
				for (let index = 0; index < text.length; index += 1) {
					const character = text[index];
					if (character === "\\") index += 1;
					else if (character === "(" || character === "[") depth += 1;
					else if (character === ")" || character === "]") depth -= 1;
					else if (character === "," && depth === 0) {
						parts.push(text.slice(start, index).trim());
						start = index + 1;
					}
				}
				parts.push(text.slice(start).trim());
				return parts;
			};
			const hasTopLevelCombinator = (item: string) => {
				let depth = 0;
				for (let index = 0; index < item.length; index += 1) {
					const character = item[index];
					if (character === "\\") index += 1;
					else if (character === "(" || character === "[") depth += 1;
					else if (character === ")" || character === "]") depth -= 1;
					else if (depth === 0 && /[\s>+~]/.test(character)) return true;
				}
				return false;
			};
			const classesOf = (item: string) =>
				[...item.matchAll(/\.((?:\\.|[\w-])+)/g)].map((match) => match[1].replace(/\\(.)/g, "$1"));
			const resolveNested = (selector: string, parent: string) =>
				splitTopLevel(selector)
					.map((item) => (item.includes("&") ? item.replaceAll("&", `:is(${parent})`) : `:is(${parent}) ${item}`))
					.join(", ");
			const visit = (rules: CSSRuleList, parent: string | undefined, conditions: string[], source: string) => {
				for (const rule of Array.from(rules)) {
					if (rule instanceof CSSStyleRule) {
						const selector = parent ? resolveNested(rule.selectorText, parent) : rule.selectorText;
						inspect(selector, rule.style, conditions, source);
						if (rule.cssRules.length > 0) visit(rule.cssRules, selector, conditions, source);
					} else if (rule.constructor.name === "CSSNestedDeclarations") {
						if (parent) inspect(parent, (rule as CSSStyleRule).style, conditions, source);
						else findings.push({ selector: "unreadable: nested declarations without a parent", property: "*", conditions, source, value: "" });
					} else if (rule instanceof CSSImportRule) {
						const layer = rule.layerName === null ? source : `${source}/${rule.layerName}`;
						if (rule.styleSheet) visit(rule.styleSheet.cssRules, parent, conditions, layer);
					} else if (rule instanceof CSSLayerBlockRule) {
						visit(rule.cssRules, parent, conditions, `${source}/${rule.name}`);
					} else if ("cssRules" in rule) {
						const grouping = rule as CSSGroupingRule;
						const conditional =
							rule instanceof CSSMediaRule ||
							rule instanceof CSSSupportsRule ||
							rule instanceof CSSContainerRule ||
							rule.constructor.name === "CSSScopeRule" ||
							rule.constructor.name === "CSSStartingStyleRule";
						const label = conditional
							? `${rule.constructor.name} ${"conditionText" in rule ? String(rule.conditionText) : ""}`.trim()
							: undefined;
						visit(grouping.cssRules, parent, label ? [...conditions, label] : conditions, source);
					}
				}
			};
			const inspect = (selector: string, style: CSSStyleDeclaration, conditions: string[], source: string) => {
				const valueOf = (property: string) => {
					const priority = style.getPropertyPriority(property) ? " !important" : "";
					const own = style.getPropertyValue(property);
					if (own) return `${own}${priority}`;
					const parts = property.split("-");
					const shorthands = [`${parts[0]}-${parts.at(-1)}`];
					for (let length = parts.length - 1; length > 0; length -= 1) shorthands.push(parts.slice(0, length).join("-"));
					for (const shorthand of shorthands) {
						const value = style.getPropertyValue(shorthand);
						if (value) return `${shorthand}: ${value}${priority}`;
					}
					return `(unresolved)${priority}`;
				};
				const touched = Array.from(style).filter(protects);
				if (touched.length === 0) return;
				for (const item of splitTopLevel(selector)) {
					const pseudoElements: string[] = item.match(/::[\w-]+/g) ?? [];
					if (pseudo ? !pseudoElements.includes(pseudo) : pseudoElements.length > 0) continue;
					const stripped =
						item
							.replace(/::[\w-]+(\([^)]*\))?/g, "")
							.replace(/:(hover|active|focus-visible|focus-within|focus|visited)(?![\w-])/g, "")
							.trim() || "*";
					let matches = false;
					try {
						matches = element.matches(stripped);
					} catch {
						for (const property of touched) {
							findings.push({ selector: `unreadable: ${item}`, property, conditions, source, value: valueOf(property) });
						}
						continue;
					}
					if (!matches) continue;
					const classes = classesOf(item).filter((name) => element.classList.contains(name));
					const ownClass =
						source === "document/utilities" &&
						!hasTopLevelCombinator(item) &&
						classes.length > 0 &&
						(conditions.length === 0 || classes.some((name) => name.includes(":")));
					if (ownClass) continue;
					for (const property of touched) {
						const value = valueOf(property);
						if (allowedKeys.has(key(item, property, conditions, source, value))) continue;
						findings.push({ selector: normalize(item), property, conditions, source, value });
					}
				}
			};
			const sheets: [CSSStyleSheet, string][] = [
				...Array.from(document.styleSheets).map((sheet): [CSSStyleSheet, string] => [sheet, "document"]),
				...document.adoptedStyleSheets.map((sheet): [CSSStyleSheet, string] => [sheet, "adopted"]),
			];
			for (const [sheet, origin] of sheets) {
				let rules: CSSRuleList;
				try {
					rules = sheet.cssRules;
				} catch {
					findings.push({
						selector: `unreadable stylesheet ${sheet.href ?? "(inline)"}`,
						property: "*",
						conditions: [],
						source: origin,
						value: "",
					});
					continue;
				}
				visit(rules, undefined, [], origin);
			}
			return findings;
		},
		{ properties: options.properties, pseudo: options.pseudo, allowed: options.allowed },
	);
}

/** One line per finding, with everything an allowance has to match. */
export function describeFinding(finding: StyleRuleFinding) {
	const conditions = finding.conditions.length > 0 ? ` under ${finding.conditions.join(" > ")}` : "";
	return `${finding.selector} sets ${finding.property}: ${finding.value} (${finding.source})${conditions}`;
}

export interface AnimationFinding {
	element: string;
	kind: string;
	properties: string[];
	playState: string;
}

/**
 * Lists every animation or transition on the element and on each ancestor that touches one of `properties`
 * (a running, pending or paused one, CSS animations included, not only transitions). When there is none, it
 * waits up to `timeout` milliseconds for every other animation there to finish before the caller reads. A
 * finding means something is still changing, or will change, the painted result after the state was entered.
 */
export function pendingPaintAnimations(target: Locator, properties: string[], timeout = 3000): Promise<AnimationFinding[]> {
	return target.evaluate(
		async (element, { properties, timeout }) => {
			const chain: Element[] = [];
			for (let node: Element | null = element; node; node = node.parentElement) chain.push(node);
			const animations = chain.flatMap((node) => node.getAnimations({ subtree: false }).map((animation) => ({ node, animation })));
			const touched = (animation: Animation) => {
				if (animation instanceof CSSTransition) return [animation.transitionProperty];
				const effect = animation.effect as KeyframeEffect | null;
				if (!effect) return [];
				return [
					...new Set(
						effect
							.getKeyframes()
							.flatMap((frame) => Object.keys(frame))
							.filter((key) => !["offset", "easing", "composite", "computedOffset"].includes(key)),
					),
				]
					.map((key) => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`))
					.map((name) => (/^(webkit|moz|ms)-/.test(name) ? `-${name}` : name));
			};
			const relevant = animations.filter(({ animation }) => touched(animation).some((name) => properties.includes(name)));
			const findings = relevant.map(({ node, animation }) => ({
				element: node === element ? "self" : node.tagName.toLowerCase(),
				kind: animation.constructor.name,
				properties: touched(animation),
				playState: animation.playState,
			}));
			if (findings.length > 0) return findings;
			await Promise.race([
				Promise.allSettled(animations.map(({ animation }) => animation.finished)),
				new Promise((resolve) => setTimeout(resolve, timeout)),
			]);
			return findings;
		},
		{ properties, timeout },
	);
}

export const SCROLL_PROTECTED = ["scrollbar-width", "scrollbar-color"];
export const SCROLLBAR_PSEUDO_PROTECTED = ["display", "height", "width"];
// Rules other than the strip's own classes that may set its scrollbar or its ::-webkit-scrollbar.
export const SCROLL_ALLOWED: StyleRuleAllowance[] = [
	["scrollbar-width", "thin"],
	["scrollbar-color", "var(--stroke-strong) transparent"],
].map(([property, value]) => ({
	selector: "*",
	property,
	source: "document/base",
	value,
	reason: "globals.css @layer base gives every element a thin scrollbar; the strip's own [scrollbar-width:none] utility overrides it",
}));

export const CTA_PROTECTED = ["opacity", "color", "-webkit-text-fill-color", "background-color", "animation*"];
export const PAINT_PROPERTIES = ["opacity", "color", "-webkit-text-fill-color", "background-color"];
// Rules other than the button's own utilities that may set a protected property on a disabled trading CTA.
export const CTA_ALLOWED: StyleRuleAllowance[] = [
	...[
		["color", "inherit"],
		["background-color", "transparent"],
		["opacity", "1"],
	].map(([property, value]) => ({
		selector: "button",
		property,
		source: "document/base",
		value,
		reason: "the Tailwind reset in @layer base gives buttons an inherited colour, a transparent fill and full opacity",
	})),
	...[
		["animation-duration", "0.01ms !important"],
		["animation-iteration-count", "1 !important"],
	].map(([property, value]) => ({
		selector: "*",
		property,
		conditions: ["CSSMediaRule (prefers-reduced-motion: reduce)"],
		source: "document/base",
		value,
		reason: "styles.css shortens every animation to one 0.01ms run when the user asks for reduced motion",
	})),
];
