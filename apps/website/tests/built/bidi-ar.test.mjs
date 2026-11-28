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
import { launch } from "./browser.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ORIGIN = "https://site.test";
const ROUTE = "/ar/fixtures/bidi/";
const OUT = mkdtempSync(join(tmpdir(), "website-bidi-"));
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };

let browser;
let measured;

before(async () => {
	const run = spawnSync(process.execPath, ["tests/fixtures/bidi/build.mjs", OUT], {
		cwd: WEBSITE_ROOT,
		env: { ...process.env, WEBSITE_FIXTURES: "1", ASTRO_TELEMETRY_DISABLED: "1" },
		encoding: "utf8",
	});
	assert.equal(run.status, 0, `the fixture build failed:\n${run.stderr}`);
	browser = await launch();
	const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1 });
	await context.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== ORIGIN) return route.abort();
		const file = join(OUT, url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname);
		if (!file.startsWith(OUT) || !existsSync(file)) return route.fulfill({ status: 404, body: "" });
		return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
	});
	const page = await context.newPage();
	await page.goto(`${ORIGIN}${ROUTE}`);
	measured = await page.evaluate(measure);
	await context.close();
});

after(async () => {
	await browser?.close();
	rmSync(OUT, { recursive: true, force: true });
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
		const headers = [...section.querySelectorAll("table th")].map((cell) => cell.getBoundingClientRect().left);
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

/** Every assertion of this file for one half of the page, as a list of failures. */
function failures(variant) {
	const { values, headers, items, stop, lastValueLeft } = measured.sections[variant];
	const failed = [];
	for (const value of values) {
		const where = `${value.position}/${value.name}`;
		const visual = [...value.own].sort((a, b) => a.left - b.left).map((box) => box.char).join("");
		if (visual !== value.logical) failed.push(`${where}: drawn as "${visual}", written as "${value.logical}"`);
		const left = Math.min(...value.own.map((box) => box.left));
		const right = Math.max(...value.own.map((box) => box.right));
		const top = Math.min(...value.own.map((box) => box.top));
		const bottom = Math.max(...value.own.map((box) => box.bottom));
		const intruders = value.others.filter((box) => {
			const centre = (box.left + box.right) / 2;
			return centre > left + 0.5 && centre < right - 0.5 && box.bottom > top && box.top < bottom;
		});
		if (intruders.length > 0) failed.push(`${where}: split by "${intruders.map((box) => box.char).join("")}"`);
	}
	for (let index = 1; index < headers.length; index += 1) {
		if (!(headers[index - 1] > headers[index])) failed.push(`table: column ${index + 1} is not to the left of column ${index}`);
	}
	for (const [index, item] of items.entries()) {
		if (!(item.label > item.value)) failed.push(`list item ${index + 1}: the label is not to the right of its value`);
	}
	if (stop === null || !(stop < lastValueLeft)) failed.push("inline: the closing full stop is not at the left end of the sentence");
	return failed;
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

test("without the isolation component the same assertions fail", () => {
	const failed = failures("control");
	assert.ok(failed.length >= 1, "the control half without <Ltr> must fail at least one assertion");
	assert.ok(
		failed.some((failure) => /drawn as|split by/.test(failure)),
		`the failures concern the left-to-right values themselves: ${failed.join("; ")}`,
	);
});
