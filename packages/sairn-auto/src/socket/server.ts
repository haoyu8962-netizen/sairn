import { chmodSync, lstatSync, unlinkSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { UnsafePathError } from "../journal/directory.ts";
import { readLine } from "./line.ts";

/** The longest path of a socket on macOS; Linux takes a few more. */
const MAX_PATH_BYTES = 103;
const MAX_REQUEST_BYTES = 8 * 1024;
const REQUEST_TIMEOUT_MS = 5_000;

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
 * request that is too long, too slow or not JSON gets no answer. One whose sender has gone is carried out all the same.
 */
export async function listenOnSocket(
	path: string,
	answer: (request: unknown) => Promise<unknown>,
): Promise<SocketListener> {
	if (Buffer.byteLength(path) > MAX_PATH_BYTES) {
		throw new UnsafePathError(path, `longer than the ${MAX_PATH_BYTES} bytes that a local socket may have`);
	}
	removeStale(path);
	const serve = async (socket: Socket) => {
		try {
			const line = await readLine(socket, MAX_REQUEST_BYTES, REQUEST_TIMEOUT_MS);
			socket.end(`${JSON.stringify(await answer(JSON.parse(line)))}\n`);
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
