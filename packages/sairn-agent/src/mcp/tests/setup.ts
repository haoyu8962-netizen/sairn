import net from "node:net";

// Every upstream answer in these tests comes from a local fake fetch: a test that opens a connection is a bug (ADR 0056).
net.Socket.prototype.connect = function refuseConnection(): never {
	throw new Error("@sairn/agent tests must not open network connections.");
} as typeof net.Socket.prototype.connect;
