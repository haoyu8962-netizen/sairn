// Market registry (shared contract §11): every contract that may get a market page, with the name and referent read
// from the deployer's documentation (or, for main-dex perps, the asset name, as FEATURED_MARKETS writes it), the
// date it was read and the batch it belongs to. Batch 1 is FEATURED_MARKETS, reused as it is; this file only adds
// what the featured config does not carry (the referent and the date it was read). Batch 2 is the candidate list
// of work package G, limited to the contracts whose name and referent the listed documentation states.
//
// `unit` and `settlement` are written only where the deployer's page states them, and without the referent's name,
// so two contracts with the same arrangement compare equal in the single-page condition (src/lib/markets/catalog.ts).
// A field without a source is left out and the page does not show it. Not registered from the batch 2 candidates
// (see docs/work-memory/sessions/2026-11-29-website-market-pages.md): xyz:SOXL (the fund's name carries a leverage multiple, R5), io:TCNT and
// io:XIAOMI (the deployer's page gives only an exchange code, no company name).

import type { LocaleCode } from "../i18n/locales.ts";
import { FEATURED_MARKETS } from "./featured-markets.ts";

export interface MarketRegistryEntry {
	coin: string;
	/** English name of the underlying, as the deployer writes it. */
	name: string;
	/** What the contract references, condensed from the deployer's page. */
	referent: string;
	/** Where the name and referent were read: an https URL, or MAIN_DEX_SOURCE for a main-dex perp. */
	sourceUrl: string;
	/** `YYYY-MM-DD` (UTC). */
	readOn: string;
	/** Quote unit as the deployer states it, without the referent's name. */
	unit?: string;
	/** Settlement arrangement as the deployer states it. */
	settlement?: string;
	/** Where `unit` and `settlement` were read when it is not only `sourceUrl`. */
	termsSourceUrls?: readonly string[];
	termsReadOn?: string;
	/** Common names per locale, only with a source; the English name is used otherwise. */
	localNames?: Partial<Record<LocaleCode, string>>;
	batch: number;
}

/** FEATURED_MARKETS writes this as the name source of a main-dex perp, which has no deployer documentation. */
export const MAIN_DEX_SOURCE = "main-dex perp; no deployer documentation, asset name";

const XYZ_SPECIFICATION_INDEX = "https://docs.trade.xyz/consolidated-resources/specification-index";
const ENTROPY_EQUITY_ASSETS = "https://docs.entropy.io/asset-directory/equity-assets";
const ENTROPY_PRE_IPO_ASSETS = "https://docs.entropy.io/asset-directory/pre-ipo-assets";
const ENTROPY_PRE_IPO_PERPETUALS = "https://docs.entropy.io/market-types/pre-ipo-perpetuals";
const ENTROPY_NO_IPO_RESOLUTION = "https://docs.entropy.io/pre-ipo-perp-mechanics/no-ipo-resolution";
const READ_ON = "2026-11-28";

const USD_PER_SHARE = "US dollars per share";
const USD_PER_TROY_OUNCE = "US dollars per troy ounce";
const KRW_CONVERTED = "US dollars per share, converted from the KRW share price at the prevailing USD/KRW rate";
const JPY_CONVERTED = "US dollars per share, converted from the JPY share price at the prevailing USD/JPY rate";
const INDEX_CASH_SETTLED = "Index-point profit and loss is cash-settled in USDC";

interface FeaturedSupplement {
	referent: string;
	readOn: string;
	/** Replaces the featured name source when the deployer has since moved the market to another page. */
	sourceUrl?: string;
	unit?: string;
	settlement?: string;
	termsSourceUrls?: readonly string[];
	termsReadOn?: string;
}

// io:ANTH: on 2026-11-28 EntropyIO lists ANTH among its equity assets as a post-transition pre-IPO market quoted on
// the share price with a multiplier, while the exchange still classifies it as preipo. Its unit and settlement are
// left out until a reviewed commit settles them, so the Pre-IPO page condition (unit and settlement) is not met.
const FEATURED_SUPPLEMENT: Readonly<Record<string, FeaturedSupplement>> = {
	"io:OAI": {
		referent: "OpenAI Group PBC, a private company, before it lists publicly",
		readOn: READ_ON,
		sourceUrl: ENTROPY_PRE_IPO_ASSETS,
		unit: "A price of US$1 stands for US$1 billion of the company's fully diluted implied valuation",
		settlement:
			"If the company has not listed by 2028-09-02, the contract is cash-settled; the deployer may settle it earlier by notice",
		termsSourceUrls: [ENTROPY_PRE_IPO_PERPETUALS, ENTROPY_PRE_IPO_ASSETS, ENTROPY_NO_IPO_RESOLUTION],
		termsReadOn: READ_ON,
	},
	"io:ANTH": { referent: "Anthropic PBC", readOn: READ_ON, sourceUrl: ENTROPY_EQUITY_ASSETS },
	"xyz:SKHX": { referent: "1 SK hynix Inc. common share (KRX: 000660)", readOn: READ_ON, unit: KRW_CONVERTED },
	"xyz:SNDK": {
		referent: "1 share of Sandisk Corporation common stock (Nasdaq: SNDK)",
		readOn: READ_ON,
		unit: USD_PER_SHARE,
	},
	"xyz:XYZ100": {
		referent:
			"XYZ100, an index of 100 of the largest, most actively traded non-financial companies listed on a U.S. stock exchange",
		readOn: READ_ON,
	},
	"xyz:CL": {
		referent: "The USD price of 1 barrel of WTI Light Sweet Crude Oil",
		readOn: READ_ON,
		unit: "US dollars per barrel",
	},
	"xyz:BRENTOIL": {
		referent: "The USD price of 1 barrel of Brent crude oil",
		readOn: READ_ON,
		unit: "US dollars per barrel",
	},
	"xyz:JPY": {
		referent: "The USD/JPY spot exchange rate",
		readOn: READ_ON,
		unit: "Japanese yen per US dollar",
	},
	BTC: { referent: "BTC", readOn: READ_ON },
	ETH: { referent: "ETH", readOn: READ_ON },
};

function featuredEntries(): MarketRegistryEntry[] {
	return FEATURED_MARKETS.map((market) => {
		const supplement = FEATURED_SUPPLEMENT[market.coin];
		if (!supplement) throw new Error(`market-registry.ts has no referent for featured market ${market.coin}`);
		const { sourceUrl, ...rest } = supplement;
		return { coin: market.coin, name: market.name, sourceUrl: sourceUrl ?? market.nameSource, ...rest, batch: 1 };
	});
}

function xyz(coin: string, name: string, referent: string, unit?: string, settlement?: string): MarketRegistryEntry {
	return {
		coin,
		name,
		referent,
		sourceUrl: XYZ_SPECIFICATION_INDEX,
		readOn: READ_ON,
		...(unit ? { unit } : {}),
		...(settlement ? { settlement } : {}),
		batch: 2,
	};
}

function entropyEquity(coin: string, name: string, referent: string): MarketRegistryEntry {
	return { coin, name, referent, sourceUrl: ENTROPY_EQUITY_ASSETS, readOn: READ_ON, batch: 2 };
}

const BATCH_2: readonly MarketRegistryEntry[] = [
	xyz("xyz:TSM", "TSMC", "1 Taiwan Semiconductor Manufacturing Company Limited ADS (NYSE: TSM), representing 5 common shares (TWSE: 2330)", "US dollars per ADS; 1 ADS represents 5 common shares"),
	xyz("xyz:BABA", "Alibaba", "1 Alibaba Group Holding Limited ADS (NYSE: BABA), representing 8 ordinary shares (HKEX: 9988)", "US dollars per ADS; 1 ADS represents 8 ordinary shares"),
	xyz("xyz:GOOGL", "Alphabet", "1 share of Alphabet Inc. Class A common stock (Nasdaq: GOOGL)", USD_PER_SHARE),
	xyz("xyz:AMZN", "Amazon", "1 share of Amazon.com, Inc. common stock (Nasdaq: AMZN)", USD_PER_SHARE),
	xyz("xyz:AMD", "AMD", "1 share of Advanced Micro Devices, Inc. common stock (Nasdaq: AMD)", USD_PER_SHARE),
	xyz("xyz:AAPL", "Apple", "1 share of Apple Inc. common stock (Nasdaq: AAPL)", USD_PER_SHARE),
	xyz("xyz:CRCL", "Circle", "1 share of Circle Internet Group, Inc. Class A common stock (NYSE: CRCL)", USD_PER_SHARE),
	xyz("xyz:CRWV", "CoreWeave", "1 share of CoreWeave, Inc. Class A common stock (Nasdaq: CRWV)", USD_PER_SHARE),
	xyz("xyz:GME", "GameStop", "1 share of GameStop Corp. Class A common stock (NYSE: GME)", USD_PER_SHARE),
	xyz("xyz:INTC", "Intel", "1 share of Intel Corporation common stock (Nasdaq: INTC)", USD_PER_SHARE),
	xyz("xyz:MRVL", "Marvell", "1 share of Marvell Technology, Inc. common stock (Nasdaq: MRVL)", USD_PER_SHARE),
	xyz("xyz:MU", "Micron", "1 share of Micron Technology, Inc. common stock (Nasdaq: MU)", USD_PER_SHARE),
	xyz("xyz:MSFT", "Microsoft", "1 share of Microsoft Corporation common stock (Nasdaq: MSFT)", USD_PER_SHARE),
	xyz("xyz:MSTR", "Strategy", "1 share of Strategy Inc Class A common stock (Nasdaq: MSTR)", USD_PER_SHARE),
	xyz("xyz:NBIS", "Nebius", "1 Nebius Group N.V. Class A ordinary share (Nasdaq: NBIS)", USD_PER_SHARE),
	xyz("xyz:NVDA", "NVIDIA", "1 share of NVIDIA Corporation common stock (Nasdaq: NVDA)", USD_PER_SHARE),
	xyz("xyz:PLTR", "Palantir", "1 share of Palantir Technologies Inc. Class A common stock (Nasdaq: PLTR)", USD_PER_SHARE),
	xyz("xyz:SPCX", "SpaceX", "1 share of Space Exploration Technologies Corp. Class A common stock (Nasdaq: SPCX)", USD_PER_SHARE),
	xyz("xyz:TSLA", "Tesla", "1 share of Tesla, Inc. common stock (Nasdaq: TSLA)", USD_PER_SHARE),
	xyz("xyz:HYUNDAI", "Hyundai Motor", "1 Hyundai Motor Company common share (KRX: 005380)", KRW_CONVERTED),
	xyz("xyz:SMSN", "Samsung Electronics", "1 Samsung Electronics Co., Ltd. common share (KRX: 005930)", KRW_CONVERTED),
	xyz("xyz:KIOXIA", "Kioxia", "1 Kioxia Holdings Corporation ordinary share (TSE: 285A)", JPY_CONVERTED),
	xyz("xyz:SOFTBANK", "SoftBank Group", "1 SoftBank Group Corp. ordinary share (TSE: 9984)", JPY_CONVERTED),
	xyz("xyz:SP500", "S&P 500", "The S&P 500 Index, a benchmark of 500 leading publicly traded U.S. companies"),
	xyz("xyz:KR200", "Korea 200", "The native KRW level of the Korea 200, an index of 200 leading South Korean equities", "Index points in KRW, with no FX conversion", INDEX_CASH_SETTLED),
	xyz("xyz:NIFTY", "NIFTY 50", "The native INR level of the NIFTY 50, an index of 50 leading Indian equities", "Index points in INR, with no FX conversion", INDEX_CASH_SETTLED),
	xyz("xyz:JP225", "Japan 225", "The native JPY level of the Japan 225, a price-weighted index of 225 leading Japanese equities", "Index points in JPY, with no FX conversion", INDEX_CASH_SETTLED),
	xyz("xyz:GOLD", "Gold", "The USD spot price of 1 troy ounce of gold (XAU/USD)", USD_PER_TROY_OUNCE),
	xyz("xyz:SILVER", "Silver", "The USD spot price of 1 troy ounce of silver (XAG/USD)", USD_PER_TROY_OUNCE),
	xyz("xyz:PLATINUM", "Platinum", "The USD spot price of 1 troy ounce of platinum (XPT/USD)", USD_PER_TROY_OUNCE),
	xyz("xyz:PALLADIUM", "Palladium", "The USD spot price of 1 troy ounce of palladium (XPD/USD)", USD_PER_TROY_OUNCE),
	xyz("xyz:COPPER", "Copper", "The USD price of 1 pound of high-grade copper", "US dollars per pound"),
	xyz("xyz:NATGAS", "Natural gas", "The USD price of 1 MMBtu of Henry Hub natural gas", "US dollars per MMBtu"),
	xyz("xyz:EUR", "EUR/USD", "The EUR/USD spot exchange rate", "US dollars per euro"),
	entropyEquity("io:AAPL", "Apple", "Apple Inc. (reference issuer)"),
	entropyEquity("io:CRCL", "Circle", "Circle Internet Group Inc (reference issuer)"),
	entropyEquity("io:INTC", "Intel", "Intel Corporation (reference issuer)"),
	entropyEquity("io:NBIS", "Nebius", "Nebius Group NV (reference issuer)"),
	entropyEquity("io:NVDA", "NVIDIA", "NVIDIA Corporation (reference issuer)"),
	entropyEquity("io:SNDK", "SanDisk", "SanDisk Corporation (reference issuer)"),
	entropyEquity("io:SKHX", "SK Hynix", "SK Hynix Inc. (reference issuer KRX: 000660)"),
	{ coin: "SOL", name: "Solana", referent: "SOL", sourceUrl: MAIN_DEX_SOURCE, readOn: READ_ON, batch: 2 },
];

/** Batch 1 (FEATURED_MARKETS, in config order), then batch 2, in the order they are compared (catalog.ts). */
export const MARKET_REGISTRY: readonly MarketRegistryEntry[] = [...featuredEntries(), ...BATCH_2];
