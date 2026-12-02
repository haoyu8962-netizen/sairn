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
 * dated reading with the texts and measurements. Readings only Linux gives are listed apart (LINUX_*); for
 * those only CI's summary lines were captured (docs/layout-integrity.md, Linux readings).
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
	{ name: "orders-history", tab: "orders-history", items: 19, disclosures: true },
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

/**
 * Readings only Linux gives. CI runs these checks on the ubuntu-24.04 runner image (20261122.23.1 at the first
 * reading) in Playwright's headless Chromium (chromium-headless-shell v1217), with the image's fonts plus those
 * `playwright install --with-deps chromium` adds. First read on PR #66 (2026-12-02) from the summary lines CI
 * prints; the per-element report stays on the runner, so the elements behind them were not inspected. The same
 * commit reads none of them on macOS, in Chrome or in the same headless Chromium build, so they stay out of the
 * lists above and apply only on Linux. Like those lists they carry no anchor. Whether the columns should grow for
 * Linux is an open decision (docs/layout-integrity.md, Linux readings).
 */
const ON_LINUX = process.platform === "linux";

const LINUX_EN_PENDING: Partial<Record<Width, readonly string[]>> = {
	1100: ["history spilled cell-spill «Size» ×3"],
};

const LINUX_LOCALE_ONLY_PENDING: Partial<Record<Locale, Partial<Record<Width, readonly string[]>>>> = {
	ar: {
		1440: [
			"orders truncated table-scroll-container ×1",
			"positions spilled cell-spill «الأرباح والخسائر (ROE %) ▾عرض نسبة تغير السعر» ×1",
		],
		1100: [
			"orders truncated table-scroll-container ×1",
			"positions spilled cell-spill «الأرباح والخسائر (ROE %) ▾عرض نسبة تغير السعر» ×1",
		],
	},
};

/** Measured columns (MEASURED_COLUMNS below) that Linux reads with less than MIN_COLUMN_SLACK to spare. */
const LINUX_COLUMN_PENDING: Partial<Record<Locale, Partial<Record<Width, readonly string[]>>>> = {
	es: {
		1440: [
			"orders-history «Precio» 182.0px leaves 7.0px beyond «EjecuciónMercadoPrecio de protección $0.00012345»",
		],
		1100: [
			"orders-history «Precio» 182.0px leaves 7.0px beyond «EjecuciónMercadoPrecio de protección $0.00012345»",
		],
	},
};

function expectedReadings(listed: readonly string[] = [], linuxOnly: readonly string[] = []) {
	return [...listed, ...(ON_LINUX ? linuxOnly : [])].sort();
}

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
 * Every webfont face (IBM Plex Sans) whose unicode range covers a character drawn in that family under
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

/**
 * Columns covered by the layout measurements (docs/layout-integrity.md, 2026-11-28: widened, or for the TWAP
 * actions cleared by removing the disabled Pause), by view and column index. Each must
 * stay at least MIN_COLUMN_SLACK wider than its widest content (text, buttons and inline boxes such as the status
 * badge, plus the cell's padding, read with wrapping turned off) in every language, and no measured cell may wrap or render more lines than the
 * column's design has (the price column shows execution and protection or trigger on two lines), so a slightly
 * longer value or another font does not put the overflow back.
 */
const MEASURED_COLUMNS: Partial<Record<string, readonly { index: number; lines: number }[]>> = {
	positions: [{ index: 10, lines: 1 }],
	"twap-current": [{ index: 6, lines: 1 }],
	"orders-history": [
		{ index: 0, lines: 1 },
		{ index: 2, lines: 1 },
		{ index: 3, lines: 2 },
		{ index: 5, lines: 1 },
		{ index: 6, lines: 1 },
	],
};
const MIN_COLUMN_SLACK = 8;

function columnSlack({ root, columns }: { root: string; columns: readonly { index: number; lines: number }[] }) {
	const container = document.querySelector(root);
	const table = [...(container?.querySelectorAll("table") ?? [])].filter((entry) => entry.getBoundingClientRect().width > 0).at(-1);
	if (!table) throw new Error(`No visible table under ${root}`);
	const rows = [...table.querySelectorAll("tr")];
	const isHiddenText = (node: Node, cell: Element) => {
		for (let element = node.parentElement; element && element !== cell; element = element.parentElement) {
			const style = getComputedStyle(element);
			if (style.display === "none" || style.visibility === "hidden") return true;
			if (style.position === "absolute" && element.getBoundingClientRect().width <= 1) return true;
		}
		return false;
	};
	const measureCell = (cell: Element) => {
		const boxes: DOMRect[] = [];
		const textBoxes: DOMRect[] = [];
		const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (!node.textContent?.trim() || isHiddenText(node, cell)) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			textBoxes.push(...[...range.getClientRects()].filter((box) => box.width > 0 && box.height > 0));
		}
		boxes.push(...textBoxes);
		for (const control of cell.querySelectorAll("*")) {
			const style = getComputedStyle(control);
			const boxed =
				["BUTTON", "A", "IMG"].includes(control.tagName) ||
				control instanceof SVGSVGElement ||
				style.display.startsWith("inline-");
			if (!boxed || style.position === "absolute" || style.visibility === "hidden") continue;
			const box = control.getBoundingClientRect();
			if (box.width > 0 && box.height > 0) boxes.push(box);
		}
		if (boxes.length === 0) return { required: 0, lines: 0 };
		const style = getComputedStyle(cell);
		let lines = 0;
		let lineCenter = Number.NEGATIVE_INFINITY;
		let lineHalf = 0;
		for (const box of [...textBoxes].sort((a, b) => a.top + a.bottom - (b.top + b.bottom))) {
			const center = (box.top + box.bottom) / 2;
			if (center - lineCenter > Math.min(lineHalf, box.height / 2)) {
				lines += 1;
				lineCenter = center;
				lineHalf = box.height / 2;
			}
		}
		return {
			required:
				Math.max(...boxes.map((box) => box.right)) -
				Math.min(...boxes.map((box) => box.left)) +
				Number.parseFloat(style.paddingLeft) +
				Number.parseFloat(style.paddingRight),
			lines,
		};
	};
	const measureColumns = () =>
		columns.map(({ index }) => rows.map((row) => (row.children[index] ? measureCell(row.children[index]) : null)));
	const asLaidOut = measureColumns();
	const noWrap = document.createElement("style");
	noWrap.textContent = `${root} table, ${root} table * { white-space: nowrap !important; }`;
	document.head.append(noWrap);
	let unwrapped: ReturnType<typeof measureColumns>;
	try {
		table.getBoundingClientRect();
		unwrapped = measureColumns();
	} finally {
		noWrap.remove();
	}
	return columns.map(({ index, lines }, position) => {
		const header = rows[0]?.children[index];
		const result = {
			label: header?.textContent?.trim() ?? `column ${index}`,
			width: header?.getBoundingClientRect().width ?? 0,
			required: 0,
			widest: "",
			wrapped: [] as string[],
		};
		rows.forEach((row, rowIndex) => {
			const natural = unwrapped[position][rowIndex];
			const laidOut = asLaidOut[position][rowIndex];
			if (!natural || !laidOut) return;
			const text = row.children[index]?.textContent?.trim().slice(0, 60) ?? "";
			if (natural.required > result.required) {
				result.required = natural.required;
				result.widest = text;
			}
			if (laidOut.lines > natural.lines || laidOut.lines > lines) result.wrapped.push(text);
		});
		return result;
	});
}

/** The phone TWAP card's only action, Terminate, fills the card's content width (there is no Pause beside it). */
function phoneTerminateProblems(root: string) {
	const cards = [...(document.querySelector(root)?.querySelectorAll("article") ?? [])].filter(
		(card) => card.getBoundingClientRect().width > 0,
	);
	if (cards.length === 0) return ["no phone TWAP card"];
	return cards.flatMap((card, index) => {
		const buttons = [...card.children].filter((child) => child.tagName === "BUTTON");
		if (buttons.length !== 1) return [`TWAP card ${index}: ${buttons.length} action buttons, expected Terminate alone`];
		const style = getComputedStyle(card);
		const content = card.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
		const width = buttons[0].getBoundingClientRect().width;
		return width < content - 1 ? [`TWAP card ${index}: Terminate is ${width.toFixed(1)}px of ${content.toFixed(1)}px`] : [];
	});
}

function scrollExtent(root: string) {
	const container = document.querySelector(root);
	const table = [...(container?.querySelectorAll("table") ?? [])].filter((entry) => entry.getBoundingClientRect().width > 0).at(-1);
	const viewport = table?.closest('[data-slot="scroll-area-viewport"]');
	if (!viewport) throw new Error(`No scroll viewport around the table under ${root}`);
	return { scrollWidth: viewport.scrollWidth, clientWidth: viewport.clientWidth };
}

async function readLocale(page: Page, width: number, locale: Locale) {
	await page.goto(`/account-tables.html?locale=${locale}`);
	await expect(page.locator("html")).toHaveAttribute("lang", locale);
	const root = isDesktop(width) ? '[data-panel="accountTable"]' : '[data-panel="mobileAccount"]';
	const tabs = await page.locator(`${root} [role="tablist"]`).first().innerText();
	const findings: ViewFinding[] = [];
	const columnProblems: string[] = [];
	for (const view of VIEWS) {
		await openView(page, width, view);
		for (const finding of await findLayoutIntegrityIssues(page, { root })) findings.push({ ...finding, view: view.name });
		for (const finding of await findTableCellSpill(page, { root })) findings.push({ ...finding, view: view.name });
		const columns = isDesktop(width) ? MEASURED_COLUMNS[view.name] : undefined;
		if (columns) {
			for (const column of await page.evaluate(columnSlack, { root, columns })) {
				if (column.width - column.required < MIN_COLUMN_SLACK) {
					columnProblems.push(
						`${view.name} «${column.label}» ${column.width.toFixed(1)}px leaves ${(column.width - column.required).toFixed(1)}px beyond «${column.widest}»`,
					);
				}
				for (const text of column.wrapped) columnProblems.push(`${view.name} «${column.label}» wraps «${text}»`);
			}
		}
		if (view.name === "twap-current" && !isDesktop(width)) {
			for (const problem of await page.evaluate(phoneTerminateProblems, root)) columnProblems.push(problem);
		}
		if (view.name === "orders-history" && isDesktop(width)) {
			const longPriceRow = page.locator(`${root} table:visible tbody tr`).filter({ hasText: "PURR/USDC" });
			await expect(longPriceRow).toHaveCount(1);
			const protectionPrice = longPriceRow.locator("td").nth(3).locator("bdi").filter({ hasText: /^[\u200e\u200f]*\$?0\.00012345$/ });
			await expect(protectionPrice).toHaveCount(1);
			await expect(protectionPrice).toBeVisible();
			const rows = page.locator(`${root} table:visible tbody tr`);
			const partialRow = rows.filter({ hasText: "2,469.12" });
			await expect(partialRow).toHaveCount(1);
			const filledStatus = (await rows.filter({ hasText: "BTC/USDC" }).locator("td").nth(5).innerText()).trim();
			const partialStatus = partialRow.locator("td").nth(5);
			await expect(partialStatus).toHaveText(/\S/);
			await expect(partialStatus).not.toHaveText(filledStatus);
			if (locale === "en") await expect(partialStatus).toHaveText("Partially filled");
			const { scrollWidth, clientWidth } = await page.evaluate(scrollExtent, root);
			if (width >= 1440 && scrollWidth > clientWidth) {
				columnProblems.push(`orders-history scrolls sideways at ${width}px (${scrollWidth} > ${clientWidth})`);
			}
		}
	}
	return { findings, tabs, columnProblems };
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
 * A phone position card's PnL row (the amount and the return in brackets) must read as one line at the narrow
 * phone widths: each value unbroken and in one left-to-right isolate, both on the same line, inside the card
 * and every clipping ancestor, and clear of the 44px share button. Lines are told apart by the text boxes' tops
 * (2px tolerance), because the layout-integrity probe does not see a value that wraps inside its own box. Every
 * card must carry exactly one of each marker, and the ETH card must show the fixture's longest pair.
 */
const PHONE_PNL_WIDTHS = [320, 375, 390] as const;
const LONGEST_PNL = { market: "ETH", amount: "+$1,371,742.43", ratio: "(+1,894.7%)" };

function phonePnlProblems({ cards: expectedCards, longest }: { cards: number; longest: typeof LONGEST_PNL }) {
	const problems: string[] = [];
	const root = document.querySelector('[data-panel="mobileAccount"]');
	if (!root) return ["missing phone account root"];
	if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
		problems.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${document.documentElement.clientWidth})`);
	}
	const bare = (text: string | null | undefined) => (text ?? "").replace(/[\u200e\u200f]/g, "").trim();
	const textBoxes = (element: Element) => {
		const boxes: DOMRect[] = [];
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (!node.textContent?.trim()) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			boxes.push(...[...range.getClientRects()].filter((box) => box.width > 0 && box.height > 0));
		}
		return boxes;
	};
	const clippedBy = (element: Element, card: Element, boxes: DOMRect[]) => {
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		const starts = new Set<Element>();
		for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.parentElement) starts.add(node.parentElement);
		const clips = new Set<Element>([card]);
		for (const start of starts) {
			for (let ancestor: Element | null = start; ancestor && ancestor !== card; ancestor = ancestor.parentElement) {
				const style = getComputedStyle(ancestor);
				if (/hidden|clip|auto|scroll/.test(`${style.overflowX} ${style.overflowY}`)) clips.add(ancestor);
			}
		}
		for (const clip of clips) {
			const border = clip.getBoundingClientRect();
			const left = border.left + clip.clientLeft;
			const top = border.top + clip.clientTop;
			const right = left + clip.clientWidth;
			const bottom = top + clip.clientHeight;
			if (boxes.some((box) => box.left < left - 0.5 || box.right > right + 0.5 || box.top < top - 0.5 || box.bottom > bottom + 0.5)) {
				return clip === card ? "the card" : clip.tagName.toLowerCase();
			}
		}
		return null;
	};
	const lineCount = (tops: number[]) =>
		[...tops].sort((a, b) => a - b).filter((top, index, sorted) => index === 0 || top - sorted[index - 1] > 2).length;
	const cards = [...root.querySelectorAll("[data-account-card]")];
	if (cards.length !== expectedCards) problems.push(`${cards.length} position cards, expected ${expectedCards}`);
	let longestCards = 0;
	cards.forEach((card, index) => {
		const markers = ["[data-position-pnl]", "[data-position-roe]", "[data-position-pnl-share]"].map((selector) =>
			card.querySelectorAll(selector),
		);
		if (markers.some((found) => found.length !== 1)) {
			problems.push(`card ${index}: expected one amount, return and share button, found ${markers.map((found) => found.length).join("/")}`);
			return;
		}
		const [amount, ratio, shareButton] = markers.map((found) => found[0] as Element);
		const share = shareButton.getBoundingClientRect();
		if (share.width < 44 || share.height < 44) problems.push(`card ${index}: share button ${share.width}×${share.height}px`);
		const marketButton = card.querySelector("button[aria-label] span");
		if (bare(marketButton?.textContent) === longest.market) {
			longestCards += 1;
			if (bare(amount.textContent) !== longest.amount || bare(ratio.textContent) !== longest.ratio) {
				problems.push(`card ${index}: ${longest.market} shows «${bare(amount.textContent)} ${bare(ratio.textContent)}»`);
			}
		}
		const lineTops: number[] = [];
		for (const element of [amount, ratio]) {
			const label = `card ${index} «${element.textContent?.trim()}»`;
			const isolates = element.querySelectorAll(":scope > bdi");
			if (isolates.length !== 1 || isolates[0].getAttribute("dir") !== "ltr" || isolates[0].textContent !== element.textContent) {
				problems.push(`${label}: not exactly one left-to-right isolate`);
			}
			const boxes = textBoxes(element);
			if (boxes.length === 0) {
				problems.push(`${label}: no line box`);
				continue;
			}
			const tops = boxes.map((box) => box.top);
			if (lineCount(tops) > 1) problems.push(`${label}: wraps onto ${lineCount(tops)} lines`);
			lineTops.push(Math.min(...tops));
			const clipper = clippedBy(element, card, boxes);
			if (clipper) problems.push(`${label}: cut off by ${clipper}`);
			if (
				boxes.some(
					(box) =>
						box.left < share.right - 0.5 &&
						box.right > share.left + 0.5 &&
						box.top < share.bottom - 0.5 &&
						box.bottom > share.top + 0.5,
				)
			) {
				problems.push(`${label}: overlaps the share button`);
			}
		}
		if (lineTops.length === 2 && Math.abs(lineTops[0] - lineTops[1]) > 2) {
			problems.push(`card ${index}: amount and return on different lines`);
		}
	});
	if (longestCards !== 1) problems.push(`${longestCards} ${longest.market} cards, expected one with ${longest.amount} ${longest.ratio}`);
	return problems;
}

// Each comparison is followed by one PnL check, so sharding by test (`--fully-parallel --shard`) gives every CI job one
// of the long comparisons and one of the short checks.
VIEWPORTS.forEach((viewport, index) => {
	const width = PHONE_PNL_WIDTHS[index];
	test(`compares account tables at ${viewport.width}px in every language with English`, async ({ page }, testInfo) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		await page.setViewportSize(viewport);
		const {
			findings: english,
			tabs: englishTabs,
			columnProblems: englishColumns,
		} = await readLocale(page, viewport.width, "en");
		const englishKeys = new Set(english.map(key));
		const report: Record<string, unknown> = { en: english };
		expect
			.soft(summarize(english), "en")
			.toEqual(expectedReadings(EN_PENDING[viewport.width], LINUX_EN_PENDING[viewport.width]));
		expect.soft(englishColumns, "en measured columns").toEqual([]);
		for (const locale of LOCALES) {
			const { findings, tabs, columnProblems } = await readLocale(page, viewport.width, locale);
			expect.soft(tabs, `${locale} renders its own catalog`).not.toBe(englishTabs);
			expect
				.soft([...columnProblems].sort(), `${locale} measured columns`)
				.toEqual(expectedReadings([], LINUX_COLUMN_PENDING[locale]?.[viewport.width]));
			const localeOnly = findings.filter((finding) => !englishKeys.has(key(finding)));
			const localeKeys = new Set(findings.map(key));
			report[locale] = {
				localeOnly,
				sharedWithEnglish: findings.length - localeOnly.length,
				englishOnly: english.filter((finding) => !localeKeys.has(key(finding))).map(key),
			};
			expect
				.soft(summarize(localeOnly), locale)
				.toEqual(
					expectedReadings(LOCALE_ONLY_PENDING[locale]?.[viewport.width], LINUX_LOCALE_ONLY_PENDING[locale]?.[viewport.width]),
				);
		}
		await attachReport(testInfo, viewport.width, report);
		expect(outside).toEqual([]);
	});

	test(`keeps each phone position PnL row on one line at ${width}px in every language`, async ({ page }) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		await page.setViewportSize({ width, height: 844 });
		for (const locale of ["en", ...LOCALES] as const) {
			await page.goto(`/account-tables.html?locale=${locale}`);
			await expect(page.locator("html")).toHaveAttribute("lang", locale);
			await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
			await openView(page, width, VIEWS[0]);
			expect
				.soft(await page.evaluate(phonePnlProblems, { cards: VIEWS[0].items, longest: LONGEST_PNL }), locale)
				.toEqual([]);
		}
		expect(outside).toEqual([]);
	});
});
