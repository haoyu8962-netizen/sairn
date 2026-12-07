// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import {
	assertExchangeSigningDeadline,
	type ExchangeSigningDeadlineSlot,
	hasExchangeActionDeadlinePassed,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import { createMobileAgentApproval } from "@sairn/hl-react/signing/mobile-agent";
import { onlineManager } from "@tanstack/react-query";
import { act, createElement, Fragment, type ReactNode } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createActionError } from "@/lib/errors/action-error";
import { createI18nRoot } from "./harness/react";

const NOW_MS = 1_779_364_227_000;
const USER_ADDRESS = "0x1111111111111111111111111111111111111111";
const AGENT_PRIVATE_KEY = `0x${"ab".repeat(32)}` as const;
const AGENT_ADDRESS = "0x2222222222222222222222222222222222222222";
const AGENT_VALID_UNTIL_MS = NOW_MS + 30 * 24 * 60 * 60 * 1000;
const AGENT_NAME = `Mobile QR valid_until ${AGENT_VALID_UNTIL_MS}`;
const BUILDER_ADDRESS = "0x9999999999999999999999999999999999999999";
const IDENTITY_CHANGED = msg`The active wallet or network changed. Review the account and try again.`;
const NOT_SENT_IN_TIME = "The checks before this request took too long. Nothing was signed or sent. Try again.";

interface ApprovalCallOptions {
	applicationReview?: string;
	deadline?: ExchangeSigningDeadlineSlot;
	signal?: AbortSignal;
}

const APPROVAL_ACKNOWLEDGED = { status: "ok", response: { type: "default" } };

// The real hook refuses an expired deadline before it creates a signer (use-explicit-agent-approval.test.tsx).
async function approveWithinDeadline(_params: unknown, options?: ApprovalCallOptions) {
	if (options?.deadline) assertExchangeSigningDeadline(options.deadline);
	return APPROVAL_ACKNOWLEDGED;
}

const testState = vi.hoisted(() => ({
	approveAgent: vi.fn(),
	builderFeeKnown: true,
	extraAgents: vi.fn(),
	needsBuilderFee: false,
	maxBuilderFee: vi.fn(),
	onOpenChangeComplete: undefined as ((open: boolean) => void) | undefined,
	features: { enabled: true },
	hasWalletAccess: true,
	isMobile: false,
	qrToCanvas: vi.fn(),
	walletAddress: "0x1111111111111111111111111111111111111111" as `0x${string}` | undefined,
}));

function renderChildren(children: ReactNode) {
	return createElement(Fragment, null, children);
}

function Icon({ className }: { className?: string }) {
	return createElement("span", { className, "aria-hidden": true });
}

vi.mock("@lingui/react/macro", () => ({
	Trans: ({ children }: { children: ReactNode }) => renderChildren(children),
}));

vi.mock("@phosphor-icons/react", () => ({
	DeviceMobileIcon: Icon,
	QrCodeIcon: Icon,
	SealCheckIcon: Icon,
	SpinnerGapIcon: Icon,
	WarningCircleIcon: Icon,
	WarningIcon: Icon,
}));

vi.mock("@/hooks/use-mobile", () => ({
	useIsMobile: () => testState.isMobile,
}));

vi.mock("@sairn/ui", () => ({
	AdaptiveModal: ({
		children,
		onOpenChange,
		onOpenChangeComplete,
		open,
		presentation,
	}: {
		children: ReactNode;
		onOpenChange: (open: boolean) => void;
		onOpenChangeComplete?: (open: boolean) => void;
		open: boolean;
		presentation?: string;
	}) => {
		testState.onOpenChangeComplete = onOpenChangeComplete;
		return open
			? createElement(
					"div",
					{ "data-presentation": presentation, role: "dialog" },
					createElement("button", { onClick: () => onOpenChange(false), type: "button" }, "Close modal"),
					children,
				)
			: null;
	},
	Button: ({
		children,
		className,
		iconLeft,
		iconRight,
		intent: _intent,
		size: _size,
		type: _type,
		variant: _variant,
		...props
	}: {
		children: ReactNode;
		className?: string;
		iconLeft?: ReactNode;
		iconRight?: ReactNode;
		intent?: string;
		size?: string;
		type?: "button" | "reset" | "submit";
		variant?: string;
		[key: string]: unknown;
	}) => createElement("button", { ...props, className, type: "button" }, iconLeft, children, iconRight),
	ModalContent: ({ children }: { children: ReactNode }) => renderChildren(children),
	ModalDescription: ({ children }: { children: ReactNode }) => createElement("p", null, children),
	ModalFooter: ({ children }: { children: ReactNode }) => createElement("footer", null, children),
	ModalHeader: ({ children }: { children: ReactNode }) => createElement("header", null, children),
	ModalTitle: ({ children }: { children: ReactNode }) => createElement("h2", null, children),
}));

vi.mock("@sairn/hl-react/signing/mobile-agent", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@sairn/hl-react/signing/mobile-agent")>();
	return {
		...actual,
		createMobileAgentApproval: vi.fn(() => ({
			agentNameBase: "Mobile QR",
			agentName: AGENT_NAME,
			agentValidUntilMs: AGENT_VALID_UNTIL_MS,
			privateKey: AGENT_PRIVATE_KEY,
			publicKey: AGENT_ADDRESS,
		})),
	};
});

vi.mock("@/config/mobile-pairing", () => ({
	MOBILE_PAIRING_FEATURES: testState.features,
}));

vi.mock("@/hooks/wallet/use-explicit-agent-approval", () => ({
	useExplicitAgentApproval: () => ({
		isPending: false,
		mutateAsync: testState.approveAgent,
	}),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		hasWalletAccess: testState.hasWalletAccess,
		walletAddress: testState.walletAddress,
		walletIntent: "embedded",
	}),
}));

vi.mock("@tanstack/react-router", () => ({
	Link: ({ children, onClick, to }: { children: ReactNode; onClick?: () => void; to: string }) =>
		createElement("a", { href: to, onClick }, children),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => ({
		builderConfig: { b: BUILDER_ADDRESS, f: 10 },
		env: "Mainnet",
		info: { extraAgents: testState.extraAgents, maxBuilderFee: testState.maxBuilderFee },
	}),
	useTradingStatus: () => ({
		needsBuilderFee: testState.builderFeeKnown && testState.needsBuilderFee,
		isBuilderFeeReady: testState.builderFeeKnown && !testState.needsBuilderFee,
	}),
}));

vi.mock("qrcode", () => ({
	toCanvas: testState.qrToCanvas,
}));

async function flushAsyncWork(times = 12) {
	await act(async () => {
		for (let index = 0; index < times; index += 1) await Promise.resolve();
	});
}

async function advanceTime(ms: number) {
	await act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});
	await flushAsyncWork();
}

function getButton(container: HTMLElement, text: string) {
	const button = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent?.includes(text));
	if (!button) throw new Error(`Button not found: ${text}`);
	return button;
}

function findButton(container: HTMLElement, text: string) {
	return [...container.querySelectorAll("button")].find((candidate) => candidate.textContent?.includes(text));
}

function dispatchPointer(target: Element, type: string) {
	target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
}

describe("MobileAgentSyncModal", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		vi.useFakeTimers({ now: NOW_MS });
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		testState.walletAddress = USER_ADDRESS;
		testState.hasWalletAccess = true;
		testState.isMobile = false;
		testState.features.enabled = true;
		testState.approveAgent.mockReset();
		testState.approveAgent.mockImplementation(approveWithinDeadline);
		testState.builderFeeKnown = true;
		testState.needsBuilderFee = false;
		testState.extraAgents.mockReset();
		testState.extraAgents.mockResolvedValue([]);
		testState.maxBuilderFee.mockReset();
		testState.maxBuilderFee.mockImplementation(async () => (testState.needsBuilderFee ? 0 : 10));
		testState.qrToCanvas.mockReset();
		testState.qrToCanvas.mockResolvedValue(undefined);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		i18n.loadAndActivate({ locale: "en", messages: {} });
		vi.clearAllMocks();
		vi.useRealTimers();
	});

	async function renderModal(onOpenChange = vi.fn(), open = true) {
		const { MobileAgentSyncModal } = await import("@/components/trade/components/mobile-agent-sync-modal");
		act(() => {
			root.render(createElement(MobileAgentSyncModal, { open, onOpenChange }));
		});
		await flushAsyncWork();
		return onOpenChange;
	}

	async function approve() {
		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();
		expect(container.textContent).toContain("Hold to reveal");
	}

	async function reveal() {
		dispatchPointer(getButton(container, "Hold to reveal"), "pointerdown");
		await advanceTime(2_000);
	}

	it("uses a drawer at the terminal mobile breakpoint", async () => {
		testState.isMobile = true;
		await renderModal();

		expect(container.querySelector('[role="dialog"]')?.getAttribute("data-presentation")).toBe("drawer");
	});

	it("signs only after the explicit approval click and keeps the QR hidden until it is revealed", async () => {
		await renderModal();

		expect(testState.approveAgent).not.toHaveBeenCalled();
		expect(container.textContent).toContain(
			"On your phone, open Sairn, tap Connect, then Link Desktop Wallet and scan this code.",
		);
		expect(container.textContent).toContain("The QR can trade but not withdraw.");
		expect(container.textContent).toContain("including one linked in the Hyperliquid app");
		expect(container.querySelector("canvas")).toBeNull();

		await approve();

		expect(testState.approveAgent).toHaveBeenCalledTimes(1);
		expect(testState.approveAgent).toHaveBeenCalledWith(
			{ agentAddress: AGENT_ADDRESS, agentName: AGENT_NAME },
			{
				signal: expect.any(AbortSignal),
				applicationReview: "confirmed",
				deadline: { current: { queuedAt: NOW_MS, queuedAtMonotonic: expect.any(Number), deadlineMs: 15_000 } },
			},
		);
		expect(container.querySelector("canvas")).toBeNull();
		expect(findButton(container, "Approve mobile trading key")).toBeUndefined();
	});

	it("keeps the approve control named and disabled while the wallet signs", async () => {
		testState.approveAgent.mockImplementation(() => new Promise<void>(() => {}));
		await renderModal();
		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();

		const button = getButton(container, "Approve mobile trading key");
		expect(button.hasAttribute("disabled")).toBe(true);
		expect(container.textContent).not.toContain("...");
		act(() => button.click());
		expect(testState.approveAgent).toHaveBeenCalledTimes(1);
	});

	it("shows an approval failure in the active language and follows a language switch", async () => {
		testState.approveAgent.mockRejectedValueOnce(createActionError("identity-changed"));
		await renderModal();
		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();

		expect(container.querySelector('[role="alert"]')?.textContent).toBe(
			"The active wallet or network changed. Review the account and try again.",
		);

		act(() =>
			i18n.loadAndActivate({
				locale: "zh",
				messages: { [IDENTITY_CHANGED.id]: "当前钱包或网络已变化。请检查账户后重试。" },
			}),
		);

		expect(container.querySelector('[role="alert"]')?.textContent).toBe("当前钱包或网络已变化。请检查账户后重试。");
	});

	it.each([
		["an empty object", {}],
		["no answer", undefined],
		["an ok status without a response", { status: "ok" }],
		["another response type", { status: "ok", response: { type: "order", data: { statuses: [] } } }],
	])(
		"offers no QR when Hyperliquid answers the approval with %s instead of its documented acknowledgement",
		async (_case, answer) => {
			testState.approveAgent.mockImplementationOnce(async (params: unknown, options?: ApprovalCallOptions) => {
				await approveWithinDeadline(params, options);
				return answer;
			});
			await renderModal();
			act(() => getButton(container, "Approve mobile trading key").click());
			await flushAsyncWork();

			expect(testState.approveAgent).toHaveBeenCalledTimes(1);
			expect(container.textContent).not.toContain("Hold to reveal");
			expect(container.querySelector("canvas")).toBeNull();
			expect(container.querySelector('[role="alert"]')?.textContent).toBe(
				"The request status could not be confirmed. Review your account before retrying.",
			);
			expect(getButton(container, "Approve mobile trading key").hasAttribute("disabled")).toBe(false);
		},
	);

	it("shows the signing failure and lets the user approve again", async () => {
		testState.approveAgent.mockRejectedValueOnce(new Error("User rejected the request"));
		await renderModal();
		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();

		expect(container.querySelector('[role="alert"]')).not.toBeNull();
		expect(container.textContent).not.toContain("Hold to reveal");
		expect(getButton(container, "Approve mobile trading key").hasAttribute("disabled")).toBe(false);

		await approve();
		expect(testState.approveAgent).toHaveBeenCalledTimes(2);
	});

	it("reveals the QR after a two-second hold and closes the dialog after sixty seconds", async () => {
		const onOpenChange = await renderModal();
		await approve();

		const holdButton = getButton(container, "Hold to reveal");
		expect(holdButton.hasAttribute("aria-label")).toBe(false);
		const hint = document.getElementById(holdButton.getAttribute("aria-describedby") ?? "");
		expect(hint?.textContent).toBe("Hold for 2 seconds to reveal the QR code");
		for (const circle of holdButton.querySelectorAll("circle")) {
			expect(circle.getAttribute("class") ?? "").not.toContain("transition");
		}
		expect(holdButton.querySelector('[role="progressbar"]')).toBeNull();
		dispatchPointer(holdButton, "pointerdown");
		await advanceTime(1_500);
		expect(container.textContent).toContain("Keep holding for");
		expect(container.querySelector("canvas")).toBeNull();

		await advanceTime(500);
		expect(container.querySelector("canvas")).not.toBeNull();
		await vi.waitFor(() => expect(testState.qrToCanvas).toHaveBeenCalledTimes(1));
		const [, url] = testState.qrToCanvas.mock.calls[0] as [unknown, string];
		expect(url.startsWith(`${window.location.origin}/mobile-agent-sync#sairn-mobile-sync=`)).toBe(true);
		expect(url).not.toContain("k=");
		expect(container.textContent).toContain("Closes in 60s");

		await advanceTime(1_000);
		expect(container.textContent).toContain("Closes in 59s");
		expect(onOpenChange).not.toHaveBeenCalled();

		await advanceTime(59_000);
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("cancels the hold when the pointer is released early", async () => {
		await renderModal();
		await approve();

		const holdButton = getButton(container, "Hold to reveal");
		dispatchPointer(holdButton, "pointerdown");
		await advanceTime(1_000);
		dispatchPointer(holdButton, "pointerup");
		await advanceTime(1_500);

		expect(container.querySelector("canvas")).toBeNull();
		expect(testState.qrToCanvas).not.toHaveBeenCalled();
		expect(container.textContent).toContain("Hold to reveal");
	});

	it("closes the revealed QR as soon as the window loses focus", async () => {
		const onOpenChange = await renderModal();
		await approve();
		await reveal();
		expect(container.querySelector("canvas")).not.toBeNull();

		act(() => {
			window.dispatchEvent(new Event("blur"));
		});

		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("does not keep a QR revealed while the document is hidden", async () => {
		const onOpenChange = await renderModal();
		await approve();
		Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
		try {
			await reveal();
		} finally {
			Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
		}

		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("does not offer approval without the exact owner wallet", async () => {
		testState.hasWalletAccess = false;
		await renderModal();

		expect(container.textContent).toContain("Connect the selected master wallet before linking a mobile device.");
		expect(findButton(container, "Approve mobile trading key")).toBeUndefined();
		expect(testState.approveAgent).not.toHaveBeenCalled();
	});

	it("hides approval while the pairing feature is off", async () => {
		testState.features.enabled = false;
		await renderModal();

		expect(container.textContent).toContain("New mobile pairing is temporarily unavailable.");
		expect(findButton(container, "Approve mobile trading key")).toBeUndefined();
		expect(testState.approveAgent).not.toHaveBeenCalled();
	});

	it("keeps its content through the exit transition and starts idle on the next open", async () => {
		const onOpenChange = await renderModal();
		await approve();

		await renderModal(onOpenChange, false);
		expect(container.querySelector('[role="dialog"]')).toBeNull();
		act(() => testState.onOpenChangeComplete?.(false));

		await renderModal(onOpenChange, true);
		expect(container.textContent).toContain("Approve mobile trading key");
		expect(container.textContent).not.toContain("Hold to reveal");
		expect(testState.approveAgent).toHaveBeenCalledTimes(1);
	});

	it("ignores a late approval result after the dialog was closed", async () => {
		let resolveApproval: (() => void) | undefined;
		testState.approveAgent.mockImplementation(
			() =>
				new Promise<void>((resolve) => {
					resolveApproval = resolve;
				}),
		);
		const onOpenChange = await renderModal();
		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();
		const [, options] = testState.approveAgent.mock.calls[0] as [unknown, { signal: AbortSignal }];

		act(() => getButton(container, "Close modal").click());
		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(options.signal.aborted).toBe(true);

		act(() => resolveApproval?.());
		await flushAsyncWork();
		expect(container.textContent).not.toContain("Hold to reveal");
	});
	it("never signs a builder fee and keeps linking unavailable until trading is activated", async () => {
		testState.needsBuilderFee = true;
		await renderModal();

		const approveButton = getButton(container, "Approve mobile trading key");
		expect(approveButton.hasAttribute("disabled")).toBe(true);
		expect(container.textContent).toContain("Trading is not activated on this account yet.");
		expect(findButton(container, "builder fee")).toBeUndefined();
		act(() => approveButton.click());
		await flushAsyncWork();
		expect(testState.approveAgent).not.toHaveBeenCalled();

		testState.needsBuilderFee = false;
		await renderModal();
		expect(container.textContent).not.toContain("Trading is not activated on this account yet.");
		await approve();
		expect(testState.approveAgent).toHaveBeenCalledTimes(1);
	});

	it("does not sign the mobile key when the fresh check finds trading not activated", async () => {
		await renderModal();
		testState.maxBuilderFee.mockResolvedValueOnce(0);

		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();

		expect(testState.maxBuilderFee).toHaveBeenCalledWith(
			{ user: USER_ADDRESS, builder: BUILDER_ADDRESS },
			expect.any(AbortSignal),
		);
		expect(testState.approveAgent).not.toHaveBeenCalled();
		expect(getButton(container, "Approve mobile trading key").hasAttribute("disabled")).toBe(true);
		expect(container.textContent).toContain("Trading is not activated on this account yet.");
	});

	it("does not carry one owner's failed activation check over to another wallet", async () => {
		await renderModal();
		testState.maxBuilderFee.mockResolvedValueOnce(0);
		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();
		expect(getButton(container, "Approve mobile trading key").hasAttribute("disabled")).toBe(true);

		testState.walletAddress = "0x3333333333333333333333333333333333333333";
		await renderModal();
		expect(getButton(container, "Approve mobile trading key").hasAttribute("disabled")).toBe(false);
		expect(container.textContent).not.toContain("Trading is not activated on this account yet.");
	});

	it("fails closed without signing when the activation check answers without a definitive result", async () => {
		await renderModal();
		testState.maxBuilderFee.mockResolvedValueOnce("10" as unknown as number);

		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();

		expect(testState.approveAgent).not.toHaveBeenCalled();
		expect(container.querySelector('[role="alert"]')?.textContent).toBe(
			"Could not check on Hyperliquid whether trading is activated. Nothing was signed. Try again.",
		);
	});

	it("fails closed without signing when activation cannot be checked", async () => {
		await renderModal();
		testState.maxBuilderFee.mockRejectedValueOnce(new Error("network"));

		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();

		expect(testState.approveAgent).not.toHaveBeenCalled();
		expect(container.querySelector('[role="alert"]')?.textContent).toBe(
			"Could not check on Hyperliquid whether trading is activated. Nothing was signed. Try again.",
		);
	});

	it("signs nothing when the activation check does not answer within ten seconds", async () => {
		await renderModal();
		let signal: AbortSignal | undefined;
		testState.maxBuilderFee.mockImplementationOnce((_params: unknown, requestSignal: AbortSignal) => {
			signal = requestSignal;
			return new Promise((_resolve, reject) => {
				requestSignal.addEventListener("abort", () => reject(new Error("aborted")));
			});
		});

		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();
		expect(signal?.aborted).toBe(false);
		await advanceTime(10_000);

		expect(signal?.aborted).toBe(true);
		expect(testState.approveAgent).not.toHaveBeenCalled();
		expect(container.querySelector('[role="alert"]')?.textContent).toBe(
			"Could not check on Hyperliquid whether trading is activated. Nothing was signed. Try again.",
		);
	});

	async function clickApproveWithPendingActivationCheck() {
		let answer: ((maxBuilderFee: number) => void) | undefined;
		testState.maxBuilderFee.mockImplementationOnce(
			() =>
				new Promise<number>((resolve) => {
					answer = resolve;
				}),
		);
		act(() => getButton(container, "Approve mobile trading key").click());
		await flushAsyncWork();
		expect(testState.approveAgent).not.toHaveBeenCalled();

		return async function answerActivated() {
			await act(async () => answer?.(10));
			await flushAsyncWork();
		};
	}

	function getApprovalDeadline(callIndex: number) {
		const [, options] = testState.approveAgent.mock.calls[callIndex] as [unknown, ApprovalCallOptions];
		return options.deadline;
	}

	it("rejects an offline approval click before checking activation or generating a mobile key", async () => {
		await renderModal();
		const browserOnline = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
		onlineManager.setOnline(false);
		try {
			const answerActivated = await clickApproveWithPendingActivationCheck();
			const immediateError = container.querySelector('[role="alert"]')?.textContent;
			await advanceTime(5_000);
			browserOnline.mockReturnValue(true);
			onlineManager.setOnline(true);
			await answerActivated();

			expect(testState.approveAgent.mock.calls.length).toBe(0);
			expect(vi.mocked(createMobileAgentApproval).mock.calls.length).toBe(0);
			expect(testState.maxBuilderFee.mock.calls.length).toBe(0);
			expect(immediateError).toBe(
				"Could not check on Hyperliquid whether trading is activated. Nothing was signed. Try again.",
			);
			testState.maxBuilderFee.mockReset().mockResolvedValue(10);
			await approve();
			expect(vi.mocked(createMobileAgentApproval).mock.calls.length).toBe(1);
			expect(testState.approveAgent.mock.calls.length).toBe(1);
		} finally {
			browserOnline.mockRestore();
			onlineManager.setOnline(true);
		}
	});

	it("reports nothing signed and offers no QR when the activation check of a frozen page answers sixteen seconds after the click", async () => {
		await renderModal();
		const answerActivated = await clickApproveWithPendingActivationCheck();

		vi.setSystemTime(NOW_MS + 16_000);
		await answerActivated();

		expect(testState.approveAgent).toHaveBeenCalledTimes(1);
		const deadline = getApprovalDeadline(0);
		expect(deadline?.current).toEqual({
			queuedAt: NOW_MS,
			queuedAtMonotonic: expect.any(Number),
			deadlineMs: 15_000,
		});
		expect(deadline !== undefined && hasExchangeActionDeadlinePassed(deadline)).toBe(true);

		const alerts = [...container.querySelectorAll('[role="alert"]')];
		expect(alerts.map((alert) => alert.textContent)).toEqual([NOT_SENT_IN_TIME]);
		expect(container.textContent).not.toContain("Hold to reveal");
		expect(findButton(container, "Hold to reveal")).toBeUndefined();
		expect(container.querySelector("canvas")).toBeNull();
		expect(testState.qrToCanvas).not.toHaveBeenCalled();
		expect(getButton(container, "Approve mobile trading key").hasAttribute("disabled")).toBe(false);

		await approve();
		expect(testState.approveAgent).toHaveBeenCalledTimes(2);
		expect(getApprovalDeadline(1)?.current?.queuedAt).toBe(NOW_MS + 16_000);
		expect(container.querySelector('[role="alert"]')).toBeNull();
	});

	it("goes on to the ready state when the activation check answers fourteen seconds after the click", async () => {
		await renderModal();
		const answerActivated = await clickApproveWithPendingActivationCheck();

		vi.setSystemTime(NOW_MS + 14_000);
		await answerActivated();

		expect(testState.approveAgent).toHaveBeenCalledTimes(1);
		const deadline = getApprovalDeadline(0);
		expect(deadline?.current?.queuedAt).toBe(NOW_MS);
		expect(deadline !== undefined && hasExchangeActionDeadlinePassed(deadline)).toBe(false);
		expect(container.querySelector('[role="alert"]')).toBeNull();
		expect(findButton(container, "Hold to reveal")).toBeDefined();
		expect(findButton(container, "Approve mobile trading key")).toBeUndefined();
		expect(container.querySelector("canvas")).toBeNull();
	});

	it("keeps the approved key and offers another reveal when the QR cannot be drawn", async () => {
		testState.qrToCanvas.mockRejectedValueOnce(new Error("chunk"));
		await renderModal();
		await approve();
		await reveal();
		await flushAsyncWork();

		expect(container.textContent).toContain("The QR could not be drawn.");
		expect(findButton(container, "Approve mobile trading key")).toBeUndefined();

		await reveal();
		await flushAsyncWork();
		expect(container.querySelector("canvas")).not.toBeNull();
		expect(testState.qrToCanvas).toHaveBeenCalledTimes(2);
		const [, firstUrl] = testState.qrToCanvas.mock.calls[0] as [unknown, string];
		const [, secondUrl] = testState.qrToCanvas.mock.calls[1] as [unknown, string];
		expect(new URL(secondUrl).pathname).toBe(new URL(firstUrl).pathname);
		expect(testState.approveAgent).toHaveBeenCalledTimes(1);
	});
	it("checks named slots once per open with a read-only request and warns before signing", async () => {
		testState.extraAgents.mockResolvedValue([
			{ address: "0x3333333333333333333333333333333333333333", name: "old-slot", validUntil: NOW_MS + 86_400_000 },
			{ address: "0x4444444444444444444444444444444444444444", name: "old-slot-dev", validUntil: null },
			{ address: "0x5555555555555555555555555555555555555555", name: "Mobile", validUntil: NOW_MS + 86_400_000 },
		]);
		const onOpenChange = await renderModal();

		expect(testState.extraAgents).toHaveBeenCalledTimes(1);
		expect(testState.extraAgents).toHaveBeenCalledWith({ user: USER_ADDRESS }, expect.any(AbortSignal));
		expect(container.textContent).toContain("already has 3 named API wallets and none of them is a mobile key");
		expect(container.textContent).toContain("more with sub-accounts or higher trading volume");
		expect(container.textContent).toContain("old-slot-dev");
		expect(container.textContent).toContain("No expiry");
		const approveButton = getButton(container, "Approve mobile trading key");
		expect(approveButton.hasAttribute("disabled")).toBe(false);
		const hint = document.getElementById(approveButton.getAttribute("aria-describedby") ?? "");
		expect(hint?.textContent).toContain("remove one you no longer use");
		const link = container.querySelector('a[href="/api-wallet"]');
		expect(link?.textContent).toBe("Open API Wallet");
		act(() => (link as HTMLAnchorElement).click());
		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("ignores a slot answer that arrives after its dialog was closed and reopened", async () => {
		const full = [
			{ address: "0x3333333333333333333333333333333333333333", name: "a", validUntil: null },
			{ address: "0x4444444444444444444444444444444444444444", name: "b", validUntil: null },
			{ address: "0x5555555555555555555555555555555555555555", name: "c", validUntil: null },
		];
		const requests: Array<{ resolve: (value: unknown) => void; signal: AbortSignal }> = [];
		testState.extraAgents.mockImplementation(
			(_params: unknown, signal: AbortSignal) =>
				new Promise((resolve) => {
					requests.push({ resolve, signal });
				}),
		);
		const onOpenChange = await renderModal();
		await renderModal(onOpenChange, false);
		expect(requests[0]?.signal.aborted).toBe(true);
		await renderModal(onOpenChange, true);
		expect(requests).toHaveLength(2);

		await act(async () => requests[0]?.resolve(full));
		await flushAsyncWork();
		expect(container.textContent).not.toContain("named API wallets");

		await act(async () => requests[1]?.resolve([]));
		await flushAsyncWork();
		expect(container.textContent).not.toContain("named API wallets");
	});

	it("gives up on a slot check after ten seconds without showing anything", async () => {
		let signal: AbortSignal | undefined;
		testState.extraAgents.mockImplementation((_params: unknown, requestSignal: AbortSignal) => {
			signal = requestSignal;
			return new Promise(() => {});
		});
		await renderModal();
		expect(signal?.aborted).toBe(false);
		await advanceTime(10_000);
		expect(signal?.aborted).toBe(true);
		expect(container.textContent).not.toContain("named API wallets");
	});

	it("withdraws the slot notice once one of the listed wallets expires while the dialog is open", async () => {
		testState.extraAgents.mockResolvedValue([
			{ address: "0x3333333333333333333333333333333333333333", name: "a", validUntil: NOW_MS + 60_000 },
			{ address: "0x4444444444444444444444444444444444444444", name: "b", validUntil: null },
			{ address: "0x5555555555555555555555555555555555555555", name: "c", validUntil: null },
		]);
		await renderModal();
		expect(container.textContent).toContain("named API wallets");

		await advanceTime(60_000);
		expect(container.textContent).not.toContain("named API wallets");
		expect(testState.extraAgents).toHaveBeenCalledTimes(1);
	});

	it("waits for a distant expiry in timer-sized steps instead of firing early", async () => {
		const maxTimerDelayMs = 2_147_483_647;
		const expiresAt = NOW_MS + 30 * 24 * 60 * 60 * 1000;
		testState.extraAgents.mockResolvedValue([
			{ address: "0x3333333333333333333333333333333333333333", name: "a", validUntil: expiresAt },
			{ address: "0x4444444444444444444444444444444444444444", name: "b", validUntil: null },
			{ address: "0x5555555555555555555555555555555555555555", name: "c", validUntil: null },
		]);
		const setTimeoutSpy = vi.spyOn(window, "setTimeout");
		await renderModal();
		expect(container.textContent).toContain("named API wallets");
		expect(setTimeoutSpy.mock.calls.some(([, delay]) => delay === maxTimerDelayMs)).toBe(true);
		expect(setTimeoutSpy.mock.calls.every(([, delay]) => (delay ?? 0) <= maxTimerDelayMs)).toBe(true);

		await advanceTime(maxTimerDelayMs);
		expect(container.textContent).toContain("named API wallets");

		await advanceTime(expiresAt - NOW_MS - maxTimerDelayMs);
		expect(container.textContent).not.toContain("named API wallets");
		expect(testState.extraAgents).toHaveBeenCalledTimes(1);
		setTimeoutSpy.mockRestore();
	});

	it("treats a malformed slot answer as no answer", async () => {
		testState.extraAgents.mockResolvedValue([
			{ validUntil: null },
			{ name: "b", address: "not-an-address", validUntil: null },
			{ name: "c", address: "0x5555555555555555555555555555555555555555", validUntil: "1" },
		]);
		await renderModal();
		expect(testState.extraAgents).toHaveBeenCalledTimes(1);
		expect(container.textContent).not.toContain("named API wallets");
	});

	it("says nothing about slots when the approval replaces the shared mobile slot, the check fails or is not allowed", async () => {
		testState.extraAgents.mockResolvedValue([
			{ address: "0x3333333333333333333333333333333333333333", name: "old-slot", validUntil: NOW_MS + 86_400_000 },
			{ address: "0x4444444444444444444444444444444444444444", name: "old-slot-dev", validUntil: null },
			{ address: "0x5555555555555555555555555555555555555555", name: "Mobile QR", validUntil: NOW_MS + 86_400_000 },
		]);
		await renderModal();
		expect(container.textContent).not.toContain("named API wallets");

		testState.extraAgents.mockRejectedValue(new Error("network"));
		await renderModal(vi.fn(), false);
		await renderModal(vi.fn(), true);
		expect(container.textContent).not.toContain("named API wallets");
		expect(getButton(container, "Approve mobile trading key").getAttribute("aria-describedby")).toBeNull();

		testState.extraAgents.mockClear();
		testState.hasWalletAccess = false;
		await renderModal();
		expect(testState.extraAgents).not.toHaveBeenCalled();
	});
});
