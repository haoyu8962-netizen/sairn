import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import type { OrderSide } from "@sairn/hl-core/rounding";
import { type Check, hasShape, isCount, isText, matches, oneOf, orNull, type Shape } from "../shape.ts";

export const JOURNAL_FORMAT = 1;

/** `outside`: the permit was gone and the journal does not say why, so nobody knows who stopped. */
export type StoppedBy = "ai" | "person" | "executor" | "outside";
/** Where the outcome of an order was learned: its own answer, a later lookup, or a person who checked. */
export type OutcomeSource = "response" | "lookup" | "person";

/** What is written before an order is signed: everything needed to find it, judge it and count it later. */
export interface SendingRecord {
	requestId: string;
	digest: string;
	cloid: string;
	attempt: number;
	market: string;
	assetId: number;
	coin: string;
	/** The most decimals a size has on this market: a fill with more cannot be true. */
	sizeDecimals: number;
	side: OrderSide;
	size: string;
	limitPrice: string;
	/** Size times limit price: the most a buy can cost. */
	notional: string;
	mark: string;
	/** The mid price for a buy, the best bid for a sell. */
	book: string;
	/** Exchange time. */
	sentAt: number;
	expiresAfter: number;
}

export interface OtherTrades {
	count: number;
	coin: string;
	side: OrderSide;
	size: string;
	price: string;
	/** Exchange time of the last one. */
	time: number;
}

export interface JournalRecords {
	genesis: { format: number; network: DraftNetwork };
	/**
	 * `permit` is made anew for each authorization: buying needs the file that holds it. `authorizedAt` is exchange time;
	 * what was traded before it is not held against the account.
	 */
	authorized: { account: string; agent: string; validUntil: number; authorizedAt: number; permit: string };
	/** The exchange now lists an earlier end of the approval than it did when it was authorized. */
	shortened: { validUntil: number };
	stopped: { by: StoppedBy; reason: string };
	/** The summary for the person and, in new records, a fingerprint of the unexplained fills they can accept. */
	"other-trades": OtherTrades & { evidence?: string };
	/** Links the person's acceptance to the pending summary. */
	"trades-accepted": { through: number };
	sending: SendingRecord;
	"not-sent": { cloid: string; attempt: number; reason: string };
	executed: {
		cloid: string;
		attempt: number;
		by: OutcomeSource;
		oid: number | null;
		filledSize: string | null;
		averagePrice: string | null;
	};
	rejected: { cloid: string; attempt: number; by: OutcomeSource; reason: string };
	unknown: { cloid: string; attempt: number; reason: string };
	"not-executed": { cloid: string; attempt: number; by: "person"; reason: string };
}

export type RecordType = keyof JournalRecords;
export type AnyRecord = { [Type in RecordType]: { type: Type; data: JournalRecords[Type] } }[RecordType];

/** A positive decimal as this program writes it: plain, without an exponent, a sign or a needless zero. */
const positiveAmount = matches(/^(?!0$)(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/);
const address = matches(/^0x[0-9a-f]{40}$/);
const cloid = matches(/^0x53410200[0-9a-f]{24}$/);
const attempt: Check = (value) => isCount(value) && value !== 0;
const source = oneOf("response", "lookup", "person");

const originalSummary: Shape<OtherTrades> = {
	count: isCount,
	coin: isText,
	side: oneOf("buy", "sell"),
	size: positiveAmount,
	price: positiveAmount,
	time: isCount,
};

const SHAPES: { [Type in RecordType]: Shape<JournalRecords[Type]> } = {
	genesis: { format: isCount, network: oneOf("mainnet", "testnet") },
	authorized: {
		account: address,
		agent: address,
		validUntil: isCount,
		authorizedAt: isCount,
		permit: matches(/^[0-9a-f-]{36}$/),
	},
	shortened: { validUntil: isCount },
	stopped: { by: oneOf("ai", "person", "executor", "outside"), reason: isText },
	"other-trades": { ...originalSummary, evidence: matches(/^[0-9a-f]{64}$/) },
	"trades-accepted": { through: isCount },
	sending: {
		requestId: isText,
		digest: matches(/^[0-9a-f]{64}$/),
		cloid,
		attempt,
		market: isText,
		assetId: isCount,
		coin: isText,
		sizeDecimals: isCount,
		side: oneOf("buy", "sell"),
		size: positiveAmount,
		limitPrice: positiveAmount,
		notional: positiveAmount,
		mark: positiveAmount,
		book: positiveAmount,
		sentAt: isCount,
		expiresAfter: isCount,
	},
	"not-sent": { cloid, attempt, reason: isText },
	executed: {
		cloid,
		attempt,
		by: source,
		oid: orNull(isCount),
		filledSize: orNull(positiveAmount),
		averagePrice: orNull(positiveAmount),
	},
	rejected: { cloid, attempt, by: source, reason: isText },
	unknown: { cloid, attempt, reason: isText },
	"not-executed": { cloid, attempt, by: oneOf("person"), reason: isText },
};

/** Reads a record as this version writes it; null for a type, a field or a value it does not know. */
export function readRecord(type: string, data: unknown): AnyRecord | null {
	if (type === "other-trades" && hasShape(data, originalSummary)) return { type, data: data as OtherTrades };
	if (!Object.hasOwn(SHAPES, type) || !hasShape(data, SHAPES[type as RecordType])) return null;
	return { type, data } as AnyRecord;
}
