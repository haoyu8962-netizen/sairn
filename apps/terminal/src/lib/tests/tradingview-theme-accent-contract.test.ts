import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const PUBLIC_ROOT = resolve(__dirname, "../../../public");
const STYLESHEETS = ["tradingview-theme-dark.css", "tradingview-theme-light.css"] as const;
type Theme = "dark" | "light";

const ACTION: Record<
	Theme,
	{
		rest: string;
		hover: string;
		pressed: string;
		on: string;
		tint: string;
		tintHover: string;
		switchPressed: string;
		muted: string;
		libraryButtonText: string;
	}
> = {
	dark: {
		rest: "#edeef2",
		hover: "#ffffff",
		pressed: "#d5d7de",
		on: "#08090d",
		tint: "rgba(237, 238, 242, 0.15)",
		tintHover: "rgba(237, 238, 242, 0.25)",
		switchPressed: "#696e73",
		muted: "#ffffffc7",
		libraryButtonText: "#ffffff",
	},
	light: {
		rest: "#15171e",
		hover: "#32363d",
		pressed: "#08090d",
		on: "#ffffff",
		tint: "rgba(21, 23, 30, 0.15)",
		tintHover: "rgba(21, 23, 30, 0.25)",
		switchPressed: "#32363d",
		muted: "#000933",
		libraryButtonText: "#000626",
	},
};

const ACCENT_BUTTONS = [
	".tv-button--primary",
	".tv-button--primary_ghost",
	".tv-button-ghost",
	".tv-button--state.tv-button--primary",
	".tv-button--state.tv-button-ghost-hover",
];

const LIBRARY_BUNDLES = resolve(PUBLIC_ROOT, "charting_library/bundles");
const LIBRARY_BLUES = new Set(["#2962ff", "#1e53e5", "#1848cc", "#142e61", "#bbd9fb", "#90bff9", "#143a87"]);
const LEFT_TO_THE_LIBRARY: Record<string, string> = {
	"--themed-color-after-market-close": "extended-hours session colour, data rather than interface accent",
	"--themed-color-post-market": "extended-hours session colour, data rather than interface accent",
	"--themed-color-replay-mode": "bar replay is not enabled in this terminal",
	"--themed-color-replay-mode-hover": "bar replay is not enabled in this terminal",
	"--themed-color-tooltip-wizard-bg": "onboarding tooltip whose text colour the library sets without a variable",
};

const TEXT_ACCENT_ROLES = [
	"--tv-accent",
	"--tv-color-toolbar-button-text-active",
	"--tv-color-toolbar-button-text-active-hover",
	"--tv-color-item-active-text",
	"--tv-color-popup-element-text-active",
	"--themed-color-selected-border",
	"--themed-color-link",
	"--themed-color-link-primary-default",
	"--themed-color-link-primary-hover",
	"--themed-color-link-primary-active",
	"--themed-color-icon-selected",
	"--themed-color-icon-selected-hover",
	"--themed-color-favorite-checked",
	"--themed-color-btn-brand-secondary-default-border",
	"--themed-color-btn-brand-secondary-default-content",
	"--themed-color-button-content-primary-accent-light-default",
	"--themed-color-chart-active-outline",
	"--themed-color-checkbox-focused",
	"--themed-color-control-highlight-intent-primary",
	"--themed-color-control-intent-primary",
	"--themed-color-drop-target-border",
	"--themed-color-range-slider-middle-bg",
	"--themed-color-text-btn-activated-content",
	"--themed-color-text-btn-content-active-brand",
	"--themed-color-text-btn-content-brand",
	"--themed-color-text-btn-content-checked-brand",
	"--themed-color-text-btn-content-hover-brand",
	"--themed-color-toolbar-button-text-active",
	"--themed-color-toolbar-button-text-active-hover",
	"--themed-color-highlighted-text",
	"--themed-color-unitconversion-highlighted-text",
	"--themed-color-unitconversion-active",
	"--themed-color-popup-element-toolbox-text-active-hover",
] as const;

const FILL_ROLES = {
	"--themed-color-brand": "rest",
	"--themed-color-brand-hover": "hover",
	"--themed-color-brand-active": "pressed",
	"--themed-color-checkbox-checked": "rest",
	"--themed-color-checkbox-checked-hover": "hover",
	"--themed-color-checkbox-active": "pressed",
	"--themed-color-radio-checked": "rest",
	"--themed-color-radio-checked-hover": "hover",
	"--themed-color-active-switch-bg": "rest",
	"--themed-color-container-fill-primary-accent-bold": "switchPressed",
	"--tv-spinner-color": "muted",
	"--themed-color-selected-hovered-button-background": "tintHover",
	"--themed-color-icon-background-selected-hover": "tintHover",
	"--themed-color-list-item-bg-selected-hover": "tintHover",
	"--themed-color-drawer-item-active-bg": "pressed",
	"--themed-color-btn-brand-primary-default-bg": "rest",
	"--themed-color-btn-brand-primary-default-border": "rest",
	"--themed-color-btn-brand-primary-hover-bg": "hover",
	"--themed-color-btn-brand-primary-hover-border": "hover",
	"--themed-color-btn-brand-primary-active-bg": "pressed",
	"--themed-color-btn-brand-primary-active-border": "pressed",
	"--themed-color-btn-brand-secondary-hover-bg": "hover",
	"--themed-color-btn-brand-secondary-hover-border": "hover",
	"--themed-color-btn-brand-secondary-active-bg": "pressed",
	"--themed-color-btn-brand-secondary-active-border": "pressed",
	"--themed-color-button-fill-border-primary-accent-light-default": "tint",
	"--themed-color-child-of-selected-hovered-button-background": "tint",
	"--themed-color-item-row-selected": "tint",
	"--themed-color-popup-element-background-active": "tint",
	"--themed-color-popup-element-toolbox-background-active-hover": "tint",
	"--themed-color-text-btn-activated-bg": "tint",
	"--themed-color-text-btn-bg-active-brand": "tint",
	"--themed-color-text-btn-bg-checked-brand": "tint",
	"--themed-color-text-btn-bg-hover-brand": "tint",
	"--themed-color-toolbar-toggle-button-background-active": "tint",
	"--themed-color-toolbar-toggle-button-background-active-hover": "tint",
	"--themed-color-unitconversion-selected-bg": "tint",
} as const;

const ON_FILL_ROLES = [
	"--themed-color-checkbox-icon",
	"--themed-color-radio-checked-bg",
	"--themed-color-unitconversion-active-text",
	"--themed-color-drawer-item-active-text",
	"--themed-color-calendar-accent-color",
	"--themed-color-item-active-text",
	"--themed-color-active-bar",
	"--themed-color-btn-brand-primary-default-content",
	"--themed-color-btn-brand-primary-hover-content",
	"--themed-color-btn-brand-primary-active-content",
	"--themed-color-btn-brand-secondary-hover-content",
	"--themed-color-btn-brand-secondary-active-content",
] as const;

const PINNED_ROLES = [...TEXT_ACCENT_ROLES, ...Object.keys(FILL_ROLES), ...ON_FILL_ROLES];

const MARKED_BY_ACTIVE_TEXT_COLOUR: Record<string, string> = {
	".button.isInteractive.isActive": "header radios, filled by the theme; the drawing lock button changes its icon",
	".button.isDisabled.isActive":
		"disabled header button, left unfilled because the library places a fill only on interactive ones",
	".value.selected": "label inside a header interval radio, filled by the theme",
	".button.isTransparent.isActive .icon": "active drawing tool, filled by the theme",
	".tv-favorited-drawings-toolbar__widget.i-active": "starred drawing tool, filled by the theme",
	".item": "bottom date-range toolbar, disabled in this terminal (timeframes_toolbar)",
	".slider .inner": "bottom date-range toolbar, disabled in this terminal (timeframes_toolbar)",
	".saveString": "layout save button, disabled in this terminal (header_saveload)",
};

function readThemeBlocks(source: string) {
	const blocks = new Map<Theme, Map<string, string[]>>();
	for (const match of source.matchAll(/^(?::root,\n)?html\.theme-(dark|light) \{\n([\s\S]*?)^\}/gm)) {
		const declarations = new Map<string, string[]>();
		for (const declaration of match[2].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
			declarations.set(declaration[1], [...(declarations.get(declaration[1]) ?? []), declaration[2].trim()]);
		}
		blocks.set(match[1] as Theme, declarations);
	}
	return blocks;
}

function luminance(hex: string) {
	const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
	const [r, g, b] = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string) {
	const a = luminance(foreground);
	const b = luminance(background);
	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function paintOver(rgba: string, surface: string) {
	const [red, green, blue, alpha] = (rgba.match(/[\d.]+/g) ?? []).map(Number);
	const channels = [red, green, blue].map((channel, index) => {
		const base = Number.parseInt(surface.slice(1 + index * 2, 3 + index * 2), 16);
		return Math.round(channel * alpha + base * (1 - alpha));
	});
	return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

describe.each(STYLESHEETS)("TradingView theme accent in %s", (file) => {
	const source = readFileSync(resolve(PUBLIC_ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
	const blocks = readThemeBlocks(source);

	it("declares both theme blocks", () => {
		expect([...blocks.keys()].sort()).toEqual(["dark", "light"]);
	});

	it("keeps no trace of the library's blue-violet accent or the interim grey", () => {
		expect(source).not.toMatch(/#b2bcf1|#4c64d9|#797f83|178,\s*188,\s*241|76,\s*100,\s*217/i);
	});

	it("declares every pinned role exactly once per theme block and nowhere else", () => {
		for (const role of PINNED_ROLES) {
			const everywhere = source.match(new RegExp(`${role}\\s*:`, "g"))?.length ?? 0;
			expect(everywhere, role).toBe(2);
			for (const theme of ["dark", "light"] as const)
				expect(blocks.get(theme)?.get(role), `${theme} ${role}`).toHaveLength(1);
		}
	});

	for (const theme of ["dark", "light"] as const) {
		const value = (role: string) => blocks.get(theme)?.get(role)?.[0] ?? "";
		const action = ACTION[theme];

		it(`uses the ${theme} --action value for every text accent role`, () => {
			for (const role of TEXT_ACCENT_ROLES) expect(value(role), role).toBe(action.rest);
		});

		it(`fills accent surfaces with the ${theme} --action states and draws --on-action on them`, () => {
			for (const [role, state] of Object.entries(FILL_ROLES)) expect(value(role), role).toBe(action[state]);
			for (const role of ON_FILL_ROLES) expect(value(role), role).toBe(action.on);
		});

		it(`sets a selected toolbar control apart from a hovered one in the ${theme} theme`, () => {
			const surface = theme === "dark" ? value("--tv-app-bg") : value("--tv-bg");
			const [hover, selected, selectedHover] = [
				"--tv-color-toolbar-button-background-hover",
				"--tv-color-toolbar-toggle-button-background-active",
				"--tv-color-toolbar-toggle-button-background-active-hover",
			].map((role) => paintOver(value(role), surface));
			expect(contrast(selected, surface)).toBeGreaterThanOrEqual(1.3);
			expect(contrast(selected, surface)).toBeGreaterThan(contrast(hover, surface) * 1.15);
			expect(contrast(selectedHover, surface)).toBeGreaterThan(contrast(selected, surface));
			for (const fill of [selected, selectedHover])
				expect(contrast(action.rest, fill), fill).toBeGreaterThanOrEqual(4.5);
		});

		it(`keeps the library's red and green button text and gives accent buttons --on-action in the ${theme} theme`, () => {
			expect(blocks.get(theme)?.get("--themed-color-button-text-color")).toEqual([action.libraryButtonText]);
			const scoped = [...source.matchAll(/([^{}]+)\{\s*--themed-color-button-text-color:\s*([^;}]+);?\s*\}/g)]
				.filter((match) => match[1].includes(`html.theme-${theme} `))
				.map((match) => ({ selectors: match[1].split(",").map((part) => part.trim()), value: match[2].trim() }));
			expect(scoped).toHaveLength(1);
			expect(scoped[0].value).toBe(action.on);
			expect(scoped[0].selectors).toEqual(ACCENT_BUTTONS.map((button) => `html.theme-${theme} ${button}`));
			expect(source.match(/--themed-color-button-text-color\s*:/g)).toHaveLength(4);
		});

		it(`keeps every foreground on an accent fill and the accent as text at 4.5:1 or more in the ${theme} theme`, () => {
			expect(contrast("#ffffff", action.switchPressed), "switch thumb on pressed track").toBeGreaterThanOrEqual(4.5);
			for (const fill of [action.rest, action.hover, action.pressed]) {
				expect(contrast(action.on, fill), `${action.on} on ${fill}`).toBeGreaterThanOrEqual(4.5);
			}
			for (const surface of [value("--tv-raised-bg"), value(theme === "dark" ? "--tv-app-bg" : "--tv-bg")]) {
				expect(surface, "surface").toMatch(/^#[0-9a-f]{6}$/);
				expect(contrast(action.rest, surface), `${action.rest} on ${surface}`).toBeGreaterThanOrEqual(4.5);
			}
		});
	}
});

describe.skipIf(!existsSync(LIBRARY_BUNDLES))("TradingView library accent coverage", () => {
	it("sets in all four theme blocks, or explicitly leaves, every library variable that falls back to the library's blue", () => {
		const themeBlocks = STYLESHEETS.flatMap((file) => [
			...readThemeBlocks(readFileSync(resolve(PUBLIC_ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")).values(),
		]);
		expect(themeBlocks).toHaveLength(4);
		const bundles = readdirSync(LIBRARY_BUNDLES).filter((name) => name.endsWith(".css"));
		expect(bundles.length).toBeGreaterThan(0);
		const normalize = (hex: string) => {
			const value = hex.toLowerCase();
			return value.length === 4 ? `#${[...value.slice(1)].map((digit) => digit + digit).join("")}` : value.slice(0, 7);
		};
		const unreviewed = new Set<string>();
		for (const file of bundles) {
			const css = readFileSync(resolve(LIBRARY_BUNDLES, file), "utf8");
			for (const match of css.matchAll(/var\(\s*(--[a-z0-9-]+)\s*,\s*(#[0-9a-f]{3,8})\s*\)/gi)) {
				if (!LIBRARY_BLUES.has(normalize(match[2]))) continue;
				if (Object.hasOwn(LEFT_TO_THE_LIBRARY, match[1])) continue;
				if (themeBlocks.every((block) => block.has(match[1]))) continue;
				unreviewed.add(match[1]);
			}
		}
		expect([...unreviewed].sort()).toEqual([]);
	});

	it("knows every control the library marks with the active toolbar text colour, which is neutral here", () => {
		const controls = new Set<string>();
		for (const file of readdirSync(LIBRARY_BUNDLES).filter((name) => name.endsWith(".css"))) {
			const css = readFileSync(resolve(LIBRARY_BUNDLES, file), "utf8");
			for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
				if (!/var\(\s*--(?:tv|themed)-color-toolbar-button-text-active\s*[,)]/.test(body)) continue;
				for (const selector of selectors.split(",")) {
					controls.add(
						selector
							.trim()
							.replace(/^html\.theme-\w+ /, "")
							.replace(/-[\w-]{8}(?=[.\s]|$)/g, ""),
					);
				}
			}
		}
		expect([...controls].sort()).toEqual(Object.keys(MARKED_BY_ACTIVE_TEXT_COLOUR).sort());
	});
});
