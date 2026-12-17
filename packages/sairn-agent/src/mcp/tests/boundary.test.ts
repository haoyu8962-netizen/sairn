import {
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { afterAll, describe, expect, test } from "vitest";
import { INFO_URLS } from "../info-client.ts";
import { FEE_RATES } from "../tools/draft-order.ts";

const PACKAGE_ROOT = realpathSync(join(dirname(fileURLToPath(import.meta.url)), "../../.."));
const REPOSITORY_ROOT = join(PACKAGE_ROOT, "../..");
const HL_CORE_ROOT = join(REPOSITORY_ROOT, "packages/hl-core");
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

/** Every source file under `directory`, whatever its script extension; test directories are left out. */
function sourceFiles(directory: string): string[] {
	return readdirSync(directory).flatMap((name) => {
		const path = join(directory, name);
		if (statSync(path).isDirectory()) return name === "tests" ? [] : sourceFiles(path);
		return SOURCE_EXTENSIONS.has(extname(path)) ? [path] : [];
	});
}

/** Every symbolic link under `directory`, test directories included: a link can stand in for a file anywhere. */
function symbolicLinks(directory: string): string[] {
	return readdirSync(directory).flatMap((name) => {
		const path = join(directory, name);
		if (lstatSync(path).isSymbolicLink()) return [path];
		return statSync(path).isDirectory() ? symbolicLinks(path) : [];
	});
}

/** Every module specifier a file loads at run time: static imports and re-exports, `import()` and `require()`. */
function runtimeImports(path: string): string[] {
	const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
	const found: string[] = [];
	function visit(node: ts.Node) {
		if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
			found.push((node.moduleSpecifier as ts.StringLiteral).text);
		} else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
			found.push((node.moduleSpecifier as ts.StringLiteral).text);
		} else if (ts.isImportEqualsDeclaration(node)) {
			found.push("<import-equals>");
		} else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
			const argument = node.arguments[0];
			found.push(argument && ts.isStringLiteral(argument) ? argument.text : "<computed>");
		} else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
			found.push("<require>");
		}
		ts.forEachChild(node, visit);
	}
	visit(source);
	return found;
}

function isInside(directory: string, path: string): boolean {
	const relativePath = relative(directory, path);
	return relativePath !== "" && !relativePath.startsWith("..") && !relativePath.startsWith(sep);
}

interface Rules {
	/** Package names a module in this root may load, besides its own files. */
	packages: (specifier: string) => boolean;
	/** The directory its relative imports must stay inside. */
	root: string;
}

const AGENT_RULES: Rules = {
	packages: (specifier) =>
		specifier === "@modelcontextprotocol/server" || specifier === "big.js" || specifier.startsWith("@sairn/hl-core/"),
	root: join(PACKAGE_ROOT, "src/mcp"),
};
const HL_CORE_RULES: Rules = {
	packages: (specifier) => specifier === "big.js" || specifier.startsWith("@noble/hashes/"),
	root: join(HL_CORE_ROOT, "src"),
};

/**
 * The file a relative specifier names, which must exist, be a source file and stay inside the root's non-test files.
 * Both the file and the root are compared by their real paths, so a symbolic link (to the file or to any directory
 * on its way) cannot lead out of the root while its own path looks inside.
 */
function resolveRelative(from: string, specifier: string, rules: Rules): string {
	const named = resolve(dirname(from), specifier);
	if (!existsSync(named) || !statSync(named).isFile()) throw new Error(`${specifier}: no such file`);
	const target = realpathSync(named);
	const root = realpathSync(rules.root);
	if (!SOURCE_EXTENSIONS.has(extname(target))) throw new Error(`${specifier}: not a source file`);
	if (!isInside(root, target)) throw new Error(`${specifier}: outside ${relative(REPOSITORY_ROOT, rules.root)}`);
	if (relative(root, target).split(sep).includes("tests")) throw new Error(`${specifier}: a test file`);
	return target;
}

/** `@sairn/hl-core/<name>` through the package's own `exports`, the only way the tools reach it. */
function resolveHlCore(specifier: string): string {
	const manifest = JSON.parse(readFileSync(join(HL_CORE_ROOT, "package.json"), "utf8")) as {
		exports: Record<string, string>;
	};
	const entry = manifest.exports[`./${specifier.slice("@sairn/hl-core/".length)}`];
	if (entry === undefined) throw new Error(`${specifier}: not exported`);
	return realpathSync(join(HL_CORE_ROOT, entry));
}

/**
 * Walks every module reachable from `entry` and checks each load: relative loads must resolve to a source file of the
 * same root (never a test, never outside), package loads must be on the root's list. Returns the reachable files.
 */
function walk(entry: string, rules: Rules = AGENT_RULES): Set<string> {
	const seen = new Set<string>();
	const queue: [string, Rules][] = [[entry, rules]];
	while (queue.length > 0) {
		const [file, fileRules] = queue.shift() as [string, Rules];
		if (seen.has(file)) continue;
		seen.add(file);
		for (const specifier of runtimeImports(file)) {
			if (specifier.startsWith("./") || specifier.startsWith("../")) {
				queue.push([resolveRelative(file, specifier, fileRules), fileRules]);
			} else if (!fileRules.packages(specifier)) {
				throw new Error(`${relative(REPOSITORY_ROOT, file)}: ${specifier} is not allowed`);
			} else if (specifier.startsWith("@sairn/hl-core/")) {
				queue.push([resolveHlCore(specifier), HL_CORE_RULES]);
			}
		}
	}
	return seen;
}

function entryPoint(): string {
	const manifest = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as {
		exports: Record<string, string>;
	};
	expect(Object.keys(manifest.exports)).toEqual(["./mcp"]);
	return realpathSync(join(PACKAGE_ROOT, manifest.exports["./mcp"] as string));
}

const RUNTIME_FILES = sourceFiles(join(PACKAGE_ROOT, "src/mcp"));
const LOCAL_SERVER = join(PACKAGE_ROOT, "src/dev/serve-local.ts");
const ALL_FILES = sourceFiles(join(PACKAGE_ROOT, "src"));

function stringPieces(path: string): string[] {
	const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
	const pieces: string[] = [];
	function visit(node: ts.Node) {
		const isModuleName =
			node.parent !== undefined && (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent));
		const isString =
			ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
		if (isString && !isModuleName) pieces.push(node.text);
		ts.forEachChild(node, visit);
	}
	visit(source);
	return pieces;
}

describe("the package boundary", () => {
	const scratch = mkdtempSync(join(tmpdir(), "sairn-agent-boundary-"));
	afterAll(() => rmSync(scratch, { recursive: true, force: true }));

	function sample(files: Record<string, string>): string {
		const root = mkdtempSync(join(scratch, "sample-"));
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(dirname(join(root, name)), { recursive: true });
			writeFileSync(join(root, name), text);
		}
		return root;
	}

	test("the checker finds what it must refuse", () => {
		const root = sample({
			"src/mcp/handler.ts": 'import "./ok.ts";\n',
			"src/mcp/ok.ts": "export const ok = 1;\n",
			"src/mcp/escape.ts": 'import "../../../outside.ts";\n',
			"outside.ts": "export const x = 1;\n",
			"src/mcp/test-import.ts": 'import "./tests/harness.ts";\n',
			"src/mcp/tests/harness.ts": "export const h = 1;\n",
			"src/mcp/missing.ts": 'import "./nope.ts";\n',
			"src/mcp/package.ts": 'import "viem";\n',
			"src/mcp/dynamic.mts": 'await import("node:" + "http");\n',
			"src/mcp/legacy.cjs": 'require("node:http");\n',
			"src/mcp/plain.js": 'export * from "./ok.ts";\n',
			"src/mcp/linked.ts": 'import "./escape-link.ts";\n',
			"src/mcp/through-directory.ts": 'import "./outside-directory/x.ts";\n',
			"elsewhere/x.ts": "export const x = 1;\n",
		});
		symlinkSync(join(root, "outside.ts"), join(root, "src/mcp/escape-link.ts"));
		symlinkSync(join(root, "elsewhere"), join(root, "src/mcp/outside-directory"));
		const rules: Rules = { ...AGENT_RULES, root: join(root, "src/mcp") };
		const real = realpathSync(root);
		const check = (name: string) => () => walk(realpathSync(join(root, "src/mcp", name)), rules);
		expect(check("handler.ts")()).toEqual(new Set([join(real, "src/mcp/handler.ts"), join(real, "src/mcp/ok.ts")]));
		expect(check("plain.js")()).toEqual(new Set([join(real, "src/mcp/plain.js"), join(real, "src/mcp/ok.ts")]));
		expect(check("linked.ts")).toThrow(/escape-link\.ts: outside/);
		expect(check("through-directory.ts")).toThrow(/outside-directory\/x\.ts: outside/);
		expect(
			symbolicLinks(join(root, "src"))
				.map((path) => relative(root, path))
				.sort(),
		).toEqual(["src/mcp/escape-link.ts", "src/mcp/outside-directory"]);
		expect(check("escape.ts")).toThrow(/outside/);
		expect(check("test-import.ts")).toThrow(/a test file/);
		expect(check("missing.ts")).toThrow(/no such file/);
		expect(check("package.ts")).toThrow(/viem is not allowed/);
		expect(check("dynamic.mts")).toThrow(/<computed> is not allowed/);
		expect(check("legacy.cjs")).toThrow(/<require> is not allowed/);
		expect(
			sourceFiles(join(root, "src"))
				.map((path) => relative(root, path))
				.sort(),
		).toEqual([
			"src/mcp/dynamic.mts",
			"src/mcp/escape-link.ts",
			"src/mcp/escape.ts",
			"src/mcp/handler.ts",
			"src/mcp/legacy.cjs",
			"src/mcp/linked.ts",
			"src/mcp/missing.ts",
			"src/mcp/ok.ts",
			"src/mcp/outside-directory/x.ts",
			"src/mcp/package.ts",
			"src/mcp/plain.js",
			"src/mcp/test-import.ts",
			"src/mcp/through-directory.ts",
		]);
	});

	test("the package's source holds no symbolic link", () => {
		expect(symbolicLinks(join(PACKAGE_ROOT, "src"))).toEqual([]);
	});

	test("every module reachable from the package entry is a non-test file of src/mcp or an hl-core module", () => {
		const reachable = walk(entryPoint());
		const own = [...reachable].filter((path) => isInside(PACKAGE_ROOT, path));
		const shared = [...reachable].filter((path) => isInside(HL_CORE_ROOT, path));
		expect(own.length + shared.length).toBe(reachable.size);
		expect(own.every((path) => isInside(join(PACKAGE_ROOT, "src/mcp"), path))).toBe(true);
		expect(shared.every((path) => isInside(join(HL_CORE_ROOT, "src"), path))).toBe(true);
		expect(own.sort()).toEqual([...RUNTIME_FILES].sort());
	});

	test("the local server only adds Node's HTTP server and argument parser", () => {
		expect(ALL_FILES.sort()).toEqual([...RUNTIME_FILES, LOCAL_SERVER].sort());
		expect(runtimeImports(LOCAL_SERVER)).toEqual(["node:http", "node:util", "../mcp/handler.ts"]);
		expect(readFileSync(LOCAL_SERVER, "utf8")).toContain('const LOOPBACK = "127.0.0.1";');
	});

	test("no code names the exchange endpoint, a signature or a key", () => {
		const forbidden = [
			/\/exchange\b/,
			/\bsign(?:Typed|Message|L1|UserSigned|Action|Transaction)\w*/i,
			/eth_sign|personal_sign|secp256k1|keccak|privateKeyToAccount|@noble\/curves/i,
			/private_?key|privKey|secret_?key|PRIVATE_KEY/i,
			/\bmnemonic\b|seed_?phrase/i,
			/@nktkas\/hyperliquid(?!\/)/,
			/\bethers\b|\bviem\b|\bwagmi\b/,
		];
		for (const path of ALL_FILES) {
			const text = readFileSync(path, "utf8");
			for (const pattern of forbidden) {
				expect({ file: relative(PACKAGE_ROOT, path), match: text.match(pattern)?.[0] ?? null }).toEqual({
					file: relative(PACKAGE_ROOT, path),
					match: null,
				});
			}
		}
	});

	function looksLikeAddressPiece(piece: string): boolean {
		if (/https?:\/\/|[a-z0-9-]+\.xyz\b|api\.hyperliquid/i.test(piece)) return true;
		return !/\s/.test(piece) && /https?:|hyperliquid|\.xyz|api\.|\/ex|xchange|\/info\b/i.test(piece);
	}

	test("the only addresses in runtime strings are the two fixed /info URLs, and no piece of one is built elsewhere", () => {
		const allowed = new Set(Object.values(INFO_URLS));
		const protocolNames = new Set(["https:", "http:"]);
		for (const path of RUNTIME_FILES) {
			const suspicious = stringPieces(path).filter(
				(piece) => looksLikeAddressPiece(piece) && !allowed.has(piece) && !protocolNames.has(piece),
			);
			expect({ file: relative(PACKAGE_ROOT, path), suspicious }).toEqual({
				file: relative(PACKAGE_ROOT, path),
				suspicious: [],
			});
		}
		const declaring = RUNTIME_FILES.filter((path) => stringPieces(path).some((piece) => allowed.has(piece)));
		expect(declaring.map((path) => relative(PACKAGE_ROOT, path))).toEqual(["src/mcp/info-client.ts"]);
	});

	test("the only runtime dependencies are the approved ones, at exact versions", () => {
		const manifest = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as {
			dependencies: Record<string, string>;
			private: boolean;
		};
		expect(manifest.private).toBe(true);
		expect(manifest.dependencies).toEqual({
			"@modelcontextprotocol/server": "2.5.0",
			"@sairn/hl-core": "workspace:*",
			"big.js": "7.0.1",
		});
	});

	test("the fee rates match the order form's", () => {
		const config = readFileSync(join(REPOSITORY_ROOT, "apps/terminal/src/config/trade.ts"), "utf8");
		const read = (name: string) => config.match(new RegExp(`export const ${name} = ([0-9.]+);`))?.[1];
		expect(FEE_RATES).toEqual({
			perp: { taker: read("ORDER_FEE_RATE_TAKER"), maker: read("ORDER_FEE_RATE_MAKER") },
			spot: { taker: read("ORDER_FEE_RATE_SPOT_TAKER"), maker: read("ORDER_FEE_RATE_SPOT_MAKER") },
		});
	});
});
