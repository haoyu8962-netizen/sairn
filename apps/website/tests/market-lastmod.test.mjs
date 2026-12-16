// A market page's dates through work package B's page registry (work package D acceptance 8; shared contract §6):
// the plan's fingerprint is the factsHash the release script compares with the ledger, so a volume change leaves the
// published page's modifiedAt (and the sitemap's lastmod, which takes modifiedAt, else publishedAt) as it was, and a
// change of the settlement, growth mode, fee scale or Q&A revision makes the next release update them. Writing
// modifiedAt is the release script's job (work package E), and the sitemap built from the registry is work package
// B's second step; `releaseRecord` and `lastmod` below restate those two rules of §6 so the chain is tested end to end
// on this branch. After the merge, the built sitemap assertion joins tests/built/.

import assert from "node:assert/strict";
import test from "node:test";
import { buildMarketCatalog } from "../src/lib/markets/catalog.ts";
import { pinnedInput } from "./market-test-input.mjs";
import { marketTitle } from "../src/lib/markets/views.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";

const NOW = new Date("2026-11-29T00:00:00Z");
const NEXT_RELEASE = "2026-11-30T06:00:00Z";
const COIN = "BTC";
const KEY = "markets/btc";
const FIRST = { publishedAt: "2026-11-21T06:00:00Z", modifiedAt: null };

function withListing(input, patch) {
	return {
		...input,
		snapshot: {
			...input.snapshot,
			dexes: input.snapshot.dexes.map((dex) => ({
				...dex,
				markets: dex.markets.map((market) => (market.coin === COIN ? { ...market, ...patch } : market)),
			})),
		},
	};
}

async function publish(input, ledger, mode) {
	const catalog = buildMarketCatalog(input);
	const provider = { id: "markets-under-test", pages: () => catalog.pages(NOW, marketTitle) };
	return resolvePublication({ providers: [provider], ledger, mode, now: NOW });
}

/** §6: the release script sets modifiedAt when the plan's fingerprint differs from the ledger's factsHash. */
function releaseRecord(record, planEntry, finalizedAt) {
	if (record.factsHash === planEntry.fingerprint) return record;
	return { ...record, factsHash: planEntry.fingerprint, modifiedAt: finalizedAt };
}

/** §6: the sitemap's lastmod is modifiedAt, else publishedAt. */
const lastmod = (page) => page.modifiedAt ?? page.publishedAt;

async function nextRelease(input, record) {
	const plan = (await publish(input, { [KEY]: { en: record } }, "plan")).plan(null);
	const entry = plan.pages.find((page) => page.key === KEY && page.locale === "en");
	assert.equal(entry.status, "live");
	const released = releaseRecord(record, entry, NEXT_RELEASE);
	const build = await publish(input, { [KEY]: { en: released } }, "build");
	return build.get(KEY, "en");
}

test("a volume change keeps factsHash, so the next release leaves modifiedAt and lastmod as they were", async () => {
	const input = pinnedInput(false);
	const record = { ...FIRST, factsHash: buildMarketCatalog(input).factsHash(COIN, "en") };
	const page = await nextRelease(withListing(input, { dayNtlVlm: "1" }), record);
	assert.equal(page.status, "live");
	assert.equal(page.modifiedAt, null);
	assert.equal(lastmod(page), FIRST.publishedAt);
});

test("a fee scale, growth mode, margin or size-decimals change makes the next release move modifiedAt and lastmod", async () => {
	const input = pinnedInput(false);
	const record = { ...FIRST, factsHash: buildMarketCatalog(input).factsHash(COIN, "en") };
	for (const patch of [{ onlyIsolated: true }, { growthMode: true }, { deployerFeeScale: "0.5" }, { szDecimals: 6 }]) {
		const page = await nextRelease(withListing(input, patch), record);
		assert.equal(page.status, "live", JSON.stringify(patch));
		assert.equal(page.publishedAt, FIRST.publishedAt, "the first release date stays");
		assert.equal(page.modifiedAt, NEXT_RELEASE, JSON.stringify(patch));
		assert.equal(lastmod(page), NEXT_RELEASE);
	}
});

test("a Q&A revision moves only its own locale's lastmod", async () => {
	const input = pinnedInput(false);
	const catalog = buildMarketCatalog(input);
	const record = { ...FIRST, factsHash: catalog.factsHash(COIN, "en") };
	const japaneseQa = {
		...input,
		qa: (coin, locale) =>
			coin === COIN && locale === "ja"
				? { market: coin, locale, revision: 2, rules: [], claims: [], items: [{ group: "g.what_is", anchor: "qa-ja", q: "Q", a: "A" }] }
				: null,
	};
	const page = await nextRelease(japaneseQa, record);
	assert.equal(page.modifiedAt, null, "the Japanese Q&A does not count on the English page");
});
