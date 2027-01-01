import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { directoryPaths } from "../journal/directory.ts";
import { PersonalBook } from "../personal/book.ts";
import { CANCEL, Fixture, LONG, noAbort, OWNER, POLICY, SET, SPOT, solFixture } from "./personal-fixture.ts";

describe("personal trading with the real signer and a synthetic exchange", () => {
	it.each(["mainnet", "testnet"] as const)("uses available spot while perps have money on %s", async (network) => {
		const f = new Fixture(network);
		const account = await f.send("get_account");
		expect(account.data).toMatchObject({
			perpAccountValue: "25",
			balances: [
				{ asset: "USDC", available: "20" },
				{ asset: "BTC", available: "0.0005" },
			],
		});
		expect(JSON.stringify(account)).not.toContain(OWNER);
		const params = await f.preview(SPOT);
		expect(f.submitted).toEqual([]);
		const result = await f.send("place_order", params);
		expect(result.data).toMatchObject({ state: "filled", filledSize: "0.00015", averagePrice: "100000" });
		expect(f.submitted[0]).toMatchObject({
			action: {
				type: "order",
				orders: [
					{
						a: network === "mainnet" ? 10142 : 11054,
						b: true,
						r: false,
						s: "0.00015",
						p: "100500",
						t: { limit: { tif: "Ioc" } },
					},
				],
				grouping: "na",
			},
			nonce: f.now,
			expiresAfter: f.now + 15000,
		});
		expect(Object.keys(f.submitted[0])).toEqual(["action", "nonce", "signature", "expiresAfter"]);
		expect((await f.send("place_order", params)).data.state).toBe("filled");
		expect(f.submitted).toHaveLength(1);
		expect(f.promptTexts).toHaveLength(1);
		expect(f.promptTexts[0]).toContain("0.00015");
		f.restart();
		expect((await f.send("preview_order", { ...SPOT, notional: "20" })).data.code).toBe("DUPLICATE");
		expect((await f.send("get_order", { requestId: SPOT.requestId })).data.state).toBe("filled");
	});
	it("does not spend frozen USDC, perps or margin on spot", async () => {
		const f = new Fixture();
		f.hold = "16";
		expect((await f.send("preview_order", SPOT)).data.code).toBe("SPOT_FUNDS");
		f.spot = "0";
		f.hold = "0";
		expect((await f.send("preview_order", LONG)).data.state).toBe("not_submitted");
		f.perp = "0";
		expect((await f.send("preview_order", LONG)).data.code).toBe("PERP_FUNDS");
		expect(f.calls).toBe(0);
	});
	it("sells only held spot and uses the sell-side bound", async () => {
		const f = new Fixture();
		const sell = { market: SPOT.market, requestId: "sell", action: "sell_spot", size: "0.00015", limitPrice: "99999" };
		expect((await f.send("preview_order", { ...sell, size: "0.00051" })).data.code).toBe("ORDER_LIMIT");
		expect((await f.place(sell)).data.state).toBe("filled");
		expect(f.submitted[0].action.orders?.[0]).toMatchObject({ b: false, r: false, p: "99999" });
	});
	it.each([true, false])("opens with a linked stop, then checks coverage. Long=%s", async (buy) => {
		const f = new Fixture();
		const result = await f.place({
			...LONG,
			action: buy ? "open_long" : "open_short",
			stopLoss: buy ? "96000" : "104000",
		});
		expect(result.data).toMatchObject({ state: "filled", protection: "verified" });
		const { orders, grouping } = f.submitted[0].action;
		expect(grouping).toBe("normalTpsl");
		expect(orders).toMatchObject([
			{ a: 0, b: buy, s: LONG.size, r: false, t: { limit: { tif: "Ioc" } } },
			{
				a: 0,
				b: !buy,
				s: LONG.size,
				r: true,
				t: { trigger: { isMarket: true, tpsl: "sl", triggerPx: buy ? "96000" : "104000" } },
			},
		]);
		expect(orders?.[0].c).not.toBe(orders?.[1].c);
		expect(f.reads.filter((x) => x === "orderStatus")).toHaveLength(2);
	});
	// A fixed public quote, synthetic account and no exchange transport. These boundary values are not order defaults.
	it.each([
		{ side: "long", size: "0.22", smaller: "0.21", highestStop: "60.557", stop: "59.091", lowerTick: "59.09" },
		{ side: "short", size: "0.18", smaller: "0.17", highestStop: "72.307", stop: "72.223", lowerTick: "72.222" },
	])(
		"checks both minimums and immediately reduces a filled SOL $side to zero",
		async ({ side, size, smaller, highestStop, stop, lowerTick }) => {
			const f = solFixture();
			f.mark = f.ask = "60.559";
			f.bid = "60.558";
			const buy = side === "long";
			f.fillPrice = buy ? f.ask : f.bid;
			const entry = { market: "perp:SOL", action: `open_${side}`, requestId: "open", size, stopLoss: stop };
			// Even the highest permitted trigger cannot protect the next smaller lot.
			const tooSmall = await f.send("preview_order", { ...entry, size: smaller, stopLoss: highestStop });
			expect(tooSmall.data.code).toBe("STOP_MIN");
			expect((await f.send("preview_order", { ...entry, stopLoss: lowerTick })).data.code).toBe("STOP_MIN");
			expect(f.calls).toBe(0);
			const opened = await f.place(entry);
			expect(opened.data).toMatchObject({ state: "filled", filledSize: size, protection: "verified" });
			expect(f.submitted[0].action.orders?.[1]).toMatchObject({
				b: !buy,
				r: true,
				s: size,
				t: { trigger: { triggerPx: stop, isMarket: true, tpsl: "sl" } },
			});
			// No clock advance, restart, or budget reset between opening and reducing.
			f.fillPrice = buy ? f.bid : f.ask;
			const closed = await f.place({
				market: entry.market,
				action: `close_${side}`,
				requestId: "close",
				size: opened.data.filledSize,
			});
			expect(closed.data).toMatchObject({ state: "filled", filledSize: size });
			expect(f.submitted[1].action.orders).toMatchObject([{ b: !buy, r: true, s: size, t: { limit: { tif: "Ioc" } } }]);
			expect(f.promptTexts).toHaveLength(2);
			expect(f.submitted).toHaveLength(2);
			expect(f.position).toBe("0");
			expect(f.book.unresolved).toHaveLength(0);
		},
	);
	it("never calls a partial fill protected merely because the stop was sent", async () => {
		const f = new Fixture();
		f.incomplete = true;
		f.stopExists = false;
		const result = await f.place(LONG);
		expect(result).toMatchObject({
			isError: true,
			data: { state: "partial", filledSize: "0.0001", protection: "unverified" },
		});
		expect(f.submitted).toHaveLength(1);
		f.orders = [f.protectedOrder()];
		expect((await f.send("get_order", { requestId: LONG.requestId })).data.protection).toBe("verified");
	});
	it("checks side-specific capacity, isolated settings and existing exposure", async () => {
		const f = new Fixture();
		f.longMax = "0.0001";
		expect((await f.send("preview_order", LONG)).data.code).toBe("PERP_FUNDS");
		f.longMax = "0.001";
		f.isolated = false;
		expect((await f.send("preview_order", LONG)).data.code).toBe("LEVERAGE_LIMIT");
		f.isolated = true;
		f.leverage = 4;
		expect((await f.send("preview_order", LONG)).data.code).toBe("LEVERAGE_LIMIT");
		f.leverage = 1;
		f.position = "-0.00012";
		expect((await f.send("preview_order", LONG)).data.code).toBe("NO_REVERSAL");
		expect(f.calls).toBe(0);
	});
	it.each(["close_long", "close_short", "take_profit", "stop_loss"])(
		"sets exchange reduce-only for %s",
		async (action) => {
			const f = new Fixture();
			f.position = action === "close_short" ? "-0.00015" : "0.00015";
			const price = action === "take_profit" ? "106000" : action === "stop_loss" ? "95000" : null;
			const intent = {
				action,
				requestId: "reduce",
				market: "perp:BTC",
				...(price ? { triggerPrice: price } : { size: "0.00015" }),
			};
			expect((await f.place(intent)).data.state).toBe(price ? "open" : "filled");
			expect(f.submitted[0].action.orders?.[0]).toMatchObject({ r: true, b: action === "close_short", s: "0.00015" });
		},
	);
	it("refuses reversal, an unsafe stop, a missing stop and a second wider stop", async () => {
		const f = new Fixture();
		expect((await f.send("preview_order", { ...LONG, stopLoss: "70000" })).data.code).toBe("STOP_DISTANCE");
		expect((await f.send("preview_order", { ...LONG, stopLoss: "104000" })).data.code).toBe("TRIGGER_SIDE");
		expect((await f.send("preview_order", { ...LONG, stopLoss: "86000" })).data.code).toBe("STOP_MIN");
		f.position = "0.00015";
		f.orders = [f.protectedOrder()];
		const close = { action: "close_long", requestId: "close", market: LONG.market, size: "0.00016" };
		expect((await f.send("preview_order", close)).data.code).toBe("OVERCLOSE");
		expect((await f.send("preview_order", { ...close, action: "stop_loss", triggerPrice: "95000" })).data.code).toBe(
			"STOP_UNSAFE",
		);
		expect(f.submitted).toEqual([]);
	});
	it("configures leverage only when flat and only by explicit action", async () => {
		const f = new Fixture();
		expect((await f.send("preview_order", { ...SET, leverage: 4 })).data.code).toBe("LEVERAGE_LIMIT");
		f.orders = [f.order()];
		expect((await f.send("preview_order", SET)).data.code).toBe("POSITION_EXISTS");
		f.orders = [];
		expect((await f.place(SET)).data.state).toBe("updated");
		expect(f.submitted[0].action).toEqual({ type: "updateLeverage", asset: 0, isCross: false, leverage: 3 });
	});
	it("revalidates an exact non-trigger order and sends only a fast cancel", async () => {
		const f = new Fixture();
		f.orders = [f.protectedOrder()];
		expect((await f.send("preview_order", CANCEL)).data.code).toBe("ORDER_MISMATCH");
		f.orders = [f.order()];
		const ready = await f.preview(CANCEL);
		f.orders = [f.order({ sz: "0.0001" })];
		expect((await f.send("place_order", ready)).data.code).toBe("CHANGED");
		expect((await f.place(CANCEL)).data.state).toBe("canceled");
		expect(f.submitted[0].action).toEqual({ type: "cancel", cancels: [{ a: 0, o: 501 }], f: true });
	});
});
describe("before signing and recovery", () => {
	it("treats sleep as elapsed time while a local action or a private disclosure awaits approval", async () => {
		const f = new Fixture();
		f.confirm = async () => {
			f.now += 31_000;
			return true;
		};
		const params = await f.preview(SPOT);
		expect((await f.send("place_order", params)).data.code).toBe("DECLINED");
		const previous = f.reads.length;
		expect((await f.send("get_account", {}, "preview")).data.code).toBe("DECLINED");
		expect(f.reads).toHaveLength(previous);
		expect(f.calls).toBe(0);
	});
	it.each([
		[
			"APPROVAL",
			(f: Fixture) => {
				f.approved = false;
			},
		],
		[
			"APPROVAL",
			(f: Fixture) => {
				f.roleOwner = `0x${"e".repeat(40)}`;
			},
		],
		[
			"APPROVAL_CHANGED",
			(f: Fixture) => {
				f.until -= 60_000;
			},
		],
		[
			"LEGAL",
			(f: Fixture) => {
				f.allowed = false;
			},
		],
		[
			"REGION",
			(f: Fixture) => {
				f.region = false;
			},
		],
		[
			"MODE_CHANGED",
			(f: Fixture) => {
				f.mode = "unifiedAccount";
			},
		],
		[
			"REQUEST_BUDGET",
			(f: Fixture) => {
				f.budget = 999;
			},
		],
		[
			"SPOT_FUNDS",
			(f: Fixture) => {
				f.spot = "0";
			},
		],
		[
			"NOT_MARKETABLE",
			(f: Fixture) => {
				f.ask = "100700";
			},
		],
		[
			"STALE_BOOK",
			(f: Fixture) => {
				f.quoteDelay = 6000;
			},
		],
		[
			"DUPLICATE",
			(f: Fixture) => {
				f.status = { status: "order" };
			},
		],
		[
			"STALE_PREVIEW",
			(f: Fixture) => {
				f.now += 121000;
			},
		],
	] as const)("vetoes changed evidence %s", async (code, change) => {
		const f = new Fixture();
		const params = await f.preview(SPOT);
		change(f);
		expect((await f.send("place_order", params)).data.code).toBe(code);
		expect(f.calls).toBe(0);
		expect(f.submitted).toHaveLength(0);
	});
	it.each([
		{ owner: OWNER },
		{ vaultAddress: OWNER },
		{ leverage: 10 },
		{ size: "1e3000" },
		{ market: "spot:FAKE/USDC" },
		{ timeInForce: "Gtc" },
		{ requestId: "../../" },
		{ action: "withdraw" },
		{ r: false },
	])("rejects a parameter outside the contract", async (extra) => {
		const f = new Fixture();
		expect((await f.send("preview_order", { ...SPOT, ...extra })).data.code).toBe("INVALID_INPUT");
		expect(f.reads).toEqual([]);
	});
	it("rejects a foreign profile, stale network and stale send before reading", async () => {
		const f = new Fixture();
		for (const changes of [{ profileId: randomUUID() }, { network: "testnet" }, { askedAt: 0 }]) {
			const result = await f.service.answer({ ...f.message("get_account"), ...changes }, noAbort());
			expect(result.isError).toBe(true);
		}
		expect(f.reads).toHaveLength(0);
	});
	it("honours independent rejection, replay resistance, and stop even during confirmation", async () => {
		const f = new Fixture();
		const params = await f.preview(SPOT);
		f.accepted = false;
		expect((await f.send("place_order", params)).data.code).toBe("DECLINED");
		expect((await f.send("place_order", params)).data.code).toBe("NEED_PREVIEW");
		const next = await f.preview(SPOT);
		let release: ((yes: boolean) => void) | undefined;
		f.confirm = () =>
			new Promise((resolve) => {
				release = resolve;
			});
		const pending = f.send("place_order", next);
		expect((await f.send("place_order", next)).data.code).toBe("BUSY");
		await f.send("stop_trading");
		release?.(true);
		expect((await pending).isError).toBe(true);
		expect(f.calls).toBe(0);
		expect(f.submitted).toEqual([]);
	});
	it("aborts on lost client, lock replacement, or failure to sync before signing", async () => {
		const f = new Fixture();
		const params = await f.preview(SPOT);
		const control = new AbortController();
		f.confirm = async () => {
			control.abort();
			return true;
		};
		expect((await f.service.answer(f.message("place_order", params), control.signal)).isError).toBe(true);
		f.confirm = undefined;
		expect(() => PersonalBook.open(f.directory, f.network)).toThrow();
		const save = vi.spyOn(f.book, "save").mockImplementation(() => {
			throw new Error("disk full");
		});
		expect((await f.place(SPOT)).isError).toBe(true);
		save.mockRestore();
		expect(f.submitted).toHaveLength(0);
	});
	it("charges rolling notional across restarts", async () => {
		const f = new Fixture("mainnet", true, { ...POLICY, maxDaily: "25" });
		await f.place(SPOT);
		f.now += 6000;
		f.restart();
		expect((await f.send("preview_order", { ...SPOT, requestId: "two" })).data.code).toBe("DAILY_LIMIT");
		f.now += 86_400_000;
		expect((await f.send("preview_order", { ...SPOT, requestId: "three" })).data.state).toBe("not_submitted");
	});
	it("keeps a lost reply unknown through a torn tail and only resolves by matching live evidence", async () => {
		const f = new Fixture();
		f.ack = false;
		const params = await f.preview(SPOT);
		expect((await f.send("place_order", params)).data.state).toBe("unknown");
		appendFileSync(directoryPaths(f.directory).journal, '{"hash":"ab');
		f.restart();
		f.now += 6000;
		expect(f.book.unresolved).toHaveLength(1);
		expect((await f.send("place_order", params)).data.state).toBe("unknown");
		expect((await f.send("preview_order", LONG)).data.code).toBe("UNRESOLVED");
		expect((await f.send("get_order", { requestId: SPOT.requestId })).data.state).toBe("unknown");
		const first = f.submitted[0].action.orders?.[0];
		const order = f.order({ coin: "@142", side: "B", origSz: first?.s, sz: "0", cloid: first?.c, limitPx: first?.p });
		f.status = { status: "order", order: { order, status: "filled" } };
		expect((await f.send("get_order", { requestId: SPOT.requestId })).data.state).toBe("filled");
		expect(f.submitted).toHaveLength(1);
	});
	it("does not leak raw exchange refusals", async () => {
		const f = new Fixture();
		f.rejection = true;
		const result = await f.place(SPOT);
		expect(result.data.state).toBe("rejected");
		expect(JSON.stringify(result)).not.toContain(OWNER);
	});
});

describe("single-market full exit and private draft controls", () => {
	const exit = { market: LONG.market, action: "close_long", requestId: "all-long", closeAll: true };
	it.each([
		{ size: LONG.size },
		{ notional: "15" },
		{ closeAll: false },
		{ closeAll: 1 },
		{ action: "open_long" },
		{ action: "buy_spot", market: SPOT.market },
		{ action: "stop_loss", triggerPrice: "96000" },
		{ action: "cancel", oid: 501 },
	])("rejects conflicting full-exit input before venue access (%#)", async (fields) => {
		const f = new Fixture();
		expect((await f.send("preview_order", { ...exit, ...fields })).data.code).toBe("INVALID_INPUT");
		expect(f.reads).toEqual([]);
	});
	it.each([
		["0.00016", "CHANGED"],
		["0.0001", "OVERCLOSE"],
		["0", "POSITION_MISMATCH"],
		["-0.00015", "POSITION_MISMATCH"],
	])("rejects a position change to %s at confirmation", async (size, code) => {
		const f = new Fixture();
		f.position = LONG.size;
		const params = await f.preview(exit);
		f.position = size;
		expect((await f.send("place_order", params)).data.code).toBe(code);
		expect(f.calls).toBe(0);
		expect(f.submitted).toHaveLength(0);
	});
	it("a private code never selects a newer preview or a local one, and discarding never submits", async () => {
		const f = new Fixture();
		const requestId = "second";
		const first = await f.send("preview_order", SPOT, "preview");
		const old = String(first.data.reviewCode);
		const second = await f.send("preview_order", { ...SPOT, requestId }, "preview");
		const current = String(second.data.reviewCode);
		expect(f.service.discardPrivate(old)).toContain("未找到");
		expect((await f.service.review(old)).data.code).toBe("NEED_PREVIEW");
		expect(f.service.privateDraft()).toContain(current);
		expect((await f.send("get_order", { requestId })).data.code).toBe("UNKNOWN_REQUEST");
		expect(f.service.discardPrivate(current)).toContain("已丢弃");
		expect((await f.service.review(current)).data.code).toBe("NEED_PREVIEW");
		expect((await f.send("get_order", { requestId }, "preview")).data.code).toBe("UNKNOWN_REQUEST");
		const local = await f.preview(SPOT);
		expect(f.service.privateDraft()).not.toContain(String(local.previewId).slice(0, 8));
		expect(f.service.discardPrivate(String(local.previewId).slice(0, 8))).toContain("未找到");
		expect((await f.send("place_order", local)).data.state).toBe("filled");
		expect(f.submitted).toHaveLength(1);
	});
	it("tells a private client that the run was stopped, not that the person declined", async () => {
		const f = new Fixture();
		await f.place(SPOT);
		const { requestId } = SPOT;
		const lookup = () => f.send("get_order", { requestId }, "preview");
		expect((await lookup()).data.state).toBe("filled");
		f.accepted = false;
		expect((await lookup()).data.code).toBe("DECLINED");
		f.accepted = true;
		await f.send("stop_trading");
		const asked = f.promptTexts.length;
		for (const answer of [
			await lookup(),
			await f.send("get_status", {}, "preview"),
			await f.send("preview_order", { ...SPOT, requestId: "next" }, "preview"),
		]) {
			expect(answer).toMatchObject({ isError: true, data: { code: "STOPPED" } });
			expect(answer.data).toEqual({ code: "STOPPED" });
			expect(answer.text).toContain("lookup");
		}
		expect(f.promptTexts).toHaveLength(asked);
		expect((await f.send("get_order", { requestId })).data.state).toBe("filled");
		expect((await f.send("get_status")).data.stopped).toBe(true);
	});
	it.each(["data request", "order"])("names a stop while the person is asked about one %s", async (kind) => {
		const f = new Fixture();
		const params = await f.preview(SPOT);
		const reads = f.reads.length;
		f.confirm = async (_text, signal) => {
			await f.send("stop_trading");
			return !signal.aborted;
		};
		const answer = await (kind === "order" ? f.send("place_order", params) : f.send("get_account", {}, "preview"));
		expect(answer.data).toEqual({ code: "STOPPED" });
		expect(f.reads).toHaveLength(reads);
		expect(f.calls).toBe(0);
		expect(f.submitted).toEqual([]);
	});
	it("describes an expiring private draft and never revives it after either clock passes the deadline", async () => {
		const f = new Fixture();
		const draft = await f.send("preview_order", SPOT, "preview");
		const prompts = f.promptTexts.length;
		f.now += 119_100;
		expect(f.service.privateDraft()).toContain("剩余约 1 秒");
		expect(f.promptTexts).toHaveLength(prompts);
		f.now += 900;
		expect(f.service.privateDraft()).toContain("已过期");
		expect((await f.send("get_order", { requestId: SPOT.requestId }, "preview")).data.code).toBe("STALE_PREVIEW");
		expect((await f.service.review(String(draft.data.reviewCode))).data.code).toBe("STALE_PREVIEW");
		expect(f.submitted).toHaveLength(0);
	});
});

describe("the last 24 hours of an approval", () => {
	const DAY = 86_400_000;
	const SHORT = { ...LONG, action: "open_short", stopLoss: "104000", requestId: "short" };
	const entries = [LONG, SHORT, SPOT, SET];
	const exits = [
		{ action: "close_long", market: LONG.market, requestId: "exit", size: LONG.size },
		{ action: "stop_loss", market: LONG.market, requestId: "exit", triggerPrice: "97000" },
		{ action: "take_profit", market: LONG.market, requestId: "exit", triggerPrice: "110000" },
		{ action: "sell_spot", market: SPOT.market, requestId: "exit", size: "0.00015" },
		CANCEL,
	];
	/** An account whose approval leaves `spare` more than 24 hours. */
	function nearTheEnd(network: "mainnet" | "testnet", spare: number) {
		const f = new Fixture(network);
		f.now = f.until - DAY - spare;
		return f;
	}
	function laterOnce(f: Fixture, type: string, ms: number) {
		f.infoOverride = (q) => {
			if (q.type !== type) return undefined;
			f.infoOverride = undefined;
			f.now += ms;
			return undefined;
		};
	}

	describe.each(["mainnet", "testnet"] as const)("on %s", (network) => {
		it.each(entries)("sends no $action when they begin while the account is read", async (intent) => {
			const f = nearTheEnd(network, 5_000);
			f.confirm = async () => {
				f.now += 4_500;
				laterOnce(f, "frontendOpenOrders", 750);
				return true;
			};
			const result = await f.place(intent);
			expect(result).toMatchObject({ isError: true, data: { code: "EXPIRING" } });
			expect(f.submitted).toEqual([]);
			expect(f.calls).toBe(0);
			expect(f.book.find(intent.requestId)).toBeUndefined();
		});
		it.each(exits)("still sends $action then", async (intent) => {
			const f = nearTheEnd(network, 5_000);
			f.position = intent.action === "sell_spot" ? "0" : LONG.size;
			if (intent.action === "cancel") f.orders.push(f.order());
			f.confirm = async () => {
				f.now += 4_500;
				laterOnce(f, "frontendOpenOrders", 750);
				return true;
			};
			expect((await f.place(intent)).isError).toBe(false);
			expect(f.submitted).toHaveLength(1);
			expect(f.submitted[0].expiresAfter).toBe(f.now + 15_000);
		});
		it.each(entries)("lets no signature of $action outlive the time for it", async (intent) => {
			const f = nearTheEnd(network, 5_001);
			expect((await f.place(intent)).isError).toBe(false);
			expect(f.submitted).toHaveLength(1);
			expect(f.submitted[0].expiresAfter).toBe(f.until - DAY - 1);
		});
	});
	it.each(entries)("does not start to send $action with less than five seconds to go", async (intent) => {
		const f = nearTheEnd("mainnet", 5_000);
		expect((await f.place(intent)).data.code).toBe("EXPIRING");
		expect(f.submitted).toEqual([]);
		expect(f.calls).toBe(0);
	});
	it.each(["the order is being written down", "the wallet signs"])(
		"records an entry as not sent when they come too close while %s",
		async (moment) => {
			const f = nearTheEnd("mainnet", 5_500);
			const params = await f.preview(LONG);
			if (moment === "the wallet signs")
				f.signed = () => {
					f.now += 1_000;
				};
			else {
				const save = f.book.save.bind(f.book);
				f.book.save = (event) => {
					save(event);
					if (event.type === "reserved") f.now += 1_000;
				};
			}
			expect((await f.send("place_order", params)).data).toMatchObject({ state: "not_sent" });
			expect(f.submitted).toEqual([]);
			expect((await f.send("place_order", params)).data).toMatchObject({ state: "not_sent" });
			expect(f.submitted).toEqual([]);
			expect(f.promptTexts).toHaveLength(1);
			expect(f.book.unresolved).toEqual([]);
		},
	);
	it("names the limit as it is, also when exactly 24 hours are left", async () => {
		const f = nearTheEnd("mainnet", 0);
		const result = await f.send("preview_order", LONG);
		expect(result).toMatchObject({ data: { code: "EXPIRING" }, text: expect.stringContaining("不超过 24 小时") });
		f.now -= 1;
		expect((await f.send("preview_order", { ...LONG, requestId: "before" })).data.state).toBe("not_submitted");
	});
});

describe("a trailing stop that waits for its activation", () => {
	const close = { action: "close_long", market: LONG.market, requestId: "exit", size: LONG.size };
	const trailing = (f: Fixture, props: Record<string, unknown> = {}) =>
		f.order({
			oid: 777,
			coin: "ETH",
			orderType: "Trailing Stop Market",
			isTrigger: true,
			reduceOnly: true,
			triggerPx: "0.0",
			triggerCondition: "retracement 1%, activation above 110000, best waiting",
			...props,
		});
	it("reports it as an unsupported order with no trigger price, and with one after activation", async () => {
		const f = new Fixture();
		f.orders = [trailing(f, { coin: "BTC" }), trailing(f, { oid: 778 })];
		const account = await f.send("get_account");
		expect(account).toMatchObject({ isError: false, data: { otherOrders: 1 } });
		const [order] = account.data.orders as Record<string, unknown>[];
		expect(order).toMatchObject({ market: "perp:BTC", oid: 777, kind: "other", reduceOnly: true });
		expect(order).not.toHaveProperty("triggerPrice");
		f.orders = [trailing(f, { coin: "BTC", triggerPx: "99000" })];
		expect((await f.send("get_account")).data.orders).toMatchObject([{ kind: "other", triggerPrice: "99000" }]);
	});
	it.each([
		[close, "filled"],
		[{ ...close, action: "stop_loss", size: undefined, triggerPrice: "97000" }, "open"],
		[{ ...close, action: "take_profit", size: undefined, triggerPrice: "110000" }, "open"],
		[CANCEL, "canceled"],
		[SPOT, "filled"],
	])("does not block $action", async ({ ...intent }, state) => {
		const f = new Fixture();
		if ("size" in intent && intent.size === undefined) delete intent.size;
		f.position = LONG.size;
		f.orders = [trailing(f), trailing(f, { oid: 778, coin: "BTC" })];
		if (intent.action === "cancel") f.orders.push(f.order());
		expect((await f.place(intent)).data.state).toBe(state);
		expect(f.submitted).toHaveLength(1);
	});
	it("neither hides an attached stop nor counts as one, and cannot be canceled here", async () => {
		const f = new Fixture();
		expect((await f.place(LONG)).data.protection).toBe("verified");
		const { requestId } = LONG;
		f.orders.push(trailing(f, { coin: "BTC" }));
		expect((await f.send("get_order", { requestId })).data.protection).toBe("verified");
		f.orders = [trailing(f, { coin: "BTC" })];
		expect((await f.send("get_order", { requestId })).data.protection).toBe("unverified");
		expect((await f.send("preview_order", { ...CANCEL, oid: 777 })).data.code).toBe("ORDER_MISMATCH");
		expect(f.submitted).toHaveLength(1);
	});
	it("keeps an order of an unknown type without a trigger price as unsupported, never as a stop", async () => {
		const f = new Fixture();
		await f.place(LONG);
		f.orders = [trailing(f, { coin: "BTC", orderType: "New Unknown" })];
		const [order] = (await f.send("get_account")).data.orders as Record<string, unknown>[];
		expect(order).toMatchObject({ market: "perp:BTC", oid: 777, kind: "other" });
		expect(order).not.toHaveProperty("triggerPrice");
		expect((await f.send("get_order", { requestId: LONG.requestId })).data.protection).toBe("unverified");
		expect((await f.send("preview_order", { ...CANCEL, oid: 777 })).data.code).toBe("ORDER_MISMATCH");
		expect(f.submitted).toHaveLength(1);
	});
	it("still blocks an entry beside it", async () => {
		const f = new Fixture();
		f.infoOverride = (q) =>
			q.type === "meta"
				? { collateralToken: 0, universe: ["BTC", "ETH"].map((name) => ({ name, maxLeverage: 40, szDecimals: 5 })) }
				: undefined;
		const refusal = async (market: string) => (await f.send("preview_order", { ...LONG, market })).data.code;
		f.orders = [trailing(f, { coin: "BTC" })];
		expect(await refusal("perp:BTC")).toBe("NO_REVERSAL");
		f.orders = [trailing(f, { coin: "BTC", reduceOnly: false })];
		expect(await refusal("perp:ETH")).toBe("PENDING_EXPOSURE");
		f.position = LONG.size;
		f.orders = [trailing(f, { coin: "BTC" })];
		expect(await refusal("perp:ETH")).toBe("UNPROTECTED");
	});
	it.each([
		{ orderType: "Stop Market" },
		{ orderType: "Stop Limit" },
		{ orderType: "Take Profit Market" },
		{ orderType: "Limit" },
		{ triggerPx: "-1" },
		{ triggerPx: undefined },
	])("still refuses an account it cannot read (%#)", async (props) => {
		const f = new Fixture();
		f.position = LONG.size;
		f.orders = [trailing(f, props)];
		expect((await f.send("preview_order", close)).data.code).toBe("UNAVAILABLE");
	});
});
