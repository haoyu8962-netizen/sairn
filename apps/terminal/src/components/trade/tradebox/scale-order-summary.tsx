import { useLingui } from "@lingui/react/macro";
import { SCALE_SKEW_MAX_DECIMALS } from "@/config/trade";
import type { OrderFeeQuote } from "@/domain/trade/order-fee-quote";
import { useNumberFormat } from "@/lib/format";
import { type MarketKind, useSelectedMarketInfo } from "@/lib/hyperliquid";
import {
	formatOrderSummaryAmount,
	formatOrderSummaryPrice,
	getOrderSummaryQuoteSymbol,
} from "@/lib/trade/order-summary-units";
import { formatOrderFeeSummary } from "../components/order-fee-summary-value";
import { SummaryRow } from "../components/summary-row-view";

interface Props {
	compact?: boolean;
	scaleStart: number | null;
	scaleEnd: number | null;
	scaleLevels: number | null;
	scaleSkew: number | null;
	orderValue: number;
	marginRequired: number | null;
	feeQuote: OrderFeeQuote;
	szDecimals: number | undefined;
	marketKind?: MarketKind;
}

export function ScaleOrderSummary({
	scaleStart,
	scaleEnd,
	scaleLevels,
	scaleSkew,
	orderValue,
	marginRequired,
	feeQuote,
	szDecimals,
	marketKind = "perp",
	compact,
}: Props) {
	const numberFormat = useNumberFormat();
	const { formatNumber } = numberFormat;
	const { t } = useLingui();
	const { data: market } = useSelectedMarketInfo();
	const quoteSymbol = getOrderSummaryQuoteSymbol(market);
	const isLeveraged = marketKind !== "spot";
	const priceOptions = { szDecimals, marketType: marketKind === "spot" ? "spot" : "perp" } as const;

	return (
		<div className="flex min-w-0 flex-col">
			<SummaryRow compact={compact} label={t`Start Price`}>
				{scaleStart !== null && scaleStart > 0
					? formatOrderSummaryPrice(scaleStart, quoteSymbol, priceOptions, numberFormat)
					: null}
			</SummaryRow>
			<SummaryRow compact={compact} label={t`End Price`}>
				{scaleEnd !== null && scaleEnd > 0
					? formatOrderSummaryPrice(scaleEnd, quoteSymbol, priceOptions, numberFormat)
					: null}
			</SummaryRow>
			{!compact && (
				<>
					<SummaryRow compact={compact} label={t`Number of Orders`}>
						{scaleLevels !== null && scaleLevels > 0 ? formatNumber(scaleLevels) : null}
					</SummaryRow>
					<SummaryRow compact={compact} label={t`Size Skew`}>
						{scaleSkew !== null && scaleSkew > 0
							? formatNumber(scaleSkew, { maximumFractionDigits: SCALE_SKEW_MAX_DECIMALS })
							: null}
					</SummaryRow>
				</>
			)}
			<SummaryRow compact={compact} label={t`Order Value`}>
				{orderValue > 0 ? formatOrderSummaryAmount(orderValue, quoteSymbol, numberFormat) : null}
			</SummaryRow>
			{isLeveraged && (
				<SummaryRow compact={compact} label={t`Margin Req.`}>
					{marginRequired !== null && marginRequired > 0
						? formatOrderSummaryAmount(marginRequired, quoteSymbol, numberFormat)
						: null}
				</SummaryRow>
			)}
			<SummaryRow compact={compact} label={t`Est. Fee`}>
				{formatOrderFeeSummary(feeQuote, quoteSymbol, numberFormat)}
			</SummaryRow>
		</div>
	);
}
