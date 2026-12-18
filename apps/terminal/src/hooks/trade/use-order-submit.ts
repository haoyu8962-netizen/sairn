import { formatLimitPriceForOrder, formatPriceForOrder, formatSizeForOrder } from "@sairn/hl-core/rounding";
import type { ExchangeExecutionGuard, HyperliquidExchangeSessionLease } from "@sairn/hl-react";
import {
	assertExchangeSigningDeadline,
	startExchangeActionDeadline,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import { type LimitTif, type OrderType, TWAP_MINUTES_MAX, TWAP_MINUTES_MIN } from "@/config/trade";
import {
	type ClientOrderIdClaim,
	type ClientOrderIdClaimContext,
	type ClientOrderIdClaimResult,
	isReviewedMarginSettingsCurrent,
	isWorseThanWorstPriceLimit,
	type LiveMarginSettings,
	matchesReviewedMarginSettings,
	type OrderReviewIdentity,
	type ReviewedMarginSettings,
} from "@/domain/trade/forced-order-review";
import { getReduceOnlyMarginHint } from "@/domain/trade/insufficient-margin-hint";
import { getOrderExecutionSummary, type OrderExecutionSummary } from "@/domain/trade/order-execution-summary";
import { buildOrderPlan } from "@/domain/trade/order-intent";
import { isOrderBatchResolutionError, type TrackedOrderParams } from "@/domain/trade/order-tracking";
import { exceedsQuoteAmount } from "@/domain/trade/orders";
import {
	buildTwapOrderDetails,
	getTwapTriggerDirection,
	resolveSubmittedTwapPrice,
	type TwapTriggerDirection,
} from "@/domain/trade/twap-details";
import { type ActionFailure, exchangeActionFailure } from "@/lib/errors/action-error";
import { isInsufficientMarginText } from "@/lib/errors/exchange-error-text";
import { useHyperliquid } from "@/lib/hyperliquid";
import { deriveOrderOutcome, extractStatusErrors, extractStatusRejections } from "@/lib/trade/extract-order-status";
import { getLeverageChangeCount } from "@/lib/trade/leverage-change-tracker";
import type { MarginMode } from "@/lib/trade/margin-mode";
import { isPositive } from "@/lib/trade/numbers";
import {
	getOrderPlanSubmissionFeedback,
	getOrderSubmissionFeedback,
	orderSubmissionFeedback,
	orderSubmissionFeedbackCause,
} from "@/lib/trade/order-submission-feedback";
import { isScaleOrderType, usesLimitPrice } from "@/lib/trade/order-types";
import { classifyTradingActionError } from "@/lib/trade/trading-action-failure";
import type { Side } from "@/lib/trade/types";
import {
	getOrderEntryDraftResetToken,
	type OrderEntryDraftResetToken,
	useOrderEntryActions,
} from "@/stores/use-order-entry-store";
import { useOrderQueueActions } from "@/stores/use-order-queue-store";
import { useTrackedOrder } from "./use-tracked-order";
import { useTrackedTwapOrder } from "./use-tracked-twap-order";

interface SubmitMarket {
	assetId: number;
	kind: "spot" | "perp";
	name: string;
	szDecimals?: number;
}

export interface OrderSubmitDraftResetToken {
	orderEntry: OrderEntryDraftResetToken;
	exchangeSession: HyperliquidExchangeSessionLease;
}

export interface OrderSubmitInput {
	draftResetToken: OrderSubmitDraftResetToken;
	market: SubmitMarket;
	baseToken: string;
	quoteToken?: string;
	side: Side;
	orderType: OrderType;
	sizeValue: number;
	sizeForOrder?: string;
	/** The quote amount a scale order's size was converted from; the levels signed must cost no more. */
	quoteAmountLimit?: string;
	price: number;
	executionReferencePx: number;
	markPx: number;
	marginMode: MarginMode;
	slippageBps: number;
	reduceOnly: boolean;
	tif: LimitTif;
	limitPriceInput: string;
	triggerPriceInput: string;
	scaleStartPriceInput: string;
	scaleEndPriceInput: string;
	scaleLevelsNum: number | null;
	scaleSkewInput: string;
	twapMinutesNum: number | null;
	twapRandomize: boolean;
	twapAdvancedEnabled: boolean;
	twapTriggerPx: string | null;
	twapTriggerDirection?: TwapTriggerDirection | null;
	twapStopPx: string | null;
	twapTriggerPriceInput?: string;
	twapStopPriceInput?: string;
	tpSlEnabled: boolean;
	canUseTpSl: boolean;
	tpPriceNum: number | null;
	slPriceNum: number | null;
	twapOrder: boolean;
	scaleOrder: boolean;
	triggerOrder: boolean;
	/**
	 * The client order ID of the entry order (not its TP/SL children, which stay random). TWAP and
	 * scale orders ignore it: TWAP has no client order ID and a scale order has no single entry.
	 */
	clientOrderId?: `0x${string}`;
	/**
	 * Claims `clientOrderId` for this submission before any other execution check; `null` sends nothing. The claim's
	 * `isCurrent` is checked after the claim's own wait, after the margin check, right before the order is queued and
	 * in the execution guard at the exchange call; once it is false nothing is sent. The submission settles the claim
	 * once with whether it handed the order off (unknown counts as handed off). An order that cannot carry the ID (TWAP,
	 * scale) is not sent at all when it comes with a claim, so a draft's order never goes out without its ID.
	 */
	claimClientOrderId?: (context: ClientOrderIdClaimContext) => Promise<ClientOrderIdClaimResult>;
	/**
	 * The worst price a market order's review showed. The protocol price recomputed at submission
	 * must not be worse (higher for a buy, lower for a sell), or nothing is sent.
	 */
	worstPriceLimit?: string;
	/**
	 * The leverage and margin mode a perp order's review showed. When set, the exchange is asked for
	 * its current settings before the order is submitted, and the live snapshot (`getMarginSettings`)
	 * must match before that request, after it and at the SDK boundary after queueing; missing, stale
	 * or different settings send nothing.
	 */
	reviewedMarginSettings?: ReviewedMarginSettings;
}

/**
 * Whether the submission reached the SDK call that signs and sends the order. False only when it
 * certainly did not (a local check, a guard, the signing deadline, coordination or the duplicate
 * check stopped it first); true once the call started, whatever the exchange answered, including an
 * explicit rejection, and whenever that is not known.
 */
export interface OrderSubmitOutcome {
	handedOff: boolean;
}

/** How long the check of the exchange's current leverage may take before nothing is sent. */
const MARGIN_SETTINGS_REQUEST_TIMEOUT_MS = 5_000;

const NOT_HANDED_OFF: OrderSubmitOutcome = { handedOff: false };
const HANDED_OFF: OrderSubmitOutcome = { handedOff: true };

/**
 * The price fields an order-entry surface must re-read at submit time. Everything else in
 * `OrderSubmitInput` is user intent that must stay frozen once a confirmation is shown.
 */
export type OrderSubmitLivePrices = Pick<OrderSubmitInput, "price" | "executionReferencePx" | "markPx">;

export type OrderSubmitDraftInput = Omit<OrderSubmitInput, keyof OrderSubmitLivePrices>;

interface UseOrderSubmitResult {
	captureDraftResetToken: () => OrderSubmitDraftResetToken | null;
	isDraftResetTokenCurrent: (token: OrderSubmitDraftResetToken) => boolean;
	handleSubmit: (input: OrderSubmitInput) => Promise<OrderSubmitOutcome>;
	getSessionIdentity: () => OrderReviewIdentity | null;
	isSubmitting: boolean;
}

interface UseOrderSubmitOptions {
	executionGuard?: ExchangeExecutionGuard<"order">;
	twapExecutionGuard?: ExchangeExecutionGuard<"twapOrder">;
	/**
	 * Runs wherever the shared order-entry store is reset, so a surface that keeps part of its
	 * form outside that store (the mobile panel holds size and reduce-only locally)
	 * clears exactly on the outcomes that clear the store.
	 */
	onReset?: () => void;
	/**
	 * Reads the live signed position size of a market when it is known. It is read when the order
	 * is submitted, so a late rejection never uses another account's position, and only to suggest
	 * Reduce Only after the exchange rejects a perp order for insufficient margin.
	 */
	getPositionSize?: (assetId: number) => string | undefined;
	/** Reads the exchange's live leverage and margin mode for an order whose review bound them. */
	getMarginSettings?: () => LiveMarginSettings | null;
}

type QueueOrderType = "twap" | "scale" | "trigger" | "limit" | "market";

function getQueueOrderType(input: OrderSubmitInput): QueueOrderType {
	if (input.twapOrder) return "twap";
	if (input.scaleOrder) return "scale";
	if (input.triggerOrder) return "trigger";
	if (input.orderType === "limit") return "limit";
	return "market";
}

function getClaimRefusalFeedback(refusal: "used" | "unchecked" | "unsupported" | null) {
	if (refusal === "used") return "ai-draft-used";
	if (refusal === "unsupported") return "ai-draft-unsupported";
	return refusal === "unchecked" ? "ai-draft-unchecked" : "ai-draft-unavailable";
}

/** Only an ordinary entry order carries the draft ID: TWAP has no client order ID and a scale order no single entry. */
function carriesClientOrderId(input: OrderSubmitInput): boolean {
	return input.clientOrderId !== undefined && !input.twapOrder && !isScaleOrderType(input.orderType);
}

export function useOrderSubmit(options: UseOrderSubmitOptions = {}): UseOrderSubmitResult {
	const { exchangeSession, clientKey, sessionMode, env, info } = useHyperliquid();
	const { submitOrder, isPending: isSubmittingOrder } = useTrackedOrder({ executionGuard: options.executionGuard });
	const { submitTwap, isPending: isSubmittingTwap } = useTrackedTwapOrder({
		executionGuard: options.twapExecutionGuard,
	});
	const { addOrder, updateOrder } = useOrderQueueActions();
	const { resetFormIfCurrent } = useOrderEntryActions();

	const isSubmitting = isSubmittingOrder || isSubmittingTwap;

	function captureDraftResetToken(): OrderSubmitDraftResetToken | null {
		if (clientKey === "disconnected" || sessionMode === "disconnected" || !exchangeSession.active) return null;
		return { exchangeSession, orderEntry: getOrderEntryDraftResetToken() };
	}

	function isExchangeSessionCurrent(token: OrderSubmitDraftResetToken) {
		return (
			exchangeSession.active &&
			token?.exchangeSession === exchangeSession &&
			clientKey !== "disconnected" &&
			sessionMode !== "disconnected"
		);
	}

	function isDraftResetTokenCurrent(token: OrderSubmitDraftResetToken) {
		if (!isExchangeSessionCurrent(token)) return false;
		const current = getOrderEntryDraftResetToken();
		return (
			current.marketIdentity === token.orderEntry.marketIdentity &&
			current.draftRevision === token.orderEntry.draftRevision
		);
	}

	function getSessionIdentity(): OrderReviewIdentity | null {
		if (clientKey === "disconnected" || sessionMode === "disconnected" || !exchangeSession.active) return null;
		return { network: env, accountAddress: clientKey };
	}

	function resetSubmittedForm(token: OrderSubmitDraftResetToken) {
		if (isExchangeSessionCurrent(token) && resetFormIfCurrent(token.orderEntry)) options.onReset?.();
	}

	async function handleSubmit(input: OrderSubmitInput): Promise<OrderSubmitOutcome> {
		const claimed: { claim: ClientOrderIdClaim | null } = { claim: null };
		let outcome = HANDED_OFF;
		try {
			outcome = await submitInput(input, claimed);
			return outcome;
		} finally {
			void claimed.claim?.settle(outcome.handedOff);
		}
	}

	async function submitInput(
		input: OrderSubmitInput,
		claimed: { claim: ClientOrderIdClaim | null },
	): Promise<OrderSubmitOutcome> {
		if (!isDraftResetTokenCurrent(input.draftResetToken)) return NOT_HANDED_OFF;
		const {
			draftResetToken,
			market,
			baseToken,
			side,
			orderType,
			sizeValue,
			price,
			executionReferencePx,
			markPx,
			marginMode,
			slippageBps,
			reduceOnly,
			tif,
			limitPriceInput,
			triggerPriceInput,
			scaleStartPriceInput,
			scaleEndPriceInput,
			scaleLevelsNum,
			scaleSkewInput,
			twapMinutesNum,
			twapRandomize,
			twapAdvancedEnabled,
			twapTriggerPx,
			twapTriggerDirection,
			twapStopPx,
			twapTriggerPriceInput,
			twapStopPriceInput,
			tpSlEnabled,
			canUseTpSl,
			tpPriceNum,
			slPriceNum,
			twapOrder,
		} = input;

		const szDecimals = market.szDecimals ?? 0;
		const formattedSize = formatSizeForOrder(input.sizeForOrder ?? sizeValue, szDecimals);
		const priceFormat = { assetId: market.assetId, szDecimals };
		const formattedPrice = usesLimitPrice(orderType)
			? formatLimitPriceForOrder(price, priceFormat, side)
			: formatPriceForOrder(price, priceFormat);
		const riskContext =
			market.kind === "spot" ? ({ marketKind: "spot" } as const) : ({ marketKind: "perp", marginMode } as const);

		const hasTp = tpSlEnabled && canUseTpSl && isPositive(tpPriceNum);
		const hasSl = tpSlEnabled && canUseTpSl && isPositive(slPriceNum);
		const positionSizeAtSubmit = market.kind === "perp" ? options.getPositionSize?.(market.assetId) : undefined;

		function withMarginHint(failure: ActionFailure | null): ActionFailure | undefined {
			if (!failure) return undefined;
			if (market.kind !== "perp" || !("kind" in failure) || failure.kind !== "exchange-error") return failure;
			if (!failure.entries.some((entry) => isInsufficientMarginText(entry.text))) return failure;
			const hint = getReduceOnlyMarginHint({
				side,
				size: formattedSize,
				reduceOnly,
				positionSize: positionSizeAtSubmit,
			});
			return hint ? { ...failure, hint } : failure;
		}

		const reviewedMarginSettings = market.kind === "perp" ? input.reviewedMarginSettings : undefined;
		const leverageChangeCount = getLeverageChangeCount();
		function assertReviewedMarginSettings() {
			if (!reviewedMarginSettings) return;
			if (getLeverageChangeCount() !== leverageChangeCount) {
				throw orderSubmissionFeedbackCause("order-conditions-changed");
			}
			const target = { assetId: market.assetId, accountAddress: clientKey };
			const live = options.getMarginSettings?.() ?? null;
			if (!isReviewedMarginSettingsCurrent(reviewedMarginSettings, live, target, Date.now())) {
				throw orderSubmissionFeedbackCause("order-conditions-changed");
			}
		}
		const deadline = reviewedMarginSettings || input.claimClientOrderId ? startExchangeActionDeadline() : undefined;
		async function verifyReviewedMarginSettings() {
			if (!reviewedMarginSettings || !deadline) return;
			assertReviewedMarginSettings();
			const target = { coin: market.name, accountAddress: clientKey };
			let answer: Awaited<ReturnType<typeof info.activeAssetData>>;
			try {
				answer = await info.activeAssetData(
					{ user: clientKey as `0x${string}`, coin: market.name },
					AbortSignal.timeout(MARGIN_SETTINGS_REQUEST_TIMEOUT_MS),
				);
			} catch {
				throw orderSubmissionFeedbackCause("live-trading-data-unavailable");
			}
			assertExchangeSigningDeadline(deadline);
			if (
				!isExchangeSessionCurrent(draftResetToken) ||
				!matchesReviewedMarginSettings(reviewedMarginSettings, answer, target)
			) {
				throw orderSubmissionFeedbackCause("order-conditions-changed");
			}
			assertReviewedMarginSettings();
		}
		function assertClaimCurrent() {
			if (claimed.claim && !claimed.claim.isCurrent()) throw orderSubmissionFeedbackCause("ai-draft-unavailable");
		}
		function assertExecutionContext() {
			assertReviewedMarginSettings();
			assertClaimCurrent();
		}
		let requestStarted = false;

		const orderId = addOrder({
			owner: clientKey,
			env,
			market: baseToken,
			quoteToken: input.quoteToken,
			side,
			size: formattedSize,
			price: formattedPrice,
			orderType: getQueueOrderType(input),
			tpPrice: hasTp ? formatPriceForOrder(tpPriceNum ?? 0, { assetId: market.assetId, szDecimals }) : undefined,
			slPrice: hasSl ? formatPriceForOrder(slPriceNum ?? 0, { assetId: market.assetId, szDecimals }) : undefined,
			status: "pending",
		});

		try {
			if (input.claimClientOrderId && !carriesClientOrderId(input)) {
				updateOrder(orderId, { status: "failed", error: orderSubmissionFeedback("ai-draft-unavailable") });
				return NOT_HANDED_OFF;
			}
			if (input.claimClientOrderId) {
				const claim = await input.claimClientOrderId({ network: env, info });
				if (claim === null || typeof claim === "string") {
					updateOrder(orderId, { status: "failed", error: orderSubmissionFeedback(getClaimRefusalFeedback(claim)) });
					return NOT_HANDED_OFF;
				}
				claimed.claim = claim;
				if (!isExchangeSessionCurrent(draftResetToken)) {
					updateOrder(orderId, { status: "failed", error: orderSubmissionFeedback("order-conditions-changed") });
					return NOT_HANDED_OFF;
				}
				if (deadline) assertExchangeSigningDeadline(deadline);
				assertClaimCurrent();
			}
			if (reviewedMarginSettings) await verifyReviewedMarginSettings();
			assertClaimCurrent();
			const guardsExecution = reviewedMarginSettings !== undefined || claimed.claim !== null;
			if (twapOrder) {
				const minutes = twapMinutesNum;
				if (
					minutes === null ||
					!Number.isSafeInteger(minutes) ||
					minutes < TWAP_MINUTES_MIN ||
					minutes > TWAP_MINUTES_MAX
				) {
					updateOrder(orderId, {
						status: "failed",
						error: orderSubmissionFeedback("twap-minutes-range"),
					});
					return NOT_HANDED_OFF;
				}
				let triggerPx: string | null = null;
				let stopPx: string | null = null;
				if (twapAdvancedEnabled) {
					const resolvedTrigger = resolveSubmittedTwapPrice(twapTriggerPriceInput, twapTriggerPx, priceFormat);
					const resolvedStop = resolveSubmittedTwapPrice(twapStopPriceInput, twapStopPx, priceFormat);
					if (!resolvedTrigger.ok || !resolvedStop.ok) {
						updateOrder(orderId, {
							status: "failed",
							error: orderSubmissionFeedback("order-conditions-changed"),
						});
						return NOT_HANDED_OFF;
					}
					triggerPx = resolvedTrigger.price;
					stopPx = resolvedStop.price;
				}
				if (triggerPx !== null) {
					const liveDirection = getTwapTriggerDirection(triggerPx, markPx);
					if (!twapTriggerDirection || !liveDirection || liveDirection !== twapTriggerDirection) {
						updateOrder(orderId, {
							status: "failed",
							error: orderSubmissionFeedback("order-conditions-changed"),
						});
						return NOT_HANDED_OFF;
					}
				}
				const details = buildTwapOrderDetails({
					triggerPx,
					stopPx,
					markPx,
				});
				const submission = await submitTwap(
					{
						twap: {
							a: market.assetId,
							b: side === "buy",
							s: formattedSize,
							r: reduceOnly,
							m: minutes,
							t: twapRandomize,
						},
						...(details ? { details } : {}),
					},
					{
						coin: market.name,
						queueId: orderId,
						riskContext,
						...(deadline && { deadline }),
						...(guardsExecution && { executionGuard: assertExecutionContext }),
						onRequestStart: () => {
							requestStarted = true;
						},
					},
				);
				if (submission.state === "blocked") {
					updateOrder(orderId, {
						status: "failed",
						error:
							submission.reason === "pending"
								? orderSubmissionFeedback("blocked-twap")
								: orderSubmissionFeedback("twap-state-unavailable"),
					});
					return NOT_HANDED_OFF;
				}
				if (submission.state === "reconciling") {
					resetSubmittedForm(draftResetToken);
					return HANDED_OFF;
				}
				const [twapError] = extractStatusErrors([submission.result.response?.data?.status]);
				if (twapError) {
					updateOrder(orderId, { status: "failed", error: withMarginHint(exchangeActionFailure(twapError)) });
					return HANDED_OFF;
				}
				updateOrder(orderId, { status: "success", outcome: "twapStarted" });
			} else {
				const plan = buildOrderPlan({
					kind: "entry",
					assetId: market.assetId,
					side,
					orderType,
					sizeValue: input.sizeForOrder ?? sizeValue,
					szDecimals,
					markPx: executionReferencePx,
					price,
					slippageBps,
					reduceOnly,
					tif,
					limitPriceInput,
					triggerPriceInput,
					scaleStartPriceInput,
					scaleEndPriceInput,
					scaleLevelsNum,
					scaleSkewInput,
					tpSlEnabled,
					canUseTpSl,
					tpPriceNum,
					slPriceNum,
				});

				if (plan.errors.length > 0) {
					updateOrder(orderId, { status: "failed", error: getOrderPlanSubmissionFeedback(plan.errors[0]) });
					return NOT_HANDED_OFF;
				}
				if (
					isScaleOrderType(orderType) &&
					input.quoteAmountLimit !== undefined &&
					exceedsQuoteAmount(plan.orders, input.quoteAmountLimit)
				) {
					updateOrder(orderId, { status: "failed", error: orderSubmissionFeedback("order-conditions-changed") });
					return NOT_HANDED_OFF;
				}
				const [entryOrder, ...childOrders] = plan.orders;
				if (
					input.worstPriceLimit !== undefined &&
					orderType === "market" &&
					(!entryOrder || isWorseThanWorstPriceLimit(side, entryOrder.p, input.worstPriceLimit))
				) {
					updateOrder(orderId, { status: "failed", error: orderSubmissionFeedback("order-conditions-changed") });
					return NOT_HANDED_OFF;
				}
				const orders =
					carriesClientOrderId(input) && entryOrder
						? [{ ...entryOrder, c: input.clientOrderId }, ...childOrders]
						: plan.orders;

				assertClaimCurrent();
				let execution: OrderExecutionSummary | undefined;
				function updateExecution(response: unknown, orders: TrackedOrderParams["orders"]) {
					execution = getOrderExecutionSummary(orders, response, input.scaleOrder ? orders.length : 1, plan.grouping);
					if (execution) updateOrder(orderId, { execution });
				}
				const submission = await submitOrder(
					{ orders, grouping: plan.grouping },
					{
						queueId: orderId,
						riskContext,
						onResponse: updateExecution,
						...(deadline && { deadline }),
						...(guardsExecution && { executionGuard: assertExecutionContext }),
						onRequestStart: () => {
							requestStarted = true;
						},
					},
				);
				if (submission.state === "blocked") {
					updateOrder(orderId, {
						status: "failed",
						error: orderSubmissionFeedback("blocked-order"),
					});
					return NOT_HANDED_OFF;
				}
				if (submission.state === "reconciling") {
					resetSubmittedForm(draftResetToken);
					return HANDED_OFF;
				}

				const statuses = submission.result.response?.data?.statuses ?? [];
				const rejections = extractStatusRejections(statuses);

				if (rejections.length > 0) {
					updateOrder(orderId, { status: "failed", error: withMarginHint(exchangeActionFailure(rejections)) });
				} else {
					updateOrder(orderId, {
						status: execution?.completeness === "partial" && !input.scaleOrder ? "partial" : "success",
						outcome: deriveOrderOutcome(statuses),
					});
				}
			}

			resetSubmittedForm(draftResetToken);
			return HANDED_OFF;
		} catch (error) {
			if (isOrderBatchResolutionError(error)) {
				const { resolution } = error;
				const failure = withMarginHint(classifyTradingActionError(error));
				if (resolution.status === "partial") {
					updateOrder(orderId, {
						status: "partial",
						acceptedCount: resolution.acceptedCount,
						totalCount: resolution.totalCount,
						error: failure,
					});
					resetSubmittedForm(draftResetToken);
					return HANDED_OFF;
				}
				updateOrder(orderId, {
					status: "failed",
					error: failure ?? orderSubmissionFeedback("exchange-order-rejected"),
				});
				return HANDED_OFF;
			}
			updateOrder(orderId, {
				status: "failed",
				error:
					getOrderSubmissionFeedback(error) ??
					withMarginHint(classifyTradingActionError(error)) ??
					orderSubmissionFeedback("order-failed"),
			});
			return requestStarted ? HANDED_OFF : NOT_HANDED_OFF;
		}
	}

	return { captureDraftResetToken, isDraftResetTokenCurrent, handleSubmit, getSessionIdentity, isSubmitting };
}
