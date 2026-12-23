import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { defaultDirectory } from "../journal/directory.ts";
import { createServer } from "./server.ts";
import { ExecutorTools } from "./tools.ts";

/** The process that an AI client starts for itself. Its output belongs to the protocol. */

const { values } = parseArgs({ options: { directory: { type: "string" } } });
const directory = values.directory ?? defaultDirectory("testnet");
if (!isAbsolute(directory)) throw new Error("--directory needs an absolute path.");

serveStdio(() => createServer(new ExecutorTools(directory)));
