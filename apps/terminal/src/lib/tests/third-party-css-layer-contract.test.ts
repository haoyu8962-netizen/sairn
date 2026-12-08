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

// Third-party stylesheets that may stay unlayered, each with its reason and the number of imports.
const UNLAYERED_EXCEPTIONS: Record<string, { reason: string; count: number }> = {
	tailwindcss: {
		reason: "the framework itself; it declares and fills the theme, base, components and utilities layers",
		count: 2,
	},
	"tw-animate-css": {
		reason:
			"a Tailwind plugin stylesheet that only declares @theme, @utility, @custom-variant, @keyframes and @property",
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

const MANAGED_LAYERS = new Set(EXPECTED_LAYER_ORDER);
const CONDITIONAL_AT_RULES = new Set(["media", "supports", "container", "scope", "starting-style"]);
const MODULE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const NODE_MODULE_ROOTS = [
	resolve(TERMINAL_ROOT, "node_modules"),
	resolve(REPOSITORY_ROOT, "packages/ui/node_modules"),
	resolve(REPOSITORY_ROOT, "node_modules"),
];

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

type Origin =
	| { kind: "first-party"; file: string }
	| { kind: "third-party"; name: string; file: string }
	| { kind: "unreadable"; reason: string };

function withoutQuery(specifier: string) {
	const query = specifier.indexOf("?");
	return query === -1 ? specifier : specifier.slice(0, query);
}

/** Splits a resolved path at its last node_modules segment into the package and the path inside it. */
function packageOf(file: string) {
	const parts = file.split("/node_modules/");
	return parts.length > 1 ? (parts.at(-1) ?? "") : undefined;
}

/**
 * Resolves a bare package specifier with a deliberately small subset of package resolution, and refuses what
 * it does not read instead of guessing: a package with a `browser` remapping, a subpath whose `exports` entry
 * is a condition object or a pattern, a subpath missing from a package that has `exports`. A bare package name
 * resolves only through its `style` export (the condition a CSS `@import` uses) or its `style` field.
 */
interface PackageManifest {
	browser?: unknown;
	style?: unknown;
	exports?: Record<string, unknown>;
}

function styleEntry(manifest: PackageManifest, subpath: string): { target?: string; reason?: string } {
	if (manifest.browser && typeof manifest.browser === "object") return { reason: "browser remapping not read" };
	if (!subpath) {
		const root = manifest.exports?.["."];
		const style = root && typeof root === "object" ? (root as Record<string, unknown>).style : manifest.style;
		return typeof style === "string" ? { target: style } : { reason: "no style entry" };
	}
	if (!manifest.exports) return { target: `./${subpath}` };
	const target = manifest.exports[`./${subpath}`];
	if (target === undefined) return { reason: "subpath not exported" };
	if (typeof target !== "string") return { reason: "conditional export not read" };
	return { target };
}

function resolveBarePackage(specifier: string): { file?: string; reason?: string } {
	const segments = specifier.split("/");
	const packageName = specifier.startsWith("@") ? segments.slice(0, 2).join("/") : segments[0];
	const subpath = specifier.slice(packageName.length + 1);
	for (const root of NODE_MODULE_ROOTS) {
		const packageRoot = join(root, packageName);
		if (!existsSync(join(packageRoot, "package.json"))) continue;
		const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
		const entry = styleEntry(manifest, subpath);
		if (!entry.target) return { reason: entry.reason };
		const file = resolve(packageRoot, entry.target);
		return existsSync(file) ? { file } : { reason: "no installed file" };
	}
	return { reason: "package not installed" };
}

/**
 * Resolves a stylesheet specifier to the file it names, with the build's aliases (`@/` for the terminal source,
 * `@sairn/ui/globals.css` for the UI package), the query string removed, and decides its origin from that file:
 * anything under a node_modules directory is third-party, however it was spelled. A specifier that resolves to no
 * existing file, or that this contract does not read (site-absolute, URL, other `@sairn/` paths), is unreadable.
 */
function classifySpecifier(fromFile: string, specifier: string): Origin {
	const bare = withoutQuery(specifier);
	let file: string | undefined;
	if (bare.startsWith("./") || bare.startsWith("../")) file = resolve(dirname(fromFile), bare);
	else if (bare.startsWith("@/")) file = resolve(TERMINAL_SOURCE, bare.slice(2));
	else if (bare === "@sairn/ui/globals.css") file = resolve(UI_SOURCE, "globals.css");
	else if (bare.startsWith("@sairn/") || bare.startsWith("/") || bare.includes(":") || bare.length === 0) {
		return { kind: "unreadable", reason: "not a form this contract resolves" };
	} else {
		const resolved = resolveBarePackage(bare);
		if (!resolved.file) return { kind: "unreadable", reason: resolved.reason ?? "unresolved" };
		return { kind: "third-party", name: bare, file: resolved.file };
	}
	if (!existsSync(file)) return { kind: "unreadable", reason: "no such file" };
	const packagePath = packageOf(file);
	return packagePath === undefined ? { kind: "first-party", file } : { kind: "third-party", name: packagePath, file };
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

/** Every `@layer` that names a managed layer inside a conditional group rule, where it could set the order first. */
function conditionalManagedLayers(file: string): string[] {
	return parseCss(readFileSync(file, "utf8"))
		.atRules.filter((rule) => rule.name === "layer" && rule.ancestors.some((name) => CONDITIONAL_AT_RULES.has(name)))
		.filter((rule) =>
			rule.params
				.split(",")
				.map((name) => name.trim().split(".")[0])
				.some((name) => MANAGED_LAYERS.has(name)),
		)
		.map((rule) => `${repositoryPath(file)}: @layer ${rule.params} inside @${rule.ancestors.join(" @")}`);
}
const CSS_IMPORTS = STYLESHEETS.flatMap(readCssImports);

interface ModuleReference {
	file: string;
	specifier: string | undefined;
	text: string;
	kind: "import" | "string";
}

const STYLESHEET_PATH = /\.css$/;

function readModuleReferences(file: string): ModuleReference[] {
	const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
	const references: ModuleReference[] = [];
	const isTest = /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);
	const literal = (node: ts.Node | undefined) =>
		node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : undefined;
	const seen = new Set<ts.Node>();
	const add = (node: ts.Node) => {
		seen.add(node);
		references.push({ file, specifier: literal(node), text: node.getText(), kind: "import" });
	};
	const visit = (node: ts.Node) => {
		if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
			add(node.moduleSpecifier);
		} else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
			add(node.moduleReference.expression);
		} else if (ts.isCallExpression(node)) {
			const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
			const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
			const isGlob = /import\.meta\.glob(Eager)?$/.test(node.expression.getText());
			if (isImport || isRequire) {
				if (node.arguments[0]) add(node.arguments[0]);
			} else if (isGlob) {
				for (const argument of node.arguments) add(argument);
			}
		} else if (ts.isNewExpression(node) && node.expression.getText() === "URL" && node.arguments?.length) {
			const [target, base] = node.arguments;
			if (base?.getText() === "import.meta.url") add(target);
		} else if (!isTest && !seen.has(node) && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
			if (STYLESHEET_PATH.test(withoutQuery(node.text)) && node.text.includes("/")) {
				references.push({ file, specifier: node.text, text: node.getText(), kind: "string" });
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return references;
}

/** A site-absolute string the terminal serves from its own `public/` directory (the chart's theme sheets). */
function isPublicAsset(specifier: string) {
	const bare = withoutQuery(specifier);
	return bare.startsWith("/") && !bare.startsWith("//") && existsSync(join(TERMINAL_ROOT, "public", bare));
}

const MODULES = SCANNED_ROOTS.flatMap((root) => listFiles(root, MODULE_EXTENSIONS)).filter(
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
				problems.push(`${where}: ${origin.reason}`);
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
		expect(parsed.rules.filter((rule) => rule.depth === 0 && !rule.selector.startsWith("@"))).toEqual([]);
		const topLevel = topLevelAtRulesOf(stylesheet);
		expect(topLevel.length).toBeGreaterThan(0);
		for (const rule of topLevel)
			expect(TAILWIND_ONLY_AT_RULES.has(rule.name), `${specifier}: @${rule.name}`).toBe(true);
	});

	it("resolves a package stylesheet only through the entries it reads, refusing the others", () => {
		expect(styleEntry({ exports: { "./css/styles.css": "./css/styles.css" } }, "css/styles.css")).toEqual({
			target: "./css/styles.css",
		});
		expect(styleEntry({ exports: { ".": { style: "./index.css", import: "./x.mjs" } } }, "")).toEqual({
			target: "./index.css",
		});
		expect(styleEntry({}, "css/a.css")).toEqual({ target: "./css/a.css" });
		expect(
			styleEntry(
				{ exports: { "./published.css": { browser: "./browser.css", default: "./published.css" } } },
				"published.css",
			),
		).toEqual({
			reason: "conditional export not read",
		});
		expect(styleEntry({ exports: { "./a.css": "./a.css" } }, "b.css")).toEqual({ reason: "subpath not exported" });
		expect(styleEntry({ browser: { "./a.css": "./b.css" } }, "a.css")).toEqual({
			reason: "browser remapping not read",
		});
		expect(styleEntry({ exports: { ".": { import: "./x.mjs" } } }, "")).toEqual({ reason: "no style entry" });
	});

	it("never names a managed layer inside a conditional group rule", () => {
		expect(STYLESHEETS.flatMap(conditionalManagedLayers)).toEqual([]);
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
			if (!STYLESHEET_PATH.test(withoutQuery(reference.specifier))) continue;
			const origin = classifySpecifier(reference.file, reference.specifier);
			if (origin.kind === "first-party") continue;
			if (reference.kind === "string" && isPublicAsset(reference.specifier)) continue;
			if (origin.kind === "unreadable") {
				problems.push(`${where}: ${reference.specifier} (${origin.reason})`);
				continue;
			}
			const key = `${where} ${origin.name}`;
			if (reference.kind === "import" && MODULE_STYLESHEET_EXCEPTIONS[key]) loaded[key] = (loaded[key] ?? 0) + 1;
			else problems.push(`${where}: ${reference.kind} ${reference.specifier}`);
		}
		expect(problems).toEqual([]);
		expect(loaded).toEqual(
			Object.fromEntries(Object.entries(MODULE_STYLESHEET_EXCEPTIONS).map(([key, { count }]) => [key, count])),
		);
	}, 60_000);
});
