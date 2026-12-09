// Runs the 02 runtime script (src/scripts/live-markets.ts) against the built dist/index.html in jsdom, with
// a fake clock, fetch, Web Lock and IntersectionObserver. It checks the fail-closed rules of plan §7 on the
// real markup; jsdom's event order is not a browser's, so a real-browser pass is still a separate check.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import {
	combineDexTotals,
	createRequestPlan,
	dexOfCoin,
	formatStatUsd,
	META_AND_ASSET_CTXS_WEIGHT,
	readDexTotals,
	WEIGHT_LIMIT,
	WEIGHT_WINDOW_MS,
} from "../../src/lib/markets/live.js";
import { REQUEST_TIMEOUT_MS, startLiveMarkets } from "../../src/scripts/live-markets.ts";
import { FEATURED_MARKETS } from "../../src/config/featured-markets.ts";
import { getPreIpoQuoteBasis } from "../../src/lib/markets/structure.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const HOME_HTML = readFileSync(resolve(WEBSITE_ROOT, "dist/index.html"), "utf8");
const FIXTURES = resolve(WEBSITE_ROOT, "tests/fixtures");
const START = Date.parse("2026-10-26T00:00:00Z");

function fixtureBody(dex) {
	const file = `meta-and-asset-ctxs-${dex === "" ? "main" : dex}.json`;
	return JSON.parse(readFileSync(resolve(FIXTURES, file), "utf8")).body;
}

function setEntry(body, coin, part, fields) {
	const index = body[0].universe.findIndex((asset) => asset.name === coin);
	Object.assign(part === "asset" ? body[0].universe[index] : body[1][index], fields);
	return body;
}

function createLocks() {
	let holder = null;
	const queue = [];
	function grantNext() {
		if (holder !== null || queue.length === 0) return;
		const entry = queue.shift();
		holder = entry;
		Promise.resolve()
			.then(() => entry.callback({ name: "lock" }))
			.then(
				(value) => {
					holder = null;
					entry.resolve(value);
					grantNext();
				},
				(error) => {
					holder = null;
					entry.reject(error);
					grantNext();
				},
			);
	}
	return {
		isHeldHere: () => holder !== null && holder !== "elsewhere",
		holdElsewhere() {
			holder = "elsewhere";
		},
		releaseElsewhere() {
			if (holder === "elsewhere") holder = null;
			grantNext();
		},
		request(_name, options, callback) {
			return new Promise((resolvePromise, reject) => {
				const entry = { callback, resolve: resolvePromise, reject };
				if (options.ifAvailable) {
					reject(new Error("this page must queue for the lock, not ask ifAvailable"));
					return;
				}
				options.signal?.addEventListener(
					"abort",
					() => {
						const index = queue.indexOf(entry);
						if (index === -1) return;
						queue.splice(index, 1);
						reject(new Error("AbortError"));
					},
					{ once: true },
				);
				queue.push(entry);
				grantNext();
			});
		},
	};
}

async function flush() {
	for (let index = 0; index < 30; index += 1) await new Promise((resolveTick) => setImmediate(resolveTick));
}

/** Starts the script on a fresh copy of the built page; `respond(dex, call)` returns { status, body } or "hang". */
async function boot(respond, { lockElsewhere = false, visible = true, html = HOME_HTML } = {}) {
	mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: START });
	const dom = new JSDOM(html, { pretendToBeVisual: true, url: "https://example.test/" });
	const { window } = dom;
	const calls = [];
	const locks = createLocks();
	if (lockElsewhere) locks.holdElsewhere();
	const observers = [];
	class FakeIntersectionObserver {
		constructor(callback) {
			this.callback = callback;
			observers.push(this);
		}
		observe() {}
	}
	window.IntersectionObserver = FakeIntersectionObserver;
	const restore = [
		["window", window],
		["navigator", { locks }],
		["IntersectionObserver", FakeIntersectionObserver],
		["performance", { now: () => Date.now() - START }],
		[
			"fetch",
			(_url, init) => {
				const dex = JSON.parse(init.body).dex ?? "";
				const call = { dex, at: Date.now() - START, signal: init.signal };
				calls.push(call);
				const answer = respond(dex, calls.filter((entry) => entry.dex === dex).length);
				if (answer === "hang") {
					return new Promise((_resolve, reject) => {
						init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
					});
				}
				return Promise.resolve({ status: answer.status, json: async () => answer.body });
			},
		],
	].map(([name, value]) => {
		const previous = Object.getOwnPropertyDescriptor(globalThis, name);
		Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
		return () => {
			if (previous) Object.defineProperty(globalThis, name, previous);
			else delete globalThis[name];
		};
	});
	startLiveMarkets(window.document);
	const page = {
		window,
		document: window.document,
		calls,
		locks,
		setVisible(isVisible) {
			for (const observer of observers) {
				observer.callback([{ isIntersecting: isVisible, intersectionRatio: isVisible ? 1 : 0 }]);
			}
		},
		async advance(ms) {
			for (let elapsed = 0; elapsed < ms; elapsed += 1_000) {
				mock.timers.tick(Math.min(1_000, ms - elapsed));
				await flush();
			}
		},
		filledCards() {
			return [...window.document.querySelectorAll("[data-live-card]")].filter(
				(card) => card.querySelector("[data-live-primary]").textContent !== "",
			);
		},
		allNumberText() {
			return [...window.document.querySelectorAll("[data-live-primary], [data-live-secondary], [data-live-change]")]
				.map((slot) => slot.textContent)
				.join("");
		},
		close() {
			window.dispatchEvent(new window.Event("pagehide"));
			window.close();
			for (const undo of restore) undo();
			mock.timers.reset();
		},
	};
	await flush();
	if (visible) page.setVisible(true);
	await flush();
	return page;
}

const ok = (dex) => ({ status: 200, body: fixtureBody(dex) });
const INPUTS = JSON.parse(new JSDOM(HOME_HTML).window.document.querySelector("[data-live-inputs]").textContent);
const PLAN = createRequestPlan(INPUTS.map((input) => input.coin));
const FIRST_ROUND = Math.floor(WEIGHT_LIMIT / META_AND_ASSET_CTXS_WEIGHT);
const FEATURED_COINS = FEATURED_MARKETS.map((market) => market.coin);
// The first request goes to the dex of the first featured card, so its cards are the first to fill.
const FIRST_DEX = dexOfCoin(FEATURED_COINS[0]);
const FIRST_DEX_CARDS = FEATURED_COINS.filter((coin) => dexOfCoin(coin) === FIRST_DEX);
const PRE_IPO_COIN = INPUTS.find((input) => input.kind === "preipo" && input.quoteBasis === "valuation").coin;
const HERO_NAMES = FEATURED_MARKETS.filter((market) => market.hero).map((market) => market.name);

function withInputs(transform) {
	const inputs = INPUTS.map((input) => transform(input) ?? input);
	const html = HOME_HTML.replace(
		/(<script type="application\/json" data-live-inputs>)[\s\S]*?(<\/script>)/,
		(_match, open, close) => `${open}${JSON.stringify(inputs)}${close}`,
	);
	assert.notEqual(html, HOME_HTML);
	return html;
}

function liveText(element) {
	return [...element.querySelectorAll("[data-live-primary], [data-live-secondary], [data-live-change]")].map((slot) => slot.textContent).join("");
}

test("the page under test has the live strip, both pause controls and one card per featured market", () => {
	const { document } = new JSDOM(HOME_HTML).window;
	assert.deepEqual([...document.querySelectorAll("[data-live-card]")].map((card) => card.dataset.liveCard), FEATURED_COINS);
	assert.equal(document.querySelectorAll("[data-live-pause]").length, 2, "02's Pause updates and the footer's Pause live data");
	assert.ok(document.querySelector("footer [data-live-pause]"));
	assert.deepEqual(PLAN.dexes.slice(0, 3), ["", "io", "xyz"], "the featured cards' dexes come first");
	assert.deepEqual(PLAN.dexes.slice(3).sort(), ["para"], "03's tab rows add the other listed dexes");
	assert.ok(document.querySelectorAll("[data-live-row]").length >= 20, "03 tab rows carry live slots");
	assert.equal(document.querySelectorAll("[data-live-mirror]").length, FEATURED_COINS.length, "the marquee's mirror copy has one card per featured market");
	assert.equal(document.querySelector("[data-live-strip]").dataset.ticker, "static", "the ticker is a scroll-snap row until the script runs");
});

test("numbers appear only from validated answers, and the strip stays blank until they arrive", async () => {
	const page = await boot((dex) => ok(dex));
	try {
		for (const button of page.document.querySelectorAll("[data-live-pause]")) assert.equal(button.hidden, false);
		assert.equal(page.calls.length, 1);
		assert.equal(page.calls[0].dex, FIRST_DEX);
		const filled = page.filledCards().map((card) => card.dataset.liveCard);
		assert.deepEqual(filled, FIRST_DEX_CARDS);
		const oai = page.document.querySelector(`[data-live-card="${PRE_IPO_COIN}"]`);
		assert.match(oai.querySelector("[data-live-primary]").textContent, /^US\$\d.*implied valuation$/);
		assert.match(oai.querySelector("[data-live-secondary]").textContent, /^Mark \$/);
		assert.equal(page.document.querySelector("[data-live-list]").getAttribute("aria-busy"), "false");
		assert.equal(page.document.querySelector("[data-live-asof]").hidden, false);
		await page.advance(2 * PLAN.requestSpacingMs + 1_000);
		assert.equal(page.filledCards().length, FEATURED_COINS.length);
		assert.doesNotMatch(page.allNumberText(), /—|NaN|undefined|\de[+-]?\d/);
	} finally {
		page.close();
	}
});

test("Pre-IPO rows show EntropyIO's implied valuation from the recorded answers", async () => {
	const preIpo = INPUTS.filter((input) => input.kind === "preipo");
	assert.ok(preIpo.length > 0);
	for (const input of preIpo) assert.equal(input.quoteBasis, getPreIpoQuoteBasis(input.coin), `${input.coin} carries the configured quote basis`);
	const page = await boot((dex) => ok(dex));
	try {
		await page.advance(2 * PLAN.requestSpacingMs + 1_000);
		const row = page.document.querySelector(`[data-live-row="${PRE_IPO_COIN}"]`);
		const [primary, secondary, change] = ["primary", "secondary", "change"].map((name) => row.querySelector(`[data-live-${name}]`).textContent);
		assert.match(primary, /^US\$\d[\d.,]*[KMBT]implied valuation$/);
		assert.match(secondary, /^Mark \$\d/);
		assert.match(change, /^[+-]?\d+\.\d{2}%/);
		const label = row.querySelector("[data-live-primary] span");
		assert.match(label.className, /\btext-xs\b/, "the unit label is at least 12px");
	} finally {
		page.close();
	}
});

test("a Pre-IPO input quoted per share shows its mark price with the basis and no valuation", async () => {
	// No listed Pre-IPO market is quoted per share since xyz:OURA left the snapshot (2026-12-05), so the built page's
	// Pre-IPO input is rewritten to that basis; the row and card markup and the recorded answer are real.
	const html = withInputs((input) => (input.coin === PRE_IPO_COIN ? { ...input, quoteBasis: "per-share", valuationPerPriceUsd: null } : null));
	const page = await boot((dex) => ok(dex), { html });
	try {
		await page.advance(2 * PLAN.requestSpacingMs + 1_000);
		const [meta, contexts] = fixtureBody(dexOfCoin(PRE_IPO_COIN));
		const { markPx } = contexts[meta.universe.findIndex((asset) => asset.name === PRE_IPO_COIN)];
		for (const selector of [`[data-live-row="${PRE_IPO_COIN}"]`, `[data-live-card="${PRE_IPO_COIN}"]`]) {
			const target = page.document.querySelector(selector);
			const [primary, secondary, change] = ["primary", "secondary", "change"].map((name) => target.querySelector(`[data-live-${name}]`).textContent);
			assert.equal(primary.replace(/[$,]/g, ""), markPx, `${selector} shows the mark price itself`);
			assert.equal(secondary, "Quoted per share");
			assert.equal(target.querySelector("[data-live-secondary] span").textContent, "Quoted per share");
			assert.match(change, /^[+-]?\d+\.\d{2}%/);
		}
		assert.doesNotMatch(page.allNumberText(), /implied valuation/);
	} finally {
		page.close();
	}
});

test("a Pre-IPO input without a verified unit, or without a quote basis, shows no number and derives no valuation", async () => {
	// The page has one Pre-IPO row, so each broken input gets a page of its own.
	const variants = [
		(input) => ({ ...input, quoteBasis: "unknown" }),
		(input) => ({ ...input, valuationPerPriceUsd: null }),
		({ quoteBasis: _dropped, ...rest }) => rest,
	];
	for (const variant of variants) {
		const html = withInputs((input) => (input.coin === PRE_IPO_COIN ? variant(input) : null));
		const page = await boot((dex) => ok(dex), { html });
		try {
			await page.advance(2 * PLAN.requestSpacingMs + 1_000);
			assert.equal(liveText(page.document.querySelector(`[data-live-row="${PRE_IPO_COIN}"]`)), "", `${PRE_IPO_COIN} row shows nothing`);
			assert.equal(liveText(page.document.querySelector(`[data-live-card="${PRE_IPO_COIN}"]`)), "", `${PRE_IPO_COIN} card shows nothing`);
			assert.doesNotMatch(page.allNumberText(), /implied valuation/);
			assert.equal(page.filledCards().length, FEATURED_COINS.length - 1, "every other featured card still shows its number");
		} finally {
			page.close();
		}
	}
});

test("a malformed or rejected answer shows no number for that dex", async () => {
	const page = await boot((dex) => {
		if (dex === "io") return { status: 200, body: setEntry(fixtureBody("io"), "io:OAI", "ctx", { markPx: "abc" }) };
		if (dex === "xyz") return { status: 429, body: null };
		return ok(dex);
	});
	try {
		assert.deepEqual(page.filledCards(), []);
		assert.equal(page.document.querySelector("[data-live-strip]").dataset.ticker, "static");
		assert.equal(page.document.querySelector("[data-live-list]").getAttribute("aria-busy"), "true");
		assert.equal(page.document.querySelector("[data-live-asof]").hidden, true);
		await page.advance(2 * PLAN.requestSpacingMs + 1_000);
		const filled = page.filledCards().map((card) => card.dataset.liveCard);
		assert.ok(filled.length > 0 && filled.every((coin) => !coin.includes(":")), `only main-dex cards may show numbers: ${filled}`);
	} finally {
		page.close();
	}
});

test("pausing from the footer stops requests; numbers clear once stale and requests resume on unpause", async () => {
	const page = await boot((dex) => ok(dex));
	try {
		await page.advance(2 * PLAN.requestSpacingMs + 1_000);
		assert.equal(page.filledCards().length, FEATURED_COINS.length);
		const footerPause = page.document.querySelector("footer [data-live-pause]");
		footerPause.click();
		for (const button of page.document.querySelectorAll("[data-live-pause]")) {
			assert.equal(button.getAttribute("aria-pressed"), "true");
		}
		assert.equal(page.document.querySelector("[data-live-strip]").dataset.ticker, "paused", "Pause also stops the marquee (WCAG 2.2.2)");
		const sent = page.calls.length;
		await page.advance(PLAN.staleAfterMs + 10_000);
		assert.equal(page.calls.length, sent, "no request while paused");
		assert.equal(page.allNumberText(), "", "stale numbers are cleared even while paused");
		assert.equal(page.document.querySelector("[data-live-list]").getAttribute("aria-busy"), "true");
		page.document.querySelector("#markets-now [data-live-pause]").click();
		await flush();
		assert.equal(page.calls.length, sent + FIRST_ROUND, "unpausing sends as much of the round as 60 weight per minute allows at once");
		await page.advance(WEIGHT_WINDOW_MS + 1_000);
		assert.deepEqual([...new Set(page.calls.slice(sent).map((call) => call.dex))].sort(), [...PLAN.dexes].sort(), "the rest of the round follows within the window");
	} finally {
		page.close();
	}
});

test("while another tab holds the lock this tab sends nothing, and it takes over as soon as the lock is free", async () => {
	const page = await boot((dex) => ok(dex), { lockElsewhere: true });
	try {
		await page.advance(5 * 60_000);
		assert.equal(page.calls.length, 0);
		assert.equal(page.allNumberText(), "");
		page.locks.releaseElsewhere();
		await flush();
		assert.equal(page.calls.length, FIRST_ROUND, "the queued lock request is granted without waiting for a retry timer");
		assert.equal(page.locks.isHeldHere(), true);
	} finally {
		page.close();
	}
});

test("a market reported delisted is removed from 02 and 03 while the hero sentence stays whole", async () => {
	const delisted = FEATURED_MARKETS.find((market) => market.hero)?.coin;
	assert.ok(delisted, "the hero names at least one market");
	const others = FEATURED_COINS.filter((coin) => coin !== delisted);
	const kept = others.find((coin) => dexOfCoin(coin) === dexOfCoin(delisted)) ?? others[0];
	assert.ok(new JSDOM(HOME_HTML).window.document.querySelectorAll(`[data-market-coin="${delisted}"]`).length > 0, "the built page lists the market in 02 or 03");
	const page = await boot((dex) =>
		dex === dexOfCoin(delisted) ? { status: 200, body: setEntry(fixtureBody(dex), delisted, "asset", { isDelisted: true }) } : ok(dex),
	);
	try {
		await page.advance(2 * PLAN.requestSpacingMs + 1_000);
		assert.equal(page.document.querySelectorAll(`[data-market-coin="${delisted}"]`).length, 0);
		assert.ok(page.document.querySelector(`[data-market-coin="${kept}"]`));
		const hero = page.document.querySelector("h1").closest("section");
		assert.ok(hero.querySelector(`a[href*="/trade/${delisted}"]`), "the hero link is not removed at run time");
		const names = HERO_NAMES.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\b[^.]*\\b");
		assert.match(hero.textContent.replace(/\s+/g, " "), new RegExp(`Pre-IPO perpetuals by EntropyIO — not shares ${names}\\b`));
	} finally {
		page.close();
	}
});

test("a hung request times out, and once retries are used up every number clears and the lock is released", async () => {
	mock.method(Math, "random", () => 0);
	const page = await boot((dex) => (dex === "xyz" ? "hang" : ok(dex)));
	try {
		await page.advance(PLAN.requestSpacingMs + 1_000);
		assert.equal(page.document.querySelector("[data-live-strip]").dataset.ticker, "moving");
		const firstXyz = page.calls.find((call) => call.dex === "xyz");
		assert.ok(firstXyz, "xyz was requested");
		await page.advance(REQUEST_TIMEOUT_MS);
		assert.equal(firstXyz.signal.aborted, true, "the hung request was aborted by the timeout");
		await page.advance(15 * 60_000);
		assert.equal(page.allNumberText(), "");
		assert.equal(page.document.querySelector("[data-live-strip]").dataset.ticker, "static");
		assert.equal(page.locks.isHeldHere(), false, "the lock is released once the strip gives up");
		const sent = page.calls.length;
		assert.equal(page.calls.filter((call) => call.dex === "xyz").length, 6, "one request and five retries");
		await page.advance(10 * 60_000);
		assert.equal(page.calls.length, sent, "nothing more is sent on this visit");
	} finally {
		page.close();
		mock.restoreAll();
	}
});

test("pagehide releases the lock; a page restored from the back-forward cache drops stale numbers at once and resumes", async () => {
	const page = await boot((dex) => (dex === FIRST_DEX ? ok(dex) : "hang"));
	try {
		assert.equal(page.filledCards().length, FIRST_DEX_CARDS.length);
		assert.equal(page.locks.isHeldHere(), true);
		page.window.dispatchEvent(new page.window.Event("pagehide"));
		await flush();
		assert.equal(page.locks.isHeldHere(), false);
		mock.timers.setTime(Date.now() + PLAN.staleAfterMs + 1_000);
		const restored = new page.window.Event("pageshow");
		Object.defineProperty(restored, "persisted", { value: true });
		page.window.dispatchEvent(restored);
		await flush();
		assert.equal(page.allNumberText(), "", "frozen timers did not run, so the restore itself clears stale numbers");
		assert.equal(page.locks.isHeldHere(), true);
	} finally {
		page.close();
	}
});

function statsSlots(document) {
	return [...document.querySelectorAll("[data-live-stat]")].map((stat) => ({
		key: stat.dataset.liveStat,
		value: stat.querySelector("[data-live-stat-value]").textContent,
		pending: stat.querySelector("[data-live-stat-pending]").hidden,
		busy: stat.querySelector("[data-live-stat-slot]").getAttribute("aria-busy"),
		asOf: document.querySelector("[data-live-stats] [data-live-stats-asof]").hidden,
	}));
}

test("the stats band sums exactly the dexes it names, with Big.js, once all of them have answered", async () => {
	const { document } = new JSDOM(HOME_HTML).window;
	const dexes = JSON.parse(document.querySelector("[data-live-stats]").dataset.liveStatsDexes);
	const shownCoins = [...document.querySelectorAll("[data-market-coin]")].map((element) => element.dataset.marketCoin);
	assert.deepEqual(new Set(dexes), new Set(shownCoins.map(dexOfCoin)));
	const totals = Object.fromEntries(dexes.map((dex) => [dex, readDexTotals(ok(dex), dex)]));
	const expected = combineDexTotals(dexes, totals);
	const page = await boot((dex) => ok(dex));
	try {
		assert.deepEqual(
			statsSlots(page.document).map(({ value, busy }) => [value, busy]),
			[["", "true"], ["", "true"]],
			"one dex is not enough: the band shows nothing until every named dex has answered",
		);
		await page.advance(2 * PLAN.requestSpacingMs + 1_000);
		assert.deepEqual(statsSlots(page.document).map(({ value }) => value), ["", ""], "wait for the Rates venue");
		await page.advance(PLAN.requestSpacingMs);
		const shown = statsSlots(page.document);
		assert.deepEqual(shown.map((stat) => stat.key), ["volume", "openInterest"]);
		assert.equal(shown[0].value, formatStatUsd(expected.dayNtlVlm));
		assert.equal(shown[1].value, formatStatUsd(expected.openInterestUsd));
		for (const stat of shown) {
			assert.match(stat.value, /^\$\d[\d,]*(\.\d\d)?[MBT]?$/);
			assert.equal(stat.pending, true);
			assert.equal(stat.busy, "false");
			assert.equal(stat.asOf, false, "a shown number carries its time");
		}
		await page.advance(PLAN.staleAfterMs + 10_000);
	} finally {
		page.close();
	}
});

test("the stats band stays empty, never '—' or '$0', when a named dex fails or answers with a bad number", async () => {
	const badRates = await boot((dex) =>
		dex === "para" ? { status: 200, body: setEntry(fixtureBody("para"), "para:10Y", "ctx", { dayNtlVlm: "n/a" }) } : ok(dex),
	);
	try {
		await badRates.advance(3 * PLAN.requestSpacingMs + 1_000);
		assert.ok(badRates.filledCards().length > 0, "prices still show: only the totals failed");
		for (const stat of statsSlots(badRates.document)) {
			assert.equal(stat.value, "");
			assert.equal(stat.pending, false);
			assert.equal(stat.busy, "true");
			assert.equal(stat.asOf, true);
		}
	} finally {
		badRates.close();
	}
	const rejected = await boot((dex) => (dex === "io" ? { status: 429, body: null } : ok(dex)));
	try {
		await rejected.advance(3 * PLAN.requestSpacingMs + 1_000);
		assert.deepEqual(statsSlots(rejected.document).map(({ value }) => value), ["", ""]);
		assert.doesNotMatch(rejected.document.querySelector("[data-live-stats]").textContent, /—|\$0\b|NaN/);
	} finally {
		rejected.close();
	}
});
