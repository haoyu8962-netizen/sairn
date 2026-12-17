import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sourceRoot = join(packageRoot, "src");
const testRoot = join(sourceRoot, "tests");
const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as {
	exports: Record<string, string>;
	dependencies: Record<string, string>;
};

/** Every production source file under `src`, at any depth; the `tests` directory is the only one left out. */
function productionFiles(directory = sourceRoot): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return path === testRoot ? [] : productionFiles(path);
		return /\.(?:[cm]?[jt]sx?)$/.test(entry.name) ? [path] : [];
	});
}

interface ModuleReference {
	kind: string;
	specifier: string | null;
}

/**
 * Every way a file can reach another module, read from the TypeScript syntax tree: static imports (type-only and
 * side-effect ones included), re-exports, `import x = require()`, `import()` and `require()` calls, and type-level
 * `import("…")`. A reference whose module name is not a string literal has a null specifier.
 */
function moduleReferences(file: string, text = readFileSync(file, "utf8")): ModuleReference[] {
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
	const references: ModuleReference[] = [];
	const literal = (node: ts.Node | undefined) =>
		node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
	function visit(node: ts.Node): void {
		if (ts.isImportDeclaration(node)) references.push({ kind: "import", specifier: literal(node.moduleSpecifier) });
		else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
			references.push({ kind: "export from", specifier: literal(node.moduleSpecifier) });
		} else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
			references.push({ kind: "import =", specifier: literal(node.moduleReference.expression) });
		} else if (ts.isCallExpression(node)) {
			if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
				references.push({ kind: "import()", specifier: literal(node.arguments[0]) });
			} else if (ts.isIdentifier(node.expression) && node.expression.text === "require") {
				references.push({ kind: "require()", specifier: literal(node.arguments[0]) });
			}
		} else if (ts.isImportTypeNode(node)) {
			const argument = node.argument;
			references.push({
				kind: "import type()",
				specifier: ts.isLiteralTypeNode(argument) ? literal(argument.literal) : null,
			});
		}
		ts.forEachChild(node, visit);
	}
	visit(source);
	return references;
}

const files = productionFiles();
const PACKAGE_SPECIFIER = /^(?:big\.js|@noble\/hashes\/[\w.-]+)$/;

/** Why a reference is not allowed, or null: a relative path to another production file, big.js or @noble/hashes. */
function violation(file: string, reference: ModuleReference): string | null {
	const { specifier } = reference;
	if (specifier === null) return "module name is not a string literal";
	if (PACKAGE_SPECIFIER.test(specifier)) return reference.kind === "require()" ? "require() is not allowed" : null;
	if (!specifier.startsWith("./") && !specifier.startsWith("../")) return "imports a package outside the allow list";
	const target = resolve(dirname(file), specifier);
	if (!files.includes(target)) return "imports a file that is not a production source file of this package";
	return reference.kind === "require()" ? "require() is not allowed" : null;
}

describe("@sairn/hl-core boundary", () => {
	it("exports every production source module by its own path and nothing else", () => {
		const modules = files.map((file) => relative(sourceRoot, file).split(sep).join("/"));
		expect(Object.keys(manifest.exports).sort()).toEqual(
			modules.map((name) => `./${name.replace(/\.ts$/, "")}`).sort(),
		);
		for (const [entry, target] of Object.entries(manifest.exports)) {
			expect(target, entry).toBe(`./src/${entry.slice(2)}.ts`);
		}
		expect(modules.some((name) => /(?:^|\/)index\.[cm]?[jt]sx?$/.test(name))).toBe(false);
	});

	it("depends only on big.js and @noble/hashes", () => {
		expect(manifest.dependencies).toEqual({ "@noble/hashes": "1.8.0", "big.js": "7.0.1" });
	});

	it("reaches only its own files, big.js and @noble/hashes, by any kind of import", () => {
		const problems = files.flatMap((file) =>
			moduleReferences(file).flatMap((reference) => {
				const reason = violation(file, reference);
				return reason ? [`${relative(sourceRoot, file)}: ${reference.kind} ${reference.specifier}: ${reason}`] : [];
			}),
		);
		expect(problems).toEqual([]);
	});

	it("uses no React, DOM, Lingui or SDK name", () => {
		for (const file of files) {
			const text = readFileSync(file, "utf8");
			expect(text, file).not.toMatch(/\b(?:react|@lingui|@nktkas|window\.|document\.|localStorage)\b/);
		}
	});
});

describe("module reference reader", () => {
	it("finds static, side-effect, type, dynamic and re-export references", () => {
		const file = join(sourceRoot, "sample.ts");
		const text = [
			'import a from "react";',
			'import "side-effect";',
			'import type { T } from "@nktkas/hyperliquid";',
			'export * from "./other.ts";',
			'export { b } from "lodash";',
			'import c = require("legacy");',
			'const d = await import("dynamic");',
			"const e = await import(name);",
			'const f = require("cjs");',
			'type G = import("typed").G;',
		].join("\n");
		expect(moduleReferences(file, text)).toEqual([
			{ kind: "import", specifier: "react" },
			{ kind: "import", specifier: "side-effect" },
			{ kind: "import", specifier: "@nktkas/hyperliquid" },
			{ kind: "export from", specifier: "./other.ts" },
			{ kind: "export from", specifier: "lodash" },
			{ kind: "import =", specifier: "legacy" },
			{ kind: "import()", specifier: "dynamic" },
			{ kind: "import()", specifier: null },
			{ kind: "require()", specifier: "cjs" },
			{ kind: "import type()", specifier: "typed" },
		]);
		expect(violation(file, { kind: "import", specifier: "side-effect" })).not.toBeNull();
		expect(violation(file, { kind: "import()", specifier: null })).not.toBeNull();
		expect(violation(file, { kind: "export from", specifier: "./other.ts" })).not.toBeNull();
		expect(violation(file, { kind: "import", specifier: "./tests/fixtures.ts" })).not.toBeNull();
		expect(violation(file, { kind: "import", specifier: "./decimal.ts" })).toBeNull();
		expect(violation(file, { kind: "import", specifier: "big.js" })).toBeNull();
		expect(violation(file, { kind: "require()", specifier: "big.js" })).not.toBeNull();
	});

	it("enumerates nested production directories and skips only the tests", () => {
		expect(files.length).toBeGreaterThan(0);
		expect(files.some((file) => file.startsWith(testRoot))).toBe(false);
		expect(files).toContain(join(sourceRoot, "order-link.ts"));

		const root = mkdtempSync(join(tmpdir(), "hl-core-boundary-"));
		try {
			mkdirSync(join(root, "nested", "deeper"), { recursive: true });
			for (const path of ["top.ts", "nested/one.ts", "nested/deeper/two.tsx", "nested/notes.md"]) {
				writeFileSync(join(root, path), "");
			}
			const found = productionFiles(root).map((file) => relative(root, file).split(sep).join("/"));
			expect(found.sort()).toEqual(["nested/deeper/two.tsx", "nested/one.ts", "top.ts"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
