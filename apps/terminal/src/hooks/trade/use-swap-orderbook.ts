import { useState } from "react";
import { type InfoResponse, useInfo } from "@/lib/hyperliquid";
import { ORDERBOOK_POLL_OPTIONS } from "@/lib/trade/orderbook-poll";

export interface SwapOrderbook {
	book: InfoResponse<"l2Book"> | undefined;
	status: "idle" | "subscribing" | "active" | "error";
	isStale: boolean;
	receivedAt: number | undefined;
	/** The same moment on the monotonic clock, which a corrected system clock cannot move. */
	monotonicReceivedAt: number | undefined;
}

interface BookReceipt {
	coin: string | undefined;
	receivedAt: number;
	/** Unset while the only book is the one the query cache held when this market was first read. */
	monotonicReceivedAt?: number;
}

/**
 * The full-precision book a swap is quoted and checked against. It is polled over REST because the
 * `l2` stream carries one grouping per coin on the shared socket, which the displayed book of the same
 * coin may already use with another grouping. A failed request keeps the last book, whose age the
 * caller bounds with `SWAP_ORDERBOOK_MAX_AGE_MS`. A book that was already in the query cache has only a
 * system-clock time, which cannot prove its age, so the swap waits for the next answer instead.
 */
export function useSwapOrderbook(coin: string | undefined): SwapOrderbook {
	const { data, dataUpdatedAt, fetchStatus, isError } = useInfo(
		"l2Book",
		{ coin: coin ?? "" },
		{ ...ORDERBOOK_POLL_OPTIONS, enabled: !!coin, staleTime: 0 },
	);
	const [lastReceipt, setLastReceipt] = useState<BookReceipt>({ coin, receivedAt: dataUpdatedAt });
	const receipt = getReceipt(lastReceipt, coin, dataUpdatedAt);
	if (receipt !== lastReceipt) setLastReceipt(receipt);
	const book = receipt.monotonicReceivedAt === undefined ? undefined : (data ?? undefined);
	return {
		book,
		status: getStatus(!!coin, !!book, isError),
		isStale: fetchStatus === "paused",
		receivedAt: book ? dataUpdatedAt : undefined,
		monotonicReceivedAt: book ? receipt.monotonicReceivedAt : undefined,
	};
}

/** The answer is stamped when it arrives but read by a later render, so that delay counts towards its age. */
function getReceipt(last: BookReceipt, coin: string | undefined, receivedAt: number): BookReceipt {
	if (last.coin !== coin) return { coin, receivedAt };
	if (last.receivedAt === receivedAt) return last;
	const deliveryDelayMs = Math.max(0, Date.now() - receivedAt);
	return { coin, receivedAt, monotonicReceivedAt: performance.now() - deliveryDelayMs };
}

function getStatus(enabled: boolean, hasBook: boolean, isError: boolean): SwapOrderbook["status"] {
	if (!enabled) return "idle";
	if (hasBook) return "active";
	return isError ? "error" : "subscribing";
}
