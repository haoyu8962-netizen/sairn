import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const PUBLIC_ROOT = resolve(__dirname, "../../../public");
const STYLESHEETS = ["tradingview-theme-dark.css", "tradingview-theme-light.css"] as const;

const ACTION = { dark: "#edeef2", light: "#15171e" } as const;
const NEUTRAL_FILL = "#797f83";

const TEXT_ACCENT_ROLES = [
	"--tv-accent",
	"--tv-color-toolbar-button-text-active",
	"--tv-color-toolbar-button-text-active-hover",
	"--tv-color-item-active-text",
	"--tv-color-popup-element-text-active",
	"--themed-color-item-active-text",
	"--themed-color-selected-border",
	"--themed-color-link",
	"--themed-color-icon-selected",
] as const;

const FILL_ROLES = [
	"--themed-color-brand",
	"--themed-color-brand-hover",
	"--themed-color-brand-active",
	"--themed-color-checkbox-checked",
	"--themed-color-checkbox-checked-hover",
	"--themed-color-radio-checked",
	"--themed-color-radio-checked-hover",
	"--themed-color-active-switch-bg",
	"--themed-color-container-fill-primary-accent-bold",
	"--themed-color-drawer-item-active-bg",
] as const;

const FOREGROUND_ON_FILL = [
	["--themed-color-button-text-color", "--themed-color-brand", 4],
	["--themed-color-checkbox-icon", "--themed-color-checkbox-checked", 4],
	["--themed-color-drawer-item-active-text", "--themed-color-drawer-item-active-bg", 4],
	["--themed-color-item-active-text", "--themed-color-brand", 3.45],
] as const;

function readThemeBlocks(source: string) {
	const blocks = new Map<"dark" | "light", Map<string, string>>();
	for (const match of source.matchAll(/^(?::root,\n)?html\.theme-(dark|light) \{\n([\s\S]*?)^\}/gm)) {
		const declarations = new Map<string, string>();
		for (const declaration of match[2].matchAll(/^\t(--[a-z0-9-]+):\s*([^;]+);/gm)) {
			declarations.set(declaration[1], declaration[2].trim());
		}
		blocks.set(match[1] as "dark" | "light", declarations);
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

describe.each(STYLESHEETS)("TradingView theme accent in %s", (file) => {
	const source = readFileSync(resolve(PUBLIC_ROOT, file), "utf8");
	const blocks = readThemeBlocks(source);

	it("declares both theme blocks", () => {
		expect([...blocks.keys()].sort()).toEqual(["dark", "light"]);
	});

	it("keeps no trace of the library's blue-violet accent", () => {
		expect(source).not.toMatch(/#b2bcf1|#4c64d9|178,\s*188,\s*241|76,\s*100,\s*217/i);
	});

	for (const theme of ["dark", "light"] as const) {
		it(`uses the ${theme} --action value for every text accent role`, () => {
			const declarations = blocks.get(theme);
			for (const role of TEXT_ACCENT_ROLES) expect(declarations?.get(role), role).toBe(ACTION[theme]);
		});

		it(`fills every solid accent role with the neutral grey in the ${theme} theme`, () => {
			const declarations = blocks.get(theme);
			for (const role of FILL_ROLES) expect(declarations?.get(role), role).toBe(NEUTRAL_FILL);
		});

		it(`keeps the foreground the library draws on those fills readable in the ${theme} theme`, () => {
			const declarations = blocks.get(theme);
			for (const [foreground, background, minimum] of FOREGROUND_ON_FILL) {
				const fg = declarations?.get(foreground) ?? "";
				const bg = declarations?.get(background) ?? "";
				expect(fg, foreground).toMatch(/^#[0-9a-f]{6}$/);
				expect(contrast(fg, bg), `${foreground} on ${background}`).toBeGreaterThanOrEqual(minimum);
			}
		});
	}
});
