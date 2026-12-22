// Interface dictionaries (shared contract §10): src/i18n/ui/<namespace>/<locale file>.json. English is the source; each
// translation has the same keys, no empty values and the same placeholders. Holds for any number of translations,
// so it already runs while only English exists.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LOCALES, localeFromFile } from "../src/i18n/locales.ts";
import { placeholders, translate, UI_NAMESPACES } from "../src/i18n/ui.ts";

const UI_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../src/i18n/ui");

function dictionaries(namespace) {
	const directory = resolve(UI_ROOT, namespace);
	return readdirSync(directory).map((name) => ({ name, text: readFileSync(resolve(directory, name), "utf8") }));
}

test("the dictionary directories are exactly the three namespaces, each with its English source", () => {
	assert.deepEqual(readdirSync(UI_ROOT).sort(), [...UI_NAMESPACES].sort());
	for (const namespace of UI_NAMESPACES) {
		assert.ok(dictionaries(namespace).some(({ name }) => name === "en.json"), `${namespace}/en.json is missing`);
	}
});

test("every dictionary is a flat JSON object named after a locale file", () => {
	for (const namespace of UI_NAMESPACES) {
		for (const { name, text } of dictionaries(namespace)) {
			assert.match(name, /\.json$/, `${namespace}/${name}`);
			assert.ok(localeFromFile(name.replace(/\.json$/, "")), `${namespace}/${name} is not a locale file name`);
			const dictionary = JSON.parse(text);
			assert.equal(typeof dictionary, "object");
			assert.equal(Array.isArray(dictionary), false);
			for (const [key, value] of Object.entries(dictionary)) {
				assert.match(key, /^[a-z][a-zA-Z0-9]*(?:[.-][a-zA-Z0-9]+)*$/, `${namespace}/${name}: key "${key}"`);
				assert.equal(typeof value, "string", `${namespace}/${name}: ${key} is not text`);
				assert.notEqual(value.trim(), "", `${namespace}/${name}: ${key} is empty`);
			}
		}
	}
});

test("translations have the English keys and placeholders", () => {
	for (const namespace of UI_NAMESPACES) {
		const english = JSON.parse(readFileSync(resolve(UI_ROOT, namespace, "en.json"), "utf8"));
		for (const { name, text } of dictionaries(namespace)) {
			const dictionary = JSON.parse(text);
			assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(english).sort(), `${namespace}/${name} keys`);
			for (const key of Object.keys(english)) {
				assert.deepEqual(placeholders(dictionary[key]), placeholders(english[key]), `${namespace}/${name}: ${key}`);
			}
		}
	}
});

// It is the directory's intro and its meta description: the articles are about coins and buying them as much as about
// perpetuals (2026-12-22), and a description over about 160 characters is cut in a search result.
test("the learn directory's description names the coins and Hyperliquid in every language, in at most 160 characters", () => {
	for (const { name, text } of dictionaries("learn")) {
		const description = JSON.parse(text)["catalog.learn.description"];
		for (const word of ["SOL", "HYPE", "USDC", "Hyperliquid"]) assert.ok(description.includes(word), `learn/${name}: ${word}`);
		assert.ok([...description].length <= 160, `learn/${name}: ${[...description].length} characters`);
	}
});

test("common names every language of the locale table", () => {
	const common = JSON.parse(readFileSync(resolve(UI_ROOT, "common/en.json"), "utf8"));
	for (const locale of LOCALES) assert.ok(common[`language.${locale.code}`], `language.${locale.code}`);
});

test("translate fills placeholders and fails on a missing key or parameter", () => {
	const dictionary = { "date.published": "Published {date}", plain: "No placeholders" };
	assert.equal(translate(dictionary, "date.published", { date: "3 Dec 2026" }), "Published 3 Dec 2026");
	assert.equal(translate(dictionary, "plain"), "No placeholders");
	assert.throws(() => translate(dictionary, "date.updated"), /missing interface text "date.updated"/);
	assert.throws(() => translate(dictionary, "date.published"), /needs \{date\}/);
	assert.deepEqual(placeholders("{b} and {a}, {b}"), ["a", "b"]);
});
