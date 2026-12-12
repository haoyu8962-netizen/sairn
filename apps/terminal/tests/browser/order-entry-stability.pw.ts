import { type ElementHandle, expect, type Locator, type Page, test } from "@playwright/test";

/**
 * Order-entry stability (docs/order-entry-surface-parity.md, 下单区稳定; docs/layout-integrity.md, 起始侧裁切):
 * a long available balance keeps every character visible, and the desktop order button does not move when an
 * action-feedback row (a disabled reason or a validation error) appears. Clipping is read per character with a
 * Range, because a value cut at its start side keeps `scrollWidth === clientWidth` (C-R1, 2026-12-07 audit).
 * Input path: Playwright protocol input and rendered readings in Chromium only.
 */

const LONG_BALANCE = "123456789.12";
const LONG_BALANCE_TEXT = "123,456,789.12";
const LONG_POSITION = "-12345.678";

type Theme = "light" | "dark";

async function openFixture(page: Page, query: string, theme: Theme = "light") {
	await page.goto(`/mobile-trade-all-orders.html${query}`);
	const toggle = page.getByRole("button", { name: "Theme", exact: true });
	await expect(toggle).toBeVisible();
	if (((await toggle.getAttribute("aria-pressed")) === "true") !== (theme === "dark")) await toggle.click();
	await expect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /\blight\b/);
}

async function setFunding(page: Page, funded: boolean, depositUnavailable: boolean) {
	await page.evaluate(
		([nextFunded, nextUnavailable]) => {
			const api = (
				window as Window & {
					__orderEntryFixture?: { setFunding(funded: boolean, depositUnavailable: boolean): void };
				}
			).__orderEntryFixture;
			if (!api) throw new Error("Missing order-entry fixture API");
			api.setFunding(nextFunded, nextUnavailable);
		},
		[funded, depositUnavailable] as const,
	);
}

/**
 * Every visible character of `row` that is not fully painted: no box, outside the padding box of an ancestor that
 * hides overflow on either axis, outside the viewport, hidden or painted below half opacity, or covered at its centre
 * by an element that is neither its own element, a descendant of it nor an ancestor of it. Only the registered Swap
 * placeholder is skipped (an `aria-hidden` amount is still checked), and a row that holds an amount must have at least
 * one digit actually checked.
 */
async function clippedCharacters(row: Locator, { amount = true }: { amount?: boolean } = {}): Promise<string[]> {
	await row.scrollIntoViewIfNeeded();
	return row.evaluate((root, requireDigit) => {
		const failures: string[] = [];
		let checkedDigits = 0;
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent ?? "";
			const owner = node.parentElement;
			if (!owner || owner.closest('[data-slot="trade-swap-placeholder"]')) continue;
			let opacity = 1;
			let hidden = false;
			const masked: string[] = [];
			for (let element: Element | null = owner; element; element = element.parentElement) {
				const style = getComputedStyle(element);
				opacity *= Number.parseFloat(style.opacity);
				if (style.visibility !== "visible" || style.display === "none") hidden = true;
				if (style.clipPath !== "none") masked.push(`clip-path ${style.clipPath}`);
				if (style.clip !== "auto" && style.clip !== "") masked.push(`clip ${style.clip}`);
				const mask = style.maskImage || style.getPropertyValue("-webkit-mask-image");
				if (mask && mask !== "none") masked.push(`mask ${mask}`);
				if (style.filter !== "none") masked.push(`filter ${style.filter}`);
				if (style.getPropertyValue("content-visibility") === "hidden") masked.push("content-visibility hidden");
			}
			const alpha = (color: string) => {
				if (color === "transparent") return 0;
				const rgb = /^rgba?\(([^()]+)\)$/u.exec(color.trim());
				if (rgb) {
					const parts = (rgb[1] ?? "").split(/[\s,/]+/u).filter(Boolean);
					return parts.length > 3 ? Number.parseFloat(parts[3] ?? "1") : 1;
				}
				const modern = /^(?:oklch|oklab|lab|lch|hsl|hsla|hwb|color)\(([^()]+)\)$/u.exec(color.trim());
				if (!modern) return Number.NaN;
				const slash = (modern[1] ?? "").split("/");
				if (slash.length === 1) return 1;
				const value = (slash[1] ?? "").trim();
				const parsed = Number.parseFloat(value);
				return value.endsWith("%") ? parsed / 100 : parsed;
			};
			const ownerStyle = getComputedStyle(owner);
			const fill = ownerStyle.getPropertyValue("-webkit-text-fill-color") || ownerStyle.color;
			const paint = Math.min(alpha(ownerStyle.color), alpha(fill));
			for (let index = 0; index < text.length; index += 1) {
				if (/[\s\p{Cf}]/u.test(text[index] ?? "")) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				const label = `${text[index]} (#${index} of "${text.trim()}")`;
				if (/\p{Nd}/u.test(text[index] ?? "")) checkedDigits += 1;
				if (box.width < 0.5 || box.height < 0.5) {
					failures.push(`${label} has no box`);
					continue;
				}
				if (hidden) failures.push(`${label} is hidden`);
				if (opacity < 0.5) failures.push(`${label} is painted at opacity ${opacity}`);
				if (Number.isNaN(paint))
					failures.push(`${label} has a colour this check cannot read (${ownerStyle.color} / ${fill})`);
				else if (paint < 0.5) failures.push(`${label} is painted in a colour with alpha ${paint}`);
				for (const reason of masked) failures.push(`${label} is masked by ${reason}`);
				if (
					box.left < -0.5 ||
					box.right > window.innerWidth + 0.5 ||
					box.top < -0.5 ||
					box.bottom > window.innerHeight + 0.5
				)
					failures.push(`${label} outside the viewport`);
				for (let ancestor: HTMLElement | null = owner; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
					const style = getComputedStyle(ancestor);
					const outer = ancestor.getBoundingClientRect();
					const left = outer.left + ancestor.clientLeft;
					const top = outer.top + ancestor.clientTop;
					const clipsX = style.overflowX !== "visible";
					const clipsY = style.overflowY !== "visible";
					if (
						(clipsX && (box.left < left - 0.5 || box.right > left + ancestor.clientWidth + 0.5)) ||
						(clipsY && (box.top < top - 0.5 || box.bottom > top + ancestor.clientHeight + 0.5))
					) {
						failures.push(`${label} clipped by ${ancestor.tagName.toLowerCase()}.${ancestor.className}`);
						break;
					}
				}
				const atCentre = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
				if (!atCentre || !(atCentre === owner || owner.contains(atCentre) || atCentre.contains(owner)))
					failures.push(`${label} covered by ${atCentre?.tagName.toLowerCase() ?? "nothing"}`);
			}
		}
		if (requireDigit && checkedDigits === 0) failures.push("no digit of the amount was checked");
		return failures;
	}, amount);
}

async function rowFitsIn(row: Locator, containerSelector: string): Promise<boolean> {
	return row.evaluate((node, selector) => {
		const container = node.closest(selector);
		if (!container) throw new Error(`Missing ${selector}`);
		const rect = node.getBoundingClientRect();
		const bounds = container.getBoundingClientRect();
		return rect.left >= bounds.left - 0.5 && rect.right <= bounds.right + 0.5;
	}, containerSelector);
}

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw error;
	});
	await page.route("**/*", (route) =>
		new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
	);
});

const PHONE_CASES = [
	{ locale: "en", market: "" },
	{ locale: "tr", market: "&market=builder-usdh" },
	{ locale: "ar", market: "" },
] as const;

for (const width of [320, 375, 390]) {
	for (const { locale, market } of PHONE_CASES) {
		const themes: Theme[] = width === 320 ? ["light", "dark"] : ["light"];
		for (const theme of themes) {
			test(`keeps every character of a long phone balance at ${width}px in ${locale} (${theme})`, async ({
				page,
			}) => {
				await page.setViewportSize({ width, height: 800 });
				await openFixture(page, `?locale=${locale}&balance=${LONG_BALANCE}${market}`, theme);
				const row = page.locator('[data-slot="mobile-trade-available"]');
				await expect(row).toContainText(LONG_BALANCE_TEXT);
				expect(await clippedCharacters(row)).toEqual([]);
				expect(await rowFitsIn(row, "[data-fixture-form]")).toBe(true);
				await row.screenshot({ animations: "disabled", path: test.info().outputPath(`balance-${width}-${locale}.png`) });
			});
		}
	}
}

for (const width of [1001, 1100, 1440]) {
	for (const locale of ["en", "tr", "ar"] as const) {
		test(`keeps every character of a long balance and the position in the desktop panel at ${width}px in ${locale}`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 900 });
			await openFixture(page, `?quiet-audit&locale=${locale}&balance=${LONG_BALANCE}&position=${LONG_POSITION}`);
			const row = page.locator('[data-panel="tradingInterface"] [data-slot="trade-available-row"]');
			await expect(row).toContainText(LONG_BALANCE_TEXT);
			await expect(row).toContainText("12,345.678");
			expect(await clippedCharacters(row)).toEqual([]);
			expect(await rowFitsIn(row, '[data-slot="trade-panel-fields"]')).toBe(true);
		});
	}
}

for (const locale of ["en", "tr", "ar"] as const) {
	for (const theme of ["light", "dark"] as const) {
		test(`keeps every character of a long balance beside a position in a 242px desktop column in ${locale} (${theme})`, async ({
			page,
		}) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			await openFixture(
				page,
				`?locale=${locale}&balance=${LONG_BALANCE}&position=${LONG_POSITION}&desktop-width=266`,
				theme,
			);
			const row = page.locator('[data-fixture-desktop] [data-slot="trade-available-row"]');
			await expect(row).toContainText(LONG_BALANCE_TEXT);
			await expect(row).toContainText("12,345.678");
			expect(await clippedCharacters(row)).toEqual([]);
			expect(await rowFitsIn(row, "[data-fixture-desktop]")).toBe(true);
			await row.screenshot({
				animations: "disabled",
				path: test.info().outputPath(`balance-desktop-242-${locale}-${theme}.png`),
			});
		});
	}
}

function mulberry32(seed: number) {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Property over the input space: integer length 1–15, two or six decimals, a USDC or USDH market, four interface
 * languages and a column or phone width drawn from the layouts the terminal reaches. Fixed seed, so a failure is
 * reproducible from its case.
 */
test("never clips a character of the available balance across generated balances, languages and widths", async ({
	page,
}) => {
	test.setTimeout(240_000);
	const random = mulberry32(20261207);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
	const failures: string[] = [];
	for (let index = 0; index < 16; index += 1) {
		const integer = String(1 + Math.floor(random() * 9)) + "9".repeat(Math.floor(random() * 15));
		const balance = `${integer}.${random() < 0.5 ? "12" : "123456"}`;
		const locale = pick(["en", "tr", "ar", "ru"] as const);
		const market = random() < 0.5 ? "&market=builder-usdh" : "";
		const phone = random() < 0.5;
		const width = phone ? 320 + Math.floor(random() * 111) : 200 + Math.floor(random() * 161);
		const query = phone
			? `?locale=${locale}&balance=${balance}${market}`
			: `?locale=${locale}&balance=${balance}${market}&position=${LONG_POSITION}&desktop-width=${width + 24}`;
		await page.setViewportSize({ width: phone ? width : 1440, height: 800 });
		await openFixture(page, query);
		const row = page.locator(
			phone ? '[data-slot="mobile-trade-available"]' : '[data-fixture-desktop] [data-slot="trade-available-row"]',
		);
		await expect(row).toBeVisible();
		const where = `${phone ? "phone" : "desktop column"} ${width}px ${locale} ${balance}${market}`;
		for (const failure of await clippedCharacters(row)) failures.push(`${where}: ${failure}`);
		if (!(await rowFitsIn(row, phone ? "[data-fixture-form]" : "[data-fixture-desktop]")))
			failures.push(`${where}: row overflows its column`);
	}
	expect(failures).toEqual([]);
});

async function chooseDesktopOrder(page: Page, label: "Market" | "Limit") {
	await page.locator('[data-slot="trade-panel-header"]').getByRole("button", { name: label, exact: true }).click();
}

function desktopCta(page: Page): Locator {
	return page.locator('[data-panel="tradingInterface"] [data-slot="trade-panel-footer"] button').first();
}

async function topOf(locator: Locator): Promise<number> {
	return locator.evaluate((node) => node.getBoundingClientRect().top);
}

for (const width of [1001, 1100, 1440]) {
	for (const theme of ["light", "dark"] as const) {
		test(`keeps the desktop order button in place when feedback rows appear at ${width}px (${theme})`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 900 });
			await openFixture(page, "?quiet-audit", theme);
			await expect(page.locator('[data-slot="trade-panel-header"]')).toBeVisible();
			for (const order of ["Market", "Limit"] as const) {
				await chooseDesktopOrder(page, order);
				await setFunding(page, false, false);
				const cta = desktopCta(page);
				await expect(cta).toHaveText("Deposit");
				await expect(cta).toBeEnabled();
				const before = await topOf(cta);
				await setFunding(page, false, true);
				await expect(cta).toBeDisabled();
				const reason = page.getByText("Deposits are unavailable in this fixture.", { exact: true });
				await expect(reason).toBeVisible();
				expect(await topOf(cta), `${order} order button after the disabled reason`).toBe(before);
				const gap = await reason.evaluate((node, ctaTop) => ctaTop - node.getBoundingClientRect().bottom, before);
				expect(gap, `${order} reason renders directly above the order button, one footer gap away`).toBeCloseTo(12, 0);
				await setFunding(page, true, false);
				await expect(reason).toHaveCount(0);
				expect(await topOf(cta), `${order} order button after the reason clears`).toBe(before);
			}
			const price = page.getByRole("textbox", { name: "Price", exact: true });
			await price.fill("100");
			await page.getByRole("textbox", { name: "Size", exact: true }).fill("1");
			const cta = desktopCta(page);
			const before = await topOf(cta);
			await price.fill("100.123456");
			const error = page.locator('[data-slot="trade-panel-footer"] .text-error').first();
			await expect(error).toContainText("tick size");
			expect(await topOf(cta), "order button after a validation error").toBe(before);
			const errorBottom = await error.evaluate((node) => node.getBoundingClientRect().bottom);
			expect(before - errorBottom, "the error renders directly above the order button").toBeCloseTo(12, 0);
		});
	}
}

for (const width of [320, 375, 390]) {
	test(`keeps the phone order button in place when the disabled reason appears at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 800 });
		await openFixture(page, "");
		const cta = page.locator('[data-slot="mobile-order-cta"] button').first();
		await setFunding(page, false, false);
		await expect(cta).toBeEnabled();
		const before = await topOf(cta);
		await setFunding(page, false, true);
		await expect(page.getByText("Deposits are unavailable in this fixture.", { exact: true })).toBeVisible();
		expect(await topOf(cta)).toBe(before);
	});
}

const SWAP_CASES = [
	{ label: "300px column, short balance, en", width: 300, locale: "en", balance: "1000" },
	{ label: "224px column, long balance, tr", width: 224, locale: "tr", balance: LONG_BALANCE },
	{ label: "224px column, long balance, en", width: 224, locale: "en", balance: LONG_BALANCE },
] as const;

for (const swapCase of SWAP_CASES) {
	for (const theme of ["light", "dark"] as const) {
		test(`keeps the desktop available row height when the Swap entry appears (${swapCase.label}, ${theme})`, async ({
			page,
		}) => {
			await page.setViewportSize({ width: 1440, height: 900 });
			const readings: { height: number; nextTop: number | null }[] = [];
			const base = `?market=builder-usdh&locale=${swapCase.locale}&balance=${swapCase.balance}&desktop-width=${swapCase.width + 24}`;
			for (const query of [base, `${base}&swap=USDH`]) {
				await openFixture(page, query, theme);
				const row = page.locator('[data-fixture-desktop] [data-slot="trade-available-row"]');
				await expect(row).toBeVisible();
				await page.evaluate(async () => {
					const faces = ["400", "500", "600", "700"].map((weight) => `${weight} 13px "IBM Plex Sans Variable"`);
					await Promise.all(faces.map((face) => document.fonts.load(face, "0123456789 USDH")));
					await document.fonts.ready;
					if (!faces.every((face) => document.fonts.check(face, "0123456789 USDH"))) throw new Error("fonts not ready");
				});
				readings.push(
					await row.evaluate((node) => ({
						height: node.getBoundingClientRect().height,
						nextTop:
							(node.parentElement?.nextElementSibling ?? node.nextElementSibling)?.getBoundingClientRect().top ?? null,
					})),
				);
			}
			expect(readings[1]).toEqual(readings[0]);
			const swap = page.locator('[data-fixture-desktop] [data-slot="trade-available-row"] button[aria-label$=" USDH"]');
			await expect(swap).toBeVisible();
			const hits = await swap.evaluate((node) => {
				const rect = node.getBoundingClientRect();
				const centerY = rect.top + rect.height / 2;
				const inside = [rect.left + 1, rect.left + rect.width / 2, rect.right - 1].flatMap((x) =>
					[centerY - 11, centerY, centerY + 11].map((y) => document.elementFromPoint(x, y)?.closest("button") === node),
				);
				const outside = [rect.left - 3, rect.right + 3].map(
					(x) => document.elementFromPoint(x, centerY)?.closest("button") === node,
				);
				return { inside, outside };
			});
			expect(hits.inside, "Swap answers across its width and a 24px tall band").toEqual(Array(9).fill(true));
			expect(hits.outside, "Swap does not reach beyond its own width").toEqual([false, false]);
		});
	}
}

for (const width of [320, 375, 390]) {
	for (const locale of ["en", "es", "tr", "ar"] as const) {
		test(`keeps both TWAP duration inputs usable at ${width}px in ${locale}`, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 });
			await openFixture(page, `?locale=${locale}`);
			const labels = await page.evaluate(() =>
				(
					window as unknown as { __orderEntryFixture: { labels(): { orderType: string; orders: string[] } } }
				).__orderEntryFixture.labels(),
			);
			await page.getByRole("button", { name: labels.orderType, exact: true }).click();
			await page.getByRole("menuitem", { name: labels.orders[6], exact: true }).click();
			const fields = page.locator('[data-fixture-form] [data-slot="trade-twap-fields"]');
			await expect(fields).toBeVisible();
			const geometry = await fields.evaluate((node) => {
				const inputs = [...node.querySelectorAll<HTMLInputElement>("input")].slice(0, 2);
				return inputs.map((input) => {
					const rect = input.getBoundingClientRect();
					return { width: rect.width, top: rect.top };
				});
			});
			expect(geometry).toHaveLength(2);
			for (const input of geometry) expect(input.width).toBeGreaterThanOrEqual(32);
			if (locale === "en") expect(geometry[0]?.top).toBe(geometry[1]?.top);
			const durationRow = fields.locator(":scope > div").first();
			expect(await clippedCharacters(durationRow, { amount: false })).toEqual([]);
		});
	}
}

test("keeps the TP/SL return unit and typed return across the 1000/1001px breakpoint", async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 1000 });
	await openFixture(page, "");
	await page.getByRole("button", { name: "Order type", exact: true }).click();
	await page.getByRole("menuitem", { name: "Limit", exact: true }).click();
	await page.getByRole("textbox", { name: "Size", exact: true }).fill("1");
	await page.getByRole("checkbox", { name: "Take Profit / Stop Loss", exact: true }).check();
	const unit = page.getByRole("combobox", { name: "Take profit return unit", exact: true });
	await unit.click();
	await expect(unit).toHaveAttribute("aria-expanded", "true");
	const listbox = page.locator(`[id="${await unit.getAttribute("aria-controls")}"]`);
	await listbox.getByRole("option", { name: "$", exact: true }).click();
	await expect(unit).toHaveText("$");
	const tpReturn = page.getByRole("textbox", { name: "Take profit return", exact: true });
	const tpPrice = page.getByRole("textbox", { name: "Take Profit", exact: true });
	await tpReturn.fill("10");
	const price = await tpPrice.inputValue();
	expect(price).not.toBe("");
	const readings: string[][] = [];
	let previous = 1000;
	for (const width of [1001, 1000, 1001, 1440, 375]) {
		const crosses = previous <= 1000 !== width <= 1000;
		const oldUnit = await unit.elementHandle();
		await page.setViewportSize({ width, height: 1000 });
		previous = width;
		if (crosses) {
			await expect
				.poll(() => oldUnit?.evaluate((node) => node.isConnected), `the old tree's unit control left at ${width}px`)
				.toBe(false);
			await expect(unit, `the target tree's unit control is mounted at ${width}px`).toBeVisible();
			expect(await unit.evaluate((node, old) => node === old, oldUnit), "a new control, not the old one").toBe(false);
		}
		await expect(unit).toHaveText("$");
		await expect(tpReturn).toHaveValue("10");
		await expect(tpPrice).toHaveValue(price);
		readings.push([String(width), (await unit.textContent()) ?? "", await tpReturn.inputValue(), await tpPrice.inputValue()]);
	}
	await test.info().attach("TP/SL draft across the breakpoint", {
		body: JSON.stringify(readings),
		contentType: "application/json",
	});
});

async function setAvailableBalance(page: Page, balance: number) {
	await page.evaluate((next) => {
		const api = (window as Window & { __orderEntryFixture?: { setAvailableBalance(balance: number): void } })
			.__orderEntryFixture;
		if (!api) throw new Error("Missing order-entry fixture API");
		api.setAvailableBalance(next);
	}, balance);
}

/**
 * Slider gesture contract (AGENTS.md, docs/slider-interactions.md): a balance update that would wrap the available
 * row must not move the slider under the pointer. The row is held at its height from the start of the gesture to
 * its end; afterwards it takes its natural height again. Protocol mouse input, Chromium only.
 */
const DRAG_CASES = [
	{
		label: "phone 320px tr USDH",
		width: 320,
		query: "?locale=tr&market=builder-usdh",
		scope: "[data-fixture-form]",
		hold: '[data-slot="mobile-trade-available"]',
		to: 12345678.12,
	},
	{
		label: "phone 375px en",
		width: 375,
		query: "?locale=en",
		scope: "[data-fixture-form]",
		hold: '[data-slot="mobile-trade-available"]',
		to: 123456789012345.12,
	},
	{
		label: "desktop 211px column ru",
		width: 1440,
		query: "?locale=ru&position=1.234&desktop-width=235",
		scope: "[data-fixture-desktop]",
		hold: '[data-slot="trade-available-row-hold"]',
		to: 123456789012345.12,
	},
] as const;

for (const dragCase of DRAG_CASES) {
	test(`holds the slider in place while the balance changes during a drag (${dragCase.label})`, async ({ page }) => {
		await page.setViewportSize({ width: dragCase.width, height: 800 });
		await openFixture(page, dragCase.query);
		const scope = page.locator(dragCase.scope);
		const slider = scope.locator('input[type="range"]').first();
		const size = scope.locator('input[inputmode="decimal"]').first();
		const row = scope.locator('[data-slot="mobile-trade-available"], [data-slot="trade-available-row"]').first();
		await expect(slider).toBeAttached();
		const hold = scope.locator(dragCase.hold).first();
		const geometry = async () => ({
			slider: await topOf(slider),
			size: await topOf(size),
			row: await row.evaluate((node) => node.getBoundingClientRect().height),
		});
		const holdState = () =>
			hold.evaluate((node) => ({
				height: (node as HTMLElement).style.height,
				overflow: (node as HTMLElement).style.overflow,
				box: node.getBoundingClientRect().height,
			}));
		const control = await slider.evaluate((node) => {
			const rect = (node.parentElement ?? node).getBoundingClientRect();
			return { x: rect.left + rect.width * 0.2, y: rect.top + rect.height / 2 };
		});
		const idle = await holdState();
		expect(idle, "no hold before the gesture").toMatchObject({ height: "", overflow: "" });
		const before = await geometry();
		await page.mouse.move(control.x, control.y);
		await page.mouse.down();
		const onPress = await holdState();
		expect(onPress.overflow, "the row is held as soon as the pointer goes down, before any move").toBe("hidden");
		expect(Number.parseFloat(onPress.height), "held at the height read before the press").toBeCloseTo(idle.box, 2);
		await page.mouse.move(control.x + 12, control.y, { steps: 3 });
		await expect(scope.locator("[data-dragging]")).toHaveCount(1);
		const held = await holdState();
		expect(held.overflow, "the row is held from the first frame of the gesture").toBe("hidden");
		expect(Number.parseFloat(held.height), "held at the height measured when the gesture started").toBeCloseTo(
			idle.box,
			2,
		);
		expect(held.box, "holding does not change the row's height").toBeCloseTo(idle.box, 2);
		const pressed = await geometry();
		expect({ slider: pressed.slider, size: pressed.size }, "pressing does not move the slider").toEqual({
			slider: before.slider,
			size: before.size,
		});
		await setAvailableBalance(page, dragCase.to);
		await expect(row).toContainText(/\d{3}[,.\s\u00a0\u202f]\d{3}/u);
		await page.mouse.move(control.x + 16, control.y, { steps: 2 });
		const during = await geometry();
		await expect(scope.locator("[data-dragging]")).toHaveCount(1);
		expect({ slider: during.slider, size: during.size }, "slider and size field stay put while held").toEqual({
			slider: before.slider,
			size: before.size,
		});
		await page.mouse.up();
		await expect(scope.locator("[data-dragging]")).toHaveCount(0);
		await expect
			.poll(async () => (await geometry()).row, "the row takes its natural height after release")
			.toBeGreaterThan(before.row);
		const released = await holdState();
		expect({ height: released.height, overflow: released.overflow }, "release clears the hold").toEqual({
			height: "",
			overflow: "",
		});
		expect(released.box, "the hold box grows with the wrapped row").toBeGreaterThan(idle.box + 5);
	});
}

/**
 * Every way a gesture ends without a release must also end the hold, on both surfaces. Each case injects a balance
 * that wraps the row while it is held, so a hold that is not released leaves a visibly shorter, clipped row. Reason
 * names are those of docs/slider-interactions.md, read from the old control's `data-gesture-end`; crossing the
 * breakpoint is reported as a window resize before the old tree unmounts (protocol viewport change).
 *
 * The same-tree paths are read once and never retried: after the call that triggered the cancel returns, the page
 * waits for the reason (already written in every measured run) and then two more animation frames, and reads. Measured
 * against the frame the reason was written in, that read lands on frame 3 to 5 (round-6 review). Observed: a release
 * delayed by 100 ms or 500 ms failed every cancel case; 50 ms failed all 16 in two of three readings and 15 in the
 * third; a three-frame delay failed most; a one-frame delay was not detected. A test that waited for the
 * release would hold the row for the user for as long as the product delays it. `disabled` cuts the
 * funds (the fixture then shows a zero balance); `disabled-max-zero` keeps the long balance and sets only the
 * maximum size to 0, so the released row's wrapped height can be read before the pointer goes up.
 */
const CANCEL_PATHS = [
	{ path: "pointercancel", reason: "cancel:pointer-cancel" },
	{ path: "window-blur", reason: "cancel:window-blur" },
	{ path: "escape", reason: "cancel:escape" },
	{ path: "window-resize", reason: "cancel:window-resize" },
	{ path: "document-hidden", reason: "cancel:document-hidden" },
	{ path: "disabled", reason: "cancel:disabled" },
	{ path: "disabled-max-zero", reason: "cancel:disabled" },
	{ path: "breakpoint", reason: "cancel:window-resize" },
] as const;

const CANCEL_SURFACES = [
	{
		surface: "phone 375px en",
		width: 375,
		resizeTo: 390,
		crossTo: 1001,
		query: "?locale=en",
		scope: "[data-fixture-form]",
		hold: '[data-slot="mobile-trade-available"]',
		row: '[data-slot="mobile-trade-available"]',
	},
	{
		surface: "desktop 211px column ru",
		width: 1440,
		resizeTo: 1400,
		crossTo: 1000,
		query: "?locale=ru&position=1.234&desktop-width=235",
		scope: "[data-fixture-desktop]",
		hold: '[data-slot="trade-available-row-hold"]',
		row: '[data-slot="trade-available-row"]',
	},
] as const;

const WRAPPING_BALANCE = 123456789012345.12;

async function setMaxTradeSize(page: Page, size: number) {
	await page.evaluate((next) => {
		const api = (window as Window & { __orderEntryFixture?: { setMaxTradeSize(size: number): void } })
			.__orderEntryFixture;
		if (!api) throw new Error("Missing order-entry fixture API");
		api.setMaxTradeSize(next);
	}, size);
}

/** One reading of the held box: the page waits until the old control reports how its gesture ended, then two frames. */
async function readTwoFramesAfterSeeingEnd(
	box: ElementHandle<HTMLElement | SVGElement>,
	control: ElementHandle<HTMLElement | SVGElement> | null,
) {
	return box.evaluate(async (node, old) => {
		const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
		for (let waited = 0; !old?.getAttribute("data-gesture-end") && waited < 120; waited += 1) await frame();
		await frame();
		await frame();
		return {
			reason: old?.getAttribute("data-gesture-end") ?? null,
			connected: node.isConnected,
			height: (node as HTMLElement).style.height,
			overflow: (node as HTMLElement).style.overflow,
			box: node.getBoundingClientRect().height,
		};
	}, control);
}

async function startHeldDrag(page: Page, surface: (typeof CANCEL_SURFACES)[number]) {
	await page.setViewportSize({ width: surface.width, height: 800 });
	await openFixture(page, surface.query);
	const scope = page.locator(surface.scope);
	const slider = scope.locator('input[type="range"]').first();
	const hold = scope.locator(surface.hold).first();
	const row = scope.locator(surface.row).first();
	await expect(slider).toBeAttached();
	const shortRow = await row.evaluate((node) => node.getBoundingClientRect().height);
	const control = await slider.evaluate((node) => {
		const rect = (node.parentElement ?? node).getBoundingClientRect();
		return { x: rect.left + rect.width * 0.2, y: rect.top + rect.height / 2 };
	});
	await page.mouse.move(control.x, control.y);
	await page.mouse.down();
	await page.mouse.move(control.x + 12, control.y, { steps: 3 });
	const dragging = scope.locator("[data-dragging]");
	await expect(dragging).toHaveCount(1);
	const oldControl = await dragging.elementHandle();
	await expect(hold).toHaveCSS("overflow", "hidden");
	const heldBox = await hold.elementHandle();
	if (!heldBox) throw new Error("Missing the held box");
	await setAvailableBalance(page, WRAPPING_BALANCE);
	await expect(row).toContainText(/\d{3}\D\d{3}\D\d{3}\D\d{3}/u);
	expect(await hold.evaluate((node) => (node as HTMLElement).style.height), "still held").not.toBe("");
	return { scope, slider, hold, row, shortRow, oldControl, heldBox };
}

for (const surface of CANCEL_SURFACES) {
	for (const { path, reason } of CANCEL_PATHS) {
		test(`releases the held balance row when the gesture ends by ${path} (${surface.surface})`, async ({ page }) => {
			const { scope, slider, hold, row, shortRow, oldControl, heldBox } = await startHeldDrag(page, surface);
			let sampleBox: number | undefined;
			if (path === "pointercancel")
				await page.evaluate(() =>
					document.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, bubbles: true, isPrimary: true })),
				);
			else if (path === "window-blur") await page.evaluate(() => window.dispatchEvent(new Event("blur")));
			else if (path === "escape") {
				await slider.focus();
				await page.keyboard.press("Escape");
			} else if (path === "window-resize") await page.setViewportSize({ width: surface.resizeTo, height: 800 });
			else if (path === "disabled") await setFunding(page, false, false);
			else if (path === "disabled-max-zero") await setMaxTradeSize(page, 0);
			else if (path === "document-hidden")
				await page.evaluate(() => {
					Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
					document.dispatchEvent(new Event("visibilitychange"));
				});
			else await page.setViewportSize({ width: surface.crossTo, height: 800 });
			if (path === "breakpoint") {
				await expect
					.poll(() => oldControl?.getAttribute("data-gesture-end"), `${path} ends the gesture as ${reason}`)
					.toBe(reason);
				expect(await oldControl?.evaluate((node) => node.isConnected), "the old tree is gone").toBe(false);
				await page.setViewportSize({ width: surface.width, height: 800 });
			} else {
				const sample = await readTwoFramesAfterSeeingEnd(heldBox, oldControl);
				sampleBox = sample.box;
				expect(sample.reason, `${path} ends the gesture as ${reason}`).toBe(reason);
				expect(
					{ connected: sample.connected, height: sample.height, overflow: sample.overflow },
					`${path} has released the same box at the single read before the pointer goes up`,
				).toEqual({ connected: true, height: "", overflow: "" });
				if (path !== "disabled")
					expect(sample.box, `${path} lets the same box take its wrapped height by that read`).toBeGreaterThan(
						shortRow + 5,
					);
				if (path === "disabled-max-zero")
					expect(await clippedCharacters(row), "every character of the disabled row is painted").toEqual([]);
			}
			await page.mouse.up();
			if (path === "disabled") await setFunding(page, true, false);
			if (path === "disabled-max-zero") {
				await setMaxTradeSize(page, 10);
				await expect(scope.locator('input[type="range"]').first()).toBeEnabled();
				const enabledBox = await heldBox.evaluate((node) => node.getBoundingClientRect().height);
				expect(
					Math.abs((sampleBox ?? 0) - enabledBox),
					`the disabled box (${sampleBox}px) has the enabled row's natural wrapped height (${enabledBox}px)`,
				).toBeLessThanOrEqual(0.5);
			}
			await expect(scope.locator("[data-dragging]")).toHaveCount(0);
			await expect(hold).toBeVisible();
			expect(
				await hold.evaluate((node) => ({
					height: (node as HTMLElement).style.height,
					overflow: (node as HTMLElement).style.overflow,
				})),
				`${path} clears the hold`,
			).toEqual({ height: "", overflow: "" });
			await expect
				.poll(
					() => row.evaluate((node) => node.getBoundingClientRect().height),
					"the row takes its natural, wrapped height",
				)
				.toBeGreaterThan(shortRow + 5);
		});
	}

	test(`releases the hold when the pointer goes up one frame after the cancel is seen (${surface.surface})`, async ({
		page,
	}) => {
		const { shortRow, oldControl, heldBox } = await startHeldDrag(page, surface);
		await page.evaluate(() => window.dispatchEvent(new Event("blur")));
		await heldBox.evaluate(async (_node, old) => {
			const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
			for (let waited = 0; !old?.getAttribute("data-gesture-end") && waited < 120; waited += 1) await frame();
			await frame();
		}, oldControl);
		await page.mouse.up();
		const sample = await readTwoFramesAfterSeeingEnd(heldBox, oldControl);
		expect(sample.reason).toBe("cancel:window-blur");
		expect(
			{ connected: sample.connected, height: sample.height, overflow: sample.overflow },
			"at the single read after that release (the page then waits two frames), the same box is no longer held",
		).toEqual({ connected: true, height: "", overflow: "" });
		expect(sample.box, "and it has its wrapped height").toBeGreaterThan(shortRow + 5);
	});
}

test("submits and confirms the TP/SL prices the fields show after a breakpoint remount", async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await openFixture(page, "?quiet-audit");
	const panel = page.locator('[data-panel="tradingInterface"]');
	await panel.locator('[data-slot="trade-panel-header"]').getByRole("button", { name: "Limit", exact: true }).click();
	await panel.getByRole("textbox", { name: "Price", exact: true }).fill("100");
	await panel.getByRole("textbox", { name: "Size", exact: true }).fill("1");
	await panel.getByRole("checkbox", { name: "Take Profit / Stop Loss", exact: true }).check();
	const unit = panel.getByRole("combobox", { name: "Take profit return unit", exact: true });
	await unit.click();
	await expect(unit).toHaveAttribute("aria-expanded", "true");
	await page
		.locator(`[id="${await unit.getAttribute("aria-controls")}"]`)
		.getByRole("option", { name: "$", exact: true })
		.click();
	await panel.getByRole("textbox", { name: "Take profit return", exact: true }).fill("10");
	await panel.getByRole("textbox", { name: "Stop loss return", exact: true }).fill("20");
	for (const width of [1000, 1440]) await page.setViewportSize({ width, height: 1000 });
	const tp = await panel.getByRole("textbox", { name: "Take Profit", exact: true }).inputValue();
	const sl = await panel.getByRole("textbox", { name: "Stop Loss", exact: true }).inputValue();
	expect([Number(tp), Number(sl)]).toEqual([110, 98]);
	await panel
		.locator('[data-slot="trade-panel-footer"]')
		.getByRole("button", { name: "Place Long Order", exact: true })
		.click();
	const dialog = page.getByRole("dialog", { name: "Confirm Order" });
	await expect(dialog).toBeVisible();
	const confirmed = await dialog.evaluate((node) => {
		const rowValue = (label: string) => {
			const labelNode = [...node.querySelectorAll("*")].find((element) => element.textContent?.trim() === label);
			return labelNode?.parentElement?.textContent?.replace(label, "").trim() ?? null;
		};
		return [rowValue("Take Profit"), rowValue("Stop Loss")];
	});
	expect(confirmed, "the confirmation shows the TP/SL prices the fields show").toEqual([
		expect.stringContaining(tp),
		expect.stringContaining(sl),
	]);
	await dialog.getByRole("button", { name: "Buy / Long", exact: true }).click();
	const captured = page.getByRole("status", { name: "Captured orders", exact: true });
	await expect.poll(async () => JSON.parse((await captured.textContent()) ?? "[]").length).toBe(1);
	const [order] = JSON.parse((await captured.textContent()) ?? "[]") as { tpPriceNum: number; slPriceNum: number }[];
	expect([order?.tpPriceNum, order?.slPriceNum]).toEqual([Number(tp), Number(sl)]);
});

test("submits and confirms the TP/SL prices the phone fields show after a breakpoint remount", async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 900 });
	await openFixture(page, "");
	const form = page.locator("[data-fixture-form]");
	await form.getByRole("button", { name: "Order type", exact: true }).click();
	await page.getByRole("menuitem", { name: "Limit", exact: true }).click();
	await form.getByRole("textbox", { name: "Price (USDC)", exact: true }).fill("100");
	await form.getByRole("textbox", { name: "Size", exact: true }).fill("1");
	await form.getByRole("checkbox", { name: "Take Profit / Stop Loss", exact: true }).check();
	const unit = form.getByRole("combobox", { name: "Take profit return unit", exact: true });
	await unit.click();
	await expect(unit).toHaveAttribute("aria-expanded", "true");
	await page
		.locator(`[id="${await unit.getAttribute("aria-controls")}"]`)
		.getByRole("option", { name: "$", exact: true })
		.click();
	await form.getByRole("textbox", { name: "Take profit return", exact: true }).fill("10");
	await form.getByRole("textbox", { name: "Stop loss return", exact: true }).fill("20");
	for (const width of [1001, 375]) await page.setViewportSize({ width, height: 900 });
	const phone = page.locator("[data-fixture-form]");
	const tp = await phone.getByRole("textbox", { name: "Take Profit", exact: true }).inputValue();
	const sl = await phone.getByRole("textbox", { name: "Stop Loss", exact: true }).inputValue();
	expect([Number(tp), Number(sl)]).toEqual([110, 98]);
	await phone.locator('[data-slot="mobile-order-cta"] button').first().click();
	const dialog = page.getByRole("dialog", { name: "Confirm Order" });
	await expect(dialog).toBeVisible();
	const confirmed = await dialog.evaluate((node) => {
		const rowValue = (label: string) => {
			const labelNode = [...node.querySelectorAll("*")].find((element) => element.textContent?.trim() === label);
			return labelNode?.parentElement?.textContent?.replace(label, "").trim() ?? null;
		};
		return [rowValue("Take Profit"), rowValue("Stop Loss")];
	});
	expect(confirmed, "the phone confirmation shows the TP/SL prices the fields show").toEqual([
		expect.stringContaining(tp),
		expect.stringContaining(sl),
	]);
	await dialog.getByRole("button", { name: "Buy / Long", exact: true }).click();
	const captured = page.getByRole("status", { name: "Captured orders", exact: true });
	await expect.poll(async () => JSON.parse((await captured.textContent()) ?? "[]").length).toBe(1);
	const [order] = JSON.parse((await captured.textContent()) ?? "[]") as { tpPriceNum: number; slPriceNum: number }[];
	expect([order?.tpPriceNum, order?.slPriceNum], "the phone submission sends the prices it showed").toEqual([
		Number(tp),
		Number(sl),
	]);
});

/**
 * Summary units (docs/order-entry-surface-parity.md, 摘要的价格单位与费用行对照, 2026-12-08): a market quoted in another
 * token (the fixture's `builder-usdh` market) writes the summary's prices as bare numbers and its amounts in USDH on
 * both surfaces, and a USDC market keeps the dollar format it had. What each case asserts:
 * - exact text: the Scale start and end prices (both surfaces); in the Arabic cases with 95.5-105.25, the row count and
 *   every label and value of the phone Scale summary, fee row included; in the narrow matrix, the Scale order value;
 * - shape only (`USDH_AMOUNT` / `DOLLAR_AMOUNT`): the order value and margin of the English cases;
 * - token only: no `$` in any row except the fee row, which still writes its amount in dollars (English cases and the
 *   Arabic case with 95-105);
 * - painted: `clippedCharacters` (every character inside its clipping ancestors and the viewport, unmasked, not
 *   transparent and topmost at its centre) on the listed rows. The desktop Scale case checks the start, end and order
 *   value rows only; the narrow matrix checks every value and every unregistered row (see its own comment).
 * Input path: Playwright protocol input and rendered readings in Chromium only.
 */
const SUMMARY_PHONE_WIDTHS = [320, 375, 390] as const;
const SUMMARY_DESKTOP_WIDTHS = [1001, 1100, 1440] as const;
const USDH_AMOUNT = /^[\d,.]+ USDH$/u;
const DOLLAR_AMOUNT = /^\$[\d,.]+$/u;

function summaryRow(scope: Locator, label: string): Locator {
	return scope.getByText(label, { exact: true }).locator("xpath=..");
}

async function summaryValue(scope: Locator, label: string): Promise<string> {
	return (await summaryRow(scope, label).locator("xpath=./*[last()]").innerText()).trim();
}

/** The price and amount rows of a summary: every row except the fee row, the only one that writes a rate. */
async function priceAndAmountRows(scope: Locator): Promise<string[]> {
	const rows = await scope.evaluate((node) =>
		[...node.querySelectorAll("span.truncate")].map((label) => label.parentElement?.textContent ?? ""),
	);
	const kept = rows.filter((text) => !text.includes("%"));
	expect(kept.length, "the summary has price and amount rows to read").toBeGreaterThan(1);
	return kept;
}

async function fillScale(scope: Locator) {
	await scope.getByRole("textbox", { name: "Size", exact: true }).fill("1");
	await scope.getByRole("textbox", { name: "Start Price", exact: true }).fill("95");
	await scope.getByRole("textbox", { name: "End Price", exact: true }).fill("105");
}

for (const theme of ["light", "dark"] as const) {
	for (const width of SUMMARY_PHONE_WIDTHS) {
		test(`writes the phone scale summary in the market's quote token at ${width}px (${theme})`, async ({ page }) => {
			await page.setViewportSize({ width, height: 844 });
			for (const [query, start, end, amount] of [
				["?market=builder-usdh", "95.000", "105.00", USDH_AMOUNT],
				["", "$95.000", "$105.00", DOLLAR_AMOUNT],
			] as const) {
				await openFixture(page, query, theme);
				const form = page.locator("[data-fixture-form]");
				await form.getByRole("button", { name: "Order type", exact: true }).click();
				await page.getByRole("menuitem", { name: "Scale", exact: true }).click();
				await fillScale(form);
				const summary = form.locator('[data-slot="mobile-order-summary"]');
				await expect(summary.getByText("Start Price", { exact: true })).toBeVisible();
				await expect.poll(() => summaryValue(summary, "Order Value")).toMatch(amount);
				expect(await summaryValue(summary, "Start Price")).toBe(start);
				expect(await summaryValue(summary, "End Price")).toBe(end);
				expect(await summaryValue(summary, "Margin Req.")).toMatch(amount);
				if (query) for (const row of await priceAndAmountRows(summary)) expect(row).not.toContain("$");
				for (const label of ["Start Price", "End Price", "Order Value", "Margin Req."])
					expect(await clippedCharacters(summaryRow(summary, label)), `${label} ${query || "USDC"}`).toEqual([]);
			}
		});
	}

	for (const width of SUMMARY_DESKTOP_WIDTHS) {
		test(`writes the desktop limit and scale summaries in the market's quote token at ${width}px (${theme})`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 1000 });
			for (const [query, usdh] of [
				["?quiet-audit&market=builder-usdh", true],
				["?quiet-audit", false],
			] as const) {
				await openFixture(page, query, theme);
				const panel = page.locator('[data-panel="tradingInterface"]');
				const header = panel.locator('[data-slot="trade-panel-header"]');
				await expect(header).toBeVisible();
				await header.getByRole("button", { name: "Limit", exact: true }).click();
				await panel.getByRole("textbox", { name: "Size", exact: true }).fill("1");
				const limitSummary = panel.getByText("Order Value", { exact: true }).locator("xpath=../..");
				const amount = usdh ? USDH_AMOUNT : DOLLAR_AMOUNT;
				await expect.poll(() => summaryValue(limitSummary, "Order Value")).toMatch(amount);
				expect(await summaryValue(limitSummary, "Margin Req.")).toMatch(amount);
				if (usdh) for (const row of await priceAndAmountRows(limitSummary)) expect(row).not.toContain("$");
				for (const label of ["Order Value", "Margin Req."])
					expect(await clippedCharacters(summaryRow(limitSummary, label)), `${label} ${query}`).toEqual([]);

				await header.getByRole("button", { name: /^Advanced order types(?:: .+)?$/u }).click();
				await page.getByRole("menuitem", { name: "Scale", exact: true }).click();
				await fillScale(panel);
				const scaleSummary = panel.getByText("Order Value", { exact: true }).locator("xpath=../..");
				await expect.poll(() => summaryValue(scaleSummary, "Start Price")).toBe(usdh ? "95.000" : "$95.000");
				expect(await summaryValue(scaleSummary, "End Price")).toBe(usdh ? "105.00" : "$105.00");
				expect(await summaryValue(scaleSummary, "Order Value")).toMatch(amount);
				if (usdh) for (const row of await priceAndAmountRows(scaleSummary)) expect(row).not.toContain("$");
				for (const label of ["Start Price", "End Price", "Order Value"])
					expect(await clippedCharacters(summaryRow(scaleSummary, label)), `${label} ${query}`).toEqual([]);
			}
		});
	}
}

test("writes the phone scale summary in USDH in Arabic at 375px", async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 844 });
	await openFixture(page, "?market=builder-usdh&locale=ar");
	await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
	const form = page.locator("[data-fixture-form]");
	await form.locator('[data-slot="mobile-order-type-trigger"], button[aria-haspopup="menu"]').first().click();
	await page.getByRole("menuitem").last().click();
	const scale = form.locator('[data-slot="trade-scale-fields"]');
	await expect(scale).toBeVisible();
	await form.getByRole("textbox").first().fill("1");
	await scale.getByRole("textbox").nth(0).fill("95");
	await scale.getByRole("textbox").nth(1).fill("105");
	const summary = form.locator('[data-slot="mobile-order-summary"]');
	await expect.poll(() => summary.innerText()).toContain("USDH");
	for (const row of await priceAndAmountRows(summary)) expect(row).not.toContain("$");
	expect(await clippedCharacters(summary)).toEqual([]);
});

/**
 * The rows of a phone Scale or TWAP summary, found by structure (the summary's single child holds one element per
 * row, each with a label and a value element), not by a class, so a row whose label loses its class is still read.
 */
async function readStructuredRows(summary: Locator) {
	return summary.evaluate((root) => {
		const container = root.children.length === 1 ? root.firstElementChild : null;
		const rows = container ? [...container.children] : [];
		return {
			shape: rows.map((row) => row.children.length),
			rows: rows.map((row) => {
				const label = row.firstElementChild as HTMLElement | null;
				const value = row.lastElementChild as HTMLElement | null;
				const labelBox = label?.getBoundingClientRect();
				const valueBox = value?.getBoundingClientRect();
				return {
					label: label?.textContent ?? "",
					value: value?.textContent ?? "",
					labelClient: label?.clientWidth ?? 0,
					labelScroll: label?.scrollWidth ?? 0,
					height: Math.round(row.getBoundingClientRect().height * 10) / 10,
					sameLine: !!labelBox && !!valueBox && Math.abs(labelBox.top - valueBox.top) < 1,
				};
			}),
		};
	});
}

function structuredRow(summary: Locator, index: number): Locator {
	return summary.locator(":scope > div > div").nth(index);
}

/**
 * Arabic (right to left) crossed with the three number-format settings. Exact DOM text of the whole row set: the
 * number of rows, every label and every value, the estimated-fee row included. The painted order of space-grouped
 * numbers in a right-to-left line is a baseline bidi issue (docs/work-memory/sessions/
 * 2026-12-08-ui-audit-b7-order-summary.md) and is deliberately not asserted; `clippedCharacters` checks that no
 * character is clipped. Size 1 over 95.5-105.25 averages 100.375 (rounded 100.38); the margin is a tenth of it at the
 * fixture's 10x, and the fee 0.045% of the value.
 */
const ARABIC_SCALE_LABELS = ["سعر البداية", "سعر النهاية", "قيمة الطلب", "الهامش المطلوب", "الرسوم المقدرة"] as const;
const ARABIC_SCALE_VALUES = {
	"en-US": ["95.500", "105.25", "100.38 USDH", "10.04 USDH", "0.0450% ($0.05)"],
	"de-DE": ["95,500", "105,25", "100,38 USDH", "10,04 USDH", "0,0450% ($0,05)"],
	"fr-FR": ["95,500", "105,25", "100,38 USDH", "10,04 USDH", "0,0450% ($0,05)"],
} as const;

async function setNumberFormat(page: Page, format: string) {
	await page.addInitScript((value) => {
		localStorage.setItem("global-settings-v2", JSON.stringify({ version: 4, state: { numberFormatLocale: value } }));
	}, format);
}

for (const [format, values] of Object.entries(ARABIC_SCALE_VALUES)) {
	test(`writes the exact phone scale summary in USDH in Arabic with ${format} at 375px`, async ({ page }) => {
		await page.setViewportSize({ width: 375, height: 844 });
		await setNumberFormat(page, format);
		await openFixture(page, "?market=builder-usdh&locale=ar");
		await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
		const form = page.locator("[data-fixture-form]");
		await form.locator('button[aria-haspopup="menu"]').first().click();
		await page.getByRole("menuitem").last().click();
		const scale = form.locator('[data-slot="trade-scale-fields"]');
		await expect(scale).toBeVisible();
		await form.getByRole("textbox").first().fill("1");
		await scale.getByRole("textbox").nth(0).fill("95.5");
		await scale.getByRole("textbox").nth(1).fill("105.25");
		const summary = form.locator('[data-slot="mobile-order-summary"]');
		await expect.poll(() => summary.innerText()).toContain("USDH");
		const read = await readStructuredRows(summary);
		expect(read.shape).toEqual([2, 2, 2, 2, 2]);
		expect(read.rows.map((row) => [row.label, row.value])).toEqual(
			ARABIC_SCALE_LABELS.map((label, index) => [label, values[index]]),
		);
		expect(await clippedCharacters(summary)).toEqual([]);
	});
}

/**
 * A1 of the 2026-12-08 review: a long USDH amount squeezes its label into an ellipsis on narrow phones. For the
 * Scale and TWAP phone summaries of the USDH market (size 9, 130,000 to 160,000, mark 145,000), English, Arabic and
 * Russian, the three number-format settings, light (dark at 320px with fr-FR), each combination on a fresh page with
 * a single settings script:
 * - the rows are read by structure and counted (Scale 5, TWAP 3);
 * - the number format is checked on the rendered text (the Scale order value, the TWAP fee rate's decimal sign);
 * - every value is checked with `clippedCharacters`, registered rows included;
 * - an unregistered label must be whole (`scrollWidth <= clientWidth`, and `clippedCharacters` on the row);
 * - a registered cut (`PENDING_LABEL_CUTS`) must still be cut in that exact cell (width, language, order, label,
 *   format), and its label box (`clientWidth`) must not be narrower than the listed floor, so a fix in one format or a
 *   narrower label box fails;
 * - a borderline row (`BORDERLINE_LABELS`, less than 1.5px either side in this machine's readings) is asserted
 *   neither cut nor whole, only the same label-box floor;
 * - the label of a registered or borderline row goes through `labelPaintIssues`: characters inside the label's
 *   inline-end edge keep every `clippedCharacters` finding; past that edge, "clipped by" the label's own class and
 *   "covered by" are dropped only when the three conditions listed on that function all hold, and the other findings
 *   are kept. Those conditions are narrower than the cases in which a browser paints an ellipsis (see that function),
 *   so in the other cases nothing is dropped and the check is stricter. The floors bound the label box only; what is
 *   painted is the job of that check.
 * The readings behind both lists are from headless Chromium on macOS (system Arabic glyphs from Geeza Pro); Linux has
 * not been measured. The order button's top and the summary height are attached for the record.
 */
const NARROW_LOCALES = ["en", "ar", "ru"] as const;
const NUMBER_FORMATS = ["en-US", "de-DE", "fr-FR"] as const;
const SCALE_ORDER_VALUE = {
	"en-US": "1,305,000.00 USDH",
	"de-DE": "1.305.000,00 USDH",
	"fr-FR": "1\u00a0305\u00a0000,00 USDH",
} as const;
const DECIMAL_SIGN = { "en-US": ".", "de-DE": ",", "fr-FR": "," } as const;
/**
 * Known label cuts that wait for a decision, keyed `width locale order label`, each with the smallest label box width
 * (`clientWidth`) it may keep: this machine's reading minus 4px. Every key is expected cut in all three formats.
 * Readings (`clientWidth/scrollWidth`, en-US / de-DE / fr-FR):
 * - batch 2 already had (the USDC market shows the same cuts): ru Scale estimated fee 57/102 at 320, 90/102 at 375,
 *   99/102 at 390 (2.92px short); ru TWAP size per suborder 101/104 at 320 (2.78px short); ru Scale order value at 320;
 * - A1, introduced by batch 7's quote-token suffix: en Scale order value 55/64, 55/64, 56/64 at 320; ru Scale order
 *   value 55–56/103 at 320, 88–89/103 at 375, 97–98/103 at 390; ru Scale margin 65–66/70 at 320. The only fix measured
 *   that keeps label and amount whole moves the order button below the first screen at 375x667 in Russian, so it
 *   waits for the operator (docs/work-memory/sessions/2026-12-08-ui-audit-b7-order-summary.md, 第二轮).
 */
const PENDING_LABEL_CUTS: Record<string, number> = {
	"320 en scale Order Value": 51,
	"320 ru scale Стоимость ордера": 51,
	"320 ru scale Треб. маржа": 61,
	"320 ru scale Ориент. комиссия": 53,
	"320 ru twap Размер субордера": 97,
	"375 ru scale Стоимость ордера": 84,
	"375 ru scale Ориент. комиссия": 86,
	"390 ru scale Стоимость ордера": 93,
	"390 ru scale Ориент. комиссия": 95,
};
/** Labels within 1.5px of fitting on this machine (56/56 with 0.97px and 0.80px to spare), any format; label box floor. */
const BORDERLINE_LABELS: Record<string, number> = {
	"320 ar scale الرسوم المقدرة": 52,
	"320 ru twap Комиссии": 52,
};

/**
 * Readings only Linux gives (the same split as account-tables.pw.ts, LINUX_*): a product defect pending the operator's
 * decision on the fix, not an accepted state. Arabic labels are drawn in a system fallback font (macOS: Geeza Pro), and
 * Linux's fallback is wider, so at 320px the Arabic Scale order value and margin labels and the TWAP size-per-suborder
 * label are cut or have letters clipped. The list is the exact failure text, keyed by the platform font that draws the
 * first Arabic label of the summary (read through CDP), because two Linux environments read differently:
 * - "FreeSerif": mcr.microsoft.com/playwright:v1.59.1-noble (arm64; only the fonts `playwright install --with-deps
 *   chromium` adds), 2026-12-12: only the margin label, 1px short, in en-US and de-DE;
 * - any other font: PR #88's CI (ubuntu-24.04 runner, run 48952943398, the same 26 lines as the first run); which
 *   font the runner draws Arabic in was not read, so this key is every font but FreeSerif until a run names it.
 * On Linux every failure must be listed and every listed line must occur (so the list fails once the labels fit); on
 * macOS the check stays `failures` empty. Recommended fix: let these labels wrap at 320px.
 */
const ON_LINUX = process.platform === "linux";

const LINUX_AR_SUMMARY_PENDING: Partial<Record<number, { FreeSerif: readonly string[]; other: readonly string[] }>> = {
	320: {
		FreeSerif: [
			'320px ar en-US scale light: "الهامش المطلوب" is cut',
			'320px ar en-US scale light: ب (#13 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar de-DE scale light: "الهامش المطلوب" is cut',
			'320px ar de-DE scale light: ب (#13 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
		],
		other: [
			'320px ar en-US scale light: "قيمة الطلب" is cut',
			'320px ar en-US scale light: ب (#9 of "قيمة الطلب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar en-US scale light: "الهامش المطلوب" is cut',
			'320px ar en-US scale light: ل (#11 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar en-US scale light: و (#12 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar en-US scale light: ب (#13 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar en-US scale light: ب (#13 of "الهامش المطلوب") covered by span',
			'320px ar en-US twap light: "الحجم لكل أمر فرعي" is cut',
			'320px ar en-US twap light: ي (#17 of "الحجم لكل أمر فرعي") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar de-DE scale light: "قيمة الطلب" is cut',
			'320px ar de-DE scale light: ب (#9 of "قيمة الطلب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar de-DE scale light: "الهامش المطلوب" is cut',
			'320px ar de-DE scale light: ل (#11 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar de-DE scale light: و (#12 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar de-DE scale light: ب (#13 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar de-DE scale light: ب (#13 of "الهامش المطلوب") covered by span',
			'320px ar de-DE twap light: "الحجم لكل أمر فرعي" is cut',
			'320px ar de-DE twap light: ي (#17 of "الحجم لكل أمر فرعي") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar fr-FR scale dark: ب (#9 of "قيمة الطلب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar fr-FR scale dark: "الهامش المطلوب" is cut',
			'320px ar fr-FR scale dark: ل (#11 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar fr-FR scale dark: و (#12 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar fr-FR scale dark: ب (#13 of "الهامش المطلوب") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
			'320px ar fr-FR scale dark: ب (#13 of "الهامش المطلوب") covered by span',
			'320px ar fr-FR twap dark: "الحجم لكل أمر فرعي" is cut',
			'320px ar fr-FR twap dark: ي (#17 of "الحجم لكل أمر فرعي") clipped by span.min-w-0 truncate text-xs text-trading-panel-muted',
		],
	},
};

/** The platform fonts drawing an element's text, as Chromium reports them. */
async function platformFontsOf(page: Page, locator: ReturnType<Page["locator"]>) {
	const marker = `pending-font-${Math.random().toString(36).slice(2)}`;
	await locator.evaluate((element, value) => element.setAttribute("data-pending-font", value), marker);
	const cdp = await page.context().newCDPSession(page);
	try {
		const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
		const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: `[data-pending-font="${marker}"]` });
		await cdp.send("CSS.enable");
		const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
		return fonts.filter((font) => !font.isCustomFont).map((font) => font.familyName);
	} finally {
		await cdp.detach();
	}
}

async function openLongScaleOrTwap(page: Page, order: "scale" | "twap", locale: string, theme: Theme, market: string) {
	await openFixture(page, `?locale=${locale}&balance=1000000${market}`, theme);
	const form = page.locator("[data-fixture-form]");
	await form.locator('button[aria-haspopup="menu"]').first().click();
	const items = page.getByRole("menuitem");
	await expect(items.last()).toBeVisible();
	const count = await items.count();
	await items.nth(order === "scale" ? count - 1 : count - 2).click();
	await page.evaluate(() =>
		(window as Window & { __orderEntryFixture?: { setMarkPx(px: string): void } }).__orderEntryFixture?.setMarkPx(
			"145000",
		),
	);
	await form.getByRole("textbox").first().fill("9");
	if (order === "scale") {
		const scale = form.locator('[data-slot="trade-scale-fields"]');
		await scale.getByRole("textbox").nth(0).fill("130000");
		await scale.getByRole("textbox").nth(1).fill("160000");
	}
	return form;
}

/**
 * `clippedCharacters` for the label of a registered or borderline row. Characters that stay inside the label's own
 * inline-end content edge keep every finding `clippedCharacters` reports. For characters that reach past that edge,
 * this check drops two kinds of finding, "clipped by" a `span` with the label's own class name (on either axis) and
 * "covered by", only when three conditions all hold: the label's computed `overflow-x` is `hidden` or `clip`, its
 * `text-overflow` is `ellipsis`, and `scrollWidth > clientWidth`. The other findings of those characters (masks,
 * opacity, colour alpha, visibility and the rest) are kept. The conditions are a conservative filter, not the
 * conditions under which a browser paints an ellipsis; they are narrower. Measured cases that paint an ellipsis while
 * the filter is false (the 2026-12-08 round-5 review): a label 0.3px too wide reads 56/56 yet already ends in an
 * ellipsis, and `overflow: auto` / `scroll`, or `overflow-x: visible; overflow-y: hidden` (computed `auto` / `hidden`),
 * ellipsize as well. Nothing is dropped in those cases, so the check is stricter there; the product labels use none of
 * these styles. Where the filter holds, the excused characters were measured as not painted on clean code (round-4
 * review, CSS highlights against PNG differences: at 320px the excused `Order Value` characters #9-10 fall inside the
 * unpainted #7-10). With `text-overflow: clip` a glyph still partly inside the box paints its visible part (the
 * crossing #9 of `Order Value`, 18 coloured pixels), while a glyph wholly past the edge paints nothing (#10, 0 pixels);
 * the filter is false there, so neither is excused. Not guaranteed: "the label" is recognised by class name, so clipping
 * by an ancestor `span` with the same class would be taken for the label's own (in the real DOM the row is a `div`);
 * and `clippedCharacters` reports only the first clipping ancestor of each character.
 */
async function labelPaintIssues(label: Locator): Promise<string[]> {
	const { beyond, className } = await label.evaluate((node) => {
		const style = getComputedStyle(node);
		const truncatesWithEllipsis =
			(style.overflowX === "hidden" || style.overflowX === "clip") &&
			style.textOverflow === "ellipsis" &&
			node.scrollWidth > node.clientWidth;
		if (!truncatesWithEllipsis) return { beyond: [] as number[], className: (node as HTMLElement).className };
		const box = node.getBoundingClientRect();
		const rtl = style.direction === "rtl";
		const start = rtl ? box.right - node.clientLeft : box.left + node.clientLeft;
		const end = rtl ? start - node.clientWidth : start + node.clientWidth;
		const indices: number[] = [];
		const text = node.firstChild;
		if (text?.nodeType === Node.TEXT_NODE)
			for (let index = 0; index < (text.textContent ?? "").length; index += 1) {
				const range = document.createRange();
				range.setStart(text, index);
				range.setEnd(text, index + 1);
				const rect = range.getBoundingClientRect();
				if (rtl ? rect.left < end - 0.5 : rect.right > end + 0.5) indices.push(index);
			}
		return { beyond: indices, className: (node as HTMLElement).className };
	});
	return (await clippedCharacters(label, { amount: false })).filter((issue) => {
		const index = /\(#(\d+) of /u.exec(issue)?.[1];
		if (index === undefined || !beyond.includes(Number(index))) return true;
		return !(issue.includes(` clipped by span.${className}`) || / covered by /u.test(issue));
	});
}

async function readCta(page: Page) {
	return page.evaluate(() => {
		const cta = document.querySelector('[data-slot="mobile-order-cta"] button')?.getBoundingClientRect();
		const summary = document.querySelector('[data-fixture-form] [data-slot="mobile-order-summary"]');
		return {
			ctaTop: cta ? Math.round(cta.top * 10) / 10 : null,
			summaryHeight: summary ? Math.round(summary.getBoundingClientRect().height * 10) / 10 : null,
		};
	});
}

for (const width of SUMMARY_PHONE_WIDTHS) {
	test(`keeps every phone scale and TWAP summary label and amount whole at ${width}px`, async ({ page }) => {
		test.setTimeout(300_000);
		const readings: unknown[] = [];
		const failures: string[] = [];
		const expectedCuts = Object.keys(PENDING_LABEL_CUTS)
			.filter((key) => key.startsWith(`${width} `))
			.flatMap((key) => NUMBER_FORMATS.map((format) => `${key} ${format}`));
		const seenCuts: string[] = [];
		const arabicFonts = new Set<string>();
		for (const locale of NARROW_LOCALES)
			for (const format of NUMBER_FORMATS)
				for (const order of ["scale", "twap"] as const) {
					const theme: Theme = width === 320 && format === "fr-FR" ? "dark" : "light";
					const combo = await page.context().newPage();
					try {
						await combo.setViewportSize({ width, height: 844 });
						await setNumberFormat(combo, format);
						const form = await openLongScaleOrTwap(combo, order, locale, theme, "&market=builder-usdh");
						const summary = form.locator('[data-slot="mobile-order-summary"]');
						await expect.poll(() => summary.innerText()).toMatch(order === "scale" ? /USDH/u : /%/u);
						const read = await readStructuredRows(summary);
						if (ON_LINUX && locale === "ar")
							for (const font of await platformFontsOf(combo, structuredRow(summary, 0).locator(":scope > *").first()))
								arabicFonts.add(font);
						readings.push({ locale, format, order, theme, ...read, ...(await readCta(combo)) });
						const where = `${width}px ${locale} ${format} ${order} ${theme}`;
						expect(read.shape, where).toEqual(order === "scale" ? [2, 2, 2, 2, 2] : [2, 2, 2]);
						if (order === "scale") expect(read.rows[2]?.value, where).toBe(SCALE_ORDER_VALUE[format]);
						else expect(read.rows[2]?.value.startsWith(`0${DECIMAL_SIGN[format]}0`), where).toBe(true);
						for (const [index, row] of read.rows.entries()) {
							const key = `${width} ${locale} ${order} ${row.label}`;
							const rowLocator = structuredRow(summary, index);
							const valueLocator = rowLocator.locator(":scope > *").last();
							for (const issue of await clippedCharacters(valueLocator))
								failures.push(`${where}: value of "${row.label}": ${issue}`);
							const floor = PENDING_LABEL_CUTS[key] ?? BORDERLINE_LABELS[key];
							if (floor !== undefined) {
								if (row.labelClient < floor)
									failures.push(`${where}: "${row.label}" keeps ${row.labelClient}px, less than ${floor}px`);
								if (key in PENDING_LABEL_CUTS) {
									if (row.labelScroll > row.labelClient) seenCuts.push(`${key} ${format}`);
									else failures.push(`${where}: registered cut "${row.label}" is whole`);
								}
								for (const issue of await labelPaintIssues(rowLocator.locator(":scope > *").first()))
									failures.push(`${where}: label "${row.label}": ${issue}`);
								continue;
							}
							if (row.labelScroll > row.labelClient) failures.push(`${where}: "${row.label}" is cut`);
							for (const issue of await clippedCharacters(rowLocator, { amount: false }))
								failures.push(`${where}: ${issue}`);
						}
					} finally {
						await combo.close();
					}
				}
		await test.info().attach(`summary rows ${width}px`, {
			body: JSON.stringify(readings, null, 2),
			contentType: "application/json",
		});
		const linuxPending = ON_LINUX ? LINUX_AR_SUMMARY_PENDING[width] : undefined;
		if (linuxPending) {
			const fonts = [...arabicFonts].sort();
			expect(fonts.length, `the Arabic labels are drawn in one fallback font (${fonts.join(", ")})`).toBe(1);
			const listed = fonts[0] === "FreeSerif" ? linuxPending.FreeSerif : linuxPending.other;
			expect(
				failures.filter((failure) => !listed.includes(failure)),
				`Linux failures not in LINUX_AR_SUMMARY_PENDING (Arabic font ${fonts.join(", ")})`,
			).toEqual([]);
			expect(
				[...listed].filter((line) => !failures.includes(line)),
				`LINUX_AR_SUMMARY_PENDING lines that no longer occur (Arabic font ${fonts.join(", ")})`,
			).toEqual([]);
		} else expect(failures).toEqual([]);
		expect(seenCuts.sort(), "every registered cut occurs once in each format").toEqual(expectedCuts.sort());
	});
}

test("keeps a USDC scale summary on five single-line rows where batch 2 fitted it", async ({ page }) => {
	for (const width of SUMMARY_PHONE_WIDTHS) {
		await page.setViewportSize({ width, height: 844 });
		const form = await openLongScaleOrTwap(page, "scale", "en", "light", "");
		const summary = form.locator('[data-slot="mobile-order-summary"]');
		await expect.poll(() => summary.innerText()).toContain("$");
		const read = await readStructuredRows(summary);
		expect(read.shape, `${width}px`).toEqual([2, 2, 2, 2, 2]);
		for (const row of read.rows) {
			expect(row.height, `${width}px ${row.label}`).toBe(20);
			expect(row.sameLine, `${width}px ${row.label} label and value on one line`).toBe(true);
		}
	}
});
