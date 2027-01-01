// @vitest-environment jsdom

import { createHash } from "node:crypto";
import { i18n, type MessageDescriptor } from "@lingui/core";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAssetLeverage } from "@/hooks/trade/use-asset-leverage";
import { describeActionError } from "@/lib/errors/action-error";
import { LocalizedActionError } from "@/lib/errors/localized-action-error";
import { getNumberFormatters } from "@/lib/format";
import { resetLeverageChangesForTests } from "@/lib/trade/leverage-change-tracker";
import { createExchangeHarness } from "./harness/hyperliquid-exchange";

const USER = "0x1111111111111111111111111111111111111111";

function messageId(message: string): string {
	return createHash("sha256").update(`${message}\x1f`).digest("base64").slice(0, 6);
}

interface UpdateLeverageParams {
	asset: number;
	isCross: boolean;
	leverage: number;
}

const mocks = vi.hoisted(() => ({
	activeAssetData: undefined as
		| {
				coin: string;
				user: string;
				leverage: { type: "cross" | "isolated"; value: number; rawUsd?: string };
				availableToTrade?: [string, string];
		  }
		| undefined,
	isConnected: true,
	accountAddress: "0x1111111111111111111111111111111111111111",
	network: "mainnet" as "mainnet" | "testnet",
	market: undefined as
		| {
				kind: "perp" | "builderPerp";
				name: string;
				assetId: number;
				maxLeverage: number;
				dex?: string;
				marginMode?: "strictIsolated" | "noCross";
				onlyIsolated?: true;
		  }
		| undefined,
	position: null as { coin: string; dex: string } | null,
	positionError: false,
	positionLoading: false,
	positionStale: false,
	positionReceivedAt: Date.now(),
	activeAssetStale: false,
	activeAssetReceivedAt: Date.now(),
	storedMarginMode: "cross" as "cross" | "isolated",
	getPosition: vi.fn(),
	resetMutation: vi.fn(),
	setStoredMarginMode: vi.fn(),
	updateLeverage: vi.fn(),
	updateLeverageError: null as Error | null,
	executeLeverage: vi.fn(),
	beforeQueuedExecution: null as null | (() => Promise<void>),
	executionGuard: undefined as ((params: UpdateLeverageParams) => void) | undefined,
	preExecutionGuard: undefined as (() => Promise<void>) | undefined,
	signatureGuard: undefined as ((params: UpdateLeverageParams) => void) | undefined,
	requestSend: undefined as ((params: UpdateLeverageParams, request: { expires: boolean }) => void) | undefined,
	readActiveAsset: vi.fn(),
	/** What the exchange applied last, which the subscription may not show yet. */
	appliedLeverage: null as { type: "cross" | "isolated"; value: number } | null,
	afterResentSettingCheck: null as null | (() => Promise<void>),
}));

vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({
		address: mocks.isConnected ? mocks.accountAddress : undefined,
		isConnected: mocks.isConnected,
	}),
}));

vi.mock("@/stores/use-global-settings-store", () => ({
	useMarginMode: () => mocks.storedMarginMode,
	useNetwork: () => mocks.network,
	useGlobalSettingsActions: () => ({ setMarginMode: mocks.setStoredMarginMode }),
}));

vi.mock("@/lib/hyperliquid", () => ({
	getMarketCapabilities: (market: typeof mocks.market) => {
		const isOnlyIsolated =
			market?.onlyIsolated === true || market?.marginMode === "noCross" || market?.marginMode === "strictIsolated";
		return { isOnlyIsolated, allowsCrossMargin: !isOnlyIsolated };
	},
	useHyperliquid: () => ({ info: { activeAssetData: mocks.readActiveAsset } }),
	useExchange: (
		_method: string,
		options?: {
			executionGuard?: (params: UpdateLeverageParams) => void;
			preExecutionGuard?: () => Promise<void>;
			signatureGuard?: (params: UpdateLeverageParams) => void;
			onRequestSend?: (params: UpdateLeverageParams, request: { expires: boolean }) => void;
		},
	) => {
		mocks.executionGuard = options?.executionGuard;
		mocks.preExecutionGuard = options?.preExecutionGuard;
		mocks.signatureGuard = options?.signatureGuard;
		mocks.requestSend = options?.onRequestSend;
		return {
			mutateAsync: mocks.updateLeverage,
			isPending: false,
			error: mocks.updateLeverageError,
			reset: mocks.resetMutation,
		};
	},
	useSelectedMarketInfo: () => ({ data: mocks.market }),
	useSubscription: () => ({
		data: mocks.activeAssetData,
		status: "active",
		isStale: mocks.activeAssetStale,
		lastMessageAt: mocks.activeAssetReceivedAt,
	}),
	useUserPositions: () => ({
		getPosition: mocks.getPosition,
		isLoading: mocks.positionLoading,
		hasError: mocks.positionError,
		isStale: mocks.positionStale,
		receivedAt: mocks.positionReceivedAt,
	}),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let hookValue: ReturnType<typeof useAssetLeverage> | null = null;

function Probe({ layout }: { layout?: "desktop" | "mobile" }) {
	hookValue = useAssetLeverage(layout);
	return null;
}

function corePerp() {
	return {
		kind: "perp" as const,
		name: "ETH",
		assetId: 1,
		maxLeverage: 50,
	};
}

function builderPerp() {
	return {
		kind: "builderPerp" as const,
		name: "xyz:SMSN",
		assetId: 120_031,
		maxLeverage: 10,
		dex: "xyz",
		marginMode: "noCross" as const,
		onlyIsolated: true as const,
	};
}

function setActiveAsset(coin: string, type: "cross" | "isolated", value = 10) {
	mocks.activeAssetData = { coin, user: mocks.accountAddress, leverage: { type, value } };
	mocks.appliedLeverage = null;
}

function createDeferred() {
	let resolve!: () => void;
	const promise = new Promise<void>((resolvePromise) => {
		resolve = resolvePromise;
	});
	return { promise, resolve };
}

describe("useAssetLeverage", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		container = document.createElement("div");
		document.body.appendChild(container);
		root = createRoot(container);
		hookValue = null;
		mocks.isConnected = true;
		mocks.accountAddress = USER;
		mocks.network = "mainnet";
		mocks.market = corePerp();
		mocks.position = null;
		mocks.positionError = false;
		mocks.positionLoading = false;
		mocks.positionStale = false;
		mocks.positionReceivedAt = Date.now();
		mocks.activeAssetStale = false;
		mocks.activeAssetReceivedAt = Date.now();
		mocks.storedMarginMode = "cross";
		setActiveAsset("ETH", "cross");
		mocks.getPosition.mockReset().mockImplementation(() => mocks.position);
		mocks.resetMutation.mockReset();
		mocks.setStoredMarginMode.mockReset();
		mocks.executionGuard = undefined;
		mocks.beforeQueuedExecution = null;
		mocks.updateLeverageError = null;
		mocks.afterResentSettingCheck = null;
		resetLeverageChangesForTests();
		mocks.readActiveAsset.mockReset().mockImplementation(async ({ user, coin }: { user: string; coin: string }) => ({
			leverage: mocks.appliedLeverage ?? mocks.activeAssetData?.leverage,
			user,
			coin,
		}));
		mocks.executeLeverage.mockReset().mockResolvedValue({ status: "ok", response: { type: "default" } });
		mocks.updateLeverage.mockReset().mockImplementation(async (params: UpdateLeverageParams) => {
			const preExecutionGuard = mocks.preExecutionGuard;
			mocks.executionGuard?.(params);
			await mocks.beforeQueuedExecution?.();
			await preExecutionGuard?.();
			await mocks.afterResentSettingCheck?.();
			mocks.executionGuard?.(params);
			mocks.signatureGuard?.(params);
			mocks.requestSend?.(params, { expires: true });
			try {
				const response = await mocks.executeLeverage(params);
				mocks.appliedLeverage = { type: params.isCross ? "cross" : "isolated", value: params.leverage };
				return response;
			} catch (error) {
				mocks.updateLeverageError = error instanceof Error ? error : new Error(String(error));
				throw error;
			}
		});
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		hookValue = null;
		vi.useRealTimers();
	});

	function renderHook(layout: "desktop" | "mobile" = "desktop") {
		act(() => root.render(createElement(Probe, { layout })));
		if (!hookValue) throw new Error("Expected leverage hook value");
		return hookValue;
	}

	function currentHook() {
		if (!hookValue) throw new Error("Expected leverage hook value");
		return hookValue;
	}

	function currentExecutionGuard() {
		if (!mocks.executionGuard) throw new Error("Expected updateLeverage execution guard");
		return mocks.executionGuard;
	}

	it("keeps the exchange's exact available-to-trade amounts", () => {
		setActiveAsset("ETH", "cross");
		if (mocks.activeAssetData) mocks.activeAssetData.availableToTrade = ["200000000.99999999", "300000000.99999999"];
		expect(renderHook().availableToTrade).toEqual(["200000000.99999999", "300000000.99999999"]);
	});

	it.each([corePerp(), builderPerp()])(
		"sends confirmed $name leverage through the installed SDK exactly once",
		async (market) => {
			const sdk = createExchangeHarness();
			const mode = market.kind === "builderPerp" ? "isolated" : "cross";
			mocks.market = market;
			setActiveAsset(market.name, mode);
			mocks.executeLeverage.mockImplementation((params: UpdateLeverageParams) => sdk.client.updateLeverage(params));
			renderHook();

			act(() => currentHook().setPendingLeverage(7));
			expect(sdk.signTypedData).not.toHaveBeenCalled();
			expect(sdk.request).not.toHaveBeenCalled();
			await act(async () => currentHook().confirmLeverage());

			expect(sdk.signTypedData).toHaveBeenCalledOnce();
			expect(sdk.request).toHaveBeenCalledOnce();
			expect(sdk.getAction()).toEqual({
				type: "updateLeverage",
				asset: market.assetId,
				isCross: mode === "cross",
				leverage: 7,
			});
		},
	);

	it("blocks an account change before the real leverage SDK boundary", async () => {
		const sdk = createExchangeHarness();
		const queueStarted = createDeferred();
		const releaseQueue = createDeferred();
		mocks.executeLeverage.mockImplementation((params: UpdateLeverageParams) => sdk.client.updateLeverage(params));
		renderHook();
		act(() => currentHook().setPendingLeverage(7));
		mocks.beforeQueuedExecution = async () => {
			queueStarted.resolve();
			await releaseQueue.promise;
		};
		let updatePromise!: Promise<void>;
		act(() => {
			updatePromise = currentHook().confirmLeverage();
		});
		await queueStarted.promise;
		mocks.accountAddress = "0x2222222222222222222222222222222222222222";
		renderHook();
		releaseQueue.resolve();
		await act(async () => {
			await expect(updatePromise).rejects.toThrow();
		});
		expect(sdk.signTypedData).not.toHaveBeenCalled();
		expect(sdk.request).not.toHaveBeenCalled();
	});

	it("allows leverage updates for a forced-isolated HIP-3 market and queries the exact dex", async () => {
		mocks.market = builderPerp();
		setActiveAsset("xyz:SMSN", "isolated");
		const hook = renderHook();

		expect(hook.marginMode).toBe("isolated");
		expect(hook.isOnlyIsolated).toBe(true);
		expect(hook.allowsCrossMargin).toBe(false);
		expect(hook.allowsIsolatedMarginRemoval).toBe(true);
		expect(mocks.getPosition).toHaveBeenCalledWith("xyz:SMSN", "xyz");

		await act(async () => {
			await expect(currentHook().switchMarginMode("cross")).rejects.toThrow(
				"This market only supports isolated margin mode",
			);
		});
		expect(mocks.updateLeverage).not.toHaveBeenCalled();

		act(() => currentHook().setPendingLeverage(6.6));
		expect(currentHook().pendingLeverage).toBe(7);
		await act(async () => {
			await currentHook().confirmLeverage();
		});

		expect(mocks.updateLeverage).toHaveBeenCalledWith({
			asset: 120_031,
			isCross: false,
			leverage: 7,
		});
	});

	it("reports append-only isolated margin for strictIsolated markets", () => {
		mocks.market = { ...builderPerp(), marginMode: "strictIsolated" };
		setActiveAsset("xyz:SMSN", "isolated");

		const hook = renderHook();

		expect(hook.allowsCrossMargin).toBe(false);
		expect(hook.allowsIsolatedMarginRemoval).toBe(false);
	});

	it("keeps isolated margin removable for normal perps", () => {
		const hook = renderHook();

		expect(hook.allowsCrossMargin).toBe(true);
		expect(hook.allowsIsolatedMarginRemoval).toBe(true);
	});

	it("revalidates a queued request against the latest selected market and forced-isolated capability", () => {
		renderHook();
		const executionGuard = currentExecutionGuard();

		mocks.market = builderPerp();
		mocks.positionLoading = true;
		mocks.activeAssetData = undefined;
		renderHook();

		expect(() => executionGuard({ asset: 1, isCross: false, leverage: 5 })).toThrow(
			"Leverage request no longer matches the selected market",
		);
		expect(() => executionGuard({ asset: 120_031, isCross: true, leverage: 5 })).toThrow(
			"This market only supports isolated margin mode",
		);
		expect(() => executionGuard({ asset: 120_031, isCross: false, leverage: 5 })).toThrow(
			"Active asset data is unavailable",
		);
	});

	it("requires fresh leverage data for the current account and market before displaying account settings", () => {
		mocks.activeAssetData = undefined;
		expect(renderHook().hasAccountLeverageSettings).toBe(false);
		setActiveAsset("ETH", "isolated", 4);
		expect(renderHook()).toMatchObject({
			hasAccountLeverageSettings: true,
			marginMode: "isolated",
			displayLeverage: 4,
		});
		mocks.activeAssetStale = true;
		expect(renderHook().hasAccountLeverageSettings).toBe(false);
		mocks.activeAssetStale = false;
		mocks.accountAddress = "0x2222222222222222222222222222222222222222";
		expect(renderHook().hasAccountLeverageSettings).toBe(false);
		setActiveAsset("BTC", "cross");
		expect(renderHook().hasAccountLeverageSettings).toBe(false);
		setActiveAsset("ETH", "cross", 2);
		expect(renderHook()).toMatchObject({ hasAccountLeverageSettings: true, marginMode: "cross", displayLeverage: 2 });
	});

	it.each([
		["no margin mode", { value: 4 }],
		["an unknown margin mode", { type: "portfolio", value: 4 }],
		["leverage 0", { type: "cross", value: 0 }],
	])("treats settings with %s as unknown and refuses to change them", async (_case, leverage) => {
		mocks.storedMarginMode = "isolated";
		mocks.activeAssetData = { coin: "ETH", user: USER, leverage: leverage as never };
		expect(renderHook()).toMatchObject({
			hasAccountLeverageSettings: false,
			marginMode: "isolated",
			displayLeverage: 10,
		});
		for (const isCross of [true, false]) {
			expect(() => currentExecutionGuard()({ asset: 1, isCross, leverage: 4 })).toThrow(
				"Margin mode data is unavailable",
			);
		}
		await act(async () => {
			await expect(currentHook().applyMarginAndLeverage("cross", 5)).rejects.toThrow("Margin mode data is unavailable");
		});
		expect(mocks.executeLeverage).not.toHaveBeenCalled();
	});

	it("keeps a committed change on screen until settings it can read replace it", async () => {
		renderHook();
		await act(async () => {
			await currentHook().applyMarginAndLeverage("isolated", 5);
		});
		mocks.activeAssetData = { coin: "ETH", user: USER, leverage: { value: 7 } as never };
		mocks.activeAssetReceivedAt += 1;
		expect(renderHook()).toMatchObject({ committedLeverage: 5, marginMode: "isolated", displayLeverage: 5 });
		setActiveAsset("ETH", "cross", 7);
		renderHook();
		expect(currentHook()).toMatchObject({ committedLeverage: null, marginMode: "cross", displayLeverage: 7 });
	});

	it("still reads an isolated-only market's leverage without a margin mode", () => {
		mocks.market = builderPerp();
		mocks.activeAssetData = { coin: "xyz:SMSN", user: USER, leverage: { value: 4 } as never };
		expect(renderHook()).toMatchObject({
			hasAccountLeverageSettings: true,
			marginMode: "isolated",
			displayLeverage: 4,
		});
		expect(() => currentExecutionGuard()({ asset: 120_031, isCross: false, leverage: 5 })).not.toThrow();
	});

	it("does not discard a mobile draft when it happens to match the loading fallback", () => {
		setActiveAsset("ETH", "isolated", 4);
		renderHook("mobile");
		act(() => currentHook().setPendingLeverage(10));
		mocks.activeAssetData = undefined;
		expect(renderHook("mobile")).toMatchObject({ hasAccountLeverageSettings: false, pendingLeverage: 10 });
		setActiveAsset("ETH", "isolated", 6);
		expect(renderHook("mobile")).toMatchObject({ hasAccountLeverageSettings: true, pendingLeverage: 10 });
		setActiveAsset("ETH", "isolated", 10);
		expect(renderHook("mobile").pendingLeverage).toBeNull();
	});

	it("keeps the desktop rule of dropping a draft that matches the loading fallback", () => {
		setActiveAsset("ETH", "isolated", 4);
		renderHook("desktop");
		act(() => currentHook().setPendingLeverage(10));
		expect(renderHook("desktop").pendingLeverage).toBe(10);
		mocks.activeAssetData = undefined;
		expect(renderHook("desktop")).toMatchObject({
			hasAccountLeverageSettings: false,
			pendingLeverage: null,
			isDirty: false,
		});
	});

	it("keeps a mobile draft that returns to the stale on-chain value until fresh data differs", () => {
		setActiveAsset("ETH", "isolated", 4);
		renderHook("mobile");
		mocks.activeAssetStale = true;
		renderHook("mobile");
		act(() => currentHook().setPendingLeverage(4));
		expect(renderHook("mobile")).toMatchObject({ hasAccountLeverageSettings: false, pendingLeverage: 4 });
		mocks.activeAssetStale = false;
		setActiveAsset("ETH", "isolated", 6);
		expect(renderHook("mobile")).toMatchObject({ hasAccountLeverageSettings: true, pendingLeverage: 4, isDirty: true });
	});

	it("fails closed when active asset data is stale", () => {
		mocks.market = builderPerp();
		setActiveAsset("xyz:SMSN", "isolated");
		renderHook();
		const executionGuard = currentExecutionGuard();

		mocks.activeAssetStale = true;
		renderHook();

		expect(() => executionGuard({ asset: 120_031, isCross: false, leverage: 5 })).toThrow(
			"Active asset data is unavailable",
		);
	});

	it("fails closed when active asset data exceeds its exact age before the watchdog runs", () => {
		mocks.market = builderPerp();
		setActiveAsset("xyz:SMSN", "isolated");
		mocks.activeAssetReceivedAt = Date.now() - 20_001;
		renderHook();

		expect(() => currentExecutionGuard()({ asset: 120_031, isCross: false, leverage: 5 })).toThrow(
			"Active asset data is unavailable",
		);
		expect(mocks.executeLeverage).not.toHaveBeenCalled();
	});

	it("fails closed when the latest active margin mode is unavailable", () => {
		renderHook();
		const executionGuard = currentExecutionGuard();

		mocks.activeAssetData = undefined;
		mocks.storedMarginMode = "isolated";
		renderHook();

		expect(() => executionGuard({ asset: 1, isCross: false, leverage: 5 })).toThrow("Margin mode data is unavailable");
		expect(() => executionGuard({ asset: 1, isCross: true, leverage: 5 })).toThrow("Margin mode data is unavailable");
	});

	it("revalidates cross-to-isolated transitions against the latest position state", () => {
		renderHook();
		const executionGuard = currentExecutionGuard();

		mocks.position = { coin: "ETH", dex: "" };
		renderHook();
		expect(() => executionGuard({ asset: 1, isCross: false, leverage: 5 })).toThrow(
			"Cannot switch to isolated mode with an open position",
		);

		mocks.position = null;
		mocks.positionLoading = true;
		renderHook();
		expect(() => executionGuard({ asset: 1, isCross: false, leverage: 5 })).toThrow("Position data is unavailable");

		mocks.positionLoading = false;
		mocks.positionStale = true;
		renderHook();
		expect(() => executionGuard({ asset: 1, isCross: false, leverage: 5 })).toThrow("Position data is unavailable");
	});

	it("fails closed when position data exceeds its exact age before switching to isolated", async () => {
		mocks.positionReceivedAt = Date.now() - 60_001;
		renderHook();

		await act(async () => {
			await expect(currentHook().switchMarginMode("isolated")).rejects.toThrow("Position data is unavailable");
			await expect(currentHook().applyMarginAndLeverage("isolated", 5)).rejects.toThrow("Position data is unavailable");
		});
		expect(mocks.executeLeverage).not.toHaveBeenCalled();
	});

	it("accepts position data at the exact age boundary", () => {
		const now = Date.now();
		vi.useFakeTimers();
		vi.setSystemTime(now);
		mocks.positionReceivedAt = now - 60_000;
		renderHook();

		expect(() => currentExecutionGuard()({ asset: 1, isCross: false, leverage: 5 })).not.toThrow();
		vi.useRealTimers();
	});

	it("fails closed when active asset data becomes stale while execution is queued", async () => {
		const queueStarted = createDeferred();
		const releaseQueue = createDeferred();
		mocks.beforeQueuedExecution = async () => {
			queueStarted.resolve();
			await releaseQueue.promise;
		};
		mocks.market = builderPerp();
		setActiveAsset("xyz:SMSN", "isolated");
		renderHook();
		act(() => currentHook().setPendingLeverage(5));

		let updatePromise!: Promise<void>;
		act(() => {
			updatePromise = currentHook().confirmLeverage();
		});
		await queueStarted.promise;

		mocks.activeAssetStale = true;
		renderHook();
		releaseQueue.resolve();

		await act(async () => {
			await expect(updatePromise).rejects.toThrow("Active asset data is unavailable");
		});
		expect(mocks.executeLeverage).not.toHaveBeenCalled();
	});

	it("does not let the production apply path switch margin mode for a queued leverage-only update", async () => {
		const queueStarted = createDeferred();
		const releaseQueue = createDeferred();
		mocks.beforeQueuedExecution = async () => {
			queueStarted.resolve();
			await releaseQueue.promise;
		};
		renderHook();

		let updatePromise!: Promise<number | null>;
		act(() => {
			updatePromise = currentHook().applyMarginAndLeverage("cross", 5);
		});
		await queueStarted.promise;

		setActiveAsset("ETH", "isolated");
		renderHook();
		releaseQueue.resolve();

		await act(async () => {
			await expect(updatePromise).rejects.toThrow("Margin mode changed before leverage update");
		});
		expect(mocks.executeLeverage).not.toHaveBeenCalled();
	});

	it("does not let a queued mode-only update overwrite newer leverage", async () => {
		const queueStarted = createDeferred();
		const releaseQueue = createDeferred();
		mocks.beforeQueuedExecution = async () => {
			queueStarted.resolve();
			await releaseQueue.promise;
		};
		renderHook();

		let updatePromise!: Promise<number | null>;
		act(() => {
			updatePromise = currentHook().applyMarginAndLeverage("isolated", 10);
		});
		await queueStarted.promise;

		setActiveAsset("ETH", "cross", 15);
		renderHook();
		releaseQueue.resolve();

		await act(async () => {
			await expect(updatePromise).rejects.toThrow("Leverage changed before margin mode update");
		});
		expect(mocks.executeLeverage).not.toHaveBeenCalled();
	});

	it("rejects non-integer and out-of-range leverage at final execution", () => {
		renderHook();
		const executionGuard = currentExecutionGuard();

		expect(() => executionGuard({ asset: 1, isCross: true, leverage: 5.5 })).toThrow("Invalid leverage");
		expect(() => executionGuard({ asset: 1, isCross: true, leverage: 51 })).toThrow("Invalid leverage");
		expect(() => executionGuard({ asset: 1, isCross: true, leverage: 1 })).not.toThrow();
	});

	it("blocks switching an open cross position to isolated", async () => {
		mocks.position = { coin: "ETH", dex: "" };
		const hook = renderHook();

		expect(hook.hasPosition).toBe(true);
		expect(mocks.getPosition).toHaveBeenCalledWith("ETH", "");
		await act(async () => {
			await expect(currentHook().applyMarginAndLeverage("isolated", 5)).rejects.toThrow(
				"Cannot switch to isolated mode with an open position",
			);
		});
		expect(mocks.updateLeverage).not.toHaveBeenCalled();
	});

	it.each([
		["loading", true, false],
		["error", false, true],
	] as const)("fails closed when position state is %s", async (_label, positionLoading, positionError) => {
		mocks.positionLoading = positionLoading;
		mocks.positionError = positionError;
		const hook = renderHook();

		expect(hook.positionStateReady).toBe(false);
		await act(async () => {
			await expect(currentHook().applyMarginAndLeverage("isolated", 5)).rejects.toThrow("Position data is unavailable");
		});
		expect(mocks.updateLeverage).not.toHaveBeenCalled();
	});

	it("switches a position-free market to isolated with an integer target leverage", async () => {
		renderHook();

		let applied: number | null = null;
		await act(async () => {
			applied = await currentHook().applyMarginAndLeverage("isolated", 5.5);
		});

		expect(mocks.updateLeverage).toHaveBeenCalledWith({ asset: 1, isCross: false, leverage: 6 });
		expect(mocks.setStoredMarginMode).toHaveBeenCalledWith("isolated");
		expect(applied).toBe(6);
	});

	it("reports nothing applied when the requested settings already hold", async () => {
		renderHook();

		let applied: number | null = 0;
		await act(async () => {
			applied = await currentHook().applyMarginAndLeverage(currentHook().marginMode, currentHook().currentLeverage);
		});

		expect(applied).toBeNull();
		expect(mocks.updateLeverage).not.toHaveBeenCalled();
	});

	it("keeps the successful leverage and margin mode effective until the subscription confirms both", async () => {
		renderHook();

		await act(async () => {
			await currentHook().applyMarginAndLeverage("isolated", 20);
		});

		expect(currentHook().currentLeverage).toBe(10);
		expect(currentHook().committedLeverage).toBe(20);
		expect(currentHook().displayLeverage).toBe(20);
		expect(currentHook().marginMode).toBe("isolated");
		expect(currentHook().pendingLeverage).toBeNull();

		act(() => currentHook().resetPending());

		expect(currentHook().committedLeverage).toBe(20);
		expect(currentHook().displayLeverage).toBe(20);
		expect(currentHook().marginMode).toBe("isolated");

		renderHook();
		expect(currentHook().committedLeverage).toBe(20);
		expect(currentHook().displayLeverage).toBe(20);
		expect(currentHook().marginMode).toBe("isolated");

		setActiveAsset("ETH", "isolated", 20);
		renderHook();

		expect(currentHook().currentLeverage).toBe(20);
		expect(currentHook().committedLeverage).toBeNull();
		expect(currentHook().displayLeverage).toBe(20);
		expect(currentHook().marginMode).toBe("isolated");
	});

	it("hands authority to the first later successful snapshot even when it differs from the commit", async () => {
		renderHook();

		await act(async () => {
			await currentHook().applyMarginAndLeverage("isolated", 20);
		});

		expect(currentHook().committedLeverage).toBe(20);
		expect(currentHook().displayLeverage).toBe(20);
		expect(currentHook().marginMode).toBe("isolated");

		renderHook();
		expect(currentHook().committedLeverage).toBe(20);

		setActiveAsset("ETH", "cross", 12);
		renderHook();

		expect(currentHook().committedLeverage).toBeNull();
		expect(currentHook().currentLeverage).toBe(12);
		expect(currentHook().displayLeverage).toBe(12);
		expect(currentHook().marginMode).toBe("cross");
	});

	it("recognizes a successor snapshot by receipt time when the data reference is reused", async () => {
		renderHook();
		const observedSnapshot = mocks.activeAssetData;

		await act(async () => {
			await currentHook().applyMarginAndLeverage("isolated", 20);
		});
		expect(currentHook().committedLeverage).toBe(20);

		mocks.activeAssetReceivedAt += 1;
		renderHook();

		expect(mocks.activeAssetData).toBe(observedSnapshot);
		expect(currentHook().committedLeverage).toBeNull();
		expect(currentHook().displayLeverage).toBe(10);
		expect(currentHook().marginMode).toBe("cross");
	});

	it("does not revive the old snapshot when no successor arrives for 20 seconds", async () => {
		const now = Date.now();
		vi.useFakeTimers();
		vi.setSystemTime(now);
		mocks.activeAssetReceivedAt = now;
		renderHook();

		await act(async () => {
			await currentHook().applyMarginAndLeverage("isolated", 20);
		});
		expect(currentHook().committedLeverage).toBe(20);

		act(() => vi.advanceTimersByTime(19_999));
		expect(currentHook().committedLeverage).toBe(20);

		act(() => vi.advanceTimersByTime(1));
		renderHook();
		expect(currentHook().committedLeverage).toBe(20);
		expect(currentHook().displayLeverage).toBe(20);
		expect(currentHook().marginMode).toBe("isolated");
	});

	it("does not publish committed settings when the leverage request fails", async () => {
		mocks.executeLeverage.mockRejectedValueOnce(new Error("request failed"));
		renderHook();

		await act(async () => {
			await expect(currentHook().applyMarginAndLeverage("cross", 20)).rejects.toThrow("request failed");
		});
		renderHook();

		expect(currentHook().committedLeverage).toBeNull();
		expect(currentHook().displayLeverage).toBe(10);
		expect(currentHook().marginMode).toBe("cross");
		expect(currentHook().updateError?.message).toBe("request failed");
		expect(currentHook().switchModeError).toBeNull();
	});

	it("does not carry committed settings across market, account, or network boundaries", async () => {
		renderHook();

		await act(async () => {
			await currentHook().applyMarginAndLeverage("cross", 20);
		});
		expect(currentHook().committedLeverage).toBe(20);

		mocks.market = { ...corePerp(), name: "BTC", assetId: 0 };
		expect(renderHook().hasAccountLeverageSettings).toBe(false);
		setActiveAsset("BTC", "cross", 5);
		renderHook();
		expect(currentHook().committedLeverage).toBeNull();
		expect(currentHook().displayLeverage).toBe(5);

		await act(async () => {
			await currentHook().applyMarginAndLeverage("cross", 15);
		});
		expect(currentHook().committedLeverage).toBe(15);

		mocks.accountAddress = "0x2222222222222222222222222222222222222222";
		setActiveAsset("BTC", "cross", 7);
		renderHook();
		expect(currentHook().committedLeverage).toBeNull();
		expect(currentHook().displayLeverage).toBe(7);

		await act(async () => {
			await currentHook().applyMarginAndLeverage("cross", 12);
		});
		expect(currentHook().committedLeverage).toBe(12);

		mocks.network = "testnet";
		renderHook();
		expect(currentHook().committedLeverage).toBeNull();
		expect(currentHook().displayLeverage).toBe(7);
	});

	it("exposes a stable full transaction identity for the leverage interaction boundary", () => {
		mocks.accountAddress = "0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa";
		setActiveAsset("ETH", "cross");
		const first = renderHook();

		expect(first.transactionIdentity).toBe("mainnet:0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:perp:1:ETH");

		mocks.accountAddress = mocks.accountAddress.toLowerCase();
		setActiveAsset("ETH", "cross");
		const caseOnlyChange = renderHook();
		expect(caseOnlyChange.transactionIdentity).toBe(first.transactionIdentity);

		mocks.network = "testnet";
		const nextNetwork = renderHook();
		expect(nextNetwork.transactionIdentity).toBe("testnet:0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:perp:1:ETH");
	});

	it("normalizes connected leverage input and rejects non-finite apply values", async () => {
		setActiveAsset("ETH", "cross", 5);
		renderHook();

		act(() => currentHook().setPendingLeverage(99));
		expect(currentHook().pendingLeverage).toBe(50);
		act(() => currentHook().setPendingLeverage(-10));
		expect(currentHook().pendingLeverage).toBe(1);
		act(() => currentHook().setPendingLeverage(Number.NaN));
		expect(currentHook().pendingLeverage).toBe(1);

		await act(async () => {
			await expect(currentHook().applyMarginAndLeverage("cross", Number.POSITIVE_INFINITY)).rejects.toThrow(
				"Invalid leverage",
			);
		});
		expect(mocks.updateLeverage).not.toHaveBeenCalled();
	});

	it("persists a reduced maximum into pending and committed leverage state", async () => {
		renderHook();
		act(() => currentHook().setPendingLeverage(40));
		expect(currentHook().pendingLeverage).toBe(40);

		mocks.market = { ...corePerp(), maxLeverage: 20 };
		renderHook();
		expect(currentHook().pendingLeverage).toBe(20);

		mocks.market = { ...corePerp(), maxLeverage: 50 };
		renderHook();
		expect(currentHook().pendingLeverage).toBe(20);

		await act(async () => currentHook().applyMarginAndLeverage("cross", 40));
		expect(currentHook().committedLeverage).toBe(40);

		mocks.market = { ...corePerp(), maxLeverage: 20 };
		renderHook();
		expect(currentHook().committedLeverage).toBe(20);

		mocks.market = { ...corePerp(), maxLeverage: 50 };
		renderHook();
		expect(currentHook().committedLeverage).toBe(20);
	});

	it("rejects a mode switch while the account's leverage is above the market's maximum", async () => {
		setActiveAsset("ETH", "cross", 40);
		mocks.market = { ...corePerp(), maxLeverage: 20 };
		renderHook();

		await act(async () => {
			await expect(currentHook().applyMarginAndLeverage("isolated", 40)).rejects.toThrow("Invalid leverage");
			await expect(currentHook().switchMarginMode("isolated")).rejects.toThrow("Invalid leverage");
		});
		expect(mocks.updateLeverage).not.toHaveBeenCalled();

		await act(async () => currentHook().applyMarginAndLeverage("isolated", 10));
		expect(mocks.updateLeverage.mock.calls).toEqual([[{ asset: 1, isCross: false, leverage: 10 }]]);
	});

	it("switches the mode with the leverage the exchange applied, not its reduced display", async () => {
		renderHook();
		await act(async () => currentHook().applyMarginAndLeverage("cross", 40));
		mocks.updateLeverage.mockClear();

		mocks.market = { ...corePerp(), maxLeverage: 20 };
		renderHook();
		expect(currentHook().committedLeverage).toBe(20);
		await act(async () => {
			await expect(currentHook().applyMarginAndLeverage("isolated", 20)).rejects.toThrow("Invalid leverage");
		});
		expect(mocks.updateLeverage).not.toHaveBeenCalled();

		mocks.market = { ...corePerp(), maxLeverage: 50 };
		renderHook();
		await act(async () => currentHook().applyMarginAndLeverage("isolated", 20));
		expect(mocks.updateLeverage.mock.calls).toEqual([[{ asset: 1, isCross: false, leverage: 40 }]]);
	});

	it.each([
		["cross", "isolated"],
		["isolated", "cross"],
	] as const)("does not take an older %s snapshot at the new maximum for the applied leverage", async (from, to) => {
		setActiveAsset("ETH", from, 20);
		renderHook();
		await act(async () => currentHook().applyMarginAndLeverage(from, 40));
		mocks.updateLeverage.mockClear();

		mocks.market = { ...corePerp(), maxLeverage: 20 };
		renderHook();
		await act(async () => {
			await expect(currentHook().switchMarginMode(to)).rejects.toThrow("Invalid leverage");
			await expect(currentHook().applyMarginAndLeverage(to, 20)).rejects.toThrow("Invalid leverage");
		});
		expect(mocks.updateLeverage).not.toHaveBeenCalled();

		mocks.market = { ...corePerp(), maxLeverage: 50 };
		renderHook();
		await act(async () => currentHook().switchMarginMode(to));
		expect(mocks.updateLeverage.mock.calls).toEqual([[{ asset: 1, isCross: to === "cross", leverage: 40 }]]);
	});

	it("keeps modal action references stable across unrelated subscription renders", () => {
		const first = renderHook();
		const firstSetPending = first.setPendingLeverage;
		const firstReset = first.resetPending;
		const firstApply = first.applyMarginAndLeverage;

		mocks.activeAssetData = {
			coin: "ETH",
			user: USER,
			leverage: { type: "cross", value: 10, rawUsd: "125" },
		};
		const second = renderHook();

		expect(second.setPendingLeverage).toBe(firstSetPending);
		expect(second.resetPending).toBe(firstReset);
		expect(second.applyMarginAndLeverage).toBe(firstApply);
	});

	it("throws user-facing failures as errors translated when they are displayed", async () => {
		renderHook();
		const executionGuard = currentExecutionGuard();
		mocks.positionLoading = true;
		renderHook();
		let guardError: unknown;
		try {
			executionGuard({ asset: 1, isCross: false, leverage: 5 });
		} catch (error) {
			guardError = error;
		}
		expect(guardError).toBeInstanceOf(LocalizedActionError);

		mocks.positionLoading = false;
		const deferred = createDeferred();
		mocks.executeLeverage.mockReturnValue(deferred.promise);
		renderHook();
		let firstRequest!: Promise<number | null>;
		act(() => {
			firstRequest = currentHook().applyMarginAndLeverage("cross", 5);
		});
		const busyError = await currentHook()
			.applyMarginAndLeverage("cross", 5)
			.catch((error: unknown) => error);
		deferred.resolve();
		await act(async () => firstRequest);
		expect(busyError).toBeInstanceOf(LocalizedActionError);

		const translate = (descriptor: MessageDescriptor) => i18n._(descriptor);
		i18n.loadAndActivate({
			locale: "zh",
			messages: {
				[messageId("Position data is unavailable")]: "持仓数据不可用",
				[messageId("Another action for this market is already in progress.")]: "该市场的另一项操作仍在进行中。",
			},
		});
		try {
			expect(describeActionError(guardError, translate, getNumberFormatters())).toBe("持仓数据不可用");
			expect(describeActionError(busyError, translate, getNumberFormatters())).toBe("该市场的另一项操作仍在进行中。");
		} finally {
			i18n.loadAndActivate({ locale: "en", messages: {} });
		}
	});

	it("keeps an in-flight leverage request observable and rejects duplicate execution", async () => {
		const deferred = createDeferred();
		mocks.executeLeverage.mockReturnValue(deferred.promise);
		renderHook();
		const resetCallsBeforeRequest = mocks.resetMutation.mock.calls.length;

		let firstRequest!: Promise<number | null>;
		act(() => {
			firstRequest = currentHook().applyMarginAndLeverage("cross", 5);
		});

		await expect(currentHook().applyMarginAndLeverage("cross", 5)).rejects.toThrow(
			"Another action for this market is already in progress.",
		);
		act(() => currentHook().resetPending());
		expect(mocks.resetMutation).toHaveBeenCalledTimes(resetCallsBeforeRequest);

		deferred.resolve();
		await act(async () => firstRequest);

		act(() => currentHook().resetPending());
		expect(mocks.resetMutation).toHaveBeenCalledTimes(resetCallsBeforeRequest + 1);
	});

	describe("the setting a change sends again without the user having changed it", () => {
		const MODES = [
			["cross", "isolated"],
			["isolated", "cross"],
		] as const;

		function holdQueue() {
			const started = createDeferred();
			const release = createDeferred();
			mocks.beforeQueuedExecution = async () => {
				started.resolve();
				await release.promise;
			};
			return { started: started.promise, release: release.resolve };
		}

		it.each(MODES)("keeps 40x when a late 30x snapshot arrives before a switch from %s to %s", async (from, to) => {
			setActiveAsset("ETH", from, 20);
			mocks.activeAssetReceivedAt = Date.now() - 1_000;
			renderHook();
			await act(async () => currentHook().applyMarginAndLeverage(from, 30));
			await act(async () => currentHook().applyMarginAndLeverage(from, 40));
			mocks.executeLeverage.mockClear();

			mocks.activeAssetData = { coin: "ETH", user: USER, leverage: { type: from, value: 30 } };
			mocks.activeAssetReceivedAt = Date.now();
			renderHook();
			expect(currentHook()).toMatchObject({ committedLeverage: null, displayLeverage: 30 });

			await act(async () => {
				await expect(currentHook().switchMarginMode(to)).rejects.toThrow("Leverage changed before margin mode update");
			});
			expect(mocks.executeLeverage).not.toHaveBeenCalled();
			expect(mocks.setStoredMarginMode).not.toHaveBeenCalledWith(to);

			setActiveAsset("ETH", from, 40);
			renderHook();
			await act(async () => currentHook().switchMarginMode(to));
			expect(mocks.executeLeverage.mock.calls).toEqual([[{ asset: 1, isCross: to === "cross", leverage: 40 }]]);
		});

		it.each(MODES)("keeps the exchange's mode when a %s snapshot is behind its %s", async (shown, actual) => {
			setActiveAsset("ETH", shown, 20);
			renderHook();
			mocks.appliedLeverage = { type: actual, value: 20 };

			await act(async () => {
				await expect(currentHook().applyMarginAndLeverage(shown, 5)).rejects.toThrow(
					"Margin mode changed before leverage update",
				);
			});
			act(() => currentHook().setPendingLeverage(7));
			await act(async () => {
				await expect(currentHook().confirmLeverage()).rejects.toThrow("Margin mode changed before leverage update");
			});
			expect(mocks.executeLeverage).not.toHaveBeenCalled();
		});

		it("is checked for the market the change was confirmed in after a visit to another one", async () => {
			const queue = holdQueue();
			renderHook();
			let update!: Promise<void>;
			act(() => {
				update = currentHook().switchMarginMode("isolated");
			});
			await queue.started;
			const eth = mocks.activeAssetData;
			mocks.market = { ...corePerp(), name: "BTC", assetId: 0 };
			setActiveAsset("BTC", "cross", 5);
			renderHook();
			mocks.market = corePerp();
			mocks.activeAssetData = eth;
			mocks.appliedLeverage = { type: "cross", value: 15 };
			renderHook();
			queue.release();
			await act(async () => {
				await expect(update).rejects.toThrow("Leverage changed before margin mode update");
			});
			expect(mocks.readActiveAsset.mock.calls.map(([params]) => params)).toEqual([{ user: USER, coin: "ETH" }]);
			expect(mocks.executeLeverage).not.toHaveBeenCalled();
		});

		it("is not checked when the user sets both, or where only one mode exists", async () => {
			renderHook();
			mocks.appliedLeverage = { type: "cross", value: 15 };
			await act(async () => currentHook().applyMarginAndLeverage("isolated", 20));
			expect(mocks.executeLeverage).toHaveBeenCalledWith({ asset: 1, isCross: false, leverage: 20 });

			mocks.market = builderPerp();
			setActiveAsset("xyz:SMSN", "isolated", 4);
			renderHook();
			await act(async () => currentHook().applyMarginAndLeverage("isolated", 5));
			expect(mocks.executeLeverage).toHaveBeenLastCalledWith({ asset: 120_031, isCross: false, leverage: 5 });
			expect(mocks.readActiveAsset).not.toHaveBeenCalled();
		});

		it("cannot be relied on while a change that would set it otherwise has no answer", async () => {
			vi.useFakeTimers({ now: Date.now() });
			renderHook();
			mocks.executeLeverage.mockRejectedValueOnce(new Error("connection lost"));
			await act(async () => {
				await expect(currentHook().applyMarginAndLeverage("cross", 20)).rejects.toThrow("connection lost");
				await expect(currentHook().switchMarginMode("isolated")).rejects.toThrow(
					"Another action for this market is already in progress.",
				);
			});
			expect(mocks.readActiveAsset).toHaveBeenCalledOnce();
			expect(mocks.executeLeverage).toHaveBeenCalledOnce();

			await act(async () => currentHook().applyMarginAndLeverage("cross", 20));
			expect(mocks.executeLeverage).toHaveBeenCalledTimes(2);

			setActiveAsset("ETH", "cross", 20);
			vi.advanceTimersByTime(15_000);
			mocks.activeAssetReceivedAt = Date.now();
			mocks.positionReceivedAt = Date.now();
			renderHook();
			await act(async () => currentHook().switchMarginMode("isolated"));
			expect(mocks.executeLeverage).toHaveBeenLastCalledWith({ asset: 1, isCross: false, leverage: 20 });
		});

		it.each([
			["sends", 3_000],
			["does not send", 3_001],
			["does not send", -1],
		] as const)("%s the change when it was confirmed %d ms before signing", async (outcome, delay) => {
			vi.useFakeTimers({ now: Date.now() });
			renderHook();
			mocks.afterResentSettingCheck = async () => {
				vi.setSystemTime(Date.now() + delay);
				mocks.activeAssetReceivedAt = Date.now();
				mocks.positionReceivedAt = Date.now();
				renderHook();
			};
			const failure = await act(async () =>
				currentHook()
					.switchMarginMode("isolated")
					.then(
						() => null,
						(error: Error) => error.message,
					),
			);
			expect(failure).toBe(outcome === "sends" ? null : "Active asset data is unavailable");
			expect(mocks.executeLeverage).toHaveBeenCalledTimes(outcome === "sends" ? 1 : 0);
		});
	});
});
