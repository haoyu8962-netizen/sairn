// The market templates' source (work package D; R10 of docs/website-plan.md §9, contract §12 and §15): the components
// and routes write no text of their own, so no contract code, count or sentence can be written by hand — the existing
// R10 test of copy-contract.test.mjs only looks for dex-prefixed codes, so a main-dex code such as BTC or a count such
// as "999 markets" passed it. Every market route passes the page type to the header (pageType="markets"), so the
// header's terminal link carries <locale>_markets once work package B's Nav uses it.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MARKET_STRUCTURE } from "../src/lib/markets/structure.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const COMPONENTS = join(WEBSITE_ROOT, "src/components");
const ROUTES = join(WEBSITE_ROOT, "src/pages/[...locale]/markets");
// The home page's market block and icon are not work package D's (contract §15).
const NOT_D = new Set(["MarketIcon.astro", "Markets.astro"]);

function listFiles(directory) {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		return entry.isDirectory() ? listFiles(path) : [path];
	});
}

const TEMPLATES = [
	...readdirSync(COMPONENTS)
		.filter((name) => /^Market.*\.astro$/.test(name) && !NOT_D.has(name))
		.map((name) => join(COMPONENTS, name)),
	...listFiles(ROUTES).filter((file) => file.endsWith(".astro")),
].map((file) => ({ file: relative(WEBSITE_ROOT, file), text: readFileSync(file, "utf8") }));

/** Every coin of the snapshot, and the code after the dex prefix of each HIP-3 coin. */
const COINS = [
	...new Set(
		MARKET_STRUCTURE.dexes.flatMap((dex) => dex.markets.flatMap((market) => (dex.dex === "" ? [market.coin] : [market.coin, market.coin.slice(dex.dex.length + 1)]))),
	),
].filter((coin) => coin.length >= 2);
const COIN_WORD = new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${COINS.map((coin) => coin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}_-])`, "u");
const COUNT_WITH_WORD = /(?<![\w\-[.])\d+\s+\p{L}{3,}/u;

/** The markup after the frontmatter with comments, expressions and tags removed: the literal text a template writes. */
function literalText(source) {
	const markup = source.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/<!--[\s\S]*?-->/g, "");
	let depth = 0;
	let out = "";
	for (const character of markup) {
		if (character === "{") depth += 1;
		else if (character === "}") depth = Math.max(0, depth - 1);
		else if (depth === 0) out += character;
	}
	return out.replace(/<[^>]*>/g, " ");
}

function stringLiterals(source) {
	return [...source.matchAll(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g)].map((match) => match[0].slice(1, -1));
}

export function templateProblems({ file, text }) {
	const problems = [];
	const literal = literalText(text).replace(/\s+/g, " ").trim();
	if (/[\p{L}\p{N}]/u.test(literal)) problems.push(`${file}: writes text of its own: "${literal.slice(0, 60)}"`);
	for (const value of stringLiterals(text)) {
		const coin = COIN_WORD.exec(value);
		if (coin) problems.push(`${file}: the string "${value.slice(0, 60)}" names the market ${coin[0]}`);
		const count = COUNT_WITH_WORD.exec(value);
		if (count) problems.push(`${file}: the string "${value.slice(0, 60)}" writes a count, "${count[0]}"`);
	}
	return problems;
}

test("the market templates write no text, contract code or count of their own", () => {
	assert.ok(TEMPLATES.length >= 14, TEMPLATES.map((template) => template.file).join(", "));
	assert.ok(COINS.includes("BTC") && COINS.includes("SKHX"));
	assert.deepEqual(TEMPLATES.flatMap(templateProblems), []);
});

test("the check fails on a main-dex code, a count or a sentence written by hand", () => {
	const page = TEMPLATES.find((template) => template.file.endsWith("components/MarketPage.astro"));
	const directory = TEMPLATES.find((template) => template.file.endsWith("components/MarketDirectory.astro"));
	const mutate = (template, from, to) => {
		assert.ok(template.text.includes(from));
		return templateProblems({ ...template, text: template.text.replace(from, to) }).join("\n");
	};
	assert.match(mutate(page, "<MarketQa", "<p>BTC</p>\n\t<MarketQa"), /writes text of its own: "BTC"/);
	assert.match(mutate(page, "<MarketQa", '<p>{"BTC"}</p>\n\t<MarketQa'), /names the market BTC/);
	assert.match(mutate(directory, "</main>", "<p>999 markets</p></main>"), /writes text of its own: "999 markets"/);
	assert.match(mutate(directory, "</main>", '<p>{"999 markets"}</p></main>'), /writes a count, "999 markets"/);
	assert.match(mutate(page, "<MarketQa", "<p>{view.coin === 'SKHX' ? 'a' : 'b'}</p>\n\t<MarketQa"), /names the market SKHX/);
	assert.deepEqual(templateProblems(page), []);
});

test("every market route passes pageType=\"markets\" to the header", () => {
	const routes = TEMPLATES.filter((template) => template.file.startsWith("src/pages/"));
	assert.equal(routes.length, 5);
	for (const route of routes) {
		const navs = [...route.text.matchAll(/<Nav\b[^>]*\/>/g)].map((match) => match[0]);
		assert.ok(navs.length >= 1, route.file);
		for (const nav of navs) assert.match(nav, /\bpageType="markets"/, `${route.file}: ${nav}`);
	}
});
