import { inflateSync } from "node:zlib";
import { expect, type Locator, type Page, test } from "@playwright/test";
import type { LocaleCode } from "../../src/config/i18n";
import {
	ADDED_LOCALES,
	activateLocale,
	escapeRegExp,
	expectSameNode,
	LONG_ADDED_LOCALES,
	ORDER_TYPE_IDS,
	type OrderEntryLabels,
	setMarginMode,
} from "./order-entry-locales";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paethPredictor(a: number, b: number, c: number): number {
	const p = a + b - c;
	const pa = Math.abs(p - a);
	const pb = Math.abs(p - b);
	const pc = Math.abs(p - c);
	if (pa <= pb && pa <= pc) return a;
	if (pb <= pc) return b;
	return c;
}

function decodePng(buffer: Buffer): { width: number; height: number; channels: 3 | 4; pixels: Uint8Array } {
	if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
		throw new Error("Invalid PNG screenshot buffer");
	}
	let width = 0;
	let height = 0;
	let bitDepth = 0;
	let colorType = 0;
	let interlace = 0;
	const idatChunks: Buffer[] = [];
	let offset = 8;
	while (offset + 8 <= buffer.length) {
		const length = buffer.readUInt32BE(offset);
		const type = buffer.toString("ascii", offset + 4, offset + 8);
		const dataStart = offset + 8;
		const dataEnd = dataStart + length;
		if (type === "IHDR") {
			width = buffer.readUInt32BE(dataStart);
			height = buffer.readUInt32BE(dataStart + 4);
			bitDepth = buffer[dataStart + 8];
			colorType = buffer[dataStart + 9];
			interlace = buffer[dataStart + 12];
		} else if (type === "IDAT") {
			idatChunks.push(buffer.subarray(dataStart, dataEnd));
		} else if (type === "IEND") {
			break;
		}
		offset = dataEnd + 4;
	}
	if (width <= 0 || height <= 0 || bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
		throw new Error(
			`Unsupported PNG format (${width}x${height}, bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace})`,
		);
	}
	const channels: 3 | 4 = colorType === 6 ? 4 : 3;
	const stride = width * channels;
	const raw = inflateSync(Buffer.concat(idatChunks));
	const pixels = new Uint8Array(height * stride);
	for (let y = 0; y < height; y += 1) {
		const srcRow = y * (stride + 1);
		const dstRow = y * stride;
		const filter = raw[srcRow];
		for (let i = 0; i < stride; i += 1) {
			const val = raw[srcRow + 1 + i];
			const a = i >= channels ? pixels[dstRow + i - channels] : 0;
			const b = y > 0 ? pixels[dstRow - stride + i] : 0;
			const c = y > 0 && i >= channels ? pixels[dstRow - stride + i - channels] : 0;
			let reconstructed = val;
			if (filter === 1) reconstructed = (val + a) & 0xff;
			else if (filter === 2) reconstructed = (val + b) & 0xff;
			else if (filter === 3) reconstructed = (val + ((a + b) >> 1)) & 0xff;
			else if (filter === 4) reconstructed = (val + paethPredictor(a, b, c)) & 0xff;
			else if (filter !== 0) throw new Error(`Unsupported PNG filter ${filter}`);
			pixels[dstRow + i] = reconstructed;
		}
	}
	return { width, height, channels, pixels };
}

async function expectPaintedLabelCoverage(page: Page, label: Locator, labelText: string) {
	const metrics = await label.evaluate(async (node) => {
		await document.fonts.ready;
		const range = document.createRange();
		range.selectNodeContents(node);
		const rangeRect = range.getBoundingClientRect();
		const nodeRect = node.getBoundingClientRect();
		const canvas = document.createElement("canvas");
		canvas.width = 1;
		canvas.height = 1;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		if (!ctx) throw new Error("Missing 2d canvas context");
		const resolveRgba = (cssColor: string): [number, number, number, number] => {
			ctx.clearRect(0, 0, 1, 1);
			ctx.fillStyle = cssColor;
			ctx.fillRect(0, 0, 1, 1);
			const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
			return [r, g, b, a];
		};
		const [fgR, fgG, fgB] = resolveRgba(getComputedStyle(node).color);
		let bgRgb: [number, number, number] = [255, 255, 255];
		for (let el: Element | null = node; el; el = el.parentElement) {
			const [r, g, b, a] = resolveRgba(getComputedStyle(el).backgroundColor);
			if (a >= 250) {
				bgRgb = [r, g, b];
				break;
			}
		}
		return {
			rangeRect: {
				left: rangeRect.left,
				top: rangeRect.top,
				right: rangeRect.right,
				bottom: rangeRect.bottom,
				width: rangeRect.width,
				height: rangeRect.height,
			},
			nodeRect: {
				left: nodeRect.left,
				top: nodeRect.top,
				right: nodeRect.right,
				bottom: nodeRect.bottom,
				width: nodeRect.width,
				height: nodeRect.height,
			},
			fgRgb: [fgR, fgG, fgB] as [number, number, number],
			bgRgb,
			viewport: { width: window.innerWidth, height: window.innerHeight },
		};
	});

	expect(metrics.rangeRect.width, `order type label "${labelText}" has empty text range`).toBeGreaterThan(0);
	const left = Math.max(metrics.nodeRect.left, metrics.rangeRect.left);
	const right = Math.min(metrics.nodeRect.right, metrics.rangeRect.right);
	const top = Math.min(metrics.nodeRect.top, metrics.rangeRect.top);
	const bottom = Math.max(metrics.nodeRect.bottom, metrics.rangeRect.bottom);
	const clipX = Math.max(0, Math.floor(left));
	const clipY = Math.max(0, Math.floor(top));
	const clipWidth = Math.max(1, Math.min(metrics.viewport.width, Math.ceil(right)) - clipX);
	const clipHeight = Math.max(1, Math.min(metrics.viewport.height, Math.ceil(bottom)) - clipY);

	const screenshot = await page.screenshot({
		animations: "disabled",
		scale: "css",
		clip: { x: clipX, y: clipY, width: clipWidth, height: clipHeight },
	});
	const decoded = decodePng(screenshot);
	const [fgR, fgG, fgB] = metrics.fgRgb;
	const [bgR, bgG, bgB] = metrics.bgRgb;
	const fgBgDistance = Math.abs(fgR - bgR) + Math.abs(fgG - bgG) + Math.abs(fgB - bgB);
	expect(fgBgDistance, `order type label "${labelText}" has insufficient foreground/background contrast`).toBeGreaterThanOrEqual(
		60,
	);
	const inkThreshold = Math.max(24, Math.round(fgBgDistance * 0.15));

	let minInkX = decoded.width;
	let maxInkX = -1;
	let inkPixels = 0;
	for (let y = 0; y < decoded.height; y += 1) {
		const rowOffset = y * decoded.width * decoded.channels;
		for (let x = 0; x < decoded.width; x += 1) {
			const idx = rowOffset + x * decoded.channels;
			const dist =
				Math.abs(decoded.pixels[idx] - bgR) +
				Math.abs(decoded.pixels[idx + 1] - bgG) +
				Math.abs(decoded.pixels[idx + 2] - bgB);
			if (dist >= inkThreshold) {
				inkPixels += 1;
				if (x < minInkX) minInkX = x;
				if (x > maxInkX) maxInkX = x;
			}
		}
	}

	const scaleX = decoded.width / clipWidth;
	const inkSpanPx = maxInkX >= minInkX ? (maxInkX - minInkX + 1) / scaleX : 0;
	const coverage = inkSpanPx / metrics.rangeRect.width;
	expect(inkPixels, `order type label "${labelText}" painted no ink pixels`).toBeGreaterThan(0);
	expect(
		coverage,
		`order type label "${labelText}" painted ink span ${inkSpanPx.toFixed(1)}px covers only ${(coverage * 100).toFixed(1)}% of ${metrics.rangeRect.width.toFixed(1)}px text width`,
	).toBeGreaterThanOrEqual(0.85);
}

const orders = [
	"Market",
	"Limit",
	"Stop Market",
	"Stop Limit",
	"Take Profit Market",
	"Take Profit Limit",
	"TWAP",
	"Scale",
];
const chineseOrders = ["市价", "限价", "止损市价", "止损限价", "止盈市价", "止盈限价", "TWAP", "分段订单"];
async function openFixture(page: Page, query = "") {
	await page.goto(`/mobile-trade-all-orders.html${query}`);
	const theme = page.getByRole("button", { name: "Theme", exact: true });
	if ((await theme.getAttribute("aria-pressed")) === "true") await theme.click();
	await expect(page.locator("html")).toHaveClass(/\blight\b/);
}

async function selectOrder(page: Page, label: string) {
	await page.getByRole("button", { name: "Order type", exact: true }).click();
	await page.getByRole("menuitem", { name: label, exact: true }).click();
}

async function expectMobileGeometry(page: Page) {
	await expect
		.poll(() =>
			page.locator("[data-fixture-form]").evaluate((form) => {
				const fields = form.querySelector('[data-slot="mobile-order-entry-scroll"]');
				const book = document.querySelector("[data-fixture-book]");
				const positions = document.querySelector("[data-fixture-positions]");
				if (!fields || !book || !positions) throw new Error("Missing actual mobile regions");
				const bottom = form.getBoundingClientRect().bottom;
				const failures: string[] = [];
				if (Math.abs(book.getBoundingClientRect().bottom - bottom) > 1) failures.push("book bottom");
				if (Math.abs(positions.getBoundingClientRect().top - bottom) > 1) failures.push("account top");
				if (fields.scrollHeight - fields.clientHeight > 1) failures.push("nested scroll");
				for (const control of form.querySelectorAll<HTMLElement>(
					'input:not([type="hidden"]), button, [role="combobox"]',
				)) {
					if (!control.getClientRects().length || getComputedStyle(control).position === "absolute") continue;
					const rect = control.getBoundingClientRect();
					if (rect.width < 2 || rect.height < 2) continue;
					if (control.matches('input:not([type="checkbox"]):not([type="range"])') && rect.width < 24)
						failures.push(`input too narrow ${control.getAttribute("aria-label")}`);
					for (let ancestor: HTMLElement | null = control.parentElement; ancestor; ancestor = ancestor.parentElement) {
						if (ancestor === form || /hidden|clip|auto|scroll/.test(getComputedStyle(ancestor).overflowX)) {
							const bounds = ancestor.getBoundingClientRect();
							if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1) {
								failures.push(`clipped ${control.getAttribute("aria-label") ?? control.textContent}`);
								break;
							}
						}
					}
				}
				for (const label of form.querySelectorAll<HTMLElement>('[data-slot="trade-order-options"] label')) {
					if (label.scrollWidth > label.clientWidth + 1) failures.push(`option overflow ${label.textContent}`);
				}
				return failures;
			}),
		)
		.toEqual([]);
}

interface HeaderCopy {
	orderType: RegExp | string;
	useMax: RegExp | string;
}

const ENGLISH_OR_CHINESE_HEADER: HeaderCopy = {
	orderType: /^(Order type|订单类型)$/,
	useMax: /^(Use max available balance|使用全部可用余额)$/,
};

async function expectHeaderHitTargets(page: Page, copy: HeaderCopy = ENGLISH_OR_CHINESE_HEADER) {
	const controls = page.locator('[data-fixture-form] [aria-haspopup="dialog"], [data-fixture-form] [role="tab"]');
	const orderType = page.getByRole("button", { name: copy.orderType, exact: true });
	const headerControls = [orderType, ...(await controls.all())];
	expect(headerControls).toHaveLength(5);
	for (const control of headerControls) {
		const geometry = await control.evaluate((node) => {
			const rect = node.getBoundingClientRect();
			const centerY = rect.top + rect.height / 2;
			return {
				label: node.getAttribute("aria-label") ?? node.textContent,
				height: rect.height,
				width: rect.width,
				hits: [
					[rect.left + rect.width / 2, rect.top + 1],
					[rect.left + rect.width / 2, rect.bottom - 1],
					[rect.left + 2, centerY],
					[rect.right - 2, centerY],
				].map(([x, y]) => document.elementFromPoint(x, y)?.closest("button") === node),
			};
		});
		expect(geometry.width).toBeGreaterThanOrEqual(24);
		expect(geometry.height).toBe((await control.getAttribute("role")) === "tab" ? 31 : 35);
		expect(geometry.hits, `Hit targets for ${geometry.label}`).toEqual([true, true, true, true]);
	}
	const headerGeometry = await orderType.evaluate((node) => {
		const row = node.closest('[data-slot="mobile-order-header"]');
		const header = row?.parentElement;
		const sideList = header?.querySelector('[role="tablist"]');
		const available = header?.nextElementSibling;
		if (!header || !row || !sideList || !available) throw new Error("Missing header regions");
		const first = node.getBoundingClientRect();
		const side = sideList.getBoundingClientRect();
		const balance = available.getBoundingClientRect();
		return {
			fillsRow: Math.abs(
				[...row.querySelectorAll("button")].reduce((sum, button) => sum + button.getBoundingClientRect().width, 0) -
					row.getBoundingClientRect().width,
			),
			sideGap: side.top - first.bottom,
			sideHeight: side.height,
			balanceGap: balance.top - side.bottom,
			balanceHeight: balance.height,
			totalHeight: balance.bottom - first.top,
		};
	});
	expect(headerGeometry.fillsRow).toBeLessThan(1);
	expect(headerGeometry).toMatchObject({
		sideGap: 2,
		sideHeight: 33,
		balanceGap: 8,
		balanceHeight: 15,
		totalHeight: 93,
	});
	const available = page.getByTitle(copy.useMax, { exact: true });
	expect(
		await available.evaluate((node) => {
			const rect = node.getBoundingClientRect();
			return [-11, 11].every(
				(offset) =>
					document
						.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2 + offset)
						?.closest("button") === node,
			);
		}),
	).toBe(true);
	const headerLabels = await orderType.evaluate((node) => {
		const row = node.closest('[data-slot="mobile-order-header"]');
		if (!row) throw new Error("Missing header row");
		const buttons = [...row.querySelectorAll("button")];
		if (buttons.length !== 3) throw new Error("Missing header control button");
		// Inline coordinates increase in reading order, including in Arabic.
		const rtl = getComputedStyle(row).direction === "rtl";
		const start = (rect: DOMRect) => (rtl ? -rect.right : rect.left);
		const end = (rect: DOMRect) => (rtl ? -rect.left : rect.right);
		return {
			viewportWidth: window.innerWidth,
			rowWidth: row.getBoundingClientRect().width,
			items: buttons.map((button) => {
				const text = button.querySelector<HTMLElement>("[title]") ?? button.querySelector<HTMLElement>(".truncate");
				const arrow = button.querySelector("svg");
				if (!text || !arrow) throw new Error(`Missing header label or caret in ${button.textContent}`);
				const buttonRect = button.getBoundingClientRect();
				const textRect = text.getBoundingClientRect();
				const arrowRect = arrow.getBoundingClientRect();
				return {
					text: text.textContent?.trim() ?? "",
					title: text.getAttribute("title"),
					overflowPx: Math.max(text.scrollWidth - text.clientWidth, text.scrollHeight - text.clientHeight),
					lines: Math.round(textRect.height / Number.parseFloat(getComputedStyle(text).lineHeight)),
					buttonWidth: buttonRect.width,
					textWidth: textRect.width,
					textStart: start(textRect),
					startInset: start(textRect) - start(buttonRect),
					caretEnd: end(arrowRect),
					caretGap: start(arrowRect) - end(textRect),
					caretInset: end(buttonRect) - end(arrowRect),
					caretInButton:
						arrowRect.width >= 9 &&
						arrowRect.left >= buttonRect.left &&
						arrowRect.right <= buttonRect.right &&
						document
							.elementFromPoint(arrowRect.left + arrowRect.width / 2, arrowRect.top + arrowRect.height / 2)
							?.closest("button") === button,
				};
			}),
		};
	});
	const [orderLabel, marginLabel, leverageLabel] = headerLabels.items;
	const wide = headerLabels.viewportWidth >= 390;
	for (const label of headerLabels.items) {
		expect(label.caretInButton, `caret hit target for "${label.text}"`).toBe(true);
		expect(label.caretGap, `caret spacing for "${label.text}"`).toBeCloseTo(wide ? 6 : 4, 1);
	}
	expect(orderLabel.startInset, "order label stays at the start").toBeCloseTo(0, 1);
	expect(leverageLabel.caretInset, "leverage caret stays at the end").toBeCloseTo(wide ? 10 : 4, 1);
	const marginToLeverage = leverageLabel.textStart - marginLabel.caretEnd;
	const extraBefore = marginLabel.textStart - orderLabel.caretEnd - (wide ? 12 : 4);
	const extraAfter = marginToLeverage - (wide ? 12 : 8);
	expect(extraBefore, "order type to margin").toBeGreaterThanOrEqual(0);
	expect(extraAfter, "margin to leverage").toBeGreaterThanOrEqual(0);
	expect(Math.abs(extraBefore - extraAfter), "balanced spare space").toBeLessThan(1);
	// The middle button owns half of the space leading up to the leverage value.
	expect(Math.abs(marginLabel.caretInset - marginToLeverage / 2), "margin and leverage hit boundary").toBeLessThan(1);
	if (orderLabel.lines > 1) {
		// A wrapped label must have all the room left by the two settings at their minimum widths.
		const reserved = headerLabels.rowWidth - orderLabel.buttonWidth - marginLabel.textWidth - leverageLabel.textWidth;
		expect(reserved, "non-text width of the two dialog controls").toBeCloseTo(wide ? 58 : 42, 0);
	}
	expect(marginLabel.caretInset, "margin hit area beyond its caret").toBeGreaterThanOrEqual(4);
	expect(orderLabel.text.length).toBeGreaterThan(0);
	expect(orderLabel.title?.length).toBeGreaterThan(0);
	expect(marginLabel.overflowPx, `margin label "${marginLabel.text}" truncated`).toBeLessThanOrEqual(1);
	expect(leverageLabel.overflowPx, `leverage label "${leverageLabel.text}" truncated`).toBeLessThanOrEqual(1);
	expect(orderLabel.overflowPx, `order type label "${orderLabel.text}" truncated`).toBeLessThanOrEqual(1);
	expect(orderLabel.lines, `order type label "${orderLabel.text}" lines`).toBeLessThanOrEqual(2);
	await expectPaintedLabelCoverage(page, orderType.locator("[title]"), orderLabel.text);
}

async function expectInputHitTarget(page: Page, name: string) {
	const input = page.getByRole("textbox", { name, exact: true });
	await input.scrollIntoViewIfNeeded();
	expect(
		await input.evaluate((node) => {
			const rect = node.getBoundingClientRect();
			return [rect.left + 2, rect.right - 2].every(
				(x) => document.elementFromPoint(x, rect.top + rect.height / 2) === node,
			);
		}),
	).toBe(true);
	await input.tap();
	await expect(input).toBeFocused();
}

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw error;
	});
	await page.route("**/*", (route) =>
		new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
	);
});

const phoneSideLabels = {
	en: ["Long", "Short"],
	zh: ["买入 / 做多", "卖出 / 做空"],
	"zh-TW": ["買入 / 做多", "賣出 / 做空"],
	ja: ["ロング", "ショート"],
	ko: ["매수 / 롱", "매도 / 숏"],
	vi: ["Long", "Short"],
	id: ["Long", "Short"],
	hi: ["लॉन्ग", "शॉर्ट"],
	es: ["Largo", "Corto"],
	pt: ["Long", "Short"],
	fr: ["Achat", "Vente"],
	tr: ["Long", "Short"],
	ru: ["Лонг", "Шорт"],
	ar: ["شراء", "بيع"],
} satisfies Record<LocaleCode, [string, string]>;

for (const [locale, labels] of Object.entries(phoneSideLabels)) {
	test(`shows both phone perp side labels in full for ${locale}`, async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 800 });
		await openFixture(page, `?quiet-audit&lang=${locale}`);
		await expect(page.locator("html")).toHaveAttribute("lang", locale);
		const tabs = page.locator("[data-fixture-form]").getByRole("tab");
		await expect(tabs).toHaveText(labels);

		for (const width of [320, 375, 390]) {
			await page.setViewportSize({ width, height: 800 });
			for (const [index, label] of labels.entries()) {
				const tab = tabs.nth(index);
				await expect(tab).toBeVisible();
				const clippedBy = await tab.evaluate(async (button) => {
					await document.fonts.ready;
					const range = document.createRange();
					range.selectNodeContents(button);
					const text = range.getBoundingClientRect();
					if (!text.width || !text.height) return "empty text range";
					for (let el: Element | null = button; el; el = el.parentElement) {
						const style = getComputedStyle(el);
						const rect = el.getBoundingClientRect();
						const left = rect.left + el.clientLeft;
						const top = rect.top + el.clientTop;
						const clipsX = ["hidden", "clip"].includes(style.overflowX);
						const clipsY = ["hidden", "clip"].includes(style.overflowY);
						const outsideX = text.left < left - 1 || text.right > left + el.clientWidth + 1;
						const outsideY = text.top < top - 1 || text.bottom > top + el.clientHeight + 1;
						if ((clipsX && outsideX) || (clipsY && outsideY)) return `${el.tagName}.${el.className}`;
					}
					return null;
				});
				expect(clippedBy, `${width}px ${locale} “${label}”`).toBeNull();
			}
		}
	});
}

test("shares spare space around the mobile margin control without moving the outer labels", async ({ page }) => {
	await page.setViewportSize({ width: 569, height: 879 });
	await openFixture(page);
	await selectOrder(page, "Market");
	const header = page.locator('[data-slot="mobile-order-header"]');
	await expect(header.locator("button")).toHaveText(["Market", "Cross", "10x"]);
	await page.evaluate(() => document.fonts.ready);
	for (const width of [569, 479, 390, 389, 320, 1000]) {
		await page.setViewportSize({ width, height: 879 });
		await expectHeaderHitTargets(page);
	}
});

test("keeps the keyboard focus outline visible over the next mobile header button", async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 800 });
	await openFixture(page);
	const buttons = page.locator('[data-fixture-form] [data-slot="mobile-order-header"] button');
	for (const [width, locale] of [
		[375, "en"],
		[393, "ar"],
	] as const) {
		await page.setViewportSize({ width, height: 800 });
		await activateLocale(page, locale);
		for (const button of [buttons.nth(0), buttons.nth(1)]) {
			// The following button can paint over the 2px outline beyond its 2px offset.
			const clip = await button.evaluate((node) => {
				const box = node.getBoundingClientRect();
				const x = getComputedStyle(node).direction === "rtl" ? box.left - 4 : box.right;
				return { x: Math.round(x), y: Math.round(box.top), width: 4, height: box.height };
			});
			const edge = async () => decodePng(await page.screenshot({ animations: "disabled", scale: "css", clip }));
			const plain = await edge();
			await page.keyboard.press("Tab");
			await button.focus();
			expect(await button.evaluate((node) => node.matches(":focus-visible"))).toBe(true);
			const focused = await edge();
			await button.blur();
			const stride = plain.width * plain.channels;
			let paintedRows = 0;
			for (let i = 0; i < plain.pixels.length; i += stride) {
				if (focused.pixels.subarray(i, i + stride).some((value, j) => value !== plain.pixels[i + j])) paintedRows++;
			}
			expect(paintedRows, `${locale} ${width}px focus edge on ${button}`).toBe(plain.height);
		}
	}
});

test("keeps a tap inside the RTL margin button out of the order menu", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 879 });
	await openFixture(page, "?quiet-audit");
	const labels = await activateLocale(page, "ar");
	const margin = page.getByRole("button", { name: labels.cross, exact: true });
	await expect(margin).toBeVisible();
	const rect = await margin.boundingBox();
	if (!rect) throw new Error("Missing margin button");
	await page.touchscreen.tap(rect.x + rect.width - 2, rect.y + rect.height / 2);
	await expect(page.getByRole("dialog").getByRole("tab").first()).toBeVisible();
});

test("keeps the mobile header carets with their labels across the 390px breakpoint in RTL", async ({ page }) => {
	await page.setViewportSize({ width: 389, height: 800 });
	// The longer Arabic cross-margin label leaves less room for the order type than isolated margin.
	await openFixture(page);
	const labels = await activateLocale(page, "ar");
	await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
	await expect(page.getByRole("button", { name: labels.cross, exact: true })).toBeVisible();
	await page.getByRole("button", { name: labels.orderType, exact: true }).tap();
	const stopMarket = labels.orders[ORDER_TYPE_IDS.indexOf("stopMarket")];
	await page.getByRole("menuitem", { name: stopMarket, exact: true }).tap();
	for (const width of [389, 390, 647]) {
		await page.setViewportSize({ width, height: 800 });
		await expectHeaderHitTargets(page, localizedHeader(labels));
	}
});

for (const viewport of [
	{ width: 320, height: 568 },
	{ width: 375, height: 666 },
	{ width: 393, height: 852 },
]) {
	test(`renders all real mobile order forms at ${viewport.width}px`, async ({ page }) => {
		await page.setViewportSize(viewport);
		await openFixture(page);
		await expect(page.getByRole("textbox", { name: "Size", exact: true })).toBeVisible();
		for (const order of orders) {
			await selectOrder(page, order);
			await expect(page.getByRole("textbox", { name: "Size", exact: true })).toBeVisible();
			await expectMobileGeometry(page);
			await expectHeaderHitTargets(page);
			await expect(page.getByRole("button", { name: "Cross", exact: true })).toBeVisible();
			await expect(page.getByRole("button", { name: "10x", exact: true })).toBeVisible();
		}
		await page.getByRole("button", { name: "中文", exact: true }).click();
		for (const order of chineseOrders) {
			await page.getByRole("button", { name: "订单类型", exact: true }).click();
			await page.getByRole("menuitem", { name: order, exact: true }).click();
			await expectMobileGeometry(page);
			await expectHeaderHitTargets(page);
		}
	});

	test(`keeps compact header controls independent at ${viewport.width}px`, async ({ page }) => {
		await page.setViewportSize(viewport);
		await openFixture(page);
		await selectOrder(page, "TWAP");
		const size = page.getByRole("textbox", { name: "Size", exact: true });
		await size.fill("1");
		await size.blur();
		const tabs = page.locator('[data-fixture-form] [role="tab"]');
		for (const dark of [false, true]) {
			if (dark) await page.getByRole("button", { name: "Theme", exact: true }).click();
			await expectHeaderHitTargets(page);
			for (const index of [1, 0]) {
				const tab = tabs.nth(index);
				const rect = await tab.boundingBox();
				if (!rect) throw new Error("Missing side control");
				await page.touchscreen.tap(rect.x + rect.width / 2, index ? rect.y + 1 : rect.y + rect.height - 1);
				await expect(tab).toHaveAttribute("aria-selected", "true");
				await expect(size).toHaveValue("1");
			}
			const available = page.getByTitle("Use max available balance", { exact: true });
			const bounds = await available.boundingBox();
			if (!bounds) throw new Error("Missing available balance");
			await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2 - 11);
			await expect(size).not.toHaveValue("1");
			await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
			await size.fill("1");
			await size.blur();
			await expectMobileGeometry(page);
			await page.screenshot({
				animations: "disabled",
				path: test.info().outputPath(`header-${viewport.width}-${dark ? "dark" : "light"}.png`),
			});
		}
	});

	test(`aligns TWAP options and isolates every touch target at ${viewport.width}px`, async ({ page }) => {
		await page.setViewportSize(viewport);
		await openFixture(page);
		await selectOrder(page, "TWAP");
		const group = page.locator('[data-slot="trade-twap-options"]');
		const checks = group.getByRole("checkbox");
		await expect(checks).toHaveCount(3);
		for (const locale of ["English", "中文"]) {
			await page.getByRole("button", { name: locale, exact: true }).click();
			if (locale === "中文") await page.getByRole("button", { name: "Theme", exact: true }).click();
			await group.scrollIntoViewIfNeeded();
			const metrics = await group.evaluate((node) => {
				const labels = [...node.querySelectorAll("label")];
				return {
					height: node.getBoundingClientRect().height,
					rows: labels.map((label) => {
						const box = label.querySelector('[role="checkbox"]');
						if (!box) throw new Error("Missing checkbox");
						const row = label.getBoundingClientRect();
						const rect = box.getBoundingClientRect();
						return {
							x: rect.x,
							y: row.y,
							height: row.height,
							boxWidth: rect.width,
							boxHeight: rect.height,
							gap: getComputedStyle(label).columnGap,
							hits: [rect.x + rect.width / 2, row.x + row.width / 2].flatMap((x) =>
								[row.top + 1, row.bottom - 1].map((y) => document.elementFromPoint(x, y)?.closest("label") === label),
							),
						};
					}),
				};
			});
			expect(metrics.height).toBe(72);
			for (const [index, row] of metrics.rows.entries()) {
				expect(row).toMatchObject({
					x: metrics.rows[0].x,
					y: metrics.rows[0].y + 24 * index,
					height: 24,
					boxWidth: 16,
					boxHeight: 16,
					gap: "8px",
					hits: [true, true, true, true],
				});
			}
			for (let index = 0; index < 3; index++) {
				const before = await checks.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-checked")));
				const checkbox = checks.nth(index);
				for (const edge of ["top", "bottom"]) {
					await checkbox.scrollIntoViewIfNeeded();
					const rect = await checkbox.boundingBox();
					if (!rect) throw new Error("Missing checkbox bounds");
					await page.touchscreen.tap(rect.x + rect.width / 2, edge === "top" ? rect.y - 3 : rect.y + rect.height + 3);
					const expected = before.map((value, other) =>
						other === index && edge === "top" ? String(value !== "true") : value,
					);
					await expect
						.poll(() => checks.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-checked"))))
						.toEqual(expected);
				}
			}
			await expectMobileGeometry(page);
			await page.screenshot({
				animations: "disabled",
				path: test.info().outputPath(`twap-options-${viewport.width}-${locale}.png`),
			});
		}
		await page.getByRole("button", { name: "Funding", exact: true }).click();
		await expect(checks.nth(0)).toBeDisabled();
		// Reduce Only remains an available recovery path when opening balance is zero.
		await expect(checks.nth(1)).toBeEnabled();
		await expect(checks.nth(2)).toBeEnabled();
		await expect(page.getByRole("status", { name: "Captured orders", exact: true })).toHaveText("[]");
	});

	test(`keeps every TP/SL field labelled and independently selectable at ${viewport.width}px`, async ({ page }) => {
		await page.setViewportSize(viewport);
		await openFixture(page);
		await selectOrder(page, "Limit");
		await page.getByRole("textbox", { name: "Size", exact: true }).fill("1");
		await page.getByRole("checkbox", { name: "Take Profit / Stop Loss", exact: true }).check();
		const frames = page.locator('[data-slot="trade-tpsl-input-frame"]');
		await expect(frames).toHaveCount(4);
		for (const height of await frames.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height)))
			expect(height).toBe(33);
		await page.getByRole("textbox", { name: "Take Profit", exact: true }).fill("110");
		await page.getByRole("textbox", { name: "Stop Loss", exact: true }).fill("95");
		for (const label of ["TP Price", "SL Price", "Profit", "Loss"])
			await expect(page.locator("label").filter({ hasText: new RegExp(`^${label}$`) })).toBeVisible();
		for (const name of ["Take Profit", "Stop Loss", "Take profit return", "Stop loss return"])
			await expectInputHitTarget(page, name);
		const units = frames.getByRole("combobox");
		await expect(units).toHaveCount(2);
		await units.first().click();
		await expect(page.getByRole("option", { name: "$", exact: true })).toBeVisible();
		await page.getByRole("option", { name: "$", exact: true }).click();
		await expect(units.first()).toContainText("$");
		await expect(units.last()).toContainText("%");
		await expect(page.getByRole("textbox", { name: "Take Profit", exact: true })).toHaveValue("110");
		await expectMobileGeometry(page);
		await page.getByRole("button", { name: "中文", exact: true }).click();
		await expect(page.getByRole("textbox", { name: "止盈", exact: true })).toHaveValue("110");
		await expectMobileGeometry(page);
		await page.screenshot({ animations: "disabled", path: test.info().outputPath(`tp-sl-${viewport.width}.png`) });
		if (viewport.width === 375) {
			await page.screenshot({ path: test.info().outputPath("mobile-limit-tpsl.png"), animations: "disabled" });
		}
		await page.getByRole("button", { name: "Theme", exact: true }).click();
		await expect(page.locator("html")).toHaveClass(/\bdark\b/);
		await expectMobileGeometry(page);
		await page.screenshot({ animations: "disabled", path: test.info().outputPath(`tp-sl-dark-${viewport.width}.png`) });
	});

	test(`retains advanced TWAP prices while disabling them and validates real Scale controls at ${viewport.width}px`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		await openFixture(page);
		await selectOrder(page, "TWAP");
		await page.getByRole("textbox", { name: "Size", exact: true }).fill("1");
		const advanced = page.getByRole("checkbox", { name: "Advanced Settings", exact: true });
		await expect(advanced).not.toBeChecked();
		await advanced.check();
		await page.getByRole("textbox", { name: "Trigger Price (USDC)", exact: true }).fill("110");
		await page.getByRole("textbox", { name: "Max Price (USDC)", exact: true }).fill("120");
		const summary = page.locator('[data-slot="mobile-order-summary"]');
		await expect(summary).toContainText("Trigger Price");
		await expectMobileGeometry(page);
		if (viewport.width === 375) {
			await page.screenshot({ path: test.info().outputPath("mobile-twap-advanced.png"), animations: "disabled" });
		}
		await advanced.uncheck();
		await expect(page.getByRole("textbox", { name: "Trigger Price (USDC)", exact: true })).toHaveCount(0);
		await expect(summary).not.toContainText("Trigger Price");
		await advanced.check();
		await expect(page.getByRole("textbox", { name: "Trigger Price (USDC)", exact: true })).toHaveValue("110");
		await page.getByRole("tab", { name: "Sell Short", exact: true }).click();
		await expect(page.getByRole("textbox", { name: "Min Price (USDC)", exact: true })).toHaveValue("120");
		await selectOrder(page, "Scale");
		await expect(page.getByRole("textbox", { name: "Size", exact: true })).toHaveValue("1");
		await page.getByRole("textbox", { name: "Start Price", exact: true }).fill("95");
		await page.getByRole("textbox", { name: "End Price", exact: true }).fill("105");
		const levels = page.getByRole("textbox", { name: "Number of Orders", exact: true });
		const skew = page.getByRole("textbox", { name: "Size Skew", exact: true });
		await levels.fill("100");
		await levels.press("ArrowUp");
		await expect(levels).toHaveValue("100");
		await skew.fill("0.01");
		await skew.press("ArrowDown");
		await expect(skew).toHaveValue("0.01");
		const size = await page.getByRole("textbox", { name: "Size", exact: true }).boundingBox();
		const scale = await page.locator('[data-slot="trade-scale-fields"]').boundingBox();
		expect(size && scale && size.y < scale.y).toBeTruthy();
		await expect(summary).not.toContainText("Number of Orders");
		await expect(summary).not.toContainText("Size Skew");
		await page.getByRole("combobox", { name: "TIF: GTC", exact: true }).click();
		await expect(page.getByRole("option")).toHaveCount(2);
		await page.getByRole("option", { name: "Post Only", exact: true }).click();
		await expect(page.getByRole("combobox", { name: "TIF: Post Only", exact: true })).toBeVisible();
		await expectMobileGeometry(page);
		await page.screenshot({ animations: "disabled", path: test.info().outputPath(`scale-${viewport.width}.png`) });
	});
}

test("preserves quantity, its denomination and reduce-only through real desktop/mobile remounts", async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 666 });
	await openFixture(page);
	await selectOrder(page, "Limit");
	const size = page.getByRole("textbox", { name: "Size", exact: true });
	await size.fill("1");
	await page.getByRole("button", { name: "BTC", exact: true }).click();
	await expect(size).toHaveValue("100.00");
	await page.getByRole("checkbox", { name: "Reduce Only", exact: true }).check();
	for (const width of [1001, 375, 1440, 320]) {
		await page.setViewportSize({ width, height: 900 });
		await expect(size).toHaveValue("100.00");
		await expect(page.getByRole("checkbox", { name: "Reduce Only", exact: true })).toBeChecked();
		await expect(page.getByRole("button", { name: "USDC", exact: true })).toBeVisible();
	}
	await page.getByRole("button", { name: "USDC", exact: true }).click();
	await expect(size).toHaveValue("1.000");
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.getByRole("checkbox", { name: "Reduce Only", exact: true }).uncheck();
	await page.getByRole("checkbox", { name: "Take Profit / Stop Loss", exact: true }).check();
	await page.getByRole("textbox", { name: "Take Profit", exact: true }).fill("110");
	const frames = page.locator('[data-slot="trade-tpsl-input-frame"]');
	await expect(frames).toHaveCount(4);
	for (const height of await frames.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height)))
		expect(height).toBe(33);
	await page
		.locator("[data-fixture-desktop]")
		.screenshot({ animations: "disabled", path: test.info().outputPath("tp-sl-desktop.png") });
});

test("keeps USDH return inputs usable at 320px in a builder market", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await openFixture(page, "?market=builder-usdh");
	await expect(page.getByText("BTC-USDH", { exact: true })).toBeVisible();
	await selectOrder(page, "Limit");
	await page.getByRole("textbox", { name: "Size", exact: true }).fill("1");
	await page.getByRole("checkbox", { name: "Take Profit / Stop Loss", exact: true }).check();
	const tpPrice = page.getByRole("textbox", { name: "Take Profit", exact: true });
	const slPrice = page.getByRole("textbox", { name: "Stop Loss", exact: true });
	await tpPrice.fill("110");
	await slPrice.fill("95");
	async function chooseReturnUnit(label: string, value: string) {
		const trigger = page.getByRole("combobox", { name: label, exact: true });
		await trigger.click();
		await expect(trigger).toHaveAttribute("aria-expanded", "true");
		const listboxId = await trigger.getAttribute("aria-controls");
		expect(listboxId).toBeTruthy();
		const listbox = page.locator(`[id="${listboxId}"]`);
		await listbox.getByRole("option", { name: value, exact: true }).click();
		await expect(trigger).toHaveText(value);
		await expect(listbox).not.toBeVisible();
	}
	for (const label of ["Take profit return unit", "Stop loss return unit"]) {
		await chooseReturnUnit(label, "USDH");
	}
	const tpReturn = page.getByRole("textbox", { name: "Take profit return", exact: true });
	await tpReturn.fill("12");
	await expect(tpPrice).toHaveValue(/^112(?:\.0+)?$/);
	await expect(slPrice).toHaveValue("95");
	for (const name of ["Take Profit", "Stop Loss", "Take profit return", "Stop loss return"])
		await expectInputHitTarget(page, name);
	for (const unit of ["%", "USDH"]) {
		await chooseReturnUnit("Take profit return unit", unit);
		await expect(tpPrice).toHaveValue(/^112(?:\.0+)?$/);
		await expect(slPrice).toHaveValue("95");
	}
	await expect(tpReturn).toHaveValue("12");
	const widths: Record<string, number> = {};
	for (const name of ["Take profit return", "Stop loss return"]) {
		const input = page.getByRole("textbox", { name, exact: true });
		widths[name] = await input.evaluate((node) => node.getBoundingClientRect().width);
		expect(widths[name]).toBeGreaterThanOrEqual(24);
		const unitLabel = page.getByRole("combobox", { name: `${name} unit`, exact: true }).locator(".truncate");
		await expect(unitLabel).toHaveText("USDH");
		expect(await unitLabel.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
	}
	await test.info().attach("USDH return input widths", {
		body: JSON.stringify(widths),
		contentType: "application/json",
	});
	await expectMobileGeometry(page);
	await page.screenshot({ animations: "disabled", path: test.info().outputPath("tp-sl-usdh-320.png") });
	await tpPrice.fill("100000000000");
	const pnl = page.locator('[data-slot="trade-tpsl-pnl"]').first();
	await expect(pnl).toContainText("USDH");
	await expect(pnl).toContainText("99,999,999,900");
	expect(
		await pnl.evaluate((node) => {
			const bounds = node.getBoundingClientRect();
			const parent = node.parentElement?.getBoundingClientRect();
			const form = node.closest("[data-fixture-form]")?.getBoundingClientRect();
			return (
				!!parent &&
				!!form &&
				node.scrollWidth <= node.clientWidth + 1 &&
				bounds.left >= parent.left - 1 &&
				bounds.right <= parent.right + 1 &&
				bounds.left >= form.left - 1 &&
				bounds.right <= form.right + 1
			);
		}),
	).toBe(true);
	await expectMobileGeometry(page);
	await page.screenshot({ animations: "disabled", path: test.info().outputPath("tp-sl-usdh-large-320.png") });
});

test("keeps drafts editable without funding or a wallet and pauses editing on stale data", async ({
	page,
}) => {
	await page.setViewportSize({ width: 375, height: 666 });
	await openFixture(page);
	await expect(page.getByRole("tab", { name: "Buy Long", exact: true })).toHaveText("Long");
	const size = page.getByRole("textbox", { name: "Size", exact: true });
	await size.fill("1");
	for (const mode of ["Funding", "Connection"]) {
		await page.getByRole("button", { name: mode, exact: true }).click();
		await expect(size).toBeEnabled();
		await size.fill("2");
		await page.getByRole("button", { name: mode, exact: true }).click();
		await expect(size).toHaveValue("2");
	}
	await page.getByRole("button", { name: "Freshness", exact: true }).click();
	await expect(size).toBeDisabled();
	await expect(size).toHaveValue("2");
	await expect(page.getByRole("status", { name: "Captured orders", exact: true })).toHaveText("[]");
});

for (const desktop of [false, true]) {
	test(`preserves ${desktop ? "desktop" : "mobile"} prefill intent across recovery and shows zero TWAP minutes`, async ({
		page,
	}) => {
		await page.setViewportSize(desktop ? { width: 1440, height: 1000 } : { width: 393, height: 852 });
		await openFixture(page, "?quiet-audit");
		const form = page.locator("[data-fixture-form]");
		const advancedOrderTrigger = form.getByRole("button", { name: /^Advanced order types(?:: .+)?$/ });
		async function chooseOrder(order: string) {
			if (!desktop) return selectOrder(page, order);
			if (order === "Market" || order === "Limit")
				return form.getByRole("button", { name: order, exact: true }).click();
			await advancedOrderTrigger.click();
			await page.getByRole("menuitem", { name: order, exact: true }).click();
		}
		await chooseOrder("Market");
		await page.getByRole("button", { name: "Market stale", exact: true }).click();
		await page.getByRole("button", { name: "Reset", exact: true }).click();
		await chooseOrder("Limit");
		const price = form.getByRole("textbox", { name: /^Price(?: \(USDC\))?$/ });
		const mid = form.getByRole("button", { name: desktop ? "Mid" : /^Use mid price/ });
		await expect(price).toHaveValue("");
		await expect(mid).toBeDisabled();
		const waitingPriceBounds = await price.boundingBox();
		await page.getByRole("button", { name: "Market success", exact: true }).click();
		await expect(price).toHaveValue("100.00");
		expect((await price.boundingBox())?.width).toBeCloseTo(waitingPriceBounds?.width ?? 0, 1);
		await price.fill("99");
		await page.getByRole("button", { name: "Market stale", exact: true }).click();
		await page.getByRole("button", { name: "Market success", exact: true }).click();
		await expect(price).toHaveValue("99");
		await price.fill("");
		await page.getByRole("button", { name: "Market stale", exact: true }).click();
		await page.getByRole("button", { name: "Market success", exact: true }).click();
		await expect(price).toHaveValue("");
		await mid.click();
		await expect(price).toHaveValue("100.00");
		await chooseOrder("TWAP");
		if (desktop) {
			await expect(advancedOrderTrigger).toHaveAccessibleName("Advanced order types: TWAP");
		}
		await form.getByRole("textbox", { name: "Hour(s)", exact: true }).fill("1");
		await form.getByRole("textbox", { name: "Minute(s)", exact: true }).fill("0");
		await expect(form.getByRole("textbox", { name: "Minute(s)", exact: true })).toHaveValue("0");
		await expect(form).toContainText("1h");
		await expect(page.getByRole("status", { name: "Captured orders", exact: true })).toHaveText("[]");
		await page.screenshot({ path: test.info().outputPath(`fields-${desktop ? "desktop" : "mobile"}.png`) });
		await chooseOrder("Scale");
		if (desktop) {
			await expect(advancedOrderTrigger).toHaveAccessibleName("Advanced order types: Scale");
		}
		const start = form.getByRole("textbox", { name: "Start Price", exact: true });
		await start.fill("90");
		const startBounds = await start.boundingBox();
		await page.getByRole("button", { name: "Market stale", exact: true }).click();
		for (const button of await form.getByRole("button", { name: /^Use mid price/ }).all()) {
			await expect(button).toBeDisabled();
		}
		await expect(form.getByRole("button", { name: /^Use mid price/ })).toHaveCount(2);
		await expect(start).toHaveValue("90");
		expect((await start.boundingBox())?.width).toBeCloseTo(startBounds?.width ?? 0, 1);
		await page.getByRole("button", { name: "Market success", exact: true }).click();
		await expect(start).toHaveValue("90");
		await form
			.getByRole("button", { name: /^Use mid price/ })
			.first()
			.click();
		await expect(start).toHaveValue("100.00");
	});

	test(`keeps ${desktop ? "desktop" : "mobile"} order forms quiet while market data recovers`, async ({ page }) => {
		await page.setViewportSize(desktop ? { width: 1440, height: 1000 } : { width: 375, height: 666 });
		await openFixture(page, "?quiet-audit");
		const form = page.locator("[data-fixture-form]");
		const passive =
			/Mark price is unavailable|No mark price|No market|Market not ready|Loading wallet|Signer not ready|Checking regional|Failed to load balances/;
		await form.evaluate((element, pattern) => {
			const failures: string[] = [];
			const expression = new RegExp(pattern);
			const observer = new MutationObserver(() => {
				if (expression.test(element.textContent ?? "")) failures.push(element.textContent ?? "");
			});
			observer.observe(element, { subtree: true, characterData: true, childList: true });
			Object.assign(window, { quietAudit: { failures, observer } });
		}, passive.source);
		const advancedOrderTrigger = form.getByRole("button", { name: /^Advanced order types(?:: .+)?$/ });
		for (const order of orders) {
			if (!desktop) await selectOrder(page, order);
			else if (order === "Market" || order === "Limit")
				await form.getByRole("button", { name: order, exact: true }).click();
			else {
				await advancedOrderTrigger.click();
				await page.getByRole("menuitem", { name: order, exact: true }).click();
			}
			const size = page.getByRole("textbox", { name: "Size", exact: true });
			await size.fill("1");
			await size.blur();
			for (const status of ["loading", "stale", "error"]) {
				await page.getByRole("button", { name: `Market ${status}`, exact: true }).click();
				await expect(form).not.toContainText(passive);
				await expect(size).toHaveValue("1");
				if (
					["Market", "Stop Market", "Stop Limit", "Take Profit Market", "Take Profit Limit", "TWAP"].includes(order)
				) {
					const submit = form.getByRole("button", { name: desktop ? "Place Long Order" : "Long", exact: true });
					await expect(submit).toBeDisabled();
				}
				await page.getByRole("button", { name: "Market success", exact: true }).click();
				await expect(form).not.toContainText(passive);
				await expect(size).toHaveValue("1");
			}
		}
		if (desktop) {
			await advancedOrderTrigger.click();
			await page.getByRole("menuitem", { name: "Stop Market", exact: true }).click();
		} else await selectOrder(page, "Stop Market");
		const reduceOnly = form.getByRole("checkbox", { name: "Reduce Only", exact: true });
		await reduceOnly.check();
		await expect(form).toContainText("Reduce Only requires an open position");
		await page.getByRole("button", { name: "Positions pending", exact: true }).click();
		await expect(form).not.toContainText("Reduce Only requires an open position", { timeout: 500 });
		await expect(form.getByRole("button", { name: desktop ? "Place Long Order" : "Long", exact: true })).toBeDisabled();
		await page.getByRole("button", { name: "Positions pending", exact: true }).click();
		await expect(form).toContainText("Reduce Only requires an open position");
		await reduceOnly.uncheck();
		if (desktop) await form.getByRole("button", { name: "Market", exact: true }).click();
		else await selectOrder(page, "Market");
		const size = form.getByRole("textbox", { name: "Size", exact: true });
		await size.fill("");
		await size.blur();
		await expect(form).not.toContainText("Enter size");
		await expect(size).not.toHaveAttribute("aria-invalid", "true");
		await expect(form.getByRole("button", { name: desktop ? "Place Long Order" : "Long", exact: true })).toBeDisabled();
		await size.fill("0.001");
		await size.blur();
		await expect(form.getByText("Min order $10", { exact: true })).toHaveCount(1);
		await expect(size).toHaveAttribute("aria-invalid", "true");
		await page.getByRole("button", { name: "Market stale", exact: true }).click();
		await expect(form).not.toContainText("Min order $10", { timeout: 500 });
		await expect(size).not.toHaveAttribute("aria-invalid", "true");
		await page.getByRole("button", { name: "Market success", exact: true }).click();
		await expect(form.getByText("Min order $10", { exact: true })).toHaveCount(1);
		await expect(size).toHaveAttribute("aria-invalid", "true");
		await size.fill("1");
		await size.blur();
		await expect(form).not.toContainText("Min order $10", { timeout: 500 });
		for (const status of ["loading", "stale", "error"]) {
			await page.getByRole("button", { name: `Account ${status}`, exact: true }).click();
			await expect(form.getByRole("textbox", { name: "Size", exact: true })).toBeDisabled();
			await expect(form).not.toContainText(passive);
			await expect(
				form.getByRole("button", { name: desktop ? "Place Long Order" : "Long", exact: true }),
			).toBeDisabled();
			await page.getByRole("button", { name: "Account success", exact: true }).click();
		}
		const violations = await page.evaluate(() => {
			const audit = (window as unknown as { quietAudit: { failures: string[]; observer: MutationObserver } })
				.quietAudit;
			audit.observer.disconnect();
			return audit.failures;
		});
		expect(violations).toEqual([]);
		await expect(page.getByRole("status", { name: "Captured orders", exact: true })).toHaveText("[]");
		await page.screenshot({ path: test.info().outputPath(`quiet-${desktop ? "desktop" : "mobile"}.png`) });
	});
}

function localizedHeader(labels: OrderEntryLabels): HeaderCopy {
	return { orderType: labels.orderType, useMax: labels.useMax };
}

for (const { viewport, locales } of [
	{ viewport: { width: 375, height: 666 }, locales: ADDED_LOCALES },
	{ viewport: { width: 320, height: 568 }, locales: LONG_ADDED_LOCALES },
]) {
	for (const locale of locales) {
		test(`renders every real mobile order form with isolated margin in ${locale} at ${viewport.width}px`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			await openFixture(page, "?margin=isolated");
			const labels = await activateLocale(page, locale);
			const orderType = page.getByRole("button", { name: labels.orderType, exact: true });
			for (const [index, order] of labels.orders.entries()) {
				await orderType.click();
				await page.getByRole("menuitem", { name: order, exact: true }).click();
				await expect(page.locator("[data-fixture-form]")).toHaveAttribute("data-order-type", ORDER_TYPE_IDS[index]);
				await expect(orderType).toHaveText(labels.triggers[index]);
				await expect(page.getByRole("button", { name: labels.isolated, exact: true })).toBeVisible();
				await expect(page.getByRole("textbox", { name: labels.size, exact: true })).toBeVisible();
				await expectMobileGeometry(page);
				await expectHeaderHitTargets(page, localizedHeader(labels));
				if (ORDER_TYPE_IDS[index] === "scale") {
					for (const name of [labels.startPrice, labels.endPrice]) {
						const width = await page
							.getByRole("textbox", { name, exact: true })
							.evaluate((node) => node.getBoundingClientRect().width);
						expect(width, `${name} keeps its 48px input`).toBeGreaterThanOrEqual(48);
					}
				}
			}
			await expect(page.getByRole("status", { name: "Captured orders", exact: true })).toHaveText("[]");
		});
	}
}

test("opens mobile margin settings before the first snapshot and preserves the edit during recovery", async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 666 });
	await openFixture(page, "?quiet-audit&margin=isolated");
	await page.getByRole("button", { name: "Account loading", exact: true }).click();
	const form = page.locator("[data-fixture-form]");
	await form.getByRole("button", { name: "Margin mode", exact: true }).click();
	const drawer = page.getByRole("dialog");
	const cross = drawer.getByRole("button", { name: /^Cross/ });
	const isolated = drawer.getByRole("button", { name: /^Isolated/ });
	const confirm = drawer.getByRole("button", { name: "Confirm", exact: true });
	await expect(drawer.getByRole("tab", { name: "Account type", exact: true })).toBeVisible();
	await expect(drawer.getByRole("button", { name: "Close", exact: true })).toBeVisible();
	await expect(cross).toHaveCount(0);
	await expect(isolated).toHaveCount(0);
	await expect(confirm).toBeDisabled();

	await page.evaluate(() => window.__orderEntryFixture?.setAccountStatus("success"));
	await expect(isolated).toHaveAttribute("aria-pressed", "true");
	await expect(isolated).toContainText("Current");
	await expect(confirm).toBeDisabled();
	await cross.click();
	await expect(confirm).toBeEnabled();
	await page.evaluate(() => window.__orderEntryFixture?.setAccountStatus("stale"));
	await expect(cross).toHaveAttribute("aria-pressed", "true");
	await expect(confirm).toBeDisabled();
	await page.evaluate(() => window.__orderEntryFixture?.setAccountStatus("success"));
	await expect(cross).toHaveAttribute("aria-pressed", "true");
	await expect(confirm).toBeEnabled();
});

test("keeps a mobile Limit draft and the margin mode through hot switches across the added languages", async ({
	page,
}) => {
	await page.setViewportSize({ width: 375, height: 666 });
	await openFixture(page);
	await selectOrder(page, "Limit");
	const price = page.getByRole("textbox", { name: /^Price(?: \(USDC\))?$/ });
	const size = page.getByRole("textbox", { name: "Size", exact: true });
	await price.fill("101.5");
	await size.fill("1.25");
	await size.blur();
	await setMarginMode(page, "isolated");
	const inputs = [await price.elementHandle(), await size.elementHandle()];
	const drafts = await Promise.all(inputs.map((input) => input?.evaluate((node) => (node as HTMLInputElement).value)));
	expect(drafts).toEqual(["101.5", "1.25"]);
	const form = page.locator("[data-fixture-form]");
	const submit = await form.getByRole("button", { name: "Long", exact: true }).elementHandle();
	const captured = page.getByRole("status", { name: "Captured orders", exact: true });
	const capturedOrders = async () => JSON.parse((await captured.textContent()) ?? "[]");
	const expected = [expect.objectContaining({ orderType: "limit", limitPriceInput: "101.5", sizeValue: 1.25 })];
	// The one submission the spec allows happens in a target language, not after returning to English.
	const submitLocale = "ru";
	let submitted = false;
	for (const locale of [...ADDED_LOCALES, "en"]) {
		const labels = await activateLocale(page, locale);
		const orderType = page.getByRole("button", { name: labels.orderType, exact: true });
		await expect(orderType, locale).toHaveText(labels.orders[1]);
		await expect(page.getByRole("button", { name: labels.isolated, exact: true }), locale).toBeVisible();
		await expect(page.getByRole("textbox", { name: labels.size, exact: true }), locale).toHaveValue("1.25");
		await expectSameNode(
			page.getByRole("textbox", { name: new RegExp(`^${escapeRegExp(labels.price)}(?: \\(USDC\\))?$`) }),
			inputs[0],
			`${locale} names the price draft in its own language`,
		);
		await expectSameNode(
			page.getByRole("textbox", { name: labels.size, exact: true }),
			inputs[1],
			`${locale} names the size draft in its own language`,
		);
		for (const [index, input] of inputs.entries()) {
			expect(
				await input?.evaluate((node) => ({ mounted: node.isConnected, value: (node as HTMLInputElement).value })),
				`${locale} keeps the mounted input and its protocol string`,
			).toEqual({ mounted: true, value: drafts[index] });
		}
		await expect(form, locale).toHaveAttribute("data-order-type", "limit");
		await expectMobileGeometry(page);
		await expectHeaderHitTargets(page, localizedHeader(labels));
		expect(await capturedOrders(), `${locale}: switching submits nothing`).toEqual(submitted ? expected : []);
		if (locale === submitLocale) {
			expect(await submit?.evaluate((node) => node.isConnected), `${locale} keeps the submit button`).toBe(true);
			await submit?.click();
			const confirmation = page.getByRole("dialog");
			if (await confirmation.isVisible()) await confirmation.getByRole("button").last().click();
			await expect.poll(capturedOrders, `${locale} submits the drafted protocol values`).toEqual(expected);
			submitted = true;
		}
	}
	expect(submitted).toBe(true);
	await setMarginMode(page, "cross");
	await expect(page.getByRole("button", { name: "Cross", exact: true })).toBeVisible();
});

/** Runs in the page: every label or option of the form that is cut off by its own box. */
function readCutLabels(form: Element) {
	return [...form.querySelectorAll<HTMLElement>("*")]
		.filter((element) => !element.matches("input, svg, svg *, .sr-only") && element.checkVisibility() && element.clientWidth > 2)
		.filter((element) => /hidden|clip/.test(getComputedStyle(element).overflowX) && element.scrollWidth > element.clientWidth)
		.map((element) => `"${element.textContent?.trim()}" shows ${element.clientWidth} of ${element.scrollWidth}px`);
}

/** Runs in the page: summary rows whose value is not at the end of the row, or shares pixels with its label. */
function readLooseSummaryValues(summary: Element) {
	const box = (element: Element) => {
		const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		const boxes: DOMRect[] = [];
		while (texts.nextNode()) {
			if (texts.currentNode.parentElement?.closest(".sr-only")) continue;
			const range = document.createRange();
			range.selectNodeContents(texts.currentNode);
			boxes.push(range.getBoundingClientRect());
		}
		for (const icon of element.querySelectorAll("svg")) boxes.push(icon.getBoundingClientRect());
		return {
			left: Math.min(...boxes.map((part) => part.left)),
			right: Math.max(...boxes.map((part) => part.right)),
			top: Math.min(...boxes.map((part) => part.top)),
			bottom: Math.max(...boxes.map((part) => part.bottom)),
		};
	};
	const rows = [...summary.querySelectorAll("div")].filter((row) => row.children.length === 2 && row.firstElementChild?.matches("span"));
	const rtl = getComputedStyle(summary).direction === "rtl";
	const loose = rows.flatMap((row) => {
		const [label, value] = [box(row.children[0]), box(row.children[1])];
		const edge = row.getBoundingClientRect();
		const gap = rtl ? value.left - edge.left : edge.right - value.right;
		const sameLine = value.top < label.bottom - 1 && label.top < value.bottom - 1;
		const apart = rtl ? label.left - value.right : value.left - label.right;
		const name = row.children[0]?.textContent;
		return [
			...(Math.abs(gap) > 0.5 ? [`"${name}" ends ${gap.toFixed(1)}px before the row's edge`] : []),
			...(sameLine && apart < 0 ? [`"${name}" overlaps its value by ${(-apart).toFixed(1)}px`] : []),
		];
	});
	return { rows: rows.length, loose };
}

/**
 * Runs in the page: every filled text field whose value is wider than the room its own padding leaves. A digit counts as a
 * whole number of pixels, as Linux draws it (10px at 16px, against 9.6px on macOS), so both read the same shortage.
 */
function readCutValues(form: Element) {
	const cut: string[] = [];
	for (const input of form.querySelectorAll<HTMLInputElement>("input:not([type=checkbox], [type=range], [type=hidden])")) {
		if (!input.value || !input.checkVisibility() || input.offsetWidth <= 1) continue;
		const style = getComputedStyle(input);
		const text = document.createElement("span");
		text.textContent = input.value;
		text.style.cssText = `position:fixed;white-space:pre;font:${style.font};font-variant-numeric:${style.fontVariantNumeric};letter-spacing:${style.letterSpacing}`;
		document.body.append(text);
		const drawn = text.getBoundingClientRect().width;
		text.textContent = "0";
		const digit = text.getBoundingClientRect().width;
		text.remove();
		const needed = drawn + (input.value.match(/\d/g)?.length ?? 0) * (Math.ceil(digit - 0.05) - digit);
		const inset = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth];
		const room = input.getBoundingClientRect().width - inset.reduce((sum, part) => sum + Number.parseFloat(part), 0);
		if (needed > room + 0.05) cut.push(`${input.value} needs ${needed.toFixed(1)} of ${room.toFixed(1)}px`);
	}
	return cut;
}

for (const { order, fill } of [
	{ order: "Market", fill: async () => undefined },
	{
		order: "Scale",
		fill: async (form: Locator) => {
			await form.getByRole("textbox", { name: "Start Price" }).fill("104235");
			await form.getByRole("textbox", { name: "End Price" }).fill("115000");
		},
	},
	{
		order: "Stop Limit",
		fill: async (form: Locator) => {
			await form.getByRole("textbox", { name: "Trigger Price" }).fill("104235");
			await form.getByRole("textbox", { name: "Price" }).last().fill("104235");
		},
	},
	{
		order: "TWAP",
		fill: async (form: Locator) => {
			await form.getByRole("checkbox", { name: "Advanced Settings" }).check();
			for (const input of await form.locator('[data-slot="trade-twap-advanced"] input').all()) await input.fill("104235");
		},
	},
	{
		order: "Limit",
		fill: async (form: Locator) => {
			await form.getByRole("textbox", { name: "Price" }).first().fill("104235");
			await form.getByRole("checkbox", { name: "Take Profit / Stop Loss" }).check();
			await form.getByRole("textbox", { name: "Take Profit", exact: true }).fill("115000");
			await form.getByRole("textbox", { name: "Stop Loss", exact: true }).fill("99500");
		},
	},
]) {
	test(`shows ${order} labels and six-digit prices and sizes whole on narrow phones in every language`, async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 852 });
		await openFixture(page, "?quiet-audit&lang=en");
		await page.evaluate(() => {
			const fixture = window.__orderEntryFixture;
			fixture?.setMarkPx("104000");
			fixture?.setAvailableBalance(1_000_000);
			fixture?.setMaxTradeSize(1_000);
		});
		const form = page.locator("[data-fixture-form]");
		await selectOrder(page, order);
		await form.getByRole("button", { name: "BTC", exact: true }).first().click();
		await form.getByRole("textbox", { name: "Size", exact: true }).fill("104235");
		await fill(form);
		const filled = await form.evaluate(
			(node) => [...node.querySelectorAll("input")].filter((input) => /^(104235|115000|99500)$/.test(input.value)).length,
		);
		expect(filled).toBeGreaterThanOrEqual(order === "Market" ? 1 : 3);
		const problems: string[] = [];
		for (const locale of Object.keys(phoneSideLabels)) {
			await activateLocale(page, locale);
			for (const width of [320, 360, 375, 390]) {
				await page.setViewportSize({ width, height: 852 });
				const summary = await form.locator('[data-slot="mobile-order-summary"]').evaluate(readLooseSummaryValues);
				if (summary.rows < 3) problems.push(`${locale} ${width}px: ${summary.rows} summary rows`);
				for (const problem of [...(await form.evaluate(readCutValues)), ...(await form.evaluate(readCutLabels)), ...summary.loose]) {
					problems.push(`${locale} ${width}px: ${problem}`);
				}
			}
		}
		expect(problems).toEqual([]);
	});
}

test("keeps the phone order button in place while the order value gains and loses a digit", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 852 });
	await openFixture(page, "?quiet-audit&lang=en");
	await page.evaluate(() => {
		const fixture = window.__orderEntryFixture;
		fixture?.setMarkPx("100000");
		fixture?.setAvailableBalance(1_000_000);
		fixture?.setMaxTradeSize(1_000);
	});
	const form = page.locator("[data-fixture-form]");
	await form.getByRole("textbox", { name: "Size", exact: true }).fill("1");
	const summary = form.locator('[data-slot="mobile-order-summary"]');
	const button = page.locator('[data-slot="mobile-order-cta"] button');
	const moved: string[] = [];
	const values = new Set<number>();
	for (const locale of Object.keys(phoneSideLabels)) {
		await activateLocale(page, locale);
		const tops = new Set<number>();
		for (const markPx of ["9999", "10001", "99999", "100001", "999999"]) {
			await page.evaluate((price) => window.__orderEntryFixture?.setMarkPx(price), markPx);
			await expect(summary).toContainText(Number(markPx).toLocaleString("en-US"));
			values.add(((await summary.textContent()) ?? "").length);
			tops.add((await button.boundingBox())?.y ?? Number.NaN);
		}
		if (tops.size !== 1) moved.push(`${locale}: ${[...tops].join(", ")}`);
	}
	expect(values.size).toBeGreaterThan(1);
	expect(moved).toEqual([]);
});

test("lines up the controls of the phone leverage and max slippage sheets", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await openFixture(page, "?quiet-audit&lang=en");
	const form = page.locator("[data-fixture-form]");
	const dialog = page.getByRole("dialog");
	const controls = async (selector: string) => {
		await expect(dialog).toBeVisible();
		await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
		return dialog.locator(selector).evaluateAll((nodes) =>
			nodes.map((node) => {
				const { left, right, width, height } = node.getBoundingClientRect();
				return { left, right, width, height, radius: getComputedStyle(node).borderTopLeftRadius };
			}),
		);
	};

	for (const width of [320, 393]) {
		await page.setViewportSize({ width, height: 852 });
		await form.getByRole("button", { name: /^\d+x$/ }).first().click();
		const [cancel, confirm] = (await controls("button")).slice(-2);
		expect(cancel?.width, `${width}px leverage`).toBeCloseTo(confirm?.width ?? 0, 0);
		expect(cancel?.right, `${width}px leverage`).toBeCloseTo((confirm?.left ?? 0) - 12, 0);
		await page.keyboard.press("Escape");
		await expect(dialog).toHaveCount(0);

		await form.locator("button", { hasText: "%" }).last().click();
		const [field] = await controls('input[inputmode="decimal"]');
		const button = (await controls("button")).find((box) => box.width > 100);
		expect(field, `${width}px max slippage`).toEqual({
			left: button?.left,
			right: button?.right,
			width: button?.width,
			height: 44,
			radius: "10px",
		});
		expect(button?.height, `${width}px max slippage`).toBe(44);
		expect(button?.radius, `${width}px max slippage`).toBe("10px");
		await page.keyboard.press("Escape");
		await expect(dialog).toHaveCount(0);
	}
});
