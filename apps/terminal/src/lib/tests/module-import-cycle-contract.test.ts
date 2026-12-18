import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { posix } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { readSourceTree } from "./harness/module-graph";
import { parseSource } from "./harness/react-source";

// Production modules of the terminal and its workspace libraries must not import each other in a cycle. Inside a cycle the
// evaluation order decides which module sees the other's bindings uninitialised, so a top-level read
// that is safe today can blank the app after an unrelated import is added (deep audit P2-15).
// Only value edges count: `import type`, `export type`, lists whose every name is a type, and
// dynamic `import()` do not evaluate the other module first; a bare `import "x"` does.

const REPO_ROOT = posix.resolve(__dirname, "../../../../..");
const TERMINAL_SRC = "apps/terminal/src";
const SOURCE_ROOTS = [TERMINAL_SRC, "packages/hl-core/src", "packages/hl-react/src", "packages/ui/src"];
const terminalRequire = createRequire(posix.join(REPO_ROOT, "apps/terminal/package.json"));

const appPackages = globSync("apps/*/package.json", { cwd: REPO_ROOT }).map((path) => {
	const { name }: { name: string } = JSON.parse(readFileSync(posix.join(REPO_ROOT, path), "utf8"));
	return { name, directory: posix.dirname(path) };
});

// Exact equality also rejects obsolete exceptions.
const KNOWN_CYCLES: ReadonlyArray<{ modules: readonly string[]; reason: string }> = [];
const KNOWN_PACKAGE_APP_IMPORTS: ReadonlyArray<{ edge: string; reason: string }> = [];

function localModulePath(fromPath: string, specifier: string): string | null {
	if (specifier.startsWith("@/")) return posix.join(TERMINAL_SRC, specifier.slice(2));
	if (specifier.startsWith(".")) return posix.join(posix.dirname(fromPath), specifier);
	for (const { name, directory } of appPackages) {
		if (specifier === name) return directory;
		if (specifier.startsWith(`${name}/`)) return posix.join(directory, specifier.slice(name.length + 1));
	}
	return null;
}

function packageAppImports(path: string, text: string): string[] {
	const edges: string[] = [];
	function visit(node: ts.Node) {
		let specifier: ts.Node | undefined;
		if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
		if (ts.isExternalModuleReference(node)) specifier = node.expression;
		if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) specifier = node.argument.literal;
		if (
			ts.isCallExpression(node) &&
			(node.expression.kind === ts.SyntaxKind.ImportKeyword ||
				(ts.isIdentifier(node.expression) && node.expression.text === "require"))
		) {
			specifier = node.arguments[0];
		}
		if (specifier && ts.isStringLiteralLike(specifier)) {
			const target = localModulePath(path, specifier.text);
			if (target?.startsWith("apps/")) edges.push(`${path} -> ${target}`);
		}
		ts.forEachChild(node, visit);
	}
	visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest));
	return edges;
}

function resolveSpecifier(fromPath: string, specifier: string, sources: Map<string, string>): string | null {
	let base = localModulePath(fromPath, specifier);
	if (/^@sairn\/(hl-core|hl-react|ui)(\/|$)/.test(specifier)) {
		base = posix.relative(REPO_ROOT, terminalRequire.resolve(specifier));
	}
	if (!base) return null;
	base = base.replace(/\.jsx?$/, "");
	for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
		if (sources.has(candidate)) return candidate;
	}
	return null;
}

function isTypeOnlyImport(statement: ts.ImportDeclaration): boolean {
	const clause = statement.importClause;
	if (!clause) return false;
	if (clause.isTypeOnly) return true;
	const bindings = clause.namedBindings;
	return (
		clause.name === undefined &&
		bindings !== undefined &&
		ts.isNamedImports(bindings) &&
		bindings.elements.length > 0 &&
		bindings.elements.every((element) => element.isTypeOnly)
	);
}

function isTypeOnlyExport(statement: ts.ExportDeclaration): boolean {
	if (statement.isTypeOnly) return true;
	const clause = statement.exportClause;
	return (
		clause !== undefined &&
		ts.isNamedExports(clause) &&
		clause.elements.length > 0 &&
		clause.elements.every((element) => element.isTypeOnly)
	);
}

function valueImports(path: string, text: string, sources: Map<string, string>): string[] {
	const targets = new Set<string>();
	for (const statement of parseSource(text, path).statements) {
		let specifier: ts.Expression | undefined;
		if (ts.isImportDeclaration(statement) && !isTypeOnlyImport(statement)) specifier = statement.moduleSpecifier;
		if (ts.isExportDeclaration(statement) && !isTypeOnlyExport(statement)) specifier = statement.moduleSpecifier;
		if (
			ts.isImportEqualsDeclaration(statement) &&
			!statement.isTypeOnly &&
			ts.isExternalModuleReference(statement.moduleReference)
		) {
			specifier = statement.moduleReference.expression;
		}
		if (!specifier || !ts.isStringLiteral(specifier)) continue;
		const target = resolveSpecifier(path, specifier.text, sources);
		if (target) targets.add(target);
	}
	return [...targets];
}

/** Tarjan's strongly connected components with more than one module, or a module importing itself. */
function findCycles(graph: Map<string, string[]>): string[][] {
	const indexOf = new Map<string, number>();
	const lowLink = new Map<string, number>();
	const stack: string[] = [];
	const onStack = new Set<string>();
	const cycles: string[][] = [];
	let nextIndex = 0;

	function visit(node: string) {
		indexOf.set(node, nextIndex);
		lowLink.set(node, nextIndex);
		nextIndex++;
		stack.push(node);
		onStack.add(node);
		for (const target of graph.get(node) ?? []) {
			if (!indexOf.has(target)) {
				visit(target);
				lowLink.set(node, Math.min(lowLink.get(node) ?? 0, lowLink.get(target) ?? 0));
			} else if (onStack.has(target)) {
				lowLink.set(node, Math.min(lowLink.get(node) ?? 0, indexOf.get(target) ?? 0));
			}
		}
		if (lowLink.get(node) !== indexOf.get(node)) return;
		const component: string[] = [];
		let member: string | undefined;
		do {
			member = stack.pop();
			if (member === undefined) break;
			onStack.delete(member);
			component.push(member);
		} while (member !== node);
		if (component.length > 1 || (graph.get(node) ?? []).includes(node)) cycles.push(component.sort());
	}

	for (const node of graph.keys()) if (!indexOf.has(node)) visit(node);
	return cycles.sort((left, right) => (left[0] ?? "").localeCompare(right[0] ?? ""));
}

function buildGraph(sources: Map<string, string>): Map<string, string[]> {
	return new Map([...sources].map(([path, text]) => [path, valueImports(path, text, sources)]));
}

describe("module import cycle contract", () => {
	it("finds no value import cycle in the terminal, hl-core, hl-react and ui except the registered ones", () => {
		const sources = new Map<string, string>();
		for (const root of SOURCE_ROOTS) {
			const tree = readSourceTree(posix.join(REPO_ROOT, root));
			expect(tree.size, root).toBeGreaterThan(root === TERMINAL_SRC ? 500 : 0);
			for (const [path, text] of tree) sources.set(posix.join(root, path), text);
		}

		expect(findCycles(buildGraph(sources))).toEqual(KNOWN_CYCLES.map((cycle) => [...cycle.modules].sort()));
	}, 30_000);

	it("finds no package imports of application code except the registered ones", () => {
		const files = globSync("packages/*/**/*.{ts,tsx,cts,mts,js,jsx,cjs,mjs}", {
			cwd: REPO_ROOT,
			exclude: (path) => /(^|\/)(node_modules|dist)(\/|$)/.test(path),
		});
		const edges = new Set<string>();
		for (const path of files) {
			const source = readFileSync(posix.join(REPO_ROOT, path), "utf8");
			for (const edge of packageAppImports(path, source)) edges.add(edge);
		}
		expect([...edges].sort()).toEqual(KNOWN_PACKAGE_APP_IMPORTS.map(({ edge }) => edge).sort());
	});

	it("checks imports of app code even when erased or deferred and skips JSX text", () => {
		const path = "packages/ui/src/example.tsx";
		const source = [
			'const label = <span>import "@/example"</span>;',
			'import type { Config } from "@/config";',
			'const load = () => import("../../../apps/site/src/settings");',
		].join("\n");
		expect(packageAppImports(path, source)).toEqual([
			`${path} -> apps/terminal/src/config`,
			`${path} -> apps/site/src/settings`,
		]);
	});

	it("reports workspace app package names and subpaths at the package boundary", () => {
		const path = "packages/ui/src/example.ts";
		const source = [
			'import { app } from "@sairn/terminal";',
			'import type { Page } from "@sairn/website/src/page";',
			'import "@sairn/terminal-tools";',
		].join("\n");

		expect(packageAppImports(path, source)).toEqual([`${path} -> apps/terminal`, `${path} -> apps/website/src/page`]);
	});

	it("detects a cycle through a workspace app package subpath", () => {
		const app = "apps/terminal/src/config/app.ts";
		const ui = "packages/ui/src/index.ts";
		const sources = new Map([
			[app, 'import "@sairn/ui";'],
			[ui, 'import "@sairn/terminal/src/config/app";'],
		]);

		expect(findCycles(buildGraph(sources))).toEqual([[app, ui]]);
	});

	it("counts runtime edges and ignores type-only ones", () => {
		const sources = new Map([
			["a.ts", 'import { b } from "./b";\nexport const a = () => b;'],
			["b.ts", 'import type { a } from "./a";\nexport type { a } from "./a";\nexport const b = 1;'],
			["c.ts", 'import "./d";\nexport { type D } from "./d";'],
			["d.ts", 'import { type C } from "./c";\nexport const d = () => import("./c");'],
			["e.ts", 'export * from "./f";'],
			["f.ts", 'import "./e.js";'],
		]);

		expect(findCycles(buildGraph(sources))).toEqual([["e.ts", "f.ts"]]);
	});
});
