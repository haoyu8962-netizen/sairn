import { useLingui } from "@lingui/react/macro";
import type { OrderFeeQuote } from "@/domain/trade/order-fee-quote";
import { getTwapRuntimeMinutes, getTwapSuborderSize } from "@/domain/trade/twap-details";
import { formatDuration, useNumberFormat } from "@/lib/format";
import { type MarketKind, useSelectedMarketInfo } from "@/lib/hyperliquid";
import { isPositive } from "@/lib/trade/numbers";
import { formatOrderSummaryPrice, getOrderSummaryQuoteSymbol } from "@/lib/trade/order-summary-units";
import { getTwapStopPriceLabel } from "@/lib/trade/twap-labels";
import type { Side } from "@/lib/trade/types";
import { formatOrderFeeSummary } from "../components/order-fee-summary-value";
import { SummaryRow } from "../components/summary-row-view";

interface Props {
	compact?: boolean;
	twapMinutesNum: number | null;
	twapTriggerPriceNum: number | null;
	twapStopPriceNum: number | null;
	side: Side;
	feeQuote: OrderFeeQuote;
	szDecimals: number | undefined;
	marketKind?: MarketKind;
	totalSize: string;
	referencePx: number;
	baseToken: string;
}

export function TwapOrderSummary({
	twapMinutesNum,
	twapTriggerPriceNum,
	twapStopPriceNum,
	side,
	feeQuote,
	szDecimals,
	compact,
	marketKind,
	totalSize,
	referencePx,
	baseToken,
}: Props) {
	const numberFormat = useNumberFormat();
	const { formatToken } = numberFormat;
	const { i18n, t } = useLingui();
	const { data: market } = useSelectedMarketInfo();
	const quoteSymbol = getOrderSummaryQuoteSymbol(market);
	const priceOptions = { szDecimals, marketType: marketKind === "spot" ? "spot" : "perp" } as const;
	const locale = i18n.locale;
	const minutes = getTwapRuntimeMinutes(twapMinutesNum);
	const stopPriceLabel = getTwapStopPriceLabel(side, { buy: t`Max Price`, sell: t`Min Price` });
	const suborderSize = getTwapSuborderSize(totalSize, twapMinutesNum, referencePx);

	return (
		<div className="flex min-w-0 flex-col">
			<SummaryRow compact={compact} label={t`Runtime`}>
				{minutes > 0 ? formatDuration(minutes, { locale }) : null}
			</SummaryRow>
			<SummaryRow compact={compact} label={t`Size per Suborder`}>
				{suborderSize
					? `~${formatToken(suborderSize.toString(), { decimals: szDecimals ?? 0, symbol: baseToken })}`
					: null}
			</SummaryRow>
			{isPositive(twapTriggerPriceNum) && (
				<SummaryRow compact={compact} label={t`Trigger Price`}>
					{formatOrderSummaryPrice(twapTriggerPriceNum, quoteSymbol, priceOptions, numberFormat)}
				</SummaryRow>
			)}
			{isPositive(twapStopPriceNum) && (
				<SummaryRow compact={compact} label={stopPriceLabel}>
					{formatOrderSummaryPrice(twapStopPriceNum, quoteSymbol, priceOptions, numberFormat)}
				</SummaryRow>
			)}
			<SummaryRow compact={compact} label={t`Fees`}>
				{formatOrderFeeSummary(feeQuote, quoteSymbol, numberFormat)}
			</SummaryRow>
		</div>
	);
}
