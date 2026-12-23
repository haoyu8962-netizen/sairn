import { createHash } from "node:crypto";
import { readBoundedDecimal } from "@sairn/hl-core/decimal";
import type { OrderSide } from "@sairn/hl-core/rounding";
import { refuse } from "./refusal.ts";

/** An order as the caller asked for it, with its decimals in plain notation. */
export interface OrderRequest {
	/** Chosen by the caller; one ID is one order, for ever. */
	requestId: string;
	/** A market ID such as `spot:BTC/USDC`. */
	market: string;
	side: OrderSide;
	/** Base amount, or for a buy the most USDC it may cost. */
	amount: { unit: "size" | "notional"; value: string };
	/** The worst price the caller accepts; null leaves it to the price band. */
	limitPrice: string | null;
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const KNOWN_KEYS = new Set(["requestId", "market", "side", "size", "notional", "limitPrice"]);

function readPositive(field: string, value: unknown): string {
	const parsed = typeof value === "string" ? readBoundedDecimal(value) : null;
	if (!parsed?.gt(0)) return refuse("INVALID_REQUEST", { field });
	return parsed.toFixed();
}

export function readRequestId(value: unknown): string {
	const isRequestId = typeof value === "string" && REQUEST_ID_PATTERN.test(value);
	return isRequestId ? value : refuse("INVALID_REQUEST", { field: "requestId" });
}

/** Reads an untrusted order request; anything missing, unknown or contradictory refuses it. */
export function readOrderRequest(input: unknown): OrderRequest {
	if (typeof input !== "object" || input === null || Array.isArray(input)) {
		return refuse("INVALID_REQUEST", { field: "request" });
	}
	const fields = input as Record<string, unknown>;
	const unknownKey = Object.keys(fields).find((key) => !KNOWN_KEYS.has(key));
	if (unknownKey !== undefined) return refuse("INVALID_REQUEST", { field: unknownKey.slice(0, 64) });
	const { market, side, size, notional, limitPrice } = fields;
	const requestId = readRequestId(fields.requestId);
	if (typeof market !== "string" || market.length > 64) return refuse("INVALID_REQUEST", { field: "market" });
	if (side !== "buy" && side !== "sell") return refuse("INVALID_REQUEST", { field: "side" });
	if (side === "sell" && notional !== undefined) {
		return refuse("INVALID_REQUEST", { field: "notional", reason: "sell-by-notional" });
	}
	if ((size === undefined) === (notional === undefined)) {
		return refuse("INVALID_REQUEST", { field: "size", reason: size === undefined ? "no-amount" : "two-amounts" });
	}
	const amount: OrderRequest["amount"] =
		size !== undefined
			? { unit: "size", value: readPositive("size", size) }
			: { unit: "notional", value: readPositive("notional", notional) };
	return {
		requestId,
		market,
		side,
		amount,
		limitPrice: limitPrice === undefined ? null : readPositive("limitPrice", limitPrice),
	};
}

/** Identifies what was asked for under a request ID: `1.50` and `1.5` are the same request, another amount is not. */
export function digestOf(request: OrderRequest): string {
	const { market, side, amount, limitPrice } = request;
	return createHash("sha256")
		.update(JSON.stringify([market, side, amount.unit, amount.value, limitPrice]))
		.digest("hex");
}
