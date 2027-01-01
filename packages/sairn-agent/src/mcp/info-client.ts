import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { ToolError } from "./errors.ts";

/**
 * What these tools read unless they are given another source: Hyperliquid's public, read-only `/info` interface, fixed
 * per network. Nothing in this package builds a signed request or knows any other Hyperliquid path.
 */
export const INFO_URLS: Readonly<Record<DraftNetwork, string>> = {
	mainnet: "https://api.hyperliquid.xyz/info",
	testnet: "https://api.hyperliquid-testnet.xyz/info",
};

/** A tool call has this long, retries included, before it answers UPSTREAM_TIMEOUT (plan §14.1: 20 seconds). */
export const TOOL_TIME_LIMIT_MS = 20_000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 250;
const DEFAULT_RETRY_AFTER_SECONDS = 10;
/** A source of our own counts requests by the second, the official interface by the minute. */
const SOURCE_RETRY_AFTER_SECONDS = 2;
const MAX_RETRY_AFTER_SECONDS = 300;

/**
 * Another server that answers the same `/info` requests, for a network whose official interface allows too few of them
 * (ADR 0071). Both fields are secrets: they are never part of an error, an answer or a log line.
 */
export interface InfoSource {
	url: string;
	/** Sent as the header `x-token`. */
	token?: string;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** The deadline of one tool call: aborted when its time is up. */
export interface CallScope {
	signal: AbortSignal;
	/** For a shared load: the call that began it. */
	beganBy?: CallScope;
}

/** Whether the call, or the one a shared load was begun by, is over. */
function isOver(scope: CallScope): boolean {
	return scope.signal.aborted || (scope.beganBy !== undefined && isOver(scope.beganBy));
}

interface CacheEntry {
	loadedAt: number;
	expiresAt: number;
	value?: unknown;
	pending?: Promise<unknown>;
	/** The call that began the pending load. */
	beganBy?: CallScope;
}

function timeoutError(): ToolError {
	return new ToolError(
		"UPSTREAM_TIMEOUT",
		"Hyperliquid did not answer within the time limit.",
		"Wait a few seconds and call the tool once more. Do not guess the missing data.",
	);
}

function readRetryAfter(response: Response, otherwise: number): number {
	const seconds = Number(response.headers.get("retry-after"));
	if (!Number.isFinite(seconds) || seconds <= 0) return otherwise;
	return Math.min(Math.ceil(seconds), MAX_RETRY_AFTER_SECONDS);
}

function wait(milliseconds: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal.aborted) return reject(timeoutError());
		const timer = setTimeout(() => {
			signal.removeEventListener("abort", onAbort);
			resolve();
		}, milliseconds);
		function onAbort() {
			clearTimeout(timer);
			reject(timeoutError());
		}
		signal.addEventListener("abort", onAbort, { once: true });
	});
}

/** Rejects with UPSTREAM_TIMEOUT as soon as the scope ends, whatever the promise does afterwards. */
function raceDeadline<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(timeoutError());
	return new Promise<T>((resolve, reject) => {
		const onAbort = () => reject(timeoutError());
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(
			(value) => {
				signal.removeEventListener("abort", onAbort);
				resolve(value);
			},
			(error: unknown) => {
				signal.removeEventListener("abort", onAbort);
				reject(error);
			},
		);
	});
}

export interface InfoClientOptions {
	network: DraftNetwork;
	fetch: FetchLike;
	/** Milliseconds since the epoch. */
	now: () => number;
	/** Deadline of one shared cache load, retries included; defaults to the tool time limit. */
	loadTimeoutMs?: number;
	/** Answers every request in place of the official interface. There is no way back to it when the source fails. */
	source?: InfoSource;
}

/**
 * Posts `/info` requests with retries inside the caller's deadline, and keeps a small per-instance cache whose
 * keys include the network. Concurrent requests for the same cached key share one load. A shared load has its own
 * deadline and abort signal, independent of every caller: a caller that gives up (its own deadline, or a sibling
 * request that failed first) stops waiting without cancelling the load for the others, and the load itself always
 * settles by its deadline, so a hanging upstream request can never hold the cache. A failed load is never cached.
 */
export class InfoClient {
	readonly network: DraftNetwork;
	/** Milliseconds since the epoch. */
	readonly now: () => number;
	readonly #url: string;
	readonly #request: Pick<RequestInit, "headers" | "redirect">;
	readonly #retryAfterSeconds: number;
	readonly #fetch: FetchLike;
	readonly #loadTimeoutMs: number;
	readonly #cache = new Map<string, CacheEntry>();

	constructor(options: InfoClientOptions) {
		this.network = options.network;
		this.now = options.now;
		this.#url = options.source?.url ?? INFO_URLS[options.network];
		const headers = { "content-type": "application/json" };
		const token = options.source?.token;
		this.#request = options.source
			? { headers: token === undefined ? headers : { ...headers, "x-token": token }, redirect: "error" }
			: { headers };
		this.#retryAfterSeconds = options.source ? SOURCE_RETRY_AFTER_SECONDS : DEFAULT_RETRY_AFTER_SECONDS;
		this.#fetch = options.fetch;
		this.#loadTimeoutMs = options.loadTimeoutMs ?? TOOL_TIME_LIMIT_MS;
	}

	/** `onAttempt` receives the time of every request that is sent, a retry included. */
	async post(body: Record<string, unknown>, scope: CallScope, onAttempt?: (sentAt: number) => void): Promise<unknown> {
		for (let attempt = 1; ; attempt += 1) {
			onAttempt?.(this.now());
			let response: Response;
			try {
				response = await raceDeadline(
					this.#fetch(this.#url, {
						...this.#request,
						method: "POST",
						body: JSON.stringify(body),
						signal: scope.signal,
					}),
					scope.signal,
				);
			} catch (error) {
				if (scope.signal.aborted || error instanceof ToolError) throw timeoutError();
				if (attempt < MAX_ATTEMPTS) {
					await wait(RETRY_DELAY_MS, scope.signal);
					continue;
				}
				throw new ToolError(
					"UPSTREAM_ERROR",
					"Sairn could not reach Hyperliquid.",
					"Wait a few seconds and call the tool once more. Do not guess the missing data.",
				);
			}
			if (response.status === 429) {
				const retryAfterSeconds = readRetryAfter(response, this.#retryAfterSeconds);
				throw new ToolError(
					"RATE_LIMITED",
					`Hyperliquid is limiting requests. Wait ${retryAfterSeconds} seconds before trying again.`,
					`Wait at least ${retryAfterSeconds} seconds, then call the tool once more.`,
					{ retryAfterSeconds },
				);
			}
			if (response.status >= 500 && attempt < MAX_ATTEMPTS) {
				await wait(RETRY_DELAY_MS, scope.signal);
				continue;
			}
			if (!response.ok) {
				throw new ToolError(
					"UPSTREAM_ERROR",
					`Hyperliquid answered with HTTP status ${response.status}.`,
					"Wait a few seconds and call the tool once more. Do not guess the missing data.",
					{ status: response.status },
				);
			}
			let text: string;
			try {
				text = await raceDeadline(response.text(), scope.signal);
			} catch {
				throw timeoutError();
			}
			try {
				return JSON.parse(text) as unknown;
			} catch {
				throw new ToolError(
					"UPSTREAM_INVALID",
					"Hyperliquid sent an answer that is not valid JSON.",
					"Call the tool once more later. Do not guess the missing data.",
				);
			}
		}
	}

	/**
	 * The entry point can end every request a call has open as soon as that call is over, a shared load with it. So a load
	 * whose call is over is not joined, and one that fails for a caller after its call ended is begun again.
	 *
	 * The value under `key` while it is younger than its time to live; otherwise loads it once for every concurrent
	 * caller. `load` receives the load's own scope and must use it for its requests. `ttlMs` may depend on the value
	 * (an incomplete market list is kept for a shorter time). A value from later than now, after the clock was set back, is
	 * loaded again.
	 */
	cached<T>(
		key: string,
		ttlMs: number | ((value: T) => number),
		scope: CallScope,
		load: (loadScope: CallScope) => Promise<T>,
	): Promise<T> {
		const cacheKey = `${this.network}:${key}`;
		const entry = this.#cache.get(cacheKey);
		if (entry?.pending && entry.beganBy && !isOver(entry.beganBy)) {
			const { beganBy, pending } = entry;
			return raceDeadline(pending as Promise<T>, scope.signal).catch((error: unknown) => {
				if (isOver(scope) || !isOver(beganBy)) throw error;
				return this.cached(key, ttlMs, scope, load);
			});
		}
		const now = this.now();
		if (entry && entry.loadedAt <= now && now < entry.expiresAt) return Promise.resolve(entry.value as T);
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), this.#loadTimeoutMs);
		const pending: Promise<T> = raceDeadline(
			Promise.resolve().then(() => load({ signal: controller.signal, beganBy: scope })),
			controller.signal,
		).then(
			(value) => {
				if (this.#cache.get(cacheKey)?.pending === pending) {
					const ttl = typeof ttlMs === "function" ? ttlMs(value) : ttlMs;
					const loadedAt = this.now();
					this.#cache.set(cacheKey, { value, loadedAt, expiresAt: loadedAt + ttl });
				}
				return value;
			},
			(error: unknown) => {
				if (this.#cache.get(cacheKey)?.pending === pending) this.#cache.delete(cacheKey);
				throw error;
			},
		);
		pending.then(
			() => clearTimeout(timer),
			() => {
				clearTimeout(timer);
				controller.abort();
			},
		);
		this.#cache.set(cacheKey, { loadedAt: 0, expiresAt: 0, pending, beganBy: scope });
		return raceDeadline(pending, scope.signal);
	}

	/** Drops a cached value, so the next call loads it again. A load in flight keeps going for its waiters. */
	invalidate(key: string): void {
		const cacheKey = `${this.network}:${key}`;
		if (!this.#cache.get(cacheKey)?.pending) this.#cache.delete(cacheKey);
	}
}
