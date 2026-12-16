import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { locales } from "../../terminal/src/config/i18n.ts";

const examples = [locales.en, locales.zh, locales.hi, locales.es, locales.fr, locales.ar];
const languageCount = Object.keys(locales).length;

test("Hero states the terminal language count and shows six examples", () => {
	const hero = readFileSync(new URL("../src/components/Hero.astro", import.meta.url), "utf8");
	assert.ok(hero.includes(`title: "${languageCount} languages, including right-to-left"`));
	assert.ok(hero.includes(`desc: "${examples.join(", ")} and more."`));
});

test("Features counts the remaining terminal languages and describes Arabic layout", () => {
	const features = readFileSync(new URL("../src/components/Features.astro", import.meta.url), "utf8");
	const remaining = languageCount - examples.length;
	assert.ok(
		features.includes(`desc: "${examples.join(", ")} and ${remaining} more, with a right-to-left layout for Arabic."`),
	);
});
