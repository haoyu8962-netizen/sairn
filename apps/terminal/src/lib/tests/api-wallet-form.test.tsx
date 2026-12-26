// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { createExecutorPairing } from "@sairn/hl-core/executor-pairing";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExecutorForm } from "@/components/api-wallet/api-wallet-executor-form";
import { ApiWalletForm } from "@/components/api-wallet/api-wallet-form";
import { CopyValueButton } from "@/components/ui/copy-value-button";
import { createI18nRoot } from "./harness/react";

const testState = vi.hoisted(() => ({ isMobile: true }));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => testState.isMobile }));

describe("API wallet form accessibility", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		testState.isMobile = true;
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("copies only on request without invoking review or reading the clipboard", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		const readText = vi.fn();
		const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText, readText } });
		const accountCode = vi.fn().mockReturnValue("sairn-account:synthetic");
		const onReview = vi.fn();
		const executor = { open: true, disabled: false, onReview, onToggle: vi.fn(), accountCode };
		try {
			act(() => root.render(<ExecutorForm executor={executor} hasAgents={false} />));
			expect(accountCode).not.toHaveBeenCalled();
			const button = Array.from(container.querySelectorAll("button")).find(
				(b) => b.textContent === "Copy account code",
			);
			expect(button).toBeTruthy();
			await act(async () => button?.click());
			expect(writeText).toHaveBeenCalledWith("sairn-account:synthetic");
			expect(readText).not.toHaveBeenCalled();
			expect(onReview).not.toHaveBeenCalled();
			act(() => root.render(<ExecutorForm executor={executor} hasAgents />));
			expect(container.textContent).not.toContain("Copy account code");
		} finally {
			if (original) Object.defineProperty(navigator, "clipboard", original);
			else Reflect.deleteProperty(navigator, "clipboard");
		}
	});

	it("only reviews manually supplied executor data and preserves both fields across a language change", () => {
		const owner = `0x${"a".repeat(40)}`;
		const agent = `0x${"b".repeat(40)}`;
		const input = createExecutorPairing("mainnet", owner, agent, Date.now());
		const onReview = vi.fn().mockReturnValue(false);
		const executor = { open: true, disabled: false, onReview, onToggle: vi.fn() };
		const previousUrl = window.location.href;
		const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		function enter(field: HTMLInputElement, value: string) {
			act(() => {
				setValue?.call(field, value);
				field.dispatchEvent(new Event("input", { bubbles: true }));
			});
		}
		try {
			window.history.replaceState(null, "", `/api-wallet?request=${input.request}#${input.check}`);
			act(() => root.render(<ExecutorForm executor={executor} hasAgents={false} />));
			const [request, check] = Array.from(container.querySelectorAll("input"));
			const button = container.querySelector("button");
			if (!request || !check || !button) throw new Error("Missing executor form controls");
			expect(request.value).toBe("");
			expect(check.value).toBe("");
			expect(button.disabled).toBe(true);
			enter(request, agent);
			expect(request.value).toBe("");
			expect(container.querySelector('[role="alert"]')).not.toBeNull();
			enter(request, input.request);
			enter(check, input.check);
			act(() => i18n.loadAndActivate({ locale: "zh", messages: {} }));
			expect(request.value).toBe(input.request);
			expect(check.value).toBe(input.check);
			expect(onReview).not.toHaveBeenCalled();
			act(() => button.click());
			expect(onReview).toHaveBeenCalledExactlyOnceWith(input);
			expect(container.querySelector('[role="alert"]')).not.toBeNull();
			enter(request, input.request.slice(0, -1));
			expect(check.value).toBe("");
			expect(button.disabled).toBe(true);
			act(() => root.render(<ExecutorForm executor={executor} hasAgents />));
			expect(request.disabled).toBe(true);
			expect(button.disabled).toBe(true);
			expect(container.textContent).toContain("dedicated account");
		} finally {
			window.history.replaceState(null, "", previousUrl);
			act(() => i18n.loadAndActivate({ locale: "en", messages: {} }));
		}
	});

	it("exposes mobile validity as a labelled single-selection radio group", () => {
		const onValidityChange = vi.fn();
		act(() =>
			root.render(
				<ApiWalletForm
					pageState="normal"
					name="grid-bot"
					validityDays={90}
					canGenerate
					canAuthorize
					onNameChange={vi.fn()}
					onValidityChange={onValidityChange}
					onGenerate={vi.fn()}
					onAuthorize={vi.fn()}
					onConnect={vi.fn()}
				/>,
			),
		);

		const group = container.querySelector<HTMLElement>('[role="radiogroup"]');
		const radios = [...container.querySelectorAll<HTMLElement>('[role="radio"]')];
		const groupLabel = group?.getAttribute("aria-labelledby");

		expect(group).not.toBeNull();
		expect(groupLabel).toBeTruthy();
		expect(document.getElementById(groupLabel ?? "")?.textContent).toBe("Validity");
		expect(radios).toHaveLength(3);
		expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);

		act(() => radios[2]?.click());
		expect(onValidityChange).toHaveBeenCalledExactlyOnceWith(180);
	});

	it("keeps mobile generate and text-copy controls on the 44px touch-target contract", () => {
		act(() =>
			root.render(
				<ApiWalletForm
					pageState="normal"
					name=""
					validityDays={90}
					canGenerate
					canAuthorize={false}
					onNameChange={vi.fn()}
					onValidityChange={vi.fn()}
					onGenerate={vi.fn()}
					onAuthorize={vi.fn()}
					onConnect={vi.fn()}
				/>,
			),
		);

		const generate = [...container.querySelectorAll("button")].find((button) => button.textContent === "Generate");
		expect(generate?.className).toContain("touch-target");

		act(() => root.render(<CopyValueButton value="0x1111111111111111111111111111111111111111" />));
		const copy = container.querySelector("button");
		expect(copy?.className).toContain("touch-target");
	});

	it("retains the compact desktop select and two-column narrow-desktop grid", () => {
		testState.isMobile = false;
		act(() =>
			root.render(
				<ApiWalletForm
					pageState="normal"
					name=""
					validityDays={90}
					canGenerate
					canAuthorize={false}
					onNameChange={vi.fn()}
					onValidityChange={vi.fn()}
					onGenerate={vi.fn()}
					onAuthorize={vi.fn()}
					onConnect={vi.fn()}
				/>,
			),
		);

		expect(container.querySelector('[role="radiogroup"]')).toBeNull();
		const formGrid = [...container.querySelectorAll("div")].find((element) =>
			element.className.includes("min-[1200px]:[grid-template-columns:var(--api-wallet-form-columns)]"),
		);
		expect(formGrid?.className).toContain("grid-cols-2");
	});
});
