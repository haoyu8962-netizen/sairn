import { msg } from "@lingui/core/macro";
import type { ActiveAssetDataWsEvent } from "@nktkas/hyperliquid";
import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_MAX_LEVERAGE } from "@/config/trade";
import { getPositionDex } from "@/domain/market";
import {
	canRemoveIsolatedMargin as getCanRemoveIsolatedMargin,
	getPerpMarginConstraint,
} from "@/domain/trade/isolated-margin";
import type { AssetAvailabilityStatus } from "@/domain/trade/order/availability";
import {
	assertResentSettingCurrent,
	keepsResentSetting,
	type LeverageChangeIntent,
	RESENT_SETTING_MAX_AGE_MS,
} from "@/domain/trade/resent-margin-setting";
import { LocalizedActionError } from "@/lib/errors/localized-action-error";
import {
	type ExchangeParams,
	getMarketCapabilities,
	useExchange,
	useHyperliquid,
	useUserPositions,
} from "@/lib/hyperliquid";
import {
	beginLeverageChange,
	getUnansweredLeverageChange,
	type LeverageChangeHandle,
} from "@/lib/trade/leverage-change-tracker";
import { type MarginMode, readExactMarginSettings } from "@/lib/trade/margin-mode";
import { toNumber } from "@/lib/trade/numbers";
import { useGlobalSettingsActions, useMarginMode, useNetwork } from "@/stores/use-global-settings-store";
import { useActiveAssetData } from "./use-active-asset-data";

type OperationType = "leverage" | "mode" | null;
/** One confirmed change, kept apart from the displayed state, which a market or account switch clears. */
interface LeverageRequest {
	intent: LeverageChangeIntent;
	change: LeverageChangeHandle;
	/** When the exchange last confirmed the setting that is sent again unchanged, on both clocks. */
	confirmedAt: { wall: number; monotonic: number } | null;
}
type DisconnectedLeverageState = {
	transactionIdentity: string;
	value: number;
};
type PendingLeverageState = {
	transactionIdentity: string;
	value: number;
};
type CommittedLeverageSettings = {
	transactionIdentity: string;
	mode: MarginMode;
	leverage: number;
	/** The leverage the exchange applied; `leverage` follows a reduced market maximum, this never does. */
	appliedLeverage: number;
	observedSnapshot: ActiveAssetDataWsEvent | undefined;
	observedReceivedAt: number | undefined;
};

const ACTIVE_ASSET_DATA_MAX_AGE_MS = 20_000;
const USER_POSITION_MAX_AGE_MS = 60_000;
/** The trading client sends nothing else while it waits for this answer, cancels included, so the wait is short. */
const MARGIN_SETTINGS_REQUEST_TIMEOUT_MS = 5_000;

interface LeverageExecutionState {
	transactionIdentity: string;
	activeAssetSnapshot: ActiveAssetDataWsEvent | undefined;
	assetId: number | undefined;
	isPerpMarket: boolean;
	maxLeverage: number;
	isOnlyIsolated: boolean;
	allowsCrossMargin: boolean;
	activeAssetStateReady: boolean;
	activeAssetReceivedAt: number | undefined;
	marginMode: MarginMode;
	marginModeStateReady: boolean;
	positionStateReady: boolean;
	positionReceivedAt: number | undefined;
	hasPosition: boolean;
	currentLeverage: number;
	intent: LeverageChangeIntent | null;
}

function assertLeverageExecutionAllowed(params: ExchangeParams<"updateLeverage">, state: LeverageExecutionState): void {
	if (
		!state.isPerpMarket ||
		typeof state.assetId !== "number" ||
		typeof params.asset !== "number" ||
		!Number.isSafeInteger(state.assetId) ||
		!Number.isSafeInteger(params.asset) ||
		params.asset !== state.assetId
	) {
		throw new LocalizedActionError(msg`Leverage request no longer matches the selected market`);
	}

	if (
		typeof params.leverage !== "number" ||
		!Number.isSafeInteger(params.leverage) ||
		!Number.isFinite(state.maxLeverage) ||
		state.maxLeverage < 1 ||
		params.leverage < 1 ||
		params.leverage > state.maxLeverage
	) {
		throw new LocalizedActionError(msg`Invalid leverage`);
	}

	if (typeof params.isCross !== "boolean") {
		throw new LocalizedActionError(msg`Invalid margin mode`);
	}

	if (state.intent !== null) {
		if (params.isCross !== (state.intent.mode === "cross") || params.leverage !== state.intent.leverage) {
			throw new LocalizedActionError(msg`Leverage request no longer matches the confirmed settings`);
		}
		if (state.intent.kind === "leverage" && state.marginMode !== state.intent.mode) {
			throw new LocalizedActionError(msg`Margin mode changed before leverage update`);
		}
		if (state.intent.kind === "mode" && state.currentLeverage !== state.intent.leverage) {
			throw new LocalizedActionError(msg`Leverage changed before margin mode update`);
		}
	}

	if (params.isCross && (state.isOnlyIsolated || !state.allowsCrossMargin)) {
		throw new LocalizedActionError(msg`This market only supports isolated margin mode`);
	}

	if (!state.isOnlyIsolated && !state.marginModeStateReady) {
		throw new LocalizedActionError(msg`Margin mode data is unavailable`);
	}

	if (!state.activeAssetStateReady) {
		throw new LocalizedActionError(msg`Active asset data is unavailable`);
	}
	const activeAssetAge =
		state.activeAssetReceivedAt === undefined ? Number.POSITIVE_INFINITY : Date.now() - state.activeAssetReceivedAt;
	if (activeAssetAge < 0 || activeAssetAge > ACTIVE_ASSET_DATA_MAX_AGE_MS) {
		throw new LocalizedActionError(msg`Active asset data is unavailable`);
	}

	if (!params.isCross && state.marginMode === "cross") {
		const positionAge =
			state.positionReceivedAt === undefined ? Number.POSITIVE_INFINITY : Date.now() - state.positionReceivedAt;
		if (!state.positionStateReady || positionAge < 0 || positionAge > USER_POSITION_MAX_AGE_MS) {
			throw new LocalizedActionError(msg`Position data is unavailable`);
		}
		if (state.hasPosition) throw new LocalizedActionError(msg`Cannot switch to isolated mode with an open position`);
	}
}

interface UseAssetLeverageReturn {
	transactionIdentity: string;
	currentLeverage: number;
	pendingLeverage: number | null;
	committedLeverage: number | null;
	hasAccountLeverageSettings: boolean;
	maxLeverage: number;
	displayLeverage: number;
	isDirty: boolean;
	isConnected: boolean;
	setPendingLeverage: (value: number, followsAccount?: boolean) => void;
	confirmLeverage: () => Promise<void>;
	resetPending: () => void;
	/** Max trade sizes in base token: [buy, sell]. */
	maxTradeSzs: [number, number] | null;
	/** Exact protocol max trade sizes in base token: [buy, sell]. */
	maxTradeSzsRaw: [string, string] | null;
	/** Available to trade in quote token: [buy, sell]. */
	availableToTrade: readonly [buy: string, sell: string] | null;
	isUpdating: boolean;
	updateError: Error | null;
	subscriptionStatus: AssetAvailabilityStatus;
	subscriptionReceivedAt: number | undefined;
	/** The exchange's own settings from the subscription, without local drafts, commits or fallbacks. */
	onChainLeverageSettings: {
		changeKey: string;
		accountAddress: string | undefined;
		assetId: number | undefined;
		leverage: number | null;
		marginMode: MarginMode | null;
	};
	marginMode: MarginMode;
	hasPosition: boolean;
	positionStateReady: boolean;
	switchMarginMode: (mode: MarginMode) => Promise<void>;
	applyMarginAndLeverage: (mode: MarginMode, leverageValue: number) => Promise<number | null>;
	isSwitchingMode: boolean;
	switchModeError: Error | null;
	isOnlyIsolated: boolean;
	allowsCrossMargin: boolean;
	allowsIsolatedMarginRemoval: boolean;
}

function getDefaultLeverage(maxLeverage: number): number {
	return Math.min(10, maxLeverage);
}

function normalizeLeverage(value: number, maxLeverage: number): number {
	const normalizedMax = Number.isFinite(maxLeverage) ? Math.max(1, Math.floor(maxLeverage)) : 1;
	return Math.max(1, Math.min(Math.round(value), normalizedMax));
}

function leverageUpdateInProgressError(): Error {
	return new LocalizedActionError(msg`Another action for this market is already in progress.`);
}

/** The exchange sets mode and leverage together, so a mode switch resends the account's leverage or is not sent. */
function assertModeSwitchKeepsLeverage(accountLeverage: number, maxLeverage: number): void {
	if (accountLeverage > maxLeverage) throw new LocalizedActionError(msg`Invalid leverage`);
}

/** The system clock can be moved and the monotonic one stops while the device sleeps, so both must agree it is recent. */
function assertResentSettingAge(confirmedAt: LeverageRequest["confirmedAt"]): void {
	if (confirmedAt === null) return;
	const wallAge = Date.now() - confirmedAt.wall;
	if (wallAge < 0 || Math.max(wallAge, performance.now() - confirmedAt.monotonic) > RESENT_SETTING_MAX_AGE_MS) {
		throw new LocalizedActionError(msg`Active asset data is unavailable`);
	}
}

function getLeverageExecutionIntentKind(modeChanged: boolean, leverageChanged: boolean): LeverageChangeIntent["kind"] {
	if (!modeChanged) return "leverage";
	if (leverageChanged) return "modeAndLeverage";
	return "mode";
}

export function useAssetLeverage(layout: "desktop" | "mobile" = "desktop"): UseAssetLeverageReturn {
	const {
		accountAddress,
		data: currentActiveAssetData,
		isConnected,
		market,
		receivedAt: subscriptionReceivedAt,
		status: subscriptionStatus,
	} = useActiveAssetData();

	const { info } = useHyperliquid();
	const storedMarginMode = useMarginMode();
	const network = useNetwork();
	const { setMarginMode: setStoredMarginMode } = useGlobalSettingsActions();

	const capabilities = getMarketCapabilities(market);
	const { isOnlyIsolated, allowsCrossMargin } = capabilities;
	const isPerpMarket = market?.kind === "perp" || market?.kind === "builderPerp";
	const marginConstraint = isPerpMarket ? getPerpMarginConstraint(market) : undefined;
	const allowsIsolatedMarginRemoval = getCanRemoveIsolatedMargin(marginConstraint);

	const maxLeverage = market?.kind === "spot" ? 1 : (market?.maxLeverage ?? DEFAULT_MAX_LEVERAGE);
	const baseToken = market ? market.name : undefined;
	const assetId = market?.assetId;

	const userPositions = useUserPositions();

	const operationTypeRef = useRef<OperationType>(null);
	const executionIntentRef = useRef<LeverageChangeIntent | null>(null);
	const requestInFlightRef = useRef(false);
	const leverageRequestRef = useRef<LeverageRequest | null>(null);
	const [pendingLeverageState, setPendingLeverageState] = useState<PendingLeverageState | null>(null);
	const [committedLeverageSettingsState, setCommittedLeverageSettingsState] =
		useState<CommittedLeverageSettings | null>(null);
	const [disconnectedLeverageState, setDisconnectedLeverageState] = useState<DisconnectedLeverageState | null>(null);

	const exactOnChainSettings = readExactMarginSettings(currentActiveAssetData?.leverage);
	const onChainMarginMode = exactOnChainSettings.marginMode;
	const onChainLeverage = isOnlyIsolated
		? (currentActiveAssetData?.leverage?.value ?? null)
		: exactOnChainSettings.leverage;

	function computeAuthoritativeMarginMode(): MarginMode {
		if (isOnlyIsolated) {
			return "isolated";
		}
		if (isConnected && onChainMarginMode !== null) {
			return onChainMarginMode;
		}
		return storedMarginMode;
	}
	const authoritativeMarginMode = computeAuthoritativeMarginMode();
	const activeAssetStateReady = !isConnected || subscriptionStatus === "success";
	const marginModeStateReady =
		isOnlyIsolated || !isConnected || (subscriptionStatus === "success" && onChainMarginMode !== null);

	const positionDex = market ? getPositionDex(market) : undefined;
	const hasPosition = baseToken ? userPositions.getPosition(baseToken, positionDex) !== null : false;
	const positionStateReady =
		!isConnected || (!userPositions.isLoading && !userPositions.hasError && !userPositions.isStale);
	const transactionIdentity = [
		network,
		accountAddress?.toLowerCase() ?? (isConnected ? "connected" : "disconnected"),
		market?.kind ?? "unknown",
		assetId ?? "unknown",
		baseToken ?? "unknown",
	].join(":");

	const disconnectedLeverage =
		disconnectedLeverageState?.transactionIdentity === transactionIdentity
			? normalizeLeverage(disconnectedLeverageState.value, maxLeverage)
			: null;

	function computeAuthoritativeLeverage(): number {
		if (isConnected && onChainLeverage !== null) {
			return onChainLeverage;
		}
		if (disconnectedLeverage !== null) {
			return disconnectedLeverage;
		}
		return getDefaultLeverage(maxLeverage);
	}
	const currentLeverage = computeAuthoritativeLeverage();
	const committedLeverageSettings =
		committedLeverageSettingsState?.transactionIdentity === transactionIdentity
			? {
					...committedLeverageSettingsState,
					leverage: normalizeLeverage(committedLeverageSettingsState.leverage, maxLeverage),
				}
			: null;
	const committedLeverage = committedLeverageSettings?.leverage ?? null;
	const marginMode = committedLeverageSettings?.mode ?? authoritativeMarginMode;
	const effectiveLeverage = committedLeverage ?? currentLeverage;
	const accountLeverage = committedLeverageSettings?.appliedLeverage ?? currentLeverage;
	const hasAccountLeverageSettings = subscriptionStatus === "success" && onChainLeverage !== null;
	// An unavailable account snapshot can yield the same 10x fallback as the user's draft.
	const draftBaseline =
		layout === "mobile" && isConnected && !hasAccountLeverageSettings ? committedLeverage : effectiveLeverage;
	const normalizedPendingLeverage =
		pendingLeverageState?.transactionIdentity === transactionIdentity
			? normalizeLeverage(pendingLeverageState.value, maxLeverage)
			: null;
	const pendingLeverage = normalizedPendingLeverage === draftBaseline ? null : normalizedPendingLeverage;
	const leverageExecutionStateRef = useRef<LeverageExecutionState>({
		transactionIdentity,
		activeAssetSnapshot: currentActiveAssetData,
		assetId,
		isPerpMarket,
		maxLeverage,
		isOnlyIsolated,
		allowsCrossMargin,
		activeAssetStateReady,
		activeAssetReceivedAt: subscriptionReceivedAt,
		marginMode,
		marginModeStateReady,
		positionStateReady,
		positionReceivedAt: userPositions.receivedAt,
		hasPosition,
		currentLeverage: accountLeverage,
		intent: executionIntentRef.current,
	});
	// Update during render so a queued mutation cannot observe the previous render's market or position state.
	leverageExecutionStateRef.current = {
		transactionIdentity,
		activeAssetSnapshot: currentActiveAssetData,
		assetId,
		isPerpMarket,
		maxLeverage,
		isOnlyIsolated,
		allowsCrossMargin,
		activeAssetStateReady,
		activeAssetReceivedAt: subscriptionReceivedAt,
		marginMode,
		marginModeStateReady,
		positionStateReady,
		positionReceivedAt: userPositions.receivedAt,
		hasPosition,
		currentLeverage: accountLeverage,
		intent: executionIntentRef.current,
	};

	/** Runs once the change leaves the queue: this page's own view of the settings may be behind the exchange's. */
	async function confirmResentSetting() {
		const request = leverageRequestRef.current;
		if (!request || request.intent.kind === "modeAndLeverage" || isOnlyIsolated) return;
		const { intent } = request;
		const unanswered = getUnansweredLeverageChange(transactionIdentity, (settings) =>
			keepsResentSetting(intent, settings),
		);
		if (unanswered === "lost") {
			throw new LocalizedActionError(
				msg`The result of an earlier leverage or margin mode change is unknown. Reload the page, then try again.`,
			);
		}
		if (unanswered === "pending") throw leverageUpdateInProgressError();
		const target = { accountAddress: accountAddress ?? "", coin: baseToken ?? "" };
		const answer = await info
			.activeAssetData(
				{ user: target.accountAddress as `0x${string}`, coin: target.coin },
				AbortSignal.timeout(MARGIN_SETTINGS_REQUEST_TIMEOUT_MS),
			)
			.catch(() => null);
		assertResentSettingCurrent(intent, answer, target);
		request.confirmedAt = { wall: Date.now(), monotonic: performance.now() };
	}

	const {
		mutateAsync: updateLeverage,
		isPending,
		error,
		reset: resetMutation,
	} = useExchange("updateLeverage", {
		executionGuard: (params) => {
			assertLeverageExecutionAllowed(params, {
				...leverageExecutionStateRef.current,
				intent: executionIntentRef.current,
			});
			assertResentSettingAge(leverageRequestRef.current?.confirmedAt ?? null);
		},
		preExecutionGuard: confirmResentSetting,
		signatureGuard: () => assertResentSettingAge(leverageRequestRef.current?.confirmedAt ?? null),
		onRequestSend: (_params, request) => leverageRequestRef.current?.change.markSent(request),
	});

	const sendLeverageUpdate = useCallback(
		async (asset: number, intent: LeverageChangeIntent) => {
			const change = beginLeverageChange(transactionIdentity, intent);
			leverageRequestRef.current = { intent, change, confirmedAt: null };
			try {
				await updateLeverage({ asset, isCross: intent.mode === "cross", leverage: intent.leverage });
				change.succeed();
			} catch (error) {
				change.fail(error);
				throw error;
			} finally {
				leverageRequestRef.current = null;
			}
		},
		[transactionIdentity, updateLeverage],
	);

	const displayLeverage = pendingLeverage ?? effectiveLeverage;
	const isDirty = pendingLeverage !== null;

	useEffect(() => {
		setDisconnectedLeverageState((previous) => {
			if (previous?.transactionIdentity !== transactionIdentity) return previous;
			const normalizedValue = normalizeLeverage(previous.value, maxLeverage);
			return normalizedValue === previous.value ? previous : { ...previous, value: normalizedValue };
		});
		setCommittedLeverageSettingsState((previous) => {
			if (previous?.transactionIdentity !== transactionIdentity) return previous;
			const normalizedLeverage = normalizeLeverage(previous.leverage, maxLeverage);
			return normalizedLeverage === previous.leverage ? previous : { ...previous, leverage: normalizedLeverage };
		});
		setPendingLeverageState((previous) => {
			if (previous?.transactionIdentity !== transactionIdentity) return previous;
			const normalizedValue = normalizeLeverage(previous.value, maxLeverage);
			if (normalizedValue === draftBaseline) return null;
			return normalizedValue === previous.value ? previous : { ...previous, value: normalizedValue };
		});
	}, [draftBaseline, maxLeverage, transactionIdentity]);

	useEffect(() => {
		const committedSettings = committedLeverageSettingsState;
		if (
			committedSettings?.transactionIdentity !== transactionIdentity ||
			subscriptionStatus !== "success" ||
			onChainLeverage === null
		)
			return;
		const subscribedMode = isOnlyIsolated ? "isolated" : onChainMarginMode;
		const subscriptionMatches =
			committedSettings.appliedLeverage === onChainLeverage && committedSettings.mode === subscribedMode;
		const hasDifferentReceipt =
			subscriptionReceivedAt !== undefined &&
			(committedSettings.observedReceivedAt === undefined ||
				subscriptionReceivedAt !== committedSettings.observedReceivedAt);
		const hasSuccessorSnapshot = currentActiveAssetData !== committedSettings.observedSnapshot || hasDifferentReceipt;
		if (!subscriptionMatches && !hasSuccessorSnapshot) return;
		setCommittedLeverageSettingsState((current) => (current === committedSettings ? null : current));
	}, [
		committedLeverageSettingsState,
		currentActiveAssetData,
		isOnlyIsolated,
		onChainLeverage,
		onChainMarginMode,
		subscriptionReceivedAt,
		subscriptionStatus,
		transactionIdentity,
	]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: transaction identity is the external session boundary
	useEffect(() => {
		setPendingLeverageState(null);
		setCommittedLeverageSettingsState(null);
		setDisconnectedLeverageState(null);
		operationTypeRef.current = null;
		executionIntentRef.current = null;
		resetMutation();
	}, [transactionIdentity, resetMutation]);

	const setPendingLeverage = useCallback(
		(value: number, followsAccount = false) => {
			if (!Number.isFinite(value)) return;
			const clamped = normalizeLeverage(value, maxLeverage);
			if (!isConnected) {
				setDisconnectedLeverageState({ transactionIdentity, value: clamped });
				setPendingLeverageState(null);
				return;
			}
			if (followsAccount || clamped === draftBaseline) {
				setPendingLeverageState(null);
			} else {
				setPendingLeverageState({ transactionIdentity, value: clamped });
			}
		},
		[draftBaseline, isConnected, maxLeverage, transactionIdentity],
	);

	const resetPending = useCallback(() => {
		if (requestInFlightRef.current) return;
		setPendingLeverageState(null);
		operationTypeRef.current = null;
		executionIntentRef.current = null;
		resetMutation();
	}, [resetMutation]);

	async function confirmLeverage() {
		if (!isPerpMarket || pendingLeverage === null || typeof assetId !== "number") {
			return;
		}
		if (requestInFlightRef.current) throw leverageUpdateInProgressError();

		operationTypeRef.current = "leverage";
		const intent: LeverageChangeIntent = { kind: "leverage", mode: marginMode, leverage: pendingLeverage };
		executionIntentRef.current = intent;
		const requestIdentity = transactionIdentity;
		requestInFlightRef.current = true;
		try {
			await sendLeverageUpdate(assetId, intent);

			if (leverageExecutionStateRef.current.transactionIdentity !== requestIdentity) return;
			setCommittedLeverageSettingsState({
				transactionIdentity: requestIdentity,
				mode: marginMode,
				leverage: pendingLeverage,
				appliedLeverage: pendingLeverage,
				observedSnapshot: leverageExecutionStateRef.current.activeAssetSnapshot,
				observedReceivedAt: leverageExecutionStateRef.current.activeAssetReceivedAt,
			});
			setPendingLeverageState(null);
		} finally {
			requestInFlightRef.current = false;
		}
	}

	async function switchMarginMode(mode: MarginMode) {
		if (!isPerpMarket || typeof assetId !== "number") return;
		if (requestInFlightRef.current) throw leverageUpdateInProgressError();

		if (isOnlyIsolated && mode === "cross") {
			throw new LocalizedActionError(msg`This market only supports isolated margin mode`);
		}

		if (!isConnected) {
			setStoredMarginMode(mode);
			return;
		}

		if (mode === "isolated" && marginMode === "cross") {
			if (!positionStateReady) throw new LocalizedActionError(msg`Position data is unavailable`);
			if (hasPosition) throw new LocalizedActionError(msg`Cannot switch to isolated mode with an open position`);
		}

		assertModeSwitchKeepsLeverage(accountLeverage, maxLeverage);

		operationTypeRef.current = "mode";
		const intent: LeverageChangeIntent = { kind: "mode", mode, leverage: accountLeverage };
		executionIntentRef.current = intent;
		const requestIdentity = transactionIdentity;
		requestInFlightRef.current = true;
		try {
			await sendLeverageUpdate(assetId, intent);

			if (leverageExecutionStateRef.current.transactionIdentity !== requestIdentity) return;
			setStoredMarginMode(mode);
			setCommittedLeverageSettingsState({
				transactionIdentity: requestIdentity,
				mode,
				leverage: accountLeverage,
				appliedLeverage: accountLeverage,
				observedSnapshot: leverageExecutionStateRef.current.activeAssetSnapshot,
				observedReceivedAt: leverageExecutionStateRef.current.activeAssetReceivedAt,
			});
		} finally {
			requestInFlightRef.current = false;
		}
	}

	const applyMarginAndLeverage = useCallback(
		async (mode: MarginMode, leverageValue: number) => {
			if (!isPerpMarket || typeof assetId !== "number") return null;
			if (!Number.isFinite(leverageValue)) throw new LocalizedActionError(msg`Invalid leverage`);
			if (requestInFlightRef.current) throw leverageUpdateInProgressError();

			const clamped = normalizeLeverage(leverageValue, maxLeverage);
			const modeChanged = mode !== marginMode;
			const leverageChanged = leverageValue !== effectiveLeverage && clamped !== effectiveLeverage;
			if (!modeChanged && !leverageChanged) {
				setPendingLeverageState(null);
				return null;
			}

			if (isOnlyIsolated && mode === "cross") {
				throw new LocalizedActionError(msg`This market only supports isolated margin mode`);
			}

			if (!isConnected) {
				setStoredMarginMode(mode);
				setDisconnectedLeverageState({ transactionIdentity, value: clamped });
				setPendingLeverageState(null);
				return clamped;
			}

			if (mode === "isolated" && marginMode === "cross") {
				if (!positionStateReady) throw new LocalizedActionError(msg`Position data is unavailable`);
				if (hasPosition) throw new LocalizedActionError(msg`Cannot switch to isolated mode with an open position`);
			}

			if (!leverageChanged) assertModeSwitchKeepsLeverage(accountLeverage, maxLeverage);
			const nextLeverage = leverageChanged ? clamped : accountLeverage;
			const intentKind = getLeverageExecutionIntentKind(modeChanged, leverageChanged);
			operationTypeRef.current = intentKind === "leverage" ? "leverage" : "mode";
			const intent: LeverageChangeIntent = { kind: intentKind, mode, leverage: nextLeverage };
			executionIntentRef.current = intent;
			const requestIdentity = transactionIdentity;
			requestInFlightRef.current = true;
			try {
				await sendLeverageUpdate(assetId, intent);

				if (leverageExecutionStateRef.current.transactionIdentity !== requestIdentity) return null;
				setStoredMarginMode(mode);
				setCommittedLeverageSettingsState({
					transactionIdentity: requestIdentity,
					mode,
					leverage: nextLeverage,
					appliedLeverage: nextLeverage,
					observedSnapshot: leverageExecutionStateRef.current.activeAssetSnapshot,
					observedReceivedAt: leverageExecutionStateRef.current.activeAssetReceivedAt,
				});
				setPendingLeverageState(null);
				return nextLeverage;
			} finally {
				requestInFlightRef.current = false;
			}
		},
		[
			accountLeverage,
			assetId,
			effectiveLeverage,
			hasPosition,
			isConnected,
			isOnlyIsolated,
			isPerpMarket,
			marginMode,
			maxLeverage,
			positionStateReady,
			setStoredMarginMode,
			sendLeverageUpdate,
			transactionIdentity,
		],
	);

	function computeMaxTradeSzs(): [number, number] | null {
		const raw = currentActiveAssetData?.maxTradeSzs;
		if (!raw) return null;
		const buy = toNumber(raw[0]);
		const sell = toNumber(raw[1]);
		return buy !== null && sell !== null ? [buy, sell] : null;
	}
	const maxTradeSzs = computeMaxTradeSzs();
	const rawMaxTradeSzs = currentActiveAssetData?.maxTradeSzs;
	const maxTradeSzsRaw: [string, string] | null =
		maxTradeSzs && rawMaxTradeSzs ? [String(rawMaxTradeSzs[0]), String(rawMaxTradeSzs[1])] : null;

	const rawAvailableToTrade = currentActiveAssetData?.availableToTrade;
	const availableToTrade =
		rawAvailableToTrade && toNumber(rawAvailableToTrade[0]) !== null && toNumber(rawAvailableToTrade[1]) !== null
			? rawAvailableToTrade
			: null;

	const isUpdating = isPending && operationTypeRef.current === "leverage";
	const isSwitchingMode = isPending && operationTypeRef.current === "mode";
	const updateError = error && operationTypeRef.current === "leverage" ? (error as Error) : null;
	const switchModeError = error && operationTypeRef.current === "mode" ? (error as Error) : null;

	return {
		transactionIdentity,
		currentLeverage,
		pendingLeverage,
		committedLeverage,
		hasAccountLeverageSettings,
		maxLeverage,
		displayLeverage,
		isDirty,
		isConnected,
		setPendingLeverage,
		confirmLeverage,
		resetPending,
		maxTradeSzs,
		maxTradeSzsRaw,
		availableToTrade,
		isUpdating,
		updateError,
		subscriptionStatus,
		subscriptionReceivedAt,
		onChainLeverageSettings: {
			changeKey: transactionIdentity,
			accountAddress,
			assetId,
			...exactOnChainSettings,
		},
		marginMode,
		hasPosition,
		positionStateReady,
		switchMarginMode,
		applyMarginAndLeverage,
		isSwitchingMode,
		switchModeError,
		isOnlyIsolated,
		allowsCrossMargin,
		allowsIsolatedMarginRemoval,
	};
}
