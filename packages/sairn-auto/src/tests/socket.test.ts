import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { askExecutor, ExecutorNotRunningError } from "../socket/client.ts";
import { listenOnSocket } from "../socket/server.ts";
import { temporaryDirectory } from "./harness.ts";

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
		const path = join(temporaryDirectory(), "s.sock");
		const listener = await listenOnSocket(path, echo);
		expect(statSync(path).mode & 0o777).toBe(0o600);
		const text = "买 20 USDC\n的 HYPE";
		expect(await askExecutor(path, { text }, 1_000)).toEqual({ asked: { text } });
		expect(await Promise.all([1, 2, 3].map((n) => askExecutor(path, n, 1_000)))).toEqual(
			[1, 2, 3].map((asked) => ({ asked })),
		);
		await listener.close();
		expect(existsSync(path)).toBe(false);
	});

	it("tells that nobody listens apart from every other failure", async () => {
		const path = join(temporaryDirectory(), "s.sock");
		await expect(askExecutor(path, {}, 1_000)).rejects.toThrow(ExecutorNotRunningError);
		const listener = await listenOnSocket(path, () => Promise.reject(new Error("broken inside")));
		await expect(askExecutor(path, {}, 1_000)).rejects.toThrow("closed before a complete line");
		await listener.close();
		const slow = await listenOnSocket(path, () => wait(200));
		await expect(askExecutor(path, {}, 20)).rejects.toThrow("in time");
		await slow.close();
		const rude = createServer((socket) => socket.once("data", () => socket.destroy()));
		await new Promise<void>((resolve) => rude.listen(path, resolve));
		const failure = await askExecutor(path, "x".repeat(10_000_000), 1_000).catch((error: Error) => error);
		expect(failure).toMatchObject({ code: "EPIPE" });
		expect(failure).not.toBeInstanceOf(ExecutorNotRunningError);
		rude.close();
	});

	it("leaves no timer behind once there is an answer", async () => {
		const path = join(temporaryDirectory(), "s.sock");
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			const listener = await listenOnSocket(path, echo);
			await askExecutor(path, 1, 50_000);
			expect(vi.getTimerCount()).toBe(0);
			await listener.close();
		} finally {
			vi.useRealTimers();
		}
	});

	it("takes the place of a socket that was left behind, but of nothing else", async () => {
		const directory = temporaryDirectory();
		const path = join(directory, "s.sock");
		const first = await listenOnSocket(path, async () => "first");
		const second = await listenOnSocket(path, async () => "second");
		expect(await askExecutor(path, {}, 1_000)).toBe("second");
		await second.close();
		await first.close();
		const file = join(directory, "file");
		writeFileSync(file, "mine");
		mkdirSync(join(directory, "dir"));
		for (const name of ["file", "dir"]) {
			await expect(listenOnSocket(join(directory, name), echo)).rejects.toThrow("not a socket");
		}
		expect(existsSync(file)).toBe(true);
		await expect(listenOnSocket(join(directory, "x".repeat(100)), echo)).rejects.toThrow("longer than");
	});

	it("gives no answer to what is not a request", async () => {
		const path = join(temporaryDirectory(), "s.sock");
		const asked: unknown[] = [];
		const listener = await listenOnSocket(path, async (request) => asked.push(request));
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
		const path = join(temporaryDirectory(), "s.sock");
		let isDone = false;
		const listener = await listenOnSocket(path, async () => {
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
