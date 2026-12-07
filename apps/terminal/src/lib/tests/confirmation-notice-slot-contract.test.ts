import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const TERMINAL_SRC = resolve(TEST_DIR, "../..");

/**
 * docs/confirmation-surfaces.md (提示与警告不移动确认控件, 2026-12-07): a notice or warning that a confirmation
 * surface shows or hides while it is open is visible and leaves the confirm control where it was. A notice that is
 * rendered conditionally in the dialog's flow resizes the dialog, and a centred modal then moves its confirm
 * control by half the notice's height. Such a notice therefore lives in a stable slot (`data-*-slot`), a grid cell
 * that it shares with content of at least its own height. Every conditional notice still outside a slot is listed
 * below with its reason and count; the browser suite `test:browser:locale-dialogs` measures the slots.
 */
const SURFACES = [
	{
		file: "components/trade/positions/position-reverse-confirmation-modal.tsx",
		slots: ["data-reverse-notice-slot"],
		pending: [],
	},
	{
		file: "components/trade/components/spot-swap-modal.tsx",
		slots: ["data-swap-warning-slot"],
		pending: [],
	},
	{
		file: "components/trade/positions/position-market-close-modal.tsx",
		slots: [],
		pending: [
			{
				notice: "showPositionSizeChanged",
				count: 1,
				reason:
					"desktop Market Close moves its button by half the notice (+39.5px at 1440/1100/1001, 2026-12-07); a slot would leave a blank band in every Market Close or hide other content, waiting for an operator decision",
			},
			{
				notice: "visibleError",
				count: 1,
				reason: "sizing and position errors appear while the user edits; same decision as the size-changed notice",
			},
		],
	},
	{
		file: "components/trade/positions/position-limit-close-modal.tsx",
		slots: [],
		pending: [
			{
				notice: "visibleError",
				count: 1,
				reason:
					"desktop Limit Close moves its button by half the notice (+29.75px at 1440/1100/1001 when the position closes, 2026-12-07); waiting for the same operator decision",
			},
		],
	},
	{
		file: "components/trade/positions/position-tpsl-modal.tsx",
		slots: [],
		pending: [
			{
				notice: "showSlippageWarning",
				count: 1,
				reason:
					"docs/position-tpsl-slippage-warning.md §6 places it at the end of the scrolling body, which leaves it below the fold at 1440×900 and 390×844 (0/9 on top, 2026-12-07); moving it needs that document changed first",
			},
			{
				notice: "guardMessage",
				count: 1,
				reason: "not part of the 2026-12-07 audit items; the TP/SL form's own guard message, unchanged",
			},
		],
	},
] as const;

const NOTICE_BACKGROUND = /\bbg-(?:warning|error)-soft\b/;

interface ConditionalNotice {
	condition: string;
	line: number;
}

/** `{condition && (` or `{condition ? (` whose first element (within its next six lines) carries a notice background. */
function conditionalNotices(source: string): ConditionalNotice[] {
	const lines = source.split("\n");
	return lines.flatMap((text, index) => {
		const match = text.match(/^\s*\{(!?[A-Za-z_$][\w$.]*)\s*(?:&&|\?)\s*\($/);
		if (!match) return [];
		const opening = lines.slice(index + 1, index + 7).join(" ");
		return NOTICE_BACKGROUND.test(opening) ? [{ condition: match[1], line: index + 1 }] : [];
	});
}

/** Line ranges of the elements that carry a slot marker, closed by the first `</div>` at the marker's indentation. */
function slotRanges(source: string, marker: string): [number, number][] {
	const lines = source.split("\n");
	return lines.flatMap((text, index) => {
		if (!text.includes(`${marker} `) && !text.includes(`${marker}>`)) return [];
		const indent = text.match(/^\s*/)?.[0] ?? "";
		const end = lines.findIndex((candidate, after) => after > index && candidate === `${indent}</div>`);
		return end > index ? [[index + 1, end + 1] as [number, number]] : [];
	});
}

describe("conditional notices on confirmation surfaces", () => {
	it.each(SURFACES)(
		"$file keeps every conditional notice in a slot, apart from its listed exceptions",
		({ file, slots, pending }) => {
			const source = readFileSync(resolve(TERMINAL_SRC, file), "utf8");
			const ranges = slots.flatMap((marker) => {
				const found = slotRanges(source, marker);
				expect(found, `${file} renders its ${marker}`).toHaveLength(1);
				return found;
			});
			for (const [start, end] of ranges) {
				const slotLine = source.split("\n")[start - 1] ?? "";
				expect(slotLine, `${file} slot is a grid`).toMatch(/className="grid"/);
				expect(end).toBeGreaterThan(start);
			}
			const outside = conditionalNotices(source).filter(
				({ line }) => !ranges.some(([start, end]) => line > start && line < end),
			);
			const counts = new Map<string, number>();
			for (const { condition } of outside) counts.set(condition, (counts.get(condition) ?? 0) + 1);
			expect(Object.fromEntries(counts), file).toEqual(
				Object.fromEntries(pending.map(({ notice, count }) => [notice, count])),
			);
			for (const { reason } of pending) expect(reason.length).toBeGreaterThan(20);
		},
	);

	it("stacks each slot's children in one grid cell, so the slot keeps the height of its tallest child", () => {
		const reverse = readFileSync(resolve(TERMINAL_SRC, SURFACES[0].file), "utf8");
		const [[start, end]] = slotRanges(reverse, "data-reverse-notice-slot");
		const slot = reverse.split("\n").slice(start, end).join("\n");
		expect(slot.match(/col-start-1 row-start-1/g)).toHaveLength(2);
		expect(slot).toMatch(/role="note"[\s\S]*notice && "invisible"/);

		const swap = readFileSync(resolve(TERMINAL_SRC, SURFACES[1].file), "utf8");
		expect(swap).toMatch(/className=\{cn\("col-start-1 row-start-1 min-w-0", !active && "invisible"\)\}/);
		const [[swapStart, swapEnd]] = slotRanges(swap, "data-swap-warning-slot");
		const swapSlot = swap.split("\n").slice(swapStart, swapEnd).join("\n");
		expect(swapSlot.match(/<SwapWarning warning="/g)).toHaveLength(6);
	});
});
