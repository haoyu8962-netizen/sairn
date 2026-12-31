/** Only the SDK's no-record variant may allow a first submission. It never settles an earlier send. */
export function isUnknownOrderResponse(value: unknown): boolean {
	return (
		typeof value === "object" &&
		value !== null &&
		!Array.isArray(value) &&
		"status" in value &&
		value.status === "unknownOid" &&
		Object.keys(value).length === 1 &&
		Object.hasOwn(value, "status")
	);
}

const CANCELED = [
	"canceled",
	"marginCanceled",
	"vaultWithdrawalCanceled",
	"openInterestCapCanceled",
	"selfTradeCanceled",
	"reduceOnlyCanceled",
	"siblingFilledCanceled",
	"delistedCanceled",
	"liquidatedCanceled",
	"outcomeSettledCanceled",
	"scheduledCancel",
	"internalCancel",
] as const;

const REJECTED = [
	"rejected",
	"tickRejected",
	"minTradeNtlRejected",
	"perpMarginRejected",
	"reduceOnlyRejected",
	"badAloPxRejected",
	"iocCancelRejected",
	"badTriggerPxRejected",
	"marketOrderNoLiquidityRejected",
	"positionIncreaseAtOpenInterestCapRejected",
	"positionFlipAtOpenInterestCapRejected",
	"tooAggressiveAtOpenInterestCapRejected",
	"openInterestIncreaseRejected",
	"insufficientSpotBalanceRejected",
	"oracleRejected",
	"perpMaxPositionRejected",
	"tooManyOpenOrdersRejected",
] as const;

/** OrderProcessingStatus of the pinned SDK. An unfamiliar ending is never evidence that an order ended. */
export const ORDER_STATUSES = ["open", "filled", "triggered", ...CANCELED, ...REJECTED] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type OrderStatusGroup = "open" | "filled" | "canceled" | "rejected" | "other";

export function orderStatusGroup(status: string | null): OrderStatusGroup {
	if (status === "filled" || status === "open") return status;
	if (CANCELED.some((value) => value === status)) return "canceled";
	if (REJECTED.some((value) => value === status)) return "rejected";
	return "other";
}
