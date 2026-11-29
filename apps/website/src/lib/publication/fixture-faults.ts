// Faults the fixture build can inject into the sitemap, so tests can show that each one fails the build (work
// package B acceptance 4). Read only while the fixture switch is on (WEBSITE_FIXTURES=1); the release script and CI
// never set either variable. WEBSITE_FIXTURE_SITEMAP_FAULT names one fault:
//
//   off-domain  an entry on another host
//   duplicate   an entry listed twice
//   too-many    one more English entry than a file may hold
//   too-large   English entries under the count limit whose file exceeds the byte limit
//
// WEBSITE_FIXTURE_CASE names one more case of the review of 2026-11-29, also read only in a fixture build:
//
//   noindex-conflict       B's fixture route passes <Base noIndex> on learn/fixture-partial (en), which the registry
//                          marks indexable: the build must fail (indexing.ts)
//   nav-without-page-type  B's fixture route passes <Nav locale> without pageType: the build must fail
//                          (terminal-links.ts headerTerminalUrl)
//   noindex-without-key    the same <Base noIndex> on the same page, but without its pageKey, as the existing pages
//                          call Base: the build must still fail, the registry page at the URL decides (second rework,
//                          item 2; indexing.ts governingPage)
//   english-noindex        the fixtures provider reports learn/fixture-partial (en) with indexable: false while its
//                          translations stay indexable: the build succeeds, and no page lists the English version in
//                          its hreflang or x-default (registry.ts alternates)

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

export const FIXTURE_CASES = ["noindex-conflict", "noindex-without-key", "nav-without-page-type", "english-noindex"] as const;
export type FixtureCase = (typeof FIXTURE_CASES)[number];

/** The case to build, `null` when none; an unknown name throws. Read only by B's fixture route and fixture providers. */
export function fixtureCase(env: Env = process.env): FixtureCase | null {
	const value = env.WEBSITE_FIXTURE_CASE;
	if (value === undefined || value === "") return null;
	if (!(FIXTURE_CASES as readonly string[]).includes(value)) {
		throw new Error(`WEBSITE_FIXTURE_CASE="${value}" is not one of ${FIXTURE_CASES.join(", ")}`);
	}
	return value as FixtureCase;
}
