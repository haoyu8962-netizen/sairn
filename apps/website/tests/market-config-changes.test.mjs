// Legal configuration and data changes leave the market tests green (work package D, reviews of 2026-11-29). Each
// change is made in a copy of the website (market-config-copy.mjs), and there the market test files that assert
// states and the fixture build test (tests/market-pages-build.test.mjs) run; the Arabic release also builds the copy
// and runs the built-site test of the market pages (tests/built/markets.test.mjs).
//
// Every test makes the premise of its change itself, in the copy: a synthetic deployer's markets in a batch of their
// own (market-config-copy.mjs), then the change on top. The earlier versions picked the premise from the committed
// configuration (the first batch still closed to a locale, a batch 1 contract without a record, a category without
// featured markets), and failed on legal commits that took the pick away: BTC released in English, batch 1 opened for
// Arabic, every batch open for every locale, the three rates contracts or xyz:GME delisted (review of 2026-11-29,
// round 3). tests/market-config-states.test.mjs writes those commits into a copy and runs this file there.
//
// Before the tests read their expectations from the configuration and the snapshot, these changes also failed them:
// a category's last markets delisted (the directory test required a rates card), a Pre-IPO settlement date moved in
// deployers.ts (two tests required 2 Sep 2028), Arabic opened with a released page (the rule checks had sentences for
// en and ja only and threw), and a snapshot refresh that changes the featured markets' fee settings (the state tests
// read their rows unpinned).

import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	addMigration,
	addSyntheticBatch,
	BUILD_TEST,
	buildCopy,
	copyOfWebsite,
	DIST_TEST,
	delist,
	delistCategory,
	ensureDelisted,
	load,
	moveSettlementDates,
	openBatch,
	refreshFeatured,
	release,
	runTests,
	STATE_TESTS,
} from "./market-config-copy.mjs";

const CHANGES = {
	"a closed batch opens for English": async (website) => {
		const { batch } = await addSyntheticBatch(website, { categories: ["stocks", "commodities"] });
		await openBatch(website, batch, ["en"]);
	},
	"a batch opens for more locales on top of an opening already committed (en, then de, then ar and hi)": async (website) => {
		const { batch } = await addSyntheticBatch(website, { categories: ["indices"], locales: ["en"] });
		await openBatch(website, batch, ["de"]);
		await openBatch(website, batch, ["ar", "hi"]);
	},
	"a closed batch opens for every locale at once": async (website) => {
		const { LOCALE_CODES } = await load(website, "src/i18n/locales.ts");
		const { batch } = await addSyntheticBatch(website, { categories: ["fx"] });
		await openBatch(website, batch, [...LOCALE_CODES]);
	},
	"a migration is added between two listed contracts, without fromCategory (the shape written before it existed)": async (website) => {
		const { coins } = await addSyntheticBatch(website, { categories: ["commodities", "commodities"], locales: ["en"] });
		addMigration(website, coins[0], coins[1]);
	},
	"a migration is added on top of one already committed": async (website) => {
		const { coins } = await addSyntheticBatch(website, { categories: ["stocks", "stocks", "commodities", "commodities"], locales: ["en"] });
		addMigration(website, coins[0], coins[1], "stocks");
		addMigration(website, coins[2], coins[3]);
	},
	"a released contract converted into another leaves the snapshot, with fromCategory recorded": async (website) => {
		const { coins } = await addSyntheticBatch(website, { categories: ["stocks", "stocks"], locales: ["en"] });
		await release(website, coins);
		addMigration(website, coins[0], coins[1], "stocks");
		delist(website, [coins[0]]);
	},
	"a released, registered, non-featured market leaves the snapshot": async (website) => {
		const { coins } = await addSyntheticBatch(website, { categories: ["stocks"], locales: ["en"] });
		await release(website, coins);
		delist(website, coins);
	},
	"the non-featured contracts the state tests name are not in the snapshot (xyz:TSM, xyz:BABA)": (website) => ensureDelisted(website, ["xyz:TSM", "xyz:BABA"]),
	"every market of a category leaves the snapshot (rates, which holds no featured or Pre-IPO market)": async (website) => {
		const { FEATURED_MARKET_QUOTAS } = await load(website, "src/config/featured-markets.ts");
		// A featured market cannot be rates (FeaturedCategory), a Pre-IPO one is preipo: delisting rates is always legal.
		assert.ok(!("rates" in FEATURED_MARKET_QUOTAS));
		await addSyntheticBatch(website, { categories: ["rates", "rates"], locales: ["en"] });
		delistCategory(website, "rates");
	},
	"a Pre-IPO settlement date moves in deployers.ts (one month later, io:OAI to 2028-10-02)": async (website) => {
		await addSyntheticBatch(website, { categories: ["preipo"], locales: ["en"] });
		moveSettlementDates(website);
	},
	"a snapshot refresh changes the featured markets' fee settings, margin modes and size decimals": (website) => refreshFeatured(website),
	"a normal first release is written to the ledger": async (website) => {
		const { coins } = await addSyntheticBatch(website, { categories: ["indices"], locales: ["en"] });
		await release(website, coins);
	},
	"a second first release is written next to one already committed": async (website) => {
		const { coins } = await addSyntheticBatch(website, { categories: ["indices", "commodities"], locales: ["en"] });
		await release(website, [coins[0]]);
		await release(website, [coins[1]]);
	},
};

describe("the market tests pass after a legal change", { concurrency: 4 }, () => {
	for (const [name, change] of Object.entries(CHANGES)) {
		it(name, async () => {
			const { root, website } = copyOfWebsite();
			try {
				await change(website);
				await runTests(root, website, [...STATE_TESTS, BUILD_TEST]);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});
	}

	it("a batch opens for Arabic and its market is released in en and ar: the fixture build and the ordinary build", async () => {
		const { root, website } = copyOfWebsite();
		try {
			const { batch, coins } = await addSyntheticBatch(website, { categories: ["stocks"], locales: ["en"] });
			await openBatch(website, batch, ["ar"]);
			await release(website, coins, ["en", "ar"]);
			await runTests(root, website, [...STATE_TESTS, BUILD_TEST]);
			await buildCopy(root, website);
			const { marketSlug } = await load(website, "src/lib/publication/paths.ts");
			assert.ok(readdirSync(join(website, "dist/ar/markets")).includes(marketSlug(coins[0])), "the ordinary build has the Arabic market page");
			await runTests(root, website, [DIST_TEST]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
