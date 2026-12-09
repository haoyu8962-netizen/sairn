// Quote units and settlement arrangements of the market pages, as codes instead of free text. The market registry
// names a code (and its parameters); the sentence a page shows comes from the `markets` dictionary (`unit.<code>`,
// `settlement.<code>`), so two contracts with the same arrangement always read the same and compare equal in the
// single-page condition, and rewording one contract's unit cannot make it differ from another (catalog.ts). A new
// code is a reviewed change: it needs its sentence in every dictionary, and a sentence that only rewords an existing
// code fails tests/market-catalog.test.mjs.
//
// Pre-IPO contracts have one source for their unit and settlement: PRE_IPO_TERMS and PRE_IPO_DOCS of
// src/config/deployers.ts, the configuration the home page and the build-time freshness checks already read. The
// registry stores no text of its own for them (findCatalogConfigProblems fails a Pre-IPO entry that does).

export const QUOTE_UNIT_CODES = [
	"usd-per-share",
	"usd-per-ads",
	"usd-per-share-converted",
	"index-points",
	"usd-per-troy-ounce",
	"usd-per-barrel",
	"usd-per-pound",
	"usd-per-mmbtu",
	"usd-per-euro",
	"jpy-per-usd",
] as const;
export type QuoteUnitCode = (typeof QUOTE_UNIT_CODES)[number];

/** The parameters each unit code takes: an ISO 4217 code (`currency`) or a share count per ADS (`ratio`). */
export const QUOTE_UNIT_PARAMS: Readonly<Record<QuoteUnitCode, readonly ("currency" | "ratio")[]>> = {
	"usd-per-share": [],
	"usd-per-ads": ["ratio"],
	"usd-per-share-converted": ["currency"],
	"index-points": ["currency"],
	"usd-per-troy-ounce": [],
	"usd-per-barrel": [],
	"usd-per-pound": [],
	"usd-per-mmbtu": [],
	"usd-per-euro": [],
	"jpy-per-usd": [],
};

export interface QuoteUnit {
	code: QuoteUnitCode;
	currency?: string;
	ratio?: number;
}

export const SETTLEMENT_CODES = ["index-pnl-cash-usdc"] as const;
export type SettlementCode = (typeof SETTLEMENT_CODES)[number];

export interface Settlement {
	code: SettlementCode;
}

/** A Pre-IPO contract's unit and settlement as src/config/deployers.ts states them. */
export interface PreIpoMarketTerms {
	/** Implied valuation in USD per 1 USD of price (PRE_IPO_TERMS), or null when the deployer quotes per share. */
	valuationPerPriceUsd: string | null;
	/** PRE_IPO_DOCS: the deployer's page quotes the market per share of the company. */
	quotedPerShare: boolean;
	/** `YYYY-MM-DD`, or null when no settlement date is configured (a market quoted per share). */
	scheduledSettlement: string | null;
	earlySettlementOnNotice: boolean;
	/** The pages the terms were read from, in order, without repeats. */
	sourceUrls: string[];
}

export interface PreIpoTermsInput {
	coin: string;
	valuationPerPriceUsd: string;
	unitSource: { url: string };
	scheduledSettlement: string;
	settlementSource: { url: string };
	earlySettlementOnNotice: boolean;
	earlySettlementSource: { url: string };
}

export interface PreIpoDocsInput {
	coin: string;
	quotedPerShare: boolean;
	source: { url: string };
}

/** The Pre-IPO terms of a coin from the deployers.ts configuration, or null when none is configured. */
export function preIpoTermsOf(
	coin: string,
	terms: readonly PreIpoTermsInput[],
	docs: readonly PreIpoDocsInput[],
): PreIpoMarketTerms | null {
	const valuation = terms.find((entry) => entry.coin === coin);
	const perShare = docs.find((entry) => entry.coin === coin && entry.quotedPerShare);
	if (valuation && perShare) throw new Error(`${coin} has both a valuation unit and a per-share quote; keep one`);
	if (valuation) {
		return {
			valuationPerPriceUsd: valuation.valuationPerPriceUsd,
			quotedPerShare: false,
			scheduledSettlement: valuation.scheduledSettlement,
			earlySettlementOnNotice: valuation.earlySettlementOnNotice,
			sourceUrls: [
				...new Set([valuation.unitSource.url, valuation.settlementSource.url, valuation.earlySettlementSource.url]),
			],
		};
	}
	if (perShare) {
		return {
			valuationPerPriceUsd: null,
			quotedPerShare: true,
			scheduledSettlement: null,
			earlySettlementOnNotice: false,
			sourceUrls: [perShare.source.url],
		};
	}
	return null;
}

/** Problems with a registry unit or settlement: unknown codes, missing or extra parameters. */
export function quoteTermsProblems(coin: string, unit: unknown, settlement: unknown): string[] {
	const problems: string[] = [];
	if (unit !== undefined) {
		const value = unit as Partial<QuoteUnit> | null;
		if (typeof value !== "object" || value === null || !QUOTE_UNIT_CODES.includes(value.code as QuoteUnitCode)) {
			problems.push(`${coin}: unit must name a code of QUOTE_UNIT_CODES (src/lib/markets/terms.ts)`);
		} else {
			const wanted = QUOTE_UNIT_PARAMS[value.code as QuoteUnitCode];
			const given = Object.keys(value).filter((key) => key !== "code");
			for (const key of given) if (!wanted.includes(key as "currency" | "ratio")) problems.push(`${coin}: unit ${value.code} takes no ${key}`);
			if (wanted.includes("currency") && !/^[A-Z]{3}$/.test(value.currency ?? "")) problems.push(`${coin}: unit ${value.code} needs an ISO currency code`);
			const plain = PLAIN_EQUIVALENT[value.code as QuoteUnitCode];
			if (plain && value.currency === plain.currency) {
				problems.push(`${coin}: unit ${value.code} from ${plain.currency} converts nothing; write ${plain.code}`);
			}
			if (wanted.includes("ratio") && !(Number.isInteger(value.ratio) && (value.ratio as number) > 0)) {
				problems.push(`${coin}: unit ${value.code} needs a positive integer ratio`);
			}
		}
	}
	if (settlement !== undefined) {
		const value = settlement as Partial<Settlement> | null;
		if (typeof value !== "object" || value === null || !SETTLEMENT_CODES.includes(value.code as SettlementCode) || Object.keys(value).length !== 1) {
			problems.push(`${coin}: settlement must name a code of SETTLEMENT_CODES (src/lib/markets/terms.ts)`);
		}
	}
	return problems;
}

/**
 * Codes that take a currency and mean the same as a code without one when that currency is the one they convert
 * into: US dollars per share converted from a USD share price is US dollars per share. findCatalogConfigProblems
 * fails such a unit; unitKey compares it as the plain code, so it can never set a contract apart (review of
 * 2026-11-29: xyz:GOOGL written as usd-per-share-converted with USD lost its sameAs: xyz:SNDK).
 */
const PLAIN_EQUIVALENT: Partial<Record<QuoteUnitCode, { currency: string; code: QuoteUnitCode }>> = {
	"usd-per-share-converted": { currency: "USD", code: "usd-per-share" },
};

/** A unit with the conversion that converts nothing written as its plain code. */
export function normalizedUnit(unit: QuoteUnit): QuoteUnit {
	const plain = PLAIN_EQUIVALENT[unit.code];
	return plain && unit.currency === plain.currency ? { code: plain.code } : unit;
}

/** A unit as a stable value for signatures and fingerprints: the normalized code and its parameters, in a fixed order. */
export function unitKey(unit: QuoteUnit | undefined): string | null {
	if (!unit) return null;
	const normalized = normalizedUnit(unit);
	return [normalized.code, normalized.currency ?? "", normalized.ratio ?? ""].join("|");
}

export function settlementKey(settlement: Settlement | undefined): string | null {
	return settlement ? settlement.code : null;
}

export function preIpoTermsKey(terms: PreIpoMarketTerms | null): string | null {
	if (!terms) return null;
	return [terms.valuationPerPriceUsd ?? "", terms.quotedPerShare, terms.scheduledSettlement ?? "", terms.earlySettlementOnNotice].join("|");
}
