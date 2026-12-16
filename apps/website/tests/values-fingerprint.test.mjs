// The value-token registry, the checkedValues fingerprint and its command (shared contract §4.4): fixed vectors lock
// the canonical bytes; the command prints what the function returns and fails without printing on bad input; the
// page valuesHash ignores volatile values and follows the others.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import Big from "big.js";
import { BRAND_NAME, LEGAL_ENTITY } from "../src/config/brand.ts";
import { builderFeeRate, HYPERLIQUID_BASE_PERP_RATE } from "../src/lib/markets/fees.ts";
import {
	canonicalDecimal,
	canonicalText,
	fingerprintOfCanonical,
	sortIds,
	stableValuesHash,
	valuesFingerprint,
	valuesHash,
} from "../src/lib/values/fingerprint.ts";
import { formatValue } from "../src/lib/values/format.ts";
import { listValueIds, readValue, VALUE_DEFINITIONS, VALUE_ID_PATTERN } from "../src/lib/values/registry.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(WEBSITE_ROOT, "scripts/values-fingerprint.mjs");
const SNAPSHOT = JSON.parse(readFileSync(join(WEBSITE_ROOT, "src/data/market-structure.json"), "utf8"));
const SOURCE = { snapshot: SNAPSHOT };

/** A two-dex snapshot whose numbers the tests control. */
function snapshot({ volume = "1000", extraDex = false } = {}) {
	const market = (coin, dayNtlVlm) => ({
		coin,
		category: "crypto",
		displayName: null,
		szDecimals: 2,
		onlyIsolated: false,
		growthMode: false,
		deployerFeeScale: null,
		dayNtlVlm,
	});
	const dexes = [
		{ dex: "", fullName: null, markets: [market("BTC", volume), market("ETH", "250.5")] },
		{ dex: "abc", fullName: "Abc", markets: [market("abc:ONE", "10")] },
	];
	if (extraDex) dexes.push({ dex: "xyz", fullName: "Xyz", markets: [] });
	return { schemaVersion: 1, fetchedAt: "2026-11-28T09:58:01.885Z", source: "test", dexes };
}

test("the fixed vector: deduplicated ids in UTF-8 byte order, id=value lines joined by \\n, SHA-256 hex", () => {
	const values = { "z.last": "1000", "fee.taker.base": "0.00045", "a.b": "0.5", "brand.name": "Text with spaces" };
	assert.equal(
		canonicalText(values),
		"a.b=0.5\nbrand.name=Text with spaces\nfee.taker.base=0.00045\nz.last=1000",
	);
	assert.equal(fingerprintOfCanonical(values), "46041fb6182795a0e54ca9fcd7b82f3afc42fb2aba848e93f8adc7046cee4f65");
	assert.equal(fingerprintOfCanonical({}), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
	assert.deepEqual(sortIds(["b", "a", "b", "B", "a.b", "a-b"]), ["B", "a", "a-b", "a.b", "b"]);
});

test("canonical decimals: no grouping, no superfluous zeros, no exponent", () => {
	const cases = { "1.50": "1.5", "0.000450": "0.00045", "1e-7": "0.0000001", "1E+3": "1000", "-0": "0", "007": "7", " 2.0 ": "2" };
	for (const [input, expected] of Object.entries(cases)) assert.equal(canonicalDecimal(input), expected, input);
	assert.throws(() => canonicalDecimal("1,000"), /not a decimal/);
	assert.throws(() => canonicalDecimal("abc"), /not a decimal/);
});

test("checkedValues: a fixed fee vector, order and repeats do not matter, empty or unknown ids throw", () => {
	assert.equal(HYPERLIQUID_BASE_PERP_RATE.taker, "0.00045", "the vector below assumes the base taker rate");
	const taker = valuesFingerprint(["fee.taker.base"], SOURCE);
	assert.deepEqual(taker, {
		fingerprint: "50213bb3ebc407655df9b071ed372679f5a0db5505e9d5d02aaf5cfd580d53e4",
		values: { "fee.taker.base": "0.00045" },
	});
	const ordered = valuesFingerprint(["markets.volume-24h", "fee.taker.base", "brand.name"], SOURCE);
	assert.deepEqual(valuesFingerprint(["brand.name", "fee.taker.base", "markets.volume-24h", "brand.name"], SOURCE), ordered);
	assert.deepEqual(Object.keys(ordered.values), ["brand.name", "fee.taker.base", "markets.volume-24h"]);
	assert.throws(() => valuesFingerprint([], SOURCE), /no value ids/);
	assert.throws(() => valuesFingerprint(["fee.taker.base", "no.such-id"], SOURCE), /unknown value token: no\.such-id/);
});

test("values-fingerprint.mjs prints the function's result and fails without output on bad input", () => {
	const directory = mkdtempSync(join(tmpdir(), "values-fingerprint-"));
	try {
		const file = join(directory, "snapshot.json");
		writeFileSync(file, JSON.stringify(snapshot({ volume: "1234.50" })));
		const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: directory, encoding: "utf8" });

		const ids = "markets.volume-24h,fee.taker.base,markets.volume-24h,brand.name";
		const ok = run("--ids", ids, "--snapshot", "snapshot.json");
		assert.equal(ok.status, 0, ok.stderr);
		const expected = valuesFingerprint(ids.split(","), { snapshot: snapshot({ volume: "1234.50" }) });
		assert.deepEqual(JSON.parse(ok.stdout), expected);
		assert.equal(expected.values["markets.volume-24h"], "1495", "1234.50 + 250.5 + 10, canonical");
		assert.deepEqual(JSON.parse(run("--ids", "brand.name,fee.taker.base,markets.volume-24h", "--snapshot", file).stdout), expected);

		const repository = run("--ids", "fee.taker.base");
		assert.equal(repository.status, 0, repository.stderr);
		assert.deepEqual(JSON.parse(repository.stdout), valuesFingerprint(["fee.taker.base"], SOURCE));

		for (const [args, status] of [
			[["--ids", ""], 1],
			[["--ids", " , "], 1],
			[["--ids", "fee.taker.base,,fee.maker.base"], 1],
			[["--ids", "fee.taker.base,"], 1],
			[["--ids", "fee.taker.base,no.such-id"], 1],
			[["--ids", "markets.perps", "--snapshot", join(directory, "missing.json")], 1],
			[[], 2],
			[["--ids", "brand.name", "--unknown"], 2],
		]) {
			const result = run(...args);
			assert.equal(result.status, status, `${args.join(" ")}: ${result.stderr}`);
			assert.equal(result.stdout, "", `${args.join(" ")} printed a fingerprint`);
			assert.match(result.stderr, /^values-fingerprint: /);
		}
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test("valuesHash: a volatile value does not move it, a fee rate or a stable market figure does", () => {
	const base = { "fee.taker.base": "0.00045", "markets.volume-24h": "7000000", "brand.name": "Name" };
	const hash = stableValuesHash(base);
	assert.equal(stableValuesHash({ ...base, "markets.volume-24h": "9" }), hash, "24h volume is volatile");
	assert.notEqual(stableValuesHash({ ...base, "fee.taker.base": "0.0005" }), hash, "the taker rate is not volatile");
	assert.equal(stableValuesHash({ ...base, "fee.taker.base": "0.000450" }), hash, "the same rate written differently");
	assert.equal(hash, fingerprintOfCanonical({ "brand.name": "Name", "fee.taker.base": "0.00045" }));

	const ids = ["markets.volume-24h", "markets.perps", "snapshot.fetched-at", "markets.hip3-deployers"];
	const before = valuesHash(ids, { snapshot: snapshot() });
	assert.equal(valuesHash(ids, { snapshot: { ...snapshot({ volume: "5" }), fetchedAt: "2026-11-29T00:00:00Z" } }), before);
	assert.notEqual(valuesHash(ids, { snapshot: snapshot({ extraDex: true }) }), before, "a new deployer changes the page");
	assert.equal(valuesHash([], SOURCE), fingerprintOfCanonical({}));
	assert.throws(() => valuesHash(["no.such-id"], SOURCE), /unknown value token/);
});

test("every registered value says what it is, where it comes from and whether it is volatile, and reads its source", () => {
	assert.ok(VALUE_DEFINITIONS.length >= 10);
	assert.deepEqual(listValueIds(), [...listValueIds()].sort());
	assert.equal(new Set(listValueIds()).size, VALUE_DEFINITIONS.length);
	for (const definition of VALUE_DEFINITIONS) {
		assert.match(definition.id, VALUE_ID_PATTERN, definition.id);
		assert.ok(definition.meaning.length > 10 && definition.source.length > 5, definition.id);
		assert.equal(typeof definition.volatile, "boolean");
		assert.equal(typeof readValue(definition.id, SOURCE), "string");
	}
	const volatile = VALUE_DEFINITIONS.filter((definition) => definition.volatile).map((definition) => definition.id);
	assert.deepEqual(volatile.sort(), ["markets.perps", "markets.volume-24h", "snapshot.fetched-at"]);
	assert.equal(readValue("brand.name", SOURCE), BRAND_NAME);
	assert.equal(readValue("brand.legal-entity", SOURCE), LEGAL_ENTITY);
	assert.equal(readValue("fee.taker.base", SOURCE), HYPERLIQUID_BASE_PERP_RATE.taker);
	assert.equal(readValue("fee.maker.base", SOURCE), HYPERLIQUID_BASE_PERP_RATE.maker);
	assert.equal(readValue("fee.builder", SOURCE), builderFeeRate().toString());
	assert.equal(readValue("fee.taker.with-builder", SOURCE), new Big(HYPERLIQUID_BASE_PERP_RATE.taker).plus(builderFeeRate()).toString());
	assert.equal(readValue("fee.maker.with-builder", SOURCE), new Big(HYPERLIQUID_BASE_PERP_RATE.maker).plus(builderFeeRate()).toString());
	assert.equal(readValue("fee.growth-mode.scale", SOURCE), "0.1");
	const own = { snapshot: snapshot() };
	assert.equal(readValue("markets.hip3-deployers", own), "1");
	assert.equal(readValue("markets.perps", own), "3");
	assert.equal(readValue("markets.volume-24h", own), "1260.5");
	assert.equal(readValue("snapshot.fetched-at", own), "2026-11-28T09:58:01.885Z");
	assert.throws(() => readValue("markets.perps", { snapshot: {} }), /no dexes/);
});

test("the content format document lists every value id, and nothing else", () => {
	const doc = readFileSync(join(WEBSITE_ROOT, "docs/content-format.md"), "utf8");
	const section = doc.slice(doc.indexOf("<!-- value-ids:start -->"), doc.indexOf("<!-- value-ids:end -->"));
	assert.ok(section.length > 0, "docs/content-format.md has the value-ids markers");
	const listed = [...section.matchAll(/^\| `([a-z0-9.-]+)` \|/gm)].map((match) => match[1]);
	assert.deepEqual(listed.sort(), listValueIds());
	for (const definition of VALUE_DEFINITIONS) {
		const row = section.split("\n").find((line) => line.startsWith(`| \`${definition.id}\` |`));
		assert.match(row, definition.volatile ? /\| 是 \|/ : /\| 否 \|/, `${definition.id}: volatility in the document`);
	}
});

test("numbers keep their value across languages and change only their format", () => {
	const raw = readValue("fee.taker.base", SOURCE);
	assert.equal(formatValue("fee.taker.base", raw, "en"), "0.045%");
	assert.equal(formatValue("fee.taker.base", raw, "de"), "0,045\u00a0%");
	assert.equal(formatValue("fee.taker.base", raw, "fr"), "0,045\u00a0%");
	assert.equal(formatValue("fee.taker.base", raw, "ja"), "0.045%");
	assert.match(formatValue("fee.taker.base", raw, "ar"), /^0\.045/, "Latin digits in Arabic");
	assert.equal(formatValue("markets.perps", "12345", "en"), "12,345");
	assert.equal(formatValue("markets.perps", "12345", "de"), "12.345");
	assert.equal(formatValue("markets.perps", "12345", "hi"), "12,345");
	assert.equal(formatValue("brand.name", BRAND_NAME, "ko"), BRAND_NAME);
	assert.equal(formatValue("snapshot.fetched-at", "2026-11-28T23:30:00Z", "en"), "Nov 28, 2026", "the UTC day");
	assert.throws(() => formatValue("no.such-id", "1", "en"), /unknown value token/);
});
