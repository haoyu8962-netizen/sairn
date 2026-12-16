// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { i18n, type Messages } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { act, createElement, Fragment, isValidElement, type ReactNode, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmbeddedDepositAutoBridge } from "@/components/trade/tradebox/embedded-deposit-auto-bridge";
import { UsdcDepositRouteError } from "@/hooks/trade/use-usdc-routing";
import { LocalizedActionError } from "@/lib/errors/localized-action-error";
import { notifyNumberFormatChange } from "@/lib/number-format-reactivity";

const USER_ADDRESS = "0x1111111111111111111111111111111111111111" as const;
const HASH = "0x0000000000000000000000000000000000000000000000000000000000000001" as const;
const DEPOSIT_ROUTE_CHANGED =
	"The Hyperliquid deposit route changed before signing. Review the updated route and retry.";
const DEPOSIT_ROUTE_CHANGED_AR = "تغير مسار إيداع Hyperliquid قبل التوقيع. راجع المسار المحدّث وأعد المحاولة.";
const FAST_TRANSFER_UNAVAILABLE = "Circle Fast Transfer capacity is temporarily unavailable. Try again later.";
const FAST_TRANSFER_UNAVAILABLE_AR = "سعة Circle Fast Transfer غير متاحة مؤقتًا. حاول مرة أخرى لاحقًا.";

function getMessageId(message: string): string {
	return createHash("sha256").update(`${message}\x1f`).digest("base64").slice(0, 6);
}

const arabicMessages: Messages = {
	[getMessageId(DEPOSIT_ROUTE_CHANGED)]: DEPOSIT_ROUTE_CHANGED_AR,
	[getMessageId(FAST_TRANSFER_UNAVAILABLE)]: FAST_TRANSFER_UNAVAILABLE_AR,
};

const testState = vi.hoisted(() => ({
	owner: "0x1111111111111111111111111111111111111111",
	deposit: vi.fn(),
	depositError: null as Error | null,
	depositHash: undefined as `0x${string}` | undefined,
	depositModalOpen: false,
	depositStatus: "idle" as "idle" | "pending" | "confirming" | "success" | "error",
	isTestnet: true,
	maxDepositRaw: 9_000_000n as bigint | undefined,
	feeQuoteVersion: 0,
	refreshBalance: vi.fn(),
	resetDeposit: vi.fn(),
	routingData: { depositRoute: "cctp", withdrawalRoute: "cctp" } as {
		depositRoute: "bridge" | "cctp";
		withdrawalRoute: "bridge" | "cctp";
	} | null,
	routingIsError: false,
	routingIsFetching: false,
	routingQueryEnabled: undefined as boolean | undefined,
	sponsoredEnabled: true,
	toastDismiss: vi.fn(),
	toastError: vi.fn(),
	toastLoading: vi.fn(),
	toastSuccess: vi.fn(),
	toastWarning: vi.fn(),
	legalStatus: { userAllowed: true, canPerformActions: true, acceptedTerms: true } as
		| { userAllowed: boolean; canPerformActions: boolean; acceptedTerms: boolean }
		| undefined,
	authorizationIntent: null as null | { authNonce: string; validBefore: number },
	chainAnswer: Promise.resolve() as Promise<void>,
	chainInspections: 0,
	chainInspectionSignals: [] as (AbortSignal | undefined)[],
	chainShowsAuthorizationSpent: false,
	authorizationIntentsByScope: {} as Record<string, null | { authNonce: string; validBefore: number }>,
	authorizationIntentError: null as Error | null,
	submissionOutcomeUnknown: false,
	useDepositOptions: null as null | Record<string, unknown>,
	trackingOptions: null as null | Record<string, unknown>,
	trackingRecoveryRecord: null as null | { sourceHash: `0x${string}` },
	walletIntent: "embedded" as "ambiguous" | "embedded" | "external" | "unavailable",
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function withI18n(children: ReactNode): ReactNode {
	if (isValidElement<{ children?: ReactNode }>(children) && children.type === StrictMode) {
		return (
			<StrictMode>
				<I18nProvider i18n={i18n}>{children.props.children}</I18nProvider>
			</StrictMode>
		);
	}
	return <I18nProvider i18n={i18n}>{children}</I18nProvider>;
}

vi.mock("@lingui/core/macro", () => ({
	t: (strings: TemplateStringsArray, ...values: unknown[]) =>
		strings.reduce((message, part, index) => `${message}${part}${values[index] ?? ""}`, ""),
}));

vi.mock("sonner", () => ({
	toast: {
		dismiss: testState.toastDismiss,
		error: testState.toastError,
		loading: testState.toastLoading,
		success: testState.toastSuccess,
		warning: testState.toastWarning,
	},
}));

vi.mock("@/hooks/wallet/use-email-embedded-wallet", () => ({
	useEmailEmbeddedWallet: () => ({
		emailAddress: "user@example.com",
		embeddedWalletAddress: testState.owner,
		shouldUseEmbeddedWallet: true,
		needsEmbeddedWallet: false,
		isCreatingEmbeddedWallet: false,
		embeddedWalletError: null,
		ensureEmailEmbeddedWallet: vi.fn(),
	}),
}));

vi.mock("@/hooks/trade/use-usdc-routing", () => ({
	UsdcDepositRouteError: class UsdcDepositRouteError extends Error {
		readonly reason: "changed" | "unavailable";

		constructor(reason: "changed" | "unavailable") {
			super(reason);
			this.name = "UsdcDepositRouteError";
			this.reason = reason;
		}
	},
	useUsdcRouting: (enabled: boolean) => {
		testState.routingQueryEnabled = enabled;
		return {
			data: testState.routingData,
			isError: testState.routingIsError,
			isFetching: testState.routingIsFetching,
		};
	},
}));

vi.mock("@/hooks/trade/use-cctp-deposit-tracking", () => ({
	useCctpDepositTracking: (options: Record<string, unknown>) => {
		testState.trackingOptions = options;
		return { recoveryRecord: testState.trackingRecoveryRecord };
	},
}));

vi.mock("@/stores/use-global-modal-store", () => ({
	useDepositModalOpen: () => testState.depositModalOpen,
}));

vi.mock("@/config/cctp-deposit", () => ({
	isCctpSponsoredDepositEnabled: () => testState.sponsoredEnabled,
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	useIsTestnet: () => testState.isTestnet,
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		user: { email: { address: "user@example.com" } },
		embeddedWalletAddress: testState.owner,
		walletIntent: testState.walletIntent,
	}),
}));

vi.mock("@/lib/wallet/privy-wagmi", () => ({
	getPrivyEmailAddress: () => "user@example.com",
}));

vi.mock("@/hooks/trade/use-cctp-deposit-fee", () => {
	const quotes = new Map<number, { feeQuote: Record<string, unknown> }>();
	function dataForVersion(version: number) {
		// A fresh object per version mirrors a refetched quote: same values, new identity.
		let data = quotes.get(version);
		if (!data) {
			data = {
				feeQuote: {
					finalityThreshold: 1000,
					minimumFeeBps: "0",
					forwardFeeRaw: { low: 200_000n, med: 200_000n, high: 200_000n },
				},
			};
			quotes.set(version, data);
		}
		return data;
	}
	return {
		useCctpDepositFee: ({ amountRaw }: { amountRaw: bigint | undefined }) => ({
			data: dataForVersion(testState.feeQuoteVersion),
			calculation: amountRaw !== undefined && amountRaw >= 400_000n ? { maxFeeRaw: 200_000n } : null,
		}),
	};
});
vi.mock("@/lib/trade/cctp-deposit", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/trade/cctp-deposit")>()),
	meetsCctpDepositMinimum: (amountRaw: bigint) => amountRaw >= 400_000n,
}));
vi.mock("@sairn/hl-react", () => ({
	useLegalStatus: () => ({ data: testState.legalStatus }),
}));
vi.mock("@/lib/trade/cctp-deposit-tracking", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/trade/cctp-deposit-tracking")>();
	function readCctpSponsoredAuthorizationIntent(env: string, owner: string) {
		if (testState.authorizationIntentError) throw testState.authorizationIntentError;
		const scoped = testState.authorizationIntentsByScope[`${env}:${owner.toLowerCase()}`];
		return scoped === undefined ? testState.authorizationIntent : scoped;
	}
	return {
		CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS: actual.CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS,
		isCctpAuthorizationIntentLocallyActive: actual.isCctpAuthorizationIntentLocallyActive,
		readCctpSponsoredAuthorizationIntent,
		inspectCctpSponsoredAuthorizationIntent: async (env: string, owner: string, options?: { signal?: AbortSignal }) => {
			testState.chainInspections += 1;
			testState.chainInspectionSignals.push(options?.signal);
			const intent = readCctpSponsoredAuthorizationIntent(env, owner);
			if (!intent) return { status: "none" };
			if (actual.isCctpAuthorizationIntentLocallyActive(intent)) return { status: "unresolved", intent };
			await testState.chainAnswer;
			if (testState.chainShowsAuthorizationSpent) return { status: "can-no-longer-execute", intent };
			return { status: "unresolved", intent };
		},
	};
});
vi.mock("@/lib/hyperliquid/use-deposit", () => ({
	useDeposit: (options: Record<string, unknown>) => {
		testState.useDepositOptions = options;
		return {
			maxDepositRaw: testState.maxDepositRaw,
			status: testState.depositStatus,
			error: testState.depositError,
			hash: testState.depositHash,
			submissionOutcomeUnknown: testState.submissionOutcomeUnknown,
			deposit: testState.deposit,
			refreshBalance: testState.refreshBalance,
			reset: testState.resetDeposit,
			networkName: testState.isTestnet ? "Arbitrum Sepolia" : "Arbitrum",
			sponsoredCctpEnabled: testState.sponsoredEnabled && options.depositRoute === "cctp",
		};
	},
}));

describe.each([
	{ env: "Mainnet", isTestnet: false },
	{ env: "Testnet", isTestnet: true },
])("EmbeddedDepositAutoBridge on $env", ({ env, isTestnet }) => {
	const NOTIFICATION_ID = expect.stringMatching(new RegExp(`^embedded-cctp-auto-deposit:${env}:${USER_ADDRESS}:\\d+$`));
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		vi.useFakeTimers();
		i18n.loadAndActivate({ locale: "en", messages: {} });
		container = document.createElement("div");
		document.body.appendChild(container);
		const reactRoot = createRoot(container);
		root = {
			render: (children) => reactRoot.render(withI18n(children)),
			unmount: () => reactRoot.unmount(),
		} as Root;
		testState.owner = USER_ADDRESS;
		testState.deposit.mockReset();
		testState.deposit.mockResolvedValue(undefined);
		testState.refreshBalance.mockReset();
		testState.refreshBalance.mockResolvedValue(9_000_000n);
		testState.resetDeposit.mockReset();
		testState.toastDismiss.mockReset();
		testState.toastError.mockReset();
		testState.toastLoading.mockReset();
		testState.toastSuccess.mockReset();
		testState.toastWarning.mockReset();
		testState.legalStatus = { userAllowed: true, canPerformActions: true, acceptedTerms: true };
		testState.authorizationIntent = null;
		testState.chainAnswer = Promise.resolve();
		testState.chainInspections = 0;
		testState.chainInspectionSignals = [];
		testState.chainShowsAuthorizationSpent = false;
		testState.authorizationIntentsByScope = {};
		testState.authorizationIntentError = null;
		testState.submissionOutcomeUnknown = false;
		testState.depositError = null;
		testState.depositHash = undefined;
		testState.depositModalOpen = false;
		testState.depositStatus = "idle";
		testState.isTestnet = isTestnet;
		testState.maxDepositRaw = 9_000_000n;
		testState.feeQuoteVersion = 0;
		testState.routingData = { depositRoute: "cctp", withdrawalRoute: "cctp" };
		testState.routingIsError = false;
		testState.routingIsFetching = false;
		testState.routingQueryEnabled = undefined;
		testState.sponsoredEnabled = true;
		testState.useDepositOptions = null;
		testState.trackingOptions = null;
		testState.trackingRecoveryRecord = null;
		testState.walletIntent = "embedded";
		Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.useRealTimers();
		vi.clearAllMocks();
	});

	it("does not retry an automatic deposit after a transaction hash exists", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.deposit).toHaveBeenCalledTimes(1);

		testState.depositStatus = "error";
		testState.depositError = new Error("confirmation failed");
		testState.depositHash = HASH;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));

		expect(testState.deposit).toHaveBeenCalledTimes(1);
		expect(testState.resetDeposit).not.toHaveBeenCalled();
	});

	it.each([
		{ name: "the route query is pending", data: null, isError: false, isFetching: true },
		{ name: "the route query fails", data: null, isError: true, isFetching: false },
		{ name: "the route response is unknown", data: null, isError: false, isFetching: false },
		{
			name: "the retired Bridge2 route is returned",
			data: { depositRoute: "bridge" as const, withdrawalRoute: "cctp" as const },
			isError: false,
			isFetching: false,
		},
	])("does not submit when $name", async ({ data, isError, isFetching }) => {
		testState.routingData = data;
		testState.routingIsError = isError;
		testState.routingIsFetching = isFetching;

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.deposit).not.toHaveBeenCalled();
	});

	it("does not reopen a dismissed route notice when only the number format changes", async () => {
		testState.routingData = null;
		testState.routingIsError = true;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.toastError).toHaveBeenCalledTimes(1);
		const options = testState.toastError.mock.calls[0]?.[1] as { onDismiss: () => void };

		act(() => options.onDismiss());
		await act(async () => {
			notifyNumberFormatChange();
		});

		expect(testState.toastError).toHaveBeenCalledTimes(1);
		expect(testState.deposit).not.toHaveBeenCalled();
	});

	it("submits only when the current deposit route is CCTP", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.deposit).toHaveBeenCalledWith("9");
	});

	it("automatically deposits without opening the modal and retains scoped recovery", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.routingQueryEnabled).toBe(true);
		expect(testState.useDepositOptions).toMatchObject({ balanceEnabled: true, executionScope: "automatic" });
		expect(testState.refreshBalance).toHaveBeenCalledOnce();
		expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");
		expect(testState.trackingOptions).toMatchObject({ enabled: true, env, owner: USER_ADDRESS });
	});

	it("releases an aborted development attempt before the StrictMode effect replay", async () => {
		await act(async () => {
			root.render(createElement(StrictMode, null, createElement(EmbeddedDepositAutoBridge)));
		});

		expect(testState.refreshBalance).toHaveBeenCalledTimes(2);
		expect(testState.deposit).toHaveBeenCalledTimes(1);
		expect(testState.deposit).toHaveBeenCalledWith("9");
	});

	it.each([
		["the legal status is still loading", undefined],
		["the terms are not accepted", { userAllowed: true, canPerformActions: true, acceptedTerms: false }],
		["actions are restricted", { userAllowed: true, canPerformActions: false, acceptedTerms: true }],
		["the user is not allowed", { userAllowed: false, canPerformActions: true, acceptedTerms: true }],
	])(
		"neither reads the balance nor reports a failure while %s, and deposits once it is allowed",
		async (_name, status) => {
			testState.legalStatus = status;
			await act(async () => {
				root.render(createElement(EmbeddedDepositAutoBridge));
			});

			expect(testState.useDepositOptions?.balanceEnabled).toBe(false);
			expect(testState.deposit).not.toHaveBeenCalled();
			expect(testState.toastError).not.toHaveBeenCalled();
			expect(testState.toastLoading).not.toHaveBeenCalled();

			testState.legalStatus = { userAllowed: true, canPerformActions: true, acceptedTerms: true };
			await act(async () => {
				root.render(createElement(EmbeddedDepositAutoBridge));
			});

			expect(testState.deposit).toHaveBeenCalledTimes(1);
		},
	);

	it("starts no new attempt while an earlier authorization is unresolved, so its unknown-status warning stays", async () => {
		testState.authorizationIntent = { authNonce: "0x01", validBefore: Math.floor(Date.now() / 1000) + 600 };
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.refreshBalance).not.toHaveBeenCalled();
		expect(testState.deposit).not.toHaveBeenCalled();
		expect(testState.toastError).not.toHaveBeenCalled();

		await act(async () => {
			await vi.advanceTimersByTimeAsync(599_000);
		});
		expect(testState.deposit).not.toHaveBeenCalled();

		testState.authorizationIntent = null;
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3_000);
		});
		expect(testState.deposit).toHaveBeenCalledTimes(1);
	});

	it("keeps waiting on Arbitrum when the device clock has passed validBefore but the chain has not", async () => {
		testState.authorizationIntent = { authNonce: "0x01", validBefore: Math.floor(Date.now() / 1000) - 1 };
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.chainInspections).toBe(1);
		expect(testState.refreshBalance).not.toHaveBeenCalled();
		expect(testState.deposit).not.toHaveBeenCalled();

		await act(() => vi.advanceTimersByTimeAsync(29_000));
		expect(testState.chainInspections).toBe(1);
		await act(() => vi.advanceTimersByTimeAsync(2_000));
		expect(testState.chainInspections).toBe(2);
		expect(testState.deposit).not.toHaveBeenCalled();

		testState.chainShowsAuthorizationSpent = true;
		await act(() => vi.advanceTimersByTimeAsync(31_000));
		expect(testState.chainInspections).toBe(4);
		expect(testState.deposit).toHaveBeenCalledTimes(1);
	});

	it("keeps a failed no-hash attempt latched past the device's expiry until Arbitrum shows the authorization finished", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.deposit).toHaveBeenCalledTimes(1);

		testState.authorizationIntent = { authNonce: "0x01", validBefore: Math.floor(Date.now() / 1000) + 600 };
		testState.depositStatus = "error";
		testState.depositError = new Error("provider unavailable");
		testState.submissionOutcomeUnknown = true;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		await act(() => vi.advanceTimersByTimeAsync(601_000));
		expect(testState.chainInspections).toBe(1);
		await act(() => vi.advanceTimersByTimeAsync(31_000));
		expect(testState.chainInspections).toBe(2);
		expect(testState.resetDeposit).not.toHaveBeenCalled();
		expect(testState.deposit).toHaveBeenCalledTimes(1);

		testState.chainShowsAuthorizationSpent = true;
		await act(() => vi.advanceTimersByTimeAsync(31_000));
		expect(testState.chainInspections).toBe(3);
		expect(testState.resetDeposit).toHaveBeenCalledTimes(1);
	});

	it("does not let re-renders postpone or cancel the chain check of a latched attempt", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		testState.authorizationIntent = { authNonce: "0x01", validBefore: Math.floor(Date.now() / 1000) - 1 };
		testState.depositStatus = "error";
		testState.depositError = new Error("provider unavailable");
		testState.submissionOutcomeUnknown = true;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		let answerChain = () => {};
		testState.chainAnswer = new Promise<void>((resolve) => {
			answerChain = resolve;
		});
		testState.chainShowsAuthorizationSpent = true;
		for (let elapsed = 0; elapsed < 90_000; elapsed += 10_000) {
			testState.feeQuoteVersion += 1;
			await act(async () => {
				root.render(createElement(EmbeddedDepositAutoBridge));
			});
			await act(() => vi.advanceTimersByTimeAsync(10_000));
		}
		expect(testState.chainInspections).toBe(1);
		expect(testState.chainInspectionSignals[0]?.aborted).toBe(false);

		await act(async () => {
			answerChain();
		});
		expect(testState.resetDeposit).toHaveBeenCalledTimes(1);
	});

	async function latchFailedNoHashAttempt(validBeforeOffsetSeconds: number) {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		testState.authorizationIntent = {
			authNonce: "0x01",
			validBefore: Math.floor(Date.now() / 1000) + validBeforeOffsetSeconds,
		};
		testState.depositStatus = "error";
		testState.depositError = new Error("provider unavailable");
		testState.submissionOutcomeUnknown = true;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
	}

	it("stays latched when another tab saved a newer authorization while Arbitrum answered about the old one", async () => {
		await latchFailedNoHashAttempt(-1);
		let answerChain = () => {};
		testState.chainAnswer = new Promise<void>((resolve) => {
			answerChain = resolve;
		});
		testState.chainShowsAuthorizationSpent = true;
		await act(() => vi.advanceTimersByTimeAsync(31_000));
		expect(testState.chainInspections).toBe(1);

		testState.authorizationIntent = { authNonce: "0x02", validBefore: Math.floor(Date.now() / 1000) + 600 };
		await act(async () => {
			answerChain();
		});

		expect(testState.resetDeposit).not.toHaveBeenCalled();
		expect(testState.deposit).toHaveBeenCalledTimes(1);
	});

	it("checks again after storage could not be read once at the recheck", async () => {
		await latchFailedNoHashAttempt(600);
		testState.authorizationIntentError = new Error("storage unavailable");
		await act(() => vi.advanceTimersByTimeAsync(601_000));
		expect(testState.chainInspections).toBe(0);

		testState.authorizationIntentError = null;
		testState.chainShowsAuthorizationSpent = true;
		await act(() => vi.advanceTimersByTimeAsync(31_000));
		expect(testState.chainInspections).toBe(1);
		expect(testState.resetDeposit).toHaveBeenCalledTimes(1);
	});

	it("schedules a check when storage cannot be read as a no-hash failure is first handled", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.deposit).toHaveBeenCalledTimes(1);

		testState.depositStatus = "error";
		testState.depositError = new Error("provider unavailable");
		testState.authorizationIntentError = new Error("storage unavailable");
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		await act(() => vi.advanceTimersByTimeAsync(31_000));
		expect(testState.chainInspections).toBe(0);
		expect(testState.resetDeposit).not.toHaveBeenCalled();

		testState.authorizationIntentError = null;
		testState.authorizationIntent = { authNonce: "0x01", validBefore: Math.floor(Date.now() / 1000) - 1 };
		testState.chainShowsAuthorizationSpent = true;
		await act(() => vi.advanceTimersByTimeAsync(31_000));
		expect(testState.chainInspections).toBe(1);
		expect(testState.resetDeposit).toHaveBeenCalledTimes(1);
		expect(testState.deposit).toHaveBeenCalledTimes(1);
	});

	it("cancels an Arbitrum check that is still running when the host unmounts", async () => {
		await latchFailedNoHashAttempt(-1);
		testState.chainAnswer = new Promise<void>(() => {});
		await act(() => vi.advanceTimersByTimeAsync(31_000));
		expect(testState.chainInspectionSignals[0]?.aborted).toBe(false);

		await act(async () => {
			root.render(null);
		});

		expect(testState.chainInspectionSignals[0]?.aborted).toBe(true);
	});

	it("checks again one second after the authorization of its own failed no-hash attempt expires", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.deposit).toHaveBeenCalledTimes(1);

		testState.authorizationIntent = { authNonce: "0x01", validBefore: Math.floor(Date.now() / 1000) + 600 };
		testState.depositStatus = "error";
		testState.depositError = new Error("provider unavailable");
		testState.submissionOutcomeUnknown = true;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.toastWarning).toHaveBeenCalledWith("Deposit status unknown", expect.anything());

		await act(() => vi.advanceTimersByTimeAsync(600_000));
		expect(testState.resetDeposit).not.toHaveBeenCalled();
		expect(testState.deposit).toHaveBeenCalledTimes(1);

		testState.authorizationIntent = null;
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		expect(testState.resetDeposit).toHaveBeenCalledTimes(1);

		testState.depositStatus = "idle";
		testState.depositError = null;
		testState.submissionOutcomeUnknown = false;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.refreshBalance).toHaveBeenCalledTimes(2);
		expect(testState.deposit).toHaveBeenCalledTimes(2);
	});

	it("keeps a failed no-hash attempt latched while its authorization is still unresolved at the recheck", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		testState.authorizationIntent = { authNonce: "0x01", validBefore: Math.floor(Date.now() / 1000) + 600 };
		testState.depositStatus = "error";
		testState.depositError = new Error("provider unavailable");
		testState.submissionOutcomeUnknown = true;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		testState.authorizationIntent = { authNonce: "0x01", validBefore: Math.floor(Date.now() / 1000) + 1_200 };
		await act(() => vi.advanceTimersByTimeAsync(601_000));
		expect(testState.resetDeposit).not.toHaveBeenCalled();
		expect(testState.deposit).toHaveBeenCalledTimes(1);
	});

	it.each(["account", "network"] as const)(
		"leaves the current attempt latched when the previous %s's authorization recheck comes due",
		async (change) => {
			const otherOwner = "0x2222222222222222222222222222222222222222";
			const previousScope = `${env}:${USER_ADDRESS}`;
			await act(async () => {
				root.render(createElement(EmbeddedDepositAutoBridge));
			});
			expect(testState.deposit).toHaveBeenCalledTimes(1);

			testState.authorizationIntentsByScope[previousScope] = {
				authNonce: "0x01",
				validBefore: Math.floor(Date.now() / 1000) + 600,
			};
			testState.depositStatus = "error";
			testState.depositError = new Error("provider unavailable");
			testState.submissionOutcomeUnknown = true;
			await act(async () => {
				root.render(createElement(EmbeddedDepositAutoBridge));
			});

			if (change === "account") testState.owner = otherOwner;
			else testState.isTestnet = !isTestnet;
			testState.depositStatus = "idle";
			testState.depositError = null;
			testState.submissionOutcomeUnknown = false;
			await act(async () => {
				root.render(createElement(EmbeddedDepositAutoBridge));
			});
			expect(testState.deposit).toHaveBeenCalledTimes(2);

			testState.depositStatus = "error";
			testState.depositError = new Error("confirmation failed");
			testState.depositHash = HASH;
			await act(async () => {
				root.render(createElement(EmbeddedDepositAutoBridge));
			});
			expect(testState.resetDeposit).not.toHaveBeenCalled();

			testState.authorizationIntentsByScope[previousScope] = null;
			await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));

			expect(testState.resetDeposit).not.toHaveBeenCalled();
			expect(testState.deposit).toHaveBeenCalledTimes(2);
		},
	);

	it("drops a pending authorization recheck once the deposit has succeeded", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		testState.authorizationIntent = { authNonce: "0x01", validBefore: Math.floor(Date.now() / 1000) + 600 };
		testState.depositStatus = "error";
		testState.depositError = new Error("provider unavailable");
		testState.submissionOutcomeUnknown = true;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		testState.authorizationIntent = null;
		testState.depositStatus = "success";
		testState.depositError = null;
		testState.submissionOutcomeUnknown = false;
		testState.depositHash = HASH;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		await act(() => vi.advanceTimersByTimeAsync(11 * 60_000));

		expect(testState.resetDeposit).not.toHaveBeenCalled();
		expect(testState.deposit).toHaveBeenCalledTimes(1);
	});

	it("drops a queued attempt when the legal status stops allowing actions before it submits", async () => {
		let releaseBalance: (value: bigint) => void = () => {};
		testState.refreshBalance.mockReturnValue(
			new Promise<bigint>((resolve) => {
				releaseBalance = resolve;
			}),
		);
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.refreshBalance).toHaveBeenCalledTimes(1);

		testState.legalStatus = { userAllowed: true, canPerformActions: true, acceptedTerms: false };
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		await act(async () => {
			releaseBalance(9_000_000n);
			await Promise.resolve();
		});

		expect(testState.deposit).not.toHaveBeenCalled();
		expect(testState.toastError).not.toHaveBeenCalled();
	});

	it("does not submit when sponsored CCTP is disabled", async () => {
		testState.sponsoredEnabled = false;

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.deposit).not.toHaveBeenCalled();
		expect(testState.useDepositOptions).toMatchObject({ balanceEnabled: false });
		expect(testState.routingQueryEnabled).toBe(false);
		expect(testState.trackingOptions).toMatchObject({
			enabled: true,
			env,
			owner: USER_ADDRESS,
			removeOnForwardSubmitted: true,
		});
	});

	it("keeps recovery active while the deposit modal owns the completion screen", async () => {
		testState.depositModalOpen = true;
		testState.trackingRecoveryRecord = { sourceHash: HASH };

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.deposit).not.toHaveBeenCalled();
		expect(testState.useDepositOptions).toMatchObject({ balanceEnabled: false });
		expect(testState.trackingOptions).toMatchObject({
			enabled: true,
			removeOnForwardSubmitted: false,
		});
	});

	it("starts the next automatic deposit only after global recovery tracking completes", async () => {
		testState.trackingRecoveryRecord = { sourceHash: HASH };

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.deposit).not.toHaveBeenCalled();
		expect(testState.useDepositOptions).toMatchObject({ balanceEnabled: false });
		expect(testState.trackingOptions).toMatchObject({
			enabled: true,
			removeOnForwardSubmitted: true,
		});

		testState.trackingRecoveryRecord = null;
		testState.maxDepositRaw = 8_000_000n;
		testState.refreshBalance.mockResolvedValue(8_000_000n);
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.deposit).toHaveBeenCalledTimes(1);
		expect(testState.deposit).toHaveBeenCalledWith("8");
	});

	it.each([
		{ name: "the route query is loading", data: null, isError: false, isFetching: true },
		{
			name: "the retired Bridge2 route is returned",
			data: { depositRoute: "bridge" as const, withdrawalRoute: "cctp" as const },
			isError: false,
			isFetching: false,
		},
	])("does not poll the embedded balance when $name", async ({ data, isError, isFetching }) => {
		testState.routingData = data;
		testState.routingIsError = isError;
		testState.routingIsFetching = isFetching;

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.useDepositOptions).toMatchObject({ balanceEnabled: false });
	});

	it("uses the balance refreshed inside the exclusive section", async () => {
		testState.refreshBalance.mockResolvedValue(6_000_000n);

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.refreshBalance).toHaveBeenCalledTimes(1);
		expect(testState.deposit).toHaveBeenCalledWith("6");
	});

	it("aborts an in-flight automatic deposit when the Privy wallet intent becomes ambiguous", async () => {
		let resolveBalance: ((balance: bigint) => void) | undefined;
		testState.refreshBalance.mockReturnValueOnce(
			new Promise<bigint>((resolve) => {
				resolveBalance = resolve;
			}),
		);

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		testState.walletIntent = "ambiguous";
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		await act(async () => {
			resolveBalance?.(9_000_000n);
			await Promise.resolve();
		});

		expect(testState.deposit).not.toHaveBeenCalled();
	});

	it("skips an automatic deposit when the refreshed balance is below twice the current fee", async () => {
		testState.refreshBalance.mockResolvedValue(399_999n);

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.refreshBalance).toHaveBeenCalledTimes(1);
		expect(testState.deposit).not.toHaveBeenCalled();
	});

	it("submits a refreshed balance below the retired 5 USDC minimum once it covers twice the fee", async () => {
		testState.maxDepositRaw = 1_000_000n;
		testState.refreshBalance.mockResolvedValue(1_000_000n);

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.deposit).toHaveBeenCalledWith("1");
	});

	it("does not start while the balance is below twice the current fee", async () => {
		testState.maxDepositRaw = 399_999n;

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.refreshBalance).not.toHaveBeenCalled();
		expect(testState.deposit).not.toHaveBeenCalled();
	});

	describe("retries before calling deposit", () => {
		async function renderBridge() {
			await act(async () => {
				root.render(createElement(EmbeddedDepositAutoBridge));
			});
		}

		it("rechecks the balance inside the exclusive section after 30 seconds", async () => {
			testState.refreshBalance.mockResolvedValueOnce(undefined);
			await renderBridge();

			await act(() => vi.advanceTimersByTimeAsync(29_999));
			expect(testState.refreshBalance).toHaveBeenCalledOnce();
			expect(testState.deposit).not.toHaveBeenCalled();

			await act(() => vi.advanceTimersByTimeAsync(1));
			expect(testState.refreshBalance).toHaveBeenCalledTimes(2);
			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");
			expect(testState.resetDeposit).not.toHaveBeenCalled();
			expect(testState.toastError).not.toHaveBeenCalled();
		});

		it("retries after reading the stored authorization throws", async () => {
			testState.authorizationIntentError = new Error("storage unavailable");
			await renderBridge();
			testState.authorizationIntentError = null;

			await act(() => vi.advanceTimersByTimeAsync(29_999));
			expect(testState.refreshBalance).not.toHaveBeenCalled();
			expect(testState.deposit).not.toHaveBeenCalled();
			await act(() => vi.advanceTimersByTimeAsync(1));
			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");
		});

		it("requests the browser lock again after the lock manager throws", async () => {
			const request = vi
				.fn((_name: string, _options: LockOptions, callback: () => Promise<void>) => callback())
				.mockImplementationOnce(() => {
					throw new Error("lock unavailable");
				});
			Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
			await renderBridge();

			await act(() => vi.advanceTimersByTimeAsync(29_999));
			expect(request).toHaveBeenCalledOnce();
			expect(testState.deposit).not.toHaveBeenCalled();
			await act(() => vi.advanceTimersByTimeAsync(1));
			expect(request).toHaveBeenCalledTimes(2);
			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");
		});

		it("keeps the original retry deadline across a fee quote refresh", async () => {
			testState.refreshBalance.mockResolvedValueOnce(undefined);
			await renderBridge();
			await act(() => vi.advanceTimersByTimeAsync(10_000));
			testState.feeQuoteVersion += 1;
			await renderBridge();

			expect(testState.refreshBalance).toHaveBeenCalledOnce();
			expect(testState.deposit).not.toHaveBeenCalled();
			await act(() => vi.advanceTimersByTimeAsync(20_000));
			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");
		});

		it("doubles the retry delay up to 240 seconds while balance reads keep failing", async () => {
			testState.refreshBalance.mockResolvedValue(undefined);
			await renderBridge();

			for (const delaySeconds of [30, 60, 120, 240, 240, 240, 240]) {
				const attempts = testState.refreshBalance.mock.calls.length;
				await act(() => vi.advanceTimersByTimeAsync(delaySeconds * 1000 - 1));
				expect(testState.refreshBalance).toHaveBeenCalledTimes(attempts);
				await act(() => vi.advanceTimersByTimeAsync(1));
				expect(testState.refreshBalance).toHaveBeenCalledTimes(attempts + 1);
			}
			expect(testState.deposit).not.toHaveBeenCalled();
		});

		it.each(["the legal status recovers", "the balance returns above the minimum", "the balance changes"] as const)(
			"retries at once and restarts the backoff at 30 seconds when %s",
			async (change) => {
				testState.refreshBalance.mockResolvedValue(undefined);
				const allowed = testState.legalStatus;
				await renderBridge();
				await act(() => vi.advanceTimersByTimeAsync(30_000));
				expect(testState.refreshBalance).toHaveBeenCalledTimes(2);

				if (change === "the legal status recovers") testState.legalStatus = undefined;
				if (change === "the balance returns above the minimum") testState.maxDepositRaw = 399_999n;
				await renderBridge();
				expect(testState.refreshBalance).toHaveBeenCalledTimes(2);
				testState.legalStatus = allowed;
				testState.maxDepositRaw = change === "the balance changes" ? 12_000_000n : 9_000_000n;
				await renderBridge();
				expect(testState.refreshBalance).toHaveBeenCalledTimes(3);

				await act(() => vi.advanceTimersByTimeAsync(29_999));
				expect(testState.refreshBalance).toHaveBeenCalledTimes(3);
				await act(() => vi.advanceTimersByTimeAsync(1));
				expect(testState.refreshBalance).toHaveBeenCalledTimes(4);
				expect(testState.deposit).not.toHaveBeenCalled();
			},
		);

		it("does not schedule an idle retry when deposit itself rejects", async () => {
			testState.deposit.mockRejectedValue(new Error("deposit rejected"));
			await renderBridge();
			await act(() => vi.advanceTimersByTimeAsync(600_000));

			expect(testState.refreshBalance).toHaveBeenCalledOnce();
			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");
			expect(testState.resetDeposit).not.toHaveBeenCalled();
		});

		it("immediately deposits a changed balance and cancels the old retry", async () => {
			testState.refreshBalance.mockResolvedValueOnce(undefined);
			await renderBridge();
			testState.maxDepositRaw = 12_000_000n;
			testState.refreshBalance.mockResolvedValue(12_000_000n);
			await renderBridge();

			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("12");
			await act(() => vi.advanceTimersByTimeAsync(600_000));
			expect(testState.refreshBalance).toHaveBeenCalledTimes(2);
			expect(testState.deposit).toHaveBeenCalledOnce();
		});

		it("cancels the pending retry on unmount", async () => {
			testState.refreshBalance.mockResolvedValueOnce(undefined);
			await renderBridge();
			await act(async () => root.render(null));
			expect(vi.getTimerCount()).toBe(0);
			await act(() => vi.advanceTimersByTimeAsync(600_000));

			expect(testState.refreshBalance).toHaveBeenCalledOnce();
			expect(testState.deposit).not.toHaveBeenCalled();
			expect(testState.resetDeposit).not.toHaveBeenCalled();
		});

		it("deposits once after failed balance reads during StrictMode replay", async () => {
			testState.refreshBalance.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
			await act(async () => {
				root.render(createElement(StrictMode, null, createElement(EmbeddedDepositAutoBridge)));
			});
			expect(testState.deposit).not.toHaveBeenCalled();
			await act(() => vi.advanceTimersByTimeAsync(30_000));
			await act(() => vi.advanceTimersByTimeAsync(570_000));

			expect(testState.refreshBalance).toHaveBeenCalledTimes(3);
			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");
		});

		it("waits for legal eligibility to return and deposits only once", async () => {
			testState.refreshBalance.mockResolvedValueOnce(undefined);
			await renderBridge();
			const allowed = testState.legalStatus;
			testState.legalStatus = undefined;
			await renderBridge();
			await act(() => vi.advanceTimersByTimeAsync(30_000));
			expect(testState.refreshBalance).toHaveBeenCalledOnce();

			testState.legalStatus = allowed;
			await renderBridge();
			await act(() => vi.advanceTimersByTimeAsync(600_000));
			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");
		});

		it("does not retry a stale read that fails below the minimum before the same balance returns", async () => {
			let failRead!: () => void;
			testState.refreshBalance.mockReturnValueOnce(
				new Promise<undefined>((resolve) => {
					failRead = () => resolve(undefined);
				}),
			);
			await renderBridge();
			expect(testState.refreshBalance).toHaveBeenCalledOnce();

			testState.maxDepositRaw = 399_999n;
			await renderBridge();
			await act(async () => failRead());
			expect(testState.deposit).not.toHaveBeenCalled();

			testState.maxDepositRaw = 9_000_000n;
			await renderBridge();
			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");

			await act(() => vi.advanceTimersByTimeAsync(30_000));
			expect(testState.deposit).toHaveBeenCalledOnce();
			expect(testState.refreshBalance).toHaveBeenCalledTimes(2);
		});

		it("ignores an older failure after eligibility returns for the same balance", async () => {
			let failRead!: () => void;
			testState.refreshBalance.mockReturnValueOnce(
				new Promise<undefined>((resolve) => {
					failRead = () => resolve(undefined);
				}),
			);
			await renderBridge();
			const allowed = testState.legalStatus;
			testState.legalStatus = undefined;
			await renderBridge();
			testState.legalStatus = allowed;
			await renderBridge();
			expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("9");

			await act(async () => failRead());
			await act(() => vi.advanceTimersByTimeAsync(600_000));
			expect(testState.deposit).toHaveBeenCalledOnce();
		});

		it.each(["returns undefined", "rejects"])(
			"keeps the newer attempt latched when a stale read %s",
			async (failure) => {
				let failRead!: () => void;
				testState.refreshBalance.mockReturnValueOnce(
					new Promise<undefined>((resolve, reject) => {
						failRead = () => (failure === "rejects" ? reject(new Error("read failed")) : resolve(undefined));
					}),
				);
				await renderBridge();
				testState.maxDepositRaw = 12_000_000n;
				testState.refreshBalance.mockResolvedValue(12_000_000n);
				await renderBridge();
				expect(testState.deposit).toHaveBeenCalledExactlyOnceWith("12");

				await act(async () => failRead());
				await act(() => vi.advanceTimersByTimeAsync(600_000));
				expect(testState.refreshBalance).toHaveBeenCalledTimes(2);
				expect(testState.deposit).toHaveBeenCalledOnce();
			},
		);
	});

	it("retries with backoff after a failure that happened before any authorization was signed", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.deposit).toHaveBeenCalledTimes(1);

		testState.depositStatus = "error";
		testState.depositError = new Error("Circle fee quote unavailable");
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.resetDeposit).not.toHaveBeenCalled();

		await act(() => vi.advanceTimersByTimeAsync(20_000));
		testState.feeQuoteVersion += 1;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		testState.feeQuoteVersion += 1;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		await act(() => vi.advanceTimersByTimeAsync(9_000));
		expect(testState.resetDeposit).not.toHaveBeenCalled();
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		expect(testState.resetDeposit).toHaveBeenCalledTimes(1);

		testState.depositStatus = "idle";
		testState.depositError = null;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.deposit).toHaveBeenCalledTimes(2);
	});

	it("does not retry when the authorization intent store cannot be read", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.deposit).toHaveBeenCalledTimes(1);

		testState.depositStatus = "error";
		testState.depositError = new Error("Circle fee quote unavailable");
		testState.authorizationIntentError = new Error("CCTP sponsored authorization storage is unavailable.");
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		await act(() => vi.advanceTimersByTimeAsync(60_000));
		expect(testState.resetDeposit).not.toHaveBeenCalled();
		expect(testState.deposit).toHaveBeenCalledTimes(1);
	});

	it("does not automatically resubmit after a no-hash sponsored submission error", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		expect(testState.deposit).toHaveBeenCalledTimes(1);

		testState.depositStatus = "error";
		testState.depositError = new Error("provider unavailable");
		testState.submissionOutcomeUnknown = true;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		testState.routingIsFetching = true;
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});
		await act(() => vi.advanceTimersByTimeAsync(30_000));

		expect(testState.deposit).toHaveBeenCalledTimes(1);
		expect(testState.resetDeposit).not.toHaveBeenCalled();
	});

	it("serializes automatic deposits across mounted tabs and rechecks the balance", async () => {
		let queue = Promise.resolve<unknown>(undefined);
		const request = vi.fn(
			(_name: string, _options: LockOptions, callback: (lock: Lock) => Promise<unknown>): Promise<unknown> => {
				const current = queue.then(() => callback({ mode: "exclusive", name: _name }));
				queue = current.catch(() => undefined);
				return current;
			},
		);
		Object.defineProperty(navigator, "locks", {
			configurable: true,
			value: { query: vi.fn(), request },
		});
		testState.refreshBalance.mockResolvedValueOnce(9_000_000n).mockResolvedValueOnce(0n);

		await act(async () => {
			root.render(
				createElement(
					Fragment,
					null,
					createElement(EmbeddedDepositAutoBridge, { key: "first" }),
					createElement(EmbeddedDepositAutoBridge, { key: "second" }),
				),
			);
		});

		expect(request).toHaveBeenCalledTimes(2);
		expect(testState.refreshBalance).toHaveBeenCalledTimes(2);
		expect(testState.deposit).toHaveBeenCalledTimes(1);
	});

	it("reconciles smart-wallet nonce conflicts without exposing provider payloads", async () => {
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		testState.depositStatus = "error";
		testState.depositError = new Error(
			"RPC Request failed. URL: https://rpc.zerodev.app/private Details: AA25 invalid account nonce callData: 0xdeadbeef",
		);

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.refreshBalance).toHaveBeenCalledTimes(2);
		expect(testState.toastError).toHaveBeenCalledWith(
			"Smart wallet deposit state is syncing. Do not submit another deposit while the balance is being checked.",
			expect.objectContaining({ id: NOTIFICATION_ID }),
		);
		expect(testState.toastError.mock.calls.flat().join(" ")).not.toContain("rpc.zerodev.app");
		expect(testState.toastError.mock.calls.flat().join(" ")).not.toContain("callData");
	});

	it("shows a persistent unknown-status warning when the sponsored submission returned no hash", async () => {
		testState.depositStatus = "error";
		testState.depositError = new Error("RPC Request failed. Details: AA21 didn't pay prefund");
		testState.submissionOutcomeUnknown = true;

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.toastWarning).toHaveBeenCalledWith(
			"Deposit status unknown",
			expect.objectContaining({
				id: NOTIFICATION_ID,
				description: expect.stringContaining("did not return a transaction hash"),
				duration: Number.POSITIVE_INFINITY,
				closeButton: true,
			}),
		);
		expect(testState.toastError).not.toHaveBeenCalled();
		expect(testState.deposit).not.toHaveBeenCalled();
	});

	it("shows a persistent unknown-status warning when a submitted deposit could not be confirmed", async () => {
		testState.depositStatus = "error";
		testState.depositError = new Error("receipt lookup failed");
		testState.depositHash = "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef";

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.toastWarning).toHaveBeenCalledWith(
			"Deposit status unknown",
			expect.objectContaining({ id: NOTIFICATION_ID, description: expect.stringContaining("was submitted") }),
		);
		expect(testState.toastError).not.toHaveBeenCalled();
	});

	it("localizes typed deposit-route failures instead of exposing their fixed English message", async () => {
		i18n.loadAndActivate({ locale: "ar", messages: arabicMessages });
		testState.depositStatus = "error";
		testState.depositError = new UsdcDepositRouteError("changed");

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.toastError).toHaveBeenCalledWith(
			DEPOSIT_ROUTE_CHANGED_AR,
			expect.objectContaining({ id: NOTIFICATION_ID }),
		);
		expect(testState.toastError.mock.calls.flat()).not.toContain(DEPOSIT_ROUTE_CHANGED);
	});

	it("localizes a deposit failure raised by the deposit flow when it is reported", async () => {
		i18n.loadAndActivate({ locale: "ar", messages: arabicMessages });
		testState.depositStatus = "error";
		testState.depositError = new LocalizedActionError({
			id: getMessageId(FAST_TRANSFER_UNAVAILABLE),
			message: FAST_TRANSFER_UNAVAILABLE,
		});

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.toastError).toHaveBeenCalledWith(
			FAST_TRANSFER_UNAVAILABLE_AR,
			expect.objectContaining({ id: NOTIFICATION_ID }),
		);
	});

	it("reports an unrecognised failure with the automatic deposit message instead of its raw text", async () => {
		testState.depositStatus = "error";
		testState.depositError = new Error("Paymaster policy rejected sponsored call");

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.toastError).toHaveBeenCalledWith(
			"Automatic USDC deposit failed",
			expect.objectContaining({ id: NOTIFICATION_ID }),
		);
		expect(testState.toastError.mock.calls.flat().join(" ")).not.toContain("Paymaster");
	});

	it("dismisses an active loading toast when the deposit returns to idle", async () => {
		testState.depositStatus = "pending";

		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.toastLoading).toHaveBeenCalledWith(
			"Preparing automatic USDC deposit...",
			expect.objectContaining({ id: NOTIFICATION_ID }),
		);

		testState.depositStatus = "idle";
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.toastDismiss).toHaveBeenCalledWith(NOTIFICATION_ID);
	});

	it("keeps a completed deposit toast available for normal auto-dismiss", async () => {
		testState.depositStatus = "pending";
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		testState.depositStatus = "success";
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		testState.depositStatus = "idle";
		await act(async () => {
			root.render(createElement(EmbeddedDepositAutoBridge));
		});

		expect(testState.toastSuccess).toHaveBeenCalledWith(
			"USDC deposit confirmed on Arbitrum",
			expect.objectContaining({ id: NOTIFICATION_ID }),
		);
		expect(testState.toastDismiss).not.toHaveBeenCalled();
	});

	it.each([
		["success", "account"],
		["error", "account"],
		["success", "network"],
		["error", "network"],
		["success", "disconnect"],
		["error", "disconnect"],
		["success", "unmount"],
		["error", "unmount"],
	] as const)("dismisses a terminal %s notification on %s change", async (status, change) => {
		testState.depositStatus = status;
		testState.depositError = status === "error" ? new Error("Deposit rejected") : null;
		await act(async () => root.render(createElement(EmbeddedDepositAutoBridge)));
		const notification = status === "success" ? testState.toastSuccess : testState.toastError;
		expect(notification).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ id: NOTIFICATION_ID }));

		testState.depositStatus = "idle";
		if (change === "account") testState.owner = "0x2222222222222222222222222222222222222222";
		if (change === "network") testState.isTestnet = !isTestnet;
		if (change === "disconnect") testState.walletIntent = "unavailable";
		await act(async () => root.render(change === "unmount" ? null : createElement(EmbeddedDepositAutoBridge)));
		expect(testState.toastDismiss).toHaveBeenCalledWith(NOTIFICATION_ID);
	});
});
