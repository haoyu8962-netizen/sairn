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

	it.each([
		'const field: ComponentProps<"input"> = extra; return <input {...field} />;',
		'return <input {...(extra as ComponentProps<"input">)} />;',
		"const field = extra as Partial<typeof extra>; return <input {...field} />;",
	])("reports decimal props behind an opaque type: %s", (body) => {
		const source = `import type { ComponentProps } from "react";
function Field(extra: { inputMode: "decimal"; onChange: Handler }) {
	${body}
}`;
		expect(findDecimalInputViolations(source, "form.tsx")).toEqual([{ line: 3, tag: "input" }]);
	});

	it("preserves the handler excluded from an aliased rest spread", () => {
		const source = `${EVENT_IMPORT}
import type { ComponentProps } from "react";
function Field({ onChange, ...rest }: ComponentProps<"input">) {
	const passthrough = rest;
	return <input inputMode="decimal" onChange={e => normalizeDecimalInputEvent(e)} {...passthrough} />;
}`;
		expect(findDecimalInputViolations(source, "form.tsx")).toEqual([]);
	});

	it("keeps the explicit decimal type of an otherwise unknown spread", () => {
		const source = `function Field(extra: any) {
	const field: { inputMode: "decimal"; onChange: Handler } = extra;
	return <input {...field} />;
}`;
		expect(findDecimalInputViolations(source, "form.tsx")).toEqual([{ line: 3, tag: "input" }]);
	});

	it.each([
		[
			"ternary introduces decimal",
			'<input {...(flag ? {inputMode: "decimal", onChange: e => setX(e.target.value)} : {className: "a"})} />',
		],
		["AND introduces decimal", '<input {...(flag && {inputMode: "decimal"})} onChange={e => setX(e.target.value)} />'],
		[
			"ternary overrides change",
			'<input inputMode="decimal" onChange={e => normalizeDecimalInputEvent(e)} {...(flag ? {onChange: e => setX(e.target.value)} : {className: "a"})} />',
		],
		[
			"AND overrides change",
			'<input inputMode="decimal" onChange={e => normalizeDecimalInputEvent(e)} {...(flag && {onChange: e => setX(e.target.value)})} />',
		],
		["OR introduces decimal", '<input {...(flag || {inputMode: "decimal", onChange: raw})} />'],
		["nullish fallback introduces decimal", '<input {...(extra ?? {inputMode: "decimal", onChange: raw})} />'],
		["typed union introduces decimal", "<input {...extra} />"],
		[
			"typed union overrides change",
			'<input inputMode="decimal" onChange={e => normalizeDecimalInputEvent(e)} {...extra} />',
		],
	])("conditional spread: %s", (_name, element) => {
		const source = `${EVENT_IMPORT}
function Field(flag: boolean, extra: {inputMode: "decimal"; onChange: Handler} | {className: string} | undefined) {
	return ${element};
}`;
		expect(findDecimalInputViolations(source, "form.tsx")).toEqual([{ line: 3, tag: "input" }]);
	});

	it.each([
		[
			"const aliases",
			'const normalize = e => setX(normalizeDecimalInputEvent(e).target.value); const onChange = normalize; <input inputMode="decimal" onChange={onChange} />',
		],
		[
			"satisfies",
			'const onChange = ((e) => setX(normalizeDecimalInputEvent(e).target.value)) satisfies Handler; <input inputMode="decimal" onChange={onChange} />',
		],
		[
			"as and parentheses",
			'<input inputMode="decimal" onChange={(((e) => setX(normalizeDecimalInputEvent(e).target.value)) as Handler)} />',
		],
		[
			"object method",
			'import type { ComponentProps } from "react"; const field: ComponentProps<"input"> = {inputMode: "decimal", onChange(e) { setX(normalizeDecimalInputEvent(e).target.value) }}; <input {...field} />',
		],
	])("normalized handler: %s", (_name, source) => {
		expect(findDecimalInputViolations(`${EVENT_IMPORT}\n${source}`, "form.tsx")).toEqual([]);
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
		[
			"decimal and numeric branches keep their own handlers",
			`const field = flag ? { inputMode: "decimal", onInput: e => normalizeDecimalInputEvent(e) } : { inputMode: "numeric", onChange: raw };
<input {...field} />`,
			[],
		],
		[
			"a later explicit change handler fixes either branch",
			'<input inputMode="decimal" {...(flag && {onChange: raw})} onChange={e => normalizeDecimalInputEvent(e)} />',
			[],
		],
		[
			"nullish and OR fallbacks supply the missing handler",
			`const safe = { onChange: e => normalizeDecimalInputEvent(e) };
const maybe = flag ? safe : undefined;
const inputs = <><input inputMode="decimal" {...(maybe ?? safe)} /><input inputMode="decimal" {...(maybe || safe)} /></>;`,
			[],
		],
		[
			"typed numeric-only branch",
			'function Field(props: {inputMode: "numeric"; onChange: Handler} | {className: string}) { return <input {...props} /> }',
			[],
		],
		["raw object method", '<input {...{inputMode: "decimal", onChange(e) { save(e.target.value) }}} />', [2]],
		["conditional mode", '<input inputMode={allowDecimals ? "decimal" : "numeric"} onChange={props.change} />', [2]],
		["forwarded mode", "<input inputMode={props.inputMode} onChange={props.change} />", [2]],
		[
			"numeric or omitted mode",
			'function Field(flag: boolean) { return <input inputMode={flag ? "numeric" : undefined} onChange={raw} /> }',
			[],
		],
		[
			"numeric or undefined typed mode",
			'function Field(props: { inputMode: "numeric" | undefined; onChange: Handler }) { return <input {...props} /> }',
			[],
		],
		["explicit undefined mode", "<input inputMode={undefined} onChange={raw} />", []],
		["explicit null mode", "<input inputMode={null} onChange={raw} />", []],
		["void mode", "function Field(mode: void) { return <input inputMode={mode} onChange={raw} /> }", []],
		[
			"decimal or omitted mode",
			'function Field(flag: boolean) { return <input inputMode={flag ? "decimal" : undefined} onChange={raw} /> }',
			[2],
		],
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
	const options: ts.CompilerOptions = {
		noResolve: true,
		strictNullChecks: true,
		noLib: true,
		types: [],
		jsx: ts.JsxEmit.Preserve,
	};
	const host = ts.createCompilerHost(options);
	host.getSourceFile = (filename) => (filename === path ? file : undefined);
	const checker = ts.createProgram([path], options, host).getTypeChecker();
	const violations: { line: number; tag: string }[] = [];

	function visit(node: ts.Node) {
		if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
			if (
				!NORMALIZING_COMPONENTS.has(importedName(node.tagName, checker)) &&
				inputVariants(node.attributes.properties, [{}], checker, new Set()).some(
					(props) => props.inputMode && !(props.onChange ?? props.onInput),
				)
			) {
				const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
				violations.push({ line: line + 1, tag: node.tagName.getText(file) });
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
	return typeAllowsDecimal(checker.getTypeAtLocation(initializer));
}

function typeAllowsDecimal(type: ts.Type): boolean {
	const alternatives = type.isUnion() ? type.types : [type];
	return alternatives.some((alternative) => {
		if (alternative.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return false;
		return !alternative.isStringLiteral() || alternative.value === "decimal";
	});
}

// inputMode means "possibly decimal"; an event prop means "known to normalize".
const inputKeys = ["inputMode", "onChange", "onInput"] as const;
type InputKey = (typeof inputKeys)[number];
type InputProps = Partial<Record<InputKey, boolean>>;

function distinct(variants: InputProps[]): InputProps[] {
	return variants.filter(
		(props, index) => variants.findIndex((other) => inputKeys.every((key) => other[key] === props[key])) === index,
	);
}

function inputVariants(
	members: readonly (ts.JsxAttributeLike | ts.ObjectLiteralElementLike)[],
	variants: InputProps[],
	checker: ts.TypeChecker,
	visiting: Set<ts.Expression>,
): InputProps[] {
	for (const member of members) {
		if (ts.isSpreadAssignment(member) || ts.isJsxSpreadAttribute(member)) {
			variants = distinct(spreadVariants(member.expression, variants, checker, visiting));
			continue;
		}
		const name = member.name;
		const key = ts.isComputedPropertyName(name) ? localInitializer(name.expression, checker) : name;
		if (ts.isComputedPropertyName(name) && !ts.isStringLiteralLike(key)) {
			variants = variants.map((props) => unknownOverrides(props, () => true));
			continue;
		}
		if (!(ts.isIdentifier(key) || ts.isStringLiteralLike(key))) continue;
		const prop = inputKeys.find((prop) => prop === key.text);
		if (!prop) continue;
		const checked = checkMember(prop, member, checker);
		variants = variants.map((props) => ({ ...props, [prop]: checked }));
	}
	return variants;
}

function checkMember(key: InputKey, member: ts.Node | undefined, checker: ts.TypeChecker): boolean {
	let value: ts.Expression | ts.MethodDeclaration | undefined;
	if (member && ts.isJsxAttribute(member)) {
		const init = member.initializer;
		value = init && ts.isJsxExpression(init) ? init.expression : init;
	} else if (member && ts.isPropertyAssignment(member)) value = member.initializer;
	else if (member && ts.isShorthandPropertyAssignment(member)) value = member.name;
	else if (member && ts.isMethodDeclaration(member)) value = member;

	if (key === "inputMode") {
		if (member && ts.isPropertySignature(member) && member.type)
			return typeAllowsDecimal(checker.getTypeFromTypeNode(member.type));
		return !value || ts.isMethodDeclaration(value) || canBeDecimal(value, checker);
	}
	return !!value && handlerNormalizes(value, checker);
}

function unknownOverrides(props: InputProps, mayOverride: (key: InputKey) => boolean): InputProps {
	const result = { ...props };
	for (const key of inputKeys) {
		if (props[key] !== undefined && mayOverride(key)) result[key] = key === "inputMode";
	}
	return result;
}

function passesSpreadCondition(
	type: ts.Type,
	nullishCoalescing: boolean,
	checker: ts.TypeChecker,
): boolean | undefined {
	if (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) return false;
	if (nullishCoalescing) {
		if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return undefined;
		return checker.getNonNullableType(type) === type ? true : undefined;
	}
	if (type.flags & ts.TypeFlags.Object) return true;
	if (type.isStringLiteral() || type.isNumberLiteral()) return Boolean(type.value);
	if (type.flags & ts.TypeFlags.BooleanLiteral) return checker.typeToString(type) === "true";
	return undefined;
}

function spreadVariants(
	expression: ts.Expression,
	variants: InputProps[],
	checker: ts.TypeChecker,
	visiting: Set<ts.Expression>,
	accept: (type: ts.Type) => boolean = () => true,
): InputProps[] {
	const init = localInitializer(expression, checker);
	if (visiting.has(init)) return [{ inputMode: true, onChange: false }];
	const path = new Set(visiting).add(init);
	const branch = (value: ts.Expression) => spreadVariants(value, variants, checker, path, accept);
	if (ts.isObjectLiteralExpression(init)) {
		return accept(checker.getTypeAtLocation(init)) ? inputVariants(init.properties, variants, checker, path) : [];
	}
	if (ts.isConditionalExpression(init)) return [...branch(init.whenTrue), ...branch(init.whenFalse)];
	if (ts.isBinaryExpression(init)) {
		const op = init.operatorToken.kind;
		const and = op === ts.SyntaxKind.AmpersandAmpersandToken;
		const coalesce = op === ts.SyntaxKind.QuestionQuestionToken;
		if (and || coalesce || op === ts.SyntaxKind.BarBarToken) {
			const left = checker.getTypeAtLocation(init.left);
			const members = left.isUnion() ? left.types : [left];
			const passes = (type: ts.Type) => passesSpreadCondition(type, coalesce, checker);
			const result: InputProps[] = [];
			if (and) {
				if (members.some((type) => passes(type) !== true && accept(type))) result.push(...variants);
			} else {
				result.push(
					...spreadVariants(init.left, variants, checker, path, (type) => passes(type) !== false && accept(type)),
				);
			}
			const canUseRight = members.some((type) => (and ? passes(type) !== false : passes(type) !== true));
			if (canUseRight) result.push(...branch(init.right));
			return result;
		}
	}
	let type = checker.getTypeAtLocation(expression);
	if (init !== expression && type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
		type = checker.getTypeAtLocation(init);
	}
	return (type.isUnion() ? type.types : [type]).filter(accept).flatMap((member) => {
		if (member.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
			return variants.map((props) => unknownOverrides(props, (key) => !restExcludes(init, key, checker)));
		}
		let result = variants;
		for (const key of inputKeys) {
			const property = member.getProperty(key);
			if (!property) continue;
			const checked = checkMember(key, property.valueDeclaration, checker);
			const overridden = result.map((props) => ({ ...props, [key]: checked }));
			result = property.flags & ts.SymbolFlags.Optional ? [...result, ...overridden] : overridden;
		}
		return result;
	});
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

function handlerNormalizes(handler: ts.Expression | ts.MethodDeclaration, checker: ts.TypeChecker): boolean {
	let callback = ts.isMethodDeclaration(handler) ? handler : localInitializer(handler, checker);
	if (ts.isCallExpression(callback) && importedName(callback.expression, checker) === "react#useCallback") {
		const argument = callback.arguments[0];
		if (!argument) return false;
		callback = localInitializer(argument, checker);
	}
	let body: ts.Node | undefined;
	if (ts.isIdentifier(callback)) {
		const symbol = ts.isShorthandPropertyAssignment(callback.parent)
			? checker.getShorthandAssignmentValueSymbol(callback.parent)
			: checker.getSymbolAtLocation(callback);
		const declaration = symbol?.valueDeclaration;
		if (declaration && ts.isFunctionDeclaration(declaration)) body = declaration.body;
	} else if (ts.isMethodDeclaration(callback) || ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) {
		body = callback.body;
	}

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
