import { once } from "node:events";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPost, NoAnswerError, TESTNET_ORIGIN } from "../hyperliquid/http.ts";

const servers: net.Server[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) server.close();
});

async function listen(server: net.Server): Promise<string> {
	servers.push(server);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A server on this computer that answers every request like this. */
function answering(answer: http.RequestListener): Promise<string> {
	return listen(http.createServer(answer));
}

async function unusedOrigin(): Promise<string> {
	const server = net.createServer();
	const origin = await listen(server);
	server.close();
	await once(server, "close");
	return origin;
}

async function failureOf(origin: string, signal = AbortSignal.timeout(5_000)): Promise<NoAnswerError> {
	try {
		await createPost(origin)("/exchange", { secret: "in the request" }, signal);
	} catch (error) {
		if (error instanceof NoAnswerError) return error;
		throw error;
	}
	throw new Error("it was answered");
}

describe("a request to the exchange", () => {
	it("goes to testnet only", () => {
		expect(TESTNET_ORIGIN).toBe("https://api.hyperliquid-testnet.xyz");
	});

	it("is one JSON POST and gives back the JSON that was answered", async () => {
		const received: unknown[] = [];
		const origin = await answering(async (request, response) => {
			let text = "";
			for await (const chunk of request) text += chunk;
			received.push([request.method, request.url, request.headers["content-type"], JSON.parse(text)]);
			response.end('{"time":1}');
		});
		expect(await createPost(origin)("/info", { type: "x" }, AbortSignal.timeout(5_000))).toEqual({ time: 1 });
		expect(received).toEqual([["POST", "/info", "application/json", { type: "x" }]]);
	});

	it("was certainly not sent when no connection was made, or when it was cancelled before", async () => {
		const origin = await unusedOrigin();
		expect(await failureOf(origin)).toMatchObject({ message: "ECONNREFUSED", isUnsent: true });
		expect(await failureOf(origin.replace("127.0.0.1", "localhost"))).toMatchObject({ isUnsent: true });
		expect(await failureOf(origin, AbortSignal.abort())).toMatchObject({ isUnsent: true });
	});

	it("may have arrived when only some of the addresses could not be reached", async () => {
		const refused = { syscall: "connect", code: "ECONNREFUSED" };
		const isUnsent = async (errors: unknown[]) => {
			vi.stubGlobal("fetch", () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { errors } })));
			return (await failureOf("http://127.0.0.1").finally(() => vi.unstubAllGlobals())).isUnsent;
		};
		expect(await isUnsent([refused, refused])).toBe(true);
		expect(await isUnsent([refused, { syscall: "read", code: "ECONNRESET" }])).toBe(false);
		expect(await isUnsent([])).toBe(false);
	});

	it("may have arrived in every other case", async () => {
		const reset = await listen(net.createServer((socket) => socket.on("data", () => socket.resetAndDestroy())));
		expect(await failureOf(reset)).toMatchObject({ message: "ECONNRESET", isUnsent: false });
		const closed = await listen(net.createServer((socket) => socket.end()));
		expect(await failureOf(closed)).toMatchObject({ isUnsent: false });
		const silent = await listen(net.createServer(() => undefined));
		expect(await failureOf(silent, AbortSignal.timeout(50))).toMatchObject({ isUnsent: false });
		const cutOff = await answering((_, response) => {
			response.writeHead(200, { "Content-Length": 100 });
			response.write("{", () => response.destroy());
		});
		expect(await failureOf(cutOff)).toMatchObject({ isUnsent: false });
		for (const status of [201, 400, 422, 429, 500, 502]) {
			const origin = await answering((_, response) => response.writeHead(status).end('{"status":"ok"}'));
			expect(await failureOf(origin)).toMatchObject({ message: `HTTP ${status}`, isUnsent: false });
		}
		const page = await answering((_, response) => response.end("<html>in the answer</html>"));
		expect(await failureOf(page)).toMatchObject({ isUnsent: false });
	});

	it("follows no redirect", async () => {
		let isReached = false;
		const target = await answering((_, response) => {
			isReached = true;
			response.end("{}");
		});
		const origin = await answering((_, response) => response.writeHead(307, { Location: target }).end());
		expect(await failureOf(origin)).toMatchObject({ isUnsent: false });
		expect(isReached).toBe(false);
	});

	it("gives up on an answer that is longer than 8 MB", async () => {
		const megabyte = " ".repeat(1024 * 1024);
		const send = (count: number): http.RequestListener => {
			return (_, response) => {
				for (let index = 0; index < count; index += 1) response.write(megabyte);
				response.end("1");
			};
		};
		expect(await createPost(await answering(send(7)))("/info", {}, AbortSignal.timeout(5_000))).toBe(1);
		expect(await failureOf(await answering(send(8)))).toMatchObject({ message: "the answer is too long" });
	});

	it("says nothing about the request or the answer when it fails", async () => {
		const page = await answering((_, response) => response.end("<html>in the answer</html>"));
		const broken = await answering((_, response) => response.writeHead(500).end("in the answer"));
		for (const origin of [page, broken, await unusedOrigin()]) {
			const error = await failureOf(origin);
			expect(`${error.stack}${JSON.stringify(error)}${error.cause}`).not.toMatch(/in the (answer|request)/);
		}
	});
});
