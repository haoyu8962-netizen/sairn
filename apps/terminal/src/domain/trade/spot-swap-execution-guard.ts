import type { OrderParameters } from "@nktkas/hyperliquid";
import { getReceiptAgeMs } from "@sairn/hl-react/internal/websocket/staleness";
import Big from "big.js";

export const SWAP_ORDERBOOK_MAX_AGE_MS = 15_000;
export const SWAP_BALANCE_MAX_AGE_MS = 60_000;

export type SpotSwapExecutionErrorReason =
	| "balance-changed"
	| "balance-unavailable"
	| "quote-changed"
	| "region-restricted"
	| "region-unverified"
	| "swap-data-unavailable";

const SPOT_SWAP_EXECUTION_ERROR_MESSAGES: Record<SpotSwapExecutionErrorReason, string> = {
	"balance-changed": "Spot balance changed before submission",
	"balance-unavailable": "Live swap balance is unavailable",
	"quote-changed": "Swap quote changed before submission",
	"region-restricted": "Trading is not available in this region",
	"region-unverified": "Regional availability could not be verified",
	"swap-data-unavailable": "Live swap data is unavailable",
};

export class SpotSwapExecutionError extends Error {
	constructor(readonly reason: SpotSwapExecutionErrorReason) {
		super(SPOT_SWAP_EXECUTION_ERROR_MESSAGES[reason]);
		this.name = "SpotSwapExecutionError";
	}
}

export interface SpotSwapExecutionState {
	active: boolean;
	accountDataReady: boolean;
	/** The live regional check, read again at the SDK boundary because the click may wait for locks. */
	tradeRestricted: boolean;
	tradingActionsBlocked: boolean;
	assetId: number | undefined;
	marketName: string | undefined;
	bookCoin: string | undefined;
	bookStatus: "idle" | "subscribing" | "active" | "error";
	bookIsStale: boolean;
	bookReceivedAt: number | undefined;
	bookMonotonicReceivedAt: number | undefined;
	balanceReceivedAt: number | undefined;
	currentBalance: string;
	requiredInput: string;
	expectedOrder: OrderParameters["orders"][number] | undefined;
}

/** The older of the two clock readings counts, so a system clock set back cannot keep an old quote usable. */
export function isSwapOrderbookFresh(
	receivedAt: number | undefined,
	monotonicReceivedAt: number | undefined,
	now = Date.now(),
	monotonicNow = performance.now(),
): boolean {
	if (receivedAt === undefined || monotonicReceivedAt === undefined || now < receivedAt) return false;
	return getReceiptAgeMs(receivedAt, monotonicReceivedAt, now, monotonicNow) <= SWAP_ORDERBOOK_MAX_AGE_MS;
}

export function assertSpotSwapExecutionAllowed(
	params: OrderParameters,
	state: SpotSwapExecutionState,
	now = Date.now(),
	monotonicNow = performance.now(),
): void {
	const balanceAge = state.balanceReceivedAt === undefined ? Number.POSITIVE_INFINITY : now - state.balanceReceivedAt;
	if (state.tradeRestricted) throw new SpotSwapExecutionError("region-restricted");
	if (state.tradingActionsBlocked) throw new SpotSwapExecutionError("region-unverified");
	if (
		!state.active ||
		!state.accountDataReady ||
		state.assetId === undefined ||
		!state.marketName ||
		state.bookCoin !== state.marketName ||
		state.bookStatus !== "active" ||
		state.bookIsStale ||
		!isSwapOrderbookFresh(state.bookReceivedAt, state.bookMonotonicReceivedAt, now, monotonicNow) ||
		balanceAge < 0 ||
		balanceAge > SWAP_BALANCE_MAX_AGE_MS ||
		!state.expectedOrder ||
		params.grouping !== "na" ||
		params.orders.length !== 1
	) {
		throw new SpotSwapExecutionError("swap-data-unavailable");
	}
	try {
		if (new Big(state.requiredInput).lte(0) || new Big(state.requiredInput).gt(new Big(state.currentBalance))) {
			throw new SpotSwapExecutionError("balance-changed");
		}
	} catch (error) {
		if (error instanceof SpotSwapExecutionError) throw error;
		throw new SpotSwapExecutionError("balance-unavailable");
	}

	const [order] = params.orders;
	const expected = state.expectedOrder;
	if (
		order.a !== state.assetId ||
		order.a !== expected.a ||
		order.b !== expected.b ||
		order.p !== expected.p ||
		order.s !== expected.s ||
		order.r !== expected.r ||
		!("limit" in order.t) ||
		order.t.limit.tif !== "FrontendMarket"
	) {
		throw new SpotSwapExecutionError("quote-changed");
	}

	const signedInput = getSignedSwapInput(order);
	if (!signedInput || signedInput.lte(0) || signedInput.gt(new Big(state.requiredInput))) {
		throw new SpotSwapExecutionError("quote-changed");
	}
	if (signedInput.gt(new Big(state.currentBalance))) {
		throw new SpotSwapExecutionError("balance-changed");
	}
}

/** The most the signed order can debit: price times size for a buy (quote spent), the size for a sell (base sold). */
function getSignedSwapInput(order: OrderParameters["orders"][number]): Big | null {
	try {
		const size = new Big(order.s);
		return order.b ? new Big(order.p).times(size) : size;
	} catch {
		return null;
	}
}
