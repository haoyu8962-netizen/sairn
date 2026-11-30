// Work package B on the integration branch, second rework (review of 2026-11-30, int2-b.md), the parts that need no
// build of the whole site (the reviewer's posts, articles and the first market are built in a copy of the website by
// tests/integration-r2-release.test.mjs; the all-provider fixture inventory on the ordinary dist/ is in
// tests/built/integration-site.test.mjs):
//   - important 2: the static pages of published.json are the files Astro reports for the static routes;
//   - important 4: published.json, objects.json and fixture-pages.json are replaced together or not at all;
//   - minor 1: the directory link's exemption from the button rules holds only in its own cell, for its own market;
//   - minor 2: the plan command removes its directory when interrupted and refuses a .release that is dist/.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
// As namespaces, so that on a commit before this rework each test fails on its own assertion, not the whole file.
import * as publication from "../integrations/publication.mjs";
import * as releaseFiles from "../integrations/release-files.mjs";

const { FIXTURE_INVENTORY_FILE, finishBuild, MANIFEST_ROUTE } = publication;
import { directoryLinkProblem } from "./built/button-rules.mjs";
import { findAll, parseHtml } from "./built/html.mjs";
import { copyOfWebsite } from "./market-config-copy.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NO_STEPS = join(tmpdir(), "no-such-build-steps-directory");
const OLD = { "published.json": '{"old":"published"}\n', "objects.json": '{"old":"objects"}\n', [FIXTURE_INVENTORY_FILE]: '{"old":"fixtures"}\n' };

/** A dist/ with the manifest data the build serves (`fixtures` as given) and a release directory with old manifests. */
function site({ fixtures = [], old = ["published.json", "objects.json"] } = {}) {
	const root = mkdtempSync(join(tmpdir(), "release-replace-"));
	const dist = join(root, "dist");
	const release = join(root, "release");
	mkdirSync(join(dist, "blog/review-entry"), { recursive: true });
	mkdirSync(release);
	writeFileSync(join(dist, MANIFEST_ROUTE.slice(1)), JSON.stringify({ mode: "build", pages: [], excluded: [], notices: [], fixtures }));
	writeFileSync(join(dist, "index.html"), "<!doctype html>");
	writeFileSync(join(dist, "404.html"), "<!doctype html>");
	writeFileSync(join(dist, "blog/review-entry/index.html"), "<!doctype html>");
	for (const name of old) writeFileSync(join(release, name), OLD[name]);
	const finish = (env = {}, assets) => finishBuild(dist, { directory: NO_STEPS, env: { WEBSITE_RELEASE_DIR: release, ...env }, siteUrl: "https://example.test", assets });
	const state = () => Object.fromEntries(readdirSync(release).sort().map((name) => [name, existsSync(join(release, name)) && !name.endsWith(".tmp") ? readSafe(join(release, name)) : "tmp"]));
	return { root, dist, release, finish, state };
}
const readSafe = (path) => {
	try {
		return readFileSync(path, "utf8");
	} catch (error) {
		return error.code;
	}
};

test("B important 4: an ordinary build whose manifest data lists fixture pages fails before any manifest is replaced", async () => {
	// The reviewer's input: a non-empty `fixtures` injected into the build's internal JSON of an ordinary build. The
	// new published.json was written before the build failed, objects.json still the old one.
	const { root, finish, state } = site({ fixtures: [{ key: "learn/fixture-partial", locale: "en", path: "/learn/fixture-partial/", provider: "fixtures" }] });
	try {
		const before = state();
		await assert.rejects(finish(), /1 fixture page\(s\) in a build without the fixture switch/);
		assert.deepEqual(state(), before, "both old manifests as they were, no temporary file left");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("B important 4: fixture-pages.json as a directory or a link fails the ordinary and the fixture build before any replacement", async () => {
	for (const [label, env, make] of [
		// The reviewer's inputs: a directory in an ordinary build, a link in a fixture build.
		["directory, ordinary build", {}, (path) => mkdirSync(path)],
		["link, fixture build", { WEBSITE_FIXTURES: "1" }, (path, root) => symlinkSync(join(root, "elsewhere.json"), path)],
		["link, ordinary build", {}, (path, root) => symlinkSync(join(root, "elsewhere.json"), path)],
		["directory, fixture build", { WEBSITE_FIXTURES: "1" }, (path) => mkdirSync(path)],
	]) {
		const { root, release, finish, state } = site();
		try {
			make(join(release, FIXTURE_INVENTORY_FILE), root);
			const before = state();
			await assert.rejects(finish(env), /fixture-pages\.json (?:exists and is not a file|is a symbolic link)/, label);
			assert.deepEqual(state(), before, `${label}: nothing replaced`);
			assert.equal(existsSync(join(root, "elsewhere.json")), false, `${label}: nothing written through the link`);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}
});

test("B important 4: a target that is no plain file when the files are staged leaves every target as it was", () => {
	const { root, dist, release, state } = site({ old: ["published.json", "objects.json", FIXTURE_INVENTORY_FILE] });
	try {
		mkdirSync(join(release, "objects.json.d"));
		const before = state();
		// objects.json.d stands for a target that changed into a directory after the build's first check.
		assert.throws(
			() => releaseFiles.replaceReleaseFiles(release, [{ name: "published.json", value: { generation: "g1", new: 1 } }, { name: "objects.json.d", value: { generation: "g1", new: 2 } }], { distDir: dist, checked: publication.BUILD_RELEASE_FILES, generation: "g1" }),
			/objects\.json\.d exists and is not a file/,
		);
		assert.deepEqual(state(), before);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("B important 4: a build replaces all its files together and leaves no temporary file; an ordinary build writes an empty inventory", async () => {
	// Third rework (shared contract §7, 2026-11-30): an ordinary build writes fixture-pages.json with no page instead of
	// deleting it, so that all three files carry its generation.
	for (const [label, env, expected] of [
		["ordinary", {}, ["fixture-pages.json", "objects.json", "published.json"]],
		["fixture", { WEBSITE_FIXTURES: "1" }, ["fixture-pages.json", "objects.json", "published.json"]],
	]) {
		const { root, release, finish } = site({ old: ["published.json", "objects.json", FIXTURE_INVENTORY_FILE] });
		try {
			await finish(env);
			assert.deepEqual(readdirSync(release).sort(), expected, label);
			for (const name of expected) assert.notEqual(readFileSync(join(release, name), "utf8"), OLD[name], `${label}: ${name} replaced`);
			assert.deepEqual(JSON.parse(readFileSync(join(release, "published.json"), "utf8")).staticPages, [], `${label}: no assets given, no static page`);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}
});

test("B important 2: the static pages are the HTML files Astro reports for the static routes, with their SHA-256", async () => {
	const { root, dist, release, finish } = site();
	try {
		const url = (file) => pathToFileURL(join(dist, file));
		// What astro:build:done hands the integration: each route pattern with the URLs of the files it wrote.
		const assets = new Map([
			["/404", [url("404.html")]],
			["/blog/[...slug]", [url("blog/review-entry/index.html")]],
			["/", [url("index.html")]],
			["/[...fixture]", [url("blog/review-entry/index.html")]],
			["/sitemap-index.xml", [url("sitemap-index.xml")]],
		]);
		assert.deepEqual(publication.staticPagesOf?.(assets, dist), [
			{ key: "404", route: "/404", file: "404.html" },
			{ key: "blog", route: "/blog/[...slug]", file: "blog/review-entry/index.html" },
		]);
		await finish({}, assets);
		const published = JSON.parse(readFileSync(join(release, "published.json"), "utf8"));
		assert.deepEqual(Object.keys(published), ["generation", "builtAt", "commit", "pages", "excluded", "notices", "staticPages"]);
		assert.deepEqual(published.staticPages.map((page) => [page.key, page.route, page.file, page.sha256.length]), [
			["404", "/404", "404.html", 64],
			["blog", "/blog/[...slug]", "blog/review-entry/index.html", 64],
		]);
		assert.equal(publication.STATIC_ROUTES?.size, 3);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const ETH = "https://app.example.invalid/trade/ETH?utm_source=website&utm_content=directory_eth";
const BTC = "https://app.example.invalid/trade/BTC?utm_source=website&utm_content=directory_btc";
/** A market directory's ETH row: market, deployer and link cells, as MarketGroup.astro writes it. */
const row = (first, last) =>
	findAll(
		parseHtml(
			`<main data-market-directory data-cta-group><table><tbody><tr data-market-row data-market-coin="ETH"><td>Ethereum ${first}</td><td>—</td><td>${last}</td></tr></tbody></table></main>`,
		),
		(element) => element.name === "a",
	)[0];

test("B minor 1: the directory link is exempt only in its row's last cell, with the slot of its row's market", () => {
	// The reviewer's input: a BTC terminal link with directory_btc in the ETH row's first cell.
	assert.match(directoryLinkProblem(row(`<a href="${BTC}" data-directory-link>Trade</a>`, "")), /outside the last cell of its market row/);
	// And the empty suffix directory_.
	assert.match(directoryLinkProblem(row("", `<a href="${ETH.replace("directory_eth", "directory_")}" data-directory-link>Open</a>`)), /slot directory_, not directory_eth of its row/);
	// Another market's slot in the right cell, and a slot that only starts with the row's.
	assert.match(directoryLinkProblem(row("", `<a href="${BTC}" data-directory-link>Open</a>`)), /slot directory_btc, not directory_eth of its row/);
	assert.match(directoryLinkProblem(row("", `<a href="${ETH}x" data-directory-link>Open</a>`)), /slot directory_ethx, not directory_eth/);
	// The template's link passes; a HIP-3 code's slot is coinSlot() of it.
	assert.equal(directoryLinkProblem(row("", `<a href="${ETH}" data-directory-link>Open in terminal</a>`)), null);
	const hip3 = findAll(
		parseHtml(`<main data-market-listing><table><tr data-market-row data-market-coin="xyz:SKHX"><td>x</td><td><a href="https://app.example.invalid/trade/xyz:SKHX?utm_source=website&utm_content=directory_xyz_skhx" data-directory-link>Open</a></td></tr></table></main>`),
		(element) => element.name === "a",
	)[0];
	assert.equal(directoryLinkProblem(hip3), null);
	// A row without its market code gives no exemption.
	const coinless = findAll(parseHtml(`<main data-market-directory><table><tr data-market-row><td><a href="${ETH}" data-directory-link>Open</a></td></tr></table></main>`), (element) => element.name === "a")[0];
	assert.match(directoryLinkProblem(coinless), /without data-market-coin/);
});

const PLAN = join(WEBSITE_ROOT, "scripts/publication-plan.mjs");

function start(args, cwd = WEBSITE_ROOT) {
	const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" };
	for (const name of Object.keys(env)) if (name.startsWith("WEBSITE_") || name === "NODE_TEST_CONTEXT") delete env[name];
	const child = spawn(process.execPath, args, { cwd, env });
	let output = "";
	const lines = [];
	child.stdout.on("data", (chunk) => {
		output += chunk;
		lines.push(...String(chunk).split("\n"));
	});
	child.stderr.on("data", (chunk) => (output += chunk));
	const done = new Promise((resolveDone) => child.on("close", (status, signal) => resolveDone({ status, signal, output })));
	return { child, done, output: () => output };
}

test("B minor 2: an interrupted plan removes its own build directory, twice in a row", async () => {
	// The reviewer's input: SIGTERM once the directory exists, twice; each run left a directory under .release/.
	const out = mkdtempSync(join(tmpdir(), "plan-interrupt-"));
	try {
		for (const attempt of [1, 2]) {
			const run = start([PLAN, "--out", join(out, `plan-${attempt}.json`)]);
			let directory = null;
			for (let waited = 0; waited < 120_000 && directory === null; waited += 100) {
				directory = /publication-plan: building in (\S+)/.exec(run.output())?.[1] ?? null;
				if (directory === null) await new Promise((wake) => setTimeout(wake, 100));
			}
			assert.ok(directory, `attempt ${attempt}: the plan named its directory\n${run.output()}`);
			assert.ok(existsSync(directory), `attempt ${attempt}: the directory exists while it builds`);
			// The script prints the directory just before it installs its signal handlers; a signal in between ends it
			// with the default action and leaves the directory (a known limitation, docs/publication-interface.md §9;
			// integration branch, third rework, B minor 1). This test is about the handlers, so it waits past that window.
			await new Promise((wake) => setTimeout(wake, 250));
			run.child.kill("SIGTERM");
			const result = await run.done;
			assert.equal(result.status, 128 + 15, `attempt ${attempt}: exit code 143\n${result.output}`);
			assert.equal(existsSync(directory), false, `attempt ${attempt}: ${directory} is removed`);
			assert.equal(existsSync(join(out, `plan-${attempt}.json`)), false);
		}
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});

test("B minor 2: the plan refuses to run when .release is a link to dist/, and nothing lands in dist/", async () => {
	// The reviewer's input: the copy's .release linked to its dist/, --out pointing outside.
	const { root, website } = copyOfWebsite();
	try {
		mkdirSync(join(website, "dist"));
		symlinkSync(join(website, "dist"), join(website, ".release"));
		const result = await start([join(website, "scripts/publication-plan.mjs"), "--out", join(root, "plan.json")], website).done;
		assert.equal(result.status, 1, result.output);
		assert.match(result.output, /\.release is dist\/ or lies inside it/);
		assert.deepEqual(readdirSync(join(website, "dist")), [], "no plan-build-* in dist/");
		assert.equal(existsSync(join(root, "plan.json")), false);
		assert.equal(releaseFiles.liesInside(join(website, ".release"), join(website, "dist")), true);
		// A directory of its own, and a missing dist/, are fine for the check.
		assert.equal(releaseFiles.liesInside(join(root, "elsewhere"), join(root, "no-dist")), false);
		assert.equal(releaseFiles.liesInside(join(WEBSITE_ROOT, ".release"), join(WEBSITE_ROOT, "dist")), false);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
