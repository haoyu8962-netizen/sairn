import { expect, type Page, test } from "@playwright/test";
import { findLayoutIntegrityIssues } from "./layout-integrity";

/**
 * Portfolio overview with data (14-day volume, fees, summary and performance chart) in every interface language at
 * 1440, 1100, 390 and 320px. Every value of the three selects (fee market, account scope, period) is chosen in turn
 * and the overview is read with the layout-integrity probe after each choice, the open option list once per select.
 * After each choice every summary amount must stay on one line, the page must not scroll sideways
 * (`document.documentElement.scrollWidth <= innerWidth`) and every child of the two metric card headers, its box and
 * its text, must stay horizontally inside the card's content box (inside its padding) without overlapping another
 * child of the header (1px tolerance). Above 1000px the headers keep their children on one row, as before the phone fix that lets the
 * fee select move under its title. The fee select follows its title in reading order: on the row below it when the
 * header wraps, otherwise on the title's row at its end (right of it in left-to-right languages, left of it in Arabic).
 * docs/layout-integrity.md records the readings (2026-12-01, 2026-12-03).
 */

const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
const ROOT = '[data-panel="portfolioOverview"]';
const METRIC_CARDS = `${ROOT} > div > div:first-child > section`;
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

function metricCardGeometry(cardsSelector: string) {
	const tolerance = 1;
	const problems: string[] = [];
	const { scrollWidth } = document.documentElement;
	if (scrollWidth > window.innerWidth) {
		problems.push(`page scrolls sideways: scrollWidth ${scrollWidth} > innerWidth ${window.innerWidth}`);
	}
	const headerChildren = [...document.querySelectorAll(cardsSelector)].map((card, cardIndex) => {
		const header = card.firstElementChild;
		if (!header) return 0;
		const cardRect = card.getBoundingClientRect();
		const cardStyle = getComputedStyle(card);
		const box = {
			left: cardRect.left + Number.parseFloat(cardStyle.borderLeftWidth) + Number.parseFloat(cardStyle.paddingLeft),
			right: cardRect.right - Number.parseFloat(cardStyle.borderRightWidth) - Number.parseFloat(cardStyle.paddingRight),
		};
		const tops = [...header.children].map((child) => child.getBoundingClientRect().top);
		if (window.innerWidth > 1000 && Math.max(...tops) - Math.min(...tops) > tolerance) {
			problems.push(
				`metric card ${cardIndex} header wraps above 1000px: its children start at ${tops.map((top) => top.toFixed(1)).join(" / ")}px`,
			);
		}
		const extents = [...header.children].map((child, childIndex) => {
			const rects = [child.getBoundingClientRect()];
			const texts = document.createTreeWalker(child, NodeFilter.SHOW_TEXT);
			for (let text = texts.nextNode(); text; text = texts.nextNode()) {
				const range = document.createRange();
				range.selectNodeContents(text);
				rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0));
			}
			const extent = {
				name: `header child ${childIndex} «${child.textContent?.trim()}»`,
				left: Math.min(...rects.map((rect) => rect.left)),
				right: Math.max(...rects.map((rect) => rect.right)),
				top: Math.min(...rects.map((rect) => rect.top)),
				bottom: Math.max(...rects.map((rect) => rect.bottom)),
			};
			if (extent.left < box.left - tolerance || extent.right > box.right + tolerance) {
				problems.push(
					`metric card ${cardIndex} ${extent.name} spans ${extent.left.toFixed(1)}–${extent.right.toFixed(1)}px outside the card's content box ${box.left.toFixed(1)}–${box.right.toFixed(1)}px`,
				);
			}
			return extent;
		});
		const selectIndex = [...header.children].findIndex(
			(child) =>
				child.matches('[aria-haspopup="listbox"]') || child.querySelector('[aria-haspopup="listbox"]') !== null,
		);
		if (selectIndex !== -1 && extents.length === 2) {
			const select = extents[selectIndex];
			const title = extents[1 - selectIndex];
			const rightToLeft = getComputedStyle(header).direction === "rtl";
			if (select.bottom <= title.top + tolerance) {
				problems.push(`metric card ${cardIndex} ${select.name} sits above ${title.name}`);
			} else if (
				select.top < title.bottom - tolerance &&
				(rightToLeft ? select.right > title.left + tolerance : select.left < title.right - tolerance)
			) {
				problems.push(`metric card ${cardIndex} ${select.name} comes before ${title.name} on their row`);
			}
		}
		for (const [index, first] of extents.entries()) {
			for (const second of extents.slice(index + 1)) {
				const width = Math.min(first.right, second.right) - Math.max(first.left, second.left);
				const height = Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top);
				if (width > tolerance && height > tolerance) {
					problems.push(
						`metric card ${cardIndex} ${first.name} overlaps ${second.name} by ${width.toFixed(1)}×${height.toFixed(1)}px`,
					);
				}
			}
		}
		return header.childElementCount;
	});
	return { problems, headerChildren };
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
	{ width: 320, height: 640 },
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
					const geometry = await page.evaluate(metricCardGeometry, METRIC_CARDS);
					expect(geometry.headerChildren, `${where} metric card header children`).toEqual([1, 2]);
					for (const problem of geometry.problems) problems.push(`${viewport.width}px ${where}: ${problem}`);
				}
			}
		}
		expect(problems).toEqual([]);
	});
}
