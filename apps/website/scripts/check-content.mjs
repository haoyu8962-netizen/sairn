#!/usr/bin/env node
// The content checker's command line (shared contract §9; work package F):
//
//   node apps/website/scripts/check-content.mjs --type <learn|glossary|market-qa|ui>
//        [--against <English draft>] [--facts <fact or validity table>] [--snapshot <market snapshot>] <file…>
//
// Prints one JSON object on standard output: { ok, rulesVersion, files: [{ file, locale, type, risk, riskBasis,
// problems: [{ line, rule, message }] }] }. Exit code 0 when no file has a problem, 1 when one has, 2 on a usage or
// internal error (message on standard error, nothing on standard output). The rules are in scripts/content-rules/.

import { parseArgs } from "node:util";
import { CheckerUsageError, checkFiles } from "./content-rules/checker.mjs";

const USAGE =
	"usage: node apps/website/scripts/check-content.mjs --type <learn|glossary|market-qa|ui> [--against <English draft>] [--facts <table>] [--snapshot <snapshot>] <file…>";

function fail(message) {
	process.stderr.write(`check-content: ${message}\n${USAGE}\n`);
	process.exit(2);
}

// Every option is read as a list so that a repeated one is refused instead of silently keeping the last value.
let parsed;
try {
	parsed = parseArgs({
		options: {
			type: { type: "string", multiple: true },
			against: { type: "string", multiple: true },
			facts: { type: "string", multiple: true },
			snapshot: { type: "string", multiple: true },
		},
		allowPositionals: true,
		strict: true,
	});
} catch (error) {
	fail(error.message);
}

const { positionals } = parsed;
const values = {};
for (const [name, given] of Object.entries(parsed.values)) {
	if (given.length > 1) fail(`--${name} is given ${given.length} times; give it once`);
	if (given[0] === "") fail(`--${name} needs a value`);
	values[name] = given[0];
}
if (!values.type) fail("--type is required");
if (positionals.length === 0) fail("give at least one file");
if (positionals.some((file) => file === "")) fail("a file path is empty");

try {
	const result = await checkFiles({
		type: values.type,
		files: positionals,
		against: values.against,
		facts: values.facts,
		snapshot: values.snapshot,
	});
	process.stdout.write(`${JSON.stringify(result, null, "\t")}\n`);
	process.exitCode = result.ok ? 0 : 1;
} catch (error) {
	if (error instanceof CheckerUsageError) fail(error.message);
	process.stderr.write(`check-content: internal error: ${error.stack ?? error}\n`);
	process.exit(2);
}
