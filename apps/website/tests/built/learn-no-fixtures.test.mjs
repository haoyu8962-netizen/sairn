// The ordinary build (dist/, no fixture switch) carries no fixture article or term: every learn and glossary page in
// dist/ is a page published.json lists and comes from a file under src/content/. No file is told a fixture by a slug,
// a title or the word "fixture" in it (review of the integration branch, 2026-11-30, B important 1: the real slug
// hardware-fixture-c-alignment held "fixture-c-", which this test looked for): the pages of C's fixture provider are
// held away from the ordinary build by the providers' flag, in tests/built/integration-site.test.mjs.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LOCALES } from "../../src/i18n/locales.ts";
import { readPublished } from "./page-types.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = join(WEBSITE_ROOT, "dist");

assert.ok(existsSync(join(DIST, "index.html")), "dist/index.html is missing: run `astro build` before test:dist");

function listFiles(directory) {
	if (!existsSync(directory)) return [];
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}

const FILES = listFiles(DIST).map((file) => relative(DIST, file).split("\\").join("/"));
const SEGMENTS = new Set(LOCALES.map((locale) => locale.segment).filter(Boolean));

test("every file under a learn or glossary directory of dist/ is the HTML of a page published.json lists", () => {
	// By registration, not by the word "fixture" in a path, which a real article's slug may carry (review of the
	// integration branch, 2026-11-29: learn/testing-fixture failed here). Which providers' pages may be published at
	// all is held to the fixture providers' own flag by tests/built/integration-site.test.mjs.
	assert.ok(FILES.length > 5);
	const published = readPublished(WEBSITE_ROOT, process.env);
	assert.ok(published, "the build wrote published.json");
	const listed = new Set([...published.pages, ...published.notices].map((entry) => entry.file));
	const unlisted = FILES.filter((file) => {
		const parts = file.split("/");
		const rest = SEGMENTS.has(parts[0]) ? parts.slice(1) : parts;
		return (rest[0] === "learn" || rest[0] === "glossary") && rest.length > 1 && !listed.has(file);
	});
	assert.deepEqual(unlisted, []);
});

test("every learn and glossary page in dist/ comes from a file under src/content/", () => {
	for (const file of FILES.filter((path) => path.endsWith("index.html"))) {
		const parts = file.split("/");
		const rest = SEGMENTS.has(parts[0]) ? parts.slice(1) : parts;
		if (rest[0] !== "learn" && rest[0] !== "glossary") continue;
		if (rest.length === 2) {
			assert.ok(existsSync(join(WEBSITE_ROOT, "src/content", rest[0])), `${file}: a directory page without any ${rest[0]} file`);
			continue;
		}
		const locale = LOCALES.find((entry) => entry.segment === (SEGMENTS.has(parts[0]) ? parts[0] : null));
		const source = join(WEBSITE_ROOT, "src/content", rest[0], rest[1], `${locale.file}.md`);
		assert.ok(existsSync(source), `${file} has no source file ${relative(WEBSITE_ROOT, source)}`);
	}
});
