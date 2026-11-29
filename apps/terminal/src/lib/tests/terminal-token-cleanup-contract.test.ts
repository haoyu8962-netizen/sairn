import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE_ROOT = resolve(__dirname, "../..");
const read = (path: string) => readFileSync(resolve(SOURCE_ROOT, path), "utf8");
const terminalStyles = read("styles.css");
const uiStyles = readFileSync(resolve(SOURCE_ROOT, "../../../packages/ui/src/globals.css"), "utf8");
const banner = read("components/trade/geo/geo-restriction-banner.tsx");
const topNav = read("components/trade/header/top-nav-view.tsx");

function luminance(hex: string) {
	const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
	const [r, g, b] = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe("terminal token cleanup (visual audit batch 1)", () => {
	it("pairs the restricted banner with its own white text token in both themes", () => {
		const fill = terminalStyles.match(/--color-restricted:\s*(#[0-9a-f]{6});/i)?.[1] ?? "";
		const text = terminalStyles.match(/--color-on-restricted:\s*(#[0-9a-f]{6});/i)?.[1] ?? "";
		expect(text.toLowerCase()).toBe("#ffffff");
		const [a, b] = [luminance(text), luminance(fill)];
		expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
		expect(banner).toContain("bg-restricted");
		expect(banner).toContain("text-on-restricted");
		expect(banner).toContain("min-h-12.5");
		expect(banner).not.toMatch(/text-white|text-fg-inverse|min-h-\[/);
	});

	it("keeps the desktop header free of literal shadow colours", () => {
		expect(topNav).not.toMatch(/shadow-\[[^\]]*(rgb|#)/);
	});

	it("does not bring back the unused grey-solid primitives", () => {
		expect(terminalStyles).not.toContain("--color-grey-solid-");
		expect(uiStyles).not.toContain("--color-grey-solid-");
	});
});
