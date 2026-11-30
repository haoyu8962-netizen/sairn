// R6 and R7 in Chromium (integration round 2, F important 2 and 3): every built page, read as the browser lays it out
// with the site's own style sheets (browser-visibility.mjs). locale-page-rules.test.mjs runs the static checks first;
// this file also proves what the browser sees that the markup alone does not: a risk sentence hidden by a class of the
// built CSS (`hidden`), and a Terms link that is inert or covered.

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
import { restrictedNoticeProblems, riskSentenceProblems, termsRestrictedAnchor } from "./page-rules.mjs";
import { pageTypes, readPublished, riskMode } from "./page-types.mjs";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(WEBSITE_ROOT, "dist");
const PAGES = listFiles(DIST)
	.map((file) => relative(DIST, file))
	.filter((file) => file.endsWith(".html"));
const TYPED = pageTypes({ published: readPublished(WEBSITE_ROOT), htmlFiles: PAGES, existingPages: EXISTING_PAGES });
const ANCHOR = termsRestrictedAnchor(parseHtml(readFileSync(resolve(DIST, "terms/index.html"), "utf8")));

const locale = (file) => TYPED.types.get(file)?.locale ?? "en";
const riskSentence = (code) => JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "src/i18n/ui/common", `${getLocale(code).file}.json`), "utf8"))["risk.sentence"];
const pathOf = (file) => `/${file.replace(/(^|\/)index\.html$/, "$1")}`;

let browser;
before(async () => {
	browser = await launch();
});
after(async () => {
	await browser?.close();
});

async function problemsOf(file, change) {
	const { context, page } = await openPage(browser, pathOf(file), { viewport: { width: 1280, height: 900 } });
	try {
		await page.goto(`${ORIGIN}${pathOf(file)}`, { waitUntil: "load" });
		if (change) await page.evaluate(change);
		const legal = riskMode(TYPED.types.get(file) ?? { type: "unknown", key: file }).legal;
		const browserProblems = await page.evaluate(pageVisibilityProblems, { riskSentence: legal ? null : riskSentence(locale(file)), anchor: ANCHOR });
		return { browserProblems, html: await page.content(), legal };
	} finally {
		await context.close();
	}
}

test("every built page shows its risk sentences and a usable Terms §2.2 link in Chromium (R6, R7)", async () => {
	assert.ok(PAGES.length >= 7);
	const problems = [];
	for (const file of PAGES) for (const problem of (await problemsOf(file)).browserProblems) problems.push(`${file}: ${problem}`);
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
