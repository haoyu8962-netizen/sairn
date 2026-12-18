import { createServer } from "node:http";
import { parseArgs } from "node:util";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { createMcpRequestHandler } from "../mcp/handler.ts";

/**
 * A local server for trying the tools by hand from an MCP client on this machine:
 *
 *   node --experimental-strip-types packages/sairn-agent/src/dev/serve-local.ts --network testnet
 *
 * It listens on 127.0.0.1 only, answers POST on /v1/<network>, refuses any request that carries an Origin header,
 * and reads Hyperliquid's public /info of that network. It is not the remote entry point (task 1-5) and holds no
 * shared secret; never expose it beyond this machine.
 */
const LOOPBACK = "127.0.0.1";
const MAX_BODY_BYTES = 64 * 1024;

const { values } = parseArgs({
	options: {
		network: { type: "string", default: "testnet" },
		port: { type: "string", default: "8978" },
		"app-origin": { type: "string", default: "http://localhost:3005" },
	},
});
const network = values.network as DraftNetwork;
if (network !== "mainnet" && network !== "testnet") throw new Error("--network must be mainnet or testnet");
const path = `/v1/${network}`;
const handle = createMcpRequestHandler({ network, appOrigin: values["app-origin"] as string });

const server = createServer(async (request, response) => {
	const refuse = (status: number, message: string) => {
		response.writeHead(status, { "content-type": "application/json" });
		response.end(JSON.stringify({ error: message }));
	};
	if (new URL(request.url ?? "/", `http://${LOOPBACK}`).pathname !== path) return refuse(404, "Unknown path");
	if (request.headers.origin !== undefined) return refuse(403, "Origin not allowed");
	if (request.method !== "POST") return refuse(405, "Use POST");
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of request) {
		size += (chunk as Buffer).length;
		if (size > MAX_BODY_BYTES) return refuse(413, "Request too large");
		chunks.push(chunk as Buffer);
	}
	const headers = new Headers();
	for (const [name, value] of Object.entries(request.headers)) {
		for (const item of Array.isArray(value) ? value : [value ?? ""]) headers.append(name, item);
	}
	const answer = await handle(
		new Request(`http://${LOOPBACK}${path}`, { method: "POST", headers, body: Buffer.concat(chunks) }),
	);
	response.writeHead(answer.status, Object.fromEntries(answer.headers));
	response.end(Buffer.from(await answer.arrayBuffer()));
});

server.listen(Number(values.port), LOOPBACK, () => {
	process.stdout.write(`Sairn MCP (${network}) on http://${LOOPBACK}:${values.port}${path}\n`);
});
