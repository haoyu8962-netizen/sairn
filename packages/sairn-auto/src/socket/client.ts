import { connect } from "node:net";
import { readLine } from "./line.ts";

const MAX_ANSWER_BYTES = 1024 * 1024;

/** Nobody listens there. Nothing was asked. */
export class ExecutorNotRunningError extends Error {
	constructor() {
		super("The executor is not running.");
		this.name = "ExecutorNotRunningError";
	}
}

/**
 * Asks the executor that listens on the socket. When this fails in any other way than `ExecutorNotRunningError`, the
 * executor may have done what it was asked for.
 */
export function askExecutor(path: string, request: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
	return new Promise((resolve, reject) => {
		signal?.throwIfAborted();
		const socket = connect(path);
		if (signal) {
			const cancel = () => socket.destroy(new Error("request cancelled"));
			signal.addEventListener("abort", cancel, { once: true });
			socket.once("close", () => signal.removeEventListener("abort", cancel));
		}
		let isConnected = false;
		socket.once("connect", () => {
			isConnected = true;
			socket.write(`${JSON.stringify(request)}\n`);
			readLine(socket, MAX_ANSWER_BYTES, timeoutMs)
				.then((line) => JSON.parse(line) as unknown)
				.then(resolve, reject)
				.finally(() => socket.destroy());
		});
		socket.on("error", (error) => reject(isConnected || signal?.aborted ? error : new ExecutorNotRunningError()));
	});
}
