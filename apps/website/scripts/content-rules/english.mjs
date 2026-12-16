// The website's English wording rules (docs/website-plan.md §9), shared by tests/copy-contract.test.mjs, which scans
// every text file under src/, and by scripts/check-content.mjs, which checks drafts, Q&A files and interface
// dictionaries (shared contract §9: one definition, never a copy). Moved here unchanged from copy-contract.test.mjs
// at 53a62b6b; tests/content-rules-move.test.mjs compares every rule with that version, so a change to any pattern,
// flag, reason or order here is a rule change and fails that test until the comparison is updated on purpose.
//
// This file lives outside src/, so the source scan does not read the forbidden words below.

// The repository is private and unlicensed, and the Terms forbid copying or redistributing the
// interface, so the site must not describe it as open, forkable or self-hostable.
export const FORBIDDEN_CLAIMS = [
	{ pattern: /open[\s-]?source/i, reason: "the terminal is not open source" },
	{ pattern: /\bMIT\b/, reason: "the repository has no MIT licence" },
	{ pattern: /\bfork(s|ed|ing)?\b/i, reason: "the Terms forbid copying and modifying the interface" },
	{ pattern: /self[\s-]?host/i, reason: "the terminal is not distributed for self-hosting" },
	{ pattern: /run it yourself/i, reason: "the terminal is not distributed for self-hosting" },
	{ pattern: /public\s+repo/i, reason: "the repository is private" },
	{ pattern: /code is public/i, reason: "the repository is private" },
	{ pattern: /read the client/i, reason: "the client source is not published" },
	{
		pattern: /\b\d+\s*[×x]\s*(max|leverage)|up to \d+\s*[×x]|\b50\s*[×x]/i,
		reason: "Hyperliquid's maximum leverage is per market and changes; do not hard-code a maximum",
	},
	{
		pattern: /builder fee[^.]{0,40}\bevery (order|fill|trade)|every (order|fill|trade)[^.]{0,40}builder fee/i,
		reason: "the builder fee applies to perp orders and spot sells, not TWAP orders or spot buys",
	},
	{
		pattern: /\b1\s*[–-]\s*50\b/,
		reason: "Hyperliquid's maximum leverage is per market and changes; do not hard-code 1–50×",
	},
	{ pattern: /19\+\s*(EVM|chains|networks)/i, reason: "deposits use Circle CCTP from Arbitrum, not 19+ chains" },
	{ pattern: /\bLi\.?Fi\b/i, reason: "the LI.FI route is off by default; deposits use Circle CCTP" },
	{ pattern: /no (accounts|signup|sign-up|email)\b/i, reason: "email sign-in creates an embedded wallet account" },
	{
		pattern: /no backend|no servers/i,
		reason: "region checks, error reports and the leaderboard run on our edge service",
	},
	{
		pattern: /nowhere on our side/i,
		reason: "some data reaches our edge service and providers; see the Privacy Policy",
	},
];

// Product-fact rules of docs/website-plan.md §9, by rule number.
export const PLAN_RULES = [
	{ rule: "R2", pattern: /\bnot (?:a )?securit(?:y|ies)\b/i, reason: "say the contracts are not shares, not a legal classification" },
	{ rule: "R2", pattern: /\binvest(?:s|ing)? in\b/i, reason: "a perpetual is not an investment in the company" },
	{ rule: "R2", pattern: /\bown (?:the|a|shares)\b/i, reason: "these contracts give no ownership" },
	{ rule: "R2", pattern: /\bbuy(?:s|ing)?\s+(?:[\w$.&'-]+\s+){0,2}stocks?\b/i, reason: "no stock is bought" },
	{ rule: "R3", pattern: /\bmarket[\s-]?cap(?:s|italization)?\b/i, reason: "a figure derived from the price is an implied valuation" },
	{ rule: "R5", pattern: /\b(?:full|max|maximum) leverage\b/i, reason: "leverage limits are per market and change" },
	{ rule: "R5", pattern: /\bleverage multiplier\b/i, reason: "call leverage leverage" },
	{ rule: "R5", pattern: /\b(?:same|shared) margin\b/i, reason: "most HIP-3 markets allow isolated margin only" },
	{ rule: "R9", pattern: /\byour (?:own )?keys\b/i, reason: "name the signer for each sign-in method" },
	{ rule: "R9", pattern: /\bsign(?:s|ed|ing)? locally\b/i, reason: "name the signer for each sign-in method" },
	{ rule: "R12", pattern: /\bno[\s-]?KYC\b/i, reason: "card funding goes through a third party's KYC" },
	{ rule: "R12", pattern: /\bVPNs?\b/i, reason: "Terms §2.3 forbid getting around the restrictions; never a selling point" },
	{
		rule: "R12",
		pattern: /\b(?:MetaMask|Coinbase|OKX|Binance|WalletConnect|Rabby|Phantom)\b/i,
		reason: "no exchange or wallet brands",
	},
	{ rule: "R12", pattern: /\bTradingView\b/i, reason: "no chart-library trademark" },
	{ rule: "R12", pattern: /\blive on mainnet\b/i, reason: "no status dot or uptime claim" },
	{
		rule: "R12",
		pattern: /\bguaranteed (?:returns?|profits?|yield|income)\b|\brisk[\s-]?free\b|\bpassive income\b|\bearn up to\b|\b\d+(?:\.\d+)?\s?%\s*(?:APY|APR|yield|returns?)\b/i,
		reason: "no yield, return or profit promises",
	},
	{ rule: "R12", pattern: /\b(?:APY|APR)\b/, reason: "no yield, return or profit promises" },
	{
		rule: "R12",
		pattern: /\b(?:better|faster|cheaper) than (?:the )?(?:official|Hyperliquid)\b/i,
		reason: "no comparison with the official app",
	},
];

// Stylesheets carry transition durations, not latency claims.
export const LATENCY_CLAIM = /\b\d+\s?ms\b/i;

// HIP-3 copy never puts those markets on cross margin (R5): a sentence that names HIP-3 or a deployer must not say
// cross margin. `sentenceBreak` splits a text into sentences.
export const HIP3_CROSS_MARGIN = {
	sentenceBreak: /(?<=[.!?;])\s+/,
	subject: /HIP-3|deployer/i,
	crossMargin: /cross[\s-]?margin/i,
	reason: "most HIP-3 markets allow isolated margin only; keep cross margin out of their sentences",
};

/** The sentences of `text` that name HIP-3 or a deployer and put it on cross margin (R5). */
export function hip3CrossMarginSentences(text) {
	return text
		.split(HIP3_CROSS_MARGIN.sentenceBreak)
		.filter((sentence) => HIP3_CROSS_MARGIN.subject.test(sentence) && HIP3_CROSS_MARGIN.crossMargin.test(sentence));
}

// R10: components and pages never write a dex-prefixed market by hand. KNOWN_DEX_MARKET is built from the snapshot's
// dexes; ANY_DEX_MARKET catches a dex the snapshot does not list yet.
export const ANY_DEX_MARKET = /\b[a-z]{2,8}:[A-Z][A-Z0-9]+\b/;

/** The R10 pattern for the HIP-3 dexes the snapshot lists (`["xyz", "io"]` → `/\b(?:xyz|io):[A-Za-z0-9]/`). */
export function knownDexMarketPattern(dexes) {
	return new RegExp(`\\b(?:${dexes.join("|")}):[A-Za-z0-9]`);
}

/** The R11 brand-literal pattern: every name, the legal entity, the support mailbox and the primary domains. */
export function brandLiteralPattern(brand) {
	const literals = [
		brand.name.lowercase,
		brand.name.display,
		brand.name.legalEntity,
		brand.emails.support,
		...Object.values(brand.domains.primary),
	].map((literal) => literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	return new RegExp(`[\\w.@-]*(?:${literals.join("|")})[\\w.@-]*`, "gi");
}
