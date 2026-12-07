import { type Browser, expect, test } from "@playwright/test";

const LANDSCAPE_SAFE_AREA = { left: 44, right: 36 };
const SURFACE = { dark: "rgb(15, 26, 31)", light: "rgb(255, 255, 255)" } as const;
const MARKETS = [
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

interface SheetCase {
	width: number;
	height: number;
	safeArea: { left: number; right: number };
}

const CASES: SheetCase[] = [
	{ width: 667, height: 375, safeArea: LANDSCAPE_SAFE_AREA },
	{ width: 568, height: 320, safeArea: LANDSCAPE_SAFE_AREA },
	{ width: 667, height: 375, safeArea: { left: 0, right: 0 } },
	{ width: 390, height: 844, safeArea: { left: 0, right: 0 } },
	{ width: 320, height: 568, safeArea: { left: 0, right: 0 } },
];

async function openSheet(
	browser: Browser,
	{ width, height, safeArea }: SheetCase,
	theme: "dark" | "light",
	locale: "en" | "ar" | "ru",
) {
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
	const page = await context.newPage();
	const pageErrors: string[] = [];
	page.on("pageerror", (error) => pageErrors.push(error.message));
	await page.goto("/market-selector-layout.html");
	await page.waitForFunction(() => typeof window.renderMarketSelectorFixture === "function", undefined, {
		timeout: 120_000,
	});
	await page.evaluate(
		([left, right]) => {
			document.documentElement.style.setProperty("--sal", `${left}px`);
			document.documentElement.style.setProperty("--sar", `${right}px`);
		},
		[safeArea.left, safeArea.right],
	);
	await page.evaluate(
		({ markets, theme: nextTheme, locale: nextLocale }) =>
			window.renderMarketSelectorFixture({
				surface: "sheet",
				theme: nextTheme,
				locale: nextLocale,
				list: { scope: "perp", markets: markets as never },
			}),
		{ markets: MARKETS, theme, locale },
	);
	await expect(page.locator('[data-slot="drawer-popup"]')).toBeVisible();
	await expect
		.poll(() => page.locator('[data-slot="drawer-popup"]').evaluate((node) => getComputedStyle(node).opacity))
		.toBe("1");
	expect(pageErrors).toEqual([]);
	return { context, page };
}

test.describe("mobile market selector sheet and the horizontal safe area", () => {
	for (const sheetCase of CASES) {
		for (const theme of ["dark", "light"] as const) {
			for (const locale of ["en", "ar", "ru"] as const) {
				const { width, height, safeArea } = sheetCase;
				test(`${width}x${height} safe area ${safeArea.left}/${safeArea.right} ${theme} ${locale}`, async ({
					browser,
				}) => {
					const { context, page } = await openSheet(browser, sheetCase, theme, locale);
					try {
						const reading = await page.evaluate(
							({ left, right }) => {
								const popup = document.querySelector<HTMLElement>('[data-slot="drawer-popup"]');
								if (!popup) throw new Error("Missing selector sheet");
								const content = popup.firstElementChild as HTMLElement;
								const search = popup.querySelector<HTMLElement>('input[role="combobox"]');
								const headerButtons = content.firstElementChild?.querySelectorAll("button") ?? [];
								const close = headerButtons[headerButtons.length - 1];
								const rect = (node: Element | null | undefined) => {
									if (!node) return null;
									const box = node.getBoundingClientRect();
									return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
								};
								function topmost(points: { x: number; y: number }[]) {
									return points.map(({ x, y }) => {
										const hit = document.elementFromPoint(x, y);
										let opacity = 1;
										for (let node: Element | null = hit; node; node = node.parentElement) {
											opacity *= Number(getComputedStyle(node).opacity);
										}
										return {
											isSheet: hit === popup,
											background: hit ? getComputedStyle(hit).backgroundColor : "",
											visibility: hit ? getComputedStyle(hit).visibility : "",
											opacity,
										};
									});
								}
								const height = window.innerHeight;
								const width = window.innerWidth;
								const sample = (from: number, to: number) => {
									const points: { x: number; y: number }[] = [];
									for (const fx of [0.1, 0.5, 0.9]) {
										for (const fy of [0.1, 0.5, 0.9]) points.push({ x: from + (to - from) * fx, y: height * fy });
									}
									return points;
								};
								return {
									root: document.documentElement.className,
									dir: document.documentElement.dir,
									sheet: rect(popup),
									sheetBackground: getComputedStyle(popup).backgroundColor,
									content: rect(content),
									search: rect(search),
									close: rect(close),
									leftBand: left > 0 ? topmost(sample(0, left)) : [],
									rightBand: right > 0 ? topmost(sample(width - right, width)) : [],
								};
							},
							{ left: safeArea.left, right: safeArea.right },
						);

						expect(reading.root.split(/\s+/u)).toContain(theme);
						expect(reading.dir).toBe(locale === "ar" ? "rtl" : "ltr");
						expect(reading.sheetBackground).toBe(SURFACE[theme]);
						expect(reading.sheet).toEqual({ left: 0, right: width, top: 0, bottom: height });
						expect(reading.content?.left).toBe(safeArea.left);
						expect(reading.content?.right).toBe(width - safeArea.right);
						for (const control of [reading.search, reading.close]) {
							expect(control).not.toBeNull();
							expect(control?.left).toBeGreaterThanOrEqual(safeArea.left);
							expect(control?.right).toBeLessThanOrEqual(width - safeArea.right);
						}
						for (const band of [reading.leftBand, reading.rightBand]) {
							for (const point of band) {
								expect(point).toEqual({
									isSheet: true,
									background: SURFACE[theme],
									visibility: "visible",
									opacity: 1,
								});
							}
						}
						expect(reading.leftBand).toHaveLength(safeArea.left > 0 ? 9 : 0);
						expect(reading.rightBand).toHaveLength(safeArea.right > 0 ? 9 : 0);
					} finally {
						await context.close();
					}
				});
			}
		}
	}
});
