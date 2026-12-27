import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Plural, useLingui } from "@lingui/react/macro";
import { ListIcon, PencilIcon } from "@phosphor-icons/react";
import {
	Button,
	Checkbox,
	Select,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
	Tooltip,
} from "@sairn/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DEFAULT_QUOTE_TOKEN, FALLBACK_VALUE_PLACEHOLDER, HL_ALL_DEXS } from "@/config/app";
import { getMarketQuoteToken } from "@/domain/trade/balances";
import {
	type CancelAllConfirmationBlockReason,
	type CancelAllConfirmationSnapshot,
	createCancelAllConfirmationSnapshot,
	validateCancelAllConfirmationSnapshot,
} from "@/domain/trade/cancel-all-orders-confirmation";
import { isLiveMarkPriceReady } from "@/domain/trade/market-price";
import {
	buildOpenOrderCancelActions,
	getPartialOpenOrderCancel,
	isConfirmedOpenOrderCancelResponse,
} from "@/domain/trade/open-order-cancel";
import {
	buildOpenOrderModifyPlan,
	canResolveOrderEditMarket,
	createOpenOrderModifyTarget,
	formatOpenOrderEditValue,
	getOpenOrderModifyCapabilities,
	isReduceOnlyBatchModify,
	type OpenOrderModifyBlockReason,
	type OpenOrderModifyField,
	type OpenOrderModifyMarketBinding,
	type OpenOrderModifyTarget,
	openOrderModifyParamsEqual,
} from "@/domain/trade/open-order-modification";
import { isAmbiguousExchangeRequestError } from "@/domain/trade/order-tracking";
import { throwIfAnyResponseError } from "@/domain/trade/orders";
import {
	getToolbarOrderMetrics,
	getToolbarTriggerConditionOperator,
	isToolbarOrderNearMark,
	matchesToolbarOrderFilters,
	type ToolbarOrderDirectionFilter,
	type ToolbarOrderTypeFilter,
} from "@/domain/trade/trading-toolbar-metrics";
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { useOrderDisplayLabels } from "@/hooks/trade/use-order-display-labels";
import { useGeoRestriction } from "@/hooks/use-geo-restriction";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { type ActionFailure, formatActionFailure } from "@/lib/errors/action-error";
import { formatDateTime, type NumberFormatters, useNumberFormat } from "@/lib/format";
import { assertTradingRegionAllowed, readTradingRegionVerdict } from "@/lib/geo/trading-region";
import {
	type ExchangeParams,
	type SubscriptionStatus,
	useExchange,
	useHyperliquid,
	useMarkets,
	useMarketsInfo,
	useSubscription,
} from "@/lib/hyperliquid";
import { settleModifyReceipt } from "@/lib/trade/modify-receipt";
import {
	isClosePositionOrder,
	isMarketTriggerOrder,
	isStopOrder,
	isTakeProfitOrder,
	type OpenOrder,
} from "@/lib/trade/open-orders";
import {
	ensurePendingTradingActionFeedback,
	settlePartialOrderCancellation,
	syncPendingTradingActionFeedback,
	updatePendingTradingActionFeedback,
} from "@/lib/trade/pending-trading-action-feedback";
import { classifyTradingActionError } from "@/lib/trade/trading-action-failure";
import { getTrailingStopConditionLabels } from "@/lib/trade/trailing-stop-condition";
import type { Side } from "@/lib/trade/types";
import { useOrderEntryActions } from "@/stores/use-order-entry-store";
import type { OrderQueueItem } from "@/stores/use-order-queue-store";
import {
	getPendingTradingActionActions,
	modificationTargetsOid,
	usePendingOrderCancellations,
	usePendingOrderModifications,
} from "@/stores/use-pending-trading-action-store";
import { CancelAllOrdersModal } from "./cancel-all-orders-modal";
import { DesktopTabToolbarPortal } from "./desktop-tab-toolbar-portal";
import { OrderInlineEdit } from "./order-inline-edit";
import { PassiveDataPlaceholder } from "./passive-data-placeholder";
import { ConnectPlaceholder, Placeholder } from "./placeholder";
import {
	positionsPanelRowHoverClass,
	positionsPanelRowStripeClass,
	positionsPanelTableBodyClass,
	positionsPanelTableCellClass,
	positionsPanelTableHeadClass,
	positionsPanelTableHeaderRowClass,
	positionsPanelTableShellClass,
	positionsPanelTabRootClass,
} from "./positions-panel-table-styles";

const ordersTableHeadClass =
	"flex h-[33px] min-w-0 items-center px-0 py-0 text-[11px] font-semibold normal-case tracking-normal text-market-close-subtle";
const ordersTableCellClass = "flex h-[60px] min-w-0 items-center px-0 py-0 text-[13px] text-market-close-fg";
const ordersTableGridClass =
	"grid grid-cols-[126px_84px_70px_60px_100px_84px_104px_66px_52px_minmax(0,1fr)_104px_88px] gap-x-3 px-5";

type CancelScope = "row" | "selected" | "all";
interface CancelCallbacks {
	onSettled?: () => void;
}

type OrderValidationErrorCode =
	| "cancellation-response-unconfirmed"
	| "failed-to-cancel"
	| "failed-to-modify"
	| "order-markets-unavailable"
	| "previous-modification-unconfirmed"
	| "trading-data-changed"
	| "modification-unconfirmed";

type OrderValidationError =
	| { kind: "cancel-block"; reason: CancelAllConfirmationBlockReason }
	| { kind: "modify-block"; reason: OpenOrderModifyBlockReason }
	| { kind: "code"; code: OrderValidationErrorCode }
	| { kind: "failure"; failure: ActionFailure };

class OrderValidationErrorCause extends Error {
	constructor(
		readonly validationError: OrderValidationError,
		message: string,
	) {
		super(message);
		this.name = "OrderValidationErrorCause";
	}
}

interface CancelAllDialogSnapshot {
	confirmation: CancelAllConfirmationSnapshot;
	orders: readonly OpenOrder[];
}

type ModifyPhase = "idle" | "submitting" | "awaiting";

interface ModifyExecutionContext {
	actionId: string;
	guardPasses: number;
	target: OpenOrderModifyTarget;
	value: string;
	normalizedValue: string;
	params: ExchangeParams<"batchModify">;
}

interface ModifyLiveContext {
	clientKey: string;
	env: "Mainnet" | "Testnet";
	snapshotOwner: string;
	snapshotStatus: SubscriptionStatus;
	isSnapshotStale: boolean;
	orders: readonly OpenOrder[];
	getMarketBinding: (coin: string) => OpenOrderModifyMarketBinding | null;
}

interface CancelExecutionContext {
	actionId: string;
	guardPasses: number;
	confirmation: CancelAllConfirmationSnapshot;
	orders: readonly Pick<OpenOrder, "coin" | "oid">[];
	params: ExchangeParams<"cancel">;
}

interface EditReturnTarget {
	field: OpenOrderModifyField;
	oid: number;
}

interface SelectedOrdersState {
	ids: Set<number>;
	ownerKey: string | null;
}

const EMPTY_SELECTED_ORDER_IDS = new Set<number>();

function normalizeSessionOwner(owner: string | null | undefined): string | null {
	if (!owner || owner === "disconnected") return null;
	return owner.toLowerCase();
}

function getTradingSessionKey(
	clientKey: string,
	snapshotOwner: string | null | undefined,
	env: "Mainnet" | "Testnet",
): string | null {
	const clientOwner = normalizeSessionOwner(clientKey);
	const normalizedSnapshotOwner = normalizeSessionOwner(snapshotOwner);
	if (!clientOwner || clientOwner !== normalizedSnapshotOwner) return null;
	return `${env}:${clientOwner}`;
}

function cancelParamsEqual(left: ExchangeParams<"cancel">, right: ExchangeParams<"cancel">): boolean {
	return (
		left.cancels.length === right.cancels.length &&
		left.cancels.every((cancel, index) => {
			const other = right.cancels[index];
			return other?.a === cancel.a && other.o === cancel.o;
		})
	);
}

function getModificationExpectation(field: OpenOrderModifyField, value: string) {
	if (field === "size") return { expectedSize: value };
	if (field === "limitPrice") return { expectedLimitPx: value };
	return { expectedTriggerPx: value };
}

function getOrderEditValue(
	order: OpenOrder,
	field: OpenOrderModifyField,
	market: OpenOrderModifyMarketBinding,
): string {
	if (field === "size") return formatOpenOrderEditValue(order.sz, field, market);
	if (field === "limitPrice") return formatOpenOrderEditValue(order.limitPx, field, market);
	return formatOpenOrderEditValue(order.triggerPx, field, market);
}

function getOrderEditTriggerId(oid: number, field: OpenOrderModifyField): string {
	return `order-edit-${oid}-${field}`;
}

function getCurrentOrderTriggerConditionLabel(
	condition: string,
	triggerPx: string,
	numberFormat: NumberFormatters,
): string | null {
	const operator = getToolbarTriggerConditionOperator(condition);
	if (!operator) return null;
	return `${operator} ${numberFormat.formatNumber(triggerPx)}`;
}

interface Props {
	toolbarTarget?: HTMLElement | null;
}

export function OrdersTab({ toolbarTarget }: Props = {}) {
	const { t } = useLingui();
	const numberFormat = useNumberFormat();
	const queryClient = useQueryClient();
	useGeoRestriction();
	const { address, isConnected } = useWalletSession();
	const navigateToMarket = useMarketNavigation();
	const { setSide } = useOrderEntryActions();

	function handleSelectMarket(name: string, side: Side) {
		navigateToMarket(name);
		setSide(side);
	}
	const {
		data: openOrdersEvent,
		status,
		isStale,
	} = useSubscription(
		"openOrders",
		{ user: address ?? "0x0", dex: HL_ALL_DEXS },
		{ enabled: isConnected && !!address },
	);
	const { clientKey, env } = useHyperliquid();
	const markets = useMarkets();
	const isMarketCatalogReady = !markets.isLoading && !markets.error;
	const { getMarketInfo } = useMarketsInfo();
	const openOrders = openOrdersEvent?.orders ?? [];
	const hasCurrentOrders = status === "active" && !isStale && openOrdersEvent !== undefined;
	const selectionSessionKey = getTradingSessionKey(clientKey, address, env);
	const [selectedOrders, setSelectedOrders] = useState<SelectedOrdersState>(() => ({
		ids: new Set(),
		ownerKey: selectionSessionKey,
	}));
	const pendingModifications = usePendingOrderModifications();
	const pendingCancellations = usePendingOrderCancellations();
	const normalizedClientOwner = normalizeSessionOwner(clientKey);
	const sessionModifications = normalizedClientOwner
		? pendingModifications.filter((action) => action.env === env && action.owner === normalizedClientOwner)
		: [];
	const sessionCancellations = normalizedClientOwner
		? pendingCancellations.filter((action) => action.env === env && action.owner === normalizedClientOwner)
		: [];
	const sharedCancellingOids = new Set(sessionCancellations.flatMap((action) => action.oids));
	const selectedOrderIds =
		selectedOrders.ownerKey === selectionSessionKey ? selectedOrders.ids : EMPTY_SELECTED_ORDER_IDS;
	const [pendingScopes, setPendingScopes] = useState<Set<CancelScope>>(() => new Set());
	const [cancelAllOpen, setCancelAllOpen] = useState(false);
	const [cancelAllSnapshot, setCancelAllSnapshot] = useState<CancelAllDialogSnapshot | null>(null);
	const [orderTypeFilter, setOrderTypeFilter] = useState<ToolbarOrderTypeFilter>("all");
	const [orderDirectionFilter, setOrderDirectionFilter] = useState<ToolbarOrderDirectionFilter>("all");
	const [cancelValidationError, setCancelValidationErrorState] = useState<OrderValidationError | null>(null);
	const [cancelValidationActionId, setCancelValidationActionId] = useState<string | null>(null);
	const [editTarget, setEditTarget] = useState<OpenOrderModifyTarget | null>(null);
	const [editValue, setEditValue] = useState("");
	const [modifyPhase, setModifyPhaseState] = useState<ModifyPhase>("idle");
	const [modifyValidationError, setModifyValidationErrorState] = useState<OrderValidationError | null>(null);
	const [modifyValidationActionId, setModifyValidationActionId] = useState<string | null>(null);
	const modifyErrorId = useId();
	const cancelAllSubmittingRef = useRef(false);
	const cancelExecutionRef = useRef<CancelExecutionContext | null>(null);
	const editTargetRef = useRef<OpenOrderModifyTarget | null>(null);
	const editValueRef = useRef("");
	const modifyPhaseRef = useRef<ModifyPhase>("idle");
	const modifyExecutionRef = useRef<ModifyExecutionContext | null>(null);
	const editReturnTargetRef = useRef<EditReturnTarget | null>(null);
	const orderTypeFilterRef = useRef<HTMLDivElement>(null);
	const selectionSessionKeyRef = useRef(selectionSessionKey);
	const localTradingSessionKeyRef = useRef(selectionSessionKey);
	const mountedRef = useRef(false);
	selectionSessionKeyRef.current = selectionSessionKey;
	const visibleCancelValidationErrorDescriptor =
		cancelValidationActionId && !sessionCancellations.some((action) => action.id === cancelValidationActionId)
			? null
			: cancelValidationError;
	const visibleModifyValidationErrorDescriptor =
		modifyValidationActionId && !sessionModifications.some((action) => action.id === modifyValidationActionId)
			? null
			: modifyValidationError;
	const visibleCancelValidationError = getValidationErrorMessage(visibleCancelValidationErrorDescriptor);
	const visibleModifyValidationError = getValidationErrorMessage(visibleModifyValidationErrorDescriptor);

	function setCancelValidationError(error: OrderValidationError | null, actionId: string | null = null) {
		setCancelValidationErrorState(error);
		setCancelValidationActionId(actionId);
	}

	function reportCancelFeedback(error: OrderValidationError, actionId: string | null = null) {
		setCancelValidationError(error, actionId);
		const message = getValidationErrorMessage(error) ?? "";
		if (actionId) return;
		if (error.kind === "cancel-block") {
			toast.warning(message);
		} else {
			toast.error(message);
		}
	}

	function setModifyValidationError(error: OrderValidationError | null, actionId: string | null = null) {
		setModifyValidationErrorState(error);
		setModifyValidationActionId(actionId);
	}

	function setSelectedOrderIds(nextIds: Set<number> | ((current: Set<number>) => Set<number>)) {
		const expectedSessionKey = selectionSessionKey;
		setSelectedOrders((current) => {
			if (selectionSessionKeyRef.current !== expectedSessionKey) return current;
			const currentIds = current.ownerKey === expectedSessionKey ? current.ids : EMPTY_SELECTED_ORDER_IDS;
			return {
				ids: typeof nextIds === "function" ? nextIds(currentIds) : nextIds,
				ownerKey: expectedSessionKey,
			};
		});
	}

	useLayoutEffect(() => {
		setSelectedOrders((current) =>
			current.ownerKey === selectionSessionKey
				? current
				: {
						ids: new Set(),
						ownerKey: selectionSessionKey,
					},
		);
	}, [selectionSessionKey]);

	useLayoutEffect(() => {
		if (editTarget !== null) return;
		const target = editReturnTargetRef.current;
		if (!target) return;
		editReturnTargetRef.current = null;
		const editTrigger = document.getElementById(getOrderEditTriggerId(target.oid, target.field));
		if (editTrigger instanceof HTMLButtonElement && !editTrigger.disabled) {
			editTrigger.focus();
			return;
		}
		const typeFilterTrigger = orderTypeFilterRef.current?.querySelector<HTMLButtonElement>('[role="combobox"]');
		if (typeFilterTrigger && !typeFilterTrigger.disabled) typeFilterTrigger.focus();
	}, [editTarget]);

	function getMarketBinding(coin: string): OpenOrderModifyMarketBinding | null {
		if (!isMarketCatalogReady) return null;
		const market = markets.getMarket(coin);
		if (!market) return null;
		const marketInfo = getMarketInfo(coin);
		return {
			coin,
			assetId: market.assetId,
			szDecimals: market.szDecimals,
			kind: market.kind,
			markPx: isLiveMarkPriceReady(
				marketInfo?.markPriceStatus ?? "loading",
				marketInfo?.markPx,
				marketInfo?.markPriceReceivedAt,
			)
				? marketInfo?.markPx
				: undefined,
		};
	}

	const liveModifyContextRef = useRef<ModifyLiveContext>({
		clientKey,
		env,
		snapshotOwner: address ?? "disconnected",
		snapshotStatus: status,
		isSnapshotStale: isStale,
		orders: openOrders,
		getMarketBinding,
	});
	liveModifyContextRef.current = {
		clientKey,
		env,
		snapshotOwner: address ?? "disconnected",
		snapshotStatus: status,
		isSnapshotStale: isStale,
		orders: openOrders,
		getMarketBinding,
	};

	function isCancelExecutionCurrent(execution: CancelExecutionContext): boolean {
		const live = liveModifyContextRef.current;
		return (
			cancelExecutionRef.current === execution &&
			normalizeSessionOwner(live.clientKey) === execution.confirmation.owner &&
			normalizeSessionOwner(live.snapshotOwner) === execution.confirmation.owner &&
			live.env === execution.confirmation.env
		);
	}

	function setModifyPhase(nextPhase: ModifyPhase) {
		modifyPhaseRef.current = nextPhase;
		setModifyPhaseState(nextPhase);
	}

	function getModifyPhase(): ModifyPhase {
		return modifyPhaseRef.current;
	}

	function getModifyBlockMessage(reason: OpenOrderModifyBlockReason): string {
		return t(getModifyBlockDescriptor(reason));
	}

	function getModifyBlockDescriptor(reason: OpenOrderModifyBlockReason): MessageDescriptor {
		switch (reason) {
			case "ambiguous-order":
			case "order-changed":
			case "order-not-open":
				return msg`This order changed or is no longer open. Refresh and try again.`;
			case "grouped-order":
				return msg`Orders with linked TP/SL orders cannot be modified here.`;
			case "invalid-market-binding":
			case "market-binding-changed":
				return msg`Market metadata changed. Refresh and try again.`;
			case "invalid-order-shape":
				return msg`This order has incomplete data and cannot be modified. Refresh and try again.`;
			case "invalid-owner":
				return msg`Reconnect the trading account before modifying this order.`;
			case "invalid-price":
				return msg`Enter a valid price using the market's price precision.`;
			case "invalid-size":
				return msg`Enter a valid size using the market's size precision.`;
			case "invalid-trigger-direction":
				return msg`The trigger price is invalid for this order direction.`;
			case "mark-price-unavailable":
				return msg`Mark price is unavailable. Wait for market data and try again.`;
			case "no-change":
				return msg`Enter a different value before confirming.`;
			case "position-tpsl":
				return msg`Position TP/SL orders must be edited from the position controls.`;
			case "session-changed":
				return msg`The trading account or network changed. Reopen the editor and try again.`;
			case "size-exceeds-remaining":
				return msg`Size cannot exceed the order's remaining size.`;
			case "snapshot-not-ready":
				return msg`Open orders are refreshing. Wait for live data and try again.`;
			case "trigger-price-not-applicable":
				return msg`This order does not have an editable trigger price.`;
			case "unsupported-market-order":
				return msg`Market orders cannot be modified after submission.`;
			case "unsupported-order-type":
			case "unsupported-system-order":
			case "unsupported-tif":
				return msg`This order type cannot be modified safely. Cancel and replace it instead.`;
		}
	}

	function getValidationErrorMessage(error: OrderValidationError | null): string | null {
		if (!error) return null;
		if (error.kind === "failure")
			return formatActionFailure(error.failure, (descriptor) => t(descriptor), numberFormat);
		return t(getValidationErrorDescriptor(error));
	}

	function getValidationErrorDescriptor(error: Exclude<OrderValidationError, { kind: "failure" }>): MessageDescriptor {
		switch (error.kind) {
			case "cancel-block":
				return getCancelAllBlockDescriptor(error.reason);
			case "modify-block":
				return getModifyBlockDescriptor(error.reason);
			case "code":
				switch (error.code) {
					case "cancellation-response-unconfirmed":
						return msg`The cancellation response could not be confirmed. Refresh open orders before retrying.`;
					case "failed-to-cancel":
						return msg`Failed to cancel order.`;
					case "failed-to-modify":
						return msg`Failed to modify order.`;
					case "order-markets-unavailable":
						return msg`Some order markets are unavailable. Refresh and try again.`;
					case "previous-modification-unconfirmed":
						return msg`The previous order modification is still unconfirmed. Refresh open orders before retrying.`;
					case "trading-data-changed":
						return msg`Trading data changed before the order modification could be submitted.`;
					case "modification-unconfirmed":
						return msg`The order update was not confirmed by live data. Refresh before retrying; cancellation remains available.`;
				}
		}
	}

	function createValidationErrorCause(error: OrderValidationError): OrderValidationErrorCause {
		return new OrderValidationErrorCause(error, getValidationErrorMessage(error) ?? "");
	}

	function getValidationErrorFromCause(
		cause: unknown,
		fallbackCode: Extract<OrderValidationError, { kind: "code" }>["code"],
	): OrderValidationError {
		if (cause instanceof OrderValidationErrorCause) return cause.validationError;
		const failure = classifyTradingActionError(cause);
		return failure ? { kind: "failure", failure } : { kind: "code", code: fallbackCode };
	}

	function getValidationErrorFeedback(error: OrderValidationError): Pick<OrderQueueItem, "error" | "message"> {
		if (error.kind === "failure") return { error: error.failure };
		if (error.kind === "code" && (error.code === "failed-to-cancel" || error.code === "failed-to-modify")) return {};
		return { message: getValidationErrorDescriptor(error) };
	}

	function buildPlanFromLive(target: OpenOrderModifyTarget, value: string) {
		const live = liveModifyContextRef.current;
		const market = live.getMarketBinding(target.order.coin);
		if (!market) return { status: "blocked", reason: "market-binding-changed" } as const;
		return buildOpenOrderModifyPlan({
			target,
			session: { owner: live.clientKey, env: live.env },
			snapshot: {
				owner: live.snapshotOwner,
				env: live.env,
				status: live.snapshotStatus === "active" && live.isSnapshotStale ? "subscribing" : live.snapshotStatus,
				orders: live.orders,
			},
			market,
			value,
		});
	}

	function assertModifyExecution(params: ExchangeParams<"batchModify">) {
		const execution = modifyExecutionRef.current;
		if (!execution || getModifyPhase() !== "submitting") {
			throw createValidationErrorCause({ kind: "code", code: "trading-data-changed" });
		}

		const currentPlan = buildPlanFromLive(execution.target, execution.value);
		if (currentPlan.status === "blocked") {
			throw createValidationErrorCause({ kind: "modify-block", reason: currentPlan.reason });
		}
		if (
			!openOrderModifyParamsEqual(currentPlan.params, execution.params) ||
			!openOrderModifyParamsEqual(params, execution.params)
		) {
			throw createValidationErrorCause({ kind: "code", code: "trading-data-changed" });
		}
		if (!isReduceOnlyBatchModify(params)) {
			assertTradingRegionAllowed(readTradingRegionVerdict(queryClient));
		}
		execution.guardPasses += 1;
		if (execution.guardPasses >= 2) {
			getPendingTradingActionActions().markModificationRequestStarted(execution.actionId);
		}
	}

	function assertCancelExecution(params: ExchangeParams<"cancel">) {
		const execution = cancelExecutionRef.current;
		if (!execution || !cancelParamsEqual(params, execution.params)) {
			throw createValidationErrorCause({ kind: "cancel-block", reason: "orders-changed" });
		}

		const live = liveModifyContextRef.current;
		const currentOrders = live.orders.filter((order) =>
			execution.orders.some((target) => target.coin === order.coin && target.oid === order.oid),
		);

		const reason = validateCancelAllConfirmationSnapshot(execution.confirmation, {
			owner: live.clientKey,
			snapshotOwner: live.snapshotOwner,
			env: live.env,
			isSnapshotReady: live.snapshotStatus === "active" && !live.isSnapshotStale,
			orders: currentOrders,
		});
		if (reason) throw createValidationErrorCause({ kind: "cancel-block", reason });
		execution.guardPasses += 1;
		if (execution.guardPasses >= 2) {
			getPendingTradingActionActions().markOrderCancellationRequestStarted(execution.actionId);
		}
	}

	const { mutateAsync: cancelOrdersAsync, reset: resetCancelError } = useExchange("cancel", {
		executionGuard: assertCancelExecution,
	});
	const { mutateAsync: modifyOrders, reset: resetModifyError } = useExchange("batchModify", {
		executionGuard: assertModifyExecution,
	});

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			cancelExecutionRef.current = null;
			modifyExecutionRef.current = null;
			modifyPhaseRef.current = "idle";
		};
	}, []);

	useLayoutEffect(() => {
		if (localTradingSessionKeyRef.current === selectionSessionKey) return;
		localTradingSessionKeyRef.current = selectionSessionKey;
		cancelExecutionRef.current = null;
		cancelAllSubmittingRef.current = false;
		setPendingScopes(new Set());
		setCancelAllOpen(false);
		setCancelAllSnapshot(null);
		setCancelValidationErrorState(null);
		setCancelValidationActionId(null);
		editTargetRef.current = null;
		editValueRef.current = "";
		modifyExecutionRef.current = null;
		modifyPhaseRef.current = "idle";
		editReturnTargetRef.current = null;
		setEditTarget(null);
		setEditValue("");
		setModifyValidationErrorState(null);
		setModifyValidationActionId(null);
		setModifyPhaseState("idle");
		resetCancelError();
		resetModifyError();
	}, [selectionSessionKey, resetCancelError, resetModifyError]);

	const displayedOrders = openOrders.filter((order) =>
		matchesToolbarOrderFilters(order, orderTypeFilter, orderDirectionFilter),
	);
	const selectableOrders = displayedOrders.filter((order) => !sharedCancellingOids.has(order.oid));
	const cancellableSelectedOrders = selectableOrders.filter((order) => selectedOrderIds.has(order.oid));
	const selectedCount = displayedOrders.filter((order) => selectedOrderIds.has(order.oid)).length;
	const allSelected = selectableOrders.length > 0 && cancellableSelectedOrders.length === selectableOrders.length;
	const someSelected = cancellableSelectedOrders.length > 0 && !allSelected;

	function handleOrderTypeFilterChange(value: string | null) {
		if (modifyPhaseRef.current !== "idle") return;
		if (editTargetRef.current) handleCancelEdit();
		setSelectedOrderIds(new Set());
		setOrderTypeFilter((value as ToolbarOrderTypeFilter | null) ?? "all");
	}

	function handleOrderDirectionFilterChange(value: string | null) {
		if (modifyPhaseRef.current !== "idle") return;
		if (editTargetRef.current) handleCancelEdit();
		setSelectedOrderIds(new Set());
		setOrderDirectionFilter((value as ToolbarOrderDirectionFilter | null) ?? "all");
	}

	function handleToggleAll(value: boolean | "indeterminate") {
		setSelectedOrderIds((current) => {
			const next = new Set(current);
			for (const order of selectableOrders) {
				if (value === true) next.add(order.oid);
				else next.delete(order.oid);
			}
			return next;
		});
	}

	function handleToggleOrder(orderId: number, value: boolean | "indeterminate") {
		setSelectedOrderIds((prev) => {
			const next = new Set(prev);
			if (value === true) {
				next.add(orderId);
			} else {
				next.delete(orderId);
			}
			return next;
		});
	}

	function handleCancel(ordersToCancel: OpenOrder[], nextScope: CancelScope, callbacks?: CancelCallbacks): boolean {
		if (ordersToCancel.length === 0 || modifyPhaseRef.current !== "idle" || cancelExecutionRef.current !== null) {
			return false;
		}

		const fresh = ordersToCancel.filter((order) => !sharedCancellingOids.has(order.oid));
		if (fresh.length === 0) return false;

		const cancels = buildOpenOrderCancelActions(fresh, markets.getAssetId);
		if (!cancels) {
			reportCancelFeedback({ kind: "code", code: "order-markets-unavailable" });
			return false;
		}

		const live = liveModifyContextRef.current;
		const confirmation = createCancelAllConfirmationSnapshot({
			owner: live.clientKey,
			snapshotOwner: live.snapshotOwner,
			env: live.env,
			isSnapshotReady: live.snapshotStatus === "active" && !live.isSnapshotStale,
			orders: fresh,
		});
		if (confirmation.status === "blocked") {
			reportCancelFeedback({ kind: "cancel-block", reason: confirmation.reason });
			return false;
		}

		const pendingAction = getPendingTradingActionActions().claimOrderCancellation({
			env: confirmation.snapshot.env,
			owner: confirmation.snapshot.owner,
			oids: fresh.map((order) => order.oid),
		});
		if (!pendingAction) return false;
		setCancelValidationError(null);
		ensurePendingTradingActionFeedback(pendingAction, "cancel");
		const execution: CancelExecutionContext = {
			actionId: pendingAction.id,
			guardPasses: 0,
			confirmation: confirmation.snapshot,
			orders: fresh.map(({ coin, oid }) => ({ coin, oid })),
			params: { cancels },
		};
		cancelExecutionRef.current = execution;

		setPendingScopes((prev) => {
			const next = new Set(prev);
			next.add(nextScope);
			return next;
		});
		resetCancelError();
		void executeCancellation(execution, fresh, nextScope, callbacks);
		return true;
	}

	async function executeCancellation(
		execution: CancelExecutionContext,
		fresh: OpenOrder[],
		nextScope: CancelScope,
		callbacks?: CancelCallbacks,
	): Promise<void> {
		const feedbackIdentity = {
			id: execution.actionId,
			owner: execution.confirmation.owner,
			env: execution.confirmation.env,
		};
		try {
			const response = await cancelOrdersAsync(execution.params);
			if (!isConfirmedOpenOrderCancelResponse(response, execution.params.cancels.length)) {
				getPendingTradingActionActions().markOrderCancellationAwaiting(execution.actionId);
				syncPendingTradingActionFeedback({ ...feedbackIdentity, phase: "awaiting" }, "cancel");
				if (mountedRef.current && isCancelExecutionCurrent(execution)) {
					reportCancelFeedback({ kind: "code", code: "cancellation-response-unconfirmed" }, execution.actionId);
				}
				return;
			}
			getPendingTradingActionActions().markOrderCancellationAccepted(execution.actionId);
			syncPendingTradingActionFeedback({ ...feedbackIdentity, phase: "awaiting" }, "cancel");
			if (!mountedRef.current || !isCancelExecutionCurrent(execution)) return;
			setSelectedOrderIds((prev) => {
				const next = new Set(prev);
				for (const order of fresh) next.delete(order.oid);
				return next;
			});
		} catch (cause) {
			const partialCancel = getPartialOpenOrderCancel(cause, execution.params.cancels.length);
			if (partialCancel) {
				const canceledOids = settlePartialOrderCancellation(
					feedbackIdentity,
					execution.orders.map((order) => order.oid),
					partialCancel,
				);
				if (mountedRef.current && isCancelExecutionCurrent(execution)) {
					setSelectedOrderIds((prev) => {
						const next = new Set(prev);
						for (const oid of canceledOids) next.delete(oid);
						return next;
					});
				}
			} else if (execution.guardPasses >= 2 && isAmbiguousExchangeRequestError(cause)) {
				getPendingTradingActionActions().markOrderCancellationUnconfirmed(execution.actionId);
				syncPendingTradingActionFeedback({ ...feedbackIdentity, phase: "unconfirmed" }, "cancel");
				if (mountedRef.current && isCancelExecutionCurrent(execution)) {
					reportCancelFeedback({ kind: "code", code: "cancellation-response-unconfirmed" }, execution.actionId);
				}
			} else {
				getPendingTradingActionActions().releaseOrderCancellation(execution.actionId);
				const validationError = getValidationErrorFromCause(cause, "failed-to-cancel");
				updatePendingTradingActionFeedback(feedbackIdentity, "cancel", {
					status: "failed",
					...getValidationErrorFeedback(validationError),
				});
				if (mountedRef.current && isCancelExecutionCurrent(execution)) {
					setCancelValidationError(validationError);
				}
			}
		} finally {
			if (mountedRef.current && isCancelExecutionCurrent(execution)) {
				cancelExecutionRef.current = null;
				setPendingScopes((prev) => {
					const next = new Set(prev);
					next.delete(nextScope);
					return next;
				});
				callbacks?.onSettled?.();
			}
		}
	}

	function handleCancelRow(ordersToCancel: OpenOrder[]) {
		handleCancel(ordersToCancel, "row");
	}

	function handleCancelSelected() {
		handleCancel(cancellableSelectedOrders, "selected");
	}

	function getCancelAllBlockDescriptor(reason: CancelAllConfirmationBlockReason): MessageDescriptor {
		switch (reason) {
			case "orders-changed":
				return msg`Open orders changed. Reopen the confirmation and try again.`;
			case "session-changed":
				return msg`The trading account or network changed. Reopen the confirmation and try again.`;
			case "snapshot-not-ready":
				return msg`Open orders are refreshing. Wait for live data and try again.`;
		}
	}

	function getCancelAllConfirmationInput() {
		return {
			owner: clientKey,
			snapshotOwner: address,
			env,
			isSnapshotReady: status === "active" && !isStale,
			orders: openOrders,
		} as const;
	}

	function handleRequestCancelAll() {
		if (openOrders.length === 0 || pendingScopes.size > 0 || cancelAllSubmittingRef.current) return;
		resetCancelError();
		setCancelValidationError(null);
		const result = createCancelAllConfirmationSnapshot(getCancelAllConfirmationInput());
		if (result.status === "blocked") {
			reportCancelFeedback({ kind: "cancel-block", reason: result.reason });
			return;
		}
		setCancelAllSnapshot({ confirmation: result.snapshot, orders: [...openOrders] });
		setCancelAllOpen(true);
	}

	function handleConfirmCancelAll() {
		if (cancelAllSubmittingRef.current || pendingScopes.size > 0) return;
		if (!cancelAllOpen || !cancelAllSnapshot) return;
		setCancelAllOpen(false);
		const reason = validateCancelAllConfirmationSnapshot(
			cancelAllSnapshot.confirmation,
			getCancelAllConfirmationInput(),
		);
		if (reason) {
			reportCancelFeedback({ kind: "cancel-block", reason });
			return;
		}
		cancelAllSubmittingRef.current = true;
		const started = handleCancel([...openOrders], "all", {
			onSettled: () => {
				cancelAllSubmittingRef.current = false;
			},
		});
		if (started) return;
		cancelAllSubmittingRef.current = false;
		const isOnlyPendingOrders =
			openOrders.length < cancelAllSnapshot.orders.length &&
			openOrders.every((order) => sharedCancellingOids.has(order.oid));
		if (isOnlyPendingOrders) reportCancelFeedback({ kind: "cancel-block", reason: "orders-changed" });
	}

	function handleCancelAllOpenChange(open: boolean) {
		if (cancelAllSubmittingRef.current || pendingScopes.size > 0) return;
		setCancelAllOpen(open);
	}

	function clearEditSession(error: OrderValidationError | null = null, actionId: string | null = null) {
		editTargetRef.current = null;
		editValueRef.current = "";
		modifyExecutionRef.current = null;
		setEditTarget(null);
		setEditValue("");
		setModifyValidationError(error, actionId);
		setModifyPhase("idle");
	}

	function handleStartEdit(order: OpenOrder, field: OpenOrderModifyField) {
		if (
			modifyPhaseRef.current !== "idle" ||
			pendingScopes.size > 0 ||
			sharedCancellingOids.has(order.oid) ||
			sessionModifications.some((action) => modificationTargetsOid(action, order.oid))
		) {
			return;
		}

		const market = getMarketBinding(order.coin);
		if (!canResolveOrderEditMarket(markets, market !== null)) return;
		if (!market) {
			toast.info(getModifyBlockMessage("invalid-market-binding"));
			return;
		}

		const result = createOpenOrderModifyTarget({ owner: clientKey, env, field, market, order });
		if (result.status === "blocked") {
			toast.info(getModifyBlockMessage(result.reason));
			return;
		}

		const value = getOrderEditValue(order, field, market);
		editReturnTargetRef.current = { field, oid: order.oid };
		editTargetRef.current = result.target;
		editValueRef.current = value;
		modifyExecutionRef.current = null;
		setEditTarget(result.target);
		setEditValue(value);
		setModifyValidationError(null);
		resetModifyError();
	}

	function handleEditValueChange(value: string) {
		if (modifyPhaseRef.current !== "idle") return;
		editValueRef.current = value;
		setEditValue(value);
		setModifyValidationError(null);
		resetModifyError();
	}

	function handleCancelEdit() {
		if (modifyPhaseRef.current !== "idle") return;
		clearEditSession();
		resetModifyError();
	}

	async function handleConfirmEdit() {
		if (getModifyPhase() !== "idle") return;
		const target = editTargetRef.current;
		if (!target || !canResolveOrderEditMarket(markets, markets.getMarket(target.order.coin) !== undefined)) return;

		const value = editValueRef.current;
		const plan = buildPlanFromLive(target, value);
		if (plan.status === "blocked") {
			setModifyValidationError({ kind: "modify-block", reason: plan.reason });
			return;
		}

		const pendingAction = getPendingTradingActionActions().claimModification({
			env: target.env,
			owner: target.owner,
			oid: target.order.oid,
			originalSize: target.order.sz,
			originalOrigSz: target.order.origSz,
			originalTriggerPx: target.order.triggerPx,
			originalLimitPx: target.order.limitPx,
			...getModificationExpectation(target.field, plan.normalizedValue),
		});
		if (!pendingAction) {
			setModifyValidationError({ kind: "code", code: "previous-modification-unconfirmed" });
			return;
		}
		ensurePendingTradingActionFeedback(pendingAction, "modify");
		const execution: ModifyExecutionContext = {
			actionId: pendingAction.id,
			guardPasses: 0,
			target,
			value,
			normalizedValue: plan.normalizedValue,
			params: plan.params,
		};
		modifyExecutionRef.current = execution;
		setModifyValidationError(null);
		resetModifyError();
		setModifyPhase("submitting");

		try {
			const result = await modifyOrders(plan.params);
			throwIfAnyResponseError(result.response?.data?.statuses);
			settleModifyReceipt(pendingAction, result.response?.data?.statuses);
			if (!mountedRef.current || modifyExecutionRef.current !== execution) return;
			const live = liveModifyContextRef.current;
			if (
				getModifyPhase() !== "submitting" ||
				live.clientKey === "disconnected" ||
				live.clientKey.toLowerCase() !== execution.target.owner ||
				live.snapshotOwner.toLowerCase() !== execution.target.owner ||
				live.env !== execution.target.env
			) {
				modifyExecutionRef.current = null;
				editTargetRef.current = null;
				editValueRef.current = "";
				setModifyPhase("idle");
				setEditTarget(null);
				setEditValue("");
				setModifyValidationError(null);
				return;
			}
			setModifyPhase("awaiting");
		} catch (cause) {
			if (execution.guardPasses >= 2 && isAmbiguousExchangeRequestError(cause)) {
				getPendingTradingActionActions().markModificationUnconfirmed(execution.actionId);
				syncPendingTradingActionFeedback({ ...pendingAction, phase: "unconfirmed" }, "modify");
				if (!mountedRef.current || modifyExecutionRef.current !== execution) return;
				const live = liveModifyContextRef.current;
				if (
					live.clientKey === "disconnected" ||
					live.clientKey.toLowerCase() !== execution.target.owner ||
					live.snapshotOwner.toLowerCase() !== execution.target.owner ||
					live.env !== execution.target.env
				) {
					modifyExecutionRef.current = null;
					setModifyPhase("idle");
					return;
				}
				const validationError = { kind: "code", code: "modification-unconfirmed" } as const;
				clearEditSession(validationError, execution.actionId);
				return;
			} else {
				getPendingTradingActionActions().resolveModification(execution.actionId);
				const validationError = getValidationErrorFromCause(cause, "failed-to-modify");
				updatePendingTradingActionFeedback(pendingAction, "modify", {
					status: "failed",
					...getValidationErrorFeedback(validationError),
				});
			}
			if (!mountedRef.current || modifyExecutionRef.current !== execution) return;
			const live = liveModifyContextRef.current;
			if (
				live.clientKey === "disconnected" ||
				live.clientKey.toLowerCase() !== execution.target.owner ||
				live.snapshotOwner.toLowerCase() !== execution.target.owner ||
				live.env !== execution.target.env
			) {
				modifyExecutionRef.current = null;
				setModifyPhase("idle");
				return;
			}
			const validationError = getValidationErrorFromCause(cause, "failed-to-modify");
			clearEditSession(validationError);
		}
	}

	useEffect(() => {
		if (modifyPhase !== "awaiting") return;
		const execution = modifyExecutionRef.current;
		if (!execution) return;
		const pending = pendingModifications.find((action) => action.id === execution.actionId);
		if (pending?.phase === "awaiting" || pending?.phase === "submitting") return;

		editTargetRef.current = null;
		editValueRef.current = "";
		modifyExecutionRef.current = null;
		modifyPhaseRef.current = "idle";
		setEditTarget(null);
		setEditValue("");
		setModifyValidationErrorState(
			pending?.phase === "unconfirmed" ? { kind: "code", code: "modification-unconfirmed" } : null,
		);
		setModifyValidationActionId(pending?.phase === "unconfirmed" ? execution.actionId : null);
		setModifyPhaseState("idle");
	}, [modifyPhase, pendingModifications]);

	const rowHandlersRef = useRef<OrderRowHandlers | null>(null);
	rowHandlersRef.current = {
		onToggle: handleToggleOrder,
		onCancel: handleCancelRow,
		onSelectMarket: handleSelectMarket,
		onStartEdit: handleStartEdit,
		onEditValueChange: handleEditValueChange,
		onCancelEdit: handleCancelEdit,
		onConfirmEdit: handleConfirmEdit,
	};
	const [rowHandlers] = useState<OrderRowHandlers>(() => ({
		onToggle: (orderId, value) => rowHandlersRef.current?.onToggle(orderId, value),
		onCancel: (orders) => rowHandlersRef.current?.onCancel(orders),
		onSelectMarket: (marketName, side) => rowHandlersRef.current?.onSelectMarket(marketName, side),
		onStartEdit: (order, field) => rowHandlersRef.current?.onStartEdit(order, field),
		onEditValueChange: (value) => rowHandlersRef.current?.onEditValueChange(value),
		onCancelEdit: () => rowHandlersRef.current?.onCancelEdit(),
		onConfirmEdit: () => rowHandlersRef.current?.onConfirmEdit(),
	}));

	const hasActiveModification = sessionModifications.some((action) => action.phase !== "unconfirmed");
	const isModifyLocked = modifyPhase !== "idle" || hasActiveModification;
	const disableCancelSelected =
		!hasCurrentOrders || pendingScopes.size > 0 || cancellableSelectedOrders.length === 0 || isModifyLocked;
	const showBulkActions = isConnected && hasCurrentOrders && openOrders.length > 0;
	const showSelection = showBulkActions && selectedCount > 0;
	const disableCancelAll = !hasCurrentOrders || pendingScopes.size > 0 || openOrders.length === 0 || isModifyLocked;
	const actionError = visibleCancelValidationError ?? visibleModifyValidationError;
	const modifyActionErrorId =
		visibleModifyValidationError && actionError === visibleModifyValidationError ? modifyErrorId : undefined;

	function renderPlaceholder() {
		if (!isConnected) return <ConnectPlaceholder>{t`Connect your wallet to view open orders.`}</ConnectPlaceholder>;
		if (!hasCurrentOrders) return <PassiveDataPlaceholder busy={status !== "error" && !isStale} />;
		return null;
	}

	const placeholder = renderPlaceholder();

	return (
		<div className={positionsPanelTabRootClass}>
			<DesktopTabToolbarPortal target={toolbarTarget}>
				<div
					data-testid="orders-toolbar-actions"
					className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 pb-2 font-market-close"
				>
					<span
						aria-hidden={!isConnected || !hasCurrentOrders}
						className="me-auto min-w-[7.5rem] shrink-0 aria-hidden:invisible text-xs text-market-close-muted tabular-nums"
					>
						<Plural value={openOrders.length} one="# order" other="# orders" />
					</span>

					<Select
						ref={orderTypeFilterRef}
						size="xxs"
						label={t`Order type`}
						value={orderTypeFilter}
						onValueChange={handleOrderTypeFilterChange}
						disabled={isModifyLocked}
						options={[
							{ value: "all", label: t`Type` },
							{ value: "limit", label: t`Limit` },
							{ value: "trigger", label: t`Trigger` },
						]}
						triggerClassName="h-[27px] min-w-14 max-w-32 !rounded-[7px] border-market-close-stroke-card bg-surface px-2.5 text-xs text-market-close-muted duration-[120ms] [&>*]:text-market-close-muted hover:border-market-close-control hover:[&>*]:text-market-close-fg focus-visible:border-market-close-focus focus-visible:!outline-none data-popup-open:border-market-close-control"
						popupClassName="font-market-close transition-opacity data-starting-style:scale-100 data-ending-style:scale-100"
						className="w-auto [&>label]:sr-only"
					/>
					<Select
						size="xxs"
						label={t`Direction`}
						value={orderDirectionFilter}
						onValueChange={handleOrderDirectionFilterChange}
						disabled={isModifyLocked}
						options={[
							{ value: "all", label: t`Direction` },
							{ value: "buy", label: t`Buy` },
							{ value: "sell", label: t`Sell` },
						]}
						triggerClassName="h-[27px] min-w-14 max-w-32 !rounded-[7px] border-market-close-stroke-card bg-surface px-2.5 text-xs text-market-close-muted duration-[120ms] [&>*]:text-market-close-muted hover:border-market-close-control hover:[&>*]:text-market-close-fg focus-visible:border-market-close-focus focus-visible:!outline-none data-popup-open:border-market-close-control"
						popupClassName="font-market-close transition-opacity data-starting-style:scale-100 data-ending-style:scale-100"
						className="w-auto [&>label]:sr-only"
					/>

					<span
						aria-hidden={!showSelection}
						className={cn("shrink-0 text-[11px] text-market-close-subtle tabular-nums", !showSelection && "invisible")}
					>
						<span className="inline-block min-w-[4ch] text-end">{selectedCount}</span> {t`selected`}
					</span>

					<Button
						variant="link"
						size="xs"
						aria-hidden={!showSelection}
						aria-label={showSelection ? t`Cancel selected orders` : undefined}
						onClick={handleCancelSelected}
						disabled={!showSelection || disableCancelSelected}
						className="aria-hidden:invisible h-[27px] min-h-0 px-1.5 text-xs font-semibold text-market-close-danger no-underline shadow-none transition-colors duration-[120ms] hover:text-market-close-danger/80 hover:no-underline active:not-data-disabled:scale-100"
					>
						{t`Cancel selected`}
					</Button>

					<Button
						variant="link"
						size="xs"
						aria-hidden={!showBulkActions}
						aria-label={showBulkActions ? t`Cancel all orders` : undefined}
						onClick={handleRequestCancelAll}
						disabled={!showBulkActions || disableCancelAll}
						className="aria-hidden:invisible ms-1.5 h-[27px] min-h-0 px-0 text-xs font-semibold text-market-close-danger no-underline shadow-none transition-colors duration-[120ms] hover:text-market-close-danger/80 hover:no-underline active:not-data-disabled:scale-100"
					>
						{t({ message: "Cancel all", context: "Current orders toolbar" })}
					</Button>
				</div>
			</DesktopTabToolbarPortal>
			{actionError ? (
				<div
					id={modifyActionErrorId}
					role={modifyActionErrorId ? "alert" : undefined}
					className="px-2.5 py-1 text-2xs text-error"
				>
					{actionError}
				</div>
			) : null}
			<div className={positionsPanelTableShellClass}>
				{placeholder ??
					(displayedOrders.length === 0 ? (
						<ScrollArea className="h-full w-full">
							<Table className="block min-w-[1280px] w-full font-market-close" containerClassName="!overflow-visible">
								<OrdersTableHeader
									allSelected={allSelected}
									someSelected={someSelected}
									disabled
									onToggleAll={handleToggleAll}
								/>
							</Table>
							<div className="sticky left-0 w-full">
								{openOrders.length === 0 ? (
									<OrdersEmptyState />
								) : (
									<Placeholder>{t`No orders match the selected filters.`}</Placeholder>
								)}
							</div>
							{openOrders.length > 0 ? <OrdersTableFooter /> : null}
						</ScrollArea>
					) : (
						<ScrollArea className="h-full w-full">
							<Table className="block min-w-[1280px] w-full font-market-close" containerClassName="!overflow-visible">
								<OrdersTableHeader
									allSelected={allSelected}
									someSelected={someSelected}
									disabled={selectableOrders.length === 0}
									onToggleAll={handleToggleAll}
								/>
								<TableBody className={cn(positionsPanelTableBodyClass, "block")}>
									{displayedOrders.map((order, i) => {
										const marketInfo = order.isTrigger ? getMarketInfo(order.coin) : undefined;
										const market = markets.getMarket(order.coin);
										const quoteSymbol = getMarketQuoteToken(market);
										return (
											<OrderRow
												key={order.oid}
												order={order}
												displayName={market?.shortName ?? order.coin.split(":").pop() ?? order.coin}
												szDecimals={markets.getSzDecimals(order.coin)}
												marketType={market?.kind === "spot" ? "spot" : "perp"}
												markPx={
													isLiveMarkPriceReady(
														marketInfo?.markPriceStatus ?? "loading",
														marketInfo?.markPx,
														marketInfo?.markPriceReceivedAt,
													)
														? (marketInfo?.markPx ?? "")
														: ""
												}
												quoteSymbol={quoteSymbol}
												isSelected={selectedOrderIds.has(order.oid)}
												isCancelling={sharedCancellingOids.has(order.oid)}
												editField={
													modifyPhase === "idle" && editTarget?.order.oid === order.oid ? editTarget.field : null
												}
												editValue={editTarget?.order.oid === order.oid ? editValue : ""}
												canResolveEditMarket={canResolveOrderEditMarket(markets, market !== undefined)}
												editDisabled={
													isModifyLocked ||
													sessionModifications.some((action) => modificationTargetsOid(action, order.oid)) ||
													pendingScopes.size > 0 ||
													sharedCancellingOids.has(order.oid)
												}
												editInvalid={editTarget?.order.oid === order.oid && !!visibleModifyValidationError}
												editErrorId={modifyActionErrorId}
												cancelDisabled={isModifyLocked || pendingScopes.size > 0 || sharedCancellingOids.has(order.oid)}
												isEven={i % 2 === 1}
												{...rowHandlers}
											/>
										);
									})}
								</TableBody>
							</Table>
							<OrdersTableFooter />
						</ScrollArea>
					))}
			</div>
			<CancelAllOrdersModal
				open={cancelAllOpen}
				orderCount={cancelAllSnapshot?.orders.length ?? 0}
				onOpenChange={handleCancelAllOpenChange}
				onConfirm={handleConfirmCancelAll}
			/>
		</div>
	);
}

function OrdersEmptyState() {
	const { t } = useLingui();

	return (
		<div className="flex flex-col items-center gap-2.5 py-14 font-market-close">
			<div className="grid size-11 place-items-center rounded-full bg-market-close-hover text-market-close-subtle">
				<ListIcon className="size-4" aria-hidden="true" />
			</div>
			<span className="text-[13px] font-semibold text-market-close-muted">{t`No open orders.`}</span>
			<span className="text-xs text-market-close-subtle">
				{t`Submitted limit and trigger orders will appear here.`}
			</span>
		</div>
	);
}

interface OrdersTableHeaderProps {
	allSelected: boolean;
	someSelected: boolean;
	disabled: boolean;
	onToggleAll: (value: boolean | "indeterminate") => void;
}

function OrdersTableHeader({ allSelected, someSelected, disabled, onToggleAll }: OrdersTableHeaderProps) {
	const { t } = useLingui();
	const columns: readonly { label: string; className: string; tooltip?: boolean }[] = [
		{ label: t`Type`, className: "w-[84px] text-start" },
		{ label: t`Market`, className: "w-[70px] text-start" },
		{ label: t`Direction`, className: "w-[60px] text-start" },
		{ label: t`Size`, className: "w-[100px] justify-end text-right" },
		{ label: t`Original Size`, className: "w-[84px] justify-end text-right", tooltip: true },
		{ label: t`Order Value`, className: "w-[104px] justify-end text-right" },
		{ label: t`Price`, className: "w-[66px] justify-end text-right" },
		{ label: t`Reduce Only`, className: "w-[52px] text-start", tooltip: true },
		{ label: t`Trigger Condition`, className: "w-auto text-start", tooltip: true },
		{ label: t({ message: "TP/SL", context: "Current orders column" }), className: "w-[104px] text-start" },
		{ label: t`Actions`, className: "w-[88px] justify-end text-right" },
	];

	return (
		<TableHeader className="block bg-surface [&_tr]:border-stroke-weak [&_tr]:border-t-0">
			<TableRow
				className={cn(
					positionsPanelTableHeaderRowClass,
					ordersTableGridClass,
					"group/orders-head h-[33px] items-center border-b border-market-close-stroke-card",
				)}
			>
				<TableHead
					scope="col"
					size="dense"
					className={cn(positionsPanelTableHeadClass, ordersTableHeadClass, "relative w-[126px] text-start")}
				>
					<span
						className={cn(
							"absolute -start-4 top-1/2 z-[1] -translate-y-1/2 transition-opacity duration-[120ms] focus-within:opacity-100 group-hover/orders-head:opacity-100",
							allSelected || someSelected ? "opacity-100" : "opacity-0",
						)}
					>
						<Checkbox
							checked={allSelected}
							indeterminate={someSelected && !allSelected}
							onCheckedChange={onToggleAll}
							aria-label={t`Select all orders`}
							disabled={disabled}
						/>
					</span>
					<span>{t`Time`}</span>
				</TableHead>
				{columns.map((column) => (
					<TableHead
						key={column.label}
						scope="col"
						size="dense"
						className={cn(positionsPanelTableHeadClass, ordersTableHeadClass, column.className, "overflow-hidden")}
					>
						{column.tooltip ? (
							<Tooltip content={column.label}>
								<span className="block min-w-0 max-w-full truncate whitespace-nowrap">{column.label}</span>
							</Tooltip>
						) : (
							<span className="block min-w-0 max-w-full truncate whitespace-nowrap">{column.label}</span>
						)}
					</TableHead>
				))}
			</TableRow>
		</TableHeader>
	);
}

function OrdersTableFooter() {
	const { t } = useLingui();

	return (
		<div className="flex h-[38px] min-w-[1280px] items-center px-5 font-market-close">
			<Link
				to="/portfolio"
				className="border-b border-dashed border-market-close-stroke-control text-xs font-semibold text-market-close-fg transition-all duration-[120ms] hover:border-solid focus-visible:rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus"
			>
				{t`View all`}
			</Link>
		</div>
	);
}

interface OrderRowHandlers {
	onToggle: (orderId: number, value: boolean | "indeterminate") => void;
	onCancel: (orders: OpenOrder[]) => void;
	onSelectMarket: (marketName: string, side: Side) => void;
	onStartEdit: (order: OpenOrder, field: OpenOrderModifyField) => void;
	onEditValueChange: (value: string) => void;
	onCancelEdit: () => void;
	onConfirmEdit: () => void;
}

interface OrderRowProps extends OrderRowHandlers {
	order: OpenOrder;
	displayName: string;
	szDecimals: number;
	marketType: "perp" | "spot";
	markPx: string;
	quoteSymbol: string;
	isSelected: boolean;
	isCancelling: boolean;
	editField: OpenOrderModifyField | null;
	editValue: string;
	canResolveEditMarket: boolean;
	editDisabled: boolean;
	editInvalid: boolean;
	editErrorId?: string;
	cancelDisabled: boolean;
	isEven: boolean;
}

const OrderRow = memo(function OrderRow({
	order,
	displayName,
	szDecimals,
	marketType,
	markPx,
	quoteSymbol,
	isSelected,
	isCancelling,
	editField,
	editValue,
	canResolveEditMarket,
	editDisabled,
	editInvalid,
	editErrorId,
	cancelDisabled,
	isEven,
	onToggle,
	onCancel,
	onSelectMarket,
	onStartEdit,
	onEditValueChange,
	onCancelEdit,
	onConfirmEdit,
}: OrderRowProps) {
	const numberFormat = useNumberFormat();
	const { formatPercent, formatPrice, formatQuoteAmount, formatToken, formatUSD } = numberFormat;
	const { i18n, t } = useLingui();
	const locale = i18n.locale;
	const { getOrderSideLabel, getOrderTypeLabel, getTriggerConditionLabel } = useOrderDisplayLabels();
	const orderTypeLabel = getOrderTypeLabel(order.orderType);
	const isBuy = order.side === "B";
	const isClosePosition = isClosePositionOrder(order);
	const sideLabel = getOrderSideLabel(order.side, order.reduceOnly);
	const modifyCapabilities = getOpenOrderModifyCapabilities(order);
	const startEditDisabled = editDisabled || !canResolveEditMarket;
	const metrics = getToolbarOrderMetrics({
		isTrigger: order.isTrigger,
		limitPx: order.limitPx,
		triggerPx: order.triggerPx,
		sz: order.sz,
		markPx,
	});
	const markDistanceLabel = metrics.markDistanceRatio
		? formatPercent(metrics.markDistanceRatio, { decimals: 1, signDisplay: "exceptZero" })
		: null;
	const isNearMark = isToolbarOrderNearMark(metrics.markDistanceRatio);
	const trailingStopCondition = getTrailingStopConditionLabels(order, {
		translate: (descriptor) => t(descriptor),
		formatPrice: (price) => formatPrice(price, { szDecimals, marketType }),
		formatDecimalString: numberFormat.formatDecimalString,
	});
	const triggerConditionLabel =
		trailingStopCondition?.label ??
		(order.isTrigger && order.triggerCondition
			? (getCurrentOrderTriggerConditionLabel(order.triggerCondition, order.triggerPx, numberFormat) ??
				getTriggerConditionLabel(order.triggerCondition))
			: FALLBACK_VALUE_PLACEHOLDER);
	const triggerConditionTooltip = trailingStopCondition?.watermarkLabel
		? `${triggerConditionLabel} · ${trailingStopCondition.watermarkLabel}`
		: triggerConditionLabel;
	const takeProfitPx = order.children.find(isTakeProfitOrder)?.triggerPx;
	const stopLossPx = order.children.find(isStopOrder)?.triggerPx;
	const tpText = formatPrice(takeProfitPx, { szDecimals, marketType });
	const slText = formatPrice(stopLossPx, { szDecimals, marketType });
	const sizeLabel = isClosePosition ? t`Close Position` : formatToken(order.sz, { decimals: szDecimals });
	const originalSizeLabel = isClosePosition ? t`Close Position` : formatToken(order.origSz, { decimals: szDecimals });
	const remainingValueLabel =
		quoteSymbol === DEFAULT_QUOTE_TOKEN
			? formatUSD(metrics.remainingValue, { compact: true })
			: formatQuoteAmount(metrics.remainingValue, quoteSymbol, { compact: true, decimals: 2 });

	return (
		<TableRow
			className={cn(
				positionsPanelRowHoverClass,
				ordersTableGridClass,
				"group/order-row h-[60px] items-center border-b border-market-close-stroke-card/60 transition-colors duration-[120ms] hover:bg-market-close-hover",
				isEven && positionsPanelRowStripeClass,
			)}
		>
			<TableCell
				size="dense"
				className={cn(
					positionsPanelTableCellClass,
					ordersTableCellClass,
					"relative whitespace-nowrap text-xs text-market-close-muted tabular-nums",
				)}
			>
				<span
					className={cn(
						"absolute -start-4 top-1/2 z-[1] -translate-y-1/2 transition-opacity duration-[120ms] focus-within:opacity-100 group-hover/order-row:opacity-100",
						isSelected ? "opacity-100" : "opacity-0",
					)}
				>
					<Checkbox
						checked={isSelected}
						onCheckedChange={(value) => onToggle(order.oid, value)}
						aria-label={`${t`Select order`} ${order.coin}`}
						disabled={isCancelling}
					/>
				</span>
				<span>{formatDateTime(order.timestamp, { locale, dateStyle: "short", timeStyle: "short" })}</span>
			</TableCell>
			<TableCell size="dense" className={cn(positionsPanelTableCellClass, ordersTableCellClass)}>
				<Tooltip content={orderTypeLabel}>
					<span className="block max-w-full truncate whitespace-nowrap text-[13px] text-market-close-fg">
						{orderTypeLabel}
					</span>
				</Tooltip>
			</TableCell>
			<TableCell size="dense" className={cn(positionsPanelTableCellClass, ordersTableCellClass, "font-bold")}>
				<button
					type="button"
					className="max-w-full truncate rounded-[4px] text-start text-[13px] font-bold text-market-close-fg transition-colors duration-[120ms] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus"
					onClick={() => onSelectMarket(order.coin, isBuy ? "buy" : "sell")}
					aria-label={t`Switch to ${order.coin} market, ${sideLabel} order`}
				>
					{displayName}
				</button>
			</TableCell>
			<TableCell
				size="dense"
				className={cn(
					positionsPanelTableCellClass,
					ordersTableCellClass,
					"break-words font-semibold leading-[18px]",
					isBuy ? "text-market-close-success" : "text-market-close-danger",
				)}
			>
				{sideLabel}
			</TableCell>
			<TableCell
				size="dense"
				className={cn(positionsPanelTableCellClass, ordersTableCellClass, "justify-end text-right")}
			>
				<div className="relative flex min-w-0 items-center justify-end gap-1">
					{editField === "size" ? (
						<>
							<span className="h-[33px] w-full" aria-hidden="true" />
							<OrderInlineEdit
								value={editValue}
								inputLabel={t`Edit ${order.coin} order size`}
								confirmLabel={t`Confirm order size change`}
								confirmText={t`Confirm`}
								describedBy={editInvalid ? editErrorId : undefined}
								disabled={editDisabled}
								confirmDisabled={!canResolveEditMarket}
								invalid={editInvalid}
								onChange={onEditValueChange}
								onCancel={onCancelEdit}
								onConfirm={onConfirmEdit}
							/>
						</>
					) : (
						<>
							<Tooltip content={sizeLabel}>
								<span className="min-w-0 truncate whitespace-nowrap font-semibold leading-tight tabular-nums">
									{sizeLabel}
								</span>
							</Tooltip>
							{modifyCapabilities.size.supported ? (
								<button
									id={getOrderEditTriggerId(order.oid, "size")}
									type="button"
									className="inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] text-market-close-subtle transition-colors duration-[120ms] hover:bg-market-close-hover hover:text-market-close-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:opacity-50"
									aria-label={t`Edit ${order.coin} order size`}
									disabled={startEditDisabled}
									onClick={() => onStartEdit(order, "size")}
								>
									<PencilIcon className="size-2.5" aria-hidden="true" />
								</button>
							) : null}
						</>
					)}
				</div>
			</TableCell>
			<TableCell
				size="dense"
				className={cn(positionsPanelTableCellClass, ordersTableCellClass, "justify-end text-right")}
			>
				<Tooltip content={originalSizeLabel}>
					<span className="min-w-0 truncate whitespace-nowrap tabular-nums">{originalSizeLabel}</span>
				</Tooltip>
			</TableCell>
			<TableCell
				size="dense"
				className={cn(
					positionsPanelTableCellClass,
					ordersTableCellClass,
					"justify-end whitespace-nowrap text-right tabular-nums",
				)}
			>
				{isClosePosition ? FALLBACK_VALUE_PLACEHOLDER : remainingValueLabel}
			</TableCell>
			<TableCell
				size="dense"
				className={cn(positionsPanelTableCellClass, ordersTableCellClass, "justify-end text-right tabular-nums")}
			>
				<div className="relative flex min-w-0 items-center justify-end gap-1">
					{editField === "limitPrice" ? (
						<>
							<span className="h-[33px] w-full" aria-hidden="true" />
							<OrderInlineEdit
								value={editValue}
								inputLabel={t`Edit ${order.coin} order price`}
								confirmLabel={t`Confirm order price change`}
								confirmText={t`Confirm`}
								describedBy={editInvalid ? editErrorId : undefined}
								disabled={editDisabled}
								confirmDisabled={!canResolveEditMarket}
								invalid={editInvalid}
								onChange={onEditValueChange}
								onCancel={onCancelEdit}
								onConfirm={onConfirmEdit}
							/>
						</>
					) : (
						<>
							<span className="font-semibold leading-tight tabular-nums">
								{isMarketTriggerOrder(order)
									? t({ message: "Market", context: "Order type" })
									: formatPrice(order.limitPx, { szDecimals, marketType })}
							</span>
							{modifyCapabilities.limitPrice.supported ? (
								<button
									id={getOrderEditTriggerId(order.oid, "limitPrice")}
									type="button"
									className="inline-flex size-4 shrink-0 items-center justify-center rounded-8 text-market-close-subtle transition-colors duration-[120ms] hover:bg-market-close-hover hover:text-market-close-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:opacity-50"
									aria-label={t`Edit ${order.coin} order price`}
									disabled={startEditDisabled}
									onClick={() => onStartEdit(order, "limitPrice")}
								>
									<PencilIcon className="size-2.5" aria-hidden="true" />
								</button>
							) : null}
						</>
					)}
				</div>
			</TableCell>
			<TableCell
				size="dense"
				className={cn(positionsPanelTableCellClass, ordersTableCellClass, "overflow-hidden whitespace-nowrap")}
			>
				{order.reduceOnly ? t`Yes` : t`No`}
			</TableCell>
			<TableCell
				size="dense"
				className={cn(positionsPanelTableCellClass, ordersTableCellClass, "text-market-close-muted")}
			>
				{editField === "triggerPrice" ? (
					<div className="relative flex min-w-0">
						<span className="h-[33px] w-full" aria-hidden="true" />
						<OrderInlineEdit
							value={editValue}
							inputLabel={t`Edit ${order.coin} trigger price`}
							confirmLabel={t`Confirm trigger price change`}
							confirmText={t`Confirm`}
							describedBy={editInvalid ? editErrorId : undefined}
							align="left"
							disabled={editDisabled}
							confirmDisabled={!canResolveEditMarket}
							invalid={editInvalid}
							onChange={onEditValueChange}
							onCancel={onCancelEdit}
							onConfirm={onConfirmEdit}
						/>
					</div>
				) : (
					<div className="flex min-w-0 flex-col gap-px">
						<div className="flex min-w-0 items-center gap-1">
							<Tooltip content={triggerConditionTooltip}>
								<span className="truncate whitespace-nowrap tabular-nums text-market-close-fg">
									{triggerConditionLabel}
								</span>
							</Tooltip>
							{modifyCapabilities.triggerPrice.supported ? (
								<button
									id={getOrderEditTriggerId(order.oid, "triggerPrice")}
									type="button"
									className="inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] text-market-close-subtle transition-colors duration-[120ms] hover:bg-market-close-hover hover:text-market-close-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:opacity-50"
									aria-label={t`Edit ${order.coin} trigger price`}
									disabled={startEditDisabled}
									onClick={() => onStartEdit(order, "triggerPrice")}
								>
									<PencilIcon className="size-2.5" aria-hidden="true" />
								</button>
							) : null}
						</div>
						{order.isTrigger && markDistanceLabel ? (
							<span
								className={cn(
									"whitespace-normal text-[11px] leading-[14px] tabular-nums",
									isNearMark ? "text-market-close-warning" : "text-market-close-subtle",
								)}
							>
								{t`Distance to mark ${markDistanceLabel}`}
							</span>
						) : null}
					</div>
				)}
			</TableCell>
			<TableCell
				size="dense"
				className={cn(
					positionsPanelTableCellClass,
					ordersTableCellClass,
					"whitespace-normal leading-4 text-market-close-subtle tabular-nums",
				)}
			>
				<span dir="ltr">
					<span className="whitespace-nowrap">{tpText}</span>
					{" / "}
					<span className="whitespace-nowrap">{slText}</span>
				</span>
			</TableCell>
			<TableCell
				size="dense"
				className={cn(positionsPanelTableCellClass, ordersTableCellClass, "justify-end text-right")}
			>
				<Button
					variant="outline"
					size="xs"
					aria-label={t`Cancel order`}
					onClick={() => onCancel([order])}
					disabled={isCancelling || cancelDisabled}
					className="h-[27px] min-h-0 rounded-[7px] border-market-close-stroke-input bg-surface px-3 text-xs font-semibold text-market-close-fg shadow-none transition-colors duration-[120ms] hover:border-market-close-danger hover:bg-surface hover:text-market-close-danger focus-visible:border-market-close-focus focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-market-close-focus active:not-data-disabled:scale-100 disabled:cursor-not-allowed"
				>
					{t`Cancel`}
				</Button>
			</TableCell>
		</TableRow>
	);
});
