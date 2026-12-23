import net from "node:net";

// This package has no network code: a test that opens any connection is a bug (ADR 0056).
net.Socket.prototype.connect = function refuseConnection(): never {
	throw new Error("@sairn/auto tests must not open network connections.");
} as typeof net.Socket.prototype.connect;
