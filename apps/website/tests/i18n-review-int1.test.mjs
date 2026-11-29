// Work package B on the integration branch, first rework (review of 2026-11-29, int-b.md), the parts that need no
// build of their own (the first market release and the first blog post are built in tests/market-first-release.test.mjs,
// the fixture inventory is read from the merged fixture build in tests/built/integration-site.test.mjs, two plans at
// once run in tests/publication-plan.test.mjs):
//   - important 2: a blog post whose source is in the blog collection is a registered HTML file; one without is not;
//   - important 3: the language-home route renders the language-home provider's pages only;
//   - minor 1: the header and the footer drop the "Markets" anchor by one rule once /markets/ exists.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { provider as fixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as siteFixtureProvider } from "../src/lib/publication/providers/fixtures-site.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { LANGUAGE_HOME_PROVIDER, languageHomeRoutes, withoutReplacedAnchors } from "../src/lib/publication/navigation.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import { blogPostFiles, checkRegisteredHtml, UNLISTED_STATIC_FILES } from "./i18n-site-checks.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("a blog post with its source in the blog collection passes the registered-HTML check; a file under /blog/ without one fails", () => {
	const root = mkdtempSync(join(tmpdir(), "blog-posts-"));
	try {
		const blog = join(root, "src/content/blog");
		mkdirSync(join(blog, "Notes"), { recursive: true });
		// The reviewer's input: src/content/blog/review-entry.md, written from the existing template.
		writeFileSync(join(blog, "review-entry.md"), '---\ntitle: "Review entry"\ndescription: "A post."\ndate: 2026-11-28\n---\n\nText.\n');
		writeFileSync(join(blog, "draft-post.md"), '---\ntitle: "Draft"\ndescription: "Not yet."\ndate: 2026-11-28\ndraft: true\n---\n\nText.\n');
		writeFileSync(join(blog, "Notes/Second Post.md"), '---\ntitle: "Second"\ndescription: "A post."\ndate: 2026-11-28\n---\n\nText.\n');
		writeFileSync(join(blog, "renamed.md"), '---\ntitle: "Renamed"\ndescription: "A post."\ndate: 2026-11-28\nslug: other-name\n---\n\nText.\n');
		const posts = blogPostFiles(root).sort();
		assert.deepEqual(posts, ["blog/notes/second-post/index.html", "blog/other-name/index.html", "blog/review-entry/index.html"]);
		const site = (files) => ({ published: { pages: [], notices: [] }, pages: files.map((file) => ({ file })) });
		const allowed = [...UNLISTED_STATIC_FILES, ...posts];
		checkRegisteredHtml(site(["404.html", "blog/index.html", "blog/review-entry/index.html"]), allowed);
		// The earlier review's input stays refused: a fixture's <main> moved to /blog/review-note/, no source file.
		assert.throws(() => checkRegisteredHtml(site(["blog/review-note/index.html"]), allowed), /every HTML file of dist\/ is a page or notice/);
		// A draft is not built, so its file is not allowed either.
		assert.throws(() => checkRegisteredHtml(site(["blog/draft-post/index.html"]), allowed), /every HTML file of dist\/ is a page or notice/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
	// The site's own collection is what the check reads by default (none yet: the list is empty, not an error).
	assert.ok(Array.isArray(blogPostFiles()));
});

test("the language-home route renders the language-home provider's pages only, not a home another provider declares", async () => {
	// The reviewer's premise: a fixture build without language-home, and another provider declaring Arabic `home`.
	const foreign = {
		id: "foreign-home",
		fixture: true,
		derived: () => [{ key: "home", path: "/", title: "Home", locales: ["ar"], includes: (page) => ["learn", "glossary", "market"].includes(page.type), hreflangGroup: null }],
	};
	const without = await resolvePublication({ providers: [existingProvider, fixtureProvider, siteFixtureProvider, foreign], ledger: {}, mode: "build", fixtures: true });
	const arabic = without.get("home", "ar");
	assert.ok(arabic?.generated, "the other provider's Arabic home is generated");
	assert.equal(arabic.provider, "foreign-home");
	assert.deepEqual(languageHomeRoutes(without), [], "the route does not render it");
	// With the language-home provider, the route renders exactly its homes.
	const withHomes = await resolvePublication({ providers: [existingProvider, fixtureProvider, siteFixtureProvider, homeProvider], ledger: {}, mode: "build", fixtures: true });
	const routes = languageHomeRoutes(withHomes);
	assert.ok(routes.length > 0);
	assert.ok(routes.every((page) => page.provider === LANGUAGE_HOME_PROVIDER && page.key === "home"));
	assert.equal(homeProvider.id, LANGUAGE_HOME_PROVIDER);
	// The route takes its pages from that function.
	const route = readFileSync(join(WEBSITE_ROOT, "src/pages/[locale]/index.astro"), "utf8");
	assert.match(route, /return languageHomeRoutes\(publication\)/);
});

test("the header and the footer drop the Markets anchor by the same rule once /markets/ is generated", () => {
	const anchors = [
		{ label: "Markets", href: "/#markets" },
		{ label: "Fees", href: "/#fees" },
	];
	assert.deepEqual(withoutReplacedAnchors(anchors, []), anchors);
	assert.deepEqual(withoutReplacedAnchors(anchors, [{ key: "learn", label: "nav.learn", href: "/learn/" }]), anchors);
	assert.deepEqual(withoutReplacedAnchors(anchors, [{ key: "markets", label: "nav.markets", href: "/markets/" }]).map((anchor) => anchor.href), ["/#fees"]);
	// Both components use it (the footer listed /#markets next to /markets/ before).
	for (const file of ["src/components/Nav.astro", "src/components/Footer.astro"]) {
		const source = readFileSync(join(WEBSITE_ROOT, file), "utf8");
		assert.match(source, /withoutReplacedAnchors\(\s*\[\s*\{ label: "Markets", href: "\/#markets"/, file);
	}
});
