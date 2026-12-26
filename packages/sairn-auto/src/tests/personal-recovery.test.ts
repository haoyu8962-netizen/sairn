import { renameSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { directoryPaths } from "../journal/directory.ts";
import { CANCEL, Fixture, LONG, OWNER, POLICY, SET, SPOT } from "./personal-fixture.ts";

const CLOSE = { action: "close_long", market: LONG.market, requestId: "reduce-1", size: LONG.size };
const PROTECT = { action: "stop_loss", market: LONG.market, requestId: "protect-1", triggerPrice: LONG.stopLoss };

function statusFrom(f: Fixture, status: string, remaining = "0") {
	const first = f.submitted[0].action.orders?.[0];
	const order = f.order({ side: "B", origSz: first?.s, cloid: first?.c, limitPx: first?.p, sz: remaining, oid: 987 });
	return { status: "order", order: { order, status } };
}
function entire(f: Fixture) {
	return { ...f.protectedOrder(), sz: "0.0", origSz: "0", isPositionTpsl: true };
}

describe("whole-position stops and subsequent snapshots", () => {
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
		f.status = statusFrom(f, "canceled", "0.00005");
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
		f.status = statusFrom(f, "filled");
		f.orders = [{ ...entire(f), triggerPx: "97000" }];
		const request = { requestId: LONG.requestId };
		expect(await f.send("get_order", request)).toMatchObject({
			isError: false,
			data: { state: "filled", averagePrice: "100000", protection: "other_stop" },
		});
		f.position = "0";
		f.orders = [];
		const after = await f.send("get_order", request);
		expect(after).toMatchObject({ isError: false, data: { state: "filled", protection: "flat" } });
		expect(after.text).not.toContain("补挂");
	});
	it("does not claim a missing stop when an IOC was canceled before any fill", async () => {
		const f = new Fixture();
		f.ack = false;
		expect((await f.place(LONG)).data.state).toBe("unknown");
		f.status = statusFrom(f, "canceled", LONG.size);
		expect(await f.send("get_order", { requestId: LONG.requestId })).toMatchObject({
			isError: false,
			data: { state: "canceled", filledSize: "0", protection: "flat" },
		});
	});
});
describe("bounded orders and recovery", () => {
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
