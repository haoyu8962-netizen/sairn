import net from "node:net";

// A test never reaches another machine: only the loopback interface and local sockets are allowed (ADR 0056).
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedConnect(this: net.Socket, ...args: unknown[]) {
	const first = Array.isArray(args[0]) ? args[0][0] : args[0];
	const second = Array.isArray(args[0]) ? undefined : args[1];
	const options = typeof first === "object" && first !== null ? (first as { host?: string; path?: string }) : undefined;
	const isLocalPath = (typeof first === "string" && !(Number(first) >= 0)) || typeof options?.path === "string";
	const host = options ? (options.host ?? "localhost") : typeof second === "string" ? second : "localhost";
	if (!isLocalPath && !LOOPBACK_HOSTS.has(host)) {
		throw new Error(`@sairn/auto tests must not leave this computer (attempted ${host}).`);
	}
	return Reflect.apply(connect, this, args);
} as typeof net.Socket.prototype.connect;
