// Legal configuration changes leave the market tests green (work package D, review of 2026-11-29): opening batch 2,
// adding the first migration, a non-featured market leaving the snapshot (also xyz:TSM and xyz:BABA, which the
// state tests name and read from PINNED_LISTINGS of market-test-input.mjs), and a normal first release written to the
// committed ledger. Each change is made in a copy of the website's src/ and tests/ (node_modules, apps/terminal and
// brand/ are linked, not copied, and only read), and the market test files that assert states run there. Before
// these tests used pinned inputs (market-test-input.mjs), the first three changes failed them: the batch test
// required batch 2's openings and the migrations to be empty, and the registry test required every registered
// contract to stay in the snapshot.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STATE_TESTS = [
	"tests/market-catalog.test.mjs",
	"tests/market-provider.test.mjs",
	"tests/market-lastmod.test.mjs",
	"tests/market-fee-example.test.mjs",
	"tests/market-template-source.test.mjs",
];

function copyOfWebsite() {
	const root = mkdtempSync(join(tmpdir(), "market-config-"));
	const website = join(root, "apps/website");
	mkdirSync(website, { recursive: true });
	for (const directory of ["src", "tests"]) cpSync(join(WEBSITE_ROOT, directory), join(website, directory), { recursive: true });
	symlinkSync(join(WEBSITE_ROOT, "node_modules"), join(website, "node_modules"), "dir");
	symlinkSync(resolve(WEBSITE_ROOT, "../terminal"), join(root, "apps/terminal"), "dir");
	symlinkSync(resolve(WEBSITE_ROOT, "../../brand"), join(root, "brand"), "dir");
	return { root, website };
}

function edit(website, file, change) {
	const path = join(website, file);
	const before = readFileSync(path, "utf8");
	const after = change(before);
	assert.notEqual(after, before, `${file} did not change`);
	writeFileSync(path, after);
}

function runStateTests(website) {
	const env = { ...process.env };
	delete env.NODE_TEST_CONTEXT;
	return spawnSync(
		process.execPath,
		["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--test", ...STATE_TESTS],
		{ cwd: website, encoding: "utf8", env },
	);
}

const CHANGES = {
	"batch 2 opens for English": (website) =>
		edit(website, "src/config/market-batches.ts", (text) =>
			text.replace(
				/(batch: 2,[\s\S]*?openings: )\[\]/,
				'$1[{ locales: ["en"], on: "2026-11-01", basis: "a reviewed opening of batch 2, made in a copy of the tree by a test" }]',
			),
		),
	"the first migration is added": (website) =>
		edit(website, "src/config/market-migrations.ts", (text) =>
			text.replace(
				"export const MARKET_MIGRATIONS: readonly MarketMigration[] = [];",
				'export const MARKET_MIGRATIONS: readonly MarketMigration[] = [{ from: "xyz:CL", to: "xyz:BRENTOIL", on: "2026-11-20", sourceUrl: "https://docs.trade.xyz/x", readOn: "2026-11-20" }];',
			),
		),
	"a registered, non-featured market leaves the snapshot": (website) =>
		edit(website, "src/data/market-structure.json", (text) => {
			const snapshot = JSON.parse(text);
			for (const dex of snapshot.dexes) dex.markets = dex.markets.filter((market) => market.coin !== "xyz:GME");
			return `${JSON.stringify(snapshot, null, "\t")}\n`;
		}),
	"the non-featured contracts the state tests name leave the snapshot": (website) =>
		edit(website, "src/data/market-structure.json", (text) => {
			const snapshot = JSON.parse(text);
			for (const dex of snapshot.dexes) dex.markets = dex.markets.filter((market) => market.coin !== "xyz:TSM" && market.coin !== "xyz:BABA");
			return `${JSON.stringify(snapshot, null, "\t")}\n`;
		}),
	"a normal first release is written to the ledger": (website) =>
		edit(website, "src/data/publish-ledger.json", () =>
			`${JSON.stringify({ "markets/btc": { en: { publishedAt: "2026-11-28T06:00:00Z", factsHash: "ab12", modifiedAt: null } } }, null, "\t")}\n`,
		),
};

for (const [name, change] of Object.entries(CHANGES)) {
	test(`the market state tests pass after a legal change: ${name}`, () => {
		const { root, website } = copyOfWebsite();
		try {
			change(website);
			const result = runStateTests(website);
			assert.equal(result.status, 0, `${result.stdout.split("\n").filter((line) => /^(?:not ok|✖|  )/.test(line)).slice(0, 40).join("\n")}\n${result.stderr}`);
			assert.match(result.stdout, /ℹ fail 0/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
}
