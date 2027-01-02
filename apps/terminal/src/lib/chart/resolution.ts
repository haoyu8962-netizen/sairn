import type { CandleSnapshotParameters } from "@nktkas/hyperliquid";
import type { ResolutionString } from "@/types/charting_library";

export type CandleInterval = CandleSnapshotParameters["interval"];

export interface ResolutionConfig {
	candleInterval: CandleInterval;
	barMs: number;
}

export const RESOLUTIONS: Record<string, ResolutionConfig> = {
	"1": { candleInterval: "1m", barMs: 60_000 },
	"3": { candleInterval: "3m", barMs: 3 * 60_000 },
	"5": { candleInterval: "5m", barMs: 5 * 60_000 },
	"15": { candleInterval: "15m", barMs: 15 * 60_000 },
	"30": { candleInterval: "30m", barMs: 30 * 60_000 },
	"60": { candleInterval: "1h", barMs: 3_600_000 },
	"120": { candleInterval: "2h", barMs: 2 * 3_600_000 },
	"240": { candleInterval: "4h", barMs: 4 * 3_600_000 },
	"480": { candleInterval: "8h", barMs: 8 * 3_600_000 },
	"720": { candleInterval: "12h", barMs: 12 * 3_600_000 },
	"1D": { candleInterval: "1d", barMs: 86_400_000 },
};

const DAILY_SOURCE_RESOLUTIONS = new Set(["D", "1D", "W", "1W", "M", "1M"]);

/**
 * The resolution TradingView requests from the datafeed while a chart shows `resolution`. The
 * datafeed declares `has_weekly_and_monthly: false`, so the library loads daily bars for weekly and
 * monthly charts and builds those bars itself.
 */
export function getDatafeedRequestResolution(resolution: string): string {
	return DAILY_SOURCE_RESOLUTIONS.has(resolution) ? "1D" : resolution;
}

export function resolutionToInterval(resolution: ResolutionString): CandleInterval | undefined {
	return RESOLUTIONS[resolution as string]?.candleInterval;
}

export function resolutionToBarMs(resolution: ResolutionString): number | undefined {
	return RESOLUTIONS[resolution as string]?.barMs;
}
