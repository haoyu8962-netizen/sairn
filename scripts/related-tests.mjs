// Prints the terminal Vitest files closest to a change, nearest first, one path per line relative to
// apps/terminal. `vitest related` and `--changed` cannot do it here: they follow the lazy catalog
// imports into the Lingui `.po` files and stop with a parse error.
//
// Usage: node scripts/related-tests.mjs [--limit <n>] < changed-files   (repository-relative paths)
//
// A test is related when it changed, when it reaches a changed file through imports, or when its
// text names that file (contract tests read sources as text). Deleted paths count too: a test that
// still reaches one is selected and fails. The selection leans towards too many tests; `--limit`
// keeps the nearest ones and says on stderr how many it left to the full run in CI.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, posix, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TERMINAL = "apps/terminal";
const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", ".output", ".nitro", ".tanstack", "public", "locales"]);
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*|\bimportActual(?:<[^>]*>)?\s*\(\s*)["'`]([^"'`\n]+)["'`]/g;
const EXTENSIONS = ["", ".ts", ".tsx", ".mts", ".mjs", ".js", "/index.ts", "/index.tsx"];

function sourceFiles(root, directory) {
	if (!existsSync(join(root, directory))) return [];
	return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
		const path = `${directory}/${entry.name}`;
		if (entry.isDirectory()) return SKIPPED_DIRECTORIES.has(entry.name) ? [] : sourceFiles(root, path);
		return SOURCE.test(entry.name) ? [path] : [];
	});
}

/** Workspace packages by name, each as its directory. */
function workspacePackages(root) {
	const packages = new Map();
	for (const entry of existsSync(join(root, "packages")) ? readdirSync(join(root, "packages")) : []) {
		const manifest = join(root, "packages", entry, "package.json");
		if (existsSync(manifest)) packages.set(JSON.parse(readFileSync(manifest, "utf8")).name, `packages/${entry}`);
	}
	return packages;
}

export function relatedTests(root, changedFiles) {
	const packages = workspacePackages(root);
	const changed = new Set(changedFiles);
	const files = [TERMINAL, ...packages.values()].flatMap((directory) => sourceFiles(root, directory));
	const known = new Set([...files, ...changed]);
	const texts = new Map(files.map((file) => [file, readFileSync(join(root, file), "utf8")]));

	const importers = new Map();
	const link = (target, importer) => {
		if (!importers.has(target)) importers.set(target, new Set());
		importers.get(target).add(importer);
	};
	for (const [file, text] of texts) {
		for (const [, raw] of text.matchAll(SPECIFIER)) {
			const specifier = raw.replace(/\?.*$/, "");
			const owner = [...packages.keys()].find((name) => specifier === name || specifier.startsWith(`${name}/`));
			if (owner) {
				link(`package:${owner}`, file);
				continue;
			}
			const base = specifier.startsWith("@/")
				? `${TERMINAL}/src/${specifier.slice(2)}`
				: specifier.startsWith(".")
					? posix.join(dirname(file), specifier)
					: undefined;
			const target = base && EXTENSIONS.map((extension) => base + extension).find((path) => known.has(path));
			if (target) link(target, file);
		}
	}

	const tests = files.filter((file) => file.startsWith(`${TERMINAL}/`) && TEST.test(file));
	const distance = new Map();
	let frontier = [];
	const reach = (file, steps) => {
		if (distance.has(file)) return;
		distance.set(file, steps);
		frontier.push(file);
	};
	for (const file of changed) reach(file, 0);
	const names = [...changed].map((file) => basename(file)).filter((name) => !/^(?:index|package|README|CHANGELOG)\./.test(name));
	for (let steps = 1; frontier.length > 0; steps++) {
		const current = frontier;
		frontier = [];
		if (steps === 1) {
			for (const test of tests) if (names.some((name) => texts.get(test).includes(name))) reach(test, 1);
		}
		for (const file of current) {
			for (const importer of importers.get(file) ?? []) reach(importer, steps);
			for (const [name, directory] of packages) {
				if (file.startsWith(`${directory}/`)) reach(`package:${name}`, steps);
			}
		}
	}
	return tests
		.filter((test) => distance.has(test))
		.sort((a, b) => distance.get(a) - distance.get(b) || (a < b ? -1 : 1))
		.map((test) => relative(TERMINAL, test));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
	const flag = process.argv.indexOf("--limit");
	const limit = flag < 0 ? Number.POSITIVE_INFINITY : Number(process.argv[flag + 1]);
	if (!(limit > 0)) throw new Error("--limit needs a positive number");
	const changed = readFileSync(0, "utf8").split("\n").filter(Boolean);
	const related = relatedTests(root, changed);
	for (const test of related.slice(0, limit)) console.log(test);
	if (related.length > limit) {
		console.error(`${related.length} related test files; the nearest ${limit} run here, the rest in CI (Terminal Tests)`);
	}
}
