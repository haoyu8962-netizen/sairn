// Work package B on the integration branch, third rework (review of 2026-11-30, int3-b.md; shared contract §7 as the
// coordinating session changed it on 2026-11-30), the parts that need no build of the whole site:
//   - blocker: published.json, fixture-pages.json and objects.json carry one generation; an ordinary build writes an
//     empty fixture inventory instead of deleting it; a build killed after any rename leaves files every reader
//     refuses (the shared readers of the built-site tests included) until the next build, which clears the temporary
//     files it left and writes one generation again;
//   - contract §12 (the directory link's cell): the right slot in the row's first cell is refused too.
// The first real blog post (B important 1) is in tests/i18n-site-build.test.mjs; the migration notice's deployer and
// category (B important 4 with D important 2) in tests/market-review-int3.test.mjs.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
// As namespaces, so that on the commit before this rework each test fails on its own assertion, not the whole file.
import * as publication from "../integrations/publication.mjs";
import * as releaseFiles from "../integrations/release-files.mjs";
import { directoryLinkProblem } from "./built/button-rules.mjs";
import { findAll, parseHtml } from "./built/html.mjs";
import { readPublished } from "./built/page-types.mjs";
import { loadSite } from "./i18n-site-checks.mjs";

const NO_STEPS = join(tmpdir(), "no-such-build-steps-directory");
const NAMES = ["fixture-pages.json", "objects.json", "published.json"];
const FIXTURE_PAGE = { key: "learn/fixture-partial", locale: "en", path: "/learn/fixture-partial/", provider: "fixtures" };

/** A dist/ the build-done hook can finish, and an empty release directory. */
function site() {
	const root = mkdtempSync(join(tmpdir(), "release-generation-"));
	const dist = join(root, "dist");
	const release = join(root, "release");
	mkdirSync(dist);
	mkdirSync(release);
	writeFileSync(join(dist, "index.html"), "<!doctype html><html lang=\"en\"><head><title>x</title></head><body></body></html>");
	/** One run of the build-done hook: the manifest data served again first (finishBuild() deletes it). */
	const finish = (env = {}, options = {}) => {
		const fixtures = env.WEBSITE_FIXTURES === "1" ? [FIXTURE_PAGE] : [];
		writeFileSync(join(dist, publication.MANIFEST_ROUTE.slice(1)), JSON.stringify({ mode: "build", pages: [], excluded: [], notices: [], fixtures }));
		return publication.finishBuild(dist, { directory: NO_STEPS, env: { WEBSITE_RELEASE_DIR: release, ...env }, siteUrl: "https://example.test", ...options });
	};
	const temporaries = () => readdirSync(release).filter((name) => name.endsWith(".tmp"));
	const generations = () => Object.fromEntries(NAMES.filter((name) => existsSync(join(release, name))).map((name) => [name, JSON.parse(readFileSync(join(release, name), "utf8")).generation]));
	return { root, dist, release, finish, temporaries, generations };
}

/** Stops the replacement right after the `count`-th rename, as a kill there would: nothing after it runs. */
class Killed extends Error {}
const killAfter = (count) => {
	let renamed = 0;
	return () => {
		renamed += 1;
		if (renamed === count) throw new Killed(`killed after rename ${count}`);
	};
};

test("B blocker: every build writes the three release files with one new generation; an ordinary build writes an empty inventory", async () => {
	for (const [label, env, pages] of [
		["ordinary", {}, []],
		["fixture", { WEBSITE_FIXTURES: "1" }, [FIXTURE_PAGE]],
	]) {
		const { root, release, finish, temporaries, generations } = site();
		try {
			const first = await finish(env);
			assert.match(first.generation ?? "", /^[0-9a-f]{32}$/, label);
			assert.deepEqual(readdirSync(release).sort(), NAMES, `${label}: all three files, no temporary file`);
			assert.deepEqual(generations(), Object.fromEntries(NAMES.map((name) => [name, first.generation])), label);
			const read = releaseFiles.readReleaseFiles(release);
			assert.equal(read.generation, first.generation);
			assert.deepEqual(read.fixtures, { generation: first.generation, pages }, `${label}: the inventory`);
			assert.deepEqual(Object.keys(read.objects), ["generation", "objects"]);
			assert.equal(Object.keys(read.published)[0], "generation");
			// The next build: a new generation in all three.
			const second = await finish(env);
			assert.notEqual(second.generation, first.generation);
			assert.equal(releaseFiles.readReleaseFiles(release).generation, second.generation);
			assert.deepEqual(temporaries(), []);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}
	// A fixture build, then an ordinary one: the inventory stays, empty, with the ordinary build's generation.
	const { root, release, finish } = site();
	try {
		await finish({ WEBSITE_FIXTURES: "1" });
		const ordinary = await finish();
		assert.deepEqual(releaseFiles.readReleaseFiles(release).fixtures, { generation: ordinary.generation, pages: [] });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("B blocker: a build killed after each rename leaves files every reader refuses; the next build restores one generation", async () => {
	for (const [label, env] of [
		["ordinary", {}],
		["fixture", { WEBSITE_FIXTURES: "1" }],
	]) {
		for (const count of [1, 2, 3]) {
			const { root, dist, release, finish, temporaries, generations } = site();
			try {
				// The reviewer's setting: the three files of an earlier build (the other mode's, so the inventory differs).
				const old = await finish(env.WEBSITE_FIXTURES ? {} : { WEBSITE_FIXTURES: "1" });
				await assert.rejects(finish(env, { afterRename: killAfter(count) }), Killed, `${label}, rename ${count}`);
				const seen = generations();
				const renamed = (releaseFiles.GENERATION_FILES ?? []).slice(0, count);
				for (const name of NAMES) {
					assert.equal(seen[name] === old.generation, !renamed.includes(name), `${label}, rename ${count}: ${name} ${renamed.includes(name) ? "new" : "old"}`);
				}
				assert.equal(temporaries().length, 3 - count, `${label}, rename ${count}: the temporary files not yet renamed are left`);
				if (count < 3) {
					// Two generations: the shared reader refuses them, and so does every reader built on it.
					assert.throws(() => releaseFiles.readReleaseFiles(release), (error) => error.code === "RELEASE_MIXED_GENERATION" && /run the build again/.test(error.message), `${label}, rename ${count}`);
					assert.throws(() => loadSite({ distDir: dist, releaseDir: release, siteUrl: "https://example.test" }), /does not hold one build's files/);
					assert.throws(() => readPublished(root, { WEBSITE_RELEASE_DIR: release }), /does not hold one build's files/);
				} else {
					// Killed after the last rename: all three are the new build's.
					assert.notEqual(releaseFiles.readReleaseFiles(release).generation, old.generation);
				}
				// The next build clears what the killed one left and writes one generation again.
				const next = await finish(env);
				assert.deepEqual(temporaries(), [], `${label}, rename ${count}: no temporary file after the next build`);
				assert.equal(releaseFiles.readReleaseFiles(release).generation, next.generation);
				loadSite({ distDir: dist, releaseDir: release, siteUrl: "https://example.test" });
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		}
	}
});

test("B blocker, the reviewer's kill: SIGKILL right after the first rename, in both modes", async () => {
	// A real SIGKILL in a child process (the hook stands only for the moment, not for the kill).
	for (const [label, env] of [
		["ordinary", {}],
		["fixture", { WEBSITE_FIXTURES: "1" }],
	]) {
		const { root, dist, release, finish, temporaries } = site();
		try {
			const old = await finish({ WEBSITE_FIXTURES: "1" });
			writeFileSync(join(dist, publication.MANIFEST_ROUTE.slice(1)), JSON.stringify({ mode: "build", pages: [], excluded: [], notices: [], fixtures: env.WEBSITE_FIXTURES ? [FIXTURE_PAGE] : [] }));
			const script = `const { finishBuild } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, "../integrations/publication.mjs")).href)});
await finishBuild(${JSON.stringify(dist)}, { directory: ${JSON.stringify(NO_STEPS)}, env: ${JSON.stringify({ WEBSITE_RELEASE_DIR: release, ...env })}, siteUrl: "https://example.test", afterRename: () => process.kill(process.pid, "SIGKILL") });`;
			const child = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
			assert.equal(child.signal, "SIGKILL", `${label}: ${child.stderr}`);
			assert.equal(temporaries().length, 2, `${label}: two temporary files left`);
			assert.notEqual(JSON.parse(readFileSync(join(release, "published.json"), "utf8")).generation, old.generation, `${label}: published.json is new`);
			assert.throws(() => releaseFiles.readReleaseFiles(release), /does not hold one build's files \(generations published\.json/, label);
			await finish(env);
			assert.deepEqual(temporaries(), []);
			assert.ok(releaseFiles.readReleaseFiles(release));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}
});

test("B blocker: readers refuse a missing file or a file without a generation; an empty directory has no release files", () => {
	const root = mkdtempSync(join(tmpdir(), "release-readers-"));
	try {
		assert.equal(releaseFiles.readReleaseFiles(root), null);
		assert.equal(releaseFiles.readReleaseFiles(join(root, "missing")), null);
		const write = (name, value) => writeFileSync(join(root, name), JSON.stringify(value));
		write("published.json", { generation: "a", pages: [] });
		write("objects.json", { generation: "a", objects: [] });
		// The state an ordinary build of the round before left after a fixture build: no inventory.
		assert.throws(() => releaseFiles.readReleaseFiles(root), /fixture-pages\.json missing beside published\.json, objects\.json/);
		write("fixture-pages.json", { pages: [] });
		assert.throws(() => releaseFiles.readReleaseFiles(root), /no generation in fixture-pages\.json/);
		write("fixture-pages.json", { generation: "b", pages: [] });
		assert.throws(() => releaseFiles.readReleaseFiles(root), /generations published\.json a, fixture-pages\.json b, objects\.json a/);
		write("fixture-pages.json", { generation: "a", pages: [] });
		assert.equal(releaseFiles.readReleaseFiles(root).generation, "a");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("B blocker: the files are staged and read back before any rename; a value of another generation changes nothing", async () => {
	const { root, dist, release, finish, generations } = site();
	try {
		const old = await finish();
		const before = generations();
		assert.throws(
			() => releaseFiles.replaceReleaseFiles(release, [{ name: "published.json", value: { generation: "g2" } }, { name: "objects.json", value: { generation: "g3" } }], { distDir: dist, generation: "g2" }),
			/objects\.json does not carry this build's generation g2/,
		);
		assert.throws(() => releaseFiles.replaceReleaseFiles(release, [{ name: "published.json", value: {} }], { distDir: dist }), /need a generation/);
		assert.deepEqual(generations(), before);
		assert.deepEqual(readdirSync(release).sort(), NAMES, "no temporary file");
		assert.equal(releaseFiles.readReleaseFiles(release).generation, old.generation);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("B blocker: a build starts by removing the temporary release files a killed build left, and nothing else", () => {
	const root = mkdtempSync(join(tmpdir(), "release-stale-"));
	try {
		const stale = [".published.json.123-0123456789ab.tmp", ".objects.json.9-abcdefabcdef.tmp", ".fixture-pages.json.77-000000000000.tmp"];
		const kept = ["published.json", ".published.json.backup", "plan.json", ".objects.json.1-xyz.tmp"];
		for (const name of [...stale, ...kept]) writeFileSync(join(root, name), "{}");
		mkdirSync(join(root, "plan-build-abc"));
		const warnings = [];
		const hooks = publication.publication({ env: { WEBSITE_RELEASE_DIR: root } }).hooks;
		assert.equal(typeof hooks["astro:build:start"], "function", "the integration has a build-start hook");
		hooks["astro:build:start"]({ logger: { warn: (message) => warnings.push(message) } });
		assert.deepEqual(readdirSync(root).sort(), [...kept, "plan-build-abc"].sort());
		assert.match(warnings.join("\n"), /removed 3 temporary release file/);
		// The plan build leaves the release directory alone.
		for (const name of stale) writeFileSync(join(root, name), "{}");
		publication.publication({ env: { WEBSITE_RELEASE_DIR: root, WEBSITE_PUBLICATION_MODE: "plan" } }).hooks["astro:build:start"]({ logger: { warn: () => {} } });
		assert.equal(readdirSync(root).filter((name) => name.endsWith(".tmp")).length, 4);
		assert.deepEqual(releaseFiles.removeStaleTemporaries(root), [...stale].sort());
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const ETH = "https://app.example.invalid/trade/ETH?utm_source=website&utm_content=directory_eth";
const row = (first, last) =>
	findAll(
		parseHtml(
			`<main data-market-directory data-cta-group><table><tbody><tr data-market-row data-market-coin="ETH"><td>Ethereum ${first}</td><td>—</td><td>${last}</td></tr></tbody></table></main>`,
		),
		(element) => element.name === "a",
	)[0];

test("contract §12: the directory link with its row's own slot is refused in the row's first cell, accepted in the last", () => {
	// int3-b.md item 13 and int3-d.md important 1: the same ETH link with directory_eth, moved to the first cell.
	assert.match(directoryLinkProblem(row(`<a href="${ETH}" data-directory-link>Open in terminal</a>`, "")), /outside the last cell of its market row/);
	assert.equal(directoryLinkProblem(row("", `<a href="${ETH}" data-directory-link>Open in terminal</a>`)), null);
});
