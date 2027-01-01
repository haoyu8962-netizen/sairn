import type { Bar } from "@/types/charting_library";

const RETRY_MS = 5_000;
const BEHIND_RETRY_MS = 1_000;
const LOAD_FRESH_MS = 5_000;
const MAX_CATCH_UP_BARS = 500;

interface Options {
	barMs: number;
	canRequest: () => boolean;
	fetchFrom: (time: number) => Promise<Bar[]>;
}

export type CandleSeries = ReturnType<typeof createCandleSeries>;

// The library can replace its newest bar and append newer ones, nothing else. A stream may therefore open a new
// bar only after one of its frames has confirmed the newest bar the library holds; until then the bars in between
// come from a snapshot that starts at that bar. A series whose history came back empty has no bar to start from: it is
// complete only up to the bar that was open at its request, and a later first frame loads it again.
export function createCandleSeries({ barMs, canRequest, fetchFrom }: Options) {
	let last: Bar | undefined;
	let loadedAt = 0;
	let emptyUntil = Number.POSITIVE_INFINITY;
	let ahead: Bar | undefined;
	let seenTime = 0;
	let confirmed = false;
	let stale = false;
	let attempt = 0;
	let requested = 0;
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
		sink?.onBar({ ...bar });
	};
	const retry = (delayMs: number) => {
		timer = setTimeout(catchUp, delayMs);
	};

	function catchUp() {
		clearTimeout(timer);
		timer = undefined;
		stale = true;
		attempt += 1;
		if (!sink || !canRequest()) return;
		if (!last) {
			settle();
			sink.onReload();
			return;
		}
		const from = last.time;
		const current = attempt;
		requested = current;
		fetchFrom(from).then(
			(bars) => {
				if (attempt !== current) return;
				const newest = bars.at(-1);
				if (newest && (bars[0].time !== from || bars.length > MAX_CATCH_UP_BARS)) {
					settle();
					sink?.onReload();
					return;
				}
				for (const bar of bars) deliver(bar);
				if (!newest || seenTime > newest.time) {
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
		seenTime = Math.max(seenTime, bar.time);
		if (last && bar.time < last.time) return;
		if (!confirmed && bar.time > (last ? last.time : emptyUntil)) {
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
			emptyUntil = sentAt - (sentAt % barMs);
			// An empty load counts from its answer: counted from its request, it would repeat without end on a slow network.
			loadedAt = bar ? sentAt : Date.now();
		},
		open: (onBar: (bar: Bar) => void, onReload: () => void) => {
			sink = { onBar, onReload };
			if (loadedAt && (stale || Date.now() - loadedAt > LOAD_FRESH_MS)) catchUp();
		},
		push,
		resume: () => {
			if (stale && timer === undefined && requested !== attempt) catchUp();
		},
	};
}
