// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { TradeCtaView } from "@/components/trade/tradebox/trade-cta-view";

const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const COMPONENT_FILE = resolve(SOURCE_ROOT, "components/trade/tradebox/trade-cta-view.tsx");

// The disabled-contrast guarantee holds when a caller passes the `disabled` prop: only then does the
// component set `data-disabled`, which every disabled style keys on. A disabled `<fieldset>` or an
// `aria-disabled` alone leaves the marker off (baseline behaviour), so every production call site passes it.
// Every file that renders TradeCtaView is registered here with its number of call sites.
const CALL_SITES: Record<string, number> = {
	"components/trade/tradebox/trade-panel.tsx": 2,
	"components/trade/mobile/mobile-trade-view.tsx": 1,
};

function button(markup: string) {
	const host = document.createElement("div");
	host.innerHTML = markup;
	const element = host.querySelector("button");
	if (!element) throw new Error("TradeCtaView rendered no button");
	return element;
}

function listProductionModules(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const path = join(directory, entry.name);
		if (entry.isDirectory())
			return ["tests", "__tests__", "node_modules"].includes(entry.name) ? [] : listProductionModules(path);
		return /\.(ts|tsx|mts|js|jsx|mjs)$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name) ? [path] : [];
	});
}

function resolvesToComponent(file: string, specifier: string) {
	let target: string | undefined;
	if (specifier.startsWith("@/")) target = resolve(SOURCE_ROOT, specifier.slice(2));
	else if (specifier.startsWith(".")) target = resolve(dirname(file), specifier);
	if (!target) return false;
	return [target, `${target}.tsx`, `${target}.ts`].includes(COMPONENT_FILE);
}

interface CallSite {
	file: string;
	disabled: "missing" | "bare" | "literal-off" | "expression";
	spreadsAfterDisabled: boolean;
}

/** Every JSX use of TradeCtaView in a module, found through the module's own import of the component. */
function callSitesIn(file: string): CallSite[] {
	const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
	const localNames = new Set<string>();
	for (const statement of source.statements) {
		const moduleSpecifier =
			(ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
			statement.moduleSpecifier &&
			ts.isStringLiteral(statement.moduleSpecifier)
				? statement.moduleSpecifier.text
				: undefined;
		if (!moduleSpecifier || !resolvesToComponent(file, moduleSpecifier)) continue;
		if (!ts.isImportDeclaration(statement)) throw new Error(`${file} re-exports TradeCtaView; register the re-export`);
		const bindings = statement.importClause?.namedBindings;
		if (!bindings || !ts.isNamedImports(bindings))
			throw new Error(`${file} imports TradeCtaView in a form this test does not read`);
		for (const element of bindings.elements) {
			if ((element.propertyName ?? element.name).text === "TradeCtaView") localNames.add(element.name.text);
		}
	}
	if (localNames.size === 0) return [];
	const sites: CallSite[] = [];
	const visit = (node: ts.Node) => {
		if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && localNames.has(node.tagName.getText())) {
			const properties = node.attributes.properties;
			const disabledIndex = properties.findIndex(
				(property) => ts.isJsxAttribute(property) && property.name.getText() === "disabled",
			);
			let disabled: CallSite["disabled"] = "missing";
			if (disabledIndex !== -1) {
				const initializer = (properties[disabledIndex] as ts.JsxAttribute).initializer;
				let expression = initializer && ts.isJsxExpression(initializer) ? initializer.expression : undefined;
				while (expression && ts.isParenthesizedExpression(expression)) expression = expression.expression;
				if (!initializer) disabled = "bare";
				else if (
					expression &&
					(expression.kind === ts.SyntaxKind.NullKeyword ||
						expression.kind === ts.SyntaxKind.FalseKeyword ||
						(ts.isIdentifier(expression) && expression.text === "undefined"))
				)
					disabled = "literal-off";
				else disabled = "expression";
			}
			sites.push({
				file: relative(SOURCE_ROOT, file),
				disabled,
				spreadsAfterDisabled:
					disabledIndex !== -1 &&
					properties.slice(disabledIndex + 1).some((property) => ts.isJsxSpreadAttribute(property)),
			});
		} else if (
			ts.isIdentifier(node) &&
			localNames.has(node.text) &&
			!ts.isJsxOpeningLikeElement(node.parent) &&
			!ts.isJsxClosingElement(node.parent) &&
			!ts.isImportSpecifier(node.parent)
		) {
			throw new Error(`${relative(SOURCE_ROOT, file)} passes TradeCtaView around as a value; register that use`);
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return sites;
}

describe("trading CTA disabled marker", () => {
	it.each(["buy", "sell", "cyan", "restricted"] as const)("marks a disabled %s CTA with data-disabled", (variant) => {
		for (const mobile of [false, true]) {
			const disabled = button(
				renderToString(<TradeCtaView label="Place order" variant={variant} mobile={mobile} disabled />),
			);
			expect(disabled.disabled).toBe(true);
			expect(disabled.getAttribute("data-disabled")).toBe("");
			const enabled = button(renderToString(<TradeCtaView label="Place order" variant={variant} mobile={mobile} />));
			expect(enabled.disabled).toBe(false);
			expect(enabled.hasAttribute("data-disabled")).toBe(false);
		}
	});

	it("keeps data-disabled bound to the prop, not to a data-disabled value a caller passes", () => {
		const forwardedOnEnabled = button(
			renderToString(<TradeCtaView label="Place order" variant="buy" aria-disabled data-disabled="forwarded" />),
		);
		expect(forwardedOnEnabled.hasAttribute("data-disabled")).toBe(false);
		const forwardedOnDisabled = button(
			renderToString(<TradeCtaView label="Place order" variant="buy" disabled data-disabled="forwarded" />),
		);
		expect(forwardedOnDisabled.getAttribute("data-disabled")).toBe("");
	});

	it("passes the disabled prop at every production call site, and every call site is registered", () => {
		const sites = listProductionModules(SOURCE_ROOT)
			.filter((file) => file !== COMPONENT_FILE)
			.flatMap(callSitesIn);
		const counts: Record<string, number> = {};
		for (const site of sites) counts[site.file] = (counts[site.file] ?? 0) + 1;
		expect(counts).toEqual(CALL_SITES);
		for (const site of sites) {
			expect(["bare", "expression"], `${site.file} disabled is ${site.disabled}`).toContain(site.disabled);
			expect(site.spreadsAfterDisabled, site.file).toBe(false);
		}
	}, 60_000);
});
