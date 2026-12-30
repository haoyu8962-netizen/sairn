import { useLingui } from "@lingui/react/macro";
import { getPositionCloseAllTargetDetails, type PositionCloseAllTarget } from "@/domain/trade/position-close-all";
import { useNumberFormat } from "@/lib/format";
import { useMarkets } from "@/lib/hyperliquid";
import { getPositionMarketName } from "@/lib/trade/position-market-name";

interface Props {
	targets: readonly PositionCloseAllTarget[];
}

export function PositionCloseAllTargets({ targets }: Props) {
	const { formatToken } = useNumberFormat();
	const { t } = useLingui();
	const markets = useMarkets();
	return (
		<ul
			aria-label={t`Positions to close`}
			className="max-h-44 space-y-2 overflow-y-auto text-xs max-[1000px]:scroll-end-line"
		>
			{targets.map((target) => {
				const details = getPositionCloseAllTargetDetails(target);
				const market = markets.getMarket(target.coin);
				const sizeSymbol = market?.shortName ?? target.coin.split(":").pop() ?? target.coin;
				return (
					<li key={target.assetId} className="flex items-start justify-between gap-3">
						<span className="min-w-0 break-all text-market-close-fg" dir="ltr">
							{getPositionMarketName(market, target.coin, target.dex)}
						</span>
						<span className="shrink-0 text-market-close-muted">
							{details.side === "long" ? t`Long` : t`Short`} ·{" "}
							<span dir="ltr">{formatToken(details.size, { decimals: target.szDecimals, symbol: sizeSymbol })}</span>
						</span>
					</li>
				);
			})}
		</ul>
	);
}
