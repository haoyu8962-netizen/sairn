const ORDERBOOK_POLL_INTERVAL_MS = 3_000;
const ORDERBOOK_POLL_TIMEOUT_MS = 4_000;

/**
 * How a REST `l2Book` is polled. Every reader of the same market shares one query, and a request in
 * flight keeps the timeout of the reader that started it, so all of them use these options.
 */
export const ORDERBOOK_POLL_OPTIONS = {
	staleTime: ORDERBOOK_POLL_INTERVAL_MS,
	refetchInterval: ORDERBOOK_POLL_INTERVAL_MS,
	refetchIntervalInBackground: false,
	requestTimeoutMs: ORDERBOOK_POLL_TIMEOUT_MS,
	retry: false,
} as const;
