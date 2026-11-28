// Faults the fixture build can inject into the sitemap, so tests can show that each one fails the build (work
// package B acceptance 4). Read only while the fixture switch is on (WEBSITE_FIXTURES=1); the release script and CI
// never set either variable. WEBSITE_FIXTURE_SITEMAP_FAULT names one fault:
//
//   off-domain  an entry on another host
//   duplicate   an entry listed twice
//   too-many    one more English entry than a file may hold
//   too-large   English entries under the count limit whose file exceeds the byte limit

import type { SitemapEntry } from "./sitemap.ts";
import { MAX_SITEMAP_BYTES, MAX_SITEMAP_ENTRIES } from "./sitemap.ts";

type Env = Readonly<Record<string, string | undefined>>;

export const SITEMAP_FAULTS = ["off-domain", "duplicate", "too-many", "too-large"] as const;
export type SitemapFault = (typeof SITEMAP_FAULTS)[number];

/** The fault to inject, `null` when none; an unknown name throws. Only meaningful with the fixture switch on. */
export function sitemapFault(env: Env = process.env): SitemapFault | null {
	const value = env.WEBSITE_FIXTURE_SITEMAP_FAULT;
	if (value === undefined || value === "") return null;
	if (!(SITEMAP_FAULTS as readonly string[]).includes(value)) {
		throw new Error(`WEBSITE_FIXTURE_SITEMAP_FAULT="${value}" is not one of ${SITEMAP_FAULTS.join(", ")}`);
	}
	return value as SitemapFault;
}

/** `entries` with the fault added. The extra URLs are never requested; they only reach the sitemap check. */
export function injectSitemapFault(entries: readonly SitemapEntry[], fault: SitemapFault, siteUrl: string): SitemapEntry[] {
	const origin = new URL(siteUrl).origin;
	const first = entries[0];
	if (!first) throw new Error("sitemap fault: the fixture build has no sitemap entry to start from");
	switch (fault) {
		case "off-domain":
			return [...entries, { locale: "en", loc: "https://fixture-off-domain.invalid/fixture-off-domain/" }];
		case "duplicate":
			return [...entries, { ...first }];
		case "too-many": {
			const english = entries.filter((entry) => entry.locale === "en").length;
			const filler = Array.from({ length: MAX_SITEMAP_ENTRIES + 1 - english }, (_, index) => ({
				locale: "en" as const,
				loc: `${origin}/fixture-filler-${index}/`,
			}));
			return [...entries, ...filler];
		}
		case "too-large": {
			// 44,000 URLs of about 1,250 bytes each: under the count limit, over 50 MB.
			const count = 44_000;
			const padding = "x".repeat(Math.ceil(MAX_SITEMAP_BYTES / count));
			const filler = Array.from({ length: count }, (_, index) => ({
				locale: "en" as const,
				loc: `${origin}/fixture-${padding}-${index}/`,
			}));
			return [...entries, ...filler];
		}
	}
}
