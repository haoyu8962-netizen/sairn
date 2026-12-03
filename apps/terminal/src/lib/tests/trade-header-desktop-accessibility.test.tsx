/** @vitest-environment jsdom */

import { createHash } from "node:crypto";
import { i18n, type Messages } from "@lingui/core";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TradeHeader } from "@/components/trade/tradebox/trade-header";
import type { OrderType } from "@/config/trade";
import { createI18nRoot } from "./harness/react";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function getMessageId(message: string, context = ""): string {
	return createHash("sha256").update(`${message}\x1f${context}`).digest("base64").slice(0, 6);
}

describe("TradeHeader desktop order-type accessibility and underline", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		i18n.loadAndActivate({ locale: "en", messages: {} });
	});

	function renderDesktopHeader(orderType: OrderType) {
		act(() => {
			root.render(
				<TradeHeader
					accountMode="unifiedAccount"
					isLeveraged
					layout="desktop"
					leverage={10}
					marginMode="cross"
					marketKind="perp"
					onOrderTypeChange={vi.fn()}
					onAccountModeClick={vi.fn()}
					onSideChange={vi.fn()}
					orderType={orderType}
					side="buy"
					sideLabels={{ buy: "Buy", sell: "Sell", buyAria: "Buy", sellAria: "Sell" }}
				/>,
			);
		});
	}

	it("draws the underline under the active order-type tab itself, so unequal columns and RTL need no offset", () => {
		renderDesktopHeader("twap");

		const strip = container.querySelector(".trade-order-type-strip");
		expect(strip?.className).not.toContain("grid-cols-3");
		expect(strip?.querySelector(".w-1\\/3")).toBeNull();
		const tabs = [...(strip?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
		expect(tabs).toHaveLength(3);
		for (const tab of tabs) {
			expect(tab.className).toContain("after:inset-x-0");
			expect(tab.className).not.toContain("left-0");
		}
		expect(tabs.map((tab) => tab.className.includes("after:opacity-100"))).toEqual([false, false, true]);

		renderDesktopHeader("limit");
		expect(tabs.map((tab) => tab.className.includes("after:opacity-100"))).toEqual([false, true, false]);
	});

	it("names the take-profit types by their compact form on the tab and keeps the full name in its title and label", () => {
		renderDesktopHeader("takeProfitMarket");
		const trigger = container.querySelector<HTMLButtonElement>('button[aria-label^="Advanced order types"]');
		expect(trigger?.getAttribute("aria-label")).toBe("Advanced order types: Take Profit Market");
		expect(trigger?.title).toBe("Take Profit Market");
		expect(trigger?.querySelector(".trade-full-label")?.textContent).toBe("TP Market");
		expect(trigger?.querySelector(".trade-compact-label")?.textContent).toBe("TP Market");

		renderDesktopHeader("stopMarket");
		expect(trigger?.title).toBe("Stop Market");
		expect(trigger?.querySelector(".trade-full-label")?.textContent).toBe("Stop Market");

		renderDesktopHeader("market");
		expect(trigger?.hasAttribute("title")).toBe(false);
		expect(trigger?.querySelector(".trade-full-label")?.textContent).toBe("Advanced");
	});

	it("announces the selected advanced order type on the closed menu trigger and updates on locale switch", () => {
		renderDesktopHeader("market");
		const advancedTriggerWhenMarket = container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Advanced order types"]',
		);
		expect(advancedTriggerWhenMarket?.getAttribute("aria-label")).toBe("Advanced order types");

		renderDesktopHeader("twap");
		const marketButton = container.querySelector<HTMLButtonElement>('button[aria-pressed="false"]');
		expect(marketButton).not.toBeNull();
		const advancedTriggerWhenTwap = container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Advanced order types"]',
		);
		expect(advancedTriggerWhenTwap?.getAttribute("aria-label")).toBe("Advanced order types: TWAP");

		renderDesktopHeader("stopLimit");
		const advancedTriggerWhenStopLimit = container.querySelector<HTMLButtonElement>(
			'button[aria-label^="Advanced order types"]',
		);
		expect(advancedTriggerWhenStopLimit?.getAttribute("aria-label")).toBe("Advanced order types: Stop Limit");

		const zhMessages: Messages = {
			[getMessageId("Advanced order types")]: "高级订单类型",
			[getMessageId("Stop Limit")]: "止损限价",
		};
		act(() => i18n.loadAndActivate({ locale: "zh", messages: zhMessages }));
		const localizedTrigger = container.querySelector<HTMLButtonElement>('button[aria-label^="高级订单类型"]');
		expect(localizedTrigger?.getAttribute("aria-label")).toBe("高级订单类型: 止损限价");
	});
});
