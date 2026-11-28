// Work package D's fixture market pages (src/lib/markets/fixtures.ts), with their ledger records. Runs only with the
// fixture switch on (WEBSITE_FIXTURES=1); every key carries "fixture".

import { FIXTURE_MARKET_LEDGER } from "../../markets/fixtures.ts";
import type { PageProvider } from "../types.ts";
import { marketPages } from "./markets.ts";

export const provider: PageProvider = {
	id: "markets-fixtures",
	fixture: true,
	pages: (context) => marketPages(context, true),
	ledger: FIXTURE_MARKET_LEDGER,
};
