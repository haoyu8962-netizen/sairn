import { useQuery } from "@tanstack/react-query";
import { useHyperliquid } from "@/lib/hyperliquid";
import {
	fetchHistoryPageWithRetry,
	fetchTimeRangeHistory,
	MalformedHistoryPageError,
	requireCompleteHistorySnapshot,
} from "@/lib/trade/history-pagination";
import {
	getHistoryWalkPacer,
	HISTORY_WALK_RATE_LIMIT_FALLBACK_MS,
	requestPacedBaseWeightPage,
} from "@/lib/trade/history-walk-pacer";
import type { InfoWeightPacer } from "@/lib/trade/info-weight-pacer";

/** Pages one read may walk; a busier account fails closed instead of reconciling against a partial ledger. */
export const FUNDS_ACTION_LEDGER_MAX_PAGES = 20;

interface LedgerInfo {
	userNonFundingLedgerUpdates: (
		params: { user: `0x${string}`; startTime: number },
		signal?: AbortSignal,
	) => Promise<unknown>;
}

interface FetchFundsActionLedgerOptions {
	info: LedgerInfo;
	pacer: InfoWeightPacer;
	signal: AbortSignal;
	startTime: number;
	user: `0x${string}`;
}

interface LedgerEntry {
	time: number;
	hash: string;
	delta: Record<string, unknown>;
}

function isLedgerEntry(value: unknown): value is LedgerEntry {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const entry = value as Record<string, unknown>;
	return (
		typeof entry.time === "number" &&
		Number.isSafeInteger(entry.time) &&
		entry.time >= 0 &&
		typeof entry.hash === "string" &&
		entry.hash.length > 0 &&
		!!entry.delta &&
		typeof entry.delta === "object" &&
		!Array.isArray(entry.delta)
	);
}

/**
 * Reads every non-funding ledger entry from `startTime` on, following the inclusive `startTime` cursor and
 * deduplicating the overlap by event identity. The walk ends at an empty page or at a page with no new event,
 * never at a short page, so it does not depend on how many entries the exchange puts on a page (Hyperliquid
 * documents 500; a review request reported a Mainnet page of 2,000 on 2026-12-03, sourced in
 * docs/leaderboard-vaults-staking-redesign-notes.md). No end time is sent, so each page ends at the
 * exchange's own clock rather than the device's. A truncated walk (a page of 500 or more that cannot advance,
 * or more pages than the limit) and a malformed page fail instead of returning part of the ledger. Every page,
 * retries included, waits for the tab's history pacer at the base Info weight, and every request carries
 * `signal`, so aborting the read also aborts the request in flight.
 */
export async function fetchFundsActionLedger({
	info,
	pacer,
	signal,
	startTime,
	user,
}: FetchFundsActionLedgerOptions): Promise<LedgerEntry[]> {
	const result = await fetchTimeRangeHistory<LedgerEntry>({
		endTime: Number.MAX_SAFE_INTEGER,
		fetchPage: async (pageStartTime, _endTime, pageSignal) => {
			const page = await fetchHistoryPageWithRetry(
				(requestSignal) =>
					requestPacedBaseWeightPage(
						pacer,
						(pacedSignal) => info.userNonFundingLedgerUpdates({ user, startTime: pageStartTime }, pacedSignal),
						requestSignal,
					),
				{ rateLimitFallbackMs: HISTORY_WALK_RATE_LIMIT_FALLBACK_MS, signal: pageSignal },
			);
			if (!Array.isArray(page)) throw new MalformedHistoryPageError();
			return page as LedgerEntry[];
		},
		getKey: (entry) => `${entry.time}:${entry.hash.toLowerCase()}:${stableStringify(entry.delta)}`,
		getTime: (entry) => entry.time,
		maxPages: FUNDS_ACTION_LEDGER_MAX_PAGES,
		signal,
		startTime,
		validateItem: isLedgerEntry,
	});
	return requireCompleteHistorySnapshot(result);
}

export function getFundsActionLedgerPacer(env: "Mainnet" | "Testnet"): InfoWeightPacer {
	return getHistoryWalkPacer(env === "Testnet" ? "testnet" : "mainnet");
}

interface FundsActionLedgerQueryOptions {
	enabled: boolean;
	refetchInterval: number;
}

/** The complete ledger of `user` from `startTime` on, refreshed while a recovery marker waits for its event. */
export function useFundsActionLedger(
	params: { user: `0x${string}`; startTime: number },
	options: FundsActionLedgerQueryOptions,
) {
	const { env, info } = useHyperliquid();
	return useQuery({
		enabled: options.enabled,
		queryFn: ({ signal }) =>
			fetchFundsActionLedger({
				info,
				pacer: getFundsActionLedgerPacer(env),
				signal,
				startTime: params.startTime,
				user: params.user,
			}),
		queryKey: ["hl", "funds-action-ledger", env, params.user.toLowerCase(), params.startTime],
		refetchInterval: options.refetchInterval,
		refetchOnWindowFocus: false,
		retry: false,
	});
}

/** JSON with object keys sorted, so one ledger entry served twice with its fields in another order has one key. */
function stableStringify(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
	if (value && typeof value === "object") {
		const record = value as Record<string, unknown>;
		return `{${Object.keys(record)
			.sort()
			.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
			.join(",")}}`;
	}
	return JSON.stringify(value) ?? "null";
}
