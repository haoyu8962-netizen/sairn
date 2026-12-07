import { readdirSync, readFileSync } from "node:fs";

import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const TERMINAL_ROOT = resolve(TEST_DIR, "../../..");
const REPOSITORY_ROOT = resolve(TERMINAL_ROOT, "../..");
const SOURCE_ROOTS = [resolve(TERMINAL_ROOT, "src"), resolve(REPOSITORY_ROOT, "packages/ui/src")];

const VENDOR_LAYER = "vendor";
const LAYER_ORDER = "@layer theme, base, vendor, components, utilities;";

// Third-party stylesheets that may stay unlayered, each with its reason and the number of imports.
const UNLAYERED_EXCEPTIONS: Record<string, { reason: string; count: number }> = {
	tailwindcss: {
		reason: "the framework itself; it declares and fills the theme, base, components and utilities layers",
		count: 2,
	},
	"tw-animate-css": {
		reason: "a Tailwind plugin stylesheet that only declares @theme, @utility, @keyframes and @property",
		count: 1,
	},
};

const TAILWIND_ONLY_AT_RULES = new Set(["@theme", "@utility", "@keyframes", "@property", "@custom-variant"]);

interface CssImport {
	file: string;
	specifier: string;
	layer: string | undefined;
	index: number;
}

function listFiles(directory: string, extensions: readonly string[]): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" ? [] : listFiles(path, extensions);
		return extensions.some((extension) => entry.name.endsWith(extension)) ? [path] : [];
	});
}

function stripComments(source: string) {
	return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

function isFirstParty(specifier: string) {
	return specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("@sairn/");
}

function readCssImports(file: string, source: string): CssImport[] {
	return [...stripComments(source).matchAll(/@import\s+(?:url\()?["']([^"']+)["']\)?([^;]*);/g)].map((match) => ({
		file: relative(REPOSITORY_ROOT, file),
		specifier: match[1],
		layer: /\blayer\(\s*([\w-]+)\s*\)/.exec(match[2])?.[1] ?? (/\blayer\b/.test(match[2]) ? "" : undefined),
		index: match.index ?? 0,
	}));
}

const STYLESHEETS = SOURCE_ROOTS.flatMap((root) => listFiles(root, [".css"])).map((file) => ({
	file,
	source: readFileSync(file, "utf8"),
}));

const CSS_IMPORTS = STYLESHEETS.flatMap(({ file, source }) => readCssImports(file, source));
const THIRD_PARTY_IMPORTS = CSS_IMPORTS.filter(({ specifier }) => !isFirstParty(specifier));

function topLevelBlockPreludes(source: string): string[] {
	const preludes: string[] = [];
	let depth = 0;
	let start = 0;
	const text = stripComments(source);
	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];
		if (character === "{") {
			if (depth === 0) preludes.push(text.slice(start, index).trim());
			depth += 1;
		} else if (character === "}") {
			depth -= 1;
			if (depth === 0) start = index + 1;
		} else if (character === ";" && depth === 0) {
			start = index + 1;
		}
	}
	return preludes;
}

describe("third-party stylesheet layer contract", () => {
	it("scans the terminal's and the UI package's stylesheets", () => {
		const files = STYLESHEETS.map(({ file }) => relative(REPOSITORY_ROOT, file));
		expect(files).toContain("apps/terminal/src/styles.css");
		expect(files).toContain("packages/ui/src/globals.css");
		expect(THIRD_PARTY_IMPORTS.map(({ specifier }) => specifier)).toContain("react-grid-layout/css/styles.css");
	});

	it("imports every third-party stylesheet into the vendor layer, apart from the registered exceptions", () => {
		const unlayered: Record<string, number> = {};
		for (const cssImport of THIRD_PARTY_IMPORTS) {
			if (cssImport.layer === undefined && UNLAYERED_EXCEPTIONS[cssImport.specifier]) {
				unlayered[cssImport.specifier] = (unlayered[cssImport.specifier] ?? 0) + 1;
				continue;
			}
			expect(cssImport.layer, `${cssImport.file} imports ${cssImport.specifier}`).toBe(VENDOR_LAYER);
		}
		expect(unlayered).toEqual(
			Object.fromEntries(Object.entries(UNLAYERED_EXCEPTIONS).map(([specifier, { count }]) => [specifier, count])),
		);
	});

	it("declares the vendor layer between base and components before any import that uses it", () => {
		for (const { file, source } of STYLESHEETS) {
			const imports = readCssImports(file, source).filter(({ layer }) => layer === VENDOR_LAYER);
			if (imports.length === 0) continue;
			const text = stripComments(source);
			const order = text.indexOf(LAYER_ORDER);
			expect(order, relative(REPOSITORY_ROOT, file)).toBeGreaterThanOrEqual(0);
			const firstImport = readCssImports(file, text)[0];
			expect(order, relative(REPOSITORY_ROOT, file)).toBeLessThan(firstImport.index);
		}
	});

	it("keeps each unlayered exception free of plain style rules", () => {
		const specifier = "tw-animate-css";
		const packageRoot = resolve(TERMINAL_ROOT, "node_modules", specifier);
		const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
		const stylePath: string = manifest.exports["."].style;
		const stylesheet = readFileSync(resolve(packageRoot, stylePath), "utf8");
		const preludes = topLevelBlockPreludes(stylesheet);
		expect(preludes.length).toBeGreaterThan(0);
		for (const prelude of preludes) {
			const atRule = /^@[\w-]+/.exec(prelude)?.[0];
			expect(atRule && TAILWIND_ONLY_AT_RULES.has(atRule), `${specifier}: ${prelude.slice(0, 60)}`).toBe(true);
		}
	});

	it("never injects a third-party stylesheet from a module, where it would land unlayered", () => {
		const modules = SOURCE_ROOTS.flatMap((root) => listFiles(root, [".ts", ".tsx"]));
		const offenders = modules.flatMap((file) => {
			const source = readFileSync(file, "utf8");
			return [
				...source.matchAll(/(?:import\s+(?:[\w*{}\s,]+\s+from\s+)?|import\()\s*["']([^"']+\.css(?:\?[\w]+)?)["']/g),
			]
				.map((match) => match[1])
				.filter((specifier) => !isFirstParty(specifier))
				.map((specifier) => `${relative(REPOSITORY_ROOT, file)}: ${specifier}`);
		});
		expect(offenders).toEqual([]);
	});
});
