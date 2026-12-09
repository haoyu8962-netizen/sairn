// The sitemaps of this build, computed once from getPublication() for the two endpoints under src/pages/.

import { SITE_URL } from "../../config/brand.ts";
import { injectSitemapFault, sitemapFault } from "./fixture-faults.ts";
import { getPublication } from "./site.ts";
import { buildSitemaps, type Sitemaps, sitemapEntries } from "./sitemap.ts";
import { fixturesEnabled } from "./source.ts";

let sitemaps: Promise<Sitemaps> | undefined;

/** The index and the locale files; throws (failing the build) on any problem the sitemap check finds. */
export function getSitemaps(): Promise<Sitemaps> {
	sitemaps ??= (async () => {
		const publication = await getPublication();
		let entries = sitemapEntries(publication, SITE_URL);
		const fault = fixturesEnabled() ? sitemapFault() : null;
		if (fault) entries = injectSitemapFault(entries, fault, SITE_URL);
		return buildSitemaps(entries, SITE_URL);
	})();
	return sitemaps;
}
