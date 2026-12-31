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

/**
 * Spot tokens that wrap a coin the main dex lists, by token id, and that coin. The id is the only identity a spot
 * token has: anyone can deploy one called `XMR` (docs/market-icons.md).
 */
export const SHARED_SPOT_TOKEN_ICONS: ReadonlyMap<string, string> = new Map([
	["0x5f0c311fab64ce729122ed14d39c7332", "XMR"],
	["0x700beac50c950503f401d218e52014e7", "XMR"],
	["0x8d791fd4abb0e197e0c4a718fddd64d3", "XMR"],
	["0x31df97a61018272e68e73cbb8ddfe9de", "XMR"],
	["0x7624bce759ceb7eb1579fb18839d5fa6", "XRP"],
	["0x0ca8f537b3278090678f07d4d3b1fd98", "CFX"],
]);

/**
 * HIP-3 markets drawn from a file of this repository, `public/coins/`, while the icon source has none. A company's own
 * mark is used only where its published rules do not require permission (docs/market-icons.md lists each answer).
 */
export const LOCAL_MARKET_ICONS: ReadonlyMap<string, string> = new Map([
	["io:KLSH", "klsh.svg"],
	["io:KRAK", "krak.svg"],
	["io:NVDL", "nvdl.svg"],
	["io:POLY", "poly.svg"],
	["mkts:BVIV", "bviv.svg"],
	["para:10Y", "us10y.svg"],
	["para:2Y", "us2y.svg"],
	["para:30Y", "us30y.svg"],
	["para:GDX", "gdx.svg"],
	["para:IGV", "igv.svg"],
	["para:SMH", "smh.svg"],
	["xyz:ARM", "arm.svg"],
	["xyz:BE", "bloom-energy.svg"],
	["xyz:BOT", "bot.svg"],
	["xyz:EWT", "ewt.svg"],
	["xyz:GIGADEV", "giga.svg"],
	["xyz:KSTR", "kstr.svg"],
	["xyz:MRNA", "mrna.svg"],
	["xyz:NATGAS", "natural-gas.svg"],
	["xyz:PURRDAT", "purr.svg"],
	["xyz:QCOM", "qcom.svg"],
	["xyz:URNM", "urnm.svg"],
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
