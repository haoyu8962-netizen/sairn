// Pre-IPO units and settlement facts, per coin, each with the page it was read from. A source not re-read
// within 90 days, or a scheduled settlement date that has passed, fails `markets:snapshot` and the home
// page build. A preipo market without PRE_IPO_TERMS shows no price, implied valuation or settlement date.
// Deployer documentation links come from apps/terminal/src/config/hip3-deployers.ts; PRE_IPO_DOCS only
// names a more specific page for a coin that the deployer's general link does not cover.

export interface DeployerSource {
	url: string;
	/** `YYYY-MM-DD` (UTC) on which the page was read. */
	readOn: string;
}

export interface PreIpoTerms {
	coin: string;
	/** Implied company valuation in USD for each 1 USD of the market's price, as an integer string. */
	valuationPerPriceUsd: string;
	unitSource: DeployerSource;
	/** `YYYY-MM-DD`: the market settles on this date if the company has not listed by then. */
	scheduledSettlement: string;
	settlementSource: DeployerSource;
	/** The deployer may settle earlier by giving notice. */
	earlySettlementOnNotice: boolean;
	earlySettlementSource: DeployerSource;
}

const ENTROPY_UNIT: DeployerSource = {
	url: "https://docs.entropy.io/market-types/pre-ipo-perpetuals",
	readOn: "2026-10-25",
};
const ENTROPY_ASSETS: DeployerSource = {
	url: "https://docs.entropy.io/asset-directory/pre-ipo-assets",
	readOn: "2026-10-25",
};
const ENTROPY_NO_IPO_RESOLUTION: DeployerSource = {
	url: "https://docs.entropy.io/pre-ipo-perp-mechanics/no-ipo-resolution",
	readOn: "2026-10-25",
};
const XYZ_PRIVATE_INDEX: DeployerSource = {
	url: "https://docs.trade.xyz/perpetuals/specifications-and-schedules/private-markets-specification-index",
	readOn: "2026-12-27",
};
const XYZ_PRIVATE_MARKETS: DeployerSource = {
	url: "https://docs.trade.xyz/perpetuals/markets/private-market-perpetuals",
	readOn: "2026-12-27",
};

export const PRE_IPO_TERMS: readonly PreIpoTerms[] = [
	{
		coin: "io:OAI",
		valuationPerPriceUsd: "1000000000",
		unitSource: ENTROPY_UNIT,
		scheduledSettlement: "2028-09-02",
		settlementSource: ENTROPY_ASSETS,
		earlySettlementOnNotice: true,
		earlySettlementSource: ENTROPY_NO_IPO_RESOLUTION,
	},
];

export interface PreIpoDocumentation {
	coin: string;
	/** The deployer's page quotes the market per share of the company, not by implied valuation. */
	quotedPerShare: boolean;
	source: DeployerSource;
}

// A deployer that lists a Pre-IPO market on a page other than the general one the terminal links (XYZ's
// Pre-IPO specification index, https://docs.trade.xyz/perpetuals/specifications-and-schedules/pre-ipo-specification-index)
// gets an entry here naming that page and how it quotes the market. When the exchange converts, settles or
// delists such a market, `markets:snapshot --check` fails until this entry and the snapshot are updated in a
// reviewed commit: xyz:JIO converted after its 2026-10-28 listing and was removed on 2026-11-04; xyz:ANT and
// para:ANTH were removed on 2026-11-20, when the exchange already classified them as stocks while XYZ's index
// still showed ANT Live on its anticipated listing date that day; xyz:OURA, which XYZ quoted per share with an
// anticipated listing date of 2026-10-02 and a grace period ending 2026-12-01, was removed on 2026-12-05, when
// the exchange no longer listed it and the snapshot dropped it. io:ANTH, which needed no entry here, was
// reclassified from preipo to stocks on 2026-12-08 and left the Pre-IPO terms above. The seven XYZ and four
// EntropyIO markets below were first in the snapshot of 2026-12-27; each links to the page that states its unit,
// 1 billion USD of company value for each 1 USD of price, not a price per share. On that day XYZ's private
// markets index named only OPENAI and ANDURIL, so its other five link to the page about the market type, and
// EntropyIO's assets page named ANDURIL but not KRAK, KLSH or POLY.
export const PRE_IPO_DOCS: readonly PreIpoDocumentation[] = [
	...["xyz:OPENAI", "xyz:ANDURIL"].map((coin) => ({ coin, quotedPerShare: false, source: XYZ_PRIVATE_INDEX })),
	...["xyz:STRIPE", "xyz:RAMP", "xyz:KALSHI", "xyz:POLY", "xyz:KRAKEN"].map((coin) => ({
		coin,
		quotedPerShare: false,
		source: XYZ_PRIVATE_MARKETS,
	})),
	...["io:ANDURIL", "io:KRAK", "io:KLSH", "io:POLY"].map((coin) => ({ coin, quotedPerShare: false, source: ENTROPY_UNIT })),
];

/**
 * HIP-3 deployer full names by dex, as the exchange's perpDexs list gives them (src/data/market-structure.json
 * `dexes[].fullName`, snapshot of 2026-11-28). The market pages take the name from the snapshot while the dex is
 * listed; this table is the only source of what a migration notice shows for the old contract's deployer (R1: the
 * deployer's full name and the not-reviewed statement), whether or not the snapshot still lists it, and the build
 * fails when a migration's old contract has a deployer this table does not name, even one the snapshot lists (shared
 * contract §2, 2026-11-30). A name here that differs from the snapshot's fails the build too: update both in a
 * reviewed commit. Keep a deployer here after it leaves the snapshot.
 */
export const DEPLOYER_NAMES: Readonly<Record<string, string>> = {
	xyz: "XYZ",
	para: "Paragon",
	mkts: "Markets By Kinetiq",
	io: "EntropyIO",
};
