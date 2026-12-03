// Jurisdictions where TRADING is not available. Users from these places can still browse the
// read-only interface — only order placement, agent approval, and deposits/withdrawals are
// blocked. Keep this in sync with "Restricted Persons" in the Terms of Use (§2.2).

// Country-level blocks (ISO 3166-1 alpha-2, uppercase):
//  - US, CN — United States & China, named in Terms §2.2(a).
//  - CU, IR, KP, SY — OFAC comprehensively sanctioned ("embargoed countries"), Terms §2.2(b).
//  - MM — Myanmar, named in Terms §2.2(b).
// JP was removed on 2026-10-24 by operator decision (docs/adr/0042-japan-allowed-trading-region.md).
export const TRADE_RESTRICTED_COUNTRIES: readonly string[] = ["US", "CN", "CU", "IR", "KP", "SY", "MM"];

// Sub-national blocks: country code → restricted ISO 3166-2 region codes (the part after the
// hyphen, the form IPdata's region_code takes). Ontario (CA-ON) is named in Terms §2.2(a); the rest
// of Canada is not restricted. Terms §2.2(b) names Crimea, Donetsk and Luhansk: Crimea is UA-43
// plus Sevastopol (UA-40), the city on the peninsula with its own code; Donetsk (UA-14) and Luhansk
// (UA-09) are blocked as whole oblasts, not only the occupied parts. Keep the codes as strings:
// "09" keeps its leading zero.
// Region location from IP is best effort here (docs/adr/0062-terms-named-myanmar-and-ukraine-regions.md).
// IPdata documents region_code as ISO 3166-2 and returns numeric codes for Ukraine, but no IPdata
// sample shows these four codes or a leading zero. Rules match the country IPdata reports, so a
// network it places in Russia never matches the UA list. A UA answer without a region fails closed
// in ipdata-geo.ts, as a CA answer does, so such visitors see "unable to verify" instead of trading.
export const TRADE_RESTRICTED_REGIONS: Readonly<Record<string, readonly string[]>> = {
	CA: ["ON"],
	UA: ["43", "40", "14", "09"],
};

export interface GeoVerdict {
	/** ISO 3166-1 alpha-2 country code, or null when undetermined. */
	country: string | null;
	/** True when trading must be blocked for this visitor. */
	tradeRestricted: boolean;
	/** True when the visitor appears to use a VPN / proxy / Tor. */
	proxy: boolean;
}

export function isTradeRestricted(country: string | null | undefined, region?: string | null | undefined): boolean {
	if (!country) return false;
	const c = country.toUpperCase();
	if (TRADE_RESTRICTED_COUNTRIES.includes(c)) return true;
	const regions = TRADE_RESTRICTED_REGIONS[c];
	if (regions && region) return regions.includes(region.toUpperCase());
	return false;
}
