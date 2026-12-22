// How an article's body and key points reach the page (2026-12-19, the rendering fixes): key points take **bold** and
// nothing else (key-points.ts, through the schema and F's checker); body images are read from public/, sized from
// their headers and checked (images.ts, the build and the checker); a heading whose text holds a value token gets an id
// without it; tables sit in a scroll container, aligned without inline styles (markdown.ts). The browser side is the
// rendering acceptance test in tests/built/learn-fixture-build.test.mjs.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { checkFiles, loadRuleSet } from "../scripts/content-rules/checker.mjs";
import { imageQualityProblems, imageSize, publicImagePath, readBodyImages, sizeBodyImages } from "../src/lib/learn/images.ts";
import { keyPointParts, keyPointProblems, keyPointText } from "../src/lib/learn/key-points.ts";
import { applyAnchors, checkFinalIds, transformHtml, wrapTables } from "../src/lib/learn/markdown.ts";
import { buildContentReport, ContentError } from "../src/lib/learn/pages.ts";
import { factsSchema, learnSchema } from "../src/lib/learn/schema.ts";
import { titleParts, withHeadingBreaks } from "../src/lib/learn/title.ts";
import { TEMPLATE_IDS } from "./learn-template-sources.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RULES = loadRuleSet({ localesDir: resolve(WEBSITE_ROOT, "tests/fixtures/content-rules/locales") });
const WORK = mkdtempSync(join(tmpdir(), "learn-rendering-"));
after(() => rmSync(WORK, { recursive: true, force: true }));

/** A PNG of `width` × `height`, one grey row repeated: a real file, small enough to write in a test. */
function png(width, height) {
	const chunk = (type, data) => {
		const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(crc32(body));
		return Buffer.concat([length, body, crc]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 0, 0, 0, 0], 8);
	const row = Buffer.alloc(width + 1, 0x80);
	row[0] = 0;
	const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", pixels), chunk("IEND", Buffer.alloc(0))]);
}

function crc32(bytes) {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
	}
	return (crc ^ 0xffffffff) >>> 0;
}

/** A baseline JPEG's markers up to its frame header: SOI, an APP0 segment, SOF0 with the size. */
function jpeg(width, height) {
	const app0 = [0xff, 0xe0, 0x00, 0x10, ...Buffer.from("JFIF\0", "ascii"), 1, 1, 0, 0, 1, 0, 1, 0, 0];
	const sof0 = [0xff, 0xc0, 0x00, 0x11, 8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
	return Buffer.from([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xd9]);
}

function webp(chunk, payload) {
	const bytes = Buffer.alloc(40);
	bytes.write("RIFF", 0, "ascii");
	bytes.writeUInt32LE(32, 4);
	bytes.write("WEBP", 8, "ascii");
	bytes.write(chunk, 12, "ascii");
	bytes.writeUInt32LE(20, 16);
	bytes.set(payload, 20);
	return bytes;
}

function publicDir(name, files) {
	const root = join(WORK, name);
	for (const [path, bytes] of Object.entries(files)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), bytes);
	}
	return root;
}

test("key points: **bold** runs become strong parts; the text a reader sees has no markers", () => {
	assert.deepEqual(keyPointParts("基础费率来自**费用配置**。"), [
		{ text: "基础费率来自", strong: false },
		{ text: "费用配置", strong: true },
		{ text: "。", strong: false },
	]);
	assert.deepEqual(keyPointParts("**All** of it"), [
		{ text: "All", strong: true },
		{ text: " of it", strong: false },
	]);
	assert.deepEqual(keyPointParts("Plain."), [{ text: "Plain.", strong: false }]);
	assert.deepEqual(keyPointParts("An **unpaired one."), [{ text: "An **unpaired one.", strong: false }], "an unpaired marker stays text (and is a problem)");
	assert.equal(keyPointText("**No** KYC"), "No KYC");
	assert.equal(keyPointText("S&P 500 and 2 < 3 stay text."), "S&P 500 and 2 < 3 stay text.");
});

test("key points: only **bold**; links, code, single * or _, #, ~~, escapes, autolinks, references and tags are problems", () => {
	for (const point of ["Plain text.", "费率来自**费用配置**。", "**Two** bold **runs**.", "S&P 500, 2 < 3 and 5% stay text.", "Fees (taker) apply: see the summary."]) {
		assert.deepEqual(keyPointProblems(point), [], point);
	}
	for (const [point, pattern] of [
		["See [the fees](/learn/fees/).", /a link or image/],
		["See [the fees][fees].", /a link or image/],
		["A picture ![x](/a.png).", /a link or image/],
		["Use `code` here.", /a backtick/],
		["An *emphasis* here.", /a single \*/],
		["A ***triple*** here.", /a single \*/],
		["An _emphasis_ here.", /an _/],
		["# A heading", /a # \(heading\)/],
		["Old ~~price~~.", /~~/],
		["An \\*escape.", /a backslash/],
		["Go to <https://example.com>.", /an autolink/],
		["A &amp; reference.", /a character reference/],
		["A <b>tag</b>.", /raw HTML "<b>"/],
		["An **unpaired marker.", /a \*\* without its pair/],
		["An empty **** run.", /an empty \*\*…\*\* run/],
		["A ** spaced** run.", /starts or ends with a space/],
		["The {{value:**brand.name**}} fee.", /a \*\* inside a value token/],
		["The {**{value:brand.name}}** fee.", /a \*\* inside a value token/],
		["The {{value:brand.name**}}** fee.", /a \*\* inside a value token/],
	]) {
		const problems = keyPointProblems(point);
		assert.ok(problems.some((problem) => pattern.test(problem)), `${point}: ${problems.join("; ")}`);
	}
	assert.deepEqual(keyPointProblems("The **{{value:brand.name}}** fee and {{value:fee.taker.base}}."), [], "** around a whole token is bold");
});

test("key points: the learn schema fails the build on any other syntax and accepts **bold**", () => {
	const data = (keyPoints) => ({
		id: "guide",
		locale: "en",
		title: "Title",
		description: "A description.",
		keyPoints,
		revision: 1,
		rules: [],
		claims: [],
		answers: [],
		related: [],
		nativeReviewed: false,
	});
	assert.doesNotThrow(() => learnSchema.parse(data(["**One**.", "Two.", "Three."])));
	const result = learnSchema.safeParse(data(["One.", "See [fees](/learn/fees/).", "Three."]));
	assert.equal(result.success, false);
	assert.deepEqual(result.error.issues[0].path, ["keyPoints", 1]);
	assert.match(result.error.issues[0].message, /key point "See \[fees\]\(\/learn\/fees\/\)\.": a link or image .*\*\*bold\*\* as its only markup/);
});

test("images: sizes from PNG, JPEG and WebP headers; anything else is unreadable", () => {
	assert.deepEqual(imageSize(png(1440, 900)), { width: 1440, height: 900 });
	assert.deepEqual(imageSize(jpeg(2000, 1200)), { width: 2000, height: 1200 });
	assert.deepEqual(imageSize(webp("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0xa0, 0x05, 0x84, 0x03])), { width: 1440, height: 900 });
	const lossless = ((1440 - 1) | ((900 - 1) << 14)) >>> 0;
	assert.deepEqual(imageSize(webp("VP8L", [0x2f, lossless & 0xff, (lossless >> 8) & 0xff, (lossless >> 16) & 0xff, (lossless >>> 24) & 0xff])), { width: 1440, height: 900 });
	assert.deepEqual(imageSize(webp("VP8X", [0, 0, 0, 0, 0x9f, 0x05, 0x00, 0x83, 0x03, 0x00])), { width: 1440, height: 900 });
	assert.equal(imageSize(Buffer.from("GIF89a\x01\x00\x01\x00", "latin1")), null);
	assert.equal(imageSize(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")), null);
	assert.equal(imageSize(png(1440, 900).subarray(0, 20)), null, "a cut header");
});

test("images: only a root-relative PNG, JPEG or WebP path on this site names a file under public/", () => {
	assert.deepEqual(publicImagePath("/learn-images/buy%20panel.png"), { segments: ["learn-images", "buy panel.png"] });
	assert.deepEqual(publicImagePath("/a/b.JPEG"), { segments: ["a", "b.JPEG"] });
	for (const src of ["https://example.com/a.png", "//example.com/a.png", "learn-images/a.png", "../a.png", "/a/../../b.png", "/a.png?v=2", "/a.png#x", "data:image/png;base64,AA", "/%E0%A4%A.png"]) {
		assert.ok("problem" in publicImagePath(src), src);
	}
	assert.match(publicImagePath("/learn-images/a.gif").problem, /write a PNG, JPEG or WebP file/);
	assert.match(publicImagePath("/learn-images/a.svg").problem, /write a PNG, JPEG or WebP file/);
});

test("images: read from the first root that has them; a missing, unreadable or foreign image is a problem with its src", () => {
	const fixtures = publicDir("roots-fixture", { "img/b.png": png(1600, 900) });
	const site = publicDir("roots-site", { "img/a.png": png(1440, 900), "img/broken.png": Buffer.from("not an image") });
	const html = '<p><img src="/img/a.png" alt="A"></p><p><img src="/img/b.png" alt="B"><img src="/img/a.png" alt="A again"></p><p><img src="/img/none.png" alt=""><img src="/img/broken.png" alt=""><img src="https://example.com/x.png" alt=""></p>';
	const read = readBodyImages(html, [site, fixtures]);
	assert.deepEqual([...read.sizes], [
		["/img/a.png", { width: 1440, height: 900 }],
		["/img/b.png", { width: 1600, height: 900 }],
	]);
	assert.deepEqual(
		read.problems.map((problem) => problem.src),
		["/img/none.png", "/img/broken.png", "https://example.com/x.png"],
	);
	assert.match(read.problems[0].message, /image "\/img\/none\.png": no such file under public\/ \(public\/img\/none\.png\)/);
	assert.match(read.problems[1].message, /not a PNG, JPEG or WebP file whose size can be read/);
	assert.match(read.problems[2].message, /from the site root/);
});

test("images: a file name is matched letter case and all, as the site's storage matches it", () => {
	const site = publicDir("roots-case", { "img/Panel.png": png(1440, 900) });
	assert.deepEqual([...readBodyImages('<p><img src="/img/Panel.png" alt=""></p>', [site]).sizes.keys()], ["/img/Panel.png"]);
	const read = readBodyImages('<p><img src="/img/panel.png" alt=""><img src="/IMG/Panel.png" alt=""></p>', [site]);
	assert.deepEqual([...read.sizes], []);
	assert.deepEqual(
		read.problems.map((problem) => problem.src),
		["/img/panel.png", "/IMG/Panel.png"],
	);
	for (const problem of read.problems) assert.match(problem.message, /no such file under public\//);
	// On a file system that ignores case (macOS) the problem says why the file it would find does not count.
	if (existsSync(join(site, "img/panel.png"))) assert.match(read.problems[0].message, /differs only in letter case/);
});

test("images: flatter than 1:4 or narrower than twice the column is a quality problem", () => {
	assert.deepEqual(imageQualityProblems("/a.png", { width: 1440, height: 900 }), []);
	assert.deepEqual(imageQualityProblems("/a.png", { width: 1344, height: 336 }), [], "exactly 1:4 and exactly 1344 wide pass");
	const flat = imageQualityProblems("/a.png", { width: 2000, height: 400 });
	assert.equal(flat.length, 1);
	assert.match(flat[0], /image "\/a\.png" is 2000×400, flatter than 1:4: it shows 125 px tall across the 624 px column/);
	const narrow = imageQualityProblems("/a.png", { width: 800, height: 600 });
	assert.equal(narrow.length, 1);
	assert.match(narrow[0], /800 px wide, under 1344 \(over twice the 624 px column\)/);
	assert.equal(imageQualityProblems("/a.png", { width: 1000, height: 100 }).length, 2);
});

test("images: the template writes the size and async decoding on each sized <img>, and lazy loading from the second on", () => {
	const sizes = new Map([["/img/a.png", { width: 1440, height: 900 }]]);
	assert.equal(
		sizeBodyImages('<p><img src="/img/a.png" alt="面板"></p><p><img src="/img/a.png" alt="x" /></p><p><img src="/img/other.png" alt=""></p>', sizes),
		'<p><img src="/img/a.png" alt="面板" width="1440" height="900" decoding="async"></p><p><img src="/img/a.png" alt="x" width="1440" height="900" loading="lazy" decoding="async"></p><p><img src="/img/other.png" alt=""></p>',
	);
});

test("images: the build fails on a missing image, naming the file, and warns on a flat or narrow one", () => {
	const root = publicDir("build", { "learn-images/good.png": png(1440, 900), "learn-images/flat.png": png(2000, 300) });
	const values = { snapshot: { schemaVersion: 1, fetchedAt: "2026-11-28T00:00:00Z", source: "test", dexes: [{ dex: "", fullName: null, markets: [] }] } };
	const entry = (image) => ({
		id: "guide/en",
		filePath: "src/content/learn/guide/en.md",
		data: learnSchema.parse({ id: "guide", locale: "en", title: "Title", description: "A description.", keyPoints: ["One.", "Two.", "Three."], revision: 1, rules: [], claims: [], answers: [], related: [], nativeReviewed: false }),
		body: `Lead.\n\n## Basics {#basics}\n\n![A panel](${image})\n`,
		rendered: { html: `<p>Lead.</p>\n<h2 id="basics-basics">Basics {#basics}</h2>\n<p><img src="${image}" alt="A panel"></p>` },
	});
	const facts = { id: "learn/guide", filePath: "src/content/facts/learn/guide.json", data: factsSchema.parse({ key: "learn/guide", revision: 1, criticalChangedInRevision: 1, facts: [{ id: "F1", critical: true, validUntil: "2099-12-31", checkedOn: "2026-01-01", anchors: [], dependsOn: [] }] }) };
	const report = (image) =>
		buildContentReport({ learn: [entry(image)], glossary: [], facts: [facts], pointers: [], values, now: new Date("2026-12-01T12:00:00Z"), scope: "real", templateIds: TEMPLATE_IDS, imageRoots: [root] });
	const good = report("/learn-images/good.png");
	assert.deepEqual(good.warnings.filter((warning) => /image/.test(warning)), []);
	const flat = report("/learn-images/flat.png");
	assert.ok(flat.warnings.some((warning) => /^src\/content\/learn\/guide\/en\.md: image "\/learn-images\/flat\.png" is 2000×300, flatter than 1:4/.test(warning)), flat.warnings.join("\n"));
	assert.throws(
		() => report("/learn-images/missing.png"),
		(error) => error instanceof ContentError && /guide\/en\.md: image "\/learn-images\/missing\.png": no such file under public\//.test(error.message),
	);
});

test("a heading whose text holds a value token gets an id without the token; explicit anchors and other headings keep theirs", () => {
	assert.equal(
		applyAnchors('<h3 id="哪些地区不能用-valuebrandname">哪些地区不能用 {{value:brand.name}}</h3>'),
		'<h3 id="哪些地区不能用">哪些地区不能用 {{value:brand.name}}</h3>',
	);
	assert.equal(applyAnchors('<h3 id="valuefeetakerbase-for-takers">{{value:fee.taker.base}} for <em>takers</em>?</h3>'), '<h3 id="for-takers">{{value:fee.taker.base}} for <em>takers</em>?</h3>');
	assert.equal(applyAnchors('<h3 id="valuebrandname">{{value:brand.name}}</h3>'), '<h3 id="heading">{{value:brand.name}}</h3>', "nothing left: a fixed fallback");
	assert.equal(applyAnchors('<h3 id="where-valuebrandname-where">Where {{value:brand.name}} {#where}</h3>'), '<h3 id="where">Where {{value:brand.name}}</h3>');
	assert.equal(applyAnchors('<h3 id="plain-heading">Plain heading</h3>'), '<h3 id="plain-heading">Plain heading</h3>');
	assert.equal(
		applyAnchors('<h3 id="fees-on-valuex--whats-new">Fees on {{value:x}} — what’s new?</h3>'),
		'<h3 id="fees-on-whats-new">Fees on {{value:x}} — what’s new?</h3>',
		"runs of spaces are one -, none at the ends",
	);
	const output = () => ({ text: "Acme", html: "Acme" });
	const { rest } = transformHtml('<p>Lead.</p>\n<h2 id="regions-regions">Regions {#regions}</h2>\n<h3 id="where-valuebrandname">Where {{value:brand.name}} works</h3>\n<p>Text.</p>', output);
	assert.match(rest, /<h3 id="where-works">Where Acme works<\/h3>/);
	assert.doesNotMatch(rest, /value/);
	// A token-free id that repeats another id is a repeat like any other: the build fails (checkFinalIds()).
	const repeated = checkFinalIds(applyAnchors('<h3 id="scope">Scope</h3><h3 id="scope-valuebrandname">Scope {{value:brand.name}}</h3>'), []);
	assert.equal(repeated.length, 1);
	assert.match(repeated[0], /^id "scope" is used twice on the page/);
});

test("tables: each in a focusable scroll container named by the heading before it; alignment as data-align, no inline style", () => {
	const html =
		'<p>Lead.</p>\n<table>\n<thead>\n<tr>\n<th>Fee</th>\n<th style="text-align: right">Rate</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>Taker</td>\n<td style="text-align: right">x</td>\n</tr>\n</tbody>\n</table>\n<h2 id="more">More</h2>\n<table><tbody><tr><td style="text-align: center">y</td></tr></tbody></table>';
	const wrapped = wrapTables(html);
	assert.match(wrapped, /<p>Lead\.<\/p>\n<div class="table-scroll" tabindex="0"><table>/, "no heading yet: no region name");
	assert.match(wrapped, /<div class="table-scroll" tabindex="0" role="region" aria-labelledby="more"><table><tbody><tr><td data-align="center">y<\/td>/);
	assert.match(wrapped, /<th data-align="right">Rate<\/th>/);
	assert.doesNotMatch(wrapped, /style=/);
	assert.equal((wrapped.match(/<\/table><\/div>/g) ?? []).length, 2);
	const { rest } = transformHtml(html, () => ({ text: "", html: "" }));
	assert.equal((rest.match(/class="table-scroll"/g) ?? []).length, 2, "the build's transform wraps them");
	// Two tables under one heading: the second is a group, named too but no landmark, so no two regions share a name.
	const twice = wrapTables('<h2 id="fees">Fees</h2>\n<table><tbody><tr><td>a</td></tr></tbody></table>\n<p>Then.</p>\n<table><tbody><tr><td>b</td></tr></tbody></table>\n<h3 id="more">More</h3>\n<table><tbody><tr><td>c</td></tr></tbody></table>');
	assert.deepEqual(
		[...twice.matchAll(/<div class="table-scroll"([^>]*)>/g)].map((match) => match[1]),
		[' tabindex="0" role="region" aria-labelledby="fees"', ' tabindex="0" role="group" aria-labelledby="fees"', ' tabindex="0" role="region" aria-labelledby="more"'],
	);
});

test("title: a question and its short tail are two runs, any other title is one; joined they are the title", () => {
	for (const [title, parts] of [
		["Solana 和以太坊有什么区别？一张表看懂", ["Solana 和以太坊有什么区别？", "一张表看懂"]],
		["如何购买 Solana（SOL）？新手 4 步教程", ["如何购买 Solana（SOL）？", "新手 4 步教程"]],
		["SOL 是什么币？Solana 的用途、总量和风险讲清楚", ["SOL 是什么币？Solana 的用途、总量和风险讲清楚"]],
		["USDC 会跌破 1 美元吗？", ["USDC 会跌破 1 美元吗？"]],
		["是什么？怎么买？四步", ["是什么？怎么买？", "四步"]],
		["What is a perpetual? A guide", ["What is a perpetual? A guide"]],
		["标记价格", ["标记价格"]],
	]) {
		assert.deepEqual(titleParts(title), parts, title);
		assert.equal(titleParts(title).join(""), title);
	}
});

test("section headings: a <wbr> after each full-width mark with more text after it, in H2 and H3 only; text and ids unchanged", () => {
	for (const [html, expected] of [
		['<h2 id="supply">HYPE 总量有多少？流通量为什么不一样？</h2>', '<h2 id="supply">HYPE 总量有多少？<wbr>流通量为什么不一样？</h2>'],
		["<h3 id=\"和-usdt比特币\">和 USDT、比特币，有什么不同？</h3>", "<h3 id=\"和-usdt比特币\">和 USDT、<wbr>比特币，<wbr>有什么不同？</h3>"],
		['<h2 id="a">「是什么？」和（怎么买？）……</h2>', '<h2 id="a">「是什么？」和（怎么买？）……</h2>'],
		['<h2 id="a"><a title="甲，乙" href="/x/">是谁发行的？储备</a>：<strong>现金</strong></h2>', '<h2 id="a"><a title="甲，乙" href="/x/">是谁发行的？<wbr>储备</a>：<strong>现金</strong></h2>'],
		["<p>总量有多少？流通量呢？</p><h4>是什么？怎么买</h4>", "<p>总量有多少？流通量呢？</p><h4>是什么？怎么买</h4>"],
	]) {
		const broken = withHeadingBreaks(html);
		assert.equal(broken, expected);
		assert.equal(broken.replaceAll("<wbr>", ""), html);
	}
});

async function checkDraft(files, publicDirectory) {
	const directory = mkdtempSync(join(WORK, "draft-"));
	for (const [name, text] of Object.entries(files)) writeFileSync(join(directory, name), text);
	const result = await checkFiles({ type: "learn", files: Object.keys(files).map((name) => join(directory, name)), ruleSet: RULES, cwd: WEBSITE_ROOT, publicDir: publicDirectory });
	return result.files[0].problems;
}

function draft({ keyPoints = ["The first point of the draft.", "The second point of the draft.", "The third point of the draft."], body = "The lead paragraph answers the question in two sentences. It names the subject.\n\n## First section {#first-section}\n\nThe first section explains the idea.\n" } = {}) {
	return [
		"---",
		"id: fixture-test",
		"locale: en",
		"title: A test draft about perpetual contracts",
		"description: A short description of the test draft for the checker.",
		"keyPoints:",
		...keyPoints.map((point) => `  - "${point}"`),
		"revision: 1",
		"rules: [R1]",
		"claims: []",
		"answers:\n  - group: test.what_is\n    anchor: first-section",
		"related: []",
		"nativeReviewed: false",
		"---",
		"",
		body,
	].join("\n");
}

test("checker: key point syntax other than **bold** is a front-matter problem; the wording rules read the text without markers", async () => {
	const site = publicDir("checker-none", {});
	const clean = await checkDraft({ "en.md": draft({ keyPoints: ["The **first** point of the draft.", "The second point of the draft.", "The third point of the draft."] }) }, site);
	assert.deepEqual(clean.filter((problem) => problem.rule === "front-matter"), [], JSON.stringify(clean));
	const bad = await checkDraft(
		{ "en.md": draft({ keyPoints: ["See [the fees](/learn/fees/) first.", "Use `code` and _this_ here.", "A <b>tag</b> in a point."] }) },
		site,
	);
	const messages = bad.filter((problem) => problem.rule === "front-matter").map((problem) => problem.message);
	for (const pattern of [/key point "See \[the fees\]\(\/learn\/fees\/\) first\.": a link or image/, /key point "Use `code` and _this_ here\.": a backtick \(code\); an _ \(emphasis\)/, /key point "A <b>tag<\/b> in a point\.": raw HTML "<b>"/]) {
		assert.ok(messages.some((message) => pattern.test(message)), `${pattern}: ${messages.join("\n")}`);
	}
	const hidden = await checkDraft({ "en.md": draft({ keyPoints: ["**No** KYC for the draft.", "The second point of the draft.", "The third point of the draft."] }) }, site);
	assert.ok(hidden.some((problem) => problem.rule === "R12" && /No KYC/.test(problem.message)), JSON.stringify(hidden));
	// Without its markers the token below is whole, but the build reads it cut: the checker reports it as the build does.
	const cut = await checkDraft({ "en.md": draft({ keyPoints: ["The {{value:**brand.name**}} point of the draft.", "The second point of the draft.", "The third point of the draft."] }) }, site);
	assert.ok(cut.some((problem) => problem.rule === "front-matter" && /a \*\* inside a value token/.test(problem.message)), JSON.stringify(cut));
});

test("checker: a missing, flat or narrow body image is an images problem at its line; a sharp one passes", async () => {
	const site = publicDir("checker-images", { "learn-images/good.png": png(1440, 900), "learn-images/flat.png": png(2000, 300), "learn-images/narrow.png": png(800, 600) });
	const body = (image) => `The lead paragraph answers the question in two sentences. It names the subject.\n\n## First section {#first-section}\n\nThe first section explains the idea.\n\n![The order panel](${image})\n`;
	const images = async (image) => (await checkDraft({ "en.md": draft({ body: body(image) }) }, site)).filter((problem) => problem.rule === "images");
	assert.deepEqual(await images("/learn-images/good.png"), []);
	const missing = await images("/learn-images/missing.png");
	assert.equal(missing.length, 1);
	assert.match(missing[0].message, /no such file under public\//);
	assert.equal(missing[0].line, 26, "the image's line in the file, front matter counted");
	assert.match((await images("/learn-images/flat.png"))[0].message, /flatter than 1:4/);
	assert.match((await images("/learn-images/narrow.png"))[0].message, /under 1344/);
	assert.match((await images("https://example.com/a.png"))[0].message, /from the site root/);
});
