import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
// pnpm runs here in the package root. An isolated verification can build in a disposable directory.
const out = resolve("dist");
const archive = "Sairn-Mac.zip";
const entries = ["cli/personal", "cli/personal-launch", "mcp/personal-main"];

// Only production inputs with bytes in the bundle contribute notices. pnpm may nest multiple versions of a library.
function thirdPartyNotices(inputs) {
	const licenses = new Map();
	for (const name of inputs) {
		if (!name.includes("node_modules/")) continue;
		let path = dirname(resolve(root, name));
		while (path.includes("/node_modules/") && !existsSync(join(path, "package.json"))) path = dirname(path);
		while (path.includes("/node_modules/")) {
			const pkg = join(path, "package.json");
			const details = existsSync(pkg) ? JSON.parse(readFileSync(pkg, "utf8")) : {};
			if (details.name && details.version) {
				const label = details.name + "@" + details.version;
				if (licenses.has(label)) break;
				const files = readdirSync(path).filter((file) => /^(licen[sc]e|notice|copying)(\..+)?$/i.test(file)).sort();
				if (!files.length) throw new Error("Missing license text for " + label);
				licenses.set(label, files.map((file) => readFileSync(join(path, file), "utf8")).join("\n"));
				break;
			}
			path = dirname(path);
		}
		if (!path.includes("/node_modules/")) throw new Error("Missing package for " + name);
	}
	return [...licenses.keys()].sort().map((label) => label + "\n\n" + licenses.get(label)).join("\n\n");
}

mkdirSync(out, { recursive: true });
const stage = mkdtempSync(join(out, "personal-"));
try {
	const dir = join(stage, "Sairn");
	const { metafile } = await build({
		absWorkingDir: root,
		entryPoints: entries.map((part) => "src/" + part + ".ts"),
		outbase: "src",
		outdir: join(dir, "src"),
		outExtension: { ".js": ".mjs" },
		platform: "node",
		target: "node24",
		format: "esm",
		bundle: true,
		minify: true,
		legalComments: "inline",
		metafile: true,
		banner: { js: 'import { createRequire as __createRequire } from "node:module";const require=__createRequire(import.meta.url);' },
	});
	const dependencies = new Set();
	for (const [file, output] of Object.entries(metafile.outputs)) {
		if (!output.entryPoint || !entries.some((part) => output.entryPoint === "src/" + part + ".ts"))
			throw new Error("Unexpected bundle output");
		for (const [input, info] of Object.entries(output.inputs)) {
			if (!info.bytesInOutput) continue;
			if (/^src\/(tests|testing)\//.test(input)) throw new Error("Test fixture in " + file);
			if (output.entryPoint !== "src/cli/personal.ts" && /(^src\/(keys|hyperliquid)\/|\/node_modules\/(viem|@nktkas)\/)/.test(input))
				throw new Error("Trading dependency in " + basename(file));
			dependencies.add(input);
		}
	}
	const command = readFileSync(join(root, "Sairn.command"), "utf8")
		.replace("entry=src/cli/personal.ts", "entry=src/cli/personal.mjs")
		.replace("launcher=src/cli/personal-launch.ts", "launcher=src/cli/personal-launch.mjs")
		.replace("请先在 Sairn 工作树安装项目依赖和 Node.js 24。", "请安装 Node.js 24，并检查已完整解压 Sairn 文件夹。");
	if (!command.includes("entry=src/cli/personal.mjs") || !command.includes("launcher=src/cli/personal-launch.mjs"))
		throw new Error("Missing entry in launcher");
	writeFileSync(join(dir, "Sairn.command"), command, { mode: 0o755 });
	writeFileSync(join(dir, "THIRD-PARTY-NOTICES.txt"), thirdPartyNotices(dependencies));
	const guide = readFileSync(join(root, "PERSONAL.md"), "utf8").replaceAll(
		"](../../docs/",
		"](https://github.com/haoyu8962-netizen/sairn/blob/main/docs/",
	);
	writeFileSync(join(dir, "PERSONAL.md"), guide);
	// Ship only this allowlist. Normalize metadata so a repeat build can verify the same checksum.
	const files = ["Sairn.command", "PERSONAL.md", "THIRD-PARTY-NOTICES.txt", ...entries.map((part) => `src/${part}.mjs`)];
	const timestamp = new Date("2000-01-01T00:00:00Z");
	for (const file of files) {
		chmodSync(join(dir,file), file === "Sairn.command" ? 0o755 : 0o644);
		utimesSync(join(dir,file), timestamp, timestamp);
	}
	execFileSync("/usr/bin/zip", ["-Xq", archive, ...files.map((file) => join("Sairn", file))], { cwd: stage, env: {TZ:"UTC"} });
	const digest = createHash("sha256").update(readFileSync(join(stage, archive))).digest("hex");
	renameSync(join(stage, archive), join(out, archive));
	writeFileSync(join(out, archive + ".sha256"), digest + "  " + archive + "\n");
	process.stdout.write("dist/" + archive + "  SHA-256 " + digest + "\n");
} finally {
	rmSync(stage, { recursive: true, force: true });
}
