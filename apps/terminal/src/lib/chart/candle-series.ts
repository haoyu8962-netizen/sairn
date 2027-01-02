import type { Bar } from "@/types/charting_library";

const RETRY_MS = 5_000;
const BEHIND_RETRY_MS = 1_000;
const LOAD_FRESH_MS = 5_000;
const MAX_CATCH_UP_BARS = 500;
const LIBRARY_FIRST_LOAD_LEAD_MS = 60_000;

interface Options {
	canRequest: () => boolean;
	fetchFrom: (time: number) => Promise<Bar[]>;
	// The time of the newest bar that the exchange has shown. It outlives the series: a device behind the exchange
	// ends its next load too early, and only this tells. An answer that comes too late to be used calls `resume`, that of
	// the series opened last, which may have to fetch the bar itself.
	seen?: { time: number; resume?: () => void };
}

export type CandleSeries = ReturnType<typeof createCandleSeries>;

// The library can replace its newest bar and append newer ones, nothing else. A stream may therefore open a new
// bar only after one of its frames has confirmed the newest bar the library holds; until then the bars in between
// come from a snapshot that starts at that bar. A series whose history came back empty holds no bar at all: its first
// frame confirms nothing, and its snapshot starts at the beginning.
export function createCandleSeries({ canRequest, fetchFrom, seen = { time: 0 } }: Options) {
	let last: Bar | undefined;
	let loadedAt: number | undefined;
	let ahead: Bar | undefined;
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
		ahead = undefined;
		behindDelayMs = BEHIND_RETRY_MS;
	};
	const deliver = (bar: Bar) => {
		if (!confirmed && last?.time === bar.time && (bar.volume ?? 0) < (last.volume ?? 0)) return;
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
	const isBehind = () => sink !== undefined && loadedAt !== undefined && seen.time > (last?.time ?? 0);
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
		requested = current;
		fetchFrom(from ?? 0).then(
			(bars) => {
				const newest = bars.at(-1);
				seen.time = Math.max(seen.time, newest?.time ?? 0);
				if (attempt !== current) {
					seen.resume?.();
					return;
				}
				// The library ends a full reload one minute after the device's present, which may lie behind the exchange's. To
				// close a gap the reload has to reach the first bar after it. To spare the library a long list it has to reach
				// the newest bar, or the same list would follow every reload.
				const isCutOff = bars[0]?.time !== (from ?? bars[0]?.time);
				const wanted = isCutOff ? bars[0] : newest;
				const isReachable = wanted !== undefined && wanted.time < Date.now() + LIBRARY_FIRST_LOAD_LEAD_MS;
				if (isReachable && (isCutOff || bars.length > MAX_CATCH_UP_BARS)) {
					settle();
					isReloadDue = true;
					reload();
					return;
				}
				for (const bar of bars) deliver(bar);
				if (seen.time > (newest?.time ?? 0)) {
					retry(behindDelayMs);
					behindDelayMs = Math.min(behindDelayMs * 2, RETRY_MS);
					return;
				}
				const waiting = ahead;
				settle();
				if (waiting) push(waiting);
			},
			() => {
				if (attempt === current) retry(RETRY_MS);
			},
		);
	}

	function push(bar: Bar) {
		seen.time = Math.max(seen.time, bar.time);
		if (isReloadDue || (last && bar.time < last.time)) return;
		if (!confirmed && loadedAt !== undefined && bar.time > (last?.time ?? 0)) {
			ahead = bar;
			if (!stale) catchUp();
			return;
		}
		if (!confirmed) settle();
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
			ahead = undefined;
			catchUp();
		},
		load: (bar: Bar | undefined, sentAt: number) => {
			if (last) return;
			last = bar;
			seen.time = Math.max(seen.time, bar?.time ?? 0);
			loadedAt = sentAt;
		},
		open: (onBar: (bar: Bar) => void, onReload: () => void) => {
			sink = { onBar, onReload };
			seen.resume = resume;
			if (isReloadDue) setTimeout(reload, 0);
			if (isReloadDue || loadedAt === undefined) return;
			if (stale || isBehind() || Date.now() - loadedAt > LOAD_FRESH_MS) catchUp();
		},
		push,
		// For a load that failed and was answered without candles all the same.
		reloadOnceOpen: () => {
			isReloadDue = true;
		},
		resume,
	};
}
