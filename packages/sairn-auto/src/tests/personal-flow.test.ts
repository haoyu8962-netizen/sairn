import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { connection } from "../cli/personal-connect.ts";
import { bindAccount, runPersonal } from "../cli/personal-operator.ts";
import { type Prompt, PromptClosedError } from "../cli/prompt.ts";
import { listAgents } from "../keys/agent-key.ts";
import { minimumEntry, readProposal } from "../mcp/personal-proposal.ts";
import { requestPersonal } from "../mcp/personal-server.ts";
import type { Method } from "../personal/contract.ts";
import { socketPath } from "../socket/path.ts";
import { Fixture, LONG, OWNER, SPOT, solFixture } from "./personal-fixture.ts";

function deferredLine() {
	let finish!: (text: string) => void;
	const line = new Promise<string>((resolve) => {
		finish = resolve;
	});
	return { line, finish };
}
class Operator implements Prompt {
	readonly controller = new AbortController();
	readonly ended = this.controller.signal;
	readonly lines: string[] = [];
	#pending = deferredLine();
	#changed = deferredLine();
	async ask(text: string) {
		if (text.includes("START mainnet")) return "START mainnet";
		const result = await this.#pending.line;
		this.#pending = deferredLine();
		return result;
	}
	during<T>(work: Promise<T>) {
		return work;
	}
	close() {
		this.controller.abort();
		this.enter("stop");
	}
	enter(line: string) {
		this.#pending.finish(line);
	}
	write = (text: string) => {
		this.lines.push(text);
		this.#changed.finish(text);
		this.#changed = deferredLine();
	};
	async lineWith(needle: string) {
		while (!this.lines.some((t) => t.includes(needle))) await this.#changed.line;
		return this.lines.find((t) => t.includes(needle)) as string;
	}
}

describe("personally confirmed session limits", () => {
	function session(f: Fixture, panel: Operator) {
		return runPersonal(
			{ directory: f.directory, prompt: panel, book: f.book, venue: f.venue, write: panel.write },
			true,
			false,
			"session",
		);
	}
	it("keeps the binding, confirms both SOL directions and restores saved limits without erasing usage", async () => {
		const saved = { maxOrder: "10", maxDaily: "20", maxPosition: "10" };
		const f = solFixture(saved);
		const panel = new Operator();
		const original = f.book.active;
		const market = "perp:SOL",
			size = "0.15";
		const entry = { requestId: "session-long", market, action: "open_long", size, stopLoss: "96" };
		expect((await f.send("preview_order", entry)).data.code).toBe("ORDER_LIMIT");
		const old = await f.preview({
			requestId: "old-settings",
			market,
			action: "set_leverage",
			marginMode: "isolated",
			leverage: 1,
		});
		f.service.stop();
		f.now += 61_000;
		const reads = f.weight;
		vi.spyOn(panel, "ask")
			.mockResolvedValueOnce("16")
			.mockImplementationOnce(async (question) => {
				expect(question).toContain("START testnet LIMITS");
				expect(existsSync(socketPath(f.directory))).toBe(false);
				expect(f.book.hasSessionLimits).toBe(false);
				const text = panel.lines.join("\n");
				expect(text).toContain("单笔上限 10 USDC");
				expect(text).toContain("单笔上限 16 USDC");
				expect(text).toContain("滚动 24 小时上限 32 USDC");
				expect(text).toContain("已用 0 USDC，本次上限下剩余 32 USDC");
				expect(text).toContain("原客户端");
				return "START testnet LIMITS";
			});
		const invoke = (method: Method, args: Record<string, unknown> = {}) =>
			requestPersonal(socketPath(f.directory), f.message(method, args));
		async function place(intent: {
			requestId: string;
			action: string;
			market: string;
			size: string;
			stopLoss?: string;
		}) {
			const draft = await invoke("preview_order", intent);
			expect(draft.data.state).toBe("not_submitted");
			const before = f.submitted.length;
			const pending = invoke("place_order", { requestId: intent.requestId, previewId: draft.data.previewId });
			const line = await Promise.race([
				panel.lineWith(`编号 ${intent.requestId}`),
				pending.then(() => "missing prompt"),
			]);
			expect(line).toContain("临时金额上限");
			expect(f.submitted).toHaveLength(before);
			const approval = line.match(/yes [0-9a-f]{8}/)?.[0];
			if (!approval) throw new Error("missing test confirmation");
			panel.enter(approval);
			const receipt = await pending;
			expect(receipt.data.state).toBe("filled");
			return receipt.data;
		}
		const running = session(f, panel);
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			const status = await invoke("get_status");
			expect(status.data).toMatchObject({
				sessionLimits: true,
				policy: { markets: [market], maxOrder: "16", maxDaily: "32", maxPosition: "16", maxLeverage: 2 },
			});
			expect(status.data).not.toHaveProperty("openingLimitWarning");
			expect(f.weight - reads).toBe(122);
			expect((await invoke("place_order", old)).data.code).toBe("NEED_PREVIEW");
			expect((await invoke("get_status", { maxOrder: "100" })).data.code).toBe("INVALID_INPUT");
			expect((await invoke("preview_order", { ...entry, size: "0.17" })).data.code).toBe("ORDER_LIMIT");
			expect((await place(entry)).protection).toBe("verified");
			await place({ market, size, action: "close_long", requestId: "exit-long" });
			expect(f.position).toBe("0");
			f.orders = []; // Simulate the venue reporting that the previous protective order is gone.
			f.now += 61_000;
			expect(
				(await place({ ...entry, action: "open_short", stopLoss: "104", requestId: "session-short" })).protection,
			).toBe("verified");
			await place({ market, size, action: "close_short", requestId: "exit-short" });
			expect(f.position).toBe("0");
			expect(f.submitted.map(({ action }) => action.orders?.[0].r)).toEqual([false, true, false, true]);
			f.orders = [];
			f.now += 61_000;
			expect((await invoke("preview_order", { ...entry, requestId: "third" })).data.code).toBe("DAILY_LIMIT");
			expect((await invoke("stop_trading")).data.stopped).toBe(true);
			expect((await invoke("preview_order", entry)).data.code).toBe("STOPPED");
		} finally {
			panel.close();
			await running;
		}
		expect(f.book.hasSessionLimits).toBe(false);
		expect(f.book.active).toEqual(original);
		f.restart();
		expect(f.book.active).toEqual(original);
		expect((await f.send("get_status")).data).not.toHaveProperty("sessionLimits");
		expect((await f.send("get_order", { requestId: entry.requestId })).data.state).toBe("filled");
		expect((await f.send("preview_order", entry)).data.code).toBe("DUPLICATE");
		expect((await f.send("preview_order", { ...entry, requestId: "normal" })).data.code).toBe("ORDER_LIMIT");
		await f.book.withSessionLimits({ maxOrder: "16", maxDaily: "32", maxPosition: "16" }, async () => {
			f.start();
			expect((await f.send("preview_order", { ...entry, requestId: "restart" })).data.code).toBe("DAILY_LIMIT");
			f.service.stop();
		});
		expect(f.submitted).toHaveLength(4);
	});

	it("shows the remaining rolling amount and count before consent, including previous sessions", async () => {
		const f = new Fixture();
		await f.place(LONG);
		f.restart();
		const panel = new Operator();
		vi.spyOn(panel, "ask").mockResolvedValueOnce("16").mockResolvedValueOnce("no");
		await expect(session(f, panel)).rejects.toMatchObject({ code: "DECLINED" });
		expect(panel.lines.join("\n")).toContain("已用 15.075 USDC，本次上限下剩余 16.925 USDC。新增风险操作还剩 49 次");
		expect(f.book.estimateBudget("10", f.now).remaining).toBe("0");
		expect(f.book.estimateBudget("32", f.now + 86_400_000)).toEqual({
			spent: "0",
			remaining: "32",
			remainingActions: 50,
		});
		expect(f.submitted).toHaveLength(1);
	});

	it("keeps an unknown submission across a temporary session and allows lookup on an ordinary start", async () => {
		const f = new Fixture();
		const saved = f.book.active;
		f.service.stop();
		f.ack = false;
		const temporary = new Operator();
		vi.spyOn(temporary, "ask").mockResolvedValueOnce("30").mockResolvedValueOnce("START mainnet LIMITS");
		const initial = session(f, temporary);
		const socket = socketPath(f.directory);
		try {
			await Promise.race([temporary.lineWith("已启动"), initial]);
			const draft = await requestPersonal(socket, f.message("preview_order", SPOT));
			expect(draft.data.state).toBe("not_submitted");
			const result = requestPersonal(
				socket,
				f.message("place_order", { requestId: SPOT.requestId, previewId: draft.data.previewId }),
			);
			const question = await temporary.lineWith("yes ");
			temporary.enter(question.match(/yes [0-9a-f]{8}/)?.[0] ?? "");
			expect((await result).data.state).toBe("unknown");
		} finally {
			temporary.close();
			await initial;
		}
		f.restart();
		f.now += 61_000;
		const panel = new Operator();
		await expect(session(f, panel)).rejects.toMatchObject({ code: "UNRESOLVED" });
		expect(f.book.active).toEqual(saved);
		const budget = f.book.estimateBudget("60", f.now);
		expect(budget.spent).toBe(f.book.find(SPOT.requestId)?.charge);
		expect(budget.spent).not.toBe("0");
		expect(budget.remainingActions).toBe(49);
		const running = runPersonal(
			{ directory: f.directory, prompt: panel, book: f.book, venue: f.venue, write: panel.write },
			true,
			false,
			"start",
		);
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			expect(panel.lines.join("\n")).toContain("未决操作");
			panel.enter(`lookup ${SPOT.requestId}`);
			expect(await panel.lineWith('"state":"unknown"')).toContain("unknown");
			expect(f.book.unresolved).toHaveLength(1);
			expect(f.submitted).toHaveLength(1);
		} finally {
			panel.close();
			await running;
		}
	});

	it("never opens a socket if the terminal closes during the post-consent recheck", async () => {
		const f = new Fixture(),
			panel = new Operator();
		const saved = f.book.active;
		vi.spyOn(panel, "ask").mockResolvedValueOnce("32").mockResolvedValueOnce("START mainnet LIMITS");
		const verify = f.venue.verify.bind(f.venue);
		vi.spyOn(f.venue, "verify").mockImplementationOnce(async (p) => {
			const pending = verify(p);
			panel.close();
			return pending;
		});
		await expect(session(f, panel)).rejects.toMatchObject({ code: "DECLINED" });
		expect(panel.lines.join("\n")).not.toContain("已启动");
		expect(existsSync(socketPath(f.directory))).toBe(false);
		expect(f.book.hasSessionLimits).toBe(false);
		expect(f.book.active).toEqual(saved);
		expect(f.submitted).toHaveLength(0);
	});

	it.each(["START mainnet", "START testnet LIMITS", "no", ""])(
		"requires a separate matching decision, input %s",
		async (answer) => {
			const f = new Fixture(),
				panel = new Operator();
			const original = f.book.active;
			vi.spyOn(panel, "ask").mockResolvedValueOnce("32").mockResolvedValueOnce(answer);
			await expect(session(f, panel)).rejects.toMatchObject({ code: "DECLINED" });
			expect(f.book.active).toEqual(original);
			expect(f.reads).toHaveLength(0);
			expect(existsSync(socketPath(f.directory))).toBe(false);
		},
	);

	it("refuses an unbound or unresolved account before asking for a new amount", async () => {
		const unknown = new Fixture();
		unknown.ack = false;
		await unknown.place(SPOT);
		const panel = new Operator();
		const ask = vi.spyOn(panel, "ask");
		await expect(session(new Fixture("mainnet", false), panel)).rejects.toMatchObject({ code: "NO_PROFILE" });
		await expect(session(unknown, panel)).rejects.toMatchObject({ code: "UNRESOLVED" });
		expect(ask).not.toHaveBeenCalled();
		expect(unknown.book.unresolved).toHaveLength(1);
	});

	it("rechecks the grant after confirmation and releases a session policy even on failure", async () => {
		const f = new Fixture(),
			panel = new Operator();
		const original = f.book.active;
		vi.spyOn(panel, "ask")
			.mockResolvedValueOnce("40")
			.mockImplementationOnce(async () => {
				f.approved = false;
				return "START mainnet LIMITS";
			});
		await expect(session(f, panel)).rejects.toMatchObject({ code: "APPROVAL" });
		expect(existsSync(socketPath(f.directory))).toBe(false);
		expect(f.book.hasSessionLimits).toBe(false);
		expect(f.book.active).toEqual(original);
		const caps = { maxOrder: "40", maxDaily: "80", maxPosition: "40" };
		await expect(
			f.book.withSessionLimits(caps, async () => {
				expect(f.book.active?.policy.maxOrder).toBe("40");
				expect(() => f.book.save({ type: "removed", data: {} })).toThrow();
				throw new Error("simulated startup failure");
			}),
		).rejects.toThrow("simulated startup failure");
		expect(f.book.active).toEqual(original);
		expect(f.book.hasSessionLimits).toBe(false);
		expect(f.submitted).toHaveLength(0);
	});
});

describe("the foreground delivery path", () => {
	it("explains the separate Claude terminal before printing a standalone command without any account request", async () => {
		const f = new Fixture(),
			panel = new Operator();
		const running = runPersonal(
			{ directory: f.directory, prompt: panel, book: f.book, venue: f.venue, write: panel.write },
			true,
			false,
		);
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			const before = f.weight;
			panel.enter("status");
			const status = await panel.lineWith('"unresolved"');
			expect(status).toContain("单笔上限");
			expect(status).toContain("滚动 24 小时上限");
			expect(status).toContain("永续总仓位上限");
			expect(status).toContain("最高杠杆");
			expect(status).toContain("本机未明请求 0 笔");
			expect(status).not.toContain(OWNER);
			panel.enter("claude");
			const command = await panel.lineWith("claude --restricted");
			const hint = panel.lines[panel.lines.indexOf(command) - 1];
			expect(hint).toContain("另一个可信终端");
			expect(hint).toContain("不要发到聊天");
			expect(hint).toContain("/mcp");
			expect(hint).toContain("sairn-personal-mainnet");
			expect(hint).toContain("Sairn · mainnet");
			expect(hint).not.toContain(f.book.active?.profileId);
			expect(command).toMatch(/^claude --restricted [^\r\n]+$/);
			expect(command).toContain("--name 'Sairn · mainnet'");
			expect(connection({ profileId: f.profileId, network: "testnet" }, "claude")).toContain(
				"--name 'Sairn · testnet'",
			);
			expect(command).toContain("--strict-mcp-config");
			expect(f.weight).toBe(before);
			expect(f.submitted).toHaveLength(0);
		} finally {
			panel.close();
			await running;
		}
	});

	it("keeps an uncertain receipt visible in local status after an MCP stop", async () => {
		const f = new Fixture(),
			panel = new Operator();
		f.ack = false;
		await f.place(SPOT);
		const running = runPersonal(
			{ directory: f.directory, prompt: panel, book: f.book, venue: f.venue, write: panel.write },
			true,
			false,
		);
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			const result = await requestPersonal(socketPath(f.directory), f.message("stop_trading"));
			expect(result.data.stopped).toBe(true);
			panel.enter("status");
			const status = await panel.lineWith('"unresolved"');
			expect(status).toContain("已停止新签名");
			expect(status).toContain("本机未明请求 1 笔");
			expect(status).toContain("lookup");
			expect(status).toContain(SPOT.requestId);
			expect(f.submitted).toHaveLength(1);
		} finally {
			panel.close();
			await running;
		}
	});

	it("binds, reads account and quote, then confirms without consuming exit capacity on a duplicate startup check", async () => {
		const f = new Fixture("mainnet", false),
			panel = new Operator();
		f.approved = false;
		vi.spyOn(panel, "ask")
			.mockResolvedValueOnce(OWNER)
			.mockResolvedValueOnce("1 5")
			.mockResolvedValueOnce("25 75 60 3")
			.mockResolvedValueOnce("BIND mainnet")
			.mockImplementationOnce(async () => {
				f.agent = listAgents(f.directory)[0];
				f.approved = true;
				return "";
			});
		const operator = { directory: f.directory, book: f.book, venue: f.venue, prompt: panel, write: panel.write };
		const running = runPersonal(operator, true, false, "setup");
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			const active = f.book.active;
			if (!active) throw new Error("test profile missing");
			const invoke = (method: Method, args: Record<string, unknown> = {}) =>
				requestPersonal(socketPath(f.directory), { ...f.message(method, args), profileId: active.profileId });
			expect(f.reads.filter((t) => t === "userRole")).toHaveLength(2);
			expect(f.weight).toBe(266);
			expect((await invoke("get_account")).isError).toBe(false);
			expect(f.weight).toBe(266 + 106);
			expect((await invoke("get_quote", { market: LONG.market })).isError).toBe(false);
			const before = 266 + 106 + 64;
			expect(f.weight).toBe(before);
			const ready = await invoke("preview_order", LONG);
			expect(ready.data).toMatchObject({ state: "not_submitted" });
			expect(f.weight).toBe(before + 88);
			const submission = invoke("place_order", { requestId: LONG.requestId, previewId: ready.data.previewId });
			const question = await panel.lineWith("yes ");
			panel.enter(question.match(/yes [0-9a-f]{8}/)?.[0] ?? "");
			expect((await submission).data).toMatchObject({ state: "filled", protection: "verified" });
			expect(f.weight).toBe(before + 88 + 217);
			expect(f.reads.filter((t) => t === "userRole")).toHaveLength(3);
			expect((await invoke("get_order", { requestId: LONG.requestId })).data.protection).toBe("verified");
			expect(f.weight).toBe(before + 88 + 217 + 28);
		} finally {
			panel.close();
			await running;
		}
		// Calling setup on an existing binding is an ordinary restart. It must
		// check revocation even though it has a complete local journal.
		f.approved = false;
		await expect(runPersonal({ ...operator, prompt: new Operator() }, true, false, "setup")).rejects.toMatchObject({
			code: "APPROVAL",
		});
		expect(f.submitted).toHaveLength(1);
	});
	/** The latest moment of a seven-day term at which a new request is still shown. */
	const LAST_START = 6 * 86_400_000 - 11 * 60_000 - 1;
	it.each([
		["right after it", 86_400_000, 0, undefined],
		["after a quote", 86_400_000, 0, {}],
		["with the smallest entry that a quote returned", 86_400_000, 0, { minimumFor: "open_long", stopLoss: "96000" }],
		["after a quote when signing took a minute", 86_400_000, 60_001, {}],
		["when the term is almost too short", LAST_START, 10_000, {}],
		["when the term is almost too short and signing took all the time it may", LAST_START, 599_999, {}],
	] as const)("opens a position within the minute budget after resuming, %s", async (_, elapsed, signing, quoted) => {
		const f = new Fixture("mainnet", false),
			first = new Operator();
		f.approved = false;
		vi.spyOn(first, "ask")
			.mockResolvedValueOnce(OWNER)
			.mockResolvedValueOnce("1 5")
			.mockResolvedValueOnce("25 75 60 3")
			.mockResolvedValueOnce("BIND mainnet")
			.mockRejectedValueOnce(new PromptClosedError());
		const operator = { directory: f.directory, book: f.book, venue: f.venue };
		await expect(bindAccount({ ...operator, prompt: first, write: first.write })).rejects.toBeInstanceOf(
			PromptClosedError,
		);
		f.agent = listAgents(f.directory)[0];
		f.now += elapsed;
		const before = f.weight;
		const panel = new Operator();
		let waited = 0;
		const still = f.clock.after;
		f.clock.after = (ms, callback) => {
			waited += ms;
			f.now += ms;
			queueMicrotask(callback);
			return () => {};
		};
		vi.spyOn(panel, "ask")
			.mockResolvedValueOnce("SHOW mainnet")
			.mockImplementationOnce(async () => {
				f.now += signing;
				f.approved = true;
				f.until = f.now + 7 * 86_400_000;
				return "";
			});
		const running = runPersonal({ ...operator, prompt: panel, write: panel.write }, true, false, "setup");
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			f.clock.after = still;
			expect(f.weight - before).toBe(426);
			f.now += 1;
			const active = f.book.active;
			if (!active) throw new Error("test profile missing");
			const { profileId } = active;
			let order: Record<string, unknown> = LONG;
			if (quoted) {
				const quote = await requestPersonal(socketPath(f.directory), {
					...f.message("get_quote", { market: LONG.market }),
					profileId,
				});
				expect(quote.data).not.toHaveProperty("code");
				const smallest = readProposal({ market: LONG.market, ...quoted });
				if (smallest) order = { ...minimumEntry(smallest, quote.data), requestId: LONG.requestId };
			}
			const ready = await requestPersonal(socketPath(f.directory), { ...f.message("preview_order", order), profileId });
			expect(ready.data).toMatchObject({ state: "not_submitted" });
			expect(waited).toBe(Math.max(0, 60_000 - signing));
			expect(panel.lines.some((line) => line.includes("查询额度"))).toBe(waited > 0);
		} finally {
			panel.close();
			await running;
		}
	});
	it("uses an independent input at the foreground terminal, then refuses the next order on stop", async () => {
		const f = new Fixture(),
			panel = new Operator();
		const running = runPersonal(
			{ directory: f.directory, prompt: panel, book: f.book, venue: f.venue, write: panel.write },
			true,
			false,
		);
		const invoke = (method: Method, args: Record<string, unknown> = {}) =>
			requestPersonal(socketPath(f.directory), f.message(method, args));
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			const ready = await invoke("preview_order", SPOT);
			expect(ready.data.state).toBe("not_submitted");
			const submission = invoke("place_order", { requestId: SPOT.requestId, previewId: ready.data.previewId });
			const local = await panel.lineWith("yes ");
			const accept = local.match(/yes [0-9a-f]{8}/)?.[0];
			expect(accept).toBeTruthy();
			expect(JSON.stringify(ready)).not.toContain(accept as string);
			expect(f.submitted).toHaveLength(0);
			panel.enter(accept as string);
			expect((await submission).data.state).toBe("filled");
			panel.enter("status");
			expect(await panel.lineWith('"unresolved"')).toContain('"network":"mainnet"');
			await Promise.resolve();
			panel.enter(`lookup ${SPOT.requestId}`);
			expect(await panel.lineWith('"averagePrice"')).toContain('"state":"filled"');
			f.now += 6000;
			const next = await invoke("preview_order", { ...SPOT, requestId: "stop-during-confirmation" });
			expect(next.data).toMatchObject({ state: "not_submitted" });
			const aborted = invoke("place_order", { requestId: next.data.requestId, previewId: next.data.previewId });
			await panel.lineWith("stop-during-confirmation");
			panel.enter("stop");
			expect((await aborted).isError).toBe(true);
			await running;
			expect(f.submitted).toHaveLength(1);
			expect((await invoke("get_status")).data.code).toBe("EXECUTOR_NOT_RUNNING");
		} finally {
			panel.close();
			await running;
		}
	});
	it("requires a local data decision and a separate local transaction decision for a private draft", async () => {
		const f = new Fixture(),
			panel = new Operator();
		const running = runPersonal(
			{ directory: f.directory, prompt: panel, book: f.book, venue: f.venue, write: panel.write },
			true,
			true,
		);
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			const draft = requestPersonal(socketPath(f.directory), f.message("preview_order", SPOT, "preview"));
			const dataPrompt = await panel.lineWith("私有 MCP");
			const approveData = dataPrompt.match(/yes [0-9a-f]{8}/)?.[0];
			expect(approveData).toBeTruthy();
			panel.enter(approveData as string);
			const answer = await draft;
			expect(answer.data.previewId).toBeUndefined();
			expect(answer.data.state).toBe("not_submitted");
			const promote = answer.text.match(/review [0-9a-f]{8}/)?.[0];
			expect(promote).toBeTruthy();
			const line = await panel.lineWith("私有草稿 · mainnet");
			expect(line).toContain(promote);
			expect(line).toContain("未提交");
			expect(line).toContain(SPOT.requestId);
			panel.lines.length = 0;
			panel.enter("draft");
			expect(await panel.lineWith("私有草稿 · mainnet")).toContain(promote);
			expect(f.calls).toBe(0);
			panel.enter(promote as string);
			const localPrompt = await panel.lineWith("主网 · 真实资金");
			const approveTrade = localPrompt.match(/yes [0-9a-f]{8}/)?.[0];
			expect(approveTrade).toBeTruthy();
			expect(answer.text).not.toContain(approveTrade as string);
			expect(f.submitted).toHaveLength(0);
			panel.enter(approveTrade as string);
			expect(await panel.lineWith('"averagePrice"')).toContain('"state":"filled"');
			expect(f.submitted).toHaveLength(1);
		} finally {
			panel.close();
			await running;
		}
	});
	it("can inspect and discard a private draft locally without opening a trading prompt", async () => {
		const f = new Fixture(),
			panel = new Operator();
		const running = runPersonal(
			{ directory: f.directory, prompt: panel, book: f.book, venue: f.venue, write: panel.write },
			true,
			true,
		);
		const descriptor = join(f.directory, "client-session");
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			expect(existsSync(descriptor)).toBe(true);
			const draft = requestPersonal(socketPath(f.directory), f.message("preview_order", SPOT, "preview"));
			const consent = (await panel.lineWith("私有 MCP")).match(/yes [0-9a-f]{8}/)?.[0];
			if (!consent) throw new Error("missing consent");
			panel.enter(consent);
			const { reviewCode } = (await draft).data;
			expect(reviewCode).toMatch(/^[0-9a-f]{8}$/);
			panel.lines.length = 0;
			panel.enter("review");
			expect(await panel.lineWith("私有草稿 · mainnet")).toContain(`discard ${reviewCode}`);
			panel.enter(`discard ${reviewCode}`);
			await panel.lineWith("已丢弃");
			panel.enter(`review ${reviewCode}`);
			await panel.lineWith("NEED_PREVIEW");
			panel.enter("draft");
			await panel.lineWith("没有待核对");
			expect(panel.lines.join("")).not.toContain("主网 · 真实资金");
			expect(f.submitted).toEqual([]);
		} finally {
			panel.close();
			await running;
			expect(existsSync(descriptor)).toBe(false);
		}
	});
	it("waits for the submitted result even if the client leaves and the person immediately stops", async () => {
		const f = new Fixture(),
			panel = new Operator(),
			control = new AbortController();
		const posted = deferredLine(),
			release = deferredLine();
		f.postOverride = async (request) => {
			const order = request.action.orders?.[0];
			posted.finish("");
			await release.line;
			const filled = { oid: 987, cloid: order?.c, totalSz: order?.s, avgPx: "100000" };
			return { status: "ok", response: { type: "order", data: { statuses: [{ filled }] } } };
		};
		const socket = socketPath(f.directory);
		let stopped = false;
		const running = runPersonal(
			{ directory: f.directory, prompt: panel, book: f.book, venue: f.venue, write: panel.write },
			true,
			false,
		).then(() => {
			stopped = true;
		});
		try {
			await Promise.race([panel.lineWith("已启动"), running]);
			const ready = await requestPersonal(socket, f.message("preview_order", SPOT));
			const submitted = requestPersonal(
				socket,
				f.message("place_order", { requestId: SPOT.requestId, previewId: ready.data.previewId }),
				control.signal,
			);
			const question = await panel.lineWith("yes ");
			panel.enter(question.match(/yes [0-9a-f]{8}/)?.[0] ?? "");
			await posted.line;
			control.abort();
			expect((await submitted).data.code).toBe("UNKNOWN");
			panel.enter("stop");
			await vi.waitFor(() => expect(existsSync(socket)).toBe(false));
			await new Promise(setImmediate);
			expect(stopped).toBe(false);
			expect(f.book.unresolved).toHaveLength(1);
			release.finish("");
			await running;
			f.restart();
			expect(f.book.find(SPOT.requestId)?.receipt.state).toBe("filled");
			expect(f.submitted).toHaveLength(1);
		} finally {
			release.finish("");
			panel.close();
			await running;
		}
	});
	it("cannot start a copied journal with no matching key", async () => {
		const f = new Fixture(),
			prompt = new Operator();
		const directory = mkdtempSync("/tmp/sairn-nokey-");
		try {
			await expect(
				runPersonal({ directory, prompt, book: f.book, venue: f.venue, write: prompt.write }, true, false),
			).rejects.toMatchObject({ code: "KEY" });
			expect(f.submitted).toHaveLength(0);
			expect(f.reads).toHaveLength(0);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});
});
