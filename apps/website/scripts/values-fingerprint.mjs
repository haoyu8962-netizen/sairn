#!/usr/bin/env node
// Read-only: the `checkedValues` fingerprint of a set of value tokens (shared contract §4.4).
//
//   node apps/website/scripts/values-fingerprint.mjs --ids <id,id…> [--snapshot <path>]
//
// Prints one JSON object on standard output: { "fingerprint": "<sha256 hex>", "values": { "<id>": "<canonical>" } }.
// --ids is a comma-separated list; repeats count once and the order does not matter, an empty item fails. --snapshot
// is a market snapshot in the format of src/data/market-structure.json (default: that file); relative paths start at
// the current directory. Exit code 0 on success; 1 when the list or one of its items is empty, an id is unknown or
// the snapshot cannot be read (nothing is printed on standard output); 2 on a usage error. The algorithm is
// src/lib/values/fingerprint.ts, the one the build uses.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_SNAPSHOT = resolve(WEBSITE_ROOT, "src/data/market-structure.json");

let args;
try {
	args = parseArgs({
		options: { ids: { type: "string" }, snapshot: { type: "string" } },
		allowPositionals: false,
	}).values;
} catch (error) {
	console.error(`values-fingerprint: ${error.message}`);
	process.exit(2);
}
if (args.ids === undefined) {
	console.error("values-fingerprint: --ids <id,id…> is required");
	process.exit(2);
}

try {
	// An empty item (`a,,b`, a trailing comma) is a mistake in the list, not something to skip.
	const ids = args.ids.split(",").map((id) => id.trim());
	if (ids.some((id) => id === "")) throw new Error(`--ids has an empty id: "${args.ids}"`);
	const snapshotPath = args.snapshot === undefined ? DEFAULT_SNAPSHOT : resolve(process.cwd(), args.snapshot);
	const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
	const { valuesFingerprint } = await import("../src/lib/values/fingerprint.ts");
	const result = valuesFingerprint(ids, { snapshot });
	process.stdout.write(`${JSON.stringify({ fingerprint: result.fingerprint, values: result.values })}\n`);
} catch (error) {
	console.error(`values-fingerprint: ${error.message}`);
	process.exit(1);
}
