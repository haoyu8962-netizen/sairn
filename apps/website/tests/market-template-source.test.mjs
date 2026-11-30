// The market templates' source (work package D; R10 of docs/website-plan.md §9, contract §12 and §15): the components
// and routes write no text of their own, so no contract code, count or sentence can be written by hand — the existing
// R10 test of copy-contract.test.mjs only looks for dex-prefixed codes, so a main-dex code such as BTC or a count such
// as "999 markets" passed it. Every market route passes the page type to the header (pageType="markets"), so the
// header's terminal link carries <locale>_markets once work package B's Nav uses it. Since the review of 2026-11-29
// the check also reads the code: a number literal ({999}, or `const count = 999` in the frontmatter) and a deployer's
// full name in a string ({"EntropyIO"}) fail it, which the first version let through. Since its round 3 every number
// literal of the code fails it, in any form (9e2, 999_999, 0x3e7, .5, 1n, {1}), and so does a number written in a
// string of the code ({"999"}), except the structural uses of STRUCTURAL_NUMBERS, each with its reason: the earlier
// exemption of 0 and 1 everywhere let {1} through, and no exemption at all failed rows.slice(0, 3) and aria-level={2}.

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
/** Every deployer's full name in the snapshot, as a whole word. */
const DEPLOYERS = [...new Set(MARKET_STRUCTURE.dexes.flatMap((dex) => (dex.fullName ? [dex.fullName] : [])))];
const DEPLOYER_WORD = new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${DEPLOYERS.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}_-])`, "u");
/**
 * The structural uses of a number a template's code may write, each with the reason it is not a market fact: the
 * number is a position in, or the length of, a list the view passes, or a heading level. Every other number literal
 * of the code, and every number written in a string of the code, fails the check. `pattern` matches the code with
 * comments and string contents blanked (codeWithoutStrings); the group `n` is the number it allows.
 */
export const STRUCTURAL_NUMBERS = [
	{
		use: "a loop index compared with the first position (a separator before every crumb but the first)",
		pattern: /\bindex\s*(?:[<>]=?|[!=]==?)\s*(?<n>0)(?![\w$.])/g,
	},
	{ use: "the last position of a list the view passes (length - 1)", pattern: /\.length\s*-\s*(?<n>1)(?![\w$.])/g },
	{ use: "the last item of a list the view passes, counted from its end (.at(-1))", pattern: /\.at\(\s*-\s*(?<n>1)\s*\)/g },
	{ use: "an emptiness test of a list the view passes (length > 0, length === 0)", pattern: /\.length\s*(?:>|[!=]==?)\s*(?<n>0)(?![\w$.])/g },
	{
		use: "the bounds of a slice of a list the view passes: how many rows a block shows, not a count it states",
		pattern: /\.slice\(\s*(?<n>\d+)\s*[,)]/g,
	},
	{ use: "the end bound of a slice (second argument)", pattern: /\.slice\(\s*\d+\s*,\s*(?<n>\d+)\s*\)/g },
	{ use: "a heading level for assistive technology (aria-level, 1 to 6)", pattern: /\baria-level=\{\s*(?<n>[1-6])\s*\}/g },
	{
		use: "a subscript of a list or a tuple the view passes (columns[0]), not an array literal",
		pattern: /(?:[\w$\])]|\?\.)\[\s*(?<n>\d+)\s*\]/g,
	},
];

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

/**
 * The template's code (frontmatter and the expressions in its markup) with comments and the contents of string
 * literals blanked, but the expressions inside template literals kept: what a number literal can hide in.
 */
function codeWithoutStrings(source) {
	let out = "";
	const stack = [];
	for (let index = 0; index < source.length; index += 1) {
		const character = source[index];
		const state = stack.at(-1);
		if (state === "line") {
			if (character === "\n") stack.pop();
			out += character === "\n" ? "\n" : " ";
		} else if (state === "block" || state === "html") {
			const end = state === "block" ? "*/" : "-->";
			if (source.startsWith(end, index)) {
				stack.pop();
				index += end.length - 1;
			}
			out += " ";
		} else if (state === '"' || state === "'") {
			if (character === "\\") index += 1;
			else if (character === state) stack.pop();
			out += " ";
		} else if (state === "`") {
			if (character === "\\") {
				index += 1;
				out += " ";
			} else if (character === "`") {
				stack.pop();
				out += " ";
			} else if (source.startsWith("${", index)) {
				stack.push("${");
				index += 1;
				out += "  ";
			} else out += " ";
		} else {
			if (state === "${" && character === "}") {
				stack.pop();
				out += " ";
			} else if (source.startsWith("//", index) && source[index - 1] !== ":") stack.push("line");
			else if (source.startsWith("/*", index)) stack.push("block");
			else if (source.startsWith("<!--", index)) stack.push("html");
			else if (character === '"' || character === "'" || character === "`") stack.push(character);
			if (stack.at(-1) === state || character === "}") out += character;
			else out += " ";
		}
	}
	return out;
}

/** A JavaScript number literal in any form: 999, 9e2, 999_999, 0x3e7, 0b1, 0o7, .5, 1n. */
const NUMBER_LITERAL = /(?<![\w$.])(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)n?(?![\w$])/g;

/** Positions in the code of the numbers STRUCTURAL_NUMBERS allows. */
function structuralPositions(code) {
	const allowed = new Set();
	for (const { pattern } of STRUCTURAL_NUMBERS) {
		for (const match of code.matchAll(new RegExp(pattern.source, "gd"))) allowed.add(match.indices.groups.n[0]);
	}
	return allowed;
}

export function numberLiterals(source) {
	const code = codeWithoutStrings(source);
	const allowed = structuralPositions(code);
	return [...code.matchAll(NUMBER_LITERAL)].filter((match) => !allowed.has(match.index)).map((match) => match[0]);
}

/**
 * A string literal's value as JavaScript reads it: `\u0039`, `\u{39}`, `\x39` and the one-character escapes decoded,
 * so "\u0039\u0039\u0039" is the 999 it shows (review of the integration branch, 2026-11-29, R10).
 */
export function decodeEscapes(body) {
	const single = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", 0: "\0" };
	return body.replace(/\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|\r?\n|(.))/gs, (_, braced, unicode, hex, other) => {
		const code = braced ?? unicode ?? hex;
		if (code !== undefined) return String.fromCodePoint(Number.parseInt(code, 16));
		if (other === undefined) return ""; // a line continuation
		return single[other] ?? other;
	});
}

function stringLiterals(source) {
	return [...source.matchAll(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g)].map((match) => decodeEscapes(match[0].slice(1, -1)));
}

/**
 * A number written in a string as a number ("999", "1,000", "0.5"), a date included ("2028-10-02", review of the
 * integration branch, 2026-11-30, D minor 2: a hyphen next to the digits let a hard-coded settlement date through),
 * not a digit inside a class name or a token (py-2, -mt-4, md:text-3xl, min-w-[32rem], h1): a digit after a letter
 * and a hyphen, or with a letter right before or after it, belongs to a word.
 */
const NUMBER_IN_STRING = /(?<![\p{L}\p{N}_[.:/#])(?<!\p{L}-)\d[\d_,.]*(?:-\d[\d_,.]*)*(?![\p{L}\p{N}_\]])(?!-\p{L})/u;

export function templateProblems({ file, text }) {
	const problems = [];
	const literal = literalText(text).replace(/\s+/g, " ").trim();
	if (/[\p{L}\p{N}]/u.test(literal)) problems.push(`${file}: writes text of its own: "${literal.slice(0, 60)}"`);
	for (const value of stringLiterals(text)) {
		const coin = COIN_WORD.exec(value);
		if (coin) problems.push(`${file}: the string "${value.slice(0, 60)}" names the market ${coin[0]}`);
		const count = COUNT_WITH_WORD.exec(value);
		if (count) problems.push(`${file}: the string "${value.slice(0, 60)}" writes a count, "${count[0]}"`);
		const deployer = DEPLOYER_WORD.exec(value);
		if (deployer) problems.push(`${file}: the string "${value.slice(0, 60)}" names the deployer ${deployer[0]}`);
		const number = NUMBER_IN_STRING.exec(value);
		if (number && !count) problems.push(`${file}: the string "${value.slice(0, 60)}" writes the number ${number[0]}`);
	}
	for (const number of numberLiterals(text)) problems.push(`${file}: the code writes the number ${number}`);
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
	// Review of 2026-11-29: a number or a deployer's name in an expression passed the first version.
	assert.match(mutate(directory, "</main>", "<p>{999}</p></main>"), /writes the number 999/);
	assert.match(mutate(directory, "</main>", "<p>{`${999}`}</p></main>"), /writes the number 999/);
	assert.match(mutate(page, "const { locale } = view;", "const { locale } = view;\nconst count = 999;"), /writes the number 999/);
	assert.match(mutate(page, "<MarketQa", '<p>{"EntropyIO"}</p>\n\t<MarketQa'), /names the deployer EntropyIO/);
	assert.match(mutate(page, "<MarketQa", "<p>{`Run by ${'Markets By Kinetiq'}`}</p>\n\t<MarketQa"), /names the deployer Markets By Kinetiq/);
	assert.ok(DEPLOYERS.includes("EntropyIO") && DEPLOYERS.includes("XYZ"), DEPLOYERS.join(", "));
	assert.deepEqual(numberLiterals("<p class=\"mt-6 min-w-[32rem]\">{index > 0 && crumbs.length - 1}</p><!-- 999 -->\n// 42"), []);
	assert.deepEqual(templateProblems(page), []);
});

test("every number literal of the code fails, in any form and in a string; only the listed structural uses pass", () => {
	const directory = TEMPLATES.find((template) => template.file.endsWith("components/MarketDirectory.astro"));
	const page = TEMPLATES.find((template) => template.file.endsWith("components/MarketPage.astro"));
	const mutate = (template, from, to) => {
		assert.ok(template.text.includes(from));
		return templateProblems({ ...template, text: template.text.replace(from, to) }).join("\n");
	};
	// Review of 2026-11-29 (round 3): these passed.
	for (const [expression, number] of [
		["{9e2}", "9e2"],
		["{999_999}", "999_999"],
		["{1}", "1"],
		["{0}", "0"],
		["{0x3e7}", "0x3e7"],
		["{.5}", ".5"],
		["{999n}", "999n"],
		["{[999]}", "999"],
		["{rows.length + 41}", "41"],
		["{index > 41}", "41"],
	]) {
		assert.match(mutate(directory, "</main>", `<p>${expression}</p></main>`), new RegExp(`writes the number ${number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\n|$)`), expression);
	}
	for (const [expression, number] of [
		['{"999"}', "999"],
		["{'1,000'}", "1,000"],
		["{`0.5`}", "0.5"],
		['{view.count ?? "42"}', "42"],
		// Review of the integration branch, 2026-11-29: an escaped number passed; the escapes are decoded first.
		['{"\\u0039\\u0039\\u0039"}', "999"],
		["{'\\x39\\x39'}", "99"],
		['{"\\u{39}"}', "9"],
	]) {
		assert.match(mutate(directory, "</main>", `<p>${expression}</p></main>`), new RegExp(`writes the number ${number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), expression);
	}
	// The structural uses pass, each named in STRUCTURAL_NUMBERS with its reason.
	for (const structural of [
		"<ul>{view.sections.slice(0, 3).map((section) => <li>{section.title}</li>)}</ul>",
		'<p role="heading" aria-level={2}>{view.title}</p>',
		"<p>{view.fees?.columns[0]?.labelParts.length}</p>",
		"<p>{view.sections.length > 0 && view.title}</p>",
		"<p>{view.sections.length === 0 && view.title}</p>",
		"<p>{view.sections.at(view.sections.length - 1)?.title}</p>",
		// Review of the integration branch, 2026-11-29: the last item counted from the end failed as the number 1.
		"<p>{view.sections.at(-1)?.title}</p>",
		"<p>{view.sections.at( - 1 )?.title}</p>",
	]) {
		assert.equal(mutate(directory, "</main>", `${structural}</main>`), "", structural);
	}
	assert.ok(STRUCTURAL_NUMBERS.length > 0 && STRUCTURAL_NUMBERS.every((entry) => entry.use.length > 20 && entry.pattern.source.includes("(?<n>")));
	// Class names and tokens with digits are not numbers in a string.
	assert.equal(mutate(page, "</main>", '<p class:list={["py-2 pe-4 md:text-3xl min-w-[32rem]", "h1"]}>{view.title}</p></main>'), "");
	// Outside the listed uses a structural-looking number still fails: an aria-level of 7, a slice bound written in a string.
	assert.match(mutate(directory, "</main>", '<p role="heading" aria-level={7}>{view.title}</p></main>'), /writes the number 7/);
	assert.match(mutate(directory, "</main>", '<p>{view.sections.slice("3").length}</p></main>'), /writes the number 3/);
	// Only -1: another position from the end is a number the template chose.
	assert.match(mutate(directory, "</main>", "<p>{view.sections.at(-2)?.title}</p></main>"), /writes the number 2/);
	// The escapes decode as JavaScript reads them; a string without escapes is unchanged.
	assert.equal(decodeEscapes("\\u0039\\x39\\u{39}\\n\\'a"), "999\n'a");
	assert.equal(decodeEscapes("plain py-2"), "plain py-2");
});

test("a date or any other number written in a string of the code fails; class names and tokens with digits pass", () => {
	// Review of the integration branch, 2026-11-30 (int2-d.md, D minor 2): a hard-coded settlement date passed.
	const directory = TEMPLATES.find((template) => template.file.endsWith("components/MarketDirectory.astro"));
	const mutate = (from, to) => {
		assert.ok(directory.text.includes(from));
		return templateProblems({ ...directory, text: directory.text.replace(from, to) }).join("\n");
	};
	for (const [expression, number] of [
		['{"2028-10-02"}', "2028-10-02"],
		["{'2028-10-02T00:00:00Z'}", "2028-10"],
		["{`Settles on 2028-10-02`}", "2028-10-02"],
		['{"10-02"}', "10-02"],
		['{"2028/10/02"}', "2028"],
		['{"-1"}', "1"],
		['{"\\x32\\u0030\\u{32}8-10-02"}', "2028-10-02"],
	]) {
		assert.match(mutate("</main>", `<p>${expression}</p></main>`), new RegExp(`writes the number ${number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), expression);
	}
	for (const tokens of ['"py-2 -mt-4 md:text-3xl min-w-[32rem] h1 grid-cols-3 w-1/2"', '"card-2-title"', '"x-2"']) {
		assert.equal(mutate("</main>", `<p class:list={[${tokens}]}>{view.title}</p></main>`), "", tokens);
	}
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
