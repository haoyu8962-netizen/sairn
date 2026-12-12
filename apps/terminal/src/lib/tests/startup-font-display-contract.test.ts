import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MARKET_CLOSE_FONT_SPECS, STARTUP_FONT_SPECS } from "@/lib/fonts/font-readiness";

const SOURCE_ROOT = resolve(__dirname, "../..");
const UI_SOURCE_ROOT = resolve(__dirname, "../../../../../packages/ui/src");
const stylesCss = readFileSync(resolve(SOURCE_ROOT, "styles.css"), "utf8");
const rootRoute = readFileSync(resolve(SOURCE_ROOT, "routes/__root.tsx"), "utf8");
const PLEX_PACKAGE_CSS = join(
	dirname(
		createRequire(resolve(SOURCE_ROOT, "..", "package.json")).resolve(
			"@fontsource-variable/ibm-plex-sans/package.json",
		),
	),
	"wght.css",
);

// Stylesheets an application page loads besides those listed here come only from these imports; any
// other `@import` could bring its own font faces and is reviewed here first.
const REVIEWED_CSS_IMPORTS = new Set([
	'"tailwindcss"',
	'"tw-animate-css"',
	'"@sairn/ui/globals.css"',
	'"react-grid-layout/css/styles.css" layer(vendor)',
	'"./lib/brand/status-motion.gen.css" layer(components)',
]);

function listStylesheets(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" ? [] : listStylesheets(path);
		return entry.name.endsWith(".css") ? [path] : [];
	});
}

const STYLESHEETS = [...listStylesheets(SOURCE_ROOT), ...listStylesheets(UI_SOURCE_ROOT)].map((path) => ({
	file: relative(resolve(SOURCE_ROOT, "../../.."), path),
	source: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
}));

function readFontFaces(source: string): string[] {
	return source.match(/@font-face\s*\{[^}]*\}/gi) ?? [];
}

const fontFaces = STYLESHEETS.flatMap(({ source }) => readFontFaces(source));

function readDescriptor(face: string, name: string) {
	return face.match(new RegExp(`${name}\\s*:\\s*([^;}]+)[;}]`, "i"))?.[1]?.trim();
}

describe("startup font display contract", () => {
	it("scans the terminal's and the UI package's stylesheets", () => {
		const files = STYLESHEETS.map(({ file }) => file);
		expect(files).toContain("apps/terminal/src/styles.css");
		expect(files).toContain("packages/ui/src/globals.css");
	});

	it("declares every application webfont with font-display: block", () => {
		expect(fontFaces.length).toBeGreaterThan(0);
		for (const face of fontFaces) {
			expect(readDescriptor(face, "font-display"), face).toBe("block");
		}
		for (const { file, source } of STYLESHEETS) {
			expect(source, file).not.toMatch(/@import\s+(?:url\()?["']?@fontsource/);
			expect(source.match(/@font-face/gi)?.length ?? 0, `${file}: a font face the scanner cannot read`).toBe(
				readFontFaces(source).length,
			);
		}
	});

	it("imports no stylesheet that has not been reviewed for font faces", () => {
		for (const { file, source } of STYLESHEETS) {
			for (const match of source.matchAll(/@import\s+([^;]+);/g)) {
				expect(REVIEWED_CSS_IMPORTS.has(match[1].trim()), `${file}: @import ${match[1]}`).toBe(true);
			}
		}
	});

	it("keeps IBM Plex Sans as the one family that the startup gate waits for", () => {
		const families = new Set(fontFaces.map((face) => readDescriptor(face, "font-family")));
		expect(families).toEqual(new Set(['"IBM Plex Sans Variable"']));
		for (const spec of [...STARTUP_FONT_SPECS, ...MARKET_CLOSE_FONT_SPECS]) {
			const family = spec.slice(spec.indexOf('"'));
			expect(families.has(family)).toBe(true);
		}
	});

	it("makes IBM Plex Sans the default family and keeps font-market-close as its alias", () => {
		const theme = stylesCss.match(/@theme\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
		expect(theme).toMatch(/--font-sans:\s*"IBM Plex Sans Variable",/);
		expect(theme).toMatch(/--font-market-close:\s*var\(--font-sans\);/);
		for (const match of stylesCss.matchAll(/--font-sans:\s*([^;]+);/g)) {
			expect(match[1].startsWith('"IBM Plex Sans Variable", "IBM Plex Sans",'), match[1]).toBe(true);
		}
		expect(stylesCss).not.toMatch(/Inter Variable|fontsource-variable\/inter/);
	});

	it("gives every terminal font face exactly one src and one unicode-range", () => {
		for (const face of readFontFaces(stylesCss.replace(/\/\*[\s\S]*?\*\//g, ""))) {
			expect(face.match(/\bsrc\s*:/gi), face).toHaveLength(1);
			expect(face.match(/\bunicode-range\s*:/gi), face).toHaveLength(1);
		}
	});

	it("declares the IBM Plex subsets of the installed package, in its order and with its exact ranges", () => {
		const normalize = (range: string | undefined) => range?.replace(/\s+/g, "").toUpperCase();
		const declared = readFontFaces(stylesCss)
			.filter((face) => readDescriptor(face, "font-family") === '"IBM Plex Sans Variable"')
			.map((face) => ({
				file: face.match(/\/files\/(ibm-plex-sans-[a-z-]+-wght-normal\.woff2)/)?.[1],
				range: normalize(readDescriptor(face, "unicode-range")),
			}));
		const packageCss = readFileSync(PLEX_PACKAGE_CSS, "utf8");
		const published = readFontFaces(packageCss).map((face) => ({
			file: face.match(/\.\/files\/(ibm-plex-sans-[a-z-]+-wght-normal\.woff2)/)?.[1],
			range: normalize(readDescriptor(face, "unicode-range")),
		}));
		expect(declared.map(({ file }) => file)).toEqual([
			"ibm-plex-sans-cyrillic-ext-wght-normal.woff2",
			"ibm-plex-sans-cyrillic-wght-normal.woff2",
			"ibm-plex-sans-greek-wght-normal.woff2",
			"ibm-plex-sans-vietnamese-wght-normal.woff2",
			"ibm-plex-sans-latin-ext-wght-normal.woff2",
			"ibm-plex-sans-latin-wght-normal.woff2",
		]);
		expect(declared).toEqual(published);
	});

	it("gives Chinese its regional system faces through the default family", () => {
		const rule = (selector: string) =>
			stylesCss.match(
				new RegExp(`${selector.replace(/[()]/g, "\\$&")}\\s*\\{\\s*--font-sans:\\s*([^;]+);\\s*\\}`),
			)?.[1];
		expect(rule(":root:lang(zh)")).toBe(
			'"IBM Plex Sans Variable", "IBM Plex Sans", "PingFang SC", "Microsoft YaHei", sans-serif',
		);
		expect(rule(":root:lang(zh-TW)")).toBe(
			'"IBM Plex Sans Variable", "IBM Plex Sans", "PingFang TC", "Microsoft JhengHei", sans-serif',
		);
		expect(stylesCss.indexOf(":root:lang(zh-TW)")).toBeGreaterThan(stylesCss.indexOf(":root:lang(zh)"));
		expect(stylesCss.match(/:lang\([^)]*\)\s*\{\s*--font-sans\s*:/g)).toHaveLength(2);
		expect(stylesCss.match(/--font-sans\s*:/g)).toHaveLength(3);
	});

	it("preloads the latin face the first paint depends on, and nothing else", () => {
		const file = "ibm-plex-sans-latin-wght-normal.woff2";
		expect(stylesCss).toContain(`/files/${file}`);
		expect(rootRoute).toContain(`/files/${file}?url`);
		expect(rootRoute.match(/\.woff2\?url/g)).toHaveLength(1);
	});

	it("reads a face however it is spaced", () => {
		const faces = readFontFaces(
			'@font-face{font-family:"X";font-display:swap}\n@FONT-FACE {\n  font-display: block;\n}',
		);
		expect(faces.map((face) => readDescriptor(face, "font-display"))).toEqual(["swap", "block"]);
	});
});
