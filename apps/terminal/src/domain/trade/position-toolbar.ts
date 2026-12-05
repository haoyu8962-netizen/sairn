import Big from "big.js";
import { toBig } from "@/lib/trade/numbers";

export type PositionDirectionFilter = "all" | "long" | "short";
export type PositionMarginFilter = "all" | "cross" | "isolated";

export interface PositionMarketIdentity {
	coin: string;
	dex: string;
}

export type PositionMarketFilter =
	| { type: "all" }
	| { type: "current" }
	| { type: "market"; market: PositionMarketIdentity };

interface FilterablePosition extends PositionMarketIdentity {
	szi: string;
	leverage?: { type?: string };
}

interface ReadyItemCountInput {
	isConnected: boolean;
	isReady: boolean;
	count: number;
}

interface PositionPnlInput {
	unrealizedPnl: string;
}

interface LiquidationProximityInput {
	markPx: string | null | undefined;
	liquidationPx: string | null | undefined;
	proximity: string | number;
}

export const ALL_POSITION_MARKETS: PositionMarketFilter = { type: "all" };
export const CURRENT_POSITION_MARKET: PositionMarketFilter = { type: "current" };

function matchesMarket(position: PositionMarketIdentity, market: PositionMarketIdentity | null): boolean {
	return market !== null && position.coin === market.coin && position.dex === market.dex;
}

function matchesDirection(position: FilterablePosition, direction: PositionDirectionFilter): boolean {
	if (direction === "all") return true;

	const size = toBig(position.szi);
	if (!size) return false;
	return direction === "long" ? size.gt(0) : size.lt(0);
}

function matchesMargin(position: FilterablePosition, margin: PositionMarginFilter): boolean {
	return margin === "all" || position.leverage?.type === margin;
}

export function filterPositions<T extends FilterablePosition>(
	positions: readonly T[],
	direction: PositionDirectionFilter,
	marketFilter: PositionMarketFilter,
	currentMarket: PositionMarketIdentity | null,
	marginFilter: PositionMarginFilter = "all",
): T[] {
	return positions.filter((position) => {
		if (!matchesDirection(position, direction)) return false;
		if (!matchesMargin(position, marginFilter)) return false;
		if (marketFilter.type === "all") return true;
		if (marketFilter.type === "current") return matchesMarket(position, currentMarket);
		return matchesMarket(position, marketFilter.market);
	});
}

export function getReadyItemCount({ isConnected, isReady, count }: ReadyItemCountInput): number | null {
	return isConnected && isReady ? count : null;
}

export function getTotalPositionUnrealizedPnl(positions: readonly PositionPnlInput[]): string | null {
	let total = Big(0);

	for (const position of positions) {
		const unrealizedPnl = toBig(position.unrealizedPnl);
		if (!unrealizedPnl) return null;
		total = total.plus(unrealizedPnl);
	}

	return total.toString();
}

export type PositionSortKey = "default" | "pnl" | "roe" | "positionValue" | "market";
export type PositionSortDirection = "desc" | "asc";

export interface PositionSort {
	key: PositionSortKey;
	direction: PositionSortDirection;
}

interface SortablePosition {
	unrealizedPnl: string;
	returnOnEquity: string;
	positionValue: string;
}

export const DEFAULT_POSITION_SORT: PositionSort = { key: "default", direction: "desc" };

export function getInitialPositionSortDirection(key: PositionSortKey): PositionSortDirection {
	return key === "market" ? "asc" : "desc";
}

export function selectPositionSortKey(key: PositionSortKey): PositionSort {
	return { key, direction: getInitialPositionSortDirection(key) };
}

function compareCodePoints(left: string, right: string): number {
	const leftPoints = Array.from(left);
	const rightPoints = Array.from(right);
	const length = Math.min(leftPoints.length, rightPoints.length);
	for (let index = 0; index < length; index += 1) {
		const difference = (leftPoints[index].codePointAt(0) ?? 0) - (rightPoints[index].codePointAt(0) ?? 0);
		if (difference !== 0) return difference;
	}
	return leftPoints.length - rightPoints.length;
}

function readNumericSortValue(position: SortablePosition, key: "pnl" | "roe" | "positionValue"): Big | null {
	if (key === "pnl") return toBig(position.unrealizedPnl);
	if (key === "roe") return toBig(position.returnOnEquity);
	return toBig(position.positionValue);
}

function sortByValue<T, V>(
	positions: readonly T[],
	sign: 1 | -1,
	compare: (left: V, right: V) => number,
	read: (position: T) => V | null,
): readonly T[] {
	const entries = positions.map((position, index) => ({ position, index, value: read(position) }));
	entries.sort((left, right) => {
		if (left.value === null && right.value === null) return left.index - right.index;
		if (left.value === null) return 1;
		if (right.value === null) return -1;
		const difference = compare(left.value, right.value);
		return difference === 0 ? left.index - right.index : sign * difference;
	});
	return entries.map((entry) => entry.position);
}

/**
 * Orders positions for display only. `default` returns the input untouched. Numeric keys compare the protocol
 * decimal strings with Big.js; collateral differs between HIP-3 DEXs and is compared without conversion. Market
 * names compare case-insensitively by code point. Missing or unparsable values sort last in both directions, and
 * equal values keep their source order.
 */
export function sortPositions<T extends SortablePosition>(
	positions: readonly T[],
	sort: PositionSort,
	getMarketName: (position: T) => string | null | undefined,
): readonly T[] {
	const { key } = sort;
	if (key === "default") return positions;
	const sign = sort.direction === "asc" ? 1 : -1;
	if (key === "market") {
		return sortByValue(positions, sign, compareCodePoints, (position) => {
			const name = getMarketName(position);
			return name ? name.toLowerCase() : null;
		});
	}
	return sortByValue(
		positions,
		sign,
		(left: Big, right: Big) => left.cmp(right),
		(position) => readNumericSortValue(position, key),
	);
}

export function getPositionFundingPayment(sinceOpen: string): string | null {
	const funding = toBig(sinceOpen);
	return funding ? funding.times(-1).toFixed() : null;
}

export function isLiquidationPriceNear({ markPx, liquidationPx, proximity }: LiquidationProximityInput): boolean {
	const mark = toBig(markPx);
	const liquidation = toBig(liquidationPx);
	const threshold = toBig(proximity);
	if (!mark?.gt(0) || !liquidation?.gt(0) || !threshold?.gte(0)) return false;
	return liquidation.minus(mark).abs().div(mark).lte(threshold);
}
