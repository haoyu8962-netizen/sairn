// The content checker (shared contract §9, work package F): the command line, exit codes and standard-output
// fixtures, risk levels, rulesVersion, structure, value tokens, numbers, contract codes, feature words, translations
// against the English draft and the writing-system checks. The per-language lists and the mutation tests are in
// locale-rule-lists.test.mjs.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CheckerUsageError, checkFiles, loadRuleSet, rulesVersion } from "../scripts/content-rules/checker.mjs";
import { ANY_DEX_MARKET } from "../scripts/content-rules/english.mjs";
import { FrontMatterError, splitFrontMatter } from "../scripts/content-rules/frontmatter.mjs";
import { validateLocaleList } from "../scripts/content-rules/locale-lists.mjs";
import { UI_NAMESPACES } from "../src/i18n/ui.ts";
import { listValueIds } from "../src/lib/values/registry.ts";

const WEBSITE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(WEBSITE_ROOT, "../..");
const FIXTURES = resolve(WEBSITE_ROOT, "tests/fixtures/check-content");
const FIXTURE_LISTS = resolve(WEBSITE_ROOT, "tests/fixtures/content-rules/locales");
const CLI = "apps/website/scripts/check-content.mjs";
const RULES = loadRuleSet({ localesDir: FIXTURE_LISTS });

function cli(...args) {
	const run = spawnSync(process.execPath, [CLI, ...args], { cwd: REPO_ROOT, encoding: "utf8" });
	return { status: run.status, stdout: run.stdout, stderr: run.stderr, json: run.status === 2 ? null : JSON.parse(run.stdout) };
}

function check(options, ruleSet = RULES) {
	return checkFiles({ ruleSet, cwd: WEBSITE_ROOT, ...options });
}

function tempDir(files) {
	const directory = mkdtempSync(join(tmpdir(), "check-content-"));
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(dirname(join(directory, name)), { recursive: true });
		writeFileSync(join(directory, name), text);
	}
	return directory;
}

function draft({
	id = "fixture-test",
	locale = "en",
	title = "A test draft about perpetual contracts",
	description = "A short description of the test draft for the checker.",
	keyPoints = ["The first point of the draft.", "The second point of the draft.", "The third point of the draft."],
	revision = 1,
	translatedFrom,
	rules = ["R1"],
	claims = [],
	answers = "\n  - group: test.what_is\n    anchor: first-section",
	extra = "",
	body = "The lead paragraph answers the question in two sentences. It names the subject.\n\n## First section {#first-section}\n\nThe first section explains the idea.\n",
} = {}) {
	const list = (items) => `[${items.join(", ")}]`;
	return [
		"---",
		`id: ${id}`,
		`locale: ${locale}`,
		`title: ${title}`,
		`description: ${description}`,
		"keyPoints:",
		...keyPoints.map((point) => `  - ${point}`),
		`revision: ${revision}`,
		...(translatedFrom === undefined ? [] : [`translatedFrom: ${translatedFrom}`]),
		`rules: ${list(rules)}`,
		`claims: ${list(claims)}`,
		`answers:${answers}`,
		"related: []",
		"nativeReviewed: false",
		...(extra ? [extra] : []),
		"---",
		"",
		body,
	].join("\n");
}

const problemsOf = (result, index = 0) => result.files[index].problems;
const rulesOf = (result, index = 0) => problemsOf(result, index).map((problem) => problem.rule);

// --------------------------------------------------------------------------------------------------------------
// Command line, exit codes and the standard-output fixtures shared with work packages E and G

test("the three standard-output fixtures match the command's output, rulesVersion aside", async () => {
	const runs = [
		["normal.expected.json", ["--type", "learn", "apps/website/tests/fixtures/check-content/normal/en.md"]],
		[
			"high-risk.expected.json",
			[
				"--type",
				"learn",
				"--facts",
				"apps/website/tests/fixtures/check-content/high-risk/facts.json",
				"apps/website/tests/fixtures/check-content/high-risk/en.md",
			],
		],
		["qa.expected.json", ["--type", "market-qa", "apps/website/tests/fixtures/check-content/qa/en.json"]],
	];
	const formal = loadRuleSet();
	for (const [expectedFile, args] of runs) {
		const run = cli(...args);
		assert.equal(run.status, 0, `${expectedFile}: ${run.stderr}`);
		assert.match(run.json.rulesVersion, /^[0-9a-f]{64}$/);
		assert.equal(run.json.rulesVersion, formal.version, "rulesVersion is the fingerprint of the rules the command loaded");
		const expected = JSON.parse(readFileSync(join(FIXTURES, expectedFile), "utf8"));
		assert.equal(expected.rulesVersion, "<rulesVersion>");
		assert.deepEqual({ ...run.json, rulesVersion: "<rulesVersion>" }, expected, expectedFile);
	}
	const [normal, high, qa] = runs.map(([file]) => JSON.parse(readFileSync(join(FIXTURES, file), "utf8")).files[0]);
	assert.deepEqual([normal.risk, normal.riskBasis], ["normal", "no-facts"]);
	assert.deepEqual([high.risk, high.riskBasis], ["high", "facts"]);
	assert.deepEqual([qa.risk, qa.riskBasis, qa.type], ["normal", "no-facts", "market-qa"]);
});

test("a file with a problem exits 1 and still prints the JSON result", async () => {
	const directory = tempDir({ "en.md": draft({ body: "We list the max leverage of every market.\n\n## First section {#first-section}\n\nText.\n" }) });
	const run = cli("--type", "learn", join(directory, "en.md"));
	assert.equal(run.status, 1);
	assert.equal(run.json.ok, false);
	assert.deepEqual(Object.keys(run.json), ["ok", "rulesVersion", "files"]);
	assert.deepEqual(Object.keys(run.json.files[0]), ["file", "locale", "type", "risk", "riskBasis", "problems"]);
	const problem = run.json.files[0].problems.find((entry) => entry.rule === "R5");
	assert.deepEqual(Object.keys(problem), ["line", "rule", "message"]);
	assert.equal(problem.line, 20, "the line of the file, counted from the front matter");
});

test("usage and internal errors exit 2 and print nothing on standard output", async () => {
	const normal = "apps/website/tests/fixtures/check-content/normal/en.md";
	const two = tempDir({ "a/en.md": draft({ id: "fixture-a" }), "b/en.md": draft({ id: "fixture-b" }) });
	const cases = [
		[],
		[normal],
		["--type", "learn"],
		["--type", "article", normal],
		["--type", "learn", "--unknown", normal],
		["--type", "learn", "apps/website/tests/fixtures/check-content/missing.md"],
		["--type", "ui", "--against", normal, "apps/website/src/i18n/ui/common/en.json"],
		["--type", "market-qa", "--facts", "apps/website/tests/fixtures/check-content/high-risk/facts.json", "apps/website/tests/fixtures/check-content/qa/en.json"],
		["--type", "learn", "--facts", "apps/website/tests/fixtures/check-content/high-risk/facts.json", join(two, "a/en.md"), join(two, "b/en.md")],
		["--type", "learn", "--against", normal, normal],
		["--type", "learn", "--snapshot", "apps/website/tests/fixtures/check-content/missing.json", normal],
		// Review round 1, item 8: a repeated or an empty option is refused, never silently resolved.
		["--type", "learn", "--against", "/does/not/exist", "--against", normal, "apps/website/tests/fixtures/check-content/normal/ja.md"],
		["--type", "learn", "--against=", "apps/website/tests/fixtures/check-content/normal/ja.md"],
		["--type", "learn", "--against", "", "apps/website/tests/fixtures/check-content/normal/ja.md"],
		["--type", "learn", "--type", "glossary", normal],
		["--type", "learn", "--facts", "apps/website/tests/fixtures/check-content/high-risk/facts.json", "--facts", "apps/website/tests/fixtures/check-content/high-risk/facts.json", "apps/website/tests/fixtures/check-content/high-risk/en.md"],
		["--type", "learn", "--snapshot=", normal],
		["--type=", normal],
		["--type", "learn", "", normal],
	];
	for (const args of cases) {
		const run = cli(...args);
		assert.equal(run.status, 2, `${args.join(" ")}: ${run.stdout}`);
		assert.equal(run.stdout, "", args.join(" "));
		assert.match(run.stderr, /^check-content: /, args.join(" "));
	}
	// The real lists are in scripts/content-rules/locales/ since 2026-11-29, so the Japanese draft is checked against
	// its list and passes; a missing list is still a usage error (the module test below, with an empty directory).
	const japanese = cli("--type", "learn", "apps/website/tests/fixtures/check-content/normal/ja.md");
	assert.equal(japanese.status, 0, japanese.stdout + japanese.stderr);
});

test("the module refuses the same usage errors with CheckerUsageError", async () => {
	await assert.rejects(async () => (await check({ type: "page", files: ["x.md"] })), CheckerUsageError);
	await assert.rejects(async () => (await check({ type: "learn", files: [] })), CheckerUsageError);
	await assert.rejects(async () => (await check({ type: "ui", files: ["src/i18n/ui/common/en.json"], against: "x.json" })), CheckerUsageError);
	await assert.rejects(async () => (await check({ type: "learn", files: ["tests/fixtures/check-content/normal/ja.md"], against: "" })), CheckerUsageError);
	await assert.rejects(async () => (await check({ type: "learn", files: ["tests/fixtures/check-content/high-risk/en.md"], facts: "" })), CheckerUsageError);
	await assert.rejects(async () => (await check({ type: "learn", files: [""] })), CheckerUsageError);
	await assert.rejects(async () => (await check({ type: "learn", files: ["tests/fixtures/check-content/normal/ja.md"] }, loadRuleSet({ localesDir: tempDir({}) }))), CheckerUsageError);
});

// --------------------------------------------------------------------------------------------------------------
// Risk level (acceptance 4)

test("risk comes from the content: the fact table, the rules and fee or margin tokens", async () => {
	const highRisk = "tests/fixtures/check-content/high-risk/en.md";
	const facts = "tests/fixtures/check-content/high-risk/facts.json";
	const withFacts = (await check({ type: "learn", files: [highRisk], facts })).files[0];
	assert.deepEqual([withFacts.risk, withFacts.riskBasis], ["high", "facts"]);
	const withoutFacts = (await check({ type: "learn", files: [highRisk] })).files[0];
	assert.deepEqual([withoutFacts.risk, withoutFacts.riskBasis], ["normal", "no-facts"]);
	const normal = (await check({ type: "learn", files: ["tests/fixtures/check-content/normal/en.md"] })).files[0];
	assert.deepEqual([normal.risk, normal.riskBasis, normal.problems], ["normal", "no-facts", []]);

	const directory = tempDir({
		"rules/en.md": draft({ id: "fixture-rules", rules: ["R1", "R7"] }),
		"plain/en.md": draft({ id: "fixture-plain" }),
		"token/en.md": draft({ id: "fixture-token", body: "The fee is {{value:fee.taker.base}} per fill.\n\n## First section {#first-section}\n\nText.\n" }),
		"margin/en.md": draft({ id: "fixture-margin", body: "Margin is {{value:margin.initial}}.\n\n## First section {#first-section}\n\nText.\n" }),
	});
	const many = (await check({ type: "learn", files: ["rules", "plain", "token", "margin"].map((name) => join(directory, name, "en.md")) }));
	assert.deepEqual(
		many.files.map((file) => [file.risk, file.riskBasis]),
		[
			["high", "no-facts"],
			["normal", "no-facts"],
			["high", "no-facts"],
			["high", "no-facts"],
		],
		"each file is judged on its own",
	);
	for (const rule of ["R5", "R8", "R12", "R13"]) {
		const file = join(directory, `${rule}.md`);
		writeFileSync(file, draft({ rules: [rule] }));
		assert.equal((await check({ type: "learn", files: [file] })).files[0].risk, "high", rule);
	}
	for (const rule of ["R1", "R2", "R3", "R4", "R6", "R9", "R10", "R11", "R14"]) {
		const file = join(directory, `${rule}.md`);
		writeFileSync(file, draft({ rules: [rule] }));
		assert.equal((await check({ type: "learn", files: [file] })).files[0].risk, "normal", rule);
	}
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	writeFileSync(join(directory, "en.json"), JSON.stringify({ ...qa, rules: ["R8"] }));
	assert.deepEqual(
		(({ risk, riskBasis }) => [risk, riskBasis])((await check({ type: "market-qa", files: [join(directory, "en.json")] })).files[0]),
		["high", "no-facts"],
	);
});

test("a fact table for another draft is reported, and its anchors must exist", async () => {
	const directory = tempDir({
		"en.md": draft({ id: "fixture-other" }),
		// A validity table always names its revision (shared contract §4.4, 2026-11-30).
		"facts.json": JSON.stringify({ key: "learn/fixture-something-else", revision: 1, facts: [{ id: "F1", critical: true, anchors: ["missing-section"] }] }),
	});
	const result = (await check({ type: "learn", files: [join(directory, "en.md")], facts: join(directory, "facts.json") }));
	assert.deepEqual(rulesOf(result).sort(), ["facts", "facts"]);
	assert.equal(result.files[0].risk, "high");
});

// --------------------------------------------------------------------------------------------------------------
// rulesVersion

test("rulesVersion changes when any rule, list, word or threshold changes", async () => {
	const base = RULES.version;
	assert.equal(rulesVersion(RULES), base, "the fingerprint is deterministic");
	assert.notEqual(loadRuleSet().version, base, "the fixture lists are part of the fingerprint");
	const variants = {
		"a plan rule pattern": (set) => {
			set.planRules = set.planRules.map((rule, index) => (index === 0 ? { ...rule, pattern: /\bnot securities\b/i } : rule));
		},
		"a plan rule reason": (set) => {
			set.planRules = set.planRules.map((rule, index) => (index === 3 ? { ...rule, reason: `${rule.reason}.` } : rule));
		},
		"a retired claim": (set) => {
			set.forbiddenClaims = set.forbiddenClaims.slice(1);
		},
		"the latency pattern": (set) => {
			set.latency = /\b\d+ ms\b/i;
		},
		"the brand pattern": (set) => {
			set.brandPattern = new RegExp(`${set.brandPattern.source}|x`, set.brandPattern.flags);
		},
		"a locale list entry": (set) => {
			const lists = new Map(set.localeLists);
			const ja = lists.get("ja");
			lists.set("ja", { ...ja, entries: ja.entries.map((entry, index) => (index === 0 ? { ...entry, pattern: `${entry.pattern}|最大倍率` } : entry)) });
			set.localeLists = lists;
		},
		"a feature term": (set) => {
			set.featureTerms = set.featureTerms.slice(0, -1);
		},
		"a threshold": (set) => {
			set.thresholds = { ...set.thresholds, maxLatinShare: 0.5 };
		},
		"the Han variant table": (set) => {
			set.hanVariants = { ...set.hanVariants, simplified: `${set.hanVariants.simplified}后`, traditional: `${set.hanVariants.traditional}後` };
		},
		"an exempt term": (set) => {
			set.exemptTerms = [...set.exemptTerms, "Solana"];
		},
		"the high-risk rules": (set) => {
			set.highRiskRules = set.highRiskRules.slice(1);
		},
		"a number name": (set) => {
			set.numberNames = set.numberNames.slice(1);
		},
		"the Markdown settings": (set) => {
			set.markdown = { ...set.markdown, features: { ...set.markdown.features, gfm: false } };
		},
		// Review round 1, item 8: these were left out of the fingerprint.
		"the HIP-3 reason": (set) => {
			set.hip3 = { ...set.hip3, reason: `${set.hip3.reason}.` };
		},
		"the English function words": (set) => {
			set.englishFunctionWords = set.englishFunctionWords.slice(1);
		},
		"the contract code pattern": (set) => {
			set.contractCode = /[a-z]+:[A-Z]+/u;
		},
		"the number pattern": (set) => {
			set.number = /\d+/u;
		},
		"the legal paths": (set) => {
			set.legalPaths = set.legalPaths.slice(1);
		},
	};
	for (const [name, change] of Object.entries(variants)) {
		const copy = { ...RULES };
		change(copy);
		assert.notEqual(rulesVersion(copy), base, name);
	}
});

// --------------------------------------------------------------------------------------------------------------
// Structure, front matter, tokens, numbers, contract codes

test("structure: no H1, every H2 anchored, anchors valid and unique, answers point at real anchors", async () => {
	const directory = tempDir({
		"en.md": draft({
			answers: "\n  - group: test.what_is\n    anchor: nowhere",
			body: [
				"The lead paragraph comes first.",
				"",
				"# A second title",
				"",
				"## No anchor here",
				"",
				"## Bad anchor {#Bad_Anchor}",
				"",
				"## Same {#same}",
				"",
				"## Same again {#same}",
				"",
				"## Reserved {#qa-reserved}",
				"",
				"```",
				"# not a heading inside code",
				"```",
				"",
				"Extra title",
				"===========",
				"",
				"  ## Unanchored heading",
				"",
				"Underlined heading",
				"---",
				"",
				"    ## inside an indented code block",
			].join("\n"),
		}),
	});
	const messages = problemsOf((await check({ type: "learn", files: [join(directory, "en.md")] }))).map((problem) => `${problem.rule} ${problem.message}`);
	// Work package C's function on the rendered HTML (structure.ts) gives every verdict (integration round 1, decision 6).
	for (const expected of [/structure an H1 in the body \("A second title"\)/, /an H2 without an anchor \("No anchor here"\)/, /"Bad_Anchor" may use only/, /"same" is used twice/, /qa- prefix is reserved/, /answers: anchor "nowhere" \(test\.what_is\) is not an H2 of the body/]) {
		assert.ok(messages.some((message) => expected.test(message)), `${expected}: ${messages.join("\n")}`);
	}
	assert.ok(messages.some((message) => /an H1 in the body \("Extra title"\)/.test(message)), "a Setext H1 is an H1");
	assert.ok(messages.some((message) => /an H2 without an anchor \("Unanchored heading"\)/.test(message)), "an ATX heading indented by up to three spaces is a heading");
	assert.ok(messages.some((message) => /an H2 without an anchor \("Underlined heading"\)/.test(message)), "a Setext H2 is an H2, judged by what it renders to");
	assert.equal(messages.filter((message) => /an H1 in the body/.test(message)).length, 2, "a # line inside a code fence is not an H1");
	assert.equal(messages.some((message) => /inside an indented code block/.test(message)), false, "four spaces make code, not a heading");
});

test("front matter: required fields, types, translatedFrom only on translations, no unknown fields", async () => {
	const directory = tempDir({
		"bad/en.md": [
			"---",
			"id: Not A Slug",
			"locale: en",
			"title: ''",
			"revision: 0",
			"translatedFrom: 1",
			"rules: [R1, R15]",
			"claims: []",
			"answers: []",
			"related: []",
			"nativeReviewed: maybe",
			"publishedAt: 2026-12-03",
			"---",
			"",
			"Lead.",
		].join("\n"),
		"none/en.md": "Just a body without front matter.\n",
		"mismatch/ja.md": draft({ locale: "zh-Hans", translatedFrom: 1 }),
	});
	const messages = problemsOf((await check({ type: "learn", files: [join(directory, "bad/en.md")] }))).map((problem) => problem.message);
	for (const expected of [/"id" must be a slug/, /"title" must be non-empty/, /"description" must be non-empty/, /"revision" must be an integer/, /English draft has no "translatedFrom"/, /"rules" must be a list of distinct plan rules/, /"nativeReviewed" must be true or false/, /unknown field "publishedAt"/, /"keyPoints" must list 3 to 5/]) {
		assert.ok(messages.some((message) => expected.test(message)), `${expected}: ${messages.join("\n")}`);
	}
	const none = (await check({ type: "learn", files: [join(directory, "none/en.md")] })).files[0];
	assert.ok(none.problems.some((problem) => /no front matter/.test(problem.message)));
	assert.equal(none.risk, "high", "a draft whose front matter cannot be read counts as high-risk");
	const mismatch = (await check({ type: "learn", files: [join(directory, "mismatch/ja.md")] })).files[0];
	assert.ok(mismatch.problems.some((problem) => /does not match the file name/.test(problem.message)));
});

test("the front matter reader takes the contract's subset and refuses the rest", async () => {
	const { data, bodyLine } = splitFrontMatter(
		'---\nid: x # comment\ntitle: "A: quoted # title"\nrules: [R1, R8]\nanswers:\n  - group: a.b\n    anchor: c\nkeyPoints:\n  - one\n  - \'two\'\nnativeReviewed: false\ntranslatedFrom: 2\n---\nBody\n',
	);
	assert.deepEqual(data, {
		id: "x",
		title: "A: quoted # title",
		rules: ["R1", "R8"],
		answers: [{ group: "a.b", anchor: "c" }],
		keyPoints: ["one", "two"],
		nativeReviewed: false,
		translatedFrom: 2,
	});
	assert.equal(bodyLine, 14);
	for (const bad of ["---\nid: x\n", "---\na: b: c\n---\n", "---\nid: x\nid: y\n---\n", "---\na: {b: c}\n---\n", "---\n  a: b\n---\n", "---\na: &anchor x\n---\n"]) {
		assert.throws(() => splitFrontMatter(bad), FrontMatterError, JSON.stringify(bad));
	}
});

// A token id nobody will ever register: the refusal must not depend on the registry being empty (work package C
// fills it; review round 1, item 2).
const UNREGISTERED = "test.unregistered.token";

test("value tokens must be registered and closed; the refusal and the acceptance do not depend on the registry's content", async () => {
	const body = [
		`The taker fee is {{value:${UNREGISTERED}}} on this market. A {{broken}} token.`,
		"",
		"## First section {#first-section}",
		"",
		"The maker fee is {{value:fee.taker.base and nothing closes it.",
	].join("\n");
	const directory = tempDir({ "en.md": draft({ body }) });
	const values = async (options = {}) =>
		problemsOf((await check({ type: "learn", files: [join(directory, "en.md")], ...options })))
			.filter((problem) => problem.rule === "values")
			.map((problem) => [problem.line, problem.message]);
	const refused = (await values());
	assert.deepEqual(
		refused.map(([line]) => line),
		[20, 20, 24],
		JSON.stringify(refused),
	);
	assert.ok(refused.some(([, message]) => message.includes(`{{value:${UNREGISTERED}}} is not in src/lib/values/registry.ts`)));
	assert.ok(refused.some(([, message]) => /"\{\{broken\}\}" is a malformed token/.test(message)));
	assert.ok(refused.some(([, message]) => /unclosed or stray \{\{/.test(message)), "a token without its closing braces is reported");
	// Registered (here: injected) ids pass, whatever the registry holds today.
	const accepted = (await values({ valueIds: [UNREGISTERED] }));
	assert.equal(accepted.some(([, message]) => message.includes(UNREGISTERED)), false, JSON.stringify(accepted));
	assert.equal(accepted.length, 2, "the broken and the unclosed token stay reported");
	// Every id the real registry holds passes (empty before work package C merges, its ids after).
	for (const id of listValueIds()) {
		const file = join(directory, "registered.en.md");
		writeFileSync(file, draft({ body: `The value is {{value:${id}}}.\n\n## First section {#first-section}\n\nText.\n` }));
		assert.deepEqual(problemsOf((await check({ type: "learn", files: [file] }))).filter((problem) => problem.rule === "values"), [], id);
	}
});

test("hard-coded rates, amounts and market parameters are reported; only a registered worked example's numbers may be written", async () => {
	const body = [
		"The lead has no numbers.",
		"",
		"## Worked example {#worked-example}",
		"",
		"Assume a 1,000 USDC position and a 0.045% fee: the fee is 0.45 USDC.",
		"",
		"## The taker fee is 0.5% {#how-funding-works}",
		"",
		"The funding interval is 8 hours. The minimum order size is 10 contracts.",
		"",
		"## Other section {#other-section}",
		"",
		"Funding was 0.01% last hour and HIP-3 markets differ.",
	].join("\n");
	// Only `numbers` allows a number (shared contract §4.4, 2026-11-30): the condition and the value are not read.
	const workedExample = { id: "F1", critical: true, condition: "a 1,000 USDC position at a 0.045% taker fee", value: "0.45 USDC", numbers: ["1000", "0.045", "0.45"], anchors: ["worked-example"] };
	const directory = tempDir({
		"en.md": draft({ body, answers: "\n  - group: test.what_is\n    anchor: other-section" }),
		"facts.json": JSON.stringify({ key: "learn/fixture-test", revision: 1, facts: [workedExample] }),
		// A critical fact about the funding interval, without a worked example's numbers (review round 1, item 5).
		"interval.json": JSON.stringify({ key: "learn/fixture-test", revision: 1, facts: [{ id: "F2", critical: true, value: "8 hours", anchors: ["how-funding-works"] }] }),
	});
	const numbers = async (facts) =>
		problemsOf((await check({ type: "learn", files: [join(directory, "en.md")], ...(facts ? { facts: join(directory, facts) } : {}) })))
			.filter((problem) => problem.rule === "numbers")
			.map((problem) => [problem.line, /"(.+?)"/.exec(problem.message)[1]])
			.sort(byLineThenText);
	const reportedElsewhere = [
		[26, "0.5"],
		[28, "8"],
		[28, "10"],
		[32, "0.01"],
	];
	assert.deepEqual((await numbers()), [[24, "0.045"], [24, "1,000"], [24, "0.45"], ...reportedElsewhere].sort(byLineThenText));
	assert.deepEqual((await numbers("facts.json")), reportedElsewhere.sort(byLineThenText), "the worked example's own numbers may be written in its section");
	assert.deepEqual((await numbers("interval.json")).filter(([line]) => line === 28), [[28, "10"], [28, "8"]], "a plain critical fact exempts nothing");

	// Another number in the worked example's section is still reported: no section is exempt as a whole.
	writeFileSync(join(directory, "en.md"), draft({ body: body.replace("the fee is 0.45 USDC.", "the fee is 0.45 USDC. The actual taker fee is 9%."), answers: "\n  - group: test.what_is\n    anchor: other-section" }));
	assert.deepEqual((await numbers("facts.json")).filter(([line]) => line === 24), [[24, "9"]]);
});

function byLineThenText(a, b) {
	return a[0] - b[0] || a[1].localeCompare(b[1]);
}

test("Q&A answers write no numbers at all; contract codes must be in the snapshot", async () => {
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	qa.items[0].a = `Trading runs 24/7 and HIP-3 sets the rules; the fee is {{value:${UNREGISTERED}}}.`;
	qa.items[1].a = "Compare it with xyz:NOPE and xyz:NVDA on the page.";
	const directory = tempDir({ "en.json": JSON.stringify(qa, null, "\t") });
	const problems = problemsOf((await check({ type: "market-qa", files: [join(directory, "en.json")] })));
	const numbers = problems.filter((problem) => problem.rule === "numbers");
	assert.equal(numbers.length, 1);
	assert.match(numbers[0].message, /qa-what-is-tsm writes the number 24, 7/);
	assert.deepEqual(problems.filter((problem) => problem.rule === "contracts").map((problem) => problem.message), ["xyz:NOPE is not in the market snapshot"]);
	assert.deepEqual(
		problems.filter((problem) => problem.rule === "values").map((problem) => problem.message),
		[`{{value:${UNREGISTERED}}} is not in src/lib/values/registry.ts`],
		"tokens are checked in Q&A too",
	);
	assert.deepEqual(
		problemsOf((await check({ type: "market-qa", files: [join(directory, "en.json")], valueIds: [UNREGISTERED] }))).filter((problem) => problem.rule === "values"),
		[],
		"a registered token passes in Q&A",
	);
	qa.market = "xyz:NOPE";
	writeFileSync(join(directory, "en.json"), JSON.stringify(qa));
	assert.ok(problemsOf((await check({ type: "market-qa", files: [join(directory, "en.json")] }))).some((problem) => /market "xyz:NOPE"/.test(problem.message)));
});

test("contract codes with a one-letter code or a prefix with digits are checked too; the English R10 pattern is unchanged", async () => {
	const body = "Compare xyz:Q, dex2:ZZZ and para:2Y with xyz:TSM.\n\n## First section {#first-section}\n\nNo code here: ratio:3, https://example.test/a:b.\n";
	const directory = tempDir({ "en.md": draft({ body }) });
	const contracts = problemsOf((await check({ type: "learn", files: [join(directory, "en.md")] }))).filter((problem) => problem.rule === "contracts");
	assert.deepEqual(contracts.map((problem) => problem.message), ["xyz:Q is not in the market snapshot", "dex2:ZZZ is not in the market snapshot"]);
	assert.equal(ANY_DEX_MARKET.source, "\\b[a-z]{2,8}:[A-Z][A-Z0-9]+\\b", "the R10 pattern shared with copy-contract.test.mjs is not the checker's");
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	qa.items[1].a = "See xyz:Q on the page.";
	writeFileSync(join(directory, "en.json"), JSON.stringify(qa));
	assert.deepEqual(
		problemsOf((await check({ type: "market-qa", files: [join(directory, "en.json")] }))).filter((problem) => problem.rule === "contracts").map((problem) => problem.message),
		["xyz:Q is not in the market snapshot"],
	);
});

test("the wording rules read parsed JSON and YAML strings and Markdown as shown, not raw bytes", async () => {
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	const qaText = JSON.stringify(qa, null, "\t").replace(qa.items[0].a, "Trade with no \\u004bYC.");
	const common = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "src/i18n/ui/common/en.json"), "utf8"));
	const uiText = JSON.stringify(common, null, "\t").replace(common["risk.sentence"], "Trade with max \\u006ceverage.");
	const directory = tempDir({
		"qa/en.json": qaText,
		"common/en.json": uiText,
		"escaped/en.md": draft({ title: '"Trade with no \\u004bYC"' }),
		"emphasis/en.md": draft({ body: "Trade with max **leverage** and *no* KYC here.\n\n## First section {#first-section}\n\nUse a <em>V</em>PN.\n" }),
	});
	assert.equal(JSON.parse(qaText).items[0].a, "Trade with no KYC.", "the page reads the decoded answer");
	const rulesFor = async (type, name) => problemsOf((await check({ type, files: [join(directory, name)] }))).map((problem) => problem.rule);
	assert.ok((await rulesFor("market-qa", "qa/en.json")).includes("R12"), "an escaped answer is checked as the page shows it");
	assert.ok((await rulesFor("ui", "common/en.json")).includes("R5"), "an escaped dictionary value is checked as the page shows it");
	assert.ok((await rulesFor("learn", "escaped/en.md")).includes("R12"), "an escaped front matter value is checked as the page shows it");
	const emphasis = problemsOf((await check({ type: "learn", files: [join(directory, "emphasis/en.md")] })));
	assert.deepEqual(
		emphasis.filter((problem) => ["R5", "R12"].includes(problem.rule)).map((problem) => [problem.line, problem.rule]),
		[
			[20, "R5"],
			[20, "R12"],
			[24, "R12"],
		],
		JSON.stringify(emphasis),
	);
	assert.equal(emphasis.filter((problem) => problem.rule === "R5").length, 1, "a wording found raw and as shown is one problem");
});

// --------------------------------------------------------------------------------------------------------------
// Feature words (acceptance 11)

test("a draft or Q&A file that names a product feature without claims is reported (R14)", async () => {
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	qa.items[0].a = "You can place a TWAP order on this market from the terminal.";
	const directory = tempDir({
		"article/en.md": draft({ body: "The terminal supports scale orders and reduce-only.\n\n## First section {#first-section}\n\nText.\n" }),
		"qa/en.json": JSON.stringify(qa, null, "\t"),
		"cited/en.md": draft({ claims: ["orders.scale"], body: "The terminal supports scale orders.\n\n## First section {#first-section}\n\nText.\n" }),
		// Review round 1, item 7: emphasis inside a feature word, and the everyday wording of email sign-in.
		"emphasis/en.md": draft({ body: "Use stop **market** orders.\n\n## First section {#first-section}\n\nText.\n" }),
		"login/en.md": draft({ body: "You can log in with your email address.\n\n## First section {#first-section}\n\nText.\n" }),
		"ja/ja.md": draft({
			locale: "ja",
			translatedFrom: 1,
			title: "注文の種類についての説明です",
			description: "この原稿は注文の種類について説明するテスト用の原稿です。",
			keyPoints: ["ひとつめの要点です。", "ふたつめの要点です。", "みっつめの要点です。"],
			body: "ポジションに損切りを設定できます。これはテスト用の文章です。\n\n## 最初の節 {#first-section}\n\nここに本文が入ります。\n",
		}),
	});
	const article = problemsOf((await check({ type: "learn", files: [join(directory, "article/en.md")] }))).filter((problem) => problem.rule === "R14");
	assert.deepEqual(article.map((problem) => /\((.+?)\)/.exec(problem.message)[1]).sort(), ["order.reduce-only", "order.scale"]);
	assert.equal(article[0].line, 20);
	const answer = problemsOf((await check({ type: "market-qa", files: [join(directory, "qa/en.json")] }))).filter((problem) => problem.rule === "R14");
	assert.deepEqual(answer.map((problem) => /\((.+?)\)/.exec(problem.message)[1]), ["order.twap"]);
	const cited = problemsOf((await check({ type: "learn", files: [join(directory, "cited/en.md")] }))).filter((problem) => problem.rule === "R14");
	assert.deepEqual(
		cited.map((problem) => problem.message),
		['claim "orders.scale" is not in src/config/feature-claims.ts'],
		"with claims the feature words pass; the claim itself must be registered",
	);
	const termsOf = async (name) =>
		problemsOf((await check({ type: "learn", files: [join(directory, name, "en.md")] })))
			.filter((problem) => problem.rule === "R14")
			.map((problem) => /\((.+?)\)/.exec(problem.message)[1]);
	assert.ok((await termsOf("emphasis")).includes("order.stop-market"), "an emphasised word is read as shown");
	assert.deepEqual((await termsOf("login")), ["signin.email"]);
	const japanese = problemsOf((await check({ type: "learn", files: [join(directory, "ja/ja.md")] }))).filter((problem) => problem.rule === "R14");
	assert.deepEqual(japanese.map((problem) => /\((.+?)\)/.exec(problem.message)[1]), ["ja.order-types"]);
});

test("every feature term compiles and names where the feature was confirmed", async () => {
	const { terms } = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "scripts/content-rules/feature-terms.json"), "utf8"));
	const ids = new Set();
	for (const term of terms) {
		assert.ok(!ids.has(term.id), `duplicate ${term.id}`);
		ids.add(term.id);
		assert.ok(term.source && term.category, term.id);
		assert.doesNotThrow(() => new RegExp(term.pattern, term.flags), term.id);
		assert.doesNotMatch(term.flags, /[gy]/, term.id);
	}
});

// --------------------------------------------------------------------------------------------------------------
// Translations against the English draft (acceptance 5)

test("a faithful translation passes against its English draft", async () => {
	for (const file of ["tests/fixtures/check-content/normal/ja.md", "tests/fixtures/check-content/normal/zh-hans.md"]) {
		const result = (await check({ type: "learn", files: [file], against: "tests/fixtures/check-content/normal/en.md" }));
		assert.deepEqual(result.files[0].problems, [], file);
		assert.equal(result.ok, true);
	}
});

test("a translation that drops a token, changes a number, loses a section or swaps an anchor is reported", async () => {
	const english = draft({
		revision: 3,
		body: [
			"The fee is {{value:fee.taker.base}} and the cap is 3 markets. See [risk](/risk/) and [the markets](/markets/).",
			"",
			"## First section {#first-section}",
			"",
			"The first section has 2 examples, a ratio of 10.5 and a change of -10.",
			"",
			"## Second section {#second-section}",
			"",
			"The second section links to [the terms](/terms/#22-restricted-persons) and [the list][list].",
			"",
			"[list]: /markets/",
		].join("\n"),
	});
	const japanese = (body, { translatedFrom = 3 } = {}) =>
		draft({
			locale: "ja",
			revision: 1,
			translatedFrom,
			title: "永続契約についてのテスト原稿です",
			description: "検査のためのテスト用の短い説明文です。",
			keyPoints: ["ひとつめの要点です。", "ふたつめの要点です。", "みっつめの要点です。"],
			body,
		});
	// Legal pages are linked at their English path; other site pages may be linked in the translation's own directory.
	const faithful = [
		"手数料は {{value:fee.taker.base}} で、上限は 3 市場です。[リスク](/risk/)と[市場一覧](/ja/markets/)を参照してください。",
		"",
		"## 最初の節 {#first-section}",
		"",
		"最初の節には 2 つの例、10.5 の比率と -10 の変化があります。",
		"",
		"## 二番目の節 {#second-section}",
		"",
		"二番目の節は[規約](/terms/#22-restricted-persons)と[一覧][list]にリンクします。",
		"",
		"[list]: /ja/markets/",
	].join("\n");
	const variants = {
		faithful,
		"dropped token": faithful.replace("{{value:fee.taker.base}}", "所定の料率"),
		"changed number": faithful.replace("2 つの例", "4 つの例"),
		"decimal moved": faithful.replace("10.5 の比率", "105 の比率"),
		"sign dropped": faithful.replace("-10 の変化", "10 の変化"),
		"missing section": faithful.split("\n## 二番目の節")[0],
		"swapped anchor": faithful.replace("{#second-section}", "{#other-section}"),
		"changed link": faithful.replace("/terms/#22-restricted-persons", "/terms/#23-no-evasion"),
		"other language": faithful.replace("[リスク](/risk/)と[市場一覧](/ja/markets/)", "[リスク](/risk/)と[市場一覧](/de/markets/)"),
		"legal page translated": faithful.replace("[リスク](/risk/)", "[リスク](/ja/risk/)"),
		"reference changed": faithful.replace("[list]: /ja/markets/", "[list]: /privacy/"),
		"html link changed": faithful.replace("[規約](/terms/#22-restricted-persons)", "<a href='/privacy/'>規約</a>"),
	};
	const files = { "en.md": english };
	for (const [name, body] of Object.entries(variants)) files[`${name.replaceAll(" ", "-")}/ja.md`] = japanese(body);
	// Stale (shared contract §4.2): an older translation is not compared, but its own wording is still checked.
	files["stale/ja.md"] = japanese(variants["swapped anchor"].replace("{{value:fee.taker.base}}", "所定の料率"), { translatedFrom: 2 });
	files["stale-wording/ja.md"] = japanese(`${faithful}\n\n最大レバレッジで取引できます。`, { translatedFrom: 2 });
	files["ahead/ja.md"] = japanese(faithful, { translatedFrom: 4 });
	const directory = tempDir(files);
	// The English draft must pass on its own (review round 2, item 2), so its token is registered here.
	const run = async (name) => problemsOf((await check({ type: "learn", files: [join(directory, name, "ja.md")], against: join(directory, "en.md"), valueIds: ["fee.taker.base"] })));
	// The English draft writes numbers, which are its own numbers problems since integration round 1 (every number is
	// reported); those are forwarded as "has a problem of its own" and left out here.
	const translationProblems = async (name) =>
		(await run(name)).filter((problem) => problem.rule === "translation" && !/has a problem of its own \(numbers/.test(problem.message)).map((problem) => problem.message);
	const reports = async (name, pattern) => assert.ok((await translationProblems(name)).some((message) => pattern.test(message)), `${name}: ${(await translationProblems(name)).join(" | ")}`);
	assert.deepEqual((await translationProblems("faithful")), []);
	await reports("dropped-token", /the lead: missing value tokens "fee\.taker\.base"/);
	await reports("changed-number", /#first-section: missing numbers "2"/);
	await reports("changed-number", /#first-section: numbers "4" not in the English draft/);
	// Numbers are compared in canonical form since round 3 (review round 2, blocking 2): "10.5", not "10|5".
	await reports("decimal-moved", /#first-section: missing numbers "10\.5"/);
	await reports("sign-dropped", /#first-section: missing numbers "-10"/);
	await reports("missing-section", /sections differ from the English draft/);
	await reports("swapped-anchor", /sections differ.*found #first-section, #other-section/);
	await reports("changed-link", /missing links "\/terms\/#22-restricted-persons"/);
	await reports("other-language", /the lead: links "\/de\/markets\/" not in the English draft/);
	await reports("legal-page-translated", /the lead: links "\/ja\/risk\/" not in the English draft/);
	await reports("reference-changed", /#second-section: links "\/privacy\/" not in the English draft/);
	await reports("html-link-changed", /#second-section: links "\/privacy\/" not in the English draft/);
	assert.ok((await run("html-link-changed")).some((problem) => problem.rule === "structure" && problem.message.startsWith('raw HTML "<a href=')), "and the HTML link is raw HTML (decision 1)");
	assert.deepEqual((await translationProblems("stale")), [], "a stale translation's anchors and tokens are not compared");
	assert.ok((await run("stale-wording")).some((problem) => problem.rule === "R5"), "a stale translation's wording is still checked");
	await reports("ahead", /translatedFrom is 4 but the English draft is only revision 3/);
});

test("problems of the English draft itself are reported on its translations, not dropped", async () => {
	const english = readFileSync(join(FIXTURES, "normal/en.md"), "utf8").replace("nativeReviewed: false", "nativeReviewed: maybe");
	const directory = tempDir({ "en.md": english });
	const result = (await check({ type: "learn", files: ["tests/fixtures/check-content/normal/ja.md"], against: join(directory, "en.md") }));
	assert.equal(result.ok, false);
	assert.ok(
		problemsOf(result).some((problem) => problem.rule === "translation" && /English draft .* has a problem of its own \(front-matter\): "nativeReviewed" must be true or false/.test(problem.message)),
		JSON.stringify(problemsOf(result)),
	);
});

test("a Q&A translation keeps the English items, tokens and numbers", async () => {
	const english = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	const japanese = {
		...english,
		locale: "ja",
		translatedFrom: 1,
		items: [
			{ ...english.items[0], q: "TSM の無期限先物とは", a: "デプロイヤーが定める参照価格に連動する無期限先物です。株式ではなく、所有権も与えません。" },
			{ ...english.items[1], q: "TSM の価格はどこから来るのか", a: "参照価格はデプロイヤーが公開しています。このページからその仕様にリンクしています。" },
		],
	};
	const swapped = { ...japanese, items: [japanese.items[1], japanese.items[0]] };
	const directory = tempDir({ "en.json": JSON.stringify(english), "ok/ja.json": JSON.stringify(japanese), "swapped/ja.json": JSON.stringify(swapped) });
	const run = async (name) => (await check({ type: "market-qa", files: [join(directory, name, "ja.json")], against: join(directory, "en.json") }));
	assert.deepEqual(problemsOf((await run("ok"))), []);
	assert.ok(problemsOf((await run("swapped"))).some((problem) => problem.rule === "translation" && /items differ/.test(problem.message)));
});

// --------------------------------------------------------------------------------------------------------------
// Writing system (acceptance 6) and residual English

test("a simplified draft labelled traditional and an English draft labelled Japanese are reported", async () => {
	const zhHant = validateLocaleList(
		{
			locale: "zh-Hant",
			source: "test",
			entries: [{ id: "zh-hant.test", rule: "R3", pattern: "市值", flags: "u", positive: ["市值很高"], negative: ["估值"], why: "test" }],
		},
		{ file: "zh-Hant.json" },
	);
	const ruleSet = { ...RULES, localeLists: new Map([...RULES.localeLists, ["zh-Hant", zhHant]]) };
	const simplified = readFileSync(join(FIXTURES, "normal/zh-hans.md"), "utf8");
	const englishText = readFileSync(join(FIXTURES, "normal/en.md"), "utf8");
	const directory = tempDir({
		"zh-hant.md": simplified.replace("locale: zh-Hans", "locale: zh-Hant"),
		"ja.md": englishText.replace("locale: en", "locale: ja").replace("revision: 2", "revision: 1\ntranslatedFrom: 2"),
	});
	const traditional = problemsOf((await check({ type: "learn", files: [join(directory, "zh-hant.md")] }, ruleSet)));
	assert.ok(traditional.some((problem) => problem.rule === "script" && /simplified-only characters/.test(problem.message)), JSON.stringify(traditional));
	const japanese = problemsOf((await check({ type: "learn", files: [join(directory, "ja.md")] })));
	assert.ok(japanese.some((problem) => problem.rule === "script" && /no kana/.test(problem.message)));
	assert.ok(japanese.some((problem) => problem.rule === "residual-english"));
	assert.deepEqual(problemsOf((await check({ type: "learn", files: ["tests/fixtures/check-content/normal/zh-hans.md"] }))), []);
});

test("the residual-English share ignores contract codes, tokens and names kept in Latin script", async () => {
	const directory = tempDir({
		"ja.md": draft({
			locale: "ja",
			translatedFrom: 1,
			title: "Hyperliquid の HIP-3 市場とは何か",
			description: "Hyperliquid の HIP-3 市場について、USDC と Arbitrum の名前を残して説明します。",
			keyPoints: ["xyz:TSM は HIP-3 市場の例です。", '"{{value:brand.name}} はインターフェースです。"', "Hyperliquid の USDC を使います。"],
			body: "Hyperliquid の HIP-3 市場では xyz:TSM や xyz:NVDA が取引されます。USDC は Arbitrum から入ります。\n\n## 最初の節 {#first-section}\n\nHyperliquid と HyperCore の説明です。\n",
		}),
		"untranslated/ja.md": draft({
			locale: "ja",
			translatedFrom: 1,
			title: "テスト",
			description: "テストです。",
			keyPoints: ["ひとつ。", "ふたつ。", "みっつ。"],
			body: "これは The lead paragraph was left in English and nobody translated this part of the text at all です。\n\n## 最初の節 {#first-section}\n\nThe first section is also still in English, which the checker reports.\n",
		}),
	});
	const kept = problemsOf((await check({ type: "learn", files: [join(directory, "ja.md")] }))).filter((problem) => ["script", "residual-english"].includes(problem.rule));
	assert.deepEqual(kept, []);
	const left = problemsOf((await check({ type: "learn", files: [join(directory, "untranslated/ja.md")] })));
	assert.ok(left.some((problem) => problem.rule === "residual-english"), JSON.stringify(left));
});

// --------------------------------------------------------------------------------------------------------------
// Interface dictionaries (deliverable 5, acceptance 10)

test("every interface dictionary of the three namespaces passes the checker as --type ui", async () => {
	const root = resolve(WEBSITE_ROOT, "src/i18n/ui");
	const files = UI_NAMESPACES.flatMap((namespace) =>
		readdirSync(join(root, namespace))
			.filter((name) => name.endsWith(".json"))
			.map((name) => relative(REPO_ROOT, join(root, namespace, name))),
	);
	assert.ok(files.length >= UI_NAMESPACES.length, "each namespace has at least its English dictionary");
	const run = cli("--type", "ui", ...files);
	assert.equal(run.status, 0, run.stdout || run.stderr);
	assert.deepEqual(
		run.json.files.map((file) => file.file),
		files,
	);
	for (const file of run.json.files) assert.deepEqual([file.type, file.risk, file.riskBasis, file.problems], ["ui", "normal", "no-facts", []], file.file);
});

test("a forbidden wording in a dictionary is reported", async () => {
	const common = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "src/i18n/ui/common/en.json"), "utf8"));
	const directory = tempDir({
		"common/en.json": JSON.stringify({ ...common, "cta.trade": "Trade with max leverage" }, null, "\t"),
		"learn/ja.json": JSON.stringify({ "date.published": "{date} に公開。最大レバレッジで取引できます。" }, null, "\t"),
		"markets/zh-hans.json": JSON.stringify({ "cta.trade": "在这里买特斯拉股票" }, null, "\t"),
	});
	const result = (await check({ type: "ui", files: ["common/en.json", "learn/ja.json", "markets/zh-hans.json"].map((file) => join(directory, file)) }));
	assert.equal(result.ok, false);
	assert.deepEqual(
		result.files.map((file) => [file.locale, file.problems.map((problem) => problem.rule)]),
		[
			["en", ["R5"]],
			["ja", ["R5"]],
			["zh-Hans", ["R2"]],
		],
	);
	assert.equal(result.files[0].problems[0].line, Object.keys(common).length + 2, "the line of the offending entry");
});

// --------------------------------------------------------------------------------------------------------------
// Review round 2 (Codex, 2026-11-29, range 53a62b6b..a82dcae4). Each test names the item it closes.

const FORMAL = loadRuleSet();
const numberProblems = (result) =>
	problemsOf(result)
		.filter((problem) => problem.rule === "numbers")
		.map((problem) => /"(.+?)"/.exec(problem.message)[1]);

/** A clean draft of `locale` whose first section holds `sentence`. */
function sentenceDraft(locale, sentence) {
	return draft({
		locale,
		...(locale === "en" ? {} : { translatedFrom: 1 }),
		body: `The lead paragraph answers the question in two sentences.\n\n## First section {#first-section}\n\n${sentence}\n`,
	});
}

test("market numbers are read as the reader sees them and joined by a hyphen (round 2, blocking 1)", async () => {
	const directory = tempDir({
		"emphasis/en.md": sentenceDraft("en", "The funding interval is **8** hours and minimum order is 10 **contracts**."),
		"hyphen/en.md": sentenceDraft("en", "Check the 24-hour trading volume before you trade."),
		"split/en.md": sentenceDraft("en", "Funding settles every <em>8</em>\nhours."),
		"code/en.md": sentenceDraft("en", "The settings file reads:\n\n    funding interval: 8 hours\n\nNothing else."),
		"invisible/en.md": sentenceDraft("en", "The funding interval is 8\u200Bhours, then 9\u00ADhours, then 10<!-- note -->hours."),
		"dash/en.md": sentenceDraft("en", "Check the 24–hour trading volume."),
		"heading/en.md": draft({
			body: "The lead paragraph answers the question.\n\n## The funding interval {#first-section}\n\nIt is 8 hours.\n\n## Reading {#reading}\n\nRead this in 2 minutes.\n",
		}),
	});
	const run = async (name) => numberProblems((await check({ type: "learn", files: [join(directory, name, "en.md")] })));
	// Every number is reported since integration round 1 (decision 2), whatever its unit or heading.
	assert.deepEqual((await run("emphasis")), ["8", "10"]);
	assert.deepEqual((await run("hyphen")), ["24"]);
	assert.deepEqual((await run("split")), ["8"], "a number split from its unit by a tag (refused as raw HTML) and a line break");
	assert.deepEqual((await run("code")), ["8"], "an indented code block is text the reader sees (integration round 3, C blocking)");
	assert.deepEqual((await run("invisible")), ["8", "9", "10"], "a zero-width space, a soft hyphen or an HTML comment between them changes nothing");
	assert.deepEqual((await run("dash")), ["24"]);
	assert.deepEqual((await run("heading")), ["8", "2"], "a reading time is a number too");
});

// Ten languages: every number is reported, a market parameter and a reading time or a count of the article's own
// content alike (round 2, important 6; integration round 1, decision 2: no allow list).
const MARKET_NUMBER_CASES = {
	en: { market: "The funding interval is 8 hours and the minimum order is 10 contracts.", ordinary: ["Read this in 2 minutes. This article compares 10 contracts.", ["2", "10"]] },
	"zh-Hans": { market: "资金费率每 8 小时结算一次，最小下单量为 10 张合约。", ordinary: ["2 分钟读完。本文比较 10 份合约。这段视频长 5 分钟。", ["2", "10", "5"]] },
	"zh-Hant": { market: "資金費率每 8 小時結算一次，最小下單量為 10 張合約。", ordinary: ["2 分鐘讀完。本文比較 10 份合約。", ["2", "10"]] },
	ja: { market: "資金調達は 8 時間ごとに精算され、最小注文数量は 10 枚です。", ordinary: ["この記事は 2 分で読めます。この記事では 10 契約を比べます。", ["2", "10"]] },
	ko: { market: "펀딩은 8시간마다 정산되며 최소 주문 수량은 10계약입니다.", ordinary: ["이 글은 2분이면 읽을 수 있습니다. 이 글은 10계약을 비교합니다.", ["2", "10"]] },
	es: { market: "El intervalo de financiación es de 8 horas y la orden mínima es de 10 contratos.", ordinary: ["Lee este artículo en 2 minutos. Este artículo compara 10 contratos.", ["2", "10"]] },
	fr: { market: "L’intervalle de financement est de 8 heures et l’ordre minimum est de 10 contrats.", ordinary: ["Lisez cet article en 2 minutes. Cet article compare 10 contrats.", ["2", "10"]] },
	de: { market: "Das Funding-Intervall beträgt 8 Stunden und die Mindestorder 10 Kontrakte.", ordinary: ["Lesezeit: 2 Minuten. Dieser Artikel vergleicht 10 Kontrakte.", ["2", "10"]] },
	ar: { market: "فترة التمويل ٨ ساعات والحد الأدنى للأمر 10 عقود.", ordinary: ["اقرأ هذا المقال في 2 دقائق. يقارن هذا المقال بين 10 عقود.", ["2", "10"]] },
	hi: { market: "फंडिंग का अंतराल 8 घंटे है और न्यूनतम ऑर्डर 10 अनुबंध है।", ordinary: ["इसे 2 मिनट में पढ़ें। यह लेख 10 अनुबंध की तुलना करता है।", ["2", "10"]] },
};

test("every number is reported in all ten languages, a reading time and a content count too (round 2, important 6; decision 2)", async () => {
	assert.deepEqual(Object.keys(MARKET_NUMBER_CASES).sort(), ["ar", "de", "en", "es", "fr", "hi", "ja", "ko", "zh-Hans", "zh-Hant"]);
	const files = {};
	for (const [locale, { market, ordinary }] of Object.entries(MARKET_NUMBER_CASES)) {
		files[`market-${locale}/${locale.toLowerCase()}.md`] = sentenceDraft(locale, market);
		files[`ordinary-${locale}/${locale.toLowerCase()}.md`] = sentenceDraft(locale, ordinary[0]);
	}
	const directory = tempDir(files);
	for (const [locale, { ordinary }] of Object.entries(MARKET_NUMBER_CASES)) {
		const run = async (kind) => numberProblems((await check({ type: "learn", files: [join(directory, `${kind}-${locale}`, `${locale.toLowerCase()}.md`)] }, FORMAL)));
		assert.deepEqual((await run("market")), ["8", "10"], `${locale}: the market parameters are reported (Arabic-Indic digits too)`);
		assert.deepEqual((await run("ordinary")), ordinary[1], `${locale}: a reading time and a content count are numbers`);
	}
});

test("with --against, the English draft's own rule problems are reported on the translation (round 2, blocking 2)", async () => {
	const english = readFileSync(join(FIXTURES, "normal/en.md"), "utf8").replace(
		"Read [the risk disclosure](/risk/) before you trade.",
		"Read [the risk disclosure](/risk/) before you trade. No KYC. Use stop **market** orders.",
	);
	const directory = tempDir({ "en.md": english });
	assert.deepEqual(
		[...new Set(problemsOf((await check({ type: "learn", files: [join(directory, "en.md")] }))).map((problem) => problem.rule))].sort(),
		["R12", "R14"],
		"the English draft alone fails R12 and R14",
	);
	const run = cli("--type", "learn", "--against", join(directory, "en.md"), "apps/website/tests/fixtures/check-content/normal/ja.md");
	assert.equal(run.status, 1, run.stdout);
	const messages = run.json.files[0].problems.filter((problem) => problem.rule === "translation").map((problem) => problem.message);
	assert.ok(messages.some((message) => /English draft .* has a problem of its own \(R12, line 28\): "No KYC"/.test(message)), messages.join("\n"));
	assert.ok(messages.some((message) => /English draft .* has a problem of its own \(R14, line 28\)/.test(message)), messages.join("\n"));
});

test("reference links resolve label to target; Q&A questions keep their numbers and links (round 2, important 3)", async () => {
	const english = draft({
		body: "The lead paragraph links [the risk page][r].\n\n## First section {#first-section}\n\nThe first section.\n\n[r]: /risk/\n",
	});
	const japanese = (lead) =>
		draft({
			locale: "ja",
			translatedFrom: 1,
			title: "永続契約についてのテスト原稿です",
			description: "検査のためのテスト用の短い説明文です。",
			keyPoints: ["ひとつめの要点です。", "ふたつめの要点です。", "みっつめの要点です。"],
			body: `${lead}\n\n## 最初の節 {#first-section}\n\n最初の節です。\n\n[r]: /risk/\n`,
		});
	const directory = tempDir({
		"en.md": english,
		"faithful/ja.md": japanese("リード段落は[リスクのページ][r]にリンクします。"),
		"broken/ja.md": japanese("リード段落は[参照][missing]にリンクします。"),
		"collapsed/ja.md": japanese("リード段落は[r][]にリンクします。"),
	});
	const run = async (name) => problemsOf((await check({ type: "learn", files: [join(directory, name, "ja.md")], against: join(directory, "en.md") })));
	assert.deepEqual((await run("faithful")), []);
	assert.deepEqual((await run("collapsed")), [], "a collapsed reference resolves too");
	const broken = (await run("broken")).map((problem) => `${problem.rule} ${problem.message}`);
	// The reference without a definition renders as its text, which the DOM cannot tell from escaped brackets
	// (integration round 1, F minor 2): it is no structure problem, and the lost link is a translation problem.
	assert.ok(!broken.some((message) => message.startsWith("structure ")), broken.join("\n"));
	assert.ok(broken.some((message) => /^translation the lead: missing links "\/risk\/" of the English draft/.test(message)), broken.join("\n"));

	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	qa.items[0].q = "How do 2 [examples](/risk/) work?";
	const items = (q) => [
		{ ...qa.items[0], q, a: "デプロイヤーが定める参照価格に連動する無期限先物です。株式ではなく、所有権も与えません。" },
		{ ...qa.items[1], q: "TSM の価格はどこから来るのか", a: "参照価格はデプロイヤーが公開しています。このページからその仕様にリンクしています。" },
	];
	const qaDirectory = tempDir({
		"en.json": JSON.stringify(qa),
		"ok/ja.json": JSON.stringify({ ...qa, locale: "ja", translatedFrom: 1, items: items("2 つの[例](/risk/)はどういう仕組みですか？") }),
		"changed/ja.json": JSON.stringify({ ...qa, locale: "ja", translatedFrom: 1, items: items("3 つの[例](/privacy/)はどういう仕組みですか？") }),
	});
	// The English question's number is the English file's own problem (forwarded); the comparison is what is tested.
	const qaRun = async (name) =>
		problemsOf((await check({ type: "market-qa", files: [join(qaDirectory, name, "ja.json")], against: join(qaDirectory, "en.json") })))
			.filter((problem) => problem.rule === "translation" && !/has a problem of its own \(numbers/.test(problem.message))
			.map((problem) => problem.message);
	assert.deepEqual((await qaRun("ok")), []);
	assert.deepEqual((await qaRun("changed")).sort(), [
		'qa-what-is-tsm question: links "/privacy/" not in the English draft',
		'qa-what-is-tsm question: missing links "/risk/" of the English draft',
		'qa-what-is-tsm question: missing numbers "2" of the English draft',
		'qa-what-is-tsm question: numbers "3" not in the English draft',
	]);
});

test("code blocks end where CommonMark ends them; raw HTML and quoted headings and split contract codes are found (round 2, important 5)", async () => {
	const directory = tempDir({
		"indented/en.md": sentenceDraft("en", "An example of a banned line:\n\n    No KYC\n\nBack to prose."),
		"quoted/en.md": sentenceDraft("en", "> ```\n> No KYC\n> ```\n\nBack to prose."),
		"longer/en.md": sentenceDraft("en", "````\n```\nNo KYC\n````\n\nBack to prose."),
		"list/en.md": sentenceDraft("en", "- A list item.\n\n    No KYC in the list item's second paragraph, which is prose."),
		"after/en.md": sentenceDraft("en", "> ```\n> code\n\nNo KYC after the quote ends its fence."),
		"headings/en.md": sentenceDraft("en", "<h1>Heading</h1>\n\n> ## Nested heading\n\nText with `<h2>` in a code span."),
		"codes/en.md": sentenceDraft("en", "Trade xyz:**Q** or dex2:**ZZZ** here."),
	});
	const rules = async (name) => problemsOf((await check({ type: "learn", files: [join(directory, name, "en.md")] })));
	// The No KYC line is code, and code is read as the reader sees it (integration round 3, C blocking).
	for (const name of ["indented", "quoted", "longer"]) assert.deepEqual((await rules(name)).map((problem) => problem.rule), ["R12"], `${name}: the No KYC line is code`);
	assert.ok((await rules("list")).some((problem) => problem.rule === "R12"), "four spaces inside a list item are its paragraph, not code");
	assert.ok((await rules("after")).some((problem) => problem.rule === "R12"), "a fence inside a blockquote ends with the blockquote");
	assert.deepEqual(
		(await rules("headings")).map((problem) => [problem.rule, problem.message.slice(0, 40)]),
		[
			["structure", 'an H1 in the body ("Heading"), also insi'],
			["structure", 'an H2 inside a quote ("Nested heading");'],
			["structure", 'an H2 without an anchor ("Nested heading'],
			["structure", 'raw HTML "<h1>Heading</h1>": a draft is '],
			// The code span `<h2>` is no HTML, but its digit is a number the reader sees (integration round 3, C blocking).
			["numbers", 'number "2" in ##line-26: every number a '],
		],
	);
	assert.deepEqual(
		(await rules("codes")).filter((problem) => problem.rule === "contracts").map((problem) => problem.message),
		["xyz:Q is not in the market snapshot", "dex2:ZZZ is not in the market snapshot"],
	);
});

test("an out-of-range character reference reads as U+FFFD instead of ending the run (round 2, minor 7)", async () => {
	const directory = tempDir({ "en.md": sentenceDraft("en", "A character &#99999999; and &#xD800; and &#0; in the text.") });
	const run = cli("--type", "learn", join(directory, "en.md"));
	// &#99999999; is no character reference to CommonMark (eight digits), so the reader sees it as typed, digits and
	// all: one numbers problem, and no crash.
	assert.equal(run.status, 1, run.stderr);
	assert.equal(run.json.files.length, 1);
	assert.deepEqual(run.json.files[0].problems.map((problem) => [problem.rule, /"(.+?)"/.exec(problem.message)[1]]), [["numbers", "99999999"]]);
});

test("value tokens are written exactly as work package C reads them (round 2, merge seam 11)", async () => {
	const directory = tempDir({
		"spaced/en.md": sentenceDraft("en", "The brand is {{ value:brand.name }} here."),
		"exact/en.md": sentenceDraft("en", "The brand is {{value:brand.name}} here."),
		"capital/en.md": sentenceDraft("en", "The brand is {{value:Brand.Name}} here."),
	});
	const values = async (name) =>
		problemsOf((await check({ type: "learn", files: [join(directory, name, "en.md")], valueIds: ["brand.name", "Brand.Name"] })))
			.filter((problem) => problem.rule === "values")
			.map((problem) => problem.message);
	assert.deepEqual((await values("exact")), []);
	assert.ok((await values("spaced")).some((message) => message.startsWith('"{{ value:brand.name }}" is a malformed token')), (await values("spaced")).join("\n"));
	assert.ok((await values("capital")).some((message) => message.includes("malformed")), "ids are a-z, 0-9, . and -");
});

test("a validity table's numbers allow a worked example's numbers in the sections the fact anchors (round 2, merge seam 11)", async () => {
	const body = [
		"The lead has no numbers.",
		"",
		"## Worked example {#worked-example}",
		"",
		"Assume a 1,000 USDC position and a 0.045% fee: the fee is 0.45 USDC.",
		"",
		"## Other section {#other-section}",
		"",
		"A 0.045% fee here is not part of the example.",
	].join("\n");
	const german = [
		"Der Einleitungsabsatz enthält keine Zahlen.",
		"",
		"## Rechenbeispiel {#worked-example}",
		"",
		"Angenommen, eine Position von 1.000 USDC und eine Gebühr von 0,045 %: Die Gebühr beträgt 0,45 USDC.",
		"",
		"## Anderer Abschnitt {#other-section}",
		"",
		"Eine Gebühr von 0,045 % gehört hier nicht zum Beispiel.",
	].join("\n");
	const fact = { id: "F1", critical: true, checkedOn: "2026-11-29", validUntil: "2027-02-27", anchors: ["worked-example"], dependsOn: [], numbers: ["1000", "0.045", "0.45"] };
	const table = (facts) => JSON.stringify({ key: "learn/fixture-test", revision: 1, criticalChangedInRevision: 1, facts });
	const answers = "\n  - group: test.what_is\n    anchor: other-section";
	const directory = tempDir({
		"en.md": draft({ body, answers }),
		"de.md": draft({ locale: "de", translatedFrom: 1, body: german, answers }),
		"validity.json": table([fact]),
		"plain.json": table([{ ...fact, critical: false }]),
		"bad.json": table([{ ...fact, numbers: ["1,000"] }]),
	});
	const run = async (file, facts) => numberProblems((await check({ type: "learn", files: [join(directory, file)], facts: join(directory, facts) }, FORMAL)));
	assert.deepEqual((await run("en.md", "validity.json")), ["0.045"], "the example's numbers pass in its section; the same rate elsewhere is reported");
	assert.deepEqual((await run("de.md", "validity.json")), ["0,045"], "German writes the same numbers with a decimal comma");
	assert.deepEqual((await run("en.md", "plain.json")).length, 4, "a fact that is not critical allows nothing");
	await assert.rejects(async () => (await check({ type: "learn", files: [join(directory, "en.md")], facts: join(directory, "bad.json") })), CheckerUsageError);
});
