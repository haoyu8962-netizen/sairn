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
