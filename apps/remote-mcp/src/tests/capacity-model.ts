import { createMcpRequestHandler } from "@sairn/agent/mcp";
import { createRemoteMcpEntry } from "../entry.ts";
import type { FetchLike } from "../request-scope.ts";
import { mcpRequest, testConfig } from "./harness.ts";

/**
 * A model of the remote address under load (ADR 0071): the real entry and tools, a stand-in for Hyperliquid, and the
 * limits around them, in virtual time. It says which limit is met first and how many people that turns away. How long
 * an answer takes and what people do between two calls are assumptions.
 */
export interface Load {
	people: number;
	/** They begin evenly at random within this time. */
	withinMs: number;
	/** Instances that may run at once; Lambda refuses what comes on top. */
	concurrency: number;
	upstream:
		| { kind: "official" /** Addresses of the internet the instances share evenly. */; addresses: number }
		| { kind: "source"; requestsPerSecond: number };
}

export interface Outcome {
	/** People who were given a confirmation link. */
	linked: number;
	refusedByLambda: number;
	refusedUpstream: number;
	otherFailures: string[];
	busiest: number;
	upstreamRequests: number;
	busiestSecond: number;
}

const ANSWER_MS = 200;
const COLD_START_MS = 500;
const OWN_WORK_MS = 15;
const THINKING_MS = 3_000;

const OFFICIAL_WEIGHTS: Readonly<Record<string, number>> = {
	l2Book: 2,
	clearinghouseState: 2,
	spotClearinghouseState: 2,
	orderStatus: 2,
};
const OTHER_WEIGHT = 20;
const OFFICIAL_WEIGHT_PER_MINUTE = 1_200;

const START = Date.UTC(2026, 11, 24, 8, 0, 0);

interface Timer {
	at: number;
	run: () => void;
}

/** Replaces the timers and the monotonic clock; whatever is not waiting for one of them goes on by itself. */
class VirtualTime {
	now = 0;
	#timers: Timer[] = [];
	readonly #real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, performance };

	install(): void {
		const set = (run: () => void, delay = 0) => this.#add(run, delay);
		Object.assign(globalThis, {
			setTimeout: set,
			clearTimeout: (timer: Timer | undefined) => {
				const index = timer ? this.#timers.indexOf(timer) : -1;
				if (index >= 0) this.#timers.splice(index, 1);
			},
		});
		Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => this.now } });
	}

	restore(): void {
		const { performance: clock, ...timers } = this.#real;
		Object.assign(globalThis, timers);
		Object.defineProperty(globalThis, "performance", { configurable: true, value: clock });
	}

	#add(run: () => void, delay: number): Timer {
		const timer = { at: this.now + delay, run };
		let low = 0;
		let high = this.#timers.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (this.#timers[middle].at <= timer.at) low = middle + 1;
			else high = middle;
		}
		this.#timers.splice(low, 0, timer);
		return timer;
	}

	wait(delay: number): Promise<void> {
		return new Promise((resolve) => this.#add(resolve, delay));
	}

	async runUntil(done: () => boolean): Promise<void> {
		while (!done()) {
			for (let turn = 0; turn < 6; turn += 1) await new Promise((resolve) => setImmediate(resolve));
			const next = this.#timers.shift();
			if (!next) continue;
			this.now = Math.max(this.now, next.at);
			next.run();
		}
	}
}

/** The same numbers in every run. */
function createRandom(): () => number {
	let state = 7;
	return () => {
		state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
		return state / 2_147_483_648;
	};
}

const PERP_CONTEXT = {
	markPx: "95000",
	midPx: "95001",
	oraclePx: "94990",
	prevDayPx: "94000",
	dayNtlVlm: "1000000",
	funding: "0.0000125",
	openInterest: "1234.5",
	premium: "0.0001",
};
const SPOT_CONTEXT = {
	coin: "@142",
	markPx: "95100",
	midPx: "95101",
	prevDayPx: "94000",
	dayNtlVlm: "800000",
	circulatingSupply: "1",
};
const SPOT_TOKENS = [
	{ name: "USDC", index: 0, szDecimals: 8, weiDecimals: 8, fullName: null },
	{ name: "UBTC", index: 197, szDecimals: 5, weiDecimals: 10, fullName: "Unit Bitcoin" },
];
const SUMMARY = { accountValue: "1000", totalNtlPos: "0", totalRawUsd: "1000", totalMarginUsed: "0" };

export function answerOf(type: string, time: number): unknown {
	switch (type) {
		case "metaAndAssetCtxs":
			return [{ universe: [{ name: "BTC", szDecimals: 5, maxLeverage: 40 }], collateralToken: 0 }, [PERP_CONTEXT]];
		case "spotMetaAndAssetCtxs":
			return [{ tokens: SPOT_TOKENS, universe: [{ name: "@142", index: 142, tokens: [197, 0] }] }, [SPOT_CONTEXT]];
		case "userAbstraction":
			return "unifiedAccount";
		case "clearinghouseState":
			return {
				marginSummary: SUMMARY,
				crossMarginSummary: SUMMARY,
				crossMaintenanceMarginUsed: "0",
				withdrawable: "1000",
				assetPositions: [],
				time,
			};
		case "spotClearinghouseState":
			return { balances: [{ coin: "USDC", token: 0, total: "1000", hold: "0", entryNtl: "0" }] };
		default:
			throw new Error(`the model has no answer to ${type}`);
	}
}

/** Whether one more request of this weight is answered at this moment. */
type Limit = (weight: number) => boolean;

function officialLimit(time: VirtualTime): Limit {
	let left = OFFICIAL_WEIGHT_PER_MINUTE;
	let at = 0;
	return (weight) => {
		left = Math.min(OFFICIAL_WEIGHT_PER_MINUTE, left + ((time.now - at) * OFFICIAL_WEIGHT_PER_MINUTE) / 60_000);
		at = time.now;
		if (left < weight) return false;
		left -= weight;
		return true;
	};
}

function sourceLimit(time: VirtualTime, requestsPerSecond: number): Limit {
	let second = -1;
	let used = 0;
	return () => {
		const now = Math.floor(time.now / 1_000);
		if (now !== second) used = 0;
		second = now;
		used += 1;
		return used <= requestsPerSecond;
	};
}

interface Instance {
	busy: boolean;
	lastUsed: number;
	answer: (body: string) => Promise<string>;
}

/** Everybody connects, looks at their account and has an order drafted; nobody tries again after a failure. */
export async function simulate({ people, withinMs, concurrency, upstream }: Load): Promise<Outcome> {
	const time = new VirtualTime();
	const random = createRandom();
	const realNow = Date.now;
	const outcome: Outcome = {
		linked: 0,
		refusedByLambda: 0,
		refusedUpstream: 0,
		otherFailures: [],
		busiest: 0,
		upstreamRequests: 0,
		busiestSecond: 0,
	};
	const perSecond = new Map<number, number>();
	const shared = upstream.kind === "source" ? sourceLimit(time, upstream.requestsPerSecond) : null;
	const official = Array.from({ length: upstream.kind === "official" ? upstream.addresses : 0 }, () =>
		officialLimit(time),
	);

	function createInstance(index: number): Instance {
		const allows = shared ?? official[index % official.length];
		const fetch: FetchLike = async (_input, init) => {
			const { type } = JSON.parse(String(init.body)) as { type: string };
			const second = Math.floor(time.now / 1_000);
			outcome.upstreamRequests += 1;
			perSecond.set(second, (perSecond.get(second) ?? 0) + 1);
			const allowed = allows(OFFICIAL_WEIGHTS[type] ?? OTHER_WEIGHT);
			await time.wait(ANSWER_MS * (0.7 + 0.6 * random()));
			return allowed ? Response.json(answerOf(type, Date.now())) : new Response("limited", { status: 429 });
		};
		const infoSource = upstream.kind === "source" ? { url: "https://source.invalid/info" } : null;
		const entry = createRemoteMcpEntry({
			config: testConfig({ infoSource }),
			createHandler: (options) => createMcpRequestHandler(options as Parameters<typeof createMcpRequestHandler>[0]),
			fetch,
			log: () => {},
		});
		const answer = async (body: string) => (await entry(mcpRequest("/v1/mainnet", { body }))).text();
		return { busy: false, lastUsed: -1, answer };
	}
	const instances = Array.from({ length: concurrency }, (_, index) => createInstance(index));

	/** Null when Lambda refuses. A warm instance is taken first, the one used last before the others. */
	async function call(method: string, params: unknown): Promise<string | null> {
		const free = instances.filter(({ busy }) => !busy).sort((left, right) => right.lastUsed - left.lastUsed)[0];
		if (!free) {
			outcome.refusedByLambda += 1;
			return null;
		}
		const isCold = free.lastUsed < 0;
		free.busy = true;
		free.lastUsed = time.now;
		outcome.busiest = Math.max(outcome.busiest, instances.filter(({ busy }) => busy).length);
		await time.wait(isCold ? COLD_START_MS : OWN_WORK_MS);
		const text = await free.answer(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));
		free.busy = false;
		return text;
	}

	async function runTool(name: string, args: Record<string, unknown>): Promise<string | null> {
		const text = await call("tools/call", { name, arguments: args });
		if (text === null) return null;
		if (text.includes("RATE_LIMITED")) outcome.refusedUpstream += 1;
		else if (text.includes('"isError":true') || !text.includes('"result"')) outcome.otherFailures.push(text);
		else return text;
		return null;
	}

	async function person(): Promise<void> {
		await time.wait(random() * withinMs);
		const clientInfo = { name: "model", version: "0" };
		if ((await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo })) === null) return;
		if ((await call("tools/list", {})) === null) return;
		await time.wait(THINKING_MS * (1 + random()));
		if ((await runTool("get_account", { account: `0x${"1".repeat(40)}` })) === null) return;
		await time.wait(THINKING_MS * (1 + random()));
		const order = { market: "perp:BTC", side: "buy", type: "market", notional: "100" };
		if ((await runTool("draft_order", order))?.includes("confirmUrl")) outcome.linked += 1;
	}

	time.install();
	Date.now = () => START + Math.floor(time.now);
	try {
		let isOver = false;
		const everybody = Promise.all(Array.from({ length: people }, person)).finally(() => {
			isOver = true;
		});
		await time.runUntil(() => isOver);
		await everybody;
	} finally {
		Date.now = realNow;
		time.restore();
	}
	outcome.busiestSecond = Math.max(0, ...perSecond.values());
	return outcome;
}
