import { EventEmitter, once } from "node:events";
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { askExecutor, ExecutorNotRunningError } from "../socket/client.ts";
import { LongPathError, socketPath } from "../socket/path.ts";
import { listenOnSocket } from "../socket/server.ts";
import { temporaryDirectory } from "./harness.ts";

function socketDirectory(): { directory: string; path: string } {
	const directory = temporaryDirectory();
	return { directory, path: socketPath(directory) };
}

const echo = async (request: unknown) => ({ asked: request });

/** What comes back for these raw bytes until the other side closes. */
function sendRaw(path: string, bytes: string): Promise<string> {
	return new Promise((resolve) => {
		const socket = connect(path, () => socket.write(bytes));
		let text = "";
		socket.on("data", (chunk) => {
			text += chunk;
		});
		socket.on("close", () => resolve(text));
		socket.on("error", () => undefined);
	});
}

describe("the local socket", () => {
	it("answers one line with one line, and only for this user", async () => {
		const { directory, path } = socketDirectory();
		const listener = await listenOnSocket(directory, echo);
		expect(statSync(path).mode & 0o777).toBe(0o600);
		const text = "买 20 USDC\n的 HYPE";
		expect(await askExecutor(path, { text }, 1_000)).toEqual({ asked: { text } });
		expect(await Promise.all([1, 2, 3].map((n) => askExecutor(path, n, 1_000)))).toEqual(
			[1, 2, 3].map((asked) => ({ asked })),
		);
		await listener.close();
		expect(existsSync(path)).toBe(false);
	});

	it("distinguishes a missing executor from an incomplete or late answer", async () => {
		const { directory, path } = socketDirectory();
		await expect(askExecutor(path, {}, 1_000)).rejects.toThrow(ExecutorNotRunningError);
		const listener = await listenOnSocket(directory, () => Promise.reject(new Error("broken inside")));
		await expect(askExecutor(path, {}, 1_000)).rejects.toThrow("closed before a complete line");
		await listener.close();
		const slow = await listenOnSocket(directory, () => wait(200));
		await expect(askExecutor(path, {}, 20)).rejects.toThrow("in time");
		await slow.close();
	});

	it("never reports a missing executor after the peer has received request bytes", async () => {
		const { path } = socketDirectory();
		let receivedBytes = 0;
		const peer = createServer((socket) => {
			socket.once("data", (chunk: Buffer) => {
				receivedBytes = chunk.length;
				socket.destroy();
			});
		});
		peer.listen(path);
		await once(peer, "listening");
		try {
			const answer = askExecutor(path, "x".repeat(10_000_000), 1_000);
			// Either the pending write (EPIPE) or the read (ECONNRESET) can report the disconnect first.
			await expect(answer).rejects.toMatchObject({ code: expect.toBeOneOf(["EPIPE", "ECONNRESET"]) });
			await expect(answer).rejects.not.toBeInstanceOf(ExecutorNotRunningError);
			expect(receivedBytes).toBeGreaterThan(0);
		} finally {
			peer.close();
		}
	});

	it("leaves no timer behind once whoever asked has gone", async () => {
		const { directory, path } = socketDirectory();
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			const listener = await listenOnSocket(directory, echo);
			await askExecutor(path, 1, 50_000);
			await listener.close();
			// The connection ends a turn or two after the listener has let go of it.
			for (let turn = 0; turn < 5; turn += 1) await new Promise(setImmediate);
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("leaves no timer behind either when whoever asked had gone before the answer", async () => {
		const { directory, path } = socketDirectory();
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			const answer = new EventEmitter();
			const listener = await listenOnSocket(directory, () => once(answer, "given"));
			const socket = connect(path, () => socket.write("1\n"));
			await once(socket, "connect");
			for (let turn = 0; turn < 5; turn += 1) await new Promise(setImmediate);
			socket.destroy();
			await listener.close();
			for (let turn = 0; turn < 5; turn += 1) await new Promise(setImmediate);
			answer.emit("given");
			for (let turn = 0; turn < 5; turn += 1) await new Promise(setImmediate);
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it("hangs up on whoever keeps the connection after the answer, so that it can close", async () => {
		const { directory, path } = socketDirectory();
		const listener = await listenOnSocket(directory, echo);
		const socket = connect({ path, allowHalfOpen: true }, () => socket.write("1\n"));
		socket.on("error", () => undefined);
		const [text] = await once(socket.setEncoding("utf8"), "data");
		expect(text).toBe('{"asked":1}\n');
		const beganAt = Date.now();
		await listener.close();
		expect(Date.now() - beganAt).toBeGreaterThan(1_000);
		expect(Date.now() - beganAt).toBeLessThan(4_000);
		socket.destroy();
	});

	it("takes the place of a socket that was left behind, but of nothing else", async () => {
		const { directory, path } = socketDirectory();
		const first = await listenOnSocket(directory, async () => "first");
		const second = await listenOnSocket(directory, async () => "second");
		expect(await askExecutor(path, {}, 1_000)).toBe("second");
		await second.close();
		await first.close();
		for (const make of [() => writeFileSync(path, "mine"), () => mkdirSync(path)]) {
			make();
			await expect(listenOnSocket(directory, echo)).rejects.toThrow("not a socket");
			expect(existsSync(path)).toBe(true);
			rmSync(path, { recursive: true });
		}
	});

	it("takes a path of 103 bytes and none that is longer, counted as bytes", async () => {
		const root = `/tmp/sairn-auto-${process.pid}-`;
		const longest = `${root}${"x".repeat(103 - "/executor.sock".length - root.length)}`;
		expect(Buffer.byteLength(socketPath(longest))).toBe(103);
		mkdirSync(longest);
		try {
			await (await listenOnSocket(longest, echo)).close();
		} finally {
			rmSync(longest, { recursive: true });
		}
		for (const tooLong of [`${longest}x`, `${longest.slice(0, -1)}账`]) {
			expect(() => socketPath(tooLong)).toThrow(LongPathError);
			await expect(listenOnSocket(tooLong, echo)).rejects.toThrow("longer than");
		}
	});

	it("gives no answer to what is not a request", async () => {
		const { directory, path } = socketDirectory();
		const asked: unknown[] = [];
		const listener = await listenOnSocket(directory, async (request) => asked.push(request));
		const longest = `"${"x".repeat(8 * 1024 - 2)}"`;
		const beganAt = Date.now();
		expect(await sendRaw(path, "not json\n")).toBe("");
		expect(await sendRaw(path, `${longest} \n`)).toBe("");
		expect(await sendRaw(path, `${longest}  `)).toBe("");
		expect(asked).toEqual([]);
		expect(Date.now() - beganAt).toBeLessThan(4_000);
		expect(await sendRaw(path, `${longest}\n{"second":1}\n`)).toBe("1\n");
		await listener.close();
	});

	it("carries out a request whose sender has gone, and waits for it when it closes", async () => {
		const { directory, path } = socketDirectory();
		let isDone = false;
		const listener = await listenOnSocket(directory, async () => {
			await wait(80);
			isDone = true;
		});
		await new Promise<void>((resolve) => {
			const socket = connect(path, () => socket.write("1\n", () => resolve(void socket.destroy())));
		});
		await wait(20);
		expect(isDone).toBe(false);
		const waiting = askExecutor(path, 2, 1_000).catch(() => "closed");
		await wait(20);
		await listener.close();
		expect(isDone).toBe(true);
		await waiting;
	});
});
