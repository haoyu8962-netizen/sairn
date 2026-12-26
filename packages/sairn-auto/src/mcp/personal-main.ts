import { parseArgs } from "node:util";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { readScope, validInput } from "../personal/contract.ts";
import { personalDirectory } from "../personal/paths.ts";
import { socketPath } from "../socket/path.ts";
import { createPersonalServer, requestPersonal } from "./personal-server.ts";

const { values } = parseArgs({
	options: { network: { type: "string" }, profile: { type: "string" }, access: { type: "string" } },
});
const scope = readScope(values.network, values.profile);
const access = values.access;
validInput(access === "local" || access === "preview");
const path = socketPath(personalDirectory(scope.network));
serveStdio(() =>
	createPersonalServer({ ...scope, access }, (message, signal) => requestPersonal(path, message, signal)),
);
