// The page registry (shared contract §2, §3, §7): provider discovery, status resolution in plan and build mode, the
// derived pages, the plan format and the input checks. Runs on the fixture provider, never on real content.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import test from "node:test";
import { provider as existingProvider } from "../src/lib/publication/providers/existing.ts";
import { FIXTURE_LEDGER, provider as fixtureProvider } from "../src/lib/publication/providers/fixtures.ts";
import { provider as homeProvider } from "../src/lib/publication/providers/home.ts";
import { localePath } from "../src/i18n/locales.ts";
import { distFile, marketSlug } from "../src/lib/publication/paths.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import { providerFiles } from "./publication-providers.mjs";

// Work package B's own providers, imported by name: C's and D's providers may import astro:* modules, which node
// cannot load, and their pages would change the expectations below.
const PROVIDERS = [existingProvider, fixtureProvider, homeProvider];
const resolve = (mode, options = {}) =>
	resolvePublication({ providers: options.providers ?? PROVIDERS, ledger: options.ledger ?? {}, mode, fixtures: options.fixtures ?? true });
const PLAN = await resolve("plan");
const BUILD = await resolve("build");

const LEDGER_TYPES = new Set(["learn", "glossary", "market"]);
const statusOf = (publication, key, locale) => {
	const page = publication.get(key, locale);
	return page ? [page.status, page.reason] : undefined;
};

test("B's providers sit in the providers/ directory with unique ids; site.ts discovers that directory", () => {
	const files = providerFiles().map((file) => basename(file));
	for (const file of ["existing.ts", "fixtures.ts", "home.ts"]) assert.ok(files.includes(file), file);
	assert.equal(new Set(PROVIDERS.map((provider) => provider.id)).size, PROVIDERS.length);
	assert.deepEqual(PROVIDERS.filter((provider) => provider.fixture).map((provider) => provider.id), ["fixtures"]);
	const site = readFileSync(new URL("../src/lib/publication/site.ts", import.meta.url), "utf8");
	assert.match(site, /import\.meta\.glob<\{ provider\?: PageProvider \}>\("\.\/providers\/\*\.ts", \{ eager: true \}\)/);
});

test("with the fixture switch off, the registry knows the existing pages and the language homes only", async () => {
	for (const mode of ["plan", "build"]) {
		const publication = await resolve(mode, { fixtures: false });
		assert.equal(publication.pages.some((page) => page.key.includes("fixture")), false);
		assert.deepEqual(
			publication.generatedPages().map((page) => [page.key, page.locale, page.type, page.indexable]),
			[
				["404", "en", "existing", false],
				["blog", "en", "existing", false],
				["home", "en", "existing", true],
				["privacy", "en", "existing", true],
				["risk", "en", "existing", true],
				["support", "en", "existing", true],
				["terms", "en", "existing", true],
			],
		);
		const homes = publication.pages.filter((page) => page.type === "derived");
		assert.equal(homes.length, 9, "one language home per locale other than English");
		for (const home of homes) {
			assert.deepEqual([home.key, home.status, home.reason, home.hreflangGroup], ["home", "suppressed", "no-children", null]);
		}
		assert.deepEqual(publication.excluded().map((entry) => entry.reason), Array(9).fill("no-children"));
		assert.deepEqual(publication.notices(), []);
	}
});

test("existing pages map to the files Astro writes today, /blog/ covering its subtree", () => {
	const existing = PLAN.pages.filter((page) => page.type === "existing");
	assert.deepEqual(
		existing.map((page) => distFile(page.path)).sort(),
		["404.html", "blog/index.html", "index.html", "privacy/index.html", "risk/index.html", "support/index.html", "terms/index.html"],
	);
	assert.deepEqual(existing.filter((page) => page.subtree).map((page) => page.key), ["blog"]);
	for (const page of existing) assert.deepEqual([page.status, page.generated, page.hreflangGroup], ["live", true, null]);
});

// Expected [status, reason] per page and locale; the two modes differ only where a pending page decides.
const EXPECTED = {
	"learn/fixture-partial": {
		en: ["live", null],
		"zh-Hans": ["live", null],
		es: ["live", null],
		ja: ["pending", null],
		fr: ["suppressed", "stale-critical"],
	},
	"learn/fixture-withdrawn": { en: ["withdrawn", "withdrawn"], "zh-Hans": ["suppressed", "english-unavailable"] },
	"learn/fixture-expired": { en: ["suppressed", "critical-fact-expired"], ko: ["suppressed", "english-unavailable"] },
	"learn/fixture-value-changed": { en: ["suppressed", "value-changed"] },
	"glossary/fixture-term": { en: ["live", null], hi: ["live", null] },
	"markets/fixture-alpha": { en: ["live", null], ja: ["pending", null], "zh-Hant": ["ineligible", "batch-closed"] },
	"markets/fixture-beta": { en: ["ineligible", "market-ineligible"] },
	"markets/fixture-gamma": { en: ["withdrawn", "withdrawn"] },
	"markets/fixture-delta": { en: ["suppressed", "market-missing"] },
	"markets/fixture-old": {
		en: ["notice", null],
		"zh-Hant": ["suppressed", "migration-target-unavailable"],
		fr: ["ineligible", "migration-never-published"],
	},
	// The English old URL is withdrawn, so the ja old URL gets no notice although ALPHA ja is generated in the plan.
	"markets/fixture-retired": { en: ["withdrawn", "withdrawn"], ja: ["suppressed", "english-unavailable"] },
};

test("fixture pages resolve to the statuses of shared contract §3 and §7 in both modes", () => {
	for (const publication of [PLAN, BUILD]) {
		for (const [key, locales] of Object.entries(EXPECTED)) {
			for (const [locale, expected] of Object.entries(locales)) {
				assert.deepEqual(statusOf(publication, key, locale), expected, `${publication.mode}: ${key} ${locale}`);
			}
		}
	}
	// A pending English page counts as available for its translations only in the plan (§3).
	assert.deepEqual(statusOf(PLAN, "glossary/fixture-new-term", "en"), ["pending", null]);
	assert.deepEqual(statusOf(PLAN, "glossary/fixture-new-term", "ar"), ["pending", null]);
	assert.deepEqual(statusOf(BUILD, "glossary/fixture-new-term", "ar"), ["ineligible", "english-unavailable"]);
	// A notice needs its target to be generated in that locale: in the plan ALPHA ja is about to be.
	assert.deepEqual(statusOf(PLAN, "markets/fixture-old", "ja"), ["notice", null]);
	assert.deepEqual(statusOf(BUILD, "markets/fixture-old", "ja"), ["suppressed", "migration-target-unavailable"]);
});

test("the fixtures cover every status and every reason code", () => {
	const statuses = new Set(PLAN.pages.map((page) => page.status));
	assert.deepEqual([...statuses].sort(), ["ineligible", "live", "notice", "pending", "suppressed", "withdrawn"]);
	const reasons = new Set([...PLAN.pages, ...BUILD.pages].map((page) => page.reason).filter(Boolean));
	assert.deepEqual([...reasons].sort(), [
		"batch-closed",
		"critical-fact-expired",
		"english-unavailable",
		"market-ineligible",
		"market-missing",
		"migration-never-published",
		"migration-target-unavailable",
		"no-children",
		"stale-critical",
		"value-changed",
		"withdrawn",
	]);
	assert.deepEqual(FIXTURE_LEDGER["markets/fixture-gamma"], { en: { withdrawn: "2026-11-25T06:00:00Z" } }, "withdrawn-only record");
});

test("when the English page is not generated, every translation is out with it", () => {
	for (const publication of [PLAN, BUILD]) {
		for (const page of publication.pages.filter((entry) => LEDGER_TYPES.has(entry.type) && entry.generated)) {
			assert.ok(publication.isGenerated(page.key, "en"), `${publication.mode}: ${page.key} ${page.locale} without English`);
		}
	}
});

test("generated means live (plus pending in the plan), notices and live derived and existing pages", () => {
	for (const page of BUILD.pages) {
		const expected = ["live", "notice"].includes(page.status);
		assert.equal(page.generated, expected, `build: ${page.key} ${page.locale} ${page.status}`);
	}
	for (const page of PLAN.pages) {
		const expected = ["live", "notice", "pending"].includes(page.status);
		assert.equal(page.generated, expected, `plan: ${page.key} ${page.locale} ${page.status}`);
	}
	assert.equal(BUILD.isGenerated("learn/fixture-partial", "ja"), false);
	assert.equal(PLAN.isGenerated("learn/fixture-partial", "ja"), true);
	assert.deepEqual(BUILD.generatedLocales("learn/fixture-partial"), ["en", "zh-Hans", "es"]);
	assert.deepEqual(PLAN.generatedLocales("learn/fixture-partial"), ["en", "zh-Hans", "ja", "es"]);
	assert.equal(BUILD.isGenerated("learn/unknown", "en"), false);
});

test("derived pages exist where a child will be generated, else no-children; the language homes have no hreflang", () => {
	assert.deepEqual(BUILD.generatedLocales("fixture-learn"), ["en", "zh-Hans", "es"]);
	assert.deepEqual(PLAN.generatedLocales("fixture-learn"), ["en", "zh-Hans", "ja", "es"]);
	assert.deepEqual(PLAN.generatedLocales("fixture-empty"), []);
	assert.deepEqual(statusOf(BUILD, "fixture-learn", "fr"), ["suppressed", "no-children"]);
	assert.equal(BUILD.get("fixture-learn", "zh-Hans").path, "/zh-hans/fixture-learn/");
	assert.equal(BUILD.get("fixture-learn", "zh-Hans").hreflangGroup, "fixture-learn");
	// zh-Hant has only a batch-closed market and a suppressed notice URL; de has no fixture page at all.
	assert.deepEqual(BUILD.generatedLocales("home"), ["en", "zh-Hans", "es", "hi"]);
	assert.deepEqual(PLAN.generatedLocales("home"), ["en", "zh-Hans", "ja", "es", "hi", "ar"]);
	assert.equal(BUILD.get("home", "en").type, "existing");
	assert.equal(BUILD.get("home", "es").type, "derived");
	assert.equal(BUILD.get("home", "es").path, "/es/");
	assert.equal(BUILD.get("home", "es").hreflangGroup, null);
	assert.deepEqual(BUILD.alternates("home", "es"), []);
	for (const publication of [PLAN, BUILD]) {
		assert.deepEqual(
			publication.pages.filter((page) => page.locale === "de" && page.generated),
			[],
			"no page at all in de",
		);
	}
});

test("withdrawn-only markets and notices are never a directory's child", async () => {
	const providers = [
		...PROVIDERS,
		{
			id: "markets-directory",
			fixture: true,
			derived: () => [
				{ key: "fixture-markets", path: "/fixture-markets/", title: "Fixture markets", includes: (page) => page.type === "market" },
			],
		},
	];
	const build = await resolve("build", { providers });
	assert.deepEqual(build.generatedLocales("fixture-markets"), ["en"], "ALPHA en is the one live market");
	const plan = await resolve("plan", { providers });
	assert.deepEqual(plan.generatedLocales("fixture-markets"), ["en", "ja"]);
	const onlyOld = providers.map((provider) =>
		provider.id === "fixtures"
			? { ...provider, pages: () => provider.pages().filter((page) => !page.key.startsWith("markets/fixture-alpha")) }
			: provider,
	);
	const withoutAlpha = await resolve("build", { providers: onlyOld });
	assert.deepEqual(statusOf(withoutAlpha, "markets/fixture-old", "en"), ["suppressed", "migration-target-unavailable"]);
	assert.deepEqual(withoutAlpha.generatedLocales("fixture-markets"), []);
});

test("alternates list the generated pages of the same hreflang group, the page itself included", () => {
	assert.deepEqual(BUILD.alternates("learn/fixture-partial", "es").map((page) => page.locale), ["en", "zh-Hans", "es"]);
	assert.deepEqual(BUILD.alternates("learn/fixture-partial", "fr"), [], "a page that is not generated has no alternates");
	assert.deepEqual(BUILD.alternates("markets/fixture-old", "en"), [], "a notice takes part in no hreflang group");
	assert.deepEqual(BUILD.alternates("404", "en"), []);
});

test("stale marks translations made from an older English revision", () => {
	assert.equal(BUILD.get("learn/fixture-partial", "es").stale, true);
	assert.equal(BUILD.get("learn/fixture-partial", "zh-Hans").stale, false);
	assert.equal(BUILD.get("learn/fixture-partial", "en").stale, false);
	assert.equal(BUILD.get("markets/fixture-alpha", "en").stale, false);
});

test("ledger dates come through on the resolved pages", () => {
	const page = BUILD.get("learn/fixture-partial", "en");
	assert.deepEqual([page.publishedAt, page.modifiedAt], ["2026-11-20T06:00:00Z", "2026-11-25T06:00:00Z"]);
	assert.deepEqual([BUILD.get("learn/fixture-partial", "ja").publishedAt, BUILD.get("home", "es").publishedAt], [null, null]);
});

test("excluded lists ledger pages and derived pages that are not generated, with their reason; notices are separate", () => {
	const excluded = BUILD.excluded();
	for (const entry of excluded) {
		const page = BUILD.get(entry.key, entry.locale);
		assert.equal(page.generated, false);
		assert.ok(page.ledger !== null || page.type === "derived", `${entry.key} ${entry.locale}`);
		assert.equal(entry.reason, page.reason);
	}
	const keys = new Set(excluded.map((entry) => `${entry.key} ${entry.locale}`));
	for (const absent of ["learn/fixture-partial ja", "markets/fixture-beta en", "markets/fixture-alpha zh-Hant", "markets/fixture-old en"]) {
		assert.equal(keys.has(absent), false, `${absent} has no ledger record or is generated`);
	}
	for (const present of [
		"learn/fixture-withdrawn en",
		"markets/fixture-gamma en",
		"markets/fixture-old ja",
		"markets/fixture-retired ja",
		"home de",
		"fixture-empty en",
	]) {
		assert.equal(keys.has(present), true, present);
	}
	assert.deepEqual(BUILD.notices(), [
		{ key: "markets/fixture-old", locale: "en", path: "/markets/fixture-old/", target: "markets/fixture-alpha" },
	]);
	const notice = BUILD.get("markets/fixture-old", "en");
	assert.deepEqual([notice.indexable, notice.generated, notice.hreflangGroup], [false, true, null]);
	assert.equal(BUILD.indexablePages().some((page) => page.status === "notice"), false);
});

test("the plan has the format of shared contract §7", () => {
	const plan = PLAN.plan("abc123");
	assert.deepEqual(Object.keys(plan), ["commit", "pages"]);
	assert.equal(plan.commit, "abc123");
	assert.equal(plan.pages.length, PLAN.pages.length, "every page and locale the registry knows");
	for (const entry of plan.pages) {
		const fields = ["key", "type", "locale", "status", "reason", "indexable"];
		if (LEDGER_TYPES.has(entry.type)) fields.push("revision", "fingerprint");
		if (entry.type === "market") fields.push("coin", "intents");
		if (entry.status === "notice") fields.push("target");
		assert.deepEqual(Object.keys(entry), fields, `${entry.key} ${entry.locale}`);
		assert.ok(["learn", "glossary", "market", "derived", "existing"].includes(entry.type));
		if (entry.type === "market") assert.equal(entry.revision, null);
		assert.equal("answers" in entry, false, "answers go to the published manifest only");
	}
	const find = (key, locale) => plan.pages.find((entry) => entry.key === key && entry.locale === locale);
	assert.deepEqual(find("markets/fixture-alpha", "ja"), {
		key: "markets/fixture-alpha",
		type: "market",
		locale: "ja",
		status: "pending",
		reason: null,
		indexable: true,
		revision: null,
		fingerprint: "0f1e2d3c",
		coin: "fixture:ALPHA",
		intents: ["what_is", "fees"],
	});
	assert.deepEqual(find("markets/fixture-old", "en").target, "markets/fixture-alpha");
	assert.equal(find("markets/fixture-old", "en").indexable, false);
	assert.deepEqual(find("markets/fixture-gamma", "en").status, "withdrawn");
	assert.deepEqual(find("learn/fixture-partial", "en").revision, 2);
	assert.deepEqual(find("home", "de"), {
		key: "home",
		type: "derived",
		locale: "de",
		status: "suppressed",
		reason: "no-children",
		indexable: true,
	});
	assert.deepEqual(find("terms", "en"), { key: "terms", type: "existing", locale: "en", status: "live", reason: null, indexable: true });
	assert.deepEqual(JSON.parse(JSON.stringify(plan)), plan, "plain JSON");
	assert.throws(() => BUILD.plan("abc123"), /plan mode/);
});

test("the plan is deterministic: sorted by key, then by the locale table", async () => {
	const again = await resolve("plan", { providers: [...PROVIDERS].reverse() });
	assert.deepEqual(again.plan(null), PLAN.plan(null));
});

test("statuses do not depend on the order a provider reports its pages in: English first, migrated markets last", async () => {
	// The fixtures list English first; reversed, every translation and every old URL comes before what it depends on.
	const reversed = PROVIDERS.map((provider) =>
		provider.id === "fixtures" ? { ...provider, pages: () => [...provider.pages()].reverse() } : provider,
	);
	for (const mode of ["plan", "build"]) {
		const again = await resolve(mode, { providers: reversed });
		const expected = mode === "plan" ? PLAN : BUILD;
		assert.deepEqual(
			again.pages.map((page) => [page.key, page.locale, page.status, page.reason]),
			expected.pages.map((page) => [page.key, page.locale, page.status, page.reason]),
			mode,
		);
	}
});

test("ledger records no provider reported are listed for the pairing rule", async () => {
	assert.deepEqual(PLAN.unpairedLedgerRecords(), []);
	const extra = await resolve("plan", { ledger: { "learn/orphan": { en: { publishedAt: "2026-11-20T06:00:00Z", revision: 1, valuesHash: "ab" } } } });
	assert.deepEqual(extra.unpairedLedgerRecords(), [{ key: "learn/orphan", locale: "en" }]);
});

function page(overrides = {}) {
	return {
		key: "learn/check",
		type: "learn",
		locale: "en",
		path: "/learn/check/",
		title: "Check",
		indexable: true,
		eligible: true,
		ineligibleReason: null,
		revision: 1,
		translatedFrom: null,
		fingerprint: "ab",
		answers: [],
		hreflangGroup: "learn/check",
		...overrides,
	};
}

function marketPage(overrides = {}) {
	return page({
		key: "markets/xyz-tsm",
		type: "market",
		path: "/markets/xyz-tsm/",
		revision: null,
		coin: "xyz:TSM",
		intents: ["what_is"],
		batchOpen: true,
		hreflangGroup: "markets/xyz-tsm",
		...overrides,
	});
}

const MARKET_RECORD = { publishedAt: "2026-11-20T06:00:00Z", factsHash: "ab", modifiedAt: null };
const resolvePages = (pages, ledger, mode = "build") =>
	resolvePublication({ providers: [{ id: "check", pages: () => pages }], ledger, mode });

async function rejects(pages, message, { derived = [], ledger = {}, providers } = {}) {
	await assert.rejects(
		resolvePublication({ providers: providers ?? [{ id: "check", pages: () => pages, derived: () => derived }], ledger, mode: "build" }),
		message,
	);
}

test("the registry fails the build on invalid pages and declarations", async () => {
	await rejects([page(), page()], /learn\/check en: reported twice/);
	await rejects([page({ path: "/Learn/check/" })], /must be lowercase/);
	await rejects([page({ path: "/learn/check" })], /trailing slash/);
	await rejects([page({ locale: "ja" , translatedFrom: 1})], /must start with \/ja\//);
	await rejects([page({ path: "/ja/learn/check/" })], /English path "\/ja\/learn\/check\/" starts with a locale directory/);
	await rejects([page({ path: "/releases/check/" })], /reserved \/releases\//);
	await rejects([page({ locale: "pt" })], /unknown locale/);
	await rejects([page(), page({ key: "learn/other", hreflangGroup: null })], /path \/learn\/check\/ is also/);
	await rejects([page({ type: "glossary" })], /key does not match type glossary/);
	await rejects([page({ key: "home", type: "existing", path: "/" , eligible: false, ineligibleReason: "market-missing"})], /always eligible/);
	await rejects(
		[page({ key: "terms", type: "existing", path: "/terms.html", revision: null, fingerprint: null, hreflangGroup: null })],
		/trailing slash/,
	);
	await rejects(
		[page({ key: "404", type: "existing", path: "/500.html", revision: null, fingerprint: null, hreflangGroup: null })],
		/trailing slash/,
	);
	await rejects([page({ eligible: false })], /needs an ineligibleReason/);
	await rejects([page({ ineligibleReason: "value-changed" })], /an eligible page has no ineligibleReason/);
	await rejects([page({ eligible: false, ineligibleReason: "english-unavailable" })], /computed by the registry/);
	await rejects([page({ fingerprint: null })], /needs its fingerprint/);
	await rejects([page({ revision: 0 })], /revision must be an integer from 1/);
	await rejects([page({ locale: "ja", path: "/ja/learn/check/" })], /a translation needs translatedFrom/);
	await rejects([page({ translatedFrom: 1 })], /an English page has no translatedFrom/);
	await rejects([page({ coin: "xyz:TSM" })], /for market pages only/);
	await rejects([page({ batchOpen: true })], /batchOpen and migratedTo are for market pages only/);
	await rejects([page({ subtree: true })], /subtree is for existing pages only/);
	await rejects([page({ answers: [{ group: "g", anchor: "Bad_Anchor" }] })], /answer anchor/);
	await rejects([page({ answers: [{ intent: "fees", anchor: "fees" }] })], /\{ intent, anchor \} on markets/);
	await rejects([marketPage({ key: "markets/tsm" })], /key must be markets\/xyz-tsm/);
	await rejects([marketPage({ coin: "Category", key: "markets/category", path: "/markets/category/" })], /slug category is reserved/);
	await rejects([marketPage({ intents: undefined })], /needs its intents/);
	await rejects([marketPage({ coin: undefined })], /needs its coin/);
	await rejects([marketPage({ revision: 1 })], /revision, translatedFrom and sourceLocale are for learn and glossary pages only/);
	await rejects([marketPage({ migratedTo: "learn/x" })], /migratedTo must be a markets\/ key/);
	await rejects([marketPage(), marketPage({ coin: "XYZ-TSM", path: "/markets/xyz-tsm/" })], /reported twice/);
	await rejects([], /derived learn\/x: the key belongs to a ledger type/, {
		derived: [{ key: "learn/x", path: "/learn/x/", title: "x", includes: () => true }],
	});
	await rejects([page()], /path \/learn\/check\/ is also/, {
		derived: [{ key: "learn-index", path: "/learn/check/", title: "x", includes: () => true }],
	});
	await rejects([], /declared twice/, {
		derived: [
			{ key: "idx", path: "/idx/", title: "x", includes: () => true },
			{ key: "idx", path: "/idx2/", title: "x", includes: () => true },
		],
	});
	await rejects([], /provider id "dup" is missing or repeated/, {
		providers: [
			{ id: "dup", pages: () => [] },
			{ id: "dup", pages: () => [] },
		],
	});
	await rejects([], /only fixture providers may carry a ledger/, {
		providers: [{ id: "real", ledger: { "learn/x": {} } }],
	});
});

test("a published market whose batch is closed again fails the build and the plan, whatever reason it reports", async () => {
	const record = MARKET_RECORD;
	// A contract gone from the snapshot reports market-missing; the batch flag decides, not the reason code.
	for (const reason of ["batch-closed", "market-missing", "market-ineligible"]) {
		const closed = marketPage({ eligible: false, ineligibleReason: reason, fingerprint: null, batchOpen: false });
		for (const mode of ["build", "plan"]) {
			await assert.rejects(
				resolvePages([closed], { "markets/xyz-tsm": { en: record } }, mode),
				/was published, but its batch is closed for en/,
				`${reason} ${mode}`,
			);
		}
		const withdrawn = await resolvePages([closed], { "markets/xyz-tsm": { en: { ...record, withdrawn: "2026-11-25T06:00:00Z" } } });
		assert.deepEqual(statusOf(withdrawn, "markets/xyz-tsm", "en"), ["withdrawn", "withdrawn"], reason);
		const never = await resolvePages([closed], {}, "plan");
		assert.deepEqual(statusOf(never, "markets/xyz-tsm", "en"), ["ineligible", reason], `${reason}: never published`);
	}
	// A migrated old URL whose batch is closed again fails the same way.
	const old = marketPage({ eligible: false, ineligibleReason: "market-missing", fingerprint: null, batchOpen: false, migratedTo: "markets/x" });
	await assert.rejects(resolvePages([old], { "markets/xyz-tsm": { en: record } }), /batch is closed/);
	// The flag is required on markets and must agree with eligibility and with batch-closed.
	await rejects([marketPage({ batchOpen: undefined })], /needs batchOpen/);
	await rejects([marketPage({ batchOpen: false })], /batch is not open is not eligible/);
	await rejects([marketPage({ eligible: false, ineligibleReason: "batch-closed", fingerprint: null })], /batch-closed needs batchOpen: false/);
});

test("a migrated old URL follows its English old URL and needs a ledger record (§2)", async () => {
	const target = (locale) => marketPage({ locale, path: localePath(locale, "/markets/xyz-tsm/") });
	const old = (locale, overrides = {}) =>
		marketPage({
			key: "markets/xyz-old",
			coin: "xyz:OLD",
			locale,
			path: localePath(locale, "/markets/xyz-old/"),
			hreflangGroup: "markets/xyz-old",
			eligible: false,
			ineligibleReason: "market-missing",
			fingerprint: null,
			migratedTo: "markets/xyz-tsm",
			...overrides,
		});
	const targetLedger = { en: MARKET_RECORD, ja: MARKET_RECORD };
	const pages = [target("en"), target("ja"), old("en"), old("ja")];
	for (const mode of ["build", "plan"]) {
		// English old URL withdrawn: the ja old URL is out with it, though the ja target is generated.
		const withdrawn = await resolvePages(
			pages,
			{ "markets/xyz-tsm": targetLedger, "markets/xyz-old": { en: { ...MARKET_RECORD, withdrawn: "2026-11-25T06:00:00Z" }, ja: MARKET_RECORD } },
			mode,
		);
		assert.deepEqual(statusOf(withdrawn, "markets/xyz-old", "ja"), ["suppressed", "english-unavailable"], mode);
		// English old URL suppressed (its target is gone in English): the same.
		const englishGone = await resolvePages(
			[target("ja"), old("en"), old("ja")],
			{ "markets/xyz-tsm": { ja: MARKET_RECORD }, "markets/xyz-old": { en: MARKET_RECORD, ja: MARKET_RECORD } },
			mode,
		);
		assert.deepEqual(statusOf(englishGone, "markets/xyz-old", "en"), ["suppressed", "migration-target-unavailable"], mode);
		assert.deepEqual(statusOf(englishGone, "markets/xyz-old", "ja"), ["suppressed", "english-unavailable"], mode);
		// Both old URLs published and both targets generated: two notices.
		const both = await resolvePages(pages, { "markets/xyz-tsm": targetLedger, "markets/xyz-old": targetLedger }, mode);
		assert.deepEqual(both.notices().map((notice) => notice.locale), ["en", "ja"], mode);
		// No ledger record: ineligible with a fixed reason, whatever eligibility the provider reports.
		for (const overrides of [{}, { eligible: true, ineligibleReason: null, fingerprint: "ab" }]) {
			const never = await resolvePages([target("en"), old("en", overrides)], { "markets/xyz-tsm": { en: MARKET_RECORD } }, mode);
			assert.deepEqual(statusOf(never, "markets/xyz-old", "en"), ["ineligible", "migration-never-published"], mode);
		}
	}
	await rejects([old("en", { ineligibleReason: "migration-never-published" })], /migration-never-published is computed by the registry/);
});

test("a market page has one coin and every page keeps the English slug in every locale (§2)", async () => {
	const ja = (overrides = {}) => marketPage({ locale: "ja", path: "/ja/markets/xyz-tsm/", ...overrides });
	// Another contract whose code normalizes to the same slug, reported in another locale.
	await rejects([marketPage(), ja({ coin: "XYZ-TSM" })], /coins xyz:TSM and XYZ-TSM share the slug xyz-tsm/);
	await rejects([marketPage({ locale: "ko", path: "/ko/markets/xyz-tsm/" }), ja({ coin: "xyz_tsm" })], /share the slug xyz-tsm/);
	// A translation under another slug, for a market, an article and a term.
	await rejects([marketPage(), ja({ path: "/ja/markets/other/" })], /path must be \/ja\/markets\/xyz-tsm\//);
	await rejects([page(), page({ locale: "ja", translatedFrom: 1, path: "/ja/learn/other/" })], /path must be \/ja\/learn\/check\//);
	const term = { key: "glossary/term", type: "glossary", hreflangGroup: "glossary/term" };
	await rejects(
		[page({ ...term, path: "/glossary/term/" }), page({ ...term, locale: "ja", translatedFrom: 1, path: "/ja/glossary/other/" })],
		/path must be \/ja\/glossary\/term\//,
	);
	// The English path is the key's too.
	await rejects([page({ path: "/learn/other/" })], /path must be \/learn\/check\//);
	const fine = await resolvePages([marketPage(), ja()], {});
	assert.deepEqual(fine.pages.map((entry) => entry.path), ["/markets/xyz-tsm/", "/ja/markets/xyz-tsm/"]);
});

test("D can declare the deployer comparison page markets/deployers and the category pages", async () => {
	const publication = await resolvePublication({
		providers: [
			{
				id: "check",
				pages: () => [marketPage()],
				derived: () => [
					{ key: "markets/deployers", path: "/markets/deployers/", title: "Deployers", includes: (p) => p.type === "market" },
					{ key: "markets/category/stocks", path: "/markets/category/stocks/", title: "Stocks", includes: (p) => p.type === "market" },
				],
			},
		],
		ledger: { "markets/xyz-tsm": { en: { publishedAt: "2026-11-20T06:00:00Z", factsHash: "ab", modifiedAt: null } } },
		mode: "build",
	});
	assert.deepEqual(publication.generatedLocales("markets/deployers"), ["en"]);
	assert.deepEqual(publication.generatedLocales("markets/category/stocks"), ["en"]);
});

test("a fixture ledger may not shadow a real ledger record", async () => {
	await assert.rejects(
		resolve("build", { ledger: { "learn/fixture-partial": { en: { publishedAt: "2026-11-20T06:00:00Z", revision: 2, valuesHash: "ab" } } } }),
		/appears in two ledgers/,
	);
});

test("marketSlug follows shared contract §2", () => {
	assert.equal(marketSlug("xyz:TSM"), "xyz-tsm");
	assert.equal(marketSlug("BTC"), "btc");
	assert.equal(marketSlug("io:OAI"), "io-oai");
	assert.equal(marketSlug("xyz::A__B"), "xyz-a-b");
	assert.throws(() => marketSlug("::"), /has no slug/);
});

test("onResolved runs after ledger merge with resolved pages, revisionAt and build clock without re-entrancy", async () => {
	const warnings = [];
	const buildNow = new Date("2026-12-15T06:00:00Z");
	const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
	const cProvider = {
		id: "c-learn",
		pages: () => [
			page({ key: "learn/guide", path: "/learn/guide/", revision: 2, hreflangGroup: "learn/guide" }),
			page({ key: "learn/guide", locale: "es", path: "/es/learn/guide/", revision: 1, translatedFrom: 1, hreflangGroup: "learn/guide" }),
		],
		onResolved: (publication, context) => {
			for (const entry of publication.pages) {
				if (!entry.stale) continue;
				const revisionAt = publication.get(entry.key, "en")?.ledger?.revisionAt;
				if (revisionAt && context.now.getTime() - Date.parse(revisionAt) > FOURTEEN_DAYS_MS) {
					warnings.push({ key: entry.key, locale: entry.locale, mode: context.mode, now: context.now.toISOString(), revisionAt });
				}
			}
		},
	};
	const fixtureHookCalls = [];
	const disabledFixture = {
		id: "c-fixture",
		fixture: true,
		onResolved: () => fixtureHookCalls.push("called"),
	};
	const publication = await resolvePublication({
		providers: [cProvider, disabledFixture],
		ledger: {
			"learn/guide": {
				en: { publishedAt: "2026-11-01T00:00:00Z", revision: 2, revisionAt: "2026-11-25T06:00:00Z", valuesHash: "ab", modifiedAt: "2026-11-25T06:00:00Z" },
				es: { publishedAt: "2026-11-01T00:00:00Z", revision: 1, valuesHash: "ab", modifiedAt: null },
			},
		},
		mode: "build",
		now: buildNow,
		fixtures: false,
	});
	assert.equal(publication.get("learn/guide", "es").stale, true);
	assert.deepEqual(warnings, [
		{ key: "learn/guide", locale: "es", mode: "build", now: "2026-12-15T06:00:00.000Z", revisionAt: "2026-11-25T06:00:00Z" },
	]);
	assert.deepEqual(fixtureHookCalls, [], "disabled fixture provider's onResolved must not run");
});

test("an extra fixture provider from C or D coexists without mutating B's fixture entries or fixture-learn", async () => {
	const cFixture = {
		id: "c-fixture-probe",
		fixture: true,
		pages: () => [
			page({ key: "learn/fixture-c-probe", path: "/learn/fixture-c-probe/", hreflangGroup: "learn/fixture-c-probe" }),
			page({ key: "learn/fixture-c-probe", locale: "de", path: "/de/learn/fixture-c-probe/", translatedFrom: 1, hreflangGroup: "learn/fixture-c-probe" }),
		],
	};
	const combined = await resolve("plan", { providers: [...PROVIDERS, cFixture] });
	assert.deepEqual(statusOf(combined, "learn/fixture-c-probe", "de"), ["pending", null]);
	const bKeys = new Set(PLAN.plan(null).pages.filter((e) => e.key.includes("fixture")).map((e) => e.key));
	assert.deepEqual(
		combined.plan(null).pages.filter((e) => bKeys.has(e.key)),
		PLAN.plan(null).pages.filter((e) => bKeys.has(e.key)),
	);
});
