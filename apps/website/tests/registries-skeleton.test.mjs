// The two empty registries of the skeleton: value tokens (owned by work package C from here on) and feature claims
// (owned by E). Only their reading functions exist; unknown ids fail.

import assert from "node:assert/strict";
import test from "node:test";
import { FEATURE_CLAIMS, getFeatureClaim, hasFeatureClaim, listFeatureClaims } from "../src/config/feature-claims.ts";
import { getValueDefinition, hasValue, listValueIds, readValue, VALUE_DEFINITIONS } from "../src/lib/values/registry.ts";

test("value-token lookups fail on unknown ids", () => {
	assert.ok(Array.isArray(VALUE_DEFINITIONS));
	assert.deepEqual(listValueIds(), VALUE_DEFINITIONS.map((definition) => definition.id).sort());
	assert.equal(hasValue("fee.taker.base"), VALUE_DEFINITIONS.some((definition) => definition.id === "fee.taker.base"));
	assert.throws(() => getValueDefinition("no.such.token"), /unknown value token "no\.such\.token"/);
	assert.throws(() => readValue("no.such.token", { snapshot: {} }), /unknown value token/);
	assert.equal(new Set(listValueIds()).size, VALUE_DEFINITIONS.length, "ids are unique");
});

test("feature-claim lookups fail on unknown ids", () => {
	assert.ok(Array.isArray(FEATURE_CLAIMS));
	assert.equal(listFeatureClaims(), FEATURE_CLAIMS);
	assert.equal(hasFeatureClaim("C-none"), false);
	assert.throws(() => getFeatureClaim("C-none"), /unknown feature claim "C-none"/);
	assert.equal(new Set(FEATURE_CLAIMS.map((claim) => claim.id)).size, FEATURE_CLAIMS.length, "ids are unique");
});
