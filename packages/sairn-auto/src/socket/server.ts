import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { UnsafePathError } from "../journal/directory.ts";
import { readLine } from "./line.ts";
import { socketPath } from "./path.ts";

const MAX_REQUEST_BYTES = 8 * 1024;
const REQUEST_TIMEOUT_MS = 5_000;
/** How long whoever asked may keep the connection after the answer. The executor cannot end while one is open. */
const HANG_UP_TIMEOUT_MS = 2_000;

export interface SocketListener {
	/** Takes no new requests, and gives back the ones that are being answered once they are. */
	close(): Promise<void>;
}

/** Removes what an executor left behind that was ended from outside. The caller holds the directory's lock. */
function removeStale(path: string): void {
	const stats = lstatSync(path, { throwIfNoEntry: false });
	if (!stats) return;
	if (!stats.isSocket()) throw new UnsafePathError(path, "not a socket");
	unlinkSync(path);
}

/**
 * Answers requests on a local socket that only this user can open: one line of JSON each way for every connection. A
 * request that is too long, too slow or not JSON gets no answer. An interactive caller can veto work up to signing
 * when its client leaves. The legacy executor still settles every request it accepted.
 */
export async function listenOnSocket(
	directory: string,
	answer: (request: unknown, disconnected: AbortSignal) => Promise<unknown>,
): Promise<SocketListener> {
	const path = socketPath(directory);
	removeStale(path);
	const serve = async (socket: Socket) => {
		const connection = new AbortController();
		socket.once("close", () => connection.abort());
		socket.once("end", () => connection.abort());
		try {
			const line = await readLine(socket, MAX_REQUEST_BYTES, REQUEST_TIMEOUT_MS);
			socket.end(`${JSON.stringify(await answer(JSON.parse(line), connection.signal))}\n`);
			if (socket.destroyed) return;
			const timer = setTimeout(() => socket.destroy(), HANG_UP_TIMEOUT_MS);
			socket.once("close", () => clearTimeout(timer));
		} catch {
			socket.destroy();
		}
	};
	const server = createServer((socket) => {
		socket.on("error", () => socket.destroy());
		serve(socket);
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(path, resolve);
	});
	chmodSync(path, 0o600);
	return {
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}
