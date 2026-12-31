import { expect, type Locator, type Page, test } from "@playwright/test";
import { findLayoutIntegrityIssues } from "./layout-integrity";

/**
 * Phone dialogs over the position list, laid out with account data in every interface language (docs/layout-integrity.md,
 * 手机弹窗表单). In the TP/SL dialog the options next to each other keep clear of each other and stay in their place when
 * one is ticked, every field row shares the same edges, the dialog has one scroller between its title and its buttons,
 * and nothing is cut off. The other dialogs are read for the same kind of defect: a title over the figures below it, a
 * control past the content column, buttons of one row with different widths, corners that differ from field to field.
 */

const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
/** Every language is read at the narrowest and a common phone; the shortest, longest and right-to-left ones everywhere. */
const PHONES = [
	{ width: 320, height: 568 },
	{ width: 393, height: 852 },
];
const OTHER_PHONES = [
	{ width: 375, height: 667 },
	{ width: 430, height: 932 },
	{ width: 844, height: 390 },
	// The widest window that still gets the sheet: `max-[1000px]:` ends just below it, `max-[1001px]:` covers it.
	{ width: 1000, height: 390 },
];
const EVERY_PHONE_LOCALES: readonly string[] = ["en", "zh", "ru", "ar"];
const STATES = [
	{ name: "default", amount: false, limit: false },
	{ name: "amount", amount: true, limit: false },
	{ name: "limit", amount: false, limit: true },
	{ name: "amount and limit", amount: true, limit: true },
] as const;
const CARD = '[data-panel="mobileAccount"] :is(article, [data-account-card])';
const TP_SL_TRIGGER = /TP\/SL|止盈止损|停利\/停損/;
const DESKTOP_TP_SL_TRIGGER = /^(?:Edit TP\/SL(?: for BTC-USDC)?|(?:(?:Add|Edit) )?TP\/SL for BTC)$/;
const DESKTOP_LIMIT_CLOSE_TRIGGER = /^Limit Close(?: BTC(?:-USDC)?)?$/;
const MIN_TARGET = 44;

async function openPositions(page: Page, locale: string) {
	await page.goto(`/locale-dialogs.html?locale=${locale}&theme=light`);
	await expect(page.locator("html")).toHaveAttribute("lang", locale);
	const collapsed = page.locator(`${CARD} button[aria-expanded="false"]`);
	await expect(page.locator(CARD).first()).toBeVisible();
	while ((await collapsed.count()) > 0) await collapsed.first().click({ position: { x: 8, y: 8 } });
	return page.locator(CARD);
}

async function openTpSl(page: Page, locale: string) {
	const cards = await openPositions(page, locale);
	const trigger = cards.first().getByRole("button", { name: TP_SL_TRIGGER });
	await expect(trigger).toHaveCount(1);
	await trigger.click();
	const dialog = page.getByRole("dialog");
	await expect(dialog).toBeVisible();
	await settle(page);
	return dialog;
}

/** Waits for the sheet's transition, the web fonts and two frames. */
async function settle(page: Page) {
	await page.evaluate(async () => {
		await document.fonts.ready;
		await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
	});
}

async function setOption(option: Locator, checked: boolean) {
	if (((await option.getAttribute("aria-checked")) === "true") === checked) return;
	await option.click();
	await expect(option).toHaveAttribute("aria-checked", String(checked));
}

/**
 * Runs in the page: geometry of the open dialog, in CSS pixels. The sheet grows upwards when a field appears, so the
 * place of the options is read relative to their row.
 */
function readForm(dialog: Element, minTarget: number) {
	const problems: string[] = [];
	const box = (element: Element) => element.getBoundingClientRect();
	const near = (a: number, b: number) => Math.abs(a - b) <= 0.6;
	const visible = (selector: string) => [...dialog.querySelectorAll(selector)].filter((element) => element.checkVisibility());
	const name = (element: Element) => element.getAttribute("aria-label") ?? element.textContent?.trim() ?? element.tagName;

	const scrollers = [dialog, ...dialog.querySelectorAll("*")].filter((element) => {
		const { overflowY } = getComputedStyle(element);
		return (overflowY === "auto" || overflowY === "scroll") && element.scrollHeight > element.clientHeight;
	});
	if (scrollers.includes(dialog)) problems.push(`the dialog itself scrolls ${dialog.scrollHeight - dialog.clientHeight}px`);
	if (scrollers.length > 1) problems.push(`${scrollers.length} nested scrollers`);
	if (dialog.scrollWidth > dialog.clientWidth) problems.push(`the dialog is ${dialog.scrollWidth - dialog.clientWidth}px too wide`);

	const options = visible('[role="checkbox"]').map((control) => {
		const label = control.closest("label");
		if (!label) throw new Error("An option has no label");
		const after = getComputedStyle(control, "::after");
		const centre = box(control);
		const reach = { x: Number.parseFloat(after.width) / 2, y: Number.parseFloat(after.height) / 2 };
		const [x, y] = [centre.left + centre.width / 2, centre.top + centre.height / 2];
		if (reach.y * 2 < minTarget) problems.push(`option «${name(label)}» is ${reach.y * 2}px tall`);
		const target = [box(label), new DOMRect(x - reach.x, y - reach.y, reach.x * 2, reach.y * 2)];
		return { label, control, target };
	});
	if (options.length !== 2) problems.push(`${options.length} options instead of 2`);
	for (const [index, first] of options.entries()) {
		for (const second of options.slice(index + 1)) {
			for (const a of first.target) {
				for (const b of second.target) {
					const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
					const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
					if (width > 0.1 && height > 0.1) problems.push(`the options share ${width.toFixed(1)}×${height.toFixed(1)}px`);
				}
			}
			const [a, b] = [box(first.label), box(second.label)];
			const gap = Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);
			if (gap < 8) problems.push(`the options are ${gap.toFixed(1)}px apart`);
		}
	}

	const buttons = visible("button").slice(-2);
	const heading = visible("h2")[0];
	for (const fixed of [heading, ...buttons]) {
		if (!fixed) {
			problems.push("the dialog has no title");
			continue;
		}
		const { top, bottom } = box(fixed);
		if (top < 0 || bottom > innerHeight) problems.push(`«${name(fixed)}» leaves the screen (${top.toFixed(0)}–${bottom.toFixed(0)})`);
	}

	const [start, end] = buttons.map(box).sort((a, b) => a.left - b.left);
	if (!start || !end) throw new Error("The dialog has no two footer buttons");
	const lefts = [start.left, end.left];
	const rights = [start.right, end.right];
	const frame = (input: Element) => {
		let element = input;
		while (element !== dialog && Number.parseFloat(getComputedStyle(element).borderTopWidth) === 0 && element.parentElement) {
			element = element.parentElement;
		}
		return element;
	};
	// The 64px percentage beside the amount slider is part of the slider's row, not a field of its own.
	const fields = visible("input:not([type=checkbox], [type=range])")
		.map((input) => ({ input, frame: frame(input) }))
		.filter((field) => field.frame !== dialog && box(field.frame).width > 80);
	let named = 0;
	for (const { input, frame } of fields) {
		const { left, right, height } = box(frame);
		if (!lefts.some((edge) => near(edge, left))) problems.push(`field «${name(input)}» starts at ${left.toFixed(1)}`);
		if (!rights.some((edge) => near(edge, right))) problems.push(`field «${name(input)}» ends at ${right.toFixed(1)}`);
		if (height < minTarget) problems.push(`field «${name(input)}» is ${height}px tall`);
		const labelled = [...((input as HTMLInputElement).labels ?? [])].some((label) => label.checkVisibility() && label.textContent?.trim());
		if (labelled) named += 1;
		if (getComputedStyle(input).fontSize !== "16px") problems.push(`field «${name(input)}» is ${getComputedStyle(input).fontSize}`);
	}
	const radii = new Set(fields.map((field) => getComputedStyle(field.frame).borderTopLeftRadius));
	if (radii.size > 1) problems.push(`fields have corners of ${[...radii].join(" and ")}`);
	const rtl = getComputedStyle(dialog).direction === "rtl";
	for (const { input } of fields) {
		const { textAlign, direction } = getComputedStyle(input);
		const side = textAlign === "start" ? (direction === "rtl" ? "right" : "left") : textAlign;
		if (side !== (rtl ? "right" : "left")) problems.push(`field «${name(input)}» is aligned to the ${side}`);
	}
	for (const { control } of options) {
		const edge = rtl ? box(control).right : box(control).left;
		if (!(rtl ? rights : lefts).some((column) => near(column, edge))) problems.push(`an option starts at ${edge.toFixed(1)}`);
	}

	const shortcuts = visible("button").filter((button) => /^\d+\s?%$/.test(button.textContent?.replace(/[\u200e\u200f\u2066-\u2069]/g, "").trim() ?? ""));
	for (let row = 0; row * 4 < shortcuts.length; row += 1) {
		const cells = shortcuts.slice(row * 4, row * 4 + 4).map(box);
		const [left, right] = [Math.min(...cells.map((cell) => cell.left)), Math.max(...cells.map((cell) => cell.right))];
		if (!near(left, start.left) || !near(right, end.right)) problems.push(`shortcuts span ${left.toFixed(1)}–${right.toFixed(1)}`);
	}
	for (const shortcut of shortcuts) {
		const after = getComputedStyle(shortcut, "::after");
		const height = after.content === "none" ? box(shortcut).height : Number.parseFloat(after.height);
		if (height < minTarget) problems.push(`shortcut «${name(shortcut)}» is ${height}px tall`);
	}

	const form = options[0]?.label.closest("div")?.getBoundingClientRect();
	return {
		problems,
		fields: fields.length,
		named,
		shortcuts: shortcuts.length,
		options: options.map(({ control }) => [box(control).left, box(control).top - (form?.top ?? 0)].map(Math.round).join(",")),
	};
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

for (const locale of LOCALES) {
	test(`the phone TP/SL form keeps its fields and options in line in ${locale}`, async ({ page }) => {
		const viewports = EVERY_PHONE_LOCALES.includes(locale) ? [...PHONES, ...OTHER_PHONES] : PHONES;
		await page.setViewportSize(PHONES[0]);
		const dialog = await openTpSl(page, locale);
		const [amount, limit] = [dialog.getByRole("checkbox").nth(0), dialog.getByRole("checkbox").nth(1)];
		const problems: string[] = [];
		for (const viewport of viewports) {
			await page.setViewportSize(viewport);
			let resting: string[] | undefined;
			for (const state of STATES) {
				await setOption(amount, state.amount);
				await setOption(limit, state.limit);
				await settle(page);
				const reading = await dialog.evaluate(readForm, MIN_TARGET);
				const where = `${viewport.width}×${viewport.height}, ${state.name}`;
				for (const problem of reading.problems) problems.push(`${where}: ${problem}`);
				resting ??= reading.options;
				if (reading.options.join(" ") !== resting.join(" ")) problems.push(`${where}: the options moved to ${reading.options.join(" ")}`);
				if (reading.fields !== 4 + Number(state.amount) + 2 * Number(state.limit)) problems.push(`${where}: ${reading.fields} fields`);
				if (reading.named !== 2 + 2 * Number(state.limit)) problems.push(`${where}: ${reading.named} fields have a visible label`);
				if (reading.shortcuts !== 8) problems.push(`${where}: ${reading.shortcuts} shortcuts`);
				for (const issue of await findLayoutIntegrityIssues(page, { root: '[role="dialog"]' })) {
					problems.push(`${where}: ${issue.kind} ${issue.path}`);
				}
			}
		}
		expect(problems).toEqual([]);
	});
}

for (const viewport of [PHONES[1], OTHER_PHONES[1], { width: 1000, height: 900 }, { width: 1440, height: 1200 }]) {
	test(`the TP/SL amount slider stays under the pointer down to zero at ${viewport.width}×${viewport.height}`, async ({ page }) => {
		await page.setViewportSize(viewport);
		const dialog = viewport.width > 1000 ? await openDesktopPosition(page, DESKTOP_TP_SL_TRIGGER) : await openTpSl(page, "en");
		await setOption(dialog.getByRole("checkbox").nth(0), true);
		await settle(page);
		const slider = dialog.locator("[data-trade-slider-control]");
		const percent = slider.locator("input[type=range]");
		const message = dialog.getByText(/^Amount must be greater than zero/);
		await slider.scrollIntoViewIfNeeded();

		/** Drags to each share of the track with the button held and returns every position the slider was painted at. */
		const drag = async (stops: readonly { share: number; value: RegExp }[]) => {
			const box = await slider.boundingBox();
			const thumb = await slider.locator("[data-trade-slider-thumb]").boundingBox();
			if (!box || !thumb) throw new Error("The slider is not visible");
			const y = box.y + box.height / 2;
			const stop = await watchTop(slider);
			await page.mouse.move(thumb.x + thumb.width / 2, y);
			await page.mouse.down();
			for (const { share, value } of stops) {
				await page.mouse.move(box.x + box.width * share, y, { steps: 5 });
				await expect(percent).toHaveValue(value);
				await settle(page);
			}
			const tops = await stop();
			const shown = await message.isVisible();
			await page.mouse.up();
			await settle(page);
			return { positions: tops.length, shown };
		};

		const [left, right] = [-0.02, 0.5];
		const down = await drag([
			{ share: right, value: /^[1-9]\d?$/ },
			{ share: left, value: /^0$/ },
			{ share: right, value: /^[1-9]\d?$/ },
			{ share: left, value: /^0$/ },
		]);
		expect(down).toEqual({ positions: 1, shown: false });
		await expect(message).toBeVisible();

		const up = await drag([{ share: right, value: /^[1-9]\d?$/ }]);
		expect(up).toEqual({ positions: 1, shown: true });
		await expect(message).toHaveCount(0);
	});
}

/** Records every vertical position an element is painted at until the returned reader is called. */
async function watchTop(target: Locator) {
	await target.evaluate((element) => {
		const tops = new Set<number>();
		const read = () => {
			tops.add(Math.round(element.getBoundingClientRect().top * 10) / 10);
			frame = requestAnimationFrame(read);
		};
		let frame = requestAnimationFrame(read);
		(window as unknown as { stopReading: () => number[] }).stopReading = () => {
			cancelAnimationFrame(frame);
			return [...tops];
		};
	});
	return () => target.page().evaluate(() => (window as unknown as { stopReading: () => number[] }).stopReading());
}

async function openDesktopPosition(page: Page, trigger: RegExp, locale = "en") {
	await page.goto(`/locale-dialogs.html?locale=${locale}&theme=light`);
	await page.locator('[data-panel="accountTable"]').getByRole("button", { name: trigger }).first().click();
	const dialog = page.getByRole("dialog");
	await expect(dialog).toBeVisible();
	await settle(page);
	return dialog;
}

test("the desktop Limit Close dialog closes on the first press and asks for a price only after one", async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	let dialog = await openDesktopPosition(page, DESKTOP_LIMIT_CLOSE_TRIGGER);
	const message = page.getByText("Enter limit price", { exact: true });
	await expect(dialog.locator('input[id^="position-limit-close-price"]')).toBeFocused();
	const close = await dialog.getByRole("button", { name: "Close", exact: true }).boundingBox();
	if (!close) throw new Error("The close button is not visible");
	await page.mouse.move(close.x + close.width / 2, close.y + close.height / 2);
	await page.mouse.down();
	await settle(page);
	await page.mouse.up();
	await expect(dialog).toHaveCount(0);

	dialog = await openDesktopPosition(page, DESKTOP_LIMIT_CLOSE_TRIGGER);
	const slider = dialog.locator("[data-trade-slider-control]");
	const box = await slider.boundingBox();
	if (!box) throw new Error("The slider is not visible");
	const y = box.y + box.height / 2;
	const stop = await watchTop(slider);
	await page.mouse.move(box.x + box.width * 0.98, y);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2, y, { steps: 5 });
	await settle(page);
	expect(await stop()).toHaveLength(1);
	await expect(message).toHaveCount(0);
	await page.mouse.up();
	await expect(message).toBeVisible();

	dialog = await openDesktopPosition(page, DESKTOP_LIMIT_CLOSE_TRIGGER);
	await page.keyboard.press("Tab");
	await expect(message).toBeVisible();
});

test("the desktop Limit Close dialog still asks for a price after its text was dragged away", async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	const dialog = await openDesktopPosition(page, DESKTOP_LIMIT_CLOSE_TRIGGER);
	const price = dialog.locator('input[id^="position-limit-close-price"]');
	await price.fill("12345");
	await price.selectText();
	await page.evaluate(() => {
		const seen: string[] = [];
		Object.assign(window, { __dragEvents: seen });
		for (const type of ["dragstart", "pointercancel", "mouseup"]) window.addEventListener(type, () => seen.push(type), true);
	});
	const box = await price.boundingBox();
	if (!box) throw new Error("The price field is not visible");
	await page.mouse.move(box.x + 30, box.y + box.height / 2);
	await page.mouse.down();
	// Chromium on macOS drags a selection only after the button has been held for 150ms.
	await page.waitForTimeout(250);
	await page.mouse.move(box.x + 30, box.y - 60, { steps: 8 });
	await page.mouse.up();
	expect(await page.evaluate(() => Reflect.get(window, "__dragEvents"))).toEqual(["dragstart", "pointercancel"]);
	await price.focus();
	await price.fill("");
	await page.keyboard.press("Tab");
	await expect(price).not.toBeFocused();
	await expect(page.getByText("Enter limit price", { exact: true })).toBeVisible();
});

test("the desktop TP/SL dialog scrolls only its fields and aligns every number alike in Arabic", async ({ page }) => {
	for (const viewport of [
		{ width: 1440, height: 600 },
		{ width: 1001, height: 700 },
	]) {
		await page.setViewportSize(viewport);
		const dialog = await openDesktopPosition(page, DESKTOP_TP_SL_TRIGGER);
		const blank = await dialog.evaluate((element) => element.scrollHeight - element.clientHeight);
		expect(blank, `${viewport.width}×${viewport.height}`).toBe(0);
	}
	await page.setViewportSize({ width: 1440, height: 900 });
	const dialog = await openDesktopPosition(page, TP_SL_TRIGGER, "ar");
	await setOption(dialog.getByRole("checkbox"), true);
	const sides = await dialog.locator("input:not([type=range], [type=checkbox])").evaluateAll((inputs) =>
		inputs
			.filter((input) => input.checkVisibility() && (input as HTMLElement).offsetWidth > 1)
			.map((input) => {
				const { direction, textAlign } = getComputedStyle(input);
				return textAlign === "start" ? (direction === "rtl" ? "right" : "left") : textAlign;
			}),
	);
	expect(sides).toHaveLength(8);
	expect(new Set(sides)).toEqual(new Set(["right"]));
});

test("the desktop leverage buttons share one width and the swap button clears the text around it", async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	for (const locale of ["en", "ru", "ar"]) {
		await page.goto(`/locale-dialogs.html?locale=${locale}&theme=light`);
		await page.getByRole("button", { name: "Open leverage", exact: true }).click();
		const dialog = page.getByRole("dialog");
		await expect(dialog).toBeVisible();
		await settle(page);
		const widths = await dialog.locator("button.min-h-10").evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().width));
		expect(widths, locale).toHaveLength(2);
		expect(Math.abs(widths[0] - widths[1]), locale).toBeLessThan(0.5);

		await page.goto(`/locale-dialogs.html?locale=${locale}&theme=light`);
		await page.getByRole("button", { name: "Open swap", exact: true }).click();
		await expect(dialog).toBeVisible();
		await settle(page);
		const swap = await dialog.evaluate((element) => {
			const flip = [...element.querySelectorAll("button")].find((button) => button.matches(".size-8.rounded-full"));
			const icon = flip?.querySelector("svg")?.getBoundingClientRect();
			if (!flip || !icon) throw new Error("The swap direction button is missing");
			const circle = flip.getBoundingClientRect();
			const touching = [...element.querySelectorAll("input, button, span")]
				.filter((other) => !flip.contains(other) && !other.contains(flip) && other.checkVisibility() && !other.matches(".sr-only"))
				.filter((other) => {
					const box = other.getBoundingClientRect();
					const clear = 3;
					return (
						box.width > 1 &&
						box.left < circle.right &&
						box.right > circle.left &&
						box.top < circle.bottom + clear &&
						box.bottom > circle.top - clear
					);
				})
				.map((other) => other.textContent || other.tagName);
			return { icon: [icon.width, icon.height], touching };
		});
		expect(swap, locale).toEqual({ icon: [14, 14], touching: [] });
	}
});

/** Runs in the page: the Market Close dialog, whose title, figures and option share one content column. */
function readMarketClose(dialog: Element) {
	const problems: string[] = [];
	const box = (element: Element) => element.getBoundingClientRect();
	const text = (element: Element) => {
		const range = document.createRange();
		range.selectNodeContents(element);
		return range.getBoundingClientRect();
	};
	const [title, symbol] = dialog.querySelector("h2")?.children ?? [];
	const summary = dialog.querySelector('[data-testid="position-market-close-summary"]')?.firstElementChild;
	const option = [...dialog.querySelectorAll("label")].find((label) => label.querySelector('[role="checkbox"]'));
	if (!title || !symbol || !summary || !option) throw new Error("The dialog is not the Market Close dialog");
	const column = box(summary);
	const rtl = getComputedStyle(dialog).direction === "rtl";
	if (symbol.scrollWidth > symbol.clientWidth) problems.push(`the symbol is cut to ${symbol.clientWidth}px`);
	const overlap = Math.max(text(title).bottom, box(symbol).bottom) - column.top;
	if (overlap > 0) problems.push(`the title reaches ${overlap.toFixed(1)}px into the figures`);
	const { left, right } = box(option);
	if (left < column.left - 0.6 || right > column.right + 0.6) {
		problems.push(`the option spans ${left.toFixed(1)}–${right.toFixed(1)}`);
	}
	const figures = [...summary.children];
	const last = figures.at(-1);
	if (figures.length !== 4 || !last) throw new Error("The summary has no four figures");
	for (const span of [...last.children].map(text)) {
		const gap = rtl ? span.left - column.left : column.right - span.right;
		if (Math.abs(gap) > 1) problems.push(`the estimated PnL ends ${gap.toFixed(1)}px from the column`);
	}
	return problems;
}

for (const locale of LOCALES) {
	test(`the phone position actions and the Market Close dialog stay in line in ${locale}`, async ({ page }) => {
		const problems: string[] = [];
		await page.setViewportSize(PHONES[0]);
		const cards = await openPositions(page, locale);
		await settle(page);
		for (const { width, height } of [PHONES[0], OTHER_PHONES[0]]) {
			await page.setViewportSize({ width, height });
			const boxes = await cards
				.first()
				.getByRole("button")
				.evaluateAll((nodes) => nodes.slice(-3).map((node) => node.getBoundingClientRect().toJSON()));
			const tops = boxes.map((box) => Math.round(box.top));
			if (new Set(tops).size !== 1) problems.push(`${width}: the actions start at ${tops.join(", ")}`);
			if (boxes.some((box) => box.left < 14 || box.right > width - 14)) problems.push(`${width}: an action leaves the card`);
			if (boxes.some((box) => box.height !== MIN_TARGET)) problems.push(`${width}: an action is not ${MIN_TARGET}px tall`);
		}

		const dialog = page.getByRole("dialog");
		// The fixture keeps one Market Close session per page load, so it opens the position with the longest symbol.
		await page.setViewportSize(PHONES[0]);
		await cards.nth(2).getByRole("button").nth(-2).click();
		await expect(dialog).toBeVisible();
		for (const viewport of PHONES) {
			await page.setViewportSize(viewport);
			await settle(page);
			for (const problem of await dialog.evaluate(readMarketClose)) {
				problems.push(`${viewport.width}, market close: ${problem}`);
			}
		}
		expect(problems).toEqual([]);
	});
}

test("the phone isolated margin dialog gives its controls one corner size", async ({ page }) => {
	await page.setViewportSize(PHONES[1]);
	const cards = await openPositions(page, "en");
	await cards.getByRole("button", { name: /^Adjust isolated margin/ }).first().click();
	const dialog = page.getByRole("dialog");
	await expect(dialog.getByRole("tablist")).toHaveCount(2);
	await settle(page);
	const radii = await dialog.evaluate((element) => {
		const segments = [...element.querySelectorAll('[role="tablist"], [role="tablist"] > *')];
		const buttons = [...element.querySelectorAll("button:not([role=tab])")].slice(-2);
		const field = element.querySelector('input[inputmode="decimal"]');
		if (!field) throw new Error("The dialog has no amount field");
		return [...segments, ...buttons, field].map((control) => getComputedStyle(control).borderTopLeftRadius);
	});
	expect(radii.length).toBeGreaterThanOrEqual(9);
	expect([...new Set(radii)]).toEqual(["10px"]);
});
