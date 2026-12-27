// The market registry, the batch configuration and the market catalog (work package D deliverables 1, 2, 3, 6, 9
// and 13): the registry's sources and batches, the single-page conditions, the blocks each contract class renders,
// the intents and answers, factsHash, slugs, and the view of xyz:TSM, BTC and a Pre-IPO fixture. Tests of the
// committed configuration check its rules; tests of states build catalogs from pinned inputs (market-test-input.mjs).

import assert from "node:assert/strict";
import test from "node:test";
import { formatIsoDate } from "../src/config/copy.ts";
import { PRE_IPO_DOCS, PRE_IPO_TERMS } from "../src/config/deployers.ts";
import { FEATURED_MARKETS } from "../src/config/featured-markets.ts";
import { MARKET_BATCHES } from "../src/config/market-batches.ts";
import { MARKET_MIGRATIONS } from "../src/config/market-migrations.ts";
import { MAIN_DEX_SOURCE, MARKET_REGISTRY } from "../src/config/market-registry.ts";
import { LOCALE_CODES } from "../src/i18n/locales.ts";
import { buildMarketCatalog, findCatalogConfigProblems, marketSignature } from "../src/lib/markets/catalog.ts";
import { computeFeeExample, formatUsd } from "../src/lib/markets/fee-example.ts";
import { FIXTURE_COINS } from "../src/lib/markets/fixtures.ts";
import { declaredIntents, MARKET_CLASSES, MARKET_TEMPLATE_INTENTS } from "../src/lib/markets/intents.ts";
import { testCatalogInput } from "./market-qa-files.mjs";
import { MARKET_STRUCTURE } from "../src/lib/markets/structure.ts";
import { marketsDictionary } from "../src/lib/markets/dictionary.ts";
import { QUOTE_UNIT_CODES, unitKey } from "../src/lib/markets/terms.ts";
import { directoryView, formatConfiguredAmount, marketPageView, noticeView, unitParts } from "../src/lib/markets/views.ts";
import { BRAND_NAME } from "../src/config/brand.ts";
import { getHip3DeployerDocumentationUrl } from "../../terminal/src/config/hip3-deployers.ts";
import { parseHtml } from "./built/html.mjs";
import { allRuleProblems, marketFacts, RULE_SENTENCES } from "./markets-html-rules.mjs";
import { heldPreIpoChange, partsText, pinnedCatalog, pinnedInput, pinnedListing } from "./market-test-input.mjs";

const NOW = new Date("2026-11-29T00:00:00Z");
const COMMON = (key, params = {}) =>
	({ "risk.sentence": "Perpetuals use leverage; you can lose all of your margin.", "date.dataAsOf": `Data as of ${params.time}` })[key];

// The `intent` values of the product lexicon's groups.jsonl (research repository, read 2026-11-29). The template's
// intents must be among them.
const LEXICON_INTENTS = [
	"head",
	"other",
	"price_market_data",
	"what_is",
	"how_to_trade",
	"versus",
	"token_investment",
	"community",
	"fees",
	"navigational",
	"how_it_works",
	"developer_api",
	"list_ranking",
	"news",
	"risks_safe",
	"tool_calculator",
	"guide_tutorial",
	"review_legit",
	"requirements",
];
const ALLOWED_SOURCE_HOSTS = ["docs.trade.xyz", "docs.entropy.io", "hyperliquid.gitbook.io"];
const R12_BRANDS = /\b(?:MetaMask|Coinbase|OKX|Binance|WalletConnect|Rabby|Phantom)\b/i;

/** The pinned catalog with batch 2 also open for English: the batch 2 preview of the delivery notes. */
function batchTwoOpen(fixtures = false) {
	const input = pinnedInput(fixtures);
	return buildMarketCatalog({
		...input,
		batches: input.batches.map((batch) =>
			batch.batch === 2 ? { ...batch, openings: [{ locales: ["en"], on: "2026-11-01", basis: "test" }] } : batch,
		),
	});
}

function viewContext(catalog, locale = "en") {
	return { locale, catalog, isGenerated: () => true, common: COMMON };
}

test("batch 1 is FEATURED_MARKETS in config order, reused; batches, openings and migrations are well formed", () => {
	const batchOne = MARKET_REGISTRY.filter((entry) => entry.batch === 1);
	assert.deepEqual(batchOne.map((entry) => entry.coin), FEATURED_MARKETS.map((market) => market.coin));
	for (const entry of batchOne) {
		assert.equal(entry.name, FEATURED_MARKETS.find((market) => market.coin === entry.coin).name);
	}
	assert.deepEqual(MARKET_BATCHES.slice(0, 2).map((batch) => batch.batch), [1, 2]);
	// Batches only open: batch 1 keeps its first opening, for English from day 1 (content production plan §4.2).
	assert.deepEqual(MARKET_BATCHES[0].openings[0], {
		locales: ["en"],
		on: "2026-11-28",
		basis: MARKET_BATCHES[0].openings[0].basis,
	});
	// Opening a batch or adding a migration is a reviewed change; these hold for any such change.
	for (const opening of MARKET_BATCHES.flatMap((batch) => batch.openings)) assert.ok(opening.basis.length > 20, opening.basis);
	for (const migration of MARKET_MIGRATIONS) assert.ok(new URL(migration.sourceUrl).host, `${migration.from}: source`);
	assert.deepEqual(findCatalogConfigProblems({ registry: MARKET_REGISTRY, batches: MARKET_BATCHES, migrations: MARKET_MIGRATIONS }), []);
	assert.doesNotThrow(() => buildMarketCatalog(testCatalogInput(false)));
});

test("every registered name and referent comes from an allowed documentation host or the main-dex asset name", () => {
	for (const entry of MARKET_REGISTRY) {
		const sources = [entry.sourceUrl, ...(entry.termsSourceUrls ?? [])];
		for (const source of sources) {
			if (source === MAIN_DEX_SOURCE) {
				assert.ok(!entry.coin.includes(":"), `${entry.coin}: only main-dex perps use the asset name`);
				continue;
			}
			// The listed hosts, or the host of the deployer's documentation link the terminal gives (a deployer added in
			// a reviewed commit, or a test's synthetic one: market-config-copy.mjs).
			const docs = entry.coin.includes(":") ? getHip3DeployerDocumentationUrl(entry.coin.slice(0, entry.coin.indexOf(":"))) : undefined;
			const allowed = [...ALLOWED_SOURCE_HOSTS, ...(docs ? [new URL(docs).host] : [])];
			assert.ok(allowed.includes(new URL(source).host), `${entry.coin}: ${source}`);
		}
		assert.match(entry.readOn, /^\d{4}-\d{2}-\d{2}$/);
		assert.ok(entry.name.trim() && entry.referent.trim(), entry.coin);
		assert.doesNotMatch(`${entry.name} ${entry.referent}`, R12_BRANDS, `${entry.coin} names a brand of R12`);
	}
	// A registered market may leave the snapshot (it is then suppressed as market-missing); featured ones may not,
	// and structure.ts fails the build for them.
	for (const market of FEATURED_MARKETS) {
		assert.ok(MARKET_STRUCTURE.dexes.some((dex) => dex.markets.some((listing) => listing.coin === market.coin)), `${market.coin} is listed`);
	}
	for (const left of ["xyz:SOXL", "io:TCNT", "io:XIAOMI"]) {
		assert.equal(MARKET_REGISTRY.some((entry) => entry.coin === left), false, `${left} stays unregistered (delivery notes)`);
	}
});

test("a Pre-IPO contract needs its unit and its settlement, from deployers.ts; io:ANTH's are held and it gets no page", () => {
	const catalog = pinnedCatalog(false);
	const oai = catalog.byCoin.get("io:OAI");
	const configured = PRE_IPO_TERMS.find((terms) => terms.coin === "io:OAI");
	assert.equal(oai.entry.unit, undefined, "the registry stores no unit of its own for a Pre-IPO contract");
	assert.equal(oai.entry.settlement, undefined);
	assert.equal(oai.preIpoTerms.valuationPerPriceUsd, configured.valuationPerPriceUsd);
	assert.equal(oai.preIpoTerms.scheduledSettlement, configured.scheduledSettlement);
	assert.equal(catalog.eligibility("io:OAI", "en", NOW).eligible, true);
	// io:ANTH as it was registered until 2026-12-08 (market-test-input.mjs): deployers.ts configures its terms, the
	// registry holds them.
	const held = pinnedCatalog(false, heldPreIpoChange());
	const anth = held.byCoin.get("io:ANTH");
	assert.ok(heldPreIpoChange().preIpoTerms.some((terms) => terms.coin === "io:ANTH"), "the fixture configures io:ANTH's terms");
	assert.match(anth.entry.preIpoTermsHeld, /owner decides/);
	assert.equal(anth.preIpoTerms, null);
	assert.deepEqual(anth.missingFacts, ["unit", "settlement"]);
	assert.deepEqual(held.eligibility("io:ANTH", "en", NOW), { eligible: false, reason: "market-ineligible", batchOpen: true, qa: null });
	assert.equal(held.listed.find((market) => market.coin === "io:ANTH").preIpoTerms, null, "its row shows no held terms");
	assert.equal(held.eligibility("io:OAI", "en", NOW).eligible, true, "holding one contract's terms leaves the others'");
});

test("Pre-IPO units and settlement have one source: a change in deployers.ts reaches the page and the directory row", () => {
	const view = (catalog) => marketPageView(viewContext(catalog), "io:OAI");
	const row = (catalog) =>
		directoryView(viewContext(catalog))
			.sections.flatMap((section) => section.groups.flatMap((group) => group.rows))
			.find((entry) => entry.coin === "io:OAI");
	const current = pinnedCatalog(false);
	// The expectation is the configured date and valuation, whatever they are by now (review of 2026-11-29: moving
	// io:OAI's date to 2028-10-02 failed the test that required 2 Sep 2028).
	const configured = PRE_IPO_TERMS.find((terms) => terms.coin === "io:OAI");
	const date = formatIsoDate(configured.scheduledSettlement);
	assert.equal(partsText(view(current).howItWorks.settlement).includes(date), true);
	assert.equal(partsText(row(current).settlementParts), `Scheduled settlement: ${date}`);
	assert.equal(
		partsText(row(current).unitParts),
		`A price of US$1 stands for US$${BigInt(configured.valuationPerPriceUsd).toLocaleString("en-US")} of the company's implied valuation`,
	);
	const moved = pinnedCatalog(false, {
		preIpoTerms: PRE_IPO_TERMS.map((terms) => (terms.coin === "io:OAI" ? { ...terms, scheduledSettlement: "2099-09-02" } : terms)),
	});
	assert.match(partsText(view(moved).howItWorks.settlement), /2 Sep 2099/);
	assert.equal(partsText(row(moved).settlementParts), "Scheduled settlement: 2 Sep 2099");
	assert.notEqual(moved.factsHash("io:OAI", "en"), current.factsHash("io:OAI", "en"));
	// A market its deployer quotes per share (xyz:OURA as the snapshot of 2026-11-28 listed it and deployers.ts
	// documented it; the exchange no longer listed it on 2026-12-05): the per-share quote on its row, and no
	// settlement date, which no source states.
	const input = pinnedInput(false);
	const perShare = pinnedCatalog(false, {
		snapshot: {
			...input.snapshot,
			dexes: input.snapshot.dexes.map((dex) =>
				dex.dex === "xyz"
					? { ...dex, markets: [...dex.markets, { coin: "xyz:OURA", category: "preipo", displayName: "OURA", szDecimals: 1, onlyIsolated: true, growthMode: true, deployerFeeScale: "1.0", dayNtlVlm: "1153" }] }
					: dex,
			),
		},
		knownPreIpoCoins: [...input.knownPreIpoCoins, "xyz:OURA"],
		preIpoDocs: [
			...PRE_IPO_DOCS,
			{
				coin: "xyz:OURA",
				quotedPerShare: true,
				source: { url: "https://docs.trade.xyz/perpetuals/specifications-and-schedules/pre-ipo-specification-index", readOn: "2026-11-20" },
			},
		],
	});
	const oura = directoryView(viewContext(perShare))
		.sections.flatMap((section) => section.groups.flatMap((group) => group.rows))
		.find((entry) => entry.coin === "xyz:OURA");
	assert.equal(partsText(oura.unitParts), "Quoted per share of the company");
	assert.equal(oura.settlementParts, null);
	// A Pre-IPO registry entry with a unit or a settlement of its own fails the build.
	const withText = pinnedInput(false).registry.map((entry) => (entry.coin === "io:OAI" ? { ...entry, settlement: { code: "index-pnl-cash-usdc" } } : entry));
	assert.throws(() => pinnedCatalog(false, { registry: withText }), /io:OAI: a Pre-IPO contract takes its unit and settlement from src\/config\/deployers.ts/);
});

test("a market that differs from an earlier one only in name and volume gets no page, unless it has Q&A of its own", () => {
	const catalog = pinnedCatalog(true);
	const twin = catalog.byCoin.get(FIXTURE_COINS.twin);
	assert.equal(twin.sameAs, FIXTURE_COINS.stock);
	assert.equal(marketSignature(twin.entry, twin.listing), marketSignature(catalog.byCoin.get(FIXTURE_COINS.stock).entry, catalog.byCoin.get(FIXTURE_COINS.stock).listing));
	assert.equal(catalog.eligibility(FIXTURE_COINS.twin, "en", NOW).reason, "market-ineligible");
	assert.equal(catalog.eligibility(FIXTURE_COINS.stock, "en", NOW).eligible, true);
	assert.ok(catalog.listed.some((market) => market.coin === FIXTURE_COINS.twin), "it still has its directory row");
	const input = pinnedInput(true);
	const withQa = buildMarketCatalog({
		...input,
		qa: (coin, locale) =>
			coin === FIXTURE_COINS.twin && locale === "en"
				? { market: coin, locale, revision: 1, rules: [], claims: [], items: [{ group: "g.head", anchor: "qa-twin", q: "Q", a: "A" }] }
				: input.qa(coin, locale),
	});
	assert.equal(withQa.eligibility(FIXTURE_COINS.twin, "en", NOW).eligible, true, "its own Q&A makes the page differ");
	assert.equal(withQa.eligibility(FIXTURE_COINS.twin, "ja", NOW).eligible, false, "but only in the locale that has it");
	// The registry with pinned batches and migrations: ETH matches BTC, xyz:BRENTOIL matches xyz:CL.
	const real = pinnedCatalog(false);
	assert.equal(real.byCoin.get("ETH").sameAs, "BTC");
	assert.equal(real.byCoin.get("xyz:BRENTOIL").sameAs, "xyz:CL");
});

test("a converted contract leaves the comparison: its successor gets the page, the old URL the notice", () => {
	// xyz:CL → xyz:BRENTOIL, both still in the snapshot: before the fix the old contract kept the signature, so the
	// new page was market-ineligible and the old one migration-target-unavailable.
	const migrations = [{ from: "xyz:CL", to: "xyz:BRENTOIL", on: "2026-11-20", sourceUrl: "https://docs.trade.xyz/x", readOn: "2026-11-20", fromCategory: "commodities" }];
	const catalog = pinnedCatalog(false, { migrations });
	assert.equal(catalog.byCoin.get("xyz:BRENTOIL").sameAs, null);
	assert.equal(catalog.byCoin.get("xyz:CL").sameAs, null);
	assert.equal(catalog.eligibility("xyz:BRENTOIL", "en", NOW).eligible, true);
	const old = catalog.pages(NOW, () => "t").find((page) => page.coin === "xyz:CL" && page.locale === "en");
	assert.deepEqual([old.eligible, old.migratedTo], [false, "markets/xyz-brentoil"]);
});

test("units are codes: the same arrangement reads the same everywhere, and rewording one cannot set it apart", () => {
	const catalog = pinnedCatalog(false);
	const cl = catalog.byCoin.get("xyz:CL");
	const brent = catalog.byCoin.get("xyz:BRENTOIL");
	assert.deepEqual([cl.entry.unit, brent.entry.unit], [{ code: "usd-per-barrel" }, { code: "usd-per-barrel" }]);
	assert.equal(partsText(marketPageView(viewContext(batchTwoOpen()), "xyz:CL").howItWorks.unit), "US dollars per barrel");
	// "USD per barrel" as free text is no unit any more: the registry check fails it.
	const reworded = MARKET_REGISTRY.map((entry) => (entry.coin === "xyz:BRENTOIL" ? { ...entry, unit: "USD per barrel" } : entry));
	assert.match(findCatalogConfigProblems({ registry: reworded, batches: MARKET_BATCHES, migrations: [] }).join("\n"), /xyz:BRENTOIL: unit must name a code/);
	const unknown = MARKET_REGISTRY.map((entry) => (entry.coin === "xyz:BRENTOIL" ? { ...entry, unit: { code: "usd-per-bbl" } } : entry));
	assert.match(findCatalogConfigProblems({ registry: unknown, batches: MARKET_BATCHES, migrations: [] }).join("\n"), /unit must name a code/);
	// A new code that only rewords an existing one: every code's English sentence differs after normalizing.
	const english = marketsDictionary("en");
	const normalize = (text) =>
		text.toLowerCase().replace(/\bu\.?s\.? dollars?\b|\bus\$|\busd\b/g, "usd").replace(/\bbbl\b/g, "barrel").replace(/[^a-z0-9{}]+/g, " ").trim();
	const sentences = QUOTE_UNIT_CODES.map((code) => normalize(english[`unit.${code}`]));
	assert.equal(new Set(sentences).size, QUOTE_UNIT_CODES.length, sentences.join(" | "));
});

test("the single-page conditions: a missing snapshot row, missing facts, an unsourced name or a closed batch", () => {
	const input = pinnedInput(false);
	const tsm = MARKET_REGISTRY.find((entry) => entry.coin === "xyz:TSM");
	const catalog = buildMarketCatalog({
		...input,
		registry: [
			...input.registry.filter((entry) => entry.coin !== "xyz:TSM"),
			{ ...tsm, sourceUrl: "not a url" },
			{ coin: "xyz:NOTLISTED", name: "Gone", referent: "x", sourceUrl: "https://docs.trade.xyz/x", readOn: "2026-11-28", batch: 2 },
			{ coin: "mkts:BVIV", name: "No category", referent: "x", sourceUrl: "https://docs.markets.xyz/x", readOn: "2026-11-28", unit: { code: "usd-per-share" }, batch: 1 },
		],
	});
	assert.equal(catalog.eligibility("xyz:TSM", "en", NOW).reason, "market-ineligible");
	assert.deepEqual(catalog.byCoin.get("xyz:TSM").registrationProblems, ["sourceUrl"]);
	assert.equal(catalog.eligibility("xyz:NOTLISTED", "en", NOW).reason, "market-missing");
	assert.deepEqual(catalog.byCoin.get("mkts:BVIV").missingFacts, ["category"]);
	assert.equal(catalog.eligibility("mkts:BVIV", "en", NOW).reason, "market-ineligible");
	const open = batchTwoOpen();
	assert.equal(open.eligibility("xyz:TSM", "en", NOW).eligible, true);
	assert.equal(open.eligibility("xyz:TSM", "ja", NOW).reason, "batch-closed");
	assert.equal(open.eligibility("xyz:TSM", "ja", NOW).batchOpen, false);
	assert.equal(buildMarketCatalog(input).eligibility("xyz:TSM", "en", NOW).reason, "batch-closed");
	// An opening dated after today has not opened yet.
	const later = buildMarketCatalog({
		...input,
		batches: input.batches.map((batch) => (batch.batch === 2 ? { ...batch, openings: [{ locales: ["en"], on: "2026-12-30", basis: "later" }] } : batch)),
	});
	assert.equal(later.eligibility("xyz:TSM", "en", NOW).reason, "batch-closed");
});

test("two contracts with one slug, a reserved slug, a duplicate, an unknown batch or a bad migration fail the build", () => {
	const base = { batches: MARKET_BATCHES, migrations: [] };
	const entry = (coin, extra = {}) => ({ coin, name: coin, referent: coin, sourceUrl: "https://docs.trade.xyz/x", readOn: "2026-11-28", batch: 1, ...extra });
	const problems = (registry, migrations = []) => findCatalogConfigProblems({ ...base, registry, migrations });
	assert.match(problems([entry("xyz:AB"), entry("xyz-AB")]).join("\n"), /share the slug xyz-ab/);
	assert.match(problems([entry("CATEGORY")]).join("\n"), /slug category is reserved/);
	assert.match(problems([entry("DEPLOYERS")]).join("\n"), /slug deployers is reserved/);
	assert.match(problems([entry("BTC"), entry("BTC")]).join("\n"), /lists BTC twice/);
	assert.match(problems([entry("BTC", { batch: 9 })]).join("\n"), /batch 9 is not configured/);
	assert.match(problems([entry("BTC", { readOn: "2026-02-30" })]).join("\n"), /readOn/);
	assert.match(problems([entry("BTC")], [{ from: "BTC", to: "ETH", on: "2026-11-01", sourceUrl: "https://x.invalid", readOn: "2026-11-01" }]).join("\n"), /ETH is not in the market registry/);
	assert.match(problems([entry("BTC"), entry("ETH")], [{ from: "BTC", to: "ETH", on: "2026-13-01", sourceUrl: "http://x", readOn: "2026-11-01" }]).join("\n"), /on 2026-13-01[\s\S]*https URL/);
	assert.throws(() => buildMarketCatalog({ ...testCatalogInput(false), registry: [...MARKET_REGISTRY, entry("xyz-tsm")] }), /share the slug xyz-tsm/);
	assert.match(
		findCatalogConfigProblems({ registry: [], batches: [{ batch: 1, scope: "x", openings: [{ locales: ["xx"], on: "2026-11-01", basis: "" }] }], migrations: [] }).join("\n"),
		/needs its basis[\s\S]*unknown locale xx/,
	);
});

test("a Pre-IPO contract that leaves the snapshot or changes category fails the build instead of being suppressed", () => {
	const input = pinnedInput(false);
	const without = { ...input.snapshot, dexes: input.snapshot.dexes.map((dex) => ({ ...dex, markets: dex.markets.filter((market) => market.coin !== "io:OAI") })) };
	assert.throws(() => buildMarketCatalog({ ...input, snapshot: without }), /Pre-IPO market io:OAI left the snapshot/);
	const recategorized = {
		...input.snapshot,
		dexes: input.snapshot.dexes.map((dex) => ({
			...dex,
			markets: dex.markets.map((market) => (market.coin === "io:OAI" ? { ...market, category: "stocks" } : market)),
		})),
	};
	assert.throws(() => buildMarketCatalog({ ...input, snapshot: recategorized }), /io:OAI is now "stocks"/);
	// A non-featured, non-Pre-IPO market that leaves the snapshot is suppressed, not a build failure.
	const noTsm = { ...input.snapshot, dexes: input.snapshot.dexes.map((dex) => ({ ...dex, markets: dex.markets.filter((market) => market.coin !== "xyz:TSM") })) };
	assert.equal(buildMarketCatalog({ ...input, snapshot: noTsm }).eligibility("xyz:TSM", "en", NOW).reason, "market-missing");
});

test("the intents list: lexicon codes, one block and anchor each, and how_it_works only where the template renders it", () => {
	for (const entry of MARKET_TEMPLATE_INTENTS) {
		assert.ok(LEXICON_INTENTS.includes(entry.intent), entry.intent);
		assert.match(entry.anchor, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
		assert.doesNotMatch(entry.anchor, /^qa-/, "qa- anchors belong to the Q&A");
	}
	assert.equal(MARKET_TEMPLATE_INTENTS.some((entry) => entry.intent === "price_market_data"), false);
	assert.deepEqual(declaredIntents("main-crypto"), ["head", "what_is", "fees"]);
	assert.deepEqual(declaredIntents("stocks"), ["head", "what_is", "fees", "how_it_works"]);
	assert.deepEqual(declaredIntents("preipo"), ["head", "what_is", "fees", "how_it_works"]);
	assert.deepEqual(declaredIntents("index-commodity-fx"), ["head", "what_is", "fees", "how_it_works"]);
	assert.deepEqual(declaredIntents("other"), ["head", "what_is", "fees"]);
	assert.equal(MARKET_CLASSES.length, 5);
});

test("answers list the rendered blocks only: dropping the fee block drops fees; Q&A items come as { group, anchor }", () => {
	const catalog = pinnedCatalog(true);
	const coin = FIXTURE_COINS.stock;
	assert.deepEqual(catalog.answers(coin, "en"), [
		{ intent: "head", anchor: "overview" },
		{ intent: "what_is", anchor: "what-it-is" },
		{ intent: "fees", anchor: "fees" },
		{ intent: "how_it_works", anchor: "how-it-works" },
		{ group: "underlying:fixture stock a/hyperliquid.head", anchor: "qa-fixture-what-is" },
	]);
	const noFees = catalog.answers(coin, "en", { ...catalog.blocks(coin, "en"), fees: false });
	assert.equal(noFees.some((answer) => answer.intent === "fees"), false);
	assert.equal(noFees.length, 4);
	assert.equal(catalog.answers(coin, "fr").some((answer) => "group" in answer), false, "no Q&A file in fr, no Q&A answer");
	assert.deepEqual(catalog.answers("BTC", "en").map((answer) => answer.intent), ["head", "what_is", "fees"]);
	const pages = catalog.pages(NOW, () => "t").filter((page) => page.coin === coin);
	for (const page of pages) assert.deepEqual(page.intents, declaredIntents("stocks"));
	// A demand group naming the underlying but asking for price movements is not answered by the template.
	const answeredIntents = new Set(catalog.answers(coin, "en").flatMap((answer) => ("intent" in answer ? [answer.intent] : [])));
	assert.equal(answeredIntents.has("price_market_data"), false);
});

test("factsHash: volume does not count; settlement, unit, referent, size decimals, fees and this locale's Q&A do", () => {
	const input = pinnedInput(true);
	const coin = FIXTURE_COINS.stock;
	const hash = (change = {}, locale = "en") => buildMarketCatalog({ ...input, ...change }).factsHash(coin, locale);
	const withListing = (patch) => ({
		snapshot: {
			...input.snapshot,
			dexes: input.snapshot.dexes.map((dex) => ({ ...dex, markets: dex.markets.map((market) => (market.coin === coin ? { ...market, ...patch } : market)) })),
		},
	});
	const original = hash();
	assert.match(original, /^[0-9a-f]{64}$/);
	assert.equal(hash(withListing({ dayNtlVlm: "1" })), original, "a volume change keeps the hash, so lastmod stays");
	assert.notEqual(hash(withListing({ growthMode: false })), original);
	assert.notEqual(hash(withListing({ deployerFeeScale: "0.5" })), original);
	assert.notEqual(hash(withListing({ onlyIsolated: false })), original);
	assert.notEqual(hash(withListing({ szDecimals: 3 })), original, "size decimals are a fact on the page");
	const withEntry = (patch) => ({ registry: input.registry.map((entry) => (entry.coin === coin ? { ...entry, ...patch } : entry)) });
	assert.notEqual(hash(withEntry({ settlement: { code: "index-pnl-cash-usdc" } })), original);
	assert.notEqual(hash(withEntry({ unit: { code: "usd-per-ads", ratio: 2 } })), original);
	assert.notEqual(hash(withEntry({ referent: "Another fixture referent" })), original, "the referent counts");
	assert.notEqual(hash(withEntry({ name: "Fixture Stock Z" })), original);
	const qaRevision = (locale, revision) => ({
		qa: (qaCoin, qaLocale) => {
			const file = input.qa(qaCoin, qaLocale);
			return file && qaLocale === locale ? { ...file, revision } : file;
		},
	});
	assert.notEqual(hash(qaRevision("en", 7)), original, "the English Q&A revision counts on the English page");
	const japanese = hash({}, "ja");
	assert.notEqual(hash(qaRevision("ja", 9), "ja"), japanese, "the Japanese Q&A revision counts on the Japanese page");
	assert.equal(hash(qaRevision("ja", 9)), original, "but not on the English page");
	assert.notEqual(japanese, original, "each locale counts its own Q&A");
	// xyz:SKHX with its size decimals changed from 3 to 4: the fact table changes, so the hash does.
	const real = pinnedInput(false);
	const skhx = (szDecimals) =>
		buildMarketCatalog({
			...real,
			snapshot: {
				...real.snapshot,
				dexes: real.snapshot.dexes.map((dex) => ({ ...dex, markets: dex.markets.map((market) => (market.coin === "xyz:SKHX" ? { ...market, szDecimals } : market)) })),
			},
		}).factsHash("xyz:SKHX", "en");
	assert.notEqual(skhx(4), skhx(3));
});

test("xyz:TSM: the deployer's full name and the not-reviewed statement, its own margin mode and fees, not shares, closed pricing", () => {
	const catalog = batchTwoOpen();
	const view = marketPageView(viewContext(catalog), "xyz:TSM");
	const listing = pinnedListing("xyz:TSM");
	assert.equal(view.title, "TSMC perpetual (xyz:TSM) by XYZ");
	assert.equal(view.notReviewed, `XYZ deploys and runs this market. ${BRAND_NAME} is the interface and does not review these markets.`);
	assert.equal(view.facts.find((fact) => fact.label === "Isolated margin only").value, listing.onlyIsolated ? "Yes" : "No");
	const own = computeFeeExample({ hip3: true, growthMode: listing.growthMode, deployerFeeScale: listing.deployerFeeScale });
	const totalColumn = view.fees.columns.findIndex((column) => column.total);
	assert.equal(totalColumn, view.fees.columns.length - 1);
	assert.deepEqual(view.fees.rows.map((row) => row.side), ["taker", "maker"], "one row per side");
	const totals = view.fees.rows.map((row) => row.cells[totalColumn]);
	assert.deepEqual(totals, [formatUsd(own.rows[0].totalFee), formatUsd(own.rows[1].totalFee)]);
	assert.deepEqual(totals, ["$0.19", "$0.13"], "growth mode on, scale 1.0 in the 2026-11-28 snapshot");
	// TWAP: the taker protocol fee only, no builder fee and no maker figure.
	const twap = partsText(view.fees.twapParts);
	assert.match(twap, /no builder fee/);
	assert.ok(twap.includes("$0.09") && !twap.includes("$0.03") && !/maker/i.test(twap), twap);
	assert.ok(view.blocks.deployer && view.blocks.notShares && view.blocks.closedPricing && !view.blocks.notIpo);
	assert.ok(view.whatItIs.notShares && view.overviewNotShares && view.howItWorks.closed);
	const url = new URL(view.terminalUrl);
	assert.equal(url.pathname, "/trade/xyz:TSM");
	assert.equal(url.searchParams.get("lang"), "en");
	assert.equal(url.searchParams.get("utm_campaign"), "en_markets");
	assert.equal(url.searchParams.get("utm_source"), "website");
	assert.deepEqual(view.jsonLd.map((schema) => schema["@type"]), ["WebPage", "BreadcrumbList"]);
	assert.equal(view.jsonLd[0].datePublished, undefined, "market pages carry no publication date");
	const ja = marketPageView(viewContext(catalog, "ja"), "xyz:TSM");
	assert.equal(new URL(ja.terminalUrl).searchParams.get("lang"), "ja");
});

test("BTC: no not-shares, no closed-market pricing and no deployer block", () => {
	const view = marketPageView(viewContext(pinnedCatalog(false)), "BTC");
	assert.equal(view.deployer, null);
	assert.equal(view.notReviewed, null);
	assert.equal(view.overviewNotShares, null);
	assert.equal(view.whatItIs.notShares, null);
	assert.equal(view.howItWorks.closed, null);
	assert.equal(view.blocks.terms || view.blocks.closedPricing, false, "no how-it-works section at all");
	assert.equal(view.facts.some((fact) => fact.label === "Deployer"), false);
	assert.equal(view.fees.columns.length, 5, "base rate, protocol rate, protocol fee, builder fee and total; no HIP-3 factors");
	assert.equal(view.fees.rows.length, 2);
	assert.equal(view.fees.hip3Note, null);
});

test("a Pre-IPO contract adds not-an-IPO-allocation, cash settlement and the unit next to the price", () => {
	const view = marketPageView(viewContext(pinnedCatalog(true)), FIXTURE_COINS.preIpo);
	assert.equal(view.whatItIs.notIpo, "It is not an IPO allocation, and it is cash-settled.");
	assert.equal(view.overviewNotIpo, "It is not an IPO allocation, and it is cash-settled.", "in the first paragraph's block too");
	assert.ok(view.whatItIs.notShares && view.factsNotShares && view.factsNotIpo);
	assert.match(partsText(view.howItWorks.unit), /implied valuation/);
	assert.equal(partsText(view.howItWorks.settlement), "If the company has not listed by 1 Jan 2030, the contract is cash-settled");
	assert.equal(view.howItWorks.closed, null, "Pre-IPO pricing follows the deployer's documentation: no closed-market note");
	const real = marketPageView(viewContext(pinnedCatalog(false)), "io:OAI");
	const configured = PRE_IPO_TERMS.find((terms) => terms.coin === "io:OAI");
	assert.ok(partsText(real.howItWorks.unit).includes(`US$${BigInt(configured.valuationPerPriceUsd).toLocaleString("en-US")}`));
	assert.match(partsText(real.howItWorks.settlement), /may settle it earlier by notice/);
	assert.ok(real.howItWorks.sourceUrls.every((url) => url.startsWith("https://docs.entropy.io/")));
});

test("the provider reports every registered contract in every locale, with coin, intents and batchOpen", () => {
	const catalog = pinnedCatalog(false);
	const pages = catalog.pages(NOW, () => "t");
	assert.equal(pages.length, pinnedInput(false).registry.length * LOCALE_CODES.length);
	assert.deepEqual(pinnedInput(false).registry.map((entry) => entry.coin), MARKET_REGISTRY.filter((entry) => entry.batch <= 2).map((entry) => entry.coin));
	for (const page of pages) {
		assert.equal(typeof page.batchOpen, "boolean");
		assert.ok(Array.isArray(page.intents));
		assert.equal(page.coin, catalog.byKey.get(page.key).entry.coin);
		if (page.eligible) assert.match(page.fingerprint, /^[0-9a-f]{64}$/);
		else assert.ok(page.ineligibleReason);
		assert.equal(page.eligible, page.locale === "en" && page.ineligibleReason === null);
	}
	assert.deepEqual(
		pages.filter((page) => page.eligible).map((page) => page.coin),
		["io:OAI", "xyz:SKHX", "xyz:SNDK", "xyz:XYZ100", "xyz:CL", "xyz:JPY", "BTC"],
	);
});

test("a configured amount keeps every digit; US$1 and the currency pair are each one isolated parameter", () => {
	// Review of 2026-11-29: 1234567890 read "1.2 billion".
	assert.equal(formatConfiguredAmount("en", "1234567890"), "1,234,567,890");
	assert.equal(formatConfiguredAmount("en", "1000000000"), "1,000,000,000");
	assert.equal(formatConfiguredAmount("de", "1234567890"), "1.234.567.890");
	assert.equal(formatConfiguredAmount("en", "123456789012345678901"), "123,456,789,012,345,678,901");
	assert.equal(formatConfiguredAmount("en", "1234.5678"), "1,234.5678");
	assert.throws(() => formatConfiguredAmount("en", "1e9"), /not a decimal number/);
	assert.throws(() => formatConfiguredAmount("en", "1234567890123456789012"), /more digits/);
	const terms = { ...PRE_IPO_TERMS.find((entry) => entry.coin === "io:OAI"), valuationPerPriceUsd: "1234567890" };
	const preIpoTerms = PRE_IPO_TERMS.map((entry) => (entry.coin === "io:OAI" ? terms : entry));
	const unit = marketPageView(viewContext(pinnedCatalog(false, { preIpoTerms })), "io:OAI").howItWorks.unit;
	assert.equal(partsText(unit), "A price of US$1 stands for US$1,234,567,890 of the company's implied valuation");
	assert.deepEqual(
		unit.filter((part) => "param" in part).map((part) => [part.param, part.value]),
		[
			["price", "US$1"],
			["valuation", "US$1,234,567,890"],
		],
	);
	const converted = unitParts("en", { code: "usd-per-share-converted", currency: "KRW" });
	assert.deepEqual(converted.filter((part) => "param" in part).map((part) => part.value), ["KRW", "USD/KRW"]);
	assert.equal(partsText(converted), "US dollars per share, converted from the KRW share price at the prevailing USD/KRW rate");
	for (const locale of LOCALE_CODES) {
		assert.ok(!partsText(unitParts(locale, { code: "usd-per-share-converted", currency: "KRW" })).includes("USD/{"), locale);
		const text = marketsDictionary(locale)["terms.preIpoValuation"];
		assert.doesNotMatch(text, /\d|US\$|USD/, `${locale}: the amounts and the currency code are parameters`);
	}
});

test("a conversion into the currency it starts from is no unit of its own: it fails the registry check and compares as the plain code", () => {
	// Review of 2026-11-29: with batch 2 open, xyz:GOOGL written as usd-per-share-converted with USD lost its
	// sameAs: xyz:SNDK and got a page of its own.
	// xyz:GOOGL as the review had it, or any contract registered per share once it is not.
	const googl = MARKET_REGISTRY.find((entry) => entry.coin === "xyz:GOOGL") ?? MARKET_REGISTRY.find((entry) => entry.unit?.code === "usd-per-share");
	assert.deepEqual(googl.unit, { code: "usd-per-share" });
	const rewritten = { ...googl, unit: { code: "usd-per-share-converted", currency: "USD" } };
	const registry = MARKET_REGISTRY.map((entry) => (entry === googl ? rewritten : entry));
	assert.match(
		findCatalogConfigProblems({ registry, batches: MARKET_BATCHES, migrations: [] }).join("\n"),
		new RegExp(`${googl.coin}: unit usd-per-share-converted from USD converts nothing; write usd-per-share`),
	);
	assert.equal(unitKey(rewritten.unit), unitKey(googl.unit));
	// A pinned stock row: the comparison is about the unit, not about today's snapshot.
	const listing = pinnedListing("xyz:SNDK");
	assert.equal(marketSignature(rewritten, listing), marketSignature(googl, listing), "the signature does not move");
	assert.equal(partsText(unitParts("en", rewritten.unit)), "US dollars per share");
	// A real conversion keeps its own code and signature.
	assert.notEqual(unitKey({ code: "usd-per-share-converted", currency: "KRW" }), unitKey(googl.unit));
	assert.deepEqual(findCatalogConfigProblems({ registry: MARKET_REGISTRY, batches: MARKET_BATCHES, migrations: [] }), []);
});

test("a migration notice carries the statements of both contracts, across deployers: xyz:TSM → io:OAI", () => {
	// Review of 2026-11-29: the notice named XYZ only, and neither not-shares nor the Pre-IPO statement of io:OAI.
	const migration = { from: "xyz:TSM", to: "io:OAI", on: "2026-11-20", sourceUrl: "https://docs.trade.xyz/x", readOn: "2026-11-20", fromCategory: "stocks" };
	const catalog = pinnedCatalog(false, { migrations: [migration] });
	const view = noticeView(viewContext(catalog), "markets/xyz-tsm", "markets/io-oai");
	const [target, old] = view.contracts;
	assert.deepEqual([target.role, target.coin, old.role, old.coin], ["new", "io:OAI", "old", "xyz:TSM"]);
	assert.equal(target.notReviewed, `EntropyIO deploys and runs this market. ${BRAND_NAME} is the interface and does not review these markets.`);
	assert.equal(old.notReviewed, `XYZ deploys and runs this market. ${BRAND_NAME} is the interface and does not review these markets.`);
	assert.deepEqual([target.notShares, target.notIpo], ["Not a share; gives no ownership.", "Not an IPO allocation; cash-settled."]);
	assert.deepEqual([old.notShares, old.notIpo], ["Not a share; gives no ownership.", null]);
	assert.equal(target.link.href, "/markets/io-oai/");
	assert.equal(old.link, null);
	// The old contract gone from the snapshot: its class comes from the category the migration records.
	const input = pinnedInput(false, { migrations: [migration] });
	const snapshot = { ...input.snapshot, dexes: input.snapshot.dexes.map((dex) => ({ ...dex, markets: dex.markets.filter((market) => market.coin !== "xyz:TSM") })) };
	const gone = noticeView(viewContext(buildMarketCatalog({ ...input, snapshot })), "markets/xyz-tsm", "markets/io-oai").contracts[1];
	assert.deepEqual([gone.notReviewed !== null, gone.notShares, gone.notIpo], [true, "Not a share; gives no ownership.", null]);
	const asIndex = noticeView(viewContext(buildMarketCatalog({ ...input, snapshot, migrations: [{ ...migration, fromCategory: "indices" }] })), "markets/xyz-tsm", "markets/io-oai").contracts[1];
	assert.deepEqual([asIndex.notShares, asIndex.notIpo], [null, null]);
});

test("fromCategory may be left out while the old contract is listed, and only takes the snapshot's category codes", () => {
	// Review of 2026-11-29 (round 3): a record in the shape written before fromCategory existed (xyz:CL → xyz:BRENTOIL,
	// CL still listed) failed the build; "stock" passed the check and the notice lost R2.
	const config = (migrations) => findCatalogConfigProblems({ registry: MARKET_REGISTRY, batches: MARKET_BATCHES, migrations });
	const base = { on: "2026-11-20", sourceUrl: "https://docs.trade.xyz/x", readOn: "2026-11-20" };
	const legacy = { from: "xyz:CL", to: "xyz:BRENTOIL", ...base };
	assert.deepEqual(config([legacy]), []);
	const listed = pinnedCatalog(false, { migrations: [legacy] });
	assert.equal(listed.migrationOf("xyz:CL"), legacy);
	assert.equal(listed.byCoin.get("xyz:CL").migratedTo, "markets/xyz-brentoil");
	// Left out with the old contract still listed: the notice takes the snapshot's class (stocks: not shares).
	const tsm = { from: "xyz:TSM", to: "io:OAI", ...base };
	const old = noticeView(viewContext(pinnedCatalog(false, { migrations: [tsm] })), "markets/xyz-tsm", "markets/io-oai").contracts[1];
	assert.deepEqual([old.coin, old.notShares, old.notIpo], ["xyz:TSM", "Not a share; gives no ownership.", null]);
	// Left out, or null, once the old contract has left the snapshot: the build fails and says what to write (shared
	// contract §2, 2026-11-30; integration branch, third rework, D important 2: null used to pass and the notice lost R2).
	const input = pinnedInput(false, { migrations: [tsm] });
	const snapshot = { ...input.snapshot, dexes: input.snapshot.dexes.map((dex) => ({ ...dex, markets: dex.markets.filter((market) => market.coin !== "xyz:TSM") })) };
	assert.throws(() => buildMarketCatalog({ ...input, snapshot }), /migration xyz:TSM → io:OAI: xyz:TSM has left the snapshot and the migration's fromCategory is missing; write the old contract's category/);
	assert.doesNotThrow(() => buildMarketCatalog({ ...input, snapshot, migrations: [{ ...tsm, fromCategory: "stocks" }] }));
	assert.throws(() => buildMarketCatalog({ ...input, snapshot, migrations: [{ ...tsm, fromCategory: null }] }), /xyz:TSM has left the snapshot and the migration's fromCategory is null/);
	// Written: only a category code as the snapshot writes it, compared as it is.
	for (const category of ["stocks", "preipo", "indices", "commodities", "fx", "crypto", "rates", null]) {
		assert.deepEqual(config([{ ...tsm, fromCategory: category }]), [], String(category));
	}
	for (const category of ["stock", "Stocks", " stocks", "pre-ipo", "equity", "", 1, false]) {
		assert.match(config([{ ...tsm, fromCategory: category }]).join("\n"), /fromCategory .* is not a category code; write one of crypto, stocks, indices, commodities, fx, preipo, rates/, String(category));
		assert.throws(() => buildMarketCatalog({ ...input, snapshot, migrations: [{ ...tsm, fromCategory: category }] }), /is not a category code/);
	}
});

test("the rule checks hold the declaration sentences of all ten locales, equal to today's dictionaries; a locale without them is a problem, not a throw", () => {
	// When a reviewed translation replaces a sentence, markets-html-rules.mjs changes with it; this names which.
	const keys = {
		rowNotReviewed: "directory.rowNotReviewed",
		overviewNotShares: "overview.notShares",
		notShares: "whatItIs.notShares",
		rowNotShares: "directory.rowNotShares",
		notIpo: "whatItIs.notIpo",
		rowNotIpo: "directory.rowNotIpo",
		closedPricing: "howItWorks.closed",
	};
	assert.deepEqual(Object.keys(RULE_SENTENCES).sort(), [...LOCALE_CODES].sort());
	for (const locale of LOCALE_CODES) {
		const dictionary = marketsDictionary(locale);
		const fill = (text) => text.replaceAll("{brand}", BRAND_NAME);
		for (const [name, key] of Object.entries(keys)) assert.equal(RULE_SENTENCES[locale][name], fill(dictionary[key]), `${locale} ${name} (${key})`);
		for (const key of ["deployer.notReviewed", "deployer.notReviewedMany"]) {
			assert.ok(fill(dictionary[key]).endsWith(RULE_SENTENCES[locale].notReviewedTail), `${locale} ${key}`);
		}
	}
	// Review of 2026-11-29: an Arabic page threw "has no expected sentences for ar", which took the whole test down.
	const document = parseHtml('<main id="main" data-market-page="markets/btc" data-market-coin="BTC" data-cta-group><p>x</p></main>');
	const markets = marketFacts(testCatalogInput(false).snapshot.dexes);
	assert.deepEqual(allRuleProblems(document, { locale: "ar", markets }), []);
	assert.deepEqual(allRuleProblems(document, { locale: "xx", markets }), [
		"markets-html-rules.mjs has no expected sentences for xx; add them (copied from the markets dictionary) before rendering it",
	]);
});
