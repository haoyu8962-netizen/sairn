// The market templates in a real `astro build` with the fixture switch on (WEBSITE_FIXTURES=1), into a temporary
// directory; the repository's dist/ is not touched. Checks the generated market pages, directories and notices, the
// copy rules on every one of them, and that each rule check fails on a mutated page (work package D acceptance 1,
// 2, 6, 7, 9, 10 and 11). Astro's telemetry is off for this build; nothing leaves the machine.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { FIXTURE_COINS, FIXTURE_DEX, FIXTURE_SNAPSHOT_DEX } from "../src/lib/markets/fixtures.ts";
import { siteCatalogInput } from "../src/lib/markets/site-catalog.ts";
import { MARKET_STRUCTURE } from "../src/lib/markets/structure.ts";
import { distFile } from "../src/lib/publication/paths.ts";
import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { provider as bFixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { provider as marketFixtureProvider } from "../src/lib/publication/providers/markets-fixtures.ts";
import { provider as marketProvider } from "../src/lib/publication/providers/markets.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import { byName, findAll, hasAttr, normalizedText, parseHtml } from "./built/html.mjs";
import {
	allRuleProblems,
	closedPricingProblems,
	deployerProblems,
	leverageProblems,
	riskProblems,
	ruleSentences,
	sharesProblems,
} from "./markets-html-rules.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Inside the website's git-ignored .astro/: Astro writes its prerender bundle next to an outDir within the working
// directory and to the shared .astro/.prerender otherwise, where the plan builds of tests/publication-plan.test.mjs,
// which run at the same time, write theirs.
mkdirSync(join(WEBSITE_ROOT, ".astro"), { recursive: true });
const OUT = mkdtempSync(join(WEBSITE_ROOT, ".astro", "market-pages-"));
after(() => rmSync(OUT, { recursive: true, force: true }));

function build(outDir, env) {
	const script = `const { build } = await import("astro"); await build({ root: ${JSON.stringify(WEBSITE_ROOT)}, outDir: ${JSON.stringify(outDir)}, logLevel: "error" }); process.exit(0);`;
	const clean = { ...process.env };
	for (const name of ["WEBSITE_FIXTURES", "WEBSITE_PREFLIGHT", "WEBSITE_PUBLICATION_MODE", "NODE_TEST_CONTEXT"]) delete clean[name];
	const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
		cwd: WEBSITE_ROOT,
		env: { ...clean, ASTRO_TELEMETRY_DISABLED: "1", ...env },
		encoding: "utf8",
	});
	assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
}

build(OUT, { WEBSITE_FIXTURES: "1" });

const PUBLICATION = await resolvePublication({
	providers: [existingProvider, bFixtureProvider, homeProvider, marketProvider, marketFixtureProvider],
	ledger: {},
	mode: "build",
	fixtures: true,
});
const CATALOG = buildMarketCatalog(siteCatalogInput(true));
const DEPLOYERS = Object.fromEntries(CATALOG.deployers.map((deployer) => [deployer.dex, deployer.fullName]));
const OWN = PUBLICATION.generatedPages().filter(
	(page) => (page.type === "market" && CATALOG.byKey.has(page.key)) || (page.type === "derived" && page.key.startsWith("markets")),
);
const read = (path) => readFileSync(join(OUT, distFile(path)), "utf8");
const page = (path) => parseHtml(read(path));
const keyOf = (coin) => `markets/${coin.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
const pathOf = (coin, prefix = "") => `${prefix}/${keyOf(coin)}/`;

function mutate(path, from, to) {
	const html = read(path);
	assert.ok(html.includes(from), `${path} does not contain ${from}`);
	return parseHtml(html.replace(from, to));
}

test("every generated market page, notice and market directory page is built, and nothing else under /markets/", () => {
	assert.ok(OWN.length >= 15);
	for (const entry of OWN) assert.ok(existsSync(join(OUT, distFile(entry.path))), `${entry.path} is missing`);
	const built = listFiles(OUT)
		.map((file) => relative(OUT, file))
		.filter((file) => /(?:^|\/)markets\//.test(file) && file.endsWith(".html"));
	const expected = OWN.map((entry) => distFile(entry.path)).sort();
	assert.deepEqual(built.sort(), expected);
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.twin)))), false, "a market only its name and volume set apart has no page");
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.pending)))), false, "a pending page is not built");
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.gone)))), false, "a market gone from the snapshot is suppressed");
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.old, "/fr")))), false, "no notice where the target is unavailable");
	assert.equal(existsSync(join(OUT, distFile(pathOf(FIXTURE_COINS.oldWithdrawn)))), false, "no notice on a withdrawn old URL");
});

test("the copy rules hold on every built market page and directory page", () => {
	for (const entry of OWN) {
		if (entry.status === "notice") continue;
		const market = CATALOG.byKey.get(entry.key);
		const problems = allRuleProblems(page(entry.path), { locale: entry.locale, deployers: DEPLOYERS, name: market?.entry.name });
		assert.deepEqual(problems, [], entry.path);
	}
});

test("the stock page: deployer, own margin mode and fees, not shares, closed pricing, Q&A and a localized terminal link", () => {
	const document = page(pathOf(FIXTURE_COINS.stock));
	const main = findAll(document, byName("main"))[0];
	const text = normalizedText(main);
	const sentences = ruleSentences("en");
	assert.match(normalizedText(findAll(document, byName("h1"))[0]), /by Fixture Deployer$/);
	assert.ok(text.includes(`Fixture Deployer deploys and runs this market. ${sentences.notReviewed}`));
	const listing = FIXTURE_SNAPSHOT_DEX.markets.find((market) => market.coin === FIXTURE_COINS.stock);
	const isolated = findAll(main, (element) => element.attrs["data-fact"] === "Isolated margin only")[0];
	assert.match(normalizedText(isolated), listing.onlyIsolated ? /^Yes$/ : /^No$/);
	assert.ok(text.includes("$0.15625") && text.includes("$0.11875"), "taker and maker totals from scale 0.25 with growth mode");
	assert.ok(findAll(main, hasAttr("data-not-shares")).length >= 2);
	assert.equal(findAll(main, hasAttr("data-closed-pricing")).length, 1);
	assert.equal(findAll(main, hasAttr("data-not-ipo")).length, 0);
	const qa = findAll(main, (element) => element.attrs.id === "qa-fixture-what-is")[0];
	assert.equal(normalizedText(qa), "Fixture question (en) Fixture answer (en).");
	const jaMain = findAll(page(pathOf(FIXTURE_COINS.stock, "/ja")), byName("main"))[0];
	const jaLink = findAll(jaMain, (element) => element.name === "a" && /utm_source=website/.test(element.attrs.href ?? ""))[0];
	const url = new URL(jaLink.attrs.href);
	assert.equal(url.pathname, `/trade/${FIXTURE_COINS.stock}`);
	assert.deepEqual([url.searchParams.get("lang"), url.searchParams.get("utm_campaign")], ["ja", "ja_markets"]);
	const schemas = findAll(document, (element) => element.name === "script" && element.attrs.type === "application/ld+json").map(
		(script) => JSON.parse(script.children[0].value)["@type"],
	);
	assert.deepEqual(schemas, ["WebPage", "BreadcrumbList"], "no FAQPage for the Q&A");
	assert.ok(text.includes("Data as of"), "the snapshot time instead of a publication date");
	assert.doesNotMatch(text, /Published/);
});

test("the main-dex page has no deployer, not-shares or closed-pricing block; the Pre-IPO page adds its IPO and unit lines", () => {
	const main = findAll(page(pathOf(FIXTURE_COINS.main)), byName("main"))[0];
	for (const marker of ["data-not-reviewed", "data-not-shares", "data-closed-pricing", "data-not-ipo"]) {
		assert.equal(findAll(main, hasAttr(marker)).length, 0, marker);
	}
	assert.equal(findAll(main, (element) => element.attrs.id === "how-it-works").length, 0);
	assert.doesNotMatch(normalizedText(main), /Deployer/);
	const preIpo = findAll(page(pathOf(FIXTURE_COINS.preIpo)), byName("main"))[0];
	assert.equal(normalizedText(findAll(preIpo, hasAttr("data-not-ipo"))[0]), "It is not an IPO allocation, and it is cash-settled.");
	assert.match(normalizedText(findAll(preIpo, hasAttr("data-unit"))[0]), /implied valuation/);
	assert.match(normalizedText(findAll(preIpo, hasAttr("data-settlement"))[0]), /cash-settled/);
});

test("every answer's anchor exists on the built page and its block has content", () => {
	for (const entry of OWN.filter((candidate) => candidate.type === "market" && candidate.status === "live")) {
		const document = page(entry.path);
		assert.ok(entry.answers.length >= 3, entry.path);
		for (const answer of entry.answers) {
			const target = findAll(document, (element) => element.attrs.id === answer.anchor)[0];
			assert.ok(target, `${entry.path}: no #${answer.anchor}`);
			const heading = findAll(target, (element) => /^h[1-3]$/.test(element.name))[0];
			assert.ok(normalizedText(target).length > normalizedText(heading ?? target).length, `${entry.path}: #${answer.anchor} is empty`);
		}
	}
});

test("the migration notice: 200, noindex, a link to the new contract's page, listed as a notice, not indexable", () => {
	for (const locale of ["en", "ja"]) {
		const prefix = locale === "en" ? "" : `/${locale}`;
		const document = page(pathOf(FIXTURE_COINS.old, prefix));
		const robots = findAll(document, (element) => element.name === "meta" && element.attrs.name === "robots")[0];
		assert.match(robots.attrs.content, /\bnoindex\b/);
		assert.equal(findAll(document, (element) => element.name === "link" && element.attrs.rel === "canonical").length, 0);
		const target = findAll(document, hasAttr("data-notice-target"))[0];
		assert.equal(target.attrs.href, pathOf(FIXTURE_COINS.stock, prefix));
	}
	assert.equal(PUBLICATION.indexablePages().some((entry) => entry.key === keyOf(FIXTURE_COINS.old)), false);
	assert.deepEqual(
		PUBLICATION.notices().filter((entry) => entry.key === keyOf(FIXTURE_COINS.old)).map((entry) => entry.locale),
		["en", "ja"],
	);
});

test("the directory lists every listed market, links own pages and deep-links the rest into the terminal", () => {
	const document = page("/markets/");
	const rows = findAll(document, hasAttr("data-market-row"));
	const listed = [...MARKET_STRUCTURE.dexes.flatMap((dex) => dex.markets.map((market) => market.coin)), FIXTURE_COINS.main, ...FIXTURE_SNAPSHOT_DEX.markets.map((market) => market.coin)];
	assert.deepEqual(rows.map((row) => row.attrs["data-market-coin"]).sort(), [...listed].sort());
	for (const row of rows) {
		const coin = row.attrs["data-market-coin"];
		const link = findAll(row, byName("a"))[0];
		if (PUBLICATION.isGenerated(keyOf(coin), "en")) assert.equal(link.attrs.href, pathOf(coin), coin);
		else assert.equal(new URL(link.attrs.href).pathname, `/trade/${coin}`, coin);
	}
	const cards = findAll(document, hasAttr("data-category-card")).map((card) => card.attrs["data-category-card"]);
	assert.deepEqual(cards, ["crypto", "stocks", "indices", "commodities", "fx", "pre-ipo", "rates"]);
	const schemas = findAll(document, (element) => element.name === "script" && element.attrs.type === "application/ld+json").map(
		(script) => JSON.parse(script.children[0].value)["@type"],
	);
	assert.deepEqual(schemas, ["CollectionPage", "ItemList", "BreadcrumbList"]);
});

test("every number of the deployer comparison equals a recount of the snapshot", () => {
	const document = page("/markets/deployers/");
	const dexes = [...MARKET_STRUCTURE.dexes.filter((dex) => dex.dex !== ""), FIXTURE_SNAPSHOT_DEX];
	const rows = findAll(document, hasAttr("data-deployer-row"));
	assert.deepEqual(rows.map((row) => row.attrs["data-deployer-row"]), dexes.map((dex) => dex.dex));
	for (const row of rows) {
		const dex = dexes.find((entry) => entry.dex === row.attrs["data-deployer-row"]);
		const stat = (name) => normalizedText(findAll(row, (element) => element.attrs["data-stat"] === name)[0]);
		const total = dex.markets.length;
		const isolated = dex.markets.filter((market) => market.onlyIsolated).length;
		const growth = dex.markets.filter((market) => market.growthMode).length;
		const percent = (count) => `${((Math.round((count * 1000) / total) / 10).toFixed(1))}%`;
		assert.equal(stat("markets"), String(total), dex.dex);
		assert.equal(stat("isolated"), `${isolated} of ${total} (${percent(isolated)})`, dex.dex);
		assert.equal(stat("growth"), `${growth} of ${total} (${percent(growth)})`, dex.dex);
		const scales = new Map();
		for (const market of dex.markets) scales.set(market.deployerFeeScale, (scales.get(market.deployerFeeScale) ?? 0) + 1);
		for (const [scale, count] of scales) assert.ok(stat("scales").includes(`${scale ?? "none"}, multiplier`) && stat("scales").includes(`on ${count}`), `${dex.dex} ${scale}`);
		assert.ok(normalizedText(row).includes(dex.fullName));
	}
});

// Mutations: each rule check must fail on a page changed the way the rule forbids.
test("R1 fails without a HIP-3 row's deployer, or without the not-reviewed statement next to a named deployer", () => {
	const options = { locale: "en", deployers: DEPLOYERS };
	const row = `<td class="py-2 pe-4 text-fg-muted">Fixture Deployer</td>`;
	assert.match(deployerProblems(mutate("/markets/", row, `<td class="py-2 pe-4 text-fg-muted"></td>`), options).join("\n"), /row of fixturedex:\w+ does not name its deployer/);
	const sentence = ruleSentences("en").notReviewedMany;
	const group = read("/markets/");
	const groupStart = group.indexOf(`id="stocks-${FIXTURE_DEX}"`);
	const statement = group.indexOf(sentence, groupStart);
	assert.ok(groupStart > 0 && statement > groupStart);
	const withoutGroupStatement = parseHtml(group.slice(0, statement) + group.slice(statement + sentence.length));
	assert.match(deployerProblems(withoutGroupStatement, options).join("\n"), /names a deployer in a block without/);
	const card = group.indexOf('data-category-card="pre-ipo"');
	const cardStatement = group.indexOf(sentence, card);
	const withoutCardStatement = parseHtml(group.slice(0, cardStatement) + group.slice(cardStatement + sentence.length));
	assert.match(deployerProblems(withoutCardStatement, options).join("\n"), /names a deployer in a block without/);
	const stock = pathOf(FIXTURE_COINS.stock);
	const single = ruleSentences("en").notReviewed;
	const html = read(stock);
	const first = html.indexOf(single);
	assert.match(deployerProblems(parseHtml(html.slice(0, first) + html.slice(first + single.length)), options).join("\n"), /names a deployer in a block without/);
	assert.deepEqual(deployerProblems(page(stock), options), []);
});

test("R2 fails when not-shares moves out of the block that describes the contract", () => {
	const path = pathOf(FIXTURE_COINS.stock);
	const html = read(path);
	const notShares = ruleSentences("en").notShares;
	const marker = `<p data-not-shares class="mt-2 text-sm text-fg-muted">${notShares}</p>`;
	assert.ok(html.includes(marker));
	const moved = html.replace(marker, "").replace('<h2 id="fees-title"', `${marker}<h2 id="fees-title"`);
	assert.ok(moved.includes(marker), "the sentence now sits in the fee block");
	assert.match(sharesProblems(parseHtml(moved), { locale: "en", name: "Fixture Stock A" }).join("\n"), /what-it-is does not say/);
	const preIpo = pathOf(FIXTURE_COINS.preIpo);
	const withoutIpo = mutate(preIpo, "It is not an IPO allocation, and it is cash-settled.", "");
	assert.match(sharesProblems(withoutIpo, { locale: "en", name: "Fixture Pre-IPO Company" }).join("\n"), /not an IPO allocation/);
});

test("R4 fails on a 24/7 claim without the closed-market note in its block; R5 on a leverage multiple; R6 without the risk sentence", () => {
	const path = pathOf(FIXTURE_COINS.stock);
	const claim = mutate(path, "What a $1,000 order on this market costs", "Trade 24/7. What a $1,000 order on this market costs");
	assert.match(closedPricingProblems(claim, { locale: "en" }).join("\n"), /R4/);
	assert.deepEqual(closedPricingProblems(page(path), { locale: "en" }), []);
	const leverage = mutate(path, "What a $1,000 order on this market costs", "Trade with 20x leverage. What a $1,000 order on this market costs");
	assert.match(leverageProblems(leverage).join("\n"), /R5: "20x"/);
	assert.match(leverageProblems(mutate(path, "Contract facts", "Contract facts with cross margin")).join("\n"), /R5/);
	assert.deepEqual(leverageProblems(page(path)), []);
	const risk = ruleSentences("en").risk;
	assert.match(riskProblems(mutate(path, risk, ""), { locale: "en" }).join("\n"), /no risk sentence/);
	assert.match(riskProblems(mutate("/markets/", risk, ""), { locale: "en" }).join("\n"), /no risk sentence/);
	assert.match(riskProblems(mutate(path, "data-cta-group", "data-cta-gone"), { locale: "en" }).join("\n"), /outside any \[data-cta-group\]/);
});

test("R10 fails when a market template writes a dex-prefixed contract code by hand", () => {
	const root = mkdtempSync(join(tmpdir(), "market-r10-"));
	try {
		const website = join(root, "apps/website");
		cpSync(join(WEBSITE_ROOT, "src"), join(website, "src"), { recursive: true });
		mkdirSync(join(website, "tests"), { recursive: true });
		cpSync(join(WEBSITE_ROOT, "tests/copy-contract.test.mjs"), join(website, "tests/copy-contract.test.mjs"));
		mkdirSync(join(root, "brand"), { recursive: true });
		cpSync(join(WEBSITE_ROOT, "../../brand/brand.json"), join(root, "brand/brand.json"));
		mkdirSync(join(root, "apps/terminal/src/config"), { recursive: true });
		cpSync(join(WEBSITE_ROOT, "../terminal/src/config/hyperliquid.ts"), join(root, "apps/terminal/src/config/hyperliquid.ts"));
		// Without NODE_TEST_CONTEXT, which would make the inner run report to this one instead of exiting with its result.
		const env = { ...process.env };
		delete env.NODE_TEST_CONTEXT;
		const run = () =>
			spawnSync(process.execPath, ["--test", "--test-name-pattern=R10", join(website, "tests/copy-contract.test.mjs")], {
				encoding: "utf8",
				env,
			});
		assert.equal(run().status, 0, "the copied tree passes R10 before the mutation");
		const template = join(website, "src/components/markets/MarketPage.astro");
		writeFileSync(template, readFileSync(template, "utf8").replace("<MarketQa", "<p>xyz:TSM</p>\n\t<MarketQa"));
		const mutated = run();
		assert.notEqual(mutated.status, 0);
		assert.match(mutated.stdout, /src\/components\/markets\/MarketPage\.astro: \\?"xyz:T/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

function listFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}
