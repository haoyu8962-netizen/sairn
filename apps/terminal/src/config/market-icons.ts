export type MarketIconPlate = "light" | "dark";

/**
 * HIP-3 markets the icon source has no file for, and the source's file they take: that of another dex's market on the
 * same underlying, listed or not, or of the spot token a perp tracks. Each pair was reviewed by its description, price and annotation; a ticker alone is no evidence
 * (docs/market-icons.md owns the review and the pairs left out).
 */
export const SHARED_HIP3_ICON_MARKETS: ReadonlyMap<string, string> = new Map([
	["io:AAPL", "xyz:AAPL"],
	["io:AMD", "xyz:AMD"],
	["io:ANDURIL", "xyz:ANDURIL"],
	["io:CRCL", "xyz:CRCL"],
	["io:DRAM", "xyz:DRAM"],
	["io:EWY", "xyz:EWY"],
	["io:GOOGL", "xyz:GOOGL"],
	["io:INTC", "xyz:INTC"],
	["io:KLSH", "xyz:KALSHI"],
	["io:KRAK", "xyz:KRAKEN"],
	["io:META", "xyz:META"],
	["io:MSFT", "xyz:MSFT"],
	["io:MU", "xyz:MU"],
	["io:NVDA", "xyz:NVDA"],
	["io:POLY", "xyz:POLY"],
	["io:SKHX", "xyz:SKHX"],
	["io:SOXL", "xyz:SOXL"],
	["io:SOXS", "xyz:SOXS"],
	["io:TCNT", "xyz:TENCENT"],
	["io:TSLA", "xyz:TSLA"],
	["io:U", "xyz:U"],
	["para:ANTH", "xyz:ANT"],
	["para:CRWD", "xyz:CRWD"],
	["para:DRV", "DRV_spot"],
	["para:MELI", "xyz:MELI"],
	["para:SMCI", "xyz:SMCI"],
	["para:TREAD", "TREAD_spot"],
	["para:TTWO", "xyz:TTWO"],
	["xyz:AVGO", "para:AVGO"],
	["xyz:COPPER", "flx:COPPER"],
	["xyz:OPENAI", "io:OAI"],
	["xyz:XBI", "vntl:BIOTECH"],
]);

/**
 * Spot tokens and the icon file of the coin or company they wrap, by token id. The id is the only identity a spot
 * token has: anyone can deploy one called `XMR` (docs/market-icons.md).
 */
export const SHARED_SPOT_TOKEN_ICONS: ReadonlyMap<string, string> = new Map([
	["0x5f0c311fab64ce729122ed14d39c7332", "XMR"],
	["0x700beac50c950503f401d218e52014e7", "XMR"],
	["0x8d791fd4abb0e197e0c4a718fddd64d3", "XMR"],
	["0x31df97a61018272e68e73cbb8ddfe9de", "XMR"],
	["0x7624bce759ceb7eb1579fb18839d5fa6", "XRP"],
	["0x0ca8f537b3278090678f07d4d3b1fd98", "CFX"],
	["0x571aa6d5261fb8f28e21a9cdb2e1c646", "WLD"],
	["0xc99926509a189b40651055a15d3be621", "MEGA"],
	["0xc0fe8a28e4fbcfb7c6cb298c8ae0f206", "SPYX_spot"],
	["0xd6fc84b5c7f00265d3e588e9ee51461d", "xyz:SNDK"],
	["0x4df2209d38900d02e1608942cf7700a6", "xyz:SPCX"],
	["0x4706026f1122523ec826f7f5b4c9b1a0", "xyz:TSLA"],
	["0xc7fe8485e778ce51cf9df81a1c84bfea", "xyz:AAPL"],
	["0xaa7154840546392c529f4aaa40fb292b", "xyz:CRCL"],
	["0x8b92defb1901e6be9384d365c4f306a4", "xyz:CRCL"],
	["0xba48f5724be19bf0b127bb4c7fbeb9db", "xyz:GOOGL"],
	["0xec340db435d4d90899e97655cb8e71f5", "xyz:AAPL"],
	["0xf574f3e097a19ad8f184141d669d2514", "BNB"],
	["0xe101753dcfea619a512111d3ae54a592", "xyz:HOOD"],
	["0xd35b9bc1770c7bdda96f65cf0f76d4d5", "xyz:AMZN"],
	["0x555659a2a856d42399cdde096eb998e9", "xyz:META"],
	["0xf5559ee90ac19c61eb6379eb3b3dade8", "xyz:MSFT"],
	["0x92de6e7ea04b168f6acc93d18f3becce", "xyz:ORCL"],
	["0xeba4707b8cce42965026c6863faca7d4", "para:AVGO"],
	["0x5e28c011d22a86d0787301fc8512fb00", "xyz:MU"],
	["0x7d12581c6783aed7cd320d5460077063", "xyz:SPCX"],
]);

/**
 * Markets drawn from a file of this repository, `public/coins/`, while the icon source has none: by market name, or by
 * token id for a spot token. A mark is used only where its owner's published rules do not require permission
 * (docs/market-icons.md lists each answer and where each file comes from).
 */
export const LOCAL_MARKET_ICONS: ReadonlyMap<string, string> = new Map([
	["io:NVDL", "nvdl.svg"],
	["mkts:BVIV", "bviv.svg"],
	["io:PRL", "pearl.webp"],
	["io:UVXY", "uvxy.svg"],
	["para:10Y", "us10y.svg"],
	["para:2Y", "us2y.svg"],
	["para:30Y", "us30y.svg"],
	["para:GDX", "gdx.svg"],
	["para:IGV", "igv.svg"],
	["para:SMH", "smh.svg"],
	["xyz:ARM", "arm.svg"],
	["xyz:BE", "bloom-energy.svg"],
	["xyz:BIRD", "smartbird.webp"],
	["xyz:BOT", "bot.svg"],
	["xyz:EWT", "ewt.svg"],
	["xyz:GIGADEV", "giga.svg"],
	["xyz:KSTR", "kstr.svg"],
	["xyz:MRNA", "mrna.svg"],
	["xyz:NATGAS", "natural-gas.svg"],
	["xyz:PURRDAT", "purr.svg"],
	["xyz:QCOM", "qcom.svg"],
	["xyz:URNM", "urnm.svg"],
	["PEOPLE", "constitutiondao.webp"],
	["0x5b56ac883c628df1fe24d463b3ac82ac", "heyanon.webp"],
	["0xc196d2b7598991bd0425fc959bc1a40f", "hybridge.webp"],
	["0x0a036982bc089f1f9da1a664a698948d", "hyperwave.webp"],
	["0xa2fbfbcf015a5f5d766bf3b469063be8", "hybra.webp"],
	["0x1ea14af5f4e13431ceda398ec7823441", "kite.webp"],
	["0x3bd699153fef2806ffe90f3175d916db", "kittenswap.webp"],
	["0xc263817e2b4140ee3f6d94e036bcf4a7", "usduc.webp"],
	["0x772eafcad4949799f23ad7098081094e", "lisk.svg"],
	["0xe839668425f85cc7d6ed2fb1edee3e88", "mog.webp"],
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
