import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCss, splitTopLevel, UnreadableCssError } from "./harness/css-source";

const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

describe("strict CSS reader", () => {
	it("lists at-rules and rules in source order with their enclosing at-rules", () => {
		const parsed = parseCss(
			'@layer a, b;\n@import "x.css" layer(vendor);\n@media (min-width: 1px) {\n  @layer c {\n    .x { color: red; }\n  }\n}\n',
		);
		expect(parsed.atRules.map(({ name, params, depth, ancestors }) => ({ name, params, depth, ancestors }))).toEqual([
			{ name: "layer", params: "a, b", depth: 0, ancestors: [] },
			{ name: "import", params: '"x.css" layer(vendor)', depth: 0, ancestors: [] },
			{ name: "media", params: "(min-width: 1px)", depth: 0, ancestors: [] },
			{ name: "layer", params: "c", depth: 1, ancestors: ["media"] },
		]);
		expect(parsed.rules).toEqual([
			{
				selector: ".x",
				selectors: [".x"],
				declarations: [{ property: "color", value: "red" }],
				depth: 2,
				ancestors: ["media", "layer"],
			},
		]);
	});

	it("ignores comments and keeps strings whole", () => {
		const parsed = parseCss(
			'/* @import "evil.css"; @utility scrollbar-none {} */\n:root {\n  --a: "x; --a: #fff";\n  content: "a:b";\n}\n',
		);
		expect(parsed.atRules).toEqual([]);
		expect(parsed.rules[0].declarations).toEqual([
			{ property: "--a", value: '"x; --a: #fff"' },
			{ property: "content", value: '"a:b"' },
		]);
	});

	it("keeps the declarations of a nested style rule with that rule, not with its parent", () => {
		const parsed = parseCss(
			".a {\n  color: red;\n  .b {\n    color: blue;\n    &:hover { opacity: 0.5; }\n  }\n  width: 1px;\n}\n",
		);
		expect(parsed.rules.map(({ selector, declarations, depth }) => ({ selector, declarations, depth }))).toEqual([
			{ selector: "&:hover", declarations: [{ property: "opacity", value: "0.5" }], depth: 2 },
			{ selector: ".b", declarations: [{ property: "color", value: "blue" }], depth: 1 },
			{
				selector: ".a",
				declarations: [
					{ property: "color", value: "red" },
					{ property: "width", value: "1px" },
				],
				depth: 0,
			},
		]);
	});

	it("keeps balanced brackets, semicolons and braces inside strings and functions", () => {
		const parsed = parseCss('a { --x: var(--y, [z]); content: "a;b{c}(d"; background: url("x(1).png"); }');
		expect(parsed.rules[0].declarations).toEqual([
			{ property: "--x", value: "var(--y, [z])" },
			{ property: "content", value: '"a;b{c}(d"' },
			{ property: "background", value: 'url("x(1).png")' },
		]);
	});

	it("reads an unquoted url() as one opaque piece", () => {
		const parsed = parseCss(
			"a { background: url(data:image/gif;base64,AA); mask: url(a[1].svg); cursor: url(x\\).png), auto; }",
		);
		expect(parsed.rules[0].declarations).toEqual([
			{ property: "background", value: "url(data:image/gif;base64,AA)" },
			{ property: "mask", value: "url(a[1].svg)" },
			{ property: "cursor", value: "url(x\\).png), auto" },
		]);
	});

	it("splits selector lists on top-level commas only", () => {
		const parsed = parseCss(":root, html.light, :is(.a, .b) { --a: 1; }");
		expect(parsed.rules[0].selectors).toEqual([":root", "html.light", ":is(.a, .b)"]);
		expect(splitTopLevel('a, "b, c", (d, e)', ",")).toEqual(["a", ' "b, c"', " (d, e)"]);
	});

	it("records declarations written directly inside at-rule blocks such as @theme", () => {
		const parsed = parseCss("@theme inline {\n  --color-a: var(--a);\n}\n");
		expect(parsed.rules).toEqual([
			{
				selector: "@theme inline",
				selectors: ["@theme inline"],
				declarations: [{ property: "--color-a", value: "var(--a)" }],
				depth: 0,
				ancestors: [],
			},
		]);
	});

	it.each([
		["an uppercase at-rule", '@IMPORT "x.css";'],
		["an uppercase layer statement", "@LAYER a, b;"],
		["an escaped at-rule name", '@\\69mport "x.css";'],
		["an escape inside an at-rule", '@import "x.css" layer(\\76 endor);'],
		["an at-rule without its semicolon at the end of the file", '@import "x.css"'],
		["an at-rule left open before a closing brace", '@media print { @import "x.css" }'],
		["an unbalanced closing brace", ".a { color: red; } }"],
		["an unclosed block", ".a { color: red;"],
		["an unterminated string", '.a { content: "x; }'],
		["an unterminated comment", ".a { color: red; } /* open"],
		["a vendor-prefixed at-rule", "@-webkit-keyframes x { from { opacity: 0; } }"],
		["a parenthesis left open in a value", "a { --review: var(--x; }"],
		["a parenthesis left open in a condition", "@media (min-width: 1px { a { color: red; } }"],
		["crossed brackets", "a { --x: ([)]; }"],
		["a closing bracket with nothing open", "a { --x: 1); }"],
		["an unquoted url() left open", "a { background: url(data:image/gif;base64,AA; }"],
		["an escaped property name, valid CSS refused on purpose", "a { c\\6flor: red; }"],
		["a non-ASCII custom property name, valid CSS refused on purpose", "a { --café: blue; }"],
		["a custom property with an empty name", "a { --: red; }"],
		["a comment opener inside an unquoted url(), valid CSS refused on purpose", "a { background: url(a/*b*/c.png); }"],
		[
			"a comment opener after an escaped parenthesis inside an unquoted url()",
			"a { background: url(a\\)/*b*/c.png); }",
		],
		["a custom property whose value is a {} block", ":root { --review: { color: red; } !important; }"],
	])("fails on %s", (_name, source) => {
		expect(() => parseCss(source)).toThrow(UnreadableCssError);
	});

	it("strips a comment inside a function whose name only ends in url", () => {
		expect(parseCss("a { --x: my-url(/* c */a); }").rules[0].declarations).toEqual([
			{ property: "--x", value: "my-url(       a)" },
		]);
		expect(parseCss("a { --x: caféurl(a /* c */ b); }").rules[0].declarations).toEqual([
			{ property: "--x", value: "caféurl(a         b)" },
		]);
		expect(parseCss('a { --x: caféurl(a("b") /* c */ c); }').rules[0].declarations).toEqual([
			{ property: "--x", value: 'caféurl(a("b")         c)' },
		]);
	});

	it("names the check that refuses a declaration", () => {
		expect(() => parseCss("a { color red; }")).toThrow(/^A declaration without a colon: color red/);
		expect(() => parseCss("a { 1color: red; }")).toThrow(/^Not a property name: 1color/);
		expect(() => parseCss("a { co lor: red; }")).toThrow(/^Not a property name: co lor/);
	});

	it("reads every stylesheet the terminal and its fixtures ship", () => {
		for (const path of ["styles.css", "../../../packages/ui/src/globals.css", "components/ui/sonner.css"]) {
			expect(() => parseCss(readFileSync(resolve(SOURCE_ROOT, path), "utf8")), path).not.toThrow();
		}
	});
});
