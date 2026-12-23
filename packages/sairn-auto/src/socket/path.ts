import { directoryPaths } from "../journal/directory.ts";

/** The longest path of a socket on macOS; Linux takes a few more. */
const MAX_PATH_BYTES = 103;

export class LongPathError extends Error {
	constructor(path: string) {
		super(`${path} is longer than the ${MAX_PATH_BYTES} bytes that a local socket may have.`);
		this.name = "LongPathError";
	}
}

/** Where an executor with this directory listens. */
export function socketPath(directory: string): string {
	const { socket } = directoryPaths(directory);
	if (Buffer.byteLength(socket) > MAX_PATH_BYTES) throw new LongPathError(socket);
	return socket;
}
