import { expect, type Locator, type Page, test } from "@playwright/test";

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

/** Every visible character of `row` that lies outside a clipping ancestor or the viewport. */
async function clippedCharacters(row: Locator): Promise<string[]> {
	return row.evaluate((root) => {
		const failures: string[] = [];
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent ?? "";
			for (let index = 0; index < text.length; index += 1) {
				if (/[\s\p{Cf}]/u.test(text[index] ?? "")) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				const label = `${text[index]} (#${index} of "${text.trim()}")`;
				if (box.width === 0) {
					failures.push(`${label} has no box`);
					continue;
				}
				if (box.left < -0.5 || box.right > window.innerWidth + 0.5) failures.push(`${label} outside the viewport`);
				for (let ancestor = node.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
					const style = getComputedStyle(ancestor);
					if (style.overflowX === "visible" && style.overflowY === "visible") continue;
					const bounds = ancestor.getBoundingClientRect();
					if (box.left < bounds.left - 0.5 || box.right > bounds.right + 0.5) {
						failures.push(`${label} clipped by ${ancestor.tagName.toLowerCase()}.${ancestor.className}`);
						break;
					}
				}
			}
		}
		return failures;
	});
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
	for (const locale of ["en", "tr"] as const) {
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
			const reasonTop = await error.evaluate((node) => node.getBoundingClientRect().bottom);
			expect(reasonTop).toBeLessThanOrEqual(before);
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

test("keeps the desktop available row height when the Swap entry appears", async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	const readings: { height: number; nextTop: number | null }[] = [];
	for (const query of ["", "&swap=USDH"]) {
		await openFixture(page, `?desktop-width=300${query}`);
		const row = page.locator('[data-fixture-desktop] [data-slot="trade-available-row"]');
		await expect(row).toBeVisible();
		readings.push(
			await row.evaluate((node) => ({
				height: node.getBoundingClientRect().height,
				nextTop: (node.parentElement?.nextElementSibling ?? node.nextElementSibling)?.getBoundingClientRect().top ?? null,
			})),
		);
	}
	expect(readings[1]).toEqual(readings[0]);
	const swap = page.getByRole("button", { name: "Swap USDH", exact: true });
	expect(
		await swap.evaluate((node) => {
			const rect = node.getBoundingClientRect();
			const centerX = rect.left + rect.width / 2;
			const centerY = rect.top + rect.height / 2;
			return [-11, 0, 11].every((offset) => document.elementFromPoint(centerX, centerY + offset)?.closest("button") === node);
		}),
		"Swap keeps a 24px tall hit area",
	).toBe(true);
});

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
			expect(await clippedCharacters(durationRow)).toEqual([]);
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
	for (const width of [1001, 1000, 1001, 1440, 375]) {
		await page.setViewportSize({ width, height: 1000 });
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
