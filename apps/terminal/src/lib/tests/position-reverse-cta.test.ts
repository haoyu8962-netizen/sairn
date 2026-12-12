import { describe, expect, it } from "vitest";
import {
	getPositionReverseCtaVariant,
	getPositionReverseTargetDirection,
	type PositionReverseDirection,
} from "@/lib/ui/position-reverse-cta";
import { getTradingCtaClass, getTradingCtaIntent } from "@/lib/ui/trading-cta";

const DIRECTIONS: readonly PositionReverseDirection[] = ["long", "short"];
const BUY_FILL = "bg-trading-panel-success-fill";
const SELL_FILL = "bg-trading-panel-error-fill";

/**
 * docs/confirmation-surfaces.md (reverse confirmation): the confirm button takes the colour of the side the reverse
 * opens, through the order buttons' own variant classes, in both themes (the variant tokens carry the theme).
 */
describe("reverse confirmation button colour", () => {
	it.each(DIRECTIONS)("from %s opens the opposite side and colours the button by it", (current) => {
		const target = getPositionReverseTargetDirection(current);
		const variant = getPositionReverseCtaVariant(current);
		const classes = getTradingCtaClass(variant).split(/\s+/);

		expect(target).not.toBe(current);
		expect(variant).toBe(target === "long" ? "buy" : "sell");
		expect(classes).toContain(target === "long" ? BUY_FILL : SELL_FILL);
		expect(classes).not.toContain(target === "long" ? SELL_FILL : BUY_FILL);
		expect(classes.some((token) => token.includes("market-close-danger"))).toBe(false);
		expect(getTradingCtaIntent(variant)).toBe(target === "long" ? "neutral" : "error");
	});

	it("is an involution over every direction: reversing twice returns the starting side and colour", () => {
		for (const current of DIRECTIONS) {
			const once = getPositionReverseTargetDirection(current);
			expect(getPositionReverseTargetDirection(once)).toBe(current);
			expect(getPositionReverseCtaVariant(once)).toBe(current === "long" ? "buy" : "sell");
		}
	});

	it("uses only theme tokens: every colour class of both variants names a shared trading-panel token", () => {
		for (const current of DIRECTIONS) {
			const colourTokens = getTradingCtaClass(getPositionReverseCtaVariant(current))
				.split(/\s+/)
				.filter((token) => /(?:^|:)(?:bg|text)-/.test(token));
			expect(colourTokens.length).toBeGreaterThan(0);
			for (const token of colourTokens) expect(token).toMatch(/(?:bg|text)-trading-panel-[a-z-]+(?:\/\d+)?$/);
		}
	});
});
