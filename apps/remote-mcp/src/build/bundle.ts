import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { build } from "esbuild";
import {
	type BundleMetafile,
	PACKAGED_FILES,
	type PackagedFile,
	type ScanFinding,
	scanFiles,
	scanMetafile,
	scanZip,
} from "./artifact-scan.ts";
import { writeZip } from "./zip.ts";

export const ZIP_NAME = "remote-mcp.zip";

export interface BundleOptions {
	/** The module whose `handler` export the function runs. */
	entryPoint: string;
	/** Emptied first; receives `bundle/index.mjs` and, when the scan finds nothing, the archive. */
	outDir: string;
	repositoryRoot: string;
}

export interface BundleResult {
	findings: ScanFinding[];
	bundleDir: string;
	/** Null when the scan found something: no archive is left behind for a bundle that failed. */
	zipPath: string | null;
}

function listFiles(directory: string): PackagedFile[] {
	const files: PackagedFile[] = [];
	function walk(current: string) {
		for (const entry of readdirSync(current, { withFileTypes: true })) {
			const path = join(current, entry.name);
			if (entry.isDirectory()) walk(path);
			else files.push({ name: relative(directory, path).split(sep).join("/"), bytes: readFileSync(path) });
		}
	}
	walk(directory);
	return files.sort((left, right) => left.name.localeCompare(right.name));
}

export function repositoryPathOf(repositoryRoot: string) {
	return (input: string): string | null => {
		const absolute = isAbsolute(input) ? input : resolve(repositoryRoot, input);
		const path = relative(repositoryRoot, absolute);
		if (path === "" || path.startsWith("..") || isAbsolute(path)) return null;
		return path.split(sep).join("/");
	};
}

/**
 * Bundles the function into one ES module without a source map or legal comments, checks its module graph and its
 * text, and only then writes the archive, which is read back and checked again.
 */
export async function bundleRemoteMcp(options: BundleOptions): Promise<BundleResult> {
	const outDir = resolve(options.outDir);
	const bundleDir = join(outDir, "bundle");
	rmSync(outDir, { recursive: true, force: true });
	mkdirSync(bundleDir, { recursive: true });
	const result = await build({
		absWorkingDir: resolve(options.repositoryRoot),
		entryPoints: [resolve(options.entryPoint)],
		outfile: join(bundleDir, "index.mjs"),
		bundle: true,
		platform: "node",
		target: "node22",
		format: "esm",
		sourcemap: false,
		legalComments: "none",
		minify: false,
		metafile: true,
		logLevel: "silent",
	});
	const findings = scanMetafile(result.metafile as BundleMetafile, repositoryPathOf(options.repositoryRoot));
	findings.push(...scanFiles(listFiles(bundleDir), PACKAGED_FILES));
	if (findings.length > 0) return { findings, bundleDir, zipPath: null };
	const zipPath = join(outDir, ZIP_NAME);
	const archive = writeZip(PACKAGED_FILES.map((name) => ({ name, bytes: readFileSync(join(bundleDir, name)) })));
	writeFileSync(zipPath, archive);
	const archiveFindings = scanZip(readFileSync(zipPath), PACKAGED_FILES);
	if (archiveFindings.length > 0) {
		rmSync(zipPath, { force: true });
		return { findings: archiveFindings, bundleDir, zipPath: null };
	}
	return { findings: [], bundleDir, zipPath };
}
