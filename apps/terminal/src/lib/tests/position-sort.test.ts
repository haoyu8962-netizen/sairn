import { describe, expect, it } from "vitest";
import {
	DEFAULT_POSITION_SORT,
	getInitialPositionSortDirection,
	type PositionSort,
	selectPositionSortKey,
	sortPositions,
} from "@/domain/trade/position-toolbar";

interface Row {
	id: string;
	market: string | null;
	unrealizedPnl: string;
	returnOnEquity: string;
	positionValue: string;
}

function row(id: string, values: Partial<Omit<Row, "id">> = {}): Row {
	return { id, market: id, unrealizedPnl: "0", returnOnEquity: "0", positionValue: "0", ...values };
}

function ids(rows: readonly Row[], sort: PositionSort): string[] {
	return sortPositions(rows, sort, (position) => position.market).map((position) => position.id);
}

describe("sortPositions", () => {
	const rows = [
		row("A", { unrealizedPnl: "-5", returnOnEquity: "0.3", positionValue: "100", market: "eth" }),
		row("B", { unrealizedPnl: "12.5", returnOnEquity: "-0.1", positionValue: "2500", market: "BTC" }),
		row("C", { unrealizedPnl: "3", returnOnEquity: "1.2", positionValue: "40", market: "SMALL2000" }),
	];

	it("returns the source array untouched for Default", () => {
		const sorted = sortPositions(rows, DEFAULT_POSITION_SORT, (position) => position.market);
		expect(sorted).toBe(rows);
		expect(ids(rows, { key: "default", direction: "asc" })).toEqual(["A", "B", "C"]);
	});

	it("sorts by PNL, ROE and position value in both directions", () => {
		expect(ids(rows, { key: "pnl", direction: "desc" })).toEqual(["B", "C", "A"]);
		expect(ids(rows, { key: "pnl", direction: "asc" })).toEqual(["A", "C", "B"]);
		expect(ids(rows, { key: "roe", direction: "desc" })).toEqual(["C", "A", "B"]);
		expect(ids(rows, { key: "roe", direction: "asc" })).toEqual(["B", "A", "C"]);
		expect(ids(rows, { key: "positionValue", direction: "desc" })).toEqual(["B", "A", "C"]);
		expect(ids(rows, { key: "positionValue", direction: "asc" })).toEqual(["C", "A", "B"]);
	});

	it("sorts market names case-insensitively by code point, A to Z ascending", () => {
		expect(ids(rows, { key: "market", direction: "asc" })).toEqual(["B", "A", "C"]);
		expect(ids(rows, { key: "market", direction: "desc" })).toEqual(["C", "A", "B"]);
		const accents = [row("x", { market: "é" }), row("y", { market: "Z" }), row("z", { market: "a" })];
		expect(ids(accents, { key: "market", direction: "asc" })).toEqual(["z", "y", "x"]);
		const astral = [row("p", { market: "\u{1F600}" }), row("q", { market: "￿" })];
		expect(ids(astral, { key: "market", direction: "asc" })).toEqual(["q", "p"]);
	});

	it("keeps the source order for equal values in both directions", () => {
		const ties = [
			row("1", { unrealizedPnl: "2" }),
			row("2", { unrealizedPnl: "2.000" }),
			row("3", { unrealizedPnl: "1" }),
		];
		expect(ids(ties, { key: "pnl", direction: "desc" })).toEqual(["1", "2", "3"]);
		expect(ids(ties, { key: "pnl", direction: "asc" })).toEqual(["3", "1", "2"]);
		const names = [row("1", { market: "ETH" }), row("2", { market: "eth" })];
		expect(ids(names, { key: "market", direction: "asc" })).toEqual(["1", "2"]);
		expect(ids(names, { key: "market", direction: "desc" })).toEqual(["1", "2"]);
	});

	it("puts missing or unparsable values last in both directions, in source order", () => {
		const gaps = [
			row("bad", { unrealizedPnl: "n/a", market: null }),
			row("one", { unrealizedPnl: "1", market: "B" }),
			row("empty", { unrealizedPnl: "", market: "" }),
			row("two", { unrealizedPnl: "2", market: "A" }),
		];
		expect(ids(gaps, { key: "pnl", direction: "desc" })).toEqual(["two", "one", "bad", "empty"]);
		expect(ids(gaps, { key: "pnl", direction: "asc" })).toEqual(["one", "two", "bad", "empty"]);
		const roeGaps = [
			row("bad", { returnOnEquity: "n/a", positionValue: "" }),
			row("one", { returnOnEquity: "0.1", positionValue: "10" }),
			row("two", { returnOnEquity: "0.2", positionValue: "20" }),
		];
		for (const key of ["roe", "positionValue"] as const) {
			expect(ids(roeGaps, { key, direction: "desc" })).toEqual(["two", "one", "bad"]);
			expect(ids(roeGaps, { key, direction: "asc" })).toEqual(["one", "two", "bad"]);
		}
		expect(ids(gaps, { key: "market", direction: "asc" })).toEqual(["two", "one", "bad", "empty"]);
		expect(ids(gaps, { key: "market", direction: "desc" })).toEqual(["one", "two", "bad", "empty"]);
	});

	it("compares large and negative decimal strings exactly instead of as numbers", () => {
		const precise = [
			row("low", { positionValue: "90071992547409930.1" }),
			row("high", { positionValue: "90071992547409930.2" }),
			row("neg-small", { positionValue: "-0.000000000000000001" }),
			row("neg-large", { positionValue: "-12345678901234567890" }),
		];
		expect(Number("90071992547409930.1")).toBe(Number("90071992547409930.2"));
		expect(ids(precise, { key: "positionValue", direction: "desc" })).toEqual([
			"high",
			"low",
			"neg-small",
			"neg-large",
		]);
		expect(ids(precise, { key: "positionValue", direction: "asc" })).toEqual(["neg-large", "neg-small", "low", "high"]);
	});

	it("does not mutate its input", () => {
		const copy = [...rows];
		sortPositions(rows, { key: "pnl", direction: "desc" }, (position) => position.market);
		expect(rows).toEqual(copy);
	});

	it("starts PNL, ROE and position value high to low and Market A to Z", () => {
		expect(getInitialPositionSortDirection("pnl")).toBe("desc");
		expect(getInitialPositionSortDirection("roe")).toBe("desc");
		expect(getInitialPositionSortDirection("positionValue")).toBe("desc");
		expect(getInitialPositionSortDirection("market")).toBe("asc");
		expect(selectPositionSortKey("market")).toEqual({ key: "market", direction: "asc" });
		expect(DEFAULT_POSITION_SORT.key).toBe("default");
	});
});
