import { expect, type Page, test } from "@playwright/test";
import { findLayoutIntegrityIssues, type LayoutIntegrityException } from "./layout-integrity";

const fixtures = [
	{ view: "desktop", width: 280, height: 677, prefix: "orderbook", rowHeight: 23, gap: 2 },
	{ view: "compact", width: 164, height: 425, prefix: "compact-orderbook", rowHeight: 24, gap: 4 },
	{ view: "split", width: 390, height: 425, prefix: "split-orderbook", rowHeight: 23, gap: 2 },
] as const;

for (const fixture of fixtures) {
	test(`${fixture.view} fills resized ladders with complete, selectable price text`, async ({ page }) => {
		await page.goto("/orderbook-layout.html");
		await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
		for (const height of [fixture.height, fixture.height - 0.5, fixture.height + 25, 1000, fixture.height - 1]) {
			await page.evaluate((options) => window.setOrderbookLayoutFixture(options), { ...fixture, height });
			for (const mode of fixture.view === "compact" ? ["both", "asks", "bids"] : ["both"]) {
				if (fixture.view === "compact") await page.locator(`button[data-mode="${mode}"]`).click();
				await expect
					.poll(async () =>
						page.evaluate(
							({ prefix, rowHeight, gap, mode }) => {
								const sides = mode === "both" ? ["asks", "bids"] : [mode];
								return sides.flatMap((side) => {
									const ladder = document.querySelector<HTMLElement>(`[data-slot="${prefix}-${side}"]`);
									if (!ladder) return ["missing ladder"];
									const bounds = ladder.getBoundingClientRect();
									const children = [...ladder.children] as HTMLElement[];
									const rects = children.map((child) => child.getBoundingClientRect()).sort((a, b) => a.top - b.top);
									const first = rects[0];
									const last = rects.at(-1);
									if (!first || !last) return ["missing rows"];
									const failures: string[] = [];
									if (bounds.width <= 0) failures.push("invisible ladder");
									if (Math.abs(first.top - bounds.top) > 1 || Math.abs(last.bottom - bounds.bottom) > 1)
										failures.push("unfilled edge");
									if (rects.length !== Math.floor((bounds.height + gap) / (rowHeight + gap)))
										failures.push("incorrect complete-row count");
									if (rects.some((rect) => rect.height < rowHeight - 0.1)) failures.push("unreadable row height");
									if (rects.some((rect) => rect.top < bounds.top - 0.1 || rect.bottom > bounds.bottom + 0.1))
										failures.push("clipped row");
									if (rects.some((rect) => Math.abs(rect.height - first.height) > 0.1))
										failures.push("unequal row heights");
									if (rects.slice(1).some((rect, index) => Math.abs(rect.top - rects[index].bottom - gap) > 0.1))
										failures.push("stretched gap");
									for (const button of ladder.querySelectorAll<HTMLButtonElement>("button")) {
										const rect = button.getBoundingClientRect();
										if (button.disabled || getComputedStyle(button).visibility !== "visible")
											failures.push("complete price unavailable");
										const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
										let node = walker.nextNode();
										while (node) {
											if (node.textContent?.trim()) {
												const range = document.createRange();
												range.selectNodeContents(node);
												const text = range.getBoundingClientRect();
												if (
													text.height <= 0 ||
													text.top < Math.max(bounds.top, rect.top) - 0.1 ||
													text.bottom > Math.min(bounds.bottom, rect.bottom) + 0.1
												)
													failures.push(`clipped text: ${node.textContent}`);
											}
											node = walker.nextNode();
										}
									}
									const anchor =
										prefix !== "split-orderbook" && side === "asks"
											? last.bottom - bounds.bottom
											: first.top - bounds.top;
									if (Math.abs(anchor) > 1) failures.push("best price moved from anchor");
									return failures;
								});
							},
							{ ...fixture, mode },
						),
					)
					.toEqual([]);
			}
		}
		await expect(page.locator(`[data-slot^="${fixture.prefix}-"] button:disabled`)).toHaveCount(0);

		const enabled = page.locator(`[data-slot="${fixture.prefix}-bids"] button:enabled`).first();
		await enabled.click();
		await expect.poll(() => page.evaluate(() => window.getOrderbookLayoutSelectedPrice())).toBe("99");
		const edge = page.locator(`[data-slot="${fixture.prefix}-bids"] button:enabled`).last();
		await edge.focus();
		await edge.press("Enter");
		const selected = await page.evaluate(() => window.getOrderbookLayoutSelectedPrice());
		expect(selected).not.toBeNull();
		const displayedPrice = (await edge.getAttribute("aria-label"))?.match(/Use ([\d.]+) as limit price/u)?.[1];
		expect(displayedPrice).toBeDefined();
		expect(Number(displayedPrice)).toBe(Number(selected));
	});
}

test("desktop refresh and recovery keep pending ladders quiet and stable", async ({ page }) => {
	await page.goto("/orderbook-layout.html");
	await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
	await page.evaluate(() =>
		window.setOrderbookLayoutFixture({ view: "desktop", height: 677, width: 280, pending: true }),
	);
	const spread = page.locator('[data-slot="orderbook-spread"]');
	const asks = page.locator('[data-slot="orderbook-asks"]');
	const bids = page.locator('[data-slot="orderbook-bids"]');
	await expect(page.locator('[aria-busy="true"]')).toHaveCount(1);
	await expect(page.locator("output.sr-only")).toHaveCSS("clip-path", "inset(50%)");
	await expect(asks.locator('[data-slot="orderbook-placeholder-row"]')).not.toHaveCount(0);
	const bounds = await spread.boundingBox();
	for (const state of ["pending", "stale", "error"] as const) {
		await page.evaluate((value) => window.setOrderbookHoverUnavailable(value), state);
		await expect(asks).toHaveText("");
		await expect(bids).toHaveText("");
		await expect(page.locator("[data-orderbook-side-container] button")).toHaveCount(0);
		expect(await page.locator(".orderbook-panel-container").innerText()).not.toMatch(
			/Failed to load order book|No orders/,
		);
		expect(await spread.boundingBox()).toEqual(bounds);
		await page.evaluate(() => window.publishOrderbookHoverSnapshot());
		await expect(asks.locator("button:enabled").first()).toBeVisible();
		await expect(bids.locator("button:enabled").first()).toBeVisible();
		expect(await spread.boundingBox()).toEqual(bounds);
	}
});

test("compact pending and sparse books preserve the midpoint and footer", async ({ page }) => {
	await page.goto("/orderbook-layout.html");
	await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
	await page.evaluate(() =>
		window.setOrderbookLayoutFixture({ view: "compact", height: 425, width: 164, pending: true }),
	);
	await expect(page.locator('[data-slot="orderbook-skeleton-row"]')).toHaveCount(10);
	const mid = page.locator('[data-slot="compact-orderbook-mid"]');
	const bounds = await mid.boundingBox();
	const footer = page.locator('button[data-mode="both"]');
	const footerBounds = await footer.boundingBox();
	await page.evaluate(() => window.setOrderbookLayoutFixture({ view: "compact", height: 425, width: 164, depth: 2 }));
	await expect(page.locator('[data-slot="orderbook-placeholder-row"]')).toHaveCount(6);
	await expect(page.locator('[data-slot="compact-orderbook-row-position"] button')).toHaveCount(4);
	expect(await mid.boundingBox()).toEqual(bounds);
	expect(await footer.boundingBox()).toEqual(footerBounds);
	await page.evaluate(() => window.setOrderbookLayoutFixture({ view: "compact", height: 425, width: 164, depth: 0 }));
	await expect(page.locator('[data-slot="orderbook-placeholder-row"]')).toHaveCount(10);
	expect(await mid.boundingBox()).toEqual(bounds);
	expect(await footer.boundingBox()).toEqual(footerBounds);
});

async function mobileRowAnchors(page: Page, pending: boolean) {
	return page.locator("[data-orderbook-side-container]:visible").evaluateAll((sides, pending) => {
		function textBounds(cell: Element) {
			const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode();
			if (!text) throw new Error("Missing displayed book value");
			const range = document.createRange();
			range.selectNodeContents(text);
			return range.getBoundingClientRect();
		}
		return sides.flatMap((side) => {
			const rtl = getComputedStyle(side).direction === "rtl";
			const selector = pending ? '[data-slot="orderbook-skeleton-row"]' : "button[data-orderbook-price]";
			return Array.from(side.querySelectorAll(selector), (row) => {
				const cells = pending ? row.children : row.lastElementChild?.children;
				if (!cells || cells.length !== 2) throw new Error("Expected two book columns");
				const first = pending ? cells[0].getBoundingClientRect() : textBounds(cells[0]);
				const second = pending ? cells[1].getBoundingClientRect() : textBounds(cells[1]);
				return {
					start: rtl ? first.right : first.left,
					end: rtl ? second.left : second.right,
					top: row.getBoundingClientRect().top,
				};
			});
		});
	}, pending);
}

for (const [view, mode, locale, groupingLabel] of [
	["compact", "both", "en", "Price precision"],
	["compact", "asks", "en", "Price precision"],
	["compact", "bids", "en", "Price precision"],
	["split", "both", "en", "Price grouping"],
	["compact", "both", "ar", "دقة السعر"],
	["split", "both", "ar", "تجميع الأسعار"],
] as const) {
	test(`mobile ${view} / ${mode} / ${locale} keeps loading bars aligned and grouping disabled until priced`, async ({ page }) => {
		const width = locale === "ar" ? 320 : 390;
		await page.setViewportSize({ width, height: 844 });
		await page.goto("/orderbook-layout.html");
		await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
		const compactWidth = width === 390 ? 154 : 126;
		const options = { view, locale, height: 474, width: view === "compact" ? compactWidth : width };
		await page.evaluate((layout) => window.setOrderbookLayoutFixture(layout), {
			...options,
			pending: true,
			referencePrice: null,
		});
		if (view === "compact") await page.locator(`button[data-mode="${mode}"]`).click();
		const grouping = page.getByRole("button", { name: groupingLabel });
		await expect(grouping).toBeDisabled();
		await grouping.evaluate((el: HTMLButtonElement) => el.click());
		await expect(page.getByRole("menu")).toHaveCount(0);
		await expect(page.locator('[data-slot="orderbook-skeleton-row"]:visible').first()).toBeVisible();
		const skeletons = await mobileRowAnchors(page, true);

		await page.evaluate((layout) => window.setOrderbookLayoutFixture(layout), options);
		await expect(page.locator("button[data-orderbook-price]:visible").first()).toBeVisible();
		const quotes = await mobileRowAnchors(page, false);
		expect(quotes).toHaveLength(skeletons.length);
		for (const [index, quote] of quotes.entries()) {
			expect(Math.abs(quote.start - skeletons[index].start)).toBeLessThan(1);
			expect(Math.abs(quote.end - skeletons[index].end)).toBeLessThan(1);
			expect(quote.top).toBeCloseTo(skeletons[index].top, 1);
		}
		await expect(grouping).toBeEnabled();
		await grouping.click();
		await expect(page.getByRole("menuitem").first()).toBeVisible();
	});
}

const HEADING_LOCALES = [
	"en",
	"zh",
	"zh-TW",
	"ja",
	"ko",
	"vi",
	"id",
	"hi",
	"es",
	"pt",
	"fr",
	"tr",
	"ru",
	"ar",
] as const;
const HEADING_UNITS = [
	{ unit: "BTC", pairName: "BTC-USDC", sizeMode: "base" },
	{ unit: "USDC", pairName: "BTC-USDC", sizeMode: "quote" },
	{ unit: "HYPE", pairName: "HYPE-USDC", sizeMode: "base" },
	{ unit: "FARTCOIN", pairName: "FARTCOIN-USDC", sizeMode: "base" },
] as const;
/** `@container orderbook-panel (max-width: 16.3125rem)` in src/styles.css hides the units at and below this width. */
const UNIT_HIDDEN_MAX_WIDTH = 261;
const HEADING_WIDTHS = [
	240,
	UNIT_HIDDEN_MAX_WIDTH,
	UNIT_HIDDEN_MAX_WIDTH + 0.5,
	UNIT_HIDDEN_MAX_WIDTH + 1,
	263,
	282,
] as const;
const BOOK_HEADINGS = ".orderbook-panel-container .orderbook-grid:has(.orderbook-asset-heading)";
const TRADES_HEADINGS = ".orderbook-panel-container .trades-grid:has(.trades-asset-heading)";

type HeadingPanel = "book" | "trades";
type UnitState = "none" | "hidden" | "complete" | "cut";

/**
 * Heading cells whose unit of at most four letters may be cut, each with its reason. The list is exact:
 * a cell cut without an entry fails, and so does an entry no width cuts any more. An entry with
 * `platforms` counts only where the browser runs on one of them: it is for text drawn in a system
 * font, whose width the fixture cannot pin.
 */
const CUT_UNIT_EXCEPTIONS: readonly {
	locale: (typeof HEADING_LOCALES)[number];
	panel: HeadingPanel;
	column: number;
	unit: string;
	widths: readonly number[];
	platforms?: readonly NodeJS.Platform[];
	reason: string;
}[] = [];

interface HeadingCell {
	column: number;
	text: string;
	unitText: string | null;
	labelComplete: boolean;
	unit: UnitState;
	unitShortBy: number;
}

async function readHeadingCells(page: Page, selector: string): Promise<HeadingCell[] | null> {
	return page.evaluate((headerSelector) => {
		const header = document.querySelector(headerSelector);
		if (!header) return null;
		const rangeRect = (node: Node) => {
			const range = document.createRange();
			range.selectNodeContents(node);
			return range.getBoundingClientRect();
		};
		return [...header.children]
			.filter((cell) => getComputedStyle(cell).display !== "none")
			.map((cell, column) => {
				const box = cell.getBoundingClientRect();
				const unitElement = cell.querySelector<HTMLElement>(".orderbook-asset-heading, .trades-asset-heading");
				const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
				let labelComplete = true;
				let label = "";
				for (let node = walker.nextNode(); node; node = walker.nextNode()) {
					if (!node.textContent?.trim() || unitElement?.contains(node)) continue;
					label += node.textContent;
					const rect = rangeRect(node);
					if (rect.width <= 0 || rect.left < box.left - 0.01 || rect.right > box.right + 0.01) labelComplete = false;
				}
				let unit: "none" | "hidden" | "complete" | "cut" = "none";
				let unitShortBy = 0;
				if (unitElement) {
					const style = getComputedStyle(unitElement);
					if (style.display === "none" || style.visibility !== "visible") unit = "hidden";
					else {
						const natural = rangeRect(unitElement).width;
						const rendered = unitElement.getBoundingClientRect();
						unitShortBy = Math.max(0, natural - rendered.width, rendered.right - box.right, box.left - rendered.left);
						unit =
							rendered.width >= natural - 0.01 && rendered.left >= box.left - 0.01 && rendered.right <= box.right + 0.01
								? "complete"
								: "cut";
					}
				}
				return {
					column,
					text: `${label}${unitElement?.textContent ?? ""}`,
					unitText: unitElement?.textContent ?? null,
					labelComplete: labelComplete && label.trim() !== "",
					unit,
					unitShortBy,
				};
			});
	}, selector);
}

async function showHeadingPanel(page: Page, panel: HeadingPanel) {
	const tab = page.locator('[role="tab"]').nth(panel === "book" ? 0 : 1);
	await tab.click();
	await expect(tab).toHaveAttribute("aria-selected", "true");
}

for (const locale of HEADING_LOCALES) {
	test(`${locale} order book and trade headings keep their labels and short units whole`, async ({ page }) => {
		await page.goto("/orderbook-layout.html");
		await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
		const cut: string[] = [];
		for (const { unit, pairName, sizeMode } of HEADING_UNITS) {
			await page.evaluate((options) => window.setOrderbookLayoutFixture(options), {
				view: "desktop" as const,
				width: 282,
				height: 677,
				locale,
				pairName,
				sizeMode,
			});
			for (const panel of ["book", "trades"] as const) {
				if (panel === "trades" && unit === "USDC") continue;
				const selector = panel === "book" ? BOOK_HEADINGS : TRADES_HEADINGS;
				await showHeadingPanel(page, panel);
				await expect(page.locator(selector)).toContainText(`(${unit})`);
				await page.evaluate(async (headerSelector) => {
					const text = document.querySelector(headerSelector)?.textContent ?? "";
					await document.fonts.load('12px "IBM Plex Sans Variable"', text);
					await document.fonts.ready;
				}, selector);
				expect(
					await page.evaluate(
						(headerSelector) =>
							document.fonts.check('12px "IBM Plex Sans Variable"', document.querySelector(headerSelector)?.textContent ?? ""),
						selector,
					),
				).toBe(true);
				for (const width of HEADING_WIDTHS) {
					await page.evaluate((value) => window.resizeOrderbookHoverFixture(value, 677), width);
					const cells = await readHeadingCells(page, selector);
					expect(
						cells?.map((cell) => cell.unit !== "none"),
						`${panel} ${unit} ${width}px unit nodes`,
					).toEqual(panel === "book" ? [false, true, true] : [false, true, false]);
					const exceptions: LayoutIntegrityException[] = [];
					for (const cell of cells ?? []) {
						const where = `${locale} ${panel} column ${cell.column} (${unit}) ${width}px: ${cell.text}`;
						expect(cell.labelComplete, where).toBe(true);
						if (cell.unit === "none") continue;
						expect(cell.unitText, where).toBe(`(${unit})`);
						if (width <= UNIT_HIDDEN_MAX_WIDTH) {
							expect(cell.unit, where).toBe("hidden");
							continue;
						}
						if (unit.length > 4) {
							expect(cell.unit, where).not.toBe("hidden");
							exceptions.push({
								selector: `${selector} > :nth-child(${cell.column + 1}) :is(.orderbook-asset-heading, .trades-asset-heading)`,
								reason: "a unit longer than four letters shortens itself after the complete label",
							});
							continue;
						}
						if (cell.unit === "cut") {
							cut.push(`${panel} ${cell.column} ${unit} ${width}`);
							console.log(`Cut heading unit on ${process.platform}: ${where}, ${cell.unitShortBy.toFixed(2)}px short`);
							exceptions.push({
								selector: `${selector} > :nth-child(${cell.column + 1}) :is(.orderbook-asset-heading, .trades-asset-heading)`,
								reason: "registered in CUT_UNIT_EXCEPTIONS",
							});
						} else expect(cell.unit, where).toBe("complete");
					}
					expect(
						await findLayoutIntegrityIssues(page, { root: selector, exceptions }),
						`${panel} ${unit} ${width}px`,
					).toEqual([]);
				}
			}
		}
		const expected = CUT_UNIT_EXCEPTIONS.filter(
			(exception) =>
				exception.locale === locale && (!exception.platforms || exception.platforms.includes(process.platform)),
		).flatMap(({ panel, column, unit, widths }) => widths.map((width) => `${panel} ${column} ${unit} ${width}`));
		expect(cut.sort()).toEqual(expected.sort());
	});
}

type FixtureLevel = { n: number; px: string; sz: string };
type FixtureLevels = [FixtureLevel[], FixtureLevel[]];

function ladder(bid: (rank: number) => string, ask: (rank: number) => string, best: string, rest: string): FixtureLevels {
	return [
		Array.from({ length: 20 }, (_, rank) => ({ n: 1, px: bid(rank), sz: rank === 0 ? best : rest })),
		Array.from({ length: 20 }, (_, rank) => ({ n: 1, px: ask(rank), sz: rank === 0 ? best : rest })),
	];
}

/**
 * The data the narrow-width guarantee covers (docs/orderbook-layout.md, 长数值包络). Prices are shown at the
 * snapshot's common precision, so one distant level can pad every price of the book: the long-price scenario puts a
 * single eight-decimal level behind a near-mid spot book. Market kind and szDecimals are real inputs: the shared
 * market stub is rewritten by `installFixtureMarketRoute`. Every expected string is hand-written.
 */
const ENVELOPE_SCENARIOS = [
	{
		name: "long size, base",
		market: { kind: "perp", szDecimals: 2 },
		sizeMode: "base",
		referencePrice: "1234567",
		levels: ladder(
			(rank) => String(1234566 - rank),
			(rank) => String(1234567 + rank),
			"123456789.12",
			"0.01",
		),
		bestAsk: ["1,234,567", "123,456,789.12", "123,456,789.12"],
		bestBid: ["1,234,566", "123,456,789.12", "123,456,789.12"],
	},
	{
		name: "long size, quote",
		market: { kind: "perp", szDecimals: 2 },
		sizeMode: "quote",
		referencePrice: "1234567",
		levels: ladder(
			(rank) => String(1234566 - rank),
			(rank) => String(1234567 + rank),
			"100",
			"0.01",
		),
		bestAsk: ["1,234,567", "123,456,700", "123,456,700"],
		bestBid: ["1,234,566", "123,456,600", "123,456,600"],
	},
	{
		name: "eight-decimal price, quote",
		market: { kind: "spot", szDecimals: 0 },
		sizeMode: "quote",
		referencePrice: "0.00001234",
		levels: ladder(
			(rank) => `0.0000${1233 - rank}`,
			(rank) => `0.0000${1234 + rank}`,
			"10000000000000",
			"1",
		),
		bestAsk: ["0.00001234", "123,400,000", "123,400,000"],
		bestBid: ["0.00001233", "123,300,000", "123,300,000"],
	},
	{
		name: "long common price, quote",
		market: { kind: "spot", szDecimals: 0 },
		sizeMode: "quote",
		referencePrice: "1000.05",
		levels: [
			[
				{ n: 1, px: "1000", sz: "1" },
				{ n: 1, px: "0.00001234", sz: "1000000" },
			],
			[{ n: 1, px: "1000.1", sz: "123444" }],
		],
		bestAsk: ["1,000.10000000", "123,456,344", "123,456,344"],
		bestBid: ["1,000.00000000", "1,000", "1,000"],
	},
] as const satisfies readonly {
	name: string;
	market: { kind: "perp" | "spot"; szDecimals: number };
	sizeMode: "base" | "quote";
	referencePrice: string;
	levels: FixtureLevels;
	bestAsk: readonly string[];
	bestBid: readonly string[];
}[];

type ScenarioName = (typeof ENVELOPE_SCENARIOS)[number]["name"];
const ALL_RANKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
type ValuePair = "price/size" | "size/total" | "price/total";

/**
 * Measured overlaps the guarantee does not cover, each pinned to its width, scenario, side, ranks and pair of values,
 * a cause from ENVELOPE_PENDING_CAUSES and a hand-written maximum (the reading plus 0.5px). The list is exact: an unlisted overlap fails, a listed one that no
 * longer occurs fails, and a listed one that grows past its maximum fails. Listed rows still go through the clipping
 * scan. The geometry is the baseline's (12px numerals, 8px insets, equal columns at 180–279px), restored by the
 * operator's decision of 2026-12-08 「照官方改」; the readings come from that geometry.
 */
/** Why a measured overlap is outside the guarantee; every ENVELOPE_PENDING entry names one of these. */
const ENVELOPE_PENDING_CAUSES = {
	dragged:
		"232 and 211px exist only when the 1100px or 1001px window drags the column boundary to its minimum; at 12px the three values need more than the equal columns give",
	twoColumnEdge:
		"179.5 and 180px sit just above the two-column tier; three equal columns of about 55px cannot hold a nine-digit value",
	equalColumns:
		"261–278px (267px is the 1440px default) keep the baseline's three equal columns with 12px numerals and 8px insets; a nine-digit size and its total need more than a third each",
	regularColumns:
		"above 279px the regular 1fr / 2fr / 2fr columns give the price about 52–57px; unchanged from the baseline",
} as const;

const ENVELOPE_PENDING: readonly {
	width: number;
	scenario: ScenarioName;
	side: "ask" | "bid";
	ranks: readonly number[];
	pair: ValuePair;
	max: number;
	cause: keyof typeof ENVELOPE_PENDING_CAUSES;
}[] = [
	{ width: 179.5, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "price/size", max: 32.25, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 16, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 57.11, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/total", max: 1.28, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "size/total", max: 16, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, base", side: "ask", ranks: [0], pair: "price/size", max: 38.78, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 33.67, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, quote", side: "ask", ranks: [0], pair: "price/size", max: 21.11, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 16, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "price/size", max: 32.25, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 16, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long common price, quote", side: "bid", ranks: [0], pair: "price/size", max: 17.86, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, base", side: "bid", ranks: [0], pair: "price/size", max: 38.78, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 33.67, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, quote", side: "bid", ranks: [0], pair: "price/size", max: 21.11, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 16, cause: "twoColumnEdge" },
	{ width: 180, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "price/size", max: 31.91, cause: "twoColumnEdge" },
	{ width: 180, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 15.83, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 56.77, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/total", max: 0.77, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "size/total", max: 15.83, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, base", side: "ask", ranks: [0], pair: "price/size", max: 38.44, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 33.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, quote", side: "ask", ranks: [0], pair: "price/size", max: 20.77, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 15.83, cause: "twoColumnEdge" },
	{ width: 180, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "price/size", max: 31.91, cause: "twoColumnEdge" },
	{ width: 180, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 15.83, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long common price, quote", side: "bid", ranks: [0], pair: "price/size", max: 17.52, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, base", side: "bid", ranks: [0], pair: "price/size", max: 38.44, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 33.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, quote", side: "bid", ranks: [0], pair: "price/size", max: 20.77, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 15.83, cause: "twoColumnEdge" },
	{ width: 211, scenario: "eight-decimal price, quote", side: "ask", ranks: [0], pair: "price/size", max: 11.25, cause: "dragged" },
	{ width: 211, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 5.5, cause: "dragged" },
	{ width: 211, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 36.11, cause: "dragged" },
	{ width: 211, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "size/total", max: 5.5, cause: "dragged" },
	{ width: 211, scenario: "long size, base", side: "ask", ranks: [0], pair: "price/size", max: 17.78, cause: "dragged" },
	{ width: 211, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 23.17, cause: "dragged" },
	{ width: 211, scenario: "long size, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 5.5, cause: "dragged" },
	{ width: 211, scenario: "eight-decimal price, quote", side: "bid", ranks: [0], pair: "price/size", max: 11.25, cause: "dragged" },
	{ width: 211, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 5.5, cause: "dragged" },
	{ width: 211, scenario: "long size, base", side: "bid", ranks: [0], pair: "price/size", max: 17.78, cause: "dragged" },
	{ width: 211, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 23.17, cause: "dragged" },
	{ width: 211, scenario: "long size, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 5.5, cause: "dragged" },
	{ width: 232, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 22.11, cause: "dragged" },
	{ width: 232, scenario: "long size, base", side: "ask", ranks: [0], pair: "price/size", max: 3.78, cause: "dragged" },
	{ width: 232, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 16.16, cause: "dragged" },
	{ width: 232, scenario: "long size, base", side: "bid", ranks: [0], pair: "price/size", max: 3.78, cause: "dragged" },
	{ width: 232, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 16.16, cause: "dragged" },
	{ width: 261, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 2.77, cause: "equalColumns" },
	{ width: 261, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 6.5, cause: "equalColumns" },
	{ width: 261, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 6.5, cause: "equalColumns" },
	{ width: 261.5, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 2.44, cause: "equalColumns" },
	{ width: 261.5, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 6.34, cause: "equalColumns" },
	{ width: 261.5, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 6.34, cause: "equalColumns" },
	{ width: 262, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 2.11, cause: "equalColumns" },
	{ width: 262, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 6.16, cause: "equalColumns" },
	{ width: 262, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 6.16, cause: "equalColumns" },
	{ width: 263, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 1.44, cause: "equalColumns" },
	{ width: 263, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 5.84, cause: "equalColumns" },
	{ width: 263, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 5.84, cause: "equalColumns" },
	{ width: 264, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 0.77, cause: "equalColumns" },
	{ width: 264, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 5.5, cause: "equalColumns" },
	{ width: 264, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 5.5, cause: "equalColumns" },
	{ width: 265, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 5.16, cause: "equalColumns" },
	{ width: 265, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 5.16, cause: "equalColumns" },
	{ width: 266, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 4.84, cause: "equalColumns" },
	{ width: 266, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 4.84, cause: "equalColumns" },
	{ width: 267, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 4.5, cause: "equalColumns" },
	{ width: 267, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 4.5, cause: "equalColumns" },
	{ width: 268, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 4.16, cause: "equalColumns" },
	{ width: 268, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 4.16, cause: "equalColumns" },
	{ width: 269, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 3.84, cause: "equalColumns" },
	{ width: 269, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 3.84, cause: "equalColumns" },
	{ width: 270, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 3.5, cause: "equalColumns" },
	{ width: 270, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 3.5, cause: "equalColumns" },
	{ width: 271, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 3.16, cause: "equalColumns" },
	{ width: 271, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 3.16, cause: "equalColumns" },
	{ width: 272, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 2.84, cause: "equalColumns" },
	{ width: 272, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 2.84, cause: "equalColumns" },
	{ width: 273, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 2.5, cause: "equalColumns" },
	{ width: 273, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 2.5, cause: "equalColumns" },
	{ width: 274, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 2.16, cause: "equalColumns" },
	{ width: 274, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 2.16, cause: "equalColumns" },
	{ width: 275, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 1.84, cause: "equalColumns" },
	{ width: 275, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 1.84, cause: "equalColumns" },
	{ width: 276, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 1.5, cause: "equalColumns" },
	{ width: 276, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 1.5, cause: "equalColumns" },
	{ width: 277, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 1.16, cause: "equalColumns" },
	{ width: 277, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 1.16, cause: "equalColumns" },
	{ width: 278, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 0.84, cause: "equalColumns" },
	{ width: 278, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 0.84, cause: "equalColumns" },
	{ width: 279.5, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 7.47, cause: "regularColumns" },
	{ width: 280, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 7.17, cause: "regularColumns" },
	{ width: 282, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 5.97, cause: "regularColumns" },
];

/**
 * Readings only Linux gives (the same split as account-tables.pw.ts, LINUX_*). CI renders in Playwright's headless
 * Chromium on the ubuntu-24.04 runner, which lays text out on whole-pixel glyph advances: IBM Plex Sans numerals at
 * 12px take 7px each instead of macOS's 7.2px, so long values are about 2–3px narrower and the overlaps above shrink
 * or vanish. PR #88's first CI run (2026-12-12) failed on the 232px price/size entries that Linux does not read.
 * Read in mcr.microsoft.com/playwright:v1.59.1-noble (arm64, the fonts `playwright install --with-deps chromium`
 * adds), with the readings of every theme and language of each width; each maximum is the Linux reading plus 0.5px,
 * and the 27 macOS entries Linux does not read are left out. Linux uses this list in place of ENVELOPE_PENDING;
 * the macOS list above is unchanged (docs/layout-integrity.md, Linux readings).
 */
const ON_LINUX = process.platform === "linux";

const LINUX_ENVELOPE_PENDING: typeof ENVELOPE_PENDING = [
	{ width: 179.5, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "price/size", max: 27.84, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 13.67, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 51.84, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "size/total", max: 13.67, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, base", side: "ask", ranks: [0], pair: "price/size", max: 33.84, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 30.67, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, quote", side: "ask", ranks: [0], pair: "price/size", max: 16.84, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 13.67, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "price/size", max: 27.84, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 13.67, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long common price, quote", side: "bid", ranks: [0], pair: "price/size", max: 13.84, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, base", side: "bid", ranks: [0], pair: "price/size", max: 33.84, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 30.67, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, quote", side: "bid", ranks: [0], pair: "price/size", max: 16.84, cause: "twoColumnEdge" },
	{ width: 179.5, scenario: "long size, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 13.67, cause: "twoColumnEdge" },
	{ width: 180, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "price/size", max: 27.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 13.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 51.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "size/total", max: 13.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, base", side: "ask", ranks: [0], pair: "price/size", max: 33.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 30.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, quote", side: "ask", ranks: [0], pair: "price/size", max: 16.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 13.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "price/size", max: 27.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 13.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long common price, quote", side: "bid", ranks: [0], pair: "price/size", max: 13.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, base", side: "bid", ranks: [0], pair: "price/size", max: 33.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 30.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, quote", side: "bid", ranks: [0], pair: "price/size", max: 16.5, cause: "twoColumnEdge" },
	{ width: 180, scenario: "long size, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 13.5, cause: "twoColumnEdge" },
	{ width: 211, scenario: "eight-decimal price, quote", side: "ask", ranks: [0], pair: "price/size", max: 6.84, cause: "dragged" },
	{ width: 211, scenario: "eight-decimal price, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 3.17, cause: "dragged" },
	{ width: 211, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 30.84, cause: "dragged" },
	{ width: 211, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "size/total", max: 3.17, cause: "dragged" },
	{ width: 211, scenario: "long size, base", side: "ask", ranks: [0], pair: "price/size", max: 12.84, cause: "dragged" },
	{ width: 211, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 20.17, cause: "dragged" },
	{ width: 211, scenario: "long size, quote", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 3.17, cause: "dragged" },
	{ width: 211, scenario: "eight-decimal price, quote", side: "bid", ranks: [0], pair: "price/size", max: 6.84, cause: "dragged" },
	{ width: 211, scenario: "eight-decimal price, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 3.17, cause: "dragged" },
	{ width: 211, scenario: "long size, base", side: "bid", ranks: [0], pair: "price/size", max: 12.84, cause: "dragged" },
	{ width: 211, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 20.17, cause: "dragged" },
	{ width: 211, scenario: "long size, quote", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 3.17, cause: "dragged" },
	{ width: 232, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 16.84, cause: "dragged" },
	{ width: 232, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 13.16, cause: "dragged" },
	{ width: 232, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 13.16, cause: "dragged" },
	{ width: 261, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 3.5, cause: "equalColumns" },
	{ width: 261, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 3.5, cause: "equalColumns" },
	{ width: 261.5, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 3.34, cause: "equalColumns" },
	{ width: 261.5, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 3.34, cause: "equalColumns" },
	{ width: 262, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 3.16, cause: "equalColumns" },
	{ width: 262, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 3.16, cause: "equalColumns" },
	{ width: 263, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 2.84, cause: "equalColumns" },
	{ width: 263, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 2.84, cause: "equalColumns" },
	{ width: 264, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 2.5, cause: "equalColumns" },
	{ width: 264, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 2.5, cause: "equalColumns" },
	{ width: 265, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 2.16, cause: "equalColumns" },
	{ width: 265, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 2.16, cause: "equalColumns" },
	{ width: 266, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 1.84, cause: "equalColumns" },
	{ width: 266, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 1.84, cause: "equalColumns" },
	{ width: 267, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 1.5, cause: "equalColumns" },
	{ width: 267, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 1.5, cause: "equalColumns" },
	{ width: 268, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 1.16, cause: "equalColumns" },
	{ width: 268, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 1.16, cause: "equalColumns" },
	{ width: 269, scenario: "long size, base", side: "ask", ranks: ALL_RANKS, pair: "size/total", max: 0.84, cause: "equalColumns" },
	{ width: 269, scenario: "long size, base", side: "bid", ranks: ALL_RANKS, pair: "size/total", max: 0.84, cause: "equalColumns" },
	{ width: 279.5, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 2.2, cause: "regularColumns" },
	{ width: 280, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 1.91, cause: "regularColumns" },
	{ width: 282, scenario: "long common price, quote", side: "ask", ranks: [0], pair: "price/size", max: 0.7, cause: "regularColumns" },
];

const PLATFORM_ENVELOPE_PENDING = ON_LINUX ? LINUX_ENVELOPE_PENDING : ENVELOPE_PENDING;

const FIXTURE_MARKET_REWRITES = [
	['kind: "perp"', 'kind: globalThis.__orderbookFixtureMarket?.kind ?? "perp"'],
	["szDecimals: 2", "szDecimals: globalThis.__orderbookFixtureMarket?.szDecimals ?? 2"],
] as const;

/**
 * Rewrites the shared market stub so `setOrderbookLayoutFixture({ market })` sets the market kind and szDecimals.
 * Each field must occur exactly once in the served module, and `expectFixtureMarketApplied` checks that both reach
 * the rendered book before anything is measured.
 */
async function installFixtureMarketRoute(page: Page) {
	await page.route("**/mobile-orderbook-cls.browser.ts*", async (route) => {
		const response = await route.fetch();
		const source = await response.text();
		let body = source;
		for (const [field, rewrite] of FIXTURE_MARKET_REWRITES) {
			const hits = body.split(field).length - 1;
			if (hits !== 1) throw new Error(`The shared market stub has ${hits} occurrences of ${field}, expected exactly one`);
			body = body.replace(field, rewrite);
		}
		if (body === source) throw new Error("The shared market stub no longer has the fields the route rewrites");
		await route.fulfill({ response, body });
	});
}

/**
 * Without a mark price the book falls back to the market's full price decimals: eight for a spot market with
 * szDecimals 0, six for a perpetual, and the base size keeps szDecimals 0. `12.34500000` proves the kind and `123`
 * proves szDecimals reached the rendered rows.
 */
async function expectFixtureMarketApplied(page: Page) {
	await page.evaluate(() =>
		window.setOrderbookLayoutFixture({
			view: "desktop",
			width: 310,
			height: 677,
			referencePrice: null,
			sizeMode: "base",
			market: { kind: "spot", szDecimals: 0 },
		}),
	);
	await page.evaluate(() =>
		window.publishOrderbookLevels([[{ n: 1, px: "12.345", sz: "123" }], [{ n: 1, px: "12.346", sz: "123" }]]),
	);
	const bestBid = page.locator('[data-orderbook-side="bid"][data-orderbook-rank="0"]');
	await expect(bestBid.locator('[data-slot="orderbook-price-text"]')).toHaveText("12.34500000");
	await expect(bestBid.locator('[data-slot="orderbook-size-value"]')).toHaveText("123");
}

/** Loads the IBM Plex faces the book draws (11, 12 and 16px; regular and medium) before any text is measured. */
async function waitForBookFonts(page: Page) {
	const loaded = await page.evaluate(async () => {
		const sample = "0123456789,.$-";
		const faces = ["11px", "12px", "16px"].flatMap((size) => [
			`400 ${size} "IBM Plex Sans Variable"`,
			`500 ${size} "IBM Plex Sans Variable"`,
		]);
		const matched = await Promise.all(
			faces.map(async (face) => {
				try {
					return [face, (await document.fonts.load(face, sample)).length] as const;
				} catch (error) {
					throw new Error(`Loading ${face} failed: ${String(error)}`);
				}
			}),
		);
		await document.fonts.ready;
		return matched.filter(([, count]) => count === 0).map(([face]) => face);
	});
	expect(loaded, "IBM Plex faces with no matching FontFace (weight and size)").toEqual([]);
}

async function readDesktopOrderbookWidths(page: Page) {
	const widths: { viewport: number; width: number; dragged: boolean }[] = [];
	for (const viewport of [1440, 1100, 1001]) {
		await page.setViewportSize({ width: viewport, height: 1391 });
		await page.goto("/desktop-grid-layout.html");
		await page.evaluate(() => localStorage.clear());
		await page.reload();
		const panel = page.locator('[data-panel="marketData"]');
		await expect(panel).toBeVisible();
		const initial = await panel.evaluate((element) => element.getBoundingClientRect().width);
		widths.push({ viewport, width: initial, dragged: false });
		if (viewport === 1440) continue;
		const handle = panel.locator(".react-resizable-handle-w");
		await handle.scrollIntoViewIfNeeded();
		const box = await handle.boundingBox();
		if (!box) throw new Error("Missing order book resize handle");
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width / 2 + 300, box.y + box.height / 2, { steps: 12 });
		await page.mouse.up();
		await expect.poll(() => panel.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThan(initial);
		widths.push({ viewport, width: await panel.evaluate((element) => element.getBoundingClientRect().width), dragged: true });
	}
	return widths;
}

interface EnvelopeRowReading {
	side: string;
	rank: number;
	texts: string[];
	meets: { pair: string; amount: number }[];
	failures: string[];
}

const DESKTOP_VALUE_SLOTS = [
	{ name: "price", selector: '[data-slot="orderbook-price-text"]' },
	{ name: "size", selector: '[data-slot="orderbook-size-value"]' },
	{ name: "total", selector: '[data-slot="orderbook-total-value"]' },
];

async function readEnvelopeRows(
	page: Page,
	slots: readonly { name: string; selector: string }[] = DESKTOP_VALUE_SLOTS,
): Promise<EnvelopeRowReading[]> {
	return page.locator("[data-orderbook-side-container]:visible button[data-orderbook-price]").evaluateAll((rows, slots) =>
		rows.map((row) => {
			const rowBox = row.getBoundingClientRect();
			const failures: string[] = [];
			const meets: { pair: string; amount: number }[] = [];
			const texts: string[] = [];
			const spans: { left: number; right: number; name: string }[] = [];
			for (const { name, selector } of slots) {
				const element = row.querySelector(selector);
				const node = element ? document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode() : null;
				if (!element || !node?.textContent) {
					failures.push(`${name} missing`);
					continue;
				}
				texts.push(node.textContent);
				const range = document.createRange();
				let left = Number.POSITIVE_INFINITY;
				let right = Number.NEGATIVE_INFINITY;
				for (let index = 0; index < node.textContent.length; index += 1) {
					range.setStart(node, index);
					range.setEnd(node, index + 1);
					const character = range.getBoundingClientRect();
					if (character.width <= 0 || character.top < rowBox.top - 0.1 || character.bottom > rowBox.bottom + 0.1)
						failures.push(`${name} character ${index} not drawn inside its row`);
					left = Math.min(left, character.left);
					right = Math.max(right, character.right);
				}
				if (left < rowBox.left - 0.1 || right > rowBox.right + 0.1) failures.push(`${name} leaves its row`);
				let opacity = 1;
				for (let current: Element | null = element; current && current !== row.parentElement; current = current.parentElement) {
					const style = getComputedStyle(current);
					opacity *= Number(style.opacity);
					const mask = style.getPropertyValue("mask-image") || "none";
					const webkitMask = style.getPropertyValue("-webkit-mask-image") || "none";
					if (
						style.visibility !== "visible" ||
						style.filter !== "none" ||
						style.clipPath !== "none" ||
						mask !== "none" ||
						webkitMask !== "none"
					)
						failures.push(`${name} hidden by ${current.tagName}`);
				}
				const style = getComputedStyle(element);
				const alphaOf = (color: string) => {
					const slash = color.match(/\/\s*([\d.]+)(%?)\s*\)$/u);
					if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
					const rgba = color.match(/^rgba\([^)]*,\s*([\d.]+)\)$/u);
					if (rgba) return Number(rgba[1]);
					return color === "transparent" ? 0 : 1;
				};
				const alpha = style.color.match(/[\d.]+(?=\)$)/u)?.[0];
				if (opacity < 1 || (style.color.startsWith("rgba") && Number(alpha) < 1) || style.textOverflow === "ellipsis")
					failures.push(`${name} not painted in full (${style.color}, opacity ${opacity}, ${style.textOverflow})`);
				const fill = style.getPropertyValue("-webkit-text-fill-color") || style.color;
				if (
					opacity < 1 ||
					alphaOf(style.color) < 1 ||
					alphaOf(fill) < 1 ||
					style.textOverflow === "ellipsis"
				)
					failures.push(
						`${name} not painted in full (${style.color}, fill ${fill}, opacity ${opacity}, ${style.textOverflow})`,
					);
				spans.push({ left, right, name });
			}
			for (const [index, first] of spans.entries())
				for (const second of spans.slice(index + 1)) {
					const shared = Math.min(first.right, second.right) - Math.max(first.left, second.left);
					if (shared > 0) meets.push({ pair: `${first.name}/${second.name}`, amount: Math.round(shared * 100) / 100 });
				}
			return {
				side: row.getAttribute("data-orderbook-side") ?? "",
				rank: Number(row.getAttribute("data-orderbook-rank")),
				texts,
				meets,
				failures,
			};
		}),
		slots,
	);
}

async function showEnvelopeScenario(
	page: Page,
	options: { view: "desktop" | "compact" | "split"; width: number; height: number; locale: "en" | "ar" },
	scenario: (typeof ENVELOPE_SCENARIOS)[number],
	theme: "dark" | "light",
) {
	const where = `${options.view} ${options.width}px ${theme} ${options.locale} ${scenario.name}`;
	await page.evaluate((fixture) => window.setOrderbookLayoutFixture(fixture), {
		...options,
		referencePrice: scenario.referencePrice,
		sizeMode: scenario.sizeMode,
		market: scenario.market,
	});
	await page.evaluate((value) => window.setOrderbookHoverTheme(value), theme);
	await expect(page.locator("html"), where).toHaveClass(new RegExp(`(^|\\s)${theme}(\\s|$)`, "u"));
	await page.evaluate((levels) => window.publishOrderbookLevels(levels), scenario.levels as FixtureLevels);
	await expect(page.locator('[data-orderbook-side="bid"][data-orderbook-price]:visible').first(), where).toBeVisible();
	await waitForBookFonts(page);
	return where;
}

function checkPendingMeets(
	rows: EnvelopeRowReading[],
	entries: readonly { side: string; ranks: readonly number[]; pair: string; max: number }[],
	where: string,
) {
	const unlisted: string[] = [];
	const seen = new Set<string>();
	for (const row of rows)
		for (const meet of row.meets) {
			const entry = entries.find(
				(candidate) => candidate.side === row.side && candidate.ranks.includes(row.rank) && candidate.pair === meet.pair,
			);
			if (!entry || meet.amount > entry.max) unlisted.push(`${row.side} ${row.rank} ${meet.pair} ${meet.amount}px`);
			else seen.add(`${entry.side} ${row.rank} ${entry.pair}`);
		}
	expect(unlisted, `${where}: overlaps not listed or above their maximum`).toEqual([]);
	const expected = entries.flatMap((entry) => entry.ranks.map((rank) => `${entry.side} ${rank} ${entry.pair}`));
	expect([...seen].sort(), `${where}: listed overlaps`).toEqual(expected.sort());
}

/** Every integer of the default range (1421–1511px windows give 263–279px), each container tier edge and both sides of it. */
const DEFAULT_RANGE_WIDTHS = Array.from({ length: 279 - 262 + 1 }, (_, index) => 262 + index);
const ENVELOPE_SWEEP_WIDTHS = [179.5, 180, 261, 261.5, ...DEFAULT_RANGE_WIDTHS, 279.5, 280, 282, 310] as const;

test("desktop order book keeps the long-value envelope whole and apart at default and dragged widths", async ({
	page,
}) => {
	test.setTimeout(900_000);
	const dragged = await readDesktopOrderbookWidths(page);
	expect(dragged.map(({ width }) => Math.round(width))).toEqual([267, 310, 232, 282, 211]);
	await installFixtureMarketRoute(page);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.goto("/orderbook-layout.html");
	await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
	await expectFixtureMarketApplied(page);
	const runs = [
		...dragged.flatMap(({ width }) =>
			(["dark", "light"] as const).flatMap((theme) => (["en", "ar"] as const).map((locale) => ({ width, theme, locale }))),
		),
		...ENVELOPE_SWEEP_WIDTHS.map((width) => ({ width, theme: "dark" as const, locale: "en" as const })),
	];
	const listedSeen = new Set<string>();
	for (const { width, theme, locale } of runs)
		for (const scenario of ENVELOPE_SCENARIOS) {
			const where = await showEnvelopeScenario(page, { view: "desktop", width, height: 677, locale }, scenario, theme);
			expect(
				await page.locator(".orderbook-panel-container").evaluate((element) => getComputedStyle(element).backgroundColor),
				where,
			).toBe(theme === "dark" ? "rgb(15, 26, 31)" : "rgb(255, 255, 255)");
			const rows = await readEnvelopeRows(page);
			expect(rows.length, where).toBe(Math.min(scenario.levels[0].length, 11) + Math.min(scenario.levels[1].length, 11));
			expect(rows.find((row) => row.side === "ask" && row.rank === 0)?.texts, where).toEqual(scenario.bestAsk);
			expect(rows.find((row) => row.side === "bid" && row.rank === 0)?.texts, where).toEqual(scenario.bestBid);
			expect(rows.flatMap((row) => row.failures.map((failure) => `${row.side} ${row.rank}: ${failure}`)), where).toEqual([]);
			const entries = PLATFORM_ENVELOPE_PENDING.filter(
				(entry) => Math.abs(entry.width - width) < 0.3 && entry.scenario === scenario.name,
			);
			for (const entry of entries) listedSeen.add(`${entry.width} ${entry.scenario} ${entry.side} ${entry.pair}`);
			checkPendingMeets(rows, entries, where);
			for (const root of ['[data-slot="orderbook-asks"]', '[data-slot="orderbook-bids"]'])
				expect(await findLayoutIntegrityIssues(page, { root }), `${where} ${root}`).toEqual([]);
		}
	expect([...listedSeen].sort()).toEqual(
		PLATFORM_ENVELOPE_PENDING.map((entry) => `${entry.width} ${entry.scenario} ${entry.side} ${entry.pair}`).sort(),
	);
});

/**
 * Measured phone overlaps outside the guarantee; same form as ENVELOPE_PENDING. Cause `subUnitQuote`: the compact book shortens a size that does not
 * fit (getCompactOrderbookSizeText), but a quote amount below 1 cannot be shortened without rounding it to zero, and the
 * compact row's insets live in lib/ui/orderbook-layout.ts.
 */
const PHONE_ENVELOPE_PENDING: readonly {
	view: "compact" | "split";
	viewport: number;
	scenario: ScenarioName;
	side: "ask" | "bid";
	ranks: readonly number[];
	pair: string;
	max: number;
	cause: "subUnitQuote";
}[] = [
	{ view: "compact", viewport: 320, scenario: "eight-decimal price, quote", side: "ask", ranks: [1, 2, 3, 4, 5], pair: "price/size", max: 8.97, cause: "subUnitQuote" },
	{ view: "compact", viewport: 320, scenario: "eight-decimal price, quote", side: "bid", ranks: [1, 2, 3, 4, 5], pair: "price/size", max: 8.97, cause: "subUnitQuote" },
];

/**
 * Not checked on phones: the long-common-price scenario is filtered out of the phone inputs. A probe read the split
 * book's `1,000.00000000` leaving its row at 320px and the compact book clipping it; docs/orderbook-layout.md
 * (长数值包络) lists it as not checked, not as a pinned overlap.
 */
const PHONE_ENVELOPE_SCENARIOS = ENVELOPE_SCENARIOS.filter((scenario) => scenario.name !== "long common price, quote");

const DESKTOP_EDGE_WIDTHS = [
	310, 282, 280, 279.5, ...DEFAULT_RANGE_WIDTHS, 261.5, 261, 232, 211, 180, 179.5, 179, 170,
] as const;

/**
 * At 179px and below the header hides its third cell but every row keeps its total cell, which wraps onto an
 * implicit second grid row: the cell's `flex` utility outranks `.orderbook-grid > :nth-child(3) { display: none }`
 * in styles.css. Pinned as it is (baseline behaviour, not fixed in this change): the display states, the visible cell
 * counts, two grid row tracks per row and the wrap (the total cell's top edge 4px below the lower bottom edge of the
 * first two cells, within 0.5px; read at 179 and 170px in en and ar). docs/orderbook-layout.md lists it.
 */
const NARROW_TOTAL_CELL_PENDING = {
	header: "none",
	row: "flex",
	headerCells: 2,
	rowCells: 3,
	rowTracks: 2,
	wrapGap: 4,
} as const;
const NARROW_TOTAL_CELL_NOTE = "the registered baseline defect (NARROW_TOTAL_CELL_PENDING); update the registration when it is fixed";

/** Container tiers of the desktop book, hand-written from docs/orderbook-layout.md. */
function desktopTier(width: number) {
	if (width > 279) return { tracks: [1, 2, 2], inset: 8, font: 12, columns: 3 };
	if (width > 179) return { tracks: [1, 1, 1], inset: 8, font: 12, columns: 3 };
	return { tracks: [1, 1], inset: 8, font: 12, columns: 2 };
}

/** Every visible level of both sides of the 677px fixture (11 per side), each by its rank. */
const EDGE_ROWS = (["ask", "bid"] as const).flatMap((side) =>
	Array.from({ length: 11 }, (_, rank) => ({ side, rank })),
);

test("desktop order book header, rows and spread share their column and text edges at every container tier", async ({
	page,
}) => {
	test.setTimeout(300_000);
	await page.goto("/orderbook-layout.html");
	await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
	for (const locale of ["en", "ar"] as const) {
		await page.evaluate(
			(value) =>
				window.setOrderbookLayoutFixture({ view: "desktop", width: 310, height: 677, locale: value, pairName: "BTC-USDC" }),
			locale,
		);
		await expect(page.locator('[data-orderbook-side="ask"][data-orderbook-rank="0"]')).toBeVisible();
		await expect(page.locator('[data-orderbook-side="bid"][data-orderbook-rank="0"]')).toBeVisible();
		await expect(page.locator('[data-orderbook-side="ask"][data-orderbook-rank="10"]')).toBeVisible();
		await waitForBookFonts(page);
		for (const width of DESKTOP_EDGE_WIDTHS) {
			const { tracks, inset, font, columns } = desktopTier(width);
			await page.evaluate((value) => window.resizeOrderbookHoverFixture(value, 677), width);
			const reading = await page.evaluate((edgeRows) => {
				const header = document.querySelector<HTMLElement>(
					".orderbook-panel-container .orderbook-grid:has(.orderbook-asset-heading)",
				);
				const spread = document.querySelector<HTMLElement>('[data-slot="orderbook-spread"]');
				const rows = edgeRows.map(({ side, rank }) =>
					document.querySelector<HTMLElement>(
						`[data-orderbook-side="${side}"][data-orderbook-rank="${rank}"] .orderbook-grid`,
					),
				);
				if (!header || !spread || rows.some((row) => !row)) throw new Error("Missing order book grid");
				const style = (element: Element) => getComputedStyle(element);
				const textEdges = (element: Element) => {
					const range = document.createRange();
					range.selectNodeContents(element);
					const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
					return {
						left: Math.min(...rects.map((rect) => rect.left)),
						right: Math.max(...rects.map((rect) => rect.right)),
					};
				};
				const visibleCells = (element: Element) =>
					[...element.children].filter((cell) => {
						const box = cell.getBoundingClientRect();
						return style(cell).display !== "none" && style(cell).visibility === "visible" && box.width > 0 && box.height > 0;
					}).length;
				return {
					rtl: style(header).direction === "rtl",
					header: style(header).gridTemplateColumns,
					headerInset: [style(header).paddingLeft, style(header).paddingRight],
					headerFont: style(header).fontSize,
					headerDisplay: [...header.children].map((cell) => style(cell).display),
					headerVisibleCells: visibleCells(header),
					headerChildCount: header.children.length,
					headerShownCells: [...header.children].filter((cell) => style(cell).display !== "none").length,
					headerText: [...header.children].map(textEdges),
					spreadInset: [style(spread).paddingLeft, style(spread).paddingRight],
					spreadFont: style(spread).fontSize,
					spreadText: [...spread.children].map(textEdges),
					rows: (rows as HTMLElement[]).map((row) => ({
						tracks: style(row).gridTemplateColumns,
						inset: [style(row).paddingLeft, style(row).paddingRight],
						font: style(row).fontSize,
						display: [...row.children].map((cell) => style(cell).display),
						visibleCells: visibleCells(row),
						childCount: row.children.length,
						shownCells: [...row.children].filter((cell) => style(cell).display !== "none").length,
						identity: [
							'[data-slot="orderbook-price-text"]',
							'[data-slot="orderbook-size-value"]',
							'[data-slot="orderbook-total-value"]',
						].map((slot, index) => row.children[index]?.querySelector(slot) !== null),
						rowTracks: style(row).gridTemplateRows.split(" ").length,
						cellTops: [...row.children].map((cell) => cell.getBoundingClientRect().top),
						cellBottoms: [...row.children].map((cell) => cell.getBoundingClientRect().bottom),
						text: [...row.children].map(textEdges),
					})),
				};
			}, EDGE_ROWS);
			const where = `${locale} ${width}px`;
			const widths = reading.header.split(" ").map(Number.parseFloat);
			expect(widths.length, `${where} header tracks`).toBe(tracks.length);
			const unit = widths[0] / tracks[0];
			for (const [index, track] of tracks.entries())
				expect(Math.abs(widths[index] - track * unit), `${where} track ${index}`).toBeLessThan(0.05);
			expect(reading.headerInset, `${where} header inset`).toEqual([`${inset}px`, `${inset}px`]);
			expect(reading.spreadInset, `${where} spread inset`).toEqual([`${inset}px`, `${inset}px`]);
			expect(reading.headerFont, `${where} header font`).toBe("12px");
			expect(reading.spreadFont, `${where} spread font`).toBe("12px");
			expect(reading.headerDisplay[2], `${where} header third cell`).toBe(
				columns === 3 ? "block" : NARROW_TOTAL_CELL_PENDING.header,
			);
			expect(reading.headerVisibleCells, `${where} header visible cells`).toBe(
				columns === 3 ? 3 : NARROW_TOTAL_CELL_PENDING.headerCells,
			);
			expect(reading.headerChildCount, `${where} header child count`).toBe(3);
			expect(reading.headerShownCells, `${where} header cells not display: none`).toBe(columns === 3 ? 3 : 2);
			const start = (edges: { left: number; right: number }) => (reading.rtl ? edges.right : edges.left);
			const end = (edges: { left: number; right: number }) => (reading.rtl ? edges.left : edges.right);
			for (const [index, row] of reading.rows.entries()) {
				const at = `${where} ${EDGE_ROWS[index].side} ${EDGE_ROWS[index].rank}`;
				expect(row.tracks, `${at} tracks`).toBe(reading.header);
				expect(row.inset, `${at} inset`).toEqual([`${inset}px`, `${inset}px`]);
				expect(row.font, `${at} font`).toBe(`${font}px`);
				const narrowNote = columns === 3 ? "" : `: ${NARROW_TOTAL_CELL_NOTE}`;
				expect(row.display[2], `${at} total cell${narrowNote}`).toBe(columns === 3 ? "flex" : NARROW_TOTAL_CELL_PENDING.row);
				expect(row.visibleCells, `${at} visible cells${narrowNote}`).toBe(
					columns === 3 ? 3 : NARROW_TOTAL_CELL_PENDING.rowCells,
				);
				expect(row.childCount, `${at} child count`).toBe(3);
				expect(row.shownCells, `${at} cells not display: none${narrowNote}`).toBe(3);
				expect(row.identity, `${at} price, size and total cells in order`).toEqual([true, true, true]);
				expect(row.rowTracks, `${at} grid row tracks${narrowNote}`).toBe(
					columns === 3 ? 1 : NARROW_TOTAL_CELL_PENDING.rowTracks,
				);
				if (columns === 3)
					expect(Math.abs(row.cellTops[2] - row.cellTops[0]), `${at} total cell on the first line`).toBeLessThan(0.5);
				else
					expect(
						Math.abs(row.cellTops[2] - Math.max(row.cellBottoms[0], row.cellBottoms[1]) - NARROW_TOTAL_CELL_PENDING.wrapGap),
						`${at}: the total cell sits ${NARROW_TOTAL_CELL_PENDING.wrapGap}px below the first two cells${narrowNote}`,
					).toBeLessThan(0.5);
				expect(Math.abs(start(reading.headerText[0]) - start(row.text[0])), `${at} price start`).toBeLessThan(0.5);
				for (let column = 1; column < columns; column += 1)
					expect(Math.abs(end(reading.headerText[column]) - end(row.text[column])), `${at} column ${column} end`).toBeLessThan(
						0.5,
					);
				expect(Math.abs(start(reading.spreadText[0]) - start(row.text[0])), `${at} spread label start`).toBeLessThan(0.5);
				expect(Math.abs(end(reading.spreadText[1]) - end(row.text[columns - 1])), `${at} spread value end`).toBeLessThan(
					0.5,
				);
			}
		}
	}
});

/**
 * The column-edge test as it stood in commit beaf33037, kept unchanged next to the stronger test above so that no
 * check it made can be lost when that test is rewritten. Only the names that would clash are prefixed.
 */
const BEAF_DESKTOP_EDGE_WIDTHS = [310, 282, 280, 279.5, 279, 277, 275, 273, 271, 269, 268, 267, 265, 264, 263, 261.5, 261, 232, 211, 180, 179.5] as const;

/**
 * Container tiers of the desktop book above 179px: columns, side insets and row numerals, hand-written from
 * docs/orderbook-layout.md. At 179px and below the header drops its third column but the rows keep their total
 * cell (its `flex` utility outranks the `display: none` rule in styles.css), which predates this check.
 */
function beafDesktopTier(width: number) {
	if (width > 279) return { tracks: [1, 2, 2], inset: 8, font: 12 };
	return { tracks: [1, 1, 1], inset: 8, font: 12 };
}

test("desktop order book header, rows and spread share their column and text edges (checks kept from beaf33037)", async ({
	page,
}) => {
	test.setTimeout(180_000);
	await page.goto("/orderbook-layout.html");
	await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
	for (const locale of ["en", "ar"] as const) {
		await page.evaluate(
			(value) => window.setOrderbookLayoutFixture({ view: "desktop", width: 310, height: 677, locale: value, pairName: "BTC-USDC" }),
			locale,
		);
		await expect(page.locator('[data-orderbook-side="ask"][data-orderbook-rank="0"]')).toBeVisible();
		for (const width of BEAF_DESKTOP_EDGE_WIDTHS) {
			const { tracks, inset, font } = beafDesktopTier(width);
			await page.evaluate((value) => window.resizeOrderbookHoverFixture(value, 677), width);
			const reading = await page.evaluate(() => {
				const header = document.querySelector<HTMLElement>(
					".orderbook-panel-container .orderbook-grid:has(.orderbook-asset-heading)",
				);
				const row = document.querySelector<HTMLElement>('[data-orderbook-side="ask"] .orderbook-grid');
				const spread = document.querySelector<HTMLElement>('[data-slot="orderbook-spread"]');
				if (!header || !row || !spread) throw new Error("Missing order book grid");
				const style = (element: HTMLElement) => getComputedStyle(element);
				const textEdges = (element: Element) => {
					const range = document.createRange();
					range.selectNodeContents(element);
					const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
					return {
						left: Math.min(...rects.map((rect) => rect.left)),
						right: Math.max(...rects.map((rect) => rect.right)),
					};
				};
				const visibleCells = [...header.children].filter((cell) => getComputedStyle(cell).display !== "none");
				const rowCells = [...row.children].filter((cell) => getComputedStyle(cell).display !== "none");
				return {
					rtl: style(row).direction === "rtl",
					header: style(header).gridTemplateColumns,
					row: style(row).gridTemplateColumns,
					insets: [header, row, spread].map((element) => [style(element).paddingLeft, style(element).paddingRight]),
					rowFont: style(row).fontSize,
					headerText: visibleCells.map(textEdges),
					rowText: rowCells.map(textEdges),
					spreadText: [...spread.children].map(textEdges),
				};
			});
			const where = `${locale} ${width}px`;
			expect(reading.row, where).toBe(reading.header);
			const widths = reading.row.split(" ").map(Number.parseFloat);
			expect(widths.length, where).toBe(tracks.length);
			const unit = widths[0] / tracks[0];
			for (const [index, track] of tracks.entries())
				expect(Math.abs(widths[index] - track * unit), `${where} track ${index}`).toBeLessThan(0.05);
			expect(reading.insets, where).toEqual(Array.from({ length: 3 }, () => [`${inset}px`, `${inset}px`]));
			expect(reading.rowFont, where).toBe(`${font}px`);
			const start = (edges: { left: number; right: number }) => (reading.rtl ? edges.right : edges.left);
			const end = (edges: { left: number; right: number }) => (reading.rtl ? edges.left : edges.right);
			expect(reading.headerText.length, where).toBe(reading.rowText.length);
			expect(Math.abs(start(reading.headerText[0]) - start(reading.rowText[0])), `${where} price start`).toBeLessThan(0.5);
			for (const column of reading.rowText.keys())
				if (column > 0)
					expect(
						Math.abs(end(reading.headerText[column]) - end(reading.rowText[column])),
						`${where} column ${column} end`,
					).toBeLessThan(0.5);
			expect(Math.abs(start(reading.spreadText[0]) - start(reading.rowText[0])), `${where} spread label start`).toBeLessThan(
				0.5,
			);
			expect(
				Math.abs(end(reading.spreadText[1]) - end(reading.rowText[reading.rowText.length - 1])),
				`${where} spread value end`,
			).toBeLessThan(0.5);
		}
	}
});

test.describe("phone books with touch input", () => {
	test.use({ hasTouch: true });

	for (const view of ["compact", "split"] as const)
		test(`phone ${view} book keeps the long-value envelope whole and apart at 390, 375 and 320px`, async ({ page }) => {
			test.setTimeout(300_000);
			const slots =
				view === "compact"
					? [
							{ name: "price", selector: '[data-slot="orderbook-price-text"]' },
							{ name: "size", selector: '[data-slot="orderbook-size-value"]' },
						]
					: [
							{ name: "price", selector: ".orderbook-price-ask, .orderbook-price-bid" },
							{ name: "total", selector: '[data-slot="orderbook-total-value"]' },
						];
			const root = view === "compact" ? '[data-slot="compact-orderbook"]' : '[data-slot="split-orderbook-bids"]';
			const valueColors = { dark: new Set<string>(), light: new Set<string>() };
			const listedSeen = new Set<string>();
			await installFixtureMarketRoute(page);
			for (const viewport of [390, 375, 320]) {
				await page.setViewportSize({ width: viewport, height: 844 });
				await page.goto("/orderbook-layout.html");
				await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
				expect(await page.evaluate(() => matchMedia("(any-pointer: coarse)").matches)).toBe(true);
				await expectFixtureMarketApplied(page);
				const compactWidths: Record<number, number> = { 390: 153.75, 375: 147.83, 320: 126.08 };
				const width = view === "compact" ? compactWidths[viewport] : viewport;
				for (const theme of ["dark", "light"] as const)
					for (const locale of ["en", "ar"] as const)
						for (const scenario of PHONE_ENVELOPE_SCENARIOS) {
							const where = await showEnvelopeScenario(page, { view, width, height: 474, locale }, scenario, theme);
							valueColors[theme].add(
								await page
									.locator("[data-orderbook-side-container]:visible .orderbook-value-text")
									.first()
									.evaluate((element) => getComputedStyle(element).color),
							);
							const rows = await readEnvelopeRows(page, slots);
							expect(rows.length, where).toBeGreaterThanOrEqual(2);
							const bestBid = rows.find((row) => row.side === "bid" && row.texts[0] === scenario.bestBid[0]);
							const bestAsk = rows.find((row) => row.side === "ask" && row.texts[0] === scenario.bestAsk[0]);
							expect(bestBid, where).toBeDefined();
							expect(bestAsk, where).toBeDefined();
							if (view === "split") {
								expect(bestBid?.texts, where).toEqual([scenario.bestBid[0], scenario.bestBid[2]]);
								expect(bestAsk?.texts, where).toEqual([scenario.bestAsk[0], scenario.bestAsk[2]]);
							}
							expect(rows.flatMap((row) => row.failures.map((failure) => `${row.side} ${row.rank}: ${failure}`)), where).toEqual(
								[],
							);
							const entries = PHONE_ENVELOPE_PENDING.filter(
								(entry) => entry.view === view && entry.viewport === viewport && entry.scenario === scenario.name,
							);
							for (const entry of entries) listedSeen.add(`${entry.viewport} ${entry.scenario} ${entry.side} ${entry.pair}`);
							checkPendingMeets(rows, entries, where);
							for (const integrityRoot of [root, '[data-slot$="orderbook-asks"]'])
								expect(await findLayoutIntegrityIssues(page, { root: integrityRoot }), `${where} ${integrityRoot}`).toEqual([]);
						}
			}
			expect([...listedSeen].sort()).toEqual(
				PHONE_ENVELOPE_PENDING.filter((entry) => entry.view === view)
					.map((entry) => `${entry.viewport} ${entry.scenario} ${entry.side} ${entry.pair}`)
					.sort(),
			);
			expect(valueColors.dark.size).toBe(1);
			expect(valueColors.light.size).toBe(1);
			expect([...valueColors.dark]).not.toEqual([...valueColors.light]);
		});
});

for (const locale of HEADING_LOCALES) {
	test(`${locale} phone split book keeps both column headings whole at 320, 375 and 390px`, async ({ page }) => {
		await page.goto("/orderbook-layout.html");
		await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
		for (const { unit, pairName, sizeMode } of HEADING_UNITS) {
			if (unit.length > 4) continue;
			for (const width of [320, 375, 390]) {
				const where = `${locale} split (${unit}) ${width}px`;
				await page.setViewportSize({ width, height: 844 });
				await page.evaluate((options) => window.setOrderbookLayoutFixture(options), {
					view: "split" as const,
					width,
					height: 474,
					locale,
					pairName,
					sizeMode,
				});
				const headings = page.locator('[data-slot="split-orderbook-column-headings"]');
				await expect(headings, where).toContainText(unit);
				await page.evaluate(async () => {
					const text = document.querySelector('[data-slot="split-orderbook-column-headings"]')?.textContent ?? "";
					await document.fonts.load('11px "IBM Plex Sans Variable"', text);
					await document.fonts.ready;
				});
				const cells = await headings.evaluate((element) =>
					[...element.querySelectorAll(":scope > [data-slot] > *")].map((cell) => {
						const box = cell.getBoundingClientRect();
						const range = document.createRange();
						range.selectNodeContents(cell);
						const text = range.getBoundingClientRect();
						const style = getComputedStyle(cell);
						return {
							text: cell.textContent ?? "",
							inside: text.left >= box.left - 0.01 && text.right <= box.right + 0.01 && text.width > 0,
							cut: cell.scrollWidth > cell.clientWidth + 0.5 || style.textOverflow === "ellipsis" && cell.scrollWidth > cell.clientWidth,
							left: text.left,
							right: text.right,
						};
					}),
				);
				expect(cells.map((cell) => cell.text).filter((text) => text.includes(unit)), where).toHaveLength(2);
				for (const cell of cells) {
					expect.soft(cell.cut, `${where}: ${cell.text}`).toBe(false);
					expect.soft(cell.inside, `${where}: ${cell.text}`).toBe(true);
				}
				for (const half of [cells.slice(0, 2), cells.slice(2, 4)]) {
					const [first, second] = [...half].sort((a, b) => a.left - b.left);
					expect(first.right, `${where}: ${first.text} / ${second.text}`).toBeLessThanOrEqual(second.left);
				}
				await expect(page.locator('[data-slot="split-orderbook-bids"] button[data-orderbook-price]').first()).toBeVisible();
				const valueEdges = await page.evaluate(() => {
					const edge = (selector: string) => {
						const element = document.querySelector(selector);
						if (!element) return null;
						const range = document.createRange();
						range.selectNodeContents(element);
						const rect = range.getBoundingClientRect();
						return { left: rect.left, right: rect.right };
					};
					const firstRow = (side: string) => `[data-slot="split-orderbook-${side}"] button[data-orderbook-price] > span:last-child`;
					return {
						bidTotal: edge(`${firstRow("bids")} > :first-child`),
						bidPrice: edge(`${firstRow("bids")} > :last-child`),
						askPrice: edge(`${firstRow("asks")} > :first-child`),
						askTotal: edge(`${firstRow("asks")} > :last-child`),
					};
				});
				const rtl = locale === "ar";
				const [bidTotal, bidPrice, askPrice, askTotal] = cells;
				const outer = (rect: { left: number; right: number } | null | undefined, start: boolean) =>
					start !== rtl ? rect?.left : rect?.right;
				expect(Math.abs((outer(bidTotal, true) ?? 0) - (outer(valueEdges.bidTotal, true) ?? 99)), `${where} bid total edge`).toBeLessThan(1);
				expect(Math.abs((outer(bidPrice, false) ?? 0) - (outer(valueEdges.bidPrice, false) ?? 99)), `${where} bid price edge`).toBeLessThan(1);
				expect(Math.abs((outer(askPrice, true) ?? 0) - (outer(valueEdges.askPrice, true) ?? 99)), `${where} ask price edge`).toBeLessThan(1);
				expect(Math.abs((outer(askTotal, false) ?? 0) - (outer(valueEdges.askTotal, false) ?? 99)), `${where} ask total edge`).toBeLessThan(1);
				expect(
					await findLayoutIntegrityIssues(page, { root: '[data-slot="split-orderbook-column-headings"]' }),
					where,
				).toEqual([]);
			}
		}
	});
}

test("the phone compact book keeps its own unit headings until 239px", async ({ page }) => {
	await page.goto("/orderbook-layout.html");
	await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
	await page.evaluate(() =>
		window.setOrderbookLayoutFixture({ view: "compact", width: 250, height: 425, pairName: "BTC-USDC" }),
	);
	const tokens = page.locator(
		'[data-slot="compact-orderbook-price-token"], [data-slot="compact-orderbook-size-token"]',
	);
	await expect(tokens).toHaveCount(2);
	for (const width of [UNIT_HIDDEN_MAX_WIDTH, 250, 240]) {
		await page.evaluate((value) => window.resizeOrderbookHoverFixture(value, 425), width);
		await expect(tokens.nth(0), `${width}px`).toBeVisible();
		await expect(tokens.nth(1), `${width}px`).toBeVisible();
	}
	await page.evaluate(() => window.resizeOrderbookHoverFixture(239, 425));
	await expect(tokens.nth(0)).toBeHidden();
	await expect(tokens.nth(1)).toBeHidden();
});
