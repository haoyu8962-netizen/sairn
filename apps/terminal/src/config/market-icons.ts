export type MarketIconPlate = "light" | "dark";

/**
 * HIP-3 markets the icon source has no file for, and the market whose icon they take: another dex's market on the
 * same underlying, listed or not. Each pair was reviewed by its description, price and annotation; a ticker alone is no evidence
 * (docs/market-icons.md owns the review and the pairs left out).
 */
export const SHARED_HIP3_ICON_MARKETS: ReadonlyMap<string, string> = new Map([
	["io:AAPL", "xyz:AAPL"],
	["io:AMD", "xyz:AMD"],
	["io:CRCL", "xyz:CRCL"],
	["io:DRAM", "xyz:DRAM"],
	["io:EWY", "xyz:EWY"],
	["io:GOOGL", "xyz:GOOGL"],
	["io:INTC", "xyz:INTC"],
	["io:META", "xyz:META"],
	["io:MSFT", "xyz:MSFT"],
	["io:MU", "xyz:MU"],
	["io:NVDA", "xyz:NVDA"],
	["io:SKHX", "xyz:SKHX"],
	["io:SOXL", "xyz:SOXL"],
	["io:SOXS", "xyz:SOXS"],
	["io:TSLA", "xyz:TSLA"],
	["para:ANTH", "xyz:ANT"],
	["para:CRWD", "xyz:CRWD"],
	["para:SMCI", "xyz:SMCI"],
	["para:TTWO", "xyz:TTWO"],
	["xyz:AVGO", "para:AVGO"],
	["xyz:COPPER", "flx:COPPER"],
	["xyz:OPENAI", "io:OAI"],
	["xyz:XBI", "vntl:BIOTECH"],
]);

const LIGHT_PLATE_ICONS = [
	"2Z",
	"2Z_spot",
	"ADA",
	"AR",
	"ATEHUN_spot",
	"BIGTIME",
	"CFX",
	"DEPIN_spot",
	"DYM",
	"ETC",
	"ETH",
	"ETH_spot",
	"FUND_spot",
	"GALA",
	"HWTR_spot",
	"MEGA",
	"NEAR",
	"ONDO",
	"UNIBOT",
	"WLD",
	"XLM",
	"XRP",
	"hyna:ETH",
	"hyna:XRP",
	"io:ANTH",
	"xyz:AMZN",
];

const DARK_PLATE_ICONS = [
	"AXL_spot",
	"GAS",
	"IO",
	"LAUNCH_spot",
	"LIQD_spot",
	"NTRN",
	"PIP_spot",
	"QUANT_spot",
	"S",
	"SAGA",
	"SOPH",
	"STABLE",
	"STABLE_spot",
	"STAR_spot",
	"XPL",
	"XPL_spot",
];

/** Icon files drawn on a plate because their mark is transparent artwork, as the official terminal does. */
export const MARKET_ICON_PLATES: ReadonlyMap<string, MarketIconPlate> = new Map([
	...LIGHT_PLATE_ICONS.map((icon) => [icon, "light"] as const),
	...DARK_PLATE_ICONS.map((icon) => [icon, "dark"] as const),
]);
