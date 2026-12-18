import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { afterEach, describe, expect, test } from "vitest";
import {
	ALLOWED_GLOBAL_USES,
	collectGlobalUses,
	normalizeForScan,
	scanFiles,
	scanGlobalUse,
	scanMetafile,
	scanModuleUse,
	scanText,
	scanZip,
} from "../build/artifact-scan.ts";
import { bundleRemoteMcp, repositoryPathOf } from "../build/bundle.ts";
import { readZip, writeZip } from "../build/zip.ts";

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const AGENT_DIR = process.env.REMOTE_MCP_AGENT_PACKAGE_DIR ?? join(REPOSITORY_ROOT, "packages/sairn-agent");
const AGENT_AVAILABLE = existsSync(join(AGENT_DIR, "package.json"));
const encode = (text: string) => new TextEncoder().encode(text);

function rulesOf(text: string) {
	return scanText("index.mjs", text).map((finding) => finding.rule);
}

describe("text rules", () => {
	test("a clean read-only bundle passes", () => {
		expect(
			rulesOf(
				'const m = require("node:fs"); const n = await import("./chunk.mjs"); const o = { require(id) { return id; } }; const INFO = "https://api.hyperliquid.xyz/info"; const T = "https://api.hyperliquid-testnet.xyz/info"; process.env.X; globalThis.process?.env; fetch(INFO, { method: "POST" });',
			),
		).toEqual([]);
	});

	test.each([
		['"https://api.hyperliquid.xyz/exchange"', "exchange-endpoint"],
		['"https://proxy.example/exchange"', "exchange-endpoint"],
		['"https://proxy.example/v1/exchange?x=1"', "exchange-endpoint"],
		['"https://api.hyperliquid-testnet.xyz/exchange"', "exchange-endpoint"],
		['const BASE = "https://api.hyperliquid.xyz"; fetch(BASE + path)', "exchange-endpoint"],
		['"https://api.hyperliquid.xyz/info/../exchange"', "exchange-endpoint"],
		['"https://api.hyperliquid.xyz/ws"', "exchange-endpoint"],
		['"https://API.HYPERLIQUID.XYZ/EXCHANGE"', "exchange-endpoint"],
		['"/exch" + "ange"', "exchange-endpoint"],
		["'/exch' +\n  'ange'", "exchange-endpoint"],
		["`/exch$" + "{'ange'}`", "exchange-endpoint"],
		['"\\u002fexchange"', "exchange-endpoint"],
		['"\\u{2f}exchange"', "exchange-endpoint"],
		['"\\x2fexchange"', "exchange-endpoint"],
		['"%2Fexchange"', "exchange-endpoint"],
		['"https:\\/\\/api.hyperliquid.xyz\\/exchange"', "exchange-endpoint"],
		["new ExchangeClient({ transport })", "exchange-client"],
		["wallet.signTypedData(domain, types, action)", "signing-code"],
		["signL1Action({ wallet, action, nonce })", "signing-code"],
		["privateKeyToAccount(key)", "signing-code"],
		['readFileSync("private_key.pem")', "signing-code"],
		["import { secp256k1 } from 'x'", "signing-code"],
		['const source = "phantomAgent"', "signing-code"],
		['"HyperliquidTransaction:Withdraw"', "signing-code"],
		["keccak_256(bytes)", "signing-code"],
		['"si" + "gnTypedData"', "signing-code"],
		['readFileSync(".env")', "environment-file"],
		['readFileSync("/var/task/.env.production")', "environment-file"],
		['require("dotenv").config()', "environment-file"],
		["//# sourceMappingURL=index.mjs.map", "source-map"],
		['{"sourcesContent":["x"]}', "source-map"],
		['// "/Users/someone/project/src/index.ts"', "local-path"],
		['"/home/runner/work/sairn/src/x.ts"', "local-path"],
		['"/private/var/folders/x"', "local-path"],
		['"C:\\\\Users\\\\someone"', "local-path"],
		['"file:///opt/build/x.ts"', "local-path"],
		["const m = require(name);", "computed-module-load"],
		["await import(`@aws-sdk/$" + "{service}`)", "computed-module-load"],
		["await import(specifier)", "computed-module-load"],
		['import { createRequire } from "node:module"; createRequire(import.meta.url)("crypto")', "builtin-escape"],
		['process.getBuiltinModule("node:crypto").sign(null, data, key)', "builtin-escape"],
		['globalThis.process["getBuilt" + "inModule"]("crypto")', "builtin-escape"],
		['process.binding("crypto")', "builtin-escape"],
		['process["binding"]("crypto")', "builtin-escape"],
		["process._linkedBinding('x')", "builtin-escape"],
		["process.dlopen(module, path)", "builtin-escape"],
		["process.mainModule.require('crypto')", "builtin-escape"],
		["await globalThis.crypto.subtle.sign(algorithm, key, data)", "web-crypto-signing"],
		["crypto['sub' + 'tle'].importKey('raw', k)", "web-crypto-signing"],
	])("finds %s", (text, rule) => {
		expect(rulesOf(text)).toContain(rule);
	});

	test("normalizes escapes in several passes", () => {
		expect(normalizeForScan('"\\u0025\\u0032\\u0046exchange"')).toContain("/exchange");
	});

	test.each(["token-exchange", "exchangeRate", "the exchange answered", "/exchanges/list"])(
		"does not report %s as the exchange endpoint",
		(text) => {
			expect(rulesOf(`"${text}"`)).not.toContain("exchange-endpoint");
		},
	);
});

describe("Node built-ins, read from the syntax tree", () => {
	function rules(text: string) {
		return scanModuleUse("index.mjs", text).map((finding) => [finding.rule, finding.detail]);
	}

	test("the calibrated imports pass, and so do require and import inside strings and a method named require", () => {
		expect(
			rules(
				'import { createHash, timingSafeEqual } from "node:crypto";\nimport { AsyncLocalStorage as Storage } from "node:async_hooks";\nconst code = `require("ajv/dist/runtime/equal").default`;\nconst s = \'import("x")\';\nconst o = { require(id) { return id; } };\nglobalThis.crypto.getRandomValues(new Uint8Array(4));',
			),
		).toEqual([]);
	});

	test.each([
		['import { sign } from "node:crypto";', ["builtin-member", "node:crypto.sign"]],
		['import { createSign } from "crypto";', ["builtin-member", "node:crypto.createSign"]],
		['import { createHash, createPrivateKey } from "node:crypto";', ["builtin-member", "node:crypto.createPrivateKey"]],
		['import { webcrypto as w } from "node:crypto";', ["builtin-member", "node:crypto.webcrypto"]],
		['import { sign as createHash } from "node:crypto";', ["builtin-member", "node:crypto.sign"]],
		['import * as c from "node:crypto";', ["builtin-import-form", "node:crypto: namespace import"]],
		['import c from "node:crypto";', ["builtin-import-form", "node:crypto: only named imports are allowed"]],
		[
			'import c, { createHash } from "node:crypto";',
			["builtin-import-form", "node:crypto: only named imports are allowed"],
		],
		['import "node:crypto";', ["builtin-import-form", "node:crypto: only named imports are allowed"]],
		['import { readFileSync } from "node:fs";', ["builtin-module", "node:fs"]],
		['import { spawn } from "child_process";', ["builtin-module", "node:child_process"]],
		['import { createRequire } from "node:module";', ["builtin-module", "node:module"]],
		['import { x } from "some-package";', ["external-import", "some-package"]],
		['export { sign } from "node:crypto";', ["re-export", "node:crypto"]],
		['export * from "node:crypto";', ["re-export", "node:crypto"]],
		['const c = require("crypto");', ["require-call", 'require("crypto")']],
		['const c = __require("node:crypto");', ["require-call", '__require("node:crypto")']],
		['const c = await import("node:crypto");', ["dynamic-import", 'import("node:crypto")']],
	])("finds %s", (text, expected) => {
		expect(rules(text)).toContainEqual(expected);
	});
});

describe("capability globals, read from the syntax tree with scope", () => {
	function rules(text: string) {
		return scanGlobalUse("index.mjs", text).map((finding) => [finding.rule, finding.detail]);
	}

	test("the calibrated forms pass, and so do typeof, property names and local bindings of the same names", () => {
		expect(
			rules(
				[
					"export const handler = () => fetch(new URL(String(Object.keys(process.env)), 'http://127.0.0.1'));",
					"process.stdout.write('line');",
					"const id = crypto.randomUUID();",
					"const F = Function;",
					"if (typeof process !== 'undefined' && typeof eval === 'function' && typeof WebAssembly === 'object') {}",
					"var _global = typeof globalThis === 'object' ? globalThis : typeof self === 'object' ? self : typeof window === 'object' ? window : typeof global === 'object' ? global : {};",
					"const o = { process: 1, crypto() {}, get eval() { return 1; } }; o.process; o.require; o.Function;",
					"const { process: renamed } = o;",
					"function local(process, require) { return process.binding('crypto') + require('x'); }",
					"function hoisted() { const r = crypto.subtle; var crypto = { subtle: 1 }; return r; }",
					"function later(process, p = process) { var process; return p.binding('crypto'); }",
					"function outer() { var process = {}; return (p = process) => { var other; return p; }; }",
					"try {} catch (globalThis) { globalThis.process.binding('crypto'); }",
					"{ let module = { exports: 1 }; module.exports; }",
					"class WebAssembly {} new WebAssembly();",
					"process: for (;;) break process;",
				].join("\n"),
			),
		).toEqual([]);
	});

	test.each([
		["const p = process; export const handler = () => new (p.binding('crypto').Sign)();", "const = process"],
		["let p; p = process; p.binding('crypto');", "process (BinaryExpression)"],
		["const { binding } = process; binding('crypto');", "process (VariableDeclaration)"],
		["const { env, ...rest } = process; rest.binding('crypto');", "process (VariableDeclaration)"],
		["process['binding']('crypto');", "process[computed]()"],
		["process['bind' + 'ing']('crypto');", "process[computed]()"],
		["const b = process.binding; b('crypto');", "process.binding"],
		["process.binding('crypto');", "process.binding()"],
		["process.getBuiltinModule('crypto');", "process.getBuiltinModule()"],
		["process.env = {};", "process.env (BinaryExpression)"],
		["delete process.env;", "process.env (DeleteExpression)"],
		["(process).binding('crypto');", "process (ParenthesizedExpression)"],
		["(0, process.binding)('crypto');", "process.binding"],
		["Reflect.get(process, 'binding')('crypto');", "process (CallExpression)"],
		["Reflect.apply(Function, null, ['return 1']);", "Function (CallExpression)"],
		["globalThis.process.binding('crypto');", "globalThis.process.binding()"],
		["globalThis['process'].binding('crypto');", "globalThis[computed].binding()"],
		["const g = globalThis; g.process;", "const = globalThis"],
		["const { process: q } = globalThis; q.binding('crypto');", "globalThis (VariableDeclaration)"],
		["self.process.binding('crypto');", "self.process.binding()"],
		["global.process;", "global.process"],
		["var g = typeof global !== 'object' ? {} : global;", "global (ConditionalExpression)"],
		["eval('process');", "eval()"],
		["(0, eval)('process');", "eval (BinaryExpression)"],
		["Function('return process')();", "Function()"],
		["let F = Function; new F('');", "Function (VariableDeclaration)"],
		["function f(p = process) { var process; return p.binding('crypto'); }", "process (Parameter)"],
		["const f = (p = () => process) => { var process; return p().binding('crypto'); };", "process (ArrowFunction)"],
		["class A { m({ a = globalThis } = {}) { function globalThis() {} return a; } }", "globalThis (BindingElement)"],
		["const fns = [Function];", "Function (ArrayLiteralExpression)"],
		["require('node:crypto');", "require()"],
		["module.require('node:crypto');", "module.require()"],
		["exports.x = 1;", "exports.x (BinaryExpression)"],
		["WebAssembly.instantiate(new Uint8Array());", "WebAssembly.instantiate()"],
		["crypto.subtle.sign('HMAC', null, null);", "crypto.subtle.sign()"],
		["const c = crypto; c.subtle;", "const = crypto"],
		["globalThis.crypto.subtle.sign('HMAC', null, null);", "globalThis.crypto.subtle.sign()"],
		["const f = fetch; f('https://example.invalid');", "const = fetch"],
		["new WebSocket('wss://example.invalid/ws');", "new WebSocket()"],
		["new EventSource('https://example.invalid');", "new EventSource()"],
		["const o = { process }; o.process.binding('crypto');", "process (ShorthandPropertyAssignment)"],
		["({ process } = {});", "process (ShorthandPropertyAssignment)"],
		["function f(x = process) { return x.binding('crypto'); }", "process (Parameter)"],
		["function f() { return process.binding('crypto'); var unrelated; }", "process.binding()"],
		["process.foo = 1; process.binding('crypto');", "process.binding()"],
		["globalThis.foo = 1; globalThis.process.binding('crypto');", "globalThis.process.binding()"],
		["/** @typedef {object} process */\nprocess.binding('crypto');", "process.binding()"],
	])("finds %s", (text, shape) => {
		expect(rules(text)).toContainEqual(["global-use", shape]);
	});

	test("an allowed form used more often than calibrated is a finding", () => {
		expect(rules("new Function('a');\nnew Function('b');")).toEqual([["global-use-count", "new Function() 2 > 1"]]);
		expect(rules("const F = Function; const G = Function; const H = Function;")).toEqual([
			["global-use-count", "const = Function 3 > 2"],
		]);
	});

	test("every allowance names a shape the describer can produce and a reason", () => {
		for (const use of ALLOWED_GLOBAL_USES) {
			expect(use.reason.length).toBeGreaterThan(10);
			expect(use.max).toBeGreaterThan(0);
		}
		expect(new Set(ALLOWED_GLOBAL_USES.map((use) => use.shape)).size).toBe(ALLOWED_GLOBAL_USES.length);
		expect(collectGlobalUses("(_a = globalThis).__zod_globalRegistry ?? 0; globalThis.__zod_globalRegistry;")).toEqual([
			"(_ = globalThis).__zod_globalRegistry",
			"globalThis.__zod_globalRegistry",
		]);
	});
});

describe("packaged files", () => {
	test("only index.mjs may be packaged, as UTF-8", () => {
		const findings = scanFiles([
			{ name: "index.mjs", bytes: encode("export const handler = 1;") },
			{ name: "index.mjs.map", bytes: encode("{}") },
			{ name: ".env", bytes: encode("") },
			{ name: "config/.env.local", bytes: encode("") },
			{ name: "extra.js", bytes: encode("") },
		]);
		expect(findings.map((finding) => [finding.file, finding.rule])).toEqual([
			["index.mjs.map", "source-map"],
			["index.mjs.map", "unexpected-file"],
			[".env", "environment-file"],
			[".env", "unexpected-file"],
			["config/.env.local", "environment-file"],
			["config/.env.local", "unexpected-file"],
			["extra.js", "unexpected-file"],
		]);
	});

	test("a bundle packaged twice is reported", () => {
		const bundle = { name: "index.mjs", bytes: encode("export const handler = 1;") };
		expect(scanFiles([bundle, bundle]).map((finding) => finding.rule)).toEqual(["duplicate-file"]);
	});

	test("a missing bundle and a bundle that is not UTF-8 are reported", () => {
		expect(scanFiles([]).map((finding) => finding.rule)).toEqual(["missing-file"]);
		expect(scanFiles([{ name: "index.mjs", bytes: new Uint8Array([0xff, 0xfe, 0x2f]) }]).map((f) => f.rule)).toEqual([
			"not-utf8",
		]);
	});
});

describe("archive", () => {
	const clean = [{ name: "index.mjs", bytes: encode("export const handler = async () => ({});\n") }];

	test("round-trips and is deterministic", () => {
		const archive = writeZip(clean);
		expect(writeZip(clean)).toEqual(archive);
		expect(readZip(archive)).toEqual(clean);
		expect(scanZip(archive)).toEqual([]);
	});

	test("a forbidden file or text inside the archive is found", () => {
		expect(scanZip(writeZip([...clean, { name: ".env", bytes: encode("") }])).map((f) => f.rule)).toContain(
			"environment-file",
		);
		expect(
			scanZip(writeZip([{ name: "index.mjs", bytes: encode('fetch("https://api.hyperliquid.xyz/exchange")') }])).map(
				(f) => f.rule,
			),
		).toContain("exchange-endpoint");
	});

	test("data hidden outside the listed entries, trailing data, a comment or a damaged entry fail", () => {
		const archive = writeZip(clean);
		const withTrailing = new Uint8Array([...archive, 0x00]);
		const withComment = new Uint8Array([...archive.slice(0, -2), 0x01, 0x00, 0x41]);
		const hidden = writeZip([...clean, { name: ".env", bytes: encode("SECRET=1") }]);
		const view = Buffer.from(hidden);
		const end = view.byteLength - 22;
		const firstCentralSize = 46 + "index.mjs".length;
		const centralOffset = view.readUInt32LE(end + 16);
		const unlisted = Buffer.concat([view.subarray(0, centralOffset + firstCentralSize), view.subarray(end)]);
		unlisted.writeUInt16LE(1, unlisted.byteLength - 22 + 8);
		unlisted.writeUInt16LE(1, unlisted.byteLength - 22 + 10);
		unlisted.writeUInt32LE(firstCentralSize, unlisted.byteLength - 22 + 12);
		const damaged = Buffer.from(archive);
		damaged[40] = (damaged[40] ?? 0) ^ 0xff;
		for (const bad of [withTrailing, withComment, unlisted, damaged, new Uint8Array(10)]) {
			expect(scanZip(bad).map((finding) => finding.rule)).toEqual(["archive-format"]);
		}
	});

	test.each([
		["the local checksum", 14, 0x01],
		["the local flags", 6, 0x02],
		["the local version needed", 4, 0x01],
		["the local time", 10, 0x01],
		["the local date", 12, 0x01],
	])("an archive whose %s disagrees with the central directory fails", (_label, offset, mask) => {
		const damaged = Buffer.from(writeZip(clean));
		damaged[offset] = (damaged[offset] ?? 0) ^ mask;
		expect(() => readZip(damaged)).toThrow(/disagree/);
		expect(scanZip(damaged).map((finding) => finding.rule)).toEqual(["archive-format"]);
	});

	test("an archive with unsupported flags in both headers fails", () => {
		const archive = Buffer.from(writeZip(clean));
		const central = archive.readUInt32LE(archive.byteLength - 22 + 16);
		archive.writeUInt16LE(0x0800 | 0x0002, 6);
		archive.writeUInt16LE(0x0800 | 0x0002, central + 8);
		expect(() => readZip(archive)).toThrow(/unsupported flags/);
	});

	test("an archive that lists index.mjs twice fails", () => {
		const twice = writeZip([...clean, ...clean]);
		expect(() => readZip(twice)).toThrow(/more than once/);
		expect(scanZip(twice).map((finding) => finding.rule)).toEqual(["archive-format"]);
	});
});

describe("module graph", () => {
	const toPath = repositoryPathOf("/repo");

	test("allowed roots pass and forbidden packages, tests and outside files fail", () => {
		const findings = scanMetafile(
			{
				inputs: {
					"apps/remote-mcp/src/entry.ts": {},
					"packages/sairn-agent/src/mcp/handler.ts": {},
					"packages/hl-core/src/order-link.ts": {},
					"brand/brand.json": {},
					"node_modules/.pnpm/zod@4.3.4/node_modules/zod/index.js": {},
					"node_modules/.pnpm/viem@2.42.1/node_modules/viem/index.js": {},
					"node_modules/.pnpm/@nktkas+hyperliquid@0.33.3/node_modules/@nktkas/hyperliquid/esm/mod.js": {},
					"node_modules/.pnpm/@noble+curves@1.9.0/node_modules/@noble/curves/secp256k1.js": {},
					"packages/hl-react/src/signing/agent.ts": {},
					"apps/remote-mcp/src/tests/harness.ts": {},
					"apps/remote-mcp/src/build/bundle.ts": {},
					"packages/sairn-agent/src/mcp/tests/harness.ts": {},
					"apps/terminal/src/config/brand.ts": {},
					"../outside/secret.ts": {},
				},
				outputs: {
					"out/index.mjs": {
						imports: [
							{ path: "node:crypto", kind: "import-statement", external: true },
							{ path: "node:async_hooks", kind: "import-statement", external: true },
							{ path: "async_hooks", kind: "require-call", external: true },
							{ path: "node:crypto", kind: "dynamic-import", external: true },
							{ path: "node:fs", kind: "import-statement", external: true },
							{ path: "@aws-sdk/client-s3", kind: "import-statement", external: true },
							{ path: "./chunk.js", kind: "dynamic-import", external: true },
							{ path: "zod", kind: "import-statement" },
						],
					},
				},
			},
			toPath,
		);
		expect(findings.map((finding) => [finding.file, finding.rule])).toEqual([
			["node_modules/.pnpm/viem@2.42.1/node_modules/viem/index.js", "forbidden-package"],
			[
				"node_modules/.pnpm/@nktkas+hyperliquid@0.33.3/node_modules/@nktkas/hyperliquid/esm/mod.js",
				"forbidden-package",
			],
			["node_modules/.pnpm/@noble+curves@1.9.0/node_modules/@noble/curves/secp256k1.js", "forbidden-package"],
			["packages/hl-react/src/signing/agent.ts", "forbidden-package"],
			["apps/remote-mcp/src/tests/harness.ts", "unexpected-input"],
			["apps/remote-mcp/src/build/bundle.ts", "unexpected-input"],
			["packages/sairn-agent/src/mcp/tests/harness.ts", "unexpected-input"],
			["apps/terminal/src/config/brand.ts", "forbidden-package"],
			["../outside/secret.ts", "input-outside-repository"],
			["out/index.mjs", "builtin-load"],
			["out/index.mjs", "builtin-load"],
			["out/index.mjs", "builtin-module"],
			["out/index.mjs", "external-import"],
			["out/index.mjs", "external-import"],
		]);
	});
});

describe("bundling", () => {
	const directories: string[] = [];
	afterEach(() => {
		for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
	});

	function temporary() {
		const directory = mkdtempSync(join(tmpdir(), "remote-mcp-bundle-"));
		directories.push(directory);
		return directory;
	}

	test("the function's own modules bundle into a clean archive without a source map", async () => {
		const outDir = temporary();
		const result = await bundleRemoteMcp({
			entryPoint: join(REPOSITORY_ROOT, "apps/remote-mcp/src/lambda.ts"),
			outDir,
			repositoryRoot: REPOSITORY_ROOT,
		});
		expect(result.findings).toEqual([]);
		expect(result.zipPath).not.toBeNull();
		const entries = readZip(readFileSync(result.zipPath as string));
		expect(entries.map((entry) => entry.name)).toEqual(["index.mjs"]);
		const text = new TextDecoder().decode(entries[0]?.bytes);
		expect(text).toContain("createLambdaHandler");
		expect(text).not.toContain("sourceMappingURL");
	});

	function writeFixture(root: string, files: Record<string, string>) {
		for (const [path, content] of Object.entries(files)) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			writeFileSync(join(root, path), content);
		}
	}

	test.each([
		[
			"an exchange write call",
			{
				"apps/remote-mcp/src/index.ts":
					'export const handler = () => fetch("https://api.hyperliquid.xyz/" + "exchange");',
			},
			"exchange-endpoint",
		],
		[
			"a signing package",
			{
				"apps/remote-mcp/src/index.ts":
					'import { sign } from "../../../node_modules/.pnpm/viem@2.0.0/node_modules/viem/index.js"; export const handler = sign;',
				"node_modules/.pnpm/viem@2.0.0/node_modules/viem/index.js": "export const sign = () => 1;",
			},
			"forbidden-package",
		],
		[
			"a named import of a signing member of node:crypto",
			{
				"apps/remote-mcp/src/index.ts":
					'import { sign } from "node:crypto"; export const handler = (data: Buffer, key: string) => sign(null, data, key);',
			},
			"builtin-member",
		],
		[
			"createSign through node:crypto",
			{
				"apps/remote-mcp/src/index.ts":
					'import { createSign } from "node:crypto"; export const handler = (key: string) => createSign("SHA256").sign(key);',
			},
			"builtin-member",
		],
		[
			"a namespace import of node:crypto",
			{
				"apps/remote-mcp/src/index.ts":
					'import * as c from "node:crypto"; export const handler = (d: Buffer, k: string) => c.sign(null, d, k);',
			},
			"builtin-import-form",
		],
		[
			"a default import of node:crypto",
			{
				"apps/remote-mcp/src/index.ts":
					'import c from "node:crypto"; export const handler = (d: Buffer, k: string) => c.sign(null, d, k);',
			},
			"builtin-import-form",
		],
		[
			"createRequire",
			{
				"apps/remote-mcp/src/index.ts":
					'import { createRequire } from "node:module"; export const handler = () => createRequire(import.meta.url)("crypto");',
			},
			"builtin-module",
		],
		[
			"process.getBuiltinModule",
			{
				"apps/remote-mcp/src/index.ts":
					'export const handler = (d: Buffer, k: string) => (process as any).getBuiltinModule("crypto").sign(null, d, k);',
			},
			"builtin-escape",
		],
		[
			"a dynamic import of node:crypto",
			{
				"apps/remote-mcp/src/index.ts":
					'export const handler = async (d: Buffer, k: string) => (await import("node:crypto")).sign(null, d, k);',
			},
			"builtin-load",
		],
		[
			"WebCrypto signing",
			{
				"apps/remote-mcp/src/index.ts":
					"export const handler = (k: CryptoKey, d: Uint8Array) => globalThis.crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, d);",
			},
			"web-crypto-signing",
		],
		[
			"process.binding through an alias of process (round 2 review)",
			{
				"apps/remote-mcp/src/index.ts":
					'const p = process; export const handler = () => new ((p as any).binding("crypto").Sign)();',
			},
			"global-use",
		],
		[
			"process.binding through a destructured member",
			{
				"apps/remote-mcp/src/index.ts":
					'const { binding } = process as any; export const handler = () => new (binding("crypto").Sign)();',
			},
			"global-use",
		],
		[
			"process.binding through a computed member of globalThis",
			{
				"apps/remote-mcp/src/index.ts":
					'const key = ["pro", "cess"].join(""); export const handler = () => (globalThis as any)[key].binding("crypto");',
			},
			"global-use",
		],
		[
			"a test helper",
			{
				"apps/remote-mcp/src/index.ts": 'export { helper as handler } from "./tests/helper.ts";',
				"apps/remote-mcp/src/tests/helper.ts": "export const helper = () => 1;",
			},
			"unexpected-input",
		],
	])("refuses %s and writes no archive", async (_label, files, rule) => {
		const root = temporary();
		writeFixture(root, files);
		const result = await bundleRemoteMcp({
			entryPoint: join(root, "apps/remote-mcp/src/index.ts"),
			outDir: join(root, "dist"),
			repositoryRoot: root,
		}).catch((error: unknown) => ({ findings: [{ rule: `build-error: ${String(error)}` }], zipPath: null }));
		expect(result.findings.map((finding) => finding.rule)).toContain(rule);
		expect(result.zipPath).toBeNull();
	});
});

describe.skipIf(!AGENT_AVAILABLE)("the real @sairn/agent handler (calibration of the built-in allowlist)", () => {
	test("bundles with this package's Lambda adapter into a file the scan accepts", async () => {
		const handler = JSON.stringify(join(AGENT_DIR, "src/mcp/handler.ts"));
		const silencer = JSON.stringify(join(REPOSITORY_ROOT, "apps/remote-mcp/src/silence-console.ts"));
		const lambda = JSON.stringify(join(REPOSITORY_ROOT, "apps/remote-mcp/src/lambda.ts"));
		const result = await build({
			stdin: {
				contents: `import ${silencer};\nimport { createMcpRequestHandler } from ${handler};\nimport { createLambdaHandler } from ${lambda};\nexport const handler = createLambdaHandler({ env: process.env, createHandler: (options) => createMcpRequestHandler(options) });\n`,
				resolveDir: REPOSITORY_ROOT,
				loader: "ts",
			},
			bundle: true,
			platform: "node",
			target: "node22",
			format: "esm",
			sourcemap: false,
			legalComments: "none",
			write: false,
			outfile: "index.mjs",
			metafile: true,
			logLevel: "silent",
		});
		const [output] = result.outputFiles;
		expect(scanFiles([{ name: "index.mjs", bytes: output?.contents ?? new Uint8Array() }])).toEqual([]);
		const uses = collectGlobalUses(new TextDecoder().decode(output?.contents));
		for (const use of ALLOWED_GLOBAL_USES) {
			expect([use.shape, uses.filter((shape) => shape === use.shape).length]).toEqual([use.shape, use.max]);
		}
		const imports = Object.values(result.metafile.outputs).flatMap((info) => info.imports);
		expect(imports.filter((entry) => entry.external).map((entry) => [entry.path, entry.kind])).toEqual([
			["node:crypto", "import-statement"],
			["node:async_hooks", "import-statement"],
		]);
	});
});
