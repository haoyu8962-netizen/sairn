import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { parseCss } from "./harness/css-source";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const TERMINAL_ROOT = resolve(TEST_DIR, "../../..");
const REPOSITORY_ROOT = resolve(TERMINAL_ROOT, "../..");
const TERMINAL_SOURCE = resolve(TERMINAL_ROOT, "src");
const UI_SOURCE = resolve(REPOSITORY_ROOT, "packages/ui/src");
const BROWSER_FIXTURES = resolve(TERMINAL_ROOT, "tests/browser");
const SCANNED_ROOTS = [TERMINAL_SOURCE, UI_SOURCE, BROWSER_FIXTURES];

const VENDOR_LAYER = "vendor";
const EXPECTED_LAYER_ORDER = ["theme", "base", "vendor", "components", "utilities"];
const TAILWIND_LAYERS = ["theme", "base", "components", "utilities"];
const STYLE_QUERY = /\?(inline|url|raw)$/;

// Third-party stylesheets that may stay unlayered, each with its reason and the number of imports.
const UNLAYERED_EXCEPTIONS: Record<string, { reason: string; count: number }> = {
	tailwindcss: {
		reason: "the framework itself; it declares and fills the theme, base, components and utilities layers",
		count: 2,
	},
	"tw-animate-css": {
		reason: "a Tailwind plugin stylesheet that only declares @theme, @utility, @keyframes and @property",
		count: 1,
	},
};

// Modules that may load a third-party stylesheet themselves, each with its reason and count.
const MODULE_STYLESHEET_EXCEPTIONS: Record<string, { reason: string; count: number }> = {
	"apps/terminal/tests/browser/desktop-grid-layout.fixture.tsx react-grid-layout/css/styles.css": {
		reason: "the geometry-only grid fixture loads no application stylesheet, so the library sheet is its only grid CSS",
		count: 1,
	},
};

const TAILWIND_ONLY_AT_RULES = new Set(["theme", "utility", "keyframes", "property", "custom-variant"]);

function listFiles(directory: string, extensions: readonly string[]): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" ? [] : listFiles(path, extensions);
		return extensions.some((extension) => entry.name.endsWith(extension)) ? [path] : [];
	});
}

function repositoryPath(path: string) {
	return relative(REPOSITORY_ROOT, path);
}

type Origin = { kind: "first-party"; file: string } | { kind: "third-party"; name: string } | { kind: "unreadable" };

/** Classifies a stylesheet specifier by the file it resolves to; any form this contract does not read is refused. */
function classifySpecifier(fromFile: string, specifier: string): Origin {
	const bare = specifier.replace(STYLE_QUERY, "");
	if (bare.startsWith("./") || bare.startsWith("../")) {
		const file = resolve(dirname(fromFile), bare);
		const packagePath = file.split("/node_modules/");
		if (packagePath.length > 1) return { kind: "third-party", name: packagePath.at(-1) ?? "" };
		return existsSync(file) ? { kind: "first-party", file } : { kind: "unreadable" };
	}
	if (bare.startsWith("@/")) {
		const file = resolve(TERMINAL_SOURCE, bare.slice(2));
		return existsSync(file) ? { kind: "first-party", file } : { kind: "unreadable" };
	}
	if (bare === "@sairn/ui/globals.css") return { kind: "first-party", file: resolve(UI_SOURCE, "globals.css") };
	if (bare.startsWith("@sairn/")) return { kind: "unreadable" };
	if (bare.startsWith("/") || bare.includes(":") || bare.length === 0) return { kind: "unreadable" };
	return { kind: "third-party", name: bare };
}

interface CssImport {
	file: string;
	specifier: string;
	layer: string | undefined;
	readable: boolean;
}

const IMPORT_PARAMS = /^"([^"]+)"(?:\s+layer\(([\w-]+)\))?$/;

function readCssImports(file: string): CssImport[] {
	return parseCss(readFileSync(file, "utf8"))
		.atRules.filter((rule) => rule.name === "import")
		.map((rule) => {
			const match = IMPORT_PARAMS.exec(rule.params);
			return {
				file,
				specifier: match?.[1] ?? rule.params,
				layer: match?.[2],
				readable: match !== null && rule.depth === 0 && !rule.block,
			};
		});
}

/** The order in which a stylesheet first names each cascade layer, following first-party imports. */
function effectiveLayerOrder(file: string, order: string[] = [], seen = new Set<string>()): string[] {
	if (seen.has(file)) return order;
	seen.add(file);
	const add = (...names: string[]) => {
		for (const name of names) if (!order.includes(name)) order.push(name);
	};
	for (const rule of parseCss(readFileSync(file, "utf8")).atRules) {
		if (rule.name === "layer" && rule.depth === 0) {
			add(...rule.params.split(",").map((name) => name.trim()));
		} else if (rule.name === "import") {
			const match = IMPORT_PARAMS.exec(rule.params);
			if (!match) throw new Error(`${repositoryPath(file)}: unreadable @import ${rule.params}`);
			if (match[2]) add(match[2]);
			const origin = classifySpecifier(file, match[1]);
			if (match[1] === "tailwindcss") add(...TAILWIND_LAYERS);
			else if (origin.kind === "first-party") effectiveLayerOrder(origin.file, order, seen);
		}
	}
	return order;
}

const STYLESHEETS = SCANNED_ROOTS.flatMap((root) => listFiles(root, [".css"]));
const CSS_IMPORTS = STYLESHEETS.flatMap(readCssImports);

interface ModuleReference {
	file: string;
	specifier: string | undefined;
	text: string;
}

function readModuleReferences(file: string): ModuleReference[] {
	const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
	const references: ModuleReference[] = [];
	const literal = (node: ts.Node | undefined) =>
		node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
	const visit = (node: ts.Node) => {
		if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
			references.push({ file, specifier: literal(node.moduleSpecifier), text: node.moduleSpecifier.getText() });
		} else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
			const expression = node.moduleReference.expression;
			references.push({ file, specifier: literal(expression), text: expression.getText() });
		} else if (ts.isCallExpression(node)) {
			const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
			const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
			const isGlob = node.expression.getText().endsWith("import.meta.glob");
			if (isImport || isRequire || isGlob) {
				for (const argument of isGlob ? node.arguments : node.arguments.slice(0, 1)) {
					references.push({ file, specifier: literal(argument), text: argument.getText() });
				}
			}
		} else if (ts.isNewExpression(node) && node.expression.getText() === "URL" && node.arguments?.length) {
			const [target, base] = node.arguments;
			if (base?.getText() === "import.meta.url") {
				references.push({ file, specifier: literal(target), text: target.getText() });
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return references;
}

const MODULES = SCANNED_ROOTS.flatMap((root) => listFiles(root, [".ts", ".tsx", ".mts"])).filter(
	(file) => !file.endsWith(".d.ts"),
);

function topLevelAtRulesOf(stylesheet: string) {
	return parseCss(stylesheet).atRules.filter((rule) => rule.depth === 0);
}

describe("third-party stylesheet layer contract", () => {
	it("scans the terminal's, the UI package's and the browser fixtures' stylesheets and modules", () => {
		const files = STYLESHEETS.map(repositoryPath);
		expect(files).toContain("apps/terminal/src/styles.css");
		expect(files).toContain("packages/ui/src/globals.css");
		expect(files).toContain("apps/terminal/tests/browser/desktop-grid-styles.css");
		expect(MODULES.map(repositoryPath)).toContain("apps/terminal/tests/browser/desktop-grid-styles.fixture.tsx");
		expect(CSS_IMPORTS.map(({ specifier }) => specifier)).toContain("react-grid-layout/css/styles.css");
	});

	it('writes every @import as a top-level `@import "<path>"` with an optional layer(<name>)', () => {
		const unreadable = CSS_IMPORTS.filter(({ readable }) => !readable).map(
			({ file, specifier }) => `${repositoryPath(file)}: @import ${specifier}`,
		);
		expect(unreadable).toEqual([]);
	});

	it("imports every third-party stylesheet into the vendor layer, apart from the registered exceptions", () => {
		const unlayered: Record<string, number> = {};
		const problems: string[] = [];
		for (const cssImport of CSS_IMPORTS) {
			const origin = classifySpecifier(cssImport.file, cssImport.specifier);
			const where = `${repositoryPath(cssImport.file)} imports ${cssImport.specifier}`;
			if (origin.kind === "unreadable") {
				problems.push(`${where}: cannot resolve it to a file`);
			} else if (origin.kind === "third-party") {
				if (cssImport.layer === undefined && UNLAYERED_EXCEPTIONS[cssImport.specifier]) {
					unlayered[cssImport.specifier] = (unlayered[cssImport.specifier] ?? 0) + 1;
				} else if (cssImport.layer !== VENDOR_LAYER) {
					problems.push(`${where} into layer ${cssImport.layer ?? "(none)"}`);
				}
			}
		}
		expect(problems).toEqual([]);
		expect(unlayered).toEqual(
			Object.fromEntries(Object.entries(UNLAYERED_EXCEPTIONS).map(([specifier, { count }]) => [specifier, count])),
		);
	});

	it("establishes theme, base, vendor, components, utilities as the first layer order of every entry that uses vendor", () => {
		const entries = STYLESHEETS.filter((file) => effectiveLayerOrder(file).includes(VENDOR_LAYER));
		expect(entries.map(repositoryPath)).toContain("apps/terminal/src/styles.css");
		for (const file of entries) {
			const order = effectiveLayerOrder(file).filter((name) => EXPECTED_LAYER_ORDER.includes(name));
			expect(order, repositoryPath(file)).toEqual(EXPECTED_LAYER_ORDER);
		}
	});

	it("keeps each unlayered exception free of plain style rules", () => {
		const specifier = "tw-animate-css";
		const packageRoot = resolve(TERMINAL_ROOT, "node_modules", specifier);
		const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
		const stylePath: string = manifest.exports["."].style;
		const stylesheet = readFileSync(resolve(packageRoot, stylePath), "utf8");
		const parsed = parseCss(stylesheet);
		expect(parsed.rules.filter((rule) => rule.depth === 0)).toEqual([]);
		const topLevel = topLevelAtRulesOf(stylesheet);
		expect(topLevel.length).toBeGreaterThan(0);
		for (const rule of topLevel)
			expect(TAILWIND_ONLY_AT_RULES.has(rule.name), `${specifier}: @${rule.name}`).toBe(true);
	});

	it("never loads a third-party stylesheet from a module, where it would land unlayered", () => {
		const loaded: Record<string, number> = {};
		const problems: string[] = [];
		for (const reference of MODULES.flatMap(readModuleReferences)) {
			const where = repositoryPath(reference.file);
			if (reference.specifier === undefined) {
				if (/\.css\b/.test(reference.text)) problems.push(`${where}: computed stylesheet reference ${reference.text}`);
				continue;
			}
			if (!/\.css(\?\w+)?$/.test(reference.specifier)) continue;
			const origin = classifySpecifier(reference.file, reference.specifier);
			if (origin.kind === "first-party") continue;
			if (origin.kind === "unreadable") {
				problems.push(`${where}: cannot resolve ${reference.specifier}`);
				continue;
			}
			const key = `${where} ${origin.name.replace(STYLE_QUERY, "")}`;
			if (MODULE_STYLESHEET_EXCEPTIONS[key]) loaded[key] = (loaded[key] ?? 0) + 1;
			else problems.push(`${where}: ${reference.specifier}`);
		}
		expect(problems).toEqual([]);
		expect(loaded).toEqual(
			Object.fromEntries(Object.entries(MODULE_STYLESHEET_EXCEPTIONS).map(([key, { count }]) => [key, count])),
		);
	}, 60_000);
});
