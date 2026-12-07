// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToString } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { TradeCtaView } from "@/components/trade/tradebox/trade-cta-view";

const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// The disabled-contrast guarantee holds when a caller passes the `disabled` prop: only then does the
// component set `data-disabled`, which every disabled style keys on. A disabled `<fieldset>` or an
// `aria-disabled` alone leaves the marker off (baseline behaviour), so every production call site passes it.
const CALL_SITES = [
	"components/trade/tradebox/trade-panel.tsx",
	"components/trade/tradebox/trade-panel.tsx",
	"components/trade/mobile/mobile-trade-view.tsx",
];

function button(markup: string) {
	const host = document.createElement("div");
	host.innerHTML = markup;
	const element = host.querySelector("button");
	if (!element) throw new Error("TradeCtaView rendered no button");
	return element;
}

function tradeCtaCallSites(file: string) {
	const source = ts.createSourceFile(
		file,
		readFileSync(resolve(SOURCE_ROOT, file), "utf8"),
		ts.ScriptTarget.Latest,
		true,
	);
	const sites: { attributes: string[]; spreadsAfterDisabled: boolean }[] = [];
	const visit = (node: ts.Node) => {
		if (
			(ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
			node.tagName.getText() === "TradeCtaView"
		) {
			const properties = node.attributes.properties;
			const names = properties.filter(ts.isJsxAttribute).map((attribute) => attribute.name.getText());
			const disabledIndex = properties.findIndex(
				(property) => ts.isJsxAttribute(property) && property.name.getText() === "disabled",
			);
			sites.push({
				attributes: names,
				spreadsAfterDisabled:
					disabledIndex !== -1 &&
					properties.slice(disabledIndex + 1).some((property) => ts.isJsxSpreadAttribute(property)),
			});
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

	it("keeps data-disabled bound to the prop, not to attributes a caller passes", () => {
		const element = button(
			renderToString(<TradeCtaView label="Place order" variant="buy" aria-disabled data-disabled={undefined} />),
		);
		expect(element.hasAttribute("data-disabled")).toBe(false);
	});

	it("passes the disabled prop at every production call site", () => {
		const sites = [...new Set(CALL_SITES)].flatMap((file) =>
			tradeCtaCallSites(file).map((site) => ({ file, ...site })),
		);
		expect(sites.map(({ file }) => file)).toEqual(CALL_SITES);
		for (const site of sites) {
			expect(site.attributes, site.file).toContain("disabled");
			expect(site.spreadsAfterDisabled, site.file).toBe(false);
		}
	});
});
