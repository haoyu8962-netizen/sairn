// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AmountInput } from "@/components/trade/tradebox/deposit/amount-input";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";
import { createI18nRoot } from "./harness/react";

const numberFormatSetting = vi.hoisted(() => ({ locale: "en-US" }));

vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	getResolvedFormatLocale: () => numberFormatSetting.locale,
}));

const defaultProps = {
	amount: "",
	onAmountChange: vi.fn(),
	maxAmount: "10",
	balance: "10.00",
	balanceStatus: "success" as const,
	validation: { valid: true, error: null },
	amountError: null,
	isPending: false,
	onSubmit: vi.fn(),
};

describe("deposit AmountInput accessibility", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		numberFormatSetting.locale = "en-US";
		vi.clearAllMocks();
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("writes the wallet balance with the number-format separators while Max fills the protocol amount", () => {
		const onAmountChange = vi.fn();
		act(() => {
			root.render(
				createElement(AmountInput, {
					...defaultProps,
					balance: "1234.567891",
					maxAmount: "1234.567891",
					onAmountChange,
				}),
			);
		});
		expect(container.textContent).toContain("Available: 1,234.567891 USDC");

		numberFormatSetting.locale = "fr-FR";
		act(() => notifyNumberFormatChange());
		expect(container.textContent).toContain("Available: 1\u00a0234,567891 USDC");
		const max = [...container.querySelectorAll("button")].find((button) => button.textContent === "Max");
		act(() => max?.click());
		expect(onAmountChange).toHaveBeenCalledWith("1234.567891");
	});

	it("associates a visible validation helper with the invalid amount input", () => {
		act(() => {
			root.render(
				createElement(AmountInput, {
					...defaultProps,
					validation: { valid: false, error: "Enter a valid deposit amount" },
					amountError: "Enter a valid deposit amount",
				}),
			);
		});

		const input = container.querySelector("input");
		expect(input?.getAttribute("aria-invalid")).toBe("true");
		const helperId = input?.getAttribute("aria-describedby");
		expect(helperId).toBeTruthy();
		const helper = helperId ? document.getElementById(helperId) : null;
		expect(helper?.getAttribute("role")).toBe("alert");
		expect(helper?.textContent).toContain("Enter a valid deposit amount");
	});

	it("disables submission for an operational error without marking the amount as invalid", () => {
		act(() => {
			root.render(
				createElement(AmountInput, {
					...defaultProps,
					validation: { valid: false, error: "The deposit route is unavailable" },
				}),
			);
		});

		const input = container.querySelector("input");
		expect(input?.hasAttribute("aria-describedby")).toBe(false);
		expect(input?.hasAttribute("aria-invalid")).toBe(false);
		const submitButton = [...container.querySelectorAll("button")].find((button) => button.textContent === "Deposit");
		expect(submitButton?.disabled).toBe(true);
		expect(container.querySelector('[role="alert"]')).toBeNull();
	});

	it("does not expose a description, invalid state, or alert without an error", () => {
		act(() => root.render(createElement(AmountInput, defaultProps)));

		const input = container.querySelector("input");
		expect(input?.hasAttribute("aria-describedby")).toBe(false);
		expect(input?.hasAttribute("aria-invalid")).toBe(false);
		expect(container.querySelector('[role="alert"]')).toBeNull();
	});

	it.each(["idle", "loading", "error"] as const)(
		"keeps %s quiet and preserves the draft through recovery",
		(balanceStatus) => {
			const props = { ...defaultProps, amount: "7.123456", balanceStatus, amountError: "Insufficient balance" };
			act(() => root.render(createElement(AmountInput, props)));
			const input = container.querySelector("input");
			const submit = [...container.querySelectorAll("button")].find((button) => button.textContent === "Deposit");
			expect(input?.value).toBe("7.123456");
			expect(input?.disabled).toBe(true);
			expect(submit?.disabled).toBe(true);
			expect(container.querySelector('[role="alert"]')).toBeNull();
			expect(container.textContent).toContain("-- USDC");
			expect(container.textContent).not.toMatch(/Loading|Unavailable|Insufficient balance/);
			act(() => submit?.click());
			expect(defaultProps.onSubmit).not.toHaveBeenCalled();
			act(() => root.render(createElement(AmountInput, { ...props, balanceStatus: "success", amountError: null })));
			expect(container.querySelector("input")).toBe(input);
			expect(input?.value).toBe("7.123456");
			expect(input?.disabled).toBe(false);
			expect(submit?.disabled).toBe(false);
			expect(container.textContent).toContain("10.00 USDC");
		},
	);

	it("allows multi-line amount errors to grow with a top-aligned non-shrinking icon", () => {
		act(() =>
			root.render(
				createElement(AmountInput, {
					...defaultProps,
					amount: "20000000",
					maxAmount: "25000000",
					balance: "25000000",
					validation: { valid: false, error: "Limit exceeded" },
					amountError: "Les dépôts Circle CCTP sont limités à 10 000 000 USDC par transfert.",
				}),
			),
		);

		const alert = container.querySelector<HTMLElement>('[role="alert"]');
		expect(alert).not.toBeNull();
		const tokens = (alert?.className ?? "").split(/\s+/);
		expect(tokens).not.toContain("h-4");
		expect(tokens).toContain("min-h-4");
		expect(tokens).toContain("items-start");
		const icon = alert?.querySelector("svg");
		expect(icon?.getAttribute("class")).toContain("shrink-0");
	});
});
