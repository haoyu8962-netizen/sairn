import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
	POSITION_TABLE_COLUMNS,
	POSITION_TABLE_MIN_WIDTH,
	positionTableBodyClass,
	positionTableCellClass,
	positionTableHeadClass,
	positionTableInlineActionClass,
	positionTableRowClass,
	positionTableStickyActionsCellClass,
	positionTableStickyActionsHeadClass,
} from "@/components/trade/positions/position-table-styles";
import {
	positionsPanelRowHoverClass,
	positionsPanelRowStripeClass,
} from "@/components/trade/positions/positions-panel-table-styles";
import { cn } from "@/lib/cn";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const UI_GLOBALS_SOURCE = readFileSync(resolve(TEST_DIR, "../../../../..", "packages/ui/src/globals.css"), "utf8");

function readPositionSource(file: string): string {
	return readFileSync(resolve(TEST_DIR, "../..", `components/trade/positions/${file}`), "utf8");
}

function readMobilePositionSource(file: string): string {
	return readFileSync(resolve(TEST_DIR, "../..", `components/trade/mobile/${file}`), "utf8");
}

const POSITIONS_PANEL_SOURCE = readPositionSource("positions-panel.tsx");
const POSITIONS_TAB_SOURCE = readPositionSource("positions-tab.tsx");
const CLOSE_ALL_ACTION_SOURCE = readFileSync(
	resolve(TEST_DIR, "../../hooks/trade/use-position-close-all-action.ts"),
	"utf8",
);
const POSITION_ROW_SOURCE = readPositionSource("position-row.tsx");
const POSITION_ACTIONS_SOURCE = readPositionSource("position-inline-actions.tsx");
const POSITION_MARKET_CLOSE_MODAL_SOURCE = readPositionSource("position-market-close-modal.tsx");
const POSITION_LIMIT_CLOSE_MODAL_SOURCE = readPositionSource("position-limit-close-modal.tsx");
const POSITION_CLOSE_ALL_MODAL_SOURCE = readPositionSource("position-close-all-modal.tsx");
const MOBILE_POSITION_CARD_SOURCE = readMobilePositionSource("mobile-position-card.tsx");
const COLLATERAL_AMOUNT_SOURCE = readFileSync(resolve(TEST_DIR, "../trade/collateral-amount.ts"), "utf8");
const SCROLL_AREA_SOURCE = readFileSync(resolve(TEST_DIR, "../..", "components/ui/scroll-area.tsx"), "utf8");
const UI_BUTTON_SOURCE = readFileSync(resolve(TEST_DIR, "../../../../..", "packages/ui/src/button.tsx"), "utf8");

describe("positions table visual contract", () => {
	it("uses the compact official-style hierarchy with a sticky table header", () => {
		expect(positionTableHeadClass).toContain("sticky top-0");
		expect(positionTableHeadClass).toContain("h-[33px]");
		expect(positionTableHeadClass).toContain("text-2xs");
		expect(positionTableHeadClass).toContain("font-semibold");
		expect(positionTableHeadClass).not.toContain("overflow-hidden");
		expect(positionTableCellClass).toContain("h-14");
		expect(positionTableCellClass).not.toContain("overflow-hidden");
		expect(positionTableCellClass).toContain("whitespace-nowrap");
		expect(positionTableCellClass).toContain("leading-4");
		expect(positionTableBodyClass).toContain("[&_tr]:border-0");
		expect(POSITIONS_TAB_SOURCE).toContain('containerClassName="overflow-visible"');
		expect(POSITIONS_TAB_SOURCE).toContain("table-fixed w-full");
		expect(POSITIONS_TAB_SOURCE).toContain("style={{ minWidth: POSITION_TABLE_MIN_WIDTH }}");
		expect(POSITIONS_TAB_SOURCE).toContain("<colgroup>");
		expect(POSITIONS_TAB_SOURCE).not.toContain("positionsPanelTableCaptionRowClass");
	});

	it("uses the official-density fixed eleven-column geometry", () => {
		expect(POSITION_TABLE_MIN_WIDTH).toBe(1380);
		expect(POSITION_TABLE_COLUMNS.map(({ id, width }) => [id, width])).toEqual([
			["market", 150],
			["size", 112],
			["positionValue", 132],
			["entryPrice", 106],
			["markPrice", 106],
			["pnl", 144],
			["liquidation", 104],
			["tpsl", 100],
			["margin", 116],
			["funding", 78],
			["actions", 232],
		]);
		expect(POSITION_TABLE_COLUMNS.reduce((total, column) => total + column.width, 0)).toBe(POSITION_TABLE_MIN_WIDTH);
		expect(POSITION_ROW_SOURCE).not.toContain("truncate");
		expect(POSITION_ROW_SOURCE).toContain("<AssetBadge");
		expect(POSITION_ROW_SOURCE).toContain("{directionLabel} · {p.leverage.value}x");
		expect(POSITION_ROW_SOURCE).toContain("{p.dex}");
	});

	it("uses eleven independent semantic position columns", () => {
		expect(POSITIONS_TAB_SOURCE.match(/<TableHead\b/g)).toHaveLength(11);
		expect(POSITION_ROW_SOURCE.match(/<TableCell\b/g)).toHaveLength(10);
		expect(POSITION_ROW_SOURCE.match(/<TableHead\b/g)).toHaveLength(1);
		expect(POSITION_ROW_SOURCE).toMatch(/<TableHead\s+scope="row"/u);
		expect(POSITIONS_TAB_SOURCE).toContain("{t`Size`}");
		expect(POSITIONS_TAB_SOURCE).toContain("{t`Position Value`}");
		expect(POSITIONS_TAB_SOURCE).toContain("{t`Entry Price`}");
		expect(POSITIONS_TAB_SOURCE).toContain("{t`Mark Price`}");
		expect(POSITIONS_TAB_SOURCE).not.toContain("{t`Size`} / {t`Position Value`}");
		expect(POSITIONS_TAB_SOURCE).not.toContain("{t`Entry Price`} / {t`Mark Price`}");
		expect(POSITION_ROW_SOURCE).toContain("title={sizeDisplay}");
		expect(POSITION_ROW_SOURCE).toContain("title={positionValueDisplay}");
		expect(POSITION_ROW_SOURCE).toContain("title={entryPriceDisplay}");
		expect(POSITION_ROW_SOURCE).toContain("title={markPriceDisplay}");
		expect(POSITION_ROW_SOURCE).toContain('cn("block text-[13px] font-semibold", sideClass)');
		expect(POSITIONS_TAB_SOURCE).toContain("{t`Liquidation Price`}");
		expect(POSITIONS_TAB_SOURCE).not.toContain("{t`Margin Ratio`}");
		expect(POSITION_ROW_SOURCE).toContain("liqIsNear");
		expect(POSITION_ROW_SOURCE).not.toContain("riskFill");
	});

	it("keeps the positions workspace focused on position rows without a duplicate account summary", () => {
		expect(POSITIONS_TAB_SOURCE).not.toContain('data-testid="positions-summary-bar"');
		expect(POSITIONS_TAB_SOURCE).not.toContain("getTotalPositionUnrealizedPnl");
		expect(POSITIONS_TAB_SOURCE).not.toContain("accountSummary");
		expect(POSITIONS_PANEL_SOURCE).not.toContain("positionsAccountSummary");
		expect(POSITIONS_TAB_SOURCE).not.toContain("Account Equity");
		expect(POSITIONS_TAB_SOURCE).not.toContain("Maintenance Margin Ratio");
		expect(POSITIONS_TAB_SOURCE).toContain("usePositionCloseAllAction()");
		expect(POSITIONS_TAB_SOURCE).not.toContain("PositionCloseAllController");
		expect(POSITIONS_TAB_SOURCE).toContain("Close All Positions");
		expect(CLOSE_ALL_ACTION_SOURCE).toContain("candidates: positions.map");
		expect(POSITIONS_TAB_SOURCE).toContain("focusableWhenDisabled");
		expect(POSITIONS_TAB_SOURCE).not.toContain("getToolbarAccountMarginRatio");
	});

	it("keeps Close All readiness independent from the incremental fast mark stream", () => {
		expect(CLOSE_ALL_ACTION_SOURCE).not.toContain("useMarketsInfo");
		expect(CLOSE_ALL_ACTION_SOURCE).not.toContain("markPx:");
		expect(CLOSE_ALL_ACTION_SOURCE).toContain("Close all is unavailable until every position market has loaded.");
	});

	it("scrolls the rows through the shared scrollbar-free ScrollArea", () => {
		expect(POSITIONS_TAB_SOURCE).toContain('import { ScrollArea } from "@/components/ui/scroll-area";');
		expect(POSITIONS_TAB_SOURCE).toContain("[&_[data-slot=scroll-area-viewport]]:overscroll-x-none");
		expect(POSITIONS_TAB_SOURCE).not.toContain("scroll-area-scrollbar");
		expect(POSITIONS_TAB_SOURCE).not.toContain("ScrollBar");
	});

	it("keeps position identity and financial values visible without compact-number loss", () => {
		expect(POSITIONS_TAB_SOURCE).toContain("Position Value");
		expect(POSITIONS_TAB_SOURCE).toContain('context: "Cumulative position funding"');
		expect(POSITION_ROW_SOURCE).toContain("formatQuoteAmount(p.positionValue, quoteSymbol");
		expect(POSITION_ROW_SOURCE).toContain('style: "decimal"');
		expect(POSITION_ROW_SOURCE).toContain("formatCollateralAmount(p.unrealizedPnl, quoteSymbol");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("formatCollateralAmount(p.unrealizedPnl, quoteSymbol");
		expect(COLLATERAL_AMOUNT_SOURCE).toContain('currencyDisplay: "narrowSymbol"');
		expect(COLLATERAL_AMOUNT_SOURCE.match(/compact: false/g)).toHaveLength(2);
		expect(POSITION_ROW_SOURCE).not.toContain(".toNumber()");
		expect(POSITION_ROW_SOURCE).not.toContain("Math.abs(");
		expect(MOBILE_POSITION_CARD_SOURCE).not.toContain(".toNumber()");
		expect(MOBILE_POSITION_CARD_SOURCE).not.toContain("Math.abs(");
	});

	it("provides header help and switches PNL percentage modes through the Big.js domain metric", () => {
		expect(POSITIONS_TAB_SOURCE.match(/<Tooltip\b/g)).toHaveLength(5);
		expect(POSITIONS_TAB_SOURCE).toContain("border-dotted");
		expect(POSITIONS_PANEL_SOURCE).toContain('useState<PositionPnlMode>("roe")');
		expect(POSITIONS_PANEL_SOURCE).toContain("pnlMode={positionPnlMode}");
		expect(POSITIONS_PANEL_SOURCE).toContain("onPnlModeChange={setPositionPnlMode}");
		expect(POSITIONS_PANEL_SOURCE).toContain('import type { PositionPnlMode } from "./position-row";');
		expect(POSITIONS_TAB_SOURCE).not.toContain("useState<PositionPnlMode>");
		expect(POSITIONS_TAB_SOURCE).toContain('onPnlModeChange(pnlMode === "roe" ? "priceChange" : "roe")');
		expect(POSITIONS_TAB_SOURCE).toContain("pnlMode={pnlMode}");
		expect(POSITION_ROW_SOURCE).toContain("getToolbarPositionChangeRatio");
		expect(POSITION_ROW_SOURCE).toContain('pnlMode === "roe" ? roeDisplay : formatPercent(priceChangeRatio, 1)');
	});

	it("uses non-striped rows and synchronous hover backgrounds", () => {
		const rowClassTokens = positionsPanelRowHoverClass.split(/\s+/);

		expect(positionsPanelRowHoverClass).toContain("bg-fill-hover");
		expect(positionsPanelRowHoverClass).not.toContain(":has(");
		expect(UI_GLOBALS_SOURCE).toContain("@custom-variant hover");
		expect(UI_GLOBALS_SOURCE).toContain("@media (hover: hover)");
		expect(rowClassTokens).not.toContain("transition-colors");
		expect(rowClassTokens).not.toContain("transition-all");
		expect(rowClassTokens.some((token) => token.includes("background-color"))).toBe(false);
		expect(positionsPanelRowStripeClass).toBe("");
	});

	it("keys desktop positions by their dex and coin identity", () => {
		expect(POSITIONS_TAB_SOURCE).toMatch(/key=\{`\$\{p\.dex\}:\$\{p\.coin\}`\}/);
		expect(POSITIONS_TAB_SOURCE).not.toContain("key={p.coin}");
	});

	it("places direction and market filters beside the active positions tab", () => {
		expect(POSITIONS_PANEL_SOURCE).toContain("<PositionFilterToolbar");
		expect(POSITIONS_PANEL_SOURCE).toContain("direction={positionDirectionFilter}");
		expect(POSITIONS_PANEL_SOURCE).toContain("market={positionMarketFilter}");
		expect(POSITIONS_PANEL_SOURCE).toContain("positionsCount !== null");
		expect(POSITIONS_PANEL_SOURCE).toContain("hasAllDexsSnapshot && !positionsLoading");
		expect(POSITIONS_PANEL_SOURCE).toContain("ordersEvent !== undefined");
		expect(POSITIONS_PANEL_SOURCE).toContain("twapStatesEvent !== undefined");
	});

	it("shows limit, market, and reverse as direct row actions without a duplicate overflow menu", () => {
		expect(positionTableInlineActionClass).toContain("h-[26px]");
		expect(positionTableInlineActionClass).toContain("text-market-close-success");
		expect(POSITION_ACTIONS_SOURCE).toContain("onClick={handleMarketClose}");
		expect(POSITION_ACTIONS_SOURCE).toContain("onClick={handleLimitClose}");
		expect(POSITION_ACTIONS_SOURCE).toContain("onClick={handleReverse}");
		expect(POSITION_ACTIONS_SOURCE).not.toContain("<Dropdown");
		expect(POSITION_ACTIONS_SOURCE).toContain(
			`t({ message: \`Limit Close ${"$"}{displayName}\`, context: "Position row action" })`,
		);
		expect(POSITION_ACTIONS_SOURCE).toContain(
			`t({ message: \`Market Close ${"$"}{displayName}\`, context: "Position row action" })`,
		);
		expect(POSITION_ACTIONS_SOURCE).toContain(
			`t({ message: \`Reverse ${"$"}{displayName} position\`, context: "Position row action" })`,
		);
		expect(POSITION_ROW_SOURCE).toContain("displayName={displayName}");
		expect(POSITION_ACTIONS_SOURCE).toContain('context: "Order type"');
		expect(POSITION_ACTIONS_SOURCE).toContain('context: "Position action"');
		expect(POSITION_ROW_SOURCE).toContain("onClick={handleAdjustMargin}");
		expect(POSITION_ROW_SOURCE).toContain("onClick={handleOpenTpSl}");
		expect(POSITION_ROW_SOURCE).toContain("<PositionInlineActions");
		expect(POSITION_ROW_SOURCE).not.toContain("title={marginDisplay}");
		expect(POSITIONS_TAB_SOURCE).not.toContain("title={closeAllUnavailableReason");
	});

	it("does not animate destructive action colors while live safety gates change", () => {
		for (const source of [
			POSITION_MARKET_CLOSE_MODAL_SOURCE,
			POSITION_LIMIT_CLOSE_MODAL_SOURCE,
			POSITION_CLOSE_ALL_MODAL_SOURCE,
		]) {
			expect(source).toMatch(/className="[^"]*!transition-none[^"]*data-disabled:!bg-market-close-danger-disabled/);
			expect(source).not.toContain("!transition-[background-color]");
		}
	});

	it("pins the Actions column to the inline end on an opaque surface that follows the row hover", () => {
		const head = cn(positionTableHeadClass).split(/\s+/);
		const corner = cn(positionTableHeadClass, positionTableStickyActionsHeadClass).split(/\s+/);
		const cell = cn(positionTableCellClass).split(/\s+/);
		const stickyCell = cn(positionTableCellClass, "pe-5", positionTableStickyActionsCellClass).split(/\s+/);
		const zIndex = (tokens: readonly string[]) => {
			const values = tokens.filter((token) => /^z-\d+$/u.test(token)).map((token) => Number(token.slice(2)));
			expect(values).toHaveLength(1);
			return values[0];
		};
		const group = positionTableRowClass.replace(/^group\//u, "");

		expect(positionTableRowClass).toMatch(/^group\/[a-z-]+$/u);
		expect(corner).toEqual(expect.arrayContaining(["sticky", "top-0", "end-0", "bg-surface", "text-end"]));
		expect(corner).not.toContain("text-right");
		expect(stickyCell).toEqual(
			expect.arrayContaining([
				"sticky",
				"end-0",
				"bg-surface",
				`group-hover/${group}:bg-linear-to-r`,
				`group-hover/${group}:from-fill-hover`,
				`group-hover/${group}:to-fill-hover`,
			]),
		);
		expect(positionsPanelRowHoverClass).toContain("hover:bg-fill-hover");
		expect(cell).not.toContain("sticky");
		expect(zIndex(stickyCell)).toBeLessThan(zIndex(head));
		expect(zIndex(head)).toBeLessThan(zIndex(corner));
		for (const tokens of [head, corner, cell, stickyCell]) {
			expect(tokens.filter((token) => /(?:^|:)(?:left|right)-/u.test(token))).toEqual([]);
			expect(tokens.filter((token) => /^z-\[/u.test(token))).toEqual([]);
		}
		expect(stickyCell.filter((token) => token.includes("transition"))).toEqual([]);

		const tabHeads = POSITIONS_TAB_SOURCE.split(/<TableHead\b/u).slice(1);
		expect(tabHeads).toHaveLength(11);
		expect(tabHeads.filter((head) => head.includes("positionTableStickyActionsHeadClass"))).toHaveLength(1);
		expect(tabHeads[10]).toContain("cn(positionTableHeadClass, positionTableStickyActionsHeadClass");
		const rowCells = POSITION_ROW_SOURCE.split("<TableCell").slice(1);
		expect(rowCells.filter((rowCell) => rowCell.includes("positionTableStickyActionsCellClass"))).toHaveLength(1);
		expect(rowCells.at(-1)).toContain("positionTableStickyActionsCellClass");
		expect(POSITION_ROW_SOURCE).toContain("positionTableRowClass");
		expect(POSITION_TABLE_COLUMNS.at(-1)?.id).toBe("actions");
	});

	it("opens each row tooltip away from the sticky Actions column", () => {
		expect(POSITION_ROW_SOURCE).toContain('import { useDirection } from "@base-ui/react/direction-provider";');
		expect(POSITION_ROW_SOURCE.match(/\buseDirection\b/gu)).toHaveLength(2);
		expect(POSITION_ROW_SOURCE).toContain('const inlineStartSide = useDirection() === "rtl" ? "right" : "left";');
		expect(POSITION_ROW_SOURCE.match(/<Tooltip\b[^>]*>/gu)).toEqual([
			'<Tooltip content={t`Share PNL`} side="top" align="end">',
			"<Tooltip content={tpSlLabels.tooltip} side={inlineStartSide}>",
			"<Tooltip content={t`Adjust Margin`} side={inlineStartSide}>",
		]);
	});

	it("keeps a focused position control and its focus outline clear of the sticky cells and of the viewport's edges", () => {
		const headerHeight = Number(/(?:^|\s)h-\[(\d+)px\]/u.exec(positionTableHeadClass)?.[1]);
		const actionsWidth = POSITION_TABLE_COLUMNS.find((column) => column.id === "actions")?.width ?? Number.NaN;
		const focusClassLists = [
			positionTableInlineActionClass,
			...[POSITION_ROW_SOURCE, POSITIONS_TAB_SOURCE, UI_BUTTON_SOURCE].flatMap((source) =>
				[...source.matchAll(/"([^"]*focus-visible:[^"]*)"/gu)].map((match) => match[1] ?? ""),
			),
		];
		const outlineReaches = focusClassLists.map((classes) => {
			const width = /(?:^|\s)focus-visible:outline-(\d+)(?:\s|$)/u.exec(classes)?.[1];
			const offset = /(?:^|\s)focus-visible:outline-offset-(\d+)(?:\s|$)/u.exec(classes)?.[1];
			return width === undefined ? 0 : Number(width) + Number(offset ?? 0);
		});
		const outlineReach = Math.max(...outlineReaches);
		const head = cn(positionTableHeadClass).split(/\s+/);
		const corner = cn(positionTableHeadClass, positionTableStickyActionsHeadClass).split(/\s+/);
		const cell = cn(positionTableCellClass).split(/\s+/);
		const stickyCell = cn(positionTableCellClass, "pe-5", positionTableStickyActionsCellClass).split(/\s+/);
		const topMargin = `[&_button]:scroll-mt-[${headerHeight + outlineReach}px]`;
		const endMargin = `[&_button]:scroll-me-[${actionsWidth + outlineReach}px]`;
		const bottomMargin = `[&_button]:scroll-mb-[${outlineReach}px]`;
		const startMargin = `[&_button]:scroll-ms-[${outlineReach}px]`;
		const margins = [topMargin, endMargin, bottomMargin, startMargin];

		expect(headerHeight).toBe(33);
		expect(actionsWidth).toBe(232);
		expect(focusClassLists.length).toBeGreaterThan(5);
		expect(outlineReach).toBe(4);
		expect(cell).toEqual(expect.arrayContaining(margins));
		expect(stickyCell).toEqual(
			expect.arrayContaining([topMargin, bottomMargin, startMargin, "[&_button]:scroll-me-0"]),
		);
		expect(stickyCell).not.toContain(endMargin);
		expect(head).toEqual(expect.arrayContaining([endMargin, startMargin]));
		expect(head.filter((token) => /scroll-m[tb]/u.test(token))).toEqual([]);
		expect(corner).toEqual(expect.arrayContaining([startMargin, "[&_button]:scroll-me-0"]));
		expect(corner).not.toContain(endMargin);
		for (const tokens of [head, corner, cell, stickyCell]) {
			expect(tokens.filter((token) => /scroll-m/u.test(token) && !margins.includes(token))).toEqual(
				tokens.includes("[&_button]:scroll-me-0") ? ["[&_button]:scroll-me-0"] : [],
			);
		}
		expect(POSITIONS_TAB_SOURCE).toContain("onFocus={revealKeyboardFocusedControl}");
	});

	it("draws the table's keyboard focus ring above the sticky header and Actions column", () => {
		const ringClasses =
			/data-slot="scroll-area-focus-ring"[^>]*className="([^"]+)"/u.exec(SCROLL_AREA_SOURCE)?.[1] ?? "";
		const ring = ringClasses.split(/\s+/);
		const corner = cn(positionTableHeadClass, positionTableStickyActionsHeadClass).split(/\s+/);
		const zIndex = (tokens: readonly string[]) => Number(tokens.find((token) => /^z-\d+$/u.test(token))?.slice(2));

		expect(ring).toEqual(expect.arrayContaining(["absolute", "inset-0", "pointer-events-none"]));
		expect(zIndex(ring)).toBeGreaterThan(zIndex(corner));
		expect(POSITIONS_TAB_SOURCE).toContain('import { ScrollArea } from "@/components/ui/scroll-area";');
	});

	it("keeps the edge cue of the sticky Actions column pending an operator decision", () => {
		expect(POSITIONS_TAB_SOURCE).not.toContain("data-overflow-x");
		expect(POSITIONS_TAB_SOURCE).not.toContain("overflow-x-end");
		expect(POSITION_TABLE_COLUMNS.find((column) => column.id === "funding")?.width).toBe(78);
	});

	// Close All Positions is 26px tall and draws the Button primitive's outline, which reaches 4px on each side, so it
	// needs 34px in a 33px header: the viewport's top edge trims under a pixel of the ring's top line (0.8px measured in
	// Chromium). The header does not scroll vertically, so no reveal can change this. It is the same on origin/main, and
	// making room (a shorter button, a taller header or a tighter ring) is a design decision (docs/layout-integrity.md).
	it("keeps the Close All Positions focus outline, 1px taller than the header, pending an operator decision", () => {
		const headerHeight = Number(/(?:^|\s)h-\[(\d+)px\]/u.exec(positionTableHeadClass)?.[1]);
		const closeAllClasses = /className="(h-\[\d+px\] min-h-0 max-w-full[^"]*)"/u.exec(POSITIONS_TAB_SOURCE)?.[1] ?? "";
		const closeAllHeight = Number(/^h-\[(\d+)px\]/u.exec(closeAllClasses)?.[1]);

		expect(UI_BUTTON_SOURCE).toContain("focus-visible:outline-2 focus-visible:outline-offset-2");
		expect(closeAllClasses).toContain("focus-visible:!outline-market-close-focus");
		expect(closeAllClasses).not.toMatch(/outline-offset|focus-visible:outline-\d/u);
		expect(closeAllHeight + 2 * (2 + 2) - headerHeight).toBe(1);
	});

	it("keeps a closing row's inline actions focusable and inert without a hover fill", () => {
		const tokens = positionTableInlineActionClass.split(/\s+/);

		expect(tokens).toEqual(
			expect.arrayContaining([
				"not-aria-disabled:hover:bg-market-close-hover",
				"not-aria-disabled:hover:text-market-close-fg",
				"aria-disabled:cursor-not-allowed",
				"aria-disabled:text-market-close-subtle",
				"aria-disabled:opacity-50",
			]),
		);
		expect(tokens.filter((token) => token.startsWith("hover:"))).toEqual([]);
		expect(POSITION_ACTIONS_SOURCE).toContain("aria-disabled={isRowClosing || undefined}");
		expect(POSITION_ACTIONS_SOURCE).not.toContain("disabled={!canClose || isRowClosing}");
		expect(POSITION_ACTIONS_SOURCE).not.toContain("disabled={!canReverse || isRowClosing}");
	});

	it("uses the official mobile disclosure card structure without internal cell dividers", () => {
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("<MobileDisclosureHeader");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("grid-cols-3");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("grid-cols-[minmax(min-content,1fr)_minmax(min-content,1fr)_16px]");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain(
			"@position-card-one-row/position-card:grid-cols-[minmax(min-content,1fr)_minmax(min-content,1fr)_minmax(min-content,1.25fr)_16px]",
		);
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("rounded-[14px]");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("border-market-close-stroke-card");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("bg-surface");
		expect(MOBILE_POSITION_CARD_SOURCE).not.toContain("bg-modal");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain('context: "Cumulative position funding"');
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("formatQuoteAmount(p.positionValue, quoteSymbol");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("t`Entry Price`");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("t`Mark Price`");
		expect(MOBILE_POSITION_CARD_SOURCE).toContain("t`Liquidation Price`");
		expect(MOBILE_POSITION_CARD_SOURCE).not.toContain('d="M3.5 10 8 5.5l4.5 4.5"');
		expect(MOBILE_POSITION_CARD_SOURCE).not.toContain("aria-controls={detailsId}");
		expect(MOBILE_POSITION_CARD_SOURCE).not.toContain("divide-x");
		expect(MOBILE_POSITION_CARD_SOURCE).not.toContain("Margin · Iso");
	});
});
