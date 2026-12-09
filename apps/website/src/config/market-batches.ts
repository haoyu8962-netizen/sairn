// Which batch of the market registry is open for which locale (shared contract §11), with the date and the basis
// of every opening. Batches only open (contract §3): an opening is never removed once a page of that batch has been
// published in that locale; the page registry fails the build and the plan when a published page's batch is closed.
// To take a page down use the withdrawal list instead. Steps to open the next batch: docs/work-memory/sessions/2026-11-29-website-market-pages.md.

import type { LocaleCode } from "../i18n/locales.ts";

export interface BatchOpening {
	locales: readonly LocaleCode[];
	/** `YYYY-MM-DD` (UTC): the batch counts as open for these locales from this date. */
	on: string;
	/** Why the batch opened: the release condition it met, or the plan section that opens it. */
	basis: string;
}

export interface MarketBatch {
	batch: number;
	/** Which registry entries the batch holds. */
	scope: string;
	openings: readonly BatchOpening[];
}

export const MARKET_BATCHES: readonly MarketBatch[] = [
	{
		batch: 1,
		scope: "FEATURED_MARKETS (src/config/featured-markets.ts)",
		openings: [
			{
				locales: ["en"],
				on: "2026-11-28",
				basis:
					"Content production plan §4.2: batch 1 is released from day 1. English only: the other locales open with the reviewed translations of the markets dictionary.",
			},
		],
	},
	{
		batch: 2,
		scope: "Work package G's candidate list (editorial/market-candidates.json of the research repository) as registered",
		openings: [],
	},
];
