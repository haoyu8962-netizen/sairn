import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Order-entry stability rules (docs/order-entry-surface-parity.md, 下单区稳定):
 * 1. The available balance is never cut: its value and token never sit in a box that truncates, ellipsizes or hides
 *    overflow, and the row wraps instead. A value cut at its start side keeps `scrollWidth === clientWidth`, so only
 *    the browser suite (`order-entry-stability.pw.ts`, per character with a Range) can prove the geometry; this test
 *    pins the source so a reintroduced `truncate` fails without a browser.
 * 2. The desktop footer is anchored to the panel bottom, so every action-feedback row (validation error, approval
 *    error, disabled reason) renders before the order button and the fields' free space absorbs it.
 * 3. The TP/SL return unit and its typed draft live in the shared order-entry draft, not in component state, so the
 *    1000/1001px remount keeps them.
 * Reads source text: a class built at run time is not detected.
 */

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(TEST_DIR, "../..");

function read(path: string): string {
	return readFileSync(resolve(SRC, path), "utf8");
}

const CLIPPING_CLASS =
	/(?:^|\s)(?:truncate|text-ellipsis|overflow-hidden|overflow-x-hidden|overflow-clip|line-clamp-\d+)(?:\s|$)/u;

function classNamesOf(source: string): string[] {
	return [...source.matchAll(/className=(?:"([^"]*)"|\{cn\(\s*"([^"]*)")/gu)].map(
		(match) => match[1] ?? match[2] ?? "",
	);
}

describe("order-entry stability contract", () => {
	it("keeps the phone available row free of clipping classes and lets it wrap", () => {
		const source = read("components/trade/mobile/mobile-trade-available-view.tsx");
		const classes = [...classNamesOf(source), /export const available =\s*"([^"]*)"/u.exec(source)?.[1] ?? ""];
		expect(classes.filter((value) => CLIPPING_CLASS.test(value))).toEqual([]);
		expect(/export const available =\s*"[^"]*\bflex-wrap\b/u.test(source)).toBe(true);
		expect(classes.filter((value) => /\bflex-wrap\b/u.test(value))).toHaveLength(2);
	});

	it("keeps the desktop available row and its value button free of clipping classes", () => {
		const row = read("components/trade/tradebox/trade-available-row-view.tsx");
		expect(classNamesOf(row).filter((value) => CLIPPING_CLASS.test(value))).toEqual([]);
		expect(classNamesOf(row).filter((value) => /\bflex-wrap\b/u.test(value))).toHaveLength(2);
		const fields = read("components/trade/tradebox/trade-form-fields.tsx");
		const valueButton = /onClick=\{\(\) => handleSizePercentApply\(100\)\}[\s\S]*?className="([^"]*)"/u.exec(
			fields,
		)?.[1];
		expect(valueButton).toBeDefined();
		expect(CLIPPING_CLASS.test(valueButton ?? "")).toBe(false);
		expect(valueButton).toMatch(/\bwhitespace-nowrap\b/u);
	});

	it("renders every desktop action-feedback row before the order button", () => {
		const panel = read("components/trade/tradebox/trade-panel.tsx");
		const footer = /<TradePanelFooterView[\s\S]*?summary=\{renderSummary\(\)\}/u.exec(panel)?.[0] ?? "";
		const firstCta = footer.indexOf("<TradeCtaView");
		expect(firstCta).toBeGreaterThan(0);
		for (const feedback of ["{displayValidationError &&", "{approvalError &&", "{buttonContent.disabledReason ?"]) {
			const at = footer.indexOf(feedback);
			expect(at, feedback).toBeGreaterThanOrEqual(0);
			expect(at, `${feedback} renders before the order button`).toBeLessThan(firstCta);
			expect(footer.lastIndexOf(feedback), `${feedback} renders once`).toBe(at);
		}
	});

	it("gives the desktop Swap entry its 24px target without growing the available row", () => {
		const fields = read("components/trade/tradebox/trade-form-fields.tsx");
		const swap = /onClick=\{onSwapClick\}[\s\S]*?className="([^"]*)"/u.exec(fields)?.[1] ?? "";
		expect(swap).not.toMatch(/(?:^|\s)(?:min-h|h)-\d/u);
		expect(swap).toMatch(/\bafter:h-6\b/u);
		expect(swap).toMatch(/(?:^|\s)relative(?:\s|$)/u);
	});

	it("lets the TWAP duration fields wrap instead of squeezing an input below 32px", () => {
		const twap = read("components/trade/tradebox/trade-form-twap.tsx");
		expect(twap).toMatch(/const durationFrameClass = cn\(twapFrameClass, "min-w-min"/u);
		expect(twap).toMatch(/<div className="flex flex-wrap gap-2">\s*<div\s*className=\{cn\(durationFrameClass/u);
		expect(twap.match(/className=\{cn\(fieldInputClass, "min-w-8"\)\}/gu)).toHaveLength(2);
	});

	it("keeps the TP/SL return unit and draft in the shared order-entry draft", () => {
		const source = read("components/trade/tradebox/trade-form-tp-sl.tsx");
		expect(source).not.toMatch(/\buseState\b/u);
		expect(source).toMatch(/useTpSlReturnUnit\("tp"\)/u);
		expect(source).toMatch(/useTpSlReturnDraft\("tp"\)/u);
	});
});
