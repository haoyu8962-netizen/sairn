import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Order-entry stability rules (docs/order-entry-surface-parity.md, 下单区稳定). Source contract: it parses the files
 * with the TypeScript compiler, accepts one written form per rule and fails on anything it cannot read, instead of
 * skipping it. Modules are resolved to files before they are compared. Geometry (clipping per character, rendered
 * order, a held row during a slider gesture) is proved by the browser suite `order-entry-stability.pw.ts`; this test
 * fails without a browser when the source drifts.
 *
 * Accepted className forms: a string literal; a module-level `const` string literal; `cn(...)` imported from
 * `lib/cn` whose arguments are string literals, such consts, `condition && "literal"`, `c ? "a" : "b"` with literal
 * branches, or `getValueColorClass(...)` imported from `lib/ui/value-color` (a colour class only). Every other
 * expression fails. `style` is accepted only on the registered gesture holds.
 */

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(TEST_DIR, "../..");

const FILES = {
	mobileView: resolve(SRC, "components/trade/mobile/mobile-trade-available-view.tsx"),
	mobileTrade: resolve(SRC, "components/trade/mobile/mobile-trade-view.tsx"),
	rowView: resolve(SRC, "components/trade/tradebox/trade-available-row-view.tsx"),
	fields: resolve(SRC, "components/trade/tradebox/trade-form-fields.tsx"),
	panel: resolve(SRC, "components/trade/tradebox/trade-panel.tsx"),
	tpSl: resolve(SRC, "components/trade/tradebox/trade-form-tp-sl.tsx"),
	twap: resolve(SRC, "components/trade/tradebox/trade-form-twap.tsx"),
	cn: resolve(SRC, "lib/cn.ts"),
	valueColor: resolve(SRC, "lib/ui/value-color.ts"),
	store: resolve(SRC, "stores/use-order-entry-store.ts"),
} as const;

/** Tokens that cut, hide, shrink to a fixed box or move content out of flow; `after:` / `before:` tokens are pseudo-element hit areas and are not read. */
const CLIPPING_TOKEN =
	/^(?:truncate|text-ellipsis|text-clip|overflow(?:-[xy])?-(?:hidden|clip|auto|scroll)|line-clamp-.+|opacity-0|invisible|hidden|sr-only|collapse|h-.+|max-h-.+|max-w-(?!full$).+|w-(?!full$).+|size-.+|leading-0|order-.+|absolute|fixed|sticky|-?translate-.+|-?top-.+|-?bottom-.+|-?inset-.+|-?m[trblxyse]?-(?!auto$).+|text-transparent|clip-.+|mask-.+|text-\[.+\]|font-\[.+\]|\[[a-z-]+:.+\])$/u;

/** Registered exceptions: token, where, why, expected count. */
const CLIPPING_EXCEPTIONS = [
	{
		token: "invisible",
		where: "trade-form-fields.tsx getSwapAction placeholder",
		why: "reserves the Swap width on builder-quote markets so a Swap that appears cannot wrap the row (A-R6, review finding 3)",
		count: 1,
	},
] as const;

const sources = new Map<string, ts.SourceFile>();
function parse(path: string): ts.SourceFile {
	const cached = sources.get(path);
	if (cached) return cached;
	const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
	sources.set(path, file);
	return file;
}

function resolveModule(from: string, specifier: string): string {
	let base: string;
	if (specifier.startsWith("@/")) base = resolve(SRC, specifier.slice(2));
	else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier);
	else return specifier;
	for (const candidate of [`${base}.tsx`, `${base}.ts`, resolve(base, "index.ts"), resolve(base, "index.tsx")])
		if (existsSync(candidate)) return candidate;
	throw new Error(`Cannot resolve ${specifier} from ${from}`);
}

/** Local name → resolved file of every named value import. */
function importsOf(file: ts.SourceFile): Map<string, string> {
	const imports = new Map<string, string>();
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
		const target = resolveModule(file.fileName, statement.moduleSpecifier.text);
		const bindings = statement.importClause?.namedBindings;
		if (bindings && ts.isNamedImports(bindings))
			for (const element of bindings.elements) imports.set(element.name.text, target);
	}
	return imports;
}

/** Throws when the file declares its own binding named `local` anywhere, which would shadow the import at a call. */
function assertNotShadowed(source: ts.SourceFile, local: string) {
	source.forEachChild(function visit(node) {
		const named =
			(ts.isFunctionDeclaration(node) ||
				ts.isVariableDeclaration(node) ||
				ts.isParameter(node) ||
				ts.isClassDeclaration(node)) &&
			node.name &&
			ts.isIdentifier(node.name) &&
			node.name.text === local;
		if (named) throw new Error(`${local} is declared again at ${where(node)}, shadowing its import`);
		node.forEachChild(visit);
	});
}

/** True when `local` is a named import of the export `exported` from `file` (an alias of another export fails). */
function importsExport(source: ts.SourceFile, local: string, file: string, exported: string): boolean {
	assertNotShadowed(source, local);
	for (const statement of source.statements) {
		if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
		const bindings = statement.importClause?.namedBindings;
		if (!bindings || !ts.isNamedImports(bindings)) continue;
		for (const element of bindings.elements)
			if (element.name.text === local)
				return (
					resolveModule(source.fileName, statement.moduleSpecifier.text) === file &&
					(element.propertyName ?? element.name).text === exported
				);
	}
	return false;
}

function moduleStringConst(file: ts.SourceFile, name: string): string | null {
	for (const statement of file.statements) {
		if (!ts.isVariableStatement(statement)) continue;
		if (!(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
		for (const declaration of statement.declarationList.declarations)
			if (ts.isIdentifier(declaration.name) && declaration.name.text === name) {
				const init = declaration.initializer;
				if (init && (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init))) return init.text;
				throw new Error(`${name} in ${file.fileName} is not a string literal const`);
			}
	}
	return null;
}

function where(node: ts.Node): string {
	const file = node.getSourceFile();
	const { line } = file.getLineAndCharacterOfPosition(node.getStart());
	return `${file.fileName.slice(SRC.length + 1)}:${line + 1}`;
}

function stringOf(file: ts.SourceFile, expression: ts.Expression): string {
	if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return expression.text;
	if (ts.isIdentifier(expression)) {
		const value = moduleStringConst(file, expression.text);
		if (value !== null) return value;
	}
	throw new Error(`Unreadable class expression ${expression.getText()} at ${where(expression)}`);
}

/** Every class token a className can render, conditional ones included. */
function classTokens(file: ts.SourceFile, initializer: ts.JsxAttributeValue | undefined): string[] {
	if (!initializer) throw new Error("className without a value");
	if (ts.isStringLiteral(initializer)) return initializer.text.split(/\s+/u).filter(Boolean);
	if (!ts.isJsxExpression(initializer) || !initializer.expression)
		throw new Error(`Unreadable className at ${where(initializer)}`);
	const expression = initializer.expression;
	const strings: string[] = [];
	if (ts.isCallExpression(expression)) {
		if (!ts.isIdentifier(expression.expression) || !importsExport(file, expression.expression.text, FILES.cn, "cn"))
			throw new Error(`className call that is not cn() from lib/cn at ${where(expression)}`);
		for (const argument of expression.arguments) {
			if (ts.isBinaryExpression(argument) && argument.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
				strings.push(stringOf(file, argument.right));
			else if (ts.isConditionalExpression(argument))
				strings.push(stringOf(file, argument.whenTrue), stringOf(file, argument.whenFalse));
			else if (
				ts.isCallExpression(argument) &&
				ts.isIdentifier(argument.expression) &&
				argument.expression.text === "getValueColorClass" &&
				importsExport(file, "getValueColorClass", FILES.valueColor, "getValueColorClass")
			)
				strings.push(...valueColorTokens());
			else strings.push(stringOf(file, argument));
		}
	} else strings.push(stringOf(file, expression));
	return strings.flatMap((value) => value.split(/\s+/u).filter(Boolean));
}

/** The colour classes the value helper may return; anything else (a size class, an empty or transparent class) fails. */
const VALUE_COLOR_TOKENS = new Set(["text-success", "text-error"]);

/** True when every path through `statement` ends in a `return`. */
function alwaysReturns(statement: ts.Statement): boolean {
	if (ts.isReturnStatement(statement)) return true;
	if (ts.isBlock(statement)) return statement.statements.some(alwaysReturns);
	if (ts.isIfStatement(statement))
		return (
			!!statement.elseStatement && alwaysReturns(statement.thenStatement) && alwaysReturns(statement.elseStatement)
		);
	return false;
}

/** The exported binding `getValueColorClass` must be the function declaration read below, not an alias of another one. */
function exportedValueColorFunction(helper: ts.SourceFile): ts.FunctionDeclaration {
	const exported: ts.Node[] = [];
	for (const statement of helper.statements) {
		const isExported = ts.canHaveModifiers(statement)
			? (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
			: false;
		if (ts.isFunctionDeclaration(statement) && statement.name?.text === "getValueColorClass" && isExported)
			exported.push(statement);
		if (ts.isVariableStatement(statement) && isExported)
			for (const declaration of statement.declarationList.declarations)
				if (ts.isIdentifier(declaration.name) && declaration.name.text === "getValueColorClass")
					exported.push(declaration);
		if (ts.isExportDeclaration(statement)) {
			if (!statement.exportClause) throw new Error(`value-color.ts re-exports a module: ${statement.getText()}`);
			if (ts.isNamedExports(statement.exportClause))
				for (const element of statement.exportClause.elements)
					if (element.name.text === "getValueColorClass") exported.push(element);
		}
		if (ts.isExportAssignment(statement))
			throw new Error("value-color.ts has a default export this contract cannot read");
	}
	const [only] = exported;
	if (exported.length !== 1 || !only || !ts.isFunctionDeclaration(only))
		throw new Error("getValueColorClass is not exported as the function declaration of that name");
	return only;
}

/** Every string the registered colour helper can return; each must be exactly one registered colour token. */
function valueColorTokens(): string[] {
	const helper = parse(FILES.valueColor);
	const fn = exportedValueColorFunction(helper);
	if (!fn.body) throw new Error("Missing getValueColorClass");
	if (!fn.body.statements.some(alwaysReturns))
		throw new Error("getValueColorClass has a path that ends without a return (it would render undefined)");
	const values: string[] = [];
	function collect(expression: ts.Expression) {
		if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) values.push(expression.text);
		else if (ts.isConditionalExpression(expression)) {
			collect(expression.whenTrue);
			collect(expression.whenFalse);
		} else throw new Error(`Unreadable return ${expression.getText()} in getValueColorClass`);
	}
	function walk(statement: ts.Statement) {
		if (ts.isReturnStatement(statement)) {
			if (!statement.expression) throw new Error("getValueColorClass returns nothing on a branch");
			collect(statement.expression);
		} else if (ts.isIfStatement(statement)) {
			walk(statement.thenStatement);
			if (statement.elseStatement) walk(statement.elseStatement);
		} else if (ts.isBlock(statement)) for (const inner of statement.statements) walk(inner);
		else if (ts.isVariableStatement(statement)) {
			let returns = false;
			statement.forEachChild(function find(node) {
				if (ts.isReturnStatement(node)) returns = true;
				node.forEachChild(find);
			});
			if (returns) throw new Error("getValueColorClass returns from a statement this contract cannot read");
		} else throw new Error(`getValueColorClass has a statement this contract cannot read: ${statement.getText()}`);
	}
	for (const statement of fn.body.statements) walk(statement);
	expect(values.length).toBeGreaterThan(0);
	for (const value of values) {
		const tokens = value.split(/\s+/u).filter(Boolean);
		if (tokens.length !== 1 || !VALUE_COLOR_TOKENS.has(tokens[0] ?? ""))
			throw new Error(`getValueColorClass can return "${value}", which is not exactly one registered colour token`);
	}
	return values;
}

function baseToken(token: string): string | null {
	const parts = token.split(/:(?![^[]*\])/u);
	const variants = parts.slice(0, -1);
	if (variants.some((variant) => variant === "after" || variant === "before")) return null;
	return (parts.at(-1) ?? token).replace(/^!/u, "");
}

interface Finding {
	token: string;
	at: string;
}

/** Class tokens of every JSX element under `root` that cut or hide content; any `style` or spread fails unless allowed. */
/** Spread attributes that are registered: where, the exact spread, why. */
const SPREAD_EXCEPTIONS = [
	{
		file: "components/trade/mobile/mobile-trade-available-view.tsx",
		spread: "{...props}",
		why: "button props (onClick, title, ref, style); className is written after it, and the one caller passes no className (checked below)",
	},
] as const;

/** JSX member elements (`<a.B>`) inside the balance slots; none is registered, so any one fails instead of being skipped. */
const MEMBER_TAG_EXCEPTIONS = new Set<string>();

function clippingTokensUnder(
	root: ts.Node,
	allowStyle: (attribute: ts.JsxAttribute) => boolean = () => false,
	visited: Set<ts.Node> = new Set(),
): Finding[] {
	const file = root.getSourceFile();
	const findings: Finding[] = [];
	function visit(node: ts.Node) {
		if (ts.isJsxSpreadAttribute(node)) {
			const registered = SPREAD_EXCEPTIONS.some(
				(exception) => file.fileName === resolve(SRC, exception.file) && node.getText() === exception.spread,
			);
			if (!registered) throw new Error(`Unregistered spread ${node.getText()} at ${where(node)}`);
		}
		if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
			const tag = node.tagName.getText();
			if (!ts.isIdentifier(node.tagName) && !MEMBER_TAG_EXCEPTIONS.has(tag))
				throw new Error(`Unregistered JSX member element <${tag}> at ${where(node)}`);
			if (/^[A-Z]/u.test(tag)) {
				const local = localComponent(file, tag);
				if (local && !visited.has(local)) {
					visited.add(local);
					findings.push(...clippingTokensUnder(local, allowStyle, visited));
				}
			}
		}
		if (ts.isJsxAttribute(node)) {
			const name = node.name.getText();
			if (name === "className")
				for (const token of classTokens(file, node.initializer)) {
					const base = baseToken(token);
					if (base && CLIPPING_TOKEN.test(base)) findings.push({ token: base, at: where(node) });
				}
			if (name === "style" && !allowStyle(node)) throw new Error(`Unregistered style at ${where(node)}`);
		}
		ts.forEachChild(node, visit);
	}
	visit(root);
	return findings;
}

/** A component declared in the same file, as a function declaration or as a `const` arrow or function expression. */
function localComponent(file: ts.SourceFile, name: string): ts.Node | undefined {
	for (const statement of file.statements) {
		if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) return statement;
		if (!ts.isVariableStatement(statement)) continue;
		for (const declaration of statement.declarationList.declarations) {
			if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name) continue;
			const init = declaration.initializer;
			if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) return init;
			throw new Error(`${name} in ${file.fileName} is a component this contract cannot read`);
		}
	}
	return undefined;
}

function findFunction(file: ts.SourceFile, name: string): ts.FunctionDeclaration {
	let found: ts.FunctionDeclaration | undefined;
	function visit(node: ts.Node) {
		if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
		ts.forEachChild(node, visit);
	}
	visit(file);
	if (!found) throw new Error(`Missing function ${name} in ${file.fileName}`);
	return found;
}

function jsxElementsNamed(root: ts.Node, tag: string): (ts.JsxElement | ts.JsxSelfClosingElement)[] {
	const found: (ts.JsxElement | ts.JsxSelfClosingElement)[] = [];
	function visit(node: ts.Node) {
		if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText() === tag)
			found.push(ts.isJsxOpeningElement(node) ? node.parent : node);
		ts.forEachChild(node, visit);
	}
	visit(root);
	return found;
}

function attributesOf(element: ts.JsxElement | ts.JsxSelfClosingElement): ts.JsxAttributes {
	return ts.isJsxElement(element) ? element.openingElement.attributes : element.attributes;
}

function attribute(element: ts.JsxElement | ts.JsxSelfClosingElement, name: string): ts.JsxAttribute | undefined {
	return attributesOf(element).properties.find(
		(property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === name,
	);
}

const HOLD_STYLE =
	/^\{availableRowHeldHeight === null \? undefined : \{ height: availableRowHeldHeight, overflow: "hidden" \}\}$/u;

function isHoldStyle(node: ts.JsxAttribute): boolean {
	return HOLD_STYLE.test(node.initializer?.getText().replace(/\s+/gu, " ") ?? "");
}

function unregisteredFindings(findings: Finding[]): Finding[] {
	const remaining = [...findings];
	for (const exception of CLIPPING_EXCEPTIONS) {
		const matches = remaining.filter((finding) => finding.token === exception.token);
		expect(matches, `${exception.where}: ${exception.why}`).toHaveLength(exception.count);
		for (const match of matches) remaining.splice(remaining.indexOf(match), 1);
	}
	return remaining;
}

describe("order-entry stability contract", () => {
	it("keeps the phone available row free of clipping classes and lets it wrap", () => {
		const view = parse(FILES.mobileView);
		const component = findFunction(view, "MobileTradeAvailableView");
		expect(clippingTokensUnder(component)).toEqual([]);
		const available = moduleStringConst(view, "available") ?? "";
		expect(available.split(/\s+/u)).toContain("flex-wrap");
		for (const token of available.split(/\s+/u)) {
			const base = baseToken(token);
			expect(base && CLIPPING_TOKEN.test(base), `available: ${token}`).toBeFalsy();
		}
		const trade = parse(FILES.mobileTrade);
		expect(importsOf(trade).get("MobileTradeAvailableView")).toBe(FILES.mobileView);
		const uses = jsxElementsNamed(trade, "MobileTradeAvailableView");
		expect(uses).toHaveLength(1);
		const use = uses[0];
		if (!use) throw new Error("Missing MobileTradeAvailableView");
		expect(attributesOf(use).properties.every((property) => ts.isJsxAttribute(property))).toBe(true);
		const style = attribute(use, "style");
		expect(style && isHoldStyle(style), "the phone row takes only the gesture hold as style").toBe(true);
		expect(attribute(use, "ref")?.initializer?.getText()).toBe("{availableRowRef}");
		expect(attribute(use, "className"), "the caller passes no className through the spread").toBeUndefined();
		const buttons = jsxElementsNamed(component, "button");
		expect(buttons, "exactly one button carries the registered spread").toHaveLength(1);
		const button = buttons[0];
		if (!button) throw new Error("Missing the available button");
		const spreads: string[] = [];
		component.forEachChild(function find(node) {
			if (ts.isJsxSpreadAttribute(node)) spreads.push(node.getText());
			node.forEachChild(find);
		});
		expect(spreads, "the registered spread appears once, on the button").toEqual(["{...props}"]);
		expect(
			attributesOf(button)
				.properties.filter((property) => ts.isJsxSpreadAttribute(property))
				.map((p) => p.getText()),
		).toEqual(["{...props}"]);
		const properties = attributesOf(button).properties.map((property) =>
			ts.isJsxSpreadAttribute(property) ? "spread" : property.name.getText(),
		);
		expect(properties.indexOf("className"), "className is written after the spread").toBeGreaterThan(
			properties.indexOf("spread"),
		);
	});

	it("keeps the desktop available row, its value and its Swap entry free of clipping classes", () => {
		const view = parse(FILES.rowView);
		expect(clippingTokensUnder(findFunction(view, "TradeAvailableRowView"))).toEqual([]);
		const fields = parse(FILES.fields);
		expect(importsOf(fields).get("TradeAvailableRowView")).toBe(FILES.rowView);
		const rows = jsxElementsNamed(fields, "TradeAvailableRowView");
		expect(rows).toHaveLength(1);
		const row = rows[0];
		if (!row) throw new Error("Missing TradeAvailableRowView");
		const hold = row.parent;
		if (!ts.isJsxElement(hold)) throw new Error("The available row is not wrapped by its gesture hold");
		expect(attribute(hold, "data-slot")?.initializer?.getText()).toBe('"trade-available-row-hold"');
		expect(attribute(hold, "ref")?.initializer?.getText()).toBe("{availableRowRef}");
		const holdStyle = attribute(hold, "style");
		expect(holdStyle && isHoldStyle(holdStyle), "the desktop hold carries the gesture hold style").toBe(true);
		expect(fields.getFullText().match(/setAvailableRowHeldHeight\(/gu)).toHaveLength(1);
		const swapAction = attribute(row, "action")?.initializer?.getText();
		expect(swapAction).toBe("{getSwapAction()}");
		const findings = [
			...clippingTokensUnder(hold, isHoldStyle),
			...clippingTokensUnder(findFunction(fields, "getSwapAction")),
		];
		expect(unregisteredFindings(findings)).toEqual([]);
		const view2 = view.getFullText();
		expect(view2.match(/flex-wrap/gu)).toHaveLength(2);
	});

	it("gives the desktop Swap entry a 24px target without a box height of its own", () => {
		const fields = parse(FILES.fields);
		const swap = findFunction(fields, "getSwapAction");
		const buttons = jsxElementsNamed(swap, "Button");
		expect(buttons).toHaveLength(2);
		const [live, placeholder] = buttons;
		if (!live || !placeholder) throw new Error("Missing Swap buttons");
		const liveTokens = classTokens(fields, attribute(live, "className")?.initializer);
		expect(liveTokens).toContain("after:h-6");
		expect(liveTokens).toContain("relative");
		expect(liveTokens.filter((token) => /^(?:min-)?h-/u.test(token))).toEqual([]);
		const ariaHidden = attribute(placeholder, "aria-hidden");
		expect(ariaHidden, "aria-hidden is present").toBeDefined();
		expect(ariaHidden?.initializer, "aria-hidden is the bare boolean true").toBeUndefined();
		const disabled = attribute(placeholder, "disabled");
		expect(disabled, "disabled is present").toBeDefined();
		expect(disabled?.initializer, "disabled is the bare boolean true").toBeUndefined();
		expect(attribute(placeholder, "tabIndex")?.initializer?.getText()).toBe("{-1}");
		const conditions = swap.body?.statements
			.filter((statement): statement is ts.IfStatement => ts.isIfStatement(statement))
			.map((statement) => statement.expression.getText());
		expect(conditions, "the live Swap and the placeholder keep their exact conditions").toEqual([
			"isConnected && !isBalanceAvailabilityBlocked && swapTargetToken",
			"!isConnected || !swapSlotReserved",
		]);
		expect(classTokens(fields, attribute(placeholder, "className")?.initializer)).toContain("invisible");
	});

	it("renders the AI draft slot behind the feature flag and exactly the three desktop action-feedback rows, in flow, before the order button", () => {
		const panel = parse(FILES.panel);
		const footers = jsxElementsNamed(panel, "TradePanelFooterView");
		expect(footers).toHaveLength(1);
		const footer = footers[0];
		if (!footer) throw new Error("Missing footer");
		const actions = attribute(footer, "actions")?.initializer;
		if (!actions || !ts.isJsxExpression(actions) || !actions.expression || !ts.isJsxFragment(actions.expression))
			throw new Error("Footer actions are not a fragment");
		const children = actions.expression.children.filter((child) => !(ts.isJsxText(child) && child.text.trim() === ""));
		const shapes = children.map((child) => {
			if (!ts.isJsxExpression(child) || !child.expression) return `unreadable ${child.getText()}`;
			const expression = child.expression;
			if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
				return `${expression.left.getText()} &&`;
			if (ts.isConditionalExpression(expression)) {
				const text = expression.getText();
				if (text.startsWith("buttonContent.disabledReason ?")) return "disabledReason ?";
				if (jsxElementsNamed(expression, "TradeCtaView").length === 2) return "cta";
			}
			return `unreadable ${expression.getText().slice(0, 40)}`;
		});
		expect(shapes).toEqual([
			"AGENTS_FEATURES.enabled &&",
			"displayValidationError &&",
			"approvalError &&",
			"disabledReason ?",
			"cta",
		]);
		for (const child of children.slice(0, 4)) expect(clippingTokensUnder(child)).toEqual([]);
		const contents = children.slice(1, 4).map((child) => {
			const element = jsxElementsNamed(child, "div")[0] ?? jsxElementsNamed(child, "output")[0];
			if (!element || !ts.isJsxElement(element)) return "unreadable";
			return element.children
				.filter((node) => !(ts.isJsxText(node) && node.text.trim() === ""))
				.map((node) => node.getText())
				.join(" ");
		});
		expect(contents, "each feedback row renders its own message").toEqual([
			"{displayValidationError}",
			"{getApprovalErrorMessage(approvalError.cause)}",
			"{buttonContent.disabledReason}",
		]);
	});

	it("keeps the TP/SL return units and drafts in the shared order-entry draft", () => {
		const tpSl = parse(FILES.tpSl);
		const imports = importsOf(tpSl);
		expect(imports.has("useState"), "no component state for TP/SL drafts").toBe(false);
		for (const hook of ["useTpSlReturnUnit", "useTpSlReturnDraft", "useOrderEntryActions"])
			expect(imports.get(hook), hook).toBe(FILES.store);
		const text = tpSl.getFullText();
		for (const call of [
			'useTpSlReturnUnit("tp")',
			'useTpSlReturnUnit("sl")',
			'useTpSlReturnDraft("tp")',
			'useTpSlReturnDraft("sl")',
		])
			expect(text.match(new RegExp(call.replace(/[()]/gu, "\\$&"), "gu")), call).toHaveLength(1);
		expect(text).toMatch(/claimTpSlReturnContext\(unitContextKey\)/u);
	});

	it("lets the TWAP duration fields wrap instead of squeezing an input below 32px", () => {
		const twap = readFileSync(FILES.twap, "utf8");
		expect(twap).toMatch(/const durationFrameClass = cn\(twapFrameClass, "min-w-min"/u);
		expect(twap).toMatch(/<div className="flex flex-wrap gap-2">\s*<div\s*className=\{cn\(durationFrameClass/u);
		expect(twap.match(/className=\{cn\(fieldInputClass, "min-w-8"\)\}/gu)).toHaveLength(2);
	});
});
