// Work package D's fixture market pages (src/lib/markets/fixtures.ts), with their ledger records. Runs only with the
// fixture switch on (WEBSITE_FIXTURES=1); every key carries "fixture".

import type { PageProvider } from "../types.ts";
import { createMarketFixtureProvider } from "./markets.ts";

export const provider: PageProvider = createMarketFixtureProvider();
