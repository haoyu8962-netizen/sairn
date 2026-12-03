import { useLingui } from "@lingui/react/macro";
import { PencilIcon, ShareIcon } from "@phosphor-icons/react";
import { type ReactNode, useId, useState } from "react";
import { LIQ_WARNING_PROXIMITY } from "@/config/trade";
import { getPerpMarginConstraint } from "@/domain/trade/isolated-margin";
import type { MarkPriceStatus } from "@/domain/trade/market-price";
import { getPositionFundingPayment, isLiquidationPriceNear } from "@/domain/trade/position-toolbar";
import { cn } from "@/lib/cn";
import { useNumberFormat } from "@/lib/format";
import type { Position } from "@/lib/hyperliquid";
import type { Markets } from "@/lib/hyperliquid/markets";
import { getMarketDexLabel, getMarketListLabel } from "@/lib/hyperliquid/markets/helper";
import { formatCollateralAmount, getCollateralSymbol } from "@/lib/trade/collateral-amount";
import { toBig } from "@/lib/trade/numbers";
import type { TpSlOrderInfo } from "@/lib/trade/open-orders";
import type { Side } from "@/lib/trade/types";
import { getMarketCloseValueColorClass } from "@/lib/ui/value-color";
import type {
	IsolatedMarginPositionRef,
	LimitClosePositionData,
	PositionMarketCloseRef,
	PositionPnlShareData,
	PositionReverseRef,
	TpSlPositionRef,
} from "../positions/position-dialog-types";
import { createPositionPnlShareData } from "../positions/position-pnl-share-data";
import { MobileDisclosureHeader } from "./mobile-disclosure-header";

interface Props {
	position: Position;
	env: "Mainnet" | "Testnet";
	isDataStale: boolean;
	markets: Markets;
	markPx: string | undefined;
	markPriceStatus: MarkPriceStatus;
	tpSlInfo: TpSlOrderInfo | undefined;
	isRowClosing: boolean;
	expanded?: boolean;
	onExpandedChange?: (expanded: boolean) => void;
	onMarketClose: (data: PositionMarketCloseRef) => void;
	onShare: (data: PositionPnlShareData) => void;
	onReverse: (data: PositionReverseRef) => void;
	reverseBlocked: boolean;
	onLimitClose: (data: LimitClosePositionData) => void;
	onOpenTpSl: (data: TpSlPositionRef) => void;
	onAdjustMargin: (data: IsolatedMarginPositionRef) => void;
	onSelectMarket: (coin: string, side: Side) => void;
}

interface PositionMetricProps {
	className?: string;
	label: ReactNode;
	value: ReactNode;
	valueClassName?: string;
	valueTitle?: string;
	wrapValue?: boolean;
}

function PositionMetric({ className, label, value, valueClassName, valueTitle }: PositionMetricProps) {
	return (
		<div className={cn("min-w-0", className)}>
			<div className="break-words whitespace-normal text-3xs leading-[14px] text-market-close-subtle">{label}</div>
			<div
				className={cn(
					"min-w-0 break-words whitespace-normal [overflow-wrap:anywhere] text-2sm font-semibold leading-[18px] tabular-nums text-market-close-fg",
					valueClassName,
				)}
				title={valueTitle}
			>
				{value}
			</div>
		</div>
	);
}

export function MobilePositionCard({
	position: p,
	env,
	isDataStale,
	markets,
	markPx: markPxRaw,
	markPriceStatus,
	tpSlInfo,
	isRowClosing,
	expanded,
	onExpandedChange,
	onMarketClose,
	onShare,
	onReverse,
	reverseBlocked,
	onLimitClose,
	onOpenTpSl,
	onAdjustMargin,
	onSelectMarket,
}: Props) {
	const { formatLiquidationPrice, formatPercent, formatPrice, formatQuoteAmount, formatToken, formatUSD } =
		useNumberFormat();
	const collateralFormat = { formatQuoteAmount, formatUSD };
	const { t } = useLingui();
	const [internalExpanded, setInternalExpanded] = useState(false);
	const detailsId = useId();
	const marginValueId = useId();
	const tpSlValueId = useId();
	const leverageId = useId();
	const isExpanded = expanded ?? internalExpanded;

	const sizeValue = toBig(p.szi);
	const isLong = sizeValue?.gt(0) ?? false;
	const absSize = sizeValue?.abs().toString();
	const market = markets.getMarket(p.coin);
	const shareSymbol = market?.pairName ?? p.coin;
	const marketLabel = getMarketListLabel(market, p.coin);
	const marketDex = getMarketDexLabel(market) ?? (p.dex || null);
	const displayName = marketDex ? `${marketLabel} (${marketDex})` : marketLabel;
	const sizeSymbol = market?.shortName ?? p.coin.split(":").pop() ?? p.coin;
	const quoteSymbol = getCollateralSymbol(p.coin, market);
	const assetId = market?.assetId;
	const szDecimals = market?.szDecimals ?? 4;
	const marginConstraint = market?.kind === "spot" ? undefined : getPerpMarginConstraint(market);
	const markPxValue = toBig(markPxRaw);
	const hasFreshMark = markPriceStatus === "success";
	const liqIsNear =
		!isDataStale &&
		hasFreshMark &&
		isLiquidationPriceNear({
			markPx: markPxRaw,
			liquidationPx: p.liquidationPx,
			proximity: LIQ_WARNING_PROXIMITY,
		});

	const fundingAmount = getPositionFundingPayment(p.cumFunding.sinceOpen);
	const fundingValue = formatCollateralAmount(fundingAmount, quoteSymbol, collateralFormat, {
		signDisplay: "exceptZero",
	});
	const fundingClass =
		isDataStale || fundingAmount === null ? "text-market-close-subtle" : getMarketCloseValueColorClass(fundingAmount);

	const canClose = (sizeValue?.abs().gt(0) ?? false) && typeof assetId === "number";
	const canReverse =
		!reverseBlocked &&
		(sizeValue?.abs().gt(0) ?? false) &&
		typeof assetId === "number" &&
		market !== undefined &&
		market.kind !== "spot";
	const canShare =
		quoteSymbol !== null &&
		!isDataStale &&
		hasFreshMark &&
		(sizeValue?.abs().gt(0) ?? false) &&
		(toBig(p.entryPx)?.gt(0) ?? false) &&
		(markPxValue?.gt(0) ?? false) &&
		toBig(p.unrealizedPnl) !== null &&
		toBig(p.returnOnEquity) !== null;
	const pnlClass = isDataStale ? "text-market-close-subtle" : getMarketCloseValueColorClass(p.unrealizedPnl);
	const hasTpSl = !!(tpSlInfo?.tpPrice || tpSlInfo?.slPrice);
	const sizeDisplay = formatToken(absSize, { decimals: szDecimals, symbol: sizeSymbol });
	const positionValueDisplay = formatQuoteAmount(p.positionValue, quoteSymbol ?? "", { decimals: 2, compact: false });
	const pnlDisplay = formatCollateralAmount(p.unrealizedPnl, quoteSymbol, collateralFormat, {
		signDisplay: "exceptZero",
	});
	const roeDisplay = formatPercent(p.returnOnEquity, 1);
	const marginDisplay = formatCollateralAmount(p.marginUsed, quoteSymbol, collateralFormat);
	const markPriceDisplay = formatPrice(hasFreshMark ? markPxRaw : undefined, { szDecimals, style: "decimal" });
	const tpPriceDisplay = tpSlInfo?.tpPrice ? formatPrice(tpSlInfo.tpPrice, { szDecimals, style: "decimal" }) : "--";
	const slPriceDisplay = tpSlInfo?.slPrice ? formatPrice(tpSlInfo.slPrice, { szDecimals, style: "decimal" }) : "--";

	function buildReverseRef(): PositionReverseRef | null {
		if (!canReverse || typeof assetId !== "number") return null;
		return {
			assetId,
			coin: p.coin,
			dex: p.dex,
			signedPositionSize: p.szi,
			szDecimals,
			marginMode: p.leverage.type,
		};
	}

	function handleReverse() {
		const data = buildReverseRef();
		if (!data) return;
		onReverse(data);
	}

	function handleShare() {
		const data = createPositionPnlShareData({
			position: p,
			markPx: markPxRaw,
			env,
			symbol: shareSymbol,
			quoteSymbol,
			szDecimals,
		});
		if (data) onShare(data);
	}

	function handleMarketClose() {
		if (!canClose || typeof assetId !== "number") return;
		onMarketClose({
			coin: p.coin,
			dex: p.dex,
			assetId,
			szDecimals,
			signedPositionSize: p.szi,
			...(markPxValue?.gt(0) && markPxRaw ? { markPx: markPxRaw } : null),
			marginMode: p.leverage.type,
		});
	}

	function handleLimitClose() {
		if (!canClose || typeof assetId !== "number") return;
		onLimitClose({
			coin: p.coin,
			dex: p.dex,
			assetId,
			signedPositionSize: p.szi,
			entryPx: p.entryPx,
			...(markPxValue?.gt(0) && markPxRaw ? { markPx: markPxRaw } : null),
			szDecimals,
			marginMode: p.leverage.type,
		});
	}

	function handleOpenTpSl() {
		if (typeof assetId !== "number") return;
		onOpenTpSl({
			coin: p.coin,
			dex: p.dex,
			assetId,
			isLong,
			szDecimals,
			marginMode: p.leverage.type,
		});
	}

	function handleAdjustMargin() {
		if (p.leverage.type !== "isolated" || typeof assetId !== "number") return;
		onAdjustMargin({
			coin: p.coin,
			dex: p.dex,
			assetId,
			isLong,
			szDecimals,
			marginConstraint,
			marginUsed: p.marginUsed,
			positionValue: p.positionValue,
			liquidationPx: p.liquidationPx,
		});
	}

	function handleToggleDetails() {
		const nextExpanded = !isExpanded;
		if (onExpandedChange) onExpandedChange(nextExpanded);
		else setInternalExpanded(nextExpanded);
	}

	const marginTypeLabel = p.leverage.type === "isolated" ? t`Isolated` : t`Cross`;
	const marginMetric = (
		<PositionMetric
			label={t`Margin`}
			value={
				<span className="inline-flex flex-wrap items-center gap-x-1">
					<span>{marginDisplay}</span>
					<span className="font-normal text-fg-muted">({marginTypeLabel})</span>
					{p.leverage.type === "isolated" ? <PencilIcon className="size-3 text-fg-muted" /> : null}
				</span>
			}
			valueTitle={`${marginDisplay} (${marginTypeLabel})`}
			wrapValue
		/>
	);
	return (
		<div data-account-card className="overflow-hidden rounded-[14px] border border-market-close-stroke-card bg-surface">
			<MobileDisclosureHeader
				expanded={isExpanded}
				label={isExpanded ? t`Collapse ${displayName} position details` : t`Expand ${displayName} position details`}
				controls={detailsId}
				onToggle={handleToggleDetails}
				className="grid-cols-[minmax(0,1fr)_minmax(0,1fr)_16px] items-start gap-x-2.5 gap-y-1 px-3.5 py-[11px] [&>svg]:col-start-3 [&>svg]:row-span-2 [&>svg]:row-start-1 [&>svg]:self-center"
			>
				<div className="flex min-w-0 items-center gap-[7px]">
					<span
						aria-hidden="true"
						className={cn(
							"h-[26px] w-[3px] shrink-0 rounded-[2px]",
							isLong ? "bg-market-close-success" : "bg-market-close-danger",
						)}
					/>
					<div className="min-w-0">
						<div className="break-words text-3xs leading-[14px] whitespace-normal text-market-close-subtle">
							{t`Market`}
						</div>
						<button
							type="button"
							onClick={() => onSelectMarket(p.coin, isLong ? "buy" : "sell")}
							aria-label={
								isLong
									? t`Switch to ${displayName} market, long position`
									: t`Switch to ${displayName} market, short position`
							}
							aria-describedby={leverageId}
							className="pointer-events-auto relative z-10 flex max-w-full min-w-0 flex-wrap items-baseline gap-x-1 gap-y-0.5 rounded-xs text-start after:absolute after:top-1/2 after:left-1/2 after:h-11 after:min-w-11 after:w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus"
						>
							<span className="max-w-full shrink-0 break-words text-2sm font-bold leading-[18px] text-market-close-fg">
								{marketLabel}
							</span>
							{marketDex ? (
								<span className="shrink-0 rounded-8 bg-fill-weak px-1 py-0.5 text-3xs leading-3 font-semibold text-market-close-muted">
									{marketDex}
								</span>
							) : null}
							<span
								id={leverageId}
								className={cn(
									"shrink-0 text-2xs font-semibold leading-4",
									isLong ? "text-market-close-success" : "text-market-close-danger",
								)}
							>
								{isLong ? t`Long` : t`Short`} {p.leverage.value}x
							</span>
						</button>
					</div>
				</div>
				<div className="min-w-0">
					<div className="break-words text-3xs leading-[14px] whitespace-normal text-market-close-subtle">{t`Size`}</div>
					<div
						className="break-words text-xs font-semibold leading-[17px] whitespace-normal tabular-nums text-market-close-fg"
						title={sizeDisplay}
					>
						{sizeDisplay}
					</div>
				</div>
				<div className="col-span-2 flex min-w-0 items-center gap-1 ps-2.5">
					<div className="min-w-0 flex-1">
						<div className="break-words text-3xs leading-[14px] whitespace-normal text-market-close-subtle">
							{t`PNL`} (ROE %)
						</div>
						<div
							className={cn("flex min-w-0 flex-wrap gap-x-1 text-xs font-bold leading-[17px] tabular-nums", pnlClass)}
							title={`${pnlDisplay} (${roeDisplay})`}
						>
							<span data-position-pnl className="shrink-0 whitespace-nowrap">
								<bdi dir="ltr">{pnlDisplay}</bdi>
							</span>{" "}
							<span data-position-roe className="shrink-0 whitespace-nowrap">
								<bdi dir="ltr">{`(${roeDisplay})`}</bdi>
							</span>
						</div>
					</div>
					<button
						type="button"
						onClick={(event) => {
							event.stopPropagation();
							handleShare();
						}}
						disabled={!canShare}
						aria-label={t`Share PNL for ${displayName}`}
						data-position-pnl-share
						className="pointer-events-auto relative z-10 inline-flex size-11 shrink-0 items-center justify-center rounded-8 text-market-close-subtle transition-all duration-[120ms] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:opacity-40"
					>
						<ShareIcon aria-hidden="true" className="size-3.5" />
					</button>
				</div>
			</MobileDisclosureHeader>

			{isExpanded ? (
				<div id={detailsId} className="flex flex-col gap-3 px-3.5 py-3">
					<div className="grid min-w-0 grid-cols-2 min-[400px]:grid-cols-3 gap-x-2.5 gap-y-3">
						<PositionMetric label={t`Entry Price`} value={formatPrice(p.entryPx, { szDecimals, style: "decimal" })} />
						<PositionMetric label={t`Mark Price`} value={markPriceDisplay} />
						<PositionMetric
							label={t`Liquidation Price`}
							value={
								<>
									{formatLiquidationPrice(p.liquidationPx, szDecimals, { style: "decimal" })}
									{liqIsNear ? <span className="sr-only"> {t`Near liquidation`}</span> : null}
								</>
							}
							valueClassName={liqIsNear ? "text-error" : undefined}
						/>
						<PositionMetric
							label={t`Position Value`}
							value={positionValueDisplay}
							valueTitle={positionValueDisplay}
							wrapValue
						/>
						{p.leverage.type === "isolated" && typeof assetId === "number" ? (
							<button
								type="button"
								onClick={handleAdjustMargin}
								disabled={isRowClosing}
								aria-label={t`Adjust isolated margin for ${displayName}`}
								aria-describedby={marginValueId}
								className="group relative min-w-0 cursor-pointer rounded-xs text-start transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-1/2 after:h-11 after:min-w-11 after:w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] min-[1001px]:hover:text-market-close-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled"
							>
								{marginMetric}
								<span id={marginValueId} hidden>
									{`${marginDisplay} ${marginTypeLabel}`}
								</span>
							</button>
						) : (
							<div className="min-w-0">{marginMetric}</div>
						)}
						<button
							type="button"
							onClick={handleOpenTpSl}
							disabled={typeof assetId !== "number" || isRowClosing}
							aria-label={t`TP/SL for ${displayName}`}
							aria-describedby={tpSlValueId}
							className="group relative min-w-0 rounded-xs text-start transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-1/2 after:h-11 after:min-w-11 after:w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] min-[1001px]:hover:text-market-close-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled"
						>
							<PositionMetric
								label={t`TP/SL`}
								value={
									<span className="inline-flex max-w-full flex-wrap items-center gap-x-1 gap-y-0.5">
										<span className={tpSlInfo?.tpPrice ? "text-market-close-success" : "text-fg-muted"}>
											{tpPriceDisplay}
										</span>
										<span className="text-fg-muted">/</span>
										<span className={tpSlInfo?.slPrice ? "text-market-close-danger" : "text-fg-muted"}>
											{slPriceDisplay}
										</span>
										<PencilIcon className={cn("size-3 shrink-0", hasTpSl ? "text-fg-muted" : "text-fg-disabled")} />
									</span>
								}
								wrapValue
							/>
							<span id={tpSlValueId} hidden>
								{`${tpPriceDisplay} / ${slPriceDisplay}`}
							</span>
						</button>
						<PositionMetric
							label={t({ message: "Funding", context: "Cumulative position funding" })}
							value={fundingValue}
							valueClassName={fundingClass}
							valueTitle={fundingValue}
						/>
					</div>

					<div className="flex items-center border-t border-market-close-stroke-card pt-[11px]">
						<div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
							<button
								type="button"
								aria-label={t`Limit Close ${displayName}`}
								className="min-h-11 shrink-0 text-2sm font-semibold leading-[18px] text-market-close-fg transition-colors duration-[120ms] min-[1001px]:hover:text-fg-muted focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled"
								onClick={handleLimitClose}
								disabled={!canClose || isRowClosing}
							>
								{t`Limit Close`}
							</button>
							<button
								type="button"
								aria-label={t`Market Close ${displayName}`}
								className="min-h-11 shrink-0 text-2sm font-semibold leading-[18px] text-market-close-danger transition-colors duration-[120ms] min-[1001px]:hover:opacity-80 focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled"
								onClick={handleMarketClose}
								disabled={!canClose || isRowClosing}
							>
								{t`Market Close`}
							</button>
							<button
								type="button"
								aria-label={t`Reverse ${displayName} position`}
								className="min-h-11 shrink-0 text-2sm font-semibold leading-[18px] text-market-close-danger transition-colors duration-[120ms] min-[1001px]:hover:opacity-80 focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled"
								onClick={handleReverse}
								disabled={!canReverse || isRowClosing}
							>
								{t`Reverse`}
							</button>
						</div>
					</div>
				</div>
			) : null}
		</div>
	);
}
