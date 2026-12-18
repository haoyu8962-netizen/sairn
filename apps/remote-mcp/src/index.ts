import "./silence-console.ts";
import { createMcpRequestHandler } from "@sairn/agent/mcp";
import type { CreateMcpHandler } from "./entry.ts";
import { createLambdaHandler } from "./lambda.ts";

const createHandler: CreateMcpHandler = (options) => createMcpRequestHandler(options);

/** `index.handler` of the remote MCP function. The only file that imports `@sairn/agent`. */
export const handler = createLambdaHandler({ env: process.env, createHandler });
