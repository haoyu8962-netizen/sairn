import { expect, type Page, test } from "@playwright/test";
import { ctaLabelInkPixels, paintedCta, readCtaLocator } from "./cta-contrast";
import { CTA_ALLOWED, CTA_PROTECTED, describeFinding, styleRuleOffenders } from "./style-guards";

// The real order panel (desktop TradePanel at 1440px, the phone MobileTradeView at 390px) with the account
// snapshot still loading, which disables the order CTA. The label is read with the label reader of cta-contrast.ts.
async function openLoadingPanel(page: Page, theme: "light" | "dark", width: number) {
	await page.setViewportSize({ width, height: 1000 });
	await page.addInitScript((storedTheme) => {
		localStorage.setItem("global-settings-v2", JSON.stringify({ version: 4, state: { theme: storedTheme } }));
	}, theme);
	await page.goto("/mobile-trade-all-orders.html?quiet-audit");
	await expect
		.poll(() =>
			page.evaluate(() => [...document.documentElement.classList].filter((name) => name === "light" || name === "dark")),
		)
		.toEqual([theme]);
	await expect.poll(() => page.evaluate(() => Boolean(window.__orderEntryFixture))).toBe(true);
	await page.evaluate(() => window.__orderEntryFixture?.setAccountStatus("loading"));
	const cta = page.locator("[data-fixture-page] button[data-disabled].select-none");
	await expect(cta).toHaveCount(1);
	await expect(cta).toBeDisabled();
	return cta;
}

async function expectReadableAtRest(page: Page, theme: "light" | "dark", width: number, reducedMotion: boolean) {
	await page.emulateMedia({ reducedMotion: reducedMotion ? "reduce" : "no-preference" });
	const cta = await openLoadingPanel(page, theme, width);
	expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(reducedMotion);
	await page.mouse.move(0, 0);
	await page.waitForTimeout(250);
	const reading = await readCtaLocator(cta);
	const painted = paintedCta(reading);
	console.info(`${theme} ${width}px "${reading.labels.map((label) => label.text).join(" | ")}" ${painted.ratio.toFixed(3)}:1`);
	expect(painted.ratio, JSON.stringify(reading)).toBeGreaterThanOrEqual(4.5);
	expect(await ctaLabelInkPixels(page, cta, painted.fill), "label ink pixels at rest").toBeGreaterThan(0);
	const offenders = await styleRuleOffenders(cta, { properties: CTA_PROTECTED, allowed: CTA_ALLOWED });
	expect(offenders.map(describeFinding)).toEqual([]);
}

for (const theme of ["light", "dark"] as const) {
	for (const width of [1440, 390]) {
		test(`keeps the real disabled order CTA readable while the account loads (${theme}, ${width}px)`, async ({ page }) => {
			await expectReadableAtRest(page, theme, width, false);
		});
	}
}

test.describe("with reduced motion", () => {
	test("keeps the real disabled order CTA readable while the account loads (light, 390px, reduced motion)", async ({
		page,
	}) => {
		await expectReadableAtRest(page, "light", 390, true);
	});
});
