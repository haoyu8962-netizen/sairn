import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC_DIR = resolve(__dirname, "../..");
const FORMAT_MODULE = resolve(SRC_DIR, "lib/format.ts");
const RAW_INTL_PATTERN = /\.toLocale(?:String|TimeString|DateString)\(|\bIntl\.[A-Z][A-Za-z]+\(/g;
// The external change handler of these components receives NumberInput's normalized event.
const NORMALIZING_COMPONENTS = new Set([
	"components/ui/number-input.tsx#NumberInput",
	"components/ui/price-input.tsx#PriceInput",
	"components/trade/mobile/mobile-trade-price-field.tsx#MobileTradePriceField",
]);
const NORMALIZERS = new Set([
	"lib/format.ts#normalizeDecimalInput",
	"components/ui/decimal-input-event.ts#normalizeDecimalInputEvent",
]);
const EXPECTED_VIOLATIONS = [
	// Geometry fallback only. The production callers supply their own input (trade-form-views.test.tsx).
	"components/trade/tradebox/trade-input-frame-view.tsx:47 <input>",
];

describe("locale format contract", () => {
	it("keeps every Intl formatter inside lib/format.ts", () => {
		const violations: string[] = [];

		for (const filePath of findSourceFiles(SRC_DIR)) {
			if (filePath === FORMAT_MODULE) continue;
			const source = readFileSync(filePath, "utf8");
			for (const match of source.matchAll(RAW_INTL_PATTERN)) {
				violations.push(`${relative(SRC_DIR, filePath)}:${lineOf(source, match.index)} ${match[0]}`);
			}
		}

		expect(violations).toEqual([]);
	});

	it("normalizes the typed decimal sign on every bare decimal input", () => {
		const violations: string[] = [];

		for (const filePath of findSourceFiles(SRC_DIR)) {
			const relativePath = relative(SRC_DIR, filePath);
			if (!filePath.endsWith(".tsx")) continue;
			const source = readFileSync(filePath, "utf8");
			for (const { line, tag } of findDecimalInputViolations(source, relativePath)) {
				violations.push(`${relativePath}:${line} <${tag}>`);
			}
		}

		expect(violations).toEqual(EXPECTED_VIOLATIONS);
	});
});

const EVENT_IMPORT = 'import { normalizeDecimalInputEvent } from "@/components/ui/decimal-input-event";';

describe("decimal input contract checker", () => {
	it("reports the raw handler in a ComponentProps spread", () => {
		const source = `import type { ComponentProps } from "react";

const field: ComponentProps<"input"> = {
  inputMode: "decimal",
  onChange: e => save(e.target.value),
};

<input {...field} />`;
		expect(findDecimalInputViolations(source, "form.tsx")).toEqual([{ line: 8, tag: "input" }]);
	});

	it("allows a raw handler for a numeric mode const", () => {
		const source = 'const mode = "numeric" as const; <input inputMode={mode} onChange={raw} />';
		expect(findDecimalInputViolations(source, "form.tsx")).toEqual([]);
	});

	it.each<[string, string, number[]]>([
		[
			"inline normalization",
			'<input inputMode="decimal" onChange={e => setX(normalizeDecimalInputEvent(e).target.value)} />',
			[],
		],
		[
			"JSX and local object spreads in source order",
			`import type { ComponentProps } from "react";
const raw: ComponentProps<"input"> = { inputMode: "decimal", onChange: e => save(e.target.value) };
const safe = { ...raw, onChange: e => save(normalizeDecimalInputEvent(e).target.value) };
const field = safe;
const form = <>
<input {...raw} {...field} />
<input {...field} {...raw} />
<input {...raw} inputMode="numeric" />
<input inputMode="numeric" {...raw} />
</>;`,
			[8, 10],
		],
		["raw value", '<input inputMode="decimal" onChange={e => setX(e.target.value)} />', [2]],
		[
			"one raw sibling",
			`<>
<input inputMode="decimal" onChange={e => setX(normalizeDecimalInputEvent(e).target.value)} />
<input inputMode="decimal" onChange={e => setY(e.target.value)} />
</>`,
			[4],
		],
		[
			"named declaration",
			`function change(e) { setX(normalizeDecimalInputEvent(e).target.value) }
<input inputMode="decimal" onChange={change} />`,
			[],
		],
		[
			"named arrow",
			`const change = e => setX(normalizeDecimalInputEvent(e).target.value);
<input inputMode="decimal" onChange={change} />`,
			[],
		],
		[
			"shadowed handler",
			`function change(e) { normalizeDecimalInputEvent(e) }
function Form({change}) { return <input inputMode="decimal" onChange={change} /> }`,
			[3],
		],
		[
			"different handler",
			`function change(e) { setX(e.target.value) }
<input inputMode="decimal" onBlur={e => normalizeDecimalInputEvent(e)} onChange={change} />`,
			[3],
		],
		[
			"imported handler",
			`import { change } from "./other";
<input inputMode="decimal" onChange={change} />`,
			[3],
		],
		[
			"nested function",
			'<input inputMode="decimal" onChange={e => { function unused() { normalizeDecimalInputEvent(e) } setX(e.target.value) }} />',
			[2],
		],
		["conditional mode", '<input inputMode={allowDecimals ? "decimal" : "numeric"} onChange={props.change} />', [2]],
		["forwarded mode", "<input inputMode={props.inputMode} onChange={props.change} />", [2]],
		["numeric mode", '<input inputMode="numeric" onChange={props.change} />', []],
		[
			"string helper in onInput",
			`import { normalizeDecimalInput as decimal } from "@/lib/format";
<input inputMode={'decimal'} onInput={e => setX(decimal(e.target.value))} />`,
			[],
		],
		[
			"raw onChange next to normalized onInput",
			'<input inputMode="decimal" onInput={e => normalizeDecimalInputEvent(e)} onChange={props.change} />',
			[2],
		],
		[
			"onInput side effect alongside change",
			'<input inputMode="decimal" onInput={clearMaxSelection} onChange={e => normalizeDecimalInputEvent(e)} />',
			[],
		],
		[
			"typed spread props",
			'function Field(props: {inputMode: "decimal", onChange: Handler}) { return <input {...props} /> }',
			[2],
		],
		[
			"spread props",
			`const props = {inputMode: "decimal", onChange: e => setX(e.target.value)};
<input {...props} />`,
			[3],
		],
		[
			"shorthand handler",
			`const onChange = e => normalizeDecimalInputEvent(e);
<input {...{inputMode: "decimal", onChange}} />`,
			[],
		],
		["known spread handler", '<input {...{inputMode: "decimal", onChange: e => normalizeDecimalInputEvent(e)}} />', []],
		["opaque override", '<input inputMode="decimal" onChange={e => normalizeDecimalInputEvent(e)} {...props} />', [2]],
		[
			"unresolved import resembling a source path",
			`import { normalizeDecimalInput as normalize } from "lib/format";
<input inputMode="decimal" onChange={e => setX(normalize(e.target.value))} />`,
			[3],
		],
		[
			"shadowed normalizer",
			'function Field({normalizeDecimalInputEvent}) { return <input inputMode="decimal" onChange={e => normalizeDecimalInputEvent(e)} /> }',
			[2],
		],
		[
			"unrelated component named NumberInput",
			'const NumberInput = other; <NumberInput inputMode="decimal" onChange={props.change} />',
			[2],
		],
	])("checks %s", (_case, source, lines) => {
		const violations = findDecimalInputViolations(`${EVENT_IMPORT}\n${source}`, "form.tsx");
		expect(violations.map(({ line }) => line)).toEqual(lines);
	});
});

function findDecimalInputViolations(source: string, relativePath: string) {
	if (!source.includes("inputMode")) return [];
	const path = resolve(SRC_DIR, relativePath);
	const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
	// Bind local names with their lexical scope without loading the app or its dependency tree.
	const options: ts.CompilerOptions = { noResolve: true, noLib: true, types: [], jsx: ts.JsxEmit.Preserve };
	const host = ts.createCompilerHost(options);
	host.getSourceFile = (filename) => (filename === path ? file : undefined);
	const checker = ts.createProgram([path], options, host).getTypeChecker();
	const violations: { line: number; tag: string }[] = [];

	function visit(node: ts.Node) {
		if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
			const mode = attributeValue(node.attributes, "inputMode", checker);
			if (
				mode !== undefined &&
				(!mode || canBeDecimal(mode, checker)) &&
				!NORMALIZING_COMPONENTS.has(importedName(node.tagName, checker))
			) {
				const change = attributeValue(node.attributes, "onChange", checker);
				const handler = change === undefined ? attributeValue(node.attributes, "onInput", checker) : change;
				if (!handler || !handlerNormalizes(handler, checker)) {
					const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
					violations.push({ line: line + 1, tag: node.tagName.getText(file) });
				}
			}
		}
		ts.forEachChild(node, visit);
	}
	visit(file);
	return violations;
}

function localInitializer(expression: ts.Expression, checker: ts.TypeChecker): ts.Expression {
	const seen = new Set<ts.Expression>();
	while (!seen.has(expression)) {
		seen.add(expression);
		if (
			ts.isParenthesizedExpression(expression) ||
			ts.isAsExpression(expression) ||
			ts.isSatisfiesExpression(expression)
		) {
			expression = expression.expression;
			continue;
		}
		if (!ts.isIdentifier(expression)) break;
		const symbol = ts.isShorthandPropertyAssignment(expression.parent)
			? checker.getShorthandAssignmentValueSymbol(expression.parent)
			: checker.getSymbolAtLocation(expression);
		const declaration = symbol?.valueDeclaration;
		if (
			!declaration ||
			!ts.isVariableDeclaration(declaration) ||
			!(declaration.parent.flags & ts.NodeFlags.Const) ||
			!declaration.initializer
		)
			break;
		expression = declaration.initializer;
	}
	return expression;
}

function canBeDecimal(mode: ts.Expression, checker: ts.TypeChecker): boolean {
	const initializer = localInitializer(mode, checker);
	if (ts.isStringLiteralLike(initializer)) return initializer.text === "decimal";
	const type = checker.getTypeAtLocation(initializer);
	const alternatives = type.isUnion() ? type.types : [type];
	return alternatives.some((alternative) => !alternative.isStringLiteral() || alternative.value === "decimal");
}

function attributeValue(
	attributes: ts.JsxAttributes,
	name: string,
	checker: ts.TypeChecker,
): ts.Expression | null | undefined {
	let value: ts.Expression | null | undefined;
	for (const prop of attributes.properties) {
		if (ts.isJsxAttribute(prop)) {
			if (prop.name.getText() === name) {
				const init = prop.initializer;
				value = (init && ts.isJsxExpression(init) ? init.expression : init) ?? null;
			}
			continue;
		}
		value = spreadValue(prop.expression, name, checker, value, new Set());
	}
	return value;
}

function spreadValue(
	expression: ts.Expression,
	name: string,
	checker: ts.TypeChecker,
	value: ts.Expression | null | undefined,
	visiting: Set<ts.ObjectLiteralExpression>,
): ts.Expression | null | undefined {
	const initializer = localInitializer(expression, checker);
	if (ts.isObjectLiteralExpression(initializer)) {
		if (visiting.has(initializer)) return null;
		visiting.add(initializer);
		for (const member of initializer.properties) {
			if (ts.isSpreadAssignment(member)) {
				value = spreadValue(member.expression, name, checker, value, visiting);
				continue;
			}
			const key = ts.isComputedPropertyName(member.name)
				? localInitializer(member.name.expression, checker)
				: member.name;
			if (ts.isComputedPropertyName(member.name) && !ts.isStringLiteralLike(key)) {
				if (value !== undefined) value = null;
				continue;
			}
			if (!(ts.isIdentifier(key) || ts.isStringLiteralLike(key)) || key.text !== name) continue;
			if (ts.isPropertyAssignment(member)) value = member.initializer;
			else if (ts.isShorthandPropertyAssignment(member)) value = member.name;
			else value = null;
		}
		visiting.delete(initializer);
		return value;
	}
	const spread = checker.getTypeAtLocation(expression);
	const declaration = spread.getProperty(name)?.valueDeclaration;
	if (declaration && ts.isPropertyAssignment(declaration)) {
		value = declaration.initializer;
	} else if (declaration && ts.isShorthandPropertyAssignment(declaration)) {
		value = declaration.name;
	} else if (declaration || (value !== undefined && spread.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))) {
		if (!restExcludes(expression, name, checker)) value = null;
	}
	return value;
}

// NumberInput spreads its remaining props after onChange, having already destructured onChange out.
function restExcludes(expression: ts.Expression, name: string, checker: ts.TypeChecker): boolean {
	const rest = checker.getSymbolAtLocation(expression)?.valueDeclaration;
	if (!rest || !ts.isBindingElement(rest) || !rest.dotDotDotToken || !ts.isObjectBindingPattern(rest.parent))
		return false;
	return rest.parent.elements.some(
		(binding) => !binding.dotDotDotToken && (binding.propertyName ?? binding.name).getText() === name,
	);
}

function importedName(reference: ts.Node, checker: ts.TypeChecker): string {
	const declaration = checker.getSymbolAtLocation(reference)?.declarations?.[0];
	if (!declaration || !ts.isImportSpecifier(declaration)) return "";
	const specifier = declaration.parent.parent.parent.moduleSpecifier;
	if (!ts.isStringLiteral(specifier)) return "";
	const name = (declaration.propertyName ?? declaration.name).text;
	if (specifier.text === "react") return `react#${name}`;
	const { resolvedModule } = ts.resolveModuleName(
		specifier.text,
		reference.getSourceFile().fileName,
		{
			moduleResolution: ts.ModuleResolutionKind.Bundler,
			paths: { "@/*": [resolve(SRC_DIR, "*")] },
		},
		ts.sys,
	);
	return resolvedModule ? `${relative(SRC_DIR, resolvedModule.resolvedFileName)}#${name}` : "";
}

function handlerNormalizes(handler: ts.Expression, checker: ts.TypeChecker): boolean {
	let body: ts.Node | undefined;
	let callback: ts.Expression | undefined = handler;
	if (ts.isIdentifier(handler)) {
		const symbol = checker.getSymbolAtLocation(handler);
		let declaration = symbol?.valueDeclaration;
		if (declaration && ts.isShorthandPropertyAssignment(declaration)) {
			declaration = checker.getShorthandAssignmentValueSymbol(declaration)?.valueDeclaration;
		}
		if (declaration && ts.isFunctionDeclaration(declaration)) body = declaration.body;
		callback =
			declaration && ts.isVariableDeclaration(declaration) && declaration.parent.flags & ts.NodeFlags.Const
				? declaration.initializer
				: undefined;
	}
	if (callback && ts.isCallExpression(callback) && importedName(callback.expression, checker) === "react#useCallback") {
		callback = callback.arguments[0];
	}
	if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) body = callback.body;

	function callsNormalizer(node: ts.Node): boolean {
		if (ts.isFunctionLike(node)) return false;
		if (ts.isCallExpression(node) && NORMALIZERS.has(importedName(node.expression, checker))) return true;
		return ts.forEachChild(node, (child) => callsNormalizer(child) || undefined) ?? false;
	}
	return !!body && callsNormalizer(body);
}

function lineOf(source: string, index: number): number {
	return source.slice(0, index).split("\n").length;
}

function findSourceFiles(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const entryPath = resolve(directory, entry.name);
		if (entry.isDirectory()) {
			return entry.name === "tests" || entry.name === "__tests__" ? [] : findSourceFiles(entryPath);
		}
		if (!/\.(ts|tsx)$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name) || entry.name.endsWith(".d.ts")) return [];
		return [entryPath];
	});
}
