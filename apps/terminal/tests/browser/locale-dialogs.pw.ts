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
