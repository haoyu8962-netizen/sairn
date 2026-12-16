// The English wording rules moved from tests/copy-contract.test.mjs into scripts/content-rules/english.mjs (work
// package F, acceptance 1). The fixture is that test file exactly as it was at 53a62b6b, before the move; its Git
// blob id is pinned below, so the fixture cannot drift from the commit it claims to be. Each rule is read out of the
// old text and compared with the shared module: same count, order, pattern source, flags, rule number and reason.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
	ANY_DEX_MARKET,
	brandLiteralPattern,
	FORBIDDEN_CLAIMS,
	HIP3_CROSS_MARGIN,
	hip3CrossMarginSentences,
	knownDexMarketPattern,
	LATENCY_CLAIM,
	PLAN_RULES,
} from "../scripts/content-rules/english.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BEFORE_PATH = resolve(WEBSITE_ROOT, "tests/fixtures/content-rules/copy-contract.53a62b6b.txt");
const BEFORE = readFileSync(BEFORE_PATH);
const BEFORE_TEXT = BEFORE.toString("utf8");
// `git rev-parse 53a62b6b:apps/website/tests/copy-contract.test.mjs`
const BEFORE_BLOB = "6bb279285c010bcfa48fa976c71055726594757c";
const BRAND = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "../../brand/brand.json"), "utf8"));

function gitBlobId(bytes) {
	return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

/** Evaluates the array literal assigned to `const <name> = [` in the old test file. */
function oldArray(name) {
	const start = BEFORE_TEXT.indexOf(`const ${name} = [`);
	assert.ok(start >= 0, `the old test defines ${name}`);
	const open = BEFORE_TEXT.indexOf("[", start);
	const close = BEFORE_TEXT.indexOf("\n];\n", open);
	assert.ok(close > open, `${name} ends with "];"`);
	return new Function(`return ${BEFORE_TEXT.slice(open, close + 2)};`)();
}

function oldRegexLiteral(source) {
	return new Function(`return ${source};`)();
}

const shape = (pattern) => ({ source: pattern.source, flags: pattern.flags });

test("the fixture is copy-contract.test.mjs exactly as it was at 53a62b6b", () => {
	assert.equal(gitBlobId(BEFORE), BEFORE_BLOB);
});

test("the retired product claims moved one for one", () => {
	const before = oldArray("FORBIDDEN_CLAIMS");
	assert.equal(FORBIDDEN_CLAIMS.length, before.length);
	assert.equal(before.length, 16);
	assert.deepEqual(
		FORBIDDEN_CLAIMS.map(({ pattern, reason }) => ({ ...shape(pattern), reason })),
		before.map(({ pattern, reason }) => ({ ...shape(pattern), reason })),
	);
	for (const entry of FORBIDDEN_CLAIMS) assert.deepEqual(Object.keys(entry), ["pattern", "reason"]);
});

test("the plan rules R2, R3, R5, R9 and R12 moved one for one", () => {
	const before = oldArray("PLAN_RULES");
	assert.equal(PLAN_RULES.length, before.length);
	assert.equal(before.length, 18);
	assert.deepEqual(
		PLAN_RULES.map(({ rule, pattern, reason }) => ({ rule, ...shape(pattern), reason })),
		before.map(({ rule, pattern, reason }) => ({ rule, ...shape(pattern), reason })),
	);
	for (const entry of PLAN_RULES) assert.deepEqual(Object.keys(entry), ["rule", "pattern", "reason"]);
});

test("the latency pattern moved unchanged", () => {
	const line = /^const LATENCY_CLAIM = (\/.+\/[a-z]*);$/m.exec(BEFORE_TEXT);
	assert.ok(line, "the old test defines LATENCY_CLAIM");
	assert.deepEqual(shape(LATENCY_CLAIM), shape(oldRegexLiteral(line[1])));
	assert.match(BEFORE_TEXT, /extname\(file\) === "\.css" \? null : LATENCY_CLAIM\.exec\(text\)/, "stylesheets were exempt before");
});

test("the HIP-3 cross-margin rule moved unchanged", () => {
	const split = /text\.split\((\/.+\/[a-z]*)\)\) \{/.exec(BEFORE_TEXT);
	const subject = /if \((\/HIP-3[^/]*\/[a-z]*)\.test\(sentence\) && (\/cross[^/]*\/[a-z]*)\.test\(sentence\)\)/.exec(BEFORE_TEXT);
	assert.ok(split && subject, "the old test splits sentences and tests subject and cross margin");
	assert.deepEqual(shape(HIP3_CROSS_MARGIN.sentenceBreak), shape(oldRegexLiteral(split[1])));
	assert.deepEqual(shape(HIP3_CROSS_MARGIN.subject), shape(oldRegexLiteral(subject[1])));
	assert.deepEqual(shape(HIP3_CROSS_MARGIN.crossMargin), shape(oldRegexLiteral(subject[2])));
	assert.ok(BEFORE_TEXT.includes(`"${HIP3_CROSS_MARGIN.reason}"`), "same failure message");
	assert.deepEqual(hip3CrossMarginSentences("HIP-3 markets. They use cross margin. A deployer on cross-margin!"), [
		"A deployer on cross-margin!",
	]);
});

test("the R10 dex patterns moved unchanged", () => {
	const known = /const knownDex = new RegExp\((`.+`)\);/.exec(BEFORE_TEXT);
	const any = /const anyDex = (\/.+\/[a-z]*);/.exec(BEFORE_TEXT);
	assert.ok(known && any, "the old test builds knownDex and anyDex");
	const dexes = ["xyz", "io"];
	const oldKnown = new Function("dexes", `return new RegExp(${known[1]});`)(dexes);
	assert.deepEqual(shape(knownDexMarketPattern(dexes)), shape(oldKnown));
	assert.deepEqual(shape(ANY_DEX_MARKET), shape(oldRegexLiteral(any[1])));
});

test("the R11 brand-literal pattern moved unchanged", () => {
	const start = BEFORE_TEXT.indexOf("\tconst literals = [");
	const end = BEFORE_TEXT.indexOf('"gi");', start);
	assert.ok(start >= 0 && end > start, "the old test builds the brand pattern");
	const body = BEFORE_TEXT.slice(start, end + '"gi");'.length);
	const oldPattern = new Function("BRAND", `${body}\nreturn brandToken;`)(BRAND);
	assert.deepEqual(shape(brandLiteralPattern(BRAND)), shape(oldPattern));
});

test("copy-contract.test.mjs keeps no rule definitions of its own", () => {
	const now = readFileSync(resolve(WEBSITE_ROOT, "tests/copy-contract.test.mjs"), "utf8");
	assert.match(now, /from "\.\.\/scripts\/content-rules\/english\.mjs"/);
	for (const name of ["FORBIDDEN_CLAIMS", "PLAN_RULES", "LATENCY_CLAIM"]) {
		assert.doesNotMatch(now, new RegExp(`const ${name} =`), `${name} is defined again in the test`);
	}
	assert.doesNotMatch(now, /cross\[\\s-\]\?margin|\[a-z\]\{2,8\}:/, "a moved pattern is written out again");
});
