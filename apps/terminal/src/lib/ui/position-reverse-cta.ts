import type { TradingCtaVariant } from "@/lib/ui/trading-cta";

export type PositionReverseDirection = "long" | "short";

/**
 * A reverse opens the opposite side, so its confirm button takes the colour of the side it opens, as the order
 * buttons and the official terminal do: Buy / Long for a short being reversed, Sell / Short for a long
 * (docs/confirmation-surfaces.md, reverse confirmation).
 */
export function getPositionReverseTargetDirection(current: PositionReverseDirection): PositionReverseDirection {
	return current === "long" ? "short" : "long";
}

export function getPositionReverseCtaVariant(
	current: PositionReverseDirection,
): Extract<TradingCtaVariant, "buy" | "sell"> {
	return getPositionReverseTargetDirection(current) === "long" ? "buy" : "sell";
}
