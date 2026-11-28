// The hook that runs other work packages' dist/ steps before the object manifest (integrations/publication.mjs).

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import {
	BUILD_STEPS_DIR,
	listBuildSteps,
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

test("the build-done hook runs the steps, except in the plan build", async () => {
	await withDirectory({ "10-mark.mjs": appendStep("ran") }, async (directory) => {
		const logger = { info() {} };
		for (const [env, expected] of [
			[{ WEBSITE_PUBLICATION_MODE: "plan" }, false],
			[{}, true],
		]) {
			const dist = mkdtempSync(join(tmpdir(), "dist-"));
			try {
				await publication({ directory, env }).hooks["astro:build:done"]({ dir: pathToFileURL(`${dist}/`), logger });
				assert.equal(existsSync(join(dist, "order.txt")), expected, JSON.stringify(env));
			} finally {
				rmSync(dist, { recursive: true, force: true });
			}
		}
	});
});

test("the integrations: build steps after the build, skipped in plan mode; the plan route only in the plan build", () => {
	assert.equal(planModeEnabled({ WEBSITE_PUBLICATION_MODE: "plan" }), true);
	assert.equal(planModeEnabled({}), false);
	assert.deepEqual(Object.keys(publication().hooks), ["astro:build:done"]);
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
