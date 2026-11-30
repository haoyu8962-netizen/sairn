// Merge of the integration branch's round 3 rework (2026-11-30): the reason code stale-unverifiable through real
// builds. The F and C part checked C important 1 on the unit path (buildContentReport, the registry, manifestData);
// here the reviewer's own input (int3-c.md C important 1) goes through a fixture build, a plan built the way
// scripts/publication-plan.mjs builds it, and F's checker:
//   fixture-c-other's English draft and fact table at revision 2, its section #where renamed #where-now; the Japanese
//   translation keeps #where and translatedFrom 1.
// The checker (with --against and --facts) reports stale-unverifiable; the build leaves the Japanese page out of dist/
// and out of published.json's pages and lists it in `excluded` with that reason, read through readReleaseFiles() (one
// generation in the three release files, shared contract §7); the plan gives it status suppressed with that reason;
// no built page links to it. On a copy of 2fa56023 (which has no readReleaseFiles(), so this file does not load there)
// the same build listed the page in `pages` with `stale: true`, and the plan gave it status live.
// The builds have their own output, content cache and release directory (under node_modules/, as
// learn-fixture-build.test.mjs explains), so dist/ and .release/ are not touched.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { readReleaseFiles } from "../../integrations/release-files.mjs";
import { checkFiles, loadRuleSet } from "../../scripts/content-rules/checker.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FIXTURES = join(WEBSITE_ROOT, "tests/fixtures/content");
const RUNNER = join(WEBSITE_ROOT, "tests/built/learn-build.mjs");
const WORK = mkdtempSync(join(WEBSITE_ROOT, "node_modules", ".int-r3-stale-"));
const CONTENT = join(mkdtempSync(join(tmpdir(), "int-r3-stale-")), "content");
after(() => {
	rmSync(WORK, { recursive: true, force: true });
	rmSync(dirname(CONTENT), { recursive: true, force: true });
});

const KEY = "learn/fixture-c-other";

// The reviewer's input, on a copy of the fixtures.
cpSync(FIXTURES, CONTENT, { recursive: true });
function change(file, edit) {
	const path = join(CONTENT, file);
	const before = readFileSync(path, "utf8");
	const after = edit(before);
	if (after === before) throw new Error(`the change to ${file} did not apply`);
	writeFileSync(path, after);
}
change("learn/fixture-c-other/en.md", (text) => text.replace("revision: 1\n", "revision: 2\n").replace("{#where}", "{#where-now}"));
change("facts/learn/fixture-c-other.json", (text) => text.replace('"revision": 1,', '"revision": 2,'));

function run(args, env) {
	return new Promise((done) => {
		const child = spawn(process.execPath, args, { cwd: WEBSITE_ROOT, env });
		let output = "";
		child.stdout.on("data", (chunk) => (output += chunk));
		child.stderr.on("data", (chunk) => (output += chunk));
		child.on("close", (status) => done({ status, output }));
	});
}

function environment(name) {
	const env = { ...process.env };
	for (const variable of ["WEBSITE_FIXTURES", "WEBSITE_PREFLIGHT", "WEBSITE_PUBLICATION_MODE", "WEBSITE_FIXTURE_CONTENT", "WEBSITE_RELEASE_DIR"]) delete env[variable];
	return { ...env, ASTRO_TELEMETRY_DISABLED: "1", WEBSITE_FIXTURES: "1", WEBSITE_FIXTURE_CONTENT: CONTENT, WEBSITE_RELEASE_DIR: join(WORK, name, "release") };
}

const PLAN_FILE = join(WORK, "plan.json");
// One build at a time (concurrent Astro builds of one project share .astro/).
const built = await run([RUNNER, join(WORK, "build", "dist"), join(WORK, "build", "cache")], environment("build"));
const planned = await run([RUNNER, join(WORK, "plan", "dist"), join(WORK, "plan", "cache"), "--plan", PLAN_FILE], environment("plan"));
const DIST = join(WORK, "build", "dist");

function listHtml(directory) {
	const files = [];
	const walk = (path) => {
		for (const entry of readdirSync(path, { withFileTypes: true })) {
			const full = join(path, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (entry.name.endsWith(".html")) files.push(relative(directory, full).split("\\").join("/"));
		}
	};
	walk(directory);
	return files.sort();
}

/** The release files of the build, read as every product check reads them (a mix of two generations throws). */
const releaseFiles = () => readReleaseFiles(join(WORK, "build", "release"));

test("F's checker: the reviewer's Japanese translation is stale-unverifiable against the changed English draft", async () => {
	const result = await checkFiles({
		type: "learn",
		files: ["learn/fixture-c-other/ja.md"],
		against: "learn/fixture-c-other/en.md",
		facts: "facts/learn/fixture-c-other.json",
		cwd: CONTENT,
		ruleSet: loadRuleSet(),
	});
	const rules = result.files[0].problems.map((problem) => problem.rule);
	assert.ok(rules.includes("stale-unverifiable"), JSON.stringify(result.files[0].problems));
});

test("the fixture build: the stale translation is not built, not in published.json's pages, and excluded as stale-unverifiable", async () => {
	assert.equal(built.status, 0, built.output.slice(-4000));
	const { published, generation } = releaseFiles();
	assert.match(generation ?? "", /^[0-9a-f]{32}$/, "one generation in the three release files");
	assert.equal(published.pages.some((page) => page.key === KEY && page.locale === "ja"), false, "not in pages");
	assert.deepEqual(published.excluded.filter((entry) => entry.key === KEY), [{ key: KEY, locale: "ja", reason: "stale-unverifiable" }]);
	assert.ok(published.pages.some((page) => page.key === KEY && page.locale === "en"), "the English page stays");
	assert.ok(existsSync(join(DIST, "learn/fixture-c-other/index.html")));
	assert.equal(existsSync(join(DIST, "ja/learn/fixture-c-other/index.html")), false, "no Japanese page in dist/");
	for (const file of listHtml(DIST)) {
		assert.doesNotMatch(readFileSync(join(DIST, file), "utf8"), /href="\/ja\/learn\/fixture-c-other\//, `${file} links the suppressed page`);
	}
});

test("the plan: the stale translation is suppressed with stale-unverifiable, the English page live", () => {
	assert.equal(planned.status, 0, planned.output.slice(-4000));
	const entries = JSON.parse(readFileSync(PLAN_FILE, "utf8")).pages;
	const status = (locale) => {
		const entry = entries.find((candidate) => candidate.key === KEY && candidate.locale === locale);
		return entry && [entry.status, entry.reason];
	};
	assert.deepEqual(status("ja"), ["suppressed", "stale-unverifiable"]);
	assert.deepEqual(status("en"), ["live", null]);
});
