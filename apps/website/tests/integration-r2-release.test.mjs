// The integration branch's second rework (review of 2026-11-30, int2-b.md, B important 1 and 2), built: in a copy of
// the website (market-config-copy.mjs) BTC's English page is released, three real articles whose titles or slug carry
// the word fixture are released (the reviewer's titles "Testing fixture" and "Test fixtures in markets", and the slug
// hardware-fixture-c-alignment), and the blog gets the reviewer's two posts: review-entry.md from the existing
// template, and a post whose front matter reads `slug: "nested-review" # stable address`. Then the ordinary
// `astro build` runs in the copy, and there the built tests of B, C, D and F must pass, none skipped: before this
// rework locale-page-rules rejected the titles, learn-no-fixtures the slug's "fixture-c-", the source test the first
// post and the registered-HTML check the commented slug.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { readReleaseFiles } from "../integrations/release-files.mjs";
import { copyOfWebsite, readJson, release, writeJson } from "./market-config-copy.mjs";

const DIST_TESTS = [
	"tests/built/learn-fixture-build.test.mjs",
	"tests/built/locale-page-rules.test.mjs",
	"tests/built/learn-no-fixtures.test.mjs",
	"tests/built/integration-site.test.mjs",
	"tests/built/buttons.test.mjs",
	"tests/built/markets.test.mjs",
	"tests/built/i18n-site.test.mjs",
];

function run(args, cwd) {
	const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" };
	for (const name of Object.keys(env)) if (name.startsWith("WEBSITE_") || name === "NODE_TEST_CONTEXT") delete env[name];
	return new Promise((done) => {
		const child = spawn(process.execPath, args, { cwd, env });
		let output = "";
		child.stdout.on("data", (chunk) => (output += chunk));
		child.stderr.on("data", (chunk) => (output += chunk));
		child.on("close", (status) => done({ status, output }));
	});
}

const ARTICLES = [
	{ slug: "testing-fixture", title: "Testing fixture", description: "How a test fixture holds a part in place." },
	{ slug: "test-fixtures-in-markets", title: "Test fixtures in markets", description: "Why test fixtures matter for a market." },
	{ slug: "hardware-fixture-c-alignment", title: "Hardware fixture alignment", description: "Aligning a hardware fixture, step by step." },
];

const POSTS = {
	"review-entry.md": '---\ntitle: "Review entry"\ndescription: "A first post written from the existing template."\ndate: 2026-11-28\n---\n\nA first post.\n',
	"nested.md": '---\ntitle: "Nested review"\ndescription: "A post with its own address."\ndate: 2026-11-28\nslug: "nested-review" # stable address\n---\n\nA second post.\n',
};

/** A real article made from C's fixture guide, its fixture words taken out, under `slug` with `title`. */
function writeArticle(website, { slug, title, description }) {
	const fixtures = join(website, "tests/fixtures/content");
	const article = readFileSync(join(fixtures, "learn/fixture-c-guide/en.md"), "utf8")
		.replace("id: fixture-c-guide", "id: SLUG")
		.replace(/fixture/gi, "sample")
		.replace("title: How {{value:brand.name}} shows trading fees", `title: ${title}`)
		.replace(/^description: .*$/m, `description: "${description}"`)
		.replace("id: SLUG", `id: ${slug}`)
		.replace(/related: \[[^\]]*\]/, "related: []")
		.replace(/answers:\n(?: {2}.*\n)+/, `answers:\n  - group: ${slug}.what_is\n    anchor: what-the-rate-is\n`);
	assert.match(article, new RegExp(`^title: ${title}$`, "m"));
	mkdirSync(join(website, `src/content/learn/${slug}`), { recursive: true });
	writeFileSync(join(website, `src/content/learn/${slug}/en.md`), article);
	const facts = JSON.parse(readFileSync(join(fixtures, "facts/learn/fixture-c-guide.json"), "utf8"));
	facts.key = `learn/${slug}`;
	facts.facts = facts.facts.map((fact) => ({ ...fact, validUntil: "2099-12-31" }));
	mkdirSync(join(website, "src/content/facts/learn"), { recursive: true });
	writeFileSync(join(website, `src/content/facts/learn/${slug}.json`), `${JSON.stringify(facts, null, "\t")}\n`);
}

test("real titles and slugs with the word fixture, BTC and the reviewer's two blog posts: every built test passes", async () => {
	const { root, website } = copyOfWebsite();
	try {
		await release(website, ["BTC"], ["en"]);
		const ledger = readJson(website, "src/data/publish-ledger.json");
		for (const article of ARTICLES) {
			writeArticle(website, article);
			ledger[`learn/${article.slug}`] = { en: { publishedAt: "2026-11-28T06:00:00Z", revision: 2, valuesHash: "ab12", modifiedAt: null } };
		}
		writeJson(website, "src/data/publish-ledger.json", ledger);
		mkdirSync(join(website, "src/content/blog"), { recursive: true });
		for (const [name, text] of Object.entries(POSTS)) writeFileSync(join(website, "src/content/blog", name), text);

		const build = await run(["--input-type=module", "-e", 'const { build } = await import("astro"); await build({ logLevel: "error" }); process.exit(0);'], website);
		assert.equal(build.status, 0, build.output.slice(-3000));
		const { published } = readReleaseFiles(join(website, ".release"));
		for (const article of ARTICLES) assert.ok(published.pages.some((page) => page.key === `learn/${article.slug}` && page.locale === "en"), `${article.slug} is published`);
		assert.ok(published.pages.some((page) => page.key === "markets/btc" && page.locale === "en"), "BTC's page is published");
		const titles = (file) => /<title>([^<]*)<\/title>/.exec(readFileSync(join(website, "dist", file), "utf8"))?.[1] ?? "";
		assert.match(titles("learn/testing-fixture/index.html"), /^Testing fixture/);

		const tests = await run(["--experimental-strip-types", "--disable-warning=ExperimentalWarning", "--test", ...DIST_TESTS], website);
		assert.equal(tests.status, 0, tests.output.split("\n").filter((line) => !/^\s+at /.test(line)).join("\n").slice(-6000));
		assert.match(tests.output, /ℹ fail 0/);
		assert.match(tests.output, /ℹ skipped 0/);
		// The posts as Astro built them: the commented slug gives /blog/nested-review/. The website's own posts, once
		// there are any, are copied with it: one /blog/[...slug] entry each (merge of integration round 3: with the first
		// real post in the source, the fixed list of two posts failed `pnpm test`, B important 1's case).
		const entries = published.staticPages.map((page) => `${page.route} ${page.file}`);
		for (const expected of ["/404 404.html", "/blog blog/index.html", "/blog/[...slug] blog/nested-review/index.html", "/blog/[...slug] blog/review-entry/index.html"]) {
			assert.equal(entries.filter((entry) => entry === expected).length, 1, expected);
		}
		// Every post of the collection, in subdirectories too (src/content/blog/notes/limits.md is /blog/notes/limits/;
		// round 3 check, B important 2).
		// A draft (`draft: true`) is left out of the build, so it has no entry (round 3 re-check).
		const posts = readdirSync(join(website, "src/content/blog"), { recursive: true })
			.filter((name) => /\.mdx?$/.test(String(name)))
			.filter((name) => !/^draft:\s*true\s*$/m.test(readFileSync(join(website, "src/content/blog", String(name)), "utf8").split(/\n---\s*\n/)[0]));
		const others = entries.filter((entry) => !["/404 404.html", "/blog blog/index.html"].includes(entry));
		assert.equal(others.length, posts.length, `one entry per post: ${entries.join(", ")}`);
		for (const entry of others) assert.match(entry, /^\/blog\/\[\.\.\.slug\] blog\/(?:[a-z0-9-]+\/)+index\.html$/, entry);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
