import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { marketChange, marketExpand, marketGrid, marketQuote } from "@/components/trade/mobile/mobile-market-bar-view";
import {
	MOBILE_COMPACT_NAME_MAX_LENGTH,
	marketName,
	marketSelector,
	shouldHideMobileQuoteSuffix,
} from "@/components/trade/mobile/mobile-token-selector-view";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const TRIGGER_SOURCE = readFileSync(
	resolve(TEST_DIR, "../..", "components/trade/chart/token-selector-trigger.tsx"),
	"utf8",
);
const MOBILE_TRIGGER_SOURCE = readFileSync(
	resolve(TEST_DIR, "../../components/trade/mobile/mobile-token-selector-view.tsx"),
	"utf8",
);
const DESKTOP_TRIGGER_SOURCE = readFileSync(
	resolve(TEST_DIR, "../..", "components/trade/chart/token-selector-trigger-view.tsx"),
	"utf8",
);
const MOBILE_MARKET_BAR_SOURCE = readFileSync(
	resolve(TEST_DIR, "../..", "components/trade/mobile/mobile-market-bar-view.tsx"),
	"utf8",
);

describe("token selector visual contract", () => {
	it("uses the market and metadata pills as the primary toolbar label", () => {
		expect(TRIGGER_SOURCE).toContain('iconClassName="size-7"');
		expect(MOBILE_TRIGGER_SOURCE).toContain("marketName");
		expect(marketName).toContain("whitespace-nowrap text-base leading-5 font-bold");
		expect(MOBILE_TRIGGER_SOURCE).toContain("!isSpot && leverageBadge");
		expect(TRIGGER_SOURCE).toContain("t`Spot`");
		expect(TRIGGER_SOURCE).toContain("t`Perp`");
		expect(MOBILE_TRIGGER_SOURCE).toContain("bg-trading-panel-success-soft text-trading-panel-success");
		expect(TRIGGER_SOURCE).not.toContain("max-w-[34vw]");
		expect(TRIGGER_SOURCE).not.toContain("min-w-[82px]");
	});

	it("lays the trigger and the price out side by side and lets only the name give way", () => {
		expect(MOBILE_TRIGGER_SOURCE).toContain("marketName");
		expect(marketName).toContain("whitespace-nowrap text-base leading-5 font-bold");
		expect(MOBILE_TRIGGER_SOURCE).toContain("marketName");
		expect(marketName).toContain("max-[360px]:text-2sm");
		expect(TRIGGER_SOURCE).not.toContain("max-w-[42vw] truncate");
		expect(TRIGGER_SOURCE).not.toContain("max-[340px]:text-sm");
		expect(MOBILE_MARKET_BAR_SOURCE).toContain("marketGrid");
		expect(marketGrid).toContain("flex min-h-[61px] min-w-0 items-center gap-x-3 px-4 py-2.5");
		expect(marketGrid).not.toContain("grid-cols-2");
		expect(marketQuote).toContain("grow shrink-0");
		expect(marketChange).toContain("w-0 min-w-full");
		expect(marketSelector).toContain("min-w-0");
		expect(marketSelector).not.toContain("shrink-0");
		expect(marketName).toContain("min-w-0 overflow-hidden text-ellipsis");
		expect(MOBILE_MARKET_BAR_SOURCE).toContain("marketQuote");
		expect(marketQuote).toContain("grid-cols-[minmax(0,1fr)_36px]");
		expect(MOBILE_MARKET_BAR_SOURCE).toContain("marketChange");
		expect(marketChange).toContain("whitespace-normal text-2xs leading-[15px] font-semibold");
		expect(MOBILE_MARKET_BAR_SOURCE).toContain("marketExpand");
		expect(marketExpand).toContain("h-[30px] w-9");
	});

	it("drops the -USDC quote only from long main-dex perp names", () => {
		expect(MOBILE_COMPACT_NAME_MAX_LENGTH).toBe(9);
		expect(shouldHideMobileQuoteSuffix("perp", "FARTCOIN-USDC")).toBe(true);
		expect(shouldHideMobileQuoteSuffix("perp", "kPEPE-USDC")).toBe(true);
		expect(shouldHideMobileQuoteSuffix("perp", "HYPE-USDC")).toBe(false);
		expect(shouldHideMobileQuoteSuffix("perp", "BTC-USDC")).toBe(false);
		expect(shouldHideMobileQuoteSuffix("spot", "ANSEM-19/USDC")).toBe(false);
		expect(shouldHideMobileQuoteSuffix("spot", "FARTCOIN-USDC")).toBe(false);
		expect(shouldHideMobileQuoteSuffix("builderPerp", "XYZ100-USDC")).toBe(false);
		expect(shouldHideMobileQuoteSuffix("perp", "FARTCOIN-USDH")).toBe(false);
		expect(shouldHideMobileQuoteSuffix(undefined, "FARTCOIN-USDC")).toBe(false);
		expect(shouldHideMobileQuoteSuffix("perp", null)).toBe(false);
		expect(MOBILE_TRIGGER_SOURCE).toContain('hideQuoteSuffix && "sr-only"');
		expect(MOBILE_TRIGGER_SOURCE).toContain("title={pairName ?? undefined}");
		expect(TRIGGER_SOURCE).toContain("shouldHideMobileQuoteSuffix(selectedMarket?.kind");
	});

	it("keeps every trigger state visible without changing selector behavior", () => {
		expect(DESKTOP_TRIGGER_SOURCE).toContain("inline-flex h-9");
		expect(DESKTOP_TRIGGER_SOURCE).toContain("hover:bg-trading-panel-hover");
		expect(DESKTOP_TRIGGER_SOURCE).toContain("active:bg-fill-press");
		expect(DESKTOP_TRIGGER_SOURCE).toContain("aria-expanded:bg-trading-panel-hover");
		expect(DESKTOP_TRIGGER_SOURCE).toContain("focus-visible:ring-stroke-focus");
		expect(DESKTOP_TRIGGER_SOURCE).toContain('open && "rotate-180"');
	});
});
