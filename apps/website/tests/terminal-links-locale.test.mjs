import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_URL } from "../src/config/brand.ts";
import { terminalTradeUrl, terminalUrl } from "../src/lib/terminal-links.ts";

test("existing calls are unchanged: no lang, campaign en_home", () => {
	assert.equal(
		terminalUrl("/", "header"),
		`${APP_URL}/?utm_source=website&utm_medium=site&utm_campaign=en_home&utm_content=header`,
	);
});

test("a new page names its language and type; lang follows the language table", () => {
	const cases = [
		["en", "learn", "en_learn", "en"],
		["zh-Hans", "learn", "zh-hans_learn", "zh"],
		["zh-Hant", "glossary", "zh-hant_glossary", "zh-TW"],
		["ko", "markets", "ko_markets", "ko"],
		["ar", "home", "ar_home", "ar"],
	];
	for (const [locale, pageType, campaign, lang] of cases) {
		const url = new URL(terminalUrl("/", "cta", { locale, pageType }));
		assert.equal(url.searchParams.get("utm_source"), "website");
		assert.equal(url.searchParams.get("utm_medium"), "site");
		assert.equal(url.searchParams.get("utm_campaign"), campaign);
		assert.equal(url.searchParams.get("utm_content"), "cta");
		assert.equal(url.searchParams.get("lang"), lang);
	}
});

test("German has no lang parameter", () => {
	const url = new URL(terminalUrl("/", "cta", { locale: "de", pageType: "learn" }));
	assert.equal(url.searchParams.get("utm_campaign"), "de_learn");
	assert.equal(url.searchParams.has("lang"), false);
});

test("market deep links take the same options", () => {
	const url = new URL(terminalTradeUrl("xyz:TSM", "market", { locale: "ja", pageType: "markets" }));
	assert.equal(url.pathname, "/trade/xyz:TSM");
	assert.equal(url.searchParams.get("utm_campaign"), "ja_markets");
	assert.equal(url.searchParams.get("lang"), "ja");
});

test("unknown locale or page type throws", () => {
	assert.throws(() => terminalUrl("/", "cta", { locale: "pt", pageType: "learn" }));
	assert.throws(() => terminalUrl("/", "cta", { locale: "en", pageType: "blog" }));
});
