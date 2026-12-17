// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { i18n } from "@lingui/core";
import { AbstractWalletError, ApiRequestError, HttpRequestError } from "@nktkas/hyperliquid";
import { WalletAccountMismatchError } from "@sairn/hl-react";
import {
	type ExchangeSigningDeadlineSlot,
	hasExchangeActionDeadlinePassed,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import { act } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
	clearFundsActionMarkersForTests,
	createFundsActionReference,
	FUNDS_ACTION_MARKER_STORAGE_KEY,
	type FundsActionReference,
	getFundsActionMarkers,
	persistFundsActionMarker,
} from "@/components/funds-action/funds-action-marker";
import {
	FUNDS_ACTION_HISTORY_LOOKBACK_MS,
	getFundsActionHistoryStartTime,
} from "@/components/funds-action/funds-action-reconciliation";
import type { VaultDetail, VaultOwnerView, VaultOwnerViewState } from "@/components/vaults/domain/vaults";
import { createVaultIdentityKey, useVaultActionController } from "@/components/vaults/use-vault-action-controller";
import { describeActionFailure } from "@/lib/errors/action-error";
import { getNumberFormatters } from "@/lib/format";
import { createI18nRoot } from "@/lib/tests/harness/react";
import { clearHistoryWalkPacersForTests } from "@/lib/trade/history-walk-pacer";

const OWNER = "0x1111111111111111111111111111111111111111" as const;
const VAULT = "0x2222222222222222222222222222222222222222" as const;
const LEADER = "0x3333333333333333333333333333333333333333" as const;
const HASH = `0x${"ab".repeat(32)}`;

interface QueryState {
	data: unknown;
	isSuccess: boolean;
	refetch: ReturnType<typeof vi.fn>;
}

const mocks = vi.hoisted(() => ({
	agentRegister: vi.fn(),
	agentRefetch: vi.fn(),
	activeAgentOwner: null as { env: "Mainnet" | "Testnet"; address: `0x${string}` } | null,
	clientKey: "0x1111111111111111111111111111111111111111",
	env: "Mainnet" as "Mainnet" | "Testnet",
	equities: vi.fn(),
	exchangeGuard: null as null | ((params: { vaultAddress: `0x${string}`; isDeposit: boolean; usd: number }) => void),
	exchangeMutate: vi.fn(),
	exchangeSubmit: vi.fn(),
	failBeforeSdkBoundary: null as Error | null,
	geoRetry: vi.fn(),
	history: vi.fn(),
	inLock: false,
	lockReads: {} as Partial<Record<string, unknown>>,
	legalRefetch: vi.fn(),
	locksRequest: vi.fn(),
	queries: new Map<string, QueryState>(),
	reconnectWallet: vi.fn(),
	sessionMode: "wallet" as "wallet" | "agent-only" | "disconnected",
	toastError: vi.fn(),
	wallet: {
		hasWalletAccess: true,
		walletAddress: "0x1111111111111111111111111111111111111111" as `0x${string}` | undefined,
	},
	preflightData: {
		equities: [{ vaultAddress: "0x2222222222222222222222222222222222222222", equity: "10", lockedUntilTimestamp: 1 }],
		clearinghouse: { withdrawable: "50" },
	},
	reconciliationData: {
		equities: [{ vaultAddress: "0x2222222222222222222222222222222222222222", equity: "11", lockedUntilTimestamp: 1 }],
		clearinghouse: { withdrawable: "49" },
		spotClearinghouse: { balances: [] },
		userAbstraction: "disabled",
	} as ReconciliationData,
}));

interface ReconciliationData {
	equities: unknown;
	clearinghouse: unknown;
	spotClearinghouse?: unknown;
	userAbstraction?: unknown;
}

const scheduler = await vi.hoisted(() => import("@sairn/hl-react/internal/exchange/request-scheduler"));

function lockRead(method: string): unknown {
	if (!mocks.inLock) return undefined;
	return method in mocks.lockReads ? mocks.lockReads[method] : mocks.queries.get(method)?.data;
}

async function infoRead(method: string, reconciliationValue: unknown): Promise<unknown> {
	const value = lockRead(method) ?? reconciliationValue;
	if (value instanceof Error) throw value;
	return value;
}

vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));

vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({
		tradeRestricted: false,
		country: "SG",
		proxy: false,
		isError: false,
		isResolved: true,
		isResolving: false,
		retry: mocks.geoRetry,
	}),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useReconnectWallet: () => ({ reconnectWallet: mocks.reconnectWallet }),
	useWalletSession: () => mocks.wallet,
}));

vi.mock("@/lib/hyperliquid", () => ({
	readPersistTradingConnection: () => true,
	useActiveAgentOwner: () => mocks.activeAgentOwner,
	useAgentRegistration: () => ({ register: mocks.agentRegister, status: "idle", error: null }),
	useTradingStatus: () => ({ signerMode: "agent", refetchSigner: mocks.agentRefetch }),
	useExchange: (
		_method: string,
		options: {
			executionGuard: typeof mocks.exchangeGuard;
			preExecutionGuard?: (
				params: { vaultAddress: `0x${string}`; isDeposit: boolean; usd: number },
				signal: AbortSignal,
			) => Promise<void>;
		},
	) => {
		mocks.exchangeGuard = options.executionGuard;
		return {
			mutateAsync: async (params: { vaultAddress: `0x${string}`; isDeposit: boolean; usd: number }) => {
				const signingDeadline = scheduler.startExchangeActionDeadline();
				mocks.exchangeSubmit(params);
				options.executionGuard?.(params);
				if (mocks.failBeforeSdkBoundary) throw mocks.failBeforeSdkBoundary;
				mocks.inLock = true;
				try {
					await options.preExecutionGuard?.(params, new AbortController().signal);
				} finally {
					mocks.inLock = false;
				}
				options.executionGuard?.(params);
				scheduler.assertExchangeSigningDeadline(signingDeadline);
				return mocks.exchangeMutate(params);
			},
		};
	},
	useHyperliquid: () => ({
		env: mocks.env,
		clientKey: mocks.clientKey,
		sessionMode: mocks.sessionMode,
		info: {
			userNonFundingLedgerUpdates: mocks.history,
			vaultDetails: async () => lockRead("vaultDetails") ?? mocks.queries.get("vaultDetails")?.data,
			userVaultEquities: mocks.equities,
			clearinghouseState: () => infoRead("clearinghouseState", mocks.reconciliationData.clearinghouse),
			spotClearinghouseState: () => infoRead("spotClearinghouseState", mocks.reconciliationData.spotClearinghouse),
			userAbstraction: () => infoRead("userAbstraction", mocks.reconciliationData.userAbstraction),
		},
	}),
	useInfo: (method: string) => {
		const query = mocks.queries.get(method);
		if (!query) throw new Error(`Missing query fixture for ${method}`);
		return query;
	},
	useLegalStatus: () => ({ refetch: mocks.legalRefetch }),
}));

let controller: ReturnType<typeof useVaultActionController> | null = null;

function Probe({
	vaultAddress = VAULT,
	detail = DETAIL,
	detailCurrent = true,
	owner = OWNER_VIEW,
}: {
	vaultAddress?: string;
	detail?: VaultDetail | null;
	detailCurrent?: boolean;
	owner?: VaultOwnerViewState;
}) {
	controller = useVaultActionController({ vaultAddress, detail, detailCurrent, owner });
	return null;
}

function current() {
	if (!controller) throw new Error("Controller was not captured");
	return controller;
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((resolvePromise) => {
		resolve = resolvePromise;
	});
	return { promise, resolve };
}

interface HeldMarkerLock {
	signal: AbortSignal | undefined;
	grant(): void;
}

/**
 * Holds the next marker-lock request until the test grants it. Like the browser's Web Locks, a request whose signal
 * aborts before the grant gives up the wait and rejects with the signal's reason.
 */
function holdMarkerLock(): HeldMarkerLock[] {
	const requests: HeldMarkerLock[] = [];
	mocks.locksRequest.mockImplementationOnce(
		(_name: string, options: LockOptions, callback: (lock: object) => unknown) =>
			new Promise((resolve, reject) => {
				const { signal } = options;
				function giveUp() {
					reject(signal?.reason);
				}
				if (signal?.aborted) {
					giveUp();
					return;
				}
				signal?.addEventListener("abort", giveUp, { once: true });
				requests.push({
					signal,
					grant() {
						signal?.removeEventListener("abort", giveUp);
						resolve(callback({}));
					},
				});
			}),
	);
	return requests;
}

/**
 * Grants the next marker-lock request at the moment its signal aborts, so its callback runs after the abort: the
 * browser runs the callback of a lock it granted just before the abort. A request without a signal is refused.
 */
function grantMarkerLockAtAbort() {
	mocks.locksRequest.mockImplementationOnce(
		async (_name: string, options: LockOptions, callback: (lock: object) => unknown) => {
			const { signal } = options;
			if (!signal) throw new Error("The marker lock was requested without a signal");
			await new Promise<void>((resolve) => {
				signal.addEventListener("abort", () => resolve(), { once: true });
			});
			return callback({});
		},
	);
}

/** The values written under the marker key from now on, so a marker stored and removed again still shows. */
function watchMarkerWrites(): () => unknown[] {
	const setItem = vi.spyOn(Storage.prototype, "setItem");
	onTestFinished(() => setItem.mockRestore());
	return () => setItem.mock.calls.filter(([key]) => key === FUNDS_ACTION_MARKER_STORAGE_KEY).map(([, value]) => value);
}

describe("useVaultActionController", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		clearHistoryWalkPacersForTests();
		mocks.locksRequest
			.mockReset()
			.mockImplementation(async (_name: string, _options: LockOptions, callback: (lock: object) => unknown) =>
				callback({}),
			);
		Object.defineProperty(navigator, "locks", {
			configurable: true,
			value: {
				request: mocks.locksRequest,
			},
		});
		clearFundsActionMarkersForTests();
		mocks.clientKey = OWNER;
		mocks.activeAgentOwner = null;
		mocks.env = "Mainnet";
		mocks.sessionMode = "wallet";
		mocks.wallet = { hasWalletAccess: true, walletAddress: OWNER };
		mocks.preflightData = {
			equities: [{ vaultAddress: VAULT, equity: "10", lockedUntilTimestamp: 1 }],
			clearinghouse: { withdrawable: "50" },
		};
		mocks.reconciliationData = {
			equities: [{ vaultAddress: VAULT, equity: "11", lockedUntilTimestamp: 1 }],
			clearinghouse: { withdrawable: "49" },
			spotClearinghouse: { balances: [] },
			userAbstraction: "disabled",
		};
		mocks.agentRegister.mockReset();
		mocks.equities
			.mockReset()
			.mockImplementation(async () => lockRead("userVaultEquities") ?? mocks.reconciliationData.equities);
		mocks.agentRefetch.mockReset().mockResolvedValue({ isSignerReady: true, needsAgent: false });
		mocks.exchangeSubmit.mockReset();
		mocks.exchangeMutate.mockReset().mockImplementation(async () => {
			expect(getFundsActionMarkers()).toHaveLength(1);
			return { status: "ok", response: { type: "default" } };
		});
		mocks.geoRetry.mockReset().mockResolvedValue({
			data: { tradeRestricted: false, country: "SG", proxy: false },
			error: null,
		});
		mocks.legalRefetch.mockReset().mockResolvedValue({
			data: { acceptedTerms: true, userAllowed: true, canPerformActions: true },
			error: null,
		});
		let historyReads = 0;
		mocks.history.mockReset().mockImplementation(async () => {
			historyReads += 1;
			if (historyReads === 1) return [];
			const marker = getFundsActionMarkers()[0];
			return marker
				? [
						{
							time: marker.startedAt,
							hash: HASH,
							delta: { type: "vaultDeposit", vault: VAULT, usdc: marker.displayAmount },
						},
					]
				: [];
		});
		mocks.toastError.mockReset();
		mocks.reconnectWallet.mockReset();
		mocks.inLock = false;
		mocks.lockReads = {};
		mocks.queries = new Map([
			["vaultDetails", query(RAW_DETAIL)],
			["userVaultEquities", query(mocks.preflightData.equities)],
			["clearinghouseState", query(mocks.preflightData.clearinghouse)],
			["spotClearinghouseState", query({ balances: [] })],
			["userAbstraction", query("disabled")],
		]);
		controller = null;
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createI18nRoot(container);
		act(() => root.render(<Probe />));
	});

	afterEach(() => {
		vi.useRealTimers();
		act(() => root.unmount());
		container.remove();
		clearFundsActionMarkersForTests();
		i18n.loadAndActivate({ locale: "en", messages: {} });
	});

	it("reports a failed eligibility check in the language active when it fails", async () => {
		mocks.geoRetry.mockResolvedValue({ data: { tradeRestricted: false, country: null, proxy: false }, error: null });

		await act(async () => current().requestAction("deposit"));
		expect(mocks.toastError).toHaveBeenLastCalledWith("Location eligibility could not be verified.");

		act(() =>
			i18n.loadAndActivate({
				locale: "zh",
				messages: { [messageId("Location eligibility could not be verified.")]: "无法验证所在地资格。" },
			}),
		);
		await act(async () => current().requestAction("deposit"));
		expect(mocks.toastError).toHaveBeenLastCalledWith("无法验证所在地资格。");
		expect(current().action).toBeNull();
	});

	it("offers a Unified account its spot USDC for a Vault deposit and signs it after the same fresh check", async () => {
		mocks.queries.set("clearinghouseState", query({ withdrawable: "0.0" }));
		mocks.queries.set(
			"spotClearinghouseState",
			query({ balances: [{ coin: "USDC", token: 0, total: "10.1", hold: "0.0", entryNtl: "0.0" }] }),
		);
		mocks.queries.set("userAbstraction", query("unifiedAccount"));
		act(() => root.render(<Probe />));

		await act(async () => current().requestAction("deposit"));
		expect(current().availableAmount).toBe("10.1");
		expect(current().maxAmount).toBe("10.10");
		act(() => current().setAmount("4"));
		expect(current().canReview).toBe(false);
		expect(current().belowMinimum).toBe(true);
		act(() => current().setAmount("10.1"));
		expect(current().canReview).toBe(true);
		act(() => current().review());
		await act(async () => current().confirm());

		expect(mocks.exchangeMutate).toHaveBeenCalledWith({ vaultAddress: VAULT, isDeposit: true, usd: 10_100_000 });
	});

	it("holds the review step and both actions while the shown detail is the one kept after a failed refresh", async () => {
		mocks.queries.set("clearinghouseState", query({ withdrawable: "0.0" }));
		mocks.queries.set(
			"spotClearinghouseState",
			query({ balances: [{ coin: "USDC", token: 0, total: "10.1", hold: "0.0", entryNtl: "0.0" }] }),
		);
		mocks.queries.set("userAbstraction", query("unifiedAccount"));
		act(() => root.render(<Probe />));
		await act(async () => current().requestAction("deposit"));
		act(() => current().setAmount("10.1"));
		expect(current().canReview).toBe(true);

		act(() => root.render(<Probe detailCurrent={false} />));
		expect(current().action).not.toBeNull();
		expect(current().canReview).toBe(false);
		expect(current().actionAvailability).toEqual({
			deposit: { available: false, reason: "detail-unavailable" },
			withdraw: { available: false, reason: "detail-unavailable" },
		});

		act(() => root.render(<Probe />));
		expect(current().canReview).toBe(true);
	});

	it("pauses Confirm at the review step while the shown detail is the one kept after a failed refresh", async () => {
		await openAndReview();
		expect(current().canConfirm).toBe(true);

		act(() => root.render(<Probe detailCurrent={false} />));
		expect(current().action?.state.stage).toBe("review");
		expect(current().canConfirm).toBe(false);
		await act(async () => current().confirm());
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(current().action?.state.stage).toBe("review");

		act(() => root.render(<Probe />));
		expect(current().canConfirm).toBe(true);
	});

	it("pauses a withdrawal's Confirm at the review step while the owner balance is unverified", async () => {
		await openAndReview("withdraw");
		expect(current().canConfirm).toBe(true);

		act(() => root.render(<Probe owner={{ status: "error" }} />));
		expect(current().action?.state.stage).toBe("review");
		expect(current().canConfirm).toBe(false);
		await act(async () => current().confirm());
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();

		act(() => root.render(<Probe />));
		expect(current().canConfirm).toBe(true);
	});

	it("lets the Vault leader deposit after deposits from others are disabled", () => {
		act(() => root.render(<Probe detail={{ ...DETAIL, allowDeposits: false }} />));
		expect(current().actionAvailability.deposit).toEqual({ available: false, reason: "deposits-disabled" });

		act(() => root.render(<Probe detail={{ ...DETAIL, allowDeposits: false, leader: OWNER }} />));
		expect(current().actionAvailability.deposit).toEqual({ available: true, reason: null });
	});

	it("persists a public marker before the Agent-signed SDK call and succeeds only after exact ledger reconciliation", async () => {
		await openAndReview();
		await act(async () => current().confirm());

		expect(mocks.exchangeMutate).toHaveBeenCalledWith({ vaultAddress: VAULT, isDeposit: true, usd: 5_000_000 });
		expect(current().action).toMatchObject({
			state: { stage: "done", result: "success" },
			receipt: { hash: HASH, finalAmount: "5" },
		});
		expect(current().action?.receipt?.operationReference).toContain("vaultTransfer");
		const historyStartTimes = mocks.history.mock.calls.map(([params]) => params.startTime);
		expect(historyStartTimes).toEqual([
			expect.any(Number),
			historyStartTimes[0],
			historyStartTimes[0] + FUNDS_ACTION_HISTORY_LOOKBACK_MS,
		]);
		for (const [, signal] of mocks.history.mock.calls) expect(signal).toBeInstanceOf(AbortSignal);
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it.each([601, 2_000])(
		"builds the baseline and reconciles a deposit when the ledger page of the window holds %i earlier entries",
		async (earlier) => {
			mocks.history.mockImplementation(serveLedgerAfter(earlier));
			await openAndReview();
			await act(async () => current().confirm());

			expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({
				state: { stage: "done", result: "success" },
				receipt: { hash: HASH, finalAmount: "5" },
			});
			expect(getFundsActionMarkers()).toHaveLength(0);
		},
	);

	it("returns the real withdrawal hash, net amount, commission, and closing cost from the exact ledger event", async () => {
		mocks.reconciliationData = {
			...mocks.reconciliationData,
			equities: [{ vaultAddress: VAULT, equity: "9", lockedUntilTimestamp: 1 }],
			clearinghouse: { withdrawable: "50.91" },
		};
		mocks.history.mockImplementation(async () => {
			const marker = getFundsActionMarkers()[0];
			return marker
				? [
						{
							time: marker.startedAt,
							hash: HASH,
							delta: {
								type: "vaultWithdraw",
								vault: VAULT,
								user: OWNER,
								requestedUsd: marker.displayAmount,
								netWithdrawnUsd: "0.91",
								commission: "0.05",
								closingCost: "0.04",
							},
						},
					]
				: [];
		});
		await openAndReview("withdraw");
		await act(async () => current().confirm());

		expect(mocks.exchangeMutate).toHaveBeenCalledWith({ vaultAddress: VAULT, isDeposit: false, usd: 1_000_000 });
		expect(current().action).toMatchObject({
			state: { stage: "done", result: "success" },
			receipt: {
				hash: HASH,
				finalAmount: "0.91",
				commission: "0.05",
				closingCost: "0.04",
			},
		});
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("clears the marker for a deterministic ApiRequestError and does not claim ledger success", async () => {
		const apiError = new Error("Request was rejected by Hyperliquid");
		apiError.name = "ApiRequestError";
		mocks.exchangeMutate.mockRejectedValue(apiError);
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "done", result: "apiError" } });
		expect(current().action?.receipt).toBeUndefined();
		expect(getFundsActionMarkers()).toHaveLength(0);
		expect(mocks.history).toHaveBeenCalledOnce();
	});

	it("clears the marker and reports a wallet rejection separately", async () => {
		mocks.exchangeMutate.mockRejectedValue({ code: 4001, message: "User rejected the request" });
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "done", result: "rejected" } });
		expect(getFundsActionMarkers()).toHaveLength(0);
		expect(mocks.history).toHaveBeenCalledOnce();
	});

	it("returns rejected/apiError to review and performs every fresh preflight before creating a new marker", async () => {
		const firstMarkerEpochs: string[] = [];
		mocks.exchangeMutate
			.mockImplementationOnce(async () => {
				const marker = getFundsActionMarkers()[0];
				if (marker) firstMarkerEpochs.push(marker.identityEpoch);
				throw { code: 4001, message: "User rejected the request" };
			})
			.mockImplementationOnce(async () => {
				const marker = getFundsActionMarkers()[0];
				if (marker) firstMarkerEpochs.push(marker.identityEpoch);
				return { status: "ok", response: { type: "default" } };
			});
		await openAndReview();
		await act(async () => current().confirm());
		expect(current().action).toMatchObject({ state: { stage: "done", result: "rejected" } });
		const firstFreshDetailCalls = mocks.queries.get("vaultDetails")?.refetch.mock.calls.length ?? 0;

		act(() => current().retry());
		expect(current().action).toMatchObject({ state: { stage: "review", result: null } });
		expect(current().action?.marker).toBeUndefined();
		expect(current().action?.error).toBeUndefined();
		await act(async () => current().confirm());

		expect(mocks.queries.get("vaultDetails")?.refetch).toHaveBeenCalledTimes(firstFreshDetailCalls + 1);
		expect(mocks.exchangeMutate).toHaveBeenCalledTimes(2);
		expect(firstMarkerEpochs).toHaveLength(2);
		expect(firstMarkerEpochs[1]).not.toBe(firstMarkerEpochs[0]);
		expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it.each([
		{
			field: "identity epoch",
			tamper: (marker: FundsActionReference): FundsActionReference => ({
				...marker,
				identityEpoch: `${marker.identityEpoch}:tampered`,
			}),
		},
		{
			field: "history baseline",
			tamper: (marker: FundsActionReference): FundsActionReference => ({
				...marker,
				historyBaseline: {
					version: 1,
					observedAt: (marker.historyBaseline?.observedAt ?? marker.startedAt) + 1,
					hashes: marker.historyBaseline?.hashes ?? [],
				},
			}),
		},
	])("blocks the SDK mutation when a same-ID marker's $field changes before signing", async ({ tamper }) => {
		mocks.locksRequest.mockImplementationOnce(
			async (_name: string, _options: LockOptions, callback: (lock: object) => unknown) => {
				const acquired = await callback({});
				const marker = getFundsActionMarkers()[0];
				expect(marker).toBeDefined();
				if (marker) expect(persistFundsActionMarker(tamper(marker))).toBe(true);
				return acquired;
			},
		);
		await openAndReview();

		await act(async () => current().confirm());

		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(current().action).toMatchObject({ state: { stage: "done", result: "apiError" } });
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	function refetching(cached: unknown, fresh: { data: unknown; error: unknown }): QueryState {
		return { data: cached, isSuccess: true, refetch: vi.fn().mockResolvedValue(fresh) };
	}

	function setUnifiedSpot(total: string) {
		mocks.queries.set(
			"spotClearinghouseState",
			query({ balances: [{ coin: "USDC", token: 0, total, hold: "0.0", entryNtl: "0.0" }] }),
		);
		mocks.queries.set("userAbstraction", query("unifiedAccount"));
	}

	function vaultErrorText() {
		const error = current().action?.error;
		return error ? describeActionFailure(error, (descriptor) => i18n._(descriptor), getNumberFormatters()) : null;
	}

	it("signs nothing when the balance re-read before signing no longer covers the reviewed deposit", async () => {
		setUnifiedSpot("100");
		mocks.queries.set(
			"spotClearinghouseState",
			refetching(
				{ balances: [{ coin: "USDC", token: 0, total: "100", hold: "0.0", entryNtl: "0.0" }] },
				{ data: { balances: [{ coin: "USDC", token: 0, total: "2", hold: "0.0", entryNtl: "0.0" }] }, error: null },
			),
		);
		act(() => root.render(<Probe />));
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "review", result: null } });
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("signs nothing when a failed re-read still carries the earlier balance or the mode became default", async () => {
		const balance = { balances: [{ coin: "USDC", token: 0, total: "100", hold: "0.0", entryNtl: "0.0" }] };
		setUnifiedSpot("100");
		mocks.queries.set("spotClearinghouseState", refetching(balance, { data: balance, error: new Error("timeout") }));
		act(() => root.render(<Probe />));
		await openAndReview();
		await act(async () => current().confirm());

		expect(vaultErrorText()).not.toBeNull();
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();

		mocks.queries.set("spotClearinghouseState", query(balance));
		mocks.queries.set("userAbstraction", refetching("unifiedAccount", { data: "default", error: null }));
		act(() => root.render(<Probe />));
		await act(async () => current().confirm());

		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("does not offer Max from a balance whose last refresh failed", async () => {
		setUnifiedSpot("100");
		mocks.queries.set("spotClearinghouseState", {
			...query({ balances: [{ coin: "USDC", token: 0, total: "100", hold: "0.0", entryNtl: "0.0" }] }),
			isSuccess: false,
		});
		act(() => root.render(<Probe />));
		await act(async () => current().requestAction("deposit"));
		act(() => current().setAmount("5"));

		expect(current().availableAmount).toBeNull();
		expect(current().maxAmount).toBeNull();
		expect(current().canReview).toBe(false);
	});

	it.each(["disabled", "dexAbstraction"])(
		"deposits from the perp balance in %s mode even when the unused spot re-read fails",
		async (mode) => {
			mocks.queries.set("userAbstraction", query(mode));
			mocks.queries.set(
				"spotClearinghouseState",
				refetching({ balances: [] }, { data: undefined, error: new Error("down") }),
			);
			act(() => root.render(<Probe />));
			await openAndReview();
			await act(async () => current().confirm());

			expect(mocks.exchangeMutate).toHaveBeenCalledWith({ vaultAddress: VAULT, isDeposit: true, usd: 5_000_000 });
		},
	);

	it.each([
		{
			change: "another tab spent the spot balance",
			lockReads: {
				spotClearinghouseState: { balances: [{ coin: "USDC", token: 0, total: "40", hold: "0.0", entryNtl: "0.0" }] },
			},
			error: "The amount exceeds the freshly verified maximum.",
		},
		{
			change: "the account mode left Unified",
			lockReads: { userAbstraction: "default" },
			error: "Fresh Vault balances and limits could not be verified.",
		},
		{
			change: "the Vault stopped taking deposits",
			lockReads: { vaultDetails: { ...RAW_DETAIL, allowDeposits: false } },
			error: "This Vault no longer accepts deposits.",
		},
	])("re-reads the deposit inside the funds lock and signs nothing when $change", async ({ lockReads, error }) => {
		setUnifiedSpot("100");
		act(() => root.render(<Probe />));
		await act(async () => current().requestAction("deposit"));
		act(() => current().setAmount("80"));
		act(() => current().review());
		mocks.lockReads = lockReads;
		await act(async () => current().confirm());

		expect(mocks.exchangeSubmit).toHaveBeenCalledTimes(1);
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
		expect(current().action?.state).toMatchObject({ stage: "done", result: "apiError" });
		expect(vaultErrorText()).toBe(error);
	});

	it.each([
		{
			change: "the withdrawal limit fell below the reviewed amount",
			lockReads: { vaultDetails: { ...RAW_DETAIL, maxWithdrawable: 0.5 } },
			error: "The amount exceeds the freshly verified maximum.",
		},
		{
			change: "a new deposit restarted the lock-up",
			lockReads: {
				userVaultEquities: [{ vaultAddress: VAULT, equity: "10", lockedUntilTimestamp: Date.now() + 86_400_000 }],
			},
			error: "Withdrawal is still locked by the fresh server timestamp.",
		},
	])("re-reads the withdrawal inside the funds lock and signs nothing when $change", async ({ lockReads, error }) => {
		await openAndReview("withdraw");
		mocks.lockReads = lockReads;
		await act(async () => current().confirm());

		expect(mocks.exchangeSubmit).toHaveBeenCalledTimes(1);
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
		expect(vaultErrorText()).toBe(error);
	});

	it("signs the reviewed deposit when the re-read inside the funds lock still covers it", async () => {
		setUnifiedSpot("100");
		act(() => root.render(<Probe />));
		await act(async () => current().requestAction("deposit"));
		act(() => current().setAmount("80"));
		act(() => current().review());
		mocks.lockReads = {
			spotClearinghouseState: { balances: [{ coin: "USDC", token: 0, total: "80", hold: "0.0", entryNtl: "0.0" }] },
		};
		await act(async () => current().confirm());

		expect(mocks.exchangeMutate).toHaveBeenCalledWith({ vaultAddress: VAULT, isDeposit: true, usd: 80_000_000 });
	});

	describe("for an account whose balance lives in spot", () => {
		const PERP_DOWN = new Error("perp state unavailable");
		const DATA_UNVERIFIED = "Fresh Vault balances and limits could not be verified.";

		function spotBalance(total: string) {
			return { balances: [{ coin: "USDC", token: 0, total, hold: "0.0", entryNtl: "0.0" }] };
		}

		function setVaultEquity(before: string, after: string) {
			mocks.queries.set("userVaultEquities", query([{ vaultAddress: VAULT, equity: before, lockedUntilTimestamp: 1 }]));
			mocks.reconciliationData = {
				...mocks.reconciliationData,
				equities: [{ vaultAddress: VAULT, equity: after, lockedUntilTimestamp: 1 }],
			};
		}

		function captureStateBaseline() {
			const baselines: unknown[] = [];
			mocks.exchangeMutate.mockImplementation(async () => {
				baselines.push(getFundsActionMarkers()[0]?.stateBaseline);
				return { status: "ok", response: { type: "default" } };
			});
			return baselines;
		}

		function serveWithdrawalLedger() {
			mocks.history.mockImplementation(async () => {
				const marker = getFundsActionMarkers()[0];
				return marker
					? [
							{
								time: marker.startedAt,
								hash: HASH,
								delta: {
									type: "vaultWithdraw",
									vault: VAULT,
									user: OWNER,
									requestedUsd: marker.displayAmount,
									netWithdrawnUsd: marker.displayAmount,
									commission: "0",
									closingCost: "0",
								},
							},
						]
					: [];
			});
		}

		async function confirmAndSettle() {
			vi.useFakeTimers();
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.runAllTimersAsync();
				await confirmation;
			});
		}

		it.each([
			{ mode: "unifiedAccount", action: "deposit" as const, usd: 5_000_000 },
			{ mode: "portfolioMargin", action: "withdraw" as const, usd: 1_000_000 },
		])("signs a $mode $action when only the unused perp re-read fails", async ({ mode, action, usd }) => {
			setUnifiedSpot("100");
			mocks.queries.set("userAbstraction", query(mode));
			mocks.queries.set(
				"clearinghouseState",
				refetching({ withdrawable: "0.0" }, { data: undefined, error: PERP_DOWN }),
			);
			act(() => root.render(<Probe />));
			await openAndReview(action);
			await act(async () => current().confirm());

			expect(mocks.exchangeMutate).toHaveBeenCalledWith({ vaultAddress: VAULT, isDeposit: action === "deposit", usd });
		});

		it("signs a Unified account's deposit when the perp read inside the funds lock fails", async () => {
			setUnifiedSpot("100");
			act(() => root.render(<Probe />));
			await openAndReview();
			mocks.lockReads = { clearinghouseState: PERP_DOWN };
			await act(async () => current().confirm());

			expect(mocks.exchangeMutate).toHaveBeenCalledWith({ vaultAddress: VAULT, isDeposit: true, usd: 5_000_000 });
		});

		it("still signs nothing for a standard account whose perp balance cannot be re-read", async () => {
			mocks.queries.set(
				"clearinghouseState",
				refetching({ withdrawable: "50" }, { data: { withdrawable: "50" }, error: PERP_DOWN }),
			);
			act(() => root.render(<Probe />));
			await openAndReview();
			await act(async () => current().confirm());

			expect(vaultErrorText()).toBe(DATA_UNVERIFIED);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(getFundsActionMarkers()).toHaveLength(0);

			mocks.queries.set("clearinghouseState", query({ withdrawable: "50" }));
			act(() => root.render(<Probe />));
			mocks.lockReads = { clearinghouseState: PERP_DOWN };
			await act(async () => current().confirm());

			expect(mocks.exchangeSubmit).toHaveBeenCalledTimes(1);
			expect(mocks.exchangeMutate).not.toHaveBeenCalled();
			expect(current().action?.state).toMatchObject({ stage: "done", result: "apiError" });
			expect(vaultErrorText()).toBe(DATA_UNVERIFIED);
			expect(getFundsActionMarkers()).toHaveLength(0);
		});

		it.each(["disabled", "unifiedAccount"])(
			"still signs no %s withdrawal when neither balance it could be checked against can be re-read",
			async (mode) => {
				mocks.queries.set("userAbstraction", query(mode));
				mocks.queries.set(
					"clearinghouseState",
					refetching({ withdrawable: "50" }, { data: { withdrawable: "50" }, error: PERP_DOWN }),
				);
				mocks.queries.set(
					"spotClearinghouseState",
					refetching(spotBalance("100"), { data: spotBalance("100"), error: new Error("spot down") }),
				);
				act(() => root.render(<Probe />));
				await openAndReview("withdraw");
				await act(async () => current().confirm());

				expect(vaultErrorText()).toBe(DATA_UNVERIFIED);
				expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
				expect(getFundsActionMarkers()).toHaveLength(0);
			},
		);

		it.each([
			{ mode: "unifiedAccount", balanceSource: "spot", perp: "0.0", withdrawable: "100" },
			{ mode: "portfolioMargin", balanceSource: "spot", perp: "0.0", withdrawable: "100" },
			{ mode: "disabled", balanceSource: "perp", perp: "50", withdrawable: "50" },
		])(
			"records a $mode deposit's baseline from the $balanceSource balance it draws on",
			async ({ mode, balanceSource, perp, withdrawable }) => {
				setUnifiedSpot("100");
				mocks.queries.set("userAbstraction", query(mode));
				mocks.queries.set("clearinghouseState", query({ withdrawable: perp }));
				const baselines = captureStateBaseline();
				act(() => root.render(<Probe />));
				await openAndReview();
				await act(async () => current().confirm());

				expect(baselines).toEqual([{ kind: "vault", vaultEquity: "10", withdrawable, balanceSource }]);
			},
		);

		it("confirms a Unified deposit from its exact ledger entry and lower spot balance while the Vault equity drifts down", async () => {
			setUnifiedSpot("100");
			mocks.queries.set("clearinghouseState", query({ withdrawable: "0.0" }));
			setVaultEquity("100000", "99997.5");
			mocks.reconciliationData = {
				...mocks.reconciliationData,
				clearinghouse: { withdrawable: "0.0" },
				spotClearinghouse: spotBalance("95"),
				userAbstraction: "unifiedAccount",
			};
			act(() => root.render(<Probe />));
			await openAndReview();
			await confirmAndSettle();

			expect(current().action).toMatchObject({ state: { stage: "done", result: "success" }, receipt: { hash: HASH } });
			expect(getFundsActionMarkers()).toHaveLength(0);
		});

		it("lets only the Vault equity decide when the account left Unified between the baseline and the check", async () => {
			setUnifiedSpot("100");
			mocks.queries.set("clearinghouseState", query({ withdrawable: "50" }));
			setVaultEquity("100000", "99997.5");
			mocks.reconciliationData = {
				...mocks.reconciliationData,
				clearinghouse: { withdrawable: "45" },
				spotClearinghouse: spotBalance("95"),
				userAbstraction: "disabled",
			};
			act(() => root.render(<Probe />));
			await openAndReview();
			await confirmAndSettle();

			expect(current().action).toMatchObject({ state: { stage: "done", result: "unknown" } });
			expect(getFundsActionMarkers()).toHaveLength(1);
			expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
		});

		it.each([
			{
				check: "the account mode and the balance cannot be read",
				userAbstraction: new Error("mode down") as unknown,
				clearinghouse: PERP_DOWN as unknown,
				result: "unknown",
			},
			{
				check: "the account mode cannot be read and the balance fell",
				userAbstraction: new Error("mode down"),
				clearinghouse: { withdrawable: "45" },
				result: "unknown",
			},
			{
				check: "the account mode is read and the balance fell",
				userAbstraction: "disabled",
				clearinghouse: { withdrawable: "45" },
				result: "success",
			},
		])(
			"ends a deposit whose ledger entry matches and whose Vault equity rose by 0.01 as $result when $check",
			async ({ userAbstraction, clearinghouse, result }) => {
				mocks.queries.set("clearinghouseState", query({ withdrawable: "50" }));
				setVaultEquity("100000", "100000.01");
				mocks.reconciliationData = { ...mocks.reconciliationData, clearinghouse, userAbstraction };
				act(() => root.render(<Probe />));
				await openAndReview();
				await confirmAndSettle();

				expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
				expect(mocks.history.mock.calls.length).toBeGreaterThan(1);
				expect(current().action).toMatchObject({ state: { stage: "done", result } });
				expect(getFundsActionMarkers()).toHaveLength(result === "success" ? 0 : 1);
			},
		);

		it("keeps a deposit without a ledger entry pending when the account mode and balance cannot be read and the Vault equity rose", async () => {
			mocks.history.mockReset().mockResolvedValue([]);
			mocks.queries.set("clearinghouseState", query({ withdrawable: "50" }));
			setVaultEquity("100000", "100000.01");
			mocks.reconciliationData = {
				...mocks.reconciliationData,
				clearinghouse: PERP_DOWN,
				userAbstraction: new Error("mode down"),
			};
			act(() => root.render(<Probe />));
			await openAndReview();
			await confirmAndSettle();

			expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ state: { stage: "done", result: "unknown" } });
			expect(getFundsActionMarkers()).toHaveLength(1);
		});

		it.each([
			{ snapshot: "a row that is not an object", balances: [null] as unknown[] },
			{ snapshot: "a row without a coin", balances: [{ total: "100", hold: "0" }] },
		])(
			"keeps a Unified deposit pending when the spot balance read for the check has $snapshot",
			async ({ balances }) => {
				setUnifiedSpot("100");
				mocks.queries.set("clearinghouseState", query({ withdrawable: "0.0" }));
				setVaultEquity("10", "10");
				mocks.reconciliationData = {
					...mocks.reconciliationData,
					spotClearinghouse: { balances },
					userAbstraction: "unifiedAccount",
				};
				act(() => root.render(<Probe />));
				await openAndReview();
				await confirmAndSettle();

				expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
				expect(mocks.history.mock.calls.length).toBeGreaterThan(1);
				expect(current().action).toMatchObject({ state: { stage: "done", result: "unknown" } });
				expect(getFundsActionMarkers()).toHaveLength(1);
			},
		);

		it.each([
			{
				change: "the account mode cannot be re-read",
				setup: () => {
					mocks.queries.set(
						"userAbstraction",
						refetching("unifiedAccount", { data: "unifiedAccount", error: new Error("mode down") }),
					);
				},
			},
			{
				change: "a Unified account's spot balance cannot be re-read",
				setup: () => {
					setUnifiedSpot("100");
					mocks.queries.set(
						"spotClearinghouseState",
						refetching(spotBalance("100"), { data: spotBalance("100"), error: new Error("spot down") }),
					);
				},
			},
		])("withdraws against the perp baseline when $change", async ({ setup }) => {
			setup();
			const baselines = captureStateBaseline();
			serveWithdrawalLedger();
			mocks.reconciliationData = {
				...mocks.reconciliationData,
				equities: [{ vaultAddress: VAULT, equity: "9", lockedUntilTimestamp: 1 }],
				userAbstraction: "unifiedAccount",
			};
			act(() => root.render(<Probe />));
			await openAndReview("withdraw");
			await confirmAndSettle();

			expect(mocks.exchangeMutate).toHaveBeenCalledWith({ vaultAddress: VAULT, isDeposit: false, usd: 1_000_000 });
			expect(baselines).toEqual([{ kind: "vault", vaultEquity: "10", withdrawable: "50", balanceSource: "perp" }]);
			expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
		});

		describe("while a balance read before the signature is slow", () => {
			const DEPOSIT = { vaultAddress: VAULT, isDeposit: true, usd: 5_000_000 };
			const NOT_SENT = "The checks before this request took too long. Nothing was signed or sent. Try again.";

			beforeEach(() => {
				vi.useFakeTimers();
			});

			function readAfter<T>(ms: number, value: T): Promise<T> {
				return new Promise((resolve) => {
					setTimeout(() => resolve(value), ms);
				});
			}

			function slowRefetch(cached: unknown, ms: number, fresh: { data: unknown; error: unknown }): QueryState {
				return { data: cached, isSuccess: true, refetch: vi.fn(() => readAfter(ms, fresh)) };
			}

			function setUnifiedDeposit() {
				setUnifiedSpot("100");
				mocks.queries.set("clearinghouseState", query({ withdrawable: "0.0" }));
			}

			async function confirmFor(ms: number): Promise<{ confirmation: Promise<void> }> {
				let confirmation!: Promise<void>;
				act(() => {
					confirmation = current().confirm();
				});
				await act(async () => {
					await vi.advanceTimersByTimeAsync(ms);
				});
				return { confirmation };
			}

			it("signs a Unified deposit at once while the unused perp re-read is still pending after 16 seconds", async () => {
				setUnifiedDeposit();
				const perp = deferred<{ data: unknown; error: unknown }>();
				mocks.queries.set("clearinghouseState", {
					data: { withdrawable: "0.0" },
					isSuccess: true,
					refetch: vi.fn(() => perp.promise),
				});
				act(() => root.render(<Probe />));
				await openAndReview();
				const { confirmation } = await confirmFor(16_000);

				expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
				expect(mocks.exchangeMutate).toHaveBeenCalledWith(DEPOSIT);

				perp.resolve({ data: undefined, error: PERP_DOWN });
				await act(async () => {
					await vi.runAllTimersAsync();
					await confirmation;
				});
				expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
			});

			it("signs a Unified deposit at once while the unused perp read inside the funds lock is still pending after 16 seconds", async () => {
				setUnifiedDeposit();
				act(() => root.render(<Probe />));
				await openAndReview();
				const perp = deferred<unknown>();
				mocks.lockReads = { clearinghouseState: perp.promise };
				const { confirmation } = await confirmFor(16_000);

				expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
				expect(mocks.exchangeMutate).toHaveBeenCalledWith(DEPOSIT);

				perp.resolve({ withdrawable: "0.0" });
				await act(async () => {
					await vi.runAllTimersAsync();
					await confirmation;
				});
				expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
			});

			it("signs nothing when the spot re-read a Unified deposit draws on returns 16 seconds after Confirm", async () => {
				setUnifiedDeposit();
				mocks.queries.set(
					"spotClearinghouseState",
					slowRefetch(spotBalance("100"), 16_000, { data: spotBalance("100"), error: null }),
				);
				act(() => root.render(<Probe />));
				await openAndReview();
				await (await confirmFor(16_000)).confirmation;

				expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
				expect(mocks.exchangeMutate).not.toHaveBeenCalled();
				expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
				expect(vaultErrorText()).toBe(NOT_SENT);
				expect(getFundsActionMarkers()).toHaveLength(0);
			});

			it("signs nothing when the spot read a Unified deposit draws on inside the funds lock returns after 16 seconds", async () => {
				setUnifiedDeposit();
				act(() => root.render(<Probe />));
				await openAndReview();
				mocks.lockReads = { spotClearinghouseState: readAfter(16_000, spotBalance("100")) };
				await (await confirmFor(16_000)).confirmation;

				expect(mocks.exchangeSubmit).toHaveBeenCalledOnce();
				expect(mocks.exchangeMutate).not.toHaveBeenCalled();
				expect(current().action).toMatchObject({ state: { stage: "done", result: "apiError" } });
				expect(vaultErrorText()).toBe(NOT_SENT);
				expect(getFundsActionMarkers()).toHaveLength(0);
			});

			it("ends a deposit at once when the re-read account mode cannot fund it, without waiting for the perp read", async () => {
				setUnifiedDeposit();
				mocks.queries.set("userAbstraction", refetching("unifiedAccount", { data: "default", error: null }));
				const perp = deferred<{ data: unknown; error: unknown }>();
				mocks.queries.set("clearinghouseState", {
					data: { withdrawable: "50" },
					isSuccess: true,
					refetch: vi.fn(() => perp.promise),
				});
				act(() => root.render(<Probe />));
				await openAndReview();
				const { confirmation } = await confirmFor(1_000);

				expect(vaultErrorText()).toBe(DATA_UNVERIFIED);
				expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
				expect(mocks.exchangeMutate).not.toHaveBeenCalled();
				expect(getFundsActionMarkers()).toHaveLength(0);

				perp.resolve({ data: { withdrawable: "50" }, error: null });
				await act(async () => {
					await vi.runAllTimersAsync();
					await confirmation;
				});
				expect(mocks.exchangeMutate).not.toHaveBeenCalled();
			});

			it("ends a deposit at once when the account mode read inside the funds lock cannot fund it", async () => {
				setUnifiedDeposit();
				act(() => root.render(<Probe />));
				await openAndReview();
				const perp = deferred<unknown>();
				mocks.lockReads = { userAbstraction: "default", clearinghouseState: perp.promise };
				const { confirmation } = await confirmFor(1_000);

				expect(mocks.exchangeSubmit).toHaveBeenCalledOnce();
				expect(mocks.exchangeMutate).not.toHaveBeenCalled();
				expect(current().action).toMatchObject({ state: { stage: "done", result: "apiError" } });
				expect(getFundsActionMarkers()).toHaveLength(0);

				perp.resolve({ withdrawable: "50" });
				await act(async () => {
					await vi.runAllTimersAsync();
					await confirmation;
				});
				expect(mocks.exchangeMutate).not.toHaveBeenCalled();
			});

			it("waits for the perp balance a withdrawal falls back to when its account mode cannot be re-read", async () => {
				setUnifiedSpot("100");
				mocks.queries.set(
					"userAbstraction",
					refetching("unifiedAccount", { data: "unifiedAccount", error: new Error("mode down") }),
				);
				mocks.queries.set(
					"clearinghouseState",
					slowRefetch({ withdrawable: "50" }, 16_000, { data: { withdrawable: "50" }, error: null }),
				);
				act(() => root.render(<Probe />));
				await openAndReview("withdraw");
				await (await confirmFor(16_000)).confirmation;

				expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
				expect(vaultErrorText()).toBe(NOT_SENT);
				expect(getFundsActionMarkers()).toHaveLength(0);
			});
		});
	});

	it.each([
		["9.999999", "10"],
		["0.000001", "0.000002"],
	])("allows the exact withdrawal Max %s and refuses the next micro-USDC", async (maxWithdrawable, aboveMax) => {
		act(() => root.render(<Probe owner={{ ...OWNER_VIEW, maxWithdrawable }} />));
		await act(async () => current().requestAction("withdraw"));
		expect(current().maxAmount).toBe(maxWithdrawable);
		act(() => current().setAmount(aboveMax));
		expect(current().canReview).toBe(false);
		act(() => current().setAmount(maxWithdrawable));
		expect(current().canReview).toBe(true);
		act(() => current().review());
		expect(current().action?.state.stage).toBe("review");
	});

	it("rounds Max down to micro-USDC", async () => {
		mocks.queries.set("clearinghouseState", query({ withdrawable: "12.3456789" }));
		act(() => root.render(<Probe />));
		await act(async () => current().requestAction("deposit"));

		expect(current().maxAmount).toBe("12.345678");
	});

	it("fails a fresh closed-Vault preflight before persisting or calling the SDK", async () => {
		mocks.queries.set("vaultDetails", query({ ...RAW_DETAIL, isClosed: true }));
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "review", result: null } });
		const error = current().action?.error;
		expect(error && describeActionFailure(error, (descriptor) => i18n._(descriptor), getNumberFormatters())).toBe(
			"This Vault no longer accepts deposits.",
		);
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("reports a failed fresh history read as a failed operation instead of a wallet or network change", async () => {
		await openAndReview();
		mocks.history.mockRejectedValueOnce(new Error("Network request failed"));
		await act(async () => current().confirm());

		const error = current().action?.error;
		expect(error && describeActionFailure(error, (descriptor) => i18n._(descriptor), getNumberFormatters())).toBe(
			"Vault operation failed. Verify current balances and history before trying again.",
		);
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("shows an unknown exchange rejection of the Vault transfer exactly as the exchange sent it", async () => {
		const text = "Vault withdrawal limit exceeded: 12.34 USDC";
		mocks.exchangeMutate.mockRejectedValueOnce(new ApiRequestError({ status: "err", response: text }, text));
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "done", result: "apiError" } });
		const error = current().action?.error;
		expect(error && describeActionFailure(error, (descriptor) => i18n._(descriptor), getNumberFormatters())).toBe(text);
	});

	it("keeps an exchange rejection that mentions a user rejection as the exchange's reason", async () => {
		const text = "User rejected the request because the vault is closed";
		mocks.exchangeMutate.mockRejectedValueOnce(new ApiRequestError({ status: "err", response: text }, text));
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "done", result: "apiError" } });
		const error = current().action?.error;
		expect(error && describeActionFailure(error, (descriptor) => i18n._(descriptor), getNumberFormatters())).toBe(text);
	});

	it("hydrates and verifies the exact owner marker read-only in an Agent-only session", async () => {
		act(() => root.unmount());
		controller = null;
		const marker = createPendingVaultMarker();
		expect(persistFundsActionMarker(marker)).toBe(true);
		mocks.sessionMode = "agent-only";
		mocks.clientKey = OWNER;
		mocks.wallet = { hasWalletAccess: false, walletAddress: undefined };
		mocks.activeAgentOwner = { env: "Mainnet", address: OWNER };
		mocks.history.mockResolvedValue([
			{
				time: marker.startedAt,
				hash: HASH,
				delta: { type: "vaultDeposit", vault: VAULT, usdc: marker.displayAmount },
			},
		]);

		root = createI18nRoot(container);
		act(() => root.render(<Probe />));

		expect(current().action).toMatchObject({
			ownerAddress: OWNER,
			state: { stage: "done", result: "unknown" },
			marker,
		});
		await act(async () => current().verifyAgain());

		expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
		expect(mocks.history).toHaveBeenCalledWith(
			{ user: OWNER, startTime: getFundsActionHistoryStartTime(marker.startedAt) },
			expect.any(AbortSignal),
		);
	});

	it("keeps new Vault deposits and withdrawals unavailable for an Agent-only session", async () => {
		act(() => root.unmount());
		controller = null;
		mocks.sessionMode = "agent-only";
		mocks.clientKey = OWNER;
		mocks.wallet = { hasWalletAccess: false, walletAddress: undefined };
		mocks.activeAgentOwner = { env: "Mainnet", address: OWNER };

		root = createI18nRoot(container);
		act(() => root.render(<Probe />));

		expect(current().actionAvailability).toEqual({
			deposit: { available: false, reason: "agent-only-session" },
			withdraw: { available: false, reason: "agent-only-session" },
		});
		await act(async () => current().requestAction("deposit"));
		expect(mocks.reconnectWallet).not.toHaveBeenCalled();
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
	});

	it("fails closed on an unknown jurisdiction before Agent verification", async () => {
		mocks.geoRetry.mockResolvedValueOnce({
			data: { tradeRestricted: false, country: null, proxy: false },
			error: null,
		});
		await act(async () => current().requestAction("deposit"));

		expect(current().action).toBeNull();
		expect(mocks.agentRefetch).not.toHaveBeenCalled();
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
	});

	it("registers only the Agent when one is missing, without a builder-fee path", async () => {
		const agentAddress = "0x4444444444444444444444444444444444444444" as const;
		mocks.agentRefetch
			.mockResolvedValueOnce({ isSignerReady: false, needsAgent: true })
			.mockResolvedValueOnce({ isSignerReady: true, needsAgent: false });
		mocks.agentRegister.mockResolvedValueOnce(agentAddress);
		await act(async () => current().requestAction("deposit"));

		expect(mocks.agentRegister).toHaveBeenCalledOnce();
		expect(mocks.agentRegister).toHaveBeenCalledWith({ persistConnection: true, deadline: expect.any(Object) });
		expect(mocks.agentRefetch).toHaveBeenNthCalledWith(2, agentAddress);
		expect(current().action?.state.stage).toBe("input");
	});

	it("refuses to dispatch when the approved Agent is not freshly verified at confirmation", async () => {
		mocks.agentRefetch
			.mockResolvedValueOnce({ isSignerReady: true, needsAgent: false })
			.mockResolvedValueOnce({ isSignerReady: false, needsAgent: true });
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "review", result: null } });
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("fails closed before SDK dispatch when the cross-tab marker slot cannot be acquired", async () => {
		vi.mocked(navigator.locks.request).mockResolvedValueOnce(false as never);
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "review", result: null } });
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("clears a marker when the local SDK-boundary guard cancels before dispatch", async () => {
		mocks.exchangeMutate.mockImplementation(async (params) => {
			const marker = getFundsActionMarkers()[0];
			expect(marker).toBeDefined();
			if (marker) window.localStorage.removeItem("sairn.funds_action.pending.v1");
			mocks.exchangeGuard?.(params);
		});
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "done", result: "apiError" } });
		expect(mocks.history).toHaveBeenCalledOnce();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("clears the marker when the request stops before the SDK boundary, since nothing was signed", async () => {
		mocks.failBeforeSdkBoundary = new Error("browser lock unavailable");
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "done", result: "apiError" } });
		expect(getFundsActionMarkers()).toHaveLength(0);
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		mocks.failBeforeSdkBoundary = null;
	});

	it("reports a wallet rejection the SDK wrapped as rejected, not as an unknown outcome", async () => {
		const wrapped = new Error("Failed to sign the typed data using the wallet", {
			cause: { code: 4001, message: "User rejected the request" },
		});
		wrapped.name = "AbstractWalletError";
		mocks.exchangeMutate.mockRejectedValue(wrapped);
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({ state: { stage: "done", result: "rejected" } });
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("clears a wrapped owner mismatch without reconciliation and lets the same owner review again", async () => {
		mocks.exchangeMutate.mockImplementationOnce(async () => {
			mocks.history.mockClear();
			mocks.equities.mockClear();
			throw new AbstractWalletError("Failed to sign the typed data using the wallet", {
				cause: new WalletAccountMismatchError(),
			});
		});
		await openAndReview();
		await act(async () => current().confirm());

		expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
		expect(current().action).toMatchObject({
			state: { stage: "done", result: "apiError" },
			error: { code: "wallet-mismatch" },
		});
		expect(vaultErrorText()).toBe(
			"Selected wallet does not match the connected account. Reconnect your wallet and try again.",
		);
		expect(getFundsActionMarkers()).toHaveLength(0);
		expect(mocks.history).not.toHaveBeenCalled();
		expect(mocks.equities).not.toHaveBeenCalled();

		act(() => current().retry());
		expect(current().action?.state.stage).toBe("review");
		expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
	});

	it.each([
		["a signing timeout", new Error("Embedded wallet iframe timed out")],
		[
			"a wallet RPC failure named like a transport error",
			Object.assign(new Error("HTTP request failed."), { name: "HttpRequestError" }),
		],
	])("releases the marker without reconciling when the SDK reports %s from the wallet", async (_label, cause) => {
		mocks.exchangeMutate.mockImplementationOnce(async () => {
			mocks.history.mockClear();
			mocks.equities.mockClear();
			throw new AbstractWalletError("Failed to sign the typed data using the wallet", { cause });
		});
		await openAndReview();
		await act(async () => current().confirm());

		expect(current().action).toMatchObject({
			state: { stage: "done", result: "apiError" },
			error: { code: "signing-failed" },
		});
		expect(vaultErrorText()).toBe("The wallet could not sign the request. Try again.");
		expect(getFundsActionMarkers()).toHaveLength(0);
		expect(mocks.history).not.toHaveBeenCalled();
		expect(mocks.equities).not.toHaveBeenCalled();

		act(() => current().retry());
		expect(current().action?.state.stage).toBe("review");
	});

	it.each(["unknown", "success"] as const)(
		"reconciles a 502 mentioning wallet rejection and ends %s based on the ledger",
		async (result) => {
			vi.useFakeTimers();
			const body = "User rejected the request";
			mocks.exchangeMutate.mockRejectedValue(
				new HttpRequestError({ response: new Response(body, { status: 502 }), detail: body }),
			);
			const ledger = deferred<LedgerEntry[]>();
			mocks.history.mockResolvedValueOnce([]).mockReturnValueOnce(ledger.promise).mockResolvedValue([]);
			await openAndReview();
			let confirmation!: Promise<void>;
			await act(async () => {
				confirmation = current().confirm();
				await vi.advanceTimersByTimeAsync(0);
			});
			expect(current().action?.state.stage).toBe("reconciling");
			expect(getFundsActionMarkers()).toHaveLength(1);

			await act(async () => {
				ledger.resolve(result === "success" ? ledgerWithSubmittedDeposit() : []);
				await vi.runAllTimersAsync();
				await confirmation;
			});
			expect(current().action?.state).toMatchObject({ stage: "done", result });
			expect(getFundsActionMarkers()).toHaveLength(result === "success" ? 0 : 1);
			expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
		},
	);

	it("retains an ambiguous marker and ends unknown without re-signing", async () => {
		vi.useFakeTimers();
		mocks.exchangeMutate.mockRejectedValue(new Error("transport disconnected after dispatch"));
		mocks.history.mockResolvedValue([]);
		await openAndReview();

		let confirmation!: Promise<void>;
		act(() => {
			confirmation = current().confirm();
		});
		await act(async () => {
			await vi.runAllTimersAsync();
			await confirmation;
		});

		expect(current().action).toMatchObject({ state: { stage: "done", result: "unknown" } });
		expect(getFundsActionMarkers()).toHaveLength(1);
		expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
		expect(mocks.history).toHaveBeenCalledTimes(7);
	});

	it("treats a successful default response with no exact ledger event as unknown, then verifies read-only", async () => {
		vi.useFakeTimers();
		mocks.history.mockResolvedValue([]);
		await openAndReview();

		let confirmation!: Promise<void>;
		act(() => {
			confirmation = current().confirm();
		});
		await act(async () => {
			await vi.runAllTimersAsync();
			await confirmation;
		});
		expect(current().action).toMatchObject({ state: { stage: "done", result: "unknown" } });
		expect(getFundsActionMarkers()).toHaveLength(1);
		expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
		const persistedMarker = getFundsActionMarkers()[0];
		expect(persistedMarker?.historyBaseline?.observedAt).toBeGreaterThanOrEqual(persistedMarker?.startedAt ?? 0);

		act(() => root.unmount());
		controller = null;
		root = createI18nRoot(container);
		act(() => root.render(<Probe />));
		expect(current().action).toMatchObject({
			state: { stage: "done", result: "unknown" },
			marker: persistedMarker,
		});
		expect(mocks.exchangeMutate).toHaveBeenCalledOnce();

		mocks.history.mockImplementation(async () => {
			const marker = getFundsActionMarkers()[0];
			return marker
				? [
						{
							time: marker.startedAt,
							hash: HASH,
							delta: { type: "vaultDeposit", vault: VAULT, usdc: marker.displayAmount },
						},
					]
				: [];
		});
		let verification!: Promise<void>;
		act(() => {
			verification = current().verifyAgain();
		});
		await act(async () => {
			await vi.runAllTimersAsync();
			await verification;
		});

		expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
		expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("hydrates an exact persisted Vault marker after refresh and verifies it without signing again", async () => {
		act(() => root.unmount());
		controller = null;
		const marker = createPendingVaultMarker();
		expect(persistFundsActionMarker(marker)).toBe(true);
		mocks.history.mockResolvedValue([
			{
				time: marker.startedAt,
				hash: HASH,
				delta: { type: "vaultDeposit", vault: VAULT, usdc: marker.displayAmount },
			},
		]);

		root = createI18nRoot(container);
		act(() => root.render(<Probe />));

		expect(current().action).toMatchObject({
			id: marker.identityEpoch,
			action: "deposit",
			amount: "1",
			state: { stage: "done", result: "unknown" },
			marker,
		});
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();

		await act(async () => current().verifyAgain());

		expect(current().action).toMatchObject({
			state: { stage: "done", result: "success" },
			receipt: { hash: HASH, finalAmount: "1" },
		});
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("hydrates a pending marker only after routing to its exact Vault", () => {
		const otherVault = "0x4444444444444444444444444444444444444444" as const;
		act(() => root.render(<Probe vaultAddress={otherVault} detail={{ ...DETAIL, vaultAddress: otherVault }} />));
		const marker = createPendingVaultMarker();
		act(() => {
			expect(persistFundsActionMarker(marker), JSON.stringify(marker)).toBe(true);
		});
		expect(current().action).toBeNull();

		act(() => root.render(<Probe />));

		expect(current().action).toMatchObject({
			state: { stage: "done", result: "unknown" },
			marker,
		});
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
	});

	it("stops rendering and signing an active action after routing to a different Vault", async () => {
		const otherVault = "0x4444444444444444444444444444444444444444" as const;
		await openAndReview();
		expect(current().action).toMatchObject({ state: { stage: "review", result: null } });

		act(() => root.render(<Probe vaultAddress={otherVault} detail={{ ...DETAIL, vaultAddress: otherVault }} />));

		expect(current().action).toBeNull();
		await act(async () => current().confirm());
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("discards a late requestAction result when the route changes during eligibility checks", async () => {
		const legal = deferred<{
			data: { acceptedTerms: boolean; userAllowed: boolean; canPerformActions: boolean };
			error: null;
		}>();
		mocks.legalRefetch.mockReturnValueOnce(legal.promise);
		let request!: Promise<void>;
		act(() => {
			request = current().requestAction("deposit");
		});
		expect(mocks.legalRefetch).toHaveBeenCalledOnce();

		const otherVault = "0x4444444444444444444444444444444444444444" as const;
		act(() => root.render(<Probe vaultAddress={otherVault} detail={{ ...DETAIL, vaultAddress: otherVault }} />));
		await act(async () => {
			legal.resolve({
				data: { acceptedTerms: true, userAllowed: true, canPerformActions: true },
				error: null,
			});
			await request;
		});

		expect(current().action).toBeNull();
		expect(mocks.agentRefetch).not.toHaveBeenCalled();
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	it("cancels confirmation without a marker or SDK call when routing changes during fresh preflight", async () => {
		const freshDetail = deferred<{ data: unknown; error: null }>();
		mocks.queries.set("vaultDetails", {
			data: RAW_DETAIL,
			isSuccess: true,
			refetch: vi.fn().mockReturnValue(freshDetail.promise),
		});
		await openAndReview();
		let confirmation!: Promise<void>;
		act(() => {
			confirmation = current().confirm();
		});
		expect(mocks.queries.get("vaultDetails")?.refetch).toHaveBeenCalledOnce();

		const otherVault = "0x4444444444444444444444444444444444444444" as const;
		act(() => root.render(<Probe vaultAddress={otherVault} detail={{ ...DETAIL, vaultAddress: otherVault }} />));
		await act(async () => {
			freshDetail.resolve({ data: RAW_DETAIL, error: null });
			await confirmation;
		});

		expect(current().action).toBeNull();
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("removes a just-acquired marker when routing changes before the SDK boundary", async () => {
		const markerStored = deferred<void>();
		const releaseLock = deferred<void>();
		mocks.locksRequest.mockImplementationOnce(
			async (_name: string, _options: LockOptions, callback: (lock: object) => unknown) => {
				const acquired = await callback({});
				markerStored.resolve();
				await releaseLock.promise;
				return acquired;
			},
		);
		await openAndReview();
		let confirmation!: Promise<void>;
		act(() => {
			confirmation = current().confirm();
		});
		await act(async () => markerStored.promise);
		expect(getFundsActionMarkers()).toHaveLength(1);

		const otherVault = "0x4444444444444444444444444444444444444444" as const;
		act(() => root.render(<Probe vaultAddress={otherVault} detail={{ ...DETAIL, vaultAddress: otherVault }} />));
		await act(async () => {
			releaseLock.resolve();
			await confirmation;
		});

		expect(current().action).toBeNull();
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);
	});

	it("cancels confirmation on unmount without signing or reinstalling stale action state", async () => {
		const freshDetail = deferred<{ data: unknown; error: null }>();
		mocks.queries.set("vaultDetails", {
			data: RAW_DETAIL,
			isSuccess: true,
			refetch: vi.fn().mockReturnValue(freshDetail.promise),
		});
		await openAndReview();
		let confirmation!: Promise<void>;
		act(() => {
			confirmation = current().confirm();
		});
		expect(mocks.queries.get("vaultDetails")?.refetch).toHaveBeenCalledOnce();

		act(() => root.unmount());
		controller = null;
		await act(async () => {
			freshDetail.resolve({ data: RAW_DETAIL, error: null });
			await confirmation;
		});
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
		expect(getFundsActionMarkers()).toHaveLength(0);

		root = createI18nRoot(container);
		act(() => root.render(<Probe />));
		expect(current().action).toBeNull();
	});

	it("keeps an unknown-result dialog closed after one dismissal while its marker persists", async () => {
		vi.useFakeTimers();
		mocks.history.mockResolvedValue([]);
		await openAndReview();

		let confirmation!: Promise<void>;
		act(() => {
			confirmation = current().confirm();
		});
		await act(async () => {
			await vi.runAllTimersAsync();
			await confirmation;
		});
		expect(current().action).toMatchObject({ state: { stage: "done", result: "unknown" } });
		expect(getFundsActionMarkers()).toHaveLength(1);

		act(() => current().close());
		expect(current().action).toBeNull();
		await act(async () => {});
		expect(current().action).toBeNull();
		expect(getFundsActionMarkers()).toHaveLength(1);

		act(() => root.unmount());
		controller = null;
		root = createI18nRoot(container);
		act(() => root.render(<Probe />));
		expect(current().action).toMatchObject({
			state: { stage: "done", result: "unknown" },
			recoveredFromMarker: true,
		});
		expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
	});

	it("rehydrates a never-dismissed unknown dialog after an in-place same-owner session-mode change", async () => {
		vi.useFakeTimers();
		mocks.history.mockResolvedValue([]);
		await openAndReview();

		let confirmation!: Promise<void>;
		act(() => {
			confirmation = current().confirm();
		});
		await act(async () => {
			await vi.runAllTimersAsync();
			await confirmation;
		});
		expect(current().action).toMatchObject({ state: { stage: "done", result: "unknown" } });

		mocks.sessionMode = "agent-only";
		mocks.wallet = { hasWalletAccess: false, walletAddress: undefined };
		mocks.activeAgentOwner = { env: "Mainnet", address: OWNER };
		act(() => root.render(<Probe />));
		await act(async () => {});

		expect(current().action).toMatchObject({
			state: { stage: "done", result: "unknown" },
			recoveredFromMarker: true,
		});
		expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
	});

	it("clears stale recovered UI when another tab removes its marker", () => {
		const marker = createPendingVaultMarker();
		act(() => {
			expect(persistFundsActionMarker(marker)).toBe(true);
		});
		expect(current().action).toMatchObject({ marker, recoveredFromMarker: true });

		window.localStorage.removeItem(FUNDS_ACTION_MARKER_STORAGE_KEY);
		act(() => {
			window.dispatchEvent(
				new StorageEvent("storage", {
					key: FUNDS_ACTION_MARKER_STORAGE_KEY,
					newValue: null,
					storageArea: window.localStorage,
				}),
			);
		});

		expect(current().action).toBeNull();
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
	});

	it("replaces stale recovered UI when another tab replaces its exact marker", () => {
		const marker = createPendingVaultMarker();
		act(() => {
			expect(persistFundsActionMarker(marker)).toBe(true);
		});
		const replacement = createPendingVaultMarker({
			atomicAmount: "2000000",
			displayAmount: "2",
			sequence: 2,
			startedAt: marker.startedAt + 10,
		});
		window.localStorage.setItem(FUNDS_ACTION_MARKER_STORAGE_KEY, JSON.stringify([replacement]));
		act(() => {
			window.dispatchEvent(
				new StorageEvent("storage", {
					key: FUNDS_ACTION_MARKER_STORAGE_KEY,
					newValue: JSON.stringify([replacement]),
					storageArea: window.localStorage,
				}),
			);
		});

		expect(current().action).toMatchObject({
			amount: "2",
			marker: replacement,
			recoveredFromMarker: true,
			state: { stage: "done", result: "unknown" },
		});
		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
	});

	it("refuses recovery markers with mismatched Vault action semantics, amount, or identity", () => {
		const base = createPendingVaultMarker();
		const storageRejectedMarkers: readonly FundsActionReference[] = [
			{ ...base, method: "cDeposit" },
			{ ...base, direction: "delegate" },
			{ ...base, asset: "HYPE" },
			{ ...base, atomicDecimals: 8 },
			{
				...base,
				stateBaseline: {
					kind: "staking",
					spotAvailable: "1",
					delegated: "0",
					undelegated: "0",
					totalPendingWithdrawal: "0",
					nPendingWithdrawals: 0,
					targetDelegation: "0",
				},
			},
		];
		for (const marker of storageRejectedMarkers) {
			expect(persistFundsActionMarker(marker), JSON.stringify(marker)).toBe(false);
		}

		const hydrationRejectedMarkers: readonly FundsActionReference[] = [
			{ ...base, atomicAmount: "1000001" },
			{ ...base, displayAmount: "9007199254.740992", atomicAmount: "9007199254740992" },
			{ ...base, identityEpoch: "Mainnet:another-owner:wallet:no-wallet:1:1" },
			{ ...base, id: base.id.replace("Mainnet:", "Testnet:") },
		];

		for (const marker of hydrationRejectedMarkers) {
			act(() => root.unmount());
			controller = null;
			clearFundsActionMarkersForTests();
			expect(persistFundsActionMarker(marker), JSON.stringify(marker)).toBe(true);
			root = createI18nRoot(container);
			act(() => root.render(<Probe />));
			expect(current().action).toBeNull();
		}

		expect(mocks.exchangeMutate).not.toHaveBeenCalled();
	});

	it("does not let an old unknown dialog reconcile or clear a replacement marker", async () => {
		vi.useFakeTimers();
		mocks.history.mockResolvedValue([]);
		await openAndReview();
		let confirmation!: Promise<void>;
		act(() => {
			confirmation = current().confirm();
		});
		await act(async () => {
			await vi.runAllTimersAsync();
			await confirmation;
		});
		const staleReference = current().action?.marker;
		expect(staleReference).toBeDefined();
		if (!staleReference) return;
		const replacement = { ...staleReference, id: `${staleReference.id}:replacement`, identityEpoch: "replacement" };
		act(() => {
			window.localStorage.removeItem("sairn.funds_action.pending.v1");
			clearFundsActionMarkersForTests();
			expect(persistFundsActionMarker(replacement)).toBe(true);
		});
		mocks.history.mockResolvedValue([
			{ time: 1, hash: HASH, delta: { type: "vaultDeposit", vault: VAULT, usdc: "1" } },
		]);

		await act(async () => current().verifyAgain());

		expect(current().action).toMatchObject({ state: { stage: "done", result: "unknown" } });
		expect(getFundsActionMarkers()).toEqual([replacement]);
	});

	it("does not commit a late matching ledger result after the network identity changes", async () => {
		const ledger = deferred<unknown>();
		const historyStarted = deferred<void>();
		let historyReads = 0;
		mocks.history.mockImplementation(() => {
			historyReads += 1;
			if (historyReads === 1) return Promise.resolve([]);
			historyStarted.resolve();
			return ledger.promise;
		});
		await openAndReview();

		let confirmation!: Promise<void>;
		act(() => {
			confirmation = current().confirm();
		});
		await act(async () => historyStarted.promise);
		const marker = getFundsActionMarkers()[0];
		expect(marker).toBeDefined();
		mocks.env = "Testnet";
		act(() => root.render(<Probe />));
		await act(async () => {
			ledger.resolve([
				{
					time: marker?.startedAt,
					hash: HASH,
					delta: { type: "vaultDeposit", vault: VAULT, usdc: "1" },
				},
			]);
			await confirmation;
		});

		expect(current().action).toBeNull();
		expect(getFundsActionMarkers()).toHaveLength(1);
	});

	describe("when the checks before a signature finish long after the click", () => {
		const NOT_SENT = "The checks before this request took too long. Nothing was signed or sent. Try again.";
		const AGENT = "0x4444444444444444444444444444444444444444" as const;

		beforeEach(() => {
			vi.useFakeTimers();
		});

		const LEGAL_ALLOWED = {
			data: { acceptedTerms: true, userAllowed: true, canPerformActions: true },
			error: null,
		};
		const LOCATION_ALLOWED = { data: { tradeRestricted: false, country: "SG", proxy: false }, error: null };
		const AGENT_MISSING = { isSignerReady: false, needsAgent: true };

		function resolveAfter<T>(ms: number, value: T) {
			return () =>
				new Promise<T>((resolve) => {
					setTimeout(() => resolve(value), ms);
				});
		}

		function delayLegalCheck(ms: number) {
			mocks.legalRefetch.mockImplementationOnce(resolveAfter(ms, LEGAL_ALLOWED));
		}

		const SLOW_CHECKS_BEFORE_AGENT_APPROVAL = [
			{
				check: "legal",
				delay: (ms: number) => {
					delayLegalCheck(ms);
					mocks.agentRefetch.mockResolvedValueOnce(AGENT_MISSING);
				},
			},
			{
				check: "location",
				delay: (ms: number) => {
					mocks.geoRetry.mockImplementationOnce(resolveAfter(ms, LOCATION_ALLOWED));
					mocks.agentRefetch.mockResolvedValueOnce(AGENT_MISSING);
				},
			},
			{
				check: "signer",
				delay: (ms: number) => {
					mocks.agentRefetch.mockImplementationOnce(resolveAfter(ms, AGENT_MISSING));
				},
			},
		];

		async function runFor(ms: number, start: () => Promise<void>) {
			const wallClock = Date.now();
			const monotonicClock = performance.now();
			let pending!: Promise<void>;
			act(() => {
				pending = start();
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(ms);
				await pending;
			});
			expect(Date.now() - wallClock).toBeGreaterThanOrEqual(ms);
			expect(performance.now() - monotonicClock).toBeGreaterThanOrEqual(ms);
		}

		it("stops the fresh checks at the deadline and signs nothing when they would return 16 seconds after Confirm", async () => {
			await openAndReview();
			delayLegalCheck(16_000);
			await runFor(16_000, () => current().confirm());

			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(mocks.exchangeMutate).not.toHaveBeenCalled();
			expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
			expect(vaultErrorText()).toBe(NOT_SENT);
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.history).toHaveBeenCalledOnce();

			await runFor(0, () => current().confirm());

			expect(mocks.exchangeSubmit).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
			expect(getFundsActionMarkers()).toHaveLength(0);
		});

		it.each([
			{ retryAfter: "6", requests: 3 },
			{ retryAfter: null, requests: 1 },
		])(
			"stops a ledger read answered with 429 (Retry-After $retryAfter) at the deadline after $requests request(s)",
			async ({ retryAfter, requests }) => {
				mocks.history.mockImplementation(async () => {
					throw new HttpRequestError({
						response: new Response("slow down", {
							status: 429,
							headers: retryAfter ? { "Retry-After": retryAfter } : {},
						}),
					});
				});
				await openAndReview();
				let confirmation!: Promise<void>;
				act(() => {
					confirmation = current().confirm();
				});
				await act(async () => {
					await vi.advanceTimersByTimeAsync(14_999);
				});

				expect(mocks.history).toHaveBeenCalledTimes(requests);
				expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });

				await act(async () => {
					await vi.advanceTimersByTimeAsync(1_001);
				});

				expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
				expect(vaultErrorText()).toBe(NOT_SENT);
				expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
				expect(mocks.exchangeMutate).not.toHaveBeenCalled();
				expect(getFundsActionMarkers()).toHaveLength(0);
				for (const [, signal] of mocks.history.mock.calls) expect((signal as AbortSignal).aborted).toBe(true);

				await act(async () => {
					await vi.advanceTimersByTimeAsync(180_000);
					await confirmation;
				});

				expect(mocks.history).toHaveBeenCalledTimes(requests);
				expect(vaultErrorText()).toBe(NOT_SENT);
				expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			},
		);

		it.each([
			{
				check: "legal status",
				hold: () => {
					mocks.legalRefetch.mockImplementationOnce(() => new Promise(() => {}));
				},
			},
			{
				check: "balance",
				hold: () => {
					mocks.queries.set("clearinghouseState", {
						...query({ withdrawable: "50" }),
						refetch: vi.fn(() => new Promise(() => {})),
					});
					act(() => root.render(<Probe />));
				},
			},
		])(
			"stops at the deadline when the $check re-read never returns, as a refetch paused offline does",
			async ({ hold }) => {
				await openAndReview();
				hold();
				let confirmation!: Promise<void>;
				act(() => {
					confirmation = current().confirm();
				});
				await act(async () => {
					await vi.advanceTimersByTimeAsync(14_999);
				});
				expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });

				await act(async () => {
					await vi.advanceTimersByTimeAsync(1);
				});

				expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
				expect(vaultErrorText()).toBe(NOT_SENT);
				expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
				expect(getFundsActionMarkers()).toHaveLength(0);
				await act(async () => {
					await confirmation;
				});
			},
		);

		it("stops waiting for the marker lock at the deadline, stores nothing and leaves Back working", async () => {
			await openAndReview();
			const locks = holdMarkerLock();
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(14_999);
			});

			expect(locks).toHaveLength(1);
			expect(locks[0].signal?.aborted).toBe(false);
			expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });

			await act(async () => {
				await vi.advanceTimersByTimeAsync(1);
			});

			expect(locks[0].signal?.aborted).toBe(true);
			expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
			expect(vaultErrorText()).toBe(NOT_SENT);
			await act(async () => {
				await confirmation;
			});
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();

			act(() => current().back());

			expect(current().action).toMatchObject({ amount: "5", state: { stage: "input" } });
		});

		it("removes a stored marker and reports that nothing was sent when the deadline passes before the checks go on", async () => {
			await openAndReview();
			mocks.locksRequest.mockImplementationOnce(
				async (_name: string, _options: LockOptions, callback: (lock: object) => unknown) => {
					const result = await callback({});
					await new Promise((resolve) => setTimeout(resolve, 16_000));
					return result;
				},
			);
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(14_999);
			});

			expect(getFundsActionMarkers()).toHaveLength(1);
			expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });

			await act(async () => {
				await vi.advanceTimersByTimeAsync(1_001);
				await confirmation;
			});

			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
			expect(vaultErrorText()).toBe(NOT_SENT);
		});

		it("stores no marker when its lock is granted just as the deadline passes", async () => {
			await openAndReview();
			const markerWrites = watchMarkerWrites();
			grantMarkerLockAtAbort();
			await runFor(15_000, () => current().confirm());

			expect(mocks.locksRequest).toHaveBeenCalledOnce();
			expect(markerWrites()).toEqual([]);
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
			expect(vaultErrorText()).toBe(NOT_SENT);
		});

		it("stores no marker when its lock is granted after the deadline has passed but before its timer has run", async () => {
			await openAndReview();
			const markerWrites = watchMarkerWrites();
			const locks = holdMarkerLock();
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(1_000);
			});
			expect(locks).toHaveLength(1);
			expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });

			vi.setSystemTime(Date.now() + 14_000);
			await act(async () => {
				locks[0].grant();
				await confirmation;
			});

			expect(locks[0].signal?.aborted).toBe(true);
			expect(markerWrites()).toEqual([]);
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
			expect(vaultErrorText()).toBe(NOT_SENT);
		});

		it("stores no marker when the deadline passes while its lock callback reads the stored markers", async () => {
			await openAndReview();
			const markerWrites = watchMarkerWrites();
			const locks = holdMarkerLock();
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.advanceTimersByTimeAsync(14_999);
			});
			expect(locks).toHaveLength(1);
			expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });

			const readStorage = Storage.prototype.getItem;
			let clockMovedDuringRead = false;
			const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
				if (key === FUNDS_ACTION_MARKER_STORAGE_KEY && !clockMovedDuringRead) {
					clockMovedDuringRead = true;
					vi.setSystemTime(Date.now() + 1);
				}
				return readStorage.call(this, key);
			});
			onTestFinished(() => getItem.mockRestore());
			await act(async () => {
				locks[0].grant();
				await confirmation;
			});

			expect(clockMovedDuringRead).toBe(true);
			expect(markerWrites()).toEqual([]);
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
			expect(vaultErrorText()).toBe(NOT_SENT);
		});

		it("removes a stored marker and reports that nothing was sent when the deadline passes before its timer runs and before the checks go on", async () => {
			await openAndReview();
			const markerWrites = watchMarkerWrites();
			mocks.locksRequest.mockImplementationOnce(
				async (_name: string, _options: LockOptions, callback: (lock: object) => unknown) => {
					const result = await callback({});
					vi.setSystemTime(Date.now() + 15_000);
					return result;
				},
			);
			await runFor(0, () => current().confirm());

			expect(markerWrites()).toHaveLength(1);
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review", result: null } });
			expect(vaultErrorText()).toBe(NOT_SENT);
		});

		it("signs the transfer once when the fresh checks return 14 seconds after Confirm", async () => {
			await openAndReview();
			delayLegalCheck(14_000);
			await runFor(14_000, () => current().confirm());

			expect(mocks.exchangeSubmit).toHaveBeenCalledOnce();
			expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
			expect(mocks.exchangeMutate).toHaveBeenCalledWith({ vaultAddress: VAULT, isDeposit: true, usd: 5_000_000 });
			expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
			expect(getFundsActionMarkers()).toHaveLength(0);
		});

		it.each(SLOW_CHECKS_BEFORE_AGENT_APPROVAL)(
			"starts no Agent approval and reports nothing was sent when the $check check returns 16 seconds after the click",
			async ({ delay }) => {
				delay(16_000);
				await runFor(16_000, () => current().requestAction("deposit"));

				expect(mocks.agentRegister).not.toHaveBeenCalled();
				expect(mocks.legalRefetch).toHaveBeenCalledOnce();
				expect(mocks.geoRetry).toHaveBeenCalledOnce();
				expect(mocks.agentRefetch).toHaveBeenCalledOnce();
				expect(mocks.toastError).toHaveBeenCalledOnce();
				expect(mocks.toastError).toHaveBeenCalledWith(NOT_SENT);
				expect(current().action).toBeNull();

				mocks.agentRefetch.mockResolvedValueOnce(AGENT_MISSING);
				mocks.agentRegister.mockResolvedValueOnce(AGENT);
				await runFor(0, () => current().requestAction("deposit"));

				expect(mocks.agentRegister).toHaveBeenCalledOnce();
				expect(mocks.toastError).toHaveBeenCalledOnce();
				expect(current().action?.state.stage).toBe("input");
			},
		);

		it.each(SLOW_CHECKS_BEFORE_AGENT_APPROVAL)(
			"hands the click's own deadline to the Agent approval when the $check check returns 14 seconds after the click",
			async ({ delay }) => {
				let expiredWhenRegistered: boolean | null = null;
				mocks.agentRegister.mockImplementationOnce(async (options: { deadline?: ExchangeSigningDeadlineSlot }) => {
					if (options.deadline) expiredWhenRegistered = hasExchangeActionDeadlinePassed(options.deadline);
					return AGENT;
				});
				delay(14_000);
				await runFor(14_000, () => current().requestAction("deposit"));

				expect(mocks.agentRegister).toHaveBeenCalledOnce();
				expect(mocks.agentRegister).toHaveBeenCalledWith({ persistConnection: true, deadline: expect.any(Object) });
				expect(expiredWhenRegistered).toBe(false);
				expect(mocks.agentRefetch).toHaveBeenNthCalledWith(2, AGENT);
				expect(mocks.toastError).not.toHaveBeenCalled();
				expect(current().action?.state.stage).toBe("input");

				const { deadline } = mocks.agentRegister.mock.calls[0][0] as { deadline: ExchangeSigningDeadlineSlot };
				act(() => {
					vi.advanceTimersByTime(999);
				});
				expect(hasExchangeActionDeadlinePassed(deadline)).toBe(false);
				act(() => {
					vi.advanceTimersByTime(1);
				});
				expect(hasExchangeActionDeadlinePassed(deadline)).toBe(true);
			},
		);

		it("still opens the amount step after slow eligibility checks when no approval has to be signed", async () => {
			delayLegalCheck(16_000);
			await runFor(16_000, () => current().requestAction("deposit"));

			expect(mocks.agentRegister).not.toHaveBeenCalled();
			expect(mocks.toastError).not.toHaveBeenCalled();
			expect(current().action?.state.stage).toBe("input");
		});
	});

	describe("while the checks before a signature are still running", () => {
		function holdLedger(): AbortSignal[] {
			const requests: AbortSignal[] = [];
			mocks.history.mockImplementation(
				(_params: unknown, signal: AbortSignal) =>
					new Promise((_resolve, reject) => {
						requests.push(signal);
						signal.addEventListener("abort", () => reject(signal.reason), { once: true });
					}),
			);
			return requests;
		}

		async function confirmWhileLedgerIsPending() {
			const requests = holdLedger();
			await openAndReview();
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.waitFor(() => expect(requests).toHaveLength(1));
			});
			expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });
			return { confirmation, requests };
		}

		it("closes at once and stops the ledger read when the dialog is closed", async () => {
			const { confirmation, requests } = await confirmWhileLedgerIsPending();

			act(() => current().close());

			expect(current().action).toBeNull();
			expect(requests[0].aborted).toBe(true);
			await act(async () => {
				await confirmation;
			});
			expect(current().action).toBeNull();
			expect(mocks.history).toHaveBeenCalledOnce();
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(mocks.toastError).not.toHaveBeenCalled();
			expect(getFundsActionMarkers()).toHaveLength(0);
		});

		it("goes back to the amount at once, keeps it, and confirms the next review normally", async () => {
			const { confirmation, requests } = await confirmWhileLedgerIsPending();

			act(() => current().back());

			expect(current().action).toMatchObject({ isPreflighting: false, amount: "5", state: { stage: "input" } });
			expect(current().action?.error).toBeUndefined();
			expect(requests[0].aborted).toBe(true);
			await act(async () => {
				await confirmation;
			});
			expect(current().action).toMatchObject({ isPreflighting: false, amount: "5", state: { stage: "input" } });
			expect(current().action?.error).toBeUndefined();
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();

			mocks.history.mockImplementation(async () => ledgerWithSubmittedDeposit());
			act(() => current().review());
			await act(async () => current().confirm());

			expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
			expect(getFundsActionMarkers()).toHaveLength(0);
		});

		async function confirmWhileMarkerLockIsHeld() {
			await openAndReview();
			const locks = holdMarkerLock();
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.waitFor(() => expect(locks).toHaveLength(1));
			});
			expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });
			return { confirmation, locks };
		}

		it("closes at once while the marker waits for its lock, and stores nothing", async () => {
			const { confirmation, locks } = await confirmWhileMarkerLockIsHeld();

			act(() => current().close());

			expect(current().action).toBeNull();
			expect(locks[0].signal?.aborted).toBe(true);
			await act(async () => {
				await confirmation;
			});
			expect(current().action).toBeNull();
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(mocks.toastError).not.toHaveBeenCalled();
		});

		it("goes back to the amount at once while the marker waits for its lock, and confirms the next review normally", async () => {
			const { confirmation, locks } = await confirmWhileMarkerLockIsHeld();

			act(() => current().back());

			expect(current().action).toMatchObject({ isPreflighting: false, amount: "5", state: { stage: "input" } });
			expect(locks[0].signal?.aborted).toBe(true);
			await act(async () => {
				await confirmation;
			});
			expect(current().action).toMatchObject({ isPreflighting: false, amount: "5", state: { stage: "input" } });
			expect(current().action?.error).toBeUndefined();
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();

			mocks.history.mockImplementation(async () => ledgerWithSubmittedDeposit());
			act(() => current().review());
			await act(async () => current().confirm());

			expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
			expect(getFundsActionMarkers()).toHaveLength(0);
		});

		it("stores no marker when its lock is granted just as the dialog closes", async () => {
			await openAndReview();
			const markerWrites = watchMarkerWrites();
			grantMarkerLockAtAbort();
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.waitFor(() => expect(mocks.locksRequest).toHaveBeenCalledOnce());
			});

			act(() => current().close());

			expect(current().action).toBeNull();
			await act(async () => {
				await confirmation;
			});
			expect(mocks.locksRequest).toHaveBeenCalledOnce();
			expect(markerWrites()).toEqual([]);
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(mocks.toastError).not.toHaveBeenCalled();
		});

		it("ignores Close and Back from the moment the marker is stored, before the checks go on, and signs the transfer", async () => {
			await openAndReview();
			let markerStored!: () => void;
			const stored = new Promise<void>((resolve) => {
				markerStored = resolve;
			});
			let releaseLock!: () => void;
			mocks.locksRequest.mockImplementationOnce(
				async (_name: string, _options: LockOptions, callback: (lock: object) => unknown) => {
					const result = await callback({});
					markerStored();
					await new Promise<void>((resolve) => {
						releaseLock = resolve;
					});
					return result;
				},
			);
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await stored;
			});
			expect(getFundsActionMarkers()).toHaveLength(1);

			act(() => current().close());
			act(() => current().back());

			expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });
			await act(async () => {
				releaseLock();
				await confirmation;
			});
			expect(mocks.exchangeMutate).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
			expect(getFundsActionMarkers()).toHaveLength(0);
		});

		it("ignores Close and Back once the marker is stored and the transfer is being signed", async () => {
			await openAndReview();
			let finishSigning!: () => void;
			mocks.exchangeMutate.mockImplementationOnce(async () => {
				await new Promise<void>((resolve) => {
					finishSigning = resolve;
				});
				return { status: "ok", response: { type: "default" } };
			});
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.waitFor(() => expect(mocks.exchangeMutate).toHaveBeenCalledOnce());
			});

			act(() => current().close());
			act(() => current().back());

			expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "awaiting" } });
			expect(getFundsActionMarkers()).toHaveLength(1);
			await act(async () => {
				finishSigning();
				await confirmation;
			});
			expect(current().action).toMatchObject({ state: { stage: "done", result: "success" } });
			expect(getFundsActionMarkers()).toHaveLength(0);
		});

		it("keeps a second Confirm cancellable when the first one's checks end after it started", async () => {
			const requests = holdLedger();
			await openAndReview();
			let first!: Promise<void>;
			act(() => {
				first = current().confirm();
			});
			await act(async () => {
				await vi.waitFor(() => expect(requests).toHaveLength(1));
			});

			let second!: Promise<void>;
			act(() => current().back());
			act(() => current().review());
			act(() => {
				second = current().confirm();
			});
			expect(requests[0].aborted).toBe(true);
			await act(async () => {
				await first;
				await vi.waitFor(() => expect(requests).toHaveLength(2));
			});
			expect(current().action).toMatchObject({ isPreflighting: true, state: { stage: "review" } });

			act(() => current().close());

			expect(current().action).toBeNull();
			expect(requests[1].aborted).toBe(true);
			await act(async () => {
				await second;
			});
			expect(current().action).toBeNull();
			expect(getFundsActionMarkers()).toHaveLength(0);
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(mocks.toastError).not.toHaveBeenCalled();
		});

		it("stops the ledger read when another check before the signature fails", async () => {
			const requests = holdLedger();
			await openAndReview();
			let failLocation!: (error: Error) => void;
			mocks.geoRetry.mockImplementationOnce(
				() =>
					new Promise((_resolve, reject) => {
						failLocation = reject;
					}),
			);
			let confirmation!: Promise<void>;
			act(() => {
				confirmation = current().confirm();
			});
			await act(async () => {
				await vi.waitFor(() => expect(requests).toHaveLength(1));
			});

			await act(async () => {
				failLocation(new Error("location service down"));
				await confirmation;
			});

			expect(requests[0].aborted).toBe(true);
			expect(mocks.history).toHaveBeenCalledOnce();
			expect(current().action).toMatchObject({ isPreflighting: false, state: { stage: "review" } });
			expect(vaultErrorText()).not.toBeNull();
			expect(mocks.exchangeSubmit).not.toHaveBeenCalled();
			expect(getFundsActionMarkers()).toHaveLength(0);
		});
	});

	async function openAndReview(action: "deposit" | "withdraw" = "deposit") {
		await act(async () => current().requestAction(action));
		act(() => current().setAmount(action === "deposit" ? "5" : "1"));
		expect(current().canReview).toBe(true);
		act(() => current().review());
		expect(current().action?.state.stage).toBe("review");
	}
});

function query(data: unknown): QueryState {
	return { data, isSuccess: true, refetch: vi.fn().mockResolvedValue({ data, error: null }) };
}

interface LedgerEntry {
	time: number;
	hash: string;
	delta: Record<string, unknown>;
}

/** The exchange's event for the deposit the stored marker describes, once that marker exists. */
function ledgerWithSubmittedDeposit(): LedgerEntry[] {
	const marker = getFundsActionMarkers()[0];
	return marker
		? [
				{
					time: marker.startedAt,
					hash: HASH,
					delta: { type: "vaultDeposit", vault: VAULT, usdc: marker.displayAmount },
				},
			]
		: [];
}

/**
 * A ledger with `earlier` events at the start of the first window read, answered as Mainnet does: the inclusive
 * `startTime` cursor in time order, at most 2,000 events per page.
 */
function serveLedgerAfter(earlier: number) {
	let earlierEntries: LedgerEntry[] | undefined;
	return async ({ startTime }: { startTime: number }) => {
		earlierEntries ??= Array.from({ length: earlier }, (_, index) => ({
			time: startTime + index,
			hash: `0x${(index + 1).toString(16).padStart(64, "0")}`,
			delta: { type: "vaultDeposit", vault: VAULT, usdc: "1" },
		}));
		return [...earlierEntries, ...ledgerWithSubmittedDeposit()]
			.filter((entry) => entry.time >= startTime)
			.slice(0, 2_000);
	};
}

function messageId(message: string): string {
	return createHash("sha256").update(`${message}\x1f`).digest("base64").slice(0, 6);
}

function createPendingVaultMarker({
	atomicAmount = "1000000",
	displayAmount = "1",
	sequence = 1,
	startedAt = 1_700_000_000_001,
}: {
	atomicAmount?: string;
	displayAmount?: string;
	sequence?: number;
	startedAt?: number;
} = {}): FundsActionReference {
	const createdAt = startedAt - 1;
	const identityKey = createVaultIdentityKey({
		env: mocks.env,
		clientKey: mocks.clientKey,
		sessionMode: mocks.sessionMode,
		walletAddress: mocks.wallet.walletAddress,
	});
	return createFundsActionReference({
		env: mocks.env,
		owner: OWNER,
		method: "vaultTransfer",
		target: VAULT,
		direction: "deposit",
		displayAmount,
		atomicAmount,
		atomicDecimals: 6,
		asset: "USDC",
		startedAt,
		identityEpoch: `${identityKey}:${createdAt}:${sequence}`,
		historyBaseline: { version: 1, observedAt: createdAt, hashes: [], paginated: true },
		stateBaseline: { kind: "vault", vaultEquity: "10", withdrawable: "50" },
	});
}

const SNAPSHOT = {
	accountValueHistory: [{ timestamp: 1, value: "100" }],
	pnlHistory: [{ timestamp: 1, value: "0" }],
	volume: "100",
} as const;

const DETAIL: VaultDetail = {
	name: "Safety Vault",
	vaultAddress: VAULT,
	leader: LEADER,
	description: "Fixture",
	portfolio: { day: SNAPSHOT, week: SNAPSHOT, month: SNAPSHOT, allTime: SNAPSHOT },
	apr: "0.1",
	followerState: null,
	leaderFraction: "0.1",
	leaderCommission: "0.1",
	followers: [],
	maxDistributable: "0",
	maxWithdrawable: "10",
	isClosed: false,
	relationship: "normal",
	allowDeposits: true,
	alwaysCloseOnWithdraw: false,
};

const OWNER_VIEW: VaultOwnerView = {
	status: "ready",
	equity: "10",
	pnl: "0",
	allTimePnl: "0",
	entryTime: 1,
	lockedUntil: 1,
	isLocked: false,
	lockProgress: "1",
	maxWithdrawable: "10",
	canWithdraw: true,
};

const RAW_PORTFOLIO = {
	accountValueHistory: [[1, "100"]],
	pnlHistory: [[1, "0"]],
	vlm: "100",
};

const RAW_DETAIL = {
	name: "Safety Vault",
	vaultAddress: VAULT,
	leader: LEADER,
	description: "Fixture",
	portfolio: [
		["day", RAW_PORTFOLIO],
		["week", RAW_PORTFOLIO],
		["month", RAW_PORTFOLIO],
		["allTime", RAW_PORTFOLIO],
	],
	apr: 0.1,
	followerState: null,
	leaderFraction: 0.1,
	leaderCommission: 0.1,
	followers: [],
	maxDistributable: 0,
	maxWithdrawable: 10,
	isClosed: false,
	relationship: { type: "normal" },
	allowDeposits: true,
	alwaysCloseOnWithdraw: false,
};
