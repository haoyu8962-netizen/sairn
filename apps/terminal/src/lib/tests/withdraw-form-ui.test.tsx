// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WithdrawForm } from "@/components/trade/tradebox/deposit/withdraw-form";
import { LOADING_INDICATOR_SELECTOR } from "./harness/loading-indicator";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("WithdrawForm UI", () => {
	let container: HTMLDivElement;
	let root: Root;
	async function renderForm(overrides: Partial<ComponentProps<typeof WithdrawForm>> = {}) {
		const props: ComponentProps<typeof WithdrawForm> = {
			amount: "2.50",
			onAmountChange: vi.fn(),
			destination: "",
			onDestinationChange: vi.fn(),
			destinationRequired: false,
			destinationError: null,
			isMobile: false,
			available: "12.34",
			maxAmount: "12.34",
			route: "arbitrum-cctp",
			routingStatus: "ready",
			routeChanged: false,
			routeFee: "0.20",
			activationFee: "0",
			showActivationFee: false,
			prerequisitesPending: false,
			prerequisiteError: null,
			canRetryPrerequisites: false,
			onRetryPrerequisites: vi.fn(),
			validation: { valid: true, error: null },
			canSubmit: true,
			isPending: false,
			onSubmit: vi.fn(),
			...overrides,
		};
		await act(async () => {
			root.render(
				<I18nProvider i18n={i18n}>
					<WithdrawForm {...props} />
				</I18nProvider>,
			);
		});
		return props;
	}

	function getButton(text: string) {
		const button = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((element) =>
			element.textContent?.startsWith(text),
		);
		expect(button).toBeDefined();
		return button as HTMLButtonElement;
	}

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("keeps dynamic withdrawal data and actions in the redesigned form", async () => {
		const onAmountChange = vi.fn();
		const onDestinationChange = vi.fn();
		const onSubmit = vi.fn();

		await act(async () => {
			root.render(
				<I18nProvider i18n={i18n}>
					<WithdrawForm
						amount="2.5"
						onAmountChange={onAmountChange}
						destination="0x1111111111111111111111111111111111111111"
						onDestinationChange={onDestinationChange}
						destinationRequired
						destinationError={null}
						isMobile={false}
						available="12.34"
						maxAmount="12.34"
						route="arbitrum-cctp"
						routingStatus="ready"
						routeChanged={false}
						routeFee="0.2"
						activationFee="1"
						showActivationFee
						prerequisitesPending={false}
						prerequisiteError={null}
						canRetryPrerequisites={false}
						onRetryPrerequisites={vi.fn()}
						validation={{ valid: true, error: null }}
						canSubmit
						isPending={false}
						onSubmit={onSubmit}
					/>
				</I18nProvider>,
			);
		});

		const form = container.firstElementChild as HTMLElement;
		expect(form.className).toContain("font-market-close");
		expect(form.querySelector("h3")?.textContent).toBe("Withdraw USDC to Arbitrum");
		expect(form.querySelectorAll('[role="combobox"]')).toHaveLength(0);
		expect(form.querySelector('[data-slot="funds-route-details"]')?.textContent).toContain("Arbitrum (CCTP)");
		expect(form.textContent).toContain("Minimum");
		expect(form.textContent).toContain("Depends on network confirmation");

		const amountInput = form.querySelector<HTMLInputElement>('input[placeholder="0.00"]');
		expect(amountInput?.value).toBe("2.5");
		expect(amountInput?.getAttribute("aria-invalid")).toBeNull();
		const destinationInput = form.querySelector<HTMLInputElement>('input[aria-label="Destination address"]');
		expect(destinationInput?.dir).toBe("ltr");
		expect(destinationInput?.getAttribute("autocapitalize")).toBe("none");

		const maxButton = Array.from(form.querySelectorAll<HTMLButtonElement>("button")).find((button) =>
			button.textContent?.includes("Max: 12.34"),
		);
		expect(maxButton).toBeDefined();
		act(() => maxButton?.click());
		expect(onAmountChange).toHaveBeenCalledWith("12.34");

		expect(form.textContent).toContain("$0.20");
		expect(form.textContent).toContain("$1.00");
		expect(form.textContent).toContain("$2.30");

		const submitButton = Array.from(form.querySelectorAll<HTMLButtonElement>("button")).find(
			(button) => button.textContent === "Withdraw to Arbitrum",
		);
		expect(submitButton?.disabled).toBe(false);
		expect(submitButton?.className).toContain("min-h-11");
		act(() => submitButton?.click());
		expect(onSubmit).toHaveBeenCalledOnce();
	});

	it.each([
		["12.349999", "12.34"],
		["999999999999.999999", "999999999999.99"],
	])("floors the exact Max balance %s to the configured two decimal places", async (maxAmount, expected) => {
		const { onAmountChange } = await renderForm({ maxAmount });
		act(() => getButton("Max:").click());
		expect(onAmountChange).toHaveBeenCalledExactlyOnceWith(expected);
	});

	it.each(["loading", "error", "unknown"] as const)(
		"keeps passive route %s quiet, preserves the draft and blocks submission until recovery",
		async (routingStatus) => {
			const pending = routingStatus === "loading";
			const props = await renderForm({ routingStatus, prerequisitesPending: pending, canSubmit: false });
			const input = container.querySelector<HTMLInputElement>('input[placeholder="0.00"]');
			expect(input?.value).toBe("2.50");
			expect(container.querySelector('[role="alert"]')).toBeNull();
			expect(container.textContent).not.toContain("Checking the current");
			expect(container.textContent).not.toContain("Unable to verify");
			expect(container.textContent).not.toContain("Processing");
			expect(container.textContent).not.toContain("Arbitrum (CCTP)");
			expect(container.textContent).not.toContain("$0.20");
			expect(container.firstElementChild?.getAttribute("aria-busy")).toBe(String(pending));
			expect(getButton("Withdraw").disabled).toBe(true);
			act(() => getButton("Withdraw").click());
			expect(props.onSubmit).not.toHaveBeenCalled();
			if (!pending) {
				act(() => getButton("Retry").click());
				expect(props.onRetryPrerequisites).toHaveBeenCalledOnce();
			}
			await renderForm({ ...props, routingStatus: "ready", prerequisitesPending: false, canSubmit: true });
			expect(container.querySelector('input[placeholder="0.00"]')).toBe(input);
			expect(input?.value).toBe("2.50");
			expect(getButton("Withdraw").disabled).toBe(false);
			expect(container.textContent).toContain("Arbitrum (CCTP)");
			expect(container.textContent).toContain("$0.20");
		},
	);

	it("keeps the retry slot in place, hidden and inert, while there is nothing to retry", async () => {
		const props = await renderForm({ canSubmit: true, canRetryPrerequisites: false });
		const slot = container.querySelector<HTMLButtonElement>('[data-withdraw-slot="retry"]');
		expect(slot?.className).toContain("invisible");
		expect(slot?.className.split(/\s+/u)).not.toContain("hidden");
		expect(slot?.getAttribute("aria-hidden")).toBe("true");
		expect(slot?.disabled).toBe(true);
		await renderForm({ ...props, canSubmit: false, canRetryPrerequisites: true });
		expect(container.querySelector('[data-withdraw-slot="retry"]')).toBe(slot);
		expect(slot?.className).not.toContain("invisible");
		expect(slot?.getAttribute("aria-hidden")).toBeNull();
		expect(slot?.disabled).toBe(false);
	});

	it("offers a neutral retry for passive prerequisites and keeps its action label during refresh", async () => {
		const props = await renderForm({ canSubmit: false, canRetryPrerequisites: true });
		expect(container.querySelector('[role="alert"]')).toBeNull();
		act(() => getButton("Retry").click());
		expect(props.onRetryPrerequisites).toHaveBeenCalledOnce();
		await renderForm({ ...props, prerequisitesPending: true });
		expect(getButton("Retry").disabled).toBe(true);
		expect(getButton("Withdraw").disabled).toBe(true);
		expect(container.textContent).not.toContain("Processing");
	});

	it.each([
		{ routingPreflightFailed: true, routingStatus: "error" as const, expected: "Unable to verify the current" },
		{ routeChanged: true, expected: "The Hyperliquid withdrawal route changed" },
		{ prerequisiteError: "Withdrawal eligibility check failed after submission", expected: "Withdrawal eligibility" },
	])("retains requested-action feedback: $expected", async ({ expected, ...overrides }) => {
		await renderForm({ ...overrides, canSubmit: false });
		expect(container.querySelector('[role="alert"]')?.textContent).toContain(expected);
		expect(getButton("Withdraw").disabled).toBe(true);
	});

	it("keeps the button name and only disables it during an actual withdrawal attempt", async () => {
		const { onSubmit } = await renderForm({ isPending: true });
		expect(container.textContent).not.toContain("Processing");
		expect(container.querySelector(LOADING_INDICATOR_SELECTOR)).toBeNull();
		expect(getButton("Withdraw").disabled).toBe(true);
		act(() => getButton("Withdraw").click());
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it("rounds a sub-cent protocol minimum up to the first amount the field accepts, never down", async () => {
		await renderForm({ routeFee: "0.200001" });
		expect(container.textContent).toContain("Minimum 0.41 USDC");
	});

	it("labels Max with the exact amount it fills, without rounding through a JavaScript number", async () => {
		const onAmountChange = vi.fn();
		await renderForm({ maxAmount: "1000000000000000.999999", onAmountChange });
		expect(container.textContent).toContain("Max: 1,000,000,000,000,000.99");
		act(() => getButton("Max").click());
		expect(onAmountChange).toHaveBeenCalledWith("1000000000000000.99");
	});

	it("never rounds the USDC held in the Spot account up", async () => {
		await renderForm({ showSpotFundsNotice: true, spotAvailable: "1234.999" });
		expect(container.textContent).toContain("Funds are in Spot account: 1,234.99 USDC");
	});

	it("keeps the external owner destination a focusable read-only field on desktop", async () => {
		const destination = "0x1111111111111111111111111111111111111111";
		await renderForm({ destination, destinationRequired: false });
		const input = container.querySelector<HTMLInputElement>('input[aria-label="Destination address"]');
		expect(input?.value).toBe(destination);
		expect(input?.readOnly).toBe(true);
		expect(input?.disabled).toBe(false);
		expect(input?.dir).toBe("ltr");
		expect(container.querySelector(`label[for="${input?.id}"]`)?.textContent).toBe("Destination address");
		expect(container.querySelector('[data-slot="withdraw-destination"]')).toBeNull();
	});

	it("wraps the external owner destination as text on the phone layout", async () => {
		const destination = "0x1111111111111111111111111111111111111111";
		await renderForm({ destination, destinationRequired: false, isMobile: true });
		expect(container.querySelector('input[aria-label="Destination address"]')).toBeNull();
		const address = container.querySelector<HTMLElement>('[data-slot="withdraw-destination"]');
		expect(address?.textContent).toBe(destination);
		expect(address?.dir).toBe("ltr");
		expect(address?.firstElementChild?.className).toContain("break-all");
		expect(address?.previousElementSibling?.textContent).toBe("Destination address");
	});

	it("keeps an email wallet's destination editable on the phone layout", async () => {
		const { onDestinationChange } = await renderForm({ destinationRequired: true, isMobile: true });
		const input = container.querySelector<HTMLInputElement>('input[aria-label="Destination address"]');
		expect(input?.readOnly).toBe(false);
		expect(container.querySelector('[data-slot="withdraw-destination"]')).toBeNull();
		const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		await act(async () => {
			setValue?.call(input, "0x2222222222222222222222222222222222222222");
			input?.dispatchEvent(new Event("input", { bubbles: true }));
		});
		expect(onDestinationChange).toHaveBeenCalledWith("0x2222222222222222222222222222222222222222");
	});

	it("shows a visible focus style on the amount field container in normal and error states", async () => {
		await renderForm({ validation: { valid: true, error: null } });
		const amountInput = container.querySelector<HTMLInputElement>('input[placeholder="0.00"]');
		const amountFrame = amountInput?.closest("div.border");
		expect(amountFrame?.className).toContain("focus-within:border-market-close-focus");
		expect(amountFrame?.className).toContain("focus-within:ring-2");

		await renderForm({ validation: { valid: false, error: "Amount exceeds available balance" } });
		const errorFrame = container.querySelector<HTMLInputElement>('input[placeholder="0.00"]')?.closest("div.border");
		expect(errorFrame?.className).toContain("focus-within:border-market-close-danger");
		expect(errorFrame?.className).toContain("focus-within:ring-market-close-danger/20");
	});
});
