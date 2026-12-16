// The locale table (shared contract §1).

import assert from "node:assert/strict";
import test from "node:test";
import {
	DEFAULT_LOCALE,
	getLocale,
	isLocaleCode,
	LOCALE_CODES,
	LOCALES,
	localeFromFile,
	localeIndex,
	localeOfPath,
	localePath,
} from "../src/i18n/locales.ts";

test("the locale table holds the ten rows of shared contract §1, in its order", () => {
	assert.deepEqual(
		LOCALES.map((locale) => [locale.code, locale.segment, locale.file, locale.lang, locale.direction, locale.terminalLang]),
		[
			["en", null, "en", "en", "ltr", "en"],
			["zh-Hans", "zh-hans", "zh-hans", "zh-Hans", "ltr", "zh"],
			["zh-Hant", "zh-hant", "zh-hant", "zh-Hant", "ltr", "zh-TW"],
			["ja", "ja", "ja", "ja", "ltr", "ja"],
			["es", "es", "es", "es", "ltr", "es"],
			["fr", "fr", "fr", "fr", "ltr", "fr"],
			["hi", "hi", "hi", "hi", "ltr", "hi"],
			["ar", "ar", "ar", "ar", "rtl", "ar"],
			["ko", "ko", "ko", "ko", "ltr", "ko"],
			["de", "de", "de", "de", "ltr", null],
		],
	);
	assert.deepEqual([...LOCALE_CODES], LOCALES.map((locale) => locale.code));
	assert.equal(DEFAULT_LOCALE, "en");
});

test("only Arabic is right-to-left, and only German has no terminal language", () => {
	assert.deepEqual(LOCALES.filter((locale) => locale.direction === "rtl").map((locale) => locale.code), ["ar"]);
	assert.deepEqual(LOCALES.filter((locale) => locale.terminalLang === null).map((locale) => locale.code), ["de"]);
});

test("directories and file names are lowercase, unique and URL-safe", () => {
	const segments = LOCALES.flatMap((locale) => (locale.segment ? [locale.segment] : []));
	assert.equal(new Set(segments).size, 9);
	assert.equal(new Set(LOCALES.map((locale) => locale.file)).size, 10);
	for (const value of [...segments, ...LOCALES.map((locale) => locale.file)]) assert.match(value, /^[a-z0-9-]+$/);
});

test("localePath adds the locale directory to an English path, and localeOfPath reads it back", () => {
	assert.equal(localePath("en", "/learn/x/"), "/learn/x/");
	assert.equal(localePath("zh-Hans", "/learn/x/"), "/zh-hans/learn/x/");
	assert.equal(localePath("ar", "/"), "/ar/");
	assert.throws(() => localePath("ja", "learn/"), /must start with \//);
	for (const locale of LOCALES) {
		assert.equal(localeOfPath(localePath(locale.code, "/markets/btc/")), locale.code);
		assert.equal(localeOfPath(localePath(locale.code, "/")), locale.code);
	}
	assert.equal(localeOfPath("/terms/"), "en");
	assert.equal(localeOfPath("/404.html"), "en");
});

test("lookups reject unknown codes", () => {
	assert.equal(isLocaleCode("zh-Hans"), true);
	assert.equal(isLocaleCode("zh-hans"), false, "codes are case-sensitive; the file name is a different column");
	assert.equal(isLocaleCode("pt"), false);
	assert.throws(() => getLocale("pt"), /unknown locale/);
	assert.throws(() => localeIndex("pt"), /unknown locale/);
	assert.equal(localeFromFile("zh-hant")?.code, "zh-Hant");
	assert.equal(localeFromFile("zh-Hant"), undefined);
	assert.equal(localeIndex("de"), 9);
});
