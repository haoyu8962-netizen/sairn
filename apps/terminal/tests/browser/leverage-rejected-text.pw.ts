import { expect, type Page, test } from "@playwright/test";
import { ACCOUNT_TABLES_NOW } from "./account-tables-clock";

/**
 * Leaving the leverage field with text the editor rejects must not move the dialog under the press that leaves it:
 * the field blurs at pointer down, and a control that moves away then never receives the click
 * (docs/slider-interactions.md). The account is at 10x with a 40x maximum. Typing `125` from 10x commits 1 and 12 on
 * the way, and typing `50` from 25x commits 5, so each crosses the high-leverage warning in one direction. Playwright
 * mouse input in Chromium on the real dialogs, not a hand on a mouse. The phone order form opens the leverage drawer,
 * which has Cancel but no Close button.
 */

const EDITS = [
	{ start: "10", typed: "125" },
	{ start: "25", typed: "50" },
] as const;
const SURFACES = [
	{ name: "leverage dialog", width: 1440, url: "/locale-dialogs.html", exits: ["Cancel", "Close"] },
	{ name: "leverage dialog", width: 390, url: "/locale-dialogs.html", exits: ["Cancel", "Close"] },
	{ name: "phone leverage drawer", width: 390, url: "/locale-dialogs.html?leverage=drawer", exits: ["Cancel"] },
	{ name: "phone leverage drawer", width: 320, url: "/locale-dialogs.html?leverage=drawer", exits: ["Cancel"] },
] as const;
const EDGES = ["top", "bottom"] as const;

async function readCentre(page: Page, name: string) {
	const box = await page.getByRole("dialog").getByRole("button", { name, exact: true }).boundingBox();
	if (!box) throw new Error(`${name} is not rendered`);
	return { x: box.x + box.width / 2, y: box.y + box.height / 2, height: box.height };
}

async function replaceText(page: Page, text: string) {
	await page.getByRole("dialog").getByRole("textbox", { name: "Leverage", exact: true }).click();
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.type(text);
}

for (const { name, width, url, exits } of SURFACES) {
	test(`${exits.join(" and ")} act on the first press after a rejected leverage in the ${name} at ${width}px`, async ({
		page,
	}) => {
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		await page.setViewportSize({ width, height: 900 });
		await page.goto(url);
		const dialog = page.getByRole("dialog");
		const input = dialog.getByRole("textbox", { name: "Leverage", exact: true });

		for (const { start, typed } of EDITS) {
			for (const exit of exits) {
				for (const edge of EDGES) {
					const label = `${typed} from ${start}x, ${exit} near its ${edge} edge`;
					await page.getByRole("button", { name: "Open leverage", exact: true }).first().click();
					await expect(input).toBeVisible();
					await page.waitForTimeout(400);
					await replaceText(page, start);
					await page.keyboard.press("Enter");
					await replaceText(page, typed);
					await expect(input).toHaveAttribute("aria-invalid", "true");

					const before = await readCentre(page, exit);
					const offset = before.height / 2 - 4;
					await page.mouse.move(before.x, before.y + (edge === "top" ? -offset : offset));
					await page.mouse.down();
					await expect(input).toHaveValue(start);
					await page.waitForTimeout(100);
					const held = await readCentre(page, exit);
					await page.mouse.up();
					await page.waitForTimeout(500);

					expect.soft(Math.abs(held.y - before.y), `${label}: movement while held`).toBeLessThanOrEqual(1);
					expect.soft(await dialog.count(), `${label}: open dialogs after the press`).toBe(0);
					if ((await dialog.count()) > 0) await page.keyboard.press("Escape");
					await expect(dialog).toHaveCount(0);
				}
			}
		}
	});
}
