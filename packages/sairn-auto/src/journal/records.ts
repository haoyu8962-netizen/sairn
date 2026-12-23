import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import type { OrderSide } from "@sairn/hl-core/rounding";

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

export interface JournalRecords {
	genesis: { format: number; network: DraftNetwork };
	/** `permit` is made anew for each authorization: buying needs the file that holds it. */
	authorized: { account: string; agent: string; validUntil: number; permit: string };
	/** The exchange now lists an earlier end of the approval than it did when it was authorized. */
	shortened: { validUntil: number };
	stopped: { by: StoppedBy; reason: string };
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

type Check = (value: unknown) => boolean;

const text: Check = (value) => typeof value === "string";
const count: Check = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const oneOf =
	(...allowed: readonly string[]): Check =>
	(value) =>
		typeof value === "string" && allowed.includes(value);
const matches =
	(pattern: RegExp): Check =>
	(value) =>
		typeof value === "string" && pattern.test(value);
/** A positive decimal as this program writes it: plain, without an exponent, a sign or a needless zero. */
const positiveAmount = matches(/^(?!0$)(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/);
const orNull =
	(check: Check): Check =>
	(value) =>
		value === null || check(value);

const address = matches(/^0x[0-9a-f]{40}$/);
const cloid = matches(/^0x53410200[0-9a-f]{24}$/);
const attempt: Check = (value) => count(value) && value !== 0;
const source = oneOf("response", "lookup", "person");

const SHAPES: { [Type in RecordType]: { [Field in keyof JournalRecords[Type]]-?: Check } } = {
	genesis: { format: count, network: oneOf("mainnet", "testnet") },
	authorized: { account: address, agent: address, validUntil: count, permit: matches(/^[0-9a-f-]{36}$/) },
	shortened: { validUntil: count },
	stopped: { by: oneOf("ai", "person", "executor", "outside"), reason: text },
	sending: {
		requestId: text,
		digest: matches(/^[0-9a-f]{64}$/),
		cloid,
		attempt,
		market: text,
		assetId: count,
		coin: text,
		sizeDecimals: count,
		side: oneOf("buy", "sell"),
		size: positiveAmount,
		limitPrice: positiveAmount,
		notional: positiveAmount,
		mark: positiveAmount,
		book: positiveAmount,
		sentAt: count,
		expiresAfter: count,
	},
	"not-sent": { cloid, attempt, reason: text },
	executed: {
		cloid,
		attempt,
		by: source,
		oid: orNull(count),
		filledSize: orNull(positiveAmount),
		averagePrice: orNull(positiveAmount),
	},
	rejected: { cloid, attempt, by: source, reason: text },
	unknown: { cloid, attempt, reason: text },
	"not-executed": { cloid, attempt, by: oneOf("person"), reason: text },
};

/** Reads a record as this version writes it; null for a type, a field or a value it does not know. */
export function readRecord(type: string, data: unknown): AnyRecord | null {
	if (!Object.hasOwn(SHAPES, type) || typeof data !== "object" || data === null) return null;
	const shape = SHAPES[type as RecordType] as Record<string, Check>;
	const fields = data as Record<string, unknown>;
	const isComplete = Object.keys(shape).every((field) => Object.hasOwn(fields, field) && shape[field](fields[field]));
	const isKnown = Object.keys(fields).every((field) => Object.hasOwn(shape, field));
	return isComplete && isKnown ? ({ type, data } as AnyRecord) : null;
}
