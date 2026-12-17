import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatFindings, scanZip } from "./artifact-scan.ts";
import { bundleRemoteMcp } from "./bundle.ts";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const repositoryRoot = resolve(packageRoot, "../..");
const args = process.argv.slice(2);
const checkIndex = args.indexOf("--check");

if (checkIndex >= 0) {
	const target = args[checkIndex + 1];
	if (!target) {
		process.stderr.write("Usage: bundle-cli.ts --check <remote-mcp.zip>\n");
		process.exit(2);
	}
	const findings = scanZip(readFileSync(resolve(target)));
	if (findings.length > 0) {
		process.stderr.write(`The archive failed the scan:\n${formatFindings(findings)}\n`);
		process.exit(1);
	}
	process.stdout.write(`${target}: the scan found nothing.\n`);
} else {
	const result = await bundleRemoteMcp({
		entryPoint: resolve(packageRoot, "src/index.ts"),
		outDir: resolve(packageRoot, "dist"),
		repositoryRoot,
	}).catch((error: unknown) => {
		const errors = (error as { errors?: { text: string }[] }).errors ?? [];
		const reasons = errors.map((entry) => `  ${entry.text}`).join("\n") || "  (no detail)";
		process.stderr.write(`The bundle could not be built; no archive was written:\n${reasons}\n`);
		process.exit(1);
	});
	if (result.findings.length > 0 || result.zipPath === null) {
		process.stderr.write(`The bundle failed the scan; no archive was written:\n${formatFindings(result.findings)}\n`);
		process.exit(1);
	}
	process.stdout.write(`Wrote ${result.zipPath}; the scan found nothing.\n`);
}
