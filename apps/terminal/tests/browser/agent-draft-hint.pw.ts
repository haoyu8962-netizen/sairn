import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * The AI draft hint row (docs/order-entry-surface-parity.md, AI 草稿提示行). Desktop: the row takes the
 * action-feedback slot above the order button at one 20px line; a message that does not fit is cut with an
 * ellipsis and a focusable button beside it shows the whole message in a tooltip, so no message pushes the order
 * button. Phones: the row sits below the order button and grows with its text, which is never cut. Each case renders
 * the real `TradePanel` or `MobileTradeView` with the feature flag on and the real bridge registered, shows one hint
 * state in one interface language, then removes only the draft context (the form stays as it was) and compares the
 * order button, the size slider, the size field and the first price field, and with TP/SL the take-profit and
 * stop-loss fields; every compared control must be found in both readings. Input path: Playwright protocol calls,
 * protocol keyboard and rendered readings in Chromium only.
 */

type Phase =
	| "filled"
	| "filled-check-failed"
	| "filled-aged"
	| "offered"
	| "offered-aged"
	| "account-mismatch"
	| "check-failed"
	| "submitted"
	| "ended"
	| "load-failed";

interface FixtureApi {
	activate(locale: string): Promise<{ locale: string; fontsReady: boolean }>;
	showAgentDraft(phase: Phase, tpSl: boolean): void;
	hideAgentDraft(): void;
}

interface Reading {
	cta: number;
	slider: number | null;
	size: number | null;
	price: number | null;
	takeProfit: number | null;
	stopLoss: number | null;
	scroll: { scrollHeight: number; clientHeight: number } | null;
	hint: { top: number; height: number; bottom: number } | null;
}

const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "vi", "id", "hi", "es", "pt", "fr", "tr", "ru", "ar"] as const;
const PHASES: readonly Phase[] = [
	"filled",
	"filled-check-failed",
	"filled-aged",
	"offered",
	"offered-aged",
	"account-mismatch",
	"check-failed",
	"submitted",
	"ended",
	"load-failed",
];
const WIDTHS_WITH_TP_SL = [
	{ width: 1440, height: 900 },
	{ width: 1100, height: 900 },
	{ width: 1001, height: 900 },
	{ width: 390, height: 844 },
	{ width: 320, height: 568 },
] as const;
/** English, Arabic and the languages whose hint messages are longest (French and Turkish by catalog length, Russian by the longest single message). */
const LOCALES_WITH_TP_SL = ["en", "ar", "fr", "tr", "ru"] as const;
/** The values the fixture fills; the TP/SL fields are found by them. */
const FILLED_TAKE_PROFIT = "110";
const FILLED_STOP_LOSS = "90";
const DESKTOP = [1440, 1100, 1001] as const;
const PHONE = [
	{ width: 390, height: 844 },
	{ width: 320, height: 568 },
] as const;

/** The hint row's `data-phase` for a fixture state: the aged and check-failed variants are `filled` / `offered` contexts. */
function hintPhaseOf(phase: Phase): string {
	if (phase.startsWith("filled")) return "filled";
	return phase === "offered-aged" ? "offered" : phase;
}

function scopeFor(page: Page, phone: boolean): Locator {
	return phone ? page.locator("[data-fixture-form]") : page.locator('[data-panel="tradingInterface"]');
}

function fixture(page: Page) {
	return {
		activate: (locale: string) =>
			page.evaluate(
				(value) => (window as Window & { __orderEntryFixture?: FixtureApi }).__orderEntryFixture?.activate(value),
				locale,
			),
		show: (phase: Phase, tpSl: boolean) =>
			page.evaluate(
				([value, withTpSl]) =>
					(window as Window & { __orderEntryFixture?: FixtureApi }).__orderEntryFixture?.showAgentDraft(
						value as Phase,
						withTpSl as boolean,
					),
				[phase, tpSl] as const,
			),
		hide: () =>
			page.evaluate(() => (window as Window & { __orderEntryFixture?: FixtureApi }).__orderEntryFixture?.hideAgentDraft()),
	};
}

async function read(page: Page, phone: boolean, tpSl = false): Promise<Reading> {
	const scope = scopeFor(page, phone);
	const cta = phone
		? scope.locator('[data-slot="mobile-order-cta"] button').first()
		: scope.locator('[data-slot="trade-panel-footer"] button.select-none').first();
	await expect(cta).toBeVisible();
	await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
	const top = async (locator: Locator) =>
		(await locator.count()) > 0 ? await locator.first().evaluate((node) => node.getBoundingClientRect().top) : null;
	const hint = scope.locator('[data-slot="agent-draft-hint"]');
	const topOfInputWithValue = (value: string) =>
		scope.evaluate((root, wanted) => {
			const input = [...root.querySelectorAll("input")].find((candidate) => candidate.value === wanted);
			return input ? input.getBoundingClientRect().top : null;
		}, value);
	return {
		cta: (await top(cta)) ?? Number.NaN,
		slider: await top(scope.locator('input[type="range"]')),
		size: await top(scope.locator('input[inputmode="decimal"]').nth(0)),
		price: await top(scope.locator('input[inputmode="decimal"]').nth(1)),
		takeProfit: tpSl ? await topOfInputWithValue(FILLED_TAKE_PROFIT) : null,
		stopLoss: tpSl ? await topOfInputWithValue(FILLED_STOP_LOSS) : null,
		scroll: phone
			? null
			: await scope
					.locator('[data-slot="trade-panel-body"]')
					.evaluate((node) => ({ scrollHeight: node.scrollHeight, clientHeight: node.clientHeight })),
		hint:
			(await hint.count()) > 0
				? await hint.evaluate((node) => {
						const box = node.getBoundingClientRect();
						return { top: box.top, height: box.height, bottom: box.bottom };
					})
				: null,
	};
}

/** Whether the whole message is drawn: every character's box lies inside the text box and every clipping ancestor. */
async function readText(page: Page, phone: boolean) {
	return scopeFor(page, phone)
		.locator('[data-slot="agent-draft-hint-text"]')
		.evaluate((node) => {
			const box = node.getBoundingClientRect();
			const truncated = node.scrollWidth > node.clientWidth + 0.5 || node.scrollHeight > node.clientHeight + 0.5;
			const clips: DOMRect[] = [];
			for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
				const style = getComputedStyle(parent);
				if (style.overflowX === "hidden" || style.overflowX === "clip") clips.push(parent.getBoundingClientRect());
			}
			let hidden = 0;
			const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
			for (let text = walker.nextNode(); text; text = walker.nextNode()) {
				const value = text.textContent ?? "";
				for (let index = 0; index < value.length; index += 1) {
					if (!value[index]?.trim()) continue;
					const range = document.createRange();
					range.setStart(text, index);
					range.setEnd(text, index + 1);
					const rect = range.getBoundingClientRect();
					if (rect.width === 0) continue;
					const inside = (outer: DOMRect) =>
						rect.left >= outer.left - 0.5 &&
						rect.right <= outer.right + 0.5 &&
						rect.top >= outer.top - 0.5 &&
						rect.bottom <= outer.bottom + 0.5;
					if (!inside(box) || clips.some((clip) => !inside(clip)) || rect.left < 0 || rect.right > innerWidth)
						hidden += 1;
				}
			}
			return { text: node.textContent ?? "", truncated, hidden, height: box.height };
		});
}

function compare(shown: Reading, hidden: Reading, label: string, tpSl = false) {
	expect(shown.hint, `${label}: hint`).not.toBeNull();
	const compared: Array<keyof Reading> = ["cta", "slider", "size", "price"];
	if (tpSl) compared.push("takeProfit", "stopLoss");
	for (const key of compared) {
		for (const [name, reading] of [
			["shown", shown],
			["hidden", hidden],
		] as const) {
			expect(Number.isFinite(reading[key]), `${label}: ${key} found while the hint is ${name}`).toBe(true);
		}
	}
	expect(shown.slider, `${label}: size slider`).toBe(hidden.slider);
	expect(shown.size, `${label}: size field`).toBe(hidden.size);
	expect(shown.price, `${label}: price field`).toBe(hidden.price);
	expect(shown.takeProfit, `${label}: take-profit field`).toBe(hidden.takeProfit);
	expect(shown.stopLoss, `${label}: stop-loss field`).toBe(hidden.stopLoss);
	expect(shown.cta, `${label}: order button`).toBe(hidden.cta);
	if (shown.scroll) expect(shown.scroll, `${label}: fields do not start scrolling`).toEqual(hidden.scroll);
}

for (const width of DESKTOP) {
	test(`desktop AI draft hint states in every language at ${width}px keep one line and the order button`, async ({
		page,
	}, testInfo) => {
		test.setTimeout(600_000);
		await page.setViewportSize({ width, height: 900 });
		await page.goto("/mobile-trade-all-orders.html?agents&quiet-audit");
		const scope = scopeFor(page, false);
		await expect(scope).toBeVisible();
		const api = fixture(page);
		const readings: Record<string, string[]> = {};
		for (const locale of LOCALES) {
			expect((await api.activate(locale))?.fontsReady, `${locale} fonts`).toBe(true);
			for (const phase of PHASES) {
				const label = `${width}px ${locale} ${phase}`;
				await api.show(phase, false);
				const hint = scope.locator('[data-slot="agent-draft-hint"]');
				await expect(hint, label).toHaveAttribute("data-phase", hintPhaseOf(phase));
				const shown = await read(page, false);
				const text = await readText(page, false);
				if (phase.endsWith("-aged")) expect(text.text, `${label}: names the draft's age`).toContain("12");
				const more = scope.locator('[data-slot="agent-draft-hint-more"]');
				if (text.truncated) {
					(readings[locale] ??= []).push(phase);
					await expect(more, `${label}: whole-message button`).toHaveCount(1);
					const full = page.locator('[data-slot="agent-draft-hint-full"]');
					await expect(async () => {
						await more.focus();
						await page.keyboard.press("Shift+Tab");
						await page.keyboard.press("Tab");
						await expect(more, `${label}: whole-message button takes keyboard focus`).toBeFocused();
						await expect(full, `${label}: tooltip text`).toHaveText(text.text, { timeout: 2000 });
					}).toPass({ timeout: 15_000 });
					const box = await full.evaluate((node) => {
						const rect = node.getBoundingClientRect();
						return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
					});
					expect(box.left >= 0 && box.right <= width && box.top >= 0, `${label}: tooltip inside the window`).toBe(true);
					await page.keyboard.press("Escape");
					await page.locator("body").focus();
					await expect(full).toHaveCount(0);
				} else {
					await expect(more, `${label}: no whole-message button when the text fits`).toHaveCount(0);
					expect(text.hidden, `${label}: hidden characters`).toBe(0);
				}
				await api.hide();
				await expect(hint).toHaveCount(0);
				const hidden = await read(page, false);
				compare(shown, hidden, label);
				expect(shown.hint?.height, `${label}: one 20px line`).toBe(20);
				expect(shown.hint && shown.cta - shown.hint.bottom, `${label}: one footer gap above the button`).toBeCloseTo(
					12,
					0,
				);
			}
		}
		const description = JSON.stringify({ width, truncated: readings });
		testInfo.annotations.push({ type: "reading", description });
		console.log(`READING ${description}`);
	});
}

for (const viewport of PHONE) {
	test(`phone AI draft hint states in every language at ${viewport.width}px show the whole message`, async ({
		page,
	}, testInfo) => {
		test.setTimeout(600_000);
		await page.setViewportSize(viewport);
		await page.goto("/mobile-trade-all-orders.html?agents");
		const scope = scopeFor(page, true);
		await expect(scope).toBeVisible();
		const api = fixture(page);
		const heights: Record<string, Record<string, number>> = {};
		for (const locale of LOCALES) {
			expect((await api.activate(locale))?.fontsReady, `${locale} fonts`).toBe(true);
			for (const phase of PHASES) {
				const label = `${viewport.width}px ${locale} ${phase}`;
				await api.show(phase, false);
				const hint = scope.locator('[data-slot="agent-draft-hint"]');
				await expect(hint, label).toBeVisible();
				const shown = await read(page, true);
				const text = await readText(page, true);
				if (phase.endsWith("-aged")) expect(text.text, `${label}: names the draft's age`).toContain("12");
				expect(text.truncated, `${label}: text cut`).toBe(false);
				expect(text.hidden, `${label}: hidden characters`).toBe(0);
				await expect(scope.locator('[data-slot="agent-draft-hint-more"]')).toHaveCount(0);
				(heights[locale] ??= {})[phase] = shown.hint?.height ?? 0;
				await api.hide();
				await expect(hint).toHaveCount(0);
				compare(shown, await read(page, true), label);
				expect(shown.hint && shown.hint.top >= shown.cta, `${label}: hint below the order button`).toBe(true);
			}
		}
		const description = JSON.stringify({ width: viewport.width, heights });
		testInfo.annotations.push({ type: "reading", description });
		console.log(`READING ${description}`);
	});
}

for (const viewport of WIDTHS_WITH_TP_SL) {
	test(`AI draft hint states with TP/SL keep every field in place at ${viewport.width}px`, async ({ page }, testInfo) => {
		test.setTimeout(600_000);
		const phone = viewport.width <= 1000;
		await page.setViewportSize(viewport);
		await page.goto(`/mobile-trade-all-orders.html?agents${phone ? "" : "&quiet-audit"}`);
		const scope = scopeFor(page, phone);
		await expect(scope).toBeVisible();
		const api = fixture(page);
		const heights: Record<string, Record<string, number>> = {};
		for (const locale of LOCALES_WITH_TP_SL) {
			expect((await api.activate(locale))?.fontsReady, `${locale} fonts`).toBe(true);
			for (const phase of PHASES) {
				const label = `${viewport.width}px ${locale} ${phase} TP/SL`;
				await api.show("filled", true);
				await api.show(phase, true);
				const hint = scope.locator('[data-slot="agent-draft-hint"]');
				await expect(hint, label).toBeVisible();
				const shown = await read(page, phone, true);
				(heights[locale] ??= {})[phase] = shown.hint?.height ?? 0;
				await api.hide();
				await expect(hint).toHaveCount(0);
				compare(shown, await read(page, phone, true), label, true);
				if (phone) expect(shown.hint && shown.hint.top >= shown.cta, `${label}: hint below the order button`).toBe(true);
				else expect(shown.hint?.height, `${label}: one 20px line`).toBe(20);
			}
		}
		const description = JSON.stringify({ width: viewport.width, tpSl: true, heights });
		testInfo.annotations.push({ type: "reading", description });
		console.log(`READING ${description}`);
	});
}

interface DraftReading {
	draft: { id: string; instance: string; phase: string; autoOpen: string } | null;
	formAtFill: boolean;
	form: Record<string, unknown>;
	submissions: Array<{ clientOrderId: string | null; claimed: boolean; side: string; orderType: string; size: string }>;
}

type CrossFixtureWindow = Window & {
	__dialogOpens?: number;
	__orderEntryFixture?: { fillAgentDraftForReview(tpSl: boolean): void; readAgentDraft(): DraftReading };
};

const CROSS_DESKTOP = { width: 1440, height: 900 } as const;
const CROSS_PHONE = { width: 390, height: 844 } as const;

async function openCrossFixture(page: Page, theme: "light" | "dark", viewport: { width: number; height: number }) {
	await page.addInitScript((storedTheme) => {
		localStorage.setItem("global-settings-v2", JSON.stringify({ version: 4, state: { theme: storedTheme } }));
		const target = window as CrossFixtureWindow;
		target.__dialogOpens = 0;
		let open = false;
		new MutationObserver(() => {
			const now = document.querySelector('[role="dialog"]') !== null;
			if (now && !open) target.__dialogOpens = (target.__dialogOpens ?? 0) + 1;
			open = now;
		}).observe(document, { childList: true, subtree: true });
	}, theme);
	await page.setViewportSize(viewport);
	await page.goto("/mobile-trade-all-orders.html?agents&quiet-audit");
	await expectTheme(page, theme);
	await expect.poll(() => page.evaluate(() => Boolean((window as CrossFixtureWindow).__orderEntryFixture))).toBe(true);
}

async function expectTheme(page: Page, theme: "light" | "dark") {
	await expect
		.poll(() =>
			page.evaluate(() => [...document.documentElement.classList].filter((name) => name === "light" || name === "dark")),
		)
		.toEqual([theme]);
}

function readDraft(page: Page): Promise<DraftReading> {
	return page.evaluate(() => {
		const api = (window as CrossFixtureWindow).__orderEntryFixture;
		if (!api) throw new Error("Missing fixture");
		return api.readAgentDraft();
	});
}

function dialogOpens(page: Page): Promise<number> {
	return page.evaluate(() => (window as CrossFixtureWindow).__dialogOpens ?? 0);
}

async function switchLayout(page: Page, viewport: { width: number; height: number }, theme: "light" | "dark") {
	await page.setViewportSize(viewport);
	const phone = viewport.width <= 1000;
	await expect(scopeFor(page, phone)).toBeVisible();
	await expect(
		page.locator(phone ? '[data-panel="tradingInterface"]' : '[data-slot="mobile-order-cta"]'),
	).toHaveCount(0);
	await expectTheme(page, theme);
	return phone;
}

function orderButton(page: Page, phone: boolean): Locator {
	const scope = scopeFor(page, phone);
	return phone
		? scope.locator('[data-slot="mobile-order-cta"] button').first()
		: scope.locator('[data-slot="trade-panel-footer"] button.select-none').first();
}

function reviewConfirm(page: Page): Locator {
	return page.locator('[role="dialog"] button:not([aria-label="Close order confirmation"])').last();
}

for (const theme of ["light", "dark"] as const) {
	for (const [start, other] of [
		[CROSS_DESKTOP, CROSS_PHONE],
		[CROSS_PHONE, CROSS_DESKTOP],
	] as const) {
		test(`a filled AI draft survives ${start.width}px → ${other.width}px → ${start.width}px in the ${theme} theme and is sent once with its ID`, async ({
			page,
		}) => {
			test.setTimeout(120_000);
			await openCrossFixture(page, theme, start);
			let phone = start.width <= 1000;
			await page.evaluate(() => (window as CrossFixtureWindow).__orderEntryFixture?.fillAgentDraftForReview(true));
			const dialog = page.locator('[role="dialog"]');
			await expect(dialog, "the automatic review opens once").toBeVisible();
			await expect(dialog).toContainText("AI draft");
			await page.keyboard.press("Escape");
			await expect(dialog).toHaveCount(0);
			const filled = await readDraft(page);
			expect(filled.draft).toMatchObject({ id: "0x53410100aaaaaaaaaaaaaaaaaaaaaaaa", phase: "filled", autoOpen: "done" });
			expect(filled.formAtFill).toBe(true);
			expect(filled.form).toMatchObject({ size: "1", limitPrice: "99", tpSlEnabled: true, tpPrice: "110", slPrice: "90" });
			for (const viewport of [other, start]) {
				phone = await switchLayout(page, viewport, theme);
				const hint = scopeFor(page, phone).locator('[data-slot="agent-draft-hint"]');
				await expect(hint, `${viewport.width}px hint`).toHaveAttribute("data-phase", "filled");
				await page.waitForTimeout(500);
				expect(await readDraft(page), `${viewport.width}px draft and form`).toEqual(filled);
				expect(await dialogOpens(page), `${viewport.width}px no second automatic review`).toBe(1);
				const shownValues = await scopeFor(page, phone)
					.locator("input")
					.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
				expect(shownValues, `${viewport.width}px fields`).toEqual(expect.arrayContaining(["1", "99", "110", "90"]));
			}
			await orderButton(page, phone).click();
			await expect(dialog, "the order button opens the forced review").toBeVisible();
			await expect(dialog).toContainText("AI draft");
			expect(await dialogOpens(page)).toBe(2);
			await page.waitForTimeout(1_200);
			await reviewConfirm(page).click();
			await expect.poll(async () => (await readDraft(page)).submissions.length).toBe(1);
			const sent = await readDraft(page);
			expect(sent.submissions).toEqual([
				{ clientOrderId: "0x53410100aaaaaaaaaaaaaaaaaaaaaaaa", claimed: true, side: "buy", orderType: "limit", size: "1" },
			]);
			await expect.poll(async () => (await readDraft(page)).draft?.phase).toBe("submitted");
			await expect(scopeFor(page, phone).locator('[data-slot="agent-draft-hint"]')).toHaveAttribute(
				"data-phase",
				"submitted",
			);
			expect(await page.evaluate(() => localStorage.getItem("agents-draft-claims-v1"))).toContain('"submitted"');
			await page.waitForTimeout(500);
			expect((await readDraft(page)).submissions).toHaveLength(1);
		});
	}
}

const CLAIM_LOCK = "sairn-agent-draft-claims-v1";

async function openReview(tab: Page) {
	await openCrossFixture(tab, "dark", CROSS_DESKTOP);
	await tab.evaluate(() => (window as CrossFixtureWindow).__orderEntryFixture?.fillAgentDraftForReview(true));
	await expect(tab.locator('[role="dialog"]')).toContainText("AI draft");
	await expect(reviewConfirm(tab)).toBeEnabled();
}

async function confirmQueued(page: Page, tabs: Page[]) {
	// Hold the lock until every click has reached the claim path.
	await page.evaluate((name) => new Promise<void>((ready) => {
		void navigator.locks.request(name, () => new Promise<void>((release) => {
			window.addEventListener("release-test-lock", () => release(), { once: true });
			ready();
		}));
	}), CLAIM_LOCK);
	try {
		await Promise.all(tabs.map((tab) => reviewConfirm(tab).click()));
		await expect.poll(() => page.evaluate(async (name) => {
			const { pending } = await navigator.locks.query();
			return pending?.filter((item) => item.name === name).length;
		}, CLAIM_LOCK), { timeout: 3_000 }).toBe(tabs.length);
	} finally {
		await page.evaluate(() => window.dispatchEvent(new Event("release-test-lock")));
	}
}

test("two tabs confirming the same AI draft contend for a real Web Lock and hand off once", async ({ page, context }) => {
	test.setTimeout(60_000);
	const tabs = [page, await context.newPage()];
	await Promise.all(tabs.map(openReview));
	// The button is enabled during the one-second accidental-click guard, but its handler ignores those clicks.
	await page.waitForTimeout(1_200);
	const id = (await readDraft(page)).draft?.id;
	expect(id).toBeTruthy();
	expect((await readDraft(tabs[1])).draft?.id).toBe(id);

	await confirmQueued(page, tabs);
	// Wait for settlement and for both claim requests to finish before counting submissions.
	await expect.poll(() => page.evaluate(() => localStorage.getItem("agents-draft-claims-v1"))).toContain('"submitted"');
	await page.evaluate((name) => navigator.locks.request(name, () => undefined), CLAIM_LOCK);
	const submissions = (await Promise.all(tabs.map(readDraft))).flatMap((tab) => tab.submissions);
	expect(submissions).toEqual([{ clientOrderId: id, claimed: true, side: "buy", orderType: "limit", size: "1" }]);
});

test("a fresh tab cannot resubmit a committed draft when its localStorage copy is missing", async ({ page, context }) => {
	test.setTimeout(60_000);
	await openReview(page);
	await page.waitForTimeout(1_200);
	await reviewConfirm(page).click();
	await expect.poll(() => page.evaluate(() => localStorage.getItem("agents-draft-claims-v1"))).toContain('"submitted"');
	const first = await readDraft(page);
	expect(first.submissions).toHaveLength(1);
	await page.evaluate(() => localStorage.removeItem("agents-draft-claims-v1"));
	const next = await context.newPage();
	await openReview(next);
	expect((await readDraft(next)).draft?.id).toBe(first.submissions[0]?.clientOrderId);
	expect(await next.evaluate(() => localStorage.getItem("agents-draft-claims-v1"))).toBeNull();
	await next.waitForTimeout(1_200);
	await confirmQueued(page, [next]);
	await next.evaluate((name) => navigator.locks.request(name, () => undefined), CLAIM_LOCK);
	expect((await readDraft(next)).submissions).toEqual([]);
});
