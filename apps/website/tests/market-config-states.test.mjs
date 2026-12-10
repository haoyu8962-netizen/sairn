// The configuration-change tests and the state tests in the legal states the review of 2026-11-29 (round 3) reached
// from the committed configuration, where the earlier change tests failed: BTC released in English with Arabic still
// closed; batch 1 opened for Arabic with BTC released in en and ar; both batches open for all ten locales; the three
// rates contracts (para:10Y, para:30Y, para:2Y) and xyz:GME delisted. Each state is written into a copy of the
// website (market-config-copy.mjs) the way a reviewed commit would write it, and there the whole of
// tests/market-config-changes.test.mjs, the state tests and the fixture build test run and must pass, none skipped.
// Writing a state never fails because a commit has written it already: a record, an opening or a delisting that is
// there is kept.

import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { describe, it } from "node:test";
import { BUILD_TEST, CHANGES_TEST, copyOfWebsite, ensureDelisted, load, openBatch, openEverywhere, release, runTests, STATE_TESTS } from "./market-config-copy.mjs";

const DELISTED = ["para:10Y", "para:30Y", "para:2Y", "xyz:GME"];

/** Opens batch 1 for `locale` unless an opening already includes it. */
async function openBatchOne(website, locale) {
	const { MARKET_BATCHES } = await load(website, "src/config/market-batches.ts");
	const first = MARKET_BATCHES.find((batch) => batch.batch === 1);
	if (!first.openings.some((opening) => opening.locales.includes(locale))) await openBatch(website, 1, [locale]);
}

const STATES = {
	"BTC released in English, Arabic closed; the rates contracts and xyz:GME delisted": async (website) => {
		await release(website, ["BTC"], ["en"]);
		ensureDelisted(website, DELISTED);
	},
	"batch 1 open for Arabic, BTC released in en and ar": async (website) => {
		await openBatchOne(website, "ar");
		await release(website, ["BTC"], ["en", "ar"]);
	},
	"both batches open for all ten locales, BTC released in en and ar; the rates contracts and xyz:GME delisted": async (website) => {
		await openEverywhere(website, [1, 2]);
		await release(website, ["BTC"], ["en", "ar"]);
		ensureDelisted(website, DELISTED);
	},
};

describe("the change tests and the state tests hold in the legal states that failed them", { concurrency: 1 }, () => {
	for (const [name, write] of Object.entries(STATES)) {
		it(name, async () => {
			const { root, website } = copyOfWebsite();
			try {
				await write(website);
				const output = await runTests(root, website, [CHANGES_TEST, ...STATE_TESTS, BUILD_TEST]);
				assert.match(output, /✔ the market tests pass after a legal change/, "the change tests ran in this state");
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});
	}
});
