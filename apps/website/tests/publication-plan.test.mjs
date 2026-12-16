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
import { childEnvironment } from "./child-environment.mjs";
import { bFixtureIds, fixturePlanEntries } from "./fixture-inventory.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(WEBSITE_ROOT, "scripts/publication-plan.mjs");

/** The caller's environment without the fixture and mode switches (WEBSITE_PREFLIGHT=1 stays), plus `extra`. */
function environment(extra = {}) {
	return childEnvironment(["WEBSITE_FIXTURES", "WEBSITE_PUBLICATION_MODE"], extra);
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

test("two plans run at once, an ordinary one and a --fixtures one, each with its own --out, both succeed independently", async () => {
	// Review of the integration branch, 2026-11-29: the --fixtures plan failed with chunks missing under the shared
	// .astro/.prerender/ while an ordinary plan ran; each run now builds in a directory of its own with its own cache.
	const { spawn } = await import("node:child_process");
	const directory = mkdtempSync(join(tmpdir(), "plan-concurrent-"));
	const start = (args, out) =>
		new Promise((done) => {
			const child = spawn(process.execPath, [SCRIPT, "--out", out, ...args], { cwd: WEBSITE_ROOT, env: environment() });
			let output = "";
			child.stdout.on("data", (chunk) => (output += chunk));
			child.stderr.on("data", (chunk) => (output += chunk));
			child.on("close", (status) => done({ status, output }));
		});
	try {
		const ordinaryOut = join(directory, "ordinary.json");
		const fixturesOut = join(directory, "fixtures.json");
		const [ordinary, fixtures] = await Promise.all([start([], ordinaryOut), start(["--fixtures"], fixturesOut)]);
		assert.equal(ordinary.status, 0, ordinary.output);
		assert.equal(fixtures.status, 0, fixtures.output);
		const plain = JSON.parse(readFileSync(ordinaryOut, "utf8"));
		const fixture = JSON.parse(readFileSync(fixturesOut, "utf8"));
		assert.deepEqual(fixtureEntries(plain), []);
		assert.ok(fixtureEntries(fixture).length > 0);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
