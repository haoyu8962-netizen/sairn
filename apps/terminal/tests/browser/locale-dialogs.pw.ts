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
 * Text that must be read is painted when the alpha of its glyph fill and the opacity product over its ancestors are
 * each at least 0.5: two separate thresholds, as batch 2 judges painted text (the faintest text colour the terminal
 * uses has an alpha of 0.6–0.78, so 0.5 sits below every real token and far above a transparent or faded fill).
 */
const LEGIBLE_TEXT_MINIMUM = 0.5;

function legibleText(paint: { fill: number; opacity: number } | null | undefined) {
	return paint != null && paint.fill >= LEGIBLE_TEXT_MINIMUM && paint.opacity >= LEGIBLE_TEXT_MINIMUM;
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
	/**
	 * The faintest text of the element, read per text node from its own parent: the alpha of the computed `color`
	 * and `-webkit-text-fill-color` (the lower of the two paints the glyphs), and the opacity product from that parent
	 * up. A box can be on top at nine points while its glyphs are transparent.
	 */
	const textPaint = (element: Element | null | undefined) => {
		if (!element) return null;
		let fill = 1;
		let product = 1;
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (!node.textContent?.trim() || !node.parentElement) continue;
			const style = getComputedStyle(node.parentElement);
			fill = Math.min(fill, rgba(style.color)[3], rgba(style.webkitTextFillColor)[3]);
			let opacity = 1;
			for (let ancestor: Element | null = node.parentElement; ancestor; ancestor = ancestor.parentElement) {
				opacity *= Number.parseFloat(getComputedStyle(ancestor).opacity);
			}
			product = Math.min(product, opacity);
		}
		return { fill: Math.round(fill * 1000) / 1000, opacity: Math.round(product * 1000) / 1000 };
	};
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
		noticeChain: chain(dialog.querySelector('[role="alert"]')),
		noteChain: chain(dialog.querySelector('[role="note"]')),
		noticeText: textPaint(dialog.querySelector('[role="alert"]')),
		noteText: textPaint(dialog.querySelector('[role="note"]')),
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
					expect.soft(enabled.rest.noteChain, `${label} note painted`).toEqual({ opacity: 1, problems: [] });
					expect.soft(legibleText(enabled.rest.noteText), `${label} note text painted ${JSON.stringify(enabled.rest.noteText)}`).toBe(true);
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
					const painted = { opacity: 1, problems: [] };
					expect.soft([reading.noticeChain, reading.noteChain], `${label} ${notice}: notice and note painted`).toEqual([painted, painted]);
					expect
						.soft(
							[legibleText(reading.noticeText), legibleText(reading.noteText)],
							`${label} ${notice}: notice and note text painted ${JSON.stringify([reading.noticeText, reading.noteText])}`,
						)
						.toEqual([true, true]);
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
	const canvas = document.createElement("canvas");
	canvas.width = 1;
	canvas.height = 1;
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("No canvas");
	const alpha = (css: string) => {
		context.clearRect(0, 0, 1, 1);
		context.fillStyle = "#000";
		context.fillStyle = css;
		context.fillRect(0, 0, 1, 1);
		return context.getImageData(0, 0, 1, 1).data[3] / 255;
	};
	const outside = (rect: DOMRect, box: { left: number; right: number; top: number; bottom: number }, axis: "x" | "y") =>
		axis === "x" ? rect.left < box.left - 0.5 || rect.right > box.right + 0.5 : rect.top < box.top - 0.5 || rect.bottom > box.bottom + 0.5;
	/**
	 * Whether every character of the warning is painted, traced from each text node's own parent (an inner wrapper
	 * can clip as well as the paragraph): no line clamp or ellipsis on that chain, no content overflowing a clipping
	 * axis of an element inside the warning, and every character Range inside every ancestor that clips it on that
	 * axis (`hidden` / `clip`). A scrolling ancestor (`auto` / `scroll`) does not hide text for good, so a Range
	 * outside its visible area is reported apart, in `outsideScroller`, and asserted only where the warning must be
	 * on the first screen.
	 */
	const clipped = (warning: Element) => {
		const problems: string[] = [];
		const outsideScroller: string[] = [];
		const rectsByElement = new Map<Element, DOMRect[]>();
		const walker = document.createTreeWalker(warning, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const text = node.textContent ?? "";
			for (let index = 0; index < text.length; index += 1) {
				if (!text[index].trim()) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const rect = range.getBoundingClientRect();
				if (rect.width === 0 || rect.height === 0) {
					problems.push(`«${text[index]}» has no box`);
					continue;
				}
				for (let element = node.parentElement; element && element !== document.body; element = element.parentElement) {
					rectsByElement.set(element, [...(rectsByElement.get(element) ?? []), rect]);
				}
			}
		}
		for (const [element, rects] of rectsByElement) {
			const style = getComputedStyle(element);
			const name = element === warning ? "the warning" : element.tagName.toLowerCase();
			if (style.webkitLineClamp !== "none" && style.webkitLineClamp !== "") problems.push(`line clamp ${style.webkitLineClamp} on ${name}`);
			if (style.textOverflow === "ellipsis") problems.push(`ellipsis on ${name}`);
			const box = element.getBoundingClientRect();
			const visibleArea = {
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
				if (warning.contains(element) && content > client + 1) problems.push(`content ${content} in ${client} on ${axis} of ${name}`);
				if (/hidden|clip/.test(overflow)) {
					if (rects.some((rect) => outside(rect, box, axis))) problems.push(`text outside ${name} on ${axis}`);
				} else if (rects.some((rect) => outside(rect, visibleArea, axis))) {
					const worst = Math.max(...rects.map((rect) => (axis === "x" ? Math.max(visibleArea.left - rect.left, rect.right - visibleArea.right) : Math.max(visibleArea.top - rect.top, rect.bottom - visibleArea.bottom))));
					outsideScroller.push(`text ${Math.round(worst * 10) / 10}px outside scrolling ${name} on ${axis}`);
				}
			}
		}
		return { problems: [...new Set(problems)], outsideScroller: [...new Set(outsideScroller)] };
	};
	/** The faintest glyph fill and opacity product of the warning, per text node (see `textPaint` in `readReverse`). */
	const textPaint = (warning: Element) => {
		let fill = 1;
		let product = 1;
		const walker = document.createTreeWalker(warning, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (!node.textContent?.trim() || !node.parentElement) continue;
			const style = getComputedStyle(node.parentElement);
			fill = Math.min(fill, alpha(style.color), alpha(style.webkitTextFillColor));
			let opacity = 1;
			for (let ancestor: Element | null = node.parentElement; ancestor; ancestor = ancestor.parentElement) {
				opacity *= Number.parseFloat(getComputedStyle(ancestor).opacity);
			}
			product = Math.min(product, opacity);
		}
		return { fill: Math.round(fill * 1000) / 1000, opacity: Math.round(product * 1000) / 1000 };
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
		const { problems, outsideScroller } = clipped(warning);
		return {
			prefix,
			found: true,
			visible: warning.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
			sized: box.width > 0 && box.height > 0,
			clipped: problems,
			paint: textPaint(warning),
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
						expect.soft(legibleText(reading.paint), `${label} «${reading.prefix}» text painted ${JSON.stringify(reading.paint)}`).toBe(true);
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
