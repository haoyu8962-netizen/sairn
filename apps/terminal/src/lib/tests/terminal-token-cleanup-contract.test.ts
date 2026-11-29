import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE_ROOT = resolve(__dirname, "../..");
const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");
const read = (path: string) => stripComments(readFileSync(resolve(SOURCE_ROOT, path), "utf8"));
const terminalStyles = read("styles.css");
const uiStyles = stripComments(readFileSync(resolve(SOURCE_ROOT, "../../../packages/ui/src/globals.css"), "utf8"));
const banner = read("components/trade/geo/geo-restriction-banner.tsx");
const topNav = read("components/trade/header/top-nav-view.tsx");

function luminance(hex: string) {
	const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
	const [r, g, b] = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function onlyDeclaration(source: string, name: string) {
	const values = [...source.matchAll(new RegExp(`${name}\\s*:\\s*([^;}]+)[;}]`, "g"))].map((match) => match[1].trim());
	expect(values, name).toHaveLength(1);
	return values[0];
}

describe("terminal token cleanup (visual audit batch 1)", () => {
	it("pairs the restricted banner with its own white text token, declared once for both themes", () => {
		const fill = onlyDeclaration(terminalStyles, "--color-restricted");
		const text = onlyDeclaration(terminalStyles, "--color-on-restricted");
		expect(text.toLowerCase()).toBe("#ffffff");
		const [a, b] = [luminance(text), luminance(fill)];
		expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
	});

	it("styles the alert element itself with the banner tokens and a named height", () => {
		const element = banner.match(/<[a-z]+\b[^>]*\brole="alert"[^>]*>/)?.[0] ?? "";
		const alert = element.match(/\bclassName="([^"]+)"/)?.[1] ?? "";
		const classes = alert.split(/\s+/);
		expect(classes).toEqual(expect.arrayContaining(["bg-restricted", "text-on-restricted", "min-h-12.5"]));
		expect(classes.filter((name) => /^(text-(white|fg-inverse)|min-h-\[)/.test(name))).toEqual([]);
		expect(banner).not.toMatch(/style=\{\{/);
	});

	it("keeps the desktop header free of hand-written shadows", () => {
		expect(topNav).not.toMatch(/shadow-\[|\[box-shadow|boxShadow/);
	});

	it("does not bring back the unused grey-solid primitives", () => {
		expect(terminalStyles).not.toContain("--color-grey-solid-");
		expect(uiStyles).not.toContain("--color-grey-solid-");
	});
});
