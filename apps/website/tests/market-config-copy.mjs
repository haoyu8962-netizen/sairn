// Copies of the website for the configuration-change tests (tests/market-config-changes.test.mjs and
// tests/market-config-states.test.mjs, work package D): everything but node_modules, dist and .astro is copied; the
// packages of node_modules, brand/, legal/ and the root tsconfig.base.json are linked, not copied, and only read. apps/terminal is linked entry by
// entry, except its HIP-3 documentation table (src/config/hip3-deployers.ts), which is copied, so a test can give a
// synthetic deployer a documentation link (structure.ts fails a listed dex without one) without touching the real
// terminal.
//
// Synthetic premises (review of 2026-11-29, round 3): a change test no longer picks a batch that is still closed, a
// contract without a first release or a category that still has markets from the committed configuration, because a
// legal commit (BTC released, batch 1 opened for Arabic, every batch open everywhere, the rates contracts delisted)
// takes that pick away. Each test makes its own premise in the copy: a synthetic deployer (dex `zzsyn`, never a real
// one) with markets of its own in a batch of its own, numbered after every committed and fixture batch. Its markets
// differ from each other and from every real one (a fee scale no real market has), so each is eligible for a page.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { childEnvironment } from "./child-environment.mjs";

export const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** The market test files that assert states. */
export const STATE_TESTS = [
	"tests/market-catalog.test.mjs",
	"tests/market-provider.test.mjs",
	"tests/market-lastmod.test.mjs",
	"tests/market-fee-example.test.mjs",
	"tests/market-template-source.test.mjs",
];
export const BUILD_TEST = "tests/market-pages-build.test.mjs";
export const DIST_TEST = "tests/built/markets.test.mjs";
export const CHANGES_TEST = "tests/market-config-changes.test.mjs";
// .release/ is Git-ignored build output (plans, manifests, and the throwaway builds other test files run at the same
// time, such as tests/i18n-site-build.test.mjs): copying it raced those builds, whose files vanish mid-copy (ENOENT).
const NOT_COPIED = new Set(["node_modules", "dist", ".astro", ".release"]);
const CACHES = new Set([".astro", ".vite", ".cache"]);
// The spec reporter is named: runTests reads its summary lines (ℹ fail 0), and Node 22 reports TAP when not on a TTY.
const NODE_TEST = ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--test", "--test-reporter=spec"];
const DOCS_TABLE = "src/config/hip3-deployers.ts";

export const SYNTHETIC = {
	dex: "zzsyn",
	fullName: "Zzsyn Markets",
	docsUrl: "https://docs.zzsyn.invalid/",
	sourceUrl: "https://docs.zzsyn.invalid/specification",
};

/** Links every entry of `from` into `to`, except `except`, which the caller fills. */
function linkEntries(from, to, except) {
	mkdirSync(to, { recursive: true });
	for (const entry of readdirSync(from)) if (entry !== except) symlinkSync(join(from, entry), join(to, entry));
}

export function copyOfWebsite() {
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
	// Browser checks run in the copy as they do in the monorepo, using the root's installed Playwright.
	const playwrightScope = join(root, "node_modules/@playwright");
	mkdirSync(playwrightScope, { recursive: true });
	symlinkSync(resolve(WEBSITE_ROOT, "../../node_modules/@playwright/test"), join(playwrightScope, "test"), "dir");
	const terminal = resolve(WEBSITE_ROOT, "../terminal");
	const copy = join(root, "apps/terminal");
	linkEntries(terminal, copy, "src");
	linkEntries(join(terminal, "src"), join(copy, "src"), "config");
	linkEntries(join(terminal, "src/config"), join(copy, "src/config"), "hip3-deployers.ts");
	writeFileSync(join(copy, DOCS_TABLE), readFileSync(join(terminal, DOCS_TABLE)));
	// The terminal's tsconfig.json, read through the copy's links, extends ../../tsconfig.base.json of the copy's root.
	symlinkSync(resolve(WEBSITE_ROOT, "../../tsconfig.base.json"), join(root, "tsconfig.base.json"));
	symlinkSync(resolve(WEBSITE_ROOT, "../../brand"), join(root, "brand"), "dir");
	// The legal pages' collection (src/content.config.ts) reads ../../legal.
	symlinkSync(resolve(WEBSITE_ROOT, "../../legal"), join(root, "legal"), "dir");
	return { root, website };
}

export function edit(website, file, change) {
	const path = join(website, file);
	const before = readFileSync(path, "utf8");
	const after = change(before);
	assert.notEqual(after, before, `${file} did not change`);
	writeFileSync(path, after);
}

let loads = 0;
/** A module of the copy as it is now (each load gets its own URL, so a second change sees the first). */
export async function load(website, file) {
	loads += 1;
	return import(`${pathToFileURL(join(website, file)).href}?load=${loads}`);
}

export function readJson(website, file) {
	return JSON.parse(readFileSync(join(website, file), "utf8"));
}

export function writeJson(website, file, value) {
	edit(website, file, () => `${JSON.stringify(value, null, "\t")}\n`);
}

/**
 * Replaces the export `name` of a module by an expression over its committed value: the committed declaration is
 * renamed (a new name each time, so changes stack) and the new export is appended.
 */
export function extendExport(website, file, name, type, expression) {
	edit(website, file, (text) => {
		const declaration = `export const ${name}:`;
		assert.equal(text.split(declaration).length, 2, `${file} declares ${name} once`);
		const previous = `${name}_BEFORE_${(text.match(new RegExp(`const ${name}_BEFORE_\\d+:`, "g")) ?? []).length}`;
		return `${text.replace(declaration, `const ${previous}:`)}\nexport const ${name}: ${type} = ${expression(previous)};\n`;
	});
}

const SNAPSHOT = "src/data/market-structure.json";
const LEDGER = "src/data/publish-ledger.json";

function today() {
	return new Date().toISOString().slice(0, 10);
}

/** Adds the synthetic deployer to the copy's static deployer table (src/config/deployers.ts DEPLOYER_NAMES), once. */
function addSyntheticDeployerName(website) {
	const text = readFileSync(join(website, "src/config/deployers.ts"), "utf8");
	if (text.includes(`${SYNTHETIC.dex}: ${JSON.stringify(SYNTHETIC.fullName)}`)) return;
	extendExport(website, "src/config/deployers.ts", "DEPLOYER_NAMES", "Readonly<Record<string, string>>", (previous) => `{ ...${previous}, ${SYNTHETIC.dex}: ${JSON.stringify(SYNTHETIC.fullName)} }`);
}

/** Gives the copy's terminal a documentation link for the synthetic deployer (once per copy). */
function addSyntheticDocs(website) {
	const file = join(website, "../terminal", DOCS_TABLE);
	const text = readFileSync(file, "utf8");
	if (text.includes("committedHip3DeployerDocumentationUrl")) return;
	const declaration = "export function getHip3DeployerDocumentationUrl(";
	assert.equal(text.split(declaration).length, 2, `${DOCS_TABLE} declares getHip3DeployerDocumentationUrl once`);
	writeFileSync(
		file,
		`${text.replace(declaration, "function committedHip3DeployerDocumentationUrl(")}
export function getHip3DeployerDocumentationUrl(dex: string): string | undefined {
	return dex.trim().toLowerCase() === ${JSON.stringify(SYNTHETIC.dex)} ? ${JSON.stringify(SYNTHETIC.docsUrl)} : committedHip3DeployerDocumentationUrl(dex);
}
`,
	);
}

/**
 * Adds a batch of its own with synthetic markets of the synthetic deployer, open for `locales` from 2026-11-01:
 * snapshot rows, registry entries and, for a `preipo` market, PRE_IPO_TERMS (settlement `settlement`). Returns the
 * batch number and the coins, in the order of `categories`.
 */
export async function addSyntheticBatch(website, { categories = ["commodities"], locales = [], settlement = "2029-05-01" } = {}) {
	addSyntheticDocs(website);
	const { MARKET_BATCHES } = await load(website, "src/config/market-batches.ts");
	const { FIXTURE_BATCHES } = await load(website, "src/lib/markets/fixtures.ts");
	const batch = Math.max(...[...MARKET_BATCHES, ...FIXTURE_BATCHES].map((entry) => entry.batch)) + 1;
	const snapshot = readJson(website, SNAPSHOT);
	let dex = snapshot.dexes.find((entry) => entry.dex === SYNTHETIC.dex);
	if (!dex) {
		dex = { dex: SYNTHETIC.dex, fullName: SYNTHETIC.fullName, markets: [] };
		snapshot.dexes.push(dex);
	}
	const known = readFileSync(join(website, "src/config/market-registry.ts"), "utf8").match(/"zzsyn:SYN\d+"/g)?.length ?? 0;
	const coins = categories.map((category, index) => {
		const number = known + index + 1;
		const coin = `${SYNTHETIC.dex}:SYN${number}`;
		dex.markets.push({
			coin,
			category,
			displayName: `SYN${number}`,
			szDecimals: 2,
			onlyIsolated: true,
			growthMode: false,
			// 0.601, 0.602, ...: no real market has these scales, so every synthetic market has a signature of its own.
			deployerFeeScale: `0.6${String(number).padStart(2, "0")}`,
			dayNtlVlm: String(1000 * number),
		});
		return coin;
	});
	writeJson(website, SNAPSHOT, snapshot);
	const opening = locales.length > 0 ? [{ locales, on: "2026-11-01", basis: "a synthetic opening made by a test in a copy of the tree" }] : [];
	extendExport(website, "src/config/market-batches.ts", "MARKET_BATCHES", "readonly MarketBatch[]", (previous) =>
		`[...${previous}, ${JSON.stringify({ batch, scope: "synthetic markets of a test", openings: opening })}]`,
	);
	const entries = coins.map((coin) => ({
		coin,
		name: `Zzsyn ${coin.slice(SYNTHETIC.dex.length + 1)}`,
		referent: `${coin}, a synthetic referent made by a test`,
		sourceUrl: SYNTHETIC.sourceUrl,
		readOn: today(),
		batch,
	}));
	extendExport(website, "src/config/market-registry.ts", "MARKET_REGISTRY", "readonly MarketRegistryEntry[]", (previous) =>
		`[...${previous}, ...${JSON.stringify(entries)}]`,
	);
	const preIpo = coins.filter((_, index) => categories[index] === "preipo");
	if (preIpo.length > 0) {
		const source = `{ url: ${JSON.stringify(SYNTHETIC.sourceUrl)}, readOn: ${JSON.stringify(today())} }`;
		const terms = preIpo.map(
			(coin) =>
				`{ coin: ${JSON.stringify(coin)}, valuationPerPriceUsd: "1000000000", unitSource: ${source}, scheduledSettlement: ${JSON.stringify(settlement)}, settlementSource: ${source}, earlySettlementOnNotice: false, earlySettlementSource: ${source} }`,
		);
		extendExport(website, "src/config/deployers.ts", "PRE_IPO_TERMS", "readonly PreIpoTerms[]", (previous) => `[...${previous}, ${terms.join(", ")}]`);
	}
	return { batch, coins };
}

/** Adds an opening of `batch` for `locales` from 2026-11-01. */
export async function openBatch(website, batch, locales, on = "2026-11-01") {
	const { MARKET_BATCHES } = await load(website, "src/config/market-batches.ts");
	assert.ok(MARKET_BATCHES.some((entry) => entry.batch === batch), `batch ${batch} is configured`);
	const opening = { locales, on, basis: `a reviewed opening of batch ${batch}, made in a copy of the tree by a test` };
	extendExport(website, "src/config/market-batches.ts", "MARKET_BATCHES", "readonly MarketBatch[]", (previous) =>
		`${previous}.map((batch) => (batch.batch === ${batch} ? { ...batch, openings: [...batch.openings, ${JSON.stringify(opening)}] } : batch))`,
	);
}

/** Opens every configured batch for every locale it is not open for yet (a no-op where all are open). */
export async function openEverywhere(website, batches = null) {
	const { MARKET_BATCHES } = await load(website, "src/config/market-batches.ts");
	const { LOCALE_CODES } = await load(website, "src/i18n/locales.ts");
	for (const batch of MARKET_BATCHES.filter((entry) => !batches || batches.includes(entry.batch))) {
		const closed = LOCALE_CODES.filter((locale) => !batch.openings.some((opening) => opening.locales.includes(locale)));
		if (closed.length > 0) await openBatch(website, batch.batch, closed);
	}
}

/** Adds a migration; `fromCategory` undefined leaves the field out (the shape written before it existed). */
export function addMigration(website, from, to, fromCategory = undefined) {
	const migration = { from, to, on: "2026-11-20", sourceUrl: SYNTHETIC.sourceUrl, readOn: "2026-11-20", ...(fromCategory === undefined ? {} : { fromCategory }) };
	// A migration's old contract names its deployer from the static deployer table only (shared contract §2,
	// 2026-11-30): the reviewed commit that adds the migration adds the synthetic deployer there, as the snapshot names it.
	if (from.startsWith(`${SYNTHETIC.dex}:`)) addSyntheticDeployerName(website);
	extendExport(website, "src/config/market-migrations.ts", "MARKET_MIGRATIONS", "readonly MarketMigration[]", (previous) =>
		`[...${previous}, ${JSON.stringify(migration)}]`,
	);
	return migration;
}

/** Writes a first release of each coin in `locales`, keeping every record already there (a no-op where all exist). */
export async function release(website, coins, locales = ["en"]) {
	const { marketSlug } = await load(website, "src/lib/publication/paths.ts");
	const ledger = readJson(website, LEDGER);
	let changed = false;
	for (const coin of coins) {
		const key = `markets/${marketSlug(coin)}`;
		const records = { ...(ledger[key] ?? {}) };
		for (const locale of locales) {
			if (records[locale]) continue;
			records[locale] = { publishedAt: "2026-11-28T06:00:00Z", factsHash: "ab12", modifiedAt: null };
			changed = true;
		}
		ledger[key] = records;
	}
	if (changed) writeJson(website, LEDGER, ledger);
}

/** Leaves markets out of the snapshot, and with them every HIP-3 dex left with none (as a refresh does). */
function writeWithout(website, keep) {
	const snapshot = readJson(website, SNAPSHOT);
	const before = JSON.stringify(snapshot);
	for (const dex of snapshot.dexes) dex.markets = dex.markets.filter(keep);
	snapshot.dexes = snapshot.dexes.filter((dex) => dex.dex === "" || dex.markets.length > 0);
	if (JSON.stringify(snapshot) !== before) writeJson(website, SNAPSHOT, snapshot);
	return snapshot;
}

/** Delists coins the test made itself: each must be listed before. */
export function delist(website, coins) {
	const listed = new Set(readJson(website, SNAPSHOT).dexes.flatMap((dex) => dex.markets.map((market) => market.coin)));
	for (const coin of coins) assert.ok(listed.has(coin), `${coin} is listed before it is delisted`);
	writeWithout(website, (market) => !coins.includes(market.coin));
}

/** Makes sure real coins are not in the snapshot, whether or not a commit has delisted them already. */
export function ensureDelisted(website, coins) {
	const snapshot = writeWithout(website, (market) => !coins.includes(market.coin));
	const left = snapshot.dexes.flatMap((dex) => dex.markets).filter((market) => coins.includes(market.coin));
	assert.deepEqual(left, []);
}

/** Leaves every market of a category out of the snapshot, on every dex. */
export function delistCategory(website, category) {
	const snapshot = writeWithout(website, (market) => market.category !== category);
	assert.ok(!snapshot.dexes.some((dex) => dex.markets.some((market) => market.category === category)));
}

/** Moves every configured Pre-IPO settlement date one month later (io:OAI 2028-09-02 → 2028-10-02). */
export function moveSettlementDates(website) {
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
 * isolated-only (fixtures.ts). Featured markets are always listed (structure.ts fails the build otherwise).
 */
export async function refreshFeatured(website) {
	const { FEATURED_MARKETS } = await load(website, "src/config/featured-markets.ts");
	const featured = FEATURED_MARKETS.map((market) => market.coin);
	const snapshot = readJson(website, SNAPSHOT);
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
	writeJson(website, SNAPSHOT, snapshot);
}

export function run(args, cwd, root) {
	const env = childEnvironment(["NODE_TEST_CONTEXT", "WEBSITE_FIXTURES", "WEBSITE_PUBLICATION_MODE", "WEBSITE_RELEASE_DIR"]);
	env.ASTRO_TELEMETRY_DISABLED = "1";
	// Release manifests of a build in the copy (work package B's release-files integration) stay in the copy.
	env.WEBSITE_RELEASE_DIR = join(root, "release");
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

/** Runs test files in the copy; they must all pass, none skipped. */
export async function runTests(root, website, files) {
	const result = await run([...NODE_TEST, ...files], website, root);
	assert.equal(result.status, 0, `${files.join(", ")}\n${failures(result.output)}\n${result.output.slice(-3000)}`);
	assert.match(result.output, /ℹ fail 0/);
	assert.match(result.output, /ℹ skipped 0/);
	return result.output;
}

/** The ordinary build of the copy (`astro build` → dist/). */
export async function buildCopy(root, website) {
	const build = await run(["--input-type=module", "-e", 'const { build } = await import("astro"); await build({ logLevel: "error" }); process.exit(0);'], website, root);
	assert.equal(build.status, 0, build.output.slice(-3000));
}
