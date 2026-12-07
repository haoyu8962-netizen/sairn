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

/**
 * The longest values the narrow-width guarantee covers (docs/orderbook-layout.md, 长数值包络): a seven-digit
 * integer price beside the audit's nine-digit size in base units, and the longest spot price (eight decimals)
 * or that seven-digit price beside a nine-digit quote amount. The best level carries the long size and every
 * other level the smallest size its decimals allow (an eight-decimal spot price only exists at szDecimals 0), so
 * each total stays as long as the audit's size.
 */
const ENVELOPE_SCENARIOS = [
	{
		name: "seven-digit price, base",
		sizeMode: "base",
		referencePrice: "1234567",
		bid: (rank: number) => String(1234566 - rank),
		ask: (rank: number) => String(1234567 + rank),
		size: "123456789.12",
		restSize: "0.01",
		bestAsk: ["1,234,567", "123,456,789.12", "123,456,789.12"],
		bestBid: ["1,234,566", "123,456,789.12", "123,456,789.12"],
	},
	{
		name: "seven-digit price, quote",
		sizeMode: "quote",
		referencePrice: "1234567",
		bid: (rank: number) => String(1234566 - rank),
		ask: (rank: number) => String(1234567 + rank),
		size: "100",
		restSize: "0.01",
		bestAsk: ["1,234,567", "123,456,700", "123,456,700"],
		bestBid: ["1,234,566", "123,456,600", "123,456,600"],
	},
	{
		name: "eight-decimal price, quote",
		sizeMode: "quote",
		referencePrice: "0.00001234",
		bid: (rank: number) => (1233 - rank).toString().padStart(4, "0").replace(/^/u, "0.0000"),
		ask: (rank: number) => (1234 + rank).toString().padStart(4, "0").replace(/^/u, "0.0000"),
		size: "10000000000000",
		restSize: "1",
		bestAsk: ["0.00001234", "123,400,000", "123,400,000"],
		bestBid: ["0.00001233", "123,300,000", "123,300,000"],
	},
] as const;

/**
 * Scenarios the envelope does not fit at the narrowest width the grid allows (one 1001px window with the column
 * boundary dragged to its minimum), with the reason. The list is exact: a listed scenario that no longer overlaps
 * fails, and so does an overlap that is not listed. See docs/orderbook-layout.md (长数值包络).
 */
const ENVELOPE_PENDING: readonly { width: number; scenario: (typeof ENVELOPE_SCENARIOS)[number]["name"]; reason: string }[] =
	[
		{
			width: 211,
			scenario: "seven-digit price, base",
			reason: "size and total meet by about 2.8px: the three values need about 12px more than the 195px a 211px panel leaves at 11px",
		},
		{
			width: 211,
			scenario: "eight-decimal price, quote",
			reason: "price and size meet by about 0.6px: the 0.85fr and 1fr columns leave the price and the quote amount too little room at 211px",
		},
	];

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
	texts: string[];
	overlaps: string[];
}

const DESKTOP_VALUE_SELECTORS = [
	'[data-slot="orderbook-price-text"]',
	'[data-slot="orderbook-size-value"]',
	'[data-slot="orderbook-total-value"]',
];

async function readEnvelopeRows(page: Page, slots: readonly string[] = DESKTOP_VALUE_SELECTORS): Promise<EnvelopeRowReading[]> {
	return page.locator("[data-orderbook-side-container]:visible button[data-orderbook-price]").evaluateAll((rows, slots) =>
		rows.map((row) => {
			const rowBox = row.getBoundingClientRect();
			const overlaps: string[] = [];
			const texts: string[] = [];
			const spans: { left: number; right: number; slot: string }[] = [];
			for (const slot of slots) {
				const element = row.querySelector(slot);
				const node = element ? document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode() : null;
				if (!element || !node?.textContent) {
					overlaps.push(`${slot} missing`);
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
						overlaps.push(`${slot} character ${index} not drawn inside its row`);
					left = Math.min(left, character.left);
					right = Math.max(right, character.right);
				}
				if (left < rowBox.left - 0.1 || right > rowBox.right + 0.1) overlaps.push(`${slot} leaves its row`);
				let opacity = 1;
				for (let current: Element | null = element; current && current !== row.parentElement; current = current.parentElement) {
					const style = getComputedStyle(current);
					opacity *= Number(style.opacity);
					if (style.visibility !== "visible" || style.filter !== "none" || style.clipPath !== "none")
						overlaps.push(`${slot} hidden by ${current.tagName}`);
				}
				const style = getComputedStyle(element);
				const alpha = style.color.match(/[\d.]+(?=\)$)/u)?.[0];
				if (opacity < 1 || (style.color.startsWith("rgba") && Number(alpha) < 1) || style.textOverflow === "ellipsis")
					overlaps.push(`${slot} not painted in full (${style.color}, opacity ${opacity}, ${style.textOverflow})`);
				spans.push({ left, right, slot });
			}
			for (const [index, first] of spans.entries())
				for (const second of spans.slice(index + 1)) {
					const shared = Math.min(first.right, second.right) - Math.max(first.left, second.left);
					if (shared > 0) overlaps.push(`${first.slot} meets ${second.slot} by ${shared.toFixed(2)}px`);
				}
			return { side: row.getAttribute("data-orderbook-side") ?? "", texts, overlaps };
		}),
		slots,
	);
}

test("desktop order book keeps the long-value envelope whole and apart at default and dragged widths", async ({
	page,
}) => {
	test.setTimeout(240_000);
	const widths = await readDesktopOrderbookWidths(page);
	expect(widths.map(({ width }) => Math.round(width))).toEqual([267, 310, 232, 282, 211]);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.goto("/orderbook-layout.html");
	await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
	const pending: string[] = [];
	for (const { viewport, width, dragged } of widths)
		for (const theme of ["dark", "light"] as const)
			for (const locale of ["en", "ar"] as const)
				for (const scenario of ENVELOPE_SCENARIOS) {
					const where = `${viewport}${dragged ? " dragged" : ""} ${width}px ${theme} ${locale} ${scenario.name}`;
					await page.evaluate((options) => window.setOrderbookLayoutFixture(options), {
						view: "desktop" as const,
						width,
						height: 677,
						locale,
						referencePrice: scenario.referencePrice,
						sizeMode: scenario.sizeMode,
					});
					await page.evaluate((value) => window.setOrderbookHoverTheme(value), theme);
					await expect(page.locator("html"), where).toHaveClass(new RegExp(`(^|\\s)${theme}(\\s|$)`, "u"));
					expect(
						await page.locator(".orderbook-panel-container").evaluate((element) => getComputedStyle(element).backgroundColor),
						where,
					).toBe(theme === "dark" ? "rgb(15, 26, 31)" : "rgb(255, 255, 255)");
					await page.evaluate(
						(levels) => window.publishOrderbookLevels(levels),
						[
							Array.from({ length: 20 }, (_, rank) => ({
								n: 1,
								px: scenario.bid(rank),
								sz: rank === 0 ? scenario.size : scenario.restSize,
							})),
							Array.from({ length: 20 }, (_, rank) => ({
								n: 1,
								px: scenario.ask(rank),
								sz: rank === 0 ? scenario.size : scenario.restSize,
							})),
						] as [{ n: number; px: string; sz: string }[], { n: number; px: string; sz: string }[]],
					);
					await expect(page.locator('[data-orderbook-side="ask"][data-orderbook-rank="0"]'), where).toBeVisible();
					const rows = await readEnvelopeRows(page);
					expect(rows.length, where).toBeGreaterThanOrEqual(20);
					expect(rows.find((row) => row.side === "ask" && row.texts[0] === scenario.bestAsk[0])?.texts, where).toEqual(
						scenario.bestAsk,
					);
					expect(rows.find((row) => row.side === "bid" && row.texts[0] === scenario.bestBid[0])?.texts, where).toEqual(
						scenario.bestBid,
					);
					const overlaps = rows.flatMap((row) => row.overlaps.map((overlap) => `${row.texts[0]}: ${overlap}`));
					const listed = ENVELOPE_PENDING.some(
						(entry) => entry.width === Math.round(width) && entry.scenario === scenario.name,
					);
					if (listed) {
						expect(overlaps.length, `${where} is listed in ENVELOPE_PENDING`).toBeGreaterThan(0);
						expect(overlaps.every((overlap) => / meets /u.test(overlap)), where).toBe(true);
						pending.push(where);
						console.log(`Pending ${where}: ${overlaps.slice(0, 2).join("; ")}`);
						continue;
					}
					expect(overlaps, where).toEqual([]);
					for (const root of ['[data-slot="orderbook-asks"]', '[data-slot="orderbook-bids"]'])
						expect(await findLayoutIntegrityIssues(page, { root }), `${where} ${root}`).toEqual([]);
				}
	expect(pending.length).toBe(ENVELOPE_PENDING.length * 2 * 2);
});

/**
 * Phone cases the envelope does not fit, with the reason; exact like ENVELOPE_PENDING. The compact book shortens
 * a size that does not fit (getCompactOrderbookSizeText), but a quote amount below 1 cannot be shortened without
 * rounding it to zero, and the compact row's insets live in lib/ui/orderbook-layout.ts.
 */
const PHONE_ENVELOPE_PENDING: readonly {
	view: "compact" | "split";
	viewport: number;
	scenario: (typeof ENVELOPE_SCENARIOS)[number]["name"];
	reason: string;
}[] = [
	{
		view: "compact",
		viewport: 320,
		scenario: "eight-decimal price, quote",
		reason: "a ten-character price and an eight-character quote amount below 1 need about 8px more than the 126px ladder",
	},
];

test("desktop order book header, rows and spread share their column edges at every container tier", async ({ page }) => {
	await page.goto("/orderbook-layout.html");
	await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
	await page.evaluate(() => window.setOrderbookLayoutFixture({ view: "desktop", width: 310, height: 677 }));
	await expect(page.locator('[data-orderbook-side="ask"][data-orderbook-rank="0"]')).toBeVisible();
	const expected = [
		{ width: 310, tracks: [1, 2, 2], inset: 8, font: 12 },
		{ width: 282, tracks: [1, 2, 2], inset: 8, font: 12 },
		{ width: 279.5, tracks: [1, 2, 2], inset: 8, font: 12 },
		{ width: 279, tracks: [0.85, 1, 1.15], inset: 8, font: 12 },
		{ width: 267, tracks: [0.85, 1, 1.15], inset: 8, font: 12 },
		{ width: 261.5, tracks: [0.85, 1, 1.15], inset: 8, font: 12 },
		{ width: 261, tracks: [0.85, 1, 1.15], inset: 4, font: 11 },
		{ width: 232, tracks: [0.85, 1, 1.15], inset: 4, font: 11 },
		{ width: 211, tracks: [0.85, 1, 1.15], inset: 4, font: 11 },
		{ width: 180, tracks: [0.85, 1, 1.15], inset: 4, font: 11 },
		{ width: 179, tracks: [1, 1], inset: 4, font: 11 },
	];
	for (const { width, tracks, inset, font } of expected) {
		await page.evaluate((value) => window.resizeOrderbookHoverFixture(value, 677), width);
		const reading = await page.evaluate(() => {
			const header = document.querySelector<HTMLElement>(".orderbook-panel-container .orderbook-grid:has(.orderbook-asset-heading)");
			const row = document.querySelector<HTMLElement>('[data-orderbook-side="ask"] .orderbook-grid');
			const spread = document.querySelector<HTMLElement>('[data-slot="orderbook-spread"]');
			if (!header || !row || !spread) throw new Error("Missing order book grid");
			const style = (element: HTMLElement) => getComputedStyle(element);
			return {
				header: style(header).gridTemplateColumns,
				row: style(row).gridTemplateColumns,
				insets: [header, row, spread].map((element) => [style(element).paddingLeft, style(element).paddingRight]),
				rowFont: style(row).fontSize,
			};
		});
		const where = `${width}px`;
		expect(reading.row, where).toBe(reading.header);
		const widths = reading.row.split(" ").map(Number.parseFloat);
		expect(widths.length, where).toBe(tracks.length);
		const unit = widths[0] / tracks[0];
		for (const [index, track] of tracks.entries())
			expect(Math.abs(widths[index] - track * unit), `${where} track ${index}`).toBeLessThan(0.05);
		expect(reading.insets, where).toEqual(Array.from({ length: 3 }, () => [`${inset}px`, `${inset}px`]));
		expect(reading.rowFont, where).toBe(`${font}px`);
	}
});

test.describe("phone books with touch input", () => {
	test.use({ hasTouch: true });

	for (const view of ["compact", "split"] as const)
		test(`phone ${view} book keeps the long-value envelope whole and apart at 390, 375 and 320px`, async ({ page }) => {
			test.setTimeout(240_000);
			const slots =
				view === "compact"
					? ['[data-slot="orderbook-price-text"]', '[data-slot="orderbook-size-value"]']
					: [".orderbook-price-ask, .orderbook-price-bid", '[data-slot="orderbook-total-value"]'];
			const root = view === "compact" ? '[data-slot="compact-orderbook"]' : '[data-slot="split-orderbook-bids"]';
			const valueColors = { dark: new Set<string>(), light: new Set<string>() };
			const pending: string[] = [];
			for (const viewport of [390, 375, 320]) {
				await page.setViewportSize({ width: viewport, height: 844 });
				await page.goto("/orderbook-layout.html");
				await page.waitForFunction(() => typeof window.setOrderbookLayoutFixture === "function");
				expect(await page.evaluate(() => matchMedia("(any-pointer: coarse)").matches)).toBe(true);
				const compactWidths: Record<number, number> = { 390: 153.75, 375: 147.83, 320: 126.08 };
				const width = view === "compact" ? compactWidths[viewport] : viewport;
				for (const theme of ["dark", "light"] as const)
					for (const locale of ["en", "ar"] as const)
						for (const scenario of ENVELOPE_SCENARIOS) {
							const where = `${view} ${viewport} ${theme} ${locale} ${scenario.name}`;
							await page.evaluate((options) => window.setOrderbookLayoutFixture(options), {
								view,
								width,
								height: 474,
								locale,
								referencePrice: scenario.referencePrice,
								sizeMode: scenario.sizeMode,
							});
							await page.evaluate((value) => window.setOrderbookHoverTheme(value), theme);
							await expect(page.locator("html"), where).toHaveClass(new RegExp(`(^|\\s)${theme}(\\s|$)`, "u"));
							await page.evaluate(
								(levels) => window.publishOrderbookLevels(levels),
								[
									Array.from({ length: 20 }, (_, rank) => ({
										n: 1,
										px: scenario.bid(rank),
										sz: rank === 0 ? scenario.size : scenario.restSize,
									})),
									Array.from({ length: 20 }, (_, rank) => ({
										n: 1,
										px: scenario.ask(rank),
										sz: rank === 0 ? scenario.size : scenario.restSize,
									})),
								] as [{ n: number; px: string; sz: string }[], { n: number; px: string; sz: string }[]],
							);
							await expect(
								page.locator('[data-orderbook-side="bid"][data-orderbook-price]:visible').first(),
								where,
							).toBeVisible();
							valueColors[theme].add(
								await page
									.locator("[data-orderbook-side-container]:visible .orderbook-value-text")
									.first()
									.evaluate((element) => getComputedStyle(element).color),
							);
							const rows = await readEnvelopeRows(page, slots);
							expect(rows.length, where).toBeGreaterThanOrEqual(view === "compact" ? 8 : 16);
							const bestBid = rows.find((row) => row.side === "bid" && row.texts.includes(scenario.bestBid[0]));
							const bestAsk = rows.find((row) => row.side === "ask" && row.texts.includes(scenario.bestAsk[0]));
							expect(bestBid, where).toBeDefined();
							expect(bestAsk, where).toBeDefined();
							if (view === "split") {
								expect(bestBid?.texts, where).toEqual([scenario.bestBid[0], scenario.bestBid[2]]);
								expect(bestAsk?.texts, where).toEqual([scenario.bestAsk[0], scenario.bestAsk[2]]);
							}
							const overlaps = rows.flatMap((row) => row.overlaps.map((overlap) => `${row.texts[0]}: ${overlap}`));
							if (
								PHONE_ENVELOPE_PENDING.some(
									(entry) => entry.view === view && entry.viewport === viewport && entry.scenario === scenario.name,
								)
							) {
								expect(overlaps.length, `${where} is listed in PHONE_ENVELOPE_PENDING`).toBeGreaterThan(0);
								expect(
									overlaps.every((overlap) => / meets /u.test(overlap)),
									where,
								).toBe(true);
								pending.push(where);
								console.log(`Pending ${where}: ${overlaps[0]}`);
								continue;
							}
							expect(overlaps, where).toEqual([]);
							for (const integrityRoot of [root, '[data-slot$="orderbook-asks"]'])
								expect(await findLayoutIntegrityIssues(page, { root: integrityRoot }), `${where} ${integrityRoot}`).toEqual([]);
						}
			}
			expect(pending.length).toBe(
				PHONE_ENVELOPE_PENDING.filter((entry) => entry.view === view).length * 2 * 2,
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
