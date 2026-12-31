// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	buildChartOverrides,
	chartPaneSeparatorAlpha,
	getChartColors,
	getLoadingScreenColors,
} from "@/lib/chart/theme-colors";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const TRADINGVIEW_THEME_SHEETS = ["tradingview-theme-dark.css", "tradingview-theme-light.css"].map((name) =>
	parseThemeSheet(readFileSync(resolve(TEST_DIR, "../../../public", name), "utf8")),
);

const DARK_ONLY_VARIABLES = ["--tv-app-bg", "--tv-dialog-bg"];

const CANVAS_COLOURED_VARIABLES = [
	"--tv-dialog-bg",
	"--tv-color-popup-background",
	"--themed-color-dialog-background",
	"--themed-color-properties-dialog-tab-bg",
	"--themed-color-popup-background",
	"--themed-color-primary-popup",
	"--themed-color-bg-primary",
	"--themed-color-common-tooltip-bg",
	"--themed-color-tooltip-background",
	"--themed-color-input-bg",
	"--themed-color-input-disabled-bg",
	"--themed-color-input-readonly-bg",
	"--themed-color-rename-input-background",
];

const RAISED_VARIABLES = [
	"--themed-color-tree-bg",
	"--themed-color-content-item-bg",
	"--themed-color-indicators-hint-background",
	"--themed-color-button-bg",
	"--themed-color-scroll-bg",
	"--themed-color-container-fill-primary-neutral",
	"--themed-color-container-fill-primary-neutral-light",
	"--themed-color-container-fill-primary-neutral-extra-light",
	"--themed-color-container-fill-secondary-neutral",
	"--themed-color-container-fill-secondary-neutral-normal",
];

const FLOATING_SURFACE_SELECTOR_PARTS = ["data-dialog-name", "menuWrap-", "common-tooltip"];

const SELECTED_CONTROLS = [
	{ control: '.layout__area--top [role="radio"][aria-checked="true"]', fill: "::before" },
	{ control: ".tv-favorited-drawings-toolbar__widget.i-active", fill: "::before" },
	{ control: '.layout__area--left [class*="isTransparent-"][class*="isActive-"]', fill: ' [class*="bg-"]' },
];
const SELECTED_FILL = "--tv-color-toolbar-toggle-button-background-active";

const SEARCH_INPUT_SELECTORS = [
	'[class*="search"] input',
	'[class*="Search"] input',
	'input[class*="search"]',
	'input[class*="Search"]',
];

const cssVariables = {
	"--bg-base": "#0f1a1f",
	"--bg-raised": "#1d1e26",
	"--chart-accent": "#b2bcf1",
	"--market-down": "#ed7088",
	"--market-up": "#0a9981",
	"--stroke-weak": "#ffffff1f",
	"--text-strong": "#ffffff",
	"--text-weak": "#ffffffc7",
} as const;

describe("chart theme colors", () => {
	beforeEach(() => {
		for (const [name, value] of Object.entries(cssVariables)) {
			document.documentElement.style.setProperty(name, value);
		}

		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => createCanvasContext());
	});

	afterEach(() => {
		for (const name of Object.keys(cssVariables)) {
			document.documentElement.style.removeProperty(name);
		}
		vi.restoreAllMocks();
	});

	it("uses the base background independently from raised surfaces", () => {
		const colors = getChartColors();
		const overrides = buildChartOverrides();

		expect(colors.background).toBe("#0f1a1f");
		expect(colors.surface).toBe("#1d1e26");
		expect(colors.accent).toBe("#b2bcf1");
		expect(overrides["paneProperties.background"]).toBe("#0f1a1f");
		expect(overrides["scalesProperties.backgroundColor"]).toBe("#0f1a1f");
		expect(getLoadingScreenColors()).toEqual({
			backgroundColor: "#0f1a1f",
			foregroundColor: "#ffffff",
		});
	});

	it("keeps both theme blocks identical in the two TradingView stylesheets", () => {
		const [darkFirst, lightFirst] = TRADINGVIEW_THEME_SHEETS;

		expect(darkFirst.dark.size).toBeGreaterThan(100);
		expect([...darkFirst.dark]).toEqual([...lightFirst.dark]);
		expect([...darkFirst.light]).toEqual([...lightFirst.light]);
		expect(darkFirst.rules.slice(2)).toEqual(lightFirst.rules.slice(2));
	});

	it("gives the light theme its own value for every colour variable the dark theme sets", () => {
		for (const sheet of TRADINGVIEW_THEME_SHEETS) {
			const missing = [...sheet.dark.keys()].filter(
				(name) => !sheet.light.has(name) && !DARK_ONLY_VARIABLES.includes(name),
			);

			expect(missing).toEqual([]);
		}
	});

	it("resolves the dark chart chrome, dialogs, menus, tooltips and inputs to the canvas colour", () => {
		for (const sheet of TRADINGVIEW_THEME_SHEETS) {
			expect(resolveVariable(sheet.dark, "--tv-app-bg")).toBe("#0f1a1f");
			expect(resolveVariable(sheet.dark, "--tv-bg")).toBe("#0f1a1f");
			for (const name of CANVAS_COLOURED_VARIABLES) {
				expect(`${name}: ${resolveVariable(sheet.dark, name)}`).toBe(`${name}: #0f1a1f`);
				if (DARK_ONLY_VARIABLES.includes(name)) continue;
				expect(`${name}: ${resolveVariable(sheet.light, name)}`).not.toBe(`${name}: #0f1a1f`);
			}
			expect(resolveVariable(sheet.light, "--tv-bg")).toBe("#ffffff");
			expect(resolveVariable(sheet.dark, "--tv-muted-fg")).toBe("#ffffffc7");
		}
	});

	it("leaves the raised colour on the listed dark fills only", () => {
		for (const sheet of TRADINGVIEW_THEME_SHEETS) {
			const raised = [...sheet.dark.keys()]
				.filter((name) => name !== "--tv-raised-bg" && resolveVariable(sheet.dark, name) === "#1d1e26")
				.sort();

			expect(raised).toEqual([...RAISED_VARIABLES].sort());
		}
	});

	it("paints the chart page and toolbars with the canvas variable and nothing else", () => {
		for (const sheet of TRADINGVIEW_THEME_SHEETS) {
			for (const selector of [
				".layout__area--center",
				".layout__area--top",
				".layout__area--left",
				".chart-controls-bar",
			]) {
				const backgrounds = sheet.rules
					.filter((rule) => rule.selectors.includes(selector))
					.flatMap((rule) => rule.declarations)
					.filter(([property]) => property === "background" || property === "background-color");

				expect(backgrounds).toEqual([
					["background", "var(--tv-bg) !important"],
					["background-color", "var(--tv-bg) !important"],
				]);
			}
		}
	});

	it("outlines dark dialogs, menus and tooltips, each floating surface once", () => {
		for (const sheet of TRADINGVIEW_THEME_SHEETS) {
			expect(resolveVariable(sheet.dark, "--tv-border")).toBe("color-mix(in srgb, #ffffff1f 60%, transparent)");
			expect(resolveVariable(sheet.dark, "--themed-color-input-border")).toBe(
				"color-mix(in srgb, #ffffff99 40%, #ffffff1f)",
			);

			const borderRules = sheet.rules.filter(
				(rule) =>
					rule.declarations.some(([property]) => property.startsWith("border")) &&
					rule.selectors.some((selector) => FLOATING_SURFACE_SELECTOR_PARTS.some((part) => selector.includes(part))),
			);

			expect(borderRules).toEqual([
				{
					selectors: ["html.theme-dark div:has(> [data-dialog-name])"],
					declarations: [["border", "1px solid var(--tv-border) !important"]],
				},
				{
					selectors: [
						'html.theme-dark [class*="menuWrap-"]:not([class*="menuWrap-xBKhVqal"])',
						'html.theme-dark [class*="common-tooltip__body-"]',
					],
					declarations: [["border", "1px solid var(--tv-border) !important"]],
				},
				{
					selectors: ['html.theme-dark .theme-white [class*="common-tooltip__body-"]'],
					declarations: [["border", "0 !important"]],
				},
			]);
		}
	});

	it("fills the selected controls the library marks by text colour alone, at rest and under the pointer", () => {
		for (const sheet of TRADINGVIEW_THEME_SHEETS) {
			const rules = sheet.rules.filter((rule) =>
				rule.selectors.some((selector) => SELECTED_CONTROLS.some(({ control }) => selector.startsWith(control))),
			);
			expect(rules).toEqual([
				{
					selectors: SELECTED_CONTROLS.filter(({ fill }) => fill === "::before").map(
						({ control, fill }) => control + fill,
					),
					declarations: [["content", '""']],
				},
				{
					selectors: SELECTED_CONTROLS.map(({ control, fill }) => control + fill),
					declarations: [["background-color", `var(${SELECTED_FILL}) !important`]],
				},
				{
					selectors: SELECTED_CONTROLS.map(({ control, fill }) => `${control}:hover${fill}`),
					declarations: [["background-color", `var(${SELECTED_FILL}-hover) !important`]],
				},
			]);
		}
	});

	it("keeps the search input on the input variable", () => {
		for (const sheet of TRADINGVIEW_THEME_SHEETS) {
			const searchRule = sheet.rules.find((rule) => rule.selectors.join() === SEARCH_INPUT_SELECTORS.join());

			expect(searchRule?.declarations).toContainEqual([
				"background-color",
				"var(--themed-color-input-bg, var(--tv-bg)) !important",
			]);
		}
	});

	it("overrides the TradingView pane separator with the shared border treatment", () => {
		const overrides = buildChartOverrides();

		expect(overrides["paneProperties.separatorColor"]).toBe(`rgba(255, 255, 255, ${chartPaneSeparatorAlpha})`);
	});
});

function createCanvasContext(): CanvasRenderingContext2D {
	let fillStyle = "#000000";

	return {
		get fillStyle() {
			return fillStyle;
		},
		set fillStyle(value: string | CanvasGradient | CanvasPattern) {
			fillStyle = String(value);
		},
		fillRect: vi.fn(),
		getImageData: () => ({ data: parseHexColor(fillStyle) }),
	} as unknown as CanvasRenderingContext2D;
}

function parseHexColor(color: string): Uint8ClampedArray {
	const hex = color.slice(1, 7);
	return new Uint8ClampedArray([
		Number.parseInt(hex.slice(0, 2), 16),
		Number.parseInt(hex.slice(2, 4), 16),
		Number.parseInt(hex.slice(4, 6), 16),
		255,
	]);
}

interface ThemeRule {
	selectors: string[];
	declarations: [string, string][];
}

interface ThemeSheet {
	dark: Map<string, string>;
	light: Map<string, string>;
	rules: ThemeRule[];
}

function parseThemeSheet(source: string): ThemeSheet {
	const rules: ThemeRule[] = [];
	for (const match of source.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		rules.push({
			selectors: match[1].split(",").map((selector) => selector.trim().replace(/\s+/g, " ")),
			declarations: match[2]
				.split(";")
				.map((declaration) => declaration.trim())
				.filter(Boolean)
				.map((declaration) => {
					const separator = declaration.indexOf(":");
					return [declaration.slice(0, separator).trim(), declaration.slice(separator + 1).trim()];
				}),
		});
	}

	return { dark: themeVariables(rules, "html.theme-dark"), light: themeVariables(rules, "html.theme-light"), rules };
}

function themeVariables(rules: ThemeRule[], selector: string): Map<string, string> {
	const variables = new Map<string, string>();
	for (const rule of rules) {
		if (!rule.selectors.includes(selector)) continue;
		for (const [property, value] of rule.declarations) {
			if (!property.startsWith("--")) throw new Error(`${selector} sets ${property} beside its variables`);
			variables.delete(property);
			variables.set(property, value);
		}
	}
	return variables;
}

function resolveVariable(variables: Map<string, string>, name: string, depth = 0): string {
	const value = variables.get(name);
	if (value === undefined || depth > 8) throw new Error(`${name} does not resolve`);
	const reference = /^var\((--[\w-]+)\)$/.exec(value);
	return reference ? resolveVariable(variables, reference[1], depth + 1) : value;
}
