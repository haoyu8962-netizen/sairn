import { expect, type Locator, type Page, test } from "@playwright/test";
import { findLayoutIntegrityIssues } from "./layout-integrity";

/**
 * The phone TP/SL dialog, laid out with account data in every interface language (docs/layout-integrity.md, 手机弹窗表单).
 * The options next to each other keep clear of each other and stay in their place when one is ticked, every field row
 * shares the same edges, the dialog has one scroller between its title and its buttons, and nothing is cut off.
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
const MIN_TARGET = 44;

async function openTpSl(page: Page, locale: string, theme: "light" | "dark" = "light") {
	await page.goto(`/locale-dialogs.html?locale=${locale}&theme=${theme}`);
	await expect(page.locator("html")).toHaveAttribute("lang", locale);
	const collapsed = page.locator(`${CARD} button[aria-expanded="false"]`);
	await expect(page.locator(CARD).first()).toBeVisible();
	while ((await collapsed.count()) > 0) await collapsed.first().click({ position: { x: 8, y: 8 } });
	const trigger = page.locator(CARD).first().getByRole("button", { name: TP_SL_TRIGGER });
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
