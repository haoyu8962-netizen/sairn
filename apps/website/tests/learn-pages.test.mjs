// What the learn and glossary provider reports (src/lib/learn/pages.ts) and how the registry resolves it: eligibility
// from the facts tables and value fingerprints, translations against the English revision, the cross-file checks
// that fail the build, the two directory pages and the 14-day stale warning. The schemas run in node too.

import assert from "node:assert/strict";
import test from "node:test";
import { catalogDeclarations } from "../src/lib/learn/catalog.ts";
import { buildContentReport, ContentError, staleWarnings } from "../src/lib/learn/pages.ts";
import { factsSchema, glossaryPointerSchema, glossarySchema, learnSchema, marketQaSchema } from "../src/lib/learn/schema.ts";
import { resolvePublication } from "../src/lib/publication/registry.ts";
import { valuesFingerprint } from "../src/lib/values/fingerprint.ts";
import { TEMPLATE_IDS } from "./learn-template-sources.mjs";

const SNAPSHOT = {
	schemaVersion: 1,
	fetchedAt: "2026-11-28T00:00:00Z",
	source: "test",
	dexes: [{ dex: "", fullName: null, markets: [] }],
};
const VALUES = { snapshot: SNAPSHOT };
const NOW = new Date("2026-12-01T12:00:00Z");
const TAKER = valuesFingerprint(["fee.taker.base"], VALUES).fingerprint;
const FILE = (slug, file, type = "learn") => `src/content/${type}/${slug}/${file}.md`;

const BODY = "Lead paragraph about {{value:fee.taker.base}}.\n\n## Basics {#basics}\n\nText.\n\n## More {#more}\n\nMore text.\n";

function learn(slug, locale, file, overrides = {}, body = BODY) {
	const data = learnSchema.parse({
		id: slug,
		locale,
		title: `Title ${slug} ${locale}`,
		description: "A description.",
		keyPoints: ["One.", "Two.", "Three."],
		revision: 1,
		...(locale === "en" ? {} : { translatedFrom: 1 }),
		rules: [],
		claims: [],
		answers: [{ group: `${slug}.what_is`, anchor: "basics" }],
		related: [],
		nativeReviewed: false,
		...overrides,
	});
	return { id: `${slug}/${file}`, filePath: FILE(slug, file), data, body };
}

function term(slug, locale, file, overrides = {}) {
	const data = glossarySchema.parse({
		id: slug,
		locale,
		title: `Term ${slug}`,
		description: "A definition.",
		revision: 1,
		...(locale === "en" ? {} : { translatedFrom: 1 }),
		rules: [],
		claims: [],
		answers: [],
		related: [],
		nativeReviewed: false,
		...overrides,
	});
	return { id: `${slug}/${file}`, filePath: FILE(slug, file, "glossary"), data, body: "Term is a thing.\n\n## Use {#use}\n\nUsed.\n" };
}

function facts(key, overrides = {}, items = [{ id: "F1", critical: true, validUntil: "2099-12-31" }]) {
	const data = factsSchema.parse({
		key,
		revision: 1,
		criticalChangedInRevision: 1,
		facts: items.map((item) => ({ checkedOn: "2026-01-01", anchors: [], dependsOn: [], ...item })),
		...overrides,
	});
	return { id: key, filePath: `src/content/facts/${key}.json`, data };
}

function report(input) {
	return buildContentReport({ learn: [], glossary: [], facts: [], pointers: [], values: VALUES, now: NOW, scope: "real", templateIds: TEMPLATE_IDS, ...input });
}

function page(result, key, locale) {
	return result.pages.find((entry) => entry.key === key && entry.locale === locale);
}

function failsWith(input, pattern) {
	assert.throws(() => report(input), (error) => error instanceof ContentError && pattern.test(error.message));
}

const LEDGER_RECORD = { publishedAt: "2026-11-20T06:00:00Z", revision: 1, valuesHash: "abcd", modifiedAt: null };

async function publication(result, ledger, mode = "build") {
	const keys = new Set(result.pages.map((entry) => entry.key));
	return resolvePublication({
		providers: [{ id: "learn", pages: () => result.pages, derived: () => catalogDeclarations(keys) }],
		ledger,
		mode,
		now: NOW,
	});
}

test("pages: one per file, with the locale path, revision, translatedFrom, answers and a fingerprint", () => {
	const result = report({
		learn: [learn("guide", "en", "en"), learn("guide", "zh-Hans", "zh-hans")],
		facts: [facts("learn/guide")],
	});
	assert.deepEqual(page(result, "learn/guide", "zh-Hans"), {
		key: "learn/guide",
		type: "learn",
		locale: "zh-Hans",
		path: "/zh-hans/learn/guide/",
		title: "Title guide zh-Hans",
		indexable: true,
		eligible: true,
		ineligibleReason: null,
		revision: 1,
		translatedFrom: 1,
		sourceLocale: "en",
		fingerprint: page(result, "learn/guide", "en").fingerprint,
		answers: [{ group: "guide.what_is", anchor: "basics" }],
		hreflangGroup: "learn/guide",
	});
	assert.match(page(result, "learn/guide", "en").fingerprint, /^[0-9a-f]{64}$/);
	assert.equal(page(result, "learn/guide", "en").translatedFrom, null);
});

test("an expired critical fact suppresses the article in every language; renewing it restores the same dates", async () => {
	const files = [learn("guide", "en", "en"), learn("guide", "ja", "ja")];
	const ledger = { "learn/guide": { en: { ...LEDGER_RECORD, revisionAt: "2026-11-20T06:00:00Z" }, ja: LEDGER_RECORD } };
	const expired = report({ learn: files, facts: [facts("learn/guide", {}, [{ id: "F1", critical: true, validUntil: "2026-11-30" }])] });
	for (const locale of ["en", "ja"]) assert.equal(page(expired, "learn/guide", locale).ineligibleReason, "critical-fact-expired");
	const down = await publication(expired, ledger);
	assert.deepEqual(down.generatedPages().filter((entry) => entry.key === "learn/guide"), []);
	assert.deepEqual(
		down.excluded().filter((entry) => entry.key === "learn/guide"),
		[
			{ key: "learn/guide", locale: "en", reason: "critical-fact-expired" },
			{ key: "learn/guide", locale: "ja", reason: "english-unavailable" },
		],
	);
	assert.deepEqual(
		down.excluded().filter((entry) => entry.key === "learn" && ["en", "ja"].includes(entry.locale)),
		[
			{ key: "learn", locale: "en", reason: "no-children" },
			{ key: "learn", locale: "ja", reason: "no-children" },
		],
	);

	const lastDay = report({ learn: files, facts: [facts("learn/guide", {}, [{ id: "F1", critical: true, validUntil: "2026-12-01" }])] });
	assert.equal(page(lastDay, "learn/guide", "en").eligible, true, "valid through its last UTC day");
	const renewed = await publication(lastDay, ledger);
	assert.deepEqual(renewed.generatedLocales("learn/guide"), ["en", "ja"]);
	assert.equal(renewed.get("learn/guide", "ja").publishedAt, "2026-11-20T06:00:00Z");
	assert.deepEqual(renewed.generatedLocales("learn"), ["en", "ja"]);
});

test("a critical fact whose values changed suppresses the article with value-changed; a non-critical one only warns", () => {
	const files = [learn("guide", "en", "en")];
	const fresh = report({
		learn: files,
		facts: [facts("learn/guide", {}, [{ id: "F1", critical: true, validUntil: "2099-12-31", dependsOn: ["fee.taker.base"], checkedValues: TAKER }])],
	});
	assert.equal(page(fresh, "learn/guide", "en").eligible, true);
	const changed = report({
		learn: files,
		facts: [facts("learn/guide", {}, [{ id: "F1", critical: true, validUntil: "2099-12-31", dependsOn: ["fee.taker.base"], checkedValues: "0".repeat(64) }])],
	});
	assert.equal(page(changed, "learn/guide", "en").ineligibleReason, "value-changed");
	const soft = report({
		learn: files,
		facts: [
			facts("learn/guide", {}, [
				{ id: "F1", critical: false, validUntil: "2099-12-31", dependsOn: ["fee.taker.base"], checkedValues: "0".repeat(64) },
				{ id: "F2", critical: false, validUntil: "2026-01-31" },
			]),
		],
	});
	assert.equal(page(soft, "learn/guide", "en").eligible, true);
	assert.equal(soft.warnings.length, 2);
	assert.match(soft.warnings.join("\n"), /F1 depends on values that changed[\s\S]*F2 expired on 2026-01-31/);
});

test("translations: stale-critical below criticalChangedInRevision, merely stale otherwise without the anchor check", async () => {
	const en = learn("guide", "en", "en", { revision: 3 }, `${BODY}\n## Added {#added}\n\nNew {{value:brand.name}}.\n`);
	const behind = (file, locale, from) => learn("guide", locale, file, { translatedFrom: from }, "Old lead.\n\n## Basics {#basics}\n\nText.\n");
	const result = report({
		learn: [en, behind("ja", "ja", 1), behind("ko", "ko", 2), learn("guide", "de", "de", { translatedFrom: 3 }, en.body)],
		facts: [facts("learn/guide", { revision: 3, criticalChangedInRevision: 2 })],
	});
	assert.equal(page(result, "learn/guide", "ja").ineligibleReason, "stale-critical");
	assert.equal(page(result, "learn/guide", "ko").eligible, true);
	assert.equal(page(result, "learn/guide", "de").eligible, true);
	const ledger = {
		"learn/guide": {
			en: { ...LEDGER_RECORD, revision: 3, revisionAt: "2026-11-10T06:00:00Z" },
			ja: LEDGER_RECORD,
			ko: { ...LEDGER_RECORD, revision: 1 },
			de: LEDGER_RECORD,
		},
	};
	const resolved = await publication(result, ledger);
	assert.equal(resolved.get("learn/guide", "ko").stale, true);
	assert.equal(resolved.get("learn/guide", "ko").generated, true);
	assert.equal(resolved.get("learn/guide", "ja").status, "suppressed");
	assert.equal(resolved.get("learn/guide", "de").stale, false);
	const keys = new Set(["learn/guide"]);
	assert.deepEqual(staleWarnings(resolved, keys, new Date("2026-11-24T06:00:00Z")), [], "14 days exactly is not yet late");
	const justLate = staleWarnings(resolved, keys, new Date("2026-11-24T06:00:01Z"));
	assert.equal(justLate.length, 1, "one second past 14 days is late, not only from day 15");
	assert.match(justLate[0], /learn\/guide \(ko\) .* newer for 14 days/);
	const late = staleWarnings(resolved, keys, new Date("2026-11-25T06:00:01Z"));
	assert.equal(late.length, 1);
	assert.match(late[0], /learn\/guide \(ko\) is still translated from revision 2; .* 15 days/);
});

test("a withdrawn English article takes its translations down with it", async () => {
	const result = report({ learn: [learn("gone", "en", "en"), learn("gone", "es", "es")], facts: [facts("learn/gone")] });
	const resolved = await publication(result, {
		"learn/gone": { en: { ...LEDGER_RECORD, withdrawn: "2026-11-25T00:00:00Z" }, es: LEDGER_RECORD },
	});
	assert.equal(resolved.get("learn/gone", "en").status, "withdrawn");
	assert.equal(resolved.get("learn/gone", "es").reason, "english-unavailable");
	assert.deepEqual(resolved.generatedLocales("learn/gone"), []);
});

test("an article and a term with the same name read their own facts tables", async () => {
	const result = report({
		learn: [learn("twin", "en", "en")],
		glossary: [term("twin", "en", "en")],
		facts: [
			facts("learn/twin", {}, [{ id: "F1", critical: true, validUntil: "2026-01-01" }]),
			facts("glossary/twin", {}, [{ id: "F1", critical: true, validUntil: "2099-12-31" }]),
		],
	});
	assert.equal(page(result, "learn/twin", "en").ineligibleReason, "critical-fact-expired");
	assert.equal(page(result, "glossary/twin", "en").eligible, true);
	const resolved = await publication(result, { "learn/twin": { en: LEDGER_RECORD }, "glossary/twin": { en: LEDGER_RECORD } });
	assert.deepEqual(resolved.generatedLocales("glossary/twin"), ["en"]);
	assert.deepEqual(resolved.generatedLocales("glossary"), ["en"]);
	assert.deepEqual(resolved.generatedLocales("learn"), [], "the learn directory has no generated child");
});

test("current translations must match the English anchors and tokens; stale ones are not compared", () => {
	const factsTable = facts("learn/guide");
	failsWith(
		{ learn: [learn("guide", "en", "en"), learn("guide", "ja", "ja", {}, BODY.replace("{#more}", "{#other}"))], facts: [factsTable] },
		/ja\.md: anchors \[basics, other\] differ from the English file's \[basics, more\]/,
	);
	failsWith(
		{ learn: [learn("guide", "en", "en"), learn("guide", "ja", "ja", {}, BODY.replace("fee.taker.base", "fee.maker.base"))], facts: [factsTable] },
		/ja\.md: value tokens \[fee\.maker\.base\] differ/,
	);
	failsWith(
		{ learn: [learn("guide", "en", "en"), learn("guide", "ja", "ja", { title: "{{value:brand.name}}" })], facts: [factsTable] },
		/value tokens \[brand\.name, fee\.taker\.base\] differ/,
	);
	failsWith(
		{ learn: [learn("guide", "en", "en"), learn("guide", "ja", "ja", { translatedFrom: 2 })], facts: [factsTable] },
		/translatedFrom 2 is above the English revision 1/,
	);
	failsWith({ learn: [learn("guide", "ja", "ja")], facts: [factsTable] }, /translation without an English learn\/guide file/);
});

test("answers must name a filled H2; every article has a facts table that follows the English revision", () => {
	failsWith(
		{ learn: [learn("guide", "en", "en", { answers: [{ group: "g.x", anchor: "missing" }] })], facts: [facts("learn/guide")] },
		/answers: anchor "missing" \(g\.x\) is not an H2 of the body/,
	);
	failsWith(
		{ learn: [learn("guide", "en", "en", { answers: [{ group: "g.x", anchor: "empty" }] }, `${BODY}\n## Empty {#empty}\n\n### Nothing below\n`)], facts: [facts("learn/guide")] },
		/section "empty" \(g\.x\) has no content/,
	);
	failsWith({ learn: [learn("guide", "en", "en")] }, /no facts table; add src\/content\/facts\/learn\/guide\.json/);
	failsWith({ learn: [learn("guide", "en", "en")], facts: [facts("learn/guide", { revision: 2 })] }, /revision 2 differs from the English file's 1/);
	failsWith({ facts: [facts("learn/nothing")] }, /no learn\/nothing article or term/);
	failsWith(
		{ learn: [learn("guide", "en", "en")], facts: [facts("learn/guide", {}, [{ id: "F1", critical: true, validUntil: "2099-01-01", anchors: ["nope"] }])] },
		/fact F1 names anchor "nope"/,
	);
	failsWith({ learn: [learn("guide", "en", "en", {}, "Lead.\n\n# H1\n")], facts: [facts("learn/guide")] }, /guide\/en\.md: line 3: an H1 in the body/);
	failsWith({ learn: [learn("guide", "en", "en", {}, "Lead {{value:no.such}}.\n\n## Basics {#basics}\n\nx\n")], facts: [facts("learn/guide")] }, /value token "no\.such" is not registered/);
});

test("file placement: ids, locale file names and the fixture prefix", () => {
	const misplaced = { ...learn("guide", "en", "en"), id: "guide/ja" };
	failsWith({ learn: [misplaced], facts: [facts("learn/guide")] }, /a en file is named en\.md, not ja\.md/);
	failsWith({ learn: [{ ...learn("guide", "en", "en"), id: "guide" }], facts: [facts("learn/guide")] }, /must be src\/content\/learn\/<slug>\/<locale file>\.md/);
	failsWith({ learn: [learn("fixture-x", "en", "en")], facts: [facts("learn/fixture-x")] }, /"fixture-" slugs are for test fixtures only/);
	const fixture = { ...learn("plain", "en", "en"), filePath: "tests/fixtures/content/learn/plain/en.md" };
	failsWith({ learn: [fixture], facts: [facts("learn/plain")] }, /fixture slugs start with "fixture-"/);
	const scoped = report({
		learn: [{ ...learn("fixture-a", "en", "en"), filePath: "tests/fixtures/content/learn/fixture-a/en.md" }, learn("real", "en", "en")],
		facts: [facts("learn/fixture-a"), facts("learn/real")],
		scope: "fixture",
	});
	assert.deepEqual(scoped.pages.map((entry) => entry.key), ["learn/fixture-a"]);
});

test("glossary pointers: no term page of the same name, and the target section must exist", () => {
	const pointer = (id, data) => ({ id, filePath: `src/content/glossary-pointers/${id}.json`, data: glossaryPointerSchema.parse(data) });
	const base = { learn: [learn("guide", "en", "en")], facts: [facts("learn/guide"), facts("glossary/rate")], glossary: [term("rate", "en", "en")] };
	assert.doesNotThrow(() => report({ ...base, pointers: [pointer("funding", { target: "learn/guide", anchor: "more", names: { en: ["funding"] } })] }));
	failsWith({ ...base, pointers: [pointer("rate", { target: "learn/guide", anchor: "more", names: { en: ["rate"] } })] }, /"rate" has a term page/);
	failsWith({ ...base, pointers: [pointer("funding", { target: "learn/guide", anchor: "nope", names: { en: ["f"] } })] }, /learn\/guide has no section "nope"/);
	assert.equal(glossaryPointerSchema.safeParse({ target: "learn/guide", anchor: "a", names: { ja: ["x"] } }).success, false, "English names are required");
});

test("schemas: unknown claims fail in front matter and in market Q&A; translatedFrom only on translations", () => {
	const article = (overrides) => ({
		id: "guide",
		locale: "en",
		title: "T",
		description: "D",
		keyPoints: ["a", "b", "c"],
		revision: 1,
		rules: ["R8"],
		claims: [],
		answers: [],
		related: [],
		nativeReviewed: false,
		...overrides,
	});
	assert.equal(learnSchema.safeParse(article({})).success, true);
	const claim = learnSchema.safeParse(article({ claims: ["C-unknown"] }));
	assert.equal(claim.success, false);
	assert.deepEqual(claim.error.issues.map((issue) => [issue.path.join("."), issue.message]), [
		["claims.0", 'feature claim "C-unknown" is not in src/config/feature-claims.ts'],
	]);
	assert.equal(learnSchema.safeParse(article({ translatedFrom: 1 })).success, false, "English has no translatedFrom");
	assert.equal(learnSchema.safeParse(article({ locale: "ja" })).success, false, "a translation needs translatedFrom");
	assert.equal(learnSchema.safeParse(article({ keyPoints: ["a", "b"] })).success, false, "3 to 5 key points");
	assert.equal(learnSchema.safeParse(article({ rules: ["R15"] })).success, false);
	assert.equal(learnSchema.safeParse(article({ extra: true })).success, false, "unknown fields fail");
	assert.equal(learnSchema.safeParse(article({ answers: [{ group: "g", anchor: "Bad" }] })).success, false);
	assert.equal(glossarySchema.safeParse({ ...article({}), keyPoints: undefined }).success, true, "terms may skip key points");

	const qa = {
		market: "xyz:TSM",
		locale: "en",
		revision: 1,
		rules: [],
		claims: [],
		items: [{ group: "tsm.what_is", anchor: "qa-what-is", q: "Q?", a: "A." }],
	};
	assert.equal(marketQaSchema.safeParse(qa).success, true);
	const qaClaim = marketQaSchema.safeParse({ ...qa, claims: ["C-unknown"] });
	assert.equal(qaClaim.success, false);
	assert.equal(qaClaim.error.issues[0].path.join("."), "claims.0");
	assert.equal(marketQaSchema.safeParse({ ...qa, items: [{ ...qa.items[0], anchor: "what-is" }] }).success, false, "qa- prefix");
	assert.equal(marketQaSchema.safeParse({ ...qa, items: [qa.items[0], qa.items[0]] }).success, false, "repeated anchor");
	assert.equal(marketQaSchema.safeParse({ ...qa, locale: "ja" }).success, false, "a translation needs translatedFrom");

	const table = { key: "learn/guide", revision: 1, criticalChangedInRevision: 1, facts: [] };
	const withFact = (fact) => factsSchema.safeParse({ ...table, facts: [{ id: "F1", critical: true, checkedOn: "2026-01-01", validUntil: "2026-02-01", anchors: [], ...fact }] });
	assert.equal(withFact({ dependsOn: ["fee.taker.base"], checkedValues: TAKER }).success, true);
	assert.equal(withFact({ dependsOn: ["fee.taker.base"] }).success, false, "dependsOn needs checkedValues");
	assert.equal(withFact({ dependsOn: [], checkedValues: TAKER }).success, false, "no checkedValues without dependsOn");
	assert.equal(withFact({ dependsOn: ["no.such"], checkedValues: TAKER }).success, false, "unregistered value");
	assert.equal(withFact({ dependsOn: [], validUntil: "2026-02-30" }).success, false, "not a real date");
	assert.equal(factsSchema.safeParse({ ...table, criticalChangedInRevision: 2 }).success, false);
});

test("the plan counts a pending article as the directory's child; the build does not", async () => {
	const result = report({ learn: [learn("guide", "en", "en")], facts: [facts("learn/guide")] });
	const plan = await publication(result, {}, "plan");
	assert.equal(plan.get("learn/guide", "en").status, "pending");
	assert.equal(plan.get("learn", "en").status, "live");
	const build = await publication(result, {}, "build");
	assert.equal(build.get("learn", "en").reason, "no-children");
});

test("rendered bodies: the build fails on what only the rendered HTML shows, naming the file", () => {
	const rendered = (entry, html) => ({ ...entry, rendered: { html } });
	const html = '<p>Lead paragraph about {{value:fee.taker.base}}.</p>\n<h2 id="basics-basics">Basics {#basics}</h2>\n<p>Text.</p>\n<h2 id="more-more">More {#more}</h2>\n<p>More text.</p>';
	assert.doesNotThrow(() => report({ learn: [rendered(learn("guide", "en", "en"), html)], facts: [facts("learn/guide")] }));
	failsWith(
		{
			learn: [rendered(learn("guide", "en", "en"), html.replace("<p>Text.</p>", "<blockquote>\n<h1>A second H1</h1>\n</blockquote>\n<p>Text.</p>"))],
			facts: [facts("learn/guide")],
		},
		/guide\/en\.md: the rendered body: an H1 in the body \("A second H1"\)/,
	);
	failsWith(
		{ learn: [rendered(learn("guide", "en", "en"), html.replace("<p>Text.</p>", "<h3>Basics</h3>\n<!-- Empty answer. -->"))], facts: [facts("learn/guide")] },
		/guide\/en\.md: answers: section "basics" \(guide\.what_is\) has no content/,
	);
});

test("rendered bodies, round 2: an unseen answer has no content; an id the template writes is taken, decoded", () => {
	const rendered = (entry, html) => ({ ...entry, rendered: { html } });
	const html = '<p>Lead paragraph about {{value:fee.taker.base}}.</p>\n<h2 id="basics-basics">Basics {#basics}</h2>\n<p>Text.</p>\n<h2 id="more-more">More {#more}</h2>\n<p>More text.</p>';
	const guide = (body) => ({ learn: [rendered(learn("guide", "en", "en"), body)], facts: [facts("learn/guide")] });
	failsWith(guide(html.replace("<p>Text.</p>", "<p>&shy;</p>")), /guide\/en\.md: answers: section "basics" \(guide\.what_is\) has no content/);
	failsWith(guide(html.replace("<p>Text.</p>", "<p>\u00ad\u200b&nbsp;</p>")), /section "basics" \(guide\.what_is\) has no content/);
	failsWith(guide(html.replace("<p>Text.</p>", '<p>Text.</p><div id="m&#97;in">x</div>')), /guide\/en\.md: id "main" is used twice on the page/);
	assert.doesNotThrow(() => report(guide(html.replace("<p>Text.</p>", '<p>Text.</p><!-- <h1>x</h1> id="trade" -->'))));
});

test("an encoded token is neither shown unseen by valuesHash nor hidden from the translation comparison", () => {
	const entity = "&#123;&#123;value:fee.taker.base&#125;&#125;";
	failsWith(
		{ glossary: [{ ...term("twin", "en", "en"), body: `Term is a thing.\n\n## Use {#use}\n\nUsed at ${entity}.\n` }], facts: [facts("glossary/twin")] },
		/twin\/en\.md: value token "\{\{value:fee\.taker\.base\}\}" is written with character references or escapes/,
	);
	failsWith(
		{ learn: [learn("guide", "en", "en"), learn("guide", "ja", "ja", {}, BODY.replace("{{value:fee.taker.base}}", entity))], facts: [facts("learn/guide")] },
		/guide\/ja\.md: value token "\{\{value:fee\.taker\.base\}\}" is written with character references/,
	);
	failsWith(
		{ learn: [learn("guide", "en", "en", { title: `Fees ${entity}` })], facts: [facts("learn/guide")] },
		/written with character references or escapes; .* \(front matter\)/,
	);
});

test("market Q&A: an unknown, malformed or encoded value token in a question or answer fails the file", () => {
	const qa = (a) => ({
		market: "xyz:TSM",
		locale: "ja",
		revision: 1,
		translatedFrom: 1,
		rules: [],
		claims: [],
		items: [{ group: "tsm.what_is", anchor: "qa-other", q: "Q?", a }],
	});
	assert.equal(marketQaSchema.safeParse(qa("{{value:fee.taker.base}} です。")).success, true);
	const unknown = marketQaSchema.safeParse(qa("{{value:fee.no-such}} 5%."));
	assert.equal(unknown.success, false);
	assert.deepEqual(unknown.error.issues.map((issue) => [issue.path.join("."), issue.message]), [
		["items.0.a", 'value token "fee.no-such" is not registered in src/lib/values/registry.ts'],
	]);
	assert.equal(marketQaSchema.safeParse(qa("{{ value:fee.taker.base }}")).success, false, "malformed");
	assert.equal(marketQaSchema.safeParse(qa("&#123;&#123;value:fee.taker.base&#125;&#125;")).success, false, "character references");
	assert.equal(marketQaSchema.safeParse({ ...qa("A."), items: [{ group: "g", anchor: "qa-x", q: "{{value:no.such}}?", a: "A." }] }).success, false, "in q too");
});

// --------------------------------------------------------------------------------------------------------------
// An original in another language than English, and the day of a dated article (operator decision 2026-12-17)

test("a Chinese original is generated without an English file, and its translations follow its revision", async () => {
	const source = { sourceLocale: "zh-Hans" };
	const zh = learn("coin", "zh-Hans", "zh-hans", { ...source, revision: 2, translatedFrom: undefined });
	const alone = report({ learn: [zh], facts: [facts("learn/coin", { revision: 2 })] });
	assert.equal(page(alone, "learn/coin", "zh-Hans").eligible, true);
	assert.equal(page(alone, "learn/coin", "zh-Hans").translatedFrom, null);
	const pending = await publication(alone, {}, "plan");
	assert.equal(pending.get("learn/coin", "zh-Hans").status, "pending");
	assert.equal(pending.isGenerated("learn", "zh-Hans"), true, "the Chinese directory page comes with it");
	assert.equal(pending.isGenerated("learn", "en"), false);

	const translated = report({
		learn: [zh, learn("coin", "en", "en", { ...source, translatedFrom: 1 }), learn("coin", "ja", "ja", { ...source, translatedFrom: 2 })],
		facts: [facts("learn/coin", { revision: 2 })],
	});
	const record = { ...LEDGER_RECORD, revision: 2 };
	const live = await publication(translated, { "learn/coin": { "zh-Hans": { ...record, revisionAt: "2026-11-10T06:00:00Z" }, en: record, ja: record } });
	assert.equal(live.get("learn/coin", "en").stale, true);
	assert.equal(live.get("learn/coin", "ja").stale, false);
	assert.equal(live.get("learn/coin", "zh-Hans").stale, false);
	assert.equal(staleWarnings(live, new Set(["learn/coin"]), new Date("2026-12-01T00:00:00Z")).length, 1);
	const withdrawn = await publication(translated, { "learn/coin": { "zh-Hans": { ...record, withdrawn: "2026-11-11T06:00:00Z" }, en: record, ja: record } });
	assert.equal(withdrawn.get("learn/coin", "en").reason, "english-unavailable", "a translation goes down with its original");
	await assert.rejects(publication(translated, { "learn/coin": { "zh-Hans": record, en: { ...record, revisionAt: "2026-11-10T06:00:00Z" }, ja: record } }), /only the original \(zh-Hans\) has/);
});

test("files of one page that name different originals, or an original that is not there, fail the build", () => {
	const table = [facts("learn/coin")];
	const zh = learn("coin", "zh-Hans", "zh-hans", { sourceLocale: "zh-Hans", translatedFrom: undefined });
	failsWith({ learn: [zh, learn("coin", "en", "en")], facts: table }, /sourceLocale en differs from another learn\/coin file's/);
	failsWith({ learn: [learn("coin", "en", "en", { sourceLocale: "zh-Hans", translatedFrom: 1 })], facts: table }, /translation without the zh-Hans learn\/coin file/);
	assert.equal(learnSchema.safeParse({ ...zh.data, translatedFrom: 1 }).success, false, "an original has no translatedFrom");
	assert.equal(learnSchema.safeParse({ ...zh.data, sourceLocale: undefined }).success, false, "without sourceLocale it is a translation");
});

test("dataAsOf is a real day, not in the future, and only on articles", () => {
	const dated = (day) => ({ learn: [learn("coin", "en", "en", { dataAsOf: day })], facts: [facts("learn/coin")] });
	assert.equal(report(dated("2026-12-01")).pages.length, 1);
	failsWith(dated("2026-12-03"), /dataAsOf 2026-12-03 is in the future/);
	const { data } = learn("coin", "en", "en");
	assert.equal(learnSchema.safeParse({ ...data, dataAsOf: "2026-02-30" }).success, false);
	assert.equal(glossarySchema.safeParse({ ...term("coin", "en", "en").data, dataAsOf: "2026-12-01" }).success, false);
});
