/** The legacy executor's only exchange. The personal entry point pins its own origins separately. */
export const TESTNET_ORIGIN = "https://api.hyperliquid-testnet.xyz";

/** The largest answer, the list of every spot market with its prices, is about 1 MB. */
const MAX_ANSWER_BYTES = 8 * 1024 * 1024;

export type Post = (path: "/info" | "/exchange", body: unknown, signal: AbortSignal) => Promise<unknown>;

/** No usable answer. Its message names the kind of failure only, never the request or what came back. */
export class NoAnswerError extends Error {
	/** Certain that no connection was made for this request, so that no byte of it left this computer. */
	readonly isUnsent: boolean;

	constructor(reason: string, isUnsent = false) {
		super(reason);
		this.name = "NoAnswerError";
		this.isUnsent = isUnsent;
	}
}

/** The system calls that come before a connection exists. */
const BEFORE_CONNECTION = new Set(["getaddrinfo", "connect"]);

/** Node tries several addresses at once; all of them have to have failed before a connection was made. */
function neverConnected(cause: unknown): boolean {
	const { syscall, errors } = (cause ?? {}) as { syscall?: unknown; errors?: unknown };
	if (Array.isArray(errors)) return errors.length > 0 && errors.every(neverConnected);
	return typeof syscall === "string" && BEFORE_CONNECTION.has(syscall);
}

function describeFailure({ cause }: Error): NoAnswerError {
	const { code } = (cause ?? {}) as { code?: unknown };
	return new NoAnswerError(typeof code === "string" ? code : "connection failed", neverConnected(cause));
}

async function readText(response: Response): Promise<string> {
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of response.body ?? []) {
		size += chunk.length;
		if (size > MAX_ANSWER_BYTES) throw new NoAnswerError("the answer is too long");
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString("utf8");
}

/** Asks once: no retry, no redirect, and nothing but a complete JSON answer with status 200 counts. */
export function createPost(origin: string): Post {
	return async (path, body, signal) => {
		if (signal.aborted) throw new NoAnswerError("cancelled before it was sent", true);
		const request = {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			redirect: "error",
			signal,
		} as const;
		const response = await fetch(`${origin}${path}`, request).catch((error: Error) => {
			throw describeFailure(error);
		});
		if (response.status !== 200) {
			response.body?.cancel().catch(() => undefined);
			throw new NoAnswerError(`HTTP ${response.status}`);
		}
		try {
			return JSON.parse(await readText(response)) as unknown;
		} catch (error) {
			throw error instanceof NoAnswerError ? error : new NoAnswerError("the answer was cut off or is not JSON");
		}
	};
}

/** A separate, anonymous region check. Never send any exchange or account data to the site. */
export async function getRegion(url: string, signal: AbortSignal): Promise<unknown> {
	const response = await fetch(url, {
		signal,
		redirect: "error",
		credentials: "omit",
		headers: { accept: "application/json", "cache-control": "no-store" },
	});
	if (response.status !== 200) {
		await response.body?.cancel();
		throw new NoAnswerError("region unavailable");
	}
	return JSON.parse(await readText(response)) as unknown;
}
