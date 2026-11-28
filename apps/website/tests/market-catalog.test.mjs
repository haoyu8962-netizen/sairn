// The market registry, the batch configuration and the market catalog (work package D deliverables 1, 2, 3, 6, 9
// and 13): the registry's sources and batches, the single-page conditions, the blocks each contract class renders,
// the intents and answers, factsHash, slugs, and the view of xyz:TSM, BTC and a Pre-IPO fixture.

import assert from "node:assert/strict";
import test from "node:test";
import { FEATURED_MARKETS } from "../src/config/featured-markets.ts";
import { MARKET_BATCHES } from "../src/config/market-batches.ts";
import { MARKET_MIGRATIONS } from "../src/config/market-migrations.ts";
import { MAIN_DEX_SOURCE, MARKET_REGISTRY } from "../src/config/market-registry.ts";
import { LOCALE_CODES } from "../src/i18n/locales.ts";
import { buildMarketCatalog, findCatalogConfigProblems, marketSignature } from "../src/lib/markets/catalog.ts";
import { computeFeeExample, formatUsd } from "../src/lib/markets/fee-example.ts";
import { FIXTURE_COINS } from "../src/lib/markets/fixtures.ts";
import { declaredIntents, MARKET_CLASSES, MARKET_TEMPLATE_INTENTS } from "../src/lib/markets/intents.ts";
import { siteCatalogInput } from "../src/lib/markets/site-catalog.ts";
import { MARKET_STRUCTURE } from "../src/lib/markets/structure.ts";
import { marketPageView } from "../src/lib/markets/views.ts";
import { BRAND_NAME } from "../src/config/brand.ts";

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

/** The site catalog with batch 2 also open for English: the batch 2 preview of the delivery notes. */
function batchTwoOpen(fixtures = false) {
	const input = siteCatalogInput(fixtures);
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

test("batch 1 is FEATURED_MARKETS in config order, reused, and only batch 1 is open, for English only", () => {
	const batchOne = MARKET_REGISTRY.filter((entry) => entry.batch === 1);
	assert.deepEqual(batchOne.map((entry) => entry.coin), FEATURED_MARKETS.map((market) => market.coin));
	for (const entry of batchOne) {
		assert.equal(entry.name, FEATURED_MARKETS.find((market) => market.coin === entry.coin).name);
	}
	assert.deepEqual(MARKET_BATCHES.map((batch) => batch.batch), [1, 2]);
	assert.deepEqual(MARKET_BATCHES.find((batch) => batch.batch === 1).openings.flatMap((opening) => opening.locales), ["en"]);
	assert.deepEqual(MARKET_BATCHES.find((batch) => batch.batch === 2).openings, []);
	for (const opening of MARKET_BATCHES.flatMap((batch) => batch.openings)) assert.ok(opening.basis.length > 20);
	assert.deepEqual(MARKET_MIGRATIONS, []);
	assert.deepEqual(findCatalogConfigProblems({ registry: MARKET_REGISTRY, batches: MARKET_BATCHES, migrations: MARKET_MIGRATIONS }), []);
});

test("every registered name and referent comes from an allowed documentation host or the main-dex asset name", () => {
	for (const entry of MARKET_REGISTRY) {
		const sources = [entry.sourceUrl, ...(entry.termsSourceUrls ?? [])];
		for (const source of sources) {
			if (source === MAIN_DEX_SOURCE) {
				assert.ok(!entry.coin.includes(":"), `${entry.coin}: only main-dex perps use the asset name`);
				continue;
			}
			assert.ok(ALLOWED_SOURCE_HOSTS.includes(new URL(source).host), `${entry.coin}: ${source}`);
		}
		assert.match(entry.readOn, /^\d{4}-\d{2}-\d{2}$/);
		assert.ok(entry.name.trim() && entry.referent.trim(), entry.coin);
		assert.doesNotMatch(`${entry.name} ${entry.referent}`, R12_BRANDS, `${entry.coin} names a brand of R12`);
		assert.ok(MARKET_STRUCTURE.dexes.some((dex) => dex.markets.some((market) => market.coin === entry.coin)), `${entry.coin} is listed`);
	}
	for (const left of ["xyz:SOXL", "io:TCNT", "io:XIAOMI"]) {
		assert.equal(MARKET_REGISTRY.some((entry) => entry.coin === left), false, `${left} stays unregistered (delivery notes)`);
	}
});

test("a Pre-IPO contract needs its unit and its settlement; io:ANTH has neither and gets no page", () => {
	const catalog = buildMarketCatalog(siteCatalogInput(false));
	const oai = catalog.byCoin.get("io:OAI");
	assert.ok(oai.entry.unit && oai.entry.settlement);
	assert.equal(catalog.eligibility("io:OAI", "en", NOW).eligible, true);
	const anth = catalog.byCoin.get("io:ANTH");
	assert.deepEqual(anth.missingFacts, ["unit", "settlement"]);
	assert.deepEqual(catalog.eligibility("io:ANTH", "en", NOW), { eligible: false, reason: "market-ineligible", batchOpen: true, qa: null });
});

test("a market that differs from an earlier one only in name and volume gets no page, unless it has Q&A of its own", () => {
	const catalog = buildMarketCatalog(siteCatalogInput(true));
	const twin = catalog.byCoin.get(FIXTURE_COINS.twin);
	assert.equal(twin.sameAs, FIXTURE_COINS.stock);
	assert.equal(marketSignature(twin.entry, twin.listing), marketSignature(catalog.byCoin.get(FIXTURE_COINS.stock).entry, catalog.byCoin.get(FIXTURE_COINS.stock).listing));
	assert.equal(catalog.eligibility(FIXTURE_COINS.twin, "en", NOW).reason, "market-ineligible");
	assert.equal(catalog.eligibility(FIXTURE_COINS.stock, "en", NOW).eligible, true);
	assert.ok(catalog.listed.some((market) => market.coin === FIXTURE_COINS.twin), "it still has its directory row");
	const input = siteCatalogInput(true);
	const withQa = buildMarketCatalog({
		...input,
		qa: (coin, locale) =>
			coin === FIXTURE_COINS.twin && locale === "en"
				? { market: coin, locale, revision: 1, rules: [], claims: [], items: [{ group: "g.head", anchor: "qa-twin", q: "Q", a: "A" }] }
				: input.qa(coin, locale),
	});
	assert.equal(withQa.eligibility(FIXTURE_COINS.twin, "en", NOW).eligible, true, "its own Q&A makes the page differ");
	assert.equal(withQa.eligibility(FIXTURE_COINS.twin, "ja", NOW).eligible, false, "but only in the locale that has it");
	// The real registry: ETH matches BTC, xyz:BRENTOIL matches xyz:CL.
	const real = buildMarketCatalog(siteCatalogInput(false));
	assert.equal(real.byCoin.get("ETH").sameAs, "BTC");
	assert.equal(real.byCoin.get("xyz:BRENTOIL").sameAs, "xyz:CL");
});

test("the single-page conditions: a missing snapshot row, missing facts, an unsourced name or a closed batch", () => {
	const input = siteCatalogInput(false);
	const tsm = MARKET_REGISTRY.find((entry) => entry.coin === "xyz:TSM");
	const catalog = buildMarketCatalog({
		...input,
		registry: [
			...input.registry.filter((entry) => entry.coin !== "xyz:TSM"),
			{ ...tsm, sourceUrl: "not a url" },
			{ coin: "xyz:NOTLISTED", name: "Gone", referent: "x", sourceUrl: "https://docs.trade.xyz/x", readOn: "2026-11-28", batch: 2 },
			{ coin: "io:EWY", name: "No category", referent: "x", sourceUrl: "https://docs.entropy.io/x", readOn: "2026-11-28", unit: "u", batch: 1 },
		],
	});
	assert.equal(catalog.eligibility("xyz:TSM", "en", NOW).reason, "market-ineligible");
	assert.deepEqual(catalog.byCoin.get("xyz:TSM").registrationProblems, ["sourceUrl"]);
	assert.equal(catalog.eligibility("xyz:NOTLISTED", "en", NOW).reason, "market-missing");
	assert.deepEqual(catalog.byCoin.get("io:EWY").missingFacts, ["category"]);
	assert.equal(catalog.eligibility("io:EWY", "en", NOW).reason, "market-ineligible");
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
	assert.throws(() => buildMarketCatalog({ ...siteCatalogInput(false), registry: [...MARKET_REGISTRY, entry("xyz-tsm")] }), /share the slug xyz-tsm/);
	assert.match(
		findCatalogConfigProblems({ registry: [], batches: [{ batch: 1, scope: "x", openings: [{ locales: ["xx"], on: "2026-11-01", basis: "" }] }], migrations: [] }).join("\n"),
		/needs its basis[\s\S]*unknown locale xx/,
	);
});

test("a Pre-IPO contract that leaves the snapshot or changes category fails the build instead of being suppressed", () => {
	const input = siteCatalogInput(false);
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
	const catalog = buildMarketCatalog(siteCatalogInput(true));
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

test("factsHash: volume does not count; settlement, growth mode, fee scale and this locale's Q&A revision do", () => {
	const input = siteCatalogInput(true);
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
	assert.notEqual(
		hash({ registry: input.registry.map((entry) => (entry.coin === coin ? { ...entry, settlement: "Cash-settled" } : entry)) }),
		original,
	);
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
	// Without any Q&A the revision counts as null, as on every real page today.
	assert.equal(buildMarketCatalog(siteCatalogInput(false)).byCoin.get("xyz:SKHX") !== undefined, true);
});

test("xyz:TSM: the deployer's full name and the not-reviewed statement, its own margin mode and fees, not shares, closed pricing", () => {
	const catalog = batchTwoOpen();
	const view = marketPageView(viewContext(catalog), "xyz:TSM");
	const listing = MARKET_STRUCTURE.dexes.find((dex) => dex.dex === "xyz").markets.find((market) => market.coin === "xyz:TSM");
	assert.equal(view.title, "TSMC perpetual (xyz:TSM) by XYZ");
	assert.equal(view.notReviewed, `XYZ deploys and runs this market. ${BRAND_NAME} is the interface and does not review these markets.`);
	assert.equal(view.facts.find((fact) => fact.label === "Isolated margin only").value, listing.onlyIsolated ? "Yes" : "No");
	const own = computeFeeExample({ hip3: true, growthMode: listing.growthMode, deployerFeeScale: listing.deployerFeeScale });
	const total = view.fees.rows.find((row) => row.total);
	assert.deepEqual([total.taker, total.maker], [formatUsd(own.rows[0].totalFee), formatUsd(own.rows[1].totalFee)]);
	assert.deepEqual([total.taker, total.maker], ["$0.19", "$0.13"], "growth mode on, scale 1.0 in the 2026-11-28 snapshot");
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
	const view = marketPageView(viewContext(buildMarketCatalog(siteCatalogInput(false))), "BTC");
	assert.equal(view.deployer, null);
	assert.equal(view.notReviewed, null);
	assert.equal(view.overviewNotShares, null);
	assert.equal(view.whatItIs.notShares, null);
	assert.equal(view.howItWorks.closed, null);
	assert.equal(view.blocks.terms || view.blocks.closedPricing, false, "no how-it-works section at all");
	assert.equal(view.facts.some((fact) => fact.label === "Deployer"), false);
	assert.equal(view.fees.rows.length, 5, "base rate, protocol rate, protocol fee, builder fee and total; no HIP-3 factors");
	assert.equal(view.fees.hip3Note, null);
});

test("a Pre-IPO contract adds not-an-IPO-allocation, cash settlement and the unit next to the price", () => {
	const view = marketPageView(viewContext(buildMarketCatalog(siteCatalogInput(true))), FIXTURE_COINS.preIpo);
	assert.equal(view.whatItIs.notIpo, "It is not an IPO allocation, and it is cash-settled.");
	assert.ok(view.whatItIs.notShares);
	assert.match(view.howItWorks.unit, /implied valuation/);
	assert.match(view.howItWorks.settlement, /cash-settled/);
	assert.equal(view.howItWorks.closed, null, "Pre-IPO pricing follows the deployer's documentation: no closed-market note");
	const real = marketPageView(viewContext(buildMarketCatalog(siteCatalogInput(false))), "io:OAI");
	assert.match(real.howItWorks.unit, /US\$1 billion/);
	assert.ok(real.howItWorks.sourceUrls.every((url) => url.startsWith("https://docs.entropy.io/")));
});

test("the provider reports every registered contract in every locale, with coin, intents and batchOpen", () => {
	const catalog = buildMarketCatalog(siteCatalogInput(false));
	const pages = catalog.pages(NOW, () => "t");
	assert.equal(pages.length, MARKET_REGISTRY.length * LOCALE_CODES.length);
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
