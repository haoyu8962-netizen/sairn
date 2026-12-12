import { expect, type Page, test } from "@playwright/test";

/**
 * Account-panel and account-tab controls stay where the user is about to press them while data arrives, the
 * selection changes or the account state changes (docs/layout-integrity.md, 账户面板与账户页签的控件位置;
 * .claude/rules/style-ui-guide.md, Account controls stay put). Three surfaces are covered:
 *
 * - the desktop open-orders toolbar while rows are selected (Type, Direction and Cancel all stay; the selection
 *   count and Cancel selected appear on the inline-start side of the group);
 * - the Transfers tab's Export CSV while the ledger loads, fails, refreshes or arrives (phone Portfolio and the
 *   desktop account panel);
 * - the open-orders Direction column, whose longest label in every interface language is drawn whole.
 *
 * State changes go through the fixture's own store (account-control-stability.browser.tsx) and the real
 * checkboxes; no request leaves the page and no order is cancelled. Readings are Chromium only, with Playwright
 * protocol input for clicks and key presses.
 */

const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
type Locale = (typeof LOCALES)[number];

const ON_MAC = process.platform === "darwin";
const ON_LINUX = process.platform === "linux";
const POSITION_TOLERANCE = 0.5;

/** The 1001–1420px layout with its left column dragged to the minimum (7 of 14 columns): the narrowest account table. */
const NARROWEST_MD_LAYOUT = {
	md: [
		{ i: "favoriteCoins", x: 0, y: 0, w: 7, h: 1.3 },
		{ i: "coinInfo", x: 0, y: 1.3, w: 7, h: 1.4 },
		{ i: "chart", x: 0, y: 2.7, w: 7, h: 17.9 },
		{ i: "marketData", x: 7, y: 20.6, w: 7, h: 20.4 },
		{ i: "tradingInterface", x: 7, y: 0, w: 7, h: 20.6 },
		{ i: "accountTable", x: 0, y: 20.6, w: 7, h: 14 },
		{ i: "accountInfo", x: 7, y: 41, w: 7, h: 14 },
	],
};

interface DesktopWidth {
	name: string;
	width: number;
	narrowest?: boolean;
}

const DESKTOP_WIDTHS: readonly DesktopWidth[] = [
	{ name: "1440", width: 1440 },
	{ name: "1100", width: 1100 },
	{ name: "1001", width: 1001 },
	{ name: "1001-narrowest", width: 1001, narrowest: true },
];

interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

function sameBox(actual: Box, expected: Box) {
	return (["x", "y", "width", "height"] as const).every(
		(key) => Math.abs(actual[key] - expected[key]) <= POSITION_TOLERANCE,
	);
}

function intersects(a: Box, b: Box) {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function settle(page: Page) {
	await page.evaluate(async () => {
		const loads = [
			"400 11px 'IBM Plex Sans Variable'",
			"400 12px 'IBM Plex Sans Variable'",
			"500 12px 'IBM Plex Sans Variable'",
			"600 12px 'IBM Plex Sans Variable'",
			"600 13px 'IBM Plex Sans Variable'",
			"700 13px 'IBM Plex Sans Variable'",
			"500 14px 'IBM Plex Sans Variable'",
		];
		const text = document.body.innerText;
		const matched = await Promise.all(loads.map((font) => document.fonts.load(font, text)));
		if (matched.some((faces) => faces.length === 0)) throw new Error("A webfont load matched no face");
		await document.fonts.ready;
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
	});
}

async function openPage(page: Page, query: string, viewport: { width: number; height: number }, narrowest = false) {
	await page.setViewportSize(viewport);
	await page.addInitScript(
		([layout, enabled]) => {
			if (enabled) window.localStorage.setItem("trade-desktop-grid-layout-v12", layout as string);
			else window.localStorage.removeItem("trade-desktop-grid-layout-v12");
		},
		[JSON.stringify(NARROWEST_MD_LAYOUT), narrowest] as const,
	);
	await page.goto(`/account-control-stability.html?${query}`);
}

/** `bg-surface` in the terminal themes (`.claude/rules/design-tokens.md`): dark #0f1a1f, light #ffffff. */
const SURFACE_COLOURS = { dark: "rgb(15, 26, 31)", light: "rgb(255, 255, 255)" } as const;

async function applyTheme(page: Page, theme: "light" | "dark") {
	await page.evaluate((next) => window.__accountControlTheme?.(next), theme);
	await expect(page.locator("html")).toHaveClass(new RegExp(`(^|\\s)${theme}(\\s|$)`));
	const surface = await page.evaluate(() => {
		const panel = document.querySelector('[data-panel="accountTable"], [data-panel="mobileAccount"]');
		const surfaceElement = panel?.matches(".bg-surface") ? panel : panel?.querySelector(".bg-surface");
		return surfaceElement ? getComputedStyle(surfaceElement).backgroundColor : "";
	});
	expect(surface, `${theme} surface colour`).toBe(SURFACE_COLOURS[theme]);
	return surface;
}

/**
 * Characters of the element's text that are not drawn whole: a glyph box outside a clipping ancestor or the
 * viewport (horizontally by more than 0.5px; vertically by more than 2px, because a glyph's em box is taller than
 * a `leading-tight` line box without its ink being cut), a transparent glyph fill, a zero opacity product, `visibility: hidden` or a filter, clip-path or mask on
 * the way up. Returns the characters with the reason, so an empty list means every character is drawn.
 */
async function undrawnCharacters(page: Page, selector: string, index = 0) {
	return page.evaluate(
		([rootSelector, position]) => {
			const element = document.querySelectorAll(rootSelector)[position as number] as HTMLElement | undefined;
			if (!element) return [`missing ${rootSelector}[${position}]`];
			const problems: string[] = [];
			const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
			let characters = 0;
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const parent = node.parentElement;
				if (!parent || parent.getClientRects().length === 0) continue;
				let opacity = 1;
				for (let current: HTMLElement | null = parent; current; current = current.parentElement) {
					const style = getComputedStyle(current);
					opacity *= Number(style.opacity);
					if (style.filter !== "none") problems.push(`filter on ${current.tagName}`);
					if (style.clipPath !== "none") problems.push(`clip-path on ${current.tagName}`);
					if (style.maskImage !== "none") problems.push(`mask on ${current.tagName}`);
					if (style.mixBlendMode !== "normal") problems.push(`blend mode on ${current.tagName}`);
				}
				const parentStyle = getComputedStyle(parent);
				if (parentStyle.visibility !== "visible") problems.push(`hidden «${node.textContent}»`);
				if (opacity === 0) problems.push(`opacity 0 «${node.textContent}»`);
				const fill = parentStyle.webkitTextFillColor || parentStyle.color;
				if (
					/,\s*0\)$/u.test(parentStyle.color) ||
					parentStyle.color === "transparent" ||
					/,\s*0\)$/u.test(fill) ||
					fill === "transparent"
				) {
					problems.push(`transparent fill «${node.textContent}»`);
				}
				const clips: DOMRect[] = [
					new DOMRect(0, 0, document.documentElement.clientWidth, document.documentElement.clientHeight),
					element.getBoundingClientRect(),
				];
				for (let current: HTMLElement | null = parent; current; current = current.parentElement) {
					const style = getComputedStyle(current);
					if (style.overflowX !== "visible" || style.overflowY !== "visible") clips.push(current.getBoundingClientRect());
				}
				const text = node.textContent ?? "";
				for (let offset = 0; offset < text.length; offset += 1) {
					if (/\s/u.test(text[offset] ?? "")) continue;
					const range = document.createRange();
					range.setStart(node, offset);
					range.setEnd(node, offset + 1);
					const box = range.getBoundingClientRect();
					if (box.width === 0) continue;
					characters += 1;
					for (const clip of clips) {
						if (
							box.left < clip.left - 0.5 ||
							box.right > clip.right + 0.5 ||
							box.top < clip.top - 2 ||
							box.bottom > clip.bottom + 2
						) {
							problems.push(`«${text[offset]}» of «${text}» outside ${Math.round(clip.left)}–${Math.round(clip.right)}`);
							break;
						}
					}
				}
			}
			if (characters === 0) problems.push(`no drawn character under ${rootSelector}[${position}]`);
			return problems;
		},
		[selector, index] as const,
	);
}

// ---------------------------------------------------------------------------------------------------------------
// Open-orders toolbar

interface ToolbarReading {
	count: Box | null;
	type: Box;
	direction: Box;
	selected: Box | null;
	cancelSelected: Box | null;
	cancelAll: Box;
	tabs: Box;
	header: Box;
	/** How far the header actions are wider than the header's content box (0 when they fit). */
	overflow: number;
	/** The control under the centre of Type and Direction as they stood with nothing selected. */
	underType: string;
	underDirection: string;
}

async function readToolbar(page: Page, rest?: { type: Box; direction: Box }): Promise<ToolbarReading> {
	return page.evaluate((origin) => {
		const toolbar = document.querySelector('[data-testid="orders-toolbar-actions"]') as HTMLElement;
		const box = (element: Element | null | undefined) => {
			if (!element) return null;
			const { x, y, width, height } = element.getBoundingClientRect();
			return { x, y, width, height };
		};
		const children = [...toolbar.children] as HTMLElement[];
		const comboboxes = [...toolbar.querySelectorAll('[role="combobox"]')];
		const firstSelect = children.findIndex((child) => child.contains(comboboxes[0] ?? null));
		const lastSelect = children.findIndex((child) => child.contains(comboboxes[1] ?? null));
		const spanBefore = children.slice(0, firstSelect).find((child) => child.tagName === "SPAN");
		const after = children.slice(lastSelect + 1);
		const buttons = after.filter((child) => child.tagName === "BUTTON");
		const selectedSpan = after.find((child) => child.tagName === "SPAN");
		const headerOverflow = () => {
			const header = document.querySelector('[data-testid="positions-toolbar-header"]') as HTMLElement;
			const actions = document.querySelector('[data-testid="positions-header-actions"]') as HTMLElement;
			const style = getComputedStyle(header);
			const content = header.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
			return Math.max(0, actions.getBoundingClientRect().width - content);
		};
		const describe = (point: { x: number; y: number } | null, fallback: Element | null) => {
			if (!point) return "";
			const hit = document.elementFromPoint(point.x, point.y);
			const control = hit?.closest("button, a, input, select, [role='combobox'], [role='checkbox'], [role='tab']");
			if (!control) return "none";
			if (control === fallback) return "same";
			return `${control.getAttribute("role") ?? control.tagName.toLowerCase()}:${control.getAttribute("aria-label") ?? control.textContent?.trim()}`;
		};
		const centre = (value: { x: number; y: number; width: number; height: number } | undefined) =>
			value ? { x: value.x + value.width / 2, y: value.y + value.height / 2 } : null;
		return {
			count: box(spanBefore),
			type: box(comboboxes[0]) as never,
			direction: box(comboboxes[1]) as never,
			selected: box(selectedSpan),
			cancelSelected: buttons.length === 2 ? box(buttons[0]) : null,
			cancelAll: box(buttons[buttons.length - 1]) as never,
			tabs: box(document.querySelector('[data-testid="positions-tabs-scroll"]')) as never,
			header: box(document.querySelector('[data-testid="positions-toolbar-header"]')) as never,
			overflow: headerOverflow(),
			underType: describe(centre(origin?.type), comboboxes[0] ?? null),
			underDirection: describe(centre(origin?.direction), comboboxes[1] ?? null),
		};
	}, rest ?? null);
}

/** Toolbar positions with nothing selected, read on macOS Chrome from origin/main before this change (dark English). */
const TOOLBAR_AT_REST: Partial<Record<string, { type: [number, number]; direction: [number, number]; cancelAll: [number, number] }>> = {
	"1440": { type: [921.0, 684.5], direction: [992.9, 684.5], cancelAll: [1093.7, 684.5] },
	"1100": { type: [537.0, 691.5], direction: [608.9, 691.5], cancelAll: [709.7, 691.5] },
	"1001": { type: [466.0, 691.5], direction: [537.9, 691.5], cancelAll: [638.7, 691.5] },
};

/**
 * Languages whose toolbar, with rows selected, is wider than the narrowest account table's header (macOS Chrome
 * reading, 2026-12-08): the tab strip is already squeezed to nothing and the whole group overflows its inline end,
 * so Type, Direction and Cancel all move by the overflow. Waiting for an operator decision (docs/layout-integrity.md,
 * 账户面板与账户页签的控件位置); the check fails when the set changes, so a wider or narrower toolbar shows up.
 */
const NARROWEST_OVERFLOW_LOCALES = new Set<Locale>(["en", "ru", "es", "fr"]);

/**
 * Header points (account tabs, toolbar controls) that another control covers once rows are selected, per toolbar case
 * and step (macOS Chrome, 2026-12-08). Finding A1 of the first review: the selection count and Cancel selected grow the
 * toolbar into the tab strip, so Cancel selected can land where an account tab was. Waiting for the operator
 * (docs/layout-integrity.md, 账户面板与账户页签的控件位置, 第三轮); a change in either direction fails.
 */
const HEADER_TAKEOVERS_PENDING: Record<string, string[]> = {
	"1001-narrowest|ar|all rows": [
		"tab «الأوامر المفتوحة(8)» → button «إلغاء الأوامر المحددة»",
		"tab «المراكز(6)» → tab «الأوامر المفتوحة(8)»",
	],
	"1001-narrowest|ar|none": [
		"tab «الأوامر المفتوحة(8)» → tab «TWAP(2)»",
		"tab «المراكز(6)» → tab «الأوامر المفتوحة(8)»",
	],
	"1001-narrowest|ar|one row": [
		"tab «الأوامر المفتوحة(8)» → button «إلغاء الأوامر المحددة»",
		"tab «المراكز(6)» → tab «الأوامر المفتوحة(8)»",
	],
	"1001-narrowest|ar|two rows": [
		"tab «الأوامر المفتوحة(8)» → button «إلغاء الأوامر المحددة»",
		"tab «المراكز(6)» → tab «الأوامر المفتوحة(8)»",
	],
	"1001-narrowest|en|all rows": [
		"tab «Open Orders(8)» → button «Cancel selected orders»",
	],
	"1001-narrowest|en|none": [
		"tab «Open Orders(8)» → tab «TWAP(2)»",
		"tab «Positions(6)» → tab «Open Orders(8)»",
	],
	"1001-narrowest|en|one row": [
		"tab «Open Orders(8)» → button «Cancel selected orders»",
	],
	"1001-narrowest|en|two rows": [
		"tab «Open Orders(8)» → button «Cancel selected orders»",
	],
	"1001-narrowest|es|all rows": [
		"button «Cancelar todas las órdenes» → combobox «Dirección»",
		"combobox «Dirección» → button «Cancelar órdenes seleccionadas»",
		"combobox «Dirección» → combobox «Tipo»",
		"combobox «Tipo» → button «Cancelar órdenes seleccionadas»",
	],
	"1001-narrowest|es|one row": [
		"button «Cancelar todas las órdenes» → combobox «Dirección»",
		"combobox «Dirección» → button «Cancelar órdenes seleccionadas»",
		"combobox «Dirección» → combobox «Tipo»",
		"combobox «Tipo» → button «Cancelar órdenes seleccionadas»",
	],
	"1001-narrowest|es|two rows": [
		"button «Cancelar todas las órdenes» → combobox «Dirección»",
		"combobox «Dirección» → button «Cancelar órdenes seleccionadas»",
		"combobox «Dirección» → combobox «Tipo»",
		"combobox «Tipo» → button «Cancelar órdenes seleccionadas»",
	],
	"1001-narrowest|fr|all rows": [
		"button «Annuler tous les ordres» → combobox «Direction»",
		"combobox «Direction» → combobox «Type»",
		"combobox «Type» → button «Annuler les ordres sélectionnés»",
	],
	"1001-narrowest|fr|one row": [
		"button «Annuler tous les ordres» → combobox «Direction»",
		"combobox «Direction» → combobox «Type»",
		"combobox «Type» → button «Annuler les ordres sélectionnés»",
	],
	"1001-narrowest|fr|two rows": [
		"button «Annuler tous les ordres» → combobox «Direction»",
		"combobox «Direction» → combobox «Type»",
		"combobox «Type» → button «Annuler les ordres sélectionnés»",
	],
	"1001-narrowest|ru|all rows": [
		"button «Отменить все ордера» → combobox «Направл.»",
		"combobox «Направл.» → combobox «Тип»",
		"combobox «Тип» → button «Отменить выбранные ордера»",
	],
	"1001-narrowest|ru|one row": [
		"button «Отменить все ордера» → combobox «Направл.»",
		"combobox «Направл.» → combobox «Тип»",
		"combobox «Тип» → button «Отменить выбранные ордера»",
	],
	"1001-narrowest|ru|two rows": [
		"button «Отменить все ордера» → combobox «Направл.»",
		"combobox «Направл.» → combobox «Тип»",
		"combobox «Тип» → button «Отменить выбранные ордера»",
	],
	"1001-narrowest|vi|all rows": [
		"tab «Lệnh đang mở(8)» → button «Hủy các lệnh đã chọn»",
		"tab «Vị thế(6)» → tab «Lệnh đang mở(8)»",
	],
	"1001-narrowest|vi|none": [
		"tab «Lệnh đang mở(8)» → tab «TWAP(2)»",
		"tab «Vị thế(6)» → tab «Lệnh đang mở(8)»",
	],
	"1001-narrowest|vi|one row": [
		"tab «Lệnh đang mở(8)» → button «Hủy các lệnh đã chọn»",
		"tab «Vị thế(6)» → tab «Lệnh đang mở(8)»",
	],
	"1001-narrowest|vi|two rows": [
		"tab «Lệnh đang mở(8)» → button «Hủy các lệnh đã chọn»",
		"tab «Vị thế(6)» → tab «Lệnh đang mở(8)»",
	],
	"1001|ar|all rows": [
		"tab «سجل التداول» → button «إلغاء الأوامر المحددة»",
	],
	"1001|ar|one row": [
		"tab «سجل التداول» → button «إلغاء الأوامر المحددة»",
	],
	"1001|ar|two rows": [
		"tab «سجل التداول» → button «إلغاء الأوامر المحددة»",
	],
	"1001|en|all rows": [
		"tab «Balances(3)» → tab «Open Orders(8)»",
		"tab «Balances(3)» → tab «Positions(6)»",
		"tab «Positions(6)» → tab «Open Orders(8)»",
		"tab «TWAP(2)» → button «Cancel selected orders»",
	],
	"1001|en|none": [
		"tab «Balances(3)» → tab «Open Orders(8)»",
		"tab «Balances(3)» → tab «Positions(6)»",
		"tab «Open Orders(8)» → tab «TWAP(2)»",
		"tab «Open Orders(8)» → tab «Trade History»",
		"tab «Positions(6)» → tab «Open Orders(8)»",
		"tab «TWAP(2)» → tab «Trade History»",
	],
	"1001|en|one row": [
		"tab «Balances(3)» → tab «Open Orders(8)»",
		"tab «Balances(3)» → tab «Positions(6)»",
		"tab «Positions(6)» → tab «Open Orders(8)»",
		"tab «TWAP(2)» → button «Cancel selected orders»",
	],
	"1001|en|two rows": [
		"tab «Balances(3)» → tab «Open Orders(8)»",
		"tab «Balances(3)» → tab «Positions(6)»",
		"tab «Positions(6)» → tab «Open Orders(8)»",
		"tab «TWAP(2)» → button «Cancel selected orders»",
	],
	"1100|ar|all rows": [
		"tab «سجل التداول» → button «إلغاء الأوامر المحددة»",
	],
	"1100|ar|one row": [
		"tab «سجل التداول» → button «إلغاء الأوامر المحددة»",
	],
	"1100|ar|two rows": [
		"tab «سجل التداول» → button «إلغاء الأوامر المحددة»",
	],
	"1100|en|all rows": [
		"tab «Balances(3)» → tab «Positions(6)»",
		"tab «Positions(6)» → tab «Open Orders(8)»",
		"tab «TWAP(2)» → button «Cancel selected orders»",
	],
	"1100|en|none": [
		"tab «Balances(3)» → tab «Positions(6)»",
		"tab «Open Orders(8)» → tab «TWAP(2)»",
		"tab «Positions(6)» → tab «Open Orders(8)»",
		"tab «TWAP(2)» → tab «Trade History»",
	],
	"1100|en|one row": [
		"tab «Balances(3)» → tab «Positions(6)»",
		"tab «Positions(6)» → tab «Open Orders(8)»",
		"tab «TWAP(2)» → button «Cancel selected orders»",
	],
	"1100|en|two rows": [
		"tab «Balances(3)» → tab «Positions(6)»",
		"tab «Positions(6)» → tab «Open Orders(8)»",
		"tab «TWAP(2)» → button «Cancel selected orders»",
	],
	"1200|en|all rows": [
		"tab «Trade History» → button «Cancel selected orders»",
	],
	"1200|en|one row": [
		"tab «Trade History» → button «Cancel selected orders»",
	],
	"1200|en|two rows": [
		"tab «Trade History» → button «Cancel selected orders»",
	],
	"1420|en|all rows": [
		"tab «Funding Payments» → button «Cancel selected orders»",
	],
	"1420|en|one row": [
		"tab «Funding Payments» → button «Cancel selected orders»",
	],
	"1420|en|two rows": [
		"tab «Funding Payments» → button «Cancel selected orders»",
	],
};

interface ToolbarCase {
	width: DesktopWidth;
	locale: Locale;
	theme: "dark" | "light";
}

/** Extra widths inside and at the edges of the 1001–1420px layout (default geometry, English, dark). */
const TOOLBAR_EXTRA_WIDTHS: readonly DesktopWidth[] = [
	{ name: "1200", width: 1200 },
	{ name: "1420", width: 1420 },
	{ name: "1421", width: 1421 },
];

const TOOLBAR_CASES: ToolbarCase[] = [
	...TOOLBAR_EXTRA_WIDTHS.map((width) => ({ width, locale: "en" as const, theme: "dark" as const })),
	...DESKTOP_WIDTHS.flatMap((width) => [
		{ width, locale: "en" as const, theme: "dark" as const },
		{ width, locale: "en" as const, theme: "light" as const },
		{ width, locale: "ar" as const, theme: "dark" as const },
	]),
	...(["ru", "es", "fr", "vi"] as const).map((locale) => ({
		width: DESKTOP_WIDTHS[3] as DesktopWidth,
		locale,
		theme: "dark" as const,
	})),
];


/**
 * Every control of the account-table header (each account tab, each toolbar control) with up to nine points inside
 * its box that it owns at rest (the topmost control there is the control itself). Controls are tagged with an id that
 * survives re-renders of the same node, so a later reading can tell which node a point belongs to.
 */
async function headerControlPoints(page: Page) {
	return page.evaluate(() => {
		const header = document.querySelector('[data-testid="positions-toolbar-header"]') as HTMLElement;
		const clip = header.getBoundingClientRect();
		const selector = "button, a[href], [role='tab'], [role='combobox'], [role='checkbox']";
		const all = [...header.querySelectorAll(selector)] as HTMLElement[];
		const controls = all.filter((el) => !all.some((other) => other !== el && other.contains(el)));
		const store = window as unknown as { __headerIds?: WeakMap<Element, string>; __headerNext?: number };
		store.__headerIds ??= new WeakMap();
		store.__headerNext ??= 0;
		const label = (el: Element) => {
			const known = store.__headerIds?.get(el);
			if (known) return known;
			const name = `${el.getAttribute("role") ?? el.tagName.toLowerCase()} «${el.getAttribute("aria-label") ?? el.textContent?.trim() ?? ""}»`;
			store.__headerIds?.set(el, name);
			return name;
		};
		return controls.map((el) => {
			const r = el.getBoundingClientRect();
			const points: [number, number][] = [];
			for (const fx of [0.15, 0.5, 0.85]) {
				for (const fy of [0.15, 0.5, 0.85]) {
					const x = r.left + r.width * fx;
					const y = r.top + r.height * fy;
					if (x < clip.left || x > clip.right || y < clip.top || y > clip.bottom) continue;
					if (document.elementFromPoint(x, y)?.closest(selector) === el) points.push([x, y]);
				}
			}
			return { name: label(el), points };
		});
	});
}

/** Which rest-owned header points another control (by node) now covers, as `old «name» → new «name»`. */
async function headerTakeovers(page: Page, rest: { name: string; points: [number, number][] }[]) {
	return page.evaluate((controls) => {
		const selector = "button, a[href], [role='tab'], [role='combobox'], [role='checkbox']";
		const store = window as unknown as { __headerIds?: WeakMap<Element, string> };
		const takeovers = new Set<string>();
		for (const control of controls) {
			for (const [x, y] of control.points) {
				const owner = document.elementFromPoint(x, y)?.closest(selector);
				if (!owner) continue;
				const name =
					store.__headerIds?.get(owner) ??
					`${owner.getAttribute("role") ?? owner.tagName.toLowerCase()} «${owner.getAttribute("aria-label") ?? owner.textContent?.trim() ?? ""}»`;
				if (name !== control.name) takeovers.add(`${control.name} → ${name}`);
			}
		}
		return [...takeovers].sort();
	}, rest);
}

// ---------------------------------------------------------------------------------------------------------------
// Open-orders toolbar invariant: Type, Direction and Cancel all depend on the order count's digits and the language,
// never on how many rows are selected.

const ORDER_COUNTS = [1, 9, 99, 999] as const;
type Selection = "one" | "all";

/**
 * How far the toolbar overflows the narrowest account table's header with rows selected (px, macOS Chrome,
 * 2026-12-08), per language, order count and selection. Waiting for an operator decision: 待运营方：最窄账户表工具栏溢出
 * (docs/layout-integrity.md, 账户面板与账户页签的控件位置). Compared within NARROWEST_OVERFLOW_TOLERANCE on macOS; a cell
 * that stops overflowing or overflows by another amount fails and asks for this table to be updated. Absent = 0.
 */
const NARROWEST_OVERFLOW: Partial<Record<Locale, Partial<Record<`${(typeof ORDER_COUNTS)[number]}:${Selection}`, number>>>> = {
	en: { "9:one": 3.3, "9:all": 3.3, "99:one": 10.5, "99:all": 17.1, "999:one": 17.7, "999:all": 30.9 },
	ja: { "9:one": 54.5, "9:all": 54.5, "99:one": 61.8, "99:all": 68.3, "999:one": 68.9, "999:all": 82.1, "1:one": 54.5 },
	id: { "9:one": 28.7, "9:all": 28.7, "99:one": 35.9, "99:all": 42.5, "999:one": 43.1, "999:all": 56.3, "1:one": 28.7 },
	es: { "9:one": 100.3, "9:all": 100.3, "99:one": 107.5, "99:all": 114.0, "999:one": 114.6, "999:all": 127.8, "1:one": 87.8 },
	pt: { "9:one": 78.2, "9:all": 78.2, "99:one": 85.4, "99:all": 92.0, "999:one": 92.6, "999:all": 105.8, "1:one": 76.0 },
	fr: { "9:one": 56.9, "9:all": 56.9, "99:one": 64.1, "99:all": 70.7, "999:one": 71.3, "999:all": 84.5, "1:one": 51.0 },
	tr: { "999:all": 13.1 },
	ru: { "9:one": 80.5, "9:all": 80.5, "99:one": 87.7, "99:all": 94.3, "999:one": 94.9, "999:all": 108.1, "1:one": 67.0 },
};
const NARROWEST_OVERFLOW_TOLERANCE = 1;

function registerSelectionInvariant(widths: readonly DesktopWidth[]) {
	for (const width of widths) {
	for (const orderCount of ORDER_COUNTS) {
		test(`open-orders toolbar ignores the selection for ${orderCount} orders in every language (${width.name})`, async ({
			page,
		}) => {
			const readings: string[] = [];
			for (const locale of LOCALES) {
				await openPage(
					page,
					`surface=desktop&locale=${locale}&orderCount=${orderCount}`,
					{ width: width.width, height: 900 },
					width.narrowest,
				);
				const tab = page.locator('[data-positions-tab="orders"]');
				await tab.click();
				const rows = page.locator('[data-panel="accountTable"] tbody tr');
				await expect(rows).toHaveCount(orderCount, { timeout: 60_000 });
				await settle(page);
				const rtl = locale === "ar";
				const shifted = (box: Box, overflow: number) => ({ ...box, x: box.x + (rtl ? -overflow : overflow) });
				const rest = await readToolbar(page);
				expect.soft(rest.overflow, `${locale}: fits at rest`).toBe(0);
				const states: [Selection, () => Promise<void>][] = [
					[
						"one",
						async () => {
							const checkbox = rows.nth(0).getByRole("checkbox");
							await checkbox.click();
							await expect(checkbox).toHaveAttribute("aria-checked", "true");
						},
					],
					[
						"all",
						async () => {
							const all = page.locator('[data-panel="accountTable"] thead').getByRole("checkbox");
							await all.click();
							await expect(all).toHaveAttribute("aria-checked", "true");
						},
					],
				];
				const cells: string[] = [];
				// With a single order, ticking it already selects all; the header would then clear the selection.
				for (const [selection, act] of orderCount === 1 ? states.slice(0, 1) : states) {
					await act();
					await settle(page);
					const reading = await readToolbar(page, rest);
					cells.push(`${selection} ${reading.overflow.toFixed(1)}`);
					const label = `${locale} ${orderCount} orders, ${selection}`;
					expect.soft(sameBox(reading.type, shifted(rest.type, reading.overflow)), `${label}: Type`).toBe(true);
					expect
						.soft(sameBox(reading.direction, shifted(rest.direction, reading.overflow)), `${label}: Direction`)
						.toBe(true);
					expect
						.soft(sameBox(reading.cancelAll, shifted(rest.cancelAll, reading.overflow)), `${label}: Cancel all`)
						.toBe(true);
					if (!width.narrowest) {
						expect.soft(reading.overflow, `${label}: fits`).toBe(0);
					} else if (ON_MAC) {
						const expected = NARROWEST_OVERFLOW[locale]?.[`${orderCount}:${selection}`] ?? 0;
						expect
							.soft(
								Math.abs(reading.overflow - expected),
								`${label}: overflow ${reading.overflow.toFixed(1)}px, registered ${expected}px; update NARROWEST_OVERFLOW`,
							)
							.toBeLessThanOrEqual(NARROWEST_OVERFLOW_TOLERANCE);
					}
				}
				if (width.narrowest) {
					const sampled = new Set(
						(orderCount === 1 ? states.slice(0, 1) : states).map(([selection]) => `${orderCount}:${selection}`),
					);
					const unreachable = Object.keys(NARROWEST_OVERFLOW[locale] ?? {}).filter(
						(key) => key.startsWith(`${orderCount}:`) && !sampled.has(key),
					);
					expect.soft(unreachable, `${locale}: registered overflow cells this test never samples`).toEqual([]);
				}
				readings.push(`${locale}: ${cells.join(", ")}`);
			}
			test.info().annotations.push({ type: "overflow", description: readings.join("; ") });
		});
	}
}
}

// The selection invariant is registered in two halves, one here and one at the end of the file, so that two CI
// shards (which split this file's tests in order) each get two of the four 999-order cases. With the four shards of
// 2026-12-10 those are the first and the last shard; the middle two get none (macOS reading, docs/layout-integrity.md).
registerSelectionInvariant([DESKTOP_WIDTHS[0], DESKTOP_WIDTHS[2]] as DesktopWidth[]);

for (const toolbarCase of TOOLBAR_CASES) {
	const { width, locale, theme } = toolbarCase;
	test(`open-orders toolbar keeps its filters and Cancel all while rows are selected (${width.name}, ${locale}, ${theme})`, async ({
		page,
	}) => {
		await openPage(page, `surface=desktop&locale=${locale}`, { width: width.width, height: 900 }, width.narrowest);
		await applyTheme(page, theme);
		const tab = page.locator('[data-positions-tab="orders"]');
		await tab.click();
		await expect(tab).toHaveAttribute("aria-selected", "true");
		const rows = page.locator('[data-panel="accountTable"] tbody tr');
		await expect(rows).toHaveCount(8);
		await settle(page);
		if (width.narrowest) {
			const tableWidth = await page.locator('[data-panel="accountTable"]').evaluate((panel) => panel.clientWidth);
			expect(tableWidth, "narrowest account panel").toBeGreaterThanOrEqual(490);
			expect(tableWidth, "narrowest account panel").toBeLessThanOrEqual(500);
		}

		const rest = await readToolbar(page);
		expect(rest.selected, "no selection count at rest").toBeNull();
		expect(rest.cancelSelected, "no Cancel selected at rest").toBeNull();
		expect(rest.count, "order count at rest").not.toBeNull();
		const atRest = TOOLBAR_AT_REST[width.name];
		if (ON_MAC && atRest && locale === "en" && !width.narrowest) {
			expect.soft([rest.type.x, rest.type.y], "Type at rest").toEqual(atRest.type.map((v) => expect.closeTo(v, 0)));
			expect
				.soft([rest.direction.x, rest.direction.y], "Direction at rest")
				.toEqual(atRest.direction.map((v) => expect.closeTo(v, 0)));
			expect
				.soft([rest.cancelAll.x, rest.cancelAll.y], "Cancel all at rest")
				.toEqual(atRest.cancelAll.map((v) => expect.closeTo(v, 0)));
		}
		const rtl = locale === "ar";
		const inlineEnd = (b: Box) => (rtl ? b.x : b.x + b.width);
		const headerInlineEnd = rtl ? rest.header.x + 20 : rest.header.x + rest.header.width - 20;
		expect.soft(Math.abs(inlineEnd(rest.cancelAll) - headerInlineEnd), "Cancel all ends on the header's inline end").toBeLessThan(1);

		expect(rest.overflow, "header actions fit at rest").toBe(0);
		const overflows: string[] = [];
		const pressed: Box[] = [];
		const restHeader = await headerControlPoints(page);
		const takeovers: string[] = [];
		const steps: { label: string; act: () => Promise<void>; selected: boolean }[] = [
			{
				label: "one row",
				selected: true,
				act: async () => {
					const checkbox = rows.nth(0).getByRole("checkbox");
					pressed.push((await checkbox.boundingBox()) as Box);
					await checkbox.click();
					await expect(checkbox).toHaveAttribute("aria-checked", "true");
				},
			},
			{
				label: "two rows",
				selected: true,
				act: async () => {
					const checkbox = rows.nth(1).getByRole("checkbox");
					pressed.push((await checkbox.boundingBox()) as Box);
					await checkbox.click();
					await expect(checkbox).toHaveAttribute("aria-checked", "true");
				},
			},
			{
				label: "all rows",
				selected: true,
				act: async () => {
					const all = page.locator('[data-panel="accountTable"] thead').getByRole("checkbox");
					pressed.push((await all.boundingBox()) as Box);
					await all.click();
					await expect(all).toHaveAttribute("aria-checked", "true");
				},
			},
			{
				label: "none",
				selected: false,
				act: async () => {
					const all = page.locator('[data-panel="accountTable"] thead').getByRole("checkbox");
					pressed.push((await all.boundingBox()) as Box);
					await all.click();
					await expect(all).toHaveAttribute("aria-checked", "false");
				},
			},
		];

		for (const step of steps) {
			await page.evaluate(() => {
				const samples: unknown[] = [];
				(window as unknown as { __toolbarSamples: unknown[] }).__toolbarSamples = samples;
				const read = () => {
					const toolbar = document.querySelector('[data-testid="orders-toolbar-actions"]');
					if (!toolbar) return;
					const comboboxes = [...toolbar.querySelectorAll('[role="combobox"]')];
					const buttons = [...toolbar.children].filter((child) => child.tagName === "BUTTON");
					const header = document.querySelector('[data-testid="positions-toolbar-header"]') as HTMLElement;
					const actions = document.querySelector('[data-testid="positions-header-actions"]') as HTMLElement;
					const style = getComputedStyle(header);
					const content =
						header.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
					const overflow = Math.max(0, actions.getBoundingClientRect().width - content);
					samples.push([
						...[comboboxes[0], comboboxes[1], buttons[buttons.length - 1]].map((element) => {
							const { x, y, width, height } = (element as Element).getBoundingClientRect();
							return { x, y, width, height };
						}),
						{ x: overflow, y: 0, width: 0, height: 0 },
					]);
					if (samples.length < 240) requestAnimationFrame(read);
				};
				requestAnimationFrame(read);
			});
			await step.act();
			await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
			const samples = (await page.evaluate(
				() => (window as unknown as { __toolbarSamples: Box[][] }).__toolbarSamples,
			)) as Box[][];
			expect(samples.length, `${step.label}: frames sampled`).toBeGreaterThan(3);
			// Where the header actions no longer fit (only at the narrowest account table), the whole group overflows its
			// inline end by that amount; the expected place moves by exactly the overflow and nothing else.
			const shifted = (box: Box, overflow: number) => ({ ...box, x: box.x + (rtl ? -overflow : overflow) });
			const moved = samples.filter(
				([type, direction, cancelAll, overflow]) =>
					!sameBox(type as Box, shifted(rest.type, (overflow as Box).x)) ||
					!sameBox(direction as Box, shifted(rest.direction, (overflow as Box).x)) ||
					!sameBox(cancelAll as Box, shifted(rest.cancelAll, (overflow as Box).x)),
			);
			expect.soft(moved.slice(0, 2), `${step.label}: Type, Direction and Cancel all in every frame`).toEqual([]);

			const reading = await readToolbar(page, rest);
			const taken = await headerTakeovers(page, restHeader);
			takeovers.push(`${step.label}: ${taken.join("; ") || "none"}`);
			// Type, Direction and Cancel all never lose a point to another control (where the group fits the header).
			if (reading.overflow === 0) {
				expect
					.soft(
						taken.filter((entry) => /^combobox|Cancel all orders|إلغاء جميع|Отменить все|Cancelar todas|Annuler tous|Hủy tất cả/u.test(entry)),
						`${step.label}: filters and Cancel all keep their points`,
					)
					.toEqual([]);
			}
			if (ON_MAC) {
				expect
					.soft(taken, `${step.label}: header points taken by another control (A1, waiting for the operator)`)
					.toEqual(HEADER_TAKEOVERS_PENDING[`${width.name}|${locale}|${step.label}`] ?? []);
			}
			overflows.push(`${step.label} ${reading.overflow.toFixed(1)}px (Type's place: ${reading.underType})`);
			if (ON_MAC || !width.narrowest) {
				expect
					.soft(reading.overflow > 0 ? `${locale} overflows` : "fits", `${step.label}: header actions fit`)
					.toBe(width.narrowest && NARROWEST_OVERFLOW_LOCALES.has(locale) && step.selected ? `${locale} overflows` : "fits");
			}
			expect.soft(sameBox(reading.type, shifted(rest.type, reading.overflow)), `${step.label}: Type`).toBe(true);
			expect.soft(sameBox(reading.direction, shifted(rest.direction, reading.overflow)), `${step.label}: Direction`).toBe(true);
			expect.soft(sameBox(reading.cancelAll, shifted(rest.cancelAll, reading.overflow)), `${step.label}: Cancel all`).toBe(true);
			if (reading.overflow === 0) {
				expect.soft(reading.underType, `${step.label}: control at Type's place`).toBe("same");
				expect.soft(reading.underDirection, `${step.label}: control at Direction's place`).toBe("same");
			}
			if (!step.selected) {
				expect.soft(reading.selected, `${step.label}: no selection count`).toBeNull();
				expect.soft(reading.cancelSelected, `${step.label}: no Cancel selected`).toBeNull();
				continue;
			}
			const selected = reading.selected as Box;
			const cancelSelected = reading.cancelSelected as Box;
			expect(selected, `${step.label}: selection count`).not.toBeNull();
			expect(cancelSelected, `${step.label}: Cancel selected`).not.toBeNull();
			const fits = reading.overflow === 0;
			for (const added of [selected, cancelSelected]) {
				if (fits) {
					expect.soft(intersects(added, rest.type), `${step.label}: appears over Type's place`).toBe(false);
					expect.soft(intersects(added, rest.direction), `${step.label}: appears over Direction's place`).toBe(false);
					expect.soft(intersects(added, rest.cancelAll), `${step.label}: appears over Cancel all's place`).toBe(false);
				}
				expect.soft(intersects(added, reading.tabs), `${step.label}: crosses the tab strip`).toBe(false);
				if (reading.count) expect.soft(intersects(added, reading.count), `${step.label}: crosses the order count`).toBe(false);
				for (const box of pressed) expect.soft(intersects(added, box), `${step.label}: lands on the pressed checkbox`).toBe(false);
			}
			// Logical order: the added pieces sit on the group's inline-start side, before Type.
			const before = (a: Box, b: Box) => (rtl ? a.x >= b.x + b.width - 0.5 : a.x + a.width <= b.x + 0.5);
			expect.soft(before(cancelSelected, reading.type), `${step.label}: Cancel selected before Type`).toBe(true);
			expect.soft(before(selected, cancelSelected), `${step.label}: count before Cancel selected`).toBe(true);
			for (const selector of [
				'[data-testid="orders-toolbar-actions"] > span:not(:has([role="combobox"]))',
				'[data-testid="orders-toolbar-actions"] > button',
			]) {
				const count = await page.locator(selector).count();
				for (let index = 0; index < count; index += 1) {
					const undrawn = await undrawnCharacters(page, selector, index);
					if (fits) expect.soft(undrawn, `${step.label}: ${selector} #${index}`).toEqual([]);
					else if (undrawn.length > 0) overflows.push(`${step.label} ${selector} #${index} cut: ${undrawn.length} characters`);
				}
			}
		}

		test.info().annotations.push({ type: "header overflow", description: overflows.join("; ") });
		test.info().annotations.push({ type: "header takeovers", description: takeovers.join(" || ") });

		// Keyboard order after selecting a row: the filters come first, the destructive actions after them.
		await rows.nth(0).getByRole("checkbox").click();
		const toolbar = page.getByTestId("orders-toolbar-actions");
		await toolbar.getByRole("combobox").first().focus();
		const order: string[] = [];
		for (let index = 0; index < 4; index += 1) {
			order.push(
				await page.evaluate(() => {
					const active = document.activeElement;
					const toolbarElement = document.querySelector('[data-testid="orders-toolbar-actions"]');
					if (!active || !toolbarElement?.contains(active)) return "outside";
					if (active.getAttribute("role") === "combobox") {
						return [...toolbarElement.querySelectorAll('[role="combobox"]')].indexOf(active) === 0 ? "type" : "direction";
					}
					const buttons = [...toolbarElement.children].filter((child) => child.tagName === "BUTTON");
					return buttons.indexOf(active) === 0 ? "cancel-selected" : "cancel-all";
				}),
			);
			await page.keyboard.press("Tab");
		}
		expect.soft(order, "Tab order").toEqual(["type", "direction", "cancel-selected", "cancel-all"]);
		// Reading order is the DOM order, which differs from the visual order on purpose (style-ui-guide, Account controls
		// stay put): count, filters, selection count, Cancel selected, Cancel all.
		const domOrder = await page.evaluate(() =>
			[...(document.querySelector('[data-testid="orders-toolbar-actions"]')?.children ?? [])].map((child) => {
				if (child.querySelector('[role="combobox"]')) return "filter";
				if (child.tagName === "BUTTON") return "button";
				return "text";
			}),
		);
		expect.soft(domOrder, "reading order").toEqual(["text", "filter", "filter", "text", "button", "button"]);
		const visualOrder = await page.evaluate((isRtl) => {
			const children = [...(document.querySelector('[data-testid="orders-toolbar-actions"]')?.children ?? [])];
			const labelled = children.map((child, index) => ({ index, x: child.getBoundingClientRect().x }));
			labelled.sort((a, b) => (isRtl ? b.x - a.x : a.x - b.x));
			return labelled.map((entry) => entry.index);
		}, rtl);
		expect.soft(visualOrder, "visual order (DOM indices from the inline start)").toEqual([0, 3, 4, 1, 2, 5]);
	});
}

// ---------------------------------------------------------------------------------------------------------------
// Open-orders Direction column

const DIRECTION_COLUMN = 3;
const TRIGGER_COLUMN = 9;
const SIZE_COLUMN = 4;
const ORIGINAL_SIZE_COLUMN = 5;

/** The open-orders table keeps its 1280px minimum: the Direction column's 12px come out of Actions. */
const TABLE_MIN_WIDTH = 1280;
/** Trigger Condition at the table's minimum width: 1280 − 40 padding − 11 × 12 gaps − the eleven fixed tracks (910). */
const TRIGGER_WIDTH_AT_MIN = 198;
const ACTIONS_COLUMN = 11;
const TP_SL_UNDER_CANCEL = "row 8 column 11 «0» of «$400.00 / $300.00» under column 12";
/**
 * Present on origin/main as well (same column widths, macOS Chrome): in these languages the row's Cancel button is wider
 * than the English one, and the last characters of the TP/SL value `$400.00 / $300.00`, which already spills out of its
 * 76px column (`account-tables.pw.ts`, «TP/SL» cell spill), lie under it. Listed so a new overlap fails.
 */
const BASELINE_CELL_HITS: Partial<Record<Locale, string[]>> = {
	ja: ["row 8 column 11 «.» of «$400.00 / $300.00» under column 12", TP_SL_UNDER_CANCEL, TP_SL_UNDER_CANCEL],
	id: [TP_SL_UNDER_CANCEL, TP_SL_UNDER_CANCEL],
	es: [TP_SL_UNDER_CANCEL, TP_SL_UNDER_CANCEL],
	pt: [TP_SL_UNDER_CANCEL, TP_SL_UNDER_CANCEL],
	fr: [TP_SL_UNDER_CANCEL],
	ru: ["row 8 column 11 «.» of «$400.00 / $300.00» under column 12", TP_SL_UNDER_CANCEL, TP_SL_UNDER_CANCEL],
};
/**
 * Readings only Linux gives (the same split as account-tables.pw.ts, LINUX_*), pending like the list above: the overlap
 * is on origin/main too and waits for the operator's decision on the open-orders column widths (A2). CI's headless
 * Chromium on Linux lays text out on whole-pixel glyph advances, so `$400.00 / $300.00` is about 3px wider than on
 * macOS and one more character lies under the Cancel button in English and Japanese. Read on PR #88's first CI run
 * (2026-12-12) and in mcr.microsoft.com/playwright:v1.59.1-noble (arm64) at all four widths. Linux uses these lists in
 * place of the macOS ones for these two languages; every other language reads the same as on macOS.
 */
const LINUX_BASELINE_CELL_HITS: Partial<Record<Locale, string[]>> = {
	en: [TP_SL_UNDER_CANCEL],
	ja: [
		TP_SL_UNDER_CANCEL,
		"row 8 column 11 «.» of «$400.00 / $300.00» under column 12",
		TP_SL_UNDER_CANCEL,
		TP_SL_UNDER_CANCEL,
	],
};

function baselineCellHits(locale: Locale) {
	return (ON_LINUX && LINUX_BASELINE_CELL_HITS[locale]) || BASELINE_CELL_HITS[locale] || [];
}

/** Open-orders scroll viewport ranges [horizontal, vertical] with the eight fixture orders (35cb02cbd and after). */
const SCROLL_RANGES: Record<string, [number, number]> = {
	"1440": [115, 141],
	"1100": [499, 141],
	"1001": [570, 141],
	"1001-narrowest": [784, 141],
};

/** Every open-orders row is `h-[60px]`, before and after this change. */
const ORDER_ROW_HEIGHT = 60;

/**
 * Nine-digit sizes (`?bigSizes=1`, rows 4 and 5) are cut in Size and Original Size before and after this change: those
 * tracks are not touched here and their truncation (with a tooltip) is a recorded follow-up. Listed so the check
 * still fails if any other cell starts cutting, or if these cut other characters than they did before the change.
 */
const BIG_SIZE_CUTS: Record<string, string[]> = {
	"4:5": ["«.» of «123,456,789.123»", "«1» of «123,456,789.123»", "«2» of «123,456,789.123»", "«3» of «123,456,789.123»"],
	"5:5": ["«.» of «123,456,789.123»", "«1» of «123,456,789.123»", "«2» of «123,456,789.123»", "«3» of «123,456,789.123»"],
	"4:6": ["«9» of «987,654,321.988»", "«8» of «987,654,321.988»", "«8» of «987,654,321.988»"],
	"5:6": ["«9» of «987,654,321.988»", "«8» of «987,654,321.988»", "«8» of «987,654,321.988»"],
};
/** The same cells in Arabic, where the cut falls on other characters of the same strings. */
const BIG_SIZE_CUTS_RTL: Record<string, string[]> = {
	"4:5": ["«1» of «123,456,789.123»", "«2» of «123,456,789.123»", "«3» of «123,456,789.123»", "«,» of «123,456,789.123»"],
	"5:5": ["«1» of «123,456,789.123»", "«2» of «123,456,789.123»", "«3» of «123,456,789.123»", "«,» of «123,456,789.123»"],
	"4:6": ["«9» of «987,654,321.988»", "«8» of «987,654,321.988»", "«7» of «987,654,321.988»"],
	"5:6": ["«9» of «987,654,321.988»", "«8» of «987,654,321.988»", "«7» of «987,654,321.988»"],
};

for (const width of DESKTOP_WIDTHS) {
	test(`open-orders Direction column draws every label whole in every language (${width.name})`, async ({ page }) => {
		const wrapped: string[] = [];
		for (const locale of LOCALES) {
			await openPage(page, `surface=desktop&locale=${locale}&bigSizes=1`, { width: width.width, height: 900 }, width.narrowest);
			const tab = page.locator('[data-positions-tab="orders"]');
			await tab.click();
			const rows = page.locator('[data-panel="accountTable"] tbody tr');
			await expect(rows).toHaveCount(8);
			await expect(page.locator('[data-panel="accountTable"]').getByText("123,456,789.123").first()).toBeVisible();
			await settle(page);
			const geometry = await page.evaluate(
				([direction, trigger]) => {
					const table = document.querySelector('[data-panel="accountTable"] table') as HTMLElement;
					const viewport = table.closest("[data-slot='scroll-area-viewport'], [style*='overflow']") as HTMLElement | null;
					const header = [...(table.querySelector("thead tr")?.children ?? [])] as HTMLElement[];
					const body = [...(table.querySelector("tbody tr")?.children ?? [])] as HTMLElement[];
					const edge = (element: HTMLElement | undefined) => element?.getBoundingClientRect();
					return {
						tableWidth: table.getBoundingClientRect().width,
						scrollRange: viewport ? viewport.scrollWidth - viewport.clientWidth : null,
						verticalRange: viewport ? viewport.scrollHeight - viewport.clientHeight : null,
						headerDirection: edge(header[direction as number]),
						bodyDirection: edge(body[direction as number]),
						headerTrigger: edge(header[trigger as number]),
						bodyTrigger: edge(body[trigger as number]),
					};
				},
				[DIRECTION_COLUMN, TRIGGER_COLUMN] as const,
			);
			const panelWidth = await page.locator('[data-panel="accountTable"]').evaluate((panel) => panel.clientWidth);
			// Same table, same scroll ranges as origin/main (handwritten readings of 35cb02cbd, macOS Chrome).
			if (ON_MAC) {
				expect.soft(geometry.scrollRange, `${locale}: horizontal scroll range`).toBe(SCROLL_RANGES[width.name]?.[0]);
				expect.soft(geometry.verticalRange, `${locale}: vertical scroll range`).toBe(SCROLL_RANGES[width.name]?.[1]);
			}
			expect.soft(geometry.tableWidth, `${locale}: table width`).toBeCloseTo(Math.max(TABLE_MIN_WIDTH, panelWidth), 0);
			expect.soft(geometry.headerDirection?.left, `${locale}: Direction header and cells share their start`).toBeCloseTo(
				geometry.bodyDirection?.left ?? Number.NaN,
				0,
			);
			expect.soft(geometry.headerDirection?.width, `${locale}: Direction header width`).toBeCloseTo(60, 0);
			expect.soft(geometry.bodyDirection?.width, `${locale}: Direction column width`).toBeCloseTo(60, 0);
			if (panelWidth <= TABLE_MIN_WIDTH) {
				expect.soft(geometry.bodyTrigger?.width, `${locale}: Trigger Condition width`).toBeCloseTo(TRIGGER_WIDTH_AT_MIN, 0);
			}
			expect.soft(geometry.headerTrigger?.left, `${locale}: Trigger header and cells share their start`).toBeCloseTo(
				geometry.bodyTrigger?.left ?? Number.NaN,
				0,
			);
			const rowCount = await rows.count();
			for (let row = 0; row < rowCount; row += 1) {
				for (const column of [DIRECTION_COLUMN, TRIGGER_COLUMN, SIZE_COLUMN, ORIGINAL_SIZE_COLUMN, ACTIONS_COLUMN]) {
					const cell = `[data-panel="accountTable"] tbody tr:nth-child(${row + 1}) > :nth-child(${column + 1})`;
					await page.locator(cell).scrollIntoViewIfNeeded();
					const undrawn = (await undrawnCharacters(page, cell)).map((entry) => entry.replace(/ outside .*$/u, ""));
					expect
						.soft(undrawn, `${locale}: row ${row + 1} column ${column + 1}`)
						.toEqual((locale === "ar" ? BIG_SIZE_CUTS_RTL : BIG_SIZE_CUTS)[`${row + 1}:${column + 1}`] ?? []);
				}
			}
			// A wrapped Direction label stays inside the fixed 60px row: rows, header and body keep their height.
			const heights = await page.evaluate(() => {
				const table = document.querySelector('[data-panel="accountTable"] table') as HTMLElement;
				const directionLines = [...table.querySelectorAll("tbody tr")].map((row) => {
					const cell = row.children[3] as HTMLElement;
					const range = document.createRange();
					range.selectNodeContents(cell);
					return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
				});
				return {
					rows: [...table.querySelectorAll("tbody tr")].map((row) => row.getBoundingClientRect().height),
					tbody: (table.querySelector("tbody") as HTMLElement).getBoundingClientRect().height,
					maxDirectionLines: Math.max(...directionLines),
				};
			});
			expect.soft(new Set(heights.rows), `${locale}: row heights`).toEqual(new Set([ORDER_ROW_HEIGHT]));
			expect.soft(heights.tbody, `${locale}: body height`).toBeCloseTo(ORDER_ROW_HEIGHT * rowCount, 0);
			expect.soft(heights.maxDirectionLines, `${locale}: Direction lines`).toBeLessThanOrEqual(2);
			wrapped.push(`${locale} ${heights.maxDirectionLines}`);
			for (const edge of ["start", "end"] as const) {
				await page.evaluate((side) => {
					const viewport = document.querySelector(
						'[data-panel="accountTable"] [data-slot="scroll-area-viewport"]',
					) as HTMLElement;
					viewport.scrollLeft = side === "start" ? 0 : (document.documentElement.dir === "rtl" ? -1 : 1) * viewport.scrollWidth;
				}, edge);
				await settle(page);
				expect
					.soft(await cellHitProblems(page), `${locale} at the inline ${edge}: characters hit by another cell`)
					.toEqual(edge === "end" ? baselineCellHits(locale) : []);
			}
			expect.soft(await cancelButtonProblems(page), `${locale}: row Cancel buttons`).toEqual([]);
			if (locale === "en" || locale === "ar") {
				const sizeSpans = await page.evaluate(() =>
					[5, 6].map((column) => {
						const row = [...document.querySelectorAll('[data-panel="accountTable"] tbody tr')].find((candidate) =>
							candidate.textContent?.includes("123,456,789.123"),
						) as HTMLElement;
						const cell = row.children[column - 1] as HTMLElement;
						const span = [...cell.querySelectorAll("span")].find((candidate) =>
							getComputedStyle(candidate).textOverflow.includes("ellipsis"),
						);
						if (!span) return `col ${column} cell ${cell.clientWidth} no truncating span`;
						return `col ${column} cell ${cell.clientWidth} span ${span.clientWidth}/${span.scrollWidth} «${span.textContent}»`;
					}),
				);
				test.info().annotations.push({ type: `${locale} nine-digit sizes`, description: sizeSpans.join("; ") });
			}
		}
		test.info().annotations.push({ type: "Direction lines per language", description: wrapped.join(", ") });
	});
}

/**
 * Drawn characters of every open-orders body cell whose centre, where it lies inside the scroll viewport, is topped by
 * content of another cell (a neighbouring cell's text or button). Characters cut off by their own cell's truncation are
 * skipped, and so is a centre that lands on the 12px gap or on another cell's empty background.
 */
async function cellHitProblems(page: Page) {
	return page.evaluate(() => {
		const viewport = document.querySelector(
			'[data-panel="accountTable"] [data-slot="scroll-area-viewport"]',
		) as HTMLElement;
		const clip = viewport.getBoundingClientRect();
		const header = document.querySelector('[data-panel="accountTable"] thead') as HTMLElement;
		const top = header.getBoundingClientRect().bottom;
		const problems: string[] = [];
		document.querySelectorAll('[data-panel="accountTable"] tbody tr').forEach((row, rowIndex) => {
			[...row.children].forEach((cell, columnIndex) => {
				const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
				for (let node = walker.nextNode(); node; node = walker.nextNode()) {
					const text = node.textContent ?? "";
					for (let offset = 0; offset < text.length; offset += 1) {
						if (/\s/u.test(text[offset] ?? "")) continue;
						const range = document.createRange();
						range.setStart(node, offset);
						range.setEnd(node, offset + 1);
						const box = range.getBoundingClientRect();
						if (box.width === 0) continue;
						const x = box.left + box.width / 2;
						const y = box.top + box.height / 2;
						if (x < clip.left || x > clip.right || y < top || y > clip.bottom) continue;
						// Only characters that are drawn: a character cut off by a truncating ancestor of its own cell is not.
						let clipped = false;
						for (let ancestor = node.parentElement; ancestor && ancestor !== cell.parentElement; ancestor = ancestor.parentElement) {
							const style = getComputedStyle(ancestor);
							if (style.overflowX === "visible") continue;
							const r = ancestor.getBoundingClientRect();
							if (x < r.left || x > r.right) clipped = true;
						}
						if (clipped) continue;
						const hit = document.elementFromPoint(x, y);
						const hitCell = hit?.closest("td, th");
						// Another cell's content (its text or control) on top of the character; the other cell's empty
						// background is not counted, so a value spilling into the next column's blank start passes.
						if (hitCell && hitCell !== cell && hit !== hitCell) {
							problems.push(`row ${rowIndex + 1} column ${columnIndex + 1} «${text[offset]}» of «${text}» under column ${[...(hitCell.parentElement?.children ?? [])].indexOf(hitCell) + 1}`);
						}
					}
				}
			});
		});
		return problems;
	});
}

/** Each row's Cancel button keeps its label on one line inside the button, and the button inside its column. */
async function cancelButtonProblems(page: Page) {
	return page.evaluate(() => {
		const problems: string[] = [];
		document.querySelectorAll('[data-panel="accountTable"] tbody tr').forEach((row, rowIndex) => {
			const cell = row.children[row.children.length - 1] as HTMLElement;
			const button = cell.querySelector("button") as HTMLElement | null;
			if (!button) return problems.push(`row ${rowIndex + 1}: no button`);
			const range = document.createRange();
			range.selectNodeContents(button);
			const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
			const text = range.getBoundingClientRect();
			const own = button.getBoundingClientRect();
			const column = cell.getBoundingClientRect();
			if (lines.size !== 1) problems.push(`row ${rowIndex + 1}: ${lines.size} lines`);
			if (text.left < own.left - 0.5 || text.right > own.right + 0.5 || text.top < own.top - 0.5 || text.bottom > own.bottom + 0.5) {
				problems.push(`row ${rowIndex + 1}: label outside its button`);
			}
			if (own.left < column.left - 0.5 || own.right > column.right + 0.5) problems.push(`row ${rowIndex + 1}: button outside its column`);
			return undefined;
		});
		return problems;
	});
}

// ---------------------------------------------------------------------------------------------------------------
// Transfers Export CSV

const PHONES = [
	{ width: 390, height: 844 },
	{ width: 375, height: 667 },
	{ width: 320, height: 568 },
];

const LEDGER_TRANSITIONS = [
	["loading", "rows"],
	["loading", "empty"],
	["error", "rows"],
	["refreshing", "rows"],
	["rows", "loading"],
] as const;

async function sampleWhile(page: Page, selector: string, act: () => Promise<void>) {
	await page.evaluate((target) => {
		const samples: (Box | null)[] = [];
		(window as unknown as { __exportSamples: (Box | null)[] }).__exportSamples = samples;
		const read = () => {
			const element = document.querySelector(target);
			if (element) {
				const { x, y, width, height } = element.getBoundingClientRect();
				samples.push({ x, y, width, height });
			} else samples.push(null);
			if (samples.length < 240) requestAnimationFrame(read);
		};
		requestAnimationFrame(read);
	}, selector);
	await act();
	await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
	return (await page.evaluate(() => (window as unknown as { __exportSamples: (Box | null)[] }).__exportSamples)) as (
		| Box
		| null
	)[];
}

/**
 * A running export disables its button (as on origin/main, `disabled={isExporting}`): the fixture's export never
 * finishes, so after one press the button stays disabled and a second press starts nothing.
 */
async function expectExportLocksWhileRunning(page: Page, button: ReturnType<Page["locator"]>) {
	await expect(button).toBeEnabled();
	await button.click();
	await expect(button).toBeDisabled();
	await button.dispatchEvent("click");
	expect(await page.evaluate(() => window.__accountControl?.actions()), "one export started").toEqual(["ledger-export"]);
}

async function ninePointHits(page: Page, selector: string) {
	return page.evaluate((target) => {
		const element = document.querySelector(target) as HTMLElement;
		const box = element.getBoundingClientRect();
		const misses: string[] = [];
		for (const fx of [0.15, 0.5, 0.85]) {
			for (const fy of [0.15, 0.5, 0.85]) {
				const x = box.left + box.width * fx;
				const y = box.top + box.height * fy;
				const hit = document.elementFromPoint(x, y);
				if (!hit || !(hit === element || element.contains(hit))) misses.push(`${fx},${fy}`);
			}
		}
		const inside =
			box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
		return { misses, inside };
	}, selector);
}

const PHONE_EXPORT = '[data-panel="mobileAccount"] [role="tabpanel"]:not([hidden]) button[aria-label="Export CSV"]';

/** Export CSV on the phone Portfolio with a ledger loading, read on macOS Chrome after this change. */
const PHONE_EXPORT_AT_REST: Record<number, Box> = {
	390: { x: 326, y: 0, width: 44, height: 44 },
	375: { x: 311, y: 0, width: 44, height: 44 },
	320: { x: 256, y: 0, width: 44, height: 44 },
};

for (const viewport of PHONES) {
	for (const theme of ["dark", "light"] as const) {
		test(`phone Transfers keeps Export CSV in place while the ledger changes (${viewport.width}×${viewport.height}, ${theme})`, async ({
			page,
		}) => {
			await openPage(page, "surface=portfolio&locale=en", viewport);
			await applyTheme(page, theme);
			const tab = page.locator('[data-mobile-account-tab="transfers"]');
			await tab.click();
			await expect(tab).toHaveAttribute("aria-selected", "true");
			await settle(page);
			for (const [from, to] of LEDGER_TRANSITIONS) {
				await page.evaluate((state) => window.__accountControl?.set({ ledger: state }), from);
				const button = page.locator(PHONE_EXPORT);
				await expect(button).toHaveCount(1);
				await settle(page);
				const before = (await button.boundingBox()) as Box;
				const tabBox = (await page.locator('[data-panel="mobileAccount"] [role="tabpanel"]:not([hidden])').boundingBox()) as Box;
				if (ON_MAC && from === "loading") {
					const expected = PHONE_EXPORT_AT_REST[viewport.width] as Box;
					expect.soft(before.x, `${from}: Export CSV x`).toBeCloseTo(expected.x, 0);
					expect.soft(before.y - tabBox.y, `${from}: Export CSV top in its tab panel`).toBeCloseTo(expected.y, 0);
					expect.soft(before.width, `${from}: Export CSV width`).toBeCloseTo(expected.width, 0);
				}
				const samples = await sampleWhile(page, PHONE_EXPORT, async () => {
					await page.evaluate((state) => window.__accountControl?.set({ ledger: state }), to);
					if (to === "rows") await expect(page.getByText("Completed").first()).toBeVisible();
					if (to === "empty") await expect(page.getByText("No deposits or withdrawals found.")).toBeVisible();
				});
				expect(samples.length, `${from} → ${to}: frames sampled`).toBeGreaterThan(3);
				const moved = samples.filter((sample) => !sample || !sameBox(sample, before));
				expect.soft(moved.slice(0, 2), `${from} → ${to}: Export CSV in every frame`).toEqual([]);
				const hits = await ninePointHits(page, PHONE_EXPORT);
				expect.soft(hits, `${from} → ${to}: Export CSV hit and inside the viewport`).toEqual({ misses: [], inside: true });
				const after = (await button.boundingBox()) as Box;
				for (const other of await page
					.locator('[data-panel="mobileAccount"] [role="tabpanel"]:not([hidden]) :is(button, a)')
					.all()) {
					if ((await other.getAttribute("aria-label")) === "Export CSV") continue;
					const box = await other.boundingBox();
					if (box) expect.soft(intersects(box, before), `${from} → ${to}: another control at Export's place`).toBe(false);
				}
				expect.soft(sameBox(after, before), `${from} → ${to}: Export CSV after`).toBe(true);
			}
			const actions = await page.evaluate(() => window.__accountControl?.actions());
			expect(actions, "no export or retry ran").toEqual([]);
			await expectExportLocksWhileRunning(page, page.locator(PHONE_EXPORT));
			await page.evaluate(() => window.__accountControl?.set({ connected: false }));
			await expect(page.locator(PHONE_EXPORT)).toHaveCount(0);
		});
	}
}

for (const width of DESKTOP_WIDTHS.slice(0, 3)) {
	test(`desktop Transfers keeps Export CSV in place while the ledger changes (${width.name})`, async ({ page }) => {
		await openPage(page, "surface=desktop&locale=en&transfers=1", { width: width.width, height: 900 });
		const tab = page.locator('[data-positions-tab="transfers"]');
		await tab.click();
		await expect(tab).toHaveAttribute("aria-selected", "true");
		const button = page.locator('[data-panel="accountTable"] [role="tabpanel"]:not([hidden])').getByRole("button", {
			name: "Export CSV",
		});
		await expect(button).toHaveCount(1);
		await settle(page);
		for (const [from, to] of LEDGER_TRANSITIONS) {
			await page.evaluate((state) => window.__accountControl?.set({ ledger: state }), from);
			await settle(page);
			const before = (await button.boundingBox()) as Box;
			await page.evaluate((state) => window.__accountControl?.set({ ledger: state }), to);
			await settle(page);
			const after = (await button.boundingBox()) as Box;
			expect.soft(sameBox(after, before), `${from} → ${to}: desktop Export CSV`).toBe(true);
		}
		await expectExportLocksWhileRunning(page, button);
	});
}

// ---------------------------------------------------------------------------------------------------------------
// Modification lock: while an inline price change is being sent (the fixture's exchange never answers), the filters
// are disabled exactly as before, and neither they nor Cancel all move when a row is then selected.

test("open-orders toolbar keeps its place and its disabled filters while a modification is in flight (1440, en)", async ({
	page,
}) => {
	await openPage(page, "surface=desktop&locale=en", { width: 1440, height: 900 });
	await page.locator('[data-positions-tab="orders"]').click();
	const rows = page.locator('[data-panel="accountTable"] tbody tr');
	await expect(rows).toHaveCount(8);
	await settle(page);
	const toolbar = page.getByTestId("orders-toolbar-actions");
	const filters = toolbar.getByRole("combobox");
	await expect(filters).toHaveCount(2);
	for (const filter of await filters.all()) await expect(filter).not.toHaveAttribute("data-disabled", /.*/);
	const rest = await readToolbar(page);

	await page.getByRole("button", { name: "Edit BTC order price" }).first().click();
	const input = page.getByRole("textbox", { name: "Edit BTC order price" });
	await input.fill("95001");
	await page.getByRole("button", { name: "Confirm order price change" }).click();
	for (const filter of await filters.all()) await expect(filter).toHaveAttribute("data-disabled", /.*/);
	await settle(page);
	const locked = await readToolbar(page, rest);
	expect.soft(sameBox(locked.type, rest.type), "locked: Type").toBe(true);
	expect.soft(sameBox(locked.direction, rest.direction), "locked: Direction").toBe(true);
	expect.soft(sameBox(locked.cancelAll, rest.cancelAll), "locked: Cancel all").toBe(true);
	expect.soft(await toolbar.getByRole("button", { name: "Cancel all orders" }).isDisabled(), "locked: Cancel all disabled").toBe(true);

	const checkbox = rows.nth(1).getByRole("checkbox");
	const selectable = await checkbox.isEnabled();
	expect(selectable, "row checkbox enabled while a modification is in flight (as on origin/main)").toBe(true);
	test.info().annotations.push({ type: "row checkbox while locked", description: selectable ? "enabled" : "disabled" });
	if (selectable) {
		await checkbox.click();
		await expect(checkbox).toHaveAttribute("aria-checked", "true");
		await settle(page);
		const selected = await readToolbar(page, rest);
		expect.soft(sameBox(selected.type, rest.type), "locked and selected: Type").toBe(true);
		expect.soft(sameBox(selected.direction, rest.direction), "locked and selected: Direction").toBe(true);
		expect.soft(sameBox(selected.cancelAll, rest.cancelAll), "locked and selected: Cancel all").toBe(true);
		expect.soft(selected.underType, "locked and selected: control at Type's place").toBe("same");
		expect
			.soft(await toolbar.getByRole("button", { name: "Cancel selected orders" }).isDisabled(), "Cancel selected disabled")
			.toBe(true);
		for (const filter of await filters.all()) await expect(filter).toHaveAttribute("data-disabled", /.*/);
	}
	// The one call is the confirmed price change reaching the fixture's exchange, which never answers.
	expect(await page.evaluate(() => window.__accountControl?.actions())).toEqual(["exchange"]);
});

registerSelectionInvariant([DESKTOP_WIDTHS[1], DESKTOP_WIDTHS[3]] as DesktopWidth[]);
