// The third round of the review of 2026-11-29 (work package B, step 2), in node: the release directory is compared
// with dist/ by device and inode, so another name of dist/ (other case on a case-insensitive file system, a linked
// parent) fails like dist/ itself (blocker); the plain build's static pages beyond published.json are the registry's
// (item 2); the plan tests pick fixture entries by the provider's flag, not by a word in the key (merge seam). The
// build-level cases run in tests/i18n-site-build.test.mjs.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { finishBuild, MANIFEST_ROUTE, STATIC_ROUTES } from "../integrations/publication.mjs";
import { assertOutsideDist, assertReleaseTarget, RELEASE_FILES } from "../integrations/release-files.mjs";
import { EXISTING_PAGES } from "../src/lib/publication/providers/existing.ts";
import { bFixtureIds, fixturePlanEntries } from "./fixture-inventory.mjs";

const NO_STEPS = join(tmpdir(), "no-such-build-steps-directory");

/** True when both paths exist and are one file or directory. */
const same = (a, b) => existsSync(a) && existsSync(b) && statSync(a).dev === statSync(b).dev && statSync(a).ino === statSync(b).ino;

/** A site directory with dist/ holding the manifest data the build serves, and a link `via` to the site directory. */
function site() {
	const root = mkdtempSync(join(tmpdir(), "release-alias-"));
	const dist = join(root, "site", "dist");
	mkdirSync(dist, { recursive: true });
	writeFileSync(join(dist, MANIFEST_ROUTE.slice(1)), JSON.stringify({ mode: "build", pages: [], excluded: [], notices: [] }));
	writeFileSync(join(dist, "index.html"), "<!doctype html>");
	symlinkSync(join(root, "site"), join(root, "via"));
	const finish = (release) => finishBuild(dist, { directory: NO_STEPS, env: { WEBSITE_RELEASE_DIR: release }, siteUrl: "https://example.test" });
	return { root, dist, finish };
}

test("blocker: WEBSITE_RELEASE_DIR spelled …/DIST is dist/ wherever the file system says so; nothing is written", async () => {
	// The reviewer's input. APFS (this machine) and NTFS ignore case, so …/DIST is dist/ and the hook must refuse it; on
	// a case-sensitive file system …/DIST is a directory of its own and the manifests go there.
	const { root, dist, finish } = site();
	try {
		const alias = join(root, "site", "DIST");
		if (same(alias, dist)) {
			await assert.rejects(finish(alias), /lies inside dist\//);
			for (const name of RELEASE_FILES) assert.equal(existsSync(join(dist, name)), false, `${name} is not in dist/`);
			assert.ok(existsSync(join(dist, MANIFEST_ROUTE.slice(1))), "refused before the manifest data is read");
		} else {
			await finish(alias);
			for (const name of RELEASE_FILES) assert.ok(existsSync(join(alias, name)), name);
			for (const name of RELEASE_FILES) assert.equal(existsSync(join(dist, name)), false, name);
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("blocker: a linked parent with the last part in other case, and every manifest path below it, is dist/ too", () => {
	// The same kind of input: `via` is a link to the site directory, `Dist` the other-case name of dist/. Each name is
	// checked against what it is on this file system, so the test holds on a case-sensitive one as well.
	const { root, dist } = site();
	try {
		for (const release of [join(root, "via", "Dist"), join(root, "via", "Dist", ".release"), join(root, "VIA", "dist", "a", "b"), join(root, "Site", "DIST")]) {
			// The first existing part of the name, the one the check resolves.
			let existing = release;
			while (!existsSync(existing)) existing = join(existing, "..");
			const inside = [existing, join(existing, ".."), join(existing, "../.."), join(existing, "../../..")].some((candidate) => same(candidate, dist));
			if (inside) {
				assert.throws(() => assertOutsideDist(release, dist), /lies inside dist\//, release);
				assert.throws(() => assertReleaseTarget(join(release, "published.json"), dist), /lies inside dist\//, release);
			} else {
				assertOutsideDist(release, dist);
				assertReleaseTarget(join(release, "published.json"), dist);
			}
		}
		// Spelled exactly, through the link: dist/ on every file system.
		assert.throws(() => assertOutsideDist(join(root, "via", "dist", ".release"), dist), /lies inside dist\//);
		// A sibling whose name only starts like dist/ is outside, in any case.
		mkdirSync(join(root, "site", "dist-release"));
		assertOutsideDist(join(root, "via", "DIST-release"), dist);
		assertOutsideDist(join(root, "site", ".release"), dist);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("2: the static routes beyond published.json's pages are the registry's existing noindex pages and the posts below /blog/", () => {
	// The files themselves come from Astro at build time (published.json `staticPages`, integrations/publication.mjs);
	// here only the routes they may come from: one per existing noindex page, and the blog's post route below /blog/.
	const noindex = EXISTING_PAGES.filter((page) => !page.indexable);
	assert.deepEqual([...new Set(STATIC_ROUTES.values())].sort(), noindex.map((page) => page.key).sort());
	assert.deepEqual([...STATIC_ROUTES.keys()].sort(), ["/404", "/blog", "/blog/[...slug]"]);
	assert.ok(noindex.some((page) => page.subtree && page.key === STATIC_ROUTES.get("/blog/[...slug]")));
	// No route of the registry's pages (learn, glossary, markets, the language homes, the fixture route) is static.
	for (const route of ["/[...locale]/learn/[slug]", "/[...fixture]", "/[locale]", "/", "/terms"]) assert.equal(STATIC_ROUTES.has(route), false, route);
});

test("merge seam: plan entries are B's fixtures by the provider's flag; a real key containing \"fixture\" is not one", async () => {
	// The reviewer's input: a real article learn/testing-fixture (C's content) in the plain plan, listed as pending. The
	// old test took every key containing "fixture" for a fixture and failed on it.
	const ids = await bFixtureIds("plan");
	assert.ok(ids.has("learn/fixture-partial en"), "B's fixture article is a fixture");
	assert.ok(ids.size > 10);
	const plan = {
		commit: null,
		pages: [
			{ key: "learn/testing-fixture", type: "learn", locale: "en", status: "pending", reason: null, indexable: true, revision: 1, fingerprint: "0" },
			{ key: "terms", type: "existing", locale: "en", status: "live", reason: null, indexable: true },
		],
	};
	assert.deepEqual(fixturePlanEntries(plan, ids), []);
	const withFixture = { ...plan, pages: [...plan.pages, { key: "learn/fixture-partial", type: "learn", locale: "en", status: "live", reason: null, indexable: true }] };
	assert.deepEqual(fixturePlanEntries(withFixture, ids).map((entry) => entry.key), ["learn/fixture-partial"]);
	// The language homes (provider language-home) and the existing pages are never fixtures.
	for (const id of ids) assert.doesNotMatch(id, /^(?:home|terms|privacy|risk|support|blog|404) /);
});
