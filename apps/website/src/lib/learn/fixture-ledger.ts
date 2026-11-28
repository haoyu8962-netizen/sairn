// The ledger of work package C's fixture articles and terms (tests/fixtures/content/), carried by the fixture provider
// providers/learn-fixtures.ts. Kept apart from the provider so node tests can read it (the provider imports
// astro:content). Every fixture file has a record here and every record has a file (tests/learn-pairing.test.mjs).

import type { Ledger } from "../publication/types.ts";

const PUBLISHED = "2026-11-20T06:00:00Z";
const REVISED = "2026-11-01T06:00:00Z";
const MODIFIED = "2026-11-25T08:30:00Z";
const HASH = "c0ffee00";

function live(revision: number, extra: Record<string, unknown> = {}) {
	return { publishedAt: PUBLISHED, revision, valuesHash: HASH, modifiedAt: null, ...extra };
}

export const LEARN_FIXTURE_LEDGER: Ledger = {
	"learn/fixture-c-guide": {
		en: live(2, { revisionAt: REVISED, modifiedAt: MODIFIED }),
		ja: live(1),
		de: live(1),
		"zh-Hans": live(1),
	},
	"learn/fixture-c-other": { en: live(1, { revisionAt: PUBLISHED }), ja: live(1) },
	"learn/fixture-c-expired": { en: live(1, { revisionAt: PUBLISHED }), ja: live(1) },
	"learn/fixture-c-value-changed": { en: live(1, { revisionAt: PUBLISHED }) },
	"learn/fixture-c-critical-change": { en: live(3, { revisionAt: REVISED }), ja: live(1), ko: live(1) },
	"learn/fixture-c-withdrawn": { en: live(1, { revisionAt: PUBLISHED, withdrawn: MODIFIED }), es: live(1) },
	"learn/fixture-c-twin": { en: live(1, { revisionAt: PUBLISHED }) },
	"learn/fixture-c-editorial-policy": { en: live(1, { revisionAt: PUBLISHED }), ja: live(1) },
	"glossary/fixture-c-term": {
		en: live(1, { revisionAt: PUBLISHED }),
		ja: live(1),
		"zh-Hans": live(1, { withdrawn: MODIFIED }),
	},
	"glossary/fixture-c-twin": { en: live(1, { revisionAt: PUBLISHED }) },
};
