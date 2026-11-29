// Legal configuration and data changes leave the market tests green (work package D, reviews of 2026-11-29). Each
// change is made in a copy of the website (everything but node_modules, dist and .astro; the packages of node_modules,
// apps/terminal, brand/ and legal/ are linked, not copied, and only read), and there the market test files that assert states and the
// fixture build test (tests/market-pages-build.test.mjs) run; the Arabic release also builds the copy and runs the
// built-site test of the market pages (tests/built/markets.test.mjs).
//
// Every change is made on top of whatever the committed configuration holds by then: another batch opening, another
// migration, another ledger record. The first version of this file could only replace an empty openings list and an
// empty migrations list, so it failed ("did not change") once a reviewed commit had opened batch 2 or added a
// migration; the sequences that apply a change twice are that commit followed by the test's own change. Before the
// tests read their expectations from the configuration and the snapshot, these changes also failed them: three
// non-featured rates markets delisted (the directory test required a rates card), a Pre-IPO settlement date moved in
// deployers.ts (two tests required 2 Sep 2028), Arabic opened with a released page (the rule checks had sentences for
// en and ja only and threw), and a snapshot refresh that changes the featured markets' fee settings (the state tests
// read their rows unpinned).

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STATE_TESTS = [
	"tests/market-catalog.test.mjs",
	"tests/market-provider.test.mjs",
	"tests/market-lastmod.test.mjs",
	"tests/market-fee-example.test.mjs",
	"tests/market-template-source.test.mjs",
];
const BUILD_TEST = "tests/market-pages-build.test.mjs";
const DIST_TEST = "tests/built/markets.test.mjs";
const NOT_COPIED = new Set(["node_modules", "dist", ".astro"]);
const CACHES = new Set([".astro", ".vite", ".cache"]);
const NODE_TEST = ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--test"];

function copyOfWebsite() {
	const root = mkdtempSync(join(tmpdir(), "market-config-"));
	const website = join(root, "apps/website");
	mkdirSync(website, { recursive: true });
	for (const entry of readdirSync(WEBSITE_ROOT)) {
		if (!NOT_COPIED.has(entry)) cpSync(join(WEBSITE_ROOT, entry), join(website, entry), { recursive: true });
	}
	// node_modules is a directory of the copy whose packages are links, so the caches Astro and Vite write into
	// node_modules/.astro and .vite stay in the copy and copies built at the same time do not share them.
	mkdirSync(join(website, "node_modules"));
	for (const entry of readdirSync(join(WEBSITE_ROOT, "node_modules"))) {
		if (!CACHES.has(entry)) symlinkSync(join(WEBSITE_ROOT, "node_modules", entry), join(website, "node_modules", entry));
	}
	symlinkSync(resolve(WEBSITE_ROOT, "../terminal"), join(root, "apps/terminal"), "dir");
	symlinkSync(resolve(WEBSITE_ROOT, "../../brand"), join(root, "brand"), "dir");
	// The legal pages' collection (src/content.config.ts) reads ../../legal.
	symlinkSync(resolve(WEBSITE_ROOT, "../../legal"), join(root, "legal"), "dir");
	return { root, website };
}

function edit(website, file, change) {
	const path = join(website, file);
	const before = readFileSync(path, "utf8");
	const after = change(before);
	assert.notEqual(after, before, `${file} did not change`);
	writeFileSync(path, after);
}

let loads = 0;
/** A module of the copy as it is now (each load gets its own URL, so a second change sees the first). */
async function load(website, file) {
	loads += 1;
	return import(`${pathToFileURL(join(website, file)).href}?load=${loads}`);
}

function readJson(website, file) {
	return JSON.parse(readFileSync(join(website, file), "utf8"));
}

function writeJson(website, file, value) {
	edit(website, file, () => `${JSON.stringify(value, null, "\t")}\n`);
}

/**
 * Replaces the export `name` of a configuration module by an expression over its committed value: the committed
 * declaration is renamed (a new name each time, so changes stack) and the new export is appended.
 */
function extendExport(website, file, name, type, expression) {
	edit(website, file, (text) => {
		const declaration = `export const ${name}:`;
		assert.equal(text.split(declaration).length, 2, `${file} declares ${name} once`);
		const previous = `${name}_BEFORE_${(text.match(new RegExp(`const ${name}_BEFORE_\\d+:`, "g")) ?? []).length}`;
		return `${text.replace(declaration, `const ${previous}:`)}\nexport const ${name}: ${type} = ${expression(previous)};\n`;
	});
}

/** Opens a batch for one more locale: English for the first batch that is closed to it, else the next locale. */
async function openNextBatch(website, locale = null) {
	const { MARKET_BATCHES } = await load(website, "src/config/market-batches.ts");
	const { LOCALE_CODES } = await load(website, "src/i18n/locales.ts");
	const opened = (batch, code) => batch.openings.some((opening) => opening.locales.includes(code));
	let pick = null;
	for (const code of locale ? [locale] : LOCALE_CODES) {
		const batch = MARKET_BATCHES.find((entry) => !opened(entry, code));
		if (batch) {
			pick = { batch: batch.batch, locale: code };
			break;
		}
	}
	assert.ok(pick, "every batch is open for every locale");
	const opening = { locales: [pick.locale], on: "2026-11-01", basis: `a reviewed opening of batch ${pick.batch}, made in a copy of the tree by a test` };
	extendExport(website, "src/config/market-batches.ts", "MARKET_BATCHES", "readonly MarketBatch[]", (previous) =>
		`${previous}.map((batch) => (batch.batch === ${pick.batch} ? { ...batch, openings: [...batch.openings, ${JSON.stringify(opening)}] } : batch))`,
	);
	return pick;
}

/** Adds a migration between two registered contracts of one dex and one category that no migration uses yet. */
async function addMigration(website) {
	const { MARKET_MIGRATIONS } = await load(website, "src/config/market-migrations.ts");
	const { MARKET_REGISTRY } = await load(website, "src/config/market-registry.ts");
	const snapshot = readJson(website, "src/data/market-structure.json");
	const listingOf = (coin) => snapshot.dexes.flatMap((dex) => dex.markets).find((market) => market.coin === coin);
	const dexOf = (coin) => (coin.includes(":") ? coin.slice(0, coin.indexOf(":")) : "");
	const froms = new Set(MARKET_MIGRATIONS.map((migration) => migration.from));
	const used = new Set([...froms, ...MARKET_MIGRATIONS.map((migration) => migration.to)]);
	const coins = MARKET_REGISTRY.map((entry) => entry.coin).filter((coin) => listingOf(coin));
	// xyz:CL → xyz:BRENTOIL first, the conversion the reviews used; then any pair of the same dex and category.
	const pairs = [["xyz:CL", "xyz:BRENTOIL"], ...coins.flatMap((from, index) => coins.slice(index + 1).map((to) => [from, to]))];
	const pair = pairs.find(
		([from, to]) =>
			coins.includes(from) &&
			coins.includes(to) &&
			!used.has(from) &&
			!froms.has(to) &&
			dexOf(from) === dexOf(to) &&
			listingOf(from).category === listingOf(to).category,
	);
	assert.ok(pair, "no pair of registered contracts is left to migrate");
	const migration = {
		from: pair[0],
		to: pair[1],
		on: "2026-11-20",
		sourceUrl: "https://docs.trade.xyz/x",
		readOn: "2026-11-20",
		fromCategory: listingOf(pair[0]).category,
	};
	extendExport(website, "src/config/market-migrations.ts", "MARKET_MIGRATIONS", "readonly MarketMigration[]", (previous) =>
		`[...${previous}, ${JSON.stringify(migration)}]`,
	);
	return migration;
}

/** Writes a first release for a registered contract of batch 1 that has none in `locale` yet. */
async function releaseFirst(website, locales = ["en"], coin = null) {
	const { MARKET_REGISTRY } = await load(website, "src/config/market-registry.ts");
	const { marketSlug } = await load(website, "src/lib/publication/paths.ts");
	const ledger = readJson(website, "src/data/publish-ledger.json");
	const candidates = coin ? [coin] : MARKET_REGISTRY.filter((entry) => entry.batch === 1).map((entry) => entry.coin);
	const key = candidates.map((candidate) => `markets/${marketSlug(candidate)}`).find((candidate) => !locales.some((locale) => ledger[candidate]?.[locale]));
	assert.ok(key, "every batch 1 contract already has a record");
	const records = { ...(ledger[key] ?? {}) };
	for (const locale of locales) records[locale] ??= { publishedAt: "2026-11-28T06:00:00Z", factsHash: "ab12", modifiedAt: null };
	writeJson(website, "src/data/publish-ledger.json", { ...ledger, [key]: records });
	return key;
}

/** Leaves out of the snapshot every market of one category that holds no featured or configured Pre-IPO market. */
async function delistCategory(website) {
	const { FEATURED_MARKETS } = await load(website, "src/config/featured-markets.ts");
	const { PRE_IPO_DOCS, PRE_IPO_TERMS } = await load(website, "src/config/deployers.ts");
	const kept = new Set([...FEATURED_MARKETS, ...PRE_IPO_TERMS, ...PRE_IPO_DOCS].map((entry) => entry.coin));
	const snapshot = readJson(website, "src/data/market-structure.json");
	const markets = snapshot.dexes.flatMap((dex) => dex.markets.filter(() => dex.dex !== ""));
	const categories = [...new Set(markets.map((market) => market.category).filter(Boolean))];
	// Rates first, the category the review delisted (para:10Y, para:30Y, para:2Y).
	const category = ["rates", ...categories].find(
		(candidate) => markets.some((market) => market.category === candidate) && !markets.some((market) => market.category === candidate && kept.has(market.coin)),
	);
	assert.ok(category, "every category holds a featured or Pre-IPO market");
	for (const dex of snapshot.dexes) dex.markets = dex.markets.filter((market) => market.category !== category);
	writeJson(website, "src/data/market-structure.json", snapshot);
	return category;
}

function delistCoins(website, coins) {
	const snapshot = readJson(website, "src/data/market-structure.json");
	for (const dex of snapshot.dexes) dex.markets = dex.markets.filter((market) => !coins.includes(market.coin));
	writeJson(website, "src/data/market-structure.json", snapshot);
}

/** Moves every configured Pre-IPO settlement date one month later (io:OAI 2028-09-02 → 2028-10-02). */
function moveSettlementDates(website) {
	edit(website, "src/config/deployers.ts", (text) =>
		text.replace(/scheduledSettlement: "(\d{4})-(\d{2})-(\d{2})"/g, (_, year, month, day) => {
			const next = new Date(Date.UTC(Number(year), Number(month), Number(day)));
			return `scheduledSettlement: "${next.toISOString().slice(0, 10)}"`;
		}),
	);
}

/**
 * A snapshot refresh that changes the featured markets: fee settings and margin mode of the HIP-3 ones, size decimals
 * and volume of all. The main-dex ones keep cross margin: the fixture main-dex perp is told apart from them by being
 * isolated-only (fixtures.ts).
 */
async function refreshFeatured(website) {
	const { FEATURED_MARKETS } = await load(website, "src/config/featured-markets.ts");
	const featured = FEATURED_MARKETS.map((market) => market.coin);
	const snapshot = readJson(website, "src/data/market-structure.json");
	for (const dex of snapshot.dexes) {
		dex.markets = dex.markets.map((market) => {
			const index = featured.indexOf(market.coin);
			if (index < 0) return market;
			const changed = { ...market, szDecimals: market.szDecimals + 1, dayNtlVlm: "1" };
			if (dex.dex === "") return changed;
			return {
				...changed,
				growthMode: !market.growthMode,
				onlyIsolated: index % 2 === 0 ? !market.onlyIsolated : market.onlyIsolated,
				deployerFeeScale: index % 2 === 0 ? "0.5" : "2.0",
			};
		});
	}
	writeJson(website, "src/data/market-structure.json", snapshot);
}

function run(args, cwd) {
	const env = { ...process.env };
	for (const name of ["NODE_TEST_CONTEXT", "WEBSITE_FIXTURES", "WEBSITE_PREFLIGHT", "WEBSITE_PUBLICATION_MODE"]) delete env[name];
	env.ASTRO_TELEMETRY_DISABLED = "1";
	return new Promise((done) => {
		const child = spawn(process.execPath, args, { cwd, env });
		let output = "";
		child.stdout.on("data", (chunk) => (output += chunk));
		child.stderr.on("data", (chunk) => (output += chunk));
		child.on("close", (status) => done({ status, output }));
	});
}

function failures(output) {
	return output
		.split("\n")
		.filter((line) => /^(?:not ok|✖|\s+(?:error|Error|AssertionError|\+|-|actual|expected))/.test(line))
		.slice(0, 40)
		.join("\n");
}

async function runTests(website, files) {
	const result = await run([...NODE_TEST, ...files], website);
	assert.equal(result.status, 0, `${files.join(", ")}\n${failures(result.output)}\n${result.output.slice(-3000)}`);
	assert.match(result.output, /ℹ fail 0/);
	assert.match(result.output, /ℹ skipped 0/);
}

const CHANGES = {
	"batch 2 opens for English": (website) => openNextBatch(website),
	"a batch opens on top of an opening already committed (batch 2 for English, then the next)": async (website) => {
		await openNextBatch(website);
		await openNextBatch(website);
	},
	"a migration is added": (website) => addMigration(website),
	"a migration is added on top of one already committed (xyz:CL → xyz:BRENTOIL, then the next)": async (website) => {
		await addMigration(website);
		await addMigration(website);
	},
	"a registered, non-featured market leaves the snapshot": (website) => delistCoins(website, ["xyz:GME"]),
	"the non-featured contracts the state tests name leave the snapshot": (website) => delistCoins(website, ["xyz:TSM", "xyz:BABA"]),
	"every market of a category without featured markets leaves the snapshot (rates)": (website) => delistCategory(website),
	"a Pre-IPO settlement date moves in deployers.ts (io:OAI to 2028-10-02)": (website) => moveSettlementDates(website),
	"a snapshot refresh changes the featured markets' fee settings, margin modes and size decimals": (website) => refreshFeatured(website),
	"a normal first release is written to the ledger": (website) => releaseFirst(website),
	"a second first release is written next to one already committed": async (website) => {
		await releaseFirst(website);
		await releaseFirst(website);
	},
};

describe("the market tests pass after a legal change", { concurrency: 4 }, () => {
	for (const [name, change] of Object.entries(CHANGES)) {
		it(name, async () => {
			const { root, website } = copyOfWebsite();
			try {
				await change(website);
				await runTests(website, [...STATE_TESTS, BUILD_TEST]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});
	}

	it("batch 1 opens for Arabic and BTC is released in en and ar: the fixture build and the ordinary build", async () => {
		const { root, website } = copyOfWebsite();
		try {
			assert.deepEqual(await openNextBatch(website, "ar"), { batch: 1, locale: "ar" });
			await releaseFirst(website, ["en", "ar"], "BTC");
			await runTests(website, [...STATE_TESTS, BUILD_TEST]);
			const build = await run(["--input-type=module", "-e", 'const { build } = await import("astro"); await build({ logLevel: "error" }); process.exit(0);'], website);
			assert.equal(build.status, 0, build.output.slice(-3000));
			assert.ok(readdirSync(join(website, "dist/ar/markets")).includes("btc"), "the ordinary build has /ar/markets/btc/");
			await runTests(website, [DIST_TEST]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
