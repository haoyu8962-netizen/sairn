import { describe, expect, it } from "vitest";
import {
	compositeOver,
	contrastRatio,
	parseCssColor,
	type RgbaColor,
	relativeLuminance,
	resolveCssVariable,
	textContrastOnFill,
} from "./harness/color-contrast";

function createRandom(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let value = state;
		value = Math.imul(value ^ (value >>> 15), value | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
	};
}

const random = createRandom(20261207);
const SAMPLES = 2000;

function randomChannel() {
	return Math.floor(random() * 256);
}

function randomOpaque(): RgbaColor {
	return { red: randomChannel(), green: randomChannel(), blue: randomChannel(), alpha: 1 };
}

function randomTranslucent(): RgbaColor {
	return { ...randomOpaque(), alpha: Math.round(random() * 255) / 255 };
}

const BLACK = parseCssColor("#000000");
const WHITE = parseCssColor("#ffffff");

describe("color contrast helpers", () => {
	it("parses hex and rgb() colors with and without alpha", () => {
		expect(parseCssColor("#fff")).toEqual({ red: 255, green: 255, blue: 255, alpha: 1 });
		expect(parseCssColor("#0F1A1F")).toEqual({ red: 15, green: 26, blue: 31, alpha: 1 });
		expect(parseCssColor("#ffffff1f").alpha).toBeCloseTo(31 / 255, 10);
		expect(parseCssColor("rgba(0, 0, 0, .4)")).toEqual({ red: 0, green: 0, blue: 0, alpha: 0.4 });
		expect(parseCssColor("rgb(20 30 45 / 42%)")).toEqual({ red: 20, green: 30, blue: 45, alpha: 0.42 });
		expect(() => parseCssColor("color-mix(in srgb, red 50%, blue)")).toThrow();
	});

	it("matches published WCAG reference ratios", () => {
		expect(contrastRatio(BLACK, WHITE)).toBeCloseTo(21, 10);
		expect(contrastRatio(parseCssColor("#767676"), WHITE)).toBeCloseTo(4.54, 2);
		expect(contrastRatio(WHITE, parseCssColor("#c6cfd9"))).toBeCloseTo(1.576, 3);
		expect(contrastRatio(WHITE, parseCssColor("#b9dccb"))).toBeCloseTo(1.483, 3);
		expect(contrastRatio(WHITE, parseCssColor("#efc3bf"))).toBeCloseTo(1.587, 3);
	});

	it("is symmetric, bounded and equal to one only for equal luminance", () => {
		for (let index = 0; index < SAMPLES; index += 1) {
			const first = randomOpaque();
			const second = randomOpaque();
			const ratio = contrastRatio(first, second);
			expect(ratio).toBe(contrastRatio(second, first));
			expect(ratio).toBeGreaterThanOrEqual(1);
			expect(ratio).toBeLessThanOrEqual(21 + 1e-9);
			expect(contrastRatio(first, first)).toBe(1);
		}
	});

	it("raises relative luminance monotonically in every channel", () => {
		for (let index = 0; index < SAMPLES; index += 1) {
			const color = randomOpaque();
			for (const channel of ["red", "green", "blue"] as const) {
				if (color[channel] === 255) continue;
				const brighter = { ...color, [channel]: color[channel] + 1 };
				expect(relativeLuminance(brighter)).toBeGreaterThan(relativeLuminance(color));
			}
			expect(relativeLuminance(color)).toBeGreaterThanOrEqual(0);
			expect(relativeLuminance(color)).toBeLessThanOrEqual(1);
		}
	});

	it("composites between the two colors and keeps the endpoints at alpha 0 and 1", () => {
		for (let index = 0; index < SAMPLES; index += 1) {
			const foreground = randomTranslucent();
			const background = randomOpaque();
			const painted = compositeOver(foreground, background);
			expect(painted.alpha).toBe(1);
			for (const channel of ["red", "green", "blue"] as const) {
				const low = Math.min(foreground[channel], background[channel]);
				const high = Math.max(foreground[channel], background[channel]);
				expect(painted[channel]).toBeGreaterThanOrEqual(low - 1e-9);
				expect(painted[channel]).toBeLessThanOrEqual(high + 1e-9);
			}
			expect(compositeOver({ ...foreground, alpha: 1 }, background)).toEqual({ ...foreground, alpha: 1 });
			expect(compositeOver({ ...foreground, alpha: 0 }, background)).toEqual(background);
		}
	});

	it("reads text on a fill as text on the surface the fill lets through", () => {
		for (let index = 0; index < SAMPLES; index += 1) {
			const text = randomOpaque();
			const fill = randomOpaque();
			const surface = randomOpaque();
			expect(textContrastOnFill(text, { ...fill, alpha: 0 }, surface)).toBeCloseTo(contrastRatio(text, surface), 12);
			expect(textContrastOnFill(text, fill, surface)).toBeCloseTo(contrastRatio(text, fill), 12);
			expect(textContrastOnFill({ ...text, alpha: 0 }, fill, surface)).toBeCloseTo(1, 12);
		}
	});

	it("composites with the source-over formula at intermediate alphas", () => {
		expect(compositeOver({ ...WHITE, alpha: 0.5 }, BLACK)).toEqual({ red: 127.5, green: 127.5, blue: 127.5, alpha: 1 });
		expect(compositeOver({ ...WHITE, alpha: 0.25 }, BLACK)).toEqual({
			red: 63.75,
			green: 63.75,
			blue: 63.75,
			alpha: 1,
		});
		expect(
			compositeOver({ red: 200, green: 100, blue: 0, alpha: 0.4 }, { red: 0, green: 100, blue: 200, alpha: 1 }),
		).toEqual({ red: 80, green: 100, blue: 120, alpha: 1 });
	});

	it("uses the current sRGB linearisation threshold of 0.04045", () => {
		const threshold = 0.04045 * 255;
		for (const [channel, linear] of [
			[threshold, true],
			[threshold - 0.0001, true],
			[threshold + 0.0001, false],
		] as const) {
			const expected = linear ? (0.7152 * (channel / 255)) / 12.92 : 0.7152 * ((channel / 255 + 0.055) / 1.055) ** 2.4;
			expect(relativeLuminance({ red: 0, green: channel, blue: 0, alpha: 1 }), String(channel)).toBeCloseTo(
				expected,
				15,
			);
		}
		const justBelow = { red: 0, green: 10.3, blue: 0, alpha: 1 };
		expect(relativeLuminance(justBelow)).toBeCloseTo((0.7152 * (10.3 / 255)) / 12.92, 15);
		const justAbove = { red: 0, green: 10.32, blue: 0, alpha: 1 };
		expect(relativeLuminance(justAbove)).toBeCloseTo(0.7152 * ((10.32 / 255 + 0.055) / 1.055) ** 2.4, 15);
		const betweenThresholds = { red: 0, green: 10.2, blue: 0, alpha: 1 };
		expect(relativeLuminance(betweenThresholds)).toBeCloseTo((0.7152 * (10.2 / 255)) / 12.92, 15);
		const aboveThreshold = { red: 0, green: 10.4, blue: 0, alpha: 1 };
		expect(relativeLuminance(aboveThreshold)).toBeCloseTo(0.7152 * ((10.4 / 255 + 0.055) / 1.055) ** 2.4, 15);
	});

	it("refuses luminance and compositing onto translucent colors", () => {
		expect(() => relativeLuminance({ ...WHITE, alpha: 0.5 })).toThrow();
		expect(() => compositeOver(WHITE, { ...BLACK, alpha: 0.5 })).toThrow();
	});

	it("resolves variable chains inside one theme block and fails on missing names", () => {
		const css = ":root {\n  --a: var(--b);\n  --b: #123456;\n}\n.dark {\n  --a: #654321;\n}";
		expect(resolveCssVariable([css], ":root", "--a")).toBe("#123456");
		expect(resolveCssVariable([css], ".dark", "--a")).toBe("#654321");
		expect(() => resolveCssVariable([css], ".dark", "--b")).toThrow();
		const loop = ":root {\n  --a: var(--b);\n  --b: var(--a);\n}";
		expect(() => resolveCssVariable([loop], ":root", "--a")).toThrow();
		const repeated = ":root {\n  --a: #111111;\n  --a: #ffffff;\n}";
		expect(() => resolveCssVariable([repeated], ":root", "--a")).toThrow(/declared 2 times/);
		const split =
			"@layer base {\n  :root {\n    --a: #111111;\n  }\n}\n@layer base {\n  :root {\n    --a: #ffffff;\n  }\n}";
		expect(() => resolveCssVariable([split], ":root", "--a")).toThrow(/declared 2 times/);
		const listed = ":root {\n  --a: #111111;\n}\n:root, html.light {\n  --a: #ffffff;\n}";
		expect(() => resolveCssVariable([listed], ":root", "--a")).toThrow(/declared 2 times/);
		const themed = ":root {\n  --a: #111111;\n}\n@theme {\n  --a: #ffffff;\n}";
		expect(() => resolveCssVariable([themed], ":root", "--a")).toThrow(/declared 2 times/);
		const quoted = ':root {\n  --a: #111111;\n  content: "--a: #ffffff";\n}';
		expect(resolveCssVariable([quoted], ":root", "--a")).toBe("#111111");
		const unplaced = ":root {\n  --a: #111111;\n}\n:is(:root:not(.dark)) {\n  --a: #ffffff;\n}";
		expect(() => resolveCssVariable([unplaced], ":root", "--a")).toThrow(/cannot place/);
		const darkListed = ".dark {\n  --a: #111111;\n}\nhtml.dark, .x {\n  --a: #ffffff;\n}";
		expect(() => resolveCssVariable([darkListed], ".dark", "--a")).toThrow(/declared 2 times/);
		const commented = ":root {\n  /* --a: #ffffff; */\n  --a: #111111;\n}";
		expect(resolveCssVariable([commented], ":root", "--a")).toBe("#111111");
	});
});
