import { type Browser, expect, type Page, test } from "@playwright/test";

/**
 * Phone market selector sheet, phone market bar and phone market list (docs/layout-integrity.md,
 * "手机行情栏、选币列表与选币抽屉"). The sheet is the real `TokenSelectorPopup` inside the real `Drawer`;
 * the bar is the real `MobileMarketBarView` with the real `MobileTokenSelectorView`. The fixture
 * replaces only the market catalog and the info client (`market-selector-layout.browser.ts`) and draws
 * a plain 44px span where the bar's asset button goes. Every expected number below is written out by
 * hand from the readings recorded in the task record.
 */

const SURFACE = { dark: "rgb(15, 26, 31)", light: "rgb(255, 255, 255)" } as const;
const LOCALES = ["en", "ar", "ru", "es", "fr", "zh", "zh-TW", "ja", "ko", "vi", "id", "pt", "hi", "tr"] as const;

const MARKETS = [
	{
		name: "@19",
		kind: "spot",
		pairName: "ANSEM-19/USDC",
		szDecimals: 0,
		markPx: "0.0000012345",
		prevDayPx: "0.0000011",
		dayNtlVlm: "999994999",
		openInterest: "0",
	},
	{
		name: "FARTCOIN",
		kind: "perp",
		pairName: "FARTCOIN-USDC",
		szDecimals: 1,
		markPx: "0.51234",
		prevDayPx: "0.49",
		dayNtlVlm: "125000000",
		openInterest: "80000000",
		maxLeverage: 10,
	},
	{
		name: "BTC",
		kind: "perp",
		pairName: "BTC-USDC",
		szDecimals: 5,
		markPx: "104123",
		prevDayPx: "101000",
		dayNtlVlm: "2500000000",
		openInterest: "30000",
		maxLeverage: 40,
	},
];

const BARS = {
	worst: {
		pairName: "ANSEM-19/USDC",
		kind: "spot",
		kindBadge: "Spot",
		price: "0.0000012345",
		prevDayPx: "0.0000011",
		szDecimals: 0,
	},
	normal: {
		pairName: "FARTCOIN-USDC",
		kind: "perp",
		kindBadge: "Perp",
		leverage: "10x",
		price: "0.51234",
		prevDayPx: "0.49",
		szDecimals: 1,
	},
} as const;

async function openFixture(browser: Browser, width: number, height: number) {
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
	const page = await context.newPage();
	const pageErrors: string[] = [];
	page.on("pageerror", (error) => pageErrors.push(error.message));
	await page.goto("/market-selector-layout.html");
	await page.waitForFunction(() => typeof window.renderMarketSelectorFixture === "function", undefined, {
		timeout: 120_000,
	});
	return { context, page, pageErrors };
}

async function setSafeArea(page: Page, left: number, right: number) {
	await page.evaluate(
		([nextLeft, nextRight]) => {
			document.documentElement.style.setProperty("--sal", `${nextLeft}px`);
			document.documentElement.style.setProperty("--sar", `${nextRight}px`);
		},
		[left, right],
	);
}

async function waitForSheet(page: Page) {
	const popup = page.locator('[data-slot="drawer-popup"]');
	await expect(popup).toBeVisible();
	await expect.poll(() => popup.evaluate((node) => getComputedStyle(node).opacity)).toBe("1");
	await expect(page.locator('[role="listbox"] li')).toHaveCount(3);
}

function readSheet(page: Page, left: number, right: number) {
	return page.evaluate(
		({ left: bandLeft, right: bandRight }) => {
			const popup = document.querySelector<HTMLElement>('[data-slot="drawer-popup"]');
			if (!popup) throw new Error("Missing selector sheet");
			const content = popup.firstElementChild as HTMLElement;
			const rect = (node: Element | null | undefined) => {
				if (!node) return null;
				const box = node.getBoundingClientRect();
				return [box.left, box.top, box.right, box.bottom].map((value) => Math.round(value * 100) / 100);
			};
			const headerButtons = content.firstElementChild?.querySelectorAll("button") ?? [];
			const width = window.innerWidth;
			const height = window.innerHeight;
			function paint(hit: Element | null) {
				let opacity = 1;
				const masks: string[] = [];
				const clips: string[] = [];
				for (let node: Element | null = hit; node; node = node.parentElement) {
					const style = getComputedStyle(node);
					opacity *= Number(style.opacity);
					const mask = style.getPropertyValue("mask-image") || "none";
					const webkitMask = style.getPropertyValue("-webkit-mask-image") || "none";
					if (mask !== "none" || webkitMask !== "none") masks.push(`${node.tagName}:${mask}|${webkitMask}`);
					if (style.clipPath !== "none") clips.push(`${node.tagName}:${style.clipPath}`);
				}
				return {
					isSheet: hit === popup,
					background: hit ? getComputedStyle(hit).backgroundColor : "",
					visibility: hit ? getComputedStyle(hit).visibility : "",
					opacity,
					masks,
					clips,
				};
			}
			function band(from: number, to: number) {
				const points = [];
				for (const fx of [0.1, 0.5, 0.9]) {
					for (const fy of [0.1, 0.5, 0.9]) {
						points.push(paint(document.elementFromPoint(from + (to - from) * fx, height * fy)));
					}
				}
				return points;
			}
			const scrim = popup.closest('[data-slot="drawer-viewport"]')?.previousElementSibling;
			return {
				root: document.documentElement.className,
				dir: document.documentElement.dir,
				sheet: rect(popup),
				sheetBackground: getComputedStyle(popup).backgroundColor,
				sheetPaint: paint(popup),
				scrimBackground: scrim ? getComputedStyle(scrim).backgroundColor : null,
				content: rect(content),
				sections: [...content.children].map((child) => rect(child)),
				firstRow: rect(document.querySelector('[role="listbox"] li')),
				search: rect(popup.querySelector('input[role="combobox"]')),
				close: rect(headerButtons[headerButtons.length - 1]),
				leftBand: bandLeft > 0 ? band(0, bandLeft) : [],
				rightBand: bandRight > 0 ? band(width - bandRight, width) : [],
			};
		},
		{ left, right },
	);
}

interface SheetCase {
	width: number;
	height: number;
	left: number;
	right: number;
}

const SHEET_CASES: SheetCase[] = [
	{ width: 667, height: 375, left: 44, right: 36 },
	{ width: 568, height: 320, left: 44, right: 36 },
	{ width: 667, height: 375, left: 0, right: 0 },
	{ width: 390, height: 844, left: 0, right: 0 },
	{ width: 320, height: 568, left: 0, right: 0 },
];

test.describe("phone market selector sheet and the horizontal safe area", () => {
	for (const sheetCase of SHEET_CASES) {
		for (const theme of ["dark", "light"] as const) {
			for (const locale of ["en", "ar", "ru"] as const) {
				const { width, height, left, right } = sheetCase;
				test(`${width}x${height} safe area ${left}/${right} ${theme} ${locale}`, async ({ browser }) => {
					const { context, page, pageErrors } = await openFixture(browser, width, height);
					try {
						await setSafeArea(page, left, right);
						await page.evaluate(
							({ markets, nextTheme, nextLocale }) =>
								window.renderMarketSelectorFixture({
									surface: "sheet",
									theme: nextTheme,
									locale: nextLocale,
									markets: markets as never,
								}),
							{ markets: MARKETS, nextTheme: theme, nextLocale: locale },
						);
						await waitForSheet(page);
						const reading = await readSheet(page, left, right);

						expect(reading.root.split(/\s+/u)).toContain(theme);
						expect(reading.dir).toBe(locale === "ar" ? "rtl" : "ltr");
						expect(reading.sheet).toEqual([0, 0, width, height]);
						expect(reading.sheetBackground).toBe(SURFACE[theme]);
						expect(reading.sheetPaint).toMatchObject({ opacity: 1, masks: [], clips: [] });
						expect(reading.scrimBackground).toBe("rgba(0, 0, 0, 0)");
						expect(reading.content).toEqual([left, 0, width - right, height]);
						expect(reading.sections).toEqual([
							[left, 0, width - right, 70],
							[left, 70, width - right, 115],
							[left, 115, width - right, 164],
							[left, 164, width - right, height - 37],
							[left, height - 37, width - right, height],
						]);
						expect(reading.firstRow).toEqual([left, 164, width - right, 212]);
						for (const control of [reading.search, reading.close]) {
							expect(control).not.toBeNull();
							expect(control?.[0]).toBeGreaterThanOrEqual(left);
							expect(control?.[2]).toBeLessThanOrEqual(width - right);
						}
						expect(reading.leftBand).toHaveLength(left > 0 ? 9 : 0);
						expect(reading.rightBand).toHaveLength(right > 0 ? 9 : 0);
						for (const point of [...reading.leftBand, ...reading.rightBand]) {
							expect(point).toEqual({
								isSheet: true,
								background: SURFACE[theme],
								visibility: "visible",
								opacity: 1,
								masks: [],
								clips: [],
							});
						}
						expect(pageErrors).toEqual([]);
					} finally {
						await context.close();
					}
				});
			}
		}
	}

	test("keeps the same sheet and the physical safe area across a language switch", async ({ browser }) => {
		const { context, page, pageErrors } = await openFixture(browser, 667, 375);
		try {
			await setSafeArea(page, 44, 36);
			await page.evaluate(
				(markets) => window.renderMarketSelectorFixture({ surface: "sheet", markets: markets as never }),
				MARKETS,
			);
			await waitForSheet(page);
			const before = await page.locator('[data-slot="drawer-popup"]').elementHandle();
			await page.evaluate(() => window.switchMarketSelectorLocale("ar"));
			const after = await page.locator('[data-slot="drawer-popup"]').elementHandle();
			expect(await page.evaluate(([first, second]) => first === second, [before, after])).toBe(true);
			const reading = await readSheet(page, 44, 36);
			expect(reading.dir).toBe("rtl");
			expect(reading.sheet).toEqual([0, 0, 667, 375]);
			expect(reading.content).toEqual([44, 0, 631, 375]);
			for (const point of [...reading.leftBand, ...reading.rightBand]) expect(point.isSheet).toBe(true);
			expect(pageErrors).toEqual([]);
		} finally {
			await context.close();
		}
	});
});

const BAR_WIDTHS = [390, 375, 361, 360, 359, 320] as const;
/** Bar heights on the base commit (35cb02cbd), worst and ordinary combination. */
const BAR_HEIGHT = {
	worst: { 390: 67, 375: 73, 361: 73, 360: 73, 359: 71, 320: 71 },
	normal: { 390: 67, 375: 67, 361: 67, 360: 67, 359: 65, 320: 71 },
} as const;
/** Left-to-right text edges on the base commit: [name right, price left]. */
const BAR_TEXT_EDGES = {
	worst: {
		390: [189.83, 203],
		375: [189.83, 195.5],
		361: [189.83, 188.5],
		360: [189.83, 188],
		359: [160.23, 194.89],
		320: [160.23, 173.83],
	},
	normal: {
		390: [186.31, 203],
		375: [186.31, 195.5],
		361: [186.31, 188.5],
		360: [186.31, 188],
		359: [157.39, 194.89],
		320: [157.39, 173.83],
	},
} as const;

function readBar(page: Page) {
	return page.evaluate(() => {
		const bar = document.querySelector<HTMLElement>('[data-slot="mobile-market-bar"]');
		const trigger = document.querySelector<HTMLElement>('[data-slot="mobile-market-selector"]');
		if (!bar || !trigger) throw new Error("Missing market bar");
		const name = trigger.querySelector<HTMLElement>("[title]");
		const price = document.querySelector<HTMLElement>('[data-boneyard="market-price"] span');
		const expand = bar.querySelector<HTMLElement>("button[aria-expanded]");
		if (!name || !price || !expand) throw new Error("Missing market bar parts");
		const textEdges = (node: Element) => {
			const range = document.createRange();
			range.selectNodeContents(node);
			const box = range.getBoundingClientRect();
			return [Math.round(box.left * 100) / 100, Math.round(box.right * 100) / 100];
		};
		const nine = (target: Element, box: { left: number; top: number; width: number; height: number }) => {
			let pattern = "";
			for (const fy of [0.1, 0.5, 0.9]) {
				for (const fx of [0.1, 0.5, 0.9]) {
					const hit = document.elementFromPoint(box.left + box.width * fx, box.top + box.height * fy);
					pattern += hit && target.contains(hit) ? "1" : "0";
				}
			}
			return pattern;
		};
		const triggerBox = trigger.getBoundingClientRect();
		const expandBox = expand.getBoundingClientRect();
		const expandHitArea = {
			left: expandBox.left + expandBox.width / 2 - 22,
			top: expandBox.top + expandBox.height / 2 - 22,
			width: 44,
			height: 44,
		};
		const priceBox = price.getBoundingClientRect();
		return {
			root: document.documentElement.className,
			surface: getComputedStyle(bar).backgroundColor,
			height: bar.getBoundingClientRect().height,
			name: textEdges(name),
			price: textEdges(price),
			priceText: price.textContent,
			priceTitle: price.title,
			priceClipped: price.scrollWidth > price.clientWidth,
			priceOverflow: getComputedStyle(price).textOverflow,
			triggerHits: nine(trigger, triggerBox),
			triggerOverPrice: triggerBox.right > priceBox.left && triggerBox.left < priceBox.right,
			expandHits: nine(expand, expandHitArea),
			expandHitAreaClearOfTrigger:
				expandHitArea.left >= triggerBox.right || expandHitArea.left + 44 <= triggerBox.left,
		};
	});
}

test.describe("phone market bar trigger", () => {
	for (const width of BAR_WIDTHS) {
		test(`${width}px: the whole trigger opens the selector, geometry as on the base commit`, async ({ browser }) => {
			const { context, page, pageErrors } = await openFixture(browser, width, 700);
			try {
				for (const theme of ["dark", "light"] as const) {
					for (const locale of ["en", "ar"] as const) {
						for (const combination of ["worst", "normal"] as const) {
							await page.evaluate(
								({ bar, nextTheme, nextLocale }) =>
									window.renderMarketSelectorFixture({
										surface: "bar",
										bar: bar as never,
										theme: nextTheme,
										locale: nextLocale,
									}),
								{ bar: BARS[combination], nextTheme: theme, nextLocale: locale },
							);
							const reading = await readBar(page);
							const label = `${theme} ${locale} ${combination}`;
							expect(reading.root.split(/\s+/u), label).toContain(theme);
							expect(reading.surface, label).toBe(SURFACE[theme]);
							expect(reading.triggerHits, label).toBe("111111111");
							expect(reading.expandHits, label).toBe("111111111");
							expect(reading.expandHitAreaClearOfTrigger, label).toBe(true);
							expect(reading.height, label).toBe(BAR_HEIGHT[combination][width]);
							expect(reading.priceClipped, label).toBe(false);
							expect(reading.priceTitle, label).toBe(reading.priceText);
							if (locale === "en") {
								const [nameRight, priceLeft] = BAR_TEXT_EDGES[combination][width];
								expect(reading.name[1], label).toBeCloseTo(nameRight, 1);
								expect(reading.price[0], label).toBeCloseTo(priceLeft, 1);
							}
						}
					}
				}
				await page.evaluate(
					(bar) => window.renderMarketSelectorFixture({ surface: "bar", bar: bar as never, numberFormat: "de-DE" }),
					BARS.worst,
				);
				const german = await readBar(page);
				expect(german.priceText).toBe("0,00000123");
				expect(german.triggerHits).toBe("111111111");
				expect(german.priceClipped).toBe(false);
				expect(pageErrors).toEqual([]);
			} finally {
				await context.close();
			}
		});
	}
});

/** Market-list columns [market, volume, price] per width. */
const LIST_COLUMNS = { 390: [156, 102, 84], 375: [182, 74, 75], 360: [167, 74, 75], 320: [127, 74, 75] } as const;
/** Visible width of the market name on the base commit; the new grid must not show less. */
const BASE_NAME_SLOT = { 390: 77, 375: 102, 360: 87, 320: 47 } as const;
/** Sort-label slots on the base commit: [volume column, price column]. */
const BASE_LABEL_SLOT = { 390: [88, 70], 375: [60, 58], 360: [60, 58], 320: [60, 58] } as const;

test.describe("phone market list columns", () => {
	for (const width of [390, 375, 360, 320] as const) {
		test(`${width}px: header and rows share one grid and prices show in full in 14 languages`, async ({
			browser,
		}) => {
			const { context, page, pageErrors } = await openFixture(browser, width, 800);
			try {
				for (const locale of LOCALES) {
					await page.evaluate(
						({ markets, nextLocale }) =>
							window.renderMarketSelectorFixture({
								surface: "sheet",
								markets: markets as never,
								locale: nextLocale,
							}),
						{ markets: MARKETS, nextLocale: locale },
					);
					await waitForSheet(page);
					const reading = await page.evaluate(() => {
						const listbox = document.querySelector('[data-slot="drawer-popup"] [role="listbox"]');
						const header = listbox?.parentElement?.previousElementSibling?.firstElementChild as HTMLElement | null;
						if (!header) throw new Error("Missing list header");
						const width = (node: Element) => Math.round(node.getBoundingClientRect().width * 100) / 100;
						const rows = [...document.querySelectorAll('[role="listbox"] li')];
						const labels = [...header.children].slice(1).map((column) =>
							[...column.querySelectorAll<HTMLElement>("button span.truncate")].map((span) => ({
								client: span.clientWidth,
								scroll: span.scrollWidth,
							})),
						);
						return {
							header: [...header.children].map(width),
							rows: rows.map((row) => [...row.children].slice(1).map(width)),
							labels,
							cells: rows.map((row) => {
								const spans = [...row.children].slice(1).map((cell) => [...cell.querySelectorAll<HTMLElement>("span")]);
								const name = spans[0].find((span) => span.title && span.title === span.textContent);
								const price = spans[2][0];
								return {
									name: name ? { client: name.clientWidth, scroll: name.scrollWidth } : null,
									price: { text: price.textContent, client: price.clientWidth, scroll: price.scrollWidth },
								};
							}),
						};
					});
					expect(reading.header, locale).toEqual([...LIST_COLUMNS[width]]);
					for (const row of reading.rows) expect(row, locale).toEqual([...LIST_COLUMNS[width]]);
					expect(reading.cells.map((cell) => cell.price.text), locale).toEqual(["104,123", "0.00000123", "0.51234"]);
					for (const cell of reading.cells) {
						expect(cell.price.scroll, `${locale} ${cell.price.text}`).toBeLessThanOrEqual(cell.price.client);
						expect(cell.name?.client, locale).toBeGreaterThanOrEqual(
							Math.min(cell.name?.scroll ?? 0, BASE_NAME_SLOT[width]),
						);
					}
					const [volumeLabels, priceLabels] = reading.labels;
					for (const [labels, slot] of [
						[volumeLabels, BASE_LABEL_SLOT[width][0]],
						[priceLabels, BASE_LABEL_SLOT[width][1]],
					] as const) {
						for (const label of labels) {
							expect(label.client, locale).toBeGreaterThanOrEqual(Math.min(label.scroll, slot));
						}
					}
				}
				expect(pageErrors).toEqual([]);
			} finally {
				await context.close();
			}
		});
	}
});
