// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiWalletActionModal } from "@/components/api-wallet/api-wallet-action-modal";
import type { ApiWalletActionView } from "@/components/api-wallet/api-wallet-view";
import { createI18nRoot } from "./harness/react";

const modalState = vi.hoisted(() => ({
	dismissible: true,
	onOpenChange: undefined as ((open: boolean) => void) | undefined,
}));

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({
		children,
		dismissible,
		onOpenChange,
	}: {
		children: ReactNode;
		dismissible: boolean;
		onOpenChange: (open: boolean) => void;
	}) => {
		modalState.dismissible = dismissible;
		modalState.onOpenChange = onOpenChange;
		return <div>{children}</div>;
	},
	Badge: ({ children }: { children: ReactNode }) => <span>{children}</span>,
	Button: ({ children, disabled, onClick }: { children: ReactNode; disabled?: boolean; onClick?: () => void }) => (
		<button type="button" disabled={disabled} onClick={onClick}>
			{children}
		</button>
	),
	Checkbox: () => <input type="checkbox" />,
	ModalContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
	ModalDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
	ModalFooter: ({ children }: { children: ReactNode }) => <footer>{children}</footer>,
	ModalHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
	ModalTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/ui/copy-value-button", () => ({
	CopyValueButton: ({ value }: { value: string }) => <span data-copy={value} />,
}));

function createAction(overrides: Partial<ApiWalletActionView> = {}): ApiWalletActionView {
	return {
		open: true,
		kind: "authorize",
		stage: "review",
		agentName: "grid-bot",
		agentAddress: "0x2222222222222222222222222222222222222222",
		validityLabel: "30 days",
		locked: false,
		...overrides,
	};
}

describe("API wallet action modal", () => {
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
	});

	it.each([
		["embedded", "Signing with your email wallet", "signs the reviewed request automatically"],
		["external", "Waiting for wallet signature", "Confirm the request in the matching master wallet"],
	] as const)("describes the awaiting stage for an %s signer", (signer, title, description) => {
		act(() =>
			root.render(
				<ApiWalletActionModal
					action={createAction({ stage: "awaiting", signer, locked: true })}
					onClose={vi.fn()}
					onConfirm={vi.fn()}
					onVerifyAgain={vi.fn()}
					onTogglePrivateKey={vi.fn()}
					onDownloadCredential={vi.fn()}
					onCredentialSavedChange={vi.fn()}
					onFinish={vi.fn()}
				/>,
			),
		);
		expect(container.textContent).toContain(title);
		expect(container.textContent).toContain(description);
		expect(container.textContent).not.toContain(signer === "embedded" ? "Confirm the request" : "email wallet");
	});

	it.each(["awaiting", "submitted", "reconciling"] as const)("locks dismissal during %s", (stage) => {
		const onClose = vi.fn();
		act(() =>
			root.render(
				<ApiWalletActionModal
					action={createAction({ stage, locked: true })}
					onClose={onClose}
					onConfirm={vi.fn()}
					onVerifyAgain={vi.fn()}
					onTogglePrivateKey={vi.fn()}
					onDownloadCredential={vi.fn()}
					onCredentialSavedChange={vi.fn()}
					onFinish={vi.fn()}
				/>,
			),
		);
		expect(modalState.dismissible).toBe(false);
		act(() => modalState.onOpenChange?.(false));
		expect(onClose).toHaveBeenCalledOnce();
	});

	it("keeps successful credentials open until download and saved acknowledgement", () => {
		const onFinish = vi.fn();
		act(() =>
			root.render(
				<ApiWalletActionModal
					action={createAction({
						stage: "done",
						result: "success",
						privateKey: `0x${"11".repeat(32)}`,
						credentialDownloaded: false,
						credentialSaved: false,
					})}
					onClose={vi.fn()}
					onConfirm={vi.fn()}
					onVerifyAgain={vi.fn()}
					onTogglePrivateKey={vi.fn()}
					onDownloadCredential={vi.fn()}
					onCredentialSavedChange={vi.fn()}
					onFinish={onFinish}
				/>,
			),
		);
		expect(modalState.dismissible).toBe(false);
		const finish = [...container.querySelectorAll("button")].find((button) => button.textContent === "Finish");
		expect(finish?.disabled).toBe(true);
	});

	it("shows a public verification reference for an unknown result", () => {
		const action = createAction({ stage: "done", result: "unknown" });
		act(() =>
			root.render(
				<ApiWalletActionModal
					action={action}
					onClose={vi.fn()}
					onConfirm={vi.fn()}
					onVerifyAgain={vi.fn()}
					onTogglePrivateKey={vi.fn()}
					onDownloadCredential={vi.fn()}
					onCredentialSavedChange={vi.fn()}
					onFinish={vi.fn()}
				/>,
			),
		);
		expect(container.textContent).toContain("Verification reference");
		expect(container.textContent).toContain(action.agentName);
		expect(container.textContent).toContain(action.agentAddress);
		expect(container.textContent).toContain("Verify again");
		expect(container.textContent).toContain("Discard local key");
	});

	function renderAction(action: ApiWalletActionView) {
		act(() =>
			root.render(
				<ApiWalletActionModal
					action={action}
					onClose={vi.fn()}
					onConfirm={vi.fn()}
					onVerifyAgain={vi.fn()}
					onTogglePrivateKey={vi.fn()}
					onDownloadCredential={vi.fn()}
					onCredentialSavedChange={vi.fn()}
					onFinish={vi.fn()}
				/>,
			),
		);
	}

	it("keeps both executor addresses and the network visible in review, with no browser key to save or discard", () => {
		const owner = `0x${"1".repeat(40)}`;
		const action = createAction({
			kind: "executor",
			agentName: "sairn-ai",
			executorOwner: owner,
			executorNetwork: "Mainnet",
			validityLabel: "7 days",
		});
		renderAction(action);
		expect(container.textContent).toContain("Mainnet");
		expect(container.textContent).toContain("7 days");
		expect(container.textContent).toContain("entire balance");
		expect(container.textContent).toContain("Sign and authorize");
		for (const address of [owner, action.agentAddress]) {
			const element = [...container.querySelectorAll("bdi")].find((node) => node.textContent === address);
			expect(element?.dir).toBe("ltr");
			expect(element?.parentElement?.className).toContain("break-all");
			expect(element?.closest(".truncate")).toBeNull();
		}
		expect(container.textContent).not.toContain("Download");
		renderAction({ ...action, stage: "done", result: "unknown" });
		expect(container.textContent).toContain("Verify again");
		expect(container.textContent).not.toMatch(/discard|download|Sign and authorize/i);
		renderAction({ ...action, stage: "done", result: "success" });
		expect(container.textContent).toContain("press Enter");
		expect(container.textContent).not.toMatch(/discard|download|private key/i);
		expect(container.querySelector("footer button")?.hasAttribute("disabled")).toBe(false);
		expect(modalState.dismissible).toBe(true);
	});

	it("warns in the review that a request from someone else must be refused", () => {
		renderAction(
			createAction({
				kind: "executor",
				agentName: "sairn-ai",
				executorOwner: `0x${"1".repeat(40)}`,
				executorNetwork: "Mainnet",
				validityLabel: "7 days",
			}),
		);
		const alerts = [...container.querySelectorAll('[role="alert"]')];
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.textContent).toContain("If someone sent you this request, stop.");
		expect(alerts[0]?.textContent).toContain("entire balance");
	});

	it("keeps the confirm control named after its action while fresh data is checked", () => {
		renderAction(createAction({ stage: "review", locked: true }));

		const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")];
		const confirm = buttons.find((button) => button.textContent === "Sign and authorize");
		expect(confirm?.disabled).toBe(true);
		expect(container.querySelector("footer button")).not.toBeNull();
		expect(buttons.some((button) => button.textContent?.includes("Checking"))).toBe(false);
		expect(container.querySelector("output")?.textContent).toContain("Checking fresh API wallet data");
	});

	it("shows progress in the dialog body without a placeholder button", () => {
		renderAction(createAction({ stage: "submitted", locked: true }));

		expect(container.querySelector("footer button")).toBeNull();
		expect(container.textContent).toContain("Submitting to Hyperliquid");
		expect(container.textContent).not.toContain("Processing…");
		expect(container.querySelector(".animate-spin")).toBeNull();
	});

	it.each([
		[{ stage: "awaiting", signer: "external" }, "wallet-awaiting"],
		[{ stage: "awaiting", signer: "embedded" }, "submitting"],
		[{ stage: "submitted" }, "submitting"],
		[{ stage: "reconciling" }, "awaiting-result"],
		[{ stage: "done", result: "success" }, "success"],
		[{ stage: "done", result: "rejected" }, "cancelled"],
		[{ stage: "done", result: "apiError" }, "error"],
		[{ stage: "done", result: "unknown" }, "unknown"],
	] as const)("draws the %o state with the %s motion", (state, motion) => {
		renderAction(createAction({ locked: state.stage !== "done", ...state }));

		expect(container.querySelector("svg[data-brand-motion]")?.getAttribute("data-brand-motion")).toBe(motion);
	});

	it("announces the current, completed, and failed action steps", () => {
		act(() =>
			root.render(
				<ApiWalletActionModal
					action={createAction({ stage: "submitted", locked: true })}
					onClose={vi.fn()}
					onConfirm={vi.fn()}
					onVerifyAgain={vi.fn()}
					onTogglePrivateKey={vi.fn()}
					onDownloadCredential={vi.fn()}
					onCredentialSavedChange={vi.fn()}
					onFinish={vi.fn()}
				/>,
			),
		);

		const currentStep = container.querySelector('li[aria-current="step"]');
		expect(currentStep?.textContent).toContain("Submit");
		const completedSteps = [...container.querySelectorAll("li")].filter((step) =>
			step.textContent?.includes("Completed"),
		);
		expect(completedSteps).toHaveLength(2);

		act(() =>
			root.render(
				<ApiWalletActionModal
					action={createAction({ stage: "done", result: "apiError", errorMessage: "Rejected" })}
					onClose={vi.fn()}
					onConfirm={vi.fn()}
					onVerifyAgain={vi.fn()}
					onTogglePrivateKey={vi.fn()}
					onDownloadCredential={vi.fn()}
					onCredentialSavedChange={vi.fn()}
					onFinish={vi.fn()}
				/>,
			),
		);
		const failedStep = [...container.querySelectorAll("li")].find((step) => step.textContent?.includes("Failed"));
		expect(failedStep?.textContent).toContain("Submit");
	});
});
