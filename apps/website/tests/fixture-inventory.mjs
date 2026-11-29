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

/**
 * `"<key> <locale>"` of every page the registry attributes to a fixture provider of B's (`page.fixture`, from the
 * provider's own `fixture: true`), resolved in `mode`. The plan tests pick fixture entries by this set, never by the
 * word "fixture" in a key, which a real article's key may contain (review of 2026-11-29, third round, merge seam).
 */
export async function bFixtureIds(mode = "plan") {
	const publication = await resolvePublication({
		providers: [existingProvider, fixtureProvider, siteFixtureProvider, homeProvider],
		ledger: {},
		mode,
		fixtures: true,
	});
	return new Set(publication.pages.filter((page) => page.fixture).map((page) => `${page.key} ${page.locale}`));
}

/** The entries of a plan (shared contract §7) whose page is in `ids` (bFixtureIds()), in plan order. */
export function fixturePlanEntries(plan, ids) {
	return plan.pages.filter((entry) => ids.has(`${entry.key} ${entry.locale}`));
}
