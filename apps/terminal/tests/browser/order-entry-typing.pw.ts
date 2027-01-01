import { expect, type Page, test } from "@playwright/test";

/**
 * What the user types into the order form is what the form submits. Each case drives the real `TradePanel` (1440px)
 * or `MobileTradeView` (390px) with protocol keyboard input, order confirmations skipped, and reads the order the
 * fixture captured instead of sending. Chromium only; protocol input is not a person's keyboard.
 */

async function open(page: Page, width: number) {
	await page.addInitScript(() =>
		localStorage.setItem("global-settings-v2", JSON.stringify({ state: { skipOrderConfirmation: true }, version: 0 })),
	);
	await page.setViewportSize({ width, height: 900 });
	await page.goto("/mobile-trade-all-orders.html?quiet-audit");
	const form = page.locator("[data-fixture-form]");
	await expect(form.getByRole("textbox", { name: "Size", exact: true })).toBeEnabled();
	return form;
}

async function submitLong(page: Page, width: number) {
	const name = width <= 1000 ? "Long" : "Place Long Order";
	await page.locator("[data-fixture-form]").getByRole("button", { name, exact: true }).click();
	const captured = page.getByRole("status", { name: "Captured orders", exact: true });
	await expect(captured).not.toHaveText("[]");
	return JSON.parse((await captured.textContent()) ?? "[]").at(-1);
}

for (const width of [1440, 390]) {
	test(`a decimal typed over a selected decimal keeps its point at ${width}px`, async ({ page }) => {
		const form = await open(page, width);
		const size = form.getByRole("textbox", { name: "Size", exact: true });
		await size.click();
		await page.keyboard.type("1.5");
		await page.keyboard.press("ControlOrMeta+a");
		await page.keyboard.type(".5");
		await expect(size).toHaveValue(".5");
		expect(Number((await submitLong(page, width)).sizeForOrder)).toBe(0.5);
	});

	test(`a Scale count typed after clearing the field is the count submitted at ${width}px`, async ({ page }) => {
		const form = await open(page, width);
		await form.locator('button[aria-haspopup="menu"]').first().click();
		await page.getByRole("menuitem", { name: "Scale", exact: true }).click();
		await form.getByRole("textbox", { name: "Start Price", exact: true }).fill("95");
		await form.getByRole("textbox", { name: "End Price", exact: true }).fill("99");
		await form.getByRole("textbox", { name: "Size", exact: true }).fill("5");
		const levels = form.getByRole("textbox", { name: "Number of Orders", exact: true });
		const submit = form.getByRole("button", { name: width <= 1000 ? "Long" : "Place Long Order", exact: true });
		const range = form.getByText("Scale levels must be 2-100");
		await expect(submit).toBeEnabled();

		await levels.click();
		await page.keyboard.press("ControlOrMeta+a");
		await page.keyboard.press("Backspace");
		await expect(levels).toHaveValue("");
		await expect(submit).toBeDisabled();
		await expect(range).toHaveCount(0);

		await page.keyboard.type("0");
		await expect(levels).toHaveValue("0");
		await expect(range).toBeVisible();

		await page.keyboard.press("Backspace");
		await page.keyboard.insertText("-");
		await expect(levels).toHaveValue("");
		await page.keyboard.type("2");
		await expect(levels).toHaveValue("2");
		expect((await submitLong(page, width)).scaleLevelsNum).toBe(2);
	});

	for (const { mark, typed, unit, size } of [
		{ mark: "100000", typed: "0.5", unit: "BTC", size: "" },
		{ mark: "100000", typed: "150", unit: "BTC", size: "0.001" },
		{ mark: "0", typed: "500", unit: "USDC", size: "500" },
	]) {
		test(`${typed} USDC never becomes ${typed} BTC at a mark price of ${mark} at ${width}px`, async ({ page }) => {
			const form = await open(page, width);
			const setMark = (px: string) =>
				page.evaluate(
					(value) =>
						(window as Window & { __orderEntryFixture?: { setMarkPx(px: string): void } }).__orderEntryFixture?.setMarkPx(
							value,
						),
					px,
				);
			const input = form.getByRole("textbox", { name: "Size", exact: true });
			const unitButton = (label: string) => form.getByRole("button").filter({ hasText: new RegExp(`^${label}$`) });
			await setMark("100000");
			await unitButton("BTC").click();
			await input.fill(typed);
			await setMark(mark);
			await unitButton("USDC").click();
			await expect(unitButton(unit)).toBeVisible();
			await expect(input).toHaveValue(size);
			if (size !== "0.001") return;
			expect(Number((await submitLong(page, width)).sizeForOrder)).toBe(0.001);
		});
	}
}
