import { writeFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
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
