import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { getHip3DeployerDocumentationUrl } from "../../terminal/src/config/hip3-deployers.ts";
import { APP_URL } from "../src/config/brand.ts";
import { PRE_IPO_DOCS, PRE_IPO_TERMS } from "../src/config/deployers.ts";
import { FEATURED_MARKET_QUOTAS, FEATURED_MARKETS } from "../src/config/featured-markets.ts";
import {
	checkTerminalRelease,
	documentedDexes,
	jurisdictionProblems,
	restrictedCountries,
	restrictedRegions,
} from "../scripts/check-terminal-release.mjs";
import { readListedMarkets } from "../scripts/markets-snapshot.mjs";
import {
	ADDRESS_PATTERN,
	CATEGORY_CARD_ORDER,
	categoryCardOf,
	findDeployerDocsProblems,
	findFeaturedProblems,
	findFreshnessProblems,
	findPreIpoDocsProblems,
	findPreIpoReviewProblems,
	findPreIpoTermsProblems,
	findPublishedPreIpoProblems,
	findSnapshotAgeProblems,
	findSnapshotProblems,
	findStructureProblems,
	normalizePerpCategory,
	SNAPSHOT_MAX_AGE_MS,
} from "../src/lib/markets/rules.ts";
import {
	assertMarketStructureCurrent,
	getCategoryCards,
	getCategoryExamples,
	getDeployerFullNames,
	getDeployers,
	getFeaturedMarkets,
	getHeroMarkets,
	getListedCount,
	getListedTotals,
	getLiveMarketInputs,
	getPreIpoQuoteBasis,
	getPreIpoRows,
	getPreIpoTerms,
	getStatsDexes,
	liveKindOf,
	MARKET_STRUCTURE,
	MARKET_TAB_ROWS,
} from "../src/lib/markets/structure.ts";
import { terminalTradeUrl } from "../src/lib/terminal-links.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SNAPSHOT_TEXT = readFileSync(resolve(WEBSITE_ROOT, "src/data/market-structure.json"), "utf8");
const DAY_MS = 86_400_000;
// The suite never reads the clock: it judges the committed snapshot and configs at the latest moment they
// name (fetchedAt or a source's readOn day), so it stays green however old the snapshot is. Whether the
// snapshot is current today is the build's job (assertMarketStructureCurrent) and the daily check's.
const NOW =
	Math.max(
		Date.parse(MARKET_STRUCTURE.fetchedAt),
		...[...PRE_IPO_TERMS.flatMap((entry) => [entry.unitSource, entry.settlementSource, entry.earlySettlementSource]), ...PRE_IPO_DOCS.map((entry) => entry.source)].map(
			(source) => Date.parse(`${source.readOn}T00:00:00Z`),
		),
	) + 60_000;

function snapshotCopy() {
	return structuredClone(MARKET_STRUCTURE);
}

// A Pre-IPO market its deployer documents on a page of its own and quotes per share: xyz:OURA as the snapshot of
// 2026-11-28 listed it and deployers.ts documented it (the exchange no longer listed it on 2026-12-05, and
// PRE_IPO_DOCS has no entry since). The PRE_IPO_DOCS rules are checked on this fixture.
const PER_SHARE_LISTING = { coin: "xyz:OURA", category: "preipo", displayName: "OURA", szDecimals: 1, onlyIsolated: true, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "1153" };
const PER_SHARE_DOCS = [
	{
		coin: "xyz:OURA",
		quotedPerShare: true,
		source: { url: "https://docs.trade.xyz/perpetuals/specifications-and-schedules/pre-ipo-specification-index", readOn: "2026-11-20" },
	},
];

function withPerShareMarket(snapshot) {
	for (const dex of snapshot.dexes) if (dex.dex === "xyz") dex.markets.push(structuredClone(PER_SHARE_LISTING));
	return snapshot;
}

function withoutMarket(snapshot, coin) {
	for (const dex of snapshot.dexes) dex.markets = dex.markets.filter((market) => market.coin !== coin);
	return snapshot;
}

function marketOf(snapshot, coin) {
	return snapshot.dexes.flatMap((dex) => dex.markets).find((market) => market.coin === coin);
}

function baseInput(snapshot = snapshotCopy()) {
	return {
		snapshot,
		featured: FEATURED_MARKETS,
		preIpoTerms: PRE_IPO_TERMS,
		preIpoDocs: PRE_IPO_DOCS,
		docsUrlFor: getHip3DeployerDocumentationUrl,
	};
}

test("the committed snapshot passes every build-time rule", () => {
	assert.deepEqual(findStructureProblems(baseInput()), []);
	assert.deepEqual(findFreshnessProblems({ ...baseInput(), now: NOW }), []);
	assert.doesNotThrow(() => assertMarketStructureCurrent(NOW));
	assert.throws(() => assertMarketStructureCurrent(Date.parse(MARKET_STRUCTURE.fetchedAt) + SNAPSHOT_MAX_AGE_MS + 1), /days old/);
});

test("the date rules are not checked when the module is imported", () => {
	const source = readFileSync(resolve(WEBSITE_ROOT, "src/lib/markets/structure.ts"), "utf8");
	const importTime = source.slice(0, source.indexOf("export function assertMarketStructureCurrent"));
	assert.doesNotMatch(importTime, /Date\.now\(\)|findFreshnessProblems\(/);
	// Components shared with pages that show no market data never load the snapshot.
	for (const component of ["Nav.astro", "Faq.astro", "Footer.astro"]) {
		const text = readFileSync(resolve(WEBSITE_ROOT, "src/components", component), "utf8");
		assert.doesNotMatch(text, /lib\/markets\/structure/, `${component} must not import the market structure`);
	}
	// A page that renders a component reading the snapshot (Fees builds its HIP-3 example from it) checks its age.
	const readers = readdirSync(resolve(WEBSITE_ROOT, "src/components")).filter((file) =>
		/lib\/markets\/structure/.test(readFileSync(resolve(WEBSITE_ROOT, "src/components", file), "utf8")),
	);
	assert.ok(readers.includes("Fees.astro"), "expected Fees.astro to read the snapshot for its growth-mode example");
	for (const page of listPages(resolve(WEBSITE_ROOT, "src/pages"))) {
		const text = readFileSync(page, "utf8");
		const rendered = readers.filter((file) => text.includes(`@/components/${file}`));
		if (rendered.length === 0) continue;
		assert.match(text, /^assertMarketStructureCurrent\(\);$/m, `${page} renders ${rendered.join(", ")} without checking the snapshot's age`);
	}
	const home = readFileSync(resolve(WEBSITE_ROOT, "src/pages/index.astro"), "utf8");
	assert.match(home, /^assertMarketStructureCurrent\(\);$/m, "the home page build checks the snapshot's age");
});

function listPages(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = resolve(directory, entry.name);
		if (entry.isDirectory()) return listPages(path);
		return entry.name.endsWith(".astro") ? [path] : [];
	});
}

test("the snapshot carries no address and lists only listed markets of included dexes", () => {
	assert.equal(ADDRESS_PATTERN.test(SNAPSHOT_TEXT), false);
	assert.doesNotMatch(SNAPSHOT_TEXT, /0x[0-9a-fA-F]{40}/);
	assert.match(MARKET_STRUCTURE.fetchedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
	assert.equal(MARKET_STRUCTURE.dexes[0].dex, "");
	for (const dex of MARKET_STRUCTURE.dexes) {
		assert.ok(dex.markets.length > 0, `${dex.dex} is included without a listed market`);
		for (const market of dex.markets) {
			assert.deepEqual(Object.keys(market).sort(), [
				"category",
				"coin",
				"dayNtlVlm",
				"deployerFeeScale",
				"displayName",
				"growthMode",
				"onlyIsolated",
				"szDecimals",
			]);
			assert.match(market.dayNtlVlm, /^\d+$/);
			if (dex.dex === "") assert.equal(market.category, "crypto");
			else assert.ok(market.coin.startsWith(`${dex.dex}:`));
			assert.ok(market.category === null || market.category === normalizePerpCategory(market.category));
		}
	}
});

test("every included HIP-3 dex has a documentation link in the terminal's deployer table", () => {
	assert.deepEqual(findDeployerDocsProblems(MARKET_STRUCTURE, getHip3DeployerDocumentationUrl), []);
	for (const deployer of getDeployers()) assert.match(deployer.docsUrl, /^https:\/\//);
	const withUnknownDex = snapshotCopy();
	withUnknownDex.dexes.push({ dex: "zz", fullName: "Unknown", markets: [{ ...marketOf(withUnknownDex, "io:OAI"), coin: "zz:A" }] });
	assert.equal(findDeployerDocsProblems(withUnknownDex, getHip3DeployerDocumentationUrl).length, 1);
});

test("FEATURED_MARKETS fills the category quotas with listed markets, Pre-IPO heroes first", () => {
	assert.deepEqual(findFeaturedProblems(MARKET_STRUCTURE, FEATURED_MARKETS), []);
	assert.equal(FEATURED_MARKETS.length, 10);
	const counts = {};
	for (const market of FEATURED_MARKETS) counts[market.category] = (counts[market.category] ?? 0) + 1;
	assert.deepEqual(counts, FEATURED_MARKET_QUOTAS);
	assert.deepEqual(
		FEATURED_MARKETS.slice(0, 2).map((market) => [market.coin, market.hero]),
		[
			["io:OAI", true],
			["io:ANTH", true],
		],
	);
	assert.equal(FEATURED_MARKETS.filter((market) => market.hero).length, 2);
	for (const market of FEATURED_MARKETS) {
		assert.ok(market.name.trim().length > 0 && market.nameSource.trim().length > 0, market.coin);
	}
	assert.deepEqual(
		getHeroMarkets().map((market) => [market.name, market.deployerFullName]),
		[
			["OpenAI", "EntropyIO"],
			["Anthropic", "EntropyIO"],
		],
	);
});

test("the build check fails on a stale or future snapshot, an address, or a featured market delisted or recategorized", () => {
	const fetchedAt = Date.parse(MARKET_STRUCTURE.fetchedAt);
	assert.deepEqual(findSnapshotAgeProblems(MARKET_STRUCTURE, fetchedAt + SNAPSHOT_MAX_AGE_MS), []);
	assert.match(findSnapshotAgeProblems(MARKET_STRUCTURE, fetchedAt + SNAPSHOT_MAX_AGE_MS + 1).join("\n"), /days old/);
	assert.deepEqual(findSnapshotAgeProblems(MARKET_STRUCTURE, fetchedAt - 60_000), []);
	assert.match(findSnapshotAgeProblems(MARKET_STRUCTURE, fetchedAt - 60_001).join("\n"), /in the future/);

	const undated = snapshotCopy();
	undated.fetchedAt = "yesterday";
	assert.match(findSnapshotProblems(undated).join("\n"), /not a date/);

	const leaked = snapshotCopy();
	leaked.dexes[1].fullName = `Deployer 0x${"a".repeat(40)}`;
	assert.match(findSnapshotProblems(leaked).join("\n"), /address/);

	const delisted = withoutMarket(snapshotCopy(), "io:ANTH");
	assert.match(findStructureProblems(baseInput(delisted)).join("\n"), /io:ANTH is not a listed market/);

	const recategorized = snapshotCopy();
	marketOf(recategorized, "xyz:JPY").category = "commodities";
	assert.match(findFeaturedProblems(recategorized, FEATURED_MARKETS).join("\n"), /xyz:JPY is "fx"/);

	const misfiled = snapshotCopy();
	misfiled.dexes[1].markets.push({ ...marketOf(misfiled, "BTC"), coin: "BTC" });
	assert.match(findSnapshotProblems(misfiled).join("\n"), /BTC is filed under dex/);
});

test("deployers.ts reviews are within 90 days, never dated ahead, and fail once overdue", () => {
	assert.deepEqual(findPreIpoTermsProblems(MARKET_STRUCTURE, PRE_IPO_TERMS), []);
	assert.deepEqual(findPreIpoReviewProblems(PRE_IPO_TERMS, [], NOW), []);
	const terms = PRE_IPO_TERMS.map((entry) => ({ ...entry, unitSource: { ...entry.unitSource, readOn: "2026-10-25" } }));
	const overdue = terms.map((entry) => ({ ...entry, unitSource: { ...entry.unitSource, readOn: "2026-01-01" } }));
	const reviewNow = Date.parse("2026-10-25T00:00:00Z");
	assert.equal(findPreIpoReviewProblems(overdue, [], reviewNow).length, 2);
	const sameDay = terms.map((entry) => ({
		...entry,
		settlementSource: { ...entry.settlementSource, readOn: "2026-10-25" },
		earlySettlementSource: { ...entry.earlySettlementSource, readOn: "2026-10-25" },
	}));
	assert.equal(findPreIpoReviewProblems(sameDay, [], reviewNow + 91 * DAY_MS).length, 6);
	assert.deepEqual(findPreIpoReviewProblems(sameDay, [], reviewNow + 90 * DAY_MS), []);
	assert.match(findPreIpoReviewProblems(sameDay, [], reviewNow - 1).join("\n"), /is in the future/);
	assert.equal(findPreIpoReviewProblems(sameDay, [], reviewNow - 1).length, 6);

	const settled = sameDay.map((entry) => ({ ...entry, scheduledSettlement: "2026-10-25" }));
	assert.match(findPreIpoReviewProblems(settled, [], reviewNow).join("\n"), /scheduledSettlement 2026-10-25 has passed/);
	assert.deepEqual(findPreIpoReviewProblems(settled, [], reviewNow - 1).filter((problem) => /has passed/.test(problem)), []);

	const docsReadOn = Date.parse(`${PER_SHARE_DOCS[0].source.readOn}T00:00:00Z`);
	assert.deepEqual(findPreIpoReviewProblems([], PER_SHARE_DOCS, docsReadOn), []);
	assert.equal(findPreIpoReviewProblems([], PER_SHARE_DOCS, docsReadOn - 1).length, PER_SHARE_DOCS.length);
	assert.equal(findPreIpoReviewProblems([], PER_SHARE_DOCS, docsReadOn + 91 * DAY_MS).length, PER_SHARE_DOCS.length);
	for (const entry of PRE_IPO_DOCS) {
		const readOn = Date.parse(`${entry.source.readOn}T00:00:00Z`);
		assert.deepEqual(findPreIpoReviewProblems([], [entry], readOn), [], entry.coin);
		assert.equal(findPreIpoReviewProblems([], [entry], readOn + 91 * DAY_MS).length, 1, entry.coin);
	}
	for (const entry of PRE_IPO_TERMS) {
		assert.equal(entry.valuationPerPriceUsd, "1000000000", "EntropyIO: 1 USD of price is 1 billion USD implied valuation");
		assert.match(entry.unitSource.url, /^https:\/\/docs\.entropy\.io\//);
		assert.equal(entry.earlySettlementOnNotice, true);
	}
	assert.deepEqual(
		Object.fromEntries(PRE_IPO_TERMS.map((entry) => [entry.coin, entry.scheduledSettlement])),
		{ "io:OAI": "2028-09-02", "io:ANTH": "2028-08-18" },
	);
});

test("Pre-IPO rows list every listed preipo market and leave units off where none is verified", () => {
	const rows = getPreIpoRows();
	const snapshotPreIpo = MARKET_STRUCTURE.dexes.flatMap((dex) => dex.markets).filter((m) => m.category === "preipo");
	assert.equal(rows.length, snapshotPreIpo.length);
	assert.deepEqual(rows.slice(0, 2).map((row) => row.coin), ["io:OAI", "io:ANTH"]);
	for (const row of rows) {
		const configured = PRE_IPO_TERMS.some((entry) => entry.coin === row.coin);
		assert.equal(row.preIpoTerms !== null, configured, row.coin);
		assert.ok(row.deployerFullName && row.docsUrl.startsWith("https://"), row.coin);
		const documentation = PRE_IPO_DOCS.find((entry) => entry.coin === row.coin);
		assert.equal(row.docsUrl, documentation?.source.url ?? getHip3DeployerDocumentationUrl(row.dex), row.coin);
		assert.equal(row.quotedPerShare, documentation?.quotedPerShare === true, row.coin);
	}
	assert.deepEqual(
		rows.filter((row) => row.preIpoTerms === null).map((row) => row.coin).sort(),
		PRE_IPO_DOCS.map((entry) => entry.coin).sort(),
		"every Pre-IPO row without verified units links to the page that lists it",
	);
	assert.deepEqual(findPreIpoDocsProblems(MARKET_STRUCTURE, PRE_IPO_DOCS), []);
	const listed = withPerShareMarket(snapshotCopy());
	assert.deepEqual(findPreIpoDocsProblems(listed, PER_SHARE_DOCS), []);
	const converted = withPerShareMarket(snapshotCopy());
	marketOf(converted, "xyz:OURA").category = "stocks";
	assert.deepEqual(findPreIpoDocsProblems(converted, PER_SHARE_DOCS), ["deployers.ts xyz:OURA is no longer preipo"]);
	assert.deepEqual(findPreIpoDocsProblems(withoutMarket(snapshotCopy(), "xyz:OURA"), PER_SHARE_DOCS), [
		"deployers.ts xyz:OURA is not a listed market in the snapshot",
	]);
	assert.match(
		findPreIpoDocsProblems(listed, [...PER_SHARE_DOCS, PER_SHARE_DOCS[0]]).join("\n"),
		/lists xyz:OURA twice/,
	);
	const published = snapshotCopy();
	const fresh = withoutMarket(snapshotCopy(), "io:OAI");
	marketOf(fresh, "io:ANTH").category = "stocks";
	assert.deepEqual(findPublishedPreIpoProblems(published, fresh), [
		"published Pre-IPO row io:OAI is delisted or removed",
		'published Pre-IPO row io:ANTH changed category to "stocks"',
	]);
});

test("every Pre-IPO input states its quote basis: a verified valuation unit, per share, or unknown", () => {
	for (const row of getPreIpoRows()) {
		const expected = row.preIpoTerms ? "valuation" : row.quotedPerShare ? "per-share" : "unknown";
		assert.equal(getPreIpoQuoteBasis(row.coin), expected, row.coin);
	}
	// The committed configs: EntropyIO publishes a valuation unit. No listed Pre-IPO market is quoted per share since
	// xyz:OURA left the snapshot on 2026-12-05; the per-share basis is checked on a fixture in tests/market-catalog.test.mjs
	// and tests/built/live-markets-dom.test.mjs.
	assert.equal(getPreIpoQuoteBasis("io:OAI"), "valuation");
	const preIpoInputs = getLiveMarketInputs().filter((input) => input.kind === "preipo");
	const inputBases = new Set(preIpoInputs.map((input) => input.quoteBasis));
	assert.ok(inputBases.has("valuation"), "the live inputs carry the verified valuation basis");
	assert.deepEqual(
		[...inputBases].sort(),
		[...new Set(getPreIpoRows().map((row) => getPreIpoQuoteBasis(row.coin)))].sort(),
		"the live inputs carry every quote basis the Pre-IPO rows have",
	);
	for (const input of preIpoInputs) {
		if (input.quoteBasis === "valuation") assert.match(input.valuationPerPriceUsd, /^\d+$/, `${input.coin} carries its unit`);
		else assert.equal(input.valuationPerPriceUsd, null, `${input.coin} carries no unit, so no valuation can be derived`);
	}
	for (const terms of PRE_IPO_TERMS) {
		assert.ok(!PRE_IPO_DOCS.some((entry) => entry.coin === terms.coin && entry.quotedPerShare), `${terms.coin} has one quote basis`);
	}
});

test("category cards count listed markets and leave out HIP-3 crypto and uncategorized markets", () => {
	const cards = getCategoryCards();
	assert.deepEqual(
		cards.map((card) => card.category),
		CATEGORY_CARD_ORDER.filter((category) => getListedCount(category) > 0),
	);
	const crypto = cards.find((card) => card.category === "crypto");
	assert.equal(crypto.listedCount, MARKET_STRUCTURE.dexes[0].markets.length);
	assert.deepEqual(crypto.deployers, []);
	const all = MARKET_STRUCTURE.dexes.flatMap((dex) => dex.markets.map((market) => ({ dex: dex.dex, market })));
	const uncarded = all.filter(({ dex, market }) => categoryCardOf(dex, market.category) === undefined);
	assert.ok(uncarded.every(({ dex, market }) => dex !== "" && (market.category === null || market.category === "crypto" || !CATEGORY_CARD_ORDER.includes(market.category))));
	assert.equal(cards.reduce((sum, card) => sum + card.listedCount, 0) + uncarded.length, all.length);
	for (const card of cards) {
		assert.ok(card.examples.length > 0 && card.examples.length <= 4);
		const featuredInCategory = FEATURED_MARKETS.filter(
			(market) => market.category === card.category,
		).map((market) => market.coin);
		assert.deepEqual(
			card.examples.slice(0, featuredInCategory.length).map((example) => example.coin),
			featuredInCategory,
			`${card.category} examples start with FEATURED_MARKETS`,
		);
		const rest = card.examples.slice(featuredInCategory.length);
		for (let index = 1; index < rest.length; index += 1) {
			const previous = BigInt(marketOf(MARKET_STRUCTURE, rest[index - 1].coin).dayNtlVlm);
			assert.ok(previous >= BigInt(marketOf(MARKET_STRUCTURE, rest[index].coin).dayNtlVlm));
		}
	}
	assert.equal(getCategoryExamples("crypto", 2).length, 2);
	for (const card of cards) {
		const names = card.examples.map((example) => example.displayName).filter((name) => name !== null);
		assert.equal(new Set(names).size, names.length, `${card.category} lists one ticker twice`);
	}
	const sndk = MARKET_STRUCTURE.dexes.flatMap((dex) => dex.markets).filter((market) => market.displayName === "SNDK");
	if (sndk.length > 1) {
		assert.deepEqual(
			getCategoryExamples("stocks", 20).filter((example) => example.displayName === "SNDK").map((example) => example.coin),
			["xyz:SNDK"],
		);
	}
});

test("deployer names, live inputs and terminal links come from the snapshot and the configs", () => {
	assert.deepEqual(getDeployerFullNames(FEATURED_MARKETS.filter((m) => m.hero).map((m) => m.coin)), ["EntropyIO"]);
	assert.deepEqual(getDeployerFullNames(FEATURED_MARKETS.map((m) => m.coin)), ["EntropyIO", "XYZ"]);
	assert.deepEqual(getDeployerFullNames(["BTC"]), []);
	assert.throws(() => getDeployerFullNames(["io:NOPE"]));
	assert.deepEqual(
		getDeployers().map((deployer) => deployer.fullName),
		MARKET_STRUCTURE.dexes.slice(1).map((dex) => dex.fullName),
	);
	const inputs = getLiveMarketInputs();
	assert.deepEqual(
		inputs.slice(0, FEATURED_MARKETS.length).map((input) => input.coin),
		FEATURED_MARKETS.map((market) => market.coin),
		"02's featured markets come first, so their dexes answer in the first round",
	);
	const tabRows = getCategoryCards(MARKET_TAB_ROWS).flatMap((card) => card.examples.map((example) => [example.coin, card.category]));
	assert.deepEqual(
		inputs.map((input) => input.coin).sort(),
		[...new Set([...FEATURED_MARKETS.map((market) => market.coin), ...tabRows.map(([coin]) => coin)])].sort(),
		"every 03 tab row has a live input, each coin once",
	);
	for (const [coin, category] of tabRows) {
		const input = inputs.find((entry) => entry.coin === coin);
		assert.equal(input.kind, liveKindOf(category), `${coin} reads as ${category}`);
		if (category === "preipo" && !getPreIpoTerms(coin)) assert.equal(input.valuationPerPriceUsd, null, `${coin} has no verified unit`);
		assert.equal(input.quoteBasis, category === "preipo" ? getPreIpoQuoteBasis(coin) : null, `${coin} quote basis`);
	}
	assert.deepEqual(new Set(getStatsDexes().map((entry) => entry.dex)), new Set([...inputs, ...getPreIpoRows()].map((market) => market.dex)));
	assert.deepEqual(getStatsDexes().map((entry) => entry.label), ["Hyperliquid core perps", "EntropyIO", "XYZ", "Paragon"]);
	assert.deepEqual(getListedTotals(), {
		markets: MARKET_STRUCTURE.dexes.reduce((sum, dex) => sum + dex.markets.length, 0),
		deployers: MARKET_STRUCTURE.dexes.length - 1,
	});
	assert.equal(getFeaturedMarkets().find((market) => market.coin === "io:OAI").preIpoTerms.scheduledSettlement, "2028-09-02");
	assert.equal(
		terminalTradeUrl("io:OAI", "hero_market"),
		`${APP_URL}/trade/io:OAI?utm_source=website&utm_medium=site&utm_campaign=en_home&utm_content=hero_market`,
	);
	assert.equal(new URL(terminalTradeUrl("BTC", "ticker")).pathname, "/trade/BTC");
	assert.throws(() => terminalTradeUrl("BTC", "Hero CTA"));
});

test("category normalization matches the terminal's normalizePerpCategory", () => {
	assert.equal(normalizePerpCategory(" FX "), "fx");
	assert.equal(normalizePerpCategory("Stock"), "stocks");
	assert.equal(normalizePerpCategory("preipo"), "preipo");
	assert.equal(normalizePerpCategory(undefined), undefined);
	const terminal = readFileSync(
		resolve(WEBSITE_ROOT, "../terminal/src/components/trade/chart/token-selector-categories.ts"),
		"utf8",
	);
	assert.match(
		terminal,
		/export function normalizePerpCategory\(category: string \| undefined\): string \| undefined \{\s*const normalized = category\?\.trim\(\)\.toLowerCase\(\);\s*return normalized === "stock" \? "stocks" : normalized;\s*\}/,
		"the terminal changed normalizePerpCategory; update src/lib/markets/rules.ts to match",
	);
	const hlReact = readFileSync(resolve(WEBSITE_ROOT, "../../packages/hl-react/src/types/markets.ts"), "utf8");
	assert.match(hlReact, /return asset\.isDelisted === true;/, "isPerpDelisted changed; update rules.ts");
});

test("the snapshot reader drops delisted assets and refuses isDelisted values other than absent or true", () => {
	const io = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "tests/fixtures/meta-and-asset-ctxs-io.json"), "utf8"));
	const annotations = new Map([
		["io:OAI", { category: "preipo", displayName: "OPENAI" }],
		["io:ANTH", { category: " PreIPO ", displayName: "ANTH" }],
	]);
	const markets = readListedMarkets("io", io.body, annotations);
	assert.deepEqual(markets.map((market) => [market.coin, market.category]), [
		["io:OAI", "preipo"],
		["io:ANTH", "preipo"],
	]);
	assert.equal(markets[0].onlyIsolated, true);
	assert.equal(markets[0].growthMode, true);
	assert.match(markets[0].dayNtlVlm, /^\d+$/);
	assert.equal("markPx" in markets[0] || "maxLeverage" in markets[0], false);

	const explicitFalse = structuredClone(io.body);
	explicitFalse[0].universe[0].isDelisted = false;
	assert.throws(() => readListedMarkets("io", explicitFalse, annotations), /only absent or true/);
	assert.throws(() => readListedMarkets("xyz", io.body, annotations), /belongs to another dex/);

	const main = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "tests/fixtures/meta-and-asset-ctxs-main.json"), "utf8"));
	const mainCategories = readListedMarkets("", main.body, new Map([["BTC", { category: "stocks" }]])).map((market) => market.category);
	assert.equal(mainCategories.length, main.body[0].universe.length);
	assert.ok(
		mainCategories.every((category) => category === "crypto"),
		"main-dex perps are crypto by dex, not by annotation",
	);
});

test("terminal:check reads the deployer table and the restricted jurisdictions it compares with the live commit", () => {
	const deployers = readFileSync(resolve(WEBSITE_ROOT, "../terminal/src/config/hip3-deployers.ts"), "utf8");
	const documented = documentedDexes(deployers);
	for (const dex of MARKET_STRUCTURE.dexes.slice(1)) {
		assert.equal(documented.includes(dex.dex), Boolean(getHip3DeployerDocumentationUrl(dex.dex)), dex.dex);
	}
	assert.equal(documentedDexes(deployers.replace("HIP3_DEPLOYER_DOCUMENTATION_URLS", "RENAMED")), null);
	const geo = readFileSync(resolve(WEBSITE_ROOT, "../terminal/src/config/geo.ts"), "utf8");
	const countries = restrictedCountries(geo);
	const regions = restrictedRegions(geo);
	assert.ok(countries.includes("US") && countries.length >= 5, `read ${countries}`);
	assert.ok(regions?.CA?.includes("ON"), `read ${JSON.stringify(regions)}`);
	assert.deepEqual(jurisdictionProblems(countries, regions), [], "the terminal's geo.ts blocks what Terms §2.2 names");
	assert.equal(restrictedCountries(geo.replaceAll("TRADE_RESTRICTED_COUNTRIES", "RENAMED")), null);
	assert.equal(restrictedRegions(geo.replaceAll("TRADE_RESTRICTED_REGIONS", "RENAMED")), null);
});

const TERMS_NAMED_COUNTRIES = ["US", "CN", "CU", "IR", "KP", "SY", "MM"];
const TERMS_NAMED_UKRAINE_REGIONS = ["43", "40", "14", "09"];

function geoSource(countries, regions) {
	return [
		`export const TRADE_RESTRICTED_COUNTRIES: readonly string[] = ${countries};`,
		"",
		"// Sub-national blocks.",
		`export const TRADE_RESTRICTED_REGIONS: Readonly<Record<string, readonly string[]>> = ${regions};`,
		"",
		"export function isTradeRestricted() {",
		"\treturn TRADE_RESTRICTED_COUNTRIES.length > 0 && TRADE_RESTRICTED_REGIONS !== null;",
		"}",
	].join("\n");
}

test("terminal:check fails when the live terminal does not block Myanmar or a Ukrainian region that Terms §2.2 names", () => {
	const named = { CA: ["ON"], UA: TERMS_NAMED_UKRAINE_REGIONS };
	assert.deepEqual(jurisdictionProblems(TERMS_NAMED_COUNTRIES, named), []);

	const beforeT4 = geoSource('["US", "CN", "CU", "IR", "KP", "SY"]', '{\n\tCA: ["ON"],\n}');
	const problems = jurisdictionProblems(restrictedCountries(beforeT4), restrictedRegions(beforeT4));
	assert.deepEqual(
		problems.map((problem) => problem.split(",")[0]),
		[
			"the live terminal does not block MM",
			"the live terminal does not block UA-43",
			"the live terminal does not block UA-40",
			"the live terminal does not block UA-14",
			"the live terminal does not block UA-09",
		],
	);

	for (const region of TERMS_NAMED_UKRAINE_REGIONS) {
		const regions = { CA: ["ON"], UA: TERMS_NAMED_UKRAINE_REGIONS.filter((code) => code !== region) };
		const missing = jurisdictionProblems(TERMS_NAMED_COUNTRIES, regions);
		assert.equal(missing.length, 1, region);
		assert.match(missing[0], new RegExp(`does not block UA-${region}, which Terms §2.2 names`));
	}
	assert.deepEqual(jurisdictionProblems(TERMS_NAMED_COUNTRIES, { CA: ["ON"], UA: ["43", "40", "14", "9"] }), [
		"the live terminal does not block UA-09, which Terms §2.2 names; release website plan §10 T4 first",
	]);
	assert.equal(jurisdictionProblems(TERMS_NAMED_COUNTRIES, { CA: ["ON"] }).length, 4);
	assert.equal(jurisdictionProblems([...TERMS_NAMED_COUNTRIES, "JP"], named).length, 1);
});

test("terminal:check reads the restricted lists in one written form and treats any other form as unreadable", () => {
	const countries = '[\n\t"US",\n\t"CN",\n\t"MM",\n]';
	const regions = '{\n\tCA: ["ON"],\n\tUA: [\n\t\t"43",\n\t\t"40",\n\t\t"14",\n\t\t"09",\n\t],\n}';
	assert.deepEqual(restrictedCountries(geoSource(countries, regions)), ["US", "CN", "MM"]);
	assert.deepEqual(restrictedRegions(geoSource(countries, regions)), { CA: ["ON"], UA: TERMS_NAMED_UKRAINE_REGIONS });
	assert.deepEqual(restrictedRegions(geoSource(countries, "{}")), {});

	for (const unreadable of [
		'["US", // "MM"\n]',
		'["US", "M"]',
		'["US", "us"]',
		'["US", ...OTHERS]',
		'["US" "MM"]',
		'["US",, "MM"]',
		"OTHERS",
	]) {
		assert.equal(restrictedCountries(geoSource(unreadable, regions)), null, unreadable);
	}
	for (const unreadable of [
		'{\n\tCA: ["ON"],\n\t// UA: ["43"],\n}',
		'{\n\tCA: ["ON"],\n\t...OTHERS,\n}',
		'{\n\tCA: ["on"],\n}',
		'{\n\tCA: "ON",\n}',
		'{\n\tCA: ["ON"],\n\tCA: ["QC"],\n}',
		'{\n\t"CA": ["ON"],\n}',
		'{\n\tCA: ["ON"]\n\tUA: ["43"],\n}',
		'{\n\tCA: [ON],\n}',
		"OTHERS",
	]) {
		assert.equal(restrictedRegions(geoSource(countries, unreadable)), null, unreadable);
	}
});

test("terminal:check does not read a restricted list from a comment, a template literal or another declaration form", () => {
	const complete = geoSource('["US", "CN", "CU", "IR", "KP", "SY", "MM"]', '{\n\tCA: ["ON"],\n\tUA: ["43", "40", "14", "09"],\n}');
	const beforeT4 = geoSource('["US", "CN", "CU", "IR", "KP", "SY"]', '{\n\tCA: ["ON"],\n}');
	const renamed = beforeT4.replaceAll("TRADE_RESTRICTED_", "OLD_RESTRICTED_");
	for (const source of [
		`/*\n${complete}\n*/\n${beforeT4}`,
		`/*\n${complete}\n*/\n${renamed}`,
		`const decoy = \`\n${complete}\n\`;\n${renamed}`,
		`${beforeT4}\n${complete}`,
		complete.replace("readonly string[] =", "readonly string[] /* note */ ="),
		complete.replace("Readonly<Record<string, readonly string[]>> =", "Readonly<Record<string, string[]>> ="),
		complete.replace(": readonly string[] =", " ="),
		complete.replace(": Readonly<Record<string, readonly string[]>> =", " ="),
		complete.replace('"MM"];', '"MM"]; // pending'),
		complete.replace('\n};', "\n}; // pending"),
		complete.replace("export const TRADE_RESTRICTED_COUNTRIES", "  export const TRADE_RESTRICTED_COUNTRIES"),
		complete.replace("export const TRADE_RESTRICTED_REGIONS", "  export const TRADE_RESTRICTED_REGIONS"),
	]) {
		const countries = restrictedCountries(source);
		const regions = restrictedRegions(source);
		assert.ok(countries === null || regions === null, source);
	}
	assert.deepEqual(restrictedCountries(complete.replaceAll("\n", "\r\n")), TERMS_NAMED_COUNTRIES);
	assert.deepEqual(restrictedRegions(complete.replaceAll("\n", "\r\n")), { CA: ["ON"], UA: TERMS_NAMED_UKRAINE_REGIONS });
});

async function runTerminalCheck(geo, { ok = true, commit = "a".repeat(40), known = true } = {}) {
	const deployers = readFileSync(resolve(WEBSITE_ROOT, "../terminal/src/config/hip3-deployers.ts"), "utf8");
	const output = [];
	const exitCode = await checkTerminalRelease({
		fetchBuildMeta: async () => ({ ok, status: ok ? 200 : 503, json: async () => ({ release: "p-test", commit }) }),
		commitExists: (value) => known && value === commit,
		readAt: (value, path) => {
			assert.equal(value, commit);
			if (path === "apps/terminal/src/config/hip3-deployers.ts") return deployers;
			if (path === "apps/terminal/src/config/geo.ts") return geo;
			throw new Error(`unexpected path ${path}`);
		},
		log: (line) => output.push(line),
		error: (line) => output.push(line),
	});
	return { exitCode, output };
}

test("terminal:check exits 1 when the live terminal misses a Terms jurisdiction or its lists are unreadable", async () => {
	const current = readFileSync(resolve(WEBSITE_ROOT, "../terminal/src/config/geo.ts"), "utf8");
	const passed = await runTerminalCheck(current);
	assert.equal(passed.exitCode, 0);
	assert.equal(passed.output.at(-1), "terminal:check passed");

	const beforeT4 = await runTerminalCheck(geoSource('["US", "CN", "CU", "IR", "KP", "SY"]', '{\n\tCA: ["ON"],\n}'));
	assert.equal(beforeT4.exitCode, 1);
	assert.equal(beforeT4.output[1], "terminal:check found 5 problem(s); do not publish the website:");
	assert.equal(beforeT4.output.filter((line) => line.startsWith("  - the live terminal does not block ")).length, 5);

	const unreadable = await runTerminalCheck(current.replace("\tCA: [\"ON\"],", "\t// CA\n\tCA: [\"ON\"],"));
	assert.equal(unreadable.exitCode, 1);
	assert.ok(unreadable.output.includes("  - could not read TRADE_RESTRICTED_REGIONS at the live commit"), unreadable.output.join("\n"));

	await assert.rejects(runTerminalCheck(current, { ok: false }), /build-meta\.json answered 503/);
	await assert.rejects(runTerminalCheck(current, { known: false }), /is not in the local repository/);
	await assert.rejects(runTerminalCheck(current, { commit: "main" }), /has no full commit/);
});
