// The hook that runs other work packages' dist/ steps before the object manifest (integrations/publication.mjs).

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import {
	BUILD_STEPS_DIR,
	FIXTURE_ROUTE,
	listBuildSteps,
	MANIFEST_ROUTE,
	PLAN_ROUTE,
	planModeEnabled,
	publication,
	publicationPlan,
	runBuildSteps,
} from "../integrations/publication.mjs";

async function withDirectory(files, run) {
	const directory = mkdtempSync(join(tmpdir(), "build-steps-"));
	try {
		for (const [name, text] of Object.entries(files)) writeFileSync(join(directory, name), text);
		return await run(directory);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

const appendStep = (label) =>
	`import { appendFileSync } from "node:fs"; import { join } from "node:path";\n` +
	`export default async function ({ distDir }) { appendFileSync(join(distDir, "order.txt"), "${label}\\n"); }\n`;

test("steps run in file-name order with the dist directory, and only *.mjs files count", async () => {
	await withDirectory(
		{ "20-second.mjs": appendStep("second"), "10-first.mjs": appendStep("first"), "README.md": "x", "30-x.test.mjs": "throw 1" },
		async (directory) => {
			const dist = mkdtempSync(join(tmpdir(), "dist-"));
			try {
				const ran = await runBuildSteps(dist, { directory });
				assert.deepEqual(ran.map((file) => file.slice(directory.length + 1)), ["10-first.mjs", "20-second.mjs"]);
				assert.equal(readFileSync(join(dist, "order.txt"), "utf8"), "first\nsecond\n");
			} finally {
				rmSync(dist, { recursive: true, force: true });
			}
		},
	);
});

test("a failing step or a module without a default function fails the build", async () => {
	await withDirectory({ "10-fail.mjs": "export default async function () { throw new Error('step failed'); }\n" }, (directory) =>
		assert.rejects(runBuildSteps("/nowhere", { directory }), /step failed/),
	);
	await withDirectory({ "10-bad.mjs": "export const step = 1;\n" }, (directory) =>
		assert.rejects(runBuildSteps("/nowhere", { directory }), /has no default export function/),
	);
});

test("the committed build-steps directory lists its *.mjs steps by file name, and a missing directory means none", () => {
	// Work package E adds its steps here; only the listing rule is pinned, not that the directory is empty.
	const expected = readdirSync(BUILD_STEPS_DIR)
		.filter((name) => name.endsWith(".mjs") && !name.endsWith(".test.mjs"))
		.sort()
		.map((name) => join(BUILD_STEPS_DIR, name));
	assert.deepEqual(listBuildSteps(BUILD_STEPS_DIR), expected);
	assert.ok(existsSync(join(BUILD_STEPS_DIR, "README.md")));
	assert.equal(listBuildSteps(BUILD_STEPS_DIR).some((file) => !file.endsWith(".mjs")), false, "README.md is not a step");
	assert.deepEqual(listBuildSteps(join(tmpdir(), "no-such-build-steps-directory")), []);
});

const EMPTY_MANIFEST_DATA = JSON.stringify({ mode: "build", pages: [], excluded: [], notices: [] });

test("the build-done hook runs the steps, except in the plan build", async () => {
	await withDirectory({ "10-mark.mjs": appendStep("ran") }, async (directory) => {
		const logger = { info() {} };
		for (const [extra, expected] of [
			[{ WEBSITE_PUBLICATION_MODE: "plan" }, false],
			[{}, true],
		]) {
			const dist = mkdtempSync(join(tmpdir(), "dist-"));
			const release = mkdtempSync(join(tmpdir(), "release-"));
			const env = { ...extra, WEBSITE_RELEASE_DIR: release };
			try {
				writeFileSync(join(dist, MANIFEST_ROUTE.slice(1)), EMPTY_MANIFEST_DATA);
				const integration = publication({ directory, env });
				integration.hooks["astro:config:done"]({ config: { site: "https://example.test" } });
				await integration.hooks["astro:build:done"]({ dir: pathToFileURL(`${dist}/`), logger });
				assert.equal(existsSync(join(dist, "order.txt")), expected, JSON.stringify(extra));
				assert.equal(existsSync(join(release, "objects.json")), expected, "the object manifest is written after the steps");
				if (expected) {
					const objects = JSON.parse(readFileSync(join(release, "objects.json"), "utf8")).objects.map((object) => object.path);
					assert.deepEqual(objects, ["order.txt"], "the steps' file is listed and the manifest data file is gone");
				}
			} finally {
				rmSync(dist, { recursive: true, force: true });
				rmSync(release, { recursive: true, force: true });
			}
		}
	});
});

test("the build-done hook fails when the build served no manifest data", async () => {
	const dist = mkdtempSync(join(tmpdir(), "dist-"));
	const release = mkdtempSync(join(tmpdir(), "release-"));
	try {
		const integration = publication({ directory: join(tmpdir(), "no-such-build-steps-directory"), env: { WEBSITE_RELEASE_DIR: release } });
		integration.hooks["astro:config:done"]({ config: { site: "https://example.test" } });
		await assert.rejects(
			integration.hooks["astro:build:done"]({ dir: pathToFileURL(`${dist}/`), logger: { info() {} } }),
			/did not serve \/publication-manifest\.json/,
		);
	} finally {
		rmSync(dist, { recursive: true, force: true });
		rmSync(release, { recursive: true, force: true });
	}
});

test("the integrations: build steps after the build, skipped in plan mode; the plan route only in the plan build", () => {
	assert.equal(planModeEnabled({ WEBSITE_PUBLICATION_MODE: "plan" }), true);
	assert.equal(planModeEnabled({}), false);
	// astro:build:start clears the temporary release files a killed build left (shared contract §7, 2026-11-30).
	assert.deepEqual(Object.keys(publication().hooks), ["astro:config:setup", "astro:config:done", "astro:build:start", "astro:build:done"]);
	const routes = (env) => {
		const list = [];
		publication({ env }).hooks["astro:config:setup"]({ injectRoute: (route) => list.push(route) });
		return list.map((route) => [route.pattern, route.prerender, String(route.entrypoint).replace(/^.*\/src\//, "src/")]);
	};
	const manifestRoute = [MANIFEST_ROUTE, true, "src/lib/publication/manifest-endpoint.ts"];
	const fixtureRoute = [FIXTURE_ROUTE, true, "src/lib/publication/fixture-page.astro"];
	assert.deepEqual(routes({}), [manifestRoute], "a normal build serves the manifest data and no fixture route");
	assert.deepEqual(routes({ WEBSITE_FIXTURES: "0" }), [manifestRoute]);
	assert.deepEqual(routes({ WEBSITE_FIXTURES: "1" }), [manifestRoute, fixtureRoute], "the fixture route only with the switch on");
	assert.deepEqual(routes({ WEBSITE_PUBLICATION_MODE: "plan" }), [], "the plan build writes no manifests");
	const injected = [];
	publicationPlan().hooks["astro:config:setup"]({ injectRoute: (route) => injected.push(route) });
	assert.equal(injected.length, 1);
	assert.equal(injected[0].pattern, PLAN_ROUTE);
	assert.equal(injected[0].prerender, true);
	assert.match(String(injected[0].entrypoint), /src\/lib\/publication\/plan-endpoint\.ts$/);
	const config = readFileSync(new URL("../astro.config.mjs", import.meta.url), "utf8");
	assert.match(config, /publication\(\)\],\n/, "publication() is the last integration");
	assert.doesNotMatch(config, /publicationPlan/, "the normal build has no plan route");
});
