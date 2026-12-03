/** @vitest-environment jsdom */

import { act, createElement } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PositionReverseTarget } from "@/hooks/trade/use-position-reverse-submit";
import { createI18nRoot } from "./harness/react";

const mocks = vi.hoisted(() => ({
	hip3Required: false,
	hip3Target: null as unknown,
	modalProps: null as Record<string, unknown> | null,
	submit: vi.fn(),
	resetError: vi.fn(),
	phase: "idle" as "idle" | "validating" | "submitting" | "reconciling",
	error: null as string | null,
	success: vi.fn(),
	warning: vi.fn(),
	info: vi.fn(),
	errorToast: vi.fn(),
	clientKey: "0x1111111111111111111111111111111111111111",
	env: "Mainnet" as "Mainnet" | "Testnet",
	isResolving: false,
	positions: {
		isLoading: false,
		hasError: false,
		isStale: false,
		position: { szi: "2.5", leverage: { type: "isolated" } } as { szi: string; leverage: { type: string } } | undefined,
	},
	markets: { isLoading: false, error: null as Error | null },
}));

vi.mock("@/components/trade/positions/position-reverse-confirmation-modal", () => ({
	PositionReverseConfirmationModal: (props: Record<string, unknown>) => {
		mocks.modalProps = props;
		return createElement("div", { role: "dialog" });
	},
}));

vi.mock("@/hooks/trade/use-hip3-disclaimer", () => ({
	useHip3DisclaimerRequirement: (target: unknown) => {
		mocks.hip3Target = target;
		return mocks.hip3Required
			? { isRequired: true, dex: "xyz", documentationUrl: undefined }
			: { isRequired: false, dex: undefined, documentationUrl: undefined };
	},
}));

vi.mock("@/components/trade/components/hip3-deployer-disclaimer", () => ({
	Hip3DeployerDisclaimer: ({ open, exit, onExit }: { open: boolean; exit: string; onExit: () => void }) =>
		createElement(
			"button",
			{ type: "button", "data-testid": "hip3-exit", "data-open": String(open), "data-exit": exit, onClick: onExit },
			"HIP-3",
		),
}));

vi.mock("@/hooks/trade/use-position-reverse-submit", () => ({
	usePositionReverseSubmit: () => ({
		submit: mocks.submit,
		phase: mocks.phase,
		isPending: mocks.phase === "validating" || mocks.phase === "submitting",
		isReconciling: mocks.phase === "reconciling",
		error: mocks.error,
		resetError: mocks.resetError,
	}),
}));

vi.mock("@/lib/hyperliquid", () => ({
	useMarkets: () => ({
		isLoading: mocks.markets.isLoading,
		error: mocks.markets.error,
		getMarket: () => ({
			kind: "builderPerp",
			dex: "xyz",
			assetId: 120_031,
			szDecimals: 3,
			pairName: "CXMT-USDC",
			shortName: "CXMT",
		}),
	}),
	useHyperliquid: () => ({ clientKey: mocks.clientKey, env: mocks.env }),
	useUserPositions: () => ({
		isLoading: mocks.positions.isLoading,
		hasError: mocks.positions.hasError,
		isStale: mocks.positions.isStale,
		getPosition: () => mocks.positions.position,
	}),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		isResolving: mocks.isResolving,
		isConnected: mocks.clientKey !== "disconnected",
		address: mocks.clientKey === "disconnected" ? undefined : mocks.clientKey,
	}),
}));

vi.mock("sonner", () => ({
	toast: {
		success: mocks.success,
		warning: mocks.warning,
		info: mocks.info,
		error: mocks.errorToast,
	},
}));

import { PositionReverseConfirmationController } from "@/components/trade/positions/position-reverse-confirmation-controller";

const target: PositionReverseTarget = {
	owner: "0x1111111111111111111111111111111111111111",
	env: "Mainnet",
	coin: "xyz:CXMT",
	dex: "xyz",
	assetId: 120_031,
	szDecimals: 3,
	signedPositionSize: "2.500",
	marginMode: "isolated",
};

const SESSION_ID = "reverse:1";
const session = { sessionId: SESSION_ID, target };

describe("PositionReverseConfirmationController", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		mocks.hip3Required = false;
		mocks.hip3Target = null;
		mocks.modalProps = null;
		mocks.phase = "idle";
		mocks.error = null;
		mocks.submit.mockReset();
		mocks.resetError.mockReset();
		mocks.success.mockReset();
		mocks.warning.mockReset();
		mocks.info.mockReset();
		mocks.errorToast.mockReset();
		mocks.clientKey = "0x1111111111111111111111111111111111111111";
		mocks.env = "Mainnet";
		mocks.isResolving = false;
		mocks.positions = {
			isLoading: false,
			hasError: false,
			isStale: false,
			position: { szi: "2.5", leverage: { type: "isolated" } },
		};
		mocks.markets = { isLoading: false, error: null };
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	it("keeps the dialog mounted closed for its exit transition after the target clears", () => {
		vi.useFakeTimers();
		try {
			act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={vi.fn()} />));
			expect(mocks.modalProps?.open).toBe(true);

			act(() => root.render(<PositionReverseConfirmationController session={null} onSessionEnd={vi.fn()} />));
			expect(container.querySelector('[role="dialog"]')).not.toBeNull();
			expect(mocks.modalProps?.open).toBe(false);
			expect(mocks.modalProps?.isConfirmDisabled).toBe(true);
			act(() => (mocks.modalProps?.onConfirm as () => void)());
			expect(mocks.submit).not.toHaveBeenCalled();

			act(() => {
				vi.advanceTimersByTime(250);
			});
			expect(container.querySelector('[role="dialog"]')).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	it("shows the HIP-3 disclaimer for a builder-deployed position before the confirmation and ends the session on Cancel", () => {
		const onSessionEnd = vi.fn();
		mocks.hip3Required = true;
		act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={onSessionEnd} />));

		expect(mocks.hip3Target).toBe("xyz:CXMT");
		expect(mocks.modalProps).toBeNull();
		const disclaimer = container.querySelector<HTMLButtonElement>('[data-testid="hip3-exit"]');
		expect(disclaimer?.getAttribute("data-exit")).toBe("cancel");
		expect(disclaimer?.getAttribute("data-open")).toBe("true");

		act(() => disclaimer?.click());
		expect(onSessionEnd).toHaveBeenCalledExactlyOnceWith(SESSION_ID);
		expect(mocks.submit).not.toHaveBeenCalled();
	});

	it("mounts the confirmation once the disclaimer is accepted and its exit transition has run", () => {
		vi.useFakeTimers();
		try {
			mocks.hip3Required = true;
			act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={vi.fn()} />));
			mocks.hip3Required = false;
			act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={vi.fn()} />));
			expect(container.querySelector('[data-testid="hip3-exit"]')?.getAttribute("data-open")).toBe("false");
			expect(mocks.modalProps).toBeNull();

			act(() => {
				vi.advanceTimersByTime(250);
			});
			expect(container.querySelector('[data-testid="hip3-exit"]')).toBeNull();
			expect(mocks.modalProps).toMatchObject({ open: true, isConfirmDisabled: false });
		} finally {
			vi.useRealTimers();
		}
	});

	function holdSubmission(): (outcome: Record<string, unknown>) => void {
		let settle: (outcome: Record<string, unknown>) => void = () => {};
		mocks.submit.mockImplementation(
			() =>
				new Promise((resolve) => {
					settle = resolve;
				}),
		);
		return (outcome) => settle(outcome);
	}

	it("formats the exact 2x string size, closes at the click and leaves fill feedback to the submit hook", async () => {
		const onSessionEnd = vi.fn();
		const settle = holdSubmission();
		act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={onSessionEnd} />));

		expect(mocks.modalProps).toMatchObject({
			open: true,
			marketLabel: "CXMT-USDC",
			currentDirection: "long",
			reverseSizeLabel: "5.000 CXMT",
			isConfirmDisabled: false,
		});
		expect(mocks.modalProps).not.toHaveProperty("isSubmitting");
		expect(mocks.modalProps).not.toHaveProperty("errorMessage");

		await act(async () => {
			(mocks.modalProps?.onConfirm as () => void)();
		});
		expect(mocks.submit).toHaveBeenCalledOnce();
		expect(mocks.modalProps).toMatchObject({ open: false, isConfirmDisabled: true });
		expect(onSessionEnd).not.toHaveBeenCalled();

		await act(async () => {
			(mocks.modalProps?.onConfirm as () => void)();
			(mocks.modalProps?.onOpenChange as (open: boolean) => void)(false);
		});
		expect(mocks.submit).toHaveBeenCalledOnce();
		expect(onSessionEnd).not.toHaveBeenCalled();

		await act(async () =>
			settle({ state: "confirmed", result: { response: { data: { statuses: [{ filled: { totalSz: "5.125" } }] } } } }),
		);
		expect(mocks.success).not.toHaveBeenCalled();
		expect(onSessionEnd).toHaveBeenCalledExactlyOnceWith(SESSION_ID);
	});

	it("submits once when the confirm control is activated twice in the same tick", async () => {
		mocks.submit.mockResolvedValue({ state: "blocked" });
		act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={vi.fn()} />));
		await act(async () => {
			const onConfirm = mocks.modalProps?.onConfirm as () => void;
			onConfirm();
			onConfirm();
		});
		expect(mocks.submit).toHaveBeenCalledOnce();
	});

	it.each([{ state: "blocked" }, { state: "reconciling", submissionId: "pending-1" }] as const)(
		"leaves %o feedback to the submit hook without duplicating a notification",
		async (outcome) => {
			const onSessionEnd = vi.fn();
			mocks.submit.mockResolvedValue({ ...outcome });
			act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={onSessionEnd} />));

			await act(async () => {
				(mocks.modalProps?.onConfirm as () => void)();
			});
			expect(mocks.warning).not.toHaveBeenCalled();
			expect(mocks.info).not.toHaveBeenCalled();
			expect(mocks.success).not.toHaveBeenCalled();
			expect(mocks.errorToast).not.toHaveBeenCalled();
			expect(onSessionEnd).toHaveBeenCalledExactlyOnceWith(SESSION_ID);
		},
	);

	it("ends a failed submission without duplicating feedback", async () => {
		const onSessionEnd = vi.fn();
		mocks.submit.mockRejectedValue(new Error("Trading data changed"));
		act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={onSessionEnd} />));

		await act(async () => {
			(mocks.modalProps?.onConfirm as () => void)();
		});
		expect(mocks.errorToast).not.toHaveBeenCalled();
		expect(onSessionEnd).toHaveBeenCalledExactlyOnceWith(SESSION_ID);
	});

	it.each([
		[
			"the position closed",
			() => {
				mocks.positions.position = undefined;
			},
			"This position is no longer open.",
		],
		[
			"the position was resized",
			() => {
				mocks.positions.position = { szi: "3", leverage: { type: "isolated" } };
			},
			"Trading data changed while this dialog was open. Close and reopen it before submitting.",
		],
		[
			"the position changed sides",
			() => {
				mocks.positions.position = { szi: "-2.5", leverage: { type: "isolated" } };
			},
			"This position changed sides. Close and reopen this dialog before submitting.",
		],
		[
			"the margin mode changed",
			() => {
				mocks.positions.position = { szi: "2.5", leverage: { type: "cross" } };
			},
			"Trading data changed while this dialog was open. Close and reopen it before submitting.",
		],
	])("disables Confirm and says so when %s while the dialog is open", (_label, change, notice) => {
		act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={vi.fn()} />));
		expect(mocks.modalProps).toMatchObject({ open: true, isConfirmDisabled: false });
		expect(mocks.modalProps?.notice).toBeUndefined();

		change();
		act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={vi.fn()} />));
		expect(mocks.modalProps).toMatchObject({ open: true, isConfirmDisabled: true, notice });
	});

	it("enables Confirm again without a notice when the live position returns to the confirmed size", () => {
		function render() {
			act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={vi.fn()} />));
		}
		render();
		expect(mocks.modalProps).toMatchObject({ open: true, isConfirmDisabled: false });

		mocks.positions.position = { szi: "3", leverage: { type: "isolated" } };
		render();
		expect(mocks.modalProps).toMatchObject({
			open: true,
			isConfirmDisabled: true,
			notice: "Trading data changed while this dialog was open. Close and reopen it before submitting.",
		});

		mocks.positions.position = { szi: "2.5", leverage: { type: "isolated" } };
		render();
		expect(mocks.modalProps).toMatchObject({ open: true, isConfirmDisabled: false });
		expect(mocks.modalProps?.notice).toBeUndefined();
	});

	it.each([
		[
			"the positions snapshot is stale",
			() => {
				mocks.positions.isStale = true;
			},
		],
		[
			"the positions snapshot failed",
			() => {
				mocks.positions.hasError = true;
			},
		],
		[
			"the wallet session is resolving",
			() => {
				mocks.isResolving = true;
			},
		],
		[
			"markets are loading",
			() => {
				mocks.markets.isLoading = true;
			},
		],
		[
			"another account signs",
			() => {
				mocks.clientKey = "0x2222222222222222222222222222222222222222";
			},
		],
	])("disables Confirm without a notice while %s", (_label, change) => {
		change();
		act(() => root.render(<PositionReverseConfirmationController session={session} onSessionEnd={vi.fn()} />));
		expect(mocks.modalProps).toMatchObject({ open: true, isConfirmDisabled: true });
		expect(mocks.modalProps?.notice).toBeUndefined();
	});
});
