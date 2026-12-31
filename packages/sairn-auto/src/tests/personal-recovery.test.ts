import { renameSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { directoryPaths } from "../journal/directory.ts";
import { ACTION_LIFETIME_MS, ACTION_SETTLE_MARGIN_MS } from "../limits.ts";
import { CANCEL, Fixture, LONG, OWNER, POLICY, SET, SPOT } from "./personal-fixture.ts";

const CLOSE = { action: "close_long", market: LONG.market, requestId: "reduce-1", size: LONG.size };
const PROTECT = { action: "stop_loss", market: LONG.market, requestId: "protect-1", triggerPrice: LONG.stopLoss };

function entire(f: Fixture) {
	return { ...f.protectedOrder(), sz: "0.0", origSz: "0", isPositionTpsl: true };
}

describe("whole-position stops and subsequent snapshots", () => {
	it("rechecks protection on a replay without prompting or sending again", async () => {
		const f = new Fixture();
		const ref = await f.preview(LONG);
		const repeat = () => f.send("place_order", ref);
		expect((await repeat()).data.protection).toBe("verified");
		f.restart();
		f.orders = [];
		const before = f.weight;
		const missing = await repeat();
		expect(missing).toMatchObject({
			isError: true,
			data: { state: "filled", filledSize: LONG.size, protection: "unverified" },
		});
		expect(f.weight - before).toBe(28);
		f.orders = [f.protectedOrder()];
		expect((await repeat()).data.protection).toBe("verified");
		f.infoOverride = (query) => (query.type === "frontendOpenOrders" ? null : undefined);
		expect((await repeat()).data.protection).toBe("unverified");
		f.infoOverride = undefined;
		f.orders = [];
		f.position = "0";
		f.now += ACTION_LIFETIME_MS + ACTION_SETTLE_MARGIN_MS + 1;
		expect((await repeat()).data).toMatchObject({ state: "filled", protection: "flat" });
		expect(f.promptTexts).toHaveLength(1);
		expect(f.calls).toBe(1);
		expect(f.submitted).toHaveLength(1);
	});
	function flatSnapshot(time: number) {
		return { time, withdrawable: "25", marginSummary: { accountValue: "25" }, assetPositions: [] };
	}
	it.each([true, false])("keeps the warning if both snapshots contradict a new fill, partial=%s", async (partial) => {
		const f = new Fixture();
		f.incomplete = partial;
		f.stopExists = false;
		const before = f.now - 1;
		let replies = 0;
		f.infoOverride = (q) => {
			if (q.type === "clearinghouseState" && f.submitted.length) {
				replies++;
				return flatSnapshot(before);
			}
		};
		const answer = await f.place(LONG);
		expect(answer).toMatchObject({
			isError: true,
			data: { state: partial ? "partial" : "filled", protection: "unverified" },
		});
		expect(answer.text).toContain("核对仓位");
		expect(replies).toBe(2);
		expect(f.weight).toBe(40 + 88 + 217 + 24);
		expect(f.submitted).toHaveLength(1);
		f.status = f.entryStatus(partial ? "canceled" : "filled", partial ? "0.00005" : "0");
		const lookup = () => f.send("get_order", { requestId: LONG.requestId });
		expect((await lookup()).data.protection).toBe("unverified");
		f.infoOverride = undefined;
		expect((await lookup()).data.protection).toBe("unverified");
		f.position = "0";
		expect((await lookup()).data.protection).toBe("unverified");
		f.now += 1;
		expect(await lookup()).toMatchObject({ isError: true, data: { protection: "unverified" } });
		f.now += ACTION_LIFETIME_MS + ACTION_SETTLE_MARGIN_MS;
		expect((await lookup()).data.protection).toBe("flat");
		expect(f.submitted).toHaveLength(1);
	});
	it("checks the account only once more for a lagging first snapshot and never resends", async () => {
		const f = new Fixture();
		let lag = true;
		f.infoOverride = (q) => {
			if (lag && q.type === "clearinghouseState" && f.submitted.length) {
				lag = false;
				return flatSnapshot(f.now);
			}
		};
		expect((await f.place(LONG)).data.protection).toBe("verified");
		expect(f.reads.filter((t) => t === "clearinghouseState")).toHaveLength(4);
		expect(f.submitted).toHaveLength(1);
	});
	it("also retries once when the position arrives before the attached stop", async () => {
		const f = new Fixture();
		let replies = 0;
		f.infoOverride = (q) => {
			if (q.type === "frontendOpenOrders" && f.submitted.length && ++replies === 1) return [];
		};
		expect(await f.place(LONG)).toMatchObject({ isError: false, data: { protection: "verified" } });
		expect(replies).toBe(2);
		expect(f.submitted).toHaveLength(1);
	});
	it.each([true, false])(
		"requires exchange and snapshot time past the entire settlement window, status=%s",
		async (known) => {
			const f = new Fixture();
			await f.place(LONG);
			f.orders = [];
			f.position = "0";
			const lookup = () => f.send("get_order", { requestId: LONG.requestId });
			if (known) f.status = f.entryStatus("filled");
			f.now += ACTION_LIFETIME_MS + ACTION_SETTLE_MARGIN_MS;
			f.positionDelay = -1;
			expect((await lookup()).data.protection).toBe("unverified");
			f.now++;
			f.positionDelay = 1;
			expect((await lookup()).data.protection).toBe("unverified");
			f.now++;
			expect((await lookup()).data.protection).toBe("flat");
			f.positionDelay = 6000;
			expect((await lookup()).data.protection).toBe("unverified");
		},
	);
	it("holds the warning for a late fill update even when the original signed window is over", async () => {
		const f = new Fixture();
		await f.place(LONG);
		f.orders = [];
		f.position = "0";
		f.now += 30_000;
		const late = f.entryStatus("filled");
		f.status = late;
		const lookup = () => f.send("get_order", { requestId: LONG.requestId });
		f.now++;
		expect((await lookup()).data.protection).toBe("unverified");
		f.status = { ...late, order: { ...late.order, statusTimestamp: undefined } };
		f.now += ACTION_SETTLE_MARGIN_MS - 1;
		expect((await lookup()).data.protection).toBe("unverified");
		f.now++;
		expect((await lookup()).data.protection).toBe("flat");
	});
	it.each([true, false])("settles a lost reply from a filled IOC with a remainder, stop placed=%s", async (covered) => {
		const f = new Fixture();
		f.ack = false;
		await f.place(LONG);
		expect(f.book.unresolved).toHaveLength(1);
		f.position = "0.0001";
		f.orders = covered ? [{ ...f.protectedOrder(), sz: "0.0001" }] : [];
		f.status = f.entryStatus("filled", "0.00005");
		const lookup = () => f.send("get_order", { requestId: LONG.requestId });
		const settled = {
			isError: !covered,
			data: {
				state: "partial",
				oid: 987,
				filledSize: "0.0001",
				unfilled: "0.00005",
				protection: covered ? "verified" : "unverified",
			},
		};
		expect(await lookup()).toMatchObject(settled);
		expect(f.book.unresolved).toHaveLength(0);
		f.restart();
		expect(await lookup()).toMatchObject(settled);
		expect(f.submitted).toHaveLength(1);
		expect(f.promptTexts).toHaveLength(1);
	});
	it("does not settle a filled record that reports no fill", async () => {
		const f = new Fixture();
		f.ack = false;
		await f.place(LONG);
		f.status = f.entryStatus("filled", LONG.size);
		expect((await f.send("get_order", { requestId: LONG.requestId })).data.state).toBe("unknown");
		expect(f.book.unresolved).toHaveLength(1);
	});
	it("keeps the price of a partial fill that a later lookup confirms, and never lowers its size", async () => {
		const f = new Fixture();
		f.incomplete = true;
		expect((await f.place(LONG)).data.state).toBe("partial");
		const lookup = async () => (await f.send("get_order", { requestId: LONG.requestId })).data;
		f.status = f.entryStatus("filled", "0.00005");
		expect(await lookup()).toMatchObject({ state: "partial", filledSize: "0.0001", averagePrice: "100000" });
		f.status = f.entryStatus("filled", "0.0001");
		expect(await lookup()).toMatchObject({ state: "unknown", filledSize: "0.0001" });
	});
	it("does not read a remainder on a triggered stop as its end", async () => {
		const f = new Fixture();
		f.position = LONG.size;
		f.ack = false;
		await f.place(PROTECT);
		const sent = f.submitted[0].action.orders?.[0];
		const stop = { cloid: sent?.c, limitPx: sent?.p, origSz: sent?.s, sz: "0.00005", oid: 987 };
		const order = { ...f.protectedOrder(), ...stop };
		f.status = { status: "order", order: { order, status: "filled", statusTimestamp: f.now } };
		expect((await f.send("get_order", { requestId: PROTECT.requestId })).data.state).toBe("unknown");
	});
	it("retains contradictory positive volume on an IOC rejection and checks for an uncovered position", async () => {
		const f = new Fixture();
		f.ack = false;
		await f.place(LONG);
		f.position = "0.0001";
		f.status = f.entryStatus("iocCancelRejected", "0.00005");
		const result = await f.send("get_order", { requestId: LONG.requestId });
		expect(result).toMatchObject({
			isError: true,
			data: { state: "unknown", filledSize: "0.0001", unfilled: "0.00005", protection: "unverified" },
		});
		expect(f.book.unresolved).toHaveLength(1);
		expect(f.submitted).toHaveLength(1);
	});
	it("recognizes a whole-position market stop both in the receipt and before another perp entry", async () => {
		const f = new Fixture();
		f.infoOverride = (q) =>
			q.type === "meta"
				? { collateralToken: 0, universe: ["BTC", "ETH"].map((name) => ({ name, maxLeverage: 40, szDecimals: 5 })) }
				: undefined;
		f.incomplete = true;
		f.stopExists = false;
		expect((await f.place(LONG)).data.protection).toBe("unverified");
		f.orders = [entire(f)];
		f.status = f.entryStatus("canceled", "0.00005");
		expect((await f.send("get_order", { requestId: LONG.requestId })).data).toMatchObject({
			state: "canceled",
			filledSize: "0.0001",
			averagePrice: "100000",
			protection: "verified",
		});
		f.now += 6000;
		f.status = { status: "unknownOid" };
		const next = { ...LONG, market: "perp:ETH", requestId: "eth-after-btc" };
		expect((await f.send("preview_order", next)).data.state).toBe("not_submitted");
		f.orders = [{ ...entire(f), isPositionTpsl: false }];
		// The second coverage read consumed the remaining non-exit budget.
		expect((await f.send("preview_order", next)).data.code).toBe("RATE_LIMIT");
		f.now += 60_001;
		expect((await f.send("preview_order", next)).data.code).toBe("UNPROTECTED");
	});
	it("does not treat the wrong side, kind, original size, trigger or liquidation guard as coverage", async () => {
		const f = new Fixture();
		await f.place(LONG);
		for (const mismatch of [
			{ side: "B" },
			{ orderType: "Stop Limit" },
			{ origSz: "1" },
			{ isTrigger: false },
			{ reduceOnly: false },
			{ triggerPx: "54000" },
		]) {
			f.orders = [{ ...entire(f), ...mismatch }];
			const result = await f.send("get_order", { requestId: LONG.requestId });
			expect(result.data.protection).toBe("unverified");
			expect(result.isError).toBe(true);
		}
	});
	it("separates changed protection and a flat position from uncovered risk and preserves the execution price", async () => {
		const f = new Fixture();
		await f.place(LONG);
		f.status = f.entryStatus("filled");
		f.orders = [{ ...entire(f), triggerPx: "97000" }];
		const request = { requestId: LONG.requestId };
		expect(await f.send("get_order", request)).toMatchObject({
			isError: false,
			data: { state: "filled", averagePrice: "100000", protection: "other_stop" },
		});
		f.position = "0";
		f.orders = [];
		f.now += ACTION_LIFETIME_MS + ACTION_SETTLE_MARGIN_MS + 1;
		const after = await f.send("get_order", request);
		expect(after).toMatchObject({ isError: false, data: { state: "filled", protection: "flat" } });
		expect(after.text).not.toContain("补挂");
	});
	it("does not claim a missing stop when an IOC was canceled before any fill", async () => {
		const f = new Fixture();
		f.ack = false;
		expect((await f.place(LONG)).data.state).toBe("unknown");
		f.status = f.entryStatus("canceled", LONG.size);
		expect(await f.send("get_order", { requestId: LONG.requestId })).toMatchObject({
			isError: false,
			data: { state: "canceled", filledSize: "0", protection: "flat" },
		});
	});
});
describe("bounded orders and recovery", () => {
	it("identifies the original submission on a throttled replay and preserves a reduce-only exit", async () => {
		const f = new Fixture();
		const ref = await f.preview(LONG);
		const repeat = () => f.send("place_order", ref);
		expect((await repeat()).data.protection).toBe("verified");
		let replay = await repeat();
		for (let i = 0; i < 45 && !replay.isError; i++) replay = await repeat();
		expect(replay.data).toEqual({ code: "RATE_LIMIT", requestId: LONG.requestId });
		expect(replay.text).toContain("本机已有提交记录");
		expect(replay.text).toContain("原编号查单");
		expect(f.calls).toBe(1);
		expect(f.submitted).toHaveLength(1);
		expect((await f.place(CLOSE)).data.state).toBe("filled");
		expect(f.submitted[1].action.orders?.[0].r).toBe(true);
	});
	it.each(["lookup", "preview"])(
		"reserves enough weight to confirm the last valid exit under repeated %s calls",
		async (kind) => {
			const f = new Fixture();
			expect((await f.place(LONG)).data.state).toBe("filled");
			let last: Record<string, unknown> | undefined;
			let refusal: unknown;
			for (let i = 0; i < 45; i++) {
				const result =
					kind === "lookup"
						? await f.send("get_order", { requestId: LONG.requestId })
						: await f.send("preview_order", CLOSE);
				if (result.isError) {
					refusal = result.data.code;
					break;
				}
				if (kind === "preview") last = { requestId: CLOSE.requestId, previewId: result.data.previewId };
			}
			expect(refusal).toBe("RATE_LIMIT");
			if (kind === "preview") expect(last).toBeDefined();
			const exit = await f.send("place_order", last ?? (await f.preview(CLOSE)));
			expect(exit.data.state).toBe("filled");
			expect(f.submitted).toHaveLength(2);
		},
	);
	it("never signs on stale position evidence", async () => {
		const f = new Fixture();
		const ready = await f.preview(LONG);
		f.positionDelay = 5001;
		expect((await f.send("place_order", ready)).data.code).toBe("STALE_ACCOUNT");
		expect(f.submitted).toHaveLength(0);
	});
	it.each([
		["EMPTY_BOOK", [], [{ px: "100000" }]],
		["EMPTY_BOOK", [{ px: "99999" }], []],
		["CROSSED_BOOK", [{ px: "100001" }], [{ px: "100000" }]],
		["BOOK_DEVIATION", [{ px: "96999" }], [{ px: "100000" }]],
		["BOOK_DEVIATION", [{ px: "99999" }], [{ px: "103001" }]],
	] as const)("explains %s on a fresh book and aborts at the last read", async (code, bids, asks) => {
		const f = new Fixture();
		const ready = await f.preview(SPOT);
		f.infoOverride = (q) => (q.type === "l2Book" ? { time: f.now, coin: q.coin, levels: [bids, asks] } : undefined);
		const quote = await f.send("get_quote", { market: SPOT.market });
		expect(quote.data.code).toBe(code);
		expect((await f.send("place_order", ready)).data.code).toBe(code);
		expect(f.calls).toBe(0);
		expect(f.submitted).toHaveLength(0);
	});
	it("reports only one unified balance and respects held funds and the additional maintenance limit", async () => {
		const f = new Fixture("mainnet", true, POLICY, "unifiedAccount");
		let capacity = "12";
		f.infoOverride = (q) =>
			q.type === "spotClearinghouseState"
				? {
						balances: [{ coin: "USDC", token: 0, hold: "3", total: "20" }],
						tokenToAvailableAfterMaintenance: [[0, capacity]],
					}
				: undefined;
		const result = await f.send("get_account");
		expect(result.data).toMatchObject({ mode: "unifiedAccount", sharedBalance: true });
		expect(result.data).not.toHaveProperty("perpAccountValue");
		expect(result.data).not.toHaveProperty("perpWithdrawable");
		expect(result.data.balances).toContainEqual({ asset: "USDC", total: "20", available: "12", hold: "3" });
		expect((await f.send("preview_order", SPOT)).data.code).toBe("SPOT_FUNDS");
		capacity = "100";
		expect((await f.send("get_account")).data.balances).toContainEqual({
			asset: "USDC",
			total: "20",
			available: "17",
			hold: "3",
		});
		expect((await f.place(SPOT)).data.state).toBe("filled");
	});
	it("rechecks region for spot sales and exchange eligibility for exits", async () => {
		const f = new Fixture();
		f.region = false;
		const sell = { market: SPOT.market, action: "sell_spot", size: "0.00015", requestId: "spot-sale" };
		expect((await f.place(sell)).data.code).toBe("REGION");
		f.position = LONG.size;
		f.allowed = false;
		expect((await f.place(CLOSE)).data.code).toBe("LEGAL");
		f.allowed = true;
		expect((await f.place(CLOSE)).data.state).toBe("filled");
		expect(f.submitted).toHaveLength(1);
	});
	it.each([
		["100020", "filled"],
		["100510", "NOTIONAL_CHANGED"],
	])("keeps the approved short quantity and rechecks the exact cap at %s", async (mark, outcome) => {
		const f = new Fixture("mainnet", true, { ...POLICY, maxOrder: "1000", maxDaily: "1000", maxPosition: "1000" });
		f.shortMax = "1";
		f.perp = "1000";
		const ready = await f.preview({
			action: "open_short",
			requestId: "short-in-usdc",
			market: LONG.market,
			notional: "800",
			limitPrice: "99999",
			stopLoss: "104000",
		});
		f.mark = mark;
		const result = await f.send("place_order", ready);
		expect(f.promptTexts[0]).toContain("0.5%");
		expect(result.data.state ?? result.data.code).toBe(outcome);
		if (outcome === "filled") expect(f.submitted[0].action.orders?.[0].s).toBe("0.00796");
		else expect(f.calls).toBe(0);
	});
	it.each([
		[`User or API Wallet ${OWNER} does not exist.`, "rejected"],
		[`L1 error: Must deposit before performing actions. User: ${OWNER}`, "rejected"],
		[`User or API Wallet ${OWNER} does not exist. Other message`, "unknown"],
		["Duplicate nonce", "unknown"],
	])("maps only definite pre-execution rejections (case %#)", async (response, state) => {
		const f = new Fixture();
		f.postOverride = () => ({ status: "err", response });
		const result = await f.place(SET);
		expect(result.data.state).toBe(state);
		expect(JSON.stringify(result)).not.toContain(OWNER);
		expect(f.book.unresolved).toHaveLength(state === "unknown" ? 1 : 0);
		f.restart();
		expect((await f.send("get_order", { requestId: SET.requestId })).data.state).toBe(state);
	});
	it("permits only a separately confirmed reduce-only IOC after an unknown on this market expires", async () => {
		const f = new Fixture();
		f.ack = false;
		await f.place(LONG);
		f.ack = true;
		f.position = LONG.size;
		f.now += 20000;
		expect((await f.send("preview_order", CLOSE)).data.code).toBe("UNRESOLVED");
		f.now++;
		expect((await f.send("preview_order", PROTECT)).data.code).toBe("UNRESOLVED");
		expect((await f.place(CLOSE)).data.state).toBe("filled");
		expect(f.promptTexts.at(-1)).toContain("未明操作");
		expect(f.submitted[1].action.orders?.[0].r).toBe(true);
		expect(f.book.unresolved).toHaveLength(1);
	});
	it("preserves the reduce-only budget after starting and placing two orders in a minute", async () => {
		const f = new Fixture();
		const profile = f.book.active;
		if (!profile) throw new Error("missing fixture profile");
		await f.venue.verify(profile, false);
		expect((await f.place(SPOT)).data.state).toBe("filled");
		f.now += 6000;
		expect((await f.place(LONG)).data.state).toBe("filled");
		f.now += 6000;
		expect((await f.send("preview_order", { ...SPOT, requestId: "third" })).data.code).toBe("RATE_LIMIT");
		expect((await f.place(CLOSE)).data.state).toBe("filled");
		f.now += 60_001;
		expect((await f.send("preview_order", { ...SPOT, requestId: "third" })).data.state).toBe("not_submitted");
	});
	it("does not sign when the instance lock changes while approving", async () => {
		const f = new Fixture();
		const lock = directoryPaths(f.directory).lock;
		f.confirm = async () => {
			renameSync(lock, `${lock}.old`);
			writeFileSync(lock, "", { mode: 0o600 });
			return true;
		};
		expect((await f.place(SPOT)).isError).toBe(true);
		expect(f.submitted).toHaveLength(0);
		expect(f.calls).toBe(0);
	});
});
describe("additional named API wallets after binding", () => {
	function addPhone(f: Fixture) {
		const agent = { name: "sairn-ai", address: f.agent, validUntil: f.until };
		const phone = { name: "Mobile QR", address: `0x${"9".repeat(40)}`, validUntil: f.until };
		f.infoOverride = (q) => (q.type === "extraAgents" ? [phone, agent] : undefined);
		return { phone, agent };
	}
	it("keeps the first binding exclusive even when the other agent is the phone", async () => {
		const f = new Fixture("mainnet", false);
		const { phone } = addPhone(f);
		f.infoOverride = (q) => (q.type === "extraAgents" ? [phone] : undefined);
		await expect(f.venue.prepareOwner(OWNER)).rejects.toMatchObject({ code: "AGENT_EXISTS" });
		expect(f.book.current).toBeNull();
	});
	it.each([SPOT, LONG, SET, { action: "sell_spot", market: SPOT.market, requestId: "sale", size: "0.00015" }])(
		"blocks $action if another wallet appears after preview",
		async (intent) => {
			const f = new Fixture();
			const preview = await f.preview(intent);
			addPhone(f);
			expect((await f.send("place_order", preview)).data.code).toBe("OTHER_APPROVAL");
			expect(f.calls).toBe(0);
			expect(f.submitted).toHaveLength(0);
		},
	);
	it.each([CLOSE, PROTECT, CANCEL, { ...PROTECT, action: "take_profit", triggerPrice: "110000" }])(
		"still requires exact identity but preserves reads and $action",
		async (intent) => {
			const f = new Fixture();
			f.position = LONG.size;
			if (intent.action === "cancel") f.orders = [f.order()];
			addPhone(f);
			expect((await f.send("get_account")).isError).toBe(false);
			expect((await f.send("preview_order", SPOT)).data.code).toBe("OTHER_APPROVAL");
			expect((await f.place(intent)).isError).toBe(false);
			expect(f.submitted).toHaveLength(1);
		},
	);
	it("fails closed for duplicate names, duplicate key addresses, and a wrong owner", async () => {
		const f = new Fixture();
		f.position = LONG.size;
		const { agent, phone } = addPhone(f);
		for (const duplicate of [
			{ ...phone, name: agent.name },
			{ ...phone, address: agent.address },
		]) {
			f.infoOverride = (q) => (q.type === "extraAgents" ? [agent, duplicate] : undefined);
			expect((await f.send("preview_order", CLOSE)).data.code).toBe("APPROVAL");
		}
		addPhone(f);
		f.roleOwner = phone.address;
		expect((await f.place(CLOSE)).data.code).toBe("APPROVAL");
		expect(f.calls).toBe(0);
	});
});
