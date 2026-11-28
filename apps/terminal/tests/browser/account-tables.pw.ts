import { writeFile } from "node:fs/promises";
import { expect, type Page, type TestInfo, test } from "@playwright/test";
import { ACCOUNT_TABLES_NOW } from "./account-tables-clock";
import { findLayoutIntegrityIssues, findTableCellSpill, type LayoutIntegrityFinding } from "./layout-integrity";

/**
 * Account tables with data (positions, open orders, TWAP, trade history, funding, order history) in every
 * interface language at the widths of docs/layout-integrity.md. 1440 and 1100 render the desktop grid with
 * the real account panel; 390 renders the phone account view with every card expanded. Each language is
 * compared with English element by element (`anchor`): a finding English shares is an existing limitation
 * (EN_PENDING), a finding only the language has is new (LOCALE_ONLY_PENDING). docs/work-memory holds the
 * dated reading with the texts and measurements.
 */

const LOCALES = ["zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
type Locale = "en" | (typeof LOCALES)[number];

const VIEWPORTS = [
	{ width: 1440, height: 900 },
	{ width: 1100, height: 900 },
	{ width: 390, height: 844 },
] as const;
type Width = (typeof VIEWPORTS)[number]["width"];

/** TWAP sub-tabs in the order they render; their element ids are generated, so the test finds them by position. */
const TWAP_SUBVIEWS = ["current", "history", "fills"] as const;

interface View {
	name: string;
	tab: string;
	subview?: (typeof TWAP_SUBVIEWS)[number];
	/** Rows in the desktop table and cards on the phone that the fixture data must produce. */
	items: number;
	/** Whether every phone card of this view has a details disclosure to expand. */
	disclosures: boolean;
}

const VIEWS: readonly View[] = [
	{ name: "positions", tab: "positions", items: 6, disclosures: true },
	{ name: "orders", tab: "orders", items: 8, disclosures: true },
	{ name: "twap-current", tab: "twap", subview: "current", items: 2, disclosures: false },
	{ name: "twap-history", tab: "twap", subview: "history", items: 6, disclosures: false },
	{ name: "twap-fills", tab: "twap", subview: "fills", items: 3, disclosures: false },
	{ name: "history", tab: "history", items: 8, disclosures: true },
	{ name: "funding", tab: "funding", items: 5, disclosures: true },
	{ name: "orders-history", tab: "orders-history", items: 18, disclosures: true },
];

const PHONE_CARD = ":is(article, [data-account-card])";

const LOCAL_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#888"/></svg>`;

/**
 * Cut-off text English already shows (first read 2026-11-27), per width, as `view kind region «field» ×count`.
 * Every other language is checked against English element by element, so these are not repeated per language.
 * The phone account cards read clean in every language since the phone layout fixes of PR #21 (re-read
 * 2026-11-27 after merging main), so 390px expects no finding at all.
 */
const EN_PENDING: Record<Width, readonly string[]> = {
	1440: [
		"history spilled cell-spill «Direction» ×1",
		"orders spilled cell-spill «Price» ×2",
		"orders spilled cell-spill «TP/SL» ×1",
		"orders truncated table-scroll-container «Price» ×1",
		"orders truncated table-scroll-container «Stop Limit» ×1",
		"orders truncated table-scroll-container «Take Profit Limit» ×1",
		"orders truncated table-scroll-container ×6",
		"positions spilled cell-spill «Funding» ×1",
		"positions spilled cell-spill «Market» ×1",
		"positions spilled cell-spill «Position Value» ×5",
		"positions spilled cell-spill «Size» ×3",
	],
	1100: [
		"history spilled cell-spill «Direction» ×1",
		"orders spilled cell-spill «Price» ×2",
		"orders spilled cell-spill «TP/SL» ×1",
		"orders truncated table-scroll-container «Price» ×1",
		"orders truncated table-scroll-container «Stop Limit» ×1",
		"orders truncated table-scroll-container «Take Profit Limit» ×1",
		"orders truncated table-scroll-container ×6",
		"positions spilled cell-spill «Funding» ×1",
		"positions spilled cell-spill «Market» ×1",
		"positions spilled cell-spill «Position Value» ×5",
		"positions spilled cell-spill «Size» ×3",
	],
	390: [],
};

/**
 * Findings only a language has (no English finding on the same element), per language and width, with the
 * language's own field labels. Each entry is an open decision in
 * docs/work-memory/sessions/2026-11-27-account-tables-layout-integrity.md; the column widths that cleared the
 * others are recorded in docs/layout-integrity.md (2026-11-28).
 */
const LOCALE_ONLY_PENDING: Partial<Record<Locale, Partial<Record<Width, readonly string[]>>>> = {
	vi: {
		1440: ["twap-current spilled cell-spill «Thao tác» ×2"],
		1100: ["twap-current spilled cell-spill «Thao tác» ×2"],
	},
	es: {
		1440: [
			"orders truncated table-scroll-container ×1",
			"positions spilled cell-spill «Precio de liquidación» ×1",
		],
		1100: [
			"orders truncated table-scroll-container ×1",
			"positions spilled cell-spill «Precio de liquidación» ×1",
		],
	},
};

type ViewFinding = Omit<LayoutIntegrityFinding, "kind"> & { kind: LayoutIntegrityFinding["kind"] | "spilled"; view: string };

function isDesktop(width: number) {
	return width > 1000;
}

async function guardNetwork(page: Page, outside: string[]) {
	await page.route(
		(url) => !["127.0.0.1", "localhost"].includes(url.hostname),
		async (route) => {
			const url = new URL(route.request().url());
			if (url.hostname === "app.hyperliquid.xyz" && url.pathname.startsWith("/coins/")) {
				await route.fulfill({ contentType: "image/svg+xml", body: LOCAL_ICON });
				return;
			}
			outside.push(route.request().url());
			await route.abort();
		},
	);
}

/**
 * Every webfont face (Inter, IBM Plex) whose unicode range covers a character drawn in that family under
 * `root` must have loaded, none may have failed, and some text under `root` must use one of them. `document.fonts.status` alone reads `loaded` after a failed or
 * never-requested face.
 */
async function webFontProblems(page: Page, root: string) {
	return page.evaluate((rootSelector) => {
		const rootElement = document.querySelector(rootSelector);
		if (!rootElement) throw new Error(`Missing account table root ${rootSelector}`);
		const unquote = (family: string) => family.trim().replace(/^["']|["']$/g, "");
		const faces = [...document.fonts].map((face) => ({
			face,
			family: unquote(face.family),
			ranges: face.unicodeRange.split(",").map((part) => {
				const [start, end = start] = part.trim().replace(/^U\+/i, "").split("-");
				return [Number.parseInt(start.replace(/\?/g, "0"), 16), Number.parseInt(end.replace(/\?/g, "F"), 16)];
			}),
		}));
		const problems = new Set<string>();
		for (const { face, family } of faces) if (face.status === "error") problems.add(`${family} ${face.unicodeRange} failed`);
		const used = new Set<string>();
		const walker = document.createTreeWalker(rootElement, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const element = node.parentElement;
			if (!element || element.getClientRects().length === 0) continue;
			const family = unquote(getComputedStyle(element).fontFamily.split(",")[0] ?? "");
			const declared = faces.filter((entry) => entry.family === family);
			if (declared.length === 0) continue;
			used.add(family);
			for (const character of node.textContent ?? "") {
				const code = character.codePointAt(0) ?? 0;
				if (code <= 0x20) continue;
				const covering = declared.filter(({ ranges }) => ranges.some(([start, end]) => code >= start && code <= end));
				if (covering.length > 0 && !covering.some(({ face }) => face.status === "loaded")) {
					problems.add(`${family} has not loaded U+${code.toString(16).toUpperCase()} (${character})`);
				}
			}
		}
		if (used.size === 0) problems.add("no text under the root is set in a declared webfont");
		return [...problems];
	}, root);
}

async function settle(page: Page, root: string) {
	await page.evaluate(async () => {
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		await document.fonts.ready;
	});
	await expect.poll(() => webFontProblems(page, root)).toEqual([]);
}

async function openView(page: Page, width: number, view: View) {
	const root = isDesktop(width) ? '[data-panel="accountTable"]' : '[data-panel="mobileAccount"]';
	const tab = page.locator(
		isDesktop(width) ? `[data-positions-tab="${view.tab}"]` : `[data-mobile-account-tab="${view.tab}"]`,
	);
	await tab.click();
	await expect(tab).toHaveAttribute("aria-selected", "true");
	let panel = page.locator(`${root} [role="tabpanel"]:visible`).first();
	if (view.subview) {
		const subview = panel.getByRole("tablist").getByRole("tab").nth(TWAP_SUBVIEWS.indexOf(view.subview));
		await subview.click();
		await expect(subview).toHaveAttribute("aria-selected", "true");
		const subviewPanel = await subview.getAttribute("aria-controls");
		if (!subviewPanel) throw new Error(`TWAP ${view.subview} tab names no panel`);
		panel = page.locator(`[id=${JSON.stringify(subviewPanel)}]`);
		await expect(panel).toBeVisible();
	}
	await expect(panel.getByText("SMALL2000").first()).toBeVisible();
	await expect(page.locator(`${root} [aria-busy="true"]`)).toHaveCount(0);
	if (isDesktop(width)) {
		await expect(panel.locator("tbody tr")).toHaveCount(view.items);
	} else {
		await expect(panel.locator(PHONE_CARD)).toHaveCount(view.items);
		const disclosures = panel.locator(`${PHONE_CARD} button[aria-expanded]`);
		await expect(disclosures).toHaveCount(view.disclosures ? view.items : 0);
		const collapsed = panel.locator(`${PHONE_CARD} button[aria-expanded="false"]`);
		while ((await collapsed.count()) > 0) await collapsed.first().click();
		const expanded = panel.locator(`${PHONE_CARD} button[aria-expanded="true"][aria-controls]`);
		await expect(expanded).toHaveCount(view.disclosures ? view.items : 0);
		for (const disclosure of await expanded.all()) {
			const details = await disclosure.getAttribute("aria-controls");
			await expect(page.locator(`[id=${JSON.stringify(details ?? "")}]`)).toBeVisible();
		}
	}
	await settle(page, root);
	return root;
}

async function readLocale(page: Page, width: number, locale: Locale) {
	await page.goto(`/account-tables.html?locale=${locale}`);
	await expect(page.locator("html")).toHaveAttribute("lang", locale);
	const root = isDesktop(width) ? '[data-panel="accountTable"]' : '[data-panel="mobileAccount"]';
	const tabs = await page.locator(`${root} [role="tablist"]`).first().innerText();
	const findings: ViewFinding[] = [];
	for (const view of VIEWS) {
		await openView(page, width, view);
		for (const finding of await findLayoutIntegrityIssues(page, { root })) findings.push({ ...finding, view: view.name });
		for (const finding of await findTableCellSpill(page, { root })) findings.push({ ...finding, view: view.name });
	}
	return { findings, tabs };
}

function key(finding: ViewFinding) {
	return `${finding.view} ${finding.kind} ${finding.anchor}`;
}

function summarize(findings: readonly ViewFinding[]) {
	const counts = new Map<string, number>();
	for (const finding of findings) {
		const [region, field] = finding.path.split(" › ");
		const label = `${finding.view} ${finding.kind} ${region} ${field?.startsWith("«") ? field : ""}`.trim();
		counts.set(label, (counts.get(label) ?? 0) + 1);
	}
	return [...counts].map(([label, count]) => `${label} ×${count}`).sort();
}

async function attachReport(testInfo: TestInfo, width: number, report: Record<string, unknown>) {
	const path = testInfo.outputPath(`account-tables-${width}.json`);
	await writeFile(path, JSON.stringify(report, null, "\t"));
	await testInfo.attach(`account-tables-${width}.json`, { path, contentType: "application/json" });
}

/**
 * Each value of a phone position card's PnL row (the amount and the return in brackets) must sit on one line,
 * inside the card and clear of the share button, at the narrow phone widths. The layout-integrity probe does
 * not see a value that wraps inside its own box, so this reads the text's line boxes directly.
 */
const PHONE_PNL_WIDTHS = [320, 375, 390] as const;

function phonePnlProblems() {
	const problems: string[] = [];
	const root = document.querySelector('[data-panel="mobileAccount"]');
	if (!root) return ["missing phone account root"];
	if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
		problems.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${document.documentElement.clientWidth})`);
	}
	const cards = [...root.querySelectorAll("[data-account-card]")].filter((card) => card.querySelector("[data-position-pnl]"));
	if (cards.length === 0) problems.push("no position card with a PnL value");
	cards.forEach((card, index) => {
		const cardRect = card.getBoundingClientRect();
		const share = card.querySelector("[data-position-pnl-share]")?.getBoundingClientRect();
		if (!share) problems.push(`card ${index}: missing share button`);
		for (const selector of ["[data-position-pnl]", "[data-position-roe]"]) {
			const element = card.querySelector(selector);
			if (!element) {
				problems.push(`card ${index}: missing ${selector}`);
				continue;
			}
			const label = `card ${index} ${selector} «${element.textContent?.trim()}»`;
			const range = document.createRange();
			range.selectNodeContents(element);
			const boxes = [...range.getClientRects()].filter((box) => box.width > 0 && box.height > 0);
			if (boxes.length === 0) {
				problems.push(`${label}: no line box`);
				continue;
			}
			const style = getComputedStyle(element);
			const lineHeight =
				style.lineHeight === "normal" ? Number.parseFloat(style.fontSize) * 1.2 : Number.parseFloat(style.lineHeight);
			const tops = boxes.map((box) => box.top);
			if (Math.max(...tops) - Math.min(...tops) > lineHeight * 0.5) problems.push(`${label}: wraps onto ${new Set(tops.map(Math.round)).size} lines`);
			const left = Math.min(...boxes.map((box) => box.left));
			const right = Math.max(...boxes.map((box) => box.right));
			if (left < cardRect.left - 0.5 || right > cardRect.right + 0.5) {
				problems.push(`${label}: outside the card (${left.toFixed(1)}–${right.toFixed(1)} vs ${cardRect.left.toFixed(1)}–${cardRect.right.toFixed(1)})`);
			}
			if (share) {
				for (const box of boxes) {
					const overlapsX = box.left < share.right - 0.5 && box.right > share.left + 0.5;
					const overlapsY = box.top < share.bottom - 0.5 && box.bottom > share.top + 0.5;
					if (overlapsX && overlapsY) {
						problems.push(`${label}: overlaps the share button`);
						break;
					}
				}
			}
		}
	});
	return problems;
}

for (const width of PHONE_PNL_WIDTHS) {
	test(`keeps each phone position PnL value on one line at ${width}px in every language`, async ({ page }) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		await page.setViewportSize({ width, height: 844 });
		for (const locale of ["en", ...LOCALES] as const) {
			await page.goto(`/account-tables.html?locale=${locale}`);
			await expect(page.locator("html")).toHaveAttribute("lang", locale);
			await openView(page, width, VIEWS[0]);
			await expect(page.locator('[data-panel="mobileAccount"] [data-position-pnl]')).toHaveCount(VIEWS[0].items);
			expect.soft(await page.evaluate(phonePnlProblems), locale).toEqual([]);
		}
		expect(outside).toEqual([]);
	});
}

for (const viewport of VIEWPORTS) {
	test(`compares account tables at ${viewport.width}px in every language with English`, async ({ page }, testInfo) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		await page.setViewportSize(viewport);
		const { findings: english, tabs: englishTabs } = await readLocale(page, viewport.width, "en");
		const englishKeys = new Set(english.map(key));
		const report: Record<string, unknown> = { en: english };
		expect.soft(summarize(english), "en").toEqual([...EN_PENDING[viewport.width]].sort());
		for (const locale of LOCALES) {
			const { findings, tabs } = await readLocale(page, viewport.width, locale);
			expect.soft(tabs, `${locale} renders its own catalog`).not.toBe(englishTabs);
			const localeOnly = findings.filter((finding) => !englishKeys.has(key(finding)));
			const localeKeys = new Set(findings.map(key));
			report[locale] = {
				localeOnly,
				sharedWithEnglish: findings.length - localeOnly.length,
				englishOnly: english.filter((finding) => !localeKeys.has(key(finding))).map(key),
			};
			expect
				.soft(summarize(localeOnly), locale)
				.toEqual([...(LOCALE_ONLY_PENDING[locale]?.[viewport.width] ?? [])].sort());
		}
		await attachReport(testInfo, viewport.width, report);
		expect(outside).toEqual([]);
	});
}
