import { expect, test } from "@playwright/test";
import { findLayoutIntegrityIssues } from "./layout-integrity";

/**
 * Order-type labels in every interface language, read with the layout-integrity probe (docs/layout-integrity.md,
 * 2026-12-01). The readings depend on the fonts of the machine (CJK, Devanagari and Arabic fall back to system
 * fonts), so this suite runs locally like the account-tables suite; the en/zh checks of the same fixture stay in the
 * CI order-entry suite (`mobile-trade-all-orders.pw.ts`).
 */

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw error;
	});
	await page.route("**/*", (route) =>
		new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
	);
});

const HEADER_LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;

/**
 * The phone order-type trigger shows every order type in full in every interface language at 320, 375 and 390px,
 * with cross and isolated margin (the widest margin label leaves the order type the least room): no finding from the
 * layout-integrity probe in the header row or the open order-type menu, at most two lines, and the full menu name as
 * the trigger's title
 * (docs/order-entry-surface-parity.md, docs/layout-integrity.md).
 */
for (const width of [320, 375, 390]) {
	test(`shows every phone order type label in full in all languages at ${width}px`, async ({ page }) => {
		test.setTimeout(300_000);
		await page.setViewportSize({ width, height: 700 });
		const problems: string[] = [];
		for (const margin of ["cross", "isolated"] as const) {
			for (const locale of HEADER_LOCALES) {
				await page.goto(`/mobile-trade-all-orders.html?locale=${locale}&margin=${margin}`);
				await expect(page.locator("html")).toHaveAttribute("lang", locale);
				const header = page.locator('[data-fixture-form] [data-slot="mobile-order-header"]');
				const trigger = header.locator("button:has([title])");
				await expect(trigger).toHaveCount(1);
				await page.evaluate(() => document.fonts.ready);
				const items = page.getByRole("menuitem");
				await trigger.click();
				await expect(items).toHaveCount(8);
				const names = (await items.allInnerTexts()).map((name) => name.trim());
				await page.locator('[role="menu"]:visible').evaluate((menu) => menu.setAttribute("data-locale-scan", ""));
				for (const finding of await findLayoutIntegrityIssues(page, { root: "[data-locale-scan]" })) {
					problems.push(`${width}px ${locale} ${margin} menu: ${finding.kind} ${finding.path} «${finding.text}»`);
				}
				await page.evaluate(() => document.querySelector("[data-locale-scan]")?.removeAttribute("data-locale-scan"));
				await page.keyboard.press("Escape");
				await expect(items).toHaveCount(0);
				for (const [index, name] of names.entries()) {
					await trigger.click();
					await items.nth(index).click();
					const label = trigger.locator("[title]");
					await expect(label).toHaveAttribute("title", name);
					const where = `${width}px ${locale} ${margin} «${name}»`;
					for (const finding of await findLayoutIntegrityIssues(page, {
						root: '[data-fixture-form] [data-slot="mobile-order-header"]',
					})) {
						problems.push(`${where}: ${finding.kind} ${finding.path} «${finding.text}»`);
					}
					const lines = await label.evaluate(
						(node) => node.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(node).lineHeight),
					);
					if (Math.round(lines) > 2) problems.push(`${where}: ${Math.round(lines)} lines`);
				}
			}
		}
		expect(problems).toEqual([]);
	});
}

/**
 * Desktop order-entry header (margin, leverage and account cards and the Market / Limit / advanced tabs) and the
 * advanced order-type menu, read with the layout-integrity probe in every language at 1440 and 1100px with each
 * advanced type selected. English is read first and every other language is compared with it element by element.
 * Both are empty since 2026-12-01: the cards and the tabs are equal columns that never go below their content
 * (`repeat(3, minmax(min-content, 1fr))`), and the advanced tab names the two take-profit types by their
 * `Compact order type` short forms (docs/order-entry-surface-parity.md, docs/layout-integrity.md).
 */
for (const width of [1440, 1100] as const) {
	test(`shows the desktop order-entry header and order-type menu in full in all languages at ${width}px`, async ({ page }) => {
		test.setTimeout(900_000);
		await page.setViewportSize({ width, height: 900 });
		type Finding = Awaited<ReturnType<typeof findLayoutIntegrityIssues>>[number] & { surface: string };
		const read = async (locale: string) => {
			await page.goto(`/mobile-trade-all-orders.html?quiet-audit&locale=${locale}`);
			await expect(page.locator("html")).toHaveAttribute("lang", locale);
			await page.evaluate(() => document.fonts.ready);
			const header = page.locator('[data-slot="trade-panel-header"]');
			await expect(header.getByRole("tab")).toHaveCount(2);
			const trigger = header.locator('[aria-haspopup="menu"]');
			await expect(trigger).toHaveCount(1);
			const items = page.locator('[role="menu"]:visible [role="menuitem"]');
			const findings: Finding[] = [];
			await trigger.evaluate((element: HTMLElement) => element.click());
			await expect(items.first()).toBeVisible();
			const count = await items.count();
			const names = (await items.allInnerTexts()).map((name) => name.trim());
			await page.locator('[role="menu"]:visible').evaluate((element) => element.setAttribute("data-locale-scan", ""));
			for (const finding of await findLayoutIntegrityIssues(page, { root: "[data-locale-scan]" })) {
				findings.push({ ...finding, surface: "menu" });
			}
			await page.evaluate(() => document.querySelector("[data-locale-scan]")?.removeAttribute("data-locale-scan"));
			await page.keyboard.press("Escape");
			await expect(items).toHaveCount(0);
			for (let index = 0; index < count; index += 1) {
				await trigger.evaluate((element: HTMLElement) => element.click());
				await expect(items).toHaveCount(count);
				await items.nth(index).evaluate((element: HTMLElement) => element.click());
				await expect(items).toHaveCount(0);
				await expect(trigger).toHaveAttribute("title", names[index]);
				for (const finding of await findLayoutIntegrityIssues(page, { root: '[data-slot="trade-panel-header"]' })) {
					findings.push({ ...finding, surface: `advanced-${index}` });
				}
			}
			return findings;
		};
		const summarize = (findings: readonly Finding[]) => {
			const counts = new Map<string, number>();
			for (const finding of findings) {
				const label = `${finding.surface} ${finding.kind} «${finding.text}»`;
				counts.set(label, (counts.get(label) ?? 0) + 1);
			}
			return [...counts].map(([label, total]) => `${label} ×${total}`).sort();
		};
		const english = await read("en");
		const englishKeys = new Set(english.map((finding) => `${finding.surface} ${finding.kind} ${finding.anchor}`));
		const localeOnly: Record<string, string[]> = {};
		for (const locale of HEADER_LOCALES.slice(1)) {
			const own = (await read(locale)).filter(
				(finding) => !englishKeys.has(`${finding.surface} ${finding.kind} ${finding.anchor}`),
			);
			if (own.length > 0) localeOnly[locale] = summarize(own);
		}
		expect({ en: summarize(english), localeOnly }).toEqual({ en: [], localeOnly: {} });
	});
}
