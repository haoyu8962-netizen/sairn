// The hook that runs other work packages' dist/ steps before the object manifest (integrations/publication.mjs).

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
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

test("the committed build-steps directory holds no step yet, and a missing directory means none", () => {
	assert.deepEqual(listBuildSteps(BUILD_STEPS_DIR), []);
	assert.deepEqual(listBuildSteps(join(tmpdir(), "no-such-build-steps-directory")), []);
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
