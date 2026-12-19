import { expect, test } from "@playwright/test";

test.use({ browserName: "webkit", channel: "", launchOptions: { args: [] } });

test("WebKit keeps order book digits upright and compresses only overflowing values", async ({ request, page }) => {
	const css = await request.get("./mobile-orderbook-cls.css?direct");
	expect(css.ok()).toBe(true);
	expect(await css.text()).toContain(".orderbook-figures");
	await page.route("**/*", (route) => route.abort());
	await page.setContent(`
			<!doctype html><div class="orderbook-figures" style="display:grid;font-size:12px"><span>153.68</span><span>40.22</span></div>
			<div style="container-type:inline-size"><span data-slot="compact-orderbook-mid-price" style="display:block;--book-fit:calc(100cqw / 4.3)">$153.68</span></div>
		`);
	await page.addStyleTag({ content: await css.text() });
	const readings = await page.evaluate(() => {
		const row = document.querySelector("div")!;
		const mid = document.querySelector<HTMLElement>("[data-slot=compact-orderbook-mid-price]")!;
		const scale = (element: Element) => Number.parseFloat(getComputedStyle(element).scale);
		return [139, 138, 48, 32, 0, 139].flatMap((width) => {
			row.style.width = mid.parentElement!.style.width = width + "px";
			return [6.18, 5.56, 6.8, 7.42].map((em) => {
				row.style.setProperty("--book-pair-em", String(em));
				return {
					width,
					em,
					pair: Array.from(row.children, (cell) => ({ scale: scale(cell), font: getComputedStyle(cell).fontSize })),
					mid: scale(mid),
				};
			});
		});
	});
	for (const { width, em, pair, mid } of readings) {
		for (const { scale, font } of pair) {
			expect(scale).toBeCloseTo(Math.max(0, Math.min(1, (width - 4) / (em * 9))), 4);
			expect(font).toBe(width >= 138 ? "12px" : "9px");
		}
		expect(mid).toBeCloseTo(Math.min(1, width / (4.3 * 9)), 4);
	}
});
