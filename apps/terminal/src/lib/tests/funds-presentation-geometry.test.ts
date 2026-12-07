import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	BRIDGE_USD_INPUT_SIZE_STEPS,
	getBridgeUsdInputTextClass,
	getBridgeUsdInputWidth,
} from "@/components/trade/tradebox/bridge/bridge-usd-input-size";

const SRC = join(__dirname, "../..");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");

/** Font size in px at a phone width (terminal `@theme`; `text-4xl` is Tailwind's default size the baseline already used). */
const PHONE_FONT_PX: Record<string, number> = { "text-4xl": 36, "text-xl": 24, "text-lg": 20 };
/** IBM Plex Sans tabular digits are 0.6em wide; `ch` is the width of "0", so the field matches the digits. */
const DIGIT_EM = 0.6;
/** Narrowest Bridge amount row: 320px sheet minus the 16px body gutters. */
const NARROWEST_ROW_PX = 288;

describe("Bridge USD amount field (C-R12)", () => {
	it("steps the font down the named scale as the amount grows", () => {
		expect(getBridgeUsdInputTextClass("")).toBe("text-4xl");
		expect(getBridgeUsdInputTextClass("123456.78")).toBe("text-4xl");
		expect(getBridgeUsdInputTextClass("987654321.98")).toBe("text-xl");
		expect(getBridgeUsdInputTextClass("98765432109876.54")).toBe("text-lg");
		expect(BRIDGE_USD_INPUT_SIZE_STEPS.map((step) => step.className)).toEqual(["text-4xl", "text-xl", "text-lg"]);
	});

	it.each([
		[9, "text-4xl"],
		[10, "text-xl"],
		[12, "text-xl"],
		[13, "text-xl"],
		[14, "text-lg"],
	])("switches size exactly at the %i-character boundary", (length, className) => {
		expect(getBridgeUsdInputTextClass("9".repeat(length))).toBe(className);
	});

	it("sizes the field to the amount in its own ch units, never below the placeholder", () => {
		expect(getBridgeUsdInputWidth("")).toBe("calc(4ch + 0.25em + 2px)");
		expect(getBridgeUsdInputWidth("987654321.98")).toBe("calc(12ch + 0.25em + 2px)");
	});

	it("keeps every amount the input accepts up to 19 characters, with its $ sign, inside a 320px row", () => {
		for (let integerDigits = 1; integerDigits <= 16; integerDigits += 1) {
			for (const fraction of ["", ".", ".9", ".99"]) {
				const value = `${"9".repeat(integerDigits)}${fraction}`;
				const size = PHONE_FONT_PX[getBridgeUsdInputTextClass(value)];
				const fieldPx = Math.max(value.length, 4) * size * DIGIT_EM + size * 0.25 + 2;
				const dollarPx = size * DIGIT_EM;
				expect(fieldPx + dollarPx, value).toBeLessThanOrEqual(NARROWEST_ROW_PX);
			}
		}
	});

	it("no longer fixes the field at w-36 and keeps its digits left-to-right", () => {
		const source = read("components/trade/tradebox/bridge/amount-entry-screen.tsx");
		expect(source).not.toContain('"w-36"');
		expect(source).not.toMatch(/text-\[\d+px\]/u);
		expect(source).toContain("style={{ width: getBridgeUsdInputWidth(usdInput) }}");
		expect(source).toContain('dir="ltr"');
		expect(source).toContain('className="flex h-11 max-w-full min-w-0 items-center justify-center"');
		expect(source).toContain('"h-11 max-w-full min-w-0 rounded-8 border');
	});
});

function parseHex(hex: string): [number, number, number, number] {
	const value = hex.replace("#", "");
	const channel = (index: number) => Number.parseInt(value.slice(index, index + 2), 16);
	return [channel(0), channel(2), channel(4), value.length === 8 ? channel(6) / 255 : 1];
}

function luminance([r, g, b]: number[]): number {
	const linear = (c: number) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function compositeContrast(foreground: string, background: string, opacity = 1): number {
	const [fr, fg, fb, fa] = parseHex(foreground);
	const [br, bg, bb] = parseHex(background);
	const alpha = fa * opacity;
	const mixed = [fr, fg, fb].map((c, index) => c * alpha + [br, bg, bb][index] * (1 - alpha));
	const [high, low] = [luminance(mixed), luminance([br, bg, bb])].sort((a, b) => b - a);
	return (high + 0.05) / (low + 0.05);
}

function readThemeToken(name: string): [string, string] {
	const matches = [...read("styles.css").matchAll(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6,8});`, "gu"))];
	return [matches[0][1], matches[1][1]];
}

describe("Powered by LI.FI contrast (D-R8)", () => {
	it("reproduces the audited readings of the former text-fg-disabled with opacity 70%", () => {
		expect(compositeContrast("#000d4d99", "#ffffff", 0.7)).toBeCloseTo(2.8, 1);
		expect(compositeContrast("#ffffff99", "#0f1a1f", 0.7)).toBeCloseTo(4.07, 1);
	});

	it("uses the muted foreground without opacity and reaches 4.5:1 on the modal surface in both themes", () => {
		const source = read("components/trade/tradebox/bridge/shared-ui.tsx");
		const link = source.slice(
			source.indexOf("export function PoweredByLiFi"),
			source.indexOf("export function BridgeWalletNotConnected"),
		);
		expect(link).toContain("text-fg-muted");
		expect(link).not.toMatch(/opacity|style=|text-fg-disabled/u);
		const [lightText, darkText] = readThemeToken("text-weak");
		const [lightModal, darkModal] = readThemeToken("bg-modal");
		expect(compositeContrast(lightText, lightModal)).toBeGreaterThanOrEqual(4.5);
		expect(compositeContrast(darkText, darkModal)).toBeGreaterThanOrEqual(4.5);
	});
});

describe("Funds recovery notification body (C-R8)", () => {
	it("wraps the operation label but keeps the amount and asset together, left to right, never truncated", () => {
		const source = read("components/funds-action/funds-action-recovery-host.tsx");
		const bodies = source.match(/<p className="[^"]*" data-funds-recovery-slot="summary">/gu) ?? [];
		expect(bodies).toHaveLength(2);
		for (const body of bodies)
			expect(body).not.toMatch(/truncate|line-clamp|whitespace-nowrap|text-ellipsis|overflow/u);
		expect(source).toMatch(
			/<bdi dir="ltr" className="whitespace-nowrap" data-funds-recovery-slot="amount">\s*\{formatDecimalString\(activeMarker\.displayAmount\)\} \{activeMarker\.asset\}\s*<\/bdi>/u,
		);
		expect(source).toContain("max-w-[var(--funds-action-value-max)]");
	});
});
