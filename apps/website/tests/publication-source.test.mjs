// What site.ts does in the build (source.ts): the fixture switch, the default mode inside the plan build, one clock
// and one result per mode. tests/publication-plan.test.mjs runs site.ts itself, in a real plan build.

import assert from "node:assert/strict";
import test from "node:test";
import { planModeEnabled as integrationPlanMode } from "../integrations/publication.mjs";
import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { provider as fixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { createPublicationSource, defaultMode, fixturesEnabled, planModeEnabled } from "../src/lib/publication/source.ts";

const ENVS = [
	{},
	{ WEBSITE_PUBLICATION_MODE: "plan" },
	{ WEBSITE_PUBLICATION_MODE: "PLAN" },
	{ WEBSITE_PUBLICATION_MODE: "build" },
	{ WEBSITE_PUBLICATION_MODE: "" },
];

function source(env, { clock } = {}) {
	const seen = [];
	const resolved = [];
	const recorder = {
		id: "recorder",
		pages: (context) => (seen.push(context), []),
		onResolved: (publication, context) => resolved.push({ publication, context }),
	};
	return {
		seen,
		resolved,
		source: createPublicationSource({
			providers: () => [existingProvider, fixtureProvider, homeProvider, recorder],
			ledger: () => ({}),
			env,
			clock,
		}),
	};
}

test("the switches: fixtures only with WEBSITE_FIXTURES=1, plan mode only with WEBSITE_PUBLICATION_MODE=plan", () => {
	assert.equal(fixturesEnabled({ WEBSITE_FIXTURES: "1" }), true);
	for (const value of [undefined, "", "0", "true", " 1"]) assert.equal(fixturesEnabled({ WEBSITE_FIXTURES: value }), false, String(value));
	for (const env of ENVS) {
		assert.equal(planModeEnabled(env), env.WEBSITE_PUBLICATION_MODE === "plan", JSON.stringify(env));
		assert.equal(planModeEnabled(env), integrationPlanMode(env), "the build-steps hook and the registry agree");
		assert.equal(defaultMode(env), planModeEnabled(env) ? "plan" : "build");
	}
});

test("without the fixture switch the build's publication has no fixture page, whatever the mode", async () => {
	for (const env of [{}, { WEBSITE_PUBLICATION_MODE: "plan" }, { WEBSITE_FIXTURES: "0" }]) {
		const { source: built, seen } = source(env);
		for (const mode of ["build", "plan"]) {
			const publication = await built.getPublication(mode);
			assert.equal(publication.pages.some((page) => page.key.includes("fixture")), false, `${JSON.stringify(env)} ${mode}`);
		}
		assert.deepEqual(seen.map((context) => context.fixtures), [false, false]);
	}
	const { source: withFixtures } = source({ WEBSITE_FIXTURES: "1" });
	assert.ok((await withFixtures.getPublication()).pages.some((page) => page.key.includes("fixture")));
});

test("inside the plan build getPublication() is the plan-mode result; outside it, the build-mode one", async () => {
	const { source: plan } = source({ WEBSITE_PUBLICATION_MODE: "plan" });
	assert.equal(plan.defaultMode, "plan");
	const fromRoute = await plan.getPublication();
	assert.equal(fromRoute.mode, "plan");
	assert.equal(fromRoute, await plan.getPublication("plan"), "one resolution, shared by the routes and the plan endpoint");
	const { source: build } = source({});
	assert.equal(build.defaultMode, "build");
	assert.equal((await build.getPublication()).mode, "build");
	assert.equal(await build.getPublication(), await build.getPublication("build"));
});

test("one build takes the clock once: every mode's providers see the same now", async () => {
	let calls = 0;
	const { source: built, seen, resolved } = source({ WEBSITE_PUBLICATION_MODE: "plan" }, { clock: () => new Date(Date.UTC(2026, 10, 28, calls++)) });
	const planPub = await built.getPublication();
	await built.getPublication("plan");
	const buildPub = await built.getPublication("build");
	assert.equal(calls, 1);
	assert.deepEqual(
		seen.map((context) => [context.mode, context.now.toISOString()]),
		[
			["plan", "2026-11-28T00:00:00.000Z"],
			["build", "2026-11-28T00:00:00.000Z"],
		],
		"each mode resolved once, with one clock reading",
	);
	assert.deepEqual(
		resolved.map(({ publication, context }) => [publication === (context.mode === "plan" ? planPub : buildPub), context.mode, context.now.toISOString()]),
		[
			[true, "plan", "2026-11-28T00:00:00.000Z"],
			[true, "build", "2026-11-28T00:00:00.000Z"],
		],
		"onResolved receives the resolved publication and the same build clock once per mode",
	);
});
