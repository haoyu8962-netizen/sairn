// Proves on the real charting library that the chart keeps the right candles through loads, switches,
// failures and reconnects (docs/runtime-guardrails.md §4, docs/adr/0087-chart-series-repair-in-place.md).
// The datafeed relies on library behaviour that TradingView does not document (getBars may stay
// unanswered, a realtime tick may replace the newest bar and append after it), so run this after every
// library upgrade. It serves the real chart component itself on a free loopback port, with its own Vite
// cache and an exchange that lives in the page (chart-history.browser.ts): no wallet, no real exchange.
// Each scenario has a fresh page whose clock the probe can move, drives the library through its own API,
// reads the drawn candles back with `exportData` and presses Retry with protocol input. It prints one
// JSON report and exits with 1 when a scenario fails or the page asks for anything beyond loopback:
// node apps/terminal/tests/browser/chart-history-probe.mjs [chromium|webkit] [part of a scenario name]
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "@playwright/test";
import { createServer } from "vite";

const [engine = "chromium", only = ""] = process.argv.slice(2);
const PAGE = `<!doctype html><html lang="en"><body><div id="root"></div>
<script type="module" src="/chart-history.fixture.tsx"></script></body></html>`;
const MINUTE = 60_000;
const DAY = 1_440 * MINUTE;
const QUIET = [60_000, 60_002, 59_998, 60_001, 5];
const OPEN = [61_000, 61_010, 60_990, 61_005, 10];
const CLOSED = [61_000, 61_500, 60_400, 60_450, 90];
const CORRECTED = [61_000, 61_500, 60_400, 60_470, 85];
const SECOND_OPEN = [60_450, 60_460, 60_440, 60_455, 10];
const SECOND = [60_450, 60_700, 60_300, 60_600, 80];
const THIRD_OPEN = [60_600, 60_650, 60_550, 60_610, 7];
const THIRD = [60_600, 60_660, 60_550, 60_620, 8];
const QUIET_HYPE = [30, 32, 28, 31, 5];
const PAGE_TIMEOUT_MS = 90_000;
const ERROR_TIMEOUT_MS = 40_000;
const PARALLEL_PAGES = 4;

// The Lingui plugin looks for its configuration from the working directory.
process.chdir(fileURLToPath(new URL("../..", import.meta.url)));
const server = await createServer({
	configFile: fileURLToPath(new URL("./chart-history.vite.config.ts", import.meta.url)),
	logLevel: "error",
	server: { host: "127.0.0.1" },
});
await server.listen();
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await { chromium, webkit }[engine].launch({ headless: true });

function check(condition, step, detail) {
	if (!condition) throw new Error(`${step}: ${JSON.stringify(detail)}`);
}

async function until(step, read, accepts, timeoutMs = 10_000) {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = await read();
		if (accepts(value)) return value;
		check(Date.now() < deadline, step, value);
		await pause(150);
	}
}

// The clock starts 5 s into an hour, so that no bar closes before the scenario moves it. WebKit runs this twice in the
// chart's frame, which would move its clock twice as far.
function installClock() {
	if (window.isClockInstalled) return;
	window.isClockInstalled = true;
	const RealDate = Date;
	if (window.top === window) {
		const now = RealDate.now();
		window.clockOffset = Math.ceil(now / 3_600_000) * 3_600_000 + 5_000 - now;
	}
	window.Date = class extends RealDate {
		constructor(...values) {
			super(...(values.length > 0 ? values : [RealDate.now() + window.top.clockOffset]));
		}
		static now() {
			return RealDate.now() + window.top.clockOffset;
		}
	};
}

async function openChart(outsideRequests) {
	const context = await browser.newContext({ viewport: { width: 1300, height: 800 } });
	await context.addInitScript(installClock);
	await context.route("**/*", (route) => {
		const url = new URL(route.request().url());
		if (url.href === `${origin}/`) return route.fulfill({ contentType: "text/html", body: PAGE });
		if (url.origin === origin || !url.protocol.startsWith("http")) return route.continue();
		outsideRequests.push(url.origin);
		return route.abort();
	});
	const page = await context.newPage();
	await page.goto(origin, { timeout: PAGE_TIMEOUT_MS });
	await page.waitForFunction(() => window.chartProbe !== undefined, null, { timeout: PAGE_TIMEOUT_MS });

	const call = (name, ...values) =>
		page.evaluate(([method, parameters]) => window.chartProbe[method](...parameters), [name, values]);
	const chart = {
		call,
		page,
		advance: (milliseconds) =>
			page.evaluate((value) => {
				window.clockOffset += value;
			}, milliseconds),
		closeBar: (barMs = MINUTE) =>
			page.evaluate((value) => {
				window.clockOffset += value - (Date.now() % value) + 1_000;
			}, barMs),
		loaded: (market, resolution, size = 250) =>
			until(
				`${market} ${resolution} shows its history`,
				() => call("readBars"),
				(bars) => bars.market === market && bars.resolution === resolution && bars.size >= size && bars.gaps === 0,
				20_000,
			),
		shows: (step, times, candles, size = 250) =>
			until(
				step,
				() => call("readBars", times),
				(bars) =>
					bars.gaps === 0 &&
					bars.size >= size &&
					bars.newest === times.at(-1) &&
					JSON.stringify(bars.candles) === JSON.stringify(candles),
			),
		loadedToNow: (market, resolution) =>
			until(
				`${market} ${resolution} shows its history up to the present`,
				() => call("readBars"),
				(bars) => bars.market === market && bars.resolution === resolution && bars.gaps === 0 && bars.isCurrent,
			),
		sends: async (step, act) => {
			const before = (await call("requests")).length;
			await act();
			await until(
				step,
				() => call("requests"),
				(requests) => requests.length > before,
			);
		},
		requested: (request) =>
			until(
				`${request} is requested`,
				() => call("requests"),
				(requests) => requests.includes(request),
			),
		showsNewest: (step, time, candle) =>
			until(
				step,
				() => call("readBars", [time]),
				(bars) => bars.newest === time && JSON.stringify(bars.candles) === JSON.stringify([candle]),
			),
		subscribed: (market, interval) =>
			until(
				`${market} ${interval} is subscribed to`,
				() => call("isSubscribed", market, interval),
				(isSubscribed) => isSubscribed,
			),
		scrollsPast: (resolution, size) =>
			until(
				`the wheel brings more than ${size} candles`,
				async () => {
					await page.mouse.move(600, 300);
					for (let turn = 0; turn < 6; turn += 1) await page.mouse.wheel(-900, 0);
					return call("readBars");
				},
				(bars) => bars.resolution === resolution && bars.size > size,
				20_000,
			),
		failed: (count) =>
			until(
				`${count} requests have failed`,
				() => call("failures"),
				(failures) => failures >= count,
			),
		addWork: async () => {
			await call("addStudy", "Moving Average");
			await call("addDrawing");
			return until(
				"a study and a drawing are on the chart",
				() => call("countWork"),
				([studies, drawings]) => studies === 2 && drawings === 1,
			);
		},
		keepsWork: async (built = 1) => {
			await until(
				"the study and the drawing are kept",
				() => call("countWork"),
				([studies, drawings]) => studies === 2 && drawings === 1,
			);
			const widgets = await call("countWidgets");
			check(widgets === built, "no other widget was built", widgets);
		},
		retry: () => page.getByRole("alert").getByRole("button", { name: "Retry" }).click({ timeout: ERROR_TIMEOUT_MS }),
		hasNoError: async (step) => {
			const alerts = await page.getByRole("alert").allInnerTexts();
			check(alerts.length === 0, step, alerts);
		},
	};
	await chart.loaded("BTC", "1");
	return chart;
}

function returnSoonAfterEmptyLoad(resolution, interval, barMs) {
	return async (chart) => {
		const { call, closeBar, hasNoError, loaded, requested, shows, subscribed } = chart;
		await call("setUntraded", "HYPE", 0);
		await call("setResolution", resolution);
		await loaded("BTC", resolution);
		await call("setHeld", { coin: "HYPE" });
		await call("setMarket", "HYPE");
		await requested(`HYPE ${interval}`);
		await call("setMarket", "BTC");
		await loaded("BTC", resolution);
		await call("release");
		await pause(1_000);
		const bar = await call("openBar", interval);
		await call("trade", "HYPE", interval, bar, CLOSED);
		await call("setMarket", "HYPE");
		await subscribed("HYPE", interval);
		await closeBar(barMs);
		await call("trade", "HYPE", interval, bar + barMs, SECOND);
		await shows("the next trade brings the first one with it", [bar, bar + barMs], [CLOSED, SECOND], 2);
		await pause(3_000);
		const asked = (await call("requests")).filter((request) => request === `HYPE ${interval}`).length;
		check(asked === 3, "the market is asked about once more", asked);
		await hasNoError("no error covers the chart");
	};
}

// A new language builds the chart again with its saved studies and drawings, and its first load then fails.
function leaveAfterFailedRebuild(leavesAt) {
	return async (chart) => {
		const { addWork, call, failed, hasNoError, keepsWork, loaded } = chart;
		await addWork();
		await call("setFailing", { coin: "BTC" });
		await call("setLocale", "zh");
		await failed(1);
		await leavesAt(chart);
		await call("setMarket", "HYPE");
		await loaded("HYPE", "1");
		await hasNoError("no error covers the other market");
		await call("setFailing");
		await call("setMarket", "BTC");
		await loaded("BTC", "1");
		await keepsWork(2);
	};
}

const scenarios = {
	"a bar closes during a first load": async ({ call, closeBar, loaded, requested, shows }) => {
		await call("setHeld", { interval: "3m" });
		await call("setResolution", "3");
		await requested("BTC 3m");
		const bar = await call("openBar", "3m");
		await call("trade", "BTC", "3m", bar, CLOSED);
		await closeBar(3 * MINUTE);
		await call("release");
		await loaded("BTC", "3");
		await call("trade", "BTC", "3m", bar + 3 * MINUTE, SECOND);
		await shows("the closed bar has its final values", [bar, bar + 3 * MINUTE], [CLOSED, SECOND]);
	},

	"a bar closes while the chart recovers from a reconnect": async ({ call, closeBar, loaded, sends, shows }) => {
		const { size } = await loaded("BTC", "1");
		const bar = await call("openBar", "1m");
		await call("trade", "BTC", "1m", bar, OPEN);
		await shows("the open bar follows the stream", [bar], [OPEN]);
		await call("setHeld", { interval: "1m" });
		await sends("the reconnect asks for the missing bars", () => call("reconnect"));
		await call("trade", "BTC", "1m", bar, CLOSED);
		await closeBar();
		await call("trade", "BTC", "1m", bar + MINUTE, SECOND_OPEN);
		await call("release");
		await shows("both bars are right without another trade", [bar, bar + MINUTE], [CLOSED, SECOND_OPEN], size);
		await call("trade", "BTC", "1m", bar + MINUTE, SECOND);
		await shows("the stream goes on and no loaded bar is lost", [bar, bar + MINUTE], [CLOSED, SECOND], size);
	},

	"the first trade of a market comes during an outage on a daily chart": async (chart) => {
		const { call, hasNoError, requested, sends, showsNewest, subscribed } = chart;
		await call("setUntraded", "HYPE", 0);
		await call("setResolution", "1D");
		await requested("BTC 1d");
		await call("setMarket", "HYPE");
		await subscribed("HYPE", "1d");
		await sends("the reconnect asks for the market's first trades", () => call("reconnect"));
		await pause(3_000);
		const asked = (await call("requests")).filter((request) => request === "HYPE 1d").length;
		check(asked === 3, "a market that stays empty is asked about once per reconnect", asked);
		const today = await call("openBar", "1d");
		await call("setOffline", true);
		await call("trade", "HYPE", "1d", today, CLOSED);
		await call("setOffline", false);
		await call("reconnect");
		await showsNewest("the first candle is there without another trade", today, CLOSED);
		await hasNoError("no error covers the chart");
	},

	"a quiet market trades again while its newest candles load": async (chart) => {
		const { call, closeBar, requested, showsNewest } = chart;
		const bar = await call("openBar", "1m");
		await call("setUntraded", "HYPE", bar - 1_000 * MINUTE);
		await call("setHeld", { coin: "HYPE" });
		await call("setMarket", "HYPE");
		await requested("HYPE 1m");
		await closeBar();
		await call("trade", "HYPE", "1m", bar + MINUTE, CLOSED);
		await call("release");
		await showsNewest("the trade is there without another one", bar + MINUTE, CLOSED);
	},

	"a market without candles is left while it loads and trades before the return": async (chart) => {
		const { advance, call, hasNoError, loaded, requested, shows } = chart;
		await call("setUntraded", "HYPE", 0);
		await call("setHeld", { coin: "HYPE" });
		await call("setMarket", "HYPE");
		await requested("HYPE 1m");
		await call("setMarket", "BTC");
		await loaded("BTC", "1");
		await call("release");
		await pause(1_000);
		await advance(10 * MINUTE);
		const bar = await call("openBar", "1m");
		await call("trade", "HYPE", "1m", bar - MINUTE, CLOSED);
		await call("trade", "HYPE", "1m", bar, SECOND);
		await call("setMarket", "HYPE");
		await shows("the trades are there without another one", [bar - MINUTE, bar], [CLOSED, SECOND], 2);
		await pause(3_000);
		const asked = (await call("requests")).filter((request) => request === "HYPE 1m").length;
		check(asked === 3, "the market is asked about once more", asked);
		await hasNoError("no error covers the chart");
	},

	"a market trades first between its empty load and a quick return": returnSoonAfterEmptyLoad("1", "1m", MINUTE),

	"a market trades first between its empty daily load and a quick return": returnSoonAfterEmptyLoad("1D", "1d", DAY),

	"the language changes while a daily chart loads": async (chart) => {
		const { advance, call, requested, shows } = chart;
		await call("setHeld", { interval: "1d" });
		await call("setResolution", "1D");
		await requested("BTC 1d");
		const today = await call("openBar", "1d");
		await call("trade", "BTC", "1d", today, CLOSED);
		await advance(7_000);
		await call("setLocale", "zh");
		await until(
			"the chart is built again",
			() => call("countWidgets"),
			(widgets) => widgets === 2,
		);
		await pause(3_000);
		const asked = (await call("requests")).filter((request) => request === "BTC 1d").length;
		check(asked === 1, "the new chart waits for the same answer", asked);
		await call("release");
		await shows("the trade is there without another one", [today], [CLOSED]);
	},

	"a second reconnect follows while the chart still repairs the first": async (chart) => {
		const { call, closeBar, loaded, sends, shows } = chart;
		const { size } = await loaded("BTC", "1");
		const bar = await call("openBar", "1m");
		await call("trade", "BTC", "1m", bar, OPEN);
		await shows("the open bar follows the stream", [bar], [OPEN]);
		await call("setHeld", { interval: "1m" });
		await sends("the first reconnect asks for the missing bars", () => call("reconnect"));
		await call("setOffline", true);
		await call("trade", "BTC", "1m", bar, CLOSED);
		await closeBar();
		await call("trade", "BTC", "1m", bar + MINUTE, SECOND);
		await call("setOffline", false);
		await sends("the second reconnect asks again", () => call("reconnect"));
		await call("release");
		await shows("both bars are right without another trade", [bar, bar + MINUTE], [CLOSED, SECOND], size);
	},

	"a month closes during an outage on a monthly chart": async ({ advance, call, page, sends }) => {
		const months = await page.evaluate(() => {
			const now = new Date();
			return [0, 1].map((ahead) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + ahead, 1));
		});
		const today = await call("openBar", "1d");
		await call("setResolution", "1M");
		const shows = (step, times, candles) =>
			until(
				step,
				() => call("readBars", times),
				(bars) => bars.newest === times.at(-1) && JSON.stringify(bars.candles) === JSON.stringify(candles),
			);
		const daysSoFar = (today - months[0]) / DAY + 1;
		await shows("the month is open", [months[0]], [[...QUIET.slice(0, 4), daysSoFar * 5]]);
		await call("setOffline", true);
		await call("trade", "BTC", "1d", today, CLOSED);
		await advance(months[1] - today + 2 * DAY);
		await call("setOffline", false);
		await sends("the reconnect asks for the missing days", () => call("reconnect"));
		const daysInMonth = (months[1] - months[0]) / DAY;
		const opened = daysSoFar === 1 ? CLOSED[0] : QUIET[0];
		const closed = daysSoFar === daysInMonth ? CLOSED[3] : QUIET[3];
		const month = [opened, CLOSED[1], 59_998, closed, (daysInMonth - 1) * 5 + CLOSED[4]];
		const nextMonth = [...QUIET.slice(0, 4), 3 * 5];
		await shows("the closed month and the open one are right", months, [month, nextMonth]);
	},

	"bars close during an outage while another market is open for a few seconds": async (chart) => {
		const { call, closeBar, loaded, shows } = chart;
		const bar = await call("openBar", "1m");
		await call("trade", "BTC", "1m", bar, OPEN);
		await shows("the open bar follows the stream", [bar], [OPEN]);
		const leftAt = Date.now();
		await call("setMarket", "HYPE");
		await loaded("HYPE", "1");
		await call("setOffline", true);
		await call("trade", "BTC", "1m", bar, CLOSED);
		await closeBar();
		await call("trade", "BTC", "1m", bar + MINUTE, SECOND);
		await closeBar();
		await call("trade", "BTC", "1m", bar + 2 * MINUTE, THIRD_OPEN);
		await call("setOffline", false);
		await call("reconnect");
		await pause(500);
		await call("setMarket", "BTC");
		check(Date.now() - leftAt < 10_000, "the library still holds the market's series", Date.now() - leftAt);
		await loaded("BTC", "1", 180);
		const times = [bar, bar + MINUTE, bar + 2 * MINUTE];
		await shows("the market returns with every bar without another trade", times, [CLOSED, SECOND, THIRD_OPEN]);
		await call("trade", "BTC", "1m", bar + 2 * MINUTE, THIRD);
		await shows("the stream goes on", times, [CLOSED, SECOND, THIRD]);
	},

	"the stream outlives the library's series and the connection is replaced during the reload": async (chart) => {
		const { call, closeBar, loaded, sends, shows } = chart;
		const bar = await call("openBar", "1m");
		await call("trade", "BTC", "1m", bar, OPEN);
		await shows("the open bar follows the stream", [bar], [OPEN]);
		await call("setMarket", "HYPE");
		// The library releases a series 10 s after it is left, and the store keeps its stream for 5 s more.
		await pause(12_000);
		await call("setHeld", { coin: "BTC" });
		await sends("the return loads the market again", () => call("setMarket", "BTC"));
		await call("setOffline", true);
		await call("trade", "BTC", "1m", bar, CLOSED);
		await closeBar();
		await call("setOffline", false);
		await call("reconnect");
		await call("release");
		await loaded("BTC", "1");
		await shows("the closed bar is right without another trade", [bar, bar + MINUTE], [CLOSED, QUIET]);
		await call("trade", "BTC", "1m", bar + MINUTE, SECOND);
		await shows("the stream goes on", [bar, bar + MINUTE], [CLOSED, SECOND]);
	},

	"an interval is left while it loads and opened again 3 hours later": async (chart) => {
		const { advance, call, loaded, requested, shows } = chart;
		await call("setHeld", { interval: "15m" });
		await call("setResolution", "15");
		await requested("BTC 15m");
		await call("setResolution", "1");
		await loaded("BTC", "1");
		await call("release");
		await pause(500);
		await advance(180 * MINUTE);
		await call("setResolution", "15");
		await loaded("BTC", "15");
		const bar = await call("openBar", "15m");
		await call("trade", "BTC", "15m", bar, OPEN);
		await shows("the three hours are there", [bar - 15 * MINUTE, bar], [QUIET, OPEN]);
	},

	"two indicators share daily data on a 1 hour chart and one is removed": async (chart) => {
		const { call, closeBar, loaded, requested, shows } = chart;
		const showHighs = (step, highs) =>
			until(
				step,
				() => call("readYearHighs"),
				(values) => JSON.stringify(values) === JSON.stringify(highs),
			);
		await call("setResolution", "60");
		await loaded("BTC", "60");
		await call("addYearHigh");
		await requested("BTC 1d");
		await showHighs("the indicator has the highest daily close", [QUIET[3]]);
		await call("addYearHigh");
		await showHighs("both indicators have it", [QUIET[3], QUIET[3]]);
		await call("removeYearHigh");
		const today = await call("openBar", "1d");
		await closeBar(DAY);
		await call("trade", "BTC", "1d", today + DAY, CLOSED);
		await showHighs("the other one follows the next day", [CLOSED[3]]);
		await call("setResolution", "1D");
		await shows("the daily chart has the same candles", [today, today + DAY], [QUIET, CLOSED]);
	},

	// The wheel takes the path of a user who scrolls; setVisibleRange asks for its range even while an indicator waits.
	"an indicator's daily data fails at first and the chart scrolls back": async (chart) => {
		const { call, failed, loaded, scrollsPast } = chart;
		await call("setResolution", "60");
		const { size } = await loaded("BTC", "60");
		await call("setFailing", { interval: "1d" });
		await call("addYearHigh");
		await failed(1);
		const older = await scrollsPast("60", size);
		await call("setFailing");
		const oldest = await scrollsPast("60", older.size);
		await scrollsPast("60", oldest.size);
		await until(
			"the indicator has the highest daily close",
			() => call("readYearHighs"),
			(values) => JSON.stringify(values) === JSON.stringify([QUIET[3]]),
		);
	},

	"the device clock is twelve hours slow": async ({ call, closeBar, hasNoError, loaded, shows }) => {
		await call("setDeviceLead", -720 * MINUTE);
		await call("setMarket", "HYPE");
		const { size } = await loaded("HYPE", "1");
		const bar = await call("openBar", "1m");
		await call("trade", "HYPE", "1m", bar, CLOSED);
		await shows("the next trade brings the twelve hours", [bar - MINUTE, bar], [QUIET_HYPE, CLOSED], size + 700);
		const asked = (await call("requests")).length;
		await closeBar();
		await call("trade", "HYPE", "1m", bar + MINUTE, SECOND);
		await shows("the stream goes on", [bar, bar + MINUTE], [CLOSED, SECOND], size + 700);
		await pause(5_000);
		check((await call("requests")).length === asked, "nothing is loaded again", await call("requests"));
		await hasNoError("no error covers the chart");
	},

	"a slow device clock and an outage longer than one snapshot": async (chart) => {
		const { advance, call, hasNoError, showsNewest } = chart;
		await call("setDeviceLead", -20 * MINUTE);
		await call("setOffline", true);
		await advance(5_020 * MINUTE);
		await call("setOffline", false);
		await call("reconnect");
		await showsNewest("the newest candle is there without a trade", await call("openBar", "1m"), QUIET);
		await hasNoError("no error covers the chart");
	},

	"a slow device opens a market again before the repair of its last visit is answered": async (chart) => {
		const { call, hasNoError, loaded, sends, showsNewest } = chart;
		await call("setDeviceLead", -20 * MINUTE);
		await call("setMarket", "HYPE");
		await loaded("HYPE", "1");
		// The library still holds the market it left, and releases it 10 s after that.
		await pause(6_000);
		await call("setHeld", { coin: "BTC" });
		await sends("the reconnect asks for the missing bars", () => call("reconnect"));
		await pause(6_000);
		await call("setHeld");
		await sends("the return loads the market again", () => call("setMarket", "BTC"));
		const { newest } = await loaded("BTC", "1");
		const bar = await call("openBar", "1m");
		check(newest < bar - 15 * MINUTE, "the slow device ends its load too early", { newest, bar });
		await call("release");
		await showsNewest("the newest candle is there without a trade", bar, QUIET);
		await hasNoError("no error covers the chart");
	},

	"a second reconnect is answered with an older reading than the stream gave": async (chart) => {
		const { call, closeBar, hasNoError, sends, shows } = chart;
		const bar = await call("openBar", "1m");
		await closeBar();
		await call("setHeld", { coin: "BTC" });
		await sends("the reconnect asks for the missing bars", () => call("reconnect"));
		await call("trade", "BTC", "1m", bar + MINUTE, SECOND);
		// No frame brings this: only the snapshot falls behind the stream.
		await call("setOffline", true);
		await call("trade", "BTC", "1m", bar + MINUTE, SECOND_OPEN);
		await call("setOffline", false);
		await call("setHeld");
		await sends("the second reconnect asks again", () => call("reconnect"));
		await call("release");
		await pause(1_000);
		await shows("the candle stays as the stream gave it", [bar, bar + MINUTE], [QUIET, SECOND]);
		await closeBar();
		await call("trade", "BTC", "1m", bar + 2 * MINUTE, THIRD);
		await shows("the stream goes on", [bar + MINUTE, bar + 2 * MINUTE], [SECOND, THIRD]);
		await hasNoError("no error covers the chart");
	},

	"the stream takes volume back before the answer to the reconnect comes": async (chart) => {
		const { call, closeBar, hasNoError, sends, shows } = chart;
		const bar = await call("openBar", "1m");
		await call("setHeld", { coin: "BTC" });
		await call("setOffline", true);
		await call("trade", "BTC", "1m", bar, CLOSED);
		await call("setOffline", false);
		await sends("the reconnect asks for the missing bars", () => call("reconnect"));
		await call("trade", "BTC", "1m", bar, CLOSED);
		await call("trade", "BTC", "1m", bar, CORRECTED);
		await call("release");
		await pause(1_000);
		await shows("the candle stays as the stream corrected it", [bar], [CORRECTED]);
		await closeBar();
		await call("trade", "BTC", "1m", bar + MINUTE, SECOND);
		await shows("the stream goes on", [bar, bar + MINUTE], [CORRECTED, SECOND]);
		await hasNoError("no error covers the chart");
	},

	"the answer to a reconnect is a moment ahead of the stream": async (chart) => {
		const { call, hasNoError, sends, shows } = chart;
		const bar = await call("openBar", "1m");
		await call("setHeld", { coin: "BTC" });
		await call("setOffline", true);
		await call("trade", "BTC", "1m", bar, CLOSED);
		await call("setOffline", false);
		await sends("the reconnect asks for the missing bars", () => call("reconnect"));
		await call("trade", "BTC", "1m", bar, OPEN);
		const asked = (await call("requests")).length;
		await call("release");
		await shows("the chart takes the answer", [bar], [CLOSED]);
		await pause(1_000);
		const askedNow = (await call("requests")).length;
		check(askedNow === asked, "nothing is asked for again", askedNow - asked);
		await hasNoError("no error covers the chart");
	},

	"the chart is built again without candles and another market is picked": leaveAfterFailedRebuild(() => pause(500)),

	"the chart is built again without candles and another market is picked after the error": leaveAfterFailedRebuild(
		({ page }) => page.getByRole("alert").waitFor({ timeout: ERROR_TIMEOUT_MS }),
	),

	"another market is picked before the first load of a rebuilt chart is answered": async (chart) => {
		const { addWork, call, keepsWork, loadedToNow, sends } = chart;
		await addWork();
		await call("setHeld", { coin: "BTC" });
		await sends("the new chart asks for its history", () => call("setLocale", "zh"));
		const pickedAt = Date.now();
		await call("setMarket", "HYPE");
		await loadedToNow("HYPE", "1");
		check(Date.now() - pickedAt < 5_000, "the other market does not wait for the first one", Date.now() - pickedAt);
		await call("release");
		await call("setMarket", "BTC");
		await loadedToNow("BTC", "1");
		await keepsWork(2);
	},

	"a market is left and picked again while a rebuilt chart loads and is not shown": async (chart) => {
		const { addWork, call, keepsWork, loadedToNow, sends } = chart;
		await addWork();
		await call("setHeld", { coin: "BTC" });
		await sends("the new chart asks for its history", () => call("setLocale", "zh"));
		await call("setActive", false);
		await call("setMarket", "HYPE");
		await pause(1_500);
		await call("setMarket", "BTC");
		await call("release");
		await pause(500);
		await call("setActive", true);
		await loadedToNow("BTC", "1");
		await keepsWork(2);
	},

	"a market is left and picked again while it is repaired after 510 bars and not shown": async (chart) => {
		const { addWork, advance, call, keepsWork, loadedToNow, sends } = chart;
		await addWork();
		await call("setOffline", true);
		await advance(510 * MINUTE);
		await call("setOffline", false);
		await call("setHeld", { coin: "BTC" });
		await sends("the reconnect asks for the missing bars", () => call("reconnect"));
		await call("setActive", false);
		await call("setMarket", "HYPE");
		await pause(500);
		await call("release");
		await pause(500);
		await call("setMarket", "BTC");
		await call("setActive", true);
		await loadedToNow("BTC", "1");
		await keepsWork();
	},

	"the line of a position follows the candles of a load that kept failing": async (chart) => {
		const { call, loaded } = chart;
		await call("setPositionLine", QUIET_HYPE[3]);
		await call("setFailing", { coin: "HYPE" });
		await call("setMarket", "HYPE");
		await pause(9_000);
		await call("setFailing");
		await loaded("HYPE", "1");
		await until(
			"the line is drawn",
			() => call("countWork"),
			([, drawings]) => drawings === 1,
			3_000,
		);
	},

	// On one minute the library always lacks one bar after a first load, and draws nothing until it has an answer for it.
	"the line of a position follows the candles when the bar a first load lacks never comes": async (chart) => {
		const { call, hasNoError, loaded } = chart;
		await call("setPositionLine", QUIET_HYPE[3]);
		await call("setFailing", { coin: "HYPE", older: true });
		await call("setMarket", "HYPE");
		await until(
			"the candles of the first load are drawn",
			() => call("readBars"),
			({ market, size }) => market === "HYPE" && size > 0,
			ERROR_TIMEOUT_MS,
		);
		await until(
			"the line is drawn",
			() => call("countWork"),
			([, drawings]) => drawings === 1,
			1_500,
		);
		await call("setFailing");
		await loaded("HYPE", "1");
		await hasNoError("no error covers the chart");
	},

	"Retry is pressed just after the page came back and failed again": async (chart) => {
		const { addWork, call, failed, hasNoError, keepsWork, loaded, page, retry } = chart;
		await addWork();
		await call("setFailing", { coin: "HYPE" });
		await call("setMarket", "HYPE");
		await page.getByRole("alert").waitFor({ timeout: ERROR_TIMEOUT_MS });
		const failures = await call("failures");
		await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
		await failed(failures + 1);
		await call("setFailing");
		const asked = (await call("requests")).length;
		await retry();
		await loaded("HYPE", "1");
		await pause(4_000);
		const requests = (await call("requests")).slice(asked);
		check(requests.every((request) => request === "HYPE 1m") && requests.length <= 2, "nothing loads twice", requests);
		await hasNoError("the error is gone");
		await call("setMarket", "BTC");
		await loaded("BTC", "1");
		await keepsWork();
	},

	"a market whose first load failed loads on return": async (chart) => {
		const { addWork, call, failed, keepsWork, loaded } = chart;
		await addWork();
		await call("setFailing", { coin: "HYPE" });
		await call("setMarket", "HYPE");
		await failed(1);
		await call("setMarket", "BTC");
		await loaded("BTC", "1");
		await call("setFailing");
		await call("setMarket", "HYPE");
		await loaded("HYPE", "1");
		await call("setMarket", "BTC");
		await loaded("BTC", "1");
		await keepsWork();
	},

	"a failed first load is sent again three hours later": async (chart) => {
		const { addWork, advance, call, hasNoError, keepsWork, loadedToNow, page, retry } = chart;
		await addWork();
		await call("setFailing", { coin: "HYPE" });
		await call("setMarket", "HYPE");
		await page.getByRole("alert").waitFor({ timeout: ERROR_TIMEOUT_MS });
		await advance(180 * MINUTE);
		await call("setFailing");
		await retry();
		await loadedToNow("HYPE", "1");
		await hasNoError("the error is gone");
		await call("setMarket", "BTC");
		await loadedToNow("BTC", "1");
		await keepsWork();
	},

	"the reload after an outage of 510 bars fails for good": async (chart) => {
		const { addWork, advance, call, hasNoError, keepsWork, loadedToNow, retry, sends } = chart;
		await addWork();
		await call("setOffline", true);
		await advance(510 * MINUTE);
		await call("setOffline", false);
		await call("setHeld", { coin: "BTC" });
		await sends("the reconnect asks for the missing bars", () => call("reconnect"));
		await call("setFailing", { coin: "BTC" });
		await call("release");
		await chart.page.getByRole("alert").waitFor({ timeout: ERROR_TIMEOUT_MS });
		await call("setFailing");
		await retry();
		await loadedToNow("BTC", "1");
		await hasNoError("the error is gone");
		await keepsWork();
	},

	"Retry loads the market and keeps studies and drawings": async (chart) => {
		const { addWork, call, hasNoError, keepsWork, loaded, retry } = chart;
		await addWork();
		await call("setFailing", { coin: "HYPE" });
		await call("setMarket", "HYPE");
		await chart.page.getByRole("alert").waitFor({ timeout: ERROR_TIMEOUT_MS });
		await call("setFailing");
		await retry();
		await loaded("HYPE", "1");
		await hasNoError("the error is gone");
		await call("setMarket", "BTC");
		await loaded("BTC", "1");
		await keepsWork();
	},

	"older history fails for good": async ({ call, hasNoError, loaded, requested, shows }) => {
		await call("setHeld", { interval: "15m" });
		await call("setResolution", "15");
		await requested("BTC 15m");
		await call("setResolution", "1");
		await loaded("BTC", "1");
		await call("release");
		await call("setResolution", "15");
		const { size } = await loaded("BTC", "15");
		await call("setFailing", { older: true });
		await call("scrollBack", 400);
		// Recovery retries after 2, 5 and 10 s before it gives up.
		await pause(20_000);
		await hasNoError("no error covers the loaded chart");
		const bar = await call("openBar", "15m");
		await call("trade", "BTC", "15m", bar, OPEN);
		await shows("live bars go on over the loaded ones", [bar], [OPEN], size);
	},

	"a first load fails for good while older history of another market is parked": async (chart) => {
		const { call, failed, hasNoError, loaded, page, retry } = chart;
		await call("setFailing", { older: true });
		await call("scrollBack", 40);
		await failed(1);
		await call("setFailing", { older: true }, { coin: "HYPE" });
		await call("setMarket", "HYPE");
		await page.getByRole("alert").waitFor({ timeout: ERROR_TIMEOUT_MS });
		await call("setFailing");
		await retry();
		await loaded("HYPE", "1");
		await hasNoError("the error is gone");
		await call("setMarket", "BTC");
		await loaded("BTC", "1");
		await hasNoError("the first market is healthy");
	},
};

async function run(scenario, play) {
	const outsideRequests = [];
	const startedAt = Date.now();
	const report = (failure) => ({
		scenario,
		ok: failure === undefined,
		seconds: Math.round((Date.now() - startedAt) / 1000),
		...(failure === undefined ? {} : { failure: String(failure.message).slice(0, 600) }),
	});
	try {
		const chart = await openChart(outsideRequests);
		await play(chart);
		check(outsideRequests.length === 0, "nothing beyond loopback is requested", outsideRequests);
		return report();
	} catch (error) {
		return report(error);
	}
}

const queue = Object.entries(scenarios).filter(([name]) => name.includes(only));
const results = [];
async function work() {
	for (let next = queue.shift(); next; next = queue.shift()) results.push(await run(...next));
}
await Promise.all(Array.from({ length: PARALLEL_PAGES }, work));
await browser.close();
await server.close();
const ok = results.length > 0 && results.every((result) => result.ok);
console.log(JSON.stringify({ ok, engine, results }, null, 2));
process.exitCode = ok ? 0 : 1;
