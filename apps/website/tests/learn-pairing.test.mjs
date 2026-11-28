// Articles and terms pair with the publish ledger (shared contract §3): one ledger record per language file under
// src/content/learn/ and src/content/glossary/, and one file per learn or glossary record, withdrawn ones included.
// The same rule holds for C's fixtures and their ledger. A provisional record passes only with WEBSITE_PREFLIGHT=1.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LEARN_FIXTURE_LEDGER } from "../src/lib/learn/fixture-ledger.ts";
import { pairingProblems } from "../src/lib/learn/pairing.ts";
import { parseLedger, preflightEnabled } from "../src/lib/publication/ledger.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function contentFiles(root) {
	const files = [];
	for (const type of ["learn", "glossary"]) {
		const directory = join(root, type);
		if (!existsSync(directory)) continue;
		const walk = (path) => {
			for (const entry of readdirSync(path, { withFileTypes: true })) {
				const full = join(path, entry.name);
				if (entry.isDirectory()) walk(full);
				else files.push({ path: relative(root, full).split("\\").join("/") });
			}
		};
		walk(directory);
	}
	return files;
}

test("every article and term file in src/content pairs with a record of the committed ledger, and back", () => {
	const raw = JSON.parse(readFileSync(join(WEBSITE_ROOT, "src/data/publish-ledger.json"), "utf8"));
	const ledger = parseLedger(raw, { preflight: preflightEnabled() });
	assert.deepEqual(pairingProblems(contentFiles(join(WEBSITE_ROOT, "src/content")), ledger), []);
});

test("C's fixture files pair with the fixture ledger, and back", () => {
	const files = contentFiles(join(WEBSITE_ROOT, "tests/fixtures/content"));
	assert.ok(files.length >= 20);
	assert.deepEqual(pairingProblems(files, parseLedger(LEARN_FIXTURE_LEDGER)), []);
});

test("an extra file or an extra record, withdrawn or not, breaks the pairing", () => {
	const files = [{ path: "learn/guide/en.md" }, { path: "learn/guide/zh-hans.md" }, { path: "glossary/rate/en.md" }];
	const record = { publishedAt: "2026-11-20T06:00:00Z", revision: 1, valuesHash: "ab", modifiedAt: null };
	const ledger = {
		"learn/guide": { en: { ...record, revisionAt: "2026-11-20T06:00:00Z" }, "zh-Hans": { ...record, withdrawn: "2026-11-21T00:00:00Z" } },
		"glossary/rate": { en: record },
		"markets/xyz-tsm": { en: { publishedAt: "2026-11-20T06:00:00Z", factsHash: "ab", modifiedAt: null } },
	};
	assert.deepEqual(pairingProblems(files, ledger), []);
	assert.deepEqual(pairingProblems([...files, { path: "learn/guide/ja.md" }], ledger), [
		"learn/guide/ja.md: no ledger record for learn/guide (ja)",
	]);
	assert.deepEqual(pairingProblems(files.slice(1), ledger), ["ledger learn/guide (en): no file"]);
	assert.deepEqual(pairingProblems([...files, { path: "learn/guide/english.md" }], ledger), [
		"learn/guide/english.md: not <learn|glossary>/<slug>/<locale file>.md",
	]);
});

test("a provisional ledger record fails without the preflight switch and passes with it", () => {
	const raw = {
		"learn/guide": {
			en: { publishedAt: "2026-11-20T06:00:00Z", revision: 1, revisionAt: "2026-11-20T06:00:00Z", valuesHash: "ab", modifiedAt: null, provisional: true },
		},
	};
	assert.equal(preflightEnabled({}), false);
	assert.equal(preflightEnabled({ WEBSITE_PREFLIGHT: "true" }), false);
	assert.throws(() => parseLedger(raw, { preflight: preflightEnabled({}) }), /provisional/);
	const ledger = parseLedger(raw, { preflight: preflightEnabled({ WEBSITE_PREFLIGHT: "1" }) });
	assert.deepEqual(pairingProblems([{ path: "learn/guide/en.md" }], ledger), []);
});
