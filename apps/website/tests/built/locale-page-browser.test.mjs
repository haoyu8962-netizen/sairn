// R6 and R7 in Chromium (integration round 2, F important 2 and 3; round 3, F blocking 3 and F important 2): every
// built page, read as the browser lays it out with the site's own style sheets (browser-visibility.mjs), at a desktop
// (1280×900) and a phone (390×844) viewport. locale-page-rules.test.mjs runs the static checks first; this file also
// proves what the browser sees that the markup alone does not: a risk sentence hidden by a class of the built CSS
// (`hidden`), a Terms link that is inert or covered; and, since round 3, half a sentence hidden in a `span.hidden`
// and a sentence hidden at the phone width only; and that the hit check takes what a reader can use: smooth scrolling,
// a link wrapped over two lines, a fixed header over the centre, a risk paragraph with `display: contents`.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { getLocale } from "../../src/i18n/locales.ts";
import { EXISTING_PAGES } from "../../src/lib/publication/providers/existing.ts";
import { launch, ORIGIN, openPage } from "./browser.mjs";
import { pageVisibilityProblems } from "./browser-visibility.mjs";
import { parseHtml } from "./html.mjs";
import { expectedNotice, restrictedNoticeProblems, riskSentenceProblems, termsRestrictedAnchor } from "./page-rules.mjs";
import { pageTypes, readPublished, riskMode } from "./page-types.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(WEBSITE_ROOT, "dist");
const PAGES = listFiles(DIST)
	.map((file) => relative(DIST, file))
	.filter((file) => file.endsWith(".html"));
const TYPED = pageTypes({ published: readPublished(WEBSITE_ROOT), htmlFiles: PAGES, existingPages: EXISTING_PAGES });
const ANCHOR = termsRestrictedAnchor(parseHtml(readFileSync(resolve(DIST, "terms/index.html"), "utf8")));

const locale = (file) => TYPED.types.get(file)?.locale ?? "en";
const dictionary = (code) => JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "src/i18n/ui/common", `${getLocale(code).file}.json`), "utf8"));
const riskSentence = (code) => dictionary(code)["risk.sentence"];
const noticeText = (code) => expectedNotice(dictionary(code))?.text ?? null;
const VIEWPORTS = [
	{ width: 1280, height: 900 },
	{ width: 390, height: 844 },
];
const pathOf = (file) => `/${file.replace(/(^|\/)index\.html$/, "$1")}`;

let browser;
before(async () => {
	browser = await launch();
});
after(async () => {
	await browser?.close();
});

async function problemsOf(file, change, viewport = VIEWPORTS[0], { reducedMotion = "reduce" } = {}) {
	const { context, page } = await openPage(browser, pathOf(file), { viewport, reducedMotion });
	try {
		await page.goto(`${ORIGIN}${pathOf(file)}`, { waitUntil: "load" });
		const changed = change ? await page.evaluate(change) : undefined;
		const legal = riskMode(TYPED.types.get(file) ?? { type: "unknown", key: file }).legal;
		const browserProblems = await page.evaluate(pageVisibilityProblems, { riskSentence: legal ? null : riskSentence(locale(file)), notice: noticeText(locale(file)), anchor: ANCHOR });
		return { browserProblems, html: await page.content(), legal, changed };
	} finally {
		await context.close();
	}
}

test("every built page shows its risk sentences and a usable Terms §2.2 link in Chromium, on a desktop and a phone (R6, R7)", async () => {
	assert.ok(PAGES.length >= 7);
	const problems = [];
	for (const viewport of VIEWPORTS) {
		for (const file of PAGES) for (const problem of (await problemsOf(file, undefined, viewport)).browserProblems) problems.push(`${viewport.width}: ${file}: ${problem}`);
	}
	assert.deepEqual(problems, []);
});

test("Chromium sees what the markup does not: a risk sentence hidden by the site's CSS, an inert or covered Terms link", async () => {
	// The home page's first call-to-action group and its footer notice, as built.
	const file = "index.html";
	const sentence = riskSentence("en");
	const hideRisk = (text) => {
		const group = [...document.querySelectorAll("[data-cta-group]")].find((element) => element.textContent.includes(text));
		const carrier = [...group.querySelectorAll("*")].filter((element) => element.textContent.includes(text)).at(-1);
		carrier.classList.add("hidden");
	};
	const hidden = await problemsOf(file, `(${hideRisk})(${JSON.stringify(sentence)})`);
	assert.ok(
		hidden.browserProblems.some((problem) => problem.includes("risk sentence is not visible")),
		`class="hidden" (display:none in the built CSS): ${JSON.stringify(hidden.browserProblems)}`,
	);
	// The static pass reads no style sheet, so it lets the same page through: the browser check is the one that sees it.
	assert.deepEqual(riskSentenceProblems(parseHtml(hidden.html), { locale: "en", riskSentence: sentence, sectionGroups: true }), []);

	for (const [name, change] of [
		["inert", `document.querySelector('[data-restricted-notice] a[href*="/terms/"]').setAttribute("inert", "")`],
		["inside an inert block", `document.querySelector('[data-restricted-notice]').setAttribute("inert", "")`],
		[
			"covered by another element",
			// A layer over the whole window, through the CSS object model (the page's CSP blocks style attributes).
			`(() => { const cover = document.createElement("div"); Object.assign(cover.style, { position: "fixed", inset: "0", zIndex: "2147483647" }); document.body.append(cover); })()`,
		],
	]) {
		const result = await problemsOf(file, change);
		assert.ok(
			result.browserProblems.some((problem) => problem.includes("not one a reader can see, focus and click")),
			`${name}: ${JSON.stringify(result.browserProblems)}`,
		);
		if (name !== "covered by another element") {
			assert.deepEqual(
				restrictedNoticeProblems(parseHtml(result.html), { locale: "en", anchor: ANCHOR, notice: null }).filter((problem) => !problem.includes("has no restricted.notice")),
				[],
				`${name}: the static pass does not see it`,
			);
		}
	}

	const untouched = await problemsOf(file);
	assert.deepEqual(untouched.browserProblems, [], "the page as built passes");
});

function listFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = resolve(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}

// ---------------------------------------------------------------------------------------------------------------
// Integration round 3, F blocking 3: half a sentence hidden, and a sentence hidden on a phone only

test("round 3: a risk sentence or a notice mostly hidden in a span.hidden is reported (R6, R7)", async () => {
	const file = "index.html";
	const sentence = riskSentence("en");
	// The reviewer's input: everything of the risk sentence but "Perpetuals" in a span.hidden.
	const hideRiskTail = (text) => {
		const group = [...document.querySelectorAll("[data-cta-group]")].find((element) => element.textContent.includes(text));
		const carrier = [...group.querySelectorAll("*")].filter((element) => element.textContent.includes(text)).at(-1);
		const head = text.split(" ")[0];
		const tail = document.createElement("span");
		tail.className = "hidden";
		tail.textContent = carrier.textContent.slice(carrier.textContent.indexOf(text) + head.length);
		carrier.textContent = carrier.textContent.slice(0, carrier.textContent.indexOf(text) + head.length);
		carrier.append(tail);
		return carrier.innerText;
	};
	const risk = await problemsOf(file, `(${hideRiskTail})(${JSON.stringify(sentence)})`);
	assert.equal(risk.changed.trim(), "Perpetuals", "the browser shows only the first word");
	assert.ok(risk.browserProblems.some((problem) => problem.startsWith("R6:") && problem.includes("does not see the whole risk sentence")), JSON.stringify(risk.browserProblems));
	// The static pass reads no style sheet: it lets the same page through.
	assert.deepEqual(riskSentenceProblems(parseHtml(risk.html), { locale: "en", riskSentence: sentence, sectionGroups: true }), []);

	// The reviewer's input: everything of the notice but the Terms link in a span.hidden.
	const hideNoticeText = () => {
		const notice = document.querySelector("[data-restricted-notice]");
		for (const node of [...notice.childNodes]) {
			if (node.nodeType !== 3 || node.data.trim() === "") continue;
			const span = document.createElement("span");
			span.className = "hidden";
			span.textContent = node.data;
			node.replaceWith(span);
		}
		return notice.innerText;
	};
	const notice = await problemsOf(file, `(${hideNoticeText})()`);
	assert.equal(notice.changed.trim(), "Terms of Use", "the browser shows only the link");
	assert.ok(notice.browserProblems.some((problem) => problem.startsWith("R7:") && problem.includes("does not see the whole notice")), JSON.stringify(notice.browserProblems));
});

test("round 3: a risk sentence hidden at the phone width only is reported at 390 and not at 1280 (R6)", async () => {
	const file = "index.html";
	const sentence = riskSentence("en");
	// A media query of the page's own style sheets, added through the CSS object model (the CSP blocks style attributes).
	const hideOnPhones = (text) => {
		const group = [...document.querySelectorAll("[data-cta-group]")].find((element) => element.textContent.includes(text));
		const carrier = [...group.querySelectorAll("*")].filter((element) => element.textContent.includes(text)).at(-1);
		carrier.setAttribute("data-r3-phone-hidden", "");
		const sheet = new CSSStyleSheet();
		sheet.replaceSync("@media (max-width: 600px) { [data-r3-phone-hidden] { display: none !important; } }");
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
	};
	const change = `(${hideOnPhones})(${JSON.stringify(sentence)})`;
	const [desktop, phone] = [await problemsOf(file, change, VIEWPORTS[0]), await problemsOf(file, change, VIEWPORTS[1])];
	assert.deepEqual(desktop.browserProblems, [], "1280: the sentence is shown");
	assert.ok(phone.browserProblems.some((problem) => problem.startsWith("R6:")), `390: ${JSON.stringify(phone.browserProblems)}`);
});

// ---------------------------------------------------------------------------------------------------------------
// Integration round 3, F important 2: what a reader can see and click is not reported

/** The home page's Terms link in the footer notice. */
const TERMS_LINK = '[data-restricted-notice] a[href*="/terms/"]';

test("round 3: smooth scrolling does not make the footer's Terms link look unusable", async () => {
	const smooth = () => {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync("html, body { scroll-behavior: smooth !important; }");
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		return getComputedStyle(document.documentElement).scrollBehavior;
	};
	for (const viewport of VIEWPORTS) {
		// A reader who has not asked for reduced motion (the site keeps scrolling instant for those who have). Without
		// reduced motion the home page fades blocks in as they scroll into view, so the risk sentences are not read here.
		const result = await problemsOf("index.html", `(${smooth})()`, viewport, { reducedMotion: "no-preference" });
		assert.equal(result.changed, "smooth");
		assert.deepEqual(result.browserProblems.filter((problem) => !problem.includes("risk sentence")), [], `${viewport.width}`);
	}
});

test("round 3: a Terms link wrapped over two lines is usable by either of its text boxes", async () => {
	// The reviewer's input: the link broken over two lines, so the centre of its bounding box falls between them.
	const wrap = (selector) => {
		const link = document.querySelector(selector);
		const text = link.textContent;
		const cut = text.lastIndexOf(" ");
		link.textContent = text.slice(0, cut);
		link.append(document.createElement("br"), text.slice(cut + 1));
		link.scrollIntoView({ behavior: "instant", block: "center" });
		const box = link.getBoundingClientRect();
		const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
		return { boxes: link.getClientRects().length, centreHitsLink: hit === link || link.contains(hit) };
	};
	for (const viewport of VIEWPORTS) {
		const result = await problemsOf("index.html", `(${wrap})(${JSON.stringify(TERMS_LINK)})`, viewport);
		assert.ok(result.changed.boxes >= 2, `${viewport.width}: the link takes two lines (${JSON.stringify(result.changed)})`);
		assert.equal(result.changed.centreHitsLink, false, `${viewport.width}: the centre of the bounding box misses the link`);
		assert.deepEqual(result.browserProblems, [], `${viewport.width}`);
	}
});

test("round 3: a fixed header over the centre of the window does not hide a link the reader can scroll to", async () => {
	// The reviewer's input: a fixed header and room below the footer, so the link is covered when centred.
	const header = (selector) => {
		const cover = document.createElement("div");
		Object.assign(cover.style, { position: "fixed", top: "0", left: "0", right: "0", height: "60vh", zIndex: "2147483647", background: "white" });
		document.body.append(cover);
		document.body.style.paddingBottom = "150vh";
		const link = document.querySelector(selector);
		link.scrollIntoView({ behavior: "instant", block: "center" });
		const box = link.getBoundingClientRect();
		const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
		return { centredHitsLink: hit === link || link.contains(hit) };
	};
	for (const viewport of VIEWPORTS) {
		const result = await problemsOf("index.html", `(${header})(${JSON.stringify(TERMS_LINK)})`, viewport, { reducedMotion: "no-preference" });
		assert.equal(result.changed.centredHitsLink, false, `${viewport.width}: centred, the link is covered`);
		assert.deepEqual(result.browserProblems.filter((problem) => !problem.includes("risk sentence")), [], `${viewport.width}`);
	}
});

test("round 3: a risk paragraph with display: contents is judged by the text it shows", async () => {
	const sentence = riskSentence("en");
	const contents = (text) => {
		const group = [...document.querySelectorAll("[data-cta-group]")].find((element) => element.textContent.includes(text));
		const carrier = [...group.querySelectorAll("*")].filter((element) => element.textContent.includes(text)).at(-1);
		carrier.style.display = "contents";
		return { display: getComputedStyle(carrier).display, visible: carrier.checkVisibility() };
	};
	for (const viewport of VIEWPORTS) {
		const result = await problemsOf("index.html", `(${contents})(${JSON.stringify(sentence)})`, viewport);
		assert.deepEqual(result.changed, { display: "contents", visible: false }, "checkVisibility() alone calls it invisible");
		assert.deepEqual(result.browserProblems, [], `${viewport.width}`);
	}
	// The true positives stay: the whole paragraph hidden, at both widths.
	const hidden = (text) => {
		const group = [...document.querySelectorAll("[data-cta-group]")].find((element) => element.textContent.includes(text));
		[...group.querySelectorAll("*")].filter((element) => element.textContent.includes(text)).at(-1).classList.add("hidden");
	};
	for (const viewport of VIEWPORTS) {
		const result = await problemsOf("index.html", `(${hidden})(${JSON.stringify(sentence)})`, viewport);
		assert.ok(result.browserProblems.some((problem) => problem.includes("risk sentence is not visible")), `${viewport.width}: ${JSON.stringify(result.browserProblems)}`);
	}
});

test("round 3 check, F important 5: a risk sentence written in capitals is found and seen whole, on a desktop and a phone (R6)", async () => {
	const sentence = riskSentence("en");
	// The reviewer's input: the sentence's own text in capitals (not text-transform), as PERPETUALS CAN RESULT IN ….
	const capitals = (text) => {
		const group = [...document.querySelectorAll("[data-cta-group]")].find((element) => element.textContent.includes(text));
		const carrier = [...group.querySelectorAll("*")].filter((element) => element.textContent.includes(text)).at(-1);
		carrier.textContent = carrier.textContent.replace(text, text.toUpperCase());
		return carrier.innerText;
	};
	for (const viewport of VIEWPORTS) {
		const result = await problemsOf("index.html", `(${capitals})(${JSON.stringify(sentence)})`, viewport);
		assert.ok(result.changed.includes(sentence.toUpperCase()), result.changed);
		assert.deepEqual(result.browserProblems.filter((problem) => problem.startsWith("R6:")), [], `${viewport.width}`);
	}
});

test("round 3 re-check: a risk sentence broken over two lines by a <br> is found and seen whole (R6)", async () => {
	const sentence = riskSentence("en");
	const broken = (text) => {
		const group = [...document.querySelectorAll("[data-cta-group]")].find((element) => element.textContent.includes(text));
		const carrier = [...group.querySelectorAll("*")].filter((element) => element.textContent.includes(text)).at(-1);
		const words = text.toUpperCase().split(" ");
		const half = Math.ceil(words.length / 2);
		const before = carrier.textContent.slice(0, carrier.textContent.indexOf(text));
		const after = carrier.textContent.slice(carrier.textContent.indexOf(text) + text.length);
		carrier.textContent = "";
		carrier.append(before + words.slice(0, half).join(" "), document.createElement("br"), words.slice(half).join(" ") + after);
		return carrier.innerText;
	};
	for (const viewport of VIEWPORTS) {
		const result = await problemsOf("index.html", `(${broken})(${JSON.stringify(sentence)})`, viewport);
		assert.match(result.changed, /\n/, "the browser shows a line break");
		assert.deepEqual(result.browserProblems.filter((problem) => problem.startsWith("R6:")), [], `${viewport.width}`);
	}
});
