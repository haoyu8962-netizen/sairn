import { getTickerDiscText } from "@/domain/market";

interface Props {
	ticker: string;
	label: string;
}

export function MarketTickerDisc({ ticker, label }: Props) {
	const { text, fontSize } = getTickerDiscText(ticker);
	return (
		<svg viewBox="0 0 56 56" role="img" aria-label={label} className="size-full select-none">
			<circle cx="28" cy="28" r="28" className="fill-market-icon-disc" />
			<text
				x="28"
				y="28"
				dy="0.35em"
				textAnchor="middle"
				fontSize={fontSize}
				direction="ltr"
				className="fill-on-market-icon-disc font-sans font-semibold"
			>
				{text}
			</text>
		</svg>
	);
}
