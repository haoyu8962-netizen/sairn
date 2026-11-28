// The ordinary build (dist/, no fixture switch) carries no fixture article, term, directory entry or text: every
// learn and glossary page in dist/ comes from a file under src/content/, and no file anywhere in dist/ names a
// fixture slug, title or description of work package C (tests/fixtures/content/).

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LOCALES } from "../../src/i18n/locales.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = join(WEBSITE_ROOT, "dist");
const FIXTURES = join(WEBSITE_ROOT, "tests/fixtures/content");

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

function fixtureStrings() {
	const strings = new Set(["fixture-c-"]);
	for (const file of listFiles(FIXTURES).filter((path) => path.endsWith(".md"))) {
		for (const [, text] of readFileSync(file, "utf8").matchAll(/^(?:title|description): "?(.*?)"?$/gm)) {
			if (/fixture|フィクスチャ|夹具|픽스처/i.test(text)) strings.add(text.split("{{")[0].trim() || text);
		}
	}
	return [...strings];
}

test("dist/ has no file whose path names a fixture", () => {
	assert.ok(FILES.length > 5);
	assert.deepEqual(FILES.filter((file) => /fixture/i.test(file)), []);
});

test("no file in dist/ carries a fixture slug or a fixture title", () => {
	const strings = fixtureStrings();
	assert.ok(strings.length > 10, "expected the fixture titles");
	const hits = [];
	for (const file of FILES.filter((path) => /\.(?:html|xml|json|txt|js|css)$/.test(path))) {
		const text = readFileSync(join(DIST, file), "utf8");
		for (const string of strings) if (text.includes(string)) hits.push(`${file}: "${string}"`);
	}
	assert.deepEqual(hits, []);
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
