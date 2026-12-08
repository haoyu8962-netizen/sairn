import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { parseCss } from "./harness/css-source";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const SCROLL_CONTAINER_SOURCES = [
	"components/trade/market-overview-view.tsx",
	"components/trade/header/favorites-strip-view.tsx",
	"components/trade/positions/account-table-header-view.tsx",
].map((relativePath) => readFileSync(resolve(TEST_DIR, "../..", relativePath), "utf8"));

describe("hidden horizontal scrollbar contract", () => {
	it("keeps horizontal scrolling while hiding native scrollbar overlays", () => {
		for (const source of SCROLL_CONTAINER_SOURCES) {
			expect(source).toContain("overflow-x-auto");
			expect(source).toContain("overflow-y-hidden");
			expect(source).toContain("overscroll-x-contain");
			expect(source).toContain("[scrollbar-width:none]");
			expect(source).toContain("[&::-webkit-scrollbar]:hidden");
			expect(source).not.toContain("scrollbar-none");
		}
	});
});

const SOURCE_ROOT = resolve(TEST_DIR, "../..");
const UI_SOURCE_ROOT = resolve(TEST_DIR, "../../../../../packages/ui/src");
const REPOSITORY_ROOT = resolve(SOURCE_ROOT, "../../..");
const STYLESHEETS = [resolve(SOURCE_ROOT, "styles.css"), resolve(UI_SOURCE_ROOT, "globals.css")].map((path) =>
	readFileSync(path, "utf8"),
);

function listSourceFiles(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) {
			return ["node_modules", "tests", "__tests__"].includes(entry.name) ? [] : listSourceFiles(path);
		}
		return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
	});
}

// Tailwind 4.1 has no scrollbar utilities (4.3 added them). In the source text of a component, every
// "scrollbar" must therefore be one of the two arbitrary forms below, written without a variant, or a
// utility one of the two stylesheets defines with a real `@utility` rule (comments are not read). Anything
// else, including arbitrary values, other arbitrary properties and names assembled from pieces, fails.
function definedScrollbarUtilities(sources: readonly string[]) {
	return sources.flatMap((source) =>
		parseCss(source)
			.atRules.filter((rule) => rule.name === "utility" && rule.block && rule.params.startsWith("scrollbar-"))
			.map((rule) => rule.params),
	);
}
const HIDDEN_SCROLLBAR_TOKENS = ["[scrollbar-width:none]", "[&::-webkit-scrollbar]:hidden"];
const ACCEPTED_SCROLLBAR_TOKENS = [...HIDDEN_SCROLLBAR_TOKENS, ...definedScrollbarUtilities(STYLESHEETS)];

function stringTexts(file: string): string[] {
	const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
	const texts: string[] = [];
	const visit = (node: ts.Node) => {
		if (
			ts.isStringLiteral(node) ||
			ts.isNoSubstitutionTemplateLiteral(node) ||
			ts.isTemplateHead(node) ||
			ts.isTemplateMiddle(node) ||
			ts.isTemplateTail(node) ||
			ts.isJsxText(node)
		) {
			texts.push(node.text);
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return texts;
}

function unacceptedScrollbarUses(text: string, accepted: readonly string[] = ACCEPTED_SCROLLBAR_TOKENS): string[] {
	const tokens = text.split(/\s+/).filter((token) => token.toLowerCase().includes("scrollbar"));
	return tokens.filter((token) => !accepted.includes(token));
}

/** The literal class list of the JSX element carrying `data-testid={testId}` in a source file. */
function classTokensOf(file: string, testId: string): string[] {
	const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
	const found: string[][] = [];
	const visit = (node: ts.Node) => {
		if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
			const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
			const testIdAttribute = attributes.find((attribute) => attribute.name.getText() === "data-testid");
			if (testIdAttribute?.initializer && ts.isStringLiteral(testIdAttribute.initializer)) {
				if (testIdAttribute.initializer.text === testId) {
					const className = attributes.find((attribute) => attribute.name.getText() === "className")?.initializer;
					if (!className || !ts.isStringLiteral(className)) throw new Error(`${testId} has no literal className`);
					found.push(className.text.split(/\s+/));
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	if (found.length !== 1) throw new Error(`Expected one element with data-testid ${testId}, found ${found.length}`);
	return found[0];
}

describe("scrollbar utility contract", () => {
	it("hides both native scrollbars on the phone positions filter strip", () => {
		const tokens = classTokensOf(
			resolve(SOURCE_ROOT, "components/trade/mobile/mobile-positions-tab.tsx"),
			"mobile-position-filters-scroll",
		);
		for (const hidden of HIDDEN_SCROLLBAR_TOKENS) expect(tokens, hidden).toContain(hidden);
		expect(tokens).toContain("overflow-x-auto");
	});

	it("reads only real @utility rules as definitions", () => {
		const defined = definedScrollbarUtilities([
			"/* @utility scrollbar-fake { scrollbar-width: none; } */\n@utility scrollbar-review {\n  scrollbar-width: none;\n}\n",
		]);
		expect(defined).toEqual(["scrollbar-review"]);
		expect(unacceptedScrollbarUses("flex scrollbar-review", [...HIDDEN_SCROLLBAR_TOKENS, ...defined])).toEqual([]);
		expect(unacceptedScrollbarUses("flex scrollbar-fake", [...HIDDEN_SCROLLBAR_TOKENS, ...defined])).toEqual([
			"scrollbar-fake",
		]);
		expect(unacceptedScrollbarUses("a [scrollbar-width:none] [&::-webkit-scrollbar]:hidden b")).toEqual([]);
		for (const offender of [
			"scrollbar-none",
			"md:scrollbar-thin",
			"scrollbar-[thin]",
			"[scrollbar-width:thin]",
			"dark:[scrollbar-width:none]",
			"scrollbar-",
		]) {
			expect(unacceptedScrollbarUses(`flex ${offender}`), offender).toEqual([offender]);
		}
	});

	it("uses only the accepted scrollbar class forms in every component and helper", () => {
		const files = [...listSourceFiles(SOURCE_ROOT), ...listSourceFiles(UI_SOURCE_ROOT)];
		expect(files.length).toBeGreaterThan(100);
		const offenders = files.flatMap((file) =>
			stringTexts(file)
				.flatMap((text) => unacceptedScrollbarUses(text))
				.map((token) => `${relative(REPOSITORY_ROOT, file)}: ${token}`),
		);
		expect(offenders).toEqual([]);
	}, 60_000);
});
