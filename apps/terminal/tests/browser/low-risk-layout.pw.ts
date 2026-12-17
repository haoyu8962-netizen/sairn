import { expect, type Page, test } from "@playwright/test";

/*
 * Batch 6 of the 2026-12-07 UI audit (docs/layout-integrity.md, 低风险布局合批). Real components in a fixture:
 * the phone header, the restricted-jurisdiction and offline banners above a stand-in workspace, the shared
 * Pagination inside a form, the PNL share dialog and the Portfolio chart. Input is Playwright protocol input and
 * the context's offline switch; readings are rendered geometry and hit tests in Chromium (the Chrome channel
 * locally). Expected values are written here, never read from the components.
 */

const LOCALES = ["en", "ar", "es", "fr", "hi", "id", "ja", "ko", "pt", "ru", "tr", "vi", "zh", "zh-TW"] as const;
const THEMES = ["dark", "light"] as const;
type Theme = (typeof THEMES)[number];

async function open(
	page: Page,
	query: Record<string, string>,
	viewport: { width: number; height: number },
	theme: Theme = "dark",
) {
	await page.setViewportSize(viewport);
	const params = new URLSearchParams({ theme, ...query });
	await page.goto(`/low-risk-layout.html?${params.toString()}`);
	await expect.poll(() => page.evaluate(() => window.__sairnLowRiskLayout?.ready === true)).toBe(true);
	await page.evaluate(() => document.fonts.ready);
	const root = await page.evaluate(() => ({
		classes: [...document.documentElement.classList],
		lang: document.documentElement.lang,
		background: getComputedStyle(document.body).backgroundColor,
	}));
	expect(root.classes, "the requested theme reached the document").toContain(theme);
	expect(root.classes).not.toContain(theme === "dark" ? "light" : "dark");
	expect(root.lang).toBe(query.locale ?? "en");
}

interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/**
 * The area a control answers to: its border box and every absolutely positioned `::before` / `::after` box,
 * which this code base uses to widen touch targets. Each box is read from computed styles; a pseudo box whose
 * size cannot be read from its insets fails the test instead of being guessed.
 */
async function hitAreas(page: Page, selector: string) {
	return page.locator(selector).evaluateAll((elements) =>
		elements.flatMap((element) => {
			const rect = element.getBoundingClientRect();
			if (rect.width === 0 || rect.height === 0) return [];
			const boxes = [{ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }];
			for (const pseudo of ["::before", "::after"]) {
				const style = getComputedStyle(element, pseudo);
				if (style.content === "none" || style.content === "normal" || style.display === "none") continue;
				if (style.position === "static" || style.position === "relative") continue;
				if (style.position !== "absolute") throw new Error(`${pseudo} of ${element.outerHTML.slice(0, 80)} is not absolute`);
				const inset = [style.top, style.right, style.bottom, style.left].map((value) => Number.parseFloat(value));
				if (inset.some((value) => !Number.isFinite(value)) || style.transform !== "none") {
					throw new Error(`${pseudo} of ${element.outerHTML.slice(0, 80)} is not sized by its insets`);
				}
				const [top, right, bottom, left] = inset as [number, number, number, number];
				boxes.push({ left: rect.left + left, top: rect.top + top, right: rect.right - right, bottom: rect.bottom - bottom });
			}
			const name = element.getAttribute("aria-label") ?? element.textContent?.trim() ?? element.tagName;
			return [{ name, rect: boxes[0] as Box, boxes }];
		}),
	);
}

function overlapArea(a: Box, b: Box) {
	const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
	const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
	return width > 0 && height > 0 ? width * height : 0;
}

function expectNoSharedHitArea(controls: Awaited<ReturnType<typeof hitAreas>>, context: string) {
	for (let i = 0; i < controls.length; i += 1) {
		for (let j = i + 1; j < controls.length; j += 1) {
			const a = controls[i];
			const b = controls[j];
			if (!a || !b) continue;
			let shared = 0;
			for (const boxA of a.boxes) for (const boxB of b.boxes) shared = Math.max(shared, overlapArea(boxA, boxB));
			expect.soft(shared, `${context}: hit areas of ${a.name} and ${b.name} overlap`).toBe(0);
		}
	}
}

/** Nine points inset 1px into each control's own box must hit that control, before any scroll. */
async function expectNinePointsOwnTarget(page: Page, selector: string, context: string) {
	const misses = await page.locator(selector).evaluateAll((elements) =>
		elements.flatMap((element) => {
			const rect = element.getBoundingClientRect();
			if (rect.width === 0 || rect.height === 0) return [];
			const radius = Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
			const inset = Math.min(radius, rect.width / 2, rect.height / 2) * 0.3 + 1;
			const xs = [rect.left + inset, (rect.left + rect.right) / 2, rect.right - inset];
			const ys = [rect.top + inset, (rect.top + rect.bottom) / 2, rect.bottom - inset];
			const name = element.getAttribute("aria-label") ?? element.textContent?.trim() ?? element.tagName;
			return xs.flatMap((x) =>
				ys.flatMap((y) => {
					const hit = document.elementFromPoint(x, y);
					return hit && element.contains(hit)
						? []
						: [
								`${name} @${x.toFixed(1)},${y.toFixed(1)} → ${hit?.getAttribute("aria-label") ?? hit?.tagName} ${String(hit?.className).slice(0, 60)}`,
							];
				}),
			);
		}),
	);
	expect(misses, `${context}: points inside a control hit another element`).toEqual([]);
}

test.describe("phone header", () => {
	for (const width of [320, 375, 390]) {
		for (const locale of ["en", "ar"] as const) {
			for (const theme of THEMES) {
				test(`header controls keep separate hit areas at ${width}px (${locale}, ${theme})`, async ({ page }) => {
					await open(page, { scenario: "header", locale }, { width, height: 700 }, theme);
					const selector = '[data-slot="mobile-header-inner"] :is(button, a[href])';
					const controls = await hitAreas(page, selector);
					expect(controls.length, "drawer, logo (from 360px), account, language and settings").toBe(width < 360 ? 4 : 5);
					for (const control of controls) {
						const [own] = control.boxes;
						for (const box of control.boxes) {
							expect.soft(box.left).toBeLessThanOrEqual((own as Box).left);
							expect.soft(box.right).toBeGreaterThanOrEqual((own as Box).right);
						}
					}
					expectNoSharedHitArea(controls, `${width}px ${locale} ${theme}`);
					await expectNinePointsOwnTarget(page, selector, `${width}px ${locale} ${theme}`);
				});
			}
		}
	}
});

test.describe("pagination", () => {
	for (const locale of ["en", "ar"] as const) {
		for (const width of [1440, 390, 320]) {
			test(`page and arrow buttons keep separate hit areas and never submit the form at ${width}px (${locale})`, async ({
				page,
			}) => {
				await open(page, { scenario: "pagination", locale }, { width, height: 700 });
				const types = await page
					.locator("[data-fixture-pagination] button")
					.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("type")));
				expect(types.length).toBe(12);
				expect(new Set(types)).toEqual(new Set(["button"]));
				if (width > 1000) {
					const extensions = await page
						.locator('[data-fixture-pagination]:not([data-fixture-pagination="mobile"]) button[aria-label^="Page "]')
						.evaluateAll((buttons) =>
							buttons.map((button) => {
								const rect = button.getBoundingClientRect();
								const style = getComputedStyle(button, "::before");
								return {
									page: button.textContent,
									left: rect.left - (rect.left + Number.parseFloat(style.left)),
									right: rect.right - Number.parseFloat(style.right) - rect.right,
									top: rect.top - (rect.top + Number.parseFloat(style.top)),
									bottom: rect.bottom - Number.parseFloat(style.bottom) - rect.bottom,
									position: style.position,
								};
							}),
						);
					expect(
						extensions.map((extension) => extension.page),
						"first, middle, last and single-page page buttons",
					).toEqual(["1", "4", "5", "6", "10", "1"]);
					for (const extension of extensions) {
						expect(extension, `page ${extension.page} widens 4px sideways and 8px up and down`).toEqual({
							page: extension.page,
							left: 4,
							right: 4,
							top: 8,
							bottom: 8,
							position: "absolute",
						});
					}
				}
				for (const variant of width > 1000 ? ["desktop", "mobile"] : ["mobile"]) {
					const selector = `[data-fixture-pagination="${variant}"] button`;
					expectNoSharedHitArea(await hitAreas(page, selector), `${variant} ${width}px ${locale}`);
					await expectNinePointsOwnTarget(page, selector, `${variant} ${width}px ${locale}`);
				}
				await page.locator('[data-fixture-pagination="desktop"] button', { hasText: /^6$/ }).click();
				await expect(page.locator('[data-fixture-pagination="desktop"] [aria-current="page"]')).toHaveText("6");
				await page.locator('[data-fixture-pagination="mobile"]').getByRole("button", { name: "Next page" }).focus();
				await page.keyboard.press("Enter");
				await expect(page.locator('[data-fixture-pagination="desktop"] [aria-current="page"]')).toHaveText("7");
				expect(await page.evaluate(() => window.__sairnFormSubmits ?? 0)).toBe(0);
			});
		}
	}
});

interface BannerReading {
	bannerHeight: number;
	workspaceTop: number;
	headerBottom: number;
	bannerTop: number;
	lineCount: number;
	hiddenCharacters: string[];
	textLength: number;
	color: string;
	fontSize: string;
	lineHeight: string;
	paddingTop: string;
	paddingBottom: string;
	iconSize: string;
	backgroundColor: string;
}

/** Every character of the banner's text, read with a Range per character, must be painted inside the banner and the viewport. */
async function readGeoBanner(page: Page): Promise<BannerReading> {
	return page.evaluate(() => {
		const banner = document.querySelector('[data-mobile-header-region] [role="alert"]');
		const header = document.querySelector('[data-slot="mobile-header-inner"]')?.closest("header");
		const workspace = document.querySelector("[data-fixture-workspace]");
		if (!banner || !header || !workspace) throw new Error("The restricted banner is not rendered");
		const bannerRect = banner.getBoundingClientRect();
		const hiddenCharacters: string[] = [];
		const lineTops = new Set<number>();
		let textLength = 0;
		const walker = document.createTreeWalker(banner, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent ?? "";
			for (let index = 0; index < text.length; index += 1) {
				if (/\s/u.test(text[index] ?? "")) continue;
				textLength += 1;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const rect = range.getBoundingClientRect();
				lineTops.add(Math.round(rect.top));
				let visible =
					rect.width > 0 &&
					rect.left >= bannerRect.left - 0.5 &&
					rect.right <= bannerRect.right + 0.5 &&
					rect.top >= bannerRect.top - 0.5 &&
					rect.bottom <= bannerRect.bottom + 0.5 &&
					rect.left >= -0.5 &&
					rect.right <= innerWidth + 0.5;
				let opacity = 1;
				for (let element = node.parentElement; element; element = element.parentElement) {
					const style = getComputedStyle(element);
					opacity *= Number(style.opacity);
					if (style.visibility === "hidden" || style.display === "none") visible = false;
					if (style.clipPath !== "none" || style.filter !== "none") visible = false;
					if (style.overflow !== "visible" && element !== document.documentElement && element !== document.body) {
						const clip = element.getBoundingClientRect();
						if (rect.top < clip.top - 0.5 || rect.bottom > clip.bottom + 0.5) visible = false;
						if (rect.left < clip.left - 0.5 || rect.right > clip.right + 0.5) visible = false;
					}
				}
				const parentStyle = node.parentElement ? getComputedStyle(node.parentElement) : null;
				if (opacity < 1 || parentStyle?.color.endsWith(", 0)") || parentStyle?.webkitTextFillColor.endsWith(", 0)")) {
					visible = false;
				}
				if (!visible) hiddenCharacters.push(text[index] ?? "");
			}
		}
		const paragraph = banner.querySelector("p");
		const icon = banner.querySelector("svg");
		const bannerStyle = getComputedStyle(banner);
		return {
			lineHeight: paragraph ? getComputedStyle(paragraph).lineHeight : "",
			paddingTop: bannerStyle.paddingTop,
			paddingBottom: bannerStyle.paddingBottom,
			iconSize: icon ? `${icon.getBoundingClientRect().width}x${icon.getBoundingClientRect().height}` : "",
			backgroundColor: bannerStyle.backgroundColor,
			bannerHeight: bannerRect.height,
			bannerTop: bannerRect.top,
			headerBottom: header.getBoundingClientRect().bottom,
			workspaceTop: workspace.getBoundingClientRect().top,
			lineCount: lineTops.size,
			hiddenCharacters,
			textLength,
			color: paragraph ? getComputedStyle(paragraph).color : "",
			fontSize: paragraph ? getComputedStyle(paragraph).fontSize : "",
		};
	});
}

/*
 * Upper bounds for the restricted banner on phones (docs/layout-integrity.md, 低风险布局合批). Before batch 6 the
 * English banner was 284 / 240 / 218px tall at 320 / 375 / 390px. With the compact type the tallest language,
 * Russian, measured 192 / 160 / 160px (11 / 9 / 9 lines of 16px) in Chromium; each bound adds one line for font
 * metrics that differ between machines.
 */
const GEO_BANNER_MAX_HEIGHT: Record<number, number> = { 320: 208, 375: 176, 390: 176 };

test.describe("restricted-jurisdiction banner", () => {
	for (const width of [320, 375, 390]) {
		test(`shows every character within its compact height at ${width}px in every language`, async ({ page }) => {
			const heights: string[] = [];
			for (const locale of LOCALES) {
				await open(page, { scenario: "terminal", locale, deposit: "unavailable" }, { width, height: 844 });
				const reading = await readGeoBanner(page);
				heights.push(`${locale}:${reading.bannerHeight.toFixed(0)}/${reading.lineCount}`);
				expect.soft(reading.textLength, `${locale} banner text`).toBeGreaterThan(100);
				expect.soft(reading.hiddenCharacters, `${locale}: characters not painted inside the banner`).toEqual([]);
				expect.soft(reading.color, `${locale}: banner text colour`).toBe("rgb(255, 255, 255)");
				expect.soft(reading.bannerTop, `${locale}: banner follows the header`).toBeCloseTo(reading.headerBottom, 0);
				expect.soft(reading.workspaceTop, `${locale}: the banner still pushes the workspace down`).toBeCloseTo(
					reading.headerBottom + reading.bannerHeight,
					0,
				);
				expect.soft(reading.bannerHeight, `${locale}: banner height`).toBeLessThanOrEqual(GEO_BANNER_MAX_HEIGHT[width] ?? 0);
			}
			console.log(`restricted banner at ${width}px (locale:height/lines): ${heights.join(" ")}`);
		});
	}

	for (const theme of THEMES) {
		for (const { width, height } of [
			{ width: 1440, height: 900 },
			{ width: 390, height: 900 },
			{ width: 375, height: 900 },
			{ width: 320, height: 900 },
			{ width: 320, height: 568 },
		]) {
			test(`keeps the banner type, spacing, colours and full text in the ${theme} theme at ${width}x${height}`, async ({
				page,
			}) => {
				const phone = width <= 1000;
				for (const locale of ["en", "ar", "ru"]) {
					await open(page, { scenario: "terminal", locale, deposit: "unavailable" }, { width, height }, theme);
					const reading = await readGeoBanner(page);
					expect.soft(reading.hiddenCharacters, `${locale}`).toEqual([]);
					expect.soft(reading.color, `${locale} text colour`).toBe("rgb(255, 255, 255)");
					expect.soft(reading.backgroundColor, `${locale} banner fill`).toBe("rgb(170, 17, 47)");
					expect.soft(contrastRatio(reading.color, reading.backgroundColor), `${locale} contrast`).toBeGreaterThanOrEqual(7);
					expect.soft(reading.fontSize, `${locale} font size`).toBe(phone ? "12px" : "16px");
					expect.soft(reading.lineHeight, `${locale} line height`).toBe(phone ? "16px" : "22px");
					expect.soft(reading.paddingTop, `${locale} top padding`).toBe(phone ? "8px" : "10px");
					expect.soft(reading.paddingBottom, `${locale} bottom padding`).toBe(phone ? "8px" : "10px");
					expect.soft(reading.iconSize, `${locale} icon`).toBe(phone ? "16x16" : "20x20");
					if (!phone && locale === "en") expect.soft(reading.bannerHeight, "desktop English banner").toBeCloseTo(64, 0);
					expect.soft(reading.workspaceTop).toBeCloseTo(reading.headerBottom + reading.bannerHeight, 0);
				}
			});
		}
	}
});

function contrastRatio(foreground: string, background: string) {
	const luminance = (colour: string) => {
		const channels = (colour.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((value) => Number(value) / 255);
		const [r, g, b] = channels.map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
		return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
	};
	const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
	return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

test.describe("offline banner", () => {
	for (const theme of THEMES) {
		for (const locale of ["en", "ar", "ru"]) {
			test(`moves the workspace only when it appears and when it leaves (${locale}, ${theme})`, async ({ page, context }) => {
				await open(page, { scenario: "terminal", locale }, { width: 390, height: 844 }, theme);
				await page.evaluate(() => {
					const workspace = document.querySelector("[data-fixture-workspace]");
					const tops: number[] = [];
					const record = () => {
						const top = Math.round((workspace?.getBoundingClientRect().top ?? 0) * 10) / 10;
						if (tops.at(-1) !== top) tops.push(top);
						requestAnimationFrame(record);
					};
					record();
					(window as unknown as { __workspaceTops: number[] }).__workspaceTops = tops;
				});
				const alert = page.locator('[data-mobile-header-region] [role="alert"]');
				await expect(alert).toHaveCount(0);
				await context.setOffline(true);
				await expect(alert).toHaveCount(1);
				const offlineText = await alert.innerText();
				const offlineHeight = (await alert.boundingBox())?.height ?? 0;
				await context.setOffline(false);
				await expect(alert).not.toHaveText(offlineText);
				const onlineHeight = (await alert.boundingBox())?.height ?? 0;
				for (const state of ["back online"]) {
					const clipped = await alert.evaluate((element) =>
						[...element.querySelectorAll("span")].filter((span) => span.scrollWidth > span.clientWidth + 0.5).length,
					);
					expect(clipped, `${state} text fits`).toBe(0);
				}
				expect(onlineHeight, "both states take the same slot").toBeCloseTo(offlineHeight, 0);
				await expect(alert).toHaveCount(0, { timeout: 6000 });
				await page.waitForTimeout(200);
				const tops = await page.evaluate(() => (window as unknown as { __workspaceTops: number[] }).__workspaceTops);
				expect(tops.length - 1, `workspace top changes ${tops.join(" → ")}`).toBe(2);
				expect(tops[0]).toBe(tops[2]);
			});
		}
	}
});

test.describe("PNL share dialog on short screens", () => {
	for (const viewport of [
		{ width: 568, height: 320 },
		{ width: 667, height: 375 },
		{ width: 320, height: 568 },
		{ width: 1440, height: 900 },
	]) {
		for (const theme of THEMES) {
			for (const locale of ["en", "ru", "ar"]) {
				test(`keeps both buttons reachable and their text inside them at ${viewport.width}x${viewport.height} (${locale}, ${theme})`, async ({
					page,
				}) => {
					await open(page, { scenario: "pnl", locale }, viewport, theme);
					const popup = page.getByTestId("position-pnl-share-modal");
					await expect(popup).toBeVisible();
					const buttons = popup.locator("button:visible");
					await expect(buttons).toHaveCount(viewport.width > 1000 ? 3 : 2);
					if (locale === "en") {
						const names = await buttons.evaluateAll((elements) =>
							elements.map((button) => button.getAttribute("aria-label") ?? button.textContent?.trim()),
						);
						expect(names).toEqual(
							viewport.width > 1000
								? ["Save image", "Copy a link that opens the BTC-USDC market", "Close"]
								: ["Save image", "Close"],
						);
					}
					const textOverflow = await buttons.evaluateAll((elements) =>
						elements.flatMap((button) => {
							const rect = button.getBoundingClientRect();
							const range = document.createRange();
							range.selectNodeContents(button);
							const text = range.getBoundingClientRect();
							return button.scrollWidth > button.clientWidth + 0.5 ||
								text.left < rect.left - 0.5 ||
								text.right > rect.right + 0.5 ||
								text.top < rect.top - 0.5 ||
								text.bottom > rect.bottom + 0.5
								? [`${button.textContent} text ${text.left.toFixed(1)}–${text.right.toFixed(1)} in ${rect.left.toFixed(1)}–${rect.right.toFixed(1)}`]
								: [];
						}),
					);
					expect(textOverflow).toEqual([]);
					const card = popup.locator("article");
					const cardBox = await card.boundingBox();
					await page.mouse.move((cardBox?.x ?? 0) + (cardBox?.width ?? 0) / 2, (cardBox?.y ?? 0) + 20);
					await page.mouse.wheel(0, 600);
					await page.waitForTimeout(300);
					const reachable = await buttons.evaluateAll((elements) =>
						elements.map((button) => {
							const rect = button.getBoundingClientRect();
							return { text: button.textContent, top: rect.top, bottom: rect.bottom };
						}),
					);
					for (const button of reachable) {
						expect.soft(button.top, `${button.text} top`).toBeGreaterThanOrEqual(0);
						expect.soft(button.bottom, `${button.text} bottom`).toBeLessThanOrEqual(viewport.height);
					}
					await expectNinePointsOwnTarget(page, '[data-testid="position-pnl-share-modal"] button', locale);
					const clippedCard = await card.evaluate((element) => {
						const rect = element.getBoundingClientRect();
						for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
							const style = getComputedStyle(ancestor);
							if (style.overflowY === "visible" && style.overflowX === "visible") continue;
							const clip = ancestor.getBoundingClientRect();
							if (ancestor.scrollHeight > ancestor.clientHeight + 0.5 && ancestor !== document.documentElement) {
								const fullHeight = ancestor.scrollHeight;
								if (rect.height > fullHeight) return `card taller than its scroll range in ${ancestor.className}`;
								continue;
							}
							if (rect.left < clip.left - 0.5 || rect.right > clip.right + 0.5) return `card clipped by ${ancestor.className}`;
						}
						return null;
					});
					expect(clippedCard).toBeNull();
				});
			}
		}
	}
});

function readChartLayout(plot: Element) {
	const tolerance = 0.5;
	const box = plot.getBoundingClientRect();
	const problems: string[] = [];
	const inside = (rect: DOMRect) =>
		rect.left >= box.left - tolerance &&
		rect.right <= box.right + tolerance &&
		rect.top >= box.top - tolerance &&
		rect.bottom <= box.bottom + tolerance;
	for (const label of plot.querySelectorAll("svg text")) {
		if (!inside(label.getBoundingClientRect())) problems.push(`axis label «${label.textContent}» leaves the plot`);
	}
	const timeLabels = [...plot.querySelectorAll("[data-x-tick] text")];
	for (const [index, label] of timeLabels.slice(1).entries()) {
		const gap = label.getBoundingClientRect().left - timeLabels[index].getBoundingClientRect().right;
		if (gap < 4) problems.push(`time labels «${timeLabels[index].textContent}» «${label.textContent}» are ${gap}px apart`);
	}
	const tooltip = plot.querySelector("[data-tooltip]");
	const point = plot.querySelector("[data-active-point]")?.getBoundingClientRect();
	if (!tooltip || !point) return { plotHeight: box.height, problems: [...problems, "no tooltip"] };
	const tooltipBox = tooltip.getBoundingClientRect();
	if (!inside(tooltipBox)) {
		const edges = (rect: DOMRect) => [rect.left, rect.top, rect.right, rect.bottom].map((edge) => edge.toFixed(1)).join("/");
		problems.push(`the tooltip ${edges(tooltipBox)} (${tooltip.getAttribute("style")}) leaves the plot ${edges(box)}`);
	}
	if (tooltipBox.bottom > point.top && tooltipBox.top < point.bottom) problems.push("the tooltip covers its point");
	for (const line of tooltip.children) {
		const range = document.createRange();
		range.selectNodeContents(line);
		const rects = [...range.getClientRects()];
		if (new Set(rects.map((rect) => Math.round(rect.top))).size !== 1) problems.push(`«${line.textContent}» wraps`);
		if (rects.some((rect) => rect.left < tooltipBox.left || rect.right > tooltipBox.right)) {
			problems.push(`«${line.textContent}» leaves the tooltip`);
		}
	}
	return { plotHeight: box.height, problems };
}

test.describe("Portfolio chart layout", () => {
	for (const viewport of [
		{ width: 1440, height: 900 },
		{ width: 1001, height: 800 },
		{ width: 640, height: 800 },
		{ width: 480, height: 800 },
		{ width: 390, height: 844 },
		{ width: 320, height: 568 },
	]) {
		// The reduced-motion rule gives every element a 0.01ms transition, so positions settle one frame after a key.
		test(`keeps the plot height, the axis labels and the tooltip in every language at ${viewport.width}px`, async ({
			page,
		}) => {
			const problems: string[] = [];
			const plotHeights = new Set<number>();
			for (const scenario of ["chart", "chart-short"]) {
				for (const locale of LOCALES) {
					await open(page, { scenario, locale }, viewport, "dark");
					const plot = page.locator("[data-portfolio-chart-plot]");
					await plot.focus();
					for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "End"]) {
						await page.keyboard.press(key);
						await page.evaluate(
							() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
						);
						const reading = await plot.evaluate(readChartLayout);
						plotHeights.add(reading.plotHeight);
						problems.push(...reading.problems.map((problem) => `${locale} ${scenario} ${key}: ${problem}`));
					}
				}
			}
			expect(problems).toEqual([]);
			expect([...plotHeights]).toHaveLength(1);
			expect([...plotHeights][0]).toBeGreaterThanOrEqual(178);
			const tabHeights = await page
				.locator("section button[aria-pressed]")
				.evaluateAll((tabs) => tabs.map((tab) => tab.getBoundingClientRect().height));
			expect(tabHeights).toEqual(Array(3).fill(viewport.width > 1000 ? 40 : 44));
		});
	}
});

test.describe("Portfolio chart tooltip", () => {
	for (const viewport of [
		{ width: 1440, height: 900 },
		{ width: 390, height: 844 },
	]) {
		for (const theme of THEMES) {
			test(`stays inside the chart's stacking context and closes when focus leaves at ${viewport.width}px (${theme})`, async ({
				page,
			}) => {
				await open(page, { scenario: "chart" }, viewport, theme);
				await page.locator("[data-portfolio-chart-plot]").focus();
				await expect(page.locator("[data-portfolio-chart-plot]")).toBeFocused();
				await page.keyboard.press("ArrowRight");
				const tooltip = page.locator("[data-tooltip]");
				await expect(tooltip).toHaveCount(1);
				expect(await tooltip.evaluate((element) => getComputedStyle(element).opacity), "the tooltip is painted").toBe("1");
				const stacking = await tooltip.evaluate((element) => {
					let context: string | null = null;
					for (let ancestor = element.parentElement; ancestor && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
						const style = getComputedStyle(ancestor);
						if (style.isolation === "isolate" || (style.position !== "static" && style.zIndex !== "auto")) {
							context = ancestor.hasAttribute("data-portfolio-chart-plot") ? "plot" : ancestor.tagName;
							break;
						}
					}
					return { zIndex: getComputedStyle(element).zIndex, context };
				});
				expect(stacking.context, "the tooltip is stacked inside the chart plot").toBe("plot");
				expect(Number(stacking.zIndex)).toBeLessThan(10);
				await page.keyboard.press("Tab");
				await expect(page.locator("[data-fixture-after]")).toBeFocused();
				await expect(tooltip).toHaveCount(0);
				await page.keyboard.press("Shift+Tab");
				await expect(page.locator("[data-portfolio-chart-plot]")).toBeFocused();
				await page.keyboard.press("ArrowRight");
				await expect(tooltip).toHaveCount(1);
			});

			test(`keeps a pointer tooltip when focus leaves and closes it when the pointer leaves at ${viewport.width}px (${theme})`, async ({
				page,
			}) => {
				await open(page, { scenario: "chart" }, viewport, theme);
				const plot = page.locator("[data-portfolio-chart-plot]");
				const tooltip = page.locator("[data-tooltip]");
				await plot.focus();
				const box = await plot.boundingBox();
				if (!box) throw new Error("The chart plot has no box");
				await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
				await expect(tooltip).toHaveCount(1);
				await page.keyboard.press("Tab");
				await expect(page.locator("[data-fixture-after]")).toBeFocused();
				await expect(tooltip, "a pointer tooltip stays while the pointer is over the chart").toHaveCount(1);
				await page.mouse.move(box.x + box.width / 2, box.y + box.height + 40);
				await expect(tooltip).toHaveCount(0);
			});
		}
	}
});
