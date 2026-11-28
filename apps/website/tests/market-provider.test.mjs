// The market providers through work package B's page registry (shared contract §2, §3, §7): batches and first
// releases, withdrawn-only records, a batch closed under a published page, unregistered contracts, the directory
// pages, the migration notices and the fixture statuses, in plan and build mode.

import assert from "node:assert/strict";
import test from "node:test";
import { FIXTURE_COINS } from "../src/lib/markets/fixtures.ts";
import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { provider as marketFixtureProvider } from "../src/lib/publication/providers/markets-fixtures.ts";
import { provider as marketProvider } from "../src/lib/publication/providers/markets.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";

const NOW = new Date("2026-11-29T00:00:00Z");
const PROVIDERS = [existingProvider, homeProvider, marketProvider, marketFixtureProvider];
const RECORD = { publishedAt: "2026-11-21T06:00:00Z", factsHash: "ab12", modifiedAt: null };
const resolve = (mode, { ledger = {}, fixtures = false } = {}) =>
	resolvePublication({ providers: PROVIDERS, ledger, mode, now: NOW, fixtures });
const state = (publication, key, locale) => {
	const page = publication.get(key, locale);
	return page ? [page.status, page.reason] : undefined;
};

test("without a ledger record an eligible market page is pending in the plan and not built; with one it is live", async () => {
	const plan = await resolve("plan");
	assert.deepEqual(state(plan, "markets/btc", "en"), ["pending", null]);
	assert.deepEqual(state(plan, "markets/eth", "en"), ["ineligible", "market-ineligible"]);
	assert.deepEqual(state(plan, "markets/xyz-tsm", "en"), ["ineligible", "batch-closed"]);
	assert.deepEqual(state(plan, "markets/btc", "ja"), ["ineligible", "batch-closed"]);
	assert.deepEqual(state(plan, "markets/io-anth", "en"), ["ineligible", "market-ineligible"]);
	assert.equal(plan.pages.some((page) => page.key.includes("fixture")), false, "no fixture page without the switch");
	const entry = plan.plan(null).pages.find((page) => page.key === "markets/btc" && page.locale === "en");
	assert.deepEqual([entry.coin, entry.intents, entry.revision], ["BTC", ["head", "what_is", "fees"], null]);
	assert.match(entry.fingerprint, /^[0-9a-f]{64}$/);
	assert.equal(entry.answers, undefined, "the plan carries no answers");
	assert.deepEqual(state(plan, "markets", "en"), ["live", null], "the directory has a pending child in the plan");
	assert.deepEqual(state(plan, "markets/category/crypto", "en"), ["live", null]);

	const build = await resolve("build");
	assert.equal(build.isGenerated("markets/btc", "en"), false);
	assert.deepEqual(state(build, "markets", "en"), ["suppressed", "no-children"]);

	const published = await resolve("build", { ledger: { "markets/btc": { en: RECORD } } });
	assert.deepEqual(state(published, "markets/btc", "en"), ["live", null]);
	assert.equal(published.isGenerated("markets", "en"), true);
	assert.equal(published.isGenerated("markets/category/crypto", "en"), true);
	assert.equal(published.isGenerated("markets/category/stocks", "en"), false);
	assert.equal(published.isGenerated("markets/deployers", "en"), false, "the deployer comparison counts HIP-3 pages only");
	assert.equal(published.isGenerated("markets", "ja"), false);
	assert.deepEqual(published.get("markets/btc", "en").answers.map((answer) => answer.anchor), ["overview", "what-it-is", "fees"]);
});

test("a record with only withdrawn is withdrawn, not pending, and no directory's child", async () => {
	const plan = await resolve("plan", { ledger: { "markets/xyz-skhx": { en: { withdrawn: "2026-11-25T06:00:00Z" } } } });
	assert.deepEqual(state(plan, "markets/xyz-skhx", "en"), ["withdrawn", "withdrawn"]);
	assert.equal(plan.isGenerated("markets/deployers/xyz", "en"), true, "other XYZ pages are pending");
});

test("closing the batch of a published page fails the plan and the build", async () => {
	for (const mode of ["plan", "build"]) {
		await assert.rejects(resolve(mode, { ledger: { "markets/xyz-tsm": { en: RECORD } } }), /batch is closed for en/);
		await assert.rejects(resolve(mode, { ledger: { "markets/btc": { ja: RECORD } } }), /batch is closed for ja/);
	}
});

test("a contract that is not in the registry gets no page; its ledger record is unpaired", async () => {
	const publication = await resolve("build", { ledger: { "markets/xyz-baba": { en: RECORD }, "markets/xyz-unknown": { en: RECORD } } }).catch(
		(error) => error,
	);
	assert.match(String(publication), /xyz-baba en was published, but its batch is closed/, "xyz:BABA is registered in batch 2");
	const unregistered = await resolve("build", { ledger: { "markets/xyz-unknown": { en: RECORD } } });
	assert.equal(unregistered.get("markets/xyz-unknown", "en"), undefined);
	assert.deepEqual(unregistered.unpairedLedgerRecords(), [{ key: "markets/xyz-unknown", locale: "en" }]);
});

test("the fixture markets resolve to every market status in both modes", async () => {
	const fixturePlan = await resolve("plan", { fixtures: true });
	const fixtureBuild = await resolve("build", { fixtures: true });
	const keyOf = (coin) => `markets/${coin.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
	const expectations = [
		[FIXTURE_COINS.stock, "en", ["live", null], ["live", null]],
		[FIXTURE_COINS.stock, "ja", ["live", null], ["live", null]],
		[FIXTURE_COINS.stock, "ko", ["pending", null], ["pending", null]],
		[FIXTURE_COINS.stock, "fr", ["ineligible", "batch-closed"], ["ineligible", "batch-closed"]],
		[FIXTURE_COINS.twin, "en", ["ineligible", "market-ineligible"], ["ineligible", "market-ineligible"]],
		[FIXTURE_COINS.gone, "en", ["suppressed", "market-missing"], ["suppressed", "market-missing"]],
		[FIXTURE_COINS.pending, "en", ["pending", null], ["pending", null]],
		[FIXTURE_COINS.withdrawn, "en", ["withdrawn", "withdrawn"], ["withdrawn", "withdrawn"]],
		[FIXTURE_COINS.closed, "en", ["ineligible", "batch-closed"], ["ineligible", "batch-closed"]],
		[FIXTURE_COINS.old, "en", ["notice", null], ["notice", null]],
		[FIXTURE_COINS.old, "ja", ["notice", null], ["notice", null]],
		[FIXTURE_COINS.old, "ko", ["notice", null], ["suppressed", "migration-target-unavailable"]],
		[FIXTURE_COINS.old, "fr", ["suppressed", "migration-target-unavailable"], ["suppressed", "migration-target-unavailable"]],
		[FIXTURE_COINS.old, "zh-Hant", ["ineligible", "migration-never-published"], ["ineligible", "migration-never-published"]],
		[FIXTURE_COINS.oldWithdrawn, "en", ["withdrawn", "withdrawn"], ["withdrawn", "withdrawn"]],
		[FIXTURE_COINS.oldWithdrawn, "ja", ["suppressed", "english-unavailable"], ["suppressed", "english-unavailable"]],
	];
	for (const [coin, locale, plan, build] of expectations) {
		assert.deepEqual(state(fixturePlan, keyOf(coin), locale), plan, `${coin} ${locale} plan`);
		assert.deepEqual(state(fixtureBuild, keyOf(coin), locale), build, `${coin} ${locale} build`);
	}
	const notice = fixturePlan.plan(null).pages.find((page) => page.key === keyOf(FIXTURE_COINS.old) && page.locale === "en");
	assert.deepEqual([notice.status, notice.indexable, notice.target], ["notice", false, keyOf(FIXTURE_COINS.stock)]);
	assert.deepEqual(
		fixtureBuild.notices().map((entry) => [entry.key, entry.locale, entry.target]),
		[
			[keyOf(FIXTURE_COINS.old), "en", keyOf(FIXTURE_COINS.stock)],
			[keyOf(FIXTURE_COINS.old), "ja", keyOf(FIXTURE_COINS.stock)],
		],
	);
	assert.equal(fixtureBuild.indexablePages().some((page) => page.status === "notice"), false, "notices are not indexable");
	assert.deepEqual(
		fixtureBuild.excluded().filter((entry) => entry.key === keyOf(FIXTURE_COINS.old)),
		[
			{ key: keyOf(FIXTURE_COINS.old), locale: "fr", reason: "migration-target-unavailable" },
			{ key: keyOf(FIXTURE_COINS.old), locale: "ko", reason: "migration-target-unavailable" },
		],
	);
	assert.ok(fixtureBuild.excluded().some((entry) => entry.key === keyOf(FIXTURE_COINS.gone) && entry.reason === "market-missing"));
	assert.deepEqual(fixtureBuild.generatedLocales("markets/deployers/fixturedex"), ["en", "ja"]);
	assert.deepEqual(fixtureBuild.unpairedLedgerRecords(), []);
});
