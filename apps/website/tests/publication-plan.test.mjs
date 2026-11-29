// The plan command end to end (apps/website/docs/publication-interface.md §7): a real `astro build` in a temporary
// directory, with site.ts discovering the providers and reading the switches from the environment. This is the one
// test that runs site.ts itself; tests/publication-source.test.mjs covers the same logic in node.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { provider as fixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import { bFixtureIds, fixturePlanEntries } from "./fixture-inventory.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(WEBSITE_ROOT, "scripts/publication-plan.mjs");

/** The caller's environment without the publication switches, plus `extra`. */
function environment(extra = {}) {
	const env = { ...process.env };
	for (const name of ["WEBSITE_FIXTURES", "WEBSITE_PREFLIGHT", "WEBSITE_PUBLICATION_MODE"]) delete env[name];
	return { ...env, ...extra };
}

function runPlan(args, env) {
	const directory = mkdtempSync(join(tmpdir(), "plan-test-"));
	const out = join(directory, "plan.json");
	try {
		const result = spawnSync(process.execPath, [SCRIPT, "--out", out, ...args], { cwd: WEBSITE_ROOT, env, encoding: "utf8" });
		assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
		return JSON.parse(readFileSync(out, "utf8"));
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

// Fixture entries by the fixture flag the registry takes from each provider, not by the word in a key: a real article
// may be learn/testing-fixture (review of 2026-11-29, third round, merge seam). B's fixture providers only; C and D
// check their own, whose providers read content collections and resolve only inside the Astro build.
const FIXTURE_IDS = await bFixtureIds("plan");
const fixtureEntries = (plan) => fixturePlanEntries(plan, FIXTURE_IDS);

test("a plan build without the fixture switch has no fixture page, even when the caller's shell had one set to 0", () => {
	for (const env of [environment(), environment({ WEBSITE_FIXTURES: "0" })]) {
		const plan = runPlan([], env);
		assert.deepEqual(fixtureEntries(plan), []);
		assert.ok(plan.pages.some((entry) => entry.key === "terms" && entry.status === "live"));
		assert.ok(plan.commit === null || /^[0-9a-f]{40}$/.test(plan.commit));
	}
});

test("--fixtures and WEBSITE_FIXTURES=1 give B's fixture plan the registry computes in node", async () => {
	const expected = fixtureEntries(
		(
			await resolvePublication({
				providers: [existingProvider, fixtureProvider, homeProvider],
				ledger: {},
				mode: "plan",
				fixtures: true,
			})
		).plan(null),
	);
	assert.ok(expected.some((entry) => entry.status === "notice"));
	// Scope the equality check to B's own fixture keys so C and D can add `fixture: true` providers without breaking this test.
	const bFixtureKeys = new Set(expected.map((entry) => entry.key));
	const bFixtureEntries = (plan) => plan.pages.filter((entry) => bFixtureKeys.has(entry.key));
	for (const [args, env] of [
		[["--fixtures"], environment()],
		[[], environment({ WEBSITE_FIXTURES: "1" })],
	]) {
		assert.deepEqual(bFixtureEntries(runPlan(args, env)), expected, args.join(" ") || "WEBSITE_FIXTURES=1");
	}
});
