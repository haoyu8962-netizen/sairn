import { posix } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { readSourceTree } from "./harness/module-graph";
import { parseSource } from "./harness/react-source";

// Production modules of the terminal must not import each other in a cycle. Inside a cycle the
// evaluation order decides which module sees the other's bindings uninitialised, so a top-level read
// that is safe today can blank the app after an unrelated import is added (deep audit P2-15).
// Only value edges count: `import type`, `export type`, lists whose every name is a type, and
// dynamic `import()` do not evaluate the other module first; a bare `import "x"` does.

const SOURCE_ROOT = posix.resolve(__dirname, "../..");

/** Cycles that exist today, each with the change that removes it. A new cycle fails the contract. */
const KNOWN_CYCLES: ReadonlyArray<{ modules: readonly string[]; reason: string }> = [
	{
		modules: ["lib/hyperliquid/hooks/MarketsInfoProvider.tsx", "lib/hyperliquid/hooks/useMarketsInfo.ts"],
		reason:
			"Each reads the other's binding only inside functions. Deep audit Batch 2 (P2-15, cycle b) moves the context into its own module.",
	},
];

function resolveSpecifier(fromPath: string, specifier: string, sources: Map<string, string>): string | null {
	let base: string;
	if (specifier.startsWith("@/")) base = specifier.slice(2);
	else if (specifier.startsWith(".")) base = posix.join(posix.dirname(fromPath), specifier);
	else return null;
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
	it("finds no value import cycle in the terminal source except the registered ones", () => {
		const sources = readSourceTree(SOURCE_ROOT);
		expect(sources.size).toBeGreaterThan(500);

		expect(findCycles(buildGraph(sources))).toEqual(KNOWN_CYCLES.map((cycle) => [...cycle.modules].sort()));
	});

	it("counts runtime edges and ignores type-only ones", () => {
		const sources = new Map([
			["a.ts", 'import { b } from "./b";\nexport const a = () => b;'],
			["b.ts", 'import type { a } from "./a";\nexport type { a } from "./a";\nexport const b = 1;'],
			["c.ts", 'import "./d";\nexport { type D } from "./d";'],
			["d.ts", 'import { type C } from "./c";\nexport const d = () => import("./c");'],
			["e.ts", 'export * from "./f";'],
			["f.ts", 'import "./e";'],
		]);

		expect(findCycles(buildGraph(sources))).toEqual([["e.ts", "f.ts"]]);
	});
});
