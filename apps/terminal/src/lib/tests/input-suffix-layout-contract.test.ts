import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "../..");

/**
 * `.claude/rules/style-ui-guide.md`, Input suffixes and funds-dialog states. A number field's suffix or Max
 * label takes part in layout: `NumberInput` measures it and writes the input's right padding itself. This
 * contract accepts one way of using the field and rejects everything it cannot classify (handbook §7):
 * - a field is an element whose tag resolves, through the file's own import declarations, to the export of
 *   `components/ui/number-input.tsx` or `components/ui/price-input.tsx`; a namespace import, a re-export or a
 *   run-time load of either module fails;
 * - such an element takes no `style` and no spread, its `className` / `suffixClassName` is a string literal or
 *   a `cn()` call of literals, `cond && literal` and `cond ? literal : literal`, and no class sets an inline-end
 *   or important padding (`pr-*`, `pe-*`, `!px-*`, `!p-*`, ...);
 * - `suffixOverflow` (which lets a suffix move below the value and so changes the field height) is a literal and
 *   appears only in the files listed below, none of which has a slider;
 * - a bare input with a fixed inline-end padding never sits beside an absolutely positioned sibling.
 * Exceptions carry a reason and an exact count; an unused one fails.
 */
const FIELD_MODULES = new Map([
	["components/ui/number-input.tsx", "NumberInput"],
	["components/ui/price-input.tsx", "PriceInput"],
]);

const SPREAD_EXCEPTIONS: ReadonlyArray<{ file: string; count: number; reason: string }> = [
	{
		file: "components/ui/price-input.tsx",
		count: 1,
		reason: "PriceInput is the field wrapper itself; its callers are checked as fields",
	},
	{
		file: "components/trade/mobile/mobile-trade-price-field.tsx",
		count: 1,
		reason: "the phone price field forwards its own props and passes onMidClick={undefined}, so it renders no suffix",
	},
];

const SUFFIX_OVERFLOW_STACK: ReadonlyArray<{ file: string; count: number; reason: string }> = [
	{
		file: "components/trade/tradebox/deposit/withdraw-form.tsx",
		count: 1,
		reason: "the Withdraw Max label carries a balance and must stay whole; the form has no slider",
	},
];

const BARE_EXCEPTIONS: ReadonlyArray<{ file: string; count: number; reason: string }> = [
	{
		file: "components/trade/tradebox/bridge/amount-entry-screen.tsx",
		count: 1,
		reason:
			"the amount input and its $ sign take their size class from bridge-usd-input-size (text-4xl/xl/lg); neither is absolutely positioned, and account-actions.pw.ts measures the whole amount inside the input",
	},
];

const FIXED_END_PADDING =
	/(^|[\s:])(!?(pr|pe)-\S+|!(px|p)-\S+|(px|p)-\S+!|!?\[padding(-right|-inline-end|-inline|-x)?:[^\]]*\]!?)(?=\s|$)/u;

interface Finding {
	file: string;
	kind:
		| "spread"
		| "style"
		| "unclassifiable"
		| "padding"
		| "namespace"
		| "reexport"
		| "dynamic"
		| "stack"
		| "bare"
		| "indirect";
	detail: string;
}

function listSources(directory: string): string[] {
	return readdirSync(directory).flatMap((entry) => {
		const path = join(directory, entry);
		if (statSync(path).isDirectory()) return entry === "tests" || entry === "__tests__" ? [] : listSources(path);
		return /\.(ts|tsx)$/u.test(path) && !/\.test\.tsx?$/u.test(path) ? [path] : [];
	});
}

function resolveModule(fromFile: string, specifier: string): string | null {
	let base: string;
	if (specifier.startsWith("@/")) base = join(SRC, specifier.slice(2));
	else if (specifier.startsWith(".")) base = resolve(dirname(fromFile), specifier);
	else return null;
	for (const candidate of [base, `${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")]) {
		if (existsSync(candidate) && statSync(candidate).isFile()) return relative(SRC, candidate);
	}
	return relative(SRC, base);
}

function findConstInitializer(name: ts.Identifier): ts.Expression | null {
	const declarations: ts.VariableDeclaration[] = [];
	const visit = (node: ts.Node) => {
		if (
			ts.isVariableDeclaration(node) &&
			ts.isIdentifier(node.name) &&
			node.name.text === name.text &&
			ts.isVariableDeclarationList(node.parent) &&
			(node.parent.flags & ts.NodeFlags.Const) !== 0
		) {
			declarations.push(node);
		}
		ts.forEachChild(node, visit);
	};
	visit(name.getSourceFile());
	return declarations.length === 1 ? (declarations[0].initializer ?? null) : null;
}

function classLiterals(expression: ts.Expression, depth = 0): string[] | null {
	if (depth > 4) return null;
	if (ts.isIdentifier(expression)) {
		const initializer = findConstInitializer(expression);
		return initializer ? classLiterals(initializer, depth + 1) : null;
	}
	if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return [expression.text];
	if (ts.isParenthesizedExpression(expression)) return classLiterals(expression.expression, depth);
	if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
		return classLiterals(expression.right, depth);
	}
	if (ts.isConditionalExpression(expression)) {
		const whenTrue = classLiterals(expression.whenTrue, depth);
		const whenFalse = classLiterals(expression.whenFalse, depth);
		return whenTrue && whenFalse ? [...whenTrue, ...whenFalse] : null;
	}
	if (
		ts.isCallExpression(expression) &&
		ts.isIdentifier(expression.expression) &&
		expression.expression.text === "cn"
	) {
		const parts: string[] = [];
		for (const argument of expression.arguments) {
			const literals = classLiterals(argument, depth);
			if (!literals) return null;
			parts.push(...literals);
		}
		return parts;
	}
	return null;
}

function attributeExpression(attribute: ts.JsxAttribute): ts.Expression | null {
	const initializer = attribute.initializer;
	if (!initializer) return null;
	if (ts.isStringLiteral(initializer)) return initializer;
	if (ts.isJsxExpression(initializer) && initializer.expression) return initializer.expression;
	return null;
}

function attributeName(attribute: ts.JsxAttribute): string {
	return ts.isIdentifier(attribute.name) ? attribute.name.text : attribute.name.getText();
}

function readClass(attribute: ts.JsxAttribute): string[] | null {
	const expression = attributeExpression(attribute);
	return expression ? classLiterals(expression) : null;
}

function scanSource(file: string, source: string): Finding[] {
	const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
	const absolute = join(SRC, file);
	const fieldNames = new Map<string, string>();
	const findings: Finding[] = [];

	for (const statement of sourceFile.statements) {
		if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
			const target = resolveModule(absolute, statement.moduleSpecifier.text);
			const exportName = target ? FIELD_MODULES.get(target) : undefined;
			if (!exportName) continue;
			const bindings = statement.importClause?.namedBindings;
			if (bindings && ts.isNamespaceImport(bindings)) {
				findings.push({ file, kind: "namespace", detail: statement.getText() });
			}
			if (statement.importClause?.name) findings.push({ file, kind: "namespace", detail: statement.getText() });
			if (bindings && ts.isNamedImports(bindings)) {
				for (const element of bindings.elements) {
					if ((element.propertyName ?? element.name).text === exportName) fieldNames.set(element.name.text, exportName);
				}
			}
		}
		if (
			ts.isExportDeclaration(statement) &&
			statement.moduleSpecifier &&
			ts.isStringLiteral(statement.moduleSpecifier)
		) {
			const target = resolveModule(absolute, statement.moduleSpecifier.text);
			if (target && FIELD_MODULES.has(target)) findings.push({ file, kind: "reexport", detail: statement.getText() });
		}
	}

	function visit(node: ts.Node) {
		if (ts.isIdentifier(node) && fieldNames.has(node.text)) {
			const parent = node.parent;
			const isImport = ts.isImportSpecifier(parent) || ts.isTypeQueryNode(parent);
			const isTag =
				(ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent) || ts.isJsxClosingElement(parent)) &&
				parent.tagName === node;
			if (!isImport && !isTag) findings.push({ file, kind: "indirect", detail: parent.getText() });
		}
		if (
			ts.isCallExpression(node) &&
			(node.expression.kind === ts.SyntaxKind.ImportKeyword ||
				(ts.isIdentifier(node.expression) && node.expression.text === "require"))
		) {
			const [argument] = node.arguments;
			if (!argument || !ts.isStringLiteral(argument)) {
				findings.push({ file, kind: "dynamic", detail: node.getText() });
			} else {
				const target = resolveModule(absolute, argument.text);
				if (target && FIELD_MODULES.has(target)) findings.push({ file, kind: "dynamic", detail: node.getText() });
			}
		}
		if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
			const tag = node.tagName.getText();
			const attributes = node.attributes.properties;
			const fieldExport = fieldNames.get(tag);
			if (fieldExport) {
				const hasTrailing =
					fieldExport === "PriceInput" ||
					attributes.some(
						(attribute) => ts.isJsxAttribute(attribute) && ["suffix", "maxLabel"].includes(attributeName(attribute)),
					);
				for (const attribute of attributes) {
					if (ts.isJsxSpreadAttribute(attribute)) {
						findings.push({ file, kind: "spread", detail: attribute.getText() });
						continue;
					}
					const name = attributeName(attribute);
					if (name === "style") findings.push({ file, kind: "style", detail: attribute.getText() });
					if (hasTrailing && (name === "className" || name === "suffixClassName")) {
						const literals = readClass(attribute);
						if (!literals) findings.push({ file, kind: "unclassifiable", detail: attribute.getText() });
						else if (literals.some((literal) => FIXED_END_PADDING.test(literal))) {
							findings.push({ file, kind: "padding", detail: attribute.getText() });
						}
					}
					if (name === "suffixOverflow") {
						const expression = attributeExpression(attribute);
						const literal = expression && ts.isStringLiteral(expression) ? expression.text : null;
						if (literal !== "clip") {
							findings.push({
								file,
								kind: literal === "stack" ? "stack" : "unclassifiable",
								detail: attribute.getText(),
							});
						}
					}
				}
			}
			if (tag === "input" || tag === "BaseInput" || tag === "TextInput") {
				const classAttribute = attributes.find(
					(attribute): attribute is ts.JsxAttribute =>
						ts.isJsxAttribute(attribute) && attributeName(attribute) === "className",
				);
				const literals = classAttribute ? readClass(classAttribute) : [];
				const self = ts.isJsxSelfClosingElement(node) ? node : node.parent;
				const parent = self.parent;
				if (
					(literals === null || literals.some((literal) => FIXED_END_PADDING.test(literal))) &&
					parent &&
					ts.isJsxElement(parent)
				) {
					const siblings = parent.children.filter(
						(child): child is ts.JsxElement | ts.JsxSelfClosingElement =>
							(ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) && child !== self,
					);
					const absoluteSibling = siblings.some((child) => {
						const opening = ts.isJsxElement(child) ? child.openingElement : child;
						const siblingClass = opening.attributes.properties.find(
							(attribute): attribute is ts.JsxAttribute =>
								ts.isJsxAttribute(attribute) && attributeName(attribute) === "className",
						);
						const siblingLiterals = siblingClass ? readClass(siblingClass) : [];
						return siblingLiterals === null || siblingLiterals.some((literal) => /(^|\s)absolute(\s|$)/u.test(literal));
					});
					if (absoluteSibling) findings.push({ file, kind: "bare", detail: node.getText() });
				}
			}
		}
		ts.forEachChild(node, visit);
	}
	visit(sourceFile);
	return findings;
}

function count(findings: Finding[], kind: Finding["kind"]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const finding of findings) if (finding.kind === kind) counts[finding.file] = (counts[finding.file] ?? 0) + 1;
	return counts;
}

function expected(entries: ReadonlyArray<{ file: string; count: number }>): Record<string, number> {
	return Object.fromEntries(entries.map((entry) => [entry.file, entry.count]));
}

describe("input suffix layout contract", () => {
	const findings = listSources(SRC).flatMap((path) => scanSource(relative(SRC, path), readFileSync(path, "utf8")));

	it("finds the fields it guards", () => {
		const callers = listSources(SRC).filter((path) => {
			const source = readFileSync(path, "utf8");
			return /from "(@\/components\/ui|\.)\/(number|price)-input"/u.test(source);
		});
		expect(callers.length).toBeGreaterThan(15);
	});

	it("rejects inline styles, spreads, unclassifiable classes and fixed inline-end padding on number fields", () => {
		expect(count(findings, "style")).toEqual({});
		expect(count(findings, "unclassifiable")).toEqual({});
		expect(count(findings, "padding")).toEqual({});
		expect(count(findings, "spread")).toEqual(expected(SPREAD_EXCEPTIONS));
	});

	it("loads the field modules only through named static imports and renders them only as direct JSX tags", () => {
		expect(count(findings, "indirect")).toEqual({});
		expect(count(findings, "namespace")).toEqual({});
		expect(count(findings, "reexport")).toEqual({});
		expect(count(findings, "dynamic")).toEqual({});
	});

	it("lets a suffix stack below the value only where it is registered", () => {
		expect(count(findings, "stack")).toEqual(expected(SUFFIX_OVERFLOW_STACK));
	});

	it("keeps bare inputs with a fixed inline-end padding away from absolutely positioned siblings", () => {
		expect(count(findings, "bare")).toEqual(expected(BARE_EXCEPTIONS));
	});

	it.each([
		["a direct padding", '<NumberInput suffix="%" className="px-2.5 pr-0" />', "padding"],
		["a cn() argument", '<NumberInput maxLabel={m} className={cn("px-3", open && "pe-[19px]")} />', "padding"],
		["an important side padding", '<NumberInput suffix="%" className="!px-3" />', "padding"],
		["an inline style", "<NumberInput suffix={s} style={{ paddingRight: 74 }} />", "style"],
		["an unresolved class name", '<NumberInput suffix={s} className={cn(PADDED, "h-11")} />', "unclassifiable"],
		["a class read from props", "<NumberInput suffix={s} className={props.inputClass} />", "unclassifiable"],
		["a spread", "<NumberInput {...fieldProps} />", "spread"],
		["a computed suffixOverflow", "<NumberInput suffix={s} suffixOverflow={mode} />", "unclassifiable"],
		["an unregistered stack", '<NumberInput suffix={s} suffixOverflow="stack" />', "stack"],
		["an arbitrary padding property", '<NumberInput suffix={s} className="h-11 [padding-right:0px]!" />', "padding"],
		[
			"an important arbitrary inline-end padding",
			'<NumberInput suffix={s} className="![padding-inline-end:4px]" />',
			"padding",
		],
		["an important suffix padding", '<NumberInput suffix={s} className="px-0!" />', "padding"],
		["a local alias of the component", "<div>{[NumberInput].map((Field) => <Field suffix={s} />)}</div>", "indirect"],
	])("rejects %s", (_name, element, kind) => {
		const source = `import { NumberInput } from "@/components/ui/number-input";\nexport const x = ${element};`;
		expect(scanSource("components/sample.tsx", source).map((finding) => finding.kind)).toContain(kind);
	});

	it.each([
		[
			"an import alias",
			'import { NumberInput as Field } from "@/components/ui/number-input";',
			"<Field style={{ paddingRight: 74 }} />",
			"style",
		],
		[
			"a relative import",
			'import { NumberInput } from "../ui/number-input";',
			'<NumberInput suffix="%" className="pr-12" />',
			"padding",
		],
		[
			"the price wrapper",
			'import { PriceInput as Price } from "@/components/ui/price-input";',
			'<Price className="pe-8" />',
			"padding",
		],
		[
			"a namespace import",
			'import * as Fields from "@/components/ui/number-input";',
			"<Fields.NumberInput />",
			"namespace",
		],
		["a re-export", 'export { NumberInput } from "@/components/ui/number-input";', "null", "reexport"],
		["a run-time load", "", 'import("@/components/ui/number-input")', "dynamic"],
		["a computed run-time load", "", "import(name)", "dynamic"],
		[
			"a bare input beside an absolute suffix",
			"",
			'<div><input className="pr-[124px]" /><span className="absolute right-2">USDC</span></div>',
			"bare",
		],
	])("rejects %s", (_name, header, element, kind) => {
		const source = `${header}\nexport const x = ${element};`;
		expect(scanSource("components/trade/sample.tsx", source).map((finding) => finding.kind)).toContain(kind);
	});

	it("follows a same-file constant to its literal", () => {
		const source = [
			'import { NumberInput } from "@/components/ui/number-input";',
			'const PADDED = "h-11 pr-[74px]";',
			"export const x = <NumberInput suffix={s} className={cn(PADDED)} />;",
		].join("\n");
		expect(scanSource("components/sample.tsx", source).map((finding) => finding.kind)).toEqual(["padding"]);
	});

	it("rejects a bare input whose class it cannot read beside an absolutely positioned sibling", () => {
		const source =
			'export const x = <div><input className={padded} /><span className="absolute right-2">USD</span></div>;';
		expect(scanSource("components/trade/sample.tsx", source).map((finding) => finding.kind)).toEqual(["bare"]);
	});

	it("accepts an explicit default overflow", () => {
		const source =
			'import { NumberInput } from "@/components/ui/number-input";\nexport const x = <NumberInput suffix="%" suffixOverflow="clip" className="h-11" />;';
		expect(scanSource("components/sample.tsx", source)).toEqual([]);
	});

	it("accepts the one supported form", () => {
		const source =
			'import { NumberInput } from "@/components/ui/number-input";\nexport const x = <NumberInput suffix="%" className={cn("h-11 px-2.5", invalid && "border-error")} suffixClassName="right-2.5" />;';
		expect(scanSource("components/sample.tsx", source)).toEqual([]);
	});
});
