import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createExecutorAccountCode, readExecutorPairing } from "@sairn/hl-core/executor-pairing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TerminalConfirmation } from "../cli/personal-confirm.ts";
import { clientSettings, connection } from "../cli/personal-connect.ts";
import { accountFromInput, bindAccount, removeAccount, reviewUnknown } from "../cli/personal-operator.ts";
import type { Prompt } from "../cli/prompt.ts";
import { listAgents } from "../keys/agent-key.ts";
import { requestPersonal } from "../mcp/personal-server.ts";
import type { Access } from "../personal/contract.ts";
import { socketPath } from "../socket/path.ts";
import { listenOnSocket } from "../socket/server.ts";
import { Fixture, LONG, noAbort, OWNER, SPOT, solFixture } from "./personal-fixture.ts";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** Run the shipped entry point in a real node child. Only that child's OS account is synthetic. */
async function clientOn(f: Fixture, home: string, access: Access) {
	const config = clientSettings(f, access);
	const mock =
		"import os from 'node:os';import {syncBuiltinESMExports} from 'node:module';os.userInfo=()=>({homedir:" +
		JSON.stringify(home) +
		"});syncBuiltinESMExports()";
	const args = ["--import", `data:text/javascript,${encodeURIComponent(mock)}`, ...config.args];
	const client = new Client({ name: "fixture", version: "1.0.0" });
	await client.connect(
		new StdioClientTransport({ command: config.command, args, cwd: "/", env: { PATH: "/usr/bin" } }),
	);
	cleanups.push(() => client.close());
	async function call(name: string, input: Record<string, unknown> = {}) {
		const result = await client.callTool({ name, arguments: input });
		const first = result.content[0];
		if (first.type !== "text") throw new Error("text expected");
		expect(first.text).not.toContain(f.owner);
		expect(first.text).not.toContain(f.agent);
		const parts = first.text.split("\n");
		return {
			isError: result.isError === true,
			text: first.text,
			data: JSON.parse(parts.at(-1) ?? "null") as Record<string, unknown>,
		};
	}
	return { client, call };
}
async function serve(f: Fixture) {
	const home = mkdtempSync("/tmp/sairn-client-");
	cleanups.push(() => rmSync(home, { force: true, recursive: true }));
	const root = join(home, `.sairn-trading-${f.network}`);
	mkdirSync(root, { mode: 0o700 });
	const listener = await listenOnSocket(root, (body, signal) => f.service.answer(body, signal));
	cleanups.push(() => listener.close());
	expect(statSync(socketPath(root)).mode & 0o777).toEqual(0o600);
	return home;
}
function promptFor(lines: (string | (() => string))[]): Prompt {
	return {
		ended: noAbort(),
		ask: async () => {
			const first = lines.shift();
			if (first === undefined) throw new Error("unexpected prompt");
			return typeof first === "string" ? first : first();
		},
		close: () => {},
		during: (work) => work,
	};
}
describe("operator binding and revocation", () => {
	it("binds using a site account code, checks both ends and removes a verified revoked key", async () => {
		const f = new Fixture("mainnet", false);
		f.approved = false;
		const code = createExecutorAccountCode(f.network, OWNER, Date.now());
		expect(() => accountFromInput(code, "testnet", Date.now())).toThrow();
		const output: string[] = [];
		const approve = () => {
			f.agent = listAgents(f.directory)[0];
			const line = output.at(-1) ?? "";
			const request = line.split("\n").find((row) => row.startsWith("sairn-ai:")) ?? "";
			const check = line.split("\n").find((row) => /^[a-f0-9]{8}$/.test(row)) ?? "";
			expect(readExecutorPairing({ request, check }, f.network, OWNER, Date.now())?.address === f.agent).toBe(true);
			expect(readExecutorPairing({ request, check }, f.network, `0x${"a".repeat(40)}`, Date.now())).toBeNull();
			f.approved = true;
			return "";
		};
		const operator = {
			directory: f.directory,
			venue: f.venue,
			book: f.book,
			prompt: promptFor([code, "1 5", "25 75 60 3", "BIND mainnet", approve]),
			write: (line: string) => output.push(line),
		};
		await bindAccount(operator);
		expect(f.book.active?.policy.markets).toEqual(["spot:BTC/USDC", "perp:BTC"]);
		expect(output.join("")).not.toMatch(/0x[0-9a-f]{64}/i);
		expect(output.join("")).toContain("https://app.sairn.ai/api-wallet");
		expect(output.join("")).toContain("本次绑定的主钱包");
		expect(output.join("")).not.toContain("账户 B");
		expect(f.submitted).toEqual([]);
		await expect(removeAccount({ ...operator, prompt: promptFor(["REMOVED mainnet"]) })).rejects.toMatchObject({
			code: "STILL_APPROVED",
		});
		expect(listAgents(f.directory)).toHaveLength(1);
		f.approved = false;
		await removeAccount({ ...operator, prompt: promptFor(["REMOVED mainnet"]) });
		expect(listAgents(f.directory)).toHaveLength(0);
		expect(f.book.current).toBeNull();
	});
	it("resumes a pending authorization without creating or authorizing a second agent", async () => {
		const f = new Fixture("mainnet", false);
		f.approved = false;
		const operator = {
			directory: f.directory,
			venue: f.venue,
			book: f.book,
			prompt: promptFor([OWNER, "5", "25 75 60 3", "BIND mainnet", ""]),
			write: () => {},
		};
		await expect(bindAccount(operator)).rejects.toMatchObject({ code: "APPROVAL" });
		expect(f.book.active).toBeNull();
		f.approved = true;
		f.agent = listAgents(f.directory)[0];
		await bindAccount({ ...operator, prompt: promptFor(["RESUME mainnet"]) });
		expect(f.book.active?.agent === f.agent).toBe(true);
		expect(listAgents(f.directory)).toHaveLength(1);
	});
	it("allows only terminal reconciliation after expiry and never frees an ID", async () => {
		const f = new Fixture();
		f.ack = false;
		await f.place(SPOT);
		const op = {
			directory: f.directory,
			book: f.book,
			venue: f.venue,
			prompt: promptFor([`REVIEWED ${SPOT.requestId}`]),
			write: () => {},
		};
		await expect(reviewUnknown(op, SPOT.requestId)).rejects.toMatchObject({ code: "WAIT" });
		f.now += 24000;
		await reviewUnknown(op, SPOT.requestId);
		expect(f.book.unresolved).toHaveLength(0);
		expect((await f.send("preview_order", SPOT)).data.code).toBe("DUPLICATE");
		expect(f.submitted).toHaveLength(1);
	});
	it("records contradictory volume before manual review and retains it after restart", async () => {
		const f = new Fixture();
		f.ack = false;
		await f.place(LONG);
		f.position = "0.0001";
		f.status = f.entryStatus("iocCancelRejected", "0.00005");
		f.now += 24_000;
		const { requestId } = LONG;
		const output: string[] = [];
		const evidence = { oid: 987, filledSize: "0.0001", unfilled: "0.00005" };
		const review = (answer: string) =>
			reviewUnknown(
				{
					directory: f.directory,
					book: f.book,
					venue: f.venue,
					prompt: promptFor([
						() => {
							expect(output.join("\n")).toContain('"filledSize":"0.0001"');
							expect(output.join("\n")).toContain("未核实止损");
							expect(f.book.find(requestId)?.receipt).toMatchObject({
								...evidence,
								state: "unknown",
								protection: "unverified",
							});
							return answer;
						},
					]),
					write: (line) => output.push(line),
				},
				requestId,
			);
		await expect(review("")).rejects.toMatchObject({ code: "DECLINED" });
		f.restart();
		expect(f.book.unresolved[0]?.receipt).toMatchObject(evidence);
		await review(`REVIEWED ${requestId}`);
		f.restart();
		expect(f.book.unresolved).toHaveLength(0);
		const result = await f.send("get_order", { requestId });
		expect(result.data).toMatchObject({ ...evidence, state: "reviewed" });
		expect(result.data).not.toHaveProperty("protection");
		expect(f.submitted).toHaveLength(1);
	});
	it("keeps the one-time confirmation at the terminal and times out closed", async () => {
		const write = vi.fn(),
			panel = new TerminalConfirmation(write);
		const control = new AbortController();
		const first = panel.ask("test", control.signal),
			code = write.mock.calls[0][0].match(/yes [a-f0-9]{8}/)[0];
		expect(panel.answer(code)).toBe(true);
		expect(await first).toBe(true);
		expect(panel.answer(code)).toBe(false);
		const second = panel.ask("test", control.signal);
		control.abort();
		expect(await second).toBe(false);
		expect(panel.answer(code)).toBe(false);
	});
});

describe("the same local executor across clients", () => {
	it.each(["long", "short"])("opens and closes a protected SOL %s across stdio sessions", async (side) => {
		const f = solFixture();
		const home = await serve(f);
		const first = await clientOn(f, home, "local");
		f.now = Date.now();
		const market = "perp:SOL";
		const size = "0.15";
		const buy = side === "long";
		const stopLoss = buy ? "96" : "104";
		const entry = { market, size, requestId: "entry", action: `open_${side}`, stopLoss };
		const draft = await first.call("preview_order", entry);
		expect(draft.data.state).toBe("not_submitted");
		const ref = { requestId: entry.requestId, previewId: draft.data.previewId };
		expect(f.calls).toBe(0);
		const fill = { state: "filled", filledSize: size, protection: "verified" };
		expect((await first.call("place_order", ref)).data).toMatchObject(fill);
		expect(f.submitted[0].action).toMatchObject({
			grouping: "normalTpsl",
			orders: [
				{ b: buy, r: false, s: size, t: { limit: { tif: "Ioc" } } },
				{ b: !buy, r: true, s: size, t: { trigger: { triggerPx: stopLoss, isMarket: true, tpsl: "sl" } } },
			],
		});
		await first.client.close();
		f.restart();
		const { call } = await clientOn(f, home, "local");
		f.now = Date.now();
		expect((await call("get_order", { requestId: entry.requestId })).data).toMatchObject(fill);
		expect((await call("place_order", ref)).data).toMatchObject(fill);
		expect(f.submitted).toHaveLength(1);
		expect(f.promptTexts).toHaveLength(1);
		expect((await call("get_account")).data).toMatchObject({
			positions: [{ market, size: buy ? size : `-${size}` }],
			orders: [{ market, kind: "Stop Market", reduceOnly: true, buy: !buy, triggerPrice: stopLoss, size }],
		});
		const cancel = { market, action: "cancel", oid: 501, requestId: "cancel-stop" };
		expect((await call("preview_order", cancel)).data.code).toBe("ORDER_MISMATCH");
		const exit = { market, size, action: `close_${side}`, requestId: "exit" };
		const preview = await call("preview_order", exit);
		expect(preview.data.state).toBe("not_submitted");
		const closed = await call("place_order", { requestId: exit.requestId, previewId: preview.data.previewId });
		expect(closed.data).toMatchObject({ state: "filled", filledSize: size });
		expect(f.submitted[1].action.orders).toMatchObject([{ b: !buy, r: true, s: size, t: { limit: { tif: "Ioc" } } }]);
		expect((await call("get_order", { requestId: exit.requestId })).data).toEqual(closed.data);
		expect((await call("get_account")).data).toMatchObject({
			positions: [],
			orders: [{ market, kind: "Stop Market", reduceOnly: true, triggerPrice: stopLoss }],
		});
		expect((await call("get_status")).data.unresolved).toEqual([]);
		expect(f.submitted).toHaveLength(2);
		expect(f.promptTexts).toHaveLength(2);
	});
	it("declines a SOL cancel, then cancels just the selected limit order on a new preview", async () => {
		const f = solFixture();
		const home = await serve(f);
		const { call } = await clientOn(f, home, "local");
		f.now = Date.now();
		const market = "perp:SOL";
		f.orders = [501, 502].map((oid) => f.order({ oid, sz: "0.15", origSz: "0.15", limitPx: "105" }));
		const cancel = { market, action: "cancel", oid: 502, requestId: "cancel-502" };
		const preview = async () => ({
			requestId: cancel.requestId,
			previewId: (await call("preview_order", cancel)).data.previewId,
		});
		f.accepted = false;
		const declined = await preview();
		expect((await call("place_order", declined)).data.code).toBe("DECLINED");
		expect((await call("place_order", declined)).data.code).toBe("NEED_PREVIEW");
		expect(f.calls).toBe(0);
		expect((await call("get_account")).data.orders).toMatchObject([{ oid: 501 }, { oid: 502 }]);
		f.accepted = true;
		const approved = await preview();
		expect((await call("place_order", approved)).data).toMatchObject({ state: "canceled", oid: 502 });
		expect((await call("get_order", { requestId: cancel.requestId })).data.state).toBe("canceled");
		expect((await call("get_account")).data.orders).toMatchObject([{ market, oid: 501 }]);
		expect(f.submitted).toHaveLength(1);
		expect(f.submitted[0].action).toEqual({ type: "cancel", cancels: [{ a: 0, o: 502 }], f: true });
	});
	it("speaks actual stdio MCP through the socket from preview to receipt and stop", async () => {
		const f = new Fixture(),
			home = await serve(f),
			{ client, call } = await clientOn(f, home, "local");
		f.now = Date.now();
		const { tools } = await client.listTools();
		expect(tools.map((t) => t.name).sort()).toEqual([
			"get_account",
			"get_order",
			"get_quote",
			"get_status",
			"place_order",
			"preview_order",
			"stop_trading",
		]);
		expect(tools.filter((t) => t._meta?.["anthropic/requiresUserInteraction"]).map((t) => t.name)).toEqual([
			"place_order",
			"stop_trading",
		]);
		expect((await call("get_account")).data.mode).toBe("disabled");
		expect((await call("get_quote", { market: SPOT.market })).data.market).toBe(SPOT.market);
		const first = await call("preview_order", SPOT);
		expect(first.data.state).toBe("not_submitted");
		expect(f.submitted).toHaveLength(0);
		const receipt = await call("place_order", { requestId: SPOT.requestId, previewId: first.data.previewId });
		expect(receipt.data.state).toBe("filled");
		expect((await call("get_order", { requestId: SPOT.requestId })).data.state).toBe("filled");
		expect((await call("stop_trading")).data.stopped).toBe(true);
		expect(f.submitted).toHaveLength(1);
	});
	it("cancels a pending local confirmation when an MCP client cancels the call without leaving", async () => {
		const f = new Fixture(),
			home = await serve(f),
			{ client, call } = await clientOn(f, home, "local");
		f.now = Date.now();
		const preview = await call("preview_order", SPOT);
		let waiting = false,
			canceled = false;
		let release: () => void = () => {};
		f.confirm = async (_text, signal) =>
			new Promise((resolve) => {
				release = () => resolve(false);
				signal.addEventListener(
					"abort",
					() => {
						canceled = true;
						release();
					},
					{ once: true },
				);
				waiting = true;
			});
		const control = new AbortController();
		const pending = client.callTool(
			{ name: "place_order", arguments: { requestId: SPOT.requestId, previewId: preview.data.previewId } },
			{ signal: control.signal },
		);
		try {
			await vi.waitFor(() => expect(waiting).toBe(true), { timeout: 3000 });
			control.abort();
			await expect(pending).rejects.toThrow();
			await vi.waitFor(() => expect(canceled).toBe(true), { timeout: 3000 });
			f.now = Date.now();
			expect((await call("get_status")).data.busy).toBe(false);
			expect(f.calls).toBe(0);
			expect(f.submitted).toHaveLength(0);
		} finally {
			release();
		}
	});
	it("private preview never advertises a write tool or accepts network promotion", async () => {
		const f = new Fixture(),
			home = await serve(f),
			{ client, call } = await clientOn(f, home, "preview");
		f.now = Date.now();
		expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([
			"get_account",
			"get_order",
			"get_quote",
			"get_status",
			"preview_order",
		]);
		f.accepted = false;
		expect((await call("get_account")).data.code).toBe("DECLINED");
		expect(f.reads).toHaveLength(0);
		f.accepted = true;
		const result = await call("preview_order", SPOT);
		expect(result.data.previewId).toBeUndefined();
		const code = result.text.match(/review ([a-f0-9]{8})/)?.[1];
		expect(code).toBeTruthy();
		expect((await f.send("place_order", { requestId: SPOT.requestId, previewId: code }, "preview")).data.code).toBe(
			"INVALID_INPUT",
		);
		expect((await f.service.review("bad-id")).isError).toBe(true);
		expect(f.submitted).toHaveLength(0);
		expect((await f.service.review(code as string)).data.state).toBe("filled");
		expect((await f.service.review(code as string)).isError).toBe(true);
		expect(f.submitted).toHaveLength(1);
	});
	it("requires opt-in for private access and distinguishes an absent executor", async () => {
		const f = new Fixture();
		f.start(false);
		expect((await f.send("get_account", {}, "preview")).data.code).toBe("PREVIEW_DISABLED");
		expect((await requestPersonal(socketPath(f.directory), f.message("get_account"))).data.code).toBe(
			"EXECUTOR_NOT_RUNNING",
		);
	});
	it("generates network-pinned client settings with no identity or key and no global changes", () => {
		const f = new Fixture();
		for (const client of ["claude", "desktop", "codex", "stdio", "chatgpt"] as const) {
			const text = connection(f, client);
			expect(text).not.toContain(f.agent);
			expect(text).not.toContain(f.owner);
			expect(text).not.toContain(f.directory);
			expect(text).toContain(f.profileId);
			expect(text).toContain(f.network);
		}
		expect(connection(f, "claude")).toContain("--restricted");
		expect(connection(f, "claude")).toContain("--tools ''");
		expect(connection(f, "chatgpt")).toContain("--access preview");
		expect(connection(f, "chatgpt")).not.toContain("--access local");
	});
});
