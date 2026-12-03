// @vitest-environment jsdom

import { i18n, type Messages } from "@lingui/core";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PositionMarketFilterControl } from "@/components/trade/positions/position-market-filter";
import { getCatalogMessageId } from "./harness/catalog-messages";
import { createI18nRoot } from "./harness/react";

describe("desktop position market filter label", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		i18n.loadAndActivate({ locale: "en", messages: {} });
	});

	function render() {
		act(() => root.render(<PositionMarketFilterControl value={{ type: "all" }} options={[]} onChange={vi.fn()} />));
		return container.querySelector("button span.truncate")?.textContent;
	}

	it("keeps the English label", () => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		expect(render()).toBe("Asset: All");
	});

	it("lets the catalog own the colon and the word order", () => {
		const messages: Messages = {
			[getCatalogMessageId(["Asset: {selectedAsset}", ""])]: "资产：{selectedAsset}",
			[getCatalogMessageId(["Asset", ""])]: "资产",
			[getCatalogMessageId(["All", ""])]: "全部",
		};
		i18n.loadAndActivate({ locale: "zh", messages });
		expect(render()).toBe("资产：全部");
	});
});
