import { TESTNET_ORIGIN } from "../../hyperliquid/http.ts";

// The real command line, except that everything meant for the testnet goes to a server on this computer, and that it
// believes to have a terminal unless it is told otherwise.
const [origin, terminal, ...args] = process.argv.slice(2);
if (!origin.startsWith("http://127.0.0.1:")) throw new Error("only this computer");
const { fetch } = globalThis;
globalThis.fetch = (url, init) => {
	if (typeof url !== "string" || !url.startsWith(`${TESTNET_ORIGIN}/`)) throw new Error(`not the testnet: ${url}`);
	return fetch(`${origin}${url.slice(TESTNET_ORIGIN.length)}`, init);
};
if (terminal === "terminal") Object.defineProperty(process.stdin, "isTTY", { value: true });
process.argv.splice(2, process.argv.length, ...args);
await import("../../cli/main.ts");
