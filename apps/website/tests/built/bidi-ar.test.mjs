// Arabic mixed-direction rendering (work package F, deliverable 6; acceptance 8). Builds the site once more into a
// temporary directory with the test page of tests/fixtures/bidi/ injected (WEBSITE_FIXTURES=1; the ordinary build
// never has it, see locale-page-rules.test.mjs), opens it in headless Chromium and measures where each character is
// drawn. In the half that uses the shared <Ltr> component, every left-to-right value reads left to right in one
// piece, table columns run right to left, labels sit to the right of their values and the closing full stop sits at
// the left end of the sentence. The control half prints the same values without <Ltr>; at least one of the same
// assertions must fail there, which proves the test measures the isolation and not something else.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { bidiFailures } from "./bidi-rules.mjs";
import { launch } from "./browser.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ORIGIN = "https://site.test";
const ROUTE = "/ar/fixtures/bidi/";
// The same page with its <thead> tags removed and its <tr><th> row kept (review round 2, item 8): the browser moves
// that row into a <tbody>, so a header query that does not ask for thead finds three cells and the column check runs
// on the wrong row. Served from memory, never written to the build.
const NO_THEAD_ROUTE = "/ar/fixtures/bidi-no-thead/";
const OUT = mkdtempSync(join(tmpdir(), "website-bidi-"));
// The build's release manifests and content cache go to directories of their own (integration seam d): test:dist runs
// its files in parallel, and locale-page-rules.test.mjs and the other dist tests read the ordinary build's
// apps/website/.release/published.json, which a fixture build writing the default directory would replace.
const RELEASE_DIR = mkdtempSync(join(tmpdir(), "website-bidi-release-"));
const CACHE_DIR = mkdtempSync(join(tmpdir(), "website-bidi-cache-"));
const DEFAULT_PUBLISHED = join(WEBSITE_ROOT, ".release/published.json");
const readDefaultPublished = () => (existsSync(DEFAULT_PUBLISHED) ? readFileSync(DEFAULT_PUBLISHED, "utf8") : null);
let defaultPublishedBefore;
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };

let browser;
let measured;
let measuredWithoutThead;

before(async () => {
	defaultPublishedBefore = readDefaultPublished();
	const run = spawnSync(process.execPath, ["tests/fixtures/bidi/build.mjs", OUT, CACHE_DIR], {
		cwd: WEBSITE_ROOT,
		env: { ...process.env, WEBSITE_FIXTURES: "1", WEBSITE_RELEASE_DIR: RELEASE_DIR, ASTRO_TELEMETRY_DISABLED: "1" },
		encoding: "utf8",
	});
	assert.equal(run.status, 0, `the fixture build failed:\n${run.stderr}`);
	browser = await launch();
	const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1 });
	const built = readFileSync(join(OUT, ROUTE, "index.html"), "utf8");
	const withoutThead = built.replace(/<\/?thead\b[^>]*>/g, "");
	assert.equal((built.match(/<\/?thead\b/g) ?? []).length, 4, "both halves of the built page open and close a <thead>");
	await context.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== ORIGIN) return route.abort();
		if (url.pathname === NO_THEAD_ROUTE) return route.fulfill({ status: 200, contentType: "text/html", body: withoutThead });
		const file = join(OUT, url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname);
		if (!file.startsWith(OUT) || !existsSync(file)) return route.fulfill({ status: 404, body: "" });
		return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
	});
	const page = await context.newPage();
	await page.goto(`${ORIGIN}${ROUTE}`);
	measured = await page.evaluate(measure);
	await page.goto(`${ORIGIN}${NO_THEAD_ROUTE}`);
	measuredWithoutThead = await page.evaluate(measure);
	await context.close();
});

after(async () => {
	await browser?.close();
	for (const directory of [OUT, RELEASE_DIR, CACHE_DIR]) rmSync(directory, { recursive: true, force: true });
});

test("the fixture build writes its release manifests to its own directory, never to apps/website/.release/", () => {
	assert.ok(existsSync(join(RELEASE_DIR, "published.json")), "the bidi build's published.json is in its own release directory");
	assert.equal(readDefaultPublished(), defaultPublishedBefore, "apps/website/.release/published.json is the ordinary build's, unchanged");
});

/** Runs in the page: character boxes of every value, table header boxes, list labels and the inline full stop. */
function measure() {
	const charBoxes = (root, skip) => {
		const boxes = [];
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (skip?.contains(node)) continue;
			for (let index = 0; index < node.data.length; index += 1) {
				const char = node.data[index];
				if (/\s/.test(char)) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const rect = range.getBoundingClientRect();
				boxes.push({ char, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom });
			}
		}
		return boxes;
	};
	const sections = {};
	for (const section of document.querySelectorAll("section[data-variant]")) {
		const values = [...section.querySelectorAll("[data-ltr-case]")].map((element) => {
			const block = element.closest("h2, p, li, td, th");
			const own = charBoxes(element);
			const others = charBoxes(block, element);
			return {
				name: element.dataset.ltrCase,
				position: element.closest("[data-position]").dataset.position,
				logical: element.textContent.replace(/\s/g, ""),
				own,
				others,
				isolated: element.querySelector('bdi[dir="ltr"]') !== null,
			};
		});
		const headers = [...section.querySelectorAll("table > thead > tr > th")].map((cell) => cell.getBoundingClientRect().left);
		const items = [...section.querySelectorAll("li")].map((item) => ({
			label: item.querySelector("[data-label]").getBoundingClientRect().left,
			value: item.querySelector("[data-ltr-case]").getBoundingClientRect().right,
		}));
		const inline = section.querySelector('[data-position="inline"]');
		const stop = charBoxes(inline).filter((box) => box.char === ".").at(-1);
		const last = [...inline.querySelectorAll("[data-ltr-case]")].at(-1).getBoundingClientRect();
		sections[section.dataset.variant] = { values, headers, items, stop: stop?.left ?? null, lastValueLeft: last.left };
	}
	return { dir: document.documentElement.dir, lang: document.documentElement.lang, sections };
}

/** Every assertion of this file for one half of the page, as a list of failures (tests/built/bidi-rules.mjs). */
function failures(variant) {
	return bidiFailures(measured.sections[variant]);
}

test("the test page is right to left Arabic and uses the shared Ltr component only in its isolated half", () => {
	assert.equal(measured.dir, "rtl");
	assert.equal(measured.lang, "ar");
	const isolated = measured.sections.isolated.values;
	const control = measured.sections.control.values;
	assert.ok(isolated.length >= 10, "values inline, in the table, the list and the heading");
	assert.deepEqual(new Set(isolated.map((value) => value.position)), new Set(["heading", "inline", "table", "list"]));
	assert.ok(isolated.every((value) => value.isolated), "every isolated value renders through <Ltr> (a <bdi dir=ltr>)");
	assert.ok(control.every((value) => !value.isolated));
	assert.deepEqual(
		control.map((value) => `${value.position}/${value.name}`),
		isolated.map((value) => `${value.position}/${value.name}`),
		"both halves hold the same values in the same places",
	);
});

test("left-to-right values stay whole and in order; columns, labels and punctuation follow the reading direction", () => {
	assert.deepEqual(failures("isolated"), []);
});

test("a table whose header row lost its <thead> fails the column check (review round 2, item 8)", () => {
	assert.deepEqual(measured.sections.isolated.headers.length, 3, "the page itself has its three header cells in <thead>");
	assert.ok(
		bidiFailures(measuredWithoutThead.sections.isolated).includes("table: 0 header columns measured, expected 3"),
		JSON.stringify(bidiFailures(measuredWithoutThead.sections.isolated)),
	);
});

test("without the isolation component the same assertions fail", () => {
	const failed = failures("control");
	assert.ok(failed.length >= 1, "the control half without <Ltr> must fail at least one assertion");
	assert.ok(
		failed.some((failure) => /drawn as|split by/.test(failure)),
		`the failures concern the left-to-right values themselves: ${failed.join("; ")}`,
	);
});
