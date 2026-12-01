import { expect, type Page, test } from "@playwright/test";
import { findLayoutIntegrityIssues } from "./layout-integrity";

/**
 * Portfolio overview with data (14-day volume, fees, summary and performance chart) in every interface language at
 * 1440, 1100 and 390px. Every value of the three selects (fee market, account scope, period) is chosen in turn and
 * the overview is read with the layout-integrity probe after each choice, the open option list once per select, and
 * every summary amount must stay on one line. docs/layout-integrity.md records the readings (2026-12-01).
 */

const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
const ROOT = '[data-panel="portfolioOverview"]';
const SELECT_OPTIONS = [2, 2, 4];

async function popupClosed(page: Page) {
	await page.waitForFunction(
		() =>
			[...document.querySelectorAll('[role="listbox"]')].every((element) => !element.checkVisibility()) &&
			!document.querySelector("[data-base-ui-inert]"),
	);
}

function wrappedSummaryValues(root: string) {
	return [...document.querySelectorAll<HTMLElement>(`${root} [data-portfolio-summary-value]`)].flatMap((value) => {
		const range = document.createRange();
		range.selectNodeContents(value);
		const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
		return tops.size > 1 ? [`«${value.textContent}» spans ${tops.size} lines`] : [];
	});
}

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw error;
	});
	await page.route(
		(url) => !["127.0.0.1", "localhost"].includes(url.hostname),
		(route) => route.abort(),
	);
});

for (const viewport of [
	{ width: 1440, height: 900 },
	{ width: 1100, height: 900 },
	{ width: 390, height: 844 },
]) {
	test(`shows every Portfolio select value and amount in full in all languages at ${viewport.width}px`, async ({
		page,
	}) => {
		await page.setViewportSize(viewport);
		const problems: string[] = [];
		let englishTriggers = "";
		for (const locale of LOCALES) {
			await page.goto(`/portfolio-overview.html?locale=${locale}`);
			await expect(page.locator("html")).toHaveAttribute("lang", locale);
			const triggers = page.locator(`${ROOT} [aria-haspopup="listbox"]`);
			await expect(triggers).toHaveCount(SELECT_OPTIONS.length);
			await expect(page.locator(`${ROOT} [data-portfolio-summary-value]`)).toHaveCount(7);
			await page.evaluate(async () => {
				await document.fonts.ready;
			});
			expect(
				await page.evaluate(() => [...document.fonts].filter((face) => face.status === "error").map((face) => face.family)),
			).toEqual([]);
			const triggerText = (await triggers.allInnerTexts()).join(" | ");
			if (locale === "en") englishTriggers = triggerText;
			else expect(triggerText, `${locale} catalog is active`).not.toBe(englishTriggers);
			for (const [index, optionCount] of SELECT_OPTIONS.entries()) {
				const trigger = triggers.nth(index);
				const options = page.locator('[role="listbox"]:visible [role="option"]');
				await trigger.click();
				await expect(options).toHaveCount(optionCount);
				for (const finding of await findLayoutIntegrityIssues(page, { root: '[role="listbox"]:not([hidden])' })) {
					problems.push(`${locale} select ${index} list: ${finding.kind} ${finding.path} «${finding.text}» ${finding.detail}`);
				}
				await page.keyboard.press("Escape");
				await popupClosed(page);
				for (let option = 0; option < optionCount; option += 1) {
					await trigger.click();
					await expect(options).toHaveCount(optionCount);
					const name = (await options.nth(option).innerText()).trim();
					await options.nth(option).click();
					await popupClosed(page);
					await expect(trigger).toHaveText(name);
					const where = `${locale} select ${index} «${name}»`;
					for (const finding of await findLayoutIntegrityIssues(page, { root: ROOT })) {
						problems.push(`${where}: ${finding.kind} ${finding.path} «${finding.text}» ${finding.detail}`);
					}
					for (const wrapped of await page.evaluate(wrappedSummaryValues, ROOT)) problems.push(`${where}: ${wrapped}`);
				}
			}
		}
		expect(problems).toEqual([]);
	});
}
