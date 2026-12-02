/** New WebSocket connections this page may open within one rolling window (Hyperliquid allows 30 per IP per minute). */
export const CONNECTION_OPEN_LIMIT = 24;
export const CONNECTION_OPEN_WINDOW_MS = 60_000;

export interface ConnectionOpenBudget {
	/** Whether a connection may open now without waiting; false while a shared socket waits for the next slot. */
	canOpen: () => boolean;
	/** Counts a connection that opens now. Callers check `canOpen` first. */
	take: () => void;
	/** Resolves once a slot is free, taking it; the shared socket waits here instead of failing. */
	waitToOpen: () => Promise<void>;
	/** Connections counted within the current window. */
	used: () => number;
}

interface ConnectionOpenBudgetOptions {
	limit?: number;
	now?: () => number;
	windowMs?: number;
}

/**
 * One rolling budget for every WebSocket connection this page opens: the pooled order-book transports and
 * the shared subscription socket's first open, automatic retries and explicit reconnects. The pool fails fast
 * when the budget is spent; the shared socket waits for the next free slot and has it before the pool.
 */
export function createConnectionOpenBudget({
	limit = CONNECTION_OPEN_LIMIT,
	now = () => performance.now(),
	windowMs = CONNECTION_OPEN_WINDOW_MS,
}: ConnectionOpenBudgetOptions = {}): ConnectionOpenBudget {
	let openedAt: number[] = [];
	let waiting = 0;

	function prune(time: number) {
		openedAt = openedAt.filter((openTime) => time - openTime < windowMs);
	}

	function hasRoom(): boolean {
		prune(now());
		return openedAt.length < limit;
	}

	function take() {
		openedAt.push(now());
	}

	async function waitToOpen(): Promise<void> {
		waiting += 1;
		try {
			while (!hasRoom()) {
				const oldest = openedAt[0] ?? now();
				const delayMs = Math.max(1, oldest + windowMs - now());
				await new Promise((resolve) => setTimeout(resolve, delayMs));
			}
			take();
		} finally {
			waiting -= 1;
		}
	}

	return {
		canOpen: () => waiting === 0 && hasRoom(),
		take,
		waitToOpen,
		used: () => {
			prune(now());
			return openedAt.length;
		},
	};
}

/**
 * The URL factory for the shared socket. `@nktkas/rews` awaits a URL factory before it constructs every socket,
 * the first one included, so waiting here bounds all of the shared socket's opens without delaying one that fits.
 */
export function createBudgetedWsUrl(budget: ConnectionOpenBudget, url: string): () => Promise<string> {
	return async () => {
		await budget.waitToOpen();
		return url;
	};
}
