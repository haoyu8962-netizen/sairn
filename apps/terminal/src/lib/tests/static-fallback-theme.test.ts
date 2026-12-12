// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "@/config/app";
import {
	BOOTSTRAP_ERROR_PALETTES,
	getBootstrapEntryWatchdogScript,
	getBootstrapErrorTheme,
	renderBootstrapErrorPage,
} from "@/lib/bootstrap-error-page";
import { getDocumentThemeColor, THEME_BOOTSTRAP_SCRIPT, THEME_COLORS } from "@/lib/theme-color";

// The static pages that cannot use the application stylesheet (`.claude/rules/startup-rendering.md`,
// Static fallback pages): the not-found page and the startup failure page follow the application's
// theme rule and take their light colours from the same tokens as the application.

const NOT_FOUND_PAGE = readFileSync(resolve(process.cwd(), "public/404.html"), "utf8");
const TERMINAL_STYLES = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
const BRAND = JSON.parse(readFileSync(resolve(process.cwd(), "../../brand/brand.json"), "utf8")) as {
	colors: Record<"light" | "dark", { action: string; onAction: string; signal: string }>;
	pwa: { lightThemeColor: string };
};

type StorageCase = "light" | "dark" | "none" | "unknown value" | "corrupt" | "storage throws";

const STORAGE_CASES: readonly StorageCase[] = ["light", "dark", "none", "unknown value", "corrupt", "storage throws"];
const SYSTEM_SCHEMES = ["light", "dark"] as const;

function readCssVariable(source: string, selector: string, variable: string): string {
	const start = source.indexOf(`${selector} {`);
	if (start === -1) throw new Error(`missing selector ${selector}`);
	const blockStart = source.indexOf("{", start);
	const blockEnd = source.indexOf("}", blockStart);
	const declaration = new RegExp(`${variable}:\\s*([^;]+);`).exec(source.slice(blockStart + 1, blockEnd));
	if (!declaration?.[1]) throw new Error(`missing ${selector} ${variable}`);
	return declaration[1].trim().toLowerCase();
}

function lightToken(variable: string): string {
	return readCssVariable(TERMINAL_STYLES, ":root", variable);
}

function darkToken(variable: string): string {
	return readCssVariable(TERMINAL_STYLES, ".dark", variable);
}

function parseColor(color: string): [number, number, number, number] {
	const hex = color.toLowerCase().replace(/^#/, "");
	const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
	if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(full)) throw new Error(`not a hex colour: ${color}`);
	const channels = full.match(/.{2}/g)?.map((pair) => Number.parseInt(pair, 16)) ?? [];
	return [channels[0], channels[1], channels[2], channels.length === 4 ? channels[3] / 255 : 1];
}

function composite(foreground: string, background: string): [number, number, number] {
	const [red, green, blue, alpha] = parseColor(foreground);
	const [baseRed, baseGreen, baseBlue] = parseColor(background);
	return [
		red * alpha + baseRed * (1 - alpha),
		green * alpha + baseGreen * (1 - alpha),
		blue * alpha + baseBlue * (1 - alpha),
	];
}

function luminance([red, green, blue]: [number, number, number]): number {
	const [r, g, b] = [red, green, blue].map((channel) => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
	const [lighter, darker] = [
		luminance(composite(foreground, background)),
		luminance(composite(background, background)),
	].sort((a, b) => b - a);
	return (lighter + 0.05) / (darker + 0.05);
}

function notFoundInlineScripts(): string[] {
	return [...NOT_FOUND_PAGE.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].map((match) => match[2]);
}

function notFoundStyleRules(): Map<string, string> {
	const style = /<style>([\s\S]*?)<\/style>/.exec(NOT_FOUND_PAGE)?.[1] ?? "";
	const rules = new Map<string, string>();
	for (const match of style.matchAll(/([^{}]+)\{([^}]*)\}/g)) rules.set(match[1].trim(), match[2].trim());
	return rules;
}

function declaration(rule: string | undefined, property: string): string | undefined {
	return rule
		?.split(";")
		.map((part) => part.trim())
		.find((part) => part.startsWith(`${property}:`))
		?.slice(property.length + 1)
		.trim()
		.toLowerCase();
}

function prepareStorage(storage: StorageCase) {
	localStorage.clear();
	vi.restoreAllMocks();
	if (storage === "storage throws") {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("storage unavailable");
		});
		return;
	}
	const values: Record<Exclude<StorageCase, "storage throws" | "none">, string> = {
		light: JSON.stringify({ state: { theme: "light" }, version: 0 }),
		dark: JSON.stringify({ state: { theme: "dark" }, version: 0 }),
		"unknown value": JSON.stringify({ state: { theme: "sepia" }, version: 0 }),
		corrupt: "{not json",
	};
	if (storage !== "none") localStorage.setItem(STORAGE_KEYS.GLOBAL_SETTINGS, values[storage]);
}

function stubSystemScheme(scheme: "light" | "dark") {
	vi.stubGlobal(
		"matchMedia",
		(query: string) =>
			({
				matches: query.includes(`prefers-color-scheme: ${scheme}`),
				media: query,
				addEventListener() {},
				removeEventListener() {},
			}) as unknown as MediaQueryList,
	);
}

function resetDocument() {
	document.documentElement.className = "";
	document.documentElement.lang = "en";
	document.documentElement.dir = "ltr";
	document.body.replaceChildren();
}

describe("static not-found page theme", () => {
	beforeEach(resetDocument);
	afterEach(() => {
		resetDocument();
		localStorage.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("runs the application's theme bootstrap verbatim as its only inline script", () => {
		expect(notFoundInlineScripts()).toEqual([THEME_BOOTSTRAP_SCRIPT]);
		expect(NOT_FOUND_PAGE.indexOf("<script>")).toBeLessThan(NOT_FOUND_PAGE.indexOf("<style>"));
		expect(NOT_FOUND_PAGE.indexOf("<script>")).toBeLessThan(NOT_FOUND_PAGE.indexOf("<body>"));
	});

	// A deferred bootstrap (module, defer, async, src) would apply the class only after the stylesheet and the
	// body, so the page would first paint dark. The one script is a classic synchronous head script.
	it("runs the bootstrap as a classic synchronous head script before the styles and the body", () => {
		const tags = [...NOT_FOUND_PAGE.matchAll(/<script\b([^>]*)>/gi)];
		expect(tags).toHaveLength(1);
		const [tag] = tags;
		expect(tag[1]).toBe("");
		const scriptIndex = tag.index ?? -1;
		const headStart = NOT_FOUND_PAGE.indexOf("<head>");
		const headEnd = NOT_FOUND_PAGE.indexOf("</head>");
		const styleIndex = NOT_FOUND_PAGE.indexOf("<style>");
		const bodyIndex = NOT_FOUND_PAGE.indexOf("<body>");
		expect(headStart).toBeGreaterThan(-1);
		expect(styleIndex).toBeGreaterThan(-1);
		expect(bodyIndex).toBeGreaterThan(-1);
		expect(scriptIndex).toBeGreaterThan(headStart);
		expect(scriptIndex).toBeLessThan(headEnd);
		expect(scriptIndex).toBeLessThan(styleIndex);
		expect(scriptIndex).toBeLessThan(bodyIndex);
		expect(NOT_FOUND_PAGE.match(/<style\b/gi)).toHaveLength(1);
	});

	it("keeps the dark colours it always had and adds light ones only under the light class", () => {
		const rules = notFoundStyleRules();
		expect(declaration(rules.get("body"), "background")).toBe("#0f1a1f");
		expect(declaration(rules.get("body"), "color")).toBe("#d2dad7");
		expect(declaration(rules.get("a"), "color")).toBe("#1fa67d");
		expect(declaration(rules.get("html.light body"), "background")).toBe("#ffffff");
		expect(declaration(rules.get("html.light body"), "color")).toBe("#000626e5");
		expect(declaration(rules.get("html.light a"), "color")).toBe("#176b64");
		expect([...rules.keys()]).toEqual(["body", "main", "a", "html.light body", "html.light a"]);
	});

	it("takes its light colours from the light theme tokens and the brand source", () => {
		const rules = notFoundStyleRules();
		expect(declaration(rules.get("html.light body"), "background")).toBe(lightToken("--bg-base"));
		expect(declaration(rules.get("html.light body"), "background")).toBe(BRAND.pwa.lightThemeColor.toLowerCase());
		expect(declaration(rules.get("html.light body"), "color")).toBe(lightToken("--text-strong"));
		expect(declaration(rules.get("html.light a"), "color")).toBe(lightToken("--signal"));
		expect(declaration(rules.get("html.light a"), "color")).toBe(BRAND.colors.light.signal.toLowerCase());
		expect(declaration(rules.get("body"), "background")).toBe(darkToken("--bg-base"));
	});

	// Every colour literal of the page, outside the theme bootstrap (whose two values are THEME_COLORS), is
	// registered here with its role; the three dark values predate this rule and are kept so dark stays as it was.
	it("writes no colour literal outside the registered list", () => {
		const registered = new Map([
			["#0f1a1f", "dark background (--bg-base, .dark)"],
			["#d2dad7", "dark body text, predates the rule"],
			["#1fa67d", "dark link, predates the rule"],
			["#ffffff", "light background (--bg-base, :root)"],
			["#000626e5", "light body text (--text-strong, :root)"],
			["#176b64", "light link (--signal, :root)"],
		]);
		const withoutScript = NOT_FOUND_PAGE.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
		const literals = [...withoutScript.matchAll(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/gi)].map((match) =>
			match[0].toLowerCase(),
		);
		expect(literals.filter((literal) => !registered.has(literal))).toEqual([]);
		expect(new Set(literals)).toEqual(new Set(registered.keys()));
	});

	// Exact declarations per rule, in order: a named colour, an extra property (outline-color, border-color)
	// or a repeated declaration that overrides a registered value fails here.
	it("declares exactly the registered properties in each rule", () => {
		const style = /<style>([\s\S]*?)<\/style>/.exec(NOT_FOUND_PAGE)?.[1] ?? "";
		const rules = [...style.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((match) => [
			match[1].trim(),
			match[2]
				.split(";")
				.map((part) => part.trim().replace(/\s+/g, " "))
				.filter(Boolean),
		]);
		expect(rules).toEqual([
			[
				"body",
				[
					"margin: 0",
					"min-height: 100vh",
					"display: grid",
					"place-items: center",
					"background: #0f1a1f",
					"color: #d2dad7",
					"font: 14px system-ui, sans-serif",
				],
			],
			["main", ["text-align: center"]],
			["a", ["color: #1fa67d"]],
			["html.light body", ["background: #ffffff", "color: #000626e5"]],
			["html.light a", ["color: #176b64"]],
		]);
		expect(style.replace(/([^{}]+)\{([^}]*)\}/g, "").trim()).toBe("");
	});

	it("keeps body text and links at 4.5:1 against the page in both themes", () => {
		const rules = notFoundStyleRules();
		for (const [selector, backgroundSelector] of [
			["body", "body"],
			["a", "body"],
			["html.light body", "html.light body"],
			["html.light a", "html.light body"],
		] as const) {
			const color = declaration(rules.get(selector), "color") ?? "";
			const background = declaration(rules.get(backgroundSelector), "background") ?? "";
			expect(contrast(color, background), selector).toBeGreaterThanOrEqual(4.5);
		}
	});

	// Storage × system scheme: the page's own script decides exactly as the application's bootstrap does for the
	// same input. The system scheme is varied to show neither ignores-or-follows it differently.
	for (const storage of STORAGE_CASES) {
		for (const scheme of SYSTEM_SCHEMES) {
			it(`applies the application's theme for stored ${storage} with a ${scheme} system scheme`, () => {
				stubSystemScheme(scheme);
				prepareStorage(storage);
				new Function(THEME_BOOTSTRAP_SCRIPT)();
				const application = document.documentElement.className;
				const applicationColor = getDocumentThemeColor();

				resetDocument();
				prepareStorage(storage);
				new Function(notFoundInlineScripts()[0] ?? "")();

				expect(document.documentElement.className).toBe(application);
				expect(getDocumentThemeColor()).toBe(applicationColor);
				expect(document.documentElement.classList.contains("light")).toBe(storage === "light");
			});
		}
	}
});

describe("startup failure page theme", () => {
	beforeEach(() => {
		resetDocument();
		localStorage.clear();
	});
	afterEach(() => {
		resetDocument();
		localStorage.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	function renderedColors() {
		const container = document.querySelector<HTMLElement>("[data-terminal-bootstrap-error]");
		const description = document.querySelector<HTMLElement>("p");
		const button = document.querySelector<HTMLElement>("button");
		return {
			background: container?.style.backgroundColor,
			text: container?.style.color,
			muted: description?.style.color,
			action: button?.style.backgroundColor,
			onAction: button?.style.color,
		};
	}

	it("renders the dark page exactly as before under the dark class and without a theme class", () => {
		const serialize = (cssText: string) => {
			const probe = document.createElement("i");
			probe.style.cssText = cssText;
			return probe.getAttribute("style");
		};
		const baseline = {
			container: serialize(
				"min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0F1A1F;color:#fff;font-family:system-ui,sans-serif;text-align:center",
			),
			description: serialize("margin:0 0 16px;color:#aab4b9;font-size:13px"),
			button: serialize(
				"border:0;border-radius:6px;padding:8px 12px;background:#86E5D3;color:#08090D;font:inherit;cursor:pointer",
			),
		};
		for (const className of ["dark", ""]) {
			resetDocument();
			document.documentElement.className = className;
			renderBootstrapErrorPage({ onReload: () => {} });
			expect(document.querySelector<HTMLElement>("main")?.getAttribute("style"), className).toBe(baseline.container);
			expect(document.querySelector<HTMLElement>("p")?.getAttribute("style"), className).toBe(baseline.description);
			expect(document.querySelector<HTMLElement>("button")?.getAttribute("style"), className).toBe(baseline.button);
		}
	});

	it("renders light colours under the light class", () => {
		document.documentElement.className = "light";
		renderBootstrapErrorPage({ onReload: () => {} });
		expect(renderedColors()).toEqual({
			background: "rgb(255, 255, 255)",
			text: "rgba(0, 6, 38, 0.898)",
			muted: "rgba(0, 9, 51, 0.65)",
			action: "rgb(21, 23, 30)",
			onAction: "rgb(255, 255, 255)",
		});
	});

	it("takes its light colours from the light theme tokens and the brand source", () => {
		const light = BOOTSTRAP_ERROR_PALETTES.light;
		expect(light.background.toLowerCase()).toBe(lightToken("--bg-base"));
		expect(light.text.toLowerCase()).toBe(lightToken("--text-strong"));
		expect(light.muted.toLowerCase()).toBe(lightToken("--text-weak"));
		expect(light.action.toLowerCase()).toBe(lightToken("--action"));
		expect(light.onAction.toLowerCase()).toBe(lightToken("--on-action"));
		expect(light.action.toLowerCase()).toBe(BRAND.colors.light.action.toLowerCase());
		expect(light.onAction.toLowerCase()).toBe(BRAND.colors.light.onAction.toLowerCase());
		const dark = BOOTSTRAP_ERROR_PALETTES.dark;
		expect(dark.background.toLowerCase()).toBe(darkToken("--bg-base"));
		expect(dark.action.toLowerCase()).toBe(BRAND.colors.dark.signal.toLowerCase());
		expect(dark.onAction.toLowerCase()).toBe(BRAND.colors.dark.onAction.toLowerCase());
	});

	it("keeps every text at 4.5:1 against its background in both themes", () => {
		for (const theme of ["dark", "light"] as const) {
			const palette = BOOTSTRAP_ERROR_PALETTES[theme];
			expect(contrast(palette.text, palette.background), `${theme} heading`).toBeGreaterThanOrEqual(4.5);
			expect(contrast(palette.muted, palette.background), `${theme} description`).toBeGreaterThanOrEqual(4.5);
			expect(contrast(palette.onAction, palette.action), `${theme} button`).toBeGreaterThanOrEqual(4.5);
		}
	});

	it.each(["light", "dark", ""])("the watchdog renders the same page as the client under class %j", (className) => {
		document.documentElement.className = className;
		renderBootstrapErrorPage({ onReload: () => {} });
		const expected = document.body.innerHTML;
		document.body.innerHTML = '<div aria-busy="true"></div>';

		vi.useFakeTimers();
		new Function("location", "caches", getBootstrapEntryWatchdogScript())({ reload: () => {} }, undefined);
		const entry = document.createElement("script");
		entry.type = "module";
		entry.src = "/assets/index-entry.js";
		document.body.append(entry);
		entry.dispatchEvent(new Event("error"));

		expect(document.body.innerHTML).toBe(expected);
		expect(document.documentElement.className).toBe(className);
	});

	// Storage × system scheme, through the real bootstrap: the failure page picks the theme whose colour the
	// bootstrap wrote, and never follows the system scheme on its own.
	for (const storage of STORAGE_CASES) {
		for (const scheme of SYSTEM_SCHEMES) {
			it(`follows the bootstrap for stored ${storage} with a ${scheme} system scheme`, () => {
				stubSystemScheme(scheme);
				prepareStorage(storage);
				new Function(THEME_BOOTSTRAP_SCRIPT)();
				const expectedTheme = getDocumentThemeColor() === THEME_COLORS.light ? "light" : "dark";
				renderBootstrapErrorPage({ onReload: () => {} });
				expect(getBootstrapErrorTheme()).toBe(expectedTheme);
				expect(expectedTheme).toBe(storage === "light" ? "light" : "dark");
				const palette = BOOTSTRAP_ERROR_PALETTES[expectedTheme];
				const probe = document.createElement("i");
				probe.style.backgroundColor = palette.background;
				expect(renderedColors().background).toBe(probe.style.backgroundColor);
			});
		}
	}
});

// The token reader takes the first declaration in a block; a second declaration of the same token anywhere in
// the stylesheet (which would win the cascade) must fail instead of being read past.
describe("static fallback page tokens", () => {
	it("are declared once for light and once for dark in the terminal stylesheet", () => {
		for (const variable of ["--bg-base", "--text-strong", "--text-weak", "--signal", "--action", "--on-action"]) {
			const pattern = new RegExp(`(^|[\\s;{])${variable}\\s*:`, "gm");
			expect(TERMINAL_STYLES.match(pattern) ?? [], variable).toHaveLength(2);
			for (const selector of [":root", ".dark"]) {
				const start = TERMINAL_STYLES.indexOf(`${selector} {`);
				const blockStart = TERMINAL_STYLES.indexOf("{", start);
				const block = TERMINAL_STYLES.slice(blockStart + 1, TERMINAL_STYLES.indexOf("}", blockStart));
				expect(block.match(pattern) ?? [], `${selector} ${variable}`).toHaveLength(1);
			}
		}
	});
});
