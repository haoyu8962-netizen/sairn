import { useLingui } from "@lingui/react/macro";
import { PencilIcon, ShareIcon } from "@phosphor-icons/react";
import { type ReactNode, useId, useState } from "react";
import { TOUCH_PRESS_FADE_CLASS } from "@/components/ui/touch-press";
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
import { getMarketPriceFormatOptions } from "@/lib/trade/market-price-format";
import { toBig, toPlainDecimal } from "@/lib/trade/numbers";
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
import { positionPnlShareIntentProps } from "../positions/position-pnl-share-host";
import { MOBILE_ACCOUNT_CARD_CLASS } from "./mobile-account-card";
import { MobileDisclosureHeader } from "./mobile-disclosure-header";

interface Props {
	position: Position;
	env: "Mainnet" | "Testnet";
	isDataStale: boolean;
	markets: Markets;
	markPx: string | undefined;
	markPriceStatus: MarkPriceStatus;
	tpSlInfo: TpSlOrderInfo | undefined;
	isTpSlReady?: boolean;
	isRowClosing: boolean;
	expanded?: boolean;
	onExpandedChange?: (expanded: boolean) => void;
	onMarketClose: (data: PositionMarketCloseRef) => void;
	onShare: (data: PositionPnlShareData) => void;
	onReverse: (data: PositionReverseRef) => void;
	reverseBlocked: boolean;
	reverseBlockedReason?: string | null;
	onLimitClose: (data: LimitClosePositionData) => void;
	onOpenTpSl: (data: TpSlPositionRef) => void;
	onAdjustMargin: (data: IsolatedMarginPositionRef) => void;
	onSelectMarket: (coin: string, side: Side) => void;
}

const MOBILE_POSITION_HEADER_GRID_CLASS =
	"flex flex-wrap items-start gap-x-2.5 gap-y-3.5 ps-3.5 pe-10 py-2.5 [&>svg]:absolute [&>svg]:end-3.5 [&>svg]:top-1/2 [&>svg]:-translate-y-1/2 @position-card-one-row/position-card:gap-x-2 @position-card-one-row/position-card:pe-9.5";

const MOBILE_POSITION_COLUMN_CLASS = "min-w-min basis-0 grow";

const MOBILE_POSITION_PNL_COLUMN_CLASS =
	"flex min-w-min basis-full items-center gap-1 ps-2.5 @position-card-one-row/position-card:basis-0 @position-card-one-row/position-card:grow-[1.25] @position-card-one-row/position-card:ps-0";

const MOBILE_POSITION_METRICS_CLASS =
	"grid min-w-0 grid-cols-2 gap-x-2.5 gap-y-3 @position-card-one-row/position-card:grid-cols-6 @position-card-one-row/position-card:*:col-span-3 @position-card-one-row/position-card:*:nth-[-n+3]:col-span-2";

const MOBILE_POSITION_PNL_VALUE_CLASS =
	"flex flex-wrap gap-x-2 text-xs font-bold leading-[17px] tabular-nums @position-card-one-row/position-card:flex-col";

interface PositionMetricProps {
	className?: string;
	label: ReactNode;
	value: ReactNode;
	valueClassName?: string;
	valueTitle?: string;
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
	isTpSlReady = true,
	isRowClosing,
	expanded,
	onExpandedChange,
	onMarketClose,
	onShare,
	onReverse,
	reverseBlocked,
	reverseBlockedReason = null,
	onLimitClose,
	onOpenTpSl,
	onAdjustMargin,
	onSelectMarket,
}: Props) {
	const {
		formatDecimalString,
		formatLiquidationPrice,
		formatPercent,
		formatPrice,
		formatQuoteAmount,
		formatToken,
		formatUSD,
		isolateNumber,
	} = useNumberFormat();
	const collateralFormat = { formatQuoteAmount, formatUSD };
	const { t } = useLingui();
	const [internalExpanded, setInternalExpanded] = useState(false);
	const detailsId = useId();
	const marginValueId = useId();
	const tpSlValueId = useId();
	const leverageId = useId();
	const shareReasonId = useId();
	const reverseReasonId = useId();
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
	const szDecimals = market?.szDecimals;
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
		market !== undefined &&
		quoteSymbol !== null &&
		!isDataStale &&
		hasFreshMark &&
		(sizeValue?.abs().gt(0) ?? false) &&
		(toBig(p.entryPx)?.gt(0) ?? false) &&
		(markPxValue?.gt(0) ?? false) &&
		toBig(p.unrealizedPnl) !== null &&
		toBig(p.returnOnEquity) !== null;
	const pnlClass = isDataStale ? "text-market-close-subtle" : getMarketCloseValueColorClass(p.unrealizedPnl);
	const hasTpSl = isTpSlReady && !!(tpSlInfo?.tpPrice || tpSlInfo?.slPrice);
	const sizeParts = getSizeParts();
	const sizeDisplay = sizeParts.unit ? `${sizeParts.number} ${sizeParts.unit}` : sizeParts.number;
	const positionValueDisplay = formatQuoteAmount(p.positionValue, quoteSymbol ?? "", { decimals: 2, compact: false });
	const pnlDisplay = formatCollateralAmount(p.unrealizedPnl, quoteSymbol, collateralFormat, {
		signDisplay: "exceptZero",
	});
	const roeDisplay = formatPercent(p.returnOnEquity, 1);
	const marginDisplay = formatCollateralAmount(p.marginUsed, quoteSymbol, collateralFormat);
	const markPriceDisplay = formatPositionPrice(hasFreshMark ? markPxRaw : undefined);
	const tpPriceDisplay = tpSlInfo?.tpPrice ? formatPositionPrice(tpSlInfo.tpPrice) : "--";
	const slPriceDisplay = tpSlInfo?.slPrice ? formatPositionPrice(tpSlInfo.slPrice) : "--";
	const tpSlLabel = getTpSlLabel();
	const tpSlDescription = getTpSlDescription();
	const shareUnavailableReason = getShareUnavailableReason();
	const reverseReason = reverseBlocked ? reverseBlockedReason : null;

	function formatPositionPrice(value: string | null | undefined): string {
		if (szDecimals === undefined) {
			return formatPrice(value, { ...getMarketPriceFormatOptions(undefined), style: "decimal" });
		}
		return formatPrice(value, { szDecimals, style: "decimal" });
	}

	function getLiquidationDisplay(): string {
		if (szDecimals === undefined) {
			return formatPrice(p.liquidationPx, { ...getMarketPriceFormatOptions(undefined), style: "decimal" });
		}
		return formatLiquidationPrice(p.liquidationPx, szDecimals, { style: "decimal" });
	}

	function getSizeParts(): { number: string; unit: string | null } {
		if (szDecimals !== undefined) {
			return {
				number: formatToken(absSize, { decimals: szDecimals }),
				unit: sizeValue === null ? null : sizeSymbol,
			};
		}
		const exactSize = toPlainDecimal(absSize);
		return { number: formatDecimalString(exactSize), unit: exactSize === null ? null : sizeSymbol };
	}

	function getTpSlLabel(): string {
		if (!isTpSlReady) return t`TP/SL for ${displayName}`;
		if (hasTpSl) return t`Edit TP/SL for ${displayName}`;
		return t`Add TP/SL for ${displayName}`;
	}

	function getTpSlDescription(): string | null {
		if (!hasTpSl) return null;
		const takeProfitPrice = isolateNumber(tpPriceDisplay);
		const stopLossPrice = isolateNumber(slPriceDisplay);
		if (tpSlInfo?.tpPrice && tpSlInfo.slPrice) return t`Take profit ${takeProfitPrice}, stop loss ${stopLossPrice}`;
		if (tpSlInfo?.tpPrice) return t`Take profit ${takeProfitPrice}`;
		return t`Stop loss ${stopLossPrice}`;
	}

	function getShareUnavailableReason(): string | null {
		if (canShare) return null;
		if (market === undefined || quoteSymbol === null) return t`Share PNL is unavailable until this market has loaded.`;
		if (!hasFreshMark || !(markPxValue?.gt(0) ?? false)) {
			return t`Share PNL is unavailable until the live mark price arrives.`;
		}
		return t`Share PNL is currently unavailable.`;
	}

	function buildReverseRef(): PositionReverseRef | null {
		if (!canReverse || typeof assetId !== "number" || szDecimals === undefined) return null;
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
		if (!canShare || szDecimals === undefined) return;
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
		if (!canClose || isRowClosing || typeof assetId !== "number" || szDecimals === undefined) return;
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
		if (!canClose || typeof assetId !== "number" || szDecimals === undefined) return;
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
		if (typeof assetId !== "number" || szDecimals === undefined) return;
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
		if (p.leverage.type !== "isolated" || typeof assetId !== "number" || szDecimals === undefined) return;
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
					<bdi dir="ltr">{marginDisplay}</bdi>
					<span className="font-normal text-fg-muted">({marginTypeLabel})</span>
					{p.leverage.type === "isolated" ? <PencilIcon className="size-3 text-fg-muted" /> : null}
				</span>
			}
			valueTitle={`${marginDisplay} (${marginTypeLabel})`}
		/>
	);
	return (
		<div data-account-card className={cn("@container/position-card overflow-hidden", MOBILE_ACCOUNT_CARD_CLASS)}>
			<MobileDisclosureHeader
				expanded={isExpanded}
				label={isExpanded ? t`Collapse ${displayName} position details` : t`Expand ${displayName} position details`}
				controls={detailsId}
				onToggle={handleToggleDetails}
				className={MOBILE_POSITION_HEADER_GRID_CLASS}
			>
				<div data-position-column="market" className={cn("flex items-center gap-[7px]", MOBILE_POSITION_COLUMN_CLASS)}>
					<span
						aria-hidden="true"
						className={cn(
							"my-0.5 w-[3px] shrink-0 self-stretch rounded-[2px]",
							isLong ? "bg-market-close-success" : "bg-market-close-danger",
						)}
					/>
					<div>
						<div className="sr-only">{t`Market`}</div>
						<button
							type="button"
							onClick={() => onSelectMarket(p.coin, isLong ? "buy" : "sell")}
							aria-label={
								isLong
									? t`Switch to ${displayName} market, long position`
									: t`Switch to ${displayName} market, short position`
							}
							aria-describedby={leverageId}
							className={cn(
								"pointer-events-auto relative z-10 flex max-w-full cursor-pointer flex-wrap items-center gap-x-1 rounded-xs text-start after:absolute after:top-1/2 after:left-1/2 after:h-11 after:min-w-11 after:w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus",
								TOUCH_PRESS_FADE_CLASS,
							)}
						>
							<span
								data-position-market-segment
								className="shrink-0 basis-full whitespace-nowrap text-2sm font-bold leading-[18px] text-market-close-fg"
							>
								{marketLabel}
							</span>
							{marketDex ? (
								<span
									data-position-market-segment
									className="shrink-0 whitespace-nowrap rounded-8 bg-fill-weak px-1 py-0.5 text-3xs leading-3 font-semibold text-market-close-muted"
								>
									{marketDex}
								</span>
							) : null}
							<span
								id={leverageId}
								data-position-market-segment
								className={cn(
									"shrink-0 whitespace-nowrap text-2xs font-semibold leading-4",
									isLong ? "text-market-close-success" : "text-market-close-danger",
								)}
							>
								{isLong ? t`Long` : t`Short`} {p.leverage.value}x
							</span>
						</button>
					</div>
				</div>
				<div data-position-column="size" className={MOBILE_POSITION_COLUMN_CLASS}>
					<div className="sr-only">{t`Size`}</div>
					<div className="text-xs font-semibold leading-[17px] tabular-nums text-market-close-fg" title={sizeDisplay}>
						<bdi dir="ltr">
							<span data-position-size-number className="whitespace-nowrap">
								{sizeParts.number}
							</span>
							{sizeParts.unit ? (
								<>
									{" "}
									<br />
									<span
										data-position-size-unit
										className="whitespace-nowrap text-2xs font-medium text-market-close-subtle"
									>
										{sizeParts.unit}
									</span>
								</>
							) : null}
						</bdi>
					</div>
				</div>
				<div data-position-column="pnl" className={MOBILE_POSITION_PNL_COLUMN_CLASS}>
					<div>
						<div className="sr-only">{t`PNL (ROE %)`}</div>
						<div className={cn(MOBILE_POSITION_PNL_VALUE_CLASS, pnlClass)} title={`${pnlDisplay} (${roeDisplay})`}>
							<span data-position-pnl className="shrink-0 whitespace-nowrap">
								<bdi dir="ltr">{pnlDisplay}</bdi>
							</span>{" "}
							<span data-position-roe className="shrink-0 whitespace-nowrap">
								<bdi dir="ltr">{roeDisplay}</bdi>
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
						{...(canShare ? positionPnlShareIntentProps : null)}
						aria-label={t`Share PNL for ${displayName}`}
						aria-describedby={shareUnavailableReason ? shareReasonId : undefined}
						data-position-pnl-share
						className={cn(
							"pointer-events-auto relative z-10 inline-flex size-3.5 shrink-0 cursor-pointer items-center justify-center rounded-xs text-market-close-subtle transition-all duration-[120ms] after:absolute after:top-1/2 after:-end-2 after:size-11 after:-translate-y-1/2 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:opacity-40",
							TOUCH_PRESS_FADE_CLASS,
						)}
					>
						<ShareIcon aria-hidden="true" className="size-3.5" />
					</button>
					{shareUnavailableReason ? (
						<span id={shareReasonId} hidden>
							{shareUnavailableReason}
						</span>
					) : null}
				</div>
			</MobileDisclosureHeader>

			{isExpanded ? (
				<div id={detailsId} className="flex flex-col gap-3 px-3.5 pt-1 pb-1">
					<div className={MOBILE_POSITION_METRICS_CLASS}>
						<PositionMetric label={t`Entry Price`} value={<bdi dir="ltr">{formatPositionPrice(p.entryPx)}</bdi>} />
						<PositionMetric label={t`Mark Price`} value={<bdi dir="ltr">{markPriceDisplay}</bdi>} />
						<PositionMetric
							label={t`Liquidation Price`}
							value={
								<>
									<bdi dir="ltr">{getLiquidationDisplay()}</bdi>
									{liqIsNear ? <span className="sr-only"> {t`Near liquidation`}</span> : null}
								</>
							}
							valueClassName={liqIsNear ? "text-error" : undefined}
						/>
						<PositionMetric
							label={t`Position Value`}
							value={<bdi dir="ltr">{positionValueDisplay}</bdi>}
							valueTitle={positionValueDisplay}
						/>
						{p.leverage.type === "isolated" && typeof assetId === "number" ? (
							<button
								type="button"
								onClick={handleAdjustMargin}
								disabled={isRowClosing}
								aria-label={t`Adjust isolated margin for ${displayName}`}
								aria-describedby={marginValueId}
								className={cn(
									"group relative min-w-0 cursor-pointer rounded-xs text-start transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-1/2 after:h-11 after:min-w-11 after:w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] min-[1001px]:hover:text-market-close-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled",
									TOUCH_PRESS_FADE_CLASS,
								)}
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
							aria-label={tpSlLabel}
							aria-describedby={tpSlDescription ? tpSlValueId : undefined}
							className={cn(
								"group relative min-w-0 cursor-pointer rounded-xs text-start transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-1/2 after:h-11 after:min-w-11 after:w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] min-[1001px]:hover:text-market-close-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled",
								TOUCH_PRESS_FADE_CLASS,
							)}
						>
							<PositionMetric
								label={t`TP/SL`}
								value={
									<span className="inline-flex max-w-full flex-wrap items-center gap-x-1 gap-y-0.5">
										{isTpSlReady ? (
											<>
												<bdi dir="ltr" className={tpSlInfo?.tpPrice ? "text-market-close-success" : "text-fg-muted"}>
													{tpPriceDisplay}
												</bdi>
												<span className="text-fg-muted">/</span>
												<bdi dir="ltr" className={tpSlInfo?.slPrice ? "text-market-close-danger" : "text-fg-muted"}>
													{slPriceDisplay}
												</bdi>
											</>
										) : (
											<span className="text-fg-muted">--</span>
										)}
										<PencilIcon className={cn("size-3 shrink-0", hasTpSl ? "text-fg-muted" : "text-fg-disabled")} />
									</span>
								}
							/>
						</button>
						{tpSlDescription ? (
							<span id={tpSlValueId} hidden>
								{tpSlDescription}
							</span>
						) : null}
						<PositionMetric
							label={t({ message: "Funding", context: "Cumulative position funding" })}
							value={<bdi dir="ltr">{fundingValue}</bdi>}
							valueClassName={fundingClass}
							valueTitle={fundingValue}
						/>
					</div>

					<div className="flex items-center border-t border-market-close-stroke-card pt-1">
						<div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
							<button
								type="button"
								aria-label={t`Limit Close ${displayName}`}
								className={cn(
									"relative min-h-11 shrink-0 cursor-pointer text-2sm font-semibold leading-[18px] text-market-close-fg transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-1/2 after:h-11 after:min-w-11 after:w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] min-[1001px]:hover:text-fg-muted focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled",
									TOUCH_PRESS_FADE_CLASS,
								)}
								onClick={handleLimitClose}
								disabled={!canClose || isRowClosing}
							>
								{t`Limit Close`}
							</button>
							<button
								type="button"
								aria-label={t`Market Close ${displayName}`}
								className={cn(
									"relative min-h-11 shrink-0 cursor-pointer text-2sm font-semibold leading-[18px] text-market-close-danger transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-1/2 after:h-11 after:min-w-11 after:w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] min-[1001px]:hover:opacity-80 focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled",
									TOUCH_PRESS_FADE_CLASS,
									"aria-disabled:cursor-not-allowed aria-disabled:text-fg-disabled aria-disabled:active:opacity-100",
								)}
								onClick={handleMarketClose}
								disabled={!canClose}
								aria-disabled={isRowClosing || undefined}
							>
								{t`Market Close`}
							</button>
							<button
								type="button"
								aria-label={t`Reverse ${displayName} position`}
								aria-describedby={reverseReason ? reverseReasonId : undefined}
								className={cn(
									"relative min-h-11 shrink-0 cursor-pointer text-2sm font-semibold leading-[18px] text-market-close-danger transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-1/2 after:h-11 after:min-w-11 after:w-full after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] min-[1001px]:hover:opacity-80 focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled",
									TOUCH_PRESS_FADE_CLASS,
								)}
								onClick={handleReverse}
								disabled={!canReverse || isRowClosing}
							>
								{t`Reverse`}
							</button>
							{reverseReason ? (
								<span id={reverseReasonId} hidden>
									{reverseReason}
								</span>
							) : null}
						</div>
					</div>
				</div>
			) : null}
		</div>
	);
}
