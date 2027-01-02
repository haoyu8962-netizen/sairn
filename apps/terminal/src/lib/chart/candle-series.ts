import type { Bar } from "@/types/charting_library";

const RETRY_MS = 5_000;
const BEHIND_RETRY_MS = 1_000;
const LOAD_FRESH_MS = 5_000;
const MAX_CATCH_UP_BARS = 500;
const LIBRARY_FIRST_LOAD_LEAD_MS = 60_000;

interface Options {
	canRequest: () => boolean;
	fetchFrom: (time: number) => Promise<Bar[]>;
	// The newest bar that the exchange has shown. It outlives the series: a device behind the exchange ends its next load
	// too early, and a snapshot may be older than a frame; only this tells. `corrected` is the last frame that took volume
	// back. An answer that comes too late to be used calls `resume`, that of the series opened last, which may have to
	// fetch the bar itself.
	seen?: { bar?: Bar; corrected?: Bar; resume?: () => void };
}

export type CandleSeries = ReturnType<typeof createCandleSeries>;

// Only the volume tells which of two readings of one bar is the later one.
function isNewer(bar: Bar | undefined, than: Bar | undefined) {
	if (bar?.time !== than?.time) return (bar?.time ?? 0) > (than?.time ?? 0);
	return (bar?.volume ?? 0) > (than?.volume ?? 0);
}

// The library can replace its newest bar and append newer ones, nothing else. A stream may therefore open a new
// bar only after one of its frames has confirmed the newest bar the library holds; until then the bars in between
// come from a snapshot that starts at that bar. A series whose history came back empty holds no bar at all: its first
// frame confirms nothing, and its snapshot starts at the beginning.
export function createCandleSeries({ canRequest, fetchFrom, seen = {} }: Options) {
	let last: Bar | undefined;
	let loadedAt: number | undefined;
	let isAhead = false;
	let confirmed = false;
	let stale = false;
	let attempt = 0;
	let requested: number | undefined;
	let isReloadDue = false;
	let behindDelayMs = BEHIND_RETRY_MS;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let sink: { onBar: (bar: Bar) => void; onReload: () => void } | undefined;

	const settle = () => {
		clearTimeout(timer);
		timer = undefined;
		attempt += 1;
		stale = false;
		isAhead = false;
		behindDelayMs = BEHIND_RETRY_MS;
	};
	const deliver = (bar: Bar) => {
		if (!confirmed && isNewer(last, bar)) return;
		last = bar;
		// The library keeps the bar before it hands it to an indicator that may throw, and the next bars still follow.
		try {
			sink?.onBar({ ...bar });
		} catch (error) {
			globalThis.reportError?.(error);
		}
	};
	const retry = (delayMs: number) => {
		timer = setTimeout(catchUp, delayMs);
	};
	const reload = () => {
		if (!isReloadDue || !sink || !canRequest()) return;
		isReloadDue = false;
		sink.onReload();
	};
	const see = (bar: Bar | undefined) => {
		if (bar && !isNewer(seen.bar, bar)) seen.bar = bar;
	};
	const isBehind = () => sink !== undefined && loadedAt !== undefined && isNewer(seen.bar, last);
	const resume = () => {
		if (isReloadDue) reload();
		else if ((stale || isBehind()) && timer === undefined && requested !== attempt) {
			confirmed = false;
			catchUp();
		}
	};

	function catchUp() {
		clearTimeout(timer);
		timer = undefined;
		stale = true;
		attempt += 1;
		if (!sink || !canRequest()) return;
		const from = last?.time;
		const current = attempt;
		const { corrected } = seen;
		requested = current;
		fetchFrom(from ?? 0).then(
			(bars) => {
				const newest = bars.at(-1);
				const isCutOff = from !== undefined && bars[0]?.time !== from;
				// What was asked for before a correction may show the volume it took back.
				if (corrected === seen.corrected || newest?.time !== seen.bar?.time) see(newest);
				if (attempt !== current) {
					// A frame came first, and the answer may be a moment ahead of it. To ask for the same again would repeat with
					// every trade of a busy market.
					if (confirmed && !isCutOff && corrected === seen.corrected) {
						for (const bar of bars) if (isNewer(bar, last)) deliver(bar);
					}
					seen.resume?.();
					return;
				}
				// The library ends a full reload one minute after the device's present, which may lie behind the exchange's. To
				// close a gap the reload has to reach the first bar after it. To spare the library a long list it has to reach
				// the newest bar, or the same list would follow every reload.
				const wanted = isCutOff ? bars[0] : newest;
				const isReachable = wanted && wanted.time < Date.now() + LIBRARY_FIRST_LOAD_LEAD_MS;
				if (isReachable && (isCutOff || bars.length > MAX_CATCH_UP_BARS)) {
					settle();
					isReloadDue = true;
					reload();
					return;
				}
				for (const bar of bars) deliver(bar);
				if ((seen.bar?.time ?? 0) > (newest?.time ?? 0)) {
					retry(behindDelayMs);
					behindDelayMs = Math.min(behindDelayMs * 2, RETRY_MS);
					return;
				}
				confirmed ||= isAhead;
				settle();
				if (seen.bar && isBehind()) deliver(seen.bar);
			},
			() => {
				if (attempt === current) retry(RETRY_MS);
			},
		);
	}

	function push(bar: Bar) {
		see(bar);
		if (isReloadDue || (last && bar.time < last.time)) return;
		if (!confirmed && loadedAt !== undefined && bar.time > (last?.time ?? 0)) {
			isAhead = true;
			if (!stale) catchUp();
			return;
		}
		if (!confirmed) settle();
		else if (seen.bar !== bar) seen.bar = seen.corrected = bar;
		deliver(bar);
		confirmed = true;
	}

	return {
		close: () => {
			settle();
			sink = undefined;
		},
		interrupt: () => {
			confirmed = false;
			isAhead = false;
			catchUp();
		},
		load: (bar: Bar | undefined, sentAt: number) => {
			if (last) return;
			last = bar;
			see(bar);
			loadedAt = sentAt;
		},
		open: (onBar: (bar: Bar) => void, onReload: () => void) => {
			sink = { onBar, onReload };
			seen.resume = resume;
			if (isReloadDue) setTimeout(reload, 0);
			else if (loadedAt !== undefined && (stale || isBehind() || Date.now() - loadedAt > LOAD_FRESH_MS)) catchUp();
		},
		push,
		// For a load that failed and was answered without candles all the same.
		reloadOnceOpen: () => {
			isReloadDue = true;
		},
		resume,
	};
}
