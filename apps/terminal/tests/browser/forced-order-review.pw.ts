import { expect, type Page, test } from "@playwright/test";

/**
 * The forced (AI draft) order review must show its first rows (market, action, size, order value, price, worst
 * price for a market order, and account) without scrolling, together with the confirm button, on a small phone,
 * a common phone and the desktop (docs/confirmation-surfaces.md, AI 草稿强制确认). Readings come from the real
 * `OrderConfirmationModal` in a fixture; Chromium only.
 */

const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
const VIEWPORTS = [
	{ width: 320, height: 568 },
	{ width: 390, height: 844 },
	{ width: 1440, height: 900 },
] as const;
const KINDS = [
	{ kind: "perp", leadingRows: 7 },
	{ kind: "spot", leadingRows: 6 },
] as const;

interface Reading {
	rowCount: number;
	scrollTop: number;
	hidden: string[];
	confirmVisible: boolean;
	accountValue: string;
}

async function read(page: Page, leadingRows: number): Promise<Reading> {
	return page.evaluate((count) => {
		const list = document.querySelector<HTMLElement>('[data-testid="order-confirmation-rows"]');
		if (!list) throw new Error("Missing rows");
		const listBox = list.getBoundingClientRect();
		const rows = [...list.children] as HTMLElement[];
		const hidden: string[] = [];
		for (const row of rows.slice(0, count)) {
			const box = row.getBoundingClientRect();
			const inside =
				box.top >= listBox.top - 0.5 &&
				box.bottom <= listBox.bottom + 0.5 &&
				box.top >= 0 &&
				box.bottom <= window.innerHeight &&
				box.left >= 0 &&
				box.right <= window.innerWidth;
			if (!inside) hidden.push(`${row.querySelector("dt")?.textContent}: ${JSON.stringify(box.toJSON())}`);
		}
		const action = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].at(-1);
		const actionBox = action?.getBoundingClientRect();
		return {
			rowCount: rows.length,
			scrollTop: list.scrollTop,
			hidden,
			confirmVisible: Boolean(actionBox && actionBox.top >= 0 && actionBox.bottom <= window.innerHeight),
			accountValue: rows[count - 1]?.querySelector("dd")?.textContent ?? "",
		};
	}, leadingRows);
}

for (const viewport of VIEWPORTS) {
	for (const { kind, leadingRows } of KINDS) {
		test(`forced review shows its leading rows without scrolling at ${viewport.width}x${viewport.height} (${kind})`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			const report: string[] = [];
			for (const locale of LOCALES) {
				await page.goto(`/forced-order-review.html?locale=${locale}&kind=${kind}`);
				await expect(page.getByRole("dialog")).toBeVisible();
				await page.waitForTimeout(350);
				const reading = await read(page, leadingRows);
				report.push(`${locale} rows=${reading.rowCount} hidden=${reading.hidden.length} confirm=${reading.confirmVisible}`);
				expect(reading.scrollTop, locale).toBe(0);
				expect(reading.hidden, locale).toEqual([]);
				expect(reading.confirmVisible, locale).toBe(true);
				expect(reading.accountValue, locale).toMatch(/^0x123456\.\.\.5678 · /);
			}
			test.info().annotations.push({ type: "readings", description: report.join("; ") });
		});
	}
}

test("forced review shows every row without scrolling on a 375x667 phone", async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 667 });
	const problems: string[] = [];
	for (const locale of LOCALES) {
		await page.goto(`/forced-order-review.html?locale=${locale}&kind=perp`);
		await expect(page.getByRole("dialog")).toBeVisible();
		await page.waitForTimeout(350);
		const reading = await read(page, 13);
		if (reading.rowCount !== 13) problems.push(`${locale}: ${reading.rowCount} rows`);
		if (reading.hidden.length > 0) problems.push(`${locale}: ${reading.hidden.join("; ")}`);
		if (!reading.confirmVisible) problems.push(`${locale}: the confirm button leaves the screen`);
	}
	expect(problems).toEqual([]);
});

/** 1000px is still a phone sheet, but Tailwind's `max-[1000px]:` ends below it. */
test("forced review keeps its confirm button on screen in short windows up to 1000px wide", async ({
	page,
}) => {
	const sizes: [number, number][] = [
		[999, 420],
		[1000, 420],
		[320, 480],
	];
	for (const [width, height] of sizes) {
		await page.setViewportSize({ width, height });
		await page.goto("/forced-order-review.html?locale=en&kind=perp");
		await expect(page.getByRole("dialog")).toBeVisible();
		await page.waitForTimeout(350);
		expect((await read(page, 1)).confirmVisible, `${width}x${height}`).toBe(true);
	}
});

test("a line under the rows shows while more rows are below, and only then", async ({ page }) => {
	const rows = page.getByTestId("order-confirmation-rows");
	const readEdge = async () => {
		const box = await rows.boundingBox();
		if (!box) throw new Error("Missing rows");
		return page.screenshot({ clip: { x: box.x + 40, y: box.y + box.height - 1, width: 40, height: 1 } });
	};
	const open = async (viewport: { width: number; height: number }) => {
		await page.setViewportSize(viewport);
		await page.goto("/forced-order-review.html?locale=en&kind=perp");
		await expect(rows).toBeVisible();
		await page.waitForTimeout(350);
		await page.addStyleTag({ content: '[data-testid="order-confirmation-rows"] > * { visibility: hidden }' });
	};
	await open({ width: 320, height: 568 });
	const above = await readEdge();
	await rows.evaluate((list) => list.scrollTo(0, list.scrollHeight));
	const end = await readEdge();
	expect(above.equals(end)).toBe(false);
	await open({ width: 393, height: 852 });
	expect(end.equals(await readEdge())).toBe(true);
});
