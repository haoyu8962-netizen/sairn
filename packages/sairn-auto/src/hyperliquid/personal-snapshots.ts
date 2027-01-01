import type { DraftNetwork, MarketEntry, PerpMetaInput, SpotMetaInput } from "@sairn/hl-core/market-ids";
import { buildMarketDirectory } from "@sairn/hl-core/market-ids";
import { isDraftMarket } from "@sairn/hl-core/order-link";
import { isValidSizeDecimalsForAsset } from "@sairn/hl-core/rounding";
import Big from "big.js";
import { ensure, isMarket, type Market } from "../personal/contract.ts";
import { readBalances } from "./account-answers.ts";
import { readDecimal, readFlag, readInteger, readList, readObject, readText, UnreadableAnswerError } from "./fields.ts";

export interface Instrument extends MarketEntry {
	id: Market;
	token?: number;
}
export interface Quote {
	mark: string;
	bid: string;
	ask: string;
	time: number;
}
export interface Leverage {
	marginMode: "isolated" | "cross";
	leverage: number;
}
export interface Capacity extends Leverage {
	maxBuy: string;
	maxSell: string;
	buyMargin: string;
	sellMargin: string;
	mark: string;
}
export interface Position extends Leverage {
	coin: string;
	size: string;
	entryPrice: string;
	value: string;
	unrealizedPnl: string;
	liquidationPrice: string | null;
}
export interface OpenOrder {
	coin: string;
	oid: number;
	buy: boolean;
	size: string;
	originalSize: string;
	isPositionTpsl: boolean;
	limitPrice: string;
	triggerPrice?: string;
	reduceOnly: boolean;
	hasChildren: boolean;
	kind: string;
}
export interface Snapshot {
	time: number;
	positions: Position[];
	orders: OpenOrder[];
	perpAccountValue: string;
	perpWithdrawable: string;
	balances: Map<number, { total: string; available: string; hold: string }>;
}

export function readable(ok: unknown): asserts ok {
	if (!ok) throw new UnreadableAnswerError("complete and matching account and market data");
}
export function unsigned(value: unknown, positive = false) {
	const amount = Big(readDecimal(value));
	readable(positive ? amount.gt(0) : amount.gte(0));
	return amount.toFixed();
}

export function instruments(network: DraftNetwork, perp: unknown, spot: unknown) {
	const perpMeta = perp ? (readObject(perp) as unknown as PerpMetaInput) : null;
	const spotMeta = spot ? (readObject(spot) as unknown as SpotMetaInput) : null;
	const directory = buildMarketDirectory(network, perpMeta, spotMeta);
	const result = new Map<Market, Instrument>();
	for (const m of directory.markets) {
		if (!isMarket(m.id) || !isDraftMarket(network, m)) continue;
		readable(
			!result.has(m.id) &&
				isValidSizeDecimalsForAsset(m.assetId, m.szDecimals) &&
				directory.byAssetId.get(m.assetId) === m,
		);
		if (m.kind === "perp") {
			readable(readInteger(m.maxLeverage) > 0);
			result.set(m.id, { ...m, id: m.id });
		} else {
			const pairs = spotMeta?.universe.filter((p) => p.index === m.assetId - 10000);
			readable(pairs?.length === 1 && pairs[0].tokens.length === 2);
			const token = readInteger(pairs[0].tokens[0]);
			readable(token > 0 && spotMeta?.tokens.filter((t) => t.index === token).length === 1);
			result.set(m.id, { ...m, id: m.id, token });
		}
	}
	return result;
}

export function findInstrument(directory: Map<Market, Instrument>, market: Market) {
	const m = directory.get(market);
	ensure(m, "MARKET_UNAVAILABLE", "当前网络没有可核对的这个市场。");
	return m;
}

export function readQuote(m: Instrument, mark: string, book: unknown, now: number): Quote {
	const { time, coin, levels } = readObject(book);
	const sides = readList(levels);
	readable(coin === m.coin && sides.length === 2);
	const at = readInteger(time);
	ensure(now - at <= 5000 && at - now <= 2000, "STALE_BOOK", "盘口时间已过期或超前，请稍后重新询价。");
	const bids = readList(sides[0]),
		asks = readList(sides[1]);
	ensure(
		bids.length && asks.length,
		"EMPTY_BOOK",
		"当前缺少买盘或卖盘，无法核对双边报价。请等待流动性恢复，不会下单。",
	);
	const bid = unsigned(readObject(bids[0]).px, true);
	const ask = unsigned(readObject(asks[0]).px, true);
	ensure(Big(bid).lt(ask), "CROSSED_BOOK", "买卖盘价格交叉或相同，请稍后重新询价。");
	ensure(
		Big(bid).gte(Big(mark).times("0.97")) && Big(ask).lte(Big(mark).times("1.03")),
		"BOOK_DEVIATION",
		"买一或卖一偏离标记价超过 3%，无法核对保护价。请等待盘口恢复，不会下单。",
	);
	return { mark, bid, ask, time: at };
}

function readLeverage(value: unknown): Leverage {
	const l = readObject(value);
	readable((l.type === "cross" || l.type === "isolated") && readInteger(l.value) > 0);
	return { leverage: readInteger(l.value), marginMode: l.type };
}

export function readCapacity(input: unknown, owner: string, coin: string): Capacity {
	const raw = readObject(input);
	readable(readText(raw.user).toLowerCase() === owner && raw.coin === coin);
	const sizes = readList(raw.maxTradeSzs),
		margin = readList(raw.availableToTrade);
	readable(sizes.length === 2 && margin.length === 2);
	return {
		...readLeverage(raw.leverage),
		maxBuy: unsigned(sizes[0]),
		maxSell: unsigned(sizes[1]),
		buyMargin: unsigned(margin[0]),
		sellMargin: unsigned(margin[1]),
		mark: unsigned(raw.markPx, true),
	};
}

function readPositions(value: unknown): Position[] {
	const seen = new Set<string>();
	return readList(value).map((entry) => {
		const p = readObject(readObject(entry).position);
		const coin = readText(p.coin);
		readable(!seen.has(coin));
		seen.add(coin);
		return {
			coin,
			size: Big(readDecimal(p.szi)).toFixed(),
			entryPrice: unsigned(p.entryPx),
			value: unsigned(p.positionValue),
			unrealizedPnl: Big(readDecimal(p.unrealizedPnl)).toFixed(),
			liquidationPrice: p.liquidationPx === null ? null : unsigned(p.liquidationPx),
			...readLeverage(p.leverage),
		};
	});
}

export function readOrders(value: unknown): OpenOrder[] {
	const seen = new Set<number>();
	return readList(value).map((raw) => {
		const o = readObject(raw);
		const oid = readInteger(o.oid);
		readable(oid > 0 && !seen.has(oid) && (o.side === "B" || o.side === "A"));
		seen.add(oid);
		const type = readText(o.orderType);
		const kind = /^(?:(?:Stop |Take Profit )?(?:Limit|Market)|Twap Slice)$/.test(type) ? type : "other";
		// A trailing stop that waits for its activation has no trigger price yet.
		const trigger = readFlag(o.isTrigger) ? unsigned(o.triggerPx, kind !== "other") : "0";
		return {
			coin: readText(o.coin),
			oid,
			buy: o.side === "B",
			size: unsigned(o.sz),
			originalSize: unsigned(o.origSz),
			isPositionTpsl: readFlag(o.isPositionTpsl),
			limitPrice: unsigned(o.limitPx),
			...(Big(trigger).gt(0) ? { triggerPrice: trigger } : {}),
			reduceOnly: readFlag(o.reduceOnly),
			hasChildren: readList(o.children).length > 0,
			kind,
		};
	});
}

export function readSnapshot(perp: unknown, spot: unknown, orders: unknown): Snapshot {
	const account = readObject(perp);
	const balances: Snapshot["balances"] = new Map();
	for (const b of readBalances(spot)) {
		readable(!balances.has(b.token) && b.token >= 0 && Big(b.hold).gte(0));
		const free = Big(b.total).minus(b.hold);
		balances.set(b.token, {
			total: Big(b.total).toFixed(),
			hold: Big(b.hold).toFixed(),
			available: free.gt(0) ? free.toFixed() : "0",
		});
	}
	const maintenance = readObject(spot).tokenToAvailableAfterMaintenance;
	if (maintenance !== undefined) {
		const seen = new Set<number>();
		for (const entry of readList(maintenance)) {
			const [key, value] = readList(entry),
				index = readInteger(key),
				amount = Big(readDecimal(value));
			readable(!seen.has(index));
			seen.add(index);
			const balance = balances.get(index);
			if (balance && amount.lt(balance.available)) balance.available = amount.gt(0) ? amount.toFixed() : "0";
		}
	}
	return {
		time: readInteger(account.time),
		balances,
		perpAccountValue: Big(readDecimal(readObject(account.marginSummary).accountValue)).toFixed(),
		perpWithdrawable: unsigned(account.withdrawable),
		positions: readPositions(account.assetPositions),
		orders: readOrders(orders),
	};
}

/** Only known market names and numeric fields may reach the client. Never echo an arbitrary coin or an account. */
export function accountReport(snapshot: Snapshot, directory: Map<Market, Instrument>, sharedBalance: boolean) {
	const names = new Map([...directory.values()].map((m) => [m.coin, m.id]));
	const tokens = new Map<number, string>([[0, "USDC"]]);
	for (const m of directory.values()) if (m.token !== undefined) tokens.set(m.token, m.base);
	const { perpAccountValue, perpWithdrawable, balances, positions, orders } = snapshot;
	const supportedPositions = positions.flatMap(({ coin, ...rest }) =>
		names.has(coin) ? [{ market: names.get(coin), ...rest }] : [],
	);
	const supportedOrders = orders.flatMap(({ coin, ...rest }) =>
		names.has(coin) ? [{ market: names.get(coin), ...rest }] : [],
	);
	return {
		// Unified accounts collateralize both markets from a single spot balance.
		sharedBalance,
		...(sharedBalance ? {} : { perpAccountValue, perpWithdrawable }),
		balances: [...tokens].map(([token, asset]) => ({
			asset,
			...(balances.get(token) ?? { total: "0", hold: "0", available: "0" }),
		})),
		positions: supportedPositions,
		orders: supportedOrders.slice(0, 100),
		otherPositions: positions.length - supportedPositions.length,
		otherOrders: orders.length - Math.min(100, supportedOrders.length),
		otherTokens: [...balances.keys()].filter((key) => !tokens.has(key)).length,
	};
}
