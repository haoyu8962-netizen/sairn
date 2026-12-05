import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const SRC_DIR = resolve(TEST_DIR, "../..");
const STYLES = readFileSync(resolve(SRC_DIR, "styles.css"), "utf8");
const CARD = readFileSync(resolve(SRC_DIR, "components/trade/mobile/mobile-position-card.tsx"), "utf8");
const ONE_ROW = "@position-card-one-row/position-card:";

function sourceFiles(directory: string): string[] {
	return readdirSync(directory).flatMap((entry) => {
		const path = join(directory, entry);
		if (statSync(path).isDirectory()) return entry === "tests" ? [] : sourceFiles(path);
		return /\.(tsx?|css)$/.test(entry) ? [path] : [];
	});
}

function classConstant(name: string): string {
	const match = CARD.match(new RegExp(`const ${name} =\\s*"([^"]+)"`));
	if (!match) throw new Error(`${name} not found`);
	return match[1];
}

/**
 * docs/mobile-positions-one-row-spec.md §3.1: the phone position card header switches between two rows and one row
 * on the card's own width, through one named container size, with one DOM and no script measurement.
 */
describe("phone position card header layouts", () => {
	it("declares the one-row threshold once, as a named container size", () => {
		const declarations = [...STYLES.matchAll(/--container-position-card-one-row:\s*([^;]+);/g)];
		expect(declarations).toHaveLength(1);
		expect(declarations[0][1]).toMatch(/^\d+px$/);
		const users = sourceFiles(SRC_DIR).filter((path) => readFileSync(path, "utf8").includes("position-card-one-row"));
		expect(users.map((path) => path.slice(SRC_DIR.length + 1)).sort()).toEqual([
			"components/trade/mobile/mobile-position-card.tsx",
			"styles.css",
		]);
		expect(CARD).not.toMatch(/@(?:min|max)-\[|@\[/);
		expect(CARD).not.toMatch(/ResizeObserver|getBoundingClientRect|clientWidth|matchMedia/);
	});

	it("makes the card its own size container and lays the header on two rows below the threshold", () => {
		expect(CARD.match(/@container\/position-card/g)).toHaveLength(1);
		expect(CARD).toMatch(/data-account-card\s+className="@container\/position-card /);
		const header = classConstant("MOBILE_POSITION_HEADER_GRID_CLASS").split(" ");
		const pnl = classConstant("MOBILE_POSITION_PNL_COLUMN_CLASS").split(" ");
		const base = (tokens: string[]) => tokens.filter((token) => !token.startsWith(ONE_ROW));
		const oneRow = (tokens: string[]) =>
			tokens.filter((token) => token.startsWith(ONE_ROW)).map((token) => token.slice(ONE_ROW.length));

		expect(base(header)).toEqual(
			expect.arrayContaining([
				"grid-cols-[minmax(min-content,1fr)_minmax(min-content,1fr)_16px]",
				"[&>svg]:col-start-3",
				"[&>svg]:row-span-2",
				"[&>svg]:row-start-1",
				"[&>svg]:self-center",
				"items-start",
			]),
		);
		expect(base(pnl)).toEqual(expect.arrayContaining(["col-span-2", "ps-2.5"]));
		expect(oneRow(header)).toEqual(
			expect.arrayContaining([
				"grid-cols-[minmax(min-content,1fr)_minmax(min-content,1fr)_minmax(min-content,1.25fr)_16px]",
				"[&>svg]:col-start-4",
				"[&>svg]:row-span-1",
			]),
		);
		expect(oneRow(pnl)).toEqual(["col-span-1", "ps-0"]);
		expect([...header, ...pnl].join(" ")).not.toMatch(/minmax\(0,/);
		expect(CARD).toContain('data-position-column="pnl" className={MOBILE_POSITION_PNL_COLUMN_CLASS}');
	});
});
