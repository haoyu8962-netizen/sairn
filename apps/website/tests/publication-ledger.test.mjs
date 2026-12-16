// Reading the publish ledger (shared contract §6).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
	ledgerRecord,
	ledgerTypeOfKey,
	mergeLedgers,
	parseLedger,
	preflightEnabled,
	readLedger,
} from "../src/lib/publication/ledger.ts";

const LEDGER_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../src/data/publish-ledger.json");
const AT = "2026-12-03T06:04:11Z";
const article = { publishedAt: AT, revision: 1, valuesHash: "71ab", modifiedAt: null };
const market = { publishedAt: AT, factsHash: "9f2c", modifiedAt: null };

test("the committed ledger passes the ledger's own checks, whatever the release script has written into it", () => {
	// Only the format is pinned: the skeleton commits {}, and the release script (work package E) adds records later.
	const ledger = readLedger(LEDGER_PATH, { preflight: preflightEnabled() });
	assert.deepEqual(ledger, JSON.parse(readFileSync(LEDGER_PATH, "utf8")));
});

test("well-formed records of every ledger type pass", () => {
	const ledger = {
		"learn/what-are-hip-3-markets": {
			en: { ...article, revisionAt: AT },
			"zh-Hans": { ...article, modifiedAt: "2026-12-05T01:00:00Z" },
		},
		"glossary/funding-rate": { ja: { ...article, withdrawn: AT } },
		"markets/xyz-tsm": { en: market, ko: { ...market, withdrawn: AT } },
		"markets/xyz-old": { en: { withdrawn: AT } },
	};
	assert.equal(parseLedger(ledger), ledger);
	const leapDay = { "markets/xyz-tsm": { en: { ...market, publishedAt: "2028-02-29T23:59:59Z" } } };
	assert.equal(parseLedger(leapDay), leapDay, "a leap day exists");
	assert.deepEqual(ledgerRecord(ledger, "markets/xyz-old", "en"), { withdrawn: AT });
	assert.equal(ledgerRecord(ledger, "markets/xyz-old", "ja"), null);
	assert.equal(ledgerRecord(ledger, "learn/missing", "en"), null);
});

test("keys map to their ledger type, and other keys have no ledger", () => {
	assert.equal(ledgerTypeOfKey("learn/a-b"), "learn");
	assert.equal(ledgerTypeOfKey("glossary/funding-rate"), "glossary");
	assert.equal(ledgerTypeOfKey("markets/xyz-tsm"), "market");
	for (const key of ["home", "learn", "markets", "markets/category/stocks", "markets/deployers", "markets/category", "learn/A", "learn/a_b", "terms"]) {
		assert.equal(ledgerTypeOfKey(key), null, key);
	}
});

test("malformed ledgers fail with the page, the locale and the problem", () => {
	const cases = [
		[[], /top level must be an object/],
		[{ terms: { en: article } }, /terms: not a learn\/, glossary\/ or markets\/ page key/],
		[{ "markets/deployers": { en: market } }, /markets\/deployers: not a learn\/, glossary\/ or markets\/ page key/],
		[{ "learn/x": {} }, /learn\/x: must map at least one locale/],
		[{ "learn/x": { pt: article } }, /unknown locale "pt"/],
		[{ "learn/x": { en: { ...article, publishedAt: "2026-12-03" } } }, /learn\/x en: publishedAt must be a UTC timestamp/],
		[{ "learn/x": { en: { ...article, publishedAt: "2026-12-03T06:04:11+08:00" } } }, /publishedAt must be a UTC timestamp/],
		[{ "learn/x": { en: { ...article, revision: 0 } } }, /revision must be an integer from 1/],
		[{ "learn/x": { en: { ...article, valuesHash: "71AB" } } }, /valuesHash must be lowercase hex/],
		[{ "learn/x": { en: { ...article, factsHash: "9f2c" } } }, /unknown field "factsHash"/],
		[{ "learn/x": { ja: { ...article, revisionAt: AT } } }, /revisionAt is a UTC timestamp on English records only/],
		[{ "learn/x": { en: { withdrawn: AT } } }, /publishedAt is missing/],
		[{ "markets/x": { en: { withdrawn: AT, factsHash: "9f2c" } } }, /holds only withdrawn/],
		[{ "markets/x": { en: { ...market, revision: 1 } } }, /unknown field "revision"/],
		[{ "markets/x": { en: { ...market, modifiedAt: "yesterday" } } }, /modifiedAt must be null or a UTC timestamp/],
		[{ "markets/x": { en: { ...market, withdrawn: true } } }, /withdrawn must be a UTC timestamp/],
		// Dates and times that do not exist, which Date.parse rolls over instead of rejecting.
		[{ "learn/x": { en: { ...article, publishedAt: "2026-02-30T00:00:00Z" } } }, /publishedAt must be a UTC timestamp/],
		[{ "learn/x": { en: { ...article, publishedAt: "2027-02-29T00:00:00Z" } } }, /publishedAt must be a UTC timestamp/],
		[{ "markets/x": { en: { ...market, modifiedAt: "2026-04-31T06:00:00Z" } } }, /modifiedAt must be null or a UTC timestamp/],
		[{ "markets/x": { en: { withdrawn: "2026-12-03T24:00:00Z" } } }, /withdrawn must be a UTC timestamp/],
		[{ "learn/x": { en: { ...article, revisionAt: "2026-11-31T06:04:11Z" } } }, /revisionAt is a UTC timestamp/],
	];
	for (const [ledger, message] of cases) assert.throws(() => parseLedger(ledger), message, JSON.stringify(ledger));
});

test("provisional records pass only with the preflight switch, and the switch is exactly WEBSITE_PREFLIGHT=1", () => {
	const ledger = { "learn/x": { en: { ...article, provisional: true } } };
	assert.throws(() => parseLedger(ledger), /provisional records are accepted only with WEBSITE_PREFLIGHT=1/);
	assert.equal(parseLedger(ledger, { preflight: true }), ledger);
	assert.throws(() => parseLedger({ "learn/x": { en: { ...article, provisional: false } } }, { preflight: true }), /only be true/);
	assert.equal(preflightEnabled({ WEBSITE_PREFLIGHT: "1" }), true);
	for (const value of [undefined, "", "0", "true", "yes", " 1"]) {
		assert.equal(preflightEnabled({ WEBSITE_PREFLIGHT: value }), false, String(value));
	}
});

test("mergeLedgers joins two ledgers and refuses a record present in both", () => {
	const merged = mergeLedgers({ "learn/x": { en: article } }, { "learn/x": { ja: article }, "markets/y": { en: market } });
	assert.deepEqual(Object.keys(merged["learn/x"]), ["en", "ja"]);
	assert.throws(() => mergeLedgers({ "learn/x": { en: article } }, { "learn/x": { en: article } }), /appears in two ledgers/);
});
