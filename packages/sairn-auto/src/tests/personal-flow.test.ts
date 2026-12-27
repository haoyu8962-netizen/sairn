import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { connection } from "../cli/personal-connect.ts";
import { runPersonal } from "../cli/personal-operator.ts";
import type { Prompt } from "../cli/prompt.ts";
import { listAgents } from "../keys/agent-key.ts";
import { requestPersonal } from "../mcp/personal-server.ts";
import type { Method } from "../personal/contract.ts";
import { socketPath } from "../socket/path.ts";
import { Fixture, LONG, OWNER, SPOT } from "./personal-fixture.ts";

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
			expect(f.weight).toBe(246);
			expect((await invoke("get_account")).isError).toBe(false);
			expect(f.weight).toBe(246 + 106);
			expect((await invoke("get_quote", { market: LONG.market })).isError).toBe(false);
			const before = 246 + 106 + 64;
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
