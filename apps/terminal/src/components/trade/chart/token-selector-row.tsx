import { useLingui } from "@lingui/react/macro";
import { ArrowsClockwiseIcon, StarIcon } from "@phosphor-icons/react";
import { TOUCH_PRESS_CLASS } from "@/components/ui/touch-press";
import { getMarketSelectorQuote } from "@/domain/market/selector-quote";
import { cn } from "@/lib/cn";
import { useNumberFormat } from "@/lib/format";
import { AssetDisplay } from "../components/asset-display";
import { getMarketSelectorPairName } from "./token-selector-categories";
import { getMarketTableGridClass, type MarketRow, type MarketTableLayout } from "./token-selector-columns";
import {
	getLiveSelectorFunding,
	getLiveSelectorOiUsd,
	getLiveSelectorSpotMarketCapUsd,
	getLiveSelectorVolume,
} from "./token-selector-metrics";

interface Props {
	market: MarketRow;
	optionId?: string;
	mobile: boolean;
	showDerivativesMetrics: boolean;
	showSpotMarketCap: boolean;
	isSelected: boolean;
	isHighlighted: boolean;
	isFavorite: boolean;
	top: number;
	height: number;
	onSelect: (name: string) => void;
	onToggleFavorite: (name: string) => void;
	onFavoriteFocus?: (name: string) => void;
	onFavoriteBlur?: (name: string) => void;
	onFavoriteButtonRef?: (name: string, node: HTMLButtonElement | null) => void;
}

export const MOBILE_MARKET_TABLE_GRID_CLASS =
	"grid-cols-[minmax(0,1fr)_74px_75px] gap-x-1.5 px-4 min-[390px]:grid-cols-[minmax(0,1fr)_102px_84px] min-[390px]:gap-x-2";

function getSzDecimals(market: MarketRow): number {
	if (market.kind === "spot") return market.tokensInfo[0]?.szDecimals ?? 4;
	return market.szDecimals;
}

function getMaxLeverage(market: MarketRow): number | null {
	if (market.kind === "spot") return null;
	return market.maxLeverage ?? null;
}

function getDex(market: MarketRow): string | undefined {
	if (market.kind === "builderPerp") return market.dex;
	return undefined;
}

function getMarketValueColorClass(value: number): string {
	if (value > 0) return "text-trading-panel-success";
	if (value < 0) return "text-trading-panel-error";
	return "text-trading-panel-fg";
}

export function TokenSelectorRow({
	market,
	optionId,
	mobile,
	showDerivativesMetrics,
	showSpotMarketCap,
	isSelected,
	isHighlighted,
	isFavorite: isFav,
	top,
	height,
	onSelect,
	onToggleFavorite,
	onFavoriteFocus,
	onFavoriteBlur,
	onFavoriteButtonRef,
}: Props) {
	const { formatNumber, formatPercent, formatUSD } = useNumberFormat();
	const { t } = useLingui();
	const szDecimals = getSzDecimals(market);
	const isSpot = market.kind === "spot";
	const maxLeverage = getMaxLeverage(market);
	const quote = getMarketSelectorQuote(market, { szDecimals, marketType: isSpot ? "spot" : "perp" });
	const spotBaseToken = isSpot ? market.tokensInfo[0] : undefined;
	const spotQuoteToken = isSpot ? market.tokensInfo[1] : undefined;
	const spotPairName =
		spotBaseToken && spotQuoteToken
			? `${spotBaseToken.displayName ?? spotBaseToken.name}/${spotQuoteToken.displayName ?? spotQuoteToken.name}`
			: null;
	const displayPairName = !mobile && spotPairName ? spotPairName : getMarketSelectorPairName(market);
	const priceText = formatNumber(quote.price, {
		minimumFractionDigits: quote.priceDecimals,
		maximumFractionDigits: quote.priceDecimals,
	});
	const change = quote.change;
	const changeClass = cn(
		"font-semibold tabular-nums",
		change ? getMarketValueColorClass(change.direction) : "text-trading-panel-subtle",
	);
	const changePercentText = formatPercent(change?.ratio, { signDisplay: "always" });
	const changeText =
		!change || mobile
			? changePercentText
			: `${formatNumber(change.amount, {
					minimumFractionDigits: change.decimals,
					maximumFractionDigits: change.decimals,
					signDisplay: "always",
				})} / ${changePercentText}`;

	const isHip3 = market.kind === "builderPerp";
	const spotApiToken = spotBaseToken?.name;

	const oiValue = getLiveSelectorOiUsd(market);
	const oiText = formatUSD(oiValue, {
		compact: false,
		minimumFractionDigits: 0,
		maximumFractionDigits: 0,
	});
	const mobileOiText = formatUSD(oiValue, {
		compact: true,
		minimumFractionDigits: 0,
		maximumFractionDigits: 2,
	});
	const liveVolume = getLiveSelectorVolume(market);
	const volumeText = formatUSD(liveVolume, {
		compact: false,
		minimumFractionDigits: 0,
		maximumFractionDigits: 0,
	});
	const mobileVolumeText = formatUSD(liveVolume, {
		compact: true,
		minimumFractionDigits: 0,
		maximumFractionDigits: 2,
	});
	const eightHourFunding = getLiveSelectorFunding(market);
	const spotMarketCap = getLiveSelectorSpotMarketCapUsd(market);
	const tableLayout: MarketTableLayout = showSpotMarketCap ? "spot" : "default";
	const spotMarketCapText =
		spotMarketCap && spotQuoteToken
			? `${formatNumber(spotMarketCap, {
					compact: false,
					minimumFractionDigits: 0,
					maximumFractionDigits: 0,
				})} ${spotQuoteToken.displayName ?? spotQuoteToken.name}`
			: "--";
	const mobileSpotMarketCapText =
		spotMarketCap === null
			? "--"
			: formatUSD(spotMarketCap, {
					compact: true,
					minimumFractionDigits: 0,
					maximumFractionDigits: 2,
				});
	const favoriteButton = (
		<button
			ref={onFavoriteButtonRef ? (node) => onFavoriteButtonRef(market.name, node) : undefined}
			type="button"
			onClick={(e) => {
				e.stopPropagation();
				onToggleFavorite(market.name);
			}}
			onFocus={() => onFavoriteFocus?.(market.name)}
			onBlur={() => onFavoriteBlur?.(market.name)}
			className={cn(
				"pointer-events-auto z-10 flex shrink-0 cursor-pointer items-center justify-center rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus",
				mobile
					? "absolute top-1/2 end-0 size-11 -translate-y-1/2"
					: "relative size-6 after:absolute after:inset-x-0 after:inset-y-[-10px] after:content-['']",
			)}
			aria-label={isFav ? t`Remove ${displayPairName} from favorites` : t`Add ${displayPairName} to favorites`}
			aria-pressed={isFav}
		>
			<StarIcon
				weight={isFav ? "fill" : "regular"}
				className={cn(
					"size-3.5 transition-colors duration-[120ms]",
					isFav ? "text-trading-panel-warning" : "text-trading-panel-stroke-control hover:text-trading-panel-warning",
				)}
			/>
		</button>
	);
	const marketButton = (
		<button
			type="button"
			tabIndex={-1}
			id={optionId}
			role="option"
			aria-selected={isHighlighted}
			data-index={market.name}
			onClick={() => onSelect(market.name)}
			aria-label={displayPairName}
			aria-current={isSelected ? "true" : undefined}
			className={cn(
				"absolute inset-0 z-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-stroke-focus",
				TOUCH_PRESS_CLASS,
			)}
		/>
	);
	let secondaryMobileMetric: { text: string; title?: string } = { text: "--" };
	if (showSpotMarketCap) {
		secondaryMobileMetric = { text: mobileSpotMarketCapText, title: spotMarketCapText };
	} else if (showDerivativesMetrics && !isSpot) {
		secondaryMobileMetric = { text: mobileOiText, title: oiText };
	}

	if (mobile) {
		return (
			<li
				role="none"
				className={cn(
					"absolute top-0 left-0 grid w-full items-center border-b border-trading-panel-stroke-row transition-colors duration-[120ms] hover:bg-trading-panel-card",
					MOBILE_MARKET_TABLE_GRID_CLASS,
					isSelected && !isHighlighted && "bg-trading-panel-hover",
					isHighlighted && "bg-trading-panel-hover",
				)}
				style={{ height: `${height}px`, transform: `translateY(${top}px)` }}
			>
				{marketButton}
				<div className="pointer-events-none relative z-[1] flex min-w-0 items-center gap-[9px]">
					<AssetDisplay coin={market.name} iconUrl={market.iconUrl} hideName iconClassName="size-[26px] shrink-0" />
					<div className="min-w-0 flex-1 pe-11">
						<div className="flex min-w-0 items-center gap-1">
							<span
								title={displayPairName}
								className="min-w-0 truncate whitespace-nowrap text-[13px] font-bold tracking-tight text-trading-panel-fg"
							>
								{displayPairName}
							</span>
							{favoriteButton}
						</div>
						<div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-3xs leading-none">
							{maxLeverage !== null ? (
								<span className="whitespace-nowrap rounded-[4px] bg-trading-panel-stroke-row px-[5px] py-px font-semibold text-trading-panel-muted tabular-nums">
									{maxLeverage}x
								</span>
							) : null}
							{isSpot ? (
								<span className="whitespace-nowrap rounded-[4px] bg-trading-panel-success-soft px-[5px] py-px font-semibold text-trading-panel-success">
									{t`Spot`}
								</span>
							) : null}
							{spotApiToken && spotApiToken !== market.shortName ? (
								<span className="truncate font-mono text-trading-panel-subtle">{spotApiToken}</span>
							) : null}
							{isHip3 ? <span className="truncate text-trading-panel-warning">{getDex(market)}</span> : null}
						</div>
					</div>
				</div>

				<div className="pointer-events-none relative z-[1] flex min-w-0 flex-col items-end gap-0.5 text-right leading-4 tabular-nums">
					<span
						className="w-full truncate whitespace-nowrap text-[13px] font-semibold text-trading-panel-fg"
						title={volumeText}
					>
						{mobileVolumeText}
					</span>
					<span
						className="w-full truncate whitespace-nowrap text-[11px] text-trading-panel-subtle"
						title={secondaryMobileMetric.title}
					>
						{secondaryMobileMetric.text}
					</span>
				</div>

				<div className="pointer-events-none relative z-[1] flex min-w-0 flex-col items-end gap-0.5 text-right leading-4 tabular-nums">
					<span
						className="w-full truncate whitespace-nowrap text-[13px] font-bold text-trading-panel-fg"
						title={priceText}
					>
						{priceText}
					</span>
					<span className={cn(changeClass, "w-full truncate whitespace-nowrap text-[11px]")} title={changeText}>
						{changeText}
					</span>
				</div>
			</li>
		);
	}

	return (
		<li
			role="none"
			className={cn(
				"absolute top-0 left-0 grid w-full items-center gap-x-3 border-b border-trading-panel-stroke-row px-4 transition-colors duration-[120ms] hover:bg-trading-panel-card",
				getMarketTableGridClass(tableLayout),
				isSelected && !isHighlighted && "bg-trading-panel-hover",
				isHighlighted && "bg-trading-panel-hover",
			)}
			style={{ height: `${height}px`, transform: `translateY(${top}px)` }}
		>
			{marketButton}
			<div className="pointer-events-none relative z-[1] flex min-w-0 items-center gap-2.5">
				{favoriteButton}
				<AssetDisplay coin={market.name} iconUrl={market.iconUrl} hideName iconClassName="size-[26px] shrink-0" />
				<div className="min-w-0 flex-1">
					<div className="flex min-w-0 items-center gap-1">
						<span
							title={displayPairName}
							className="min-w-0 truncate whitespace-nowrap text-2sm font-bold leading-snug tracking-tight text-trading-panel-fg"
						>
							{displayPairName}
						</span>
					</div>
					<div className="flex items-center gap-1.5 text-[11px] text-trading-panel-subtle">
						{maxLeverage !== null && <span className="whitespace-nowrap tabular-nums">{maxLeverage}x</span>}
						{isSpot ? (
							<span className="whitespace-nowrap rounded-[4px] bg-trading-panel-success-soft px-[5px] py-px text-3xs font-semibold leading-none text-trading-panel-success">
								{t`Spot`}
							</span>
						) : null}
						{spotApiToken && spotApiToken !== market.shortName && (
							<span className="truncate font-mono">{spotApiToken}</span>
						)}
						{isHip3 && <span className="truncate text-trading-panel-warning">{getDex(market)}</span>}
					</div>
				</div>
			</div>
			<div className="pointer-events-none relative z-[1] min-w-0 text-right">
				<span className="whitespace-nowrap text-[13px] font-semibold text-trading-panel-fg tabular-nums">
					{priceText}
				</span>
			</div>
			<div className="pointer-events-none relative z-[1] min-w-0 text-right">
				<span className={cn(changeClass, "whitespace-nowrap text-xs")} title={changeText}>
					{changeText}
				</span>
			</div>
			{showDerivativesMetrics ? (
				<div className="pointer-events-none relative z-[1] min-w-0 text-right">
					<div className="flex items-center justify-end gap-1">
						<ArrowsClockwiseIcon className="size-2.5 shrink-0 text-trading-panel-subtle" />
						<span
							className={cn(
								"whitespace-nowrap text-xs font-semibold tabular-nums",
								isSpot || eightHourFunding === null
									? "text-trading-panel-subtle"
									: getMarketValueColorClass(eightHourFunding),
							)}
						>
							{isSpot ? "--" : formatPercent(eightHourFunding, { minimumFractionDigits: 4, signDisplay: "exceptZero" })}
						</span>
					</div>
				</div>
			) : null}
			<div className="pointer-events-none relative z-[1] min-w-0 text-right">
				<span className="whitespace-nowrap text-[13px] text-trading-panel-fg tabular-nums">{volumeText}</span>
			</div>
			{showSpotMarketCap ? (
				<div className="pointer-events-none relative z-[1] min-w-0 text-right">
					<span className="whitespace-nowrap text-[13px] text-trading-panel-fg tabular-nums">{spotMarketCapText}</span>
				</div>
			) : null}
			{showDerivativesMetrics ? (
				<div className="pointer-events-none relative z-[1] min-w-0 text-right">
					<span className="whitespace-nowrap text-[13px] text-trading-panel-fg tabular-nums" title={oiText}>
						{isSpot ? "--" : oiText}
					</span>
				</div>
			) : null}
		</li>
	);
}
