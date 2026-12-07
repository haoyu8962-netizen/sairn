import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const SCROLL_CONTAINER_SOURCES = [
	"components/trade/market-overview-view.tsx",
	"components/trade/header/favorites-strip-view.tsx",
	"components/trade/positions/account-table-header-view.tsx",
].map((relativePath) => readFileSync(resolve(TEST_DIR, "../..", relativePath), "utf8"));

describe("hidden horizontal scrollbar contract", () => {
	it("keeps horizontal scrolling while hiding native scrollbar overlays", () => {
		for (const source of SCROLL_CONTAINER_SOURCES) {
			expect(source).toContain("overflow-x-auto");
			expect(source).toContain("overflow-y-hidden");
			expect(source).toContain("overscroll-x-contain");
			expect(source).toContain("[scrollbar-width:none]");
			expect(source).toContain("[&::-webkit-scrollbar]:hidden");
			expect(source).not.toContain("scrollbar-none");
		}
	});
});

const SOURCE_ROOT = resolve(TEST_DIR, "../..");
const UI_SOURCE_ROOT = resolve(TEST_DIR, "../../../../../packages/ui/src");
const REPOSITORY_ROOT = resolve(SOURCE_ROOT, "../../..");
const STYLESHEETS = [resolve(SOURCE_ROOT, "styles.css"), resolve(UI_SOURCE_ROOT, "globals.css")].map((path) =>
	readFileSync(path, "utf8"),
);

function listSourceFiles(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory()) {
			return ["node_modules", "tests", "__tests__"].includes(entry.name) ? [] : listSourceFiles(path);
		}
		return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
	});
}

// Tailwind 4.1 has no scrollbar utilities (4.3 added them), so a `scrollbar-*` class only works when one of
// the two stylesheets defines it with `@utility`; the arbitrary `[scrollbar-width:none]` form is not matched.
const DEFINED_SCROLLBAR_UTILITIES = new Set(
	STYLESHEETS.flatMap((source) => [...source.matchAll(/@utility\s+(scrollbar-[\w-]+)/g)].map((match) => match[1])),
);
const SCROLLBAR_CLASS = /(?<![\w[\-/.])(?:[\w-]+:)*(scrollbar-[a-z0-9-]+)(?![\w-])/g;

describe("scrollbar utility contract", () => {
	it("uses only scrollbar utilities this Tailwind build defines", () => {
		const files = [...listSourceFiles(SOURCE_ROOT), ...listSourceFiles(UI_SOURCE_ROOT)];
		expect(files.length).toBeGreaterThan(100);
		const undefinedUses = files.flatMap((file) =>
			[...readFileSync(file, "utf8").matchAll(SCROLLBAR_CLASS)]
				.map((match) => match[1])
				.filter((utility) => !DEFINED_SCROLLBAR_UTILITIES.has(utility))
				.map((utility) => `${relative(REPOSITORY_ROOT, file)}: ${utility}`),
		);
		expect(undefinedUses).toEqual([]);
	});
});
