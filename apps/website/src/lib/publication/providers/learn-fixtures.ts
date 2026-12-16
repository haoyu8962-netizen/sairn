// The fixture articles and terms of work package C (tests/fixtures/content/), with their ledger. Off unless the fixture
// switch is on (WEBSITE_FIXTURES=1): only then does the content loader read the fixture files at all. Slugs start with
// `fixture-c-`, so they never meet B's fixtures or a real page. The ledger is in src/lib/learn/fixture-ledger.ts; what
// each fixture is for: tests/built/learn-fixture-build.test.mjs.

import { contentReport } from "../../learn/collections.ts";
import { staleWarnings } from "../../learn/pages.ts";
import { LEARN_FIXTURE_LEDGER } from "../../learn/fixture-ledger.ts";
import type { PageProvider } from "../types.ts";

export const provider: PageProvider = {
	id: "learn-fixtures",
	fixture: true,
	ledger: LEARN_FIXTURE_LEDGER,
	pages: async (context) => {
		const report = await contentReport("fixture", context.now);
		for (const warning of report.warnings) console.warn(`[learn fixtures] ${warning}`);
		return report.pages;
	},
	onResolved: async (publication, context) => {
		(await contentReport("fixture", context.now)).settleFingerprints(publication, "learn-fixtures");
		const keys = new Set(Object.keys(LEARN_FIXTURE_LEDGER));
		for (const warning of staleWarnings(publication, keys, context.now)) console.warn(`[learn fixtures] ${warning}`);
	},
};
