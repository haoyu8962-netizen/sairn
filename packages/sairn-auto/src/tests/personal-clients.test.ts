import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createExecutorAccountCode, readExecutorPairing } from "@sairn/hl-core/executor-pairing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TerminalConfirmation } from "../cli/personal-confirm.ts";
import { clientSettings, connection } from "../cli/personal-connect.ts";
import { accountFromInput, bindAccount, removeAccount, reviewUnknown } from "../cli/personal-operator.ts";
import { offerSession } from "../cli/personal-session.ts";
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

function isolatedHome(home: string, interactive = false) {
	const mock =
		"import os from 'node:os';import {syncBuiltinESMExports} from 'node:module';os.userInfo=()=>({homedir:" +
		JSON.stringify(home) +
		"});syncBuiltinESMExports()" +
		(interactive ? ";Object.defineProperty(process.stdin,'isTTY',{value:true})" : "");
	return ["--import", `data:text/javascript,${encodeURIComponent(mock)}`];
}

/** Run the shipped entry point in a real node child. Only that child's OS account is synthetic. */
async function clientOn(f: Fixture, home: string, access: Access, config = clientSettings(f, access)) {
	const args = [...isolatedHome(home), ...config.args];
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
		if (first.text.length <= 16_001) {
			// Some clients use only the structured representation, including for receipts and refusal reasons.
			expect(result.structuredContent).toMatchObject({ message: parts.slice(0, -1).join("\n") });
		}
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

it.skipIf(!existsSync("/usr/bin/zip") || !existsSync("/usr/bin/unzip"))(
	"runs the unpacked launcher and Claude server outside the checkout without any node_modules",
	async () => {
		const f = new Fixture("testnet");
		// The launchers and the client are real processes on the real clock, and the two builds before them can take longer
		// than the five seconds a request may be old.
		Object.defineProperty(f, "now", { get: () => Date.now() });
		const home = await serve(f);
		const env = { HOME: home, PATH: "/usr/bin:/bin" };
		const opts = { cwd: home, env, timeout: 20000, encoding: "utf8" as const };
		const path = join(home, "个人 · it's mine");
		const root = join(path, "Sairn");
		const archive = join(home, "dist/Sairn-Mac.zip");
		const build = join(import.meta.dirname, "../../scripts/bundle-personal.mjs");
		const run = promisify(execFile);
		await run(process.execPath, [build], opts);
		const firstArchive = readFileSync(archive);
		await run(process.execPath, [build], opts);
		expect(firstArchive.equals(readFileSync(archive))).toBe(true);
		const files = execFileSync("/usr/bin/unzip", ["-Z1", archive], opts).trim().split("\n");
		expect(files.filter((file) => !file.endsWith("/")).sort()).toEqual([
			"Sairn/PERSONAL.md",
			"Sairn/Sairn.command",
			"Sairn/THIRD-PARTY-NOTICES.txt",
			"Sairn/src/cli/personal-launch.mjs",
			"Sairn/src/cli/personal.mjs",
			"Sairn/src/mcp/personal-main.mjs",
		]);
		execFileSync("/usr/bin/unzip", ["-q", archive, "-d", path], opts);
		expect(statSync(join(root, "Sairn.command")).mode & 0o100).toBeTruthy();
		expect(readFileSync(join(root, "THIRD-PARTY-NOTICES.txt"), "utf8")).toContain("big.js@");
		const help = await run(
			process.execPath,
			[...isolatedHome(home), join(root, "src/cli/personal.mjs"), "--help"],
			opts,
		);
		expect(help.stdout).toContain("Sairn 个人交易");
		const withdraw = offerSession(join(home, ".sairn-trading-testnet"), f, true);
		try {
			const launch = async (client: string) =>
				(
					await run(
						process.execPath,
						[...isolatedHome(home, true), join(root, "src/cli/personal-launch.mjs"), "testnet", client],
						opts,
					)
				).stdout;
			const flags = (await launch("claude")).split("\0");
			expect(flags[flags.indexOf("--tools") + 1]).toBe("");
			const config = JSON.parse(flags[flags.indexOf("--mcp-config") + 1]);
			expect(JSON.parse(await launch("desktop"))).toEqual(config);
			const server = config.mcpServers["sairn-personal-testnet"];
			expect(server.command).toBe(process.execPath);
			expect(server.args[2]).toBe(realpathSync(join(root, "src/mcp/personal-main.mjs")));
			const tunnel = (await launch("chatgpt")).split("\0");
			expect(tunnel[1]).toBe(`sairn-personal-testnet-preview-${f.profileId}`);
			expect(tunnel[3]).toMatch(/personal-main\.mjs.*--access preview$/);
			const client = await clientOn(f, home, "local", server);
			expect((await client.call("get_status")).data).toMatchObject({
				network: "testnet",
				access: "local",
				stopped: false,
			});
			expect((await client.client.listTools()).tools.map((t) => t.name)).toContain("place_order");
			expect(f.calls).toBe(0);
			expect(f.reads).toEqual([]);
		} finally {
			withdraw();
		}
	},
	30000,
);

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

describe("proposals through the personal MCP client", () => {
	const market = "perp:SOL";
	const long = { market, minimumFor: "open_long", stopDistanceBps: 100 };
	it.each(["long", "short"])("checks the minimum %s, then confirms entry and exit separately", async (side) => {
		const f = solFixture();
		f.mark = f.ask = f.fillPrice = "60.559";
		f.bid = "60.558";
		const { call } = await clientOn(f, await serve(f), "local");
		f.now = Date.now();
		const buy = side === "long";
		const size = "0.22";
		const stopLoss = buy ? "59.954" : "61.164";
		const limitPrice = buy ? "60.861" : "60.256";
		const quote = await call("get_quote", { ...long, minimumFor: `open_${side}` });
		const proposed = { market, action: `open_${side}`, size, limitPrice, stopLoss };
		expect(quote.data.minimumEntry).toEqual(proposed);
		expect(quote.data).not.toHaveProperty("previewId");
		expect(f.reads.filter((kind) => kind === "l2Book")).toHaveLength(1);
		const requestId = "proposed";
		const preview = await call("preview_order", { ...proposed, requestId });
		expect(preview.data.state).toBe("not_submitted");
		expect(f.calls).toBe(0);
		expect(f.promptTexts).toHaveLength(0);
		const entry = await call("place_order", { requestId, previewId: preview.data.previewId });
		expect(entry.data).toMatchObject({ state: "filled", filledSize: size, protection: "verified" });
		expect(f.submitted[0].action.orders).toMatchObject([
			{ b: buy, s: size, r: false, p: limitPrice, t: { limit: { tif: "Ioc" } } },
			{ b: !buy, s: size, r: true, t: { trigger: { triggerPx: stopLoss, isMarket: true, tpsl: "sl" } } },
		]);
		expect((await call("get_order", { requestId })).data).toMatchObject(entry.data);
		const exit = await call("preview_order", {
			market,
			action: `close_${side}`,
			requestId: "exit",
			size: entry.data.filledSize,
		});
		expect(f.promptTexts).toHaveLength(1);
		const closed = await call("place_order", { requestId: "exit", previewId: exit.data.previewId });
		expect(closed.data).toMatchObject({ state: "filled", filledSize: size });
		expect(f.submitted[1].action.orders).toMatchObject([{ b: !buy, r: true, s: size }]);
		expect(f.promptTexts).toHaveLength(2);
	});
	it("leaves the previous preview intact, with no extra exchange reads, and honors a decline", async () => {
		const f = solFixture();
		const { call } = await clientOn(f, await serve(f), "local");
		f.now = Date.now();
		const requestId = "independent";
		const { data } = await call("preview_order", {
			requestId,
			market,
			action: "open_long",
			size: "0.15",
			stopLoss: "96",
		});
		const index = f.reads.length;
		expect((await call("get_quote", { market })).data).not.toHaveProperty("minimumEntry");
		const plain = f.reads.slice(index);
		const previous = f.reads.length;
		expect((await call("get_quote", long)).data.minimumEntry).toMatchObject({ size: "0.14" });
		expect(f.reads.slice(previous)).toEqual(plain);
		f.accepted = false;
		const ref = { requestId, previewId: data.previewId };
		expect((await call("place_order", ref)).data.code).toBe("DECLINED");
		expect((await call("place_order", ref)).data.code).toBe("NEED_PREVIEW");
		expect(f.calls).toBe(0);
	});
	it("cannot use a quote to increase limits or submit with an invalid stop request", async () => {
		const f = solFixture({ maxOrder: "10", maxDaily: "20", maxPosition: "10" });
		const { call } = await clientOn(f, await serve(f), "local");
		f.now = Date.now();
		expect((await call("get_quote", { ...long, stopLoss: "96" })).data.code).toBe("INVALID_INPUT");
		expect(f.reads).toHaveLength(0);
		const { data } = await call("get_quote", long);
		const draft = { ...(data.minimumEntry as object), requestId: "over-limit" };
		expect((await call("preview_order", draft)).data.code).toBe("ORDER_LIMIT");
		expect(f.calls).toBe(0);
		expect(f.submitted).toHaveLength(0);
	});
	it("preserves the private consent gate and never provides a submittable preview to a preview client", async () => {
		const f = solFixture();
		const { call } = await clientOn(f, await serve(f), "preview");
		f.now = Date.now();
		f.accepted = false;
		expect((await call("get_quote", long)).data).toEqual({ code: "DECLINED" });
		expect(f.reads).toHaveLength(0);
		f.accepted = true;
		const { data } = await call("get_quote", { market, minimumFor: "open_long", stopLoss: "99" });
		expect(data.minimumEntry).toMatchObject({ stopLoss: "99" });
		const result = await call("preview_order", { ...(data.minimumEntry as object), requestId: "private" });
		expect(result.data.state).toBe("not_submitted");
		expect(result.data).not.toHaveProperty("previewId");
		expect(f.calls).toBe(0);
	});
	it("returns the original consented quote on a price refusal without proposing a different limit", async () => {
		const f = solFixture();
		const { call } = await clientOn(f, await serve(f), "preview");
		f.now = Date.now();
		const result = await call("get_quote", { ...long, limitPrice: "99.99" });
		expect(result.isError).toBe(true);
		expect(result.data).toMatchObject({ code: "NOT_MARKETABLE", market, quote: { mark: f.mark, ask: f.ask } });
		expect(result.data).not.toHaveProperty("minimumEntry");
		expect(result.data).not.toHaveProperty("previewId");
		expect(f.promptTexts).toHaveLength(1);
		expect(f.reads.filter((kind) => kind === "l2Book")).toHaveLength(1);
		expect((await call("get_quote", { ...long, limitPrice: "100.1" })).data.minimumEntry).toMatchObject({
			limitPrice: "100.1",
		});
	});
	it.each(["long", "short"])("reports an unprotected partial %s fill and refuses an oversized exit", async (side) => {
		const f = new Fixture();
		const { call } = await clientOn(f, await serve(f), "local");
		f.now = Date.now();
		const { data } = await call("get_quote", { market: "perp:BTC", minimumFor: `open_${side}`, stopDistanceBps: 100 });
		const requestId = "partial";
		const proposed = data.minimumEntry as Record<string, unknown>;
		expect(proposed.size).toBe(side === "long" ? "0.00014" : "0.00013");
		const draft = await call("preview_order", { ...proposed, requestId });
		f.incomplete = true;
		f.stopExists = false;
		const result = await call("place_order", { requestId, previewId: draft.data.previewId });
		expect(result).toMatchObject({
			isError: true,
			data: { state: "partial", filledSize: "0.0001", protection: "unverified" },
		});
		const exit = { market: "perp:BTC", action: `close_${side}`, requestId: "exit" };
		expect((await call("preview_order", { ...exit, size: proposed.size })).data.code).toBe("OVERCLOSE");
		expect((await call("preview_order", { ...exit, size: result.data.filledSize })).data.state).toBe("not_submitted");
		expect(f.submitted).toHaveLength(1);
	});
	it("does not reprice an approved proposal when the ask moves", async () => {
		const f = solFixture();
		const { call } = await clientOn(f, await serve(f), "local");
		f.now = Date.now();
		const { data } = await call("get_quote", long);
		const requestId = "moved";
		const draft = await call("preview_order", { ...(data.minimumEntry as object), requestId });
		f.confirm = async () => {
			f.ask = "100.6";
			return true;
		};
		const result = await call("place_order", { requestId, previewId: draft.data.previewId });
		expect(result.data.code).toBe("NOT_MARKETABLE");
		expect(f.submitted).toHaveLength(0);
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
	it.each(["local", "preview"] as const)(
		"exposes consent and typed preview details on %s without copying signing fields",
		async (access) => {
			const f = new Fixture();
			const { client, call } = await clientOn(f, await serve(f), access);
			f.now = Date.now();
			expect((await call("get_status")).data).toMatchObject({
				network: f.network,
				access,
				confirmation: access === "preview" ? "operator_review" : "local_confirmation",
				estimatedBudget: { spent: "0", remaining: f.book.active?.policy.maxDaily },
			});
			const response = await client.callTool({ name: "preview_order", arguments: LONG });
			const data = response.structuredContent;
			expect(data).toMatchObject({ message: expect.stringContaining("部分成交可能没有保护") });
			expect(data).toMatchObject({
				message: expect.stringContaining(access === "preview" ? "聊天中不能提交" : "征得用户明确确认"),
			});
			expect(data).toMatchObject({
				state: "not_submitted",
				requestId: LONG.requestId,
				expiresInSeconds: 120,
				expiresAt: f.now + 120_000,
				order: {
					market: LONG.market,
					action: LONG.action,
					size: LONG.size,
					timeInForce: "IOC",
					reduceOnly: false,
					stopLoss: LONG.stopLoss,
				},
			});
			for (const value of [f.owner, f.agent, f.profileId, "cloid", "signature", "nonce"])
				expect(JSON.stringify(response)).not.toContain(value);
			expect(data).not.toHaveProperty(access === "preview" ? "previewId" : "reviewCode");
			const before = f.weight;
			const pending = await call("get_order", { requestId: LONG.requestId });
			expect(pending.data).toMatchObject({ state: "not_submitted" });
			expect(pending.data).not.toHaveProperty("previewId");
			expect(pending.data).not.toHaveProperty("reviewCode");
			expect(f.weight).toBe(before);
			expect(f.calls).toBe(0);
		},
	);
	it.each(["long", "short"])(
		"lets a private client draft only the actual %s partial fill, then checks the human's local exit",
		async (side) => {
			const f = new Fixture();
			const { call } = await clientOn(f, await serve(f), "preview");
			f.now = Date.now();
			f.incomplete = true;
			f.stopExists = false;
			const entry = await f.place({ ...LONG, action: `open_${side}`, stopLoss: side === "long" ? "96000" : "104000" });
			expect(entry.data).toMatchObject({ state: "partial", protection: "unverified" });
			f.incomplete = false;
			const requestId = "exit-full";
			const draft = await call("preview_order", {
				requestId,
				market: LONG.market,
				action: `close_${side}`,
				closeAll: true,
			});
			expect(draft.data).toMatchObject({
				nextStep: "operator_review",
				state: "not_submitted",
				order: { size: "0.0001", reduceOnly: true, timeInForce: "IOC" },
			});
			expect(f.submitted).toHaveLength(1);
			const code = String(draft.data.reviewCode);
			expect(f.service.privateDraft()).toContain(`review ${code}`);
			expect((await f.service.review(code)).data.state).toBe("filled");
			expect(f.submitted[1].action.orders).toMatchObject([{ r: true, s: "0.0001", b: side === "short" }]);
			expect((await call("get_order", { requestId })).data).toMatchObject({ state: "filled", filledSize: "0.0001" });
			expect(f.book.find(requestId)?.plan.intent).not.toHaveProperty("closeAll");
			f.restart();
			expect(f.book.find(requestId)?.plan.intent.size).toBe("0.0001");
			expect(f.submitted).toHaveLength(2);
		},
	);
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
