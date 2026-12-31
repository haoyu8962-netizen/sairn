import { Avatar } from "@sairn/ui";
import type { ReactNode } from "react";
import {
	BUILDER_DEX_SEPARATOR,
	getIconUrlFromMarketName,
	getLocalIconUrl,
	getMarketIconPlate,
	getSharedIconUrl,
	getSharedSpotIconUrl,
} from "@/domain/market";
import { cn } from "@/lib/cn";
import type { SpotToken, UnifiedMarket } from "@/lib/hyperliquid/markets";
import { getMarketListLabel } from "@/lib/hyperliquid/markets/helper";
import { useMarkets } from "@/lib/hyperliquid/markets/use-markets";
import { MarketTickerDisc } from "./market-ticker-disc";

interface Props {
	coin: string;
	isToken?: boolean;
	iconUrl?: string;
	variant?: "short" | "full";
	subtitle?: ReactNode;
	hideIcon?: boolean;
	hideName?: boolean;
	className?: string;
	iconClassName?: string;
	nameClassName?: string;
	subtitleClassName?: string;
}

function resolveName(
	market: UnifiedMarket | undefined,
	token: SpotToken | undefined,
	coin: string,
	variant: "short" | "full" | undefined,
): string {
	if (market) {
		if (variant === "full") return market.pairName;
		if (variant === "short") return market.shortName;
		return getMarketListLabel(market, coin);
	}
	if (token) return token.displayName;
	return coin;
}

function getBuilderBaseIconUrl(coin: string): string | undefined {
	if (!coin.includes(BUILDER_DEX_SEPARATOR)) return undefined;
	const base = coin.split(BUILDER_DEX_SEPARATOR).pop();
	if (!base || base === coin) return undefined;
	return getIconUrlFromMarketName(base, "builderPerp");
}

function uniqueUrls(urls: (string | undefined)[]): string[] {
	return Array.from(new Set(urls.filter((url): url is string => !!url)));
}

function resolveIconUrls(
	market: UnifiedMarket | undefined,
	token: SpotToken | undefined,
	coin: string,
	iconUrlOverride: string | undefined,
): string[] {
	const namespacedBuilderIcon = coin.includes(BUILDER_DEX_SEPARATOR)
		? getIconUrlFromMarketName(coin, "builderPerp")
		: undefined;
	const marketName = market?.name ?? coin;
	const spotToken = market?.kind === "spot" ? market.tokensInfo[0] : token;
	return uniqueUrls([
		iconUrlOverride,
		market?.iconUrl,
		token?.iconUrl,
		namespacedBuilderIcon,
		getSharedIconUrl(marketName),
		spotToken && getSharedSpotIconUrl(spotToken.tokenId),
		getLocalIconUrl(spotToken?.tokenId ?? marketName),
		getBuilderBaseIconUrl(marketName),
	]);
}

const ICON_PLATE_CLASS = {
	light: "bg-market-icon-plate-light",
	dark: "bg-market-icon-plate-dark",
} as const;

function getIconPlateClass(iconUrl: string): string | undefined {
	const plate = getMarketIconPlate(iconUrl);
	return plate && ICON_PLATE_CLASS[plate];
}

function getTicker(market: UnifiedMarket | undefined, token: SpotToken | undefined, coin: string): string {
	return market?.shortName ?? token?.displayName ?? coin.slice(coin.indexOf(BUILDER_DEX_SEPARATOR) + 1);
}

export function AssetDisplay({
	coin,
	isToken = false,
	iconUrl: iconUrlOverride,
	variant,
	subtitle,
	hideIcon = false,
	hideName = false,
	className,
	iconClassName,
	nameClassName,
	subtitleClassName,
}: Props) {
	const markets = useMarkets();
	const market = isToken ? undefined : markets.getMarket(coin);
	const token = !market ? markets.getToken(coin) : undefined;

	const showIcon = !hideIcon;
	const showName = !hideName;
	const name = resolveName(market, token, coin, variant);
	const iconUrls = resolveIconUrls(market, token, coin, iconUrlOverride);
	const [iconUrl, ...fallbackIconUrls] = iconUrls;

	const icon = (
		<Avatar
			className={cn("size-4", iconClassName)}
			size="sm"
			src={iconUrl}
			fallbackSrcs={fallbackIconUrls}
			alt={name}
			fallback={<MarketTickerDisc ticker={getTicker(market, token, coin)} label={name} />}
			getImageClassName={getIconPlateClass}
		/>
	);

	if (showIcon && !showName) {
		return (
			<span className={cn("inline-flex shrink-0 items-center justify-center leading-none", className)}>{icon}</span>
		);
	}

	if (!showIcon && showName) {
		return <span className={cn(nameClassName, className)}>{name}</span>;
	}

	if (!showIcon && !showName) {
		return null;
	}

	return (
		<span className={cn("inline-flex min-w-0 items-center gap-1", className)}>
			{icon}
			{subtitle ? (
				<span className="flex min-w-0 flex-col items-start">
					<span className={nameClassName}>{name}</span>
					<span className={subtitleClassName}>{subtitle}</span>
				</span>
			) : (
				<span className={nameClassName}>{name}</span>
			)}
		</span>
	);
}
