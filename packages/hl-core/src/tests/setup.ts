import net from "node:net";

// The shared core is pure: a test that opens any connection is a bug (ADR 0056).
net.Socket.prototype.connect = function refuseConnection(): never {
	throw new Error("hl-core tests must not open network connections.");
} as typeof net.Socket.prototype.connect;
