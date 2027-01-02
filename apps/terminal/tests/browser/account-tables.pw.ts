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
	{ name: "twap-current", tab: "twap", subview: "current", items: 3, disclosures: false },
	{ name: "twap-history", tab: "twap", subview: "history", items: 6, disclosures: false },
	{ name: "twap-fills", tab: "twap", subview: "fills", items: 3, disclosures: false },
	{ name: "history", tab: "history", items: 8, disclosures: true },
	{ name: "funding", tab: "funding", items: 5, disclosures: true },
	{ name: "orders-history", tab: "orders-history", items: 20, disclosures: true },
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
		"orders truncated table-scroll-container «Price» ×1",
		"orders truncated table-scroll-container «Stop Limit» ×1",
		"orders truncated table-scroll-container «Take Profit Limit» ×1",
		"orders truncated table-scroll-container ×2",
		"positions spilled cell-spill «Funding» ×1",
		"positions spilled cell-spill «Market» ×1",
		"positions spilled cell-spill «Size» ×3",
	],
	1100: [
		"history spilled cell-spill «Direction» ×1",
		"orders spilled cell-spill «Price» ×2",
		"orders truncated table-scroll-container «Price» ×1",
		"orders truncated table-scroll-container «Stop Limit» ×1",
		"orders truncated table-scroll-container «Take Profit Limit» ×1",
		"orders truncated table-scroll-container ×2",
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
		// A position card's share button sits right after its PnL and its 44px hit area may cover the middle of the
		// card's disclosure button (docs/mobile-positions-one-row-spec.md §3.1), so the press goes to the padding at the
		// button's top-left corner, which no control of any card covers in either direction.
		while ((await collapsed.count()) > 0) await collapsed.first().click({ position: { x: 8, y: 8 } });
		const expanded = panel.locator(`${PHONE_CARD} button[aria-expanded="true"][aria-controls]`);
		await expect(expanded).toHaveCount(view.disclosures ? view.items : 0);
		for (const disclosure of await expanded.all()) {
			const details = await disclosure.getAttribute("aria-controls");
			await expect(page.locator(`[id=${JSON.stringify(details ?? "")}]`)).toBeVisible();
		}
		// The arrow turns for 200ms, and a turning square's bounding box is up to 3.3px wider on each side than at rest.
		await expect
			.poll(() =>
				panel
					.locator(`${PHONE_CARD} > div > svg[aria-hidden]`)
					.evaluateAll((arrows) => arrows.filter((arrow) => arrow.getAnimations().length > 0).length),
			)
			.toBe(0);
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
	"twap-current": [{ index: 5, lines: 1 }],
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

/** The one TWAP still waiting for its trigger names its price, and the wrapped text stays inside its 56px row. */
function desktopTwapWaitingProblems(root: string) {
	const rows = [...(document.querySelector(root)?.querySelectorAll("tbody tr") ?? [])].filter(
		(row) => row.getBoundingClientRect().width > 0,
	);
	const waiting = rows.flatMap((row) => {
		const text = row.querySelectorAll("td")[4]?.querySelector("span.whitespace-normal");
		return text ? [{ row: row.getBoundingClientRect(), text: text.getBoundingClientRect(), label: text.textContent ?? "" }] : [];
	});
	if (waiting.length !== 1) return [`${waiting.length} waiting TWAP rows, expected 1`];
	return waiting
		.filter(({ row, text, label }) => !/12\D?345/.test(label) || text.top < row.top + 4 || text.bottom > row.bottom - 4)
		.map(({ text, label }) => `waiting TWAP «${label}» is ${text.height.toFixed(1)}px high in a 56px row`);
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
		if (view.name === "twap-current") {
			const readProblems = isDesktop(width) ? desktopTwapWaitingProblems : phoneTerminateProblems;
			for (const problem of await page.evaluate(readProblems, root)) columnProblems.push(problem);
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
			const wholePositionSize = rows.last().locator("td").nth(4);
			await expect(wholePositionSize).toHaveText(/\p{L}/u);
			if (locale === "en") await expect(wholePositionSize).toHaveText("Close Position");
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
 * A phone position card's header lays Market, Size and PNL out on one row when the card is at least
 * `--container-position-card-one-row` wide (a container query on the card), and on two rows (PNL under Market
 * and Size) below it (docs/mobile-positions-one-row-spec.md). Each width expects one layout on both the Trade page
 * and the Portfolio page, whose cards are one `px-4` narrower: two rows at 320px, one row at 375 and 390px, and
 * one row at the threshold itself (`PHONE_PNL_THRESHOLD_WIDTH`).
 *
 * In either layout every segment stays unbroken (the amount, the return, the Size number and unit, the
 * market name, the DEX tag, the side and leverage), inside the card and every clipping ancestor, and the amount and
 * the return each sit in exactly one left-to-right isolate. On two rows the amount and the return share one line;
 * on one row the return starts the next line at the amount's inline start. The three
 * columns and the disclosure arrow do not overlap, the share button's visible icon covers no text, its hit area
 * (the button's `::after`) is at least 44×44px and reaches neither the market name button nor the arrow. Lines are told apart by
 * the text boxes' tops (2px tolerance), because the layout-integrity probe does not see a value that wraps inside
 * its own box. Every card must carry exactly one of each marker, and the ETH card must show the fixture's longest
 * pair. Readings come from Chromium only.
 */
const PHONE_PNL_WIDTHS = [320, 375, 390] as const;
const PHONE_PNL_SURFACES = ["trade", "portfolio"] as const;
type PhonePnlLayout = "one" | "two";
const PHONE_PNL_LAYOUT: Record<(typeof PHONE_PNL_WIDTHS)[number], PhonePnlLayout> = { 320: "two", 375: "one", 390: "one" };
/** Trade-page viewport whose cards are exactly `--container-position-card-one-row` (310px) wide inside their border. */
const PHONE_PNL_THRESHOLD_WIDTH = 340;
const LONGEST_PNL = { market: "ETH", amount: "+$1,371,742.43", ratio: "+1,894.7%" };

interface PhonePnlInput {
	cards: number;
	/** The card that must show the fixture's longest pair, or `null` for data without one (the long-data check). */
	longest: typeof LONGEST_PNL | null;
	/** `any`: the header may take either layout, as it does when its content does not fit on one row. */
	layout: PhonePnlLayout | "any";
}

function phonePnlProblems({ cards: expectedCards, longest, layout }: PhonePnlInput) {
	const problems: string[] = [];
	const root = document.querySelector('[data-panel="mobileAccount"]');
	if (!root) return ["missing phone account root"];
	if (document.documentElement.scrollWidth > document.documentElement.clientWidth) {
		problems.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${document.documentElement.clientWidth})`);
	}
	const rtl = getComputedStyle(root).direction === "rtl";
	const bare = (text: string | null | undefined) => (text ?? "").replace(/[‎‏]/g, "").trim();
	const textBoxes = (element: Element) => {
		const boxes: DOMRect[] = [];
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (!node.textContent?.trim() || node.parentElement?.closest(".sr-only")) continue;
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
	const overlaps = (a: DOMRect, b: DOMRect) =>
		a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
	const lineCount = (tops: number[]) =>
		[...tops].sort((a, b) => a - b).filter((top, index, sorted) => index === 0 || top - sorted[index - 1] > 2).length;
	const contentBox = (element: Element) => {
		const boxes = textBoxes(element);
		const others = [...element.querySelectorAll("button[data-position-pnl-share], span[aria-hidden]")].map((child) =>
			child.getBoundingClientRect(),
		);
		const all = [...boxes, ...others].filter((box) => box.width > 0 && box.height > 0);
		if (all.length === 0) return null;
		return new DOMRect(
			Math.min(...all.map((box) => box.left)),
			Math.min(...all.map((box) => box.top)),
			Math.max(...all.map((box) => box.right)) - Math.min(...all.map((box) => box.left)),
			Math.max(...all.map((box) => box.bottom)) - Math.min(...all.map((box) => box.top)),
		);
	};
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
		const columns = (["market", "size", "pnl"] as const).map((name) => card.querySelector(`[data-position-column="${name}"]`));
		if (columns.some((column) => column === null)) {
			problems.push(`card ${index}: missing a header column`);
			return;
		}
		const [marketColumn, sizeColumn, pnlColumn] = columns as Element[];
		const marketTop = marketColumn.getBoundingClientRect().top;
		const pnlTop = pnlColumn.getBoundingClientRect().top;
		const actualLayout: PhonePnlLayout = pnlTop > marketTop + 2 ? "two" : "one";
		if (layout !== "any" && actualLayout !== layout) problems.push(`card ${index}: header on ${actualLayout === "one" ? "one row" : "two rows"}, expected ${layout === "one" ? "one row" : "two rows"}`);
		const arrow = card.querySelector(":scope > div > svg[aria-hidden]");
		const columnBoxes = [marketColumn, sizeColumn, pnlColumn].map(contentBox);
		const columnNames = ["market", "size", "pnl"];
		const placed = columnBoxes.map((box, column) => ({ name: columnNames[column], box }));
		if (arrow) placed.push({ name: "arrow", box: arrow.getBoundingClientRect() });
		for (let first = 0; first < placed.length; first += 1) {
			for (let second = first + 1; second < placed.length; second += 1) {
				const a = placed[first].box;
				const b = placed[second].box;
				if (a && b && overlaps(a, b)) problems.push(`card ${index}: ${placed[first].name} overlaps ${placed[second].name}`);
			}
		}
		const share = shareButton.getBoundingClientRect();
		const hit = getComputedStyle(shareButton, "::after");
		const hitWidth = Number.parseFloat(hit.width);
		const hitHeight = Number.parseFloat(hit.height);
		if (!(hitWidth >= 44 && hitHeight >= 44)) problems.push(`card ${index}: share hit area ${hit.width}×${hit.height}`);
		const centerY = share.top + share.height / 2;
		const hitBox = new DOMRect(share.left + Number.parseFloat(hit.left), centerY - hitHeight / 2, hitWidth, hitHeight);
		const marketButton = marketColumn.querySelector("button");
		if (marketButton && overlaps(hitBox, marketButton.getBoundingClientRect())) {
			problems.push(`card ${index}: share hit area covers the market name button`);
		}
		if (arrow && overlaps(hitBox, arrow.getBoundingClientRect())) problems.push(`card ${index}: share hit area covers the arrow`);
		const headerText = [marketColumn, sizeColumn, pnlColumn].flatMap((column) => textBoxes(column));
		if (headerText.some((box) => overlaps(box, share))) problems.push(`card ${index}: share icon covers text`);
		const marketName = card.querySelector("[data-position-market-segment]");
		if (longest && bare(marketName?.textContent) === longest.market) {
			longestCards += 1;
			if (bare(amount.textContent) !== longest.amount || bare(ratio.textContent) !== longest.ratio) {
				problems.push(`card ${index}: ${longest.market} shows «${bare(amount.textContent)} ${bare(ratio.textContent)}»`);
			}
		}
		const segments = [
			...card.querySelectorAll("[data-position-market-segment], [data-position-size-number], [data-position-size-unit]"),
		];
		if (card.querySelectorAll("[data-position-market-segment]").length < 2) problems.push(`card ${index}: market segments missing`);
		if (card.querySelectorAll("[data-position-size-number]").length !== 1) problems.push(`card ${index}: size number missing`);
		for (const element of segments) {
			const label = `card ${index} «${element.textContent?.trim()}»`;
			const boxes = textBoxes(element);
			if (boxes.length === 0) {
				problems.push(`${label}: no line box`);
				continue;
			}
			if (lineCount(boxes.map((box) => box.top)) > 1) problems.push(`${label}: wraps onto ${lineCount(boxes.map((box) => box.top))} lines`);
			const clipper = clippedBy(element, card, boxes);
			if (clipper) problems.push(`${label}: cut off by ${clipper}`);
		}
		const lines: { top: number; start: number }[] = [];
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
			const box = element.getBoundingClientRect();
			lines.push({ top: Math.min(...tops), start: rtl ? box.right : box.left });
			const clipper = clippedBy(element, card, boxes);
			if (clipper) problems.push(`${label}: cut off by ${clipper}`);
		}
		if (lines.length === 2) {
			const sameLine = Math.abs(lines[0].top - lines[1].top) <= 2;
			if (layout === "two" && !sameLine) problems.push(`card ${index}: amount and return on different lines`);
			if (layout === "one" && sameLine) problems.push(`card ${index}: amount and return share a line on a one-row card`);
			if (layout !== "two" && !sameLine) {
				const lineHeight = Number.parseFloat(getComputedStyle(amount).lineHeight) || 17;
				const below = lines[1].top - lines[0].top;
				if (below < lineHeight - 2 || below > lineHeight + 2) problems.push(`card ${index}: return is not on the line after the amount`);
				if (Math.abs(lines[0].start - lines[1].start) > 1) problems.push(`card ${index}: return does not start at the amount's inline start`);
			}
		}
	});
	if (longest && longestCards !== 1) {
		problems.push(`${longestCards} ${longest.market} cards, expected one with ${longest.amount} ${longest.ratio}`);
	}
	return problems;
}

/**
 * Long data on the phone position cards (docs/mobile-positions-one-row-spec.md, C12): nine-digit sizes and amounts,
 * the widest market names and a non-USDC collateral (`?positions=long`). Whatever layout the header takes, no card
 * scrolls or overflows sideways, every header text box stays inside its card, the share button is inside the card
 * and on top at nine points of its box, and the disclosure arrow is inside the card with its centre reaching the
 * card's disclosure button (the arrow takes no pointer), as do the other eight points of its box: the share
 * button's 44px hit area extends over the amounts, never over the arrow.
 */
const LONG_POSITION_CARDS = 4;
const LONG_POSITION_VIEW: View = { name: "positions-long", tab: "positions", items: LONG_POSITION_CARDS, disclosures: true };
const LONG_POSITION_VIEWPORTS = [
	{ width: 320, height: 640 },
	{ width: 375, height: 812 },
	{ width: 390, height: 844 },
	{ width: 667, height: 375 },
	{ width: 568, height: 320 },
] as const;
const LONG_POSITION_LOCALES = ["en", "ar", "ru"] as const;

function phoneCardContainmentProblems() {
	const problems: string[] = [];
	const cards = [...document.querySelectorAll('[data-panel="mobileAccount"] [data-account-card]')];
	const textBoxes = (element: Element) => {
		const boxes: DOMRect[] = [];
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (!node.textContent?.trim() || node.parentElement?.closest(".sr-only")) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			boxes.push(...[...range.getClientRects()].filter((box) => box.width > 0 && box.height > 0));
		}
		return boxes;
	};
	const ninePoints = (box: DOMRect) =>
		[0.15, 0.5, 0.85].flatMap((x) => [0.15, 0.5, 0.85].map((y) => [box.left + box.width * x, box.top + box.height * y]));
	cards.forEach((card, index) => {
		if (card.scrollWidth > card.clientWidth + 0.5) problems.push(`card ${index}: scrollWidth ${card.scrollWidth} > ${card.clientWidth}`);
		const border = card.getBoundingClientRect();
		const inner = new DOMRect(border.left + card.clientLeft, border.top + card.clientTop, card.clientWidth, card.clientHeight);
		const inside = (box: DOMRect) =>
			box.left >= inner.left - 0.5 && box.right <= inner.right + 0.5 && box.top >= inner.top - 0.5 && box.bottom <= inner.bottom + 0.5;
		const header = card.querySelector(":scope > div");
		if (!header) {
			problems.push(`card ${index}: no header`);
			return;
		}
		for (const box of textBoxes(header)) {
			if (!inside(box)) problems.push(`card ${index}: header text at ${Math.round(box.left)}–${Math.round(box.right)} leaves the card ${Math.round(inner.left)}–${Math.round(inner.right)}`);
		}
		const share = card.querySelector<HTMLElement>("button[data-position-pnl-share]");
		const arrow = header.querySelector(":scope > svg[aria-hidden]");
		const disclosure = header.querySelector(":scope > button[aria-expanded]");
		if (!share || !arrow || !disclosure) {
			problems.push(`card ${index}: share button, arrow or disclosure missing`);
			return;
		}
		header.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
		const scrolled = card.getBoundingClientRect();
		inner.x = scrolled.left + card.clientLeft;
		inner.y = scrolled.top + card.clientTop;
		const shareBox = share.getBoundingClientRect();
		const arrowBox = arrow.getBoundingClientRect();
		if (!inside(shareBox)) problems.push(`card ${index}: share button outside the card`);
		if (!inside(arrowBox)) problems.push(`card ${index}: arrow outside the card`);
		const shareHits = ninePoints(shareBox).filter(([x, y]) => {
			const hit = document.elementFromPoint(x, y);
			return hit !== null && (hit === share || share.contains(hit));
		}).length;
		if (shareHits !== 9) problems.push(`card ${index}: share button on top at ${shareHits}/9 points`);
		const arrowCentre = document.elementFromPoint(arrowBox.left + arrowBox.width / 2, arrowBox.top + arrowBox.height / 2);
		const arrowCovered = ninePoints(arrowBox).filter(([x, y]) => {
			const hit = document.elementFromPoint(x, y);
			return hit !== disclosure;
		}).length;
		if (arrowCentre !== disclosure) problems.push(`card ${index}: the arrow's centre does not reach its disclosure`);
		if (arrowCovered > 0) problems.push(`card ${index}: ${arrowCovered}/9 arrow points do not reach the disclosure`);
	});
	return problems;
}


/**
 * The positions table is wider than the account panel at 1440 and 1100px, so its Actions column (each row's
 * Limit / Market / Reverse and the header's Close All Positions) stays at the inline end of the scroll viewport
 * (`.claude/rules/style-ui-guide.md`, Account table scrolling). Readings come from Playwright's protocol events
 * and programmatic scrolling in Chromium only.
 */
const STICKY_POSITION_WIDTHS = [1440, 1100] as const;
const STICKY_POSITION_LOCALES = ["en", "ar"] as const;
const POSITIONS_REGION_NAME: Record<(typeof STICKY_POSITION_LOCALES)[number], string> = { en: "Positions", ar: "المراكز" };

/**
 * Body text the sticky Actions column covers once the table is scrolled to its inline end, as
 * `«column» ×rows`. The one entry is the Funding value EN_PENDING already lists as a cell spill
 * (`+1,234.57 USDT`, about 90px in the 78px column, read 2026-12-03 on macOS Chromium): the column now covers
 * the spilled tail instead of showing it over the Actions cell's empty start. It waits for an operator decision
 * on the Funding column width (docs/layout-integrity.md, Sticky Actions column).
 */
const STICKY_COVERED_PENDING: Record<(typeof STICKY_POSITION_LOCALES)[number], Record<(typeof STICKY_POSITION_WIDTHS)[number], readonly string[]>> = {
	en: { 1440: ["«Funding» ×1"], 1100: ["«Funding» ×1"] },
	ar: { 1440: ["«التمويل» ×1"], 1100: ["«التمويل» ×1"] },
};

/** A 1200px-tall window, so that every positions row can be hit-tested: the fixture page is one such window tall at 1440px and taller than it at 1100px. */
async function openPositions(page: Page, width: number, locale: Locale) {
	await page.setViewportSize({ width, height: 1200 });
	await page.goto(`/account-tables.html?locale=${locale}`);
	await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
	return openView(page, width, VIEWS[0]);
}

/** Scrolls the positions viewport to its inline start or end and reports where the Actions column's controls are. */
function stickyActionProblems({ root, atEnd }: { root: string; atEnd: boolean }) {
	const viewport = document.querySelector<HTMLElement>(`${root} [data-slot="scroll-area-viewport"]`);
	const table = viewport?.querySelector("table");
	if (!viewport || !table?.tHead) return { problems: ["no positions table"], covered: [] as string[] };
	const rtl = getComputedStyle(viewport).direction === "rtl";
	const range = viewport.scrollWidth - viewport.clientWidth;
	viewport.scrollTop = 0;
	viewport.scrollLeft = atEnd ? (rtl ? -range : range) : 0;
	const problems: string[] = [];
	const covered = new Map<string, number>();
	const frame = viewport.getBoundingClientRect();
	const left = frame.left + viewport.clientLeft;
	const right = left + viewport.clientWidth;
	const headRow = table.tHead.rows[0];
	const corner = headRow.cells[headRow.cells.length - 1];
	const headerBottom = corner.getBoundingClientRect().bottom;
	const opaque = (element: Element) => {
		const color = getComputedStyle(element).backgroundColor;
		const alpha = /rgba\([^)]*,\s*([\d.]+)\)/u.exec(color)?.[1];
		return color.startsWith("rgb(") || alpha === "1";
	};
	const topmostAt = (control: Element) => {
		const box = control.getBoundingClientRect();
		const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
		if (hit && control.contains(hit)) return null;
		const name = hit ? `${hit.tagName.toLowerCase()}${hit.getAttribute("data-slot") ? `[${hit.getAttribute("data-slot")}]` : ""}` : "nothing";
		return `${name} at y ${(box.top + box.height / 2).toFixed(1)} (viewport ${frame.top.toFixed(1)}–${frame.bottom.toFixed(1)})`;
	};
	const inside = (label: string, control: Element) => {
		const box = control.getBoundingClientRect();
		if (box.left < left - 0.5 || box.right > right + 0.5) {
			problems.push(`${label} spans ${box.left.toFixed(1)}–${box.right.toFixed(1)} outside ${left.toFixed(1)}–${right.toFixed(1)}`);
		} else {
			const blocker = topmostAt(control);
			if (blocker) problems.push(`${label} is not the topmost element at its centre: ${blocker}`);
		}
	};
	if (!opaque(corner)) problems.push(`the Actions header is ${getComputedStyle(corner).backgroundColor}`);
	const closeAll = corner.querySelector("button");
	if (!closeAll) problems.push("no Close All Positions button");
	else inside("Close All Positions", closeAll);
	const rows = [...(table.tBodies[0]?.rows ?? [])];
	if (rows.length === 0) problems.push("no body rows");
	rows.forEach((row, index) => {
		viewport.scrollTop = Math.max(0, row.offsetTop - (headerBottom - frame.top - viewport.clientTop));
		const sticky = row.cells[row.cells.length - 1];
		if (!opaque(sticky)) problems.push(`row ${index} Actions cell is ${getComputedStyle(sticky).backgroundColor}`);
		const buttons = [...sticky.querySelectorAll("button")];
		if (buttons.length !== 3) problems.push(`row ${index} has ${buttons.length} inline actions`);
		for (const button of buttons) inside(`row ${index} ${button.textContent}`, button);
		if (!atEnd) return;
		const stickyBox = sticky.getBoundingClientRect();
		for (const cell of [...row.cells].slice(0, -1)) {
			const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				if (!node.textContent?.trim() || !node.parentElement || node.parentElement.closest("[hidden], .sr-only")) continue;
				const text = document.createRange();
				text.selectNodeContents(node);
				const box = text.getBoundingClientRect();
				if (box.width === 0) continue;
				const under = rtl ? box.left < stickyBox.right - 0.5 : box.right > stickyBox.left + 0.5;
				if (!under) continue;
				const label = `«${headRow.cells[cell.cellIndex]?.textContent?.trim()}»`;
				covered.set(label, (covered.get(label) ?? 0) + 1);
				break;
			}
		}
	});
	viewport.scrollTop = 0;
	if (atEnd) {
		const lastColumn = headRow.cells[headRow.cells.length - 2].getBoundingClientRect();
		const cornerBox = corner.getBoundingClientRect();
		const clear = rtl ? lastColumn.left >= cornerBox.right - 0.5 : lastColumn.right <= cornerBox.left + 0.5;
		if (!clear) problems.push("the last scrolling column stays under the Actions column at the inline end");
	}
	return { problems, covered: [...covered].map(([label, count]) => `${label} ×${count}`).sort() };
}

/**
 * The positions viewport is a named region and a tab stop exactly while its content overflows, and follows
 * content that grows or shrinks while the viewport keeps its size (rows added or removed). A window this wide
 * gives the account panel more room than the table's 1380px minimum, so the table fits on both axes and must
 * fill the viewport; injected styles then make the rows taller and the table wider without resizing the viewport.
 */
const WIDE_POSITIONS_WINDOW = { width: 2200, height: 1200 } as const;

function readRegionState(selector: string) {
	const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
	const table = viewport?.querySelector("table");
	if (!viewport || !table) return null;
	return {
		role: viewport.getAttribute("role"),
		name: viewport.getAttribute("aria-label"),
		tabIndex: viewport.tabIndex,
		overflowX: viewport.scrollWidth > viewport.clientWidth,
		overflowY: viewport.scrollHeight > viewport.clientHeight,
		tableWidth: Math.round(table.getBoundingClientRect().width),
		viewportWidth: viewport.clientWidth,
	};
}

type RegionState = NonNullable<ReturnType<typeof readRegionState>>;

async function regionFollowsContentProblems(page: Page, root: string, name: string) {
	const problems: string[] = [];
	const viewportSelector = `${root} [data-slot="scroll-area-viewport"]`;
	const matches = (state: RegionState | null, overflowing: { x: boolean; y: boolean }) => {
		if (!state || state.overflowX !== overflowing.x || state.overflowY !== overflowing.y) return false;
		const region = overflowing.x || overflowing.y;
		return region
			? state.role === "region" && state.name === name && state.tabIndex === 0
			: state.role === "presentation" && state.name === null && state.tabIndex === -1;
	};
	const settleOn = async (step: string, overflowing: { x: boolean; y: boolean }) => {
		let state = await page.evaluate(readRegionState, root);
		for (let attempt = 0; attempt < 40 && !matches(state, overflowing); attempt += 1) {
			await page.waitForTimeout(50);
			state = await page.evaluate(readRegionState, root);
		}
		if (!state) {
			problems.push(`${step}: no positions table`);
		} else if (!matches(state, overflowing)) {
			const axes = (x: boolean, y: boolean) => `${x ? "x" : "-"}${y ? "y" : "-"}`;
			problems.push(
				`${step}: overflow ${axes(state.overflowX, state.overflowY)} (expected ${axes(overflowing.x, overflowing.y)}), role ${state.role} «${state.name}», tabIndex ${state.tabIndex}`,
			);
		}
		return state;
	};
	const fillsViewport = (step: string, state: RegionState | null) => {
		if (state && Math.abs(state.tableWidth - state.viewportWidth) > 1) {
			problems.push(`${step}: the table is ${state.tableWidth}px in a ${state.viewportWidth}px viewport`);
		}
	};
	await page.setViewportSize(WIDE_POSITIONS_WINDOW);
	const fits = await settleOn("wide window", { x: false, y: false });
	if (fits && fits.viewportWidth <= 1380) problems.push(`wide window: the viewport is only ${fits.viewportWidth}px`);
	fillsViewport("wide window", fits);
	const tallRows = await page.addStyleTag({ content: `${viewportSelector} tbody :is(td, th) { height: 120px !important; }` });
	await settleOn("taller rows", { x: false, y: true });
	await tallRows.evaluate((node) => node.parentNode?.removeChild(node));
	fillsViewport("rows restored", await settleOn("rows restored", { x: false, y: false }));
	const wideTable = await page.addStyleTag({ content: `${viewportSelector} table { min-width: 3000px !important; }` });
	const wide = await settleOn("wider table", { x: true, y: false });
	if (wide && wide.tableWidth !== 3000) problems.push(`wider table: the table is ${wide.tableWidth}px, expected 3000px`);
	await wideTable.evaluate((node) => node.parentNode?.removeChild(node));
	fillsViewport("table restored", await settleOn("table restored", { x: false, y: false }));
	return problems;
}

/**
 * The positions viewport's keyboard focus ring must show along the whole of all four edges of the table area, over
 * the sticky header row and the sticky Actions column. Each edge's 2px band (without its 24px corners) is captured
 * with nothing focused and again with the viewport focused after a key press (so it matches `:focus-visible`); both
 * captures are decoded in the page, and every stretch of at least four pixels along an edge where no pixel changed
 * is reported, because something is drawn over the ring there. This compares screenshots of one Chromium build,
 * not colours.
 */
async function focusRingProblems(page: Page, root: string) {
	const bands = await page.evaluate((selector) => {
		const area = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area"]`);
		const viewport = area?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
		if (!area || !viewport) return null;
		viewport.scrollTop = 0;
		viewport.scrollLeft = 0;
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		const box = area.getBoundingClientRect();
		const inset = 24;
		return {
			top: { x: box.left + inset, y: box.top, width: box.width - 2 * inset, height: 2 },
			bottom: { x: box.left + inset, y: box.bottom - 2, width: box.width - 2 * inset, height: 2 },
			left: { x: box.left, y: box.top + inset, width: 2, height: box.height - 2 * inset },
			right: { x: box.right - 2, y: box.top + inset, width: 2, height: box.height - 2 * inset },
		};
	}, root);
	if (!bands) return ["no positions scroll area"];
	const edges = ["top", "bottom", "left", "right"] as const;
	const shoot = () =>
		Promise.all(edges.map((edge) => page.screenshot({ clip: bands[edge], animations: "disabled", caret: "hide" })));
	const unfocused = await shoot();
	await page.keyboard.press("Shift");
	const focused = await page.evaluate((selector) => {
		const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
		viewport?.focus({ preventScroll: true });
		return !!viewport && document.activeElement === viewport && viewport.matches(":focus-visible");
	}, root);
	if (!focused) return ["the viewport did not take keyboard focus"];
	const ringed = await shoot();
	await page.evaluate(() => {
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
	});
	const captures = edges.map((edge, index) => ({
		edge,
		before: unfocused[index].toString("base64"),
		after: ringed[index].toString("base64"),
	}));
	return page.evaluate(async (bandCaptures) => {
		const pixelsOf = async (base64: string) => {
			const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
			const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
			const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
			if (!context) return null;
			context.drawImage(bitmap, 0, 0);
			return context.getImageData(0, 0, bitmap.width, bitmap.height);
		};
		const problems: string[] = [];
		for (const { edge, before, after } of bandCaptures) {
			const [plain, ringed] = await Promise.all([pixelsOf(before), pixelsOf(after)]);
			if (!plain || !ringed || plain.width !== ringed.width || plain.height !== ringed.height) {
				problems.push(`the ${edge} edge captures could not be compared`);
				continue;
			}
			const horizontal = edge === "top" || edge === "bottom";
			const length = horizontal ? plain.width : plain.height;
			const thickness = horizontal ? plain.height : plain.width;
			const changedAt = (position: number) => {
				for (let offset = 0; offset < thickness; offset += 1) {
					const x = horizontal ? position : offset;
					const y = horizontal ? offset : position;
					const index = (y * plain.width + x) * 4;
					for (let channel = 0; channel < 4; channel += 1) {
						if (plain.data[index + channel] !== ringed.data[index + channel]) return true;
					}
				}
				return false;
			};
			let bareFrom = -1;
			for (let position = 0; position <= length; position += 1) {
				const bare = position < length && !changedAt(position);
				if (bare && bareFrom < 0) bareFrom = position;
				if (bare || bareFrom < 0) continue;
				if (position - bareFrom >= 4) {
					problems.push(`no focus ring along ${bareFrom}-${position}px of the ${edge} edge (${length}px long)`);
				}
				bareFrom = -1;
			}
		}
		return problems;
	}, captures);
}

/**
 * Every PnL amount made wider than its column overflows away from the side its header hugs (the right in both
 * directions), so the amount and the share button keep the header's edge. The amounts are replaced in place; the
 * page is reloaded before the next language.
 */
function overflowingPnlProblems(root: string) {
	const table = document.querySelector(`${root} [data-slot="scroll-area-viewport"] table`);
	if (!(table instanceof HTMLTableElement) || !table.tHead) return ["no positions table"];
	const headRow = table.tHead.rows[0];
	const pnlIndex = 5;
	const edgesOf = (cell: HTMLTableCellElement | undefined) => {
		if (!cell) return null;
		const boxes: DOMRect[] = [];
		const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement;
			if (!node.textContent?.trim() || !parent || parent.closest("[hidden], .sr-only")) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			boxes.push(...[...range.getClientRects()].filter((box) => box.width > 0 && box.height > 0));
		}
		for (const control of cell.querySelectorAll("button")) {
			const box = control.getBoundingClientRect();
			if (box.width > 0 && box.height > 0) boxes.push(box);
		}
		if (boxes.length === 0) return null;
		const style = getComputedStyle(cell);
		const box = cell.getBoundingClientRect();
		const start = box.left + Number.parseFloat(style.paddingLeft);
		const end = box.right - Number.parseFloat(style.paddingRight);
		return {
			left: Math.min(...boxes.map((entry) => entry.left)) - start,
			right: end - Math.max(...boxes.map((entry) => entry.right)),
		};
	};
	const header = edgesOf(headRow.cells[pnlIndex]);
	if (!header || header.right > 1.5) return [`the PnL header does not hug the right (${header?.right.toFixed(1)})`];
	const rows = [...(table.tBodies[0]?.rows ?? [])];
	for (const row of rows) {
		const amount = row.cells[pnlIndex]?.querySelector("bdi");
		if (amount) amount.textContent = "+12,345,678,901.23 USDT";
	}
	const problems: string[] = [];
	if (rows.length === 0) problems.push("no body rows");
	rows.forEach((row, index) => {
		const edges = edgesOf(row.cells[pnlIndex]);
		if (!edges) {
			problems.push(`row ${index}: no PnL content`);
			return;
		}
		if (edges.left >= 0) problems.push(`row ${index}: the long PnL fits (${edges.left.toFixed(1)}px spare)`);
		if (Math.abs(edges.right) > 1.5) {
			problems.push(`row ${index}: the long PnL ends ${(-edges.right).toFixed(1)}px past the header's right edge`);
		}
	});
	return problems;
}

type ColumnSide = "left" | "right";

/**
 * A header's side as the other language of the same run can use it: the side it hugs, whether its `text-align` is
 * `start` or `end` (the side then follows the writing direction, as the Actions column's does) and the direction it
 * was read in.
 */
interface HeaderSide {
	side: ColumnSide;
	followsDirection: boolean;
	rtl: boolean;
}

/**
 * For each column but the market, the physical side its header content hugs and the body cells that leave it
 * (1.5px tolerance). Content within that tolerance of both sides of its own cell fills the cell or overflows it and
 * is laid out the same whichever way it is aligned, so it shows no side and is not compared; the cell-spill
 * readings cover the overflow. Which cells those are depends on the platform's text widths, so they are counted,
 * not listed: `compared` holds the body cells each column compared and `filled` names the rest for the failure
 * message.
 *
 * A compared body cell is checked twice on the header's side: its content edge (the union of its text and button
 * boxes) must be within the tolerance of its own content-box edge and of the header cell's content-box edge, so a
 * body cell whose padding differs from the header's fails although it hugs its own edge. Inside each compared cell
 * the content is also read line by line: text fragments that overlap vertically form a line, an element that paints
 * its own box (a badge) or an icon-only button joins the one line it overlaps, and a box that overlaps several lines
 * joins none. In a cell with two or more lines of which at least one leaves room, the lines that fit the content
 * width must end within the tolerance of each other on that side: the lines that leave room, and the lines that span
 * the content width to within the tolerance, which end on the content edge and so show where a shorter line should
 * end. A line that overflows the content width by more is left out, because the browser lays an overflowing line out
 * from the start edge whichever way the cell is aligned. `lineCells` counts the cells checked this way and `labels`
 * gives each column's label by index.
 *
 * A header that fills its cell shows no side. The column then takes the side `sidesFrom` gives for it, the side the
 * same column's header shows in the other language of the same run (`borrowed` names those columns); without one,
 * its body cells must hug one side together and the column is named in `sideless`. A side taken from a language
 * written in the other direction is mirrored when that header's `text-align` is `start` or `end`: such a column
 * follows the writing direction (the Actions column, pinned at the inline end), the others keep one physical side in
 * both languages. `headerSides` returns each column's own header side for the other language. `unmeasured` lists
 * every header and body cell with no content to measure.
 *
 * A cell's lines are compared before its own box is: two lines that hug opposite sides fill the cell between them,
 * and its box alone would then read as a cell with no side to compare.
 */
function columnAlignmentProblems({ root, sidesFrom }: { root: string; sidesFrom: Record<number, HeaderSide | null> }) {
	const table = document.querySelector(`${root} [data-slot="scroll-area-viewport"] table`);
	if (!(table instanceof HTMLTableElement) || !table.tHead) {
		return {
			problems: ["no positions table"],
			unmeasured: [] as string[],
			filled: [] as string[],
			compared: {} as Record<string, number>,
			lineCells: {} as Record<string, number>,
			labels: {} as Record<number, string>,
			headerSides: {} as Record<number, HeaderSide | null>,
			borrowed: [] as string[],
			sideless: [] as string[],
			rows: 0,
		};
	}
	const tolerance = 1.5;
	interface Fragment {
		left: number;
		right: number;
		top: number;
		bottom: number;
	}
	const contentOf = (cell: HTMLTableCellElement) => {
		const texts: Fragment[] = [];
		const boxes: Fragment[] = [];
		const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const parent = node.parentElement;
			if (!node.textContent?.trim() || !parent || parent.closest("[hidden], .sr-only")) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			texts.push(...[...range.getClientRects()].filter((box) => box.width > 0 && box.height > 0));
		}
		const controls: Fragment[] = [];
		for (const control of cell.querySelectorAll("button")) {
			const box = control.getBoundingClientRect();
			if (box.width > 0 && box.height > 0 && !control.closest(".sr-only")) controls.push(box);
		}
		for (const element of cell.querySelectorAll("*")) {
			if (element.closest("[hidden], .sr-only")) continue;
			const box = element.getBoundingClientRect();
			if (box.width <= 0 || box.height <= 0) continue;
			const style = getComputedStyle(element);
			const bordered = ["top", "right", "bottom", "left"].some(
				(edge) =>
					style.getPropertyValue(`border-${edge}-style`) !== "none" &&
					Number.parseFloat(style.getPropertyValue(`border-${edge}-width`)) > 0,
			);
			const painted =
				bordered || style.backgroundImage !== "none" || !/^rgba\(.*,\s*0\)$|^transparent$/u.test(style.backgroundColor);
			const iconOnly = element instanceof HTMLButtonElement && !element.textContent?.trim();
			if (painted || iconOnly) boxes.push(box);
		}
		const all = [...texts, ...controls];
		if (all.length === 0) return null;
		const style = getComputedStyle(cell);
		const box = cell.getBoundingClientRect();
		const start = box.left + Number.parseFloat(style.paddingLeft);
		const end = box.right - Number.parseFloat(style.paddingRight);
		const edges = {
			left: Math.min(...all.map((entry) => entry.left)),
			right: Math.max(...all.map((entry) => entry.right)),
		};
		const left = edges.left - start;
		const right = end - edges.right;
		const side: ColumnSide | null = right <= tolerance ? "right" : left <= tolerance ? "left" : null;
		const lines: Fragment[][] = [];
		for (const text of [...texts].sort((a, b) => a.top - b.top)) {
			const middle = (text.top + text.bottom) / 2;
			const line = lines.find((entries) =>
				entries.some((entry) => {
					const entryMiddle = (entry.top + entry.bottom) / 2;
					return (
						(middle >= entry.top && middle <= entry.bottom) || (entryMiddle >= text.top && entryMiddle <= text.bottom)
					);
				}),
			);
			if (line) line.push(text);
			else lines.push([text]);
		}
		const spans = lines.map((entries) => ({
			top: Math.min(...entries.map((entry) => entry.top)),
			bottom: Math.max(...entries.map((entry) => entry.bottom)),
		}));
		for (const extra of boxes) {
			const overlapped = spans.flatMap((span, index) =>
				Math.min(span.bottom, extra.bottom) - Math.max(span.top, extra.top) > (span.bottom - span.top) / 2
					? [index]
					: [],
			);
			if (overlapped.length === 1) lines[overlapped[0]].push(extra);
			else if (overlapped.length === 0 && !spans.some((span) => span.top < extra.bottom && extra.top < span.bottom)) {
				lines.push([extra]);
			}
		}
		const lineEdges = lines.map((entries) => ({
			left: Math.min(...entries.map((entry) => entry.left)),
			right: Math.max(...entries.map((entry) => entry.right)),
		}));
		const leavesRoom = (line: { left: number; right: number }) =>
			line.left - start > tolerance || end - line.right > tolerance;
		const spansContent = (line: { left: number; right: number }) =>
			Math.abs(line.left - start) <= tolerance && Math.abs(end - line.right) <= tolerance;
		return {
			left,
			right,
			edges,
			contentBox: { left: start, right: end },
			side,
			fills: left <= tolerance && right <= tolerance,
			gaps: `${left.toFixed(1)} / ${right.toFixed(1)}`,
			lines: lineEdges.filter((line) => leavesRoom(line) || spansContent(line)),
			roomyLines: lineEdges.filter(leavesRoom).length,
		};
	};
	const problems: string[] = [];
	const unmeasured: string[] = [];
	const filled: string[] = [];
	const compared: Record<string, number> = {};
	const lineCells: Record<string, number> = {};
	const labels: Record<number, string> = {};
	const headerSides: Record<number, HeaderSide | null> = {};
	const rtl = getComputedStyle(table).direction === "rtl";
	const borrowed: string[] = [];
	const sideless: string[] = [];
	const headRow = table.tHead.rows[0];
	const rows = [...(table.tBodies[0]?.rows ?? [])];
	if (rows.length === 0) problems.push("no body rows");
	for (let index = 1; index < headRow.cells.length; index += 1) {
		const label = `«${headRow.cells[index].textContent?.trim()}»`;
		labels[index] = label;
		compared[label] = 0;
		lineCells[label] = 0;
		const header = contentOf(headRow.cells[index]);
		if (!header) unmeasured.push(`${label} header`);
		else if (header.fills) filled.push(`${label} header (${header.gaps})`);
		else if (!header.side) problems.push(`${label} header hugs neither side (${header.gaps})`);
		const ownSide = header && !header.fills ? header.side : null;
		headerSides[index] = ownSide
			? {
					side: ownSide,
					followsDirection: ["start", "end"].includes(getComputedStyle(headRow.cells[index]).textAlign),
					rtl,
				}
			: null;
		let headerSide = ownSide;
		let hugged = "its header hugs";
		if (header?.fills) {
			const from = sidesFrom[index] ?? null;
			const mirrored = !!from && from.followsDirection && from.rtl !== rtl;
			const opposite: ColumnSide = from?.side === "left" ? "right" : "left";
			headerSide = from ? (mirrored ? opposite : from.side) : null;
			hugged = mirrored ? "its header hugs, mirrored from the other language" : "its header hugs in the other language";
			if (headerSide) borrowed.push(`${label} ${headerSide}${mirrored ? " (mirrored)" : ""}`);
			else sideless.push(label);
		}
		const bodySides = new Map<string, number[]>();
		for (const [rowIndex, row] of rows.entries()) {
			const content = contentOf(row.cells[index]);
			if (!content) {
				unmeasured.push(`${label} row ${rowIndex}`);
				continue;
			}
			const side = headerSide ?? (content.fills ? null : content.side);
			if (side && content.lines.length >= 2 && content.roomyLines >= 1) {
				lineCells[label] += 1;
				const outer =
					side === "right"
						? Math.max(...content.lines.map((line) => line.right))
						: Math.min(...content.lines.map((line) => line.left));
				for (const [lineIndex, line] of content.lines.entries()) {
					const offset = Math.abs(line[side] - outer);
					if (offset > tolerance) {
						problems.push(
							`${label} row ${rowIndex} line ${lineIndex + 1} ends ${offset.toFixed(1)}px from the ${side} edge of the other lines`,
						);
					}
				}
			}
			if (content.fills) {
				filled.push(`${label} row ${rowIndex} (${content.gaps})`);
				continue;
			}
			compared[label] += 1;
			if (headerSide && header) {
				if (content[headerSide] > tolerance) {
					problems.push(
						`${label} row ${rowIndex} sits ${content[headerSide].toFixed(1)}px from the ${headerSide} ${hugged}`,
					);
				}
				const offset = Math.abs(content.edges[headerSide] - header.contentBox[headerSide]);
				if (offset > tolerance) {
					problems.push(
						`${label} row ${rowIndex} ends ${offset.toFixed(1)}px from the header cell's ${headerSide} content edge`,
					);
				}
				continue;
			}
			if (!content.side) problems.push(`${label} row ${rowIndex} hugs neither side (${content.gaps})`);
			else bodySides.set(content.side, [...(bodySides.get(content.side) ?? []), rowIndex]);
		}
		if (bodySides.size > 1) {
			problems.push(
				`${label} body cells hug different sides: ${[...bodySides].map(([side, found]) => `${side} in rows ${found.join(", ")}`).join("; ")}`,
			);
		}
	}
	return {
		problems,
		unmeasured,
		filled,
		compared,
		lineCells,
		labels,
		headerSides,
		borrowed,
		sideless,
		rows: rows.length,
	};
}

function declareStickyActionsTest(width: (typeof STICKY_POSITION_WIDTHS)[number]) {
	test(`keeps the position actions and Close All inside the panel at ${width}px in English and Arabic`, async ({ page }) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		for (const locale of STICKY_POSITION_LOCALES) {
			const root = await openPositions(page, width, locale);
			const region = page.locator(root).getByRole("region", { name: POSITIONS_REGION_NAME[locale], exact: true });
			await expect(region, locale).toHaveAttribute("data-slot", "scroll-area-viewport");
			await page.mouse.move(1, 1);
			const atRest = await page.evaluate(stickyActionProblems, { root, atEnd: false });
			expect.soft(atRest.problems, `${locale} at rest`).toEqual([]);
			const atEnd = await page.evaluate(stickyActionProblems, { root, atEnd: true });
			expect.soft(atEnd.problems, `${locale} at the inline end`).toEqual([]);
			expect.soft(atEnd.covered, `${locale} covered at the inline end`).toEqual(STICKY_COVERED_PENDING[locale][width]);

			const stickyCell = page.locator(`${root} tbody tr`).first().locator(":scope > td").last();
			const background = () =>
				stickyCell.evaluate((cell) => ({
					image: getComputedStyle(cell).backgroundImage,
					row: getComputedStyle(cell.parentElement as Element).backgroundColor,
				}));
			await page.mouse.move(1, 1);
			expect.soft((await background()).image, `${locale} sticky cell at rest`).toBe("none");
			await stickyCell.hover({ position: { x: 4, y: 4 } });
			const hovered = await background();
			const stops = hovered.image.match(/rgba?\([^)]*\)/gu) ?? [];
			expect.soft(stops.length, `${locale} sticky cell hover stops`).toBeGreaterThan(0);
			expect.soft(new Set(stops), `${locale} sticky cell hover colour`).toEqual(new Set([hovered.row]));
			await page.mouse.move(1, 1);
			expect.soft(await focusRingProblems(page, root), `${locale} viewport focus ring`).toEqual([]);
			expect
				.soft(await regionFollowsContentProblems(page, root, POSITIONS_REGION_NAME[locale]), `${locale} region follows its content`)
				.toEqual([]);
		}
		expect(outside).toEqual([]);
	});
}

/**
 * The columns whose cells stack two lines by markup, by column index: PnL (amount over percentage), TP/SL (the TP row
 * over the SL row, in the one fixture position that has both triggers) and Margin (amount over its mode badge). Each
 * must have at least one cell whose lines were compared, so the line check cannot pass for a column it no longer reads.
 */
const TWO_LINE_POSITION_COLUMNS = [5, 7, 8] as const;

/**
 * The controls whose tooltip the focus test measures against the Actions column, by the body row and the column of
 * their cells, in the order the test reaches them: the first row's Share PNL and TP/SL buttons, which are every
 * scrolling control that Tab reaches in a cross position, and the third row's margin button, which only an isolated
 * position has. Together they are the three tooltips a position row renders.
 */
const REVEALED_TOOLTIPS = ["row 0 column 5", "row 0 column 7", "row 2 column 8"];

/**
 * How far the scrolled step places its control from the header and from the Actions column, in pixels: the 4px its
 * focus outline reaches, and 2px so that a scroll position rounded to a whole pixel still leaves the outline clear.
 */
const SCROLLED_STEP_CLEARANCE = 6;

/**
 * The widths at which a header control can sit half cut by the viewport's inline-start edge: the first header button
 * is in the fifth column, 500px from the inline start, and the table scrolls 599px at 1100px but only 215px at 1440px.
 */
const HEADER_START_REVEAL_WIDTHS: readonly number[] = [1100];

/**
 * How far inside the viewport's bottom or inline-start edge, or below the header, a control's focus outline may end once
 * a press has revealed it from beyond that edge, in pixels. The reveal brings the control only as far as its outline
 * needs, so the outline ends on the edge; the 2px are for a scroll position rounded to a whole pixel, as in
 * `SCROLLED_STEP_CLEARANCE`. A scroll margin larger than the outline's reach leaves the control further in, and would
 * also move a control that sits that close to the edge without being cut.
 */
const REVEAL_LANDING_SLACK = 2;

/**
 * The body row the focus test walks with each control cut by an edge, and the controls of that walk by the body row and
 * the column of their cells, in the order Tab reaches them after the market button: the third row is an isolated
 * position, so its data cells hold every kind of control a position row has (Share PNL, TP/SL and margin), and the
 * walk ends on its first pinned action.
 */
const CUT_EDGE_ROW = 2;
const CUT_EDGE_REVEALS = ["row 2 column 5", "row 2 column 7", "row 2 column 8", "row 2 column 10"];

function declareColumnAlignmentTest(width: (typeof STICKY_POSITION_WIDTHS)[number]) {
	test(`aligns each positions column with its header at ${width}px in English and Arabic`, async ({ page }) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		const measure = async (
			locale: (typeof STICKY_POSITION_LOCALES)[number],
			sidesFrom: Record<number, HeaderSide | null>,
		) => {
			const root = await openPositions(page, width, locale);
			await page.evaluate((selector) => {
				const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
				if (viewport) viewport.scrollLeft = 0;
			}, root);
			return { root, alignment: await page.evaluate(columnAlignmentProblems, { root, sidesFrom }) };
		};
		// Each language's header sides are read first, so a header that fills its cell in either language takes the side the same
		// column's header shows in the other one, whichever of the two is opened first.
		const headerSides = new Map<string, Record<number, HeaderSide | null>>();
		for (const locale of STICKY_POSITION_LOCALES) {
			headerSides.set(locale, (await measure(locale, {})).alignment.headerSides);
		}
		for (const locale of STICKY_POSITION_LOCALES) {
			const other = STICKY_POSITION_LOCALES.find((entry) => entry !== locale);
			const { root, alignment } = await measure(locale, (other && headerSides.get(other)) || {});
			expect.soft(alignment.rows, `${locale} body rows`).toBe(VIEWS[0].items);
			expect.soft(alignment.problems, locale).toEqual([]);
			const unread = TWO_LINE_POSITION_COLUMNS.filter((index) => !alignment.lineCells[alignment.labels[index]]).map(
				(index) => alignment.labels[index] ?? `column ${index}`,
			);
			const unreadFilled = alignment.filled.filter((entry) => unread.some((label) => entry.startsWith(`${label} `)));
			expect
				.soft(
					unread,
					`${locale} two-line columns in which no cell's lines were compared (their cells that fill the column: ${unreadFilled.join("; ") || "none"})`,
				)
				.toEqual([]);
			if (alignment.borrowed.length > 0) {
				test.info().annotations.push({
					type: "header without a side",
					description: `${width} ${locale}: side from the other language ${alignment.borrowed.join(", ")}`,
				});
			}
			expect
				.soft(
					alignment.sideless,
					`${locale} columns whose header fills its cell in both languages, so no header side to follow`,
				)
				.toEqual([]);
			expect.soft(alignment.unmeasured, `${locale} headers and cells with no measurable content`).toEqual([]);
			expect
				.soft(
					Object.entries(alignment.compared)
						.filter(([, count]) => count === 0)
						.map(([label]) => label),
					`${locale} columns that compared no body cell (cells that fill their column: ${alignment.filled.join("; ")})`,
				)
				.toEqual([]);
			expect.soft(await page.evaluate(overflowingPnlProblems, root), `${locale} overflowing PnL`).toEqual([]);
		}
		expect(outside).toEqual([]);
	});
}

function declareFocusRevealTest(width: (typeof STICKY_POSITION_WIDTHS)[number]) {
	test(`keeps a focused positions control clear of the sticky header and Actions column at ${width}px`, async ({ page }) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		for (const locale of STICKY_POSITION_LOCALES) {
			const root = await openPositions(page, width, locale);
			// The click that opened the tab leaves the pointer where the tab was, which the page scroll below puts over the table. The
			// keyboard steps scroll rows under that point, and a pointer resting on another row's tooltip trigger left the focused
			// control without its tooltip (seen under a mutation that moved the page). So the pointer waits outside the panel: the
			// tooltips this test reads are opened by focus alone.
			await page.mouse.move(1, 1);
			// Injected style: a short viewport makes the six fixture rows overflow vertically, and the page scrolls without its smooth animation.
			await page.addStyleTag({
				content: `${root} [data-slot="scroll-area"] { max-height: 180px; } html { scroll-behavior: auto !important; }`,
			});
			// The Share PNL and TP/SL buttons transition every property, their focus outline included: it starts 3px wide on the
			// button's edge and settles 2px wide at a 2px offset after 120ms, so a reading taken right after a press saw it reach
			// 3px instead of 4px. Without transitions on the table's buttons every press reads the outline at its final size.
			await page.addStyleTag({
				content: `${root} [data-slot="scroll-area-viewport"] button { transition: none !important; }`,
			});
			// A spacer below the fixture, wider than the window, and a page scrolled 200px down and 2px toward the inline end: the page
			// then has room to scroll both ways on both axes, so a reveal that moved it shows at once, while the 2px stay inside the
			// gutter beside the account panel and no control leaves the window.
			const pageRange = await page.evaluate((selector) => {
				const spacer = document.createElement("div");
				spacer.style.height = "400px";
				spacer.style.width = `${window.innerWidth + 400}px`;
				document.body.append(spacer);
				const inlineEnd = getComputedStyle(document.documentElement).direction === "rtl" ? -1 : 1;
				window.scrollTo(2 * inlineEnd, 200);
				const scroller = document.scrollingElement;
				const viewport = document
					.querySelector(`${selector} [data-slot="scroll-area-viewport"]`)
					?.getBoundingClientRect();
				if (!scroller || !viewport) return null;
				return {
					top: scroller.scrollTop,
					left: scroller.scrollLeft,
					expectedLeft: 2 * inlineEnd,
					below: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop,
					sideways: scroller.scrollWidth - scroller.clientWidth,
					tableInWindow: viewport.left >= 0 && viewport.right <= window.innerWidth,
				};
			}, root);
			expect(pageRange?.top, `${locale} the page is scrolled down`).toBe(200);
			expect(pageRange?.below, `${locale} the page can scroll further down`).toBeGreaterThanOrEqual(200);
			expect(pageRange?.sideways, `${locale} the page can scroll sideways`).toBeGreaterThanOrEqual(200);
			expect(pageRange?.left, `${locale} the page is scrolled 2px toward the inline end`).toBe(pageRange?.expectedLeft);
			expect(pageRange?.tableInWindow, `${locale} the positions table stays inside the window`).toBe(true);
			const read = () =>
				page.evaluate((selector) => {
					const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
					const table = viewport?.querySelector("table");
					const active = document.activeElement;
					if (!viewport || !table?.tHead || !(active instanceof HTMLElement)) return null;
					const headRow = table.tHead.rows[0];
					const corner = headRow.cells[headRow.cells.length - 1].getBoundingClientRect();
					const box = active.getBoundingClientRect();
					const style = getComputedStyle(active);
					const reach =
						style.outlineStyle === "none"
							? 0
							: Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
					const outline = {
						top: box.top - reach,
						bottom: box.bottom + reach,
						left: box.left - reach,
						right: box.right + reach,
					};
					const frame = viewport.getBoundingClientRect();
					const scrollport = {
						top: frame.top + viewport.clientTop,
						bottom: frame.top + viewport.clientTop + viewport.clientHeight,
						left: frame.left + viewport.clientLeft,
						right: frame.left + viewport.clientLeft + viewport.clientWidth,
					};
					const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
					const rtl = getComputedStyle(viewport).direction === "rtl";
					const cell = active.closest("td, th");
					const sticky = cell === cell?.parentElement?.lastElementChild;
					const inBody = !!active.closest("tbody");
					return {
						label: active.getAttribute("aria-label") ?? active.textContent?.trim() ?? active.tagName,
						scrollLeft: viewport.scrollLeft,
						scrollTop: viewport.scrollTop,
						outline,
						scrollport,
						corner: { left: corner.left, right: corner.right, bottom: corner.bottom },
						rtl,
						sticky,
						inBody,
						reach,
						topmost: !!hit && active.contains(hit),
						underHeader: inBody && outline.top < corner.bottom - 0.5,
						underActions: !sticky && (rtl ? outline.left < corner.right - 0.5 : outline.right > corner.left + 0.5),
					};
				}, root);
			const problemsOf = (state: Awaited<ReturnType<typeof read>>, step: string) => {
				if (!state) return [`${locale} ${step}: no focused control`];
				const problems: string[] = [];
				if (state.reach <= 0) problems.push(`${locale} ${step}: ${state.label} draws no focus outline`);
				if (state.underHeader) problems.push(`${locale} ${step}: ${state.label} or its focus outline is under the header`);
				if (state.underActions) {
					problems.push(`${locale} ${step}: ${state.label} or its focus outline is under the Actions column`);
				}
				if (!state.topmost) problems.push(`${locale} ${step}: ${state.label} is not topmost at its centre`);
				// The viewport's own edges, where no sticky cell is: a body control must not be cut at the bottom (its top is the
				// header's business, above), and no control at either side. The header does not scroll vertically, so how its controls
				// fit its height is not a matter of revealing them (positions-table-visual-contract registers the one that does not).
				const cut = (
					[
						["bottom", state.inBody ? state.outline.bottom - state.scrollport.bottom : 0],
						["left", state.scrollport.left - state.outline.left],
						["right", state.outline.right - state.scrollport.right],
					] as const
				).filter(([, by]) => by > 0.5);
				if (cut.length > 0) {
					problems.push(
						`${locale} ${step}: ${state.label} or its focus outline is cut off by the table's viewport at the ${cut.map(([edge, by]) => `${edge} (${by.toFixed(1)}px)`).join(" and the ")}`,
					);
				}
				return problems;
			};
			const placeRow = (rowIndex: number, focusRow: number, focusFrom: "first" | "last") =>
				page.evaluate(
					({ selector, rowIndex, focusRow, focusFrom }) => {
						const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
						const rows = viewport?.querySelectorAll("tbody tr");
						const row = rows?.[rowIndex] as HTMLTableRowElement | undefined;
						const from = rows?.[focusRow]?.querySelectorAll("button");
						if (!viewport || !row || !from?.length) throw new Error("No positions rows to place");
						(focusFrom === "first" ? from[0] : from[from.length - 1]).focus({ preventScroll: true });
						viewport.scrollLeft = 0;
						viewport.scrollTop = row.offsetTop - 8;
					},
					{ selector: root, rowIndex, focusRow, focusFrom },
				);
			const problems: string[] = [];
			const pageMoves: string[] = [];
			const readPageScroll = () =>
				page.evaluate(() => {
					const scroller = document.scrollingElement;
					return scroller ? { top: scroller.scrollTop, left: scroller.scrollLeft } : { top: 0, left: 0 };
				});
			const readTableScroll = () =>
				page.evaluate((selector) => {
					const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
					return viewport ? { left: viewport.scrollLeft, top: viewport.scrollTop } : null;
				}, root);
			let visiblePresses = 0;
			// Where the focused control was before the press: its box after the press moved back by the table's scroll change, on the
			// axes it scrolls with (the sticky Actions column does not scroll sideways, the sticky header not vertically). A control
			// that was then clear of the header, the Actions column and the viewport's edges by at least 1px, focus outline
			// included, needs no reveal, so the press must leave the table's scroll position as it was.
			const revealProblems = (
				tableBefore: Awaited<ReturnType<typeof readTableScroll>>,
				state: Awaited<ReturnType<typeof read>>,
				step: string,
			) => {
				if (!tableBefore || !state) return [];
				const dx = state.sticky ? 0 : state.scrollLeft - tableBefore.left;
				const dy = state.inBody ? state.scrollTop - tableBefore.top : 0;
				const was = {
					top: state.outline.top + dy,
					bottom: state.outline.bottom + dy,
					left: state.outline.left + dx,
					right: state.outline.right + dx,
				};
				const clearOfActions =
					state.sticky || (state.rtl ? was.left >= state.corner.right + 1 : was.right <= state.corner.left - 1);
				const clear =
					clearOfActions &&
					was.top >= (state.inBody ? state.corner.bottom : state.scrollport.top) + 1 &&
					was.bottom <= state.scrollport.bottom - 1 &&
					was.left >= state.scrollport.left + 1 &&
					was.right <= state.scrollport.right - 1;
				if (!clear) return [];
				visiblePresses += 1;
				if (state.scrollLeft === tableBefore.left && state.scrollTop === tableBefore.top) return [];
				return [
					`${locale} ${step}: ${state.label} was already clear of the header and the Actions column, yet the table moved from ${tableBefore.left}/${tableBefore.top} to ${state.scrollLeft}/${state.scrollTop}`,
				];
			};
			const press = async (key: string, step: string) => {
				const tableBefore = await readTableScroll();
				const before = await readPageScroll();
				await page.keyboard.press(key);
				const after = await readPageScroll();
				if (before.top !== after.top || before.left !== after.left) {
					pageMoves.push(`${step}: page moved from ${before.top}/${before.left} to ${after.top}/${after.left}`);
				}
				const state = await read();
				problems.push(...problemsOf(state, step), ...revealProblems(tableBefore, state, step));
				return { state, tableBefore };
			};
			// Where the focused control's outline ends, measured inward from the viewport's bottom or inline-start edge, or
			// downward from the header's bottom edge.
			const insideEdge = (state: Awaited<ReturnType<typeof read>>, edge: "bottom" | "inline-start" | "header") => {
				if (!state) return Number.NaN;
				if (edge === "bottom") return state.scrollport.bottom - state.outline.bottom;
				if (edge === "header") return state.outline.top - state.corner.bottom;
				return state.rtl ? state.scrollport.right - state.outline.right : state.outline.left - state.scrollport.left;
			};
			const tooltipsMeasured: string[] = [];
			// A scrolling control that a reveal has placed can sit right beside the Actions column, whichever column it is in: at
			// 1100px that is every scrolling control of a row. Its tooltip must not overlap that column: the TP/SL and margin
			// tooltips open toward the inline start, and the Share PNL tooltip opens above its button with its inline-end edge on
			// the button's. The popup carries no ARIA link to its trigger, so the reading is tied to the focused control another
			// way: the control reports its popup open, exactly one popup is open in the document, it is fully opaque, and its box
			// is the same in two readings in a row. Each reading comes from one evaluate, so the box compared with the column is
			// the box that was found settled.
			const readTooltip = () =>
				page.evaluate((selector) => {
					const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
					const headRow = viewport?.querySelector("table")?.tHead?.rows[0];
					const active = document.activeElement;
					const cell = active?.closest("td");
					const row = cell?.parentElement;
					if (!viewport || !headRow || !cell || !(row instanceof HTMLTableRowElement)) return null;
					const popups = [...document.querySelectorAll("[data-base-ui-portal] > [data-open] > [data-open]")];
					const popup = popups[0];
					const box = popup?.getBoundingClientRect();
					const corner = headRow.cells[headRow.cells.length - 1].getBoundingClientRect();
					const frame = viewport.getBoundingClientRect();
					return {
						control: `row ${row.sectionRowIndex} column ${cell.cellIndex}`,
						triggerOpen: !!active?.hasAttribute("data-popup-open"),
						popups: popups.length,
						opacity: popup ? getComputedStyle(popup).opacity : null,
						box: box ? [box.left, box.top, box.right, box.bottom].map((edge) => edge.toFixed(1)).join(" ") : null,
						text: popup?.textContent?.trim() ?? "",
						across: box ? Math.min(box.right, corner.right) - Math.max(box.left, corner.left) : 0,
						down: box ? Math.min(box.bottom, frame.bottom) - Math.max(box.top, frame.top) : 0,
					};
				}, root);
			const tooltipOverActions = async (step: string) => {
				const readings: NonNullable<Awaited<ReturnType<typeof readTooltip>>>[] = [];
				let lastBox: string | null = null;
				await expect
					.poll(
						async () => {
							const reading = await readTooltip();
							const settledBox = lastBox;
							lastBox = reading?.box ?? null;
							if (!reading) return "no focused control in a body cell";
							readings.push(reading);
							if (!reading.triggerOpen) return "the focused control reports no open tooltip";
							if (reading.popups !== 1) return `${reading.popups} popups are open`;
							if (reading.opacity !== "1") return `the tooltip is at opacity ${reading.opacity}`;
							return reading.box === settledBox ? "settled" : "the tooltip moved between two readings";
						},
						{ message: `${locale} ${step}: the focused control shows its tooltip, alone and at rest` },
					)
					.toBe("settled");
				const settled = readings.at(-1);
				if (!settled) return [`${locale} ${step}: no tooltip reading`];
				tooltipsMeasured.push(settled.control);
				return settled.across > 0.5 && settled.down > 0.5
					? [
							`${locale} ${step}: the tooltip «${settled.text}» covers ${settled.across.toFixed(1)}px of the Actions column`,
						]
					: [];
			};
			await placeRow(1, 0, "last");
			await press("Tab", "Tab into a row under the header");
			await placeRow(1, 2, "first");
			await press("Shift+Tab", "Shift+Tab into a row under the header");

			await page.evaluate((selector) => {
				const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
				if (!viewport) return;
				viewport.scrollTop = viewport.scrollHeight;
				viewport.scrollLeft = (getComputedStyle(viewport).direction === "rtl" ? -1 : 1) * viewport.scrollWidth;
				const closeAll = viewport.querySelector("thead th:last-child button");
				const box = closeAll?.getBoundingClientRect();
				const hit = box && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
				if (!closeAll || !hit || !closeAll.contains(hit)) throw new Error("Close All is covered in the scrolled corner");
			}, root);

			await page.evaluate((selector) => {
				const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
				if (!viewport) return;
				viewport.scrollTop = 0;
				viewport.scrollLeft = 0;
				viewport.focus({ preventScroll: true });
			}, root);
			for (let step = 0; step < 5; step += 1) await press("Tab", `header Tab ${step + 1}`);
			expect
				.soft(
					await page.evaluate(
						(selector) => document.activeElement === document.querySelector(`${selector} thead th:last-child button`),
						root,
					),
					`${locale} header Tab order ends on Close All Positions`,
				)
				.toBe(true);
			// The fourth press above reveals the header's last scrolling control from under the Actions column, which shows only
			// that its inline-end scroll margin is large enough. Here the same control is already clear of that column by
			// `SCROLLED_STEP_CLEARANCE`, and the table can scroll further toward the inline end: Tab from the header control
			// before it needs no reveal, so a margin larger than the column and the outline's reach moves the table.
			const headerEnd = await page.evaluate(
				({ selector, clearance }) => {
					const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
					const headRow = viewport?.querySelector("table")?.tHead?.rows[0];
					const scrolling = headRow
						? [...headRow.cells].slice(0, -1).flatMap((cell) => [...cell.querySelectorAll("button")])
						: [];
					const target = scrolling.at(-1);
					const from = scrolling.at(-2);
					if (!viewport || !headRow || !target || !from)
						throw new Error("No positions header controls for the inline-end step");
					from.focus({ preventScroll: true });
					viewport.scrollTop = 0;
					viewport.scrollLeft = 0;
					const corner = headRow.cells[headRow.cells.length - 1].getBoundingClientRect();
					const rtl = getComputedStyle(viewport).direction === "rtl";
					const box = target.getBoundingClientRect();
					viewport.scrollLeft += rtl ? box.left - (corner.right + clearance) : box.right - (corner.left - clearance);
					const placed = target.getBoundingClientRect();
					return {
						target: target.getAttribute("aria-label") ?? target.textContent?.trim() ?? target.tagName,
						left: Math.abs(viewport.scrollLeft),
						maxLeft: viewport.scrollWidth - viewport.clientWidth,
						besideActions: rtl ? placed.left - corner.right : corner.left - placed.right,
					};
				},
				{ selector: root, clearance: SCROLLED_STEP_CLEARANCE },
			);
			expect(
				headerEnd.left,
				`${locale} the table is scrolled sideways before the header's inline-end step`,
			).toBeGreaterThan(0);
			expect(
				headerEnd.left,
				`${locale} the table can scroll further sideways before the header's inline-end step`,
			).toBeLessThan(headerEnd.maxLeft);
			expect(
				Math.abs(headerEnd.besideActions - SCROLLED_STEP_CLEARANCE),
				`${locale} ${headerEnd.target} sits ${headerEnd.besideActions}px from the Actions column before the header's inline-end step, not ${SCROLLED_STEP_CLEARANCE}px`,
			).toBeLessThan(1);
			const visibleBeforeHeaderEnd = visiblePresses;
			const headerEndPress = await press("Tab", "Tab onto a visible header control beside the Actions column");
			expect
				.soft(headerEndPress.state?.label, `${locale} the header's inline-end step lands on the placed control`)
				.toBe(headerEnd.target);
			expect
				.soft(
					headerEndPress.state?.scrollLeft,
					`${locale} ${headerEnd.target} needs no reveal, so the press leaves the table's sideways position`,
				)
				.toBe(headerEndPress.tableBefore?.left);
			expect
				.soft(
					visiblePresses - visibleBeforeHeaderEnd,
					`${locale} presses in the header's inline-end step whose control was already clear`,
				)
				.toBe(1);

			await page.evaluate((selector) => {
				const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
				const first = viewport?.querySelector<HTMLElement>("tbody tr button");
				if (!viewport || !first) return;
				viewport.scrollTop = 0;
				viewport.scrollLeft = 0;
				first.focus({ preventScroll: true });
			}, root);
			let stickyPresses = 0;
			for (let step = 0; step < 12; step += 1) {
				const { state, tableBefore } = await press("Tab", `row Tab ${step + 1}`);
				const position = await page.evaluate((selector) => {
					const buttons = [...(document.querySelector(`${selector} tbody tr`)?.querySelectorAll("button") ?? [])];
					const active = document.activeElement;
					const cell = active?.closest("td, th");
					return {
						inRow: buttons.some((button) => button === active),
						last: buttons.at(-1) === active,
						sticky: !!cell && cell === cell.parentElement?.lastElementChild,
					};
				}, root);
				if (!position.inRow) {
					problems.push(`${locale} row Tab ${step + 1} left the first row before its last action`);
					break;
				}
				if (!position.sticky) problems.push(...(await tooltipOverActions(`row Tab ${step + 1}`)));
				if (position.sticky && state) {
					stickyPresses += 1;
					if (state.scrollLeft !== tableBefore?.left) {
						problems.push(`${locale} ${state.label} moved the table from ${tableBefore?.left} to ${state.scrollLeft}`);
					}
				}
				if (position.last) break;
			}

			// Every press above whose control was already clear starts with the table at its top, where a reveal that aligned the
			// control with the bottom edge would have nowhere to scroll. So the table is scrolled part of the way on both axes, with
			// the last control before the Actions column in the third row `SCROLLED_STEP_CLEARANCE` below the header and as far
			// from the Actions column: Tab from the control before it, then Tab again into the Actions column. Neither press needs
			// a reveal, and the table can scroll either way on both axes, so a reveal that centres a control, aligns it with any
			// edge or keeps more room around it than its focus outline needs moves the table.
			const midway = await page.evaluate(
				({ selector, clearance }) => {
					const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
					const table = viewport?.querySelector("table");
					const row = table?.tBodies[0]?.rows[2];
					const scrolling = row
						? [...row.cells].slice(0, -1).flatMap((cell) => [...cell.querySelectorAll("button")])
						: [];
					const target = scrolling.at(-1);
					const from = scrolling.at(-2);
					if (!viewport || !table?.tHead || !row || !target || !from)
						throw new Error("No positions controls for the scrolled step");
					from.focus({ preventScroll: true });
					viewport.scrollLeft = 0;
					viewport.scrollTop = 0;
					const headRow = table.tHead.rows[0];
					const corner = headRow.cells[headRow.cells.length - 1].getBoundingClientRect();
					const rtl = getComputedStyle(viewport).direction === "rtl";
					viewport.scrollTop = target.getBoundingClientRect().top - (corner.bottom + clearance);
					const box = target.getBoundingClientRect();
					viewport.scrollLeft += rtl ? box.left - (corner.right + clearance) : box.right - (corner.left - clearance);
					const placed = target.getBoundingClientRect();
					return {
						target: target.getAttribute("aria-label") ?? target.textContent?.trim() ?? target.tagName,
						top: viewport.scrollTop,
						left: Math.abs(viewport.scrollLeft),
						maxTop: viewport.scrollHeight - viewport.clientHeight,
						maxLeft: viewport.scrollWidth - viewport.clientWidth,
						belowHeader: placed.top - corner.bottom,
						besideActions: rtl ? placed.left - corner.right : corner.left - placed.right,
					};
				},
				{ selector: root, clearance: SCROLLED_STEP_CLEARANCE },
			);
			expect(midway.top, `${locale} the table is scrolled down before the scrolled step`).toBeGreaterThan(0);
			expect(midway.top, `${locale} the table can scroll further down before the scrolled step`).toBeLessThan(
				midway.maxTop,
			);
			expect(midway.left, `${locale} the table is scrolled sideways before the scrolled step`).toBeGreaterThan(0);
			expect(midway.left, `${locale} the table can scroll further sideways before the scrolled step`).toBeLessThan(
				midway.maxLeft,
			);
			for (const [where, gap] of [
				["below the header", midway.belowHeader],
				["from the Actions column", midway.besideActions],
			] as const) {
				expect(
					Math.abs(gap - SCROLLED_STEP_CLEARANCE),
					`${locale} ${midway.target} sits ${gap}px ${where} before the scrolled step, not ${SCROLLED_STEP_CLEARANCE}px`,
				).toBeLessThan(1);
			}
			const visibleBeforeScrolledStep = visiblePresses;
			const scrolledTarget = await press("Tab", "Tab onto a visible control in a scrolled table");
			problems.push(...(await tooltipOverActions("Tab onto a visible control in a scrolled table")));
			const scrolledAction = await press("Tab", "Tab onto a visible action in a scrolled table");
			expect
				.soft(scrolledTarget.state?.label, `${locale} the scrolled step lands on the placed control`)
				.toBe(midway.target);
			expect.soft(scrolledTarget.state?.sticky, `${locale} the placed control scrolls with the table`).toBe(false);
			expect.soft(scrolledAction.state?.sticky, `${locale} the next Tab lands in the Actions column`).toBe(true);
			expect
				.soft(
					visiblePresses - visibleBeforeScrolledStep,
					`${locale} presses in the scrolled table whose control was already clear`,
				)
				.toBe(2);
			// Two reveals that no press above needs: toward the bottom edge and toward the inline start, the two edges of the viewport
			// that no sticky cell covers. The table is placed so that the next control in the Tab order is half cut by the bottom
			// edge, then half cut by the inline-start edge: Chromium's own focus scrolling centres a control that is wholly out of
			// view, and brings one that is partly in view only as far as the edge, which is where its outline is lost. Each press
			// must bring the control into view together with its focus outline, which `problemsOf` compares with the viewport's
			// edges, and must leave the other axis where it was.
			const placedBelow = await page.evaluate((selector) => {
				const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
				const rows = viewport?.querySelector("table")?.tBodies[0]?.rows;
				const from = rows?.[3] ? [...rows[3].querySelectorAll("button")].at(-1) : undefined;
				const target = rows?.[4]?.querySelector("button");
				if (!viewport || !from || !target) throw new Error("No positions controls for the bottom-edge step");
				from.focus({ preventScroll: true });
				viewport.scrollLeft = 0;
				viewport.scrollTop = 0;
				const bottom = viewport.getBoundingClientRect().top + viewport.clientTop + viewport.clientHeight;
				const box = target.getBoundingClientRect();
				viewport.scrollTop = box.top + box.height / 2 - bottom;
				const placed = target.getBoundingClientRect();
				return {
					target: target.getAttribute("aria-label") ?? target.textContent?.trim() ?? target.tagName,
					cut: placed.bottom - bottom,
					shown: bottom - placed.top,
				};
			}, root);
			expect(
				placedBelow.cut,
				`${locale} ${placedBelow.target} is cut by the bottom edge before the press`,
			).toBeGreaterThan(1);
			expect(
				placedBelow.shown,
				`${locale} part of ${placedBelow.target} is inside the bottom edge before the press`,
			).toBeGreaterThan(1);
			const belowPress = await press("Tab", "Tab onto a control cut off at the bottom edge");
			expect
				.soft(belowPress.state?.label, `${locale} the bottom-edge step lands on the placed control`)
				.toBe(placedBelow.target);
			expect
				.soft(
					(belowPress.state?.scrollTop ?? 0) - (belowPress.tableBefore?.top ?? 0),
					`${locale} the press scrolls the table down to reveal ${placedBelow.target}`,
				)
				.toBeGreaterThan(0);
			expect
				.soft(belowPress.state?.scrollLeft, `${locale} the bottom-edge reveal leaves the table's sideways position`)
				.toBe(belowPress.tableBefore?.left);
			expect
				.soft(
					insideEdge(belowPress.state, "bottom"),
					`${locale} the bottom-edge reveal brings ${placedBelow.target} no further in than its focus outline needs`,
				)
				.toBeLessThanOrEqual(REVEAL_LANDING_SLACK + 0.5);
			const placedBefore = await page.evaluate((selector) => {
				const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
				const table = viewport?.querySelector("table");
				const rows = table?.tBodies[0]?.rows;
				const from = rows?.[0] ? [...rows[0].querySelectorAll("button")].at(-1) : undefined;
				const target = rows?.[1]?.querySelector("button");
				if (!viewport || !table?.tHead || !rows || !from || !target)
					throw new Error("No positions controls for the inline-start step");
				from.focus({ preventScroll: true });
				const rtl = getComputedStyle(viewport).direction === "rtl";
				viewport.scrollTop = rows[1].offsetTop - table.tHead.offsetHeight - 20;
				viewport.scrollLeft = 0;
				const frame = viewport.getBoundingClientRect();
				const start = rtl ? frame.left + viewport.clientLeft + viewport.clientWidth : frame.left + viewport.clientLeft;
				const box = target.getBoundingClientRect();
				viewport.scrollLeft = box.left + box.width / 2 - start;
				const placed = target.getBoundingClientRect();
				return {
					target: target.getAttribute("aria-label") ?? target.textContent?.trim() ?? target.tagName,
					cut: rtl ? placed.right - start : start - placed.left,
					shown: rtl ? start - placed.left : placed.right - start,
				};
			}, root);
			expect(
				placedBefore.cut,
				`${locale} ${placedBefore.target} is cut by the inline-start edge before the press`,
			).toBeGreaterThan(1);
			expect(
				placedBefore.shown,
				`${locale} part of ${placedBefore.target} is inside the inline-start edge before the press`,
			).toBeGreaterThan(1);
			const beforePress = await press("Tab", "Tab onto a control cut off at the inline-start edge");
			expect
				.soft(beforePress.state?.label, `${locale} the inline-start step lands on the placed control`)
				.toBe(placedBefore.target);
			expect
				.soft(
					Math.abs(beforePress.tableBefore?.left ?? 0) - Math.abs(beforePress.state?.scrollLeft ?? 0),
					`${locale} the press scrolls the table back toward the inline start to reveal ${placedBefore.target}`,
				)
				.toBeGreaterThan(0);
			expect
				.soft(beforePress.state?.scrollTop, `${locale} the inline-start reveal leaves the table's vertical position`)
				.toBe(beforePress.tableBefore?.top);
			expect
				.soft(
					insideEdge(beforePress.state, "inline-start"),
					`${locale} the inline-start reveal brings ${placedBefore.target} no further in than its focus outline needs`,
				)
				.toBeLessThanOrEqual(REVEAL_LANDING_SLACK + 0.5);
			// The same reveal for a header control: Shift+Tab onto the first header button that the table's scroll range lets sit
			// half cut by the inline-start edge. At 1440px the range is shorter than the distance to the first header button, so no
			// header control can be cut there and the step has nothing to press; `HEADER_START_REVEAL_WIDTHS` names the widths at
			// which it must run.
			const placedHeader = await page.evaluate((selector) => {
				const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
				const head = viewport?.querySelector("table")?.tHead;
				if (!viewport || !head) throw new Error("No positions header for the inline-start step");
				viewport.scrollTop = 0;
				viewport.scrollLeft = 0;
				const rtl = getComputedStyle(viewport).direction === "rtl";
				const frame = viewport.getBoundingClientRect();
				const start = rtl ? frame.left + viewport.clientLeft + viewport.clientWidth : frame.left + viewport.clientLeft;
				const range = viewport.scrollWidth - viewport.clientWidth;
				const buttons = [...head.querySelectorAll("button")];
				for (const [index, target] of buttons.entries()) {
					const from = buttons[index + 1];
					const box = target.getBoundingClientRect();
					const offset = box.left + box.width / 2 - start;
					if (!from || Math.abs(offset) > range) continue;
					from.focus({ preventScroll: true });
					viewport.scrollLeft = offset;
					const placed = target.getBoundingClientRect();
					return {
						target: target.getAttribute("aria-label") ?? target.textContent?.trim() ?? target.tagName,
						cut: rtl ? placed.right - start : start - placed.left,
						shown: rtl ? start - placed.left : placed.right - start,
						range,
					};
				}
				return { target: null, cut: 0, shown: 0, range };
			}, root);
			expect
				.soft(
					placedHeader.target !== null,
					`${locale} a header control can sit half cut by the inline-start edge (the table scrolls ${placedHeader.range}px)`,
				)
				.toBe(HEADER_START_REVEAL_WIDTHS.includes(width));
			if (placedHeader.target !== null) {
				expect(
					placedHeader.cut,
					`${locale} ${placedHeader.target} is cut by the inline-start edge before the press`,
				).toBeGreaterThan(1);
				expect(
					placedHeader.shown,
					`${locale} part of ${placedHeader.target} is inside the inline-start edge before the press`,
				).toBeGreaterThan(1);
				const headerPress = await press(
					"Shift+Tab",
					"Shift+Tab onto a header control cut off at the inline-start edge",
				);
				expect
					.soft(headerPress.state?.label, `${locale} the header step lands on the placed control`)
					.toBe(placedHeader.target);
				expect
					.soft(
						Math.abs(headerPress.tableBefore?.left ?? 0) - Math.abs(headerPress.state?.scrollLeft ?? 0),
						`${locale} the press scrolls the table back toward the inline start to reveal ${placedHeader.target}`,
					)
					.toBeGreaterThan(0);
				expect
					.soft(
						insideEdge(headerPress.state, "inline-start"),
						`${locale} the header reveal brings ${placedHeader.target} no further in than its focus outline needs`,
					)
					.toBeLessThanOrEqual(REVEAL_LANDING_SLACK + 0.5);
			}
			// The steps above bring only market buttons and pinned actions to an edge that cuts them: the two presses into a row
			// under the header land on a market button and on a row's last action, and the bottom-edge step lands on a market
			// button. The controls of the data cells take their scroll margins from their own cells, so Tab walks the third row
			// twice, from its market button to its first pinned action. Before each press the next control is placed clear of the
			// Actions column and cut by an edge: first by the viewport's bottom edge, with the table at its top, where the 180px
			// viewport ends inside that row; then by the header, with the control's centre on the header's bottom edge. Each
			// press must bring the control back together with its focus outline (`problemsOf`), scroll on that axis only and
			// stop where the outline is clear.
			for (const edge of ["bottom", "header"] as const) {
				const cutBy = edge === "bottom" ? "the bottom edge" : "the header";
				await page.evaluate(
					({ selector, rowIndex }) => {
						const first = document
							.querySelector<HTMLTableElement>(`${selector} [data-slot="scroll-area-viewport"] table`)
							?.tBodies[0]?.rows[rowIndex]?.querySelector("button");
						if (!first) throw new Error("No positions row for the cut-edge walk");
						first.focus({ preventScroll: true });
					},
					{ selector: root, rowIndex: CUT_EDGE_ROW },
				);
				const revealed: string[] = [];
				for (let step = 0; step < CUT_EDGE_REVEALS.length; step += 1) {
					const next = await page.evaluate(
						({ selector, edge, clearance }) => {
							const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
							const table = viewport?.querySelector("table");
							const active = document.activeElement;
							const row = active?.closest("tr");
							if (
								!viewport ||
								!table?.tHead ||
								!(active instanceof HTMLButtonElement) ||
								!(row instanceof HTMLTableRowElement) ||
								row.parentElement !== table.tBodies[0]
							)
								throw new Error("No focused positions control to walk on from");
							const controls = [...row.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
							const target = controls.includes(active) ? controls[controls.indexOf(active) + 1] : undefined;
							const cell = target?.closest("td");
							if (!target || !cell) throw new Error("No next positions control in the focused row");
							const sticky = cell === row.lastElementChild;
							const headRow = table.tHead.rows[0];
							const corner = headRow.cells[headRow.cells.length - 1].getBoundingClientRect();
							const rtl = getComputedStyle(viewport).direction === "rtl";
							viewport.scrollTop = 0;
							// A pinned action does not scroll sideways, and the control before it keeps its place beside the Actions column.
							if (!sticky) {
								viewport.scrollLeft = 0;
								const aside = target.getBoundingClientRect();
								viewport.scrollLeft += rtl
									? aside.left - (corner.right + clearance)
									: aside.right - (corner.left - clearance);
							}
							const line =
								edge === "bottom"
									? viewport.getBoundingClientRect().top + viewport.clientTop + viewport.clientHeight
									: corner.bottom;
							const box = target.getBoundingClientRect();
							viewport.scrollTop = box.top + box.height / 2 - line;
							const placed = target.getBoundingClientRect();
							return {
								target: target.getAttribute("aria-label") ?? target.textContent?.trim() ?? target.tagName,
								control: `row ${row.sectionRowIndex} column ${cell.cellIndex}`,
								sticky,
								cut: edge === "bottom" ? placed.bottom - line : line - placed.top,
								shown: edge === "bottom" ? line - placed.top : placed.bottom - line,
								besideActions: rtl ? placed.left - corner.right : corner.left - placed.right,
							};
						},
						{ selector: root, edge, clearance: SCROLLED_STEP_CLEARANCE },
					);
					revealed.push(next.control);
					expect(next.cut, `${locale} ${next.target} is cut by ${cutBy} before the press`).toBeGreaterThan(1);
					expect(next.shown, `${locale} part of ${next.target} is clear of ${cutBy} before the press`).toBeGreaterThan(
						1,
					);
					if (!next.sticky) {
						expect(
							next.besideActions,
							`${locale} ${next.target} is clear of the Actions column before the press`,
						).toBeGreaterThan(SCROLLED_STEP_CLEARANCE - 1);
					}
					const cutPress = await press("Tab", `Tab onto ${next.control}, cut by ${cutBy}`);
					expect
						.soft(cutPress.state?.label, `${locale} the walk along ${cutBy} lands on the placed control`)
						.toBe(next.target);
					expect
						.soft(
							((cutPress.state?.scrollTop ?? 0) - (cutPress.tableBefore?.top ?? 0)) * (edge === "bottom" ? 1 : -1),
							`${locale} the press scrolls the table ${edge === "bottom" ? "down" : "up"} to reveal ${next.target}`,
						)
						.toBeGreaterThan(0);
					expect
						.soft(
							cutPress.state?.scrollLeft,
							`${locale} the reveal of ${next.target} from ${cutBy} leaves the table's sideways position`,
						)
						.toBe(cutPress.tableBefore?.left);
					expect
						.soft(
							insideEdge(cutPress.state, edge),
							`${locale} the reveal from ${cutBy} brings ${next.target} no further in than its focus outline needs`,
						)
						.toBeLessThanOrEqual(REVEAL_LANDING_SLACK + 0.5);
					if (next.sticky) break;
				}
				expect.soft(revealed, `${locale} controls revealed from behind ${cutBy}`).toEqual(CUT_EDGE_REVEALS);
			}
			expect
				.soft(tooltipsMeasured, `${locale} controls whose tooltip was measured against the Actions column`)
				.toEqual(REVEALED_TOOLTIPS);
			expect.soft(stickyPresses, `${locale} Tab presses that landed in the Actions column`).toBeGreaterThan(0);
			expect
				.soft(visibleBeforeScrolledStep, `${locale} presses before the scrolled step whose control was already clear`)
				.toBeGreaterThan(0);
			expect.soft(problems, locale).toEqual([]);
			expect.soft(pageMoves, `${locale} page scroll while focus reveals a control`).toEqual([]);
			expect
				.soft(await readPageScroll(), `${locale} page scroll after the keyboard steps`)
				.toEqual({ top: 200, left: pageRange?.expectedLeft });
			// A page that moved has been reported; the pointer step starts from the same page position either way.
			await page.evaluate((left) => window.scrollTo(left ?? 0, 200), pageRange?.expectedLeft);

			await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
			const pointerTarget = await page.evaluate((selector) => {
				const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
				const table = viewport?.querySelector("table");
				const row = table?.tBodies[0]?.rows[2];
				const button = row
					? [...row.cells].slice(0, -1).flatMap((cell) => [...cell.querySelectorAll("button")])[0]
					: undefined;
				if (!viewport || !table?.tHead || !button) throw new Error("No positions control for the pointer step");
				const headerBottom = table.tHead.rows[0].cells[0].getBoundingClientRect().bottom;
				viewport.scrollLeft = 0;
				const box = button.getBoundingClientRect();
				viewport.scrollTop += box.top - (headerBottom - box.height * 0.4);
				const placed = button.getBoundingClientRect();
				const x = placed.left + placed.width / 2;
				const y = (Math.max(placed.top, headerBottom) + placed.bottom) / 2;
				const hit = document.elementFromPoint(x, y);
				button.setAttribute("data-pointer-focus-target", "");
				return {
					label: button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "",
					x,
					y,
					partlyCovered: placed.top < headerBottom - 0.5 && placed.bottom > headerBottom + 0.5,
					hittable: !!hit && button.contains(hit),
					scrollTop: viewport.scrollTop,
					scrollLeft: viewport.scrollLeft,
				};
			}, root);
			expect(pointerTarget.partlyCovered, `${locale} ${pointerTarget.label} is partly under the header`).toBe(true);
			expect(pointerTarget.hittable, `${locale} ${pointerTarget.label} is hit-testable`).toBe(true);
			await page.mouse.move(pointerTarget.x, pointerTarget.y);
			await page.mouse.down();
			const pointerFocus = await page.evaluate((selector) => {
				const viewport = document.querySelector<HTMLElement>(`${selector} [data-slot="scroll-area-viewport"]`);
				const active = document.activeElement;
				return {
					focused: !!active?.hasAttribute("data-pointer-focus-target"),
					focusVisible: !!active?.matches(":focus-visible"),
					scrollTop: viewport?.scrollTop,
					scrollLeft: viewport?.scrollLeft,
				};
			}, root);
			await page.mouse.move(1, 1);
			await page.mouse.up();
			expect.soft(pointerFocus.focused, `${locale} a pointer press focuses ${pointerTarget.label}`).toBe(true);
			expect.soft(pointerFocus.focusVisible, `${locale} pointer focus is not :focus-visible`).toBe(false);
			expect
				.soft(
					{ scrollTop: pointerFocus.scrollTop, scrollLeft: pointerFocus.scrollLeft },
					`${locale} pointer focus leaves the table where it is`,
				)
				.toEqual({ scrollTop: pointerTarget.scrollTop, scrollLeft: pointerTarget.scrollLeft });
			await expect(page.getByRole("dialog"), `${locale} no dialog opens from the pointer step`).toHaveCount(0);
			expect
				.soft(await readPageScroll(), `${locale} page scroll after the pointer step`)
				.toEqual({ top: 200, left: pageRange?.expectedLeft });
		}
		expect(outside).toEqual([]);
	});
}

/**
 * An account without open orders shows the open-orders tab's message under its header-only table, in a
 * `sticky left-0 w-full` block that is a direct child of the scroll viewport: that block is as wide as the visible
 * part of the table and stays over it while the header scrolls sideways. Each line of the message must stay centred
 * in the viewport (within a pixel) and wholly inside it, at the inline start and scrolled to the inline end, in
 * English and Arabic. 1001px is the narrowest desktop panel, where a message centred in the whole table is cut off
 * (docs/layout-integrity.md, the empty open-orders tab).
 */
const EMPTY_ORDERS_WIDTHS = [1440, 1100, 1001] as const;

/**
 * The Arabic reading at the inline end, pinned as it is: `left-0` is a physical edge, so in a right-to-left layout,
 * scrolling toward the inline end (the left) carries the block to the right with the table, by the whole scroll
 * range, instead of holding it in view. It predates the account-table work (0dfdef3f3, 2026-08-05) and is outside
 * this change; the logical `start-0` would hold the block (docs/layout-integrity.md, the empty open-orders tab).
 * Offsets come from the panel and table widths, not from fonts.
 */
const EMPTY_ORDERS_RTL_END_PENDING: Record<(typeof EMPTY_ORDERS_WIDTHS)[number], readonly string[]> = {
	1440: ["line 1 sits 115px from the viewport centre", "line 2 sits 115px from the viewport centre"],
	1100: ["line 1 sits 499px from the viewport centre", "line 2 sits 499px from the viewport centre"],
	1001: ["line 1 sits 570px from the viewport centre", "line 2 sits 570px from the viewport centre"],
};

/** Scrolls the visible tab's viewport to its inline start or end and returns how far it can scroll sideways. */
function scrollEmptyOrders({ root, to }: { root: string; to: "start" | "end" }) {
	const panel = [...document.querySelectorAll(`${root} [role="tabpanel"]`)].find(
		(element) => element.getClientRects().length > 0,
	);
	const viewport = panel?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
	if (!viewport) return null;
	const range = viewport.scrollWidth - viewport.clientWidth;
	const rtl = getComputedStyle(viewport).direction === "rtl";
	viewport.scrollLeft = to === "end" ? (rtl ? -range : range) : 0;
	return range;
}

/** The visible tab's viewport edges and every line of text in it outside the table. */
function readEmptyOrders(root: string) {
	const panel = [...document.querySelectorAll(`${root} [role="tabpanel"]`)].find(
		(element) => element.getClientRects().length > 0,
	);
	const viewport = panel?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]');
	if (!viewport) return null;
	const left = viewport.getBoundingClientRect().left + viewport.clientLeft;
	const lines: { text: string; left: number; right: number }[] = [];
	const walker = document.createTreeWalker(viewport, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const parent = node.parentElement;
		const text = node.textContent?.trim();
		if (!text || !parent || parent.closest("table, [hidden], .sr-only")) continue;
		const range = document.createRange();
		range.selectNodeContents(node);
		const box = range.getBoundingClientRect();
		lines.push({ text, left: box.left, right: box.right });
	}
	return { left, right: left + viewport.clientWidth, lines };
}

async function emptyOrdersProblems(page: Page, root: string, to: "start" | "end") {
	const range = await page.evaluate(scrollEmptyOrders, { root, to });
	if (range === null) return ["no open-orders viewport"];
	if (range <= 0) return ["the header-only table does not overflow its viewport"];
	await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
	const reading = await page.evaluate(readEmptyOrders, root);
	if (!reading) return ["no open-orders viewport"];
	if (reading.lines.length !== 2) {
		return [`${reading.lines.length} lines outside the table: ${reading.lines.map((line) => line.text).join(" | ")}`];
	}
	const centre = (reading.left + reading.right) / 2;
	const problems: string[] = [];
	reading.lines.forEach((line, index) => {
		const offset = (line.left + line.right) / 2 - centre;
		if (Math.abs(offset) > 1) {
			problems.push(`line ${index + 1} sits ${Math.round(offset)}px from the viewport centre`);
		} else if (line.left < reading.left - 0.5 || line.right > reading.right + 0.5) {
			problems.push(
				`line ${index + 1} «${line.text}» spans ${line.left.toFixed(1)}–${line.right.toFixed(1)} outside ${reading.left.toFixed(1)}–${reading.right.toFixed(1)}`,
			);
		}
	});
	return problems;
}

function declareEmptyOrdersTest(width: (typeof EMPTY_ORDERS_WIDTHS)[number]) {
	test(`keeps the empty open-orders message centred in view at ${width}px in English and Arabic`, async ({ page }) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		await page.setViewportSize({ width, height: 1200 });
		const root = '[data-panel="accountTable"]';
		for (const locale of STICKY_POSITION_LOCALES) {
			await page.goto(`/account-tables.html?locale=${locale}&orders=none`);
			await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
			const tab = page.locator('[data-positions-tab="orders"]');
			await tab.click();
			await expect(tab).toHaveAttribute("aria-selected", "true");
			await expect(page.locator(`${root} [aria-busy="true"]`)).toHaveCount(0);
			await expect
				.poll(async () => (await page.evaluate(readEmptyOrders, root))?.lines.length, { message: locale, timeout: 30_000 })
				.toBe(2);
			await settle(page, root);
			expect.soft(await emptyOrdersProblems(page, root, "start"), `${locale} at the inline start`).toEqual([]);
			expect
				.soft(await emptyOrdersProblems(page, root, "end"), `${locale} at the inline end`)
				.toEqual(locale === "ar" ? EMPTY_ORDERS_RTL_END_PENDING[width] : []);
		}
		expect(outside).toEqual([]);
	});
}

// Each comparison is followed by one phone card header check (the first also by the threshold check), two short
// positions checks and one empty open-orders check, so sharding by test (`--fully-parallel --shard`) gives every CI
// job one of the long comparisons and four or five of the short checks.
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

	test(`lays out each phone position card header at ${width}px on the Trade and Portfolio pages in every language`, async ({
		page,
	}) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		await page.setViewportSize({ width, height: 844 });
		for (const surface of PHONE_PNL_SURFACES) {
			for (const locale of ["en", ...LOCALES] as const) {
				await page.goto(`/account-tables.html?locale=${locale}&surface=${surface}`);
				await expect(page.locator("html")).toHaveAttribute("lang", locale);
				await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
				await openView(page, width, VIEWS[0]);
				expect
					.soft(
						await page.evaluate(phonePnlProblems, {
							cards: VIEWS[0].items,
							longest: LONGEST_PNL,
							layout: PHONE_PNL_LAYOUT[width],
						}),
						`${surface} ${locale}`,
					)
					.toEqual([]);
			}
		}
		expect(outside).toEqual([]);
	});
	if (index === 0) {
		test(`keeps each phone position card header on one row at the ${PHONE_PNL_THRESHOLD_WIDTH}px threshold in every language`, async ({
			page,
		}) => {
			const outside: string[] = [];
			await guardNetwork(page, outside);
			await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
			await page.setViewportSize({ width: PHONE_PNL_THRESHOLD_WIDTH, height: 844 });
			for (const locale of ["en", ...LOCALES] as const) {
				await page.goto(`/account-tables.html?locale=${locale}`);
				await expect(page.locator("html")).toHaveAttribute("lang", locale);
				await openView(page, PHONE_PNL_THRESHOLD_WIDTH, VIEWS[0]);
				expect
					.soft(await page.locator("[data-account-card]").first().evaluate((card) => card.clientWidth), `${locale} card width`)
					.toBe(310);
				expect
					.soft(
						await page.evaluate(phonePnlProblems, { cards: VIEWS[0].items, longest: LONGEST_PNL, layout: "one" as const }),
						locale,
					)
					.toEqual([]);
			}
			expect(outside).toEqual([]);
		});
	}
	if (viewport.width === 390) {
		for (const stickyWidth of STICKY_POSITION_WIDTHS) declareFocusRevealTest(stickyWidth);
	} else {
		declareStickyActionsTest(viewport.width);
		declareColumnAlignmentTest(viewport.width);
	}
	declareEmptyOrdersTest(EMPTY_ORDERS_WIDTHS[index]);
});

for (const viewport of LONG_POSITION_VIEWPORTS) {
	test(`keeps long-data phone position cards inside the card at ${viewport.width}×${viewport.height}`, async ({ browser }) => {
		const context = await browser.newContext({ viewport, hasTouch: true });
		const page = await context.newPage();
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		for (const surface of PHONE_PNL_SURFACES) {
			for (const locale of LONG_POSITION_LOCALES) {
				for (const theme of ["dark", "light"] as const) {
					await page.goto(`/account-tables.html?locale=${locale}&surface=${surface}&theme=${theme}&positions=long`);
					await expect(page.locator("html")).toHaveAttribute("lang", locale);
					expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
					await openView(page, viewport.width, LONG_POSITION_VIEW);
					const label = `${surface} ${locale} ${theme}`;
					expect
						.soft(
							await page.evaluate(() => {
								const card = document.querySelector('[data-panel="mobileAccount"] [data-account-card]');
								const probe = document.createElement("div");
								probe.className = "bg-fill-weak";
								document.body.append(probe);
								const cardFill = getComputedStyle(probe).backgroundColor;
								probe.remove();
								return {
									dark: document.documentElement.classList.contains("dark"),
									light: document.documentElement.classList.contains("light"),
									cardHasFill: card ? getComputedStyle(card).backgroundColor === cardFill : false,
									cardFill,
								};
							}),
							`${label} theme`,
						)
						.toEqual(
							expect.objectContaining({ dark: theme === "dark", light: theme === "light", cardHasFill: true }),
						);
					expect
						.soft(
							await page.evaluate(phonePnlProblems, { cards: LONG_POSITION_CARDS, longest: null, layout: "any" as const }),
							label,
						)
						.toEqual([]);
					expect.soft(await page.evaluate(phoneCardContainmentProblems), label).toEqual([]);
				}
			}
		}
		expect(outside).toEqual([]);
		await context.close();
	});
}

/** The fee of a small maker rebate prints every digit, so it is the widest text of its column. */
const SMALL_REBATE_TEXTS = ["-0,0009999999 BTC", "-0,00100 BTC", "-0,0000035000 BTC", "-0,00099999 BTC"];

function smallRebateProblems(expected: readonly string[]): string[] {
	const problems: string[] = [];
	const plain = (text: string | null) => (text ?? "").replace(/[\u200e\u200f\u2066-\u2069]/g, "").replace(/\s/g, " ");
	for (const text of expected) {
		const holders = Array.from(document.querySelectorAll<HTMLElement>("bdi, span, td, dd, div")).filter(
			(element) =>
				plain(element.textContent) === text &&
				element.getClientRects().length > 0 &&
				!Array.from(element.children).some((child) => plain(child.textContent) === text),
		);
		if (holders.length !== 1) {
			problems.push(`${text}: drawn ${holders.length} times`);
			continue;
		}
		const holder = holders[0];
		const box = (holder.closest("td") ?? holder.closest(":is(article, [data-account-card])"))?.getBoundingClientRect();
		if (!box) {
			problems.push(`${text}: no cell or card`);
			continue;
		}
		const characters: Array<{ character: string; rect: DOMRect }> = [];
		const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			for (let index = 0; index < (node.textContent ?? "").length; index++) {
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const character = (node.textContent ?? "")[index];
				const rect = range.getBoundingClientRect();
				if (rect.width > 0 && /\S/.test(character)) characters.push({ character, rect });
			}
		}
		for (const { character, rect } of characters) {
			if (rect.left < box.left || rect.right > box.right || rect.top < box.top || rect.bottom > box.bottom) {
				problems.push(`${text}: ${character} leaves its cell`);
			}
			const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
			if (!top || !(holder.contains(top) || top.contains(holder))) problems.push(`${text}: ${character} is covered`);
		}
		const sign = characters.find(({ character }) => character === "-" || character === "\u2212");
		const digits = characters.filter(({ character }) => /\d/.test(character));
		if (!sign || digits.some(({ rect }) => rect.left < sign.rect.left)) problems.push(`${text}: the sign is not first`);
		for (let index = 1; index < digits.length; index++) {
			if (digits[index].rect.left <= digits[index - 1].rect.left) problems.push(`${text}: digits out of order`);
		}
		const neighbours = Array.from((holder.closest("tr") ?? holder.closest("article, [data-account-card]"))?.querySelectorAll("*") ?? []);
		const left = Math.min(...characters.map(({ rect }) => rect.left));
		const right = Math.max(...characters.map(({ rect }) => rect.right));
		const middle = characters[0].rect.top + characters[0].rect.height / 2;
		for (const element of neighbours) {
			if (element.contains(holder) || holder.contains(element) || element.children.length > 0 || !plain(element.textContent)) continue;
			const range = document.createRange();
			range.selectNodeContents(element);
			for (const rect of range.getClientRects()) {
				if (rect.width > 0 && rect.top < middle && rect.bottom > middle && rect.left < right && rect.right > left) {
					problems.push(`${text}: overlaps «${plain(element.textContent)}»`);
				}
			}
		}
	}
	return problems;
}

for (const width of [1440, 1100, 390, 320]) {
	test(`draws the fee of a small rebate whole at ${width}px`, async ({ page }) => {
		const outside: string[] = [];
		await guardNetwork(page, outside);
		await page.clock.setFixedTime(ACCOUNT_TABLES_NOW);
		await page.setViewportSize({ width, height: 900 });
		await page.addInitScript(() => {
			localStorage.setItem("global-settings-v2", JSON.stringify({ version: 4, state: { numberFormatLocale: "de-DE" } }));
		});
		const desktop = width > 1000;
		for (const locale of ["en", "ar"] as const) {
			await page.goto(`/account-tables.html?locale=${locale}&fills=rebates`);
			await expect(page.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
			for (const view of ["history", "twap-fills"] as const) {
				const tab = view === "history" ? "history" : "twap";
				await page.locator(desktop ? `[data-positions-tab="${tab}"]` : `[data-mobile-account-tab="${tab}"]`).click();
				const root = desktop ? '[data-panel="accountTable"]' : '[data-panel="mobileAccount"]';
				const panel = page.locator(`${root} [role="tabpanel"]:visible`).first();
				if (view === "twap-fills") await panel.getByRole("tablist").getByRole("tab").nth(2).click();
				await expect(panel.locator(desktop ? "tbody tr" : PHONE_CARD)).toHaveCount(SMALL_REBATE_TEXTS.length);
				const collapsed = panel.locator(`${PHONE_CARD} button[aria-expanded="false"]`);
				while (!desktop && (await collapsed.count()) > 0) await collapsed.first().click({ position: { x: 8, y: 8 } });
				const problems: string[] = [];
				for (const text of SMALL_REBATE_TEXTS) {
					const amount = panel.getByText(text.split(" ")[0]).last();
					await amount.scrollIntoViewIfNeeded();
					problems.push(...(await page.evaluate(smallRebateProblems, [text])));
				}
				expect.soft(problems, `${locale} ${view}`).toEqual([]);
			}
		}
		expect(outside).toEqual([]);
	});
}
