// The second rework of the review of 2026-11-29 (work package B, step 2), in node: the release manifests are never
// written through a link or into dist/ (item 1); a page Base renders without a page key is held to the registry page
// at its URL (item 2). Item 3 (the plain build's fixture check by structure) and the build-level cases of items 1 and
// 2 run in tests/i18n-site-build.test.mjs.

import assert from "node:assert/strict";
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { finishBuild, MANIFEST_ROUTE } from "../integrations/publication.mjs";
import { assertReleaseTarget, RELEASE_FILES, writeReleaseFile } from "../integrations/release-files.mjs";
import { governingPage, registryNoIndex } from "../src/lib/publication/indexing.ts";
import { EXISTING_PAGES, provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { provider as fixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as siteFixtureProvider } from "../src/lib/publication/providers/fixtures-site.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NO_STEPS = join(tmpdir(), "no-such-build-steps-directory");

/** A site directory with dist/ (holding the manifest data the build serves) and a release directory outside it. */
function site() {
	const root = mkdtempSync(join(tmpdir(), "release-target-"));
	const dist = join(root, "dist");
	const release = join(root, "release");
	mkdirSync(dist);
	mkdirSync(release);
	writeFileSync(join(dist, MANIFEST_ROUTE.slice(1)), JSON.stringify({ mode: "build", pages: [], excluded: [], notices: [] }));
	writeFileSync(join(dist, "index.html"), "<!doctype html>");
	return { root, dist, release, finish: () => finishBuild(dist, { directory: NO_STEPS, env: { WEBSITE_RELEASE_DIR: release }, siteUrl: "https://example.test" }) };
}

test("1: published.json and objects.json linked into dist/ fail the build before anything is written", async () => {
	// The reviewer's input: the release directory outside dist/, both manifests symbolic links to new files of dist/.
	const { root, dist, release, finish } = site();
	try {
		symlinkSync(join(dist, "leaked-published.json"), join(release, "published.json"));
		symlinkSync(join(dist, "leaked-objects.json"), join(release, "objects.json"));
		await assert.rejects(finish(), /published\.json is a symbolic link/);
		assert.equal(existsSync(join(dist, "leaked-published.json")), false);
		assert.equal(existsSync(join(dist, "leaked-objects.json")), false);
		// Only objects.json a link: still nothing written, published.json included (both are checked first).
		rmSync(join(release, "published.json"));
		await assert.rejects(finish(), /objects\.json is a symbolic link/);
		assert.equal(existsSync(join(release, "published.json")), false, "published.json is not written either");
		assert.equal(existsSync(join(dist, "leaked-objects.json")), false);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("1: a link is refused wherever it points, and so is a path that is no file; a plain file is replaced", () => {
	const { root, dist, release } = site();
	try {
		const outside = join(root, "elsewhere.json");
		writeFileSync(outside, "{}");
		symlinkSync(outside, join(release, "published.json"));
		assert.throws(() => assertReleaseTarget(join(release, "published.json"), dist), /is a symbolic link/, "a link outside dist/ too");
		assert.throws(() => writeReleaseFile(join(release, "published.json"), {}, dist), /is a symbolic link/);
		assert.equal(readFileSync(outside, "utf8"), "{}", "the link's target is untouched");
		mkdirSync(join(release, "objects.json"));
		assert.throws(() => assertReleaseTarget(join(release, "objects.json"), dist), /is not a file/);
		assert.throws(() => assertReleaseTarget(join(dist, "objects.json"), dist), /lies inside dist\//);
		// A release directory that is a link into dist/: its files resolve into dist/.
		symlinkSync(dist, join(root, "into-dist"));
		assert.throws(() => assertReleaseTarget(join(root, "into-dist", "published.json"), dist), /lies inside dist\//);
		const plain = join(root, "plain.json");
		writeFileSync(plain, "old");
		writeReleaseFile(plain, { a: 1 }, dist);
		assert.equal(readFileSync(plain, "utf8"), '{\n\t"a": 1\n}\n');
		assert.deepEqual(RELEASE_FILES, ["published.json", "objects.json"]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("1: a manifest that is a hard link to a file of dist/ is replaced, not written through", async () => {
	const { root, dist, release, finish } = site();
	try {
		writeFileSync(join(dist, "data.json"), "original");
		linkSync(join(dist, "data.json"), join(release, "published.json"));
		const { objects } = await finish();
		assert.equal(readFileSync(join(dist, "data.json"), "utf8"), "original", "dist/ keeps its file");
		assert.equal(lstatSync(join(release, "published.json")).nlink, 1, "published.json is a file of its own now");
		assert.deepEqual(objects.objects.map((object) => object.path), ["data.json", "index.html"]);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("2: every existing page is found by the URL Astro hands it, a /blog/ route by its subtree", async () => {
	const publication = await resolvePublication({ providers: [existingProvider, fixtureProvider, siteFixtureProvider, homeProvider], ledger: {}, mode: "build", fixtures: true });
	for (const page of EXISTING_PAGES) {
		const forms = page.path === "/404.html" ? ["/404", "/404/", "/404.html"] : page.path === "/" ? ["/"] : [page.path, page.path.slice(0, -1)];
		for (const pathname of forms) assert.equal(governingPage(publication, pathname)?.key, page.key, pathname);
	}
	assert.equal(governingPage(publication, "/blog/some-post/")?.key, "blog");
	assert.equal(governingPage(publication, "/blog/some-post")?.key, "blog");
	assert.equal(governingPage(publication, "/blogroll/"), undefined, "a prefix of the name is not the subtree");
	assert.equal(governingPage(publication, "/no-such-page/"), undefined);
	assert.equal(governingPage(publication, "/es/learn/fixture-partial")?.key, "learn/fixture-partial", "any registry page, not only existing ones");
});

test("2: <Base noIndex> on /terms/ contradicts the registry and throws; the noIndex the existing pages pass agrees", async () => {
	// The reviewer's input: noIndex on terms.astro's <Base>, the registry entry left indexable: true. Base looks the page
	// up by URL (Astro hands /terms/ its path as /terms/) and runs the same check as for a page passed by key.
	const publication = await resolvePublication({ providers: [existingProvider, homeProvider], ledger: {}, mode: "build" });
	const terms = governingPage(publication, "/terms/");
	assert.throws(() => registryNoIndex(terms, true), /Base: page terms en is indexable in the registry, but the template passes noIndex=\{true\}/);
	assert.equal(registryNoIndex(terms, undefined), false, "terms.astro as it is");
	// 404.astro, blog/index.astro and blog/[...slug].astro pass noIndex; the registry marks 404 and /blog/ not indexable.
	for (const [pathname, file] of [["/404", "src/pages/404.astro"], ["/blog/", "src/pages/blog/index.astro"], ["/blog/a-post/", "src/pages/blog/[...slug].astro"]]) {
		assert.match(read(file), /\bnoIndex\b/, file);
		assert.equal(registryNoIndex(governingPage(publication, pathname), true), true, pathname);
		assert.throws(() => registryNoIndex(governingPage(publication, pathname), false), /is not indexable in the registry/, pathname);
	}
	const base = read("src/layouts/Base.astro");
	assert.match(base, /const governing = page \? undefined : governingPage\(publication, Astro\.url\.pathname\);/);
	assert.match(base, /\.\.\.\(governing \? \{ noIndex: registryNoIndex\(governing, seoOptions\.noIndex\) \} : \{\}\)/);
});
