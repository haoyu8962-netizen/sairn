import { writeFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { ACCOUNT_TABLES_NOW } from "./account-tables-clock";
import { findLayoutIntegrityIssues, type LayoutIntegrityFinding } from "./layout-integrity";

/**
 * Dialogs and menus with account data in every interface language (docs/layout-integrity.md). The fixture renders
 * the real positions panel (desktop) or phone account view over the account-tables data, the real position dialog
 * host and Market Close dialog, and the leverage, margin mode, transfer, send, deposit and withdraw dialogs. English is
 * read first; every other language is compared with it element by element (`anchor`): a finding English shares is an
 * existing limitation (EN_PENDING), a finding only the language has is new (LOCALE_ONLY_PENDING).
 */

const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
type Locale = (typeof LOCALES)[number];
const WIDTHS = [1440, 390] as const;
type Width = (typeof WIDTHS)[number];

const SCAN = "[data-locale-scan]";
const PHONE_CARD = ":is(article, [data-account-card])";

/**
 * Position controls (desktop row, phone card), found in English by accessible name or text; other languages reuse
 * the same element position, since the same data renders the same element tree.
 */
const ROW_DIALOGS = [
	{ name: "tpsl", label: /^(?:Edit TP\/SL(?: for BTC-USDC)?|(?:(?:Add|Edit) )?TP\/SL for BTC)$/ },
	{ name: "limit-close", label: /^Limit Close(?: BTC(?:-USDC)?)?$/ },
	{ name: "market-close", label: /^Market Close(?: BTC(?:-USDC)?)?$/ },
	{ name: "reverse", label: /^Reverse(?: Position| BTC(?:-USDC)? position)$/ },
	{ name: "isolated-margin", label: /^(?:Adjust Margin|Adjust isolated margin for .+)$/ },
	{ name: "pnl-share", label: /^Share PNL for BTC(?:-USDC)?$/ },
] as const;

/** Dialogs the fixture opens with its own (untranslated) controls. */
const FIXTURE_DIALOGS = [
	{ name: "leverage", button: "Open leverage" },
	{ name: "margin-mode", button: "Open margin mode" },
	{ name: "transfer", button: "Open transfer" },
	{ name: "send", button: "Open send" },
	{ name: "deposit", button: "Open deposit" },
	{ name: "withdraw", button: "Open withdraw" },
] as const;

/** Account tabs whose toolbar filters and menus are opened. */
const MENU_TABS = ["positions", "orders", "history", "funding", "orders-history"] as const;
/** Tabs that must have produced at least one menu reading (the others may have none at that width). */
const MENU_REQUIRED: Record<Width, readonly (typeof MENU_TABS)[number][]> = {
	1440: ["positions", "orders", "orders-history"],
	390: ["positions", "orders", "history"],
};

/** Cut-off text English already shows, per width, as `surface kind region «field» ×count`. */
const EN_PENDING: Record<Width, readonly string[]> = {
	1440: [],
	390: [],
};

/** Findings only a language has, per language and width. */
const LOCALE_ONLY_PENDING: Partial<Record<Locale, Partial<Record<Width, readonly string[]>>>> = {};

type SurfaceFinding = LayoutIntegrityFinding & { surface: string };

function isDesktop(width: number) {
	return width > 1000;
}

function accountRoot(width: number) {
	return isDesktop(width) ? '[data-panel="accountTable"]' : '[data-panel="mobileAccount"]';
}

async function closePopups(page: Page) {
	for (let attempt = 0; attempt < 3; attempt += 1) {
		const open = await page.evaluate(
			() =>
				[...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"], [role="alertdialog"]')].some(
					(element) => element.checkVisibility(),
				) || !!document.querySelector("[data-base-ui-inert]"),
		);
		if (!open) return;
		await page.keyboard.press("Escape");
		await page.waitForTimeout(300);
	}
	await page.waitForFunction(
		() =>
			![...document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"], [role="alertdialog"]')].some(
				(element) => element.checkVisibility(),
			) && !document.querySelector("[data-base-ui-inert]"),
	);
}

/** Marks the visible popup (the last one opened) for the probe once its enter transition has finished. */
async function markPopup(page: Page, roles: string) {
	const popup = page.locator(roles.split(",").map((role) => `[role="${role.trim()}"]:visible`).join(", ")).last();
	await expect(popup).toBeVisible();
	await expect(popup).toHaveCSS("opacity", "1");
	await page.evaluate(async () => {
		await document.fonts.ready;
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
	});
	await page.waitForTimeout(250);
	await popup.evaluate((element) => element.setAttribute("data-locale-scan", ""));
}

interface Reading {
	findings: SurfaceFinding[];
	/** Text of every scanned surface, so a language can be checked against English and an empty scan fails. */
	texts: Record<string, string>;
	/** Border of the PNL share popup and the gap of its price row, read from the open dialog. */
	shareChrome?: { borderWidths: string; priceGap: string };
}

/** The share popup is a transparent box around the card: it draws no border, and its price row keeps its gap. */
function readShareChrome() {
	const popup = document.querySelector('[data-testid="position-pnl-share-modal"]');
	const prices = popup?.querySelector('[data-slot="position-share-prices"]');
	if (!popup || !prices) throw new Error("The PNL share dialog is not open");
	const style = getComputedStyle(popup);
	return {
		borderWidths: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].join(" "),
		priceGap: getComputedStyle(prices).columnGap,
	};
}

async function scan(page: Page, surface: string, reading: Reading) {
	const text = await page.locator(SCAN).innerText();
	if (text.trim().length === 0) throw new Error(`${surface} rendered no text`);
	reading.texts[surface] = text.trim();
	const findings = reading.findings;
	for (const finding of await findLayoutIntegrityIssues(page, { root: SCAN })) findings.push({ ...finding, surface });
	await page.evaluate(() => {
		for (const element of document.querySelectorAll("[data-locale-scan]")) element.removeAttribute("data-locale-scan");
	});
}

async function openTab(page: Page, width: number, tab: string) {
	const control = page.locator(
		isDesktop(width) ? `[data-positions-tab="${tab}"]` : `[data-mobile-account-tab="${tab}"]`,
	);
	await control.click();
	await expect(control).toHaveAttribute("aria-selected", "true");
	await expect(page.locator(`${accountRoot(width)} [role="tabpanel"]:visible`).first().getByText("SMALL2000").first()).toBeVisible();
	await expect(page.locator(`${accountRoot(width)} [aria-busy="true"]`)).toHaveCount(0);
}

async function expandCards(page: Page, width: number) {
	if (isDesktop(width)) return;
	const collapsed = page.locator(`${accountRoot(width)} ${PHONE_CARD} button[aria-expanded="false"]`);
	// A phone position card's share button sits right after its PnL, and its 44px hit area may cover the middle of the
	// card's disclosure button (docs/mobile-positions-one-row-spec.md §3.1), so the press goes to the padding at the
	// button's top-left corner, which no control of any card covers in either direction.
	while ((await collapsed.count()) > 0) await collapsed.first().click({ position: { x: 8, y: 8 } });
}

/** Index of each row control among the account root's buttons, read in English. */
function rowControlIndices({ root, labels }: { root: string; labels: { name: string; source: string }[] }) {
	const buttons = [...document.querySelectorAll(`${root} button`)].filter((button) => button.checkVisibility());
	return Object.fromEntries(
		labels.map(({ name, source }) => {
			const pattern = new RegExp(source);
			return [
				name,
				buttons.findIndex((button) => pattern.test(button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "")),
			];
		}),
	);
}

/** Toolbar menu triggers of the open tab (outside table rows and phone cards), as indices among visible popup triggers. */
function toolbarTriggers({ root, card }: { root: string; card: string }) {
	const triggers = [...document.querySelectorAll(`${root} [aria-haspopup]`)].filter((element) => element.checkVisibility());
	return triggers.flatMap((element, index) => (element.closest(`tbody, ${card}`) ? [] : [index]));
}

async function readLocale(page: Page, width: Width, locale: Locale, rowIndices: Record<string, number>) {
	await page.goto(`/locale-dialogs.html?locale=${locale}`);
	await expect(page.locator("html")).toHaveAttribute("lang", locale);
	const root = accountRoot(width);
	const reading: Reading = { findings: [], texts: {} };
	await openTab(page, width, "positions");
	await expect(page.locator(root).getByText("SMALL2000").first()).toBeVisible();
	await expandCards(page, width);
	const buttons = page.locator(`${root} button:visible`);
	for (const { name } of ROW_DIALOGS) {
		const index = rowIndices[name];
		if (index === undefined || index < 0) throw new Error(`No ${name} control at ${width}px`);
		await buttons.nth(index).scrollIntoViewIfNeeded();
		await buttons.nth(index).click();
		// The share dialog's code loads on demand, so a cold open shows a loading shell first.
		if (name === "pnl-share") await expect(page.getByTestId("position-pnl-share-modal")).toBeVisible();
		await markPopup(page, "dialog");
		await scan(page, name, reading);
		if (name === "pnl-share") reading.shareChrome = await page.evaluate(readShareChrome);
		await closePopups(page);
	}
	for (const { name, button } of FIXTURE_DIALOGS) {
		await page.getByRole("button", { name: button, exact: true }).click();
		await markPopup(page, "dialog");
		await scan(page, name, reading);
		await closePopups(page);
	}
	for (const tab of MENU_TABS) {
		await openTab(page, width, tab);
		const indices = await page.evaluate(toolbarTriggers, { root, card: PHONE_CARD });
		const triggers = page.locator(`${root} [aria-haspopup]:visible`);
		for (const [position, index] of indices.entries()) {
			const trigger = triggers.nth(index);
			if (await trigger.isDisabled()) continue;
			await trigger.click();
			await markPopup(page, "menu, listbox, dialog");
			await scan(page, `${tab}-menu-${position}`, reading);
			await closePopups(page);
		}
	}
	return reading;
}

function key(finding: SurfaceFinding) {
	return `${finding.surface} ${finding.kind} ${finding.anchor}`;
}

function summarize(findings: readonly SurfaceFinding[]) {
	const counts = new Map<string, number>();
	for (const finding of findings) {
		const [region, field] = finding.path.split(" › ");
		const label = `${finding.surface} ${finding.kind} ${region} ${field?.startsWith("«") ? field : ""}`.trim();
		counts.set(label, (counts.get(label) ?? 0) + 1);
	}
	return [...counts].map(([label, count]) => `${label} ×${count}`).sort();
}

test.beforeEach(async ({ page }) => {
	page.on("pageerror", (error) => {
		throw error;
	});
	await page.addInitScript(installTextReader);
	await page.route(
		(url) => !["127.0.0.1", "localhost"].includes(url.hostname),
		async (route) => {
			const url = new URL(route.request().url());
			if (url.hostname === "app.hyperliquid.xyz" && url.pathname.startsWith("/coins/")) {
				await route.fulfill({
					contentType: "image/svg+xml",
					body: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#888"/></svg>`,
				});
				return;
			}
			await route.abort();
		},
	);
});

for (const width of WIDTHS) {
	test(`dialogs and menus show their text in full in every language at ${width}px`, async ({ page }, testInfo) => {
		await page.setViewportSize({ width, height: isDesktop(width) ? 900 : 844 });
		await page.goto("/locale-dialogs.html?locale=en");
		await openTab(page, width, "positions");
		await expect(page.locator(accountRoot(width)).getByText("SMALL2000").first()).toBeVisible();
		await expandCards(page, width);
		const rowIndices = await page.evaluate(rowControlIndices, {
			root: accountRoot(width),
			labels: ROW_DIALOGS.map(({ name, label }) => ({ name, source: label.source })),
		});
		const englishReading = await readLocale(page, width, "en", rowIndices);
		const english = englishReading.findings;
		const surfaces = Object.keys(englishReading.texts);
		for (const { name } of [...ROW_DIALOGS, ...FIXTURE_DIALOGS]) expect(surfaces).toContain(name);
		for (const tab of MENU_REQUIRED[width]) expect(surfaces.some((surface) => surface.startsWith(`${tab}-menu-`)), tab).toBe(true);
		const shareChrome = { borderWidths: "0px 0px 0px 0px", priceGap: isDesktop(width) ? "16px" : "18px" };
		expect(englishReading.shareChrome).toEqual(shareChrome);
		const englishKeys = new Set(english.map(key));
		const report: Record<string, unknown> = { surfaces, en: english };
		const localeOnly: Record<string, string[]> = {};
		for (const locale of LOCALES.slice(1)) {
			const localeReading = await readLocale(page, width, locale, rowIndices);
			expect(Object.keys(localeReading.texts), `${locale} scans the same surfaces`).toEqual(surfaces);
			expect(localeReading.shareChrome, `${locale} share popup`).toEqual(shareChrome);
			for (const surface of ["market-close", "tpsl", "leverage", "transfer"]) {
				expect(localeReading.texts[surface], `${locale} ${surface} is translated`).not.toBe(englishReading.texts[surface]);
			}
			const findings = localeReading.findings;
			const own = findings.filter((finding) => !englishKeys.has(key(finding)));
			report[locale] = own;
			const summary = summarize(own);
			if (summary.length > 0) localeOnly[locale] = summary;
		}
		const path = testInfo.outputPath(`locale-dialogs-${width}.json`);
		await writeFile(path, JSON.stringify(report, null, "\t"));
		await testInfo.attach(`locale-dialogs-${width}.json`, { path, contentType: "application/json" });
		expect(summarize(english)).toEqual(EN_PENDING[width]);
		const expected = Object.fromEntries(
			Object.entries(LOCALE_ONLY_PENDING).flatMap(([locale, widths]) =>
				widths?.[width]?.length ? [[locale, [...widths[width]]]] : [],
			),
		);
		expect(localeOnly).toEqual(expected);
	});
}

for (const width of WIDTHS) {
	test(`the PNL share dialog loads on intent and opens over a slow download at ${width}px`, async ({ page }) => {
		let requests = 0;
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route(/\/position-pnl-share-modal\.tsx/, async (route) => {
			requests += 1;
			await held;
			await route.continue();
		});
		await page.setViewportSize({ width, height: isDesktop(width) ? 900 : 844 });
		await page.goto("/locale-dialogs.html?locale=en");
		await openTab(page, width, "positions");
		const share = page.locator(accountRoot(width)).getByRole("button", { name: /^Share PNL for BTC(?:-USDC)?$/ });
		const dialog = page.getByTestId("position-pnl-share-modal");
		const loading = page.getByTestId("lazy-dialog-loading-fallback");
		expect(requests).toBe(0);
		await share.hover();
		await expect.poll(() => requests).toBe(1);
		await expect(loading).toHaveCount(0);

		await share.click();
		await expect(loading).toBeVisible();
		release();
		await expect(dialog).toBeVisible();
		await expect(loading).toHaveCount(0);
		await dialog.getByRole("button", { name: "Close", exact: true }).click();
		await expect(dialog).toHaveCount(0);

		await share.click();
		await expect(dialog).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(dialog).toHaveCount(0);
		expect(requests).toBe(1);
	});
}

/**
 * Reverse confirmation (docs/confirmation-surfaces.md, 2026-12-07). Both sides are read: Long → Short (BTC) and
 * Short → Long (kPEPE). The button takes the buy or sell colour of the side it opens. Every state (rest, hover,
 * press) is read as a contrast ratio: the computed fill and text, composited over the dialog surface, then faded by
 * the product of the opacities of the button and every ancestor. A desktop (≥ 1001px) enabled press is never
 * lighter than its hover and, in the light theme, never below the baseline 4.398:1; a disabled button never falls
 * below the baseline at rest (light 3.780:1; dark 8.266:1 by floating-point compositing, read back as 8.235:1
 * through the same canvas method, which the assertion uses) in any state. The three changed-target notices (size,
 * side, position closed) and the liquidation note are both on top at nine points on first screen, meaning after the
 * enter transition and without scrolling the dialog. The theme comes from the real settings store (`?theme=`), and
 * every cell first checks the root class and the dialog surface colour. Chromium, script-changed data, Playwright
 * protocol hover and mouse down; the confirm button is never clicked.
 */
const REVERSE_LOCALES = ["en", "ar", "ru"] as const;
const REVERSE_THEMES = ["dark", "light"] as const;
const REVERSE_WIDTHS = [
	{ width: 1440, height: 900 },
	{ width: 1100, height: 900 },
	{ width: 1001, height: 900 },
	{ width: 390, height: 844 },
] as const;
const REVERSE_SIDES = [
	{ side: "long", coin: "BTC", label: /^Reverse(?: Position| BTC(?:-USDC)? position)$/, fill: "bg-trading-panel-error-fill", change: { szi: "1.5" } },
	{ side: "short", coin: "kPEPE", label: /^Reverse(?: kPEPE(?:-USDC)? position)$/, fill: "bg-trading-panel-success-fill", change: { szi: "-1" } },
] as const;
/** The changed-target notices, applied to the BTC long one after another; the position is removed last. */
const REVERSE_NOTICES = [
	["size", { szi: "1.5" }],
	["side", { szi: "-12.34567" }],
	["closed", null],
] as const;
/** Baseline contrast (35cb02cbd, 1001px, read with this canvas compositing): a light enabled press, and a disabled button at rest. */
const BASELINE_LIGHT_ENABLED_PRESS = 4.398;
const BASELINE_DISABLED_REST = { light: 3.78, dark: 8.235 } as const;

/** A utility class's resolved background colour in the current theme, read from a probe element. */
function resolvedBackground(className: string) {
	const probe = document.createElement("div");
	probe.className = className;
	document.body.append(probe);
	const colour = getComputedStyle(probe).backgroundColor;
	probe.remove();
	return colour;
}

/**
 * The lowest effective glyph alpha a text that must be read may have: the computed `-webkit-text-fill-color` alpha
 * (it equals `color` unless set) times the opacity product from the text's parent up. The faintest text colour the
 * terminal uses has an alpha of 0.6–0.78, so 0.5 sits below every real token and far above a transparent or faded
 * fill (the same 0.5 as batch 2, applied here to the one composed number).
 */
const LEGIBLE_TEXT_MINIMUM = 0.5;

interface TextReading {
	problems: string[];
	outsideScroller: string[];
	paint: number;
	paintShown: number;
}

/**
 * The one text-level reading used for every text that must be read in these dialogs (each Swap warning, the reverse
 * notice and the liquidation note), installed into the page as `window.__readText(subject)`. A conservative,
 * style-level check, not a pixel proof (docs/confirmation-surfaces.md lists what it covers and what it does not):
 * for each text node, from its own parent up to the root element, it fails on a computed `visibility` other than
 * `visible`, any `filter` or `clip-path` other than `none` and any `mix-blend-mode` other than `normal` (also ones
 * that would leave the text visible, a deliberate cost). From the same parent up to, not including, `body` (the scroll
 * lock clips it; `body` and the root element are not read for these) it fails on a line clamp or ellipsis, content
 * overflowing a clipping axis of an element inside the subject (`scrollWidth/Height > clientWidth/Height + 1`, a 1px
 * tolerance), a non-zero `overflow-clip-margin` on an axis it reads as `hidden` / `clip` (not supported), and a
 * character Range more than 0.5px outside the padding box of an ancestor that clips it on that axis; a Range outside
 * the padding box of a scrolling ancestor (`auto` / `scroll`) is reported apart in `outsideScroller`. `paint` is the
 * lowest glyph fill alpha times opacity product over the text, compared unrounded; `paintShown` is the same number
 * rounded to three decimals, for messages only.
 */
function installTextReader() {
	const canvas = document.createElement("canvas");
	canvas.width = 1;
	canvas.height = 1;
	const alpha = (css: string) => {
		const context = canvas.getContext("2d", { willReadFrequently: true });
		if (!context) throw new Error("No canvas");
		context.clearRect(0, 0, 1, 1);
		context.fillStyle = "#000";
		context.fillStyle = css;
		context.fillRect(0, 0, 1, 1);
		return context.getImageData(0, 0, 1, 1).data[3] / 255;
	};
	const round = (value: number) => Math.round(value * 1000) / 1000;
	(window as unknown as { __readText: (subject: Element) => TextReading }).__readText = (subject) => {
		const problems: string[] = [];
		const outsideScroller: string[] = [];
		let paint = 1;
		const rectsByElement = new Map<Element, DOMRect[]>();
		const walker = document.createTreeWalker(subject, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent ?? "";
			const parent = node.parentElement;
			if (!text.trim() || !parent) continue;
			const rects: DOMRect[] = [];
			for (let index = 0; index < text.length; index += 1) {
				if (!text[index].trim()) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const rect = range.getBoundingClientRect();
				if (rect.width === 0 || rect.height === 0) problems.push(`«${text[index]}» has no box`);
				else rects.push(rect);
			}
			let opacity = 1;
			for (let element: Element | null = parent; element; element = element.parentElement) {
				const style = getComputedStyle(element);
				const name = element === subject ? "the text" : element.tagName.toLowerCase();
				opacity *= Number.parseFloat(style.opacity);
				if (style.visibility !== "visible") problems.push(`visibility ${style.visibility} on ${name}`);
				if (style.filter !== "none") problems.push(`filter ${style.filter} on ${name}`);
				if (style.clipPath !== "none") problems.push(`clip-path ${style.clipPath} on ${name}`);
				if (style.mixBlendMode !== "normal") problems.push(`blend ${style.mixBlendMode} on ${name}`);
				if (element !== document.body && element !== document.documentElement && !element.contains(document.body)) {
					rectsByElement.set(element, [...(rectsByElement.get(element) ?? []), ...rects]);
				}
			}
			paint = Math.min(paint, alpha(getComputedStyle(parent).webkitTextFillColor) * opacity);
		}
		for (const [element, rects] of rectsByElement) {
			const style = getComputedStyle(element);
			const name = element === subject ? "the text" : element.tagName.toLowerCase();
			if (style.webkitLineClamp !== "none" && style.webkitLineClamp !== "") problems.push(`line clamp ${style.webkitLineClamp} on ${name}`);
			if (style.textOverflow === "ellipsis") problems.push(`ellipsis on ${name}`);
			const box = element.getBoundingClientRect();
			const padding = {
				left: box.left + element.clientLeft,
				right: box.left + element.clientLeft + element.clientWidth,
				top: box.top + element.clientTop,
				bottom: box.top + element.clientTop + element.clientHeight,
			};
			for (const [axis, overflow, content, client] of [
				["x", style.overflowX, element.scrollWidth, element.clientWidth],
				["y", style.overflowY, element.scrollHeight, element.clientHeight],
			] as const) {
				if (overflow === "visible") continue;
				if (subject.contains(element) && content > client + 1) problems.push(`content ${content} in ${client} on ${axis} of ${name}`);
				const beyond = Math.max(
					0,
					...rects.map((rect) =>
						axis === "x"
							? Math.max(padding.left - rect.left, rect.right - padding.right)
							: Math.max(padding.top - rect.top, rect.bottom - padding.bottom),
					),
				);
				if (/hidden|clip/.test(overflow)) {
					const margin = style.getPropertyValue("overflow-clip-margin");
					if (margin && margin !== "0px") problems.push(`overflow-clip-margin ${margin} on ${name} (not supported)`);
					if (beyond > 0.5) problems.push(`text ${round(beyond)}px outside the padding box of ${name} on ${axis}`);
				} else if (beyond > 0.5) {
					outsideScroller.push(`text ${round(beyond)}px outside scrolling ${name} on ${axis}`);
				}
			}
		}
		return { problems: [...new Set(problems)], outsideScroller: [...new Set(outsideScroller)], paint, paintShown: round(paint) };
	};
}

function readText(reading: TextReading | null | undefined) {
	return reading == null ? null : { problems: reading.problems, legible: reading.paint >= LEGIBLE_TEXT_MINIMUM, paint: reading.paintShown };
}

/**
 * The open reverse dialog: its confirm button's contrast and effective opacity (the product over the button and
 * every ancestor), and how many of nine points of the notice and the note are on top.
 */
function readReverse() {
	const dialog = [...document.querySelectorAll('[role="dialog"]')].filter((element) => element.checkVisibility()).pop();
	const confirm = dialog?.querySelector<HTMLElement>("[data-reverse-cta]");
	if (!dialog || !confirm) throw new Error("No reverse confirmation open");
	const canvas = document.createElement("canvas");
	canvas.width = 1;
	canvas.height = 1;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("No canvas");
	const rgba = (css: string) => {
		context.clearRect(0, 0, 1, 1);
		context.fillStyle = "#000";
		context.fillStyle = css;
		context.fillRect(0, 0, 1, 1);
		const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
		return [r, g, b, a / 255];
	};
	const over = (top: number[], below: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + below[i] * (1 - top[3]));
	const luminance = (rgb: number[]) => {
		const [r, g, b] = rgb.map((value) => {
			const c = value / 255;
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const surface = rgba(getComputedStyle(dialog).backgroundColor);
	let opacity = 1;
	for (let element: Element | null = confirm; element; element = element.parentElement) {
		opacity *= Number.parseFloat(getComputedStyle(element).opacity);
	}
	/**
	 * The element and every ancestor: computed visibility, the opacity product, and any filter or blend mode, which
	 * fade a box without changing its computed opacity (`backdrop-filter` is not counted).
	 */
	const chain = (element: Element | null | undefined) => {
		if (!element) return null;
		let product = 1;
		const problems: string[] = [];
		if (getComputedStyle(element).visibility !== "visible") problems.push("visibility");
		for (let node: Element | null = element; node; node = node.parentElement) {
			const style = getComputedStyle(node);
			product *= Number.parseFloat(style.opacity);
			if (style.filter !== "none") problems.push(`filter ${style.filter}`);
			if (style.mixBlendMode !== "normal") problems.push(`blend ${style.mixBlendMode}`);
		}
		return { opacity: Math.round(product * 1000) / 1000, problems };
	};
	const readTextOf = (element: Element | null) =>
		element ? (window as unknown as { __readText: (subject: Element) => TextReading }).__readText(element) : null;
	const style = getComputedStyle(confirm);
	const fill = over(rgba(style.backgroundColor), surface);
	const text = over(rgba(style.color), fill);
	const faded = (rgb: number[]) => over([...rgb, opacity], surface);
	const [l1, l2] = [luminance(faded(text)), luminance(faded(fill))].sort((a, b) => b - a);
	const onTop = (element: Element | null | undefined) => {
		if (!element) return null;
		const box = element.getBoundingClientRect();
		return [0.15, 0.5, 0.85]
			.flatMap((x) => [0.15, 0.5, 0.85].map((y) => [box.left + box.width * x, box.top + box.height * y]))
			.filter(([x, y]) => {
				const hit = document.elementFromPoint(x, y);
				return hit !== null && (hit === element || element.contains(hit));
			}).length;
	};
	return {
		dark: document.documentElement.classList.contains("dark"),
		light: document.documentElement.classList.contains("light"),
		surface: getComputedStyle(dialog).backgroundColor,
		disabled: confirm.hasAttribute("data-disabled"),
		background: style.backgroundColor,
		opacity: Math.round(opacity * 1000) / 1000,
		contrast: Math.round(((l1 + 0.05) / (l2 + 0.05)) * 1000) / 1000,
		ctaChain: chain(confirm)?.problems ?? [],
		noticeText: readTextOf(dialog.querySelector('[role="alert"]')),
		noteText: readTextOf(dialog.querySelector('[role="note"]')),
		notice: onTop(dialog.querySelector('[role="alert"]')),
		note: onTop(dialog.querySelector('[role="note"]')),
	};
}

async function readStates(page: Page) {
	const rest = await page.evaluate(readReverse);
	await page.locator('[role="dialog"]:visible [data-reverse-cta]').hover();
	const hover = await page.evaluate(readReverse);
	await page.mouse.down();
	const press = await page.evaluate(readReverse);
	await page.mouse.move(0, 0);
	await page.mouse.up();
	return { rest, hover, press };
}

async function updateFixturePosition(page: Page, coin: string, patch: object | null) {
	await page.evaluate(
		({ coin, patch }) =>
			(window as unknown as { __accountTablesFixture: { updatePosition: (coin: string, patch: object | null) => void } })
				.__accountTablesFixture.updatePosition(coin, patch),
		{ coin, patch },
	);
}

for (const viewport of REVERSE_WIDTHS) {
	test(`reverse confirmation keeps its contrast and shows notices with the liquidation note at ${viewport.width}px`, async ({
		page,
	}) => {
		const desktop = isDesktop(viewport.width);
		await page.setViewportSize(viewport);
		await page.goto("/locale-dialogs.html?locale=en");
		await openTab(page, viewport.width, "positions");
		await expandCards(page, viewport.width);
		const indices = await page.evaluate(rowControlIndices, {
			root: accountRoot(viewport.width),
			labels: REVERSE_SIDES.map(({ side, label }) => ({ name: side, source: label.source })),
		});
		for (const locale of REVERSE_LOCALES) {
			for (const theme of REVERSE_THEMES) {
				for (const { side, coin, fill, change } of REVERSE_SIDES) {
					const label = `${locale} ${theme} ${side}`;
					await page.goto(`/locale-dialogs.html?locale=${locale}&theme=${theme}`);
					await openTab(page, viewport.width, "positions");
					await expandCards(page, viewport.width);
					const buttons = page.locator(`${accountRoot(viewport.width)} button:visible`);
					await buttons.nth(indices[side]).scrollIntoViewIfNeeded();
					await buttons.nth(indices[side]).click();
					await markPopup(page, "dialog");

					const enabled = await readStates(page);
					expect.soft([enabled.rest.dark, enabled.rest.light], `${label} root class`).toEqual([theme === "dark", theme === "light"]);
					expect.soft(enabled.rest.surface, `${label} dialog surface`).toBe(await page.evaluate(resolvedBackground, "bg-modal"));
					expect.soft(enabled.rest.disabled, `${label} enabled`).toBe(false);
					expect.soft(enabled.rest.background, `${label} colour`).toBe(await page.evaluate(resolvedBackground, fill));
					expect.soft(readText(enabled.rest.noteText), `${label} note text`).toEqual(expect.objectContaining({ problems: [], legible: true }));
					expect.soft(enabled.rest.note, `${label} note on top`).toBe(9);
					if (desktop) {
						const states = JSON.stringify([enabled.hover, enabled.press].map(({ contrast, opacity }) => ({ contrast, opacity })));
						expect.soft(enabled.press.contrast, `${label} press no lighter than hover ${states}`).toBeGreaterThanOrEqual(enabled.hover.contrast - 0.001);
						if (theme === "light") {
							expect.soft(enabled.press.contrast, `${label} light press ${states}`).toBeGreaterThanOrEqual(BASELINE_LIGHT_ENABLED_PRESS);
						}
					}

					await updateFixturePosition(page, coin, change);
					await expect(page.locator('[role="dialog"]:visible [role="alert"]')).toBeVisible();
					const disabled = await readStates(page);
					expect.soft(disabled.rest.disabled, `${label} disabled by the change`).toBe(true);
					for (const [state, reading] of [...Object.entries(enabled).map(([s, r]) => [`enabled ${s}`, r] as const), ...Object.entries(disabled).map(([s, r]) => [`disabled ${s}`, r] as const)]) {
						expect.soft(reading.ctaChain, `${label} ${state}: no filter or blend on the button or an ancestor`).toEqual([]);
					}
					for (const [state, reading] of Object.entries(disabled)) {
						expect
							.soft(reading.contrast, `${label} disabled ${state} (opacity ${reading.opacity})`)
							.toBeGreaterThanOrEqual(BASELINE_DISABLED_REST[theme]);
					}
					await closePopups(page);
				}

				const label = `${locale} ${theme} notices`;
				await page.goto(`/locale-dialogs.html?locale=${locale}&theme=${theme}`);
				await openTab(page, viewport.width, "positions");
				await expandCards(page, viewport.width);
				const buttons = page.locator(`${accountRoot(viewport.width)} button:visible`);
				await buttons.nth(indices.long).scrollIntoViewIfNeeded();
				await buttons.nth(indices.long).click();
				await markPopup(page, "dialog");
				for (const [notice, patch] of REVERSE_NOTICES) {
					await updateFixturePosition(page, "BTC", patch);
					await expect(page.locator('[role="dialog"]:visible [role="alert"]')).toBeVisible();
					const reading = await page.evaluate(readReverse);
					const shown = expect.objectContaining({ problems: [], legible: true });
					expect.soft([readText(reading.noticeText), readText(reading.noteText)], `${label} ${notice}: notice and note text`).toEqual([shown, shown]);
					expect.soft([reading.notice, reading.note], `${label} ${notice}: notice and note on top`).toEqual([9, 9]);
				}
				await closePopups(page);
			}
		}
	});
}

/**
 * Spot Swap warnings that hold together are shown together (docs/confirmation-surfaces.md, 2026-12-07; the
 * component is the baseline one, unchanged). Three combinations: minimum value and partial fill, insufficient
 * balance and no liquidity, restricted region and partial fill. Each expected warning must be rendered visible
 * (`checkVisibility` with visibility and opacity, a non-empty box) and reachable: on top at nine points after
 * scrolling it into view. On first screen (no scrolling) it must also be on top where the dialog fits the viewport
 * (1440×900, 390×844); at 390×450 the baseline dialog already needs scrolling, so only reachability is asserted.
 * Chromium, script-changed order book and region, Playwright `fill` input; Swap is never pressed.
 */
const SWAP_VIEWPORTS = [
	{ width: 1440, height: 900, firstScreen: true },
	{ width: 390, height: 844, firstScreen: true },
	{ width: 390, height: 450, firstScreen: false },
] as const;
const SWAP_COMBINATIONS = [
	{ name: "minimum + partial", geo: "", depth: "0.1", amount: "9", warnings: ["Minimum order value is", "Available order book liquidity can only fill part"] },
	{ name: "insufficient + no liquidity", geo: "", depth: "0", amount: "200000", warnings: ["Insufficient", "No liquidity was available within the"] },
	{ name: "restricted + partial", geo: "restricted", depth: "0.1", amount: "100", warnings: ["Trading is not available in your region", "Available order book liquidity can only fill part"] },
] as const;

function readSwapWarnings(prefixes: readonly string[]) {
	const dialog = [...document.querySelectorAll('[role="dialog"]')].filter((element) => element.checkVisibility()).pop();
	if (!dialog) throw new Error("No Swap dialog open");
	const ninePoints = (element: Element) => {
		const box = element.getBoundingClientRect();
		return [0.15, 0.5, 0.85]
			.flatMap((x) => [0.15, 0.5, 0.85].map((y) => [box.left + box.width * x, box.top + box.height * y]))
			.filter(([x, y]) => {
				const hit = document.elementFromPoint(x, y);
				return hit !== null && (hit === element || element.contains(hit));
			}).length;
	};
	const warnings = prefixes.map((prefix) => ({
		prefix,
		warning: [...dialog.querySelectorAll("p")].find((element) => element.textContent?.trim().startsWith(prefix)),
	}));
	/** Scrolled boxes on the warnings' own ancestor chains (the dialog's scroll chain and the document), not the page's. */
	const scrolled = new Set<Element>();
	for (const { warning } of warnings) {
		for (let element = warning?.parentElement ?? null; element; element = element.parentElement) {
			if (element.scrollTop !== 0 || element.scrollLeft !== 0) scrolled.add(element);
		}
	}
	const before = warnings.map(({ prefix, warning }) => {
		if (!warning) return { prefix, found: false };
		const box = warning.getBoundingClientRect();
		const { problems, outsideScroller, paint } = (window as unknown as { __readText: (subject: Element) => TextReading }).__readText(
			warning,
		);
		return {
			prefix,
			found: true,
			visible: warning.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
			sized: box.width > 0 && box.height > 0,
			clipped: problems,
			paint,
			outsideScroller,
			firstScreen: ninePoints(warning),
		};
	});
	return before.map((reading, index) => {
		const warning = warnings[index].warning;
		if (!warning) return { ...reading, scrolledBeforeFirstScreen: scrolled.size };
		warning.scrollIntoView({ block: "center", behavior: "instant" });
		return { ...reading, scrolledBeforeFirstScreen: scrolled.size, reachable: ninePoints(warning) };
	});
}

for (const viewport of SWAP_VIEWPORTS) {
	test(`Spot Swap shows every warning that holds at ${viewport.width}×${viewport.height}`, async ({ page }) => {
		await page.setViewportSize({ width: viewport.width, height: viewport.height });
		for (const theme of REVERSE_THEMES) {
			for (const combination of SWAP_COMBINATIONS) {
				const label = `${theme} ${combination.name}`;
				const geo = combination.geo ? `&geo=${combination.geo}` : "";
				await page.goto(`/locale-dialogs.html?locale=en&theme=${theme}${geo}`);
				await page.evaluate(
					(depth) =>
						(window as unknown as { __localeDialogsFixture: { setSwapAskDepth: (size: string) => void } }).__localeDialogsFixture.setSwapAskDepth(
							depth,
						),
					combination.depth,
				);
				await page.getByRole("button", { name: "Open swap", exact: true }).click();
				await markPopup(page, "dialog");
				const dialog = page.locator('[role="dialog"]:visible').last();
				await dialog.locator("input").first().fill(combination.amount);
				await expect(dialog.getByText(combination.warnings[1], { exact: false })).toHaveCount(1);
				const readings = await page.evaluate(readSwapWarnings, combination.warnings);
				for (const reading of readings) {
					expect.soft(reading, `${label} «${reading.prefix}» rendered`).toEqual(
						expect.objectContaining({ found: true, visible: true, sized: true, clipped: [], reachable: 9 }),
					);
					if ("paint" in reading) {
						expect.soft(reading.paint, `${label} «${reading.prefix}» glyph fill × opacity`).toBeGreaterThanOrEqual(LEGIBLE_TEXT_MINIMUM);
					}
					if (viewport.firstScreen && "firstScreen" in reading) {
						expect
							.soft(
								[reading.scrolledBeforeFirstScreen, reading.firstScreen, reading.outsideScroller],
								`${label} «${reading.prefix}» first screen, unscrolled`,
							)
							.toEqual([0, 9, []]);
					}
				}
				await closePopups(page);
			}
		}
	});
}

/**
 * The close-size field of the real Market Close and Limit Close dialogs keeps the market's short name whole, character by
 * character, at the phone widths and on desktop (2026-12-07 review round 2: at 320px the 176px field cut the last `0` of
 * `SMALL2000`). The position row is found in English and reused by index in Arabic.
 */
/** Every number field in the open dialog whose suffix or Max/Mid label sits inside it: characters outside the field. */
async function readDialogSuffixes(page: Page) {
	return page.getByRole("dialog").evaluate((dialog) =>
		[...dialog.querySelectorAll<HTMLElement>("[data-suffix-layout]")].map((field) => {
			const suffix = field.querySelector(":scope > button, :scope > span") as HTMLElement;
			const fieldBox = field.getBoundingClientRect();
			const suffixBox = suffix.getBoundingClientRect();
			const walker = document.createTreeWalker(suffix, NodeFilter.SHOW_TEXT);
			const range = document.createRange();
			const cut: string[] = [];
			while (walker.nextNode()) {
				const node = walker.currentNode as Text;
				for (let index = 0; index < node.length; index += 1) {
					range.setStart(node, index);
					range.setEnd(node, index + 1);
					const box = range.getBoundingClientRect();
					if (box.width === 0) continue;
					const inside = (outer: DOMRect) => box.left >= outer.left - 0.5 && box.right <= outer.right + 0.5;
					if (!inside(suffixBox) || !inside(fieldBox)) cut.push(node.data[index]);
				}
			}
			return { text: suffix.textContent ?? "", cut };
		}),
	);
}

async function readCloseSizeSuffix(page: Page, testId: string) {
	const section = page.locator(`[data-testid="${testId}"]`);
	await expect(section).toBeVisible();
	await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));
	return section.locator("input").first().evaluate((input) => {
		const field = input.parentElement as HTMLElement;
		const suffix = field.querySelector("span") as HTMLElement;
		const fieldBox = field.getBoundingClientRect();
		const suffixBox = suffix.getBoundingClientRect();
		const text = suffix.textContent ?? "";
		const range = document.createRange();
		const node = suffix.querySelector("span")?.firstChild ?? suffix.firstChild;
		const cut: string[] = [];
		if (node?.nodeType === Node.TEXT_NODE) {
			for (let index = 0; index < (node.textContent ?? "").length; index += 1) {
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				const inside = (outer: DOMRect) => box.left >= outer.left - 0.5 && box.right <= outer.right + 0.5;
				if (!inside(suffixBox) || !inside(fieldBox)) cut.push(node.textContent?.[index] ?? "");
			}
		} else {
			cut.push("<no text node>");
		}
		return { text, fieldWidth: Math.round(fieldBox.width * 100) / 100, cut, title: suffix.title };
	});
}

/** The Limit Close price field's Mid action, by language (catalog `Mid`). */
const MID_LABEL = { en: "Mid", ar: "المتوسط", vi: "Giá giữa", zh: "中间价" } as const;
/** The fixture's SMALL2000 mid (`2234.56`, account-tables.browser.tsx) as the Limit Close price field writes it at the market's price precision. */
const SMALL2000_MID_PRICE = "2234.6";
/** The isolated-margin dialog's unit per mode tab: the collateral code (amount), then the leverage sign (target). */
const MARGIN_SUFFIXES = ["USDC", "×"] as const;

for (const width of [320, 375, 390, 1440]) {
	test(`keeps the market short name whole in the real Market Close and Limit Close size fields at ${width}px`, async ({
		page,
	}) => {
		test.setTimeout(180_000);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		await page.setViewportSize({ width, height: isDesktop(width) ? 900 : 844 });
		await page.goto("/locale-dialogs.html?locale=en");
		await openTab(page, width, "positions");
		await expandCards(page, width);
		const root = accountRoot(width);
		const indices = await page.evaluate(rowControlIndices, {
			root,
			labels: [
				{ name: "market-close", source: "^Market Close SMALL2000" },
				{ name: "limit-close", source: "^Limit Close SMALL2000" },
				{ name: "isolated-margin", source: "^(?:Adjust Margin|Adjust isolated margin for SMALL2000)" },
			],
		});
		expect(indices["market-close"], "Market Close SMALL2000 control").toBeGreaterThanOrEqual(0);
		expect(indices["limit-close"], "Limit Close SMALL2000 control").toBeGreaterThanOrEqual(0);
		for (const locale of ["en", "ar", "vi", "zh"] as const) {
			await page.goto(`/locale-dialogs.html?locale=${locale}`);
			await openTab(page, width, "positions");
			await expandCards(page, width);
			const buttons = page.locator(`${root} button:visible`);
			for (const [name, testId] of [
				["market-close", "position-market-close-sizing"],
				["limit-close", "position-limit-close-sizing"],
			] as const) {
				await buttons.nth(indices[name]).scrollIntoViewIfNeeded();
				await buttons.nth(indices[name]).click();
				const sizing = page.locator(`[data-testid="${testId}"]`);
				const disclaimer = page.getByRole("dialog").getByRole("checkbox");
				await expect(sizing.or(disclaimer).first()).toBeVisible();
				if (!(await sizing.isVisible())) {
					await disclaimer.check();
					await page.getByRole("dialog").getByRole("button").last().click();
				}
				const reading = await readCloseSizeSuffix(page, testId);
				expect(reading.text, `${locale} ${name}`).toBe("SMALL2000");
				expect(reading.cut, `${locale} ${name} at a ${reading.fieldWidth}px field`).toEqual([]);
				if (width === 320 && name === "market-close") expect(reading.fieldWidth).toBe(176);
				const fields = await readDialogSuffixes(page);
				const expected = name === "limit-close" ? [MID_LABEL[locale], "SMALL2000", "%"] : ["SMALL2000", "%"];
				expect(fields.map((field) => field.text).sort(), `${locale} ${name} suffixes`).toEqual([...expected].sort());
				for (const field of fields) expect(field.cut, `${locale} ${name} ${field.text}`).toEqual([]);
				if (name === "limit-close") {
					const price = page.getByRole("dialog").locator("[data-suffix-layout]:has(> button) input");
					await price.fill("1");
					await price.blur();
					await page.getByRole("dialog").getByRole("button", { name: MID_LABEL[locale], exact: true }).click();
					await expect(price, `${locale} Mid fills the price`).toHaveValue(SMALL2000_MID_PRICE);
				}
				await closePopups(page);
			}
			await buttons.nth(indices["isolated-margin"]).scrollIntoViewIfNeeded();
			await buttons.nth(indices["isolated-margin"]).click();
			await expect(page.getByRole("dialog").locator("[data-suffix-layout]").first()).toBeVisible();
			for (const [mode, unit] of MARGIN_SUFFIXES.entries()) {
				if (mode > 0) await page.getByRole("dialog").getByRole("tab").nth(mode).click();
				await expect(page.getByRole("dialog").locator("[data-suffix-layout]")).toHaveCount(1);
				const marginFields = await readDialogSuffixes(page);
				expect(
					marginFields.map((field) => field.text),
					`${locale} isolated margin mode ${mode}`,
				).toEqual([unit]);
				for (const field of marginFields) expect(field.cut, `${locale} isolated margin ${field.text}`).toEqual([]);
			}
			await closePopups(page);
		}
	});
}
