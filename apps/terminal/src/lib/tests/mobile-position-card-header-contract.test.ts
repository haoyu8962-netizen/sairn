import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const SRC_DIR = resolve(TEST_DIR, "../..");
const STYLES = readFileSync(resolve(SRC_DIR, "styles.css"), "utf8");
const CARD_PATH = resolve(SRC_DIR, "components/trade/mobile/mobile-position-card.tsx");
const CARD = readFileSync(CARD_PATH, "utf8");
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
		expect(declarations[0][1]).toBe("310px");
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
		expect(CARD).toMatch(/data-account-card\s+className=\{cn\("@container\/position-card /);
		const header = classConstant("MOBILE_POSITION_HEADER_GRID_CLASS").split(" ");
		const pnl = classConstant("MOBILE_POSITION_PNL_COLUMN_CLASS").split(" ");
		const base = (tokens: string[]) => tokens.filter((token) => !token.startsWith(ONE_ROW));
		const oneRow = (tokens: string[]) =>
			tokens.filter((token) => token.startsWith(ONE_ROW)).map((token) => token.slice(ONE_ROW.length));

		expect(base(header)).toEqual(
			expect.arrayContaining([
				"flex",
				"flex-wrap",
				"items-start",
				"gap-x-2.5",
				"gap-y-3.5",
				"ps-3.5",
				"pe-10",
				"[&>svg]:absolute",
				"[&>svg]:end-3.5",
				"[&>svg]:top-1/2",
				"[&>svg]:-translate-y-1/2",
			]),
		);
		expect(base(pnl)).toEqual(expect.arrayContaining(["basis-full", "ps-2.5"]));
		expect(oneRow(header)).toEqual(expect.arrayContaining(["gap-x-2", "pe-9.5"]));
		expect(oneRow(pnl)).toEqual(["basis-0", "grow-[1.25]", "ps-0"]);
		expect(CARD).toContain('data-position-column="pnl" className={MOBILE_POSITION_PNL_COLUMN_CLASS}');
	});

	/**
	 * docs/mobile-positions-one-row-spec.md C12: a row whose unbreakable segments do not fit wraps instead of
	 * overflowing the card. Each column is a flex item that never shrinks below its own min-content width
	 * (`min-w-min`) and starts from a zero basis, so the line breaks exactly when the columns' min-content widths
	 * plus the gaps exceed the card; the arrow sits outside the flow in the reserved inline-end padding, so it can
	 * neither be pushed out nor pushed into the last column.
	 */
	it("wraps a header row whose content does not fit, instead of letting a column leave the card", () => {
		const column = classConstant("MOBILE_POSITION_COLUMN_CLASS").split(" ");
		const pnl = classConstant("MOBILE_POSITION_PNL_COLUMN_CLASS").split(" ");
		const header = classConstant("MOBILE_POSITION_HEADER_GRID_CLASS").split(" ");

		expect(column).toEqual(["min-w-min", "basis-0", "grow"]);
		expect(pnl).toContain("min-w-min");
		// A positive allowlist: any other layout class on the header or the PNL column (an arbitrary property such as
		// `dark:[flex-wrap:nowrap]!` included) fails here before the long-data browser check runs.
		expect(header).toEqual([
			"flex",
			"flex-wrap",
			"items-start",
			"gap-x-2.5",
			"gap-y-3.5",
			"ps-3.5",
			"pe-10",
			"py-2.5",
			"[&>svg]:absolute",
			"[&>svg]:end-3.5",
			"[&>svg]:top-1/2",
			"[&>svg]:-translate-y-1/2",
			"@position-card-one-row/position-card:gap-x-2",
			"@position-card-one-row/position-card:pe-9.5",
		]);
		expect(pnl).toEqual([
			"flex",
			"min-w-min",
			"basis-full",
			"items-center",
			"gap-1",
			"ps-2.5",
			"@position-card-one-row/position-card:basis-0",
			"@position-card-one-row/position-card:grow-[1.25]",
			"@position-card-one-row/position-card:ps-0",
		]);
		expect(header).toContain("flex-wrap");
		expect(CARD).not.toMatch(/flex-nowrap|flex-wrap-reverse/);
		expect(header.filter((token) => /grid-cols|col-span|col-start|row-span|minmax\(/.test(token))).toEqual([]);
		expect(
			[...header, ...column, ...pnl].filter((token) =>
				/^(?:@[^:]+:)?(?:min-w-0|shrink|overflow-|truncate|text-ellipsis)/.test(token),
			),
		).toEqual([]);
		expect(CARD).toContain(
			'data-position-column="market" className={cn("flex items-center gap-[7px]", MOBILE_POSITION_COLUMN_CLASS)}',
		);
		expect(CARD).toContain('data-position-column="size" className={MOBILE_POSITION_COLUMN_CLASS}');
	});

	/**
	 * The allowlist above only holds if the rendered header and PNL column take the constants as they are. Read from
	 * the TypeScript syntax tree: the one `MobileDisclosureHeader` opening tag has no spread and binds `className` to
	 * the header constant itself (no `cn()`), the PNL column binds its constant the same way, each constant is a
	 * single string literal used exactly once, and `MobileDisclosureHeader` is imported under its own name from the
	 * expected module. Any form this test does not read fails it.
	 */
	it("binds the header and the PNL column to the class constants as they are", () => {
		const source = ts.createSourceFile(
			"mobile-position-card.tsx",
			CARD,
			ts.ScriptTarget.Latest,
			true,
			ts.ScriptKind.TSX,
		);
		const nodes: ts.Node[] = [];
		const collect = (node: ts.Node) => {
			nodes.push(node);
			node.forEachChild(collect);
		};
		collect(source);
		const openingTags = nodes.filter(
			(node): node is ts.JsxOpeningElement | ts.JsxSelfClosingElement =>
				ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node),
		);
		const attribute = (tag: ts.JsxOpeningElement | ts.JsxSelfClosingElement, name: string) =>
			tag.attributes.properties.filter(
				(property): property is ts.JsxAttribute =>
					ts.isJsxAttribute(property) && property.name.getText(source) === name,
			);
		const boundIdentifier = (tag: ts.JsxOpeningElement | ts.JsxSelfClosingElement) => {
			const classNames = attribute(tag, "className");
			if (classNames.length !== 1) return `${classNames.length} className attributes`;
			const initializer = classNames[0].initializer;
			if (!initializer || !ts.isJsxExpression(initializer) || !initializer.expression)
				return initializer?.getText(source);
			return ts.isIdentifier(initializer.expression)
				? initializer.expression.text
				: initializer.expression.getText(source);
		};

		const headers = openingTags.filter((tag) => tag.tagName.getText(source) === "MobileDisclosureHeader");
		expect(headers).toHaveLength(1);
		expect(headers[0].attributes.properties.filter(ts.isJsxSpreadAttribute)).toHaveLength(0);
		expect(headers[0].attributes.properties.every(ts.isJsxAttribute)).toBe(true);
		expect(boundIdentifier(headers[0])).toBe("MOBILE_POSITION_HEADER_GRID_CLASS");

		const pnlColumns = openingTags.filter((tag) =>
			attribute(tag, "data-position-column").some((property) => property.initializer?.getText(source) === '"pnl"'),
		);
		expect(pnlColumns).toHaveLength(1);
		expect(pnlColumns[0].attributes.properties.filter(ts.isJsxSpreadAttribute)).toHaveLength(0);
		expect(boundIdentifier(pnlColumns[0])).toBe("MOBILE_POSITION_PNL_COLUMN_CLASS");

		for (const name of ["MOBILE_POSITION_HEADER_GRID_CLASS", "MOBILE_POSITION_PNL_COLUMN_CLASS"]) {
			const declarations = nodes.filter(
				(node): node is ts.VariableDeclaration => ts.isVariableDeclaration(node) && node.name.getText(source) === name,
			);
			expect(declarations, name).toHaveLength(1);
			expect(
				declarations[0].initializer && ts.isStringLiteral(declarations[0].initializer),
				`${name} is one string literal`,
			).toBe(true);
			expect(
				nodes.filter((node) => ts.isIdentifier(node) && node.text === name),
				`${name}: declaration and one binding`,
			).toHaveLength(2);
		}

		const imports = nodes.filter(ts.isImportDeclaration).flatMap((declaration) => {
			const bindings = declaration.importClause?.namedBindings;
			const named = bindings && ts.isNamedImports(bindings) ? bindings.elements : [];
			const local = [
				...named.filter((element) => element.name.text === "MobileDisclosureHeader"),
				...(declaration.importClause?.name?.text === "MobileDisclosureHeader" ? [declaration.importClause] : []),
				...(bindings && ts.isNamespaceImport(bindings) && bindings.name.text === "MobileDisclosureHeader"
					? [bindings]
					: []),
			];
			return local.map((binding) => ({ binding, specifier: (declaration.moduleSpecifier as ts.StringLiteral).text }));
		});
		expect(imports).toHaveLength(1);
		const [{ binding, specifier }] = imports;
		expect(ts.isImportSpecifier(binding) && binding.propertyName === undefined, "named import under its own name").toBe(
			true,
		);
		const base = specifier.startsWith("@/")
			? resolve(SRC_DIR, specifier.slice(2))
			: resolve(dirname(CARD_PATH), specifier);
		expect(specifier.startsWith(".") || specifier.startsWith("@/"), `${specifier} is a project path`).toBe(true);
		const resolved = [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")].find((path) =>
			existsSync(path),
		);
		expect(resolved && relative(SRC_DIR, resolved)).toBe("components/trade/mobile/mobile-disclosure-header.tsx");
	});
});
