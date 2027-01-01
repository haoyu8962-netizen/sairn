import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { WarningIcon } from "@phosphor-icons/react";
import { getOffTickPriceExample } from "@sairn/hl-core/rounding";
import {
	assertExchangeSigningDeadline,
	startExchangeActionDeadline,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import { Button, Checkbox, ModalContent, ModalFooter, ModalHeader, ModalTitle } from "@sairn/ui";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { DataPendingState } from "@/components/ui/data-pending-state";
import { FieldLabel } from "@/components/ui/field-label";
import { InfoRow } from "@/components/ui/info-row";
import { NumberInput } from "@/components/ui/number-input";
import { HL_ALL_DEXS } from "@/config/app";
import { getMarketQuoteToken } from "@/domain/trade/balances";
import { isLiveMarkPriceReady } from "@/domain/trade/market-price";
import {
	buildPositionTpSlUpdatePlan,
	hasPositionTpSlTriggerMutation,
	type PositionTpSlExecutionMode,
} from "@/domain/trade/order-intent";
import { doesOrderBatchMatchRiskContext } from "@/domain/trade/order-risk-context";
import {
	createClientOrderId,
	isAmbiguousExchangeRequestError,
	isApiOrderResponseError,
	isOrderBatchResolutionError,
	resolveOrderBatchResponse,
} from "@/domain/trade/order-tracking";
import { formatPriceForInput } from "@/domain/trade/orders";
import { getPositionTpSlSizeForPercent, getPositionTpSlSizePercent } from "@/domain/trade/position-tpsl-size";
import { shouldWarnPositionTpSlSlippage } from "@/domain/trade/position-tpsl-slippage";
import { useMaxMarketOrderNotionals } from "@/hooks/trade/use-max-market-order-notionals";
import { useTrackedOrder } from "@/hooks/trade/use-tracked-order";
import { useLingeringValue } from "@/hooks/use-lingering-value";
import { useIsMobile } from "@/hooks/use-mobile";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import {
	type ActionFailure,
	type ExchangeActionFailure,
	exchangeActionFailure,
	isExchangeRequestNotSentError,
} from "@/lib/errors/action-error";
import type { ExchangeErrorEntry } from "@/lib/errors/exchange-error-text";
import { szDecimalsToPriceDecimals, useNumberFormat } from "@/lib/format";
import {
	type ExchangeParams,
	type Position,
	useExchange,
	useHyperliquid,
	useMarkets,
	useMarketsInfo,
	useSubscription,
	useUserPositions,
} from "@/lib/hyperliquid";
import { formatCollateralAmount, getCollateralPriceStyle, getCollateralSymbol } from "@/lib/trade/collateral-amount";
import { toBig } from "@/lib/trade/numbers";
import {
	areTpSlOrderInfosEqual,
	buildTpSlOrdersByCoin,
	type OpenOrder,
	type TpSlOrderInfo,
} from "@/lib/trade/open-orders";
import {
	getOrderAssetReservationState,
	reserveOrderAssets,
	runWithAvailableOrderAssetLocks,
} from "@/lib/trade/order-asset-lock";
import { tpSlReplacementNotPlacedMessage } from "@/lib/trade/order-reconciliation-feedback";
import {
	getOrderSubmissionFeedback,
	type OrderSubmissionFeedback,
	orderSubmissionFeedbackCause,
} from "@/lib/trade/order-submission-feedback";
import {
	calculateEstimatedPnlExact,
	calculateRoeMagnitudeFromPriceExact,
	calculateSlPriceFromRoe,
	calculateTargetPriceFromPnl,
	calculateTpPriceFromRoe,
	validatePositionSlPrice,
	validateSlPrice,
	validateTpPrice,
} from "@/lib/trade/tpsl";
import { classifyTradingActionError } from "@/lib/trade/trading-action-failure";
import { isReservedByActiveTwap } from "@/lib/trade/twap-order-asset-reservation";
import { getValueColorClass } from "@/lib/ui/value-color";
import { addOrderQueueItem, type OrderQueueItem, updateOrderQueueItem } from "@/stores/use-order-queue-store";
import type { PositionTpSlSession } from "@/stores/use-position-dialog-store";
import { AssetDisplay } from "../components/asset-display";
import { SizePercentInput } from "../components/size-percent-input";
import { TradeSizeSlider } from "../components/trade-size-slider";
import { TradingActionButton } from "../components/trading-action-button";
import { TpSlSection } from "../tradebox/tp-sl-section";
import type { TpSlPositionTarget } from "./position-dialog-types";
import { PositionRiskDialogShell } from "./position-risk-dialog-ui";

interface Props {
	session: PositionTpSlSession | null;
	onSessionEnd: (sessionId: string) => void;
	onSessionSubmit?: (sessionId: string) => void;
}

const DIALOG_EXIT_MS = 250;

export function PositionTpSlModal({ session, onSessionEnd, onSessionSubmit }: Props) {
	const isMobile = useIsMobile();
	const displayedSession = useLingeringValue(session, DIALOG_EXIT_MS);
	if (!displayedSession) return null;
	return (
		<PositionTpSlModalBody
			key={displayedSession.sessionId}
			open={session?.sessionId === displayedSession.sessionId}
			position={displayedSession.position}
			isMobile={isMobile}
			onOpenChange={(open) => {
				if (!open) onSessionEnd(displayedSession.sessionId);
			}}
			onSubmitStart={() => onSessionSubmit?.(displayedSession.sessionId)}
		/>
	);
}

interface BodyProps {
	open: boolean;
	position: TpSlPositionTarget;
	isMobile: boolean;
	onOpenChange: (open: boolean) => void;
	onSubmitStart: () => void;
}

interface PositionTpSlSessionIdentity {
	owner: string;
	env: "Mainnet" | "Testnet";
}

interface PositionTpSlLiveExecutionContext {
	clientKey: string;
	env: "Mainnet" | "Testnet";
	walletOwner: string | null;
	markPx: string | null;
	markCoin: string | undefined;
	markStatus: "idle" | "subscribing" | "active" | "error";
	markIsStale: boolean;
	markReceivedAt: number | undefined;
	hasMarkSnapshot: boolean;
	markets: ReturnType<typeof useMarkets>;
	userPositions: ReturnType<typeof useUserPositions>;
	openOrdersStatus: "idle" | "subscribing" | "active" | "error";
	openOrdersIsStale: boolean;
	hasOpenOrdersSnapshot: boolean;
	openOrders: readonly OpenOrder[];
}

type PositionTpSlSubmitError =
	| OrderSubmissionFeedback
	| ActionFailure
	| { kind: "blocked" }
	| { kind: "coordination-unavailable" }
	| { kind: "failed" }
	| { kind: "market-context-mismatch" }
	| { kind: "reconciling" }
	| { kind: "trading-data-changed" };

type PositionTpSlCancelResolution =
	| { status: "accepted"; errors: ExchangeErrorEntry[] }
	| { status: "partial"; errors: ExchangeErrorEntry[] }
	| { status: "rejected"; errors: ExchangeErrorEntry[] };

class PositionTpSlMutationResponseError extends Error {
	readonly uncertain: boolean;
	readonly failure: ExchangeActionFailure | null;

	constructor(failure: ExchangeActionFailure | null, uncertain: boolean) {
		super(failure?.entries.map((entry) => entry.text).join("; ") ?? "");
		this.name = "PositionTpSlMutationResponseError";
		this.failure = failure;
		this.uncertain = uncertain;
	}
}

class PositionTpSlFreshStateError extends Error {
	constructor() {
		super("Trading data changed while this dialog was open. Close and reopen it before submitting.");
		this.name = "PositionTpSlFreshStateError";
	}
}

class PositionTpSlExecutionContextError extends Error {
	constructor(readonly reason: "market-context-mismatch" | "trading-data-changed") {
		super(
			reason === "market-context-mismatch"
				? "Order market context does not match the submitted asset."
				: "Trading data changed while this dialog was open. Close and reopen it before submitting.",
		);
		this.name = "PositionTpSlExecutionContextError";
	}
}

class PositionTpSlReplacementDeadlineError extends Error {
	constructor() {
		super();
		this.name = "PositionTpSlReplacementDeadlineError";
	}
}

function applyCompletedTpSlCancels(
	snapshot: TpSlOrderInfo | undefined,
	cancels: readonly ExchangeParams<"cancel">["cancels"][number][],
): TpSlOrderInfo | undefined | null {
	let next = snapshot ? { ...snapshot } : undefined;
	for (const cancel of cancels) {
		if (next?.tpOrderId === cancel.o) {
			const {
				tpPrice: _tpPrice,
				tpOrderId: _tpOrderId,
				tpSize: _tpSize,
				tpIsMarket: _tpIsMarket,
				tpLimitPrice: _tpLimitPrice,
				tpSide: _tpSide,
				...rest
			} = next;
			next = Object.keys(rest).length > 0 ? rest : undefined;
		} else if (next?.slOrderId === cancel.o) {
			const {
				slPrice: _slPrice,
				slOrderId: _slOrderId,
				slSize: _slSize,
				slIsMarket: _slIsMarket,
				slLimitPrice: _slLimitPrice,
				slSide: _slSide,
				...rest
			} = next;
			next = Object.keys(rest).length > 0 ? rest : undefined;
		} else {
			return null;
		}
	}
	return next;
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function getCancelStatusError(status: unknown): string | null {
	return isUnknownRecord(status) && typeof status.error === "string" ? status.error : null;
}

function resolvePositionTpSlCancelResponse(
	response: unknown,
	expectedCount: number,
): PositionTpSlCancelResolution | null {
	if (!Number.isSafeInteger(expectedCount) || expectedCount <= 0 || !isUnknownRecord(response)) return null;
	if (response.status === "err" && typeof response.response === "string") {
		return { status: "rejected", errors: [{ text: response.response }] };
	}
	if (response.status !== "ok" || !isUnknownRecord(response.response) || response.response.type !== "cancel") {
		return null;
	}
	const data = response.response.data;
	if (!isUnknownRecord(data) || !Array.isArray(data.statuses)) return null;
	const statuses = data.statuses;
	if (statuses.length === 1 && expectedCount > 1) {
		const error = getCancelStatusError(statuses[0]);
		return error ? { status: "rejected", errors: [{ text: error }] } : null;
	}
	if (statuses.length !== expectedCount) return null;

	const errors: ExchangeErrorEntry[] = [];
	let successCount = 0;
	for (let index = 0; index < statuses.length; index += 1) {
		const status = statuses[index];
		if (status === "success") {
			successCount += 1;
			continue;
		}
		const error = getCancelStatusError(status);
		if (!error) return null;
		errors.push({ index, text: error });
	}
	if (successCount === expectedCount) return { status: "accepted", errors };
	if (successCount === 0) return { status: "rejected", errors };
	return { status: "partial", errors };
}

type PositionTpSlStatusScreen =
	| { kind: "pending"; loading: boolean }
	| { kind: "disconnected" }
	| { kind: "identity-changed" }
	| { kind: "no-position" };

interface PositionTpSlStatusScreenInput {
	holdsForm: boolean;
	hasHeldForm: boolean;
	pendingLoading: boolean;
	isConnected: boolean;
	hasAddress: boolean;
	identityMatches: boolean;
	hasLiveForm: boolean;
}

function getPositionTpSlStatusScreen(input: PositionTpSlStatusScreenInput): PositionTpSlStatusScreen | null {
	if (input.holdsForm) return input.hasHeldForm ? null : { kind: "pending", loading: input.pendingLoading };
	if (!input.isConnected || !input.hasAddress) return { kind: "disconnected" };
	if (!input.identityMatches) return { kind: "identity-changed" };
	if (!input.hasLiveForm) return { kind: "no-position" };
	return null;
}

function PositionTpSlModalBody({ open, position, isMobile, onOpenChange, onSubmitStart }: BodyProps) {
	const { t } = useLingui();
	const { address, isConnected, isResolving } = useWalletSession();
	const { clientKey, env, info } = useHyperliquid();
	const heldFormRef = useRef<HeldTpSlForm | null>(null);
	const shownPositionValuesCurrentRef = useRef(false);
	const shownStatusScreenRef = useRef<PositionTpSlStatusScreen | null>(null);
	const [submitted, setSubmitted] = useState(false);
	const sessionIdentity = useRef<PositionTpSlSessionIdentity>({
		owner: position.owner.toLowerCase(),
		env: position.env,
	}).current;
	const userPositions = useUserPositions();
	const markets = useMarkets();
	const { getPosition, isLoading: positionLoading, hasError: positionError, isStale: positionStale } = userPositions;
	const activeOwner = clientKey === "disconnected" ? null : clientKey.toLowerCase();
	const walletOwner = address?.toLowerCase() ?? null;
	const identityMatches =
		activeOwner === sessionIdentity.owner && walletOwner === sessionIdentity.owner && env === sessionIdentity.env;
	const { getMarketInfo } = useMarketsInfo();
	const currentMarket = markets.getMarket(position.coin);
	const quoteSymbol = getMarketQuoteToken(currentMarket);
	const collateralSymbol = getCollateralSymbol(position.coin, currentMarket);
	const sizeSymbol = currentMarket?.shortName ?? position.coin.split(":").pop() ?? position.coin;
	const currentMarketDex = currentMarket?.kind === "builderPerp" ? currentMarket.dex : "";
	const marketBindingReady =
		!markets.isLoading &&
		markets.error === null &&
		currentMarket !== undefined &&
		currentMarket.kind !== "spot" &&
		currentMarket.assetId === position.assetId &&
		currentMarket.szDecimals === position.szDecimals &&
		currentMarketDex === position.dex;
	const currentPosition = getPosition(position.coin, position.dex);
	const marketMarkPx = getMarketInfo(position.coin)?.markPx;
	const {
		data: liveAssetCtx,
		status: markStatus,
		isStale: markIsStale,
		lastMessageAt: markReceivedAt,
	} = useSubscription("activeAssetCtx", { coin: position.coin }, { enabled: open });
	const activeMarkPx = liveAssetCtx?.ctx?.markPx ?? null;
	const displayMarkPx = activeMarkPx ?? marketMarkPx ?? null;
	const hasMarkSnapshot = liveAssetCtx?.coin === position.coin;
	const markSnapshotReady =
		hasMarkSnapshot &&
		isLiveMarkPriceReady(
			markStatus === "error" ? "error" : markStatus === "active" && !markIsStale ? "success" : "loading",
			activeMarkPx ?? undefined,
			markReceivedAt,
		);
	const {
		data: openOrdersEvent,
		status: openOrdersStatus,
		isStale: openOrdersIsStale,
	} = useSubscription(
		"openOrders",
		{ user: sessionIdentity.owner, dex: HL_ALL_DEXS },
		{ enabled: open && isConnected && identityMatches },
	);
	const openOrders = openOrdersEvent?.orders ?? [];
	const currentTpSlInfo = buildTpSlOrdersByCoin(openOrders).get(position.coin);
	const currentPositionSize = toBig(currentPosition?.szi);
	const hasOpenOrdersSnapshot = openOrdersEvent !== undefined;
	const executionStateRef = useRef<PositionTpSlLiveExecutionContext>({
		clientKey,
		env,
		walletOwner,
		markPx: activeMarkPx,
		markCoin: liveAssetCtx?.coin,
		markStatus,
		markIsStale,
		markReceivedAt,
		hasMarkSnapshot,
		markets,
		userPositions,
		openOrdersStatus,
		openOrdersIsStale,
		hasOpenOrdersSnapshot,
		openOrders,
	});
	executionStateRef.current = {
		clientKey,
		env,
		walletOwner,
		markPx: activeMarkPx,
		markCoin: liveAssetCtx?.coin,
		markStatus,
		markIsStale,
		markReceivedAt,
		hasMarkSnapshot,
		markets,
		userPositions,
		openOrdersStatus,
		openOrdersIsStale,
		hasOpenOrdersSnapshot,
		openOrders,
	};

	const dataPending =
		((positionLoading || positionError || positionStale) && !currentPosition) ||
		!hasOpenOrdersSnapshot ||
		openOrdersIsStale ||
		openOrdersStatus === "error";
	const holdsForm = submitted || isResolving || (isConnected && !!address && identityMatches && dataPending);
	const positionValuesCurrent = !positionLoading && !positionError && !positionStale;
	const dialogShown = open && !submitted;
	const openOrdersAwaited =
		openOrdersStatus !== "error" && (openOrdersStatus !== "active" || !hasOpenOrdersSnapshot || openOrdersIsStale);
	const liveForm =
		!holdsForm &&
		isConnected &&
		address &&
		identityMatches &&
		currentPosition &&
		currentPositionSize &&
		!currentPositionSize.eq(0)
			? { position: currentPosition, currentTpSlInfo, quoteSymbol, collateralSymbol }
			: null;
	const held = heldFormRef.current;
	const liveStatusScreen = getPositionTpSlStatusScreen({
		holdsForm,
		hasHeldForm: held !== null,
		pendingLoading: isResolving || positionLoading || openOrdersAwaited,
		isConnected,
		hasAddress: !!address,
		identityMatches,
		hasLiveForm: liveForm !== null,
	});
	const shownStatusScreen = shownStatusScreenRef.current;
	const statusScreen = !dialogShown && liveStatusScreen && shownStatusScreen ? shownStatusScreen : liveStatusScreen;
	useLayoutEffect(() => {
		if (!holdsForm) heldFormRef.current = liveForm;
		if (dialogShown) {
			shownPositionValuesCurrentRef.current = !holdsForm && positionValuesCurrent;
			shownStatusScreenRef.current = liveStatusScreen;
		}
	});

	function handleSubmitStart() {
		setSubmitted(true);
		onSubmitStart();
	}

	function getStatusMessage(screen: PositionTpSlStatusScreen): string | undefined {
		if (screen.kind === "disconnected") return t`Connect wallet to view positions`;
		if (screen.kind === "identity-changed") {
			return t`Trading data changed while this dialog was open. Close and reopen it before submitting.`;
		}
		if (screen.kind === "no-position") return t`No active positions.`;
		return undefined;
	}

	if (statusScreen) {
		return (
			<PositionTpSlStatus
				open={open}
				isMobile={isMobile}
				position={position}
				message={getStatusMessage(statusScreen)}
				loading={statusScreen.kind === "pending" && statusScreen.loading}
				onClose={onOpenChange}
			/>
		);
	}
	if (holdsForm && held) {
		return (
			<PositionTpSlForm
				open={open}
				isMobile={isMobile}
				positionRef={position}
				position={held.position}
				markPx={displayMarkPx}
				markSnapshotReady={markSnapshotReady}
				currentTpSlInfo={held.currentTpSlInfo}
				quoteSymbol={held.quoteSymbol}
				collateralSymbol={held.collateralSymbol}
				sizeSymbol={sizeSymbol}
				positionValuesCurrent={!dialogShown && shownPositionValuesCurrentRef.current}
				sessionIdentity={sessionIdentity}
				executionStateRef={executionStateRef}
				infoClient={info}
				liveDataReady={false}
				liveDataMessage={null}
				onOpenChange={onOpenChange}
				onSubmitStart={handleSubmitStart}
			/>
		);
	}
	if (!liveForm) return null;
	const liveDataReady =
		identityMatches &&
		!positionLoading &&
		!positionError &&
		!positionStale &&
		marketBindingReady &&
		openOrdersStatus === "active" &&
		!openOrdersIsStale &&
		hasOpenOrdersSnapshot;
	const liveDataMessage =
		!markets.isLoading && !markets.error && !marketBindingReady
			? t`Trading data changed while this dialog was open. Close and reopen it before submitting.`
			: null;

	return (
		<PositionTpSlForm
			open={open}
			isMobile={isMobile}
			positionRef={position}
			position={liveForm.position}
			markPx={displayMarkPx}
			markSnapshotReady={markSnapshotReady}
			currentTpSlInfo={liveForm.currentTpSlInfo}
			quoteSymbol={liveForm.quoteSymbol}
			collateralSymbol={liveForm.collateralSymbol}
			sizeSymbol={sizeSymbol}
			positionValuesCurrent={positionValuesCurrent}
			sessionIdentity={sessionIdentity}
			executionStateRef={executionStateRef}
			infoClient={info}
			liveDataReady={liveDataReady}
			liveDataMessage={liveDataMessage}
			onOpenChange={onOpenChange}
			onSubmitStart={handleSubmitStart}
		/>
	);
}

type PositionTpSlFormErrors = Record<"tp" | "sl" | "size" | "tpLimit" | "slLimit" | "plan", string | null>;

interface HeldTpSlForm {
	position: Position;
	currentTpSlInfo: TpSlOrderInfo | undefined;
	quoteSymbol: string;
	collateralSymbol: string | null;
}

interface FormProps {
	open: boolean;
	isMobile: boolean;
	positionRef: TpSlPositionTarget;
	position: Position;
	markPx: string | null;
	markSnapshotReady: boolean;
	currentTpSlInfo: TpSlOrderInfo | undefined;
	quoteSymbol: string;
	collateralSymbol: string | null;
	sizeSymbol: string;
	positionValuesCurrent: boolean;
	sessionIdentity: PositionTpSlSessionIdentity;
	executionStateRef: { current: PositionTpSlLiveExecutionContext };
	infoClient: ReturnType<typeof useHyperliquid>["info"];
	liveDataReady: boolean;
	liveDataMessage: string | null;
	onOpenChange: (open: boolean) => void;
	onSubmitStart: () => void;
}

function PositionTpSlForm({
	open,
	isMobile,
	positionRef,
	position,
	markPx,
	markSnapshotReady,
	currentTpSlInfo,
	quoteSymbol,
	collateralSymbol,
	sizeSymbol,
	positionValuesCurrent,
	sessionIdentity,
	executionStateRef,
	infoClient,
	liveDataReady,
	liveDataMessage,
	onOpenChange,
	onSubmitStart,
}: FormProps) {
	const { t } = useLingui();
	const { formatDecimalString, formatPercent, formatPrice, formatQuoteAmount, formatToken, formatUSD } =
		useNumberFormat();
	const decimals = szDecimalsToPriceDecimals(positionRef.szDecimals);
	const liveSignedSize = toBig(position.szi);
	const [signedSize] = useState(() => toBig(position.szi));
	const isLong = signedSize?.gt(0) ?? false;
	const size = signedSize?.abs().toString() ?? "0";
	const entryPx = position.entryPx;
	const unrealizedPnl = position.unrealizedPnl;
	const roe = position.returnOnEquity;
	const leverage = position.leverage.value;
	const side = isLong ? "buy" : "sell";
	const [initialTpSlInfo] = useState<TpSlOrderInfo | undefined>(() =>
		currentTpSlInfo ? { ...currentTpSlInfo } : undefined,
	);
	const initialConfiguredSize = initialTpSlInfo?.tpSize ?? initialTpSlInfo?.slSize;
	const initialUsesPartialSize = toBig(initialConfiguredSize)?.gt(0) ?? false;
	const initialExecutionMode: PositionTpSlExecutionMode =
		initialTpSlInfo?.tpIsMarket === false || initialTpSlInfo?.slIsMarket === false ? "limit" : "market";
	const priceMarket = { assetId: positionRef.assetId, szDecimals: positionRef.szDecimals };
	const [tpPriceInput, setTpPriceInput] = useState(() => formatPriceForInput(initialTpSlInfo?.tpPrice, priceMarket));
	const [slPriceInput, setSlPriceInput] = useState(() => formatPriceForInput(initialTpSlInfo?.slPrice, priceMarket));
	const [configureAmount, setConfigureAmount] = useState(initialUsesPartialSize);
	const [sizeInput, setSizeInput] = useState(
		() => toBig(initialUsesPartialSize ? initialConfiguredSize : size)?.toFixed(positionRef.szDecimals, 0) ?? "",
	);
	const [executionMode, setExecutionMode] = useState<PositionTpSlExecutionMode>(initialExecutionMode);
	const [tpLimitPriceInput, setTpLimitPriceInput] = useState(() =>
		initialTpSlInfo?.tpIsMarket === false ? formatPriceForInput(initialTpSlInfo.tpLimitPrice, priceMarket) : "",
	);
	const [slLimitPriceInput, setSlLimitPriceInput] = useState(() =>
		initialTpSlInfo?.slIsMarket === false ? formatPriceForInput(initialTpSlInfo.slLimitPrice, priceMarket) : "",
	);
	const [returnUnit, setReturnUnit] = useState<"pnl" | "roe">("roe");
	const [tpReturnDraft, setTpReturnDraft] = useState<string | null>(null);
	const [slReturnDraft, setSlReturnDraft] = useState<string | null>(null);
	const [isSubmitted, setIsSubmitted] = useState(false);
	const allowedTpSlSnapshotsRef = useRef<Array<TpSlOrderInfo | undefined>>([initialTpSlInfo]);
	const expectedTpSlSnapshotRef = useRef<TpSlOrderInfo | undefined>(initialTpSlInfo);
	const workflowSubmittingRef = useRef(false);
	const replacementOrdersRef = useRef<readonly ExchangeParams<"order">["orders"][number][]>([]);
	const [isWorkflowSubmitting, setIsWorkflowSubmitting] = useState(false);
	const amountInteractionSnapshotRef = useRef<{ identity: string; sizeInput: string } | null>(null);
	const [slippageWarningHeld, setSlippageWarningHeld] = useState<boolean | null>(null);
	const [heldErrors, setHeldErrors] = useState<PositionTpSlFormErrors | null>(null);
	const [closedSlippageWarning, setClosedSlippageWarning] = useState<boolean | null>(null);
	const amountErrorId = useId();
	const tpLimitInputId = useId();
	const slLimitInputId = useId();
	const tpLimitErrorId = useId();
	const slLimitErrorId = useId();

	function getSubmitFeedback(error: PositionTpSlSubmitError): OrderQueueItem["error"] {
		if (!("kind" in error) || error.kind === "order-submission") {
			return error;
		}
		if (error.kind === "blocked") return msg`Another order for this market is still being confirmed.`;
		if (error.kind === "coordination-unavailable") {
			return msg`Safe action coordination across tabs is unavailable in this browser.`;
		}
		if (error.kind === "reconciling") {
			return msg`TP/SL may have changed. Review this position's TP/SL before retrying.`;
		}
		if (error.kind === "trading-data-changed") {
			return msg`Trading data changed while this dialog was open. Close and reopen it before submitting.`;
		}
		if (error.kind === "market-context-mismatch") {
			return msg`Order market context does not match the submitted asset.`;
		}
		if (error.kind === "failed") return undefined;
		return error;
	}

	function toSubmitError(error: unknown, uncertain = false): PositionTpSlSubmitError {
		if (uncertain) return { kind: "reconciling" };
		if (error instanceof PositionTpSlFreshStateError) return { kind: "trading-data-changed" };
		if (error instanceof PositionTpSlExecutionContextError) return { kind: error.reason };
		if (error instanceof PositionTpSlReplacementDeadlineError) return { kind: "failed" };
		if (error instanceof PositionTpSlMutationResponseError) return error.failure ?? { kind: "failed" };
		return getOrderSubmissionFeedback(error) ?? classifyTradingActionError(error) ?? { kind: "failed" };
	}

	function appendAllowedTpSlSnapshot(snapshot: TpSlOrderInfo | undefined): void {
		expectedTpSlSnapshotRef.current = snapshot;
		if (allowedTpSlSnapshotsRef.current.some((allowed) => areTpSlOrderInfosEqual(allowed, snapshot))) return;
		allowedTpSlSnapshotsRef.current = [...allowedTpSlSnapshotsRef.current, snapshot];
	}

	function recordCompletedCancels(cancels: readonly ExchangeParams<"cancel">["cancels"][number][]): boolean {
		const next = applyCompletedTpSlCancels(expectedTpSlSnapshotRef.current, cancels);
		if (next === null) return false;
		appendAllowedTpSlSnapshot(next);
		return true;
	}

	function assertLiveExecutionContext() {
		const current = executionStateRef.current;
		if (
			current.clientKey === "disconnected" ||
			current.clientKey.toLowerCase() !== sessionIdentity.owner ||
			current.walletOwner !== sessionIdentity.owner ||
			current.env !== sessionIdentity.env ||
			current.userPositions.isLoading ||
			current.userPositions.hasError ||
			current.userPositions.isStale ||
			current.markets.isLoading ||
			current.markets.error !== null ||
			current.openOrdersStatus !== "active" ||
			current.openOrdersIsStale ||
			!current.hasOpenOrdersSnapshot
		) {
			throw new PositionTpSlFreshStateError();
		}

		const currentPosition = current.userPositions.getPosition(positionRef.coin, positionRef.dex);
		const currentSize = toBig(currentPosition?.szi);
		if (
			!currentPosition ||
			!signedSize ||
			!currentSize ||
			currentSize.eq(0) ||
			!currentSize.eq(signedSize) ||
			currentSize.gt(0) !== positionRef.isLong ||
			currentPosition.leverage.type !== positionRef.marginMode
		) {
			throw new PositionTpSlExecutionContextError("trading-data-changed");
		}
		const currentMarket = current.markets.getMarket(positionRef.coin);
		const currentDex = currentMarket?.kind === "builderPerp" ? currentMarket.dex : "";
		if (
			!currentMarket ||
			currentMarket.kind === "spot" ||
			currentMarket.assetId !== positionRef.assetId ||
			currentMarket.szDecimals !== positionRef.szDecimals ||
			currentDex !== positionRef.dex
		) {
			throw new PositionTpSlExecutionContextError("trading-data-changed");
		}
		const liveTpSlInfo = buildTpSlOrdersByCoin(current.openOrders).get(positionRef.coin);
		// The stream may lag behind a multi-request workflow, but it must match the initial
		// snapshot or one of the exact successful prefixes recorded from exchange responses.
		if (!allowedTpSlSnapshotsRef.current.some((allowed) => areTpSlOrderInfosEqual(allowed, liveTpSlInfo))) {
			throw new PositionTpSlExecutionContextError("trading-data-changed");
		}
		return { position: currentPosition, size: currentSize.abs() };
	}

	async function assertFreshWorkflowContext(
		orders: readonly ExchangeParams<"order">["orders"][number][],
	): Promise<void> {
		assertLiveExecutionContext();
		const user = sessionIdentity.owner as `0x${string}`;
		const [freshOrders, freshClearinghouseState] = await Promise.all([
			infoClient.frontendOpenOrders({ user, dex: positionRef.dex }),
			infoClient.clearinghouseState({ user, dex: positionRef.dex }),
		]);
		assertLiveExecutionContext();

		const freshPosition = freshClearinghouseState.assetPositions.find(
			(entry) => entry.position.coin === positionRef.coin,
		)?.position;
		const freshSize = toBig(freshPosition?.szi);
		if (
			!freshPosition ||
			!signedSize ||
			!freshSize ||
			freshSize.eq(0) ||
			!freshSize.eq(signedSize) ||
			freshSize.gt(0) !== positionRef.isLong ||
			freshPosition.leverage.type !== positionRef.marginMode ||
			orders.some((order) => {
				const orderSize = toBig(order.s);
				return !orderSize || orderSize.lt(0) || (orderSize.gt(0) && orderSize.gt(freshSize.abs()));
			})
		) {
			throw new PositionTpSlFreshStateError();
		}

		const freshTpSlInfo = buildTpSlOrdersByCoin(freshOrders).get(positionRef.coin);
		if (!areTpSlOrderInfosEqual(expectedTpSlSnapshotRef.current, freshTpSlInfo)) {
			throw new PositionTpSlFreshStateError();
		}
	}

	function assertCompleteOrderResponse(response: unknown, orders: ExchangeParams<"order">["orders"]): void {
		const resolution = resolveOrderBatchResponse(response, orders);
		if (resolution?.status === "accepted") return;
		const uncertain = resolution === null || resolution?.status === "partial";
		const failure = resolution?.errors.length ? exchangeActionFailure(resolution.errors) : null;
		throw new PositionTpSlMutationResponseError(failure, uncertain);
	}

	function assertCompleteCancelResponse(response: unknown, expectedCount: number): void {
		const resolution = resolvePositionTpSlCancelResponse(response, expectedCount);
		if (resolution?.status === "accepted") return;
		const uncertain = resolution === null || resolution.status === "partial";
		const failure = resolution?.errors.length ? { kind: "exchange-error" as const, entries: resolution.errors } : null;
		throw new PositionTpSlMutationResponseError(failure, uncertain);
	}

	function assertOrdersMatchPosition(orders: readonly ExchangeParams<"order">["orders"][number][]): void {
		const live = assertLiveExecutionContext();
		const execution = executionStateRef.current;
		if (
			!execution.hasMarkSnapshot ||
			execution.markCoin !== position.coin ||
			!isLiveMarkPriceReady(
				execution.markStatus === "error"
					? "error"
					: execution.markStatus === "active" && !execution.markIsStale
						? "success"
						: "loading",
				execution.markPx ?? undefined,
				execution.markReceivedAt,
			)
		) {
			throw new PositionTpSlExecutionContextError("trading-data-changed");
		}
		const liveMarkPrice = toBig(execution.markPx);
		const hasInvalidOrder = orders.some((order) => {
			const orderSize = toBig(order.s);
			const triggerPrice = "trigger" in order.t ? order.t.trigger.triggerPx : null;
			const normalizedTriggerPrice = toBig(triggerPrice);
			const normalizedOrderPrice = toBig(order.p);
			const liveSide = positionRef.isLong ? "buy" : "sell";
			const triggerIsInvalid =
				!(liveMarkPrice?.gt(0) ?? false) ||
				!("trigger" in order.t) ||
				(order.t.trigger.tpsl === "tp"
					? !validateTpPrice(liveMarkPrice, triggerPrice, liveSide)
					: !validatePositionSlPrice(liveMarkPrice, live.position.liquidationPx, triggerPrice, liveSide));
			const orderPriceIsInvalid =
				!normalizedTriggerPrice?.gt(0) ||
				!normalizedOrderPrice?.gt(0) ||
				(order.b ? normalizedOrderPrice.lt(normalizedTriggerPrice) : normalizedOrderPrice.gt(normalizedTriggerPrice));
			return (
				order.a !== positionRef.assetId ||
				order.b === positionRef.isLong ||
				!order.r ||
				!("trigger" in order.t) ||
				!orderSize ||
				orderSize.lt(0) ||
				(orderSize.gt(0) && orderSize.gt(live.size)) ||
				triggerIsInvalid ||
				orderPriceIsInvalid
			);
		});
		if (hasInvalidOrder) {
			throw new PositionTpSlExecutionContextError("trading-data-changed");
		}
	}

	function assertOrderExecution(params: ExchangeParams<"order">): void {
		assertOrdersMatchPosition(params.orders);
		if (params.grouping !== "positionTpsl") {
			throw new PositionTpSlExecutionContextError("trading-data-changed");
		}
	}

	function assertCancelExecution(params: ExchangeParams<"cancel">): void {
		if (replacementOrdersRef.current.length > 0) assertOrdersMatchPosition(replacementOrdersRef.current);
		else assertLiveExecutionContext();
		if (params.cancels.some((cancel) => cancel.a !== positionRef.assetId)) {
			throw new PositionTpSlExecutionContextError("trading-data-changed");
		}
	}

	const { submitOrder, isPending: isPlacing } = useTrackedOrder({
		executionGuard: assertOrderExecution,
	});
	const { mutateAsync: cancelOrders, isPending: isCancelling } = useExchange("cancel", {
		executionGuard: assertCancelExecution,
	});
	const isSubmitting = isWorkflowSubmitting || isPlacing || isCancelling;
	const maxMarketOrderNotionals = useMaxMarketOrderNotionals(open);
	const liveSlippageWarning = shouldWarnPositionTpSlSlippage({
		tiers: maxMarketOrderNotionals,
		positionLeverage: leverage,
		positionValue: position.positionValue,
	});
	const dialogOpen = open && !isSubmitted;
	const openSlippageWarning = slippageWarningHeld ?? liveSlippageWarning;
	if (!dialogOpen && closedSlippageWarning === null) setClosedSlippageWarning(openSlippageWarning);
	const showSlippageWarning = closedSlippageWarning ?? openSlippageWarning;

	const positionChanged =
		!liveSignedSize ||
		!signedSize ||
		!liveSignedSize.eq(signedSize) ||
		isLong !== positionRef.isLong ||
		position.leverage.type !== positionRef.marginMode;
	const ordersChanged = !areTpSlOrderInfosEqual(initialTpSlInfo, currentTpSlInfo);
	const expectedCloseSide = isLong ? "A" : "B";
	const positionSideConflict = Boolean(
		(initialTpSlInfo?.tpSide && initialTpSlInfo.tpSide !== expectedCloseSide) ||
			(initialTpSlInfo?.slSide && initialTpSlInfo.slSide !== expectedCloseSide),
	);
	const configurationConflict = Boolean(
		initialTpSlInfo?.ambiguous || initialTpSlInfo?.incompatible || positionSideConflict,
	);

	const partialSizeValue = toBig(sizeInput);
	const liveSizeValue = toBig(size);
	const partialSizeValid =
		!configureAmount ||
		(Boolean(partialSizeValue?.gt(0)) && Boolean(liveSizeValue && partialSizeValue?.lte(liveSizeValue)));
	const effectiveOrderSize = configureAmount && partialSizeValue?.gt(0) ? partialSizeValue.toString() : size;
	const isLimitExecution = executionMode === "limit";

	function calculatePriceFromLinkedReturn(type: "tp" | "sl", value: string): string | null {
		return returnUnit === "roe"
			? type === "tp"
				? calculateTpPriceFromRoe(entryPx, side, value, leverage, decimals)
				: calculateSlPriceFromRoe(entryPx, side, value, leverage, decimals)
			: calculateTargetPriceFromPnl(entryPx, side, effectiveOrderSize, value, type, decimals);
	}

	function resolvePriceInput(type: "tp" | "sl", draft: string | null, fallback: string): string {
		if (draft === null) return fallback;
		if (draft === "") return "";
		return calculatePriceFromLinkedReturn(type, draft) ?? "";
	}

	const effectiveTpPriceInput = resolvePriceInput("tp", tpReturnDraft, tpPriceInput);
	const effectiveSlPriceInput = resolvePriceInput("sl", slReturnDraft, slPriceInput);
	const tpPriceValue = toBig(effectiveTpPriceInput);
	const slPriceValue = toBig(effectiveSlPriceInput);
	const tpPriceInputPresent = effectiveTpPriceInput.trim() !== "";
	const slPriceInputPresent = effectiveSlPriceInput.trim() !== "";
	const tpPriceInputValid = !tpPriceInputPresent || (tpPriceValue?.gt(0) ?? false);
	const slPriceInputValid = !slPriceInputPresent || (slPriceValue?.gt(0) ?? false);
	const hasTp = tpPriceInputPresent && tpPriceInputValid;
	const hasSl = slPriceInputPresent && slPriceInputValid;

	function isLimitPriceValid(triggerPrice: string, limitPrice: string): boolean {
		const trigger = toBig(triggerPrice);
		const limit = toBig(limitPrice);
		if (!trigger?.gt(0) || !limit?.gt(0)) return false;
		return isLong ? limit.lte(trigger) : limit.gte(trigger);
	}

	const tpLimitValid = !isLimitExecution || !hasTp || isLimitPriceValid(effectiveTpPriceInput, tpLimitPriceInput);
	const slLimitValid = !isLimitExecution || !hasSl || isLimitPriceValid(effectiveSlPriceInput, slLimitPriceInput);
	const closeSide = isLong ? "sell" : "buy";
	const tpLimitTickExample =
		isLimitExecution && hasTp ? getOffTickPriceExample(tpLimitPriceInput, priceMarket, closeSide) : null;
	const slLimitTickExample =
		isLimitExecution && hasSl ? getOffTickPriceExample(slLimitPriceInput, priceMarket, closeSide) : null;

	function isLinkedReturnDraftInvalid(type: "tp" | "sl", draft: string | null): boolean {
		return draft !== null && draft !== "" && calculatePriceFromLinkedReturn(type, draft) === null;
	}

	const tpReturnDraftInvalid = isLinkedReturnDraftInvalid("tp", tpReturnDraft);
	const slReturnDraftInvalid = isLinkedReturnDraftInvalid("sl", slReturnDraft);
	const updatePlan = buildPositionTpSlUpdatePlan({
		kind: "positionTpsl",
		assetId: positionRef.assetId,
		szDecimals: positionRef.szDecimals,
		isLong,
		tpPriceNum: hasTp ? effectiveTpPriceInput : null,
		slPriceNum: hasSl ? effectiveSlPriceInput : null,
		sizeNum: configureAmount ? sizeInput : null,
		executionMode,
		tpLimitPriceNum: isLimitExecution && hasTp ? tpLimitPriceInput : null,
		slLimitPriceNum: isLimitExecution && hasSl ? slLimitPriceInput : null,
		existingTpPrice: currentTpSlInfo?.tpPrice,
		existingSlPrice: currentTpSlInfo?.slPrice,
		existingTpOrderId: currentTpSlInfo?.tpOrderId,
		existingSlOrderId: currentTpSlInfo?.slOrderId,
		existingTpSize: currentTpSlInfo?.tpSize,
		existingSlSize: currentTpSlInfo?.slSize,
		existingTpIsMarket: currentTpSlInfo?.tpIsMarket,
		existingSlIsMarket: currentTpSlInfo?.slIsMarket,
		existingTpLimitPrice: currentTpSlInfo?.tpLimitPrice,
		existingSlLimitPrice: currentTpSlInfo?.slLimitPrice,
	});
	const tpNeedsMark = hasPositionTpSlTriggerMutation(updatePlan, "tp");
	const slNeedsMark = hasPositionTpSlTriggerMutation(updatePlan, "sl");
	const changedOrders = [...updatePlan.modifies.map((modify) => modify.order), ...updatePlan.orders];
	const normalizedTpTrigger = changedOrders.find((order) => "trigger" in order.t && order.t.trigger.tpsl === "tp")?.t;
	const normalizedSlTrigger = changedOrders.find((order) => "trigger" in order.t && order.t.trigger.tpsl === "sl")?.t;
	const tpValidationPrice =
		normalizedTpTrigger && "trigger" in normalizedTpTrigger
			? normalizedTpTrigger.trigger.triggerPx
			: effectiveTpPriceInput;
	const slValidationPrice =
		normalizedSlTrigger && "trigger" in normalizedSlTrigger
			? normalizedSlTrigger.trigger.triggerPx
			: effectiveSlPriceInput;
	const tpDisplayPrice = tpReturnDraft === null ? effectiveTpPriceInput : String(tpValidationPrice);
	const slDisplayPrice = slReturnDraft === null ? effectiveSlPriceInput : String(slValidationPrice);
	const markReady = markSnapshotReady && (toBig(markPx)?.gt(0) ?? false);
	const tpValid = !tpNeedsMark || (markReady && validateTpPrice(markPx, tpValidationPrice, side));
	const slMarkValid = !slNeedsMark || (markReady && validateSlPrice(markPx, slValidationPrice, side));
	const slValid =
		!slNeedsMark || (markReady && validatePositionSlPrice(markPx, position.liquidationPx, slValidationPrice, side));
	const dataChanged = positionChanged || ordersChanged;
	const amountInteractionIdentity = [
		sessionIdentity.owner,
		sessionIdentity.env,
		positionRef.dex,
		positionRef.coin,
		positionRef.assetId,
		positionRef.szDecimals,
		positionRef.marginMode,
		position.szi,
		configureAmount,
		open,
	].join(":");
	const amountEditingAvailable =
		open && configureAmount && liveDataReady && !dataChanged && !configurationConflict && !isSubmitting;
	const amountEditingRef = useRef({
		identity: amountInteractionIdentity,
		available: amountEditingAvailable,
		sizeInput,
	});
	useLayoutEffect(() => {
		amountEditingRef.current = { identity: amountInteractionIdentity, available: amountEditingAvailable, sizeInput };
	}, [amountInteractionIdentity, amountEditingAvailable, sizeInput]);
	const amountPercent = getPositionTpSlSizePercent(sizeInput, size);
	const canSubmit =
		open &&
		updatePlan.hasChanges &&
		updatePlan.errors.length === 0 &&
		tpValid &&
		slValid &&
		partialSizeValid &&
		tpPriceInputValid &&
		slPriceInputValid &&
		tpLimitValid &&
		slLimitValid &&
		tpLimitTickExample === null &&
		slLimitTickExample === null &&
		!tpReturnDraftInvalid &&
		!slReturnDraftInvalid &&
		!configurationConflict &&
		!dataChanged &&
		liveDataReady &&
		!isSubmitting;

	let tpError: string | null = null;
	if (tpReturnDraftInvalid || !tpPriceInputValid) {
		tpError = t`Enter a valid TP/SL order configuration.`;
	} else if (tpNeedsMark && markReady && !tpValid) {
		tpError = isLong ? t`Take profit trigger must be above mark` : t`Take profit trigger must be below mark`;
	}
	let slError: string | null = null;
	if (slReturnDraftInvalid || !slPriceInputValid) {
		slError = t`Enter a valid TP/SL order configuration.`;
	} else if (slNeedsMark && markReady && !slValid) {
		if (!slMarkValid || !toBig(position.liquidationPx)?.gt(0)) {
			slError = isLong ? t`Stop trigger must be below mark` : t`Stop trigger must be above mark`;
		} else {
			slError = isLong
				? t`Stop trigger must be above liquidation price`
				: t`Stop trigger must be below liquidation price`;
		}
	}
	let sizeError: string | null = null;
	if (configureAmount && !partialSizeValid) {
		sizeError = t`Amount must be greater than zero and no more than the current position.`;
	}
	let tpLimitError: string | null = null;
	if (isLimitExecution && hasTp && !tpLimitValid) {
		tpLimitError = isLong
			? t`Take profit limit must be at or below its trigger.`
			: t`Take profit limit must be at or above its trigger.`;
	} else if (tpLimitTickExample !== null) {
		const validPrice = formatDecimalString(tpLimitTickExample);
		tpLimitError = t`Price must be a multiple of the tick size, with at most 5 significant figures. E.g., ${validPrice}`;
	}
	let slLimitError: string | null = null;
	if (isLimitExecution && hasSl && !slLimitValid) {
		slLimitError = isLong
			? t`Stop loss limit must be at or below its trigger.`
			: t`Stop loss limit must be at or above its trigger.`;
	} else if (slLimitTickExample !== null) {
		const validPrice = formatDecimalString(slLimitTickExample);
		slLimitError = t`Price must be a multiple of the tick size, with at most 5 significant figures. E.g., ${validPrice}`;
	}
	const planError =
		updatePlan.errors.length > 0 && !sizeError && !tpLimitError && !slLimitError
			? t`Enter a valid TP/SL order configuration.`
			: null;
	const shownErrors = heldErrors ?? {
		tp: tpError,
		sl: slError,
		size: sizeError,
		tpLimit: tpLimitError,
		slLimit: slLimitError,
		plan: planError,
	};

	function canEditConfiguredAmount(): boolean {
		if (!amountEditingRef.current.available || workflowSubmittingRef.current) return false;
		try {
			assertLiveExecutionContext();
			return true;
		} catch {
			return false;
		}
	}

	function handleAmountPercentChange(percent: number) {
		if (!canEditConfiguredAmount()) return;
		const snapshot = amountInteractionSnapshotRef.current;
		if (snapshot && snapshot.identity !== amountEditingRef.current.identity) return;
		setSizeInput(getPositionTpSlSizeForPercent(size, percent, positionRef.szDecimals));
	}

	function handleAmountPercentStart() {
		setSlippageWarningHeld(showSlippageWarning);
		setHeldErrors(shownErrors);
		if (!canEditConfiguredAmount()) return;
		const current = amountEditingRef.current;
		amountInteractionSnapshotRef.current = { identity: current.identity, sizeInput: current.sizeInput };
	}

	function handleAmountPercentEnd() {
		amountInteractionSnapshotRef.current = null;
		setSlippageWarningHeld(null);
		setHeldErrors(null);
	}

	function isAmountGestureActive() {
		return amountInteractionSnapshotRef.current !== null;
	}

	function handleAmountPercentCommit(percent: number) {
		handleAmountPercentChange(percent);
		amountInteractionSnapshotRef.current = null;
	}

	function handleAmountPercentCancel() {
		const snapshot = amountInteractionSnapshotRef.current;
		amountInteractionSnapshotRef.current = null;
		if (!snapshot || snapshot.identity !== amountEditingRef.current.identity || !canEditConfiguredAmount()) return;
		setSizeInput(snapshot.sizeInput);
	}

	function formatLinkedReturn(value: string | null, fractionDigits: number): string {
		const parsed = toBig(value)?.abs();
		return parsed?.gt(0) ? parsed.round(fractionDigits).toString() : "";
	}

	function getLinkedReturnValue(type: "tp" | "sl"): string {
		const draft = type === "tp" ? tpReturnDraft : slReturnDraft;
		if (draft !== null) return draft;
		const targetPrice = type === "tp" ? effectiveTpPriceInput : effectiveSlPriceInput;
		if (returnUnit === "roe") {
			return formatLinkedReturn(calculateRoeMagnitudeFromPriceExact(entryPx, targetPrice, side, type, leverage), 1);
		}
		const pnl = calculateEstimatedPnlExact({ referencePrice: entryPx, side, size: effectiveOrderSize }, targetPrice);
		const fitsLeg = type === "tp" ? toBig(pnl)?.gt(0) : toBig(pnl)?.lt(0);
		return fitsLeg ? formatLinkedReturn(pnl, 2) : "";
	}

	function handlePriceChange(type: "tp" | "sl", value: string) {
		if (type === "tp") {
			setTpReturnDraft(null);
			setTpPriceInput(value);
		} else {
			setSlReturnDraft(null);
			setSlPriceInput(value);
		}
	}

	function handlePriceBlur(type: "tp" | "sl") {
		const value = type === "tp" ? tpPriceInput : slPriceInput;
		const normalized = formatPriceForInput(value, priceMarket);
		if (!toBig(normalized)?.gt(0) || toBig(value)?.eq(normalized)) return;
		if (type === "tp") setTpPriceInput(normalized);
		else setSlPriceInput(normalized);
	}

	function handleLinkedReturnChange(type: "tp" | "sl", value: string) {
		if (!/^\d*\.?\d*$/.test(value)) return;
		if (type === "tp") setTpReturnDraft(value);
		else setSlReturnDraft(value);
	}

	function handleLinkedReturnBlur(type: "tp" | "sl") {
		const draft = type === "tp" ? tpReturnDraft : slReturnDraft;
		if (isLinkedReturnDraftInvalid(type, draft)) return;
		const price = type === "tp" ? effectiveTpPriceInput : effectiveSlPriceInput;
		if (type === "tp") {
			setTpPriceInput(price);
			setTpReturnDraft(null);
		} else {
			setSlPriceInput(price);
			setSlReturnDraft(null);
		}
	}

	function handleReturnUnitToggle() {
		if (!tpReturnDraftInvalid) setTpPriceInput(effectiveTpPriceInput);
		if (!slReturnDraftInvalid) setSlPriceInput(effectiveSlPriceInput);
		setReturnUnit((current) => (current === "roe" ? "pnl" : "roe"));
		setTpReturnDraft(null);
		setSlReturnDraft(null);
	}

	function handleExecutionModeChange(checked: boolean | "indeterminate") {
		const nextMode: PositionTpSlExecutionMode = checked === true ? "limit" : "market";
		setExecutionMode(nextMode);
		if (nextMode === "limit") {
			if (!toBig(tpLimitPriceInput)?.gt(0) && hasTp) setTpLimitPriceInput(effectiveTpPriceInput);
			if (!toBig(slLimitPriceInput)?.gt(0) && hasSl) setSlLimitPriceInput(effectiveSlPriceInput);
		}
	}

	async function handleSubmit() {
		if (!canSubmit || workflowSubmittingRef.current || amountInteractionSnapshotRef.current) return;
		const deadline = startExchangeActionDeadline();
		workflowSubmittingRef.current = true;
		setIsWorkflowSubmitting(true);
		setIsSubmitted(true);
		onSubmitStart();
		const queueId = addOrderQueueItem({
			owner: sessionIdentity.owner,
			env: sessionIdentity.env,
			title: msg`Position TP/SL`,
			market: positionRef.coin,
			status: "pending",
		});

		try {
			const lockIdentity = {
				env: sessionIdentity.env,
				owner: sessionIdentity.owner,
				assetIds: [positionRef.assetId],
			} as const;
			const reservationIntent = {
				intentKey: `position-tpsl:${positionRef.assetId}`,
				exclusiveAssetLock: true,
				isRiskReducing: true,
			};
			const workflowReservationId = `position-tpsl:${createClientOrderId()}`;
			const lockResult = await runWithAvailableOrderAssetLocks(lockIdentity, async (lease) => {
				const reservationState = getOrderAssetReservationState(lease, reservationIntent);
				if (reservationState === "unavailable") return { state: "coordination-unavailable" } as const;
				if (reservationState === "conflict") {
					if (isReservedByActiveTwap(lease)) throw orderSubmissionFeedbackCause("active-twap");
					return { state: "blocked" } as const;
				}

				let mutationStarted = false;
				let completedMutation = false;
				let activeStep: "place" | "cancel" | null = null;
				let activeExpectedCount = 0;
				let placedOrders: ExchangeParams<"order">["orders"] = [];
				try {
					const riskContext = { marketKind: "perp", marginMode: position.leverage.type } as const;
					const replacementCancels = updatePlan.modifies.map((modify) => ({
						a: modify.order.a,
						o: modify.oid,
					}));
					const workflowCancels = [...replacementCancels, ...updatePlan.cancels];
					const workflowOrders = [...updatePlan.modifies.map((modify) => modify.order), ...updatePlan.orders];
					if (!doesOrderBatchMatchRiskContext(workflowOrders, riskContext)) {
						throw new PositionTpSlExecutionContextError("market-context-mismatch");
					}
					await assertFreshWorkflowContext(workflowOrders);
					assertExchangeSigningDeadline(deadline);

					// Trigger replacement is deliberately cancel-then-place. Hyperliquid's
					// batchModify replacement flag can place even when its cancel fails.
					if (workflowCancels.length > 0) {
						mutationStarted = true;
						activeStep = "cancel";
						activeExpectedCount = workflowCancels.length;
						replacementOrdersRef.current = workflowOrders;
						const result = await cancelOrders({ cancels: workflowCancels });
						assertCompleteCancelResponse(result, activeExpectedCount);
						completedMutation = true;
						updateOrderQueueItem(queueId, { existingTpSlCancelled: true });
						if (!recordCompletedCancels(workflowCancels)) {
							throw new PositionTpSlMutationResponseError(null, true);
						}
					}
					if (workflowOrders.length > 0) {
						activeStep = "place";
						activeExpectedCount = workflowOrders.length;
						placedOrders = workflowOrders;
						mutationStarted = true;
						const submission = await submitOrder(
							{ orders: workflowOrders, grouping: "positionTpsl" },
							{
								queueId,
								assetLockLease: lease,
								exclusiveAssetLock: true,
								riskContext,
								onResponse: (_response, orders) => {
									placedOrders = orders;
								},
							},
						);
						if (submission.state === "blocked") {
							if (completedMutation) {
								throw new PositionTpSlMutationResponseError(null, true);
							}
							return { state: "blocked" } as const;
						}
						if (submission.state === "reconciling") return { state: "reconciling" } as const;
						assertCompleteOrderResponse(submission.result, placedOrders);
						completedMutation = true;
					}
					return { state: "confirmed" } as const;
				} catch (caught) {
					const error =
						completedMutation && activeStep === "place" && isExchangeRequestNotSentError(caught)
							? new PositionTpSlReplacementDeadlineError()
							: caught;
					const apiResolution =
						activeExpectedCount > 0 && isApiOrderResponseError(error)
							? activeStep === "cancel"
								? resolvePositionTpSlCancelResponse(error.response, activeExpectedCount)
								: resolveOrderBatchResponse(error.response, placedOrders)
							: null;
					const responseUncertain =
						error instanceof PositionTpSlMutationResponseError
							? error.uncertain
							: isOrderBatchResolutionError(error)
								? error.resolution.status === "partial"
								: isApiOrderResponseError(error) &&
									(apiResolution === null || apiResolution.status === "partial" || apiResolution.status === "accepted");
					// The cancel completed and the replacement was refused before or by the exchange: the
					// position now has no TP/SL, which is a known state, not one to reconcile or to hold the
					// market's asset lock for.
					const replacementRefused =
						completedMutation &&
						activeStep === "place" &&
						(error instanceof PositionTpSlReplacementDeadlineError ||
							error instanceof PositionTpSlExecutionContextError ||
							error instanceof PositionTpSlFreshStateError ||
							(isOrderBatchResolutionError(error) && error.resolution.status === "rejected") ||
							(isApiOrderResponseError(error) && apiResolution?.status === "rejected"));
					const uncertain =
						mutationStarted &&
						!replacementRefused &&
						(completedMutation || isAmbiguousExchangeRequestError(error) || responseUncertain);
					const requiresRefresh = uncertain || replacementRefused || error instanceof PositionTpSlFreshStateError;
					if (uncertain) {
						reserveOrderAssets(lease, {
							...reservationIntent,
							submissionId: workflowReservationId,
							createdAt: Date.now(),
						});
					}
					return { state: "failed", error, requiresRefresh, uncertain, replacementRefused } as const;
				}
			});

			if (!lockResult.supported) {
				updateOrderQueueItem(queueId, {
					status: "failed",
					error: getSubmitFeedback({ kind: "coordination-unavailable" }),
				});
			} else if (!lockResult.acquired) {
				updateOrderQueueItem(queueId, { status: "failed", error: getSubmitFeedback({ kind: "blocked" }) });
			} else if (lockResult.value.state === "coordination-unavailable") {
				updateOrderQueueItem(queueId, {
					status: "failed",
					error: getSubmitFeedback({ kind: "coordination-unavailable" }),
				});
			} else if (lockResult.value.state === "blocked") {
				updateOrderQueueItem(queueId, { status: "failed", error: getSubmitFeedback({ kind: "blocked" }) });
			} else if (lockResult.value.state === "failed") {
				updateOrderQueueItem(queueId, {
					status: lockResult.value.uncertain ? "unconfirmed" : "failed",
					...(lockResult.value.replacementRefused ? { message: tpSlReplacementNotPlacedMessage } : {}),
					error: getSubmitFeedback(toSubmitError(lockResult.value.error, lockResult.value.uncertain)),
				});
			} else if (lockResult.value.state === "confirmed") {
				updateOrderQueueItem(queueId, { status: "success", message: msg`Updated` });
			}
		} catch (err) {
			updateOrderQueueItem(queueId, { status: "failed", error: getSubmitFeedback(toSubmitError(err)) });
		} finally {
			workflowSubmittingRef.current = false;
			setIsWorkflowSubmitting(false);
			onOpenChange(false);
		}
	}

	function handleOpenChange(nextOpen: boolean) {
		if (!nextOpen && (isSubmitting || workflowSubmittingRef.current)) return;
		if (!nextOpen) {
			amountEditingRef.current.available = false;
			amountInteractionSnapshotRef.current = null;
		}
		onOpenChange(nextOpen);
	}

	let guardMessage: string | null = null;
	if (configurationConflict) {
		guardMessage = t`Existing TP/SL orders use an unsupported mixed or duplicate configuration. Cancel them individually before creating a new pair.`;
	} else if (dataChanged) {
		guardMessage = t`Trading data changed while this dialog was open. Close and reopen it before submitting.`;
	} else if (liveDataMessage) {
		guardMessage = liveDataMessage;
	}
	const returnUnitLabel = returnUnit === "roe" ? "%" : (collateralSymbol ?? quoteSymbol);
	const priceStyle = getCollateralPriceStyle(collateralSymbol);
	const unrealizedPnlDisplay = formatCollateralAmount(
		positionValuesCurrent ? unrealizedPnl : undefined,
		collateralSymbol,
		{ formatQuoteAmount, formatUSD },
		{ signDisplay: "exceptZero" },
	);

	const limitExecutionOption = (
		<Checkbox
			checked={isLimitExecution}
			onCheckedChange={handleExecutionModeChange}
			disabled={isSubmitting}
			label={t`Limit execution`}
			className="items-center gap-2 max-[1001px]:min-h-11"
			controlClassName="size-5 !rounded-[5px] border-market-close-stroke-control bg-modal transition-all duration-[120ms] focus-visible:border-market-close-focus data-checked:border-market-close-control data-checked:bg-market-close-control"
			indicatorClassName="text-market-close-on-control [&>svg]:size-3"
			labelClassName="text-[13px] font-normal text-market-close-muted"
		/>
	);

	return (
		<PositionRiskDialogShell
			open={dialogOpen}
			onOpenChange={handleOpenChange}
			isMobile={isMobile}
			dismissible={!isSubmitting}
		>
			<PositionHeader coin={positionRef.coin} isLong={isLong} />

			<div className="relative min-h-0 overflow-y-auto min-[1001px]:contents">
				<ModalContent className="max-[1001px]:pt-1 max-[1001px]:pb-0">
					<div className="space-y-2 py-3 text-xs max-[1001px]:pt-1 max-[1001px]:pb-2">
						<InfoRow
							className="p-0"
							label={t`Size`}
							value={<bdi dir="ltr">{formatToken(size, { decimals: positionRef.szDecimals, symbol: sizeSymbol })}</bdi>}
							valueClassName="font-medium"
						/>
						<InfoRow
							className="p-0"
							label={t`Entry Price`}
							value={
								<bdi dir="ltr">
									{formatPrice(positionValuesCurrent ? entryPx : undefined, {
										szDecimals: positionRef.szDecimals,
										style: priceStyle,
									})}
								</bdi>
							}
							valueClassName="font-medium"
						/>
						<InfoRow
							className="p-0"
							label={t`Mark Price`}
							value={
								<bdi dir="ltr">{formatPrice(markPx, { szDecimals: positionRef.szDecimals, style: priceStyle })}</bdi>
							}
							valueClassName={cn("font-medium", markReady ? "text-warning" : "text-fg-muted")}
						/>
						<InfoRow
							className="p-0"
							label={t`Liquidation Price`}
							value={
								<bdi dir="ltr">
									{formatPrice(positionValuesCurrent ? position.liquidationPx : undefined, {
										szDecimals: positionRef.szDecimals,
										style: priceStyle,
									})}
								</bdi>
							}
							valueClassName="font-medium"
						/>
						<InfoRow
							className="p-0 border-t border-stroke-weak pt-3"
							label={t`Unrealized P&L`}
							value={
								<>
									<bdi dir="ltr">{unrealizedPnlDisplay}</bdi>
									{positionValuesCurrent && (
										<span className="ms-1 font-normal text-fg-muted">
											(<bdi dir="ltr">{formatPercent(roe, 1)}</bdi>)
										</span>
									)}
								</>
							}
							valueClassName={cn("font-semibold", positionValuesCurrent && getValueColorClass(unrealizedPnl))}
						/>
					</div>
				</ModalContent>

				<div className="px-4 pb-4 max-[1001px]:pt-2 max-[1001px]:pb-3 min-[1001px]:relative min-[1001px]:min-h-0 min-[1001px]:overflow-y-auto">
					<TpSlSection
						disabled={isSubmitting}
						side={side}
						referencePrice={entryPx}
						size={effectiveOrderSize}
						szDecimals={positionRef.szDecimals}
						tpPrice={tpDisplayPrice}
						slPrice={slDisplayPrice}
						onTpPriceChange={(value) => handlePriceChange("tp", value)}
						onSlPriceChange={(value) => handlePriceChange("sl", value)}
						onTpPriceBlur={() => handlePriceBlur("tp")}
						onSlPriceBlur={() => handlePriceBlur("sl")}
						tpError={shownErrors.tp}
						slError={shownErrors.sl}
						quickPercentMode="roe"
						leverage={leverage}
						triggerValidationPrice={markPx}
						mobileTouchSafe
						preserveFinancialPrecision
						quoteSymbol={quoteSymbol}
						pnlCollateralSymbol={collateralSymbol}
						linkedReturnInputs={{
							unitLabel: returnUnitLabel,
							onUnitToggle: handleReturnUnitToggle,
							tp: {
								ariaLabel: t`Take profit return`,
								placeholder: t`Profit`,
								value: getLinkedReturnValue("tp"),
								onChange: (value) => handleLinkedReturnChange("tp", value),
								onBlur: () => handleLinkedReturnBlur("tp"),
							},
							sl: {
								ariaLabel: t`Stop loss return`,
								placeholder: t`Loss`,
								value: getLinkedReturnValue("sl"),
								onChange: (value) => handleLinkedReturnChange("sl", value),
								onBlur: () => handleLinkedReturnBlur("sl"),
							},
						}}
					/>

					<div className="mt-4 space-y-3 border-t border-market-close-stroke-card pt-4 max-[1001px]:mt-3 max-[1001px]:space-y-2 max-[1001px]:pt-1">
						<fieldset
							aria-label={t`TP/SL size scope`}
							className="hidden grid-cols-2 overflow-hidden rounded-[10px] border border-market-close-stroke-card min-[1001px]:grid"
						>
							<button
								type="button"
								aria-pressed={!configureAmount}
								onClick={() => setConfigureAmount(false)}
								disabled={isSubmitting}
								className={cn(
									"min-h-9 px-3 text-xs font-semibold transition-colors duration-150",
									!configureAmount
										? "bg-market-close-control text-market-close-on-control"
										: "bg-modal text-market-close-muted hover:bg-market-close-hover",
								)}
							>
								{t`Whole position`}
							</button>
							<button
								type="button"
								aria-pressed={configureAmount}
								onClick={() => setConfigureAmount(true)}
								disabled={isSubmitting}
								className={cn(
									"min-h-9 border-l border-market-close-stroke-card px-3 text-xs font-semibold transition-colors duration-150",
									configureAmount
										? "bg-market-close-control text-market-close-on-control"
										: "bg-modal text-market-close-muted hover:bg-market-close-hover",
								)}
							>
								{t`Partial amount`}
							</button>
						</fieldset>

						<div className="grid grid-cols-2 justify-items-start gap-x-2 min-[1001px]:hidden">
							<Checkbox
								checked={configureAmount}
								onCheckedChange={(checked) => setConfigureAmount(checked === true)}
								disabled={isSubmitting}
								label={t`Configure amount`}
								className="me-1 min-h-11 items-center gap-2"
								controlClassName="size-5 !rounded-[5px] border-market-close-stroke-control bg-modal transition-all duration-[120ms] focus-visible:border-market-close-focus data-checked:border-market-close-control data-checked:bg-market-close-control"
								indicatorClassName="text-market-close-on-control [&>svg]:size-3"
								labelClassName="text-[13px] font-normal text-market-close-muted"
							/>
							{isMobile ? limitExecutionOption : null}
						</div>

						{configureAmount ? (
							<div>
								<NumberInput
									aria-label={t`Configured TP/SL amount`}
									aria-describedby={shownErrors.size ? amountErrorId : undefined}
									value={sizeInput}
									onChange={(event) => {
										setSizeInput(event.target.value);
									}}
									maxAllowedDecimals={positionRef.szDecimals}
									min={0}
									maxLabel={t`Max`}
									onMaxClick={() => setSizeInput(toBig(size)?.toFixed(positionRef.szDecimals, 0) ?? "")}
									suffix={sizeSymbol}
									mobileSafe
									className="h-11 rounded-[10px] border-market-close-stroke-input bg-modal text-right font-semibold tabular-nums max-[1001px]:text-start max-[1001px]:rtl:text-right"
									disabled={isSubmitting}
								/>
								<div className="mt-2 grid min-w-0 grid-cols-[minmax(0,1fr)_64px] items-center gap-2">
									<TradeSizeSlider
										value={amountPercent}
										onPercentChange={handleAmountPercentChange}
										onPercentCommit={handleAmountPercentCommit}
										onPercentCancel={handleAmountPercentCancel}
										onPercentInteractionStart={handleAmountPercentStart}
										onPercentInteractionEnd={handleAmountPercentEnd}
										interactionIdentity={amountInteractionIdentity}
										ariaLabel={t`Size (%)`}
										ariaInvalid={!partialSizeValid}
										ariaDescribedBy={shownErrors.size ? amountErrorId : undefined}
										disabled={!amountEditingAvailable}
									/>
									<SizePercentInput
										value={amountPercent}
										interactionIdentity={amountInteractionIdentity}
										onPercentChange={handleAmountPercentChange}
										ariaLabel={t`Size (%)`}
										ariaInvalid={!partialSizeValid}
										ariaDescribedBy={shownErrors.size ? amountErrorId : undefined}
										disabled={!amountEditingAvailable}
										mobileSafe
										frameClassName="h-8 w-16 shrink-0 px-2"
									/>
								</div>
								{shownErrors.size ? (
									<p id={amountErrorId} className="mt-1 text-xs text-error">
										{shownErrors.size}
									</p>
								) : null}
							</div>
						) : null}

						{isMobile ? null : limitExecutionOption}

						{isLimitExecution ? (
							<div className="grid grid-cols-2 gap-2">
								<div>
									<FieldLabel htmlFor={tpLimitInputId} className="mb-1.5 block min-[1001px]:hidden">
										{t`Take profit limit`}
									</FieldLabel>
									<NumberInput
										id={tpLimitInputId}
										aria-label={t`Take profit limit price`}
										aria-describedby={shownErrors.tpLimit ? tpLimitErrorId : undefined}
										placeholder={t`Take profit limit`}
										value={tpLimitPriceInput}
										onChange={(event) => {
											setTpLimitPriceInput(event.target.value);
										}}
										min={0}
										mobileSafe
										className="h-11 rounded-[10px] border-market-close-stroke-input bg-modal font-semibold tabular-nums rtl:text-right"
										disabled={isSubmitting || !hasTp}
									/>
									{shownErrors.tpLimit ? (
										<p id={tpLimitErrorId} className="mt-1 text-xs text-error">
											{shownErrors.tpLimit}
										</p>
									) : null}
								</div>
								<div>
									<FieldLabel htmlFor={slLimitInputId} className="mb-1.5 block min-[1001px]:hidden">
										{t`Stop loss limit`}
									</FieldLabel>
									<NumberInput
										id={slLimitInputId}
										aria-label={t`Stop loss limit price`}
										aria-describedby={shownErrors.slLimit ? slLimitErrorId : undefined}
										placeholder={t`Stop loss limit`}
										value={slLimitPriceInput}
										onChange={(event) => {
											setSlLimitPriceInput(event.target.value);
										}}
										min={0}
										mobileSafe
										className="h-11 rounded-[10px] border-market-close-stroke-input bg-modal font-semibold tabular-nums rtl:text-right"
										disabled={isSubmitting || !hasSl}
									/>
									{shownErrors.slLimit ? (
										<p id={slLimitErrorId} className="mt-1 text-xs text-error">
											{shownErrors.slLimit}
										</p>
									) : null}
								</div>
							</div>
						) : null}

						{shownErrors.plan ? <p className="text-xs text-error">{shownErrors.plan}</p> : null}
						<p className="text-2xs leading-relaxed text-market-close-subtle">
							{t`By default, TP/SL applies to the whole position and submits a market order when mark price reaches the trigger. Configure an amount to keep a fixed size, or select limit execution to submit at your limit price.`}
						</p>
						{showSlippageWarning ? (
							<div
								data-testid="position-tpsl-slippage-warning"
								className="flex items-start gap-2 rounded-16 border border-stroke-warning-weak bg-warning-soft p-3 text-xs text-warning"
							>
								<WarningIcon aria-hidden="true" weight="fill" className="mt-0.5 size-3.5 shrink-0 text-icon-warning" />
								<p className="leading-relaxed">
									{t`A market TP/SL may fill with large slippage because of this position's size. To reduce slippage, use limit execution with a limit price, or configure a smaller amount.`}
								</p>
							</div>
						) : null}
					</div>

					{guardMessage && (
						<div className="mt-3 px-2 py-1.5 rounded-8 bg-warning-soft border border-stroke-warning-weak text-xs text-warning">
							{guardMessage}
						</div>
					)}
				</div>
			</div>

			<ModalFooter className="max-[1001px]:grid max-[1001px]:grid-cols-2 max-[1001px]:gap-2 max-[1001px]:border-t max-[1001px]:border-stroke-weak max-[1001px]:pt-3">
				<Button
					size="sm"
					variant="ghost"
					intent="neutral"
					onClick={() => handleOpenChange(false)}
					disabled={isSubmitting}
					className="max-[1001px]:min-h-11 max-[1001px]:rounded-[10px] max-[1001px]:border max-[1001px]:border-market-close-stroke-input max-[1001px]:text-market-close-fg"
				>
					{t`Cancel`}
				</Button>
				<TradingActionButton
					onClick={handleSubmit}
					isActivationLocked={isAmountGestureActive}
					disabled={!canSubmit}
					containerClassName="max-[1001px]:w-full"
					className="min-w-24 max-[1001px]:min-h-11 max-[1001px]:w-full max-[1001px]:rounded-[10px]"
				>
					{t`Confirm`}
				</TradingActionButton>
			</ModalFooter>
		</PositionRiskDialogShell>
	);
}

interface StatusProps {
	open: boolean;
	isMobile: boolean;
	position: TpSlPositionTarget;
	message?: string;
	loading?: boolean;
	onClose: (open: boolean) => void;
}

function PositionTpSlStatus({ open, isMobile, position, message, loading = false, onClose }: StatusProps) {
	const { t } = useLingui();
	return (
		<PositionRiskDialogShell open={open} onOpenChange={onClose} isMobile={isMobile} dismissible>
			<PositionHeader coin={position.coin} isLong={position.isLong} />
			<ModalContent className="max-[1001px]:px-4 max-[1001px]:pt-3">
				{message ? (
					<div className="flex min-h-28 items-center justify-center text-sm text-fg-muted">{message}</div>
				) : (
					<DataPendingState loading={loading} />
				)}
			</ModalContent>
			<ModalFooter className="max-[1001px]:px-4 max-[1001px]:pt-0 max-[1001px]:pb-4">
				<Button
					size="sm"
					variant="ghost"
					intent="neutral"
					onClick={() => onClose(false)}
					className="max-[1001px]:min-h-11 max-[1001px]:w-full max-[1001px]:rounded-[10px] max-[1001px]:border max-[1001px]:border-market-close-stroke-input"
				>
					{t`Close`}
				</Button>
			</ModalFooter>
		</PositionRiskDialogShell>
	);
}

function PositionHeader({ coin, isLong }: { coin: string; isLong: boolean }) {
	const { t } = useLingui();
	return (
		<ModalHeader className="pe-4 max-[1001px]:gap-1 max-[1001px]:border-b-0 max-[1001px]:pt-7 max-[1001px]:pb-2">
			<ModalTitle>{t`Manage TP/SL`}</ModalTitle>
			<div className="flex items-center gap-1.5">
				<span
					className={cn("h-4 w-0.5 shrink-0 rounded-full", isLong ? "bg-success" : "bg-error")}
					aria-hidden="true"
				/>
				<AssetDisplay coin={coin} />
				<span className="text-xs text-fg-muted">· {isLong ? t`Long position` : t`Short position`}</span>
			</div>
		</ModalHeader>
	);
}
