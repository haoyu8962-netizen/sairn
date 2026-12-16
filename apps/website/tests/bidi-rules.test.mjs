// The Arabic mixed-direction assertions (tests/built/bidi-rules.mjs) fail when a part of the page they measure is
// missing or misdrawn, checked on hand-made measurements without a browser (review round 1, item 11: a page without
// its <thead> used to pass the column-order check with nothing to compare).

import assert from "node:assert/strict";
import test from "node:test";
import { bidiFailures, TABLE_COLUMNS } from "./built/bidi-rules.mjs";

const box = (char, left) => ({ char, left, right: left + 8, top: 0, bottom: 16 });
/** A right-to-left half drawn correctly: "xyz:TSM" in order, three columns right to left, labels right of values. */
function good() {
	return {
		values: [{ name: "contract", position: "inline", logical: "xyz:TSM", own: [..."xyz:TSM"].map((char, index) => box(char, 100 + index * 8)), others: [box("ع", 300)] }],
		headers: [600, 400, 200],
		items: [{ label: 500, value: 300 }],
		stop: 50,
		lastValueLeft: 100,
	};
}

test("a correctly drawn half passes", () => {
	assert.equal(good().headers.length, TABLE_COLUMNS);
	assert.deepEqual(bidiFailures(good()), []);
});

test("a table without its header row fails instead of skipping the column check", () => {
	assert.deepEqual(bidiFailures({ ...good(), headers: [] }), [`table: 0 header columns measured, expected ${TABLE_COLUMNS}`]);
	assert.ok(bidiFailures({ ...good(), headers: [600, 400] }).some((failure) => failure.includes("2 header columns")));
});

test("columns in the wrong order, a split or reversed value, a misplaced label or full stop fail", () => {
	assert.ok(bidiFailures({ ...good(), headers: [200, 400, 600] }).some((failure) => failure.includes("column 2 is not to the left")));
	const reversed = good();
	reversed.values[0].own = [..."xyz:TSM"].map((char, index) => box(char, 200 - index * 8));
	assert.ok(bidiFailures(reversed).some((failure) => failure.includes("drawn as")));
	const split = good();
	split.values[0].others = [box("ع", 120)];
	assert.ok(bidiFailures(split).some((failure) => failure.includes("split by")));
	assert.ok(bidiFailures({ ...good(), items: [{ label: 100, value: 300 }] }).some((failure) => failure.includes("label is not to the right")));
	assert.ok(bidiFailures({ ...good(), stop: 400 }).some((failure) => failure.includes("full stop")));
});

test("nothing measured is a failure, not a pass", () => {
	assert.ok(bidiFailures({ ...good(), values: [] }).includes("no left-to-right values were measured"));
	assert.ok(bidiFailures({ ...good(), items: [] }).includes("list: no items measured"));
	assert.ok(bidiFailures({ ...good(), stop: null }).some((failure) => failure.includes("full stop")));
});
