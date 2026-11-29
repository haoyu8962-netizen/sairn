// The pages work package B's fixture providers report to the registry, in every status, with their derived
// directories: what a build without the fixture switch must not contain (tests/i18n-site-checks.mjs checkNoFixtures).
// Resolved in node from the provider modules, with the fixture switch on and no test case set; C's and D's fixture
// providers read content collections, which only the Astro build can load, so their own tests check their fixtures.

import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { provider as fixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as siteFixtureProvider } from "../src/lib/publication/providers/fixtures-site.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";

/** `[{ key, locale, path, provider }]` of every page a fixture provider of B's reports or declares. */
export async function bFixtureInventory() {
	const publication = await resolvePublication({
		providers: [existingProvider, fixtureProvider, siteFixtureProvider, homeProvider],
		ledger: {},
		mode: "build",
		fixtures: true,
	});
	return publication.pages.filter((page) => page.fixture).map(({ key, locale, path, provider }) => ({ key, locale, path, provider }));
}
