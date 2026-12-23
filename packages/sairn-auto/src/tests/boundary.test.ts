import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { NETWORK_GATES } from "../network-gate.ts";

const SOURCE = join(import.meta.dirname, "..");
const REPOSITORY = join(SOURCE, "../../..");

/** Every outside name the package may use, module by module. A new one is a decision, not a detail. */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
	"node:crypto": ["createHash", "randomUUID"],
	"node:fs": [
		"closeSync",
		"constants",
		"fstatSync",
		"fsyncSync",
		"ftruncateSync",
		"linkSync",
		"lstatSync",
		"mkdirSync",
		"mkdtempSync",
		"openSync",
		"readFileSync",
		"realpathSync",
		"rmSync",
		"Stats",
		"statSync",
		"unlinkSync",
		"writeSync",
	],
	"node:os": ["homedir", "tmpdir"],
	"node:path": ["dirname", "isAbsolute", "join", "resolve"],
	"node:sqlite": ["DatabaseSync"],
	"node:util": ["parseArgs"],
	"big.js": ["default", "RoundingMode"],
	"@sairn/hl-core/auto-order-id": ["createAutoOrderId"],
	"@sairn/hl-core/decimal": ["readBoundedDecimal"],
	"@sairn/hl-core/market-ids": ["buildMarketDirectory", "DraftNetwork", "SpotMetaInput", "USDC_TOKEN_INDEX"],
	"@sairn/hl-core/order-link": ["DRAFT_SPOT_PAIRS", "isDraftMarket"],
	"@sairn/hl-core/rounding": [
		"convertQuoteToSize",
		"formatLimitPriceForOrder",
		"formatSizeForOrder",
		"getOffTickPriceExample",
		"isValidSizeDecimalsForAsset",
		"OrderSide",
	],
	"@sairn/hl-core/trading-rules": [
		"DRAFT_EXIT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION",
		"DRAFT_LIMIT_PRICE_MAX_ADVERSE_DEVIATION",
		"ORDER_MIN_NOTIONAL_USD",
	],
};

/** The only parts of `process` that are used, each written out as `process.<name>`. */
const PROCESS_PARTS = new Set(["argv", "exitCode", "getuid", "stdout"]);

/**
 * Ways out of the process that need no import, and ways around the import check, by name. This catches an oversight in a
 * review, not code that hides what it does.
 */
const FORBIDDEN_NAMES = new Set([
	"fetch",
	"WebSocket",
	"EventSource",
	"XMLHttpRequest",
	"Worker",
	"eval",
	"Function",
	"globalThis",
	"global",
	"require",
	"getBuiltinModule",
	"binding",
	"dlopen",
	"env",
	"loadEnvFile",
	"kill",
	"execve",
	"crypto",
	"BroadcastChannel",
	"constructor",
	"Reflect",
]);

function sourceFiles(directory: string, isWanted: (path: string) => boolean): string[] {
	if (!existsSync(directory)) return [];
	return readdirSync(directory, { recursive: true, encoding: "utf8" })
		.map((name) => join(directory, name))
		.filter((path) => /\.[cm]?tsx?$/.test(path) && !path.includes("node_modules") && isWanted(path));
}

function parse(path: string): ts.SourceFile {
	return ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
	visit(node);
	ts.forEachChild(node, (child) => walk(child, visit));
}

function importedNames({ importClause }: ts.ImportDeclaration): string[] {
	const names = importClause?.name ? ["default"] : [];
	const bindings = importClause?.namedBindings;
	if (bindings && ts.isNamespaceImport(bindings)) return [...names, "*"];
	return [...names, ...(bindings?.elements ?? []).map(({ name, propertyName }) => (propertyName ?? name).text)];
}

const FILES = sourceFiles(SOURCE, (path) => !relative(SOURCE, path).startsWith("tests"));

describe("the package's way out", () => {
	it("looks at real files", () => {
		expect(FILES.length).toBeGreaterThan(20);
	});

	it("imports only what is listed, and everything that is listed", () => {
		const used = new Map<string, Set<string>>();
		const problems: string[] = [];
		for (const path of FILES) {
			walk(parse(path), (node) => {
				const isDynamic = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
				if (isDynamic || ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node)) problems.push(path);
				if (ts.isExportDeclaration(node) && node.moduleSpecifier) problems.push(path);
				if (!ts.isImportDeclaration(node)) return;
				const module = (node.moduleSpecifier as ts.StringLiteral).text;
				if (module.startsWith(".")) {
					const target = join(path, "..", module);
					if (!module.endsWith(".ts") || relative(SOURCE, target).startsWith("..")) problems.push(`${path}: ${module}`);
					if (relative(SOURCE, target).startsWith("tests")) problems.push(`${path}: ${module}`);
					return;
				}
				const names = importedNames(node);
				for (const name of names.length > 0 ? names : ["(everything)"]) {
					if (!ALLOWED[module]?.includes(name)) problems.push(`${path}: ${module} ${name}`);
					used.set(module, (used.get(module) ?? new Set()).add(name));
				}
			});
		}
		expect(problems).toEqual([]);
		const listed = Object.entries(ALLOWED).flatMap(([module, names]) => names.map((name) => `${module} ${name}`));
		expect(listed.filter((entry) => !used.get(entry.split(" ")[0])?.has(entry.split(" ")[1]))).toEqual([]);
	});

	it("uses no network, no environment and nothing that could reach either", () => {
		const problems: string[] = [];
		for (const path of FILES) {
			walk(parse(path), (node) => {
				if (ts.isIdentifier(node) && FORBIDDEN_NAMES.has(node.text)) problems.push(`${path}: ${node.text}`);
				if (ts.isIdentifier(node) && node.text === "process") {
					const { parent } = node;
					const isPlain = ts.isPropertyAccessExpression(parent) && PROCESS_PARTS.has(parent.name.text);
					if (!isPlain) problems.push(`${path}: ${parent.getText()}`);
				}
				if (!ts.isElementAccessExpression(node) || !ts.isStringLiteral(node.argumentExpression)) return;
				if (FORBIDDEN_NAMES.has(node.argumentExpression.text)) problems.push(`${path}: ${node.getText()}`);
			});
		}
		expect(problems).toEqual([]);
	});

	it("keeps the fake exchange out of everything but the demo", () => {
		const importers = FILES.filter((path) => /from "[^"]*testing\//.test(readFileSync(path, "utf8")));
		expect(importers.map((path) => relative(SOURCE, path))).toEqual(["cli/demo.ts"]);
	});

	it("has both networks switched off, as literals that nothing can change", () => {
		expect(NETWORK_GATES).toEqual({ mainnet: false, testnet: false });
		const [gate] = FILES.filter((path) => path.endsWith("network-gate.ts"));
		expect(Object.isFrozen(NETWORK_GATES)).toBe(true);
		expect(readFileSync(gate, "utf8")).toContain("{ mainnet: false, testnet: false }");
		const writers = FILES.filter((path) => /NETWORK_GATES(\[[^\]]*\]|\.\w+)?\s*=[^=]/.test(readFileSync(path, "utf8")));
		expect(writers).toEqual([]);
	});

	it("names no dependency beyond the core and Big.js", () => {
		const { dependencies } = JSON.parse(readFileSync(join(SOURCE, "../package.json"), "utf8")) as {
			dependencies: Record<string, string>;
		};
		expect(Object.keys(dependencies)).toEqual(["@sairn/hl-core", "big.js"]);
	});
});

describe("the apps and the other packages", () => {
	it("do not use this package", () => {
		const roots = ["apps", "packages"].flatMap((group) =>
			readdirSync(join(REPOSITORY, group), { withFileTypes: true })
				.filter((entry) => entry.isDirectory() && entry.name !== "sairn-auto")
				.map((entry) => join(REPOSITORY, group, entry.name)),
		);
		expect(roots.length).toBeGreaterThan(4);
		const users = roots.filter((root) => {
			const manifest = readFileSync(join(root, "package.json"), "utf8");
			return (
				manifest.includes("@sairn/auto") ||
				sourceFiles(join(root, "src"), () => true).some((path) =>
					/@sairn\/auto["/]|sairn-auto\//.test(readFileSync(path, "utf8")),
				)
			);
		});
		expect(users).toEqual([]);
	});
});
