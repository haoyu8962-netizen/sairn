import { isDraftId, readOrderSource } from "@sairn/hl-core/cloid";
import Big from "big.js";
import { ACCOUNT_ARGUMENT, objectArguments } from "../arguments.ts";
import { invalidArgument } from "../errors.ts";
import { knownTokenName, type MarketBook } from "../market-data.ts";
import { contradictedByFills, ORDER_STATES, type OrderProgress, orderProgress } from "../order-state.ts";
import { commonFields, untrustedFields } from "../result.ts";
import { requireAccount, resultSchema, S, type ToolDefinition } from "../tool.ts";
import {
	type AccountList,
	type Fill,
	type FrontendOrder,
	type HistoricalOrder,
	readFills,
	readOrderStatus,
	upstreamInvalid,
} from "../upstream.ts";

const ID_PATTERN = "^(?:0x[0-9a-fA-F]{32}|[0-9]{1,20})$";

type IdKind = "draft" | "cloid" | "oid";

function readId(id: string): { kind: IdKind; query: string | number } {
	if (id.startsWith("0x")) return { kind: isDraftId(id) ? "draft" : "cloid", query: id.toLowerCase() };
	const oid = Number(id);
	if (!Number.isSafeInteger(oid)) throw invalidArgument("id is not a valid order number.");
	return { kind: "oid", query: oid };
}

/** The exchange must answer about the order that was asked for: the same order number, or the same client ID. */
function checkIdentity(order: FrontendOrder, kind: IdKind, query: string | number): void {
	const same = kind === "oid" ? order.oid === query : order.cloid === query;
	if (!same) throw upstreamInvalid("order status");
}

function sameOrder(a: FrontendOrder, b: FrontendOrder): boolean {
	return a.oid === b.oid && a.coin === b.coin && a.side === b.side;
}

interface FeeRow {
	token: string | null;
	untrustedText: string | null;
	amount: string;
}

interface FillSummary {
	averagePrice: string | null;
	fees: FeeRow[];
	fillsComplete: boolean;
	/** What this order's readable recent fills add up to; null when the fills were not read. */
	fillsSize: string | null;
}

/**
 * The exchange's "unknown order" is not "never sent": the page may have handed the order over a moment ago, or not know
 * its outcome, and a redrafted order has a new ID that nothing would match with the first.
 */
const NO_DRAFT_RECORD =
	"The exchange has no record of this draft ID for this account and network right now. That does not prove nothing was submitted: the user may not have confirmed it, may have confirmed it from another account, or the order may still be on its way. Ask the user what Sairn shows and check again in a little while. Do not draft the same order again because of this answer alone.";

const NO_FILLS: FillSummary = { averagePrice: null, fees: [], fillsComplete: true, fillsSize: null };

interface SeenFills {
	/** Some records omit the client ID. Those that name it must agree, even on lookups by number. */
	cloid: string | null;
	/** This order's fills by trade ID. */
	own: Map<number, Fill>;
	/** The order number each trade ID was read with, this order's and others', unreadable fills included. */
	owners: Map<number, number>;
}

function checkClientId(seen: SeenFills, cloid: string | null): void {
	if (cloid === null) return;
	if (seen.cloid !== null && seen.cloid !== cloid) throw upstreamInvalid("order status");
	seen.cloid = cloid;
}

/**
 * Adds one answer's fills to those already read. Every fill with this order number must be on the order's market and
 * side, a fill Sairn could not read must not be this order's (its order number read as another one), a trade must not
 * move to or from this order, and a trade of this order read twice must say the same both times; otherwise the answer
 * fails.
 */
function collectFills(seen: SeenFills, fills: AccountList<Fill>, order: FrontendOrder): void {
	for (const { oid, tid } of [...fills.records, ...fills.skipped]) {
		if (oid === null || tid === null) continue;
		const owner = seen.owners.get(tid) ?? oid;
		if (owner !== oid && (owner === order.oid || oid === order.oid)) throw upstreamInvalid("fill history");
		seen.owners.set(tid, oid);
	}
	if (fills.skipped.some((skipped) => skipped.oid === null || skipped.oid === order.oid)) {
		throw upstreamInvalid("fill history");
	}
	for (const fill of fills.records) {
		if (fill.oid !== order.oid) continue;
		if (fill.coin !== order.coin || fill.side !== order.side) throw upstreamInvalid("fill history");
		checkClientId(seen, fill.cloid);
		const earlier = seen.own.get(fill.tid);
		if (earlier !== undefined && !sameFill(earlier, fill)) throw upstreamInvalid("fill history");
		seen.own.set(fill.tid, fill);
	}
}

/** Two readings of one trade of one order; its market and side are checked against the order. */
function sameFill(a: Fill, b: Fill): boolean {
	return (
		a.time === b.time && a.feeToken === b.feeToken && Big(a.px).eq(b.px) && Big(a.sz).eq(b.sz) && Big(a.fee).eq(b.fee)
	);
}

/**
 * The average price and fees of this order's fills. They are reported only when the order's record gives a filled
 * size and the fills add up to exactly that; fillsSize is reported either way.
 */
function summarizeFills(own: Iterable<Fill>, filledSize: Big | null, book: MarketBook): FillSummary {
	let size = Big(0);
	let value = Big(0);
	const fees = new Map<string, Big>();
	for (const fill of own) {
		size = size.plus(fill.sz);
		value = value.plus(Big(fill.sz).times(fill.px));
		fees.set(fill.feeToken, (fees.get(fill.feeToken) ?? Big(0)).plus(fill.fee));
	}
	const complete = filledSize?.gt(0) === true && size.eq(filledSize);
	return {
		averagePrice: complete ? value.div(size).toFixed() : null,
		fees: complete
			? [...fees].map(([token, amount]) => {
					const { name, untrusted } = knownTokenName(book, token);
					return { token: name, untrustedText: untrusted, amount: amount.toFixed() };
				})
			: [],
		fillsComplete: complete,
		fillsSize: size.toFixed(),
	};
}

function fillNote(progress: OrderProgress, fills: FillSummary): string {
	if (progress.state === "unknown") {
		return fills.fillsSize !== null && Big(fills.fillsSize).gt(0)
			? `${progress.note} fillsSize is what this order's recent fills that Sairn can read add up to; it is not confirmed as the whole order.`
			: progress.note;
	}
	if (progress.filledSize === null || !Big(progress.filledSize).gt(0)) return progress.note;
	if (fills.fillsComplete) return `${progress.note} Average price and fees are computed from this order's fills.`;
	return `${progress.note} The recent fills Sairn can read do not cover the whole filled size, so the average price and fees are left out.`;
}

export const getOrderStatus: ToolDefinition = {
	name: "get_order_status",
	title: "Check an order",
	description:
		"Look up one order by the draftId draft_order returned, a client order ID (0x + 32 hex digits) or an exchange order number. States: waiting_for_trigger, resting, partially_filled, filled, canceled, rejected, unknown. unknown with no record does not prove that nothing was submitted. Report a fill only when this tool says so.",
	inputSchema: objectArguments(
		{
			account: ACCOUNT_ARGUMENT,
			id: { type: "string", pattern: ID_PATTERN, description: "draftId, client order ID or exchange order number." },
		},
		["id"],
	),
	outputSchema: resultSchema({
		id: S.string,
		idKind: S.enumOf(["draft", "cloid", "oid"]),
		status: S.enumOf(ORDER_STATES),
		working: { type: ["boolean", "null"] },
		exchangeStatus: S.nullableString,
		statusTime: S.nullableString,
		market: S.nullableString,
		coin: S.nullableString,
		side: S.nullableEnumOf(["buy", "sell"]),
		orderType: S.nullableString,
		untrustedText: S.nullableString,
		size: S.nullableDecimal,
		filledSize: S.nullableDecimal,
		remainingSize: S.nullableDecimal,
		limitPrice: S.nullableDecimal,
		triggerPrice: S.nullableDecimal,
		reduceOnly: { type: ["boolean", "null"] },
		orderId: S.nullableString,
		cloid: S.nullableString,
		source: S.nullableEnumOf(["draft", "auto", "strategy"]),
		averagePrice: S.nullableDecimal,
		fees: S.array(S.object({ token: S.nullableString, untrustedText: S.nullableString, amount: S.decimal })),
		fillsComplete: S.boolean,
		fillsSize: S.nullableDecimal,
		note: S.string,
	}),
	/**
	 * The record and the fills are two reads: an order may fill between them. When the fills add up to more than the
	 * record shows, the record is read once more, and if they still disagree the state is unknown, never the older one.
	 * Fills do not un-happen: every trade once read stays counted, whatever a later, staler answer leaves out, so the
	 * size, average and fees come from both answers' trades together. The second record must be the same order: a
	 * client ID can come to name another one, and no order inherits another's fills.
	 */
	async run(args, context) {
		const id = args.id as string;
		const { kind, query } = readId(id);
		const account = requireAccount(args);
		const readStatus = async () =>
			readOrderStatus(await context.info.post({ type: "orderStatus", user: account, oid: query }, context.scope));
		let answer = await readStatus();
		const base = { ...commonFields(context.network, account, context.now()), id, idKind: kind };
		if (!answer.found) {
			return {
				...base,
				status: "unknown",
				working: null,
				exchangeStatus: null,
				statusTime: null,
				market: null,
				coin: null,
				side: null,
				orderType: null,
				untrustedText: null,
				size: null,
				filledSize: null,
				remainingSize: null,
				limitPrice: null,
				triggerPrice: null,
				reduceOnly: null,
				orderId: null,
				cloid: null,
				source: null,
				averagePrice: null,
				fees: [],
				fillsComplete: false,
				fillsSize: null,
				note:
					kind === "draft"
						? NO_DRAFT_RECORD
						: "The exchange has no record of this ID for this account and network right now.",
			};
		}
		const book = await context.markets.book(context.scope);
		const seen: SeenFills = { cloid: null, own: new Map(), owners: new Map() };
		const judge = async (record: HistoricalOrder) => {
			checkIdentity(record.order, kind, query);
			checkClientId(seen, record.order.cloid);
			const progress = orderProgress(record);
			const filledSize = progress.filledSize === null ? null : Big(progress.filledSize);
			if (seen.own.size === 0 && progress.state !== "unknown" && filledSize?.gt(0) !== true) {
				return { progress, fills: NO_FILLS, contradicted: false };
			}
			const recent = readFills(
				await context.info.post({ type: "userFills", user: account, aggregateByTime: false }, context.scope),
			);
			collectFills(seen, recent, record.order);
			const fills = summarizeFills(seen.own.values(), filledSize, book);
			return { progress, fills, contradicted: filledSize?.lt(fills.fillsSize ?? 0) === true };
		};
		let judged = await judge(answer);
		if (judged.contradicted) {
			const again = await readStatus();
			if (!again.found || !sameOrder(again.order, answer.order)) throw upstreamInvalid("order status");
			answer = again;
			judged = await judge(answer);
		}
		const { order } = answer;
		const fills: FillSummary = judged.contradicted
			? { ...judged.fills, averagePrice: null, fees: [], fillsComplete: false }
			: judged.fills;
		const progress = judged.contradicted ? contradictedByFills() : judged.progress;
		return {
			...base,
			status: progress.state,
			working: progress.working,
			exchangeStatus: answer.status.value,
			statusTime: new Date(answer.statusTimestamp).toISOString(),
			market: book.byCoin.get(order.coin)?.id ?? null,
			coin: order.coin,
			side: order.side,
			orderType: order.orderType.value,
			untrustedText: untrustedFields({ orderType: order.orderType.text, status: answer.status.text }),
			size: order.origSz,
			filledSize: progress.filledSize,
			remainingSize: progress.remainingSize,
			limitPrice: order.limitPx,
			triggerPrice: order.triggerPx,
			reduceOnly: order.reduceOnly,
			orderId: String(order.oid),
			cloid: order.cloid,
			source: order.cloid === null ? null : readOrderSource(order.cloid),
			...fills,
			note: fillNote(progress, fills),
		};
	},
};
