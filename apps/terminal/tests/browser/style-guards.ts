import type { Locator } from "@playwright/test";

export interface StyleRuleFinding {
	selector: string;
	property: string;
	conditions: string[];
}

export interface StyleRuleAllowance {
	selector: string;
	property: string;
	/** The enclosing conditional rules, as the guard labels them; an allowance never covers another condition. */
	conditions?: string[];
	reason: string;
}

const BORDER_LONGHANDS = [
	...["top", "right", "bottom", "left"].flatMap((side) => ["color", "style", "width"].map((part) => `border-${side}-${part}`)),
	...["outset", "repeat", "slice", "source", "width"].map((part) => `border-image-${part}`),
];

/** One allowance per border longhand, for a rule that sets the `border` shorthand. */
export function borderAllowances(selector: string, reason: string): StyleRuleAllowance[] {
	return BORDER_LONGHANDS.map((property) => ({ selector, property, reason }));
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
 * element's own class when the selector item has no top-level combinator and names a class the element carries;
 * inside a condition such a class must itself carry a variant (`max-[1000px]:…`), so a hand-written override of
 * an existing utility under a media query is still reported. A selector the browser refuses to match is
 * reported as unreadable instead of being skipped.
 */
export function styleRuleOffenders(
	target: Locator,
	options: { properties: string[]; pseudo?: string; allowed: StyleRuleAllowance[] },
): Promise<StyleRuleFinding[]> {
	return target.evaluate(
		(element, { properties, pseudo, allowed }) => {
			const findings: { selector: string; property: string; conditions: string[] }[] = [];
			const normalize = (selector: string) => selector.replace(/\s+/g, " ").trim();
			const key = (selector: string, property: string, conditions: string[]) =>
				`${normalize(selector)}|${property}|${conditions.join("|")}`;
			const allowedKeys = new Set(allowed.map((entry) => key(entry.selector, entry.property, entry.conditions ?? [])));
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
			const visit = (rules: CSSRuleList, parent: string | undefined, conditions: string[]) => {
				for (const rule of Array.from(rules)) {
					if (rule instanceof CSSStyleRule) {
						const selector = parent ? resolveNested(rule.selectorText, parent) : rule.selectorText;
						inspect(selector, rule.style, conditions);
						if (rule.cssRules.length > 0) visit(rule.cssRules, selector, conditions);
					} else if (rule instanceof CSSImportRule) {
						if (rule.styleSheet) visit(rule.styleSheet.cssRules, parent, conditions);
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
						visit(grouping.cssRules, parent, label ? [...conditions, label] : conditions);
					}
				}
			};
			const inspect = (selector: string, style: CSSStyleDeclaration, conditions: string[]) => {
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
						for (const property of touched) findings.push({ selector: `unreadable: ${item}`, property, conditions });
						continue;
					}
					if (!matches) continue;
					const classes = classesOf(item).filter((name) => element.classList.contains(name));
					const ownClass =
						!hasTopLevelCombinator(item) &&
						classes.length > 0 &&
						(conditions.length === 0 || classes.some((name) => name.includes(":")));
					if (ownClass) continue;
					for (const property of touched) {
						if (allowedKeys.has(key(item, property, conditions))) continue;
						findings.push({ selector: normalize(item), property, conditions });
					}
				}
			};
			for (const sheet of Array.from(document.styleSheets)) {
				let rules: CSSRuleList;
				try {
					rules = sheet.cssRules;
				} catch {
					findings.push({ selector: `unreadable stylesheet ${sheet.href ?? "(inline)"}`, property: "*", conditions: [] });
					continue;
				}
				visit(rules, undefined, []);
			}
			return findings;
		},
		{ properties: options.properties, pseudo: options.pseudo, allowed: options.allowed },
	);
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
				].map((key) => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`));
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
export const SCROLL_ALLOWED: StyleRuleAllowance[] = ["scrollbar-width", "scrollbar-color"].map((property) => ({
	selector: "*",
	property,
	reason: "globals.css @layer base gives every element a thin scrollbar; the strip's own [scrollbar-width:none] utility overrides it",
}));
