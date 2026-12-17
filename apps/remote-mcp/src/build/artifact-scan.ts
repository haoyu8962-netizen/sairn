import { builtinModules } from "node:module";
import ts from "typescript";
import { readZip, ZipFormatError } from "./zip.ts";

/**
 * Checks the remote function's package before it can be uploaded (plan §25.1 item 1). Two layers:
 *
 * - The bundle's module graph (esbuild's metafile): every bundled input must come from an allowed source, no package
 *   that can sign or talk to the exchange may be in it, and the only imports left outside the bundle are Node
 *   built-ins. This layer cannot be fooled by how a string is written.
 * - The packaged files themselves: only the expected file names, each once, valid UTF-8; every use of a Node
 *   built-in read from the bundle's syntax tree and checked member by member against `ALLOWED_BUILTIN_MEMBERS`; every
 *   use of a global that reaches run-time capabilities (`process`, the global object, `Function`, `eval`, `require`,
 *   `crypto`, `fetch`, ...) resolved with scope and checked against the forms and counts of `ALLOWED_GLOBAL_USES`;
 *   and no exchange write address, signing code, other way of reaching a built-in, environment file or source map in
 *   the text, after undoing the escapes and string splitting a bundler or an author could use to hide them.
 *
 * The scan guards against a dependency or a mistaken edit bringing signing capability into the function; it is not a
 * defence against a malicious author. Code built at run time (`Function` and `new Function`, which zod and the SDK's
 * schema validator use, or a function's `constructor`) and the global object a dependency keeps in a variable can
 * reach anything the global scope offers, and reading the bundle cannot follow them. The boundary that holds is the
 * deployment: the function's role holds no key, its environment holds no private key, and its only upstream is the
 * public `/info` endpoint.
 */

export interface ScanFinding {
	file: string;
	rule: string;
	detail: string;
}

export interface PackagedFile {
	name: string;
	bytes: Uint8Array;
}

export const PACKAGED_FILES: readonly string[] = ["index.mjs"];

interface TextRule {
	rule: string;
	pattern: RegExp;
}

/** Applied to the normalized, lower-cased text of every packaged file. */
export const TEXT_RULES: readonly TextRule[] = [
	{ rule: "exchange-endpoint", pattern: /\/exchange(?![a-z0-9_-])/ },
	{ rule: "exchange-endpoint", pattern: /hyperliquid(?:-testnet)?\.xyz(?!\/info(?![a-z0-9_/-]))/ },
	{ rule: "exchange-client", pattern: /exchangeclient/ },
	{ rule: "signing-code", pattern: /signtypeddata|eth_sign|personal_sign|signl1action|signuseraction|signmultisig/ },
	{ rule: "signing-code", pattern: /privatekeytoaccount|privatekey|private_key|secretkey|mnemonic|seedphrase/ },
	{ rule: "signing-code", pattern: /secp256k1|phantomagent|hyperliquidtransaction|eip712domain|keccak/ },
	{ rule: "environment-file", pattern: /dotenv|(^|["'`/\\\s=:,(])\.env(?![a-z0-9_])/ },
	{ rule: "source-map", pattern: /sourcemappingurl|sourcescontent/ },
	{
		rule: "computed-module-load",
		pattern: /(?<![\w$.])(?:require|import)\s*\(\s*(?!["'`)])[^)]*\)(?!\s*\{)/,
	},
	{ rule: "computed-module-load", pattern: /(?<![\w$.])(?:require|import)\s*\(\s*`[^`]*\$\{/ },
	{
		rule: "builtin-escape",
		pattern: /createrequire|getbuiltinmodule|_linkedbinding|dlopen|mainmodule|process\s*(?:\.|\[\s*["'`])\s*binding/,
	},
	{ rule: "web-crypto-signing", pattern: /(?<![a-z0-9_$])subtle(?![a-z0-9_$])/ },
	{
		rule: "local-path",
		pattern: /\/users\/|\/home\/|\/private\/(?:var|tmp)\/|[a-z]:\\\\|[a-z]:\/(?:users|windows)|file:\/\/\//,
	},
];

/** A bundled input outside these roots is refused; paths are relative to the repository, with `/`. */
export const ALLOWED_INPUT_ROOTS: readonly RegExp[] = [
	/^apps\/remote-mcp\/src\/(?!tests\/|build\/)[^/]+\.ts$/,
	/^packages\/sairn-agent\/src\/mcp\/(?!tests\/)/,
	/^packages\/hl-core\/src\/(?!tests\/)/,
	/^brand\/brand\.json$/,
	/^node_modules\/\.pnpm\/[^/]+\/node_modules\//,
];

/** Packages that sign, hold keys, reach the exchange or the wallet stack; none of them may be bundled. */
export const FORBIDDEN_PACKAGES: readonly RegExp[] = [
	/\/node_modules\/@nktkas\//,
	/\/node_modules\/viem\//,
	/\/node_modules\/ox\//,
	/\/node_modules\/abitype\//,
	/\/node_modules\/ethers\//,
	/\/node_modules\/@ethersproject\//,
	/\/node_modules\/@noble\/curves\//,
	/\/node_modules\/@noble\/secp256k1\//,
	/\/node_modules\/@scure\/bip(32|39)\//,
	/\/node_modules\/@privy-io\//,
	/\/node_modules\/@walletconnect\//,
	/\/node_modules\/@wagmi\//,
	/\/node_modules\/wagmi\//,
	/\/node_modules\/dotenv\//,
	/\/node_modules\/@aws-sdk\//,
	/^packages\/hl-react\//,
	/^apps\/terminal\//,
];

/**
 * The Node built-ins the bundle may import, and from each the only members it may name. Calibrated on 2026-12-17
 * against the bundle of this package with the real `@sairn/agent` (MCP server SDK, zod, big.js, @noble/hashes):
 *
 * - `node:crypto`: `createHash` and `timingSafeEqual`, for the edge secret's digest comparison (`entry.ts`). Nothing
 *   that signs, holds a key or reaches WebCrypto (`sign`, `createSign`, `createPrivateKey`, `webcrypto`, ...).
 * - `node:async_hooks`: `AsyncLocalStorage`, for the request scope (`request-scope.ts`).
 *
 * The SDK takes its random identifiers from the global `crypto.getRandomValues` / `crypto.randomUUID`, which need no
 * import. Any other built-in, a namespace or default import (which would expose every member), a re-export, a
 * side-effect import, a `require` call or a dynamic `import()` is a finding.
 */
export const ALLOWED_BUILTIN_MEMBERS: Readonly<Record<string, readonly string[]>> = {
	"node:async_hooks": ["AsyncLocalStorage"],
	"node:crypto": ["createHash", "timingSafeEqual"],
};

const BUILTIN_NAMES: ReadonlySet<string> = new Set(builtinModules.filter((name) => !name.startsWith("_")));

/** `crypto` and `node:crypto` name the same module; returns null for a specifier that is not a built-in. */
export function builtinModuleOf(specifier: string): string | null {
	const bare = specifier.startsWith("node:") ? specifier.slice(5) : specifier;
	if (specifier.startsWith("node:") || BUILTIN_NAMES.has(bare)) return `node:${bare}`;
	return null;
}

function finding(file: string, rule: string, detail: string): ScanFinding {
	return { file, rule, detail: detail.slice(0, 80) };
}

/** Reads every import, re-export, `require` call and dynamic `import()` of the bundle from its syntax tree. */
export function scanModuleUse(file: string, text: string): ScanFinding[] {
	const findings: ScanFinding[] = [];
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
	function checkImport(statement: ts.ImportDeclaration) {
		const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
		const module = builtinModuleOf(specifier);
		if (module === null) {
			findings.push(finding(file, "external-import", specifier));
			return;
		}
		const allowed = ALLOWED_BUILTIN_MEMBERS[module];
		if (allowed === undefined) {
			findings.push(finding(file, "builtin-module", module));
			return;
		}
		const clause = statement.importClause;
		if (clause === undefined || clause.name !== undefined || clause.namedBindings === undefined) {
			findings.push(finding(file, "builtin-import-form", `${module}: only named imports are allowed`));
			return;
		}
		if (ts.isNamespaceImport(clause.namedBindings)) {
			findings.push(finding(file, "builtin-import-form", `${module}: namespace import`));
			return;
		}
		for (const element of clause.namedBindings.elements) {
			const member = (element.propertyName ?? element.name).text;
			if (!allowed.includes(member)) findings.push(finding(file, "builtin-member", `${module}.${member}`));
		}
	}
	function visit(node: ts.Node) {
		if (ts.isImportDeclaration(node)) checkImport(node);
		else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
			findings.push(finding(file, "re-export", (node.moduleSpecifier as ts.StringLiteral).text));
		} else if (ts.isImportEqualsDeclaration(node)) {
			findings.push(finding(file, "require-call", node.name.text));
		} else if (ts.isCallExpression(node)) {
			if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
				findings.push(finding(file, "dynamic-import", node.getText(source)));
			} else if (ts.isIdentifier(node.expression) && /^_*require$/.test(node.expression.text)) {
				findings.push(finding(file, "require-call", node.getText(source)));
			}
		}
		ts.forEachChild(node, visit);
	}
	visit(source);
	return findings;
}

/**
 * Free names through which code can reach run-time capabilities without importing anything: the process object
 * (`process.binding`, `getBuiltinModule`, `dlopen`), the global object under each of its names, code generation, the
 * CommonJS loader, WebAssembly, the global WebCrypto object and the network (`fetch`, and the WebSocket API through
 * which Hyperliquid also accepts signed actions).
 */
export const CAPABILITY_GLOBALS: readonly string[] = [
	"process",
	"globalThis",
	"global",
	"self",
	"window",
	"Function",
	"eval",
	"require",
	"module",
	"exports",
	"WebAssembly",
	"crypto",
	"fetch",
	"WebSocket",
	"EventSource",
	"XMLHttpRequest",
];

interface AllowedGlobalUse {
	/** The use as `describeGlobalUse` writes it. */
	shape: string;
	/** How many times the bundle may contain it. */
	max: number;
	reason: string;
}

/**
 * The only forms in which a capability global may appear in the bundle, each with the most occurrences allowed;
 * `typeof name` is always allowed. Calibrated on 2026-12-17 against the bundle of this package with the real
 * `@sairn/agent` (MCP server SDK, zod, ajv, OpenTelemetry API, big.js, @noble/hashes). Any other use (an alias, a
 * destructuring, an argument, a computed member, a member not listed here, one occurrence too many) is a finding.
 */
export const ALLOWED_GLOBAL_USES: readonly AllowedGlobalUse[] = [
	{ shape: "process.env", max: 1, reason: "index.ts hands the environment to the adapter, which reads its settings" },
	{ shape: "process.stdout.write()", max: 1, reason: "log.ts writes the start and request lines" },
	{ shape: "fetch()", max: 2, reason: "the default upstream of entry.ts and of the agent's info client, both scoped" },
	{ shape: "crypto.randomUUID()", max: 1, reason: "the MCP server SDK's stream identifiers" },
	{ shape: "const = Function", max: 2, reason: "zod's code-generation probe and its compiled validators" },
	{ shape: "new Function()", max: 1, reason: "ajv's compiled JSON Schema validators in the MCP server SDK" },
	{
		shape: "Function.prototype[Symbol.hasInstance].call()",
		max: 1,
		reason: "the MCP SDK's brand-aware instanceof",
	},
	{
		shape: "globalThis.crypto",
		max: 1,
		reason: "the MCP SDK's elicitation identifiers (randomUUID / getRandomValues); `subtle` stays a text finding",
	},
	{ shape: "globalThis.crypto.getRandomValues()", max: 1, reason: "the MCP SDK's random request identifiers" },
	{ shape: "(_ = globalThis).__zod_globalRegistry", max: 1, reason: "zod's global schema registry, created once" },
	{ shape: "globalThis.__zod_globalRegistry", max: 1, reason: "zod's global schema registry, read once" },
	{ shape: 'typeof globalThis === "object" ? globalThis', max: 1, reason: "OpenTelemetry API's global registry" },
	{ shape: 'typeof self === "object" ? self', max: 1, reason: "OpenTelemetry API's global registry" },
	{ shape: 'typeof window === "object" ? window', max: 1, reason: "OpenTelemetry API's global registry" },
	{ shape: 'typeof global === "object" ? global', max: 1, reason: "OpenTelemetry API's global registry" },
];

function wellKnownSymbol(node: ts.Expression): string | null {
	if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "Symbol") {
		return `Symbol.${node.name.text}`;
	}
	return null;
}

/**
 * Writes one use of a capability global as a shape: the member chain read from it (`process.stdout.write`, element
 * access only with a well-known symbol), then how the chain is used (`()` for a call, `new …()`, an alias in a
 * `const`, the probe of a global object). Anything else is written with the syntax kind that holds it, which no
 * allowance names.
 */
export function describeGlobalUse(identifier: ts.Identifier): string {
	const name = identifier.text;
	const parent = identifier.parent;
	if (
		ts.isConditionalExpression(parent) &&
		parent.whenTrue === identifier &&
		ts.isBinaryExpression(parent.condition) &&
		parent.condition.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
		ts.isTypeOfExpression(parent.condition.left) &&
		ts.isIdentifier(parent.condition.left.expression) &&
		parent.condition.left.expression.text === name &&
		ts.isStringLiteral(parent.condition.right) &&
		parent.condition.right.text === "object"
	) {
		return `typeof ${name} === "object" ? ${name}`;
	}
	if (
		ts.isBinaryExpression(parent) &&
		parent.right === identifier &&
		parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
		ts.isIdentifier(parent.left) &&
		ts.isParenthesizedExpression(parent.parent) &&
		ts.isPropertyAccessExpression(parent.parent.parent) &&
		parent.parent.parent.expression === parent.parent
	) {
		return `(_ = ${name}).${parent.parent.parent.name.text}`;
	}
	if (
		ts.isVariableDeclaration(parent) &&
		parent.initializer === identifier &&
		ts.isIdentifier(parent.name) &&
		ts.isVariableDeclarationList(parent.parent) &&
		(parent.parent.flags & ts.NodeFlags.Const) !== 0
	) {
		return `const = ${name}`;
	}
	let chain: ts.Expression = identifier;
	let shape = name;
	for (;;) {
		const outer: ts.Node = chain.parent;
		if (ts.isPropertyAccessExpression(outer) && outer.expression === chain && ts.isIdentifier(outer.name)) {
			shape += `.${outer.name.text}`;
		} else if (ts.isElementAccessExpression(outer) && outer.expression === chain) {
			const member = wellKnownSymbol(outer.argumentExpression);
			shape += member === null ? "[computed]" : `[${member}]`;
		} else break;
		chain = outer as ts.Expression;
	}
	const user = chain.parent;
	if (ts.isCallExpression(user) && user.expression === chain) return `${shape}()`;
	if (ts.isNewExpression(user) && user.expression === chain) return `new ${shape}()`;
	const written =
		ts.isBinaryExpression(user) &&
		user.left === chain &&
		user.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
		user.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
	if (chain !== identifier && !written && !ts.isDeleteExpression(user)) return shape;
	return `${shape} (${ts.SyntaxKind[user.kind]})`;
}

function isNameOnly(identifier: ts.Identifier): boolean {
	const parent = identifier.parent;
	if (ts.isPropertyAccessExpression(parent)) return parent.name === identifier;
	if (
		ts.isPropertyAssignment(parent) ||
		ts.isMethodDeclaration(parent) ||
		ts.isPropertyDeclaration(parent) ||
		ts.isGetAccessorDeclaration(parent) ||
		ts.isSetAccessorDeclaration(parent)
	) {
		return parent.name === identifier;
	}
	if (ts.isBindingElement(parent)) return parent.propertyName === identifier;
	if (ts.isExportSpecifier(parent)) return parent.propertyName !== undefined && parent.name === identifier;
	if (ts.isImportSpecifier(parent)) return parent.propertyName === identifier;
	return (
		ts.isLabeledStatement(parent) ||
		ts.isBreakOrContinueStatement(parent) ||
		ts.isMetaProperty(parent) ||
		ts.isImportAttribute(parent)
	);
}

/**
 * A declaration that binds a name in a scope. The binder also records assignments such as `process.foo = 1` or
 * `exports.x = 1` as declarations of the object in JavaScript files; those do not make the name local.
 */
function isBindingDeclaration(declaration: ts.Declaration): boolean {
	return (
		ts.isVariableDeclaration(declaration) ||
		ts.isParameter(declaration) ||
		ts.isBindingElement(declaration) ||
		ts.isFunctionDeclaration(declaration) ||
		ts.isFunctionExpression(declaration) ||
		ts.isClassDeclaration(declaration) ||
		ts.isClassExpression(declaration) ||
		ts.isImportClause(declaration) ||
		ts.isImportSpecifier(declaration) ||
		ts.isNamespaceImport(declaration)
	);
}

/**
 * Whether the name stands in a parameter (a default value, a computed key) of a function whose body holds the
 * declaration. Parameters cannot see the body's `var`s and functions, but the binder keeps both in one table.
 */
function isBodyOfParameter(identifier: ts.Identifier, declaration: ts.Declaration): boolean {
	for (let node: ts.Node = identifier; node.parent; node = node.parent) {
		if (!ts.isParameter(node) || !ts.isFunctionLike(node.parent)) continue;
		const body = "body" in node.parent ? node.parent.body : undefined;
		if (body && declaration.pos >= body.pos && declaration.end <= body.end) return true;
	}
	return false;
}

/**
 * Lists every use of a capability global in the bundle as a shape, with the TypeScript binder deciding scope: a local
 * declaration of the same name (a parameter, a `var`, a catch binding, an import) is not the global, and a name that
 * resolves to nothing declared in the file is. `typeof name` is left out.
 */
export function collectGlobalUses(text: string): string[] {
	const path = "/index.mjs";
	const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
	const host: ts.CompilerHost = {
		getSourceFile: (name) => (name === path ? source : undefined),
		getDefaultLibFileName: () => "lib.d.ts",
		writeFile: () => undefined,
		getCurrentDirectory: () => "/",
		getCanonicalFileName: (name) => name,
		useCaseSensitiveFileNames: () => true,
		getNewLine: () => "\n",
		fileExists: (name) => name === path,
		readFile: () => undefined,
	};
	const program = ts.createProgram({
		rootNames: [path],
		options: { allowJs: true, noLib: true, noResolve: true, types: [], moduleDetection: ts.ModuleDetectionKind.Force },
		host,
	});
	const checker = program.getTypeChecker();
	const names = new Set(CAPABILITY_GLOBALS);
	function isGlobal(identifier: ts.Identifier): boolean {
		const parent = identifier.parent;
		let symbol: ts.Symbol | undefined;
		if (ts.isShorthandPropertyAssignment(parent) && parent.name === identifier) {
			symbol = checker.getShorthandAssignmentValueSymbol(parent);
		} else if (ts.isExportSpecifier(parent)) {
			symbol = checker.getExportSpecifierLocalTargetSymbol(parent);
		} else {
			symbol = checker.getSymbolAtLocation(identifier);
		}
		return !symbol?.declarations?.some(
			(declaration) =>
				declaration.getSourceFile() === source &&
				isBindingDeclaration(declaration) &&
				!isBodyOfParameter(identifier, declaration),
		);
	}
	const uses: string[] = [];
	function visit(node: ts.Node) {
		if (ts.isIdentifier(node) && names.has(node.text) && !isNameOnly(node) && isGlobal(node)) {
			if (!ts.isTypeOfExpression(node.parent)) uses.push(describeGlobalUse(node));
		}
		ts.forEachChild(node, visit);
	}
	visit(source);
	return uses;
}

/** Checks every use of a capability global against `ALLOWED_GLOBAL_USES`, by shape and by count. */
export function scanGlobalUse(file: string, text: string): ScanFinding[] {
	const counts = new Map<string, number>();
	const findings: ScanFinding[] = [];
	for (const shape of collectGlobalUses(text)) {
		if (ALLOWED_GLOBAL_USES.some((use) => use.shape === shape)) counts.set(shape, (counts.get(shape) ?? 0) + 1);
		else findings.push(finding(file, "global-use", shape));
	}
	for (const use of ALLOWED_GLOBAL_USES) {
		const count = counts.get(use.shape) ?? 0;
		if (count > use.max) findings.push(finding(file, "global-use-count", `${use.shape} ${count} > ${use.max}`));
	}
	return findings;
}

/** Undoes JavaScript and URL escapes, joins `"a" + "b"` splits and drops case, so a name cannot hide behind them. */
export function normalizeForScan(text: string): string {
	let value = text;
	for (let pass = 0; pass < 3; pass += 1) {
		const previous = value;
		value = value
			.replace(/\\u\{([0-9a-fA-F]{1,6})\}/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
			.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
			.replace(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
			.replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
			.replace(/\\\//g, "/")
			.replace(/(["'`])\s*\+\s*(["'`])/g, "")
			.replace(/\$\{\s*(["'`])([^"'`]*)\1\s*\}/g, "$2");
		if (value === previous) break;
	}
	return value.toLowerCase();
}

export function scanText(file: string, text: string): ScanFinding[] {
	const normalized = normalizeForScan(text);
	const findings: ScanFinding[] = [];
	for (const { rule, pattern } of TEXT_RULES) {
		const match = normalized.match(pattern);
		if (match) findings.push({ file, rule, detail: match[0].trim().slice(0, 80) });
	}
	return findings;
}

export function scanFiles(files: readonly PackagedFile[], expected: readonly string[] = PACKAGED_FILES): ScanFinding[] {
	const findings: ScanFinding[] = [];
	const names = files.map((file) => file.name);
	for (const name of expected) {
		if (!names.includes(name)) findings.push({ file: name, rule: "missing-file", detail: "expected in the package" });
	}
	for (const name of new Set(names)) {
		if (names.filter((other) => other === name).length > 1) {
			findings.push({ file: name, rule: "duplicate-file", detail: "packaged more than once" });
		}
	}
	for (const file of files) {
		if (/(^|\/)\.env/i.test(file.name)) findings.push({ file: file.name, rule: "environment-file", detail: file.name });
		if (/\.map$/i.test(file.name)) findings.push({ file: file.name, rule: "source-map", detail: file.name });
		if (!expected.includes(file.name)) {
			findings.push({ file: file.name, rule: "unexpected-file", detail: "only the bundle may be packaged" });
			continue;
		}
		let text: string;
		try {
			text = new TextDecoder("utf-8", { fatal: true }).decode(file.bytes);
		} catch {
			findings.push({ file: file.name, rule: "not-utf8", detail: "the bundle must be UTF-8 text" });
			continue;
		}
		findings.push(...scanText(file.name, text));
		findings.push(...scanModuleUse(file.name, text));
		findings.push(...scanGlobalUse(file.name, text));
	}
	return findings;
}

export function scanZip(archive: Uint8Array, expected: readonly string[] = PACKAGED_FILES): ScanFinding[] {
	try {
		return scanFiles(readZip(archive), expected);
	} catch (error) {
		const detail = error instanceof ZipFormatError ? error.message : "unreadable archive";
		return [{ file: "(archive)", rule: "archive-format", detail }];
	}
}

/** The parts of esbuild's metafile the scan reads. */
export interface BundleMetafile {
	inputs: Record<string, unknown>;
	outputs: Record<string, { imports?: { path: string; kind: string; external?: boolean }[] }>;
}

/**
 * `toRepositoryPath` turns an input path as esbuild reports it into a path relative to the repository root with `/`
 * separators, or returns null when the file lies outside the repository.
 */
export function scanMetafile(
	metafile: BundleMetafile,
	toRepositoryPath: (input: string) => string | null,
): ScanFinding[] {
	const findings: ScanFinding[] = [];
	for (const input of Object.keys(metafile.inputs)) {
		const path = toRepositoryPath(input);
		if (path === null) {
			findings.push({ file: input, rule: "input-outside-repository", detail: "bundled from outside the repository" });
			continue;
		}
		const forbidden = FORBIDDEN_PACKAGES.find((pattern) => pattern.test(path) || pattern.test(`/${path}`));
		if (forbidden) {
			findings.push({ file: path, rule: "forbidden-package", detail: forbidden.source });
			continue;
		}
		if (!ALLOWED_INPUT_ROOTS.some((pattern) => pattern.test(path))) {
			findings.push({ file: path, rule: "unexpected-input", detail: "not under an allowed source root" });
		}
	}
	for (const [output, info] of Object.entries(metafile.outputs)) {
		for (const entry of info.imports ?? []) {
			if (!entry.external) continue;
			const module = builtinModuleOf(entry.path);
			if (module === null) {
				findings.push({ file: output, rule: "external-import", detail: entry.path });
			} else if (ALLOWED_BUILTIN_MEMBERS[module] === undefined) {
				findings.push({ file: output, rule: "builtin-module", detail: module });
			} else if (entry.kind !== "import-statement") {
				findings.push({ file: output, rule: "builtin-load", detail: `${entry.kind} of ${module}` });
			}
		}
	}
	return findings;
}

export function formatFindings(findings: readonly ScanFinding[]): string {
	return findings.map((finding) => `${finding.file}: ${finding.rule} (${finding.detail})`).join("\n");
}
