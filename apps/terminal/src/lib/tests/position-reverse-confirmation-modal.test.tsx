/** @vitest-environment jsdom */

import { i18n } from "@lingui/core";
import { act, createElement, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CatalogEntry, loadCatalogMessages, readCatalogTranslation } from "./harness/catalog-messages";
import { createI18nRoot } from "./harness/react";

const MARKET_ORDER_TYPE: CatalogEntry = ["Market", "Order type"];
const MARKET_NOUN: CatalogEntry = ["Market", ""];
const PRICE: CatalogEntry = ["Price", ""];

const testState = vi.hoisted(() => ({
	adaptiveProps: null as Record<string, unknown> | null,
	enableTrading: vi.fn(),
	guardAction: vi.fn((action: () => void) => action()),
	isReady: true,
	isMobile: false,
	needsTrading: false,
}));

vi.mock("@/hooks/use-mobile", () => ({
	useIsMobile: () => testState.isMobile,
}));

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({ children, open, ...props }: { children: ReactNode; open: boolean } & Record<string, unknown>) => {
		testState.adaptiveProps = props;
		return open ? createElement("div", { role: "dialog" }, children) : null;
	},
	Button: ({
		children,
		focusableWhenDisabled: _focusableWhenDisabled,
		intent,
		size: _size,
		variant: _variant,
		...props
	}: { children: ReactNode } & Record<string, unknown>) =>
		createElement("button", { type: "button", "data-intent": intent, ...props }, children),
	ModalContent: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) =>
		createElement("div", props, children),
	ModalDescription: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) =>
		createElement("p", props, children),
	ModalFooter: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) =>
		createElement("footer", props, children),
	ModalHeader: ({ children, divider: _divider, ...props }: { children: ReactNode; divider?: boolean }) =>
		createElement("header", props, children),
	ModalTitle: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) =>
		createElement("h2", props, children),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useTradingGuard: () => ({
		isReady: testState.isReady,
		isEnabling: false,
		needsTrading: testState.needsTrading,
		enableTrading: testState.enableTrading,
		guardAction: testState.guardAction,
		error: null,
	}),
}));

import { PositionReverseConfirmationModal } from "@/components/trade/positions/position-reverse-confirmation-modal";

describe("PositionReverseConfirmationModal", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		testState.adaptiveProps = null;
		testState.enableTrading.mockReset();
		testState.guardAction.mockClear();
		testState.isReady = true;
		testState.isMobile = false;
		testState.needsTrading = false;
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		i18n.loadAndActivate({ locale: "en", messages: {} });
	});

	it("renders a desktop long-to-short confirmation without inventing a liquidation estimate", () => {
		const onOpenChange = vi.fn();
		const onConfirm = vi.fn();

		act(() =>
			root.render(
				<PositionReverseConfirmationModal
					open
					marketLabel="AAPL"
					currentDirection="long"
					reverseSizeLabel="10.000 AAPL"
					onOpenChange={onOpenChange}
					onConfirm={onConfirm}
				/>,
			),
		);

		expect(testState.adaptiveProps?.presentation).toBe("modal");
		expect(testState.adaptiveProps?.dismissible).not.toBe(false);
		expect(testState.adaptiveProps?.showClose).not.toBe(false);
		expect(container.textContent).toContain("AAPL");
		expect(container.textContent).toContain("Long");
		expect(container.textContent).toContain("Short");
		expect(container.textContent).toContain("10.000 AAPL");
		expect(container.textContent).toContain("Unavailable");
		expect(container.textContent).toContain("reliable pre-trade liquidation price is not available");

		const unavailableValue = [...container.querySelectorAll<HTMLElement>("dl > div")]
			.find((row) => row.textContent?.includes("Estimated Liquidation Price"))
			?.querySelector("dd");
		const descriptionId = unavailableValue?.getAttribute("aria-describedby") ?? "";
		expect(descriptionId).toBeTruthy();
		expect(document.getElementById(descriptionId)?.getAttribute("role")).toBe("note");

		const confirm = getButton(container, "Sell / Short");
		expect(container.querySelectorAll("footer button")).toHaveLength(1);
		expect(confirm.className).toContain("!transition-none");
		expect(confirm.className).not.toContain("transition-colors");
		act(() => (testState.adaptiveProps?.onOpenChange as (open: boolean) => void)(false));
		expect(onOpenChange).toHaveBeenCalledWith(false);
		act(() => confirm.click());
		expect(testState.guardAction).toHaveBeenCalledOnce();
		expect(onConfirm).toHaveBeenCalledOnce();
	});

	it.each([
		["long", "Long", "Short"],
		["short", "Short", "Long"],
	] as const)(
		"points the decorative %s reversal arrow at the target in either reading direction",
		(current, from, to) => {
			act(() =>
				root.render(
					<PositionReverseConfirmationModal
						open
						marketLabel="AAPL"
						currentDirection={current}
						reverseSizeLabel="10.000 AAPL"
						onOpenChange={vi.fn()}
						onConfirm={vi.fn()}
					/>,
				),
			);
			const direction = [...container.querySelectorAll<HTMLElement>("dl > div")]
				.find((row) => row.querySelector("dt")?.textContent === "Direction")
				?.querySelector("dd");
			const visual = direction?.querySelector<HTMLElement>('[aria-hidden="true"]');
			const parts = [...(visual?.children ?? [])].map((node) => node.textContent);
			expect(parts).toEqual([from, "→", to]);
			expect(visual?.children[1]?.classList).toContain("rtl:-scale-x-100");
			expect(direction?.querySelector(".sr-only")?.textContent).toBe(`${from} to ${to}`);
		},
	);

	it.each(["ja", "ko", "zh-TW"])(
		"shows the %s market order price, not the market noun, after a language switch",
		(locale) => {
			const orderType = readCatalogTranslation(locale, MARKET_ORDER_TYPE);
			const noun = readCatalogTranslation(locale, MARKET_NOUN);
			const price = readCatalogTranslation(locale, PRICE);
			expect(orderType).not.toBe(noun);

			act(() =>
				root.render(
					<PositionReverseConfirmationModal
						open
						marketLabel="AAPL"
						currentDirection="long"
						reverseSizeLabel="10.000 AAPL"
						onOpenChange={vi.fn()}
						onConfirm={vi.fn()}
					/>,
				),
			);
			const rowValue = (label: string) =>
				[...container.querySelectorAll<HTMLElement>("dl > div")]
					.find((row) => row.querySelector("dt")?.textContent === label)
					?.querySelector("dd");
			const englishPrice = rowValue("Price");
			expect(englishPrice?.textContent).toBe("Market");
			expect(rowValue("Market")?.textContent).toBe("AAPL");

			act(() =>
				i18n.loadAndActivate({
					locale,
					messages: loadCatalogMessages(locale, [MARKET_ORDER_TYPE, MARKET_NOUN, PRICE]),
				}),
			);

			expect(rowValue(price)).toBe(englishPrice);
			expect(rowValue(price)?.textContent).toBe(orderType);
			expect(rowValue(noun)?.textContent).toBe("AAPL");
		},
	);

	it("renders the direction-aware buy action when reversing a short position", () => {
		act(() =>
			root.render(
				<PositionReverseConfirmationModal
					open
					marketLabel="TSLA"
					currentDirection="short"
					reverseSizeLabel="4.000 TSLA"
					onOpenChange={vi.fn()}
					onConfirm={vi.fn()}
				/>,
			),
		);

		expect(getButton(container, "Buy / Long")).toBeTruthy();
	});

	it("does not reverse on the same click that starts trading authorization", () => {
		testState.isReady = false;
		testState.needsTrading = true;
		const onConfirm = vi.fn();
		const render = () =>
			root.render(
				<PositionReverseConfirmationModal
					open
					marketLabel="BTC"
					currentDirection="long"
					reverseSizeLabel="0.020 BTC"
					onOpenChange={vi.fn()}
					onConfirm={onConfirm}
				/>,
			);

		act(render);
		act(() => getButton(container, "Enable").click());
		expect(testState.enableTrading).toHaveBeenCalledOnce();
		expect(testState.guardAction).not.toHaveBeenCalled();
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it("keeps the mobile bottom sheet dismissible and never shows a submitting state", () => {
		testState.isMobile = true;
		const onOpenChange = vi.fn();
		const onConfirm = vi.fn();

		act(() =>
			root.render(
				<PositionReverseConfirmationModal
					open
					marketLabel="BTC"
					currentDirection="long"
					reverseSizeLabel="0.020 BTC"
					onOpenChange={onOpenChange}
					onConfirm={onConfirm}
				/>,
			),
		);

		expect(testState.adaptiveProps?.presentation).toBe("drawer");
		expect(testState.adaptiveProps?.dismissible).not.toBe(false);
		expect(testState.adaptiveProps?.showClose).not.toBe(false);
		expect(testState.adaptiveProps?.showHandle).toBe(true);
		expect(container.querySelector('[role="alert"]')).toBeNull();
		expect(container.textContent).not.toContain("Reversing");
		expect(getButton(container, "Sell / Short").getAttribute("aria-busy")).toBeNull();

		act(() => (testState.adaptiveProps?.onOpenChange as (open: boolean) => void)(false));
		expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
	});

	it("does not confirm while the confirm control is disabled", () => {
		const onConfirm = vi.fn();

		act(() =>
			root.render(
				<PositionReverseConfirmationModal
					open
					marketLabel="BTC"
					currentDirection="long"
					reverseSizeLabel="0.020 BTC"
					isConfirmDisabled
					onOpenChange={vi.fn()}
					onConfirm={onConfirm}
				/>,
			),
		);

		const confirm = getButton(container, "Sell / Short");
		expect(confirm.disabled).toBe(true);
		act(() => confirm.click());
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it("shows a changed-position notice next to the reviewed values and none by default", () => {
		const render = (notice?: string) =>
			act(() =>
				root.render(
					<PositionReverseConfirmationModal
						open
						marketLabel="BTC"
						currentDirection="long"
						reverseSizeLabel="0.020 BTC"
						notice={notice}
						isConfirmDisabled={notice !== undefined}
						onOpenChange={vi.fn()}
						onConfirm={vi.fn()}
					/>,
				),
			);

		render();
		expect(container.querySelector('[role="alert"]')).toBeNull();

		render("This position is no longer open.");
		const alert = container.querySelector<HTMLElement>('[role="alert"]');
		expect(alert?.textContent).toBe("This position is no longer open.");
		expect(alert?.getAttribute("aria-live")).toBe("assertive");
		expect(alert?.className).toContain("rounded-16");
		expect(alert?.className).toContain("border-stroke-error-weak");
		expect(alert?.previousElementSibling?.tagName).toBe("DL");
		expect(getButton(container, "Sell / Short").textContent).toBe("Sell / Short");
	});

	it.each([
		["long", "Sell / Short", "sell", "bg-trading-panel-error-fill"],
		["short", "Buy / Long", "buy", "bg-trading-panel-success-fill"],
	] as const)("colours the %s reversal's confirm button by the side it opens", (current, label, variant, fill) => {
		act(() =>
			root.render(
				<PositionReverseConfirmationModal
					open
					marketLabel="BTC"
					currentDirection={current}
					reverseSizeLabel="0.020 BTC"
					onOpenChange={vi.fn()}
					onConfirm={vi.fn()}
				/>,
			),
		);

		const confirm = getButton(container, label);
		const classes = confirm.className.split(/\s+/);
		expect(confirm.getAttribute("data-reverse-cta")).toBe(variant);
		expect(confirm.getAttribute("data-intent")).toBe(variant === "buy" ? "neutral" : "error");
		expect(confirm.className.split(/\s+/)).toContain("min-[1001px]:active:not-data-disabled:!opacity-90");
		expect(classes).toContain(fill);
		expect(
			classes.filter((token) => token.includes("market-close-danger") && !token.startsWith("data-disabled:")),
		).toEqual([]);
		expect(classes).toContain("!transition-none");
		expect(confirm.textContent).toBe(label);
	});

	it("keeps the liquidation note visible next to a changed-position notice, and lets the notice not gate the click", () => {
		const onConfirm = vi.fn();
		act(() =>
			root.render(
				<PositionReverseConfirmationModal
					open
					marketLabel="BTC"
					currentDirection="long"
					reverseSizeLabel="0.020 BTC"
					notice="Trading data changed while this dialog was open. Close and reopen it before submitting."
					onOpenChange={vi.fn()}
					onConfirm={onConfirm}
				/>,
			),
		);

		const alert = container.querySelector<HTMLElement>('[role="alert"]');
		const note = container.querySelector<HTMLElement>('[role="note"]');
		const content = alert?.parentElement;
		expect(alert?.previousElementSibling?.tagName).toBe("DL");
		expect(alert?.nextElementSibling).toBe(note);
		expect(content?.querySelectorAll('[role="alert"]')).toHaveLength(1);
		for (const element of [note, ...(note?.querySelectorAll<HTMLElement>("*") ?? [])]) {
			expect(element?.className).not.toMatch(
				/(?:^|\s|:)(?:invisible|hidden|sr-only|opacity-0|text-transparent)!?(?:\s|$)/,
			);
			expect(element?.getAttribute("aria-hidden")).toBeNull();
			expect(element?.hasAttribute("hidden")).toBe(false);
			const inline = (element?.getAttribute("style") ?? "")
				.split(";")
				.map((declaration) => declaration.split(":")[0].trim().toLowerCase())
				.filter(Boolean);
			expect(
				inline.filter((property) =>
					["visibility", "display", "opacity", "color", "-webkit-text-fill-color", "filter", "clip-path"].includes(
						property,
					),
				),
			).toEqual([]);
		}
		const confirm = getButton(container, "Sell / Short");
		expect(confirm.disabled).toBe(false);
		act(() => confirm.click());
		expect(onConfirm).toHaveBeenCalledOnce();
	});

	it.each(["long", "short"] as const)(
		"keeps the %s reversal's disabled button on the neutral disabled colours, without hover or press fading",
		(current) => {
			act(() =>
				root.render(
					<PositionReverseConfirmationModal
						open
						marketLabel="BTC"
						currentDirection={current}
						reverseSizeLabel="0.020 BTC"
						isConfirmDisabled
						onOpenChange={vi.fn()}
						onConfirm={vi.fn()}
					/>,
				),
			);
			const confirm = getButton(container, current === "long" ? "Sell / Short" : "Buy / Long");
			const classes = confirm.className.split(/\s+/);
			expect(classes).toEqual(
				expect.arrayContaining([
					"data-disabled:!bg-market-close-danger-disabled",
					"data-disabled:!text-market-close-muted",
					"data-disabled:hover:!opacity-100",
					"data-disabled:active:!opacity-100",
				]),
			);
			expect(classes.filter((token) => /^(?:hover|active):(?!not-data-disabled)/.test(token))).toEqual([]);
		},
	);

	it("wraps long market names and reverse quantities instead of truncating them", () => {
		act(() =>
			root.render(
				<PositionReverseConfirmationModal
					open
					marketLabel="HYPERLIQUID-EXTENDED-PERP-USDH"
					currentDirection="long"
					reverseSizeLabel="12,345,678.90123 HYPERLIQUID-EXTENDED"
					onOpenChange={vi.fn()}
					onConfirm={vi.fn()}
				/>,
			),
		);

		const rows = [...container.querySelectorAll<HTMLElement>("dl > div")];
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) {
			expect(row.className).toContain("flex-wrap");
			const value = row.querySelector("dd");
			expect(value?.className).not.toMatch(/\btruncate\b/);
			expect(value?.className).toContain("[overflow-wrap:anywhere]");
		}
	});
});

function getButton(container: HTMLElement, text: string): HTMLButtonElement {
	const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
		(candidate) => candidate.textContent === text,
	);
	if (!button) {
		const available = [...container.querySelectorAll<HTMLButtonElement>("button")].map(
			(candidate) => candidate.textContent,
		);
		throw new Error(`Button not found: ${text}. Available: ${available.join(", ")}`);
	}
	return button;
}
