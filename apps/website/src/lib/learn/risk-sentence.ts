// Which risk sentence an article prints in its risk disclosure (#trade; content-format §2.2, 2026-12-22). An article
// about perpetual futures prints the perpetuals sentence ("Perpetuals use leverage; …"); an article about a coin, buying
// one or a stablecoin ("What is SOL", "How to buy BTC", "USDT vs USDC") prints the spot sentence, which speaks of price
// swings and the money put in and does not name leverage. The article's optional front matter field `riskSentence`
// picks one; without it an article prints the perpetuals sentence. It only picks the sentence: the risk level of a draft
// is still the content checker's to judge, never declared. Terms and market pages always print the perpetuals sentence.
// The schema, the view, the provider's check that every file of a page picks the same one, and F's checker read this.

export const RISK_SENTENCES = ["perpetuals", "spot"] as const;
export type RiskSentence = (typeof RISK_SENTENCES)[number];
export const DEFAULT_RISK_SENTENCE: RiskSentence = "perpetuals";

/** The `common` dictionary key of each sentence (src/i18n/ui/common/<file>.json). */
export const RISK_SENTENCE_KEYS: Readonly<Record<RiskSentence, string>> = {
	perpetuals: "risk.sentence",
	spot: "risk.spotSentence",
};

export function isRiskSentence(value: unknown): value is RiskSentence {
	return typeof value === "string" && (RISK_SENTENCES as readonly string[]).includes(value);
}

/** The sentence a page prints: its front matter's `riskSentence`, the perpetuals one when there is none (every term). */
export function riskSentenceOf(data: object): RiskSentence {
	const value = "riskSentence" in data ? data.riskSentence : undefined;
	return isRiskSentence(value) ? value : DEFAULT_RISK_SENTENCE;
}

/** The `common` key of the sentence a page prints. */
export function riskSentenceKey(data: object): string {
	return RISK_SENTENCE_KEYS[riskSentenceOf(data)];
}
