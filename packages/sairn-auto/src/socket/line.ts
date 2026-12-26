import type { Socket } from "node:net";

/** The first line that arrives; fails when the other side ends, takes too long or sends too much before it. */
export function readLine(socket: Socket, maxBytes: number, timeoutMs: number): Promise<string> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;
		const timer = setTimeout(() => finish(() => reject(new Error("no complete line in time"))), timeoutMs);
		const finish = (settle: () => void) => {
			clearTimeout(timer);
			socket.off("data", onData);
			settle();
		};
		const onData = (chunk: Buffer) => {
			const end = chunk.indexOf("\n");
			const part = end < 0 ? chunk : chunk.subarray(0, end);
			size += part.length;
			if (size > maxBytes) return finish(() => reject(new Error("the line is too long")));
			chunks.push(part);
			if (end >= 0) finish(() => resolve(Buffer.concat(chunks).toString("utf8")));
		};
		socket.on("data", onData);
		socket.once("close", () => finish(() => reject(new Error("closed before a complete line"))));
	});
}
