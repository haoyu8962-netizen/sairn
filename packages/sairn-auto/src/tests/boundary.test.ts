import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { NETWORK_GATES } from "../network-gate.ts";

const SOURCE = join(import.meta.dirname, "..");
const REPOSITORY = join(SOURCE, "../../..");

/** Every outside name the package may use, module by module. A new one is a decision, not a detail. */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
	"node:child_process": ["execFile"],
	"node:crypto": ["createHash", "randomUUID"],
	"node:fs": [
		"chmodSync",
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
		"readdirSync",
		"readFileSync",
		"realpathSync",
		"rmSync",
		"Stats",
		"statSync",
		"unlinkSync",
		"writeFileSync",
		"writeSync",
	],
	"node:net": ["connect", "createServer", "Socket"],
	"node:os": ["homedir", "tmpdir", "userInfo", "platform"],
	"node:path": ["dirname", "isAbsolute", "join", "resolve"],
	"node:readline": ["createInterface"],
	"node:sqlite": ["DatabaseSync"],
	"node:util": ["parseArgs"],
	"@modelcontextprotocol/server": ["fromJsonSchema", "McpServer"],
	"@modelcontextprotocol/server/stdio": ["serveStdio"],
	"@nktkas/hyperliquid/signing": ["AbstractWallet", "signL1Action"],
	"big.js": ["default", "RoundingMode"],
	"viem/accounts": ["generatePrivateKey", "PrivateKeyAccount", "privateKeyToAccount"],
	"@sairn/hl-core/auto-order-id": ["createAutoOrderId", "isAutoOrderId"],
	"@sairn/hl-core/decimal": ["readBoundedDecimal"],
	"@sairn/hl-core/executor-pairing": [
		"createExecutorPairing",
		"readExecutorAccountCode",
		"EXECUTOR_AGENT_NAME",
		"EXECUTOR_APPROVAL_DAYS",
	],
	"@sairn/hl-core/market-ids": [
		"buildMarketDirectory",
		"DraftNetwork",
		"SpotMetaInput",
		"MarketEntry",
		"PerpMetaInput",
		"USDC_TOKEN_INDEX",
	],
	"@sairn/hl-core/order-link": ["DRAFT_SPOT_PAIRS", "isDraftMarket"],
	"@sairn/hl-core/order-status": ["isUnknownOrderResponse", "orderStatusGroup"],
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

/** The modules that reach outside or hold a secret, and the only places that may use them. */
const PLACES: Readonly<Record<string, string>> = {
	"node:child_process": "cli/personal-confirm.ts",
	"node:net": "socket/",
	"node:readline": "cli/prompt.ts",
	"@modelcontextprotocol/server": "mcp/",
	"@modelcontextprotocol/server/stdio": "mcp/",
	"@nktkas/hyperliquid/signing": "hyperliquid/",
	"viem/accounts": "keys/agent-key.ts",
};

/** The only parts of `process` that are used, each written out as `process.<name>`. */
const PROCESS_PARTS = new Set(["argv", "execPath", "exit", "exitCode", "getuid", "on", "stdin", "stdout"]);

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

/** The files that are loaded with one, itself included, and the outside modules among them. What is not loaded is only an
 * `import type`: with `import { type X }`, Node still loads the module. */
function loadedWith(entry: string): { files: Set<string>; modules: Set<string> } {
	const files = new Set<string>();
	const modules = new Set<string>();
	const load = (path: string) => {
		if (files.has(path)) return;
		files.add(path);
		walk(parse(path), (node) => {
			if (!ts.isImportDeclaration(node) || node.importClause?.isTypeOnly) return;
			const module = (node.moduleSpecifier as ts.StringLiteral).text;
			if (module.startsWith(".")) load(join(path, "..", module));
			else modules.add(module);
		});
	};
	load(join(SOURCE, entry));
	return { files: new Set([...files].map((path) => relative(SOURCE, path))), modules };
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
					if (!relative(SOURCE, path).startsWith(PLACES[module] ?? "")) problems.push(`${path}: ${module} here`);
					used.set(module, (used.get(module) ?? new Set()).add(name));
				}
			});
		}
		expect(problems).toEqual([]);
		const listed = Object.entries(ALLOWED).flatMap(([module, names]) => names.map((name) => `${module} ${name}`));
		expect(listed.filter((entry) => !used.get(entry.split(" ")[0])?.has(entry.split(" ")[1]))).toEqual([]);
	});

	it("asks the network in one place, and uses no environment and nothing that could reach either", () => {
		const problems: string[] = [];
		for (const path of FILES) {
			walk(parse(path), (node) => {
				if (ts.isIdentifier(node) && FORBIDDEN_NAMES.has(node.text)) {
					if (`${relative(SOURCE, path)} ${node.text}` !== "hyperliquid/http.ts fetch")
						problems.push(`${path}: ${node.text}`);
				}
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

	it("keeps the original graph testnet-only and pins production endpoints to the personal venue", () => {
		const legacy = loadedWith("cli/main.ts").files;
		const original = FILES.filter((path) => legacy.has(relative(SOURCE, path)));
		const addresses = original.flatMap(
			(path) => readFileSync(path, "utf8").match(/\b(?:https?|wss?):\/\/[^\s"'`)]+/g) ?? [],
		);
		expect([...new Set(addresses)].sort()).toEqual([
			"https://api.hyperliquid-testnet.xyz",
			"https://app.sairn.ai/api-wallet",
			"https://testnet.sairn.ai",
		]);
		const extra = FILES.filter((path) => !original.includes(path)).flatMap((path) =>
			(readFileSync(path, "utf8").match(/\b(?:https?|wss?):\/\/[^\s"'`)]+/g) ?? []).map(
				(url) => `${relative(SOURCE, path)} ${url}`,
			),
		);
		expect(extra.sort()).toEqual([
			"cli/personal-operator.ts https://app.sairn.ai/api-wallet",
			"cli/personal-operator.ts https://testnet.sairn.ai/api-wallet",
			"hyperliquid/personal-venue.ts https://api.hyperliquid.xyz",
			"hyperliquid/personal-venue.ts https://app.sairn.ai/api/geo",
			"hyperliquid/personal-venue.ts https://testnet.sairn.ai/api/geo",
		]);
		expect([...legacy].filter((name) => name.includes("personal"))).toEqual([]);
		expect(loadedWith("cli/personal.ts").files).toContain("hyperliquid/personal-venue.ts");
	});

	it("confines the personal MCP to its socket and the local dialog to a constant command", () => {
		const { files, modules } = loadedWith("mcp/personal-main.ts");
		expect(
			[...files].filter((path) => /^(cli|journal|keys|testing|hyperliquid)\/|^personal\/(?!contract|paths)/.test(path)),
		).toEqual(["journal/directory.ts"]);
		expect([...modules].filter((m) => /viem|nktkas|readline|child_process|sqlite/.test(m))).toEqual([]);
		const dialog = parse(join(SOURCE, "cli/personal-confirm.ts"));
		const called: string[] = [];
		walk(dialog, (node) => {
			if (ts.isCallExpression(node) && node.expression.getText() === "execFile")
				called.push(
					node.arguments
						.slice(0, 2)
						.map((x) => x.getText().replace(/\s+/g, ""))
						.join(" "),
				);
		});
		expect(called).toEqual(['"/usr/bin/osascript" ["-l","JavaScript","-e",DIALOG]']);
		expect(
			FILES.filter((path) => readFileSync(path, "utf8").includes("@modelcontextprotocol/server/stdio"))
				.map((path) => relative(SOURCE, path))
				.sort(),
		).toEqual(["mcp/main.ts", "mcp/personal-main.ts"]);
	});

	it("connects to nothing but a path on this machine", () => {
		const calls: string[] = [];
		for (const path of FILES) {
			walk(parse(path), (node) => {
				if (ts.isIdentifier(node) && node.text === "connect" && !ts.isImportSpecifier(node.parent)) {
					calls.push(`${relative(SOURCE, path)}: ${node.parent.getText()}`);
				}
			});
		}
		expect(calls).toEqual(["socket/client.ts: connect(path)"]);
	});

	it("gives the AI's process neither a key nor a way to the exchange", () => {
		const { files, modules } = loadedWith("mcp/main.ts");
		expect(files.size).toBeGreaterThan(10);
		const forbidden = /^(keys|hyperliquid|testing)\/|^(executor|service|account-view)\.ts$|^socket\/server\.ts$/;
		expect([...files].filter((path) => forbidden.test(path))).toEqual([]);
		expect([...modules].filter((module) => /viem|nktkas|readline/.test(module))).toEqual([]);
		expect(loadedWith("cli/main.ts").files).toContain("keys/agent-key.ts");
	});

	it("keeps mainnet switched off in the original executor, as an immutable literal", () => {
		expect(NETWORK_GATES).toEqual({ mainnet: false, testnet: true });
		const [gate] = FILES.filter((path) => path.endsWith("network-gate.ts"));
		expect(Object.isFrozen(NETWORK_GATES)).toBe(true);
		expect(readFileSync(gate, "utf8")).toContain("{ mainnet: false, testnet: true }");
		const writers = FILES.filter((path) => /NETWORK_GATES(\[[^\]]*\]|\.\w+)?\s*=[^=]/.test(readFileSync(path, "utf8")));
		expect(writers).toEqual([]);
	});

	it("names no dependency beyond these", () => {
		const { dependencies } = JSON.parse(readFileSync(join(SOURCE, "../package.json"), "utf8")) as {
			dependencies: Record<string, string>;
		};
		expect(Object.keys(dependencies)).toEqual([
			"@modelcontextprotocol/server",
			"@nktkas/hyperliquid",
			"@sairn/hl-core",
			"big.js",
			"viem",
		]);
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
