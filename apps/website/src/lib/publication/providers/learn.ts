// Articles and terms (shared contract §3, §4; work package C): every file under src/content/learn/ and
// src/content/glossary/, in every language, with its eligibility (facts tables, value fingerprints, English source),
// plus the two directory pages /learn/ and /glossary/. The checks are in src/lib/learn/pages.ts; this provider only
// reads the collections, so it runs inside the Astro build alone. The fixture files are reported by learn-fixtures.ts.

import { contentKeys, contentReport } from "../../learn/collections.ts";
import { catalogDeclarations } from "../../learn/catalog.ts";
import { staleWarnings } from "../../learn/pages.ts";
import type { PageProvider } from "../types.ts";

export const provider: PageProvider = {
	id: "learn",
	pages: async (context) => {
		const report = await contentReport("real", context.now);
		for (const warning of report.warnings) console.warn(`[learn] ${warning}`);
		return report.pages;
	},
	derived: async () => catalogDeclarations(await contentKeys()),
	onResolved: async (publication, context) => {
		const report = await contentReport("real", context.now);
		// The fingerprints of the resolved pages count only the related titles the pages show (C important 1, round 2).
		report.settleFingerprints(publication, "learn");
		const keys = new Set(report.pages.map((page) => page.key));
		for (const warning of staleWarnings(publication, keys, context.now)) console.warn(`[learn] ${warning}`);
	},
};
