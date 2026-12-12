import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio, parseCssColor, resolveCssVariable, textContrastOnFill } from "./harness/color-contrast";

const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TERMINAL_THEME_CSS = readFileSync(resolve(SOURCE_ROOT, "styles.css"), "utf8");
const CTA_SOURCES = ["lib/ui/trading-cta.ts", "components/trade/tradebox/trade-cta-view.tsx"].map((path) => ({
	path,
	source: readFileSync(resolve(SOURCE_ROOT, path), "utf8"),
}));

const THEMES = [":root", ".dark"] as const;
const SURFACES = ["--bg-raised", "--bg-modal"] as const;
const DISABLED_TEXT_FLOOR = 4.5;
const ENABLED_DISABLED_FILL_FLOOR = 3;

const DISABLED_PAIR =
	/(?<![\w-])data-disabled:bg-trading-panel-([\w-]+)-disabled-fill\s+data-disabled:text-trading-panel-([\w-]+)(?=["\s])/g;

function readDisabledPairs() {
	return CTA_SOURCES.flatMap(({ path, source }) =>
		[...source.matchAll(DISABLED_PAIR)].map((match) => ({
			path,
			fill: `--trading-panel-${match[1]}-disabled-fill`,
			text: `--trading-panel-${match[2]}`,
		})),
	);
}

function colorOf(theme: string, variable: string) {
	return parseCssColor(resolveCssVariable([TERMINAL_THEME_CSS], theme, variable));
}

describe("trading CTA disabled contrast contract", () => {
	const pairs = readDisabledPairs();

	it("reads every disabled fill and foreground pair the trading CTAs render", () => {
		expect(pairs.map(({ path, fill, text }) => `${path} ${fill} ${text}`)).toEqual([
			"lib/ui/trading-cta.ts --trading-panel-neutral-disabled-fill --trading-panel-on-disabled",
			"lib/ui/trading-cta.ts --trading-panel-success-disabled-fill --trading-panel-on-disabled",
			"lib/ui/trading-cta.ts --trading-panel-error-disabled-fill --trading-panel-on-disabled",
			"components/trade/tradebox/trade-cta-view.tsx --trading-panel-neutral-disabled-fill --trading-panel-on-disabled",
		]);
		const disabledFills = CTA_SOURCES.flatMap(
			({ source }) => source.match(/(?<![\w-])data-disabled:bg-trading-panel-[\w-]+/g) ?? [],
		);
		expect(disabledFills).toHaveLength(pairs.length);
	});

	for (const theme of THEMES) {
		for (const surface of SURFACES) {
			it(`keeps disabled CTA text at ${DISABLED_TEXT_FLOOR}:1 on its fill in ${theme} over ${surface}`, () => {
				for (const { fill, text } of pairs) {
					const ratio = textContrastOnFill(colorOf(theme, text), colorOf(theme, fill), colorOf(theme, surface));
					expect(ratio, `${theme} ${text} on ${fill} over ${surface}`).toBeGreaterThanOrEqual(DISABLED_TEXT_FLOOR);
				}
			});
		}
	}

	it("never fades a disabled CTA on hover or press: opacity states are guarded by not-data-disabled", () => {
		const tokens = CTA_SOURCES.flatMap(({ path, source }) =>
			(source.match(/[^\s"'`]*opacity-[^\s"'`]*/g) ?? []).map((token) => ({ path, token })),
		);
		const interactive = tokens.filter(({ token }) =>
			/(?:^|:)(?:hover|active|focus|focus-visible|group-hover):/.test(token),
		);
		const unguarded = interactive
			.filter(({ token }) => !token.split(":").includes("not-data-disabled"))
			.map(({ path, token }) => `${path}: ${token}`);
		expect(unguarded).toEqual([]);
		expect(interactive.map(({ token }) => token)).toEqual([
			"hover:not-data-disabled:opacity-90",
			"active:not-data-disabled:opacity-80",
		]);
	});

	it("keeps the light disabled buy and sell fills distinct from their enabled fills", () => {
		const surface = colorOf(":root", "--bg-raised");
		for (const side of ["success", "error"]) {
			const enabled = colorOf(":root", `--trading-panel-${side}-fill`);
			const disabled = colorOf(":root", `--trading-panel-${side}-disabled-fill`);
			expect(contrastRatio(enabled, disabled), side).toBeGreaterThanOrEqual(ENABLED_DISABLED_FILL_FLOOR);
			expect(contrastRatio(disabled, surface), side).toBeLessThan(contrastRatio(enabled, surface));
		}
	});
});
