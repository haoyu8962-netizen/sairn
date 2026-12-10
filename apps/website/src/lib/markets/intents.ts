// What a market page's template answers (work package D deliverable 6). Each intent is a code of the `intent` field of
// the product lexicon's groups.jsonl, tied to one block and anchor of the page and to the contract classes whose
// template renders that block. The plan reports the intents a page declares for its class; a built page's `answers`
// list only the blocks it actually rendered. A demand group whose intent is not listed here (price_market_data,
// how_to_trade, versus, …) is not answered by the template, even when it names the page's underlying.

export const MARKET_CLASSES = ["main-crypto", "stocks", "preipo", "index-commodity-fx", "other"] as const;
export type MarketClass = (typeof MARKET_CLASSES)[number];

export type MarketBlockId = "overview" | "whatItIs" | "fees" | "howItWorks";

export interface TemplateIntent {
	intent: string;
	anchor: string;
	block: MarketBlockId;
	classes: readonly MarketClass[];
	/** What the block answers, for the delivery notes. */
	answers: string;
}

export const MARKET_TEMPLATE_INTENTS: readonly TemplateIntent[] = [
	{
		intent: "head",
		anchor: "overview",
		block: "overview",
		classes: MARKET_CLASSES,
		answers: "The underlying, the contract code, who deploys it and what kind of contract it is",
	},
	{
		intent: "what_is",
		anchor: "what-it-is",
		block: "whatItIs",
		classes: MARKET_CLASSES,
		answers: "What the contract references and what it is not (not shares, not an IPO allocation where it applies)",
	},
	{
		intent: "fees",
		anchor: "fees",
		block: "fees",
		classes: MARKET_CLASSES,
		answers: "The fee of a 1,000 US dollar order at the base tier, taker and maker, item by item",
	},
	{
		intent: "how_it_works",
		anchor: "how-it-works",
		block: "howItWorks",
		classes: ["stocks", "preipo", "index-commodity-fx"],
		answers: "The quote unit and settlement the deployer states, and who prices the contract while the reference market is closed",
	},
];

/** The intents a page of this class declares in the plan, in template order. */
export function declaredIntents(marketClass: MarketClass): string[] {
	return MARKET_TEMPLATE_INTENTS.filter((entry) => entry.classes.includes(marketClass)).map((entry) => entry.intent);
}
