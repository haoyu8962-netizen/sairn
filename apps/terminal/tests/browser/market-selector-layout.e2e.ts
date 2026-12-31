import { readdirSync } from "node:fs";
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

async function waitForSheet(page: Page, rows = 3) {
	const popup = page.locator('[data-slot="drawer-popup"]');
	await expect(popup).toBeVisible();
	await expect.poll(() => popup.evaluate((node) => getComputedStyle(node).opacity)).toBe("1");
	await expect(page.locator('[role="listbox"] li')).toHaveCount(rows);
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
				const filters: string[] = [];
				for (let node: Element | null = hit; node; node = node.parentElement) {
					const style = getComputedStyle(node);
					opacity *= Number(style.opacity);
					const mask = style.getPropertyValue("mask-image") || "none";
					const webkitMask = style.getPropertyValue("-webkit-mask-image") || "none";
					if (mask !== "none" || webkitMask !== "none") masks.push(`${node.tagName}:${mask}|${webkitMask}`);
					if (style.clipPath !== "none") clips.push(`${node.tagName}:${style.clipPath}`);
					if (style.filter !== "none") filters.push(`${node.tagName}:${style.filter}`);
				}
				return {
					isSheet: hit === popup,
					background: hit ? getComputedStyle(hit).backgroundColor : "",
					visibility: hit ? getComputedStyle(hit).visibility : "",
					opacity,
					masks,
					clips,
					filters,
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

/** Counts the pixels of a screenshot that are not the given `rgb(...)` colour (each channel within 2). */
function countOffColourPixels(page: Page, frame: Buffer, colour: string) {
	return page.evaluate(
		async ({ frameData, expected }) => {
			const blob = await (await fetch(`data:image/png;base64,${frameData}`)).blob();
			const bitmap = await createImageBitmap(blob);
			const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
			const context = canvas.getContext("2d");
			if (!context) throw new Error("No 2d context");
			context.drawImage(bitmap, 0, 0);
			const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
			const [r, g, b] = (expected.match(/\d+/gu) ?? []).map(Number);
			let off = 0;
			for (let index = 0; index < data.length; index += 4) {
				if (Math.abs(data[index] - r) > 2 || Math.abs(data[index + 1] - g) > 2 || Math.abs(data[index + 2] - b) > 2) {
					off += 1;
				}
			}
			return off;
		},
		{ frameData: frame.toString("base64"), expected: colour },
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
						expect(reading.sheetPaint).toMatchObject({ opacity: 1, masks: [], clips: [], filters: [] });
						expect(reading.scrimBackground).toBe("rgba(0, 0, 0, 0)");
						expect(reading.content).toEqual([left, 0, width - right, height]);
						expect(reading.sections).toEqual([
							[left, 0, width - right, 70],
							[left, 70, width - right, 115],
							[left, 115, width - right, 180],
							[left, 180, width - right, height - 37],
							[left, height - 37, width - right, height],
						]);
						expect(reading.firstRow).toEqual([left, 180, width - right, 228]);
						for (const control of [reading.search, reading.close]) {
							expect(control).not.toBeNull();
							expect(control?.[0]).toBeGreaterThanOrEqual(left);
							expect(control?.[2]).toBeLessThanOrEqual(width - right);
						}
						expect(reading.leftBand).toHaveLength(left > 0 ? 9 : 0);
						expect(reading.rightBand).toHaveLength(right > 0 ? 9 : 0);
						for (const band of [
							{ x: 0, width: left },
							{ x: width - right, width: right },
						]) {
							if (band.width === 0) continue;
							const frame = await page.screenshot({
								clip: { x: band.x, y: 0, width: band.width, height },
								animations: "disabled",
							});
							expect(
								await countOffColourPixels(page, frame, SURFACE[theme]),
								`band at ${band.x} painted in the sheet colour`,
							).toBe(0);
						}
						for (const point of [...reading.leftBand, ...reading.rightBand]) {
							expect(point).toEqual({
								isSheet: true,
								background: SURFACE[theme],
								visibility: "visible",
								opacity: 1,
								masks: [],
								clips: [],
								filters: [],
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

const SWIPE_STARTS = {
	"first row": { x: 60, y: 200 },
	"search field": { x: 120, y: 35 },
	"column headers": { x: 60, y: 148 },
} as const;

test.describe("phone market selector touch", () => {
	for (const [label, start] of Object.entries(SWIPE_STARTS)) {
		test(`pulling down from the ${label} neither moves nor closes the sheet`, async ({ browser }) => {
			const { context, page, pageErrors } = await openFixture(browser, 390, 844);
			try {
				await page.evaluate(
					(markets) => window.renderMarketSelectorFixture({ surface: "sheet", markets: markets as never }),
					MARKETS,
				);
				await waitForSheet(page);
				const session = await context.newCDPSession(page);
				for (const { distance, steps } of [
					{ distance: 160, steps: 4 },
					{ distance: 560, steps: 24 },
				]) {
					await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
					for (let step = 1; step <= steps; step += 1) {
						const point = { x: start.x, y: start.y + (distance * step) / steps };
						await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
						const top = await page
							.locator('[data-slot="drawer-popup"]')
							.evaluate((node) => node.getBoundingClientRect().top);
						expect(top, `${distance}px pull, step ${step}`).toBe(0);
					}
					await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
					await page.waitForTimeout(400);
				}
				expect(await page.evaluate(() => document.documentElement.dataset.sheetCloseRequests ?? "0")).toBe("0");
				expect(await page.evaluate(() => window.scrollY)).toBe(0);
				await page.getByRole("button", { name: "Close", exact: true }).tap();
				expect(await page.evaluate(() => document.documentElement.dataset.sheetCloseRequests)).toBe("1");
				expect(pageErrors).toEqual([]);
			} finally {
				await context.close();
			}
		});
	}

	for (const width of [390, 320] as const) {
		for (const locale of ["en", "ar"] as const) {
			test(`${width}px ${locale}: every sort button owns a 32px tall target`, async ({ browser }) => {
				const { context, page, pageErrors } = await openFixture(browser, width, 568);
				try {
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
					const targets = await page.evaluate(() => {
						const list = document.querySelector('[data-slot="drawer-popup"] [role="listbox"]')?.parentElement;
						const buttons = [...(list?.previousElementSibling?.querySelectorAll("button") ?? [])];
						return buttons.map((button) => {
							const box = button.getBoundingClientRect();
							const owned = [0.1, 0.5, 0.9].every((fx) =>
								[1, box.height / 2, box.height - 1].every((dy) =>
									button.contains(document.elementFromPoint(box.left + box.width * fx, box.top + dy)),
								),
							);
							return { height: box.height, owned };
						});
					});
					expect(targets).toEqual(Array.from({ length: 4 }, () => ({ height: 32, owned: true })));
					expect(pageErrors).toEqual([]);
				} finally {
					await context.close();
				}
			});
		}
	}
});

const SELECTED_SUBCATEGORY_FILL = { light: "rgba(0, 17, 102, 0.1)", dark: "rgba(255, 255, 255, 0.12)" } as const;

const SUBCATEGORY_NAMES = {
	en: { scope: "Traditional Finance", chip: /^Filter by /u, stocks: "Filter by Stocks" },
	ar: { scope: "التمويل التقليدي", chip: /^تصفية حسب /u, stocks: "تصفية حسب الأسهم" },
} as const;

test.describe("phone market selector subcategory chips", () => {
	for (const theme of ["light", "dark"] as const) {
		for (const locale of ["en", "ar"] as const) {
			test(`${theme} ${locale}: the selected chip is a fill without an outline and selecting moves nothing`, async ({
				browser,
			}) => {
				const { context, page, pageErrors } = await openFixture(browser, 390, 844);
				try {
					await page.evaluate(
						({ markets, nextTheme, nextLocale }) =>
							window.renderMarketSelectorFixture({
								surface: "sheet",
								markets: markets as never,
								theme: nextTheme,
								locale: nextLocale,
							}),
						{ markets: MARKETS, nextTheme: theme, nextLocale: locale },
					);
					await waitForSheet(page);
					const names = SUBCATEGORY_NAMES[locale];
					const sheet = page.locator('[data-slot="drawer-popup"]');
					await sheet.getByRole("button", { name: names.scope, exact: true }).click();
					const chips = sheet.getByRole("button", { name: names.chip });
					const stocks = sheet.getByRole("button", { name: names.stocks, exact: true });
					await expect(chips).toHaveCount(6);

					const read = async () => {
						await chips.evaluateAll((nodes) =>
							Promise.all(
								nodes.flatMap((node) =>
									node.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
								),
							),
						);
						return chips.evaluateAll((nodes) =>
							nodes.map((node) => {
								const style = getComputedStyle(node);
								const box = node.getBoundingClientRect();
								return {
									pressed: node.getAttribute("aria-pressed"),
									background: style.backgroundColor,
									borders: [style.borderTop, style.borderRight, style.borderBottom, style.borderLeft],
									outline: style.outlineStyle,
									shadow: style.boxShadow.replace(/rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(?:, )?/gu, "") || "none",
									box: [box.left, box.top, box.width, box.height],
								};
							}),
						);
					};

					const before = await read();
					expect(before.map((chip) => chip.pressed)).toEqual(["true", "false", "false", "false", "false", "false"]);
					await stocks.tap();
					await expect(stocks).toHaveAttribute("aria-pressed", "true");
					const after = await read();
					expect(after.map((chip) => chip.pressed)).toEqual(["false", "true", "false", "false", "false", "false"]);
					expect(after.map((chip) => chip.box)).toEqual(before.map((chip) => chip.box));
					for (const chip of [...before, ...after]) {
						expect(chip.borders).toEqual(Array.from({ length: 4 }, () => "1px solid rgba(0, 0, 0, 0)"));
						expect(chip.outline).toBe("none");
						expect(chip.shadow).toBe("none");
						if (chip.pressed === "true") expect(chip.background).toBe(SELECTED_SUBCATEGORY_FILL[theme]);
						else expect(chip.background).toBe("rgba(0, 0, 0, 0)");
					}
					expect(pageErrors).toEqual([]);
				} finally {
					await context.close();
				}
			});
		}
	}
});

const BAR_WIDTHS = [390, 375, 361, 360, 359, 320] as const;
/**
 * Bar heights after the official sequential layout (2026-12-08 operator decision), worst and ordinary combination.
 * The base commit (35cb02cbd) read worst 67 / 73 / 73 / 73 / 71 / 71 and ordinary 67 / 67 / 67 / 67 / 65 / 71;
 * its maximum, 73px, is the ceiling.
 */
const BAR_HEIGHT = {
	worst: { 390: 73, 375: 73, 361: 73, 360: 73, 359: 71, 320: 71 },
	normal: { 390: 67, 375: 67, 361: 67, 360: 67, 359: 65, 320: 65 },
} as const;
const BAR_HEIGHT_CEILING = 73;
/**
 * Cells whose market name does not fit beside the price and is cut with an ellipsis (registered, waiting for the operator:
 * the spot name `ANSEM-19/USDC` may not drop its quote, docs/spot-market-names.md). Everything else shows the name in full.
 */
function expectedNameCut(width: number, combination: "worst" | "normal") {
	return combination === "worst" && (width === 375 || width === 361 || width === 360 || width === 320);
}

/** The trigger and the price sit side by side, so every one of the nine points hits the trigger. */
function expectedTriggerHits(_width: number, _locale: "en" | "ar", _combination: "worst" | "normal") {
	return { pattern: "111111111", lost: [] as string[] };
}

/** Computed placement of the expand button's 44px `::after` on the base commit (36×30px button, 1px border). */
const EXPAND_AFTER_PLACEMENT = { left: "17px", top: "14px", translate: "-50% -50%" };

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
		const change = price.parentElement?.querySelector<HTMLElement>("div[title]") ?? null;
		const lost: string[] = [];
		const nine = (
			target: Element,
			box: { left: number; top: number; width: number; height: number },
			record = false,
		) => {
			let pattern = "";
			for (const fy of [0.1, 0.5, 0.9]) {
				for (const fx of [0.1, 0.5, 0.9]) {
					const hit = document.elementFromPoint(box.left + box.width * fx, box.top + box.height * fy);
					const own = Boolean(hit && target.contains(hit));
					pattern += own ? "1" : "0";
					if (!own && record) {
						if (hit === price) lost.push("price");
						else if (hit && change?.contains(hit)) lost.push("change");
						else lost.push(hit?.tagName ?? "none");
					}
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
		const textBox = (node: Element) => {
			const range = document.createRange();
			range.selectNodeContents(node);
			return range.getBoundingClientRect();
		};
		const intersects = (
			first: { left: number; right: number; top: number; bottom: number },
			second: { left: number; right: number; top: number; bottom: number },
		) =>
			first.left < second.right && second.left < first.right && first.top < second.bottom && second.top < first.bottom;
		const priceText = textBox(price);
		const changeText = change ? textBox(change) : null;
		const visibleName = [...name.querySelectorAll("span")]
			.filter((part) => !part.classList.contains("sr-only"))
			.map((part) => part.textContent)
			.join("");
		const after = getComputedStyle(expand, "::after");
		const edgePoints = [
			[expandHitArea.left + 1, expandHitArea.top + 22],
			[expandHitArea.left + 43, expandHitArea.top + 22],
			[expandHitArea.left + 22, expandHitArea.top + 1],
			[expandHitArea.left + 22, expandHitArea.top + 43],
			[expandHitArea.left + 1, expandHitArea.top + 1],
			[expandHitArea.left + 43, expandHitArea.top + 1],
			[expandHitArea.left + 1, expandHitArea.top + 43],
			[expandHitArea.left + 43, expandHitArea.top + 43],
		];
		const triggerHits = nine(trigger, triggerBox, true);
		const foreignInTrigger: string[] = [];
		const radius = Number.parseFloat(getComputedStyle(trigger).borderTopLeftRadius);
		for (const fy of [0.1, 0.5, 0.9]) {
			const y = triggerBox.top + triggerBox.height * fy;
			const inCornerBand = y - triggerBox.top < radius || triggerBox.bottom - y < radius;
			for (let x = Math.ceil(triggerBox.left) + 0.5; x < triggerBox.right; x += 1) {
				if (inCornerBand && (x - triggerBox.left < radius || triggerBox.right - x < radius)) continue;
				const hit = document.elementFromPoint(x, y);
				if (hit && (trigger.contains(hit) || hit === price || change?.contains(hit))) continue;
				foreignInTrigger.push(`${hit?.tagName ?? "none"}@${x},${Math.round(y)}`);
			}
		}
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
			triggerHits,
			triggerLost: lost,
			triggerOverPrice: triggerBox.right > priceBox.left && triggerBox.left < priceBox.right,
			triggerOverText:
				intersects(triggerBox, priceText) || (changeText !== null && intersects(triggerBox, changeText)),
			expandOverText: [priceText, changeText].some(
				(box) =>
					box !== null &&
					intersects(
						{
							left: expandHitArea.left,
							right: expandHitArea.left + 44,
							top: expandHitArea.top,
							bottom: expandHitArea.top + 44,
						},
						box,
					),
			),
			nameCut: name.scrollWidth > name.clientWidth,
			triggerContentOverflow: trigger.scrollWidth > trigger.clientWidth,
			nameTitle: name.title,
			visibleName,
			nameText: name.textContent,
			nameVisibleRight: Math.min(textBox(name).right, name.getBoundingClientRect().right),
			nameVisibleLeft: Math.max(textBox(name).left, name.getBoundingClientRect().left),
			priceTextEdges: [priceText.left, priceText.right],
			triggerEdges: [triggerBox.left, triggerBox.right],
			expandHits: nine(expand, expandHitArea),
			expandEdgeHits: edgePoints
				.map(([x, y]) => {
					const hit = document.elementFromPoint(x, y);
					return hit && expand.contains(hit) ? "1" : "0";
				})
				.join(""),
			expandAfter: { width: after.width, height: after.height, transform: after.transform, scale: after.scale },
			expandAfterPlacement: { left: after.left, top: after.top, translate: after.translate },
			foreignInTrigger,
			expandHitAreaClearOfTrigger:
				expandHitArea.left >= triggerBox.right || expandHitArea.left + 44 <= triggerBox.left,
		};
	});
}

test.describe("phone market bar trigger", () => {
	for (const width of BAR_WIDTHS) {
		test(`${width}px: trigger and price side by side, trigger and expand hit areas and geometry`, async ({ browser }) => {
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
							const registered = expectedTriggerHits(width, locale, combination);
							expect(reading.triggerHits, `${label} registered trigger points`).toBe(registered.pattern);
							expect(reading.triggerLost, `${label} registered lost points`).toEqual(registered.lost);
							expect(reading.expandHits, label).toBe("111111111");
							expect(reading.expandEdgeHits, `${label} expand 44px edges`).toBe("11111111");
							expect(reading.expandAfter, `${label} expand hit area`).toEqual({
								width: "44px",
								height: "44px",
								transform: "none",
								scale: "none",
							});
							expect(reading.expandHitAreaClearOfTrigger, label).toBe(true);
							expect(reading.expandAfterPlacement, `${label} expand hit area centred on the button`).toEqual(
								EXPAND_AFTER_PLACEMENT,
							);
							expect(
								reading.foreignInTrigger,
								`${label} every 1px point of the three trigger rows (outside the rounded corners) hits the trigger, the price or the change`,
							).toEqual([]);
							expect(reading.height, label).toBe(BAR_HEIGHT[combination][width]);
							expect(reading.priceClipped, label).toBe(false);
							expect(reading.priceTitle, label).toBe(reading.priceText);
							expect(reading.height, `${label} at most the base maximum`).toBeLessThanOrEqual(BAR_HEIGHT_CEILING);
							expect(reading.triggerOverText, `${label} trigger box clear of the price and change text`).toBe(false);
							expect(
								locale === "ar"
									? reading.triggerEdges[0] - reading.priceTextEdges[1]
									: reading.priceTextEdges[0] - reading.triggerEdges[1],
								`${label} the price follows the trigger after the row gap`,
							).toBeCloseTo(width < 360 ? 8 : 12, 0);
							expect(reading.expandOverText, `${label} expand hit area clear of the price and change text`).toBe(false);
							expect(
								locale === "ar"
									? reading.priceTextEdges[1] <= reading.nameVisibleLeft
									: reading.nameVisibleRight <= reading.priceTextEdges[0],
								`${label} visible name ends before the price starts`,
							).toBe(true);
							expect(reading.nameCut, `${label} registered name cut`).toBe(expectedNameCut(width, combination));
							expect(reading.triggerContentOverflow, `${label} name, caret and badges stay inside the trigger`).toBe(false);
							expect(reading.nameTitle, `${label} full name in the title`).toBe(BARS[combination].pairName);
							expect(reading.nameText, `${label} full name in the text`).toBe(BARS[combination].pairName);
							expect(reading.visibleName, `${label} visible name`).toBe(
								combination === "normal" ? "FARTCOIN" : BARS[combination].pairName,
							);
						}
					}
				}
				await page.evaluate(
					(bar) => window.renderMarketSelectorFixture({ surface: "bar", bar: bar as never, numberFormat: "de-DE" }),
					BARS.worst,
				);
				const german = await readBar(page);
				expect(german.priceText).toBe("0,00000123");
				expect(german.triggerHits).toBe(expectedTriggerHits(width, "en", "worst").pattern);
				expect(german.priceClipped).toBe(false);
				for (const locale of ["en", "ar"] as const) {
					for (const combination of ["worst", "normal"] as const) {
						await page.evaluate(
							({ bar, nextLocale }) =>
								window.renderMarketSelectorFixture({ surface: "bar", bar: bar as never, locale: nextLocale }),
							{ bar: { ...BARS[combination], price: null }, nextLocale: locale },
						);
						const loading = await readBar(page);
						const label = `loading ${locale} ${combination}`;
						expect(loading.priceText, label).toBe("0");
						expect(loading.triggerHits, label).toBe("111111111");
						expect(loading.triggerOverText, label).toBe(false);
						expect(loading.expandOverText, label).toBe(false);
						expect(loading.triggerContentOverflow, label).toBe(false);
						expect(loading.height, label).toBeLessThanOrEqual(BAR_HEIGHT_CEILING);
					}
				}
				expect(pageErrors).toEqual([]);
			} finally {
				await context.close();
			}
		});
	}
});

/** Market-list columns [market, volume, price] per width. */
const LIST_COLUMNS = {
	390: [156, 102, 84],
	375: [183, 74, 78],
	361: [169, 74, 78],
	360: [168, 74, 78],
	359: [167, 74, 78],
	320: [128, 74, 78],
} as const;
/** Column gap per width: 8px from 390px, 4px below. */
const LIST_GAP = { 390: 8, 375: 4, 361: 4, 360: 4, 359: 4, 320: 4 } as const;
/** Visible width of the market name on the base commit; the new grid must not show less. */
const BASE_NAME_SLOT = { 390: 77, 375: 102, 361: 88, 360: 87, 359: 86, 320: 47 } as const;
/** Sort-label slots on the base commit: [volume column, price column]. */
const BASE_LABEL_SLOT = {
	390: [88, 70],
	375: [60, 58],
	361: [60, 58],
	360: [60, 58],
	359: [60, 58],
	320: [60, 58],
} as const;

test.describe("phone market list columns", () => {
	for (const width of BAR_WIDTHS) {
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
						const edges = (node: Element) => {
							const box = node.getBoundingClientRect();
							return [Math.round(box.left * 100) / 100, Math.round(box.right * 100) / 100];
						};
						const rows = [...document.querySelectorAll('[role="listbox"] li')];
						const labels = [...header.children].slice(1).map((column) =>
							[...column.querySelectorAll<HTMLElement>("button span.truncate")].map((span) => ({
								client: span.clientWidth,
								scroll: span.scrollWidth,
							})),
						);
						return {
							header: [...header.children].map(width),
							headerEdges: [...header.children].map(edges),
							rowEdges: rows.map((row) => [...row.children].slice(1).map(edges)),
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
					const [nameWidth, volumeWidth, priceWidth] = LIST_COLUMNS[width];
					const gap = LIST_GAP[width];
					const ltrEdges = [
						[16, 16 + nameWidth],
						[16 + nameWidth + gap, 16 + nameWidth + gap + volumeWidth],
						[width - 16 - priceWidth, width - 16],
					];
					const expectedEdges = locale === "ar" ? ltrEdges.map(([left, right]) => [width - right, width - left]) : ltrEdges;
					for (const columns of [reading.headerEdges, ...reading.rowEdges]) {
						expect(columns, locale).toHaveLength(3);
						columns.forEach(([left, right], index) => {
							expect(left, `${locale} column ${index} left`).toBeCloseTo(expectedEdges[index][0], 0);
							expect(right, `${locale} column ${index} right`).toBeCloseTo(expectedEdges[index][1], 0);
						});
					}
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

interface PriceArea {
	x: number;
	y: number;
	width: number;
	height: number;
	color: string;
}

function readPriceArea(page: Page): Promise<PriceArea> {
	return page.evaluate(() => {
		const price = document.querySelector<HTMLElement>('[data-boneyard="market-price"] span');
		if (!price) throw new Error("Missing price");
		const range = document.createRange();
		range.selectNodeContents(price);
		const box = range.getBoundingClientRect();
		const x = Math.floor(box.left);
		const y = Math.floor(box.top);
		return {
			x,
			y,
			width: Math.ceil(box.right) - x,
			height: Math.ceil(box.bottom) - y,
			color: getComputedStyle(price).color,
		};
	});
}

/**
 * Counts the solid price-glyph pixels that changed between the reference frame and another frame. The glyph
 * mask comes from a frame with the trigger hidden, so a pixel of the market name drawn in the same colour
 * is never mistaken for the price. Decoded in the page with `createImageBitmap`, so no PNG library is needed.
 */
function countReplacedGlyphPixels(page: Page, priceOnly: Buffer, reference: Buffer, frame: Buffer, color: string) {
	return page.evaluate(
		async ({ maskData, referenceData, frameData, textColor }) => {
			async function pixels(base64: string) {
				const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
				const bitmap = await createImageBitmap(blob);
				const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
				const context = canvas.getContext("2d");
				if (!context) throw new Error("No 2d context");
				context.drawImage(bitmap, 0, 0);
				return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
			}
			const [r, g, b] = (textColor.match(/\d+(\.\d+)?/gu) ?? []).map(Number);
			const mask = await pixels(maskData);
			const before = await pixels(referenceData);
			const after = await pixels(frameData);
			let glyph = 0;
			let replaced = 0;
			for (let index = 0; index < before.length; index += 4) {
				const solid =
					Math.abs(mask[index] - r) <= 2 && Math.abs(mask[index + 1] - g) <= 2 && Math.abs(mask[index + 2] - b) <= 2;
				if (!solid) continue;
				glyph += 1;
				const changed =
					Math.abs(after[index] - before[index]) > 1 ||
					Math.abs(after[index + 1] - before[index + 1]) > 1 ||
					Math.abs(after[index + 2] - before[index + 2]) > 1;
				if (changed) replaced += 1;
			}
			return { glyph, replaced };
		},
		{
			maskData: priceOnly.toString("base64"),
			referenceData: reference.toString("base64"),
			frameData: frame.toString("base64"),
			textColor: color,
		},
	);
}

function countChangedPixels(page: Page, before: Buffer, after: Buffer) {
	return page.evaluate(
		async ({ beforeData, afterData }) => {
			async function pixels(base64: string) {
				const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
				const bitmap = await createImageBitmap(blob);
				const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
				const context = canvas.getContext("2d");
				if (!context) throw new Error("No 2d context");
				context.drawImage(bitmap, 0, 0);
				return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
			}
			const first = await pixels(beforeData);
			const second = await pixels(afterData);
			let changed = 0;
			for (let index = 0; index < first.length; index += 4) {
				if (
					Math.abs(first[index] - second[index]) > 1 ||
					Math.abs(first[index + 1] - second[index + 1]) > 1 ||
					Math.abs(first[index + 2] - second[index + 2]) > 1
				) {
					changed += 1;
				}
			}
			return changed;
		},
		{ beforeData: before.toString("base64"), afterData: after.toString("base64") },
	);
}

test.describe("phone market bar trigger feedback over the price", () => {
	for (const width of BAR_WIDTHS) {
		for (const pointer of ["mouse", "touch"] as const) {
			test(`${width}px ${pointer}: hover and press never repaint the price, press shows at both hittable ends of the trigger, and each registered trigger point opens the selector`, async ({
				browser,
			}) => {
				const context = await browser.newContext({
					viewport: { width, height: 700 },
					deviceScaleFactor: 1,
					hasTouch: pointer === "touch",
					isMobile: pointer === "touch",
				});
				const page = await context.newPage();
				const pageErrors: string[] = [];
				page.on("pageerror", (error) => pageErrors.push(error.message));
				try {
					await page.goto("/market-selector-layout.html");
					await page.waitForFunction(() => typeof window.renderMarketSelectorFixture === "function", undefined, {
						timeout: 120_000,
					});
					for (const theme of ["dark", "light"] as const) {
						for (const locale of ["en", "ar"] as const) {
							for (const combination of ["worst", "normal"] as const) {
								const label = `${theme} ${locale} ${combination}`;
								await page.mouse.move(1, 690);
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
								const area = await readPriceArea(page);
								const clip = { x: area.x, y: area.y, width: area.width, height: area.height };
								const trigger = page.locator('[data-slot="mobile-market-selector"]');
								const box = await trigger.boundingBox();
								if (!box) throw new Error("Missing trigger box");
								await trigger.evaluate((node) => {
									(node as HTMLElement).style.visibility = "hidden";
								});
								const priceOnly = await page.screenshot({ clip, animations: "disabled" });
								await trigger.evaluate((node) => {
									(node as HTMLElement).style.removeProperty("visibility");
								});
								const reference = await page.screenshot({ clip, animations: "disabled" });
								const restFill = await trigger.evaluate((node) => getComputedStyle(node).backgroundColor);
								const target = { x: box.x + box.width * 0.5, y: box.y + box.height * 0.5 };
								const triggerClip = {
									x: Math.floor(box.x),
									y: Math.floor(box.y),
									width: Math.ceil(box.width),
									height: Math.ceil(box.height),
								};
								const triggerRest = await page.screenshot({ clip: triggerClip, animations: "disabled" });
								const states: Record<string, Buffer> = {};
								let hoverFrame: Buffer | undefined;
								if (pointer === "mouse") {
									await page.mouse.move(target.x, target.y);
									await page.waitForTimeout(250);
									states.hover = await page.screenshot({ clip, animations: "disabled" });
									const triggerHover = await page.screenshot({ clip: triggerClip, animations: "disabled" });
									hoverFrame = triggerHover;
									expect(
										await countChangedPixels(page, triggerRest, triggerHover),
										`${label} trigger hover feedback`,
									).toBeGreaterThan(20);
								}
								await page.mouse.move(target.x, target.y);
								await page.mouse.down();
								await page.waitForTimeout(250);
								const pressedFill = await trigger.evaluate((node) => getComputedStyle(node).backgroundColor);
								states.press = await page.screenshot({ clip, animations: "disabled" });
								const triggerPress = await page.screenshot({ clip: triggerClip, animations: "disabled" });
								await page.mouse.up();
								await page.mouse.move(1, 690);
								await page.waitForTimeout(250);
								states.rest = await page.screenshot({ clip, animations: "disabled" });

								expect(restFill, `${label} rest fill`).toBe("rgba(0, 0, 0, 0)");
								expect(pressedFill, `${label} press feedback`).not.toBe(restFill);
								expect(
									await countChangedPixels(page, triggerRest, triggerPress),
									`${label} trigger press feedback`,
								).toBeGreaterThan(20);
								if (hoverFrame && theme === "light") {
									expect(
										await countChangedPixels(page, hoverFrame, triggerPress),
										`${label} trigger press differs from hover`,
									).toBeGreaterThan(20);
								}

								const middleRow = expectedTriggerHits(width, locale, combination).pattern.slice(3, 6);
								const hittable = [0.1, 0.5, 0.9].filter((_, column) => middleRow[column] === "1");
								const ends = {
									start: locale === "ar" ? Math.max(...hittable) : Math.min(...hittable),
									end: locale === "ar" ? Math.min(...hittable) : Math.max(...hittable),
								};
								for (const [side, fx] of Object.entries(ends)) {
									const point = { x: box.x + box.width * fx, y: target.y };
									await page.mouse.move(point.x, point.y);
									await page.mouse.down();
									await page.waitForTimeout(250);
									const edgeFill = await trigger.evaluate((node) => getComputedStyle(node).backgroundColor);
									const edgeFrame = await page.screenshot({ clip: triggerClip, animations: "disabled" });
									await page.mouse.move(1, 690);
									await page.mouse.up();
									await page.waitForTimeout(250);
									expect(edgeFill, `${label} logical ${side} (${fx}) press fill`).toBe(pressedFill);
									expect(
										await countChangedPixels(page, triggerRest, edgeFrame),
										`${label} logical ${side} (${fx}) press feedback`,
									).toBeGreaterThan(20);
									if (hoverFrame && theme === "light") {
										expect(
											await countChangedPixels(page, hoverFrame, edgeFrame),
											`${label} logical ${side} (${fx}) press differs from hover`,
										).toBeGreaterThan(20);
									}
								}

								const expandButton = page.locator('[data-slot="mobile-market-bar"] button[aria-expanded]');
								const expandBox = await expandButton.boundingBox();
								if (!expandBox) throw new Error("Missing expand box");
								const expandClip = {
									x: Math.floor(expandBox.x),
									y: Math.floor(expandBox.y),
									width: Math.ceil(expandBox.width),
									height: Math.ceil(expandBox.height),
								};
								const expandCentre = { x: expandBox.x + expandBox.width / 2, y: expandBox.y + expandBox.height / 2 };
								const expandBefore = await page.screenshot({ clip: expandClip, animations: "disabled" });
								await page.mouse.move(expandCentre.x, expandCentre.y);
								await page.waitForTimeout(250);
								const expandHover = await page.screenshot({ clip: expandClip, animations: "disabled" });
								await page.mouse.down();
								await page.waitForTimeout(250);
								const expandPress = await page.screenshot({ clip: expandClip, animations: "disabled" });
								await page.mouse.move(1, 690);
								await page.mouse.up();
								await page.waitForTimeout(250);
								expect(
									await countChangedPixels(page, expandBefore, expandPress),
									`${label} expand press feedback`,
								).toBeGreaterThan(20);
								if (pointer === "mouse" && theme === "light") {
									expect(
										await countChangedPixels(page, expandHover, expandPress),
										`${label} expand press differs from hover`,
									).toBeGreaterThan(20);
								}
								for (const [state, frame] of Object.entries(states)) {
									const counts = await countReplacedGlyphPixels(page, priceOnly, reference, frame, area.color);
									expect(counts.glyph, `${label} ${state} glyph pixels`).toBeGreaterThan(20);
									expect(counts.replaced, `${label} ${state} replaced price pixels`).toBe(0);
								}

								// The bar fixture counts clicks on the trigger only, so a point that lands on the price or the change adds nothing.
								await page.evaluate(() => {
									document.documentElement.dataset.triggerClicks = "0";
								});
								for (const fy of [0.1, 0.5, 0.9]) {
									for (const fx of [0.1, 0.5, 0.9]) {
										await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
									}
								}
								expect(
									await page.evaluate(() => document.documentElement.dataset.triggerClicks),
									`${label} clicks`,
								).toBe(String([...expectedTriggerHits(width, locale, combination).pattern].filter((point) => point === "1").length));
							}
						}
					}
					expect(pageErrors).toEqual([]);
				} finally {
					await context.close();
				}
			});
		}
	}
});

test.describe("phone market bar expand button with real touch input", () => {
	for (const width of [390, 360, 320] as const) {
		test(`${width}px: a tap expands the details and a second tap collapses them`, async ({ browser }) => {
			const context = await browser.newContext({ viewport: { width, height: 700 }, hasTouch: true, isMobile: true });
			const page = await context.newPage();
			try {
				await page.goto("/market-selector-layout.html");
				await page.waitForFunction(() => typeof window.renderMarketSelectorFixture === "function", undefined, {
					timeout: 120_000,
				});
				for (const locale of ["en", "ar"] as const) {
					await page.evaluate(
						({ bar, nextLocale }) =>
							window.renderMarketSelectorFixture({ surface: "bar", bar: bar as never, locale: nextLocale }),
						{ bar: BARS.worst, nextLocale: locale },
					);
					const expand = page.locator('[data-slot="mobile-market-bar"] button[aria-expanded]');
					const details = page.locator('[data-slot="fixture-market-details"]');
					await expect(expand, locale).toHaveAttribute("aria-expanded", "false");
					await expect(details, locale).toHaveCount(0);
					const box = await expand.boundingBox();
					if (!box) throw new Error("Missing expand box");
					await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
					await expect(expand, locale).toHaveAttribute("aria-expanded", "true");
					await expect(expand, locale).toHaveAttribute("aria-controls", "fixture-market-details");
					await expect(details, locale).toBeVisible();
					await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
					await expect(expand, locale).toHaveAttribute("aria-expanded", "false");
					await expect(details, locale).toHaveCount(0);
				}
			} finally {
				await context.close();
			}
		});
	}
});

test.describe("phone market bar expand button with a mouse click", () => {
	test("360px: a click expands the details and a second click collapses them", async ({ browser }) => {
		const { context, page, pageErrors } = await openFixture(browser, 360, 700);
		try {
			for (const locale of ["en", "ar"] as const) {
				await page.evaluate(
					({ bar, nextLocale }) =>
						window.renderMarketSelectorFixture({ surface: "bar", bar: bar as never, locale: nextLocale }),
					{ bar: BARS.worst, nextLocale: locale },
				);
				const expand = page.locator('[data-slot="mobile-market-bar"] button[aria-expanded]');
				const details = page.locator('[data-slot="fixture-market-details"]');
				await expect(expand, locale).toHaveAttribute("aria-expanded", "false");
				const box = await expand.boundingBox();
				if (!box) throw new Error("Missing expand box");
				await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
				await expect(expand, locale).toHaveAttribute("aria-expanded", "true");
				await expect(details, locale).toBeVisible();
				await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
				await expect(expand, locale).toHaveAttribute("aria-expanded", "false");
				await expect(details, locale).toHaveCount(0);
			}
			expect(pageErrors).toEqual([]);
		} finally {
			await context.close();
		}
	});
});

test.describe("phone market bar price stays a text target", () => {
	for (const width of [360, 320] as const) {
		test(`${width}px: the price digit next to the trigger starts a double-click and a drag selection and shows the title`, async ({
			browser,
		}) => {
			const context = await browser.newContext({ viewport: { width, height: 700 }, deviceScaleFactor: 1 });
			const page = await context.newPage();
			try {
				await page.goto("/market-selector-layout.html");
				await page.waitForFunction(() => typeof window.renderMarketSelectorFixture === "function", undefined, {
					timeout: 120_000,
				});
				for (const locale of ["en", "ar"] as const) {
					for (const combination of ["worst", "normal"] as const) {
						const label = `${locale} ${combination}`;
						await page.mouse.move(1, 690);
						await page.evaluate(
							({ bar, nextLocale }) =>
								window.renderMarketSelectorFixture({
									surface: "bar",
									bar: bar as never,
									theme: "light",
									locale: nextLocale,
								}),
							{ bar: BARS[combination], nextLocale: locale },
						);
						const geometry = await page.evaluate((rtl) => {
							const price = document.querySelector<HTMLElement>('[data-boneyard="market-price"] span');
							const text = price?.firstChild;
							if (!price || !(text instanceof Text)) throw new Error("Missing price text");
							const glyphRange = document.createRange();
							const index = rtl ? text.length - 1 : 0;
							glyphRange.setStart(text, index);
							glyphRange.setEnd(text, index + 1);
							const glyph = glyphRange.getBoundingClientRect();
							const wholeRange = document.createRange();
							wholeRange.selectNodeContents(price);
							const whole = wholeRange.getBoundingClientRect();
							return {
								text: price.textContent ?? "",
								glyph: { x: glyph.left + glyph.width / 2, y: glyph.top + glyph.height / 2 },
								start: rtl ? whole.right - 1 : whole.left + 1,
								end: rtl ? whole.left + 0.5 : whole.right - 0.5,
								y: whole.top + whole.height / 2,
							};
						}, locale === "ar");
						expect(geometry.text, label).toBe(combination === "worst" ? "0.00000123" : "0.51234");
						const topmost = await page.evaluate(({ x, y }) => {
							const hit = document.elementFromPoint(x, y) as HTMLElement | null;
							const price = document.querySelector('[data-boneyard="market-price"] span');
							return { isPrice: hit === price, title: hit?.title ?? null };
						}, geometry.glyph);
						expect(topmost, `${label} topmost at the digit next to the trigger`).toEqual({
							isPrice: true,
							title: geometry.text,
						});
						await page.evaluate(() => getSelection()?.removeAllRanges());
						await page.mouse.dblclick(geometry.glyph.x, geometry.glyph.y);
						expect(await page.evaluate(() => getSelection()?.toString()), `${label} double click`).toBe(geometry.text);
						await page.evaluate(() => getSelection()?.removeAllRanges());
						await page.mouse.move(geometry.start, geometry.y);
						await page.mouse.down();
						await page.mouse.move(geometry.end, geometry.y, { steps: 8 });
						await page.mouse.up();
						expect(await page.evaluate(() => getSelection()?.toString()), `${label} drag`).toBe(geometry.text);
					}
				}
			} finally {
				await context.close();
			}
		});
	}
});

/**
 * Market icons in the phone sheet (docs/market-icons.md). The icon host is answered here the way it answers for real:
 * an SVG for a file it has, and its application page with status 200 for a file it does not have.
 */
test.describe("phone market selector icons", () => {
	const ICON_FILES = ["ETH", "S", "BTC", "PEPE", "xyz:NVDA", "CC_spot", "XMR"];
	const LIGHT_PLATE = "rgb(255, 255, 255)";
	const DARK_PLATE = "rgb(13, 23, 28)";
	const NO_PLATE = "rgba(0, 0, 0, 0)";
	const DISC = { size: 26, inside: true, colors: ["rgb(63, 81, 93)", "rgb(255, 255, 255)"] };
	const ICON_MARKETS = [
		["ETH", "perp", "ETH-USDC"],
		["S", "perp", "S-USDC"],
		["BTC", "perp", "BTC-USDC"],
		["kPEPE", "perp", "kPEPE-USDC"],
		["io:NVDA", "builderPerp", "NVDA-USDC"],
		["io:SMH", "builderPerp", "SMH-USDC"],
		["@1121", "spot", "CC/USDC"],
		["@1189", "spot", "XMR2/USDC", "0x5f0c311fab64ce729122ed14d39c7332"],
		["@260", "spot", "XMR1/USDC", "0x00000000000000000000000000000001"],
		["xyz:NATGAS", "builderPerp", "NATGAS-USDC"],
		["xyz:GIGADEV", "builderPerp", "GIGADEV-USDC"],
		["io:LMT", "builderPerp", "LMT-USDC"],
		["xyz:NOICON", "builderPerp", "NOICON-USDC"],
		["@281", "spot", "WWB/USDC", "0x00000000000000000000000000000002"],
		["@357", "spot", "KITTEN/USDC", "0x3bd699153fef2806ffe90f3175d916db"],
	].map(([name, kind, pairName, tokenId], index) => ({
		name,
		kind,
		pairName,
		tokenId,
		szDecimals: 2,
		markPx: "10",
		prevDayPx: "9",
		dayNtlVlm: String(20_000_000 - index * 1_000_000),
		openInterest: "1000",
	}));

	for (const theme of ["light", "dark"] as const) {
		test(`loads each market's icon file on its plate, or draws its ticker, ${theme}`, async ({ browser }) => {
			const { context, page } = await openFixture(browser, 390, 844);
			try {
				let releaseEth = () => {};
				const ethHeld = new Promise<void>((resolve) => {
					releaseEth = resolve;
				});
				await page.route("https://app.hyperliquid.xyz/coins/**", async (route) => {
					const file = decodeURIComponent(new URL(route.request().url()).pathname).slice("/coins/".length, -".svg".length);
					if (file === "ETH") await ethHeld;
					return ICON_FILES.includes(file)
						? route.fulfill({
								contentType: "image/svg+xml",
								body: '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><circle cx="28" cy="28" r="9" fill="#808080"/></svg>',
							})
						: route.fulfill({ contentType: "text/html", body: "<!doctype html><title>app</title>" });
				});
				await page.evaluate(
					({ markets, nextTheme }) =>
						window.renderMarketSelectorFixture({ surface: "sheet", markets: markets as never, theme: nextTheme }),
					{ markets: ICON_MARKETS, nextTheme: theme },
				);
				await waitForSheet(page, ICON_MARKETS.length);
				const readIcons = () =>
					page.evaluate(() =>
						Object.fromEntries(
							[...document.querySelectorAll<HTMLElement>('[role="listbox"] .rounded-full.overflow-hidden')].map((icon) => {
								const image = icon.querySelector("img");
								if (image) {
									return [
										image.alt,
										{
											file: decodeURIComponent(image.src.split("/coins/")[1]),
											loaded: image.complete && image.naturalWidth > 0,
											plate: getComputedStyle(image).backgroundColor,
										},
									];
								}
								const [drawing, disc, ticker] = ["svg", "circle", "text"].map(
									(selector) => icon.querySelector(selector) as SVGElement,
								);
								const outer = drawing.getBoundingClientRect();
								const inner = ticker.getBoundingClientRect();
								return [
									drawing.getAttribute("aria-label"),
									{
										ticker: ticker.textContent,
										size: outer.width,
										inside:
											inner.width > 0 &&
											Math.hypot(inner.width / 2, Number.parseFloat(getComputedStyle(ticker).fontSize) * 0.35 * (outer.width / 56)) <
												outer.width / 2,
										colors: [disc, ticker].map((shape) => getComputedStyle(shape).fill),
									},
								];
							}),
						),
					);
				const settled = {
					S: { file: "S.svg", loaded: true, plate: DARK_PLATE },
					BTC: { file: "BTC.svg", loaded: true, plate: NO_PLATE },
					kPEPE: { file: "PEPE.svg", loaded: true, plate: NO_PLATE },
					NVDA: { file: "xyz:NVDA.svg", loaded: true, plate: NO_PLATE },
					SMH: { ticker: "SMH", ...DISC },
					"CC/USDC": { file: "CC_spot.svg", loaded: true, plate: NO_PLATE },
					"XMR2/USDC": { file: "XMR.svg", loaded: true, plate: NO_PLATE },
					"XMR1/USDC": { ticker: "XMR1", ...DISC },
					LMT: { file: "lockheed-martin.svg", loaded: true, plate: NO_PLATE },
					NOICON: { ticker: "NO", ...DISC },
					"WWB/USDC": { ticker: "WWB", ...DISC },
					"KITTEN/USDC": { file: "kittenswap.webp", loaded: true, plate: NO_PLATE },
					NATGAS: { file: "natural-gas.svg", loaded: true, plate: NO_PLATE },
					GIGADEV: { file: "gigadevice.webp", loaded: true, plate: NO_PLATE },
				};
				await expect.poll(readIcons).toEqual({ ...settled, ETH: { file: "ETH.svg", loaded: false, plate: NO_PLATE } });
				releaseEth();
				await expect
					.poll(readIcons)
					.toEqual({ ...settled, ETH: { file: "ETH.svg", loaded: true, plate: LIGHT_PLATE } });
			} finally {
				await context.close();
			}
		});
	}

	test("decodes every icon file of this repository, opaque over the whole disc", async ({ browser }) => {
		const { context, page } = await openFixture(browser, 390, 844);
		try {
			const files = readdirSync(new URL("../../public/coins/", import.meta.url)).filter((file) => !file.endsWith(".txt"));
			expect(files.length).toBeGreaterThan(30);
			const problems = await page.evaluate(async (names) => {
				const found: string[] = [];
				for (const name of names) {
					const image = new Image();
					image.src = `/coins/${name}`;
					if (!(await image.decode().then(() => true, () => false))) {
						found.push(`${name}: not an image`);
						continue;
					}
					const canvas = document.createElement("canvas");
					canvas.width = canvas.height = 56;
					const context = canvas.getContext("2d") as CanvasRenderingContext2D;
					context.drawImage(image, 0, 0, 56, 56);
					const clear = Array.from({ length: 72 }, (_, step) => (step * Math.PI) / 36).filter((angle) => {
						const [x, y] = [Math.cos(angle), Math.sin(angle)].map((side) => Math.floor(28 + side * 26));
						return context.getImageData(x, y, 1, 1).data[3] < 250;
					});
					if (clear.length > 0) found.push(`${name}: ${clear.length} clear points`);
				}
				return found;
			}, files);
			expect(problems).toEqual([]);
		} finally {
			await context.close();
		}
	});

	test("loads the icons that failed offline once the network returns", async ({ browser }) => {
		const { context, page } = await openFixture(browser, 390, 844);
		try {
			let requests = 0;
			let reachable = false;
			await page.route("https://app.hyperliquid.xyz/coins/**", (route) => {
				requests += 1;
				return reachable
					? route.fulfill({
							contentType: "image/svg+xml",
							body: '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"/>',
						})
					: route.abort("internetdisconnected");
			});
			await page.evaluate(
				(markets) => window.renderMarketSelectorFixture({ surface: "sheet", markets: markets as never, theme: "dark" }),
				ICON_MARKETS.filter(({ name }) => name === "BTC" || name === "S"),
			);
			await waitForSheet(page, 2);
			const discs = page.locator('[role="listbox"] svg[role="img"]');
			const images = page.locator('[role="listbox"] .rounded-full.overflow-hidden img');
			await expect(discs).toHaveCount(2);
			await context.setOffline(true);
			reachable = true;
			expect(requests).toBe(2);
			await context.setOffline(false);
			await expect(images).toHaveCount(2);
			await expect(discs).toHaveCount(0);
			expect(requests).toBe(4);
		} finally {
			await context.close();
		}
	});
});
