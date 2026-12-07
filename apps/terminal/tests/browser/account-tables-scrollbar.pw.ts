import { expect, test } from "@playwright/test";
import { SCROLL_ALLOWED, SCROLL_PROTECTED, SCROLLBAR_PSEUDO_PROTECTED, styleRuleOffenders } from "./style-guards";

for (const theme of ["light", "dark"] as const) {
	for (const width of [390, 375, 320]) {
		test(`hides the native scrollbar of the phone position filter strip and keeps it scrollable (${theme}, ${width}px)`, async ({
			page,
		}) => {
			await page.route(
				(url) => !["127.0.0.1", "localhost"].includes(url.hostname),
				(route) => route.abort(),
			);
			await page.setViewportSize({ width, height: 844 });
			await page.addInitScript((storedTheme) => {
				localStorage.setItem("global-settings-v2", JSON.stringify({ version: 4, state: { theme: storedTheme } }));
			}, theme);
			await page.goto(`/account-tables.html?locale=en&theme=${theme}`);
			const strip = page.locator('[data-testid="mobile-position-filters-scroll"]');
			await expect(strip).toBeVisible();
			await expect
				.poll(() => page.evaluate(() => [...document.documentElement.classList].filter((name) => name === "dark" || name === "light")))
				.toEqual([theme]);
			expect(await page.evaluate(() => localStorage.getItem("global-settings-v2"))).toContain(`"theme":"${theme}"`);
			const reading = await strip.evaluate((element: HTMLElement) => {
				const style = getComputedStyle(element);
				return {
					scrollbarWidth: style.scrollbarWidth,
					webkitScrollbarDisplay: getComputedStyle(element, "::-webkit-scrollbar").display,
					overflowX: style.overflowX,
					nativeBarHeight:
						element.offsetHeight -
						element.clientHeight -
						Number.parseFloat(style.borderTopWidth) -
						Number.parseFloat(style.borderBottomWidth),
				};
			});
			expect(reading).toEqual({
				scrollbarWidth: "none",
				webkitScrollbarDisplay: "none",
				overflowX: "auto",
				nativeBarHeight: 0,
			});
			const ruleFindings = [
				...(await styleRuleOffenders(strip, { properties: SCROLL_PROTECTED, allowed: SCROLL_ALLOWED })),
				...(await styleRuleOffenders(strip, {
					properties: SCROLLBAR_PSEUDO_PROTECTED,
					pseudo: "::-webkit-scrollbar",
					allowed: SCROLL_ALLOWED,
				})),
			].map((finding) => `${finding.selector} sets ${finding.property} ${finding.conditions.join(" ")}`.trim());
			expect(ruleFindings).toEqual([]);
			if (width === 320) {
				const natural = await strip.evaluate((element: HTMLElement) => ({
					scrollWidth: element.scrollWidth,
					clientWidth: element.clientWidth,
				}));
				expect(natural.scrollWidth).toBeGreaterThan(natural.clientWidth);
				const box = await strip.boundingBox();
				if (!box) throw new Error("Missing filter strip");
				await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
				await page.mouse.wheel(60, 0);
				await expect.poll(() => strip.evaluate((element: HTMLElement) => Math.abs(element.scrollLeft))).toBeGreaterThan(0);
				await strip.evaluate((element: HTMLElement) => {
					element.scrollLeft = 0;
				});
			}
			await strip.evaluate((element: HTMLElement) => {
				const filler = document.createElement("div");
				filler.style.width = `${element.clientWidth * 2}px`;
				filler.style.height = "1px";
				filler.dataset.scrollProbe = "";
				element.append(filler);
			});
			const scrolled = await strip.evaluate((element: HTMLElement) => {
				element.scrollLeft = 40;
				const result = {
					scrollWidth: element.scrollWidth,
					clientWidth: element.clientWidth,
					moved: Math.abs(element.scrollLeft) > 0,
					nativeBarHeight: element.offsetHeight - element.clientHeight,
				};
				element.querySelector("[data-scroll-probe]")?.remove();
				return result;
			});
			expect(scrolled.scrollWidth).toBeGreaterThan(scrolled.clientWidth);
			expect(scrolled.moved).toBe(true);
			expect(scrolled.nativeBarHeight).toBe(0);
		});
	}
}
