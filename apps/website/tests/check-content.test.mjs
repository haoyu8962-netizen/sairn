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

test("the three standard-output fixtures match the command's output, rulesVersion aside", () => {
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

test("a file with a problem exits 1 and still prints the JSON result", () => {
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

test("usage and internal errors exit 2 and print nothing on standard output", () => {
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

test("the module refuses the same usage errors with CheckerUsageError", () => {
	assert.throws(() => check({ type: "page", files: ["x.md"] }), CheckerUsageError);
	assert.throws(() => check({ type: "learn", files: [] }), CheckerUsageError);
	assert.throws(() => check({ type: "ui", files: ["src/i18n/ui/common/en.json"], against: "x.json" }), CheckerUsageError);
	assert.throws(() => check({ type: "learn", files: ["tests/fixtures/check-content/normal/ja.md"], against: "" }), CheckerUsageError);
	assert.throws(() => check({ type: "learn", files: ["tests/fixtures/check-content/high-risk/en.md"], facts: "" }), CheckerUsageError);
	assert.throws(() => check({ type: "learn", files: [""] }), CheckerUsageError);
	assert.throws(() => check({ type: "learn", files: ["tests/fixtures/check-content/normal/ja.md"] }, loadRuleSet({ localesDir: tempDir({}) })), CheckerUsageError);
});

// --------------------------------------------------------------------------------------------------------------
// Risk level (acceptance 4)

test("risk comes from the content: the fact table, the rules and fee or margin tokens", () => {
	const highRisk = "tests/fixtures/check-content/high-risk/en.md";
	const facts = "tests/fixtures/check-content/high-risk/facts.json";
	const withFacts = check({ type: "learn", files: [highRisk], facts }).files[0];
	assert.deepEqual([withFacts.risk, withFacts.riskBasis], ["high", "facts"]);
	const withoutFacts = check({ type: "learn", files: [highRisk] }).files[0];
	assert.deepEqual([withoutFacts.risk, withoutFacts.riskBasis], ["normal", "no-facts"]);
	const normal = check({ type: "learn", files: ["tests/fixtures/check-content/normal/en.md"] }).files[0];
	assert.deepEqual([normal.risk, normal.riskBasis, normal.problems], ["normal", "no-facts", []]);

	const directory = tempDir({
		"rules/en.md": draft({ id: "fixture-rules", rules: ["R1", "R7"] }),
		"plain/en.md": draft({ id: "fixture-plain" }),
		"token/en.md": draft({ id: "fixture-token", body: "The fee is {{value:fee.taker.base}} per fill.\n\n## First section {#first-section}\n\nText.\n" }),
		"margin/en.md": draft({ id: "fixture-margin", body: "Margin is {{value:margin.initial}}.\n\n## First section {#first-section}\n\nText.\n" }),
	});
	const many = check({ type: "learn", files: ["rules", "plain", "token", "margin"].map((name) => join(directory, name, "en.md")) });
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
		assert.equal(check({ type: "learn", files: [file] }).files[0].risk, "high", rule);
	}
	for (const rule of ["R1", "R2", "R3", "R4", "R6", "R9", "R10", "R11", "R14"]) {
		const file = join(directory, `${rule}.md`);
		writeFileSync(file, draft({ rules: [rule] }));
		assert.equal(check({ type: "learn", files: [file] }).files[0].risk, "normal", rule);
	}
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	writeFileSync(join(directory, "en.json"), JSON.stringify({ ...qa, rules: ["R8"] }));
	assert.deepEqual(
		(({ risk, riskBasis }) => [risk, riskBasis])(check({ type: "market-qa", files: [join(directory, "en.json")] }).files[0]),
		["high", "no-facts"],
	);
});

test("a fact table for another draft is reported, and its anchors must exist", () => {
	const directory = tempDir({
		"en.md": draft({ id: "fixture-other" }),
		"facts.json": JSON.stringify({ key: "learn/fixture-something-else", facts: [{ id: "F1", critical: true, anchors: ["missing-section"] }] }),
	});
	const result = check({ type: "learn", files: [join(directory, "en.md")], facts: join(directory, "facts.json") });
	assert.deepEqual(rulesOf(result).sort(), ["facts", "facts"]);
	assert.equal(result.files[0].risk, "high");
});

// --------------------------------------------------------------------------------------------------------------
// rulesVersion

test("rulesVersion changes when any rule, list, word or threshold changes", () => {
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
		"a number pattern": (set) => {
			set.hardCodedNumbers = set.hardCodedNumbers.slice(1);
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

test("structure: no H1, every H2 anchored, anchors valid and unique, answers point at real anchors", () => {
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
	const messages = problemsOf(check({ type: "learn", files: [join(directory, "en.md")] })).map((problem) => `${problem.rule} ${problem.message}`);
	for (const expected of [/structure the body has an H1/, /has no \{#anchor\}/, /"Bad_Anchor" may use only/, /"same" is used twice/, /qa- prefix is reserved/, /answers\[0\] points at #nowhere/]) {
		assert.ok(messages.some((message) => expected.test(message)), `${expected}: ${messages.join("\n")}`);
	}
	assert.ok(messages.some((message) => /has an H1 \("Extra title" underlined with =\)/.test(message)), "a Setext H1 is an H1");
	assert.ok(messages.some((message) => /H2 "Unanchored heading" has no \{#anchor\}/.test(message)), "an ATX heading indented by up to three spaces is a heading");
	assert.ok(messages.some((message) => /"Underlined heading" is a heading underlined with -/.test(message)), "a Setext H2 is reported");
	assert.equal(messages.filter((message) => /has an H1/.test(message)).length, 2, "a # line inside a code fence is not an H1");
	assert.equal(messages.some((message) => /inside an indented code block/.test(message)), false, "four spaces make code, not a heading");
});

test("front matter: required fields, types, translatedFrom only on translations, no unknown fields", () => {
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
	const messages = problemsOf(check({ type: "learn", files: [join(directory, "bad/en.md")] })).map((problem) => problem.message);
	for (const expected of [/"id" must be a slug/, /"title" must be non-empty/, /"description" must be non-empty/, /"revision" must be an integer/, /English draft has no "translatedFrom"/, /"rules" must be a list of distinct plan rules/, /"nativeReviewed" must be true or false/, /unknown field "publishedAt"/, /"keyPoints" must list 3 to 5/]) {
		assert.ok(messages.some((message) => expected.test(message)), `${expected}: ${messages.join("\n")}`);
	}
	const none = check({ type: "learn", files: [join(directory, "none/en.md")] }).files[0];
	assert.ok(none.problems.some((problem) => /no front matter/.test(problem.message)));
	assert.equal(none.risk, "high", "a draft whose front matter cannot be read counts as high-risk");
	const mismatch = check({ type: "learn", files: [join(directory, "mismatch/ja.md")] }).files[0];
	assert.ok(mismatch.problems.some((problem) => /does not match the file name/.test(problem.message)));
});

test("the front matter reader takes the contract's subset and refuses the rest", () => {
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

test("value tokens must be registered and closed; the refusal and the acceptance do not depend on the registry's content", () => {
	const body = [
		`The taker fee is {{value:${UNREGISTERED}}} on this market. A {{broken}} token.`,
		"",
		"## First section {#first-section}",
		"",
		"The maker fee is {{value:fee.taker.base and nothing closes it.",
	].join("\n");
	const directory = tempDir({ "en.md": draft({ body }) });
	const values = (options = {}) =>
		problemsOf(check({ type: "learn", files: [join(directory, "en.md")], ...options }))
			.filter((problem) => problem.rule === "values")
			.map((problem) => [problem.line, problem.message]);
	const refused = values();
	assert.deepEqual(
		refused.map(([line]) => line),
		[20, 20, 24],
		JSON.stringify(refused),
	);
	assert.ok(refused.some(([, message]) => message.includes(`{{value:${UNREGISTERED}}} is not in src/lib/values/registry.ts`)));
	assert.ok(refused.some(([, message]) => /"\{\{broken\}\}" is not a \{\{value:<id>\}\} token/.test(message)));
	assert.ok(refused.some(([, message]) => /unclosed or stray \{\{/.test(message)), "a token without its closing braces is reported");
	// Registered (here: injected) ids pass, whatever the registry holds today.
	const accepted = values({ valueIds: [UNREGISTERED] });
	assert.equal(accepted.some(([, message]) => message.includes(UNREGISTERED)), false, JSON.stringify(accepted));
	assert.equal(accepted.length, 2, "the broken and the unclosed token stay reported");
	// Every id the real registry holds passes (empty before work package C merges, its ids after).
	for (const id of listValueIds()) {
		const file = join(directory, "registered.en.md");
		writeFileSync(file, draft({ body: `The value is {{value:${id}}}.\n\n## First section {#first-section}\n\nText.\n` }));
		assert.deepEqual(problemsOf(check({ type: "learn", files: [file] })).filter((problem) => problem.rule === "values"), [], id);
	}
});

test("hard-coded rates, amounts and market parameters are reported; only a registered worked example's numbers may be written", () => {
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
	const workedExample = { id: "F1", critical: true, condition: "a 1,000 USDC position at a 0.045% taker fee", value: "0.45 USDC", anchors: ["worked-example"] };
	const directory = tempDir({
		"en.md": draft({ body, answers: "\n  - group: test.what_is\n    anchor: other-section" }),
		"facts.json": JSON.stringify({ key: "learn/fixture-test", facts: [workedExample] }),
		// A critical fact about the funding interval, without a worked example's condition (review round 1, item 5).
		"interval.json": JSON.stringify({ key: "learn/fixture-test", facts: [{ id: "F2", critical: true, value: "8 hours", anchors: ["how-funding-works"] }] }),
	});
	const numbers = (facts) =>
		problemsOf(check({ type: "learn", files: [join(directory, "en.md")], ...(facts ? { facts: join(directory, facts) } : {}) }))
			.filter((problem) => problem.rule === "numbers")
			.map((problem) => [problem.line, /"(.+?)"/.exec(problem.message)[1]])
			.sort(byLineThenText);
	const reportedElsewhere = [
		[26, "0.5%"],
		[28, "8 hours"],
		[28, "10 contracts"],
		[32, "0.01%"],
	];
	assert.deepEqual(numbers(), [[24, "0.045%"], [24, "1,000 USDC"], [24, "0.45 USDC"], ...reportedElsewhere].sort(byLineThenText));
	assert.deepEqual(numbers("facts.json"), reportedElsewhere.sort(byLineThenText), "the worked example's own numbers may be written in its section");
	assert.deepEqual(numbers("interval.json").filter(([line]) => line === 28), [[28, "10 contracts"], [28, "8 hours"]], "a plain critical fact exempts nothing");

	// Another number in the worked example's section is still reported: no section is exempt as a whole.
	writeFileSync(join(directory, "en.md"), draft({ body: body.replace("the fee is 0.45 USDC.", "the fee is 0.45 USDC. The actual taker fee is 9%."), answers: "\n  - group: test.what_is\n    anchor: other-section" }));
	assert.deepEqual(numbers("facts.json").filter(([line]) => line === 24), [[24, "9%"]]);
});

function byLineThenText(a, b) {
	return a[0] - b[0] || a[1].localeCompare(b[1]);
}

test("Q&A answers write no numbers at all; contract codes must be in the snapshot", () => {
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	qa.items[0].a = `Trading runs 24/7 and HIP-3 sets the rules; the fee is {{value:${UNREGISTERED}}}.`;
	qa.items[1].a = "Compare it with xyz:NOPE and xyz:NVDA on the page.";
	const directory = tempDir({ "en.json": JSON.stringify(qa, null, "\t") });
	const problems = problemsOf(check({ type: "market-qa", files: [join(directory, "en.json")] }));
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
		problemsOf(check({ type: "market-qa", files: [join(directory, "en.json")], valueIds: [UNREGISTERED] })).filter((problem) => problem.rule === "values"),
		[],
		"a registered token passes in Q&A",
	);
	qa.market = "xyz:NOPE";
	writeFileSync(join(directory, "en.json"), JSON.stringify(qa));
	assert.ok(problemsOf(check({ type: "market-qa", files: [join(directory, "en.json")] })).some((problem) => /market "xyz:NOPE"/.test(problem.message)));
});

test("contract codes with a one-letter code or a prefix with digits are checked too; the English R10 pattern is unchanged", () => {
	const body = "Compare xyz:Q, dex2:ZZZ and para:2Y with xyz:TSM.\n\n## First section {#first-section}\n\nNo code here: ratio:3, https://example.test/a:b.\n";
	const directory = tempDir({ "en.md": draft({ body }) });
	const contracts = problemsOf(check({ type: "learn", files: [join(directory, "en.md")] })).filter((problem) => problem.rule === "contracts");
	assert.deepEqual(contracts.map((problem) => problem.message), ["xyz:Q is not in the market snapshot", "dex2:ZZZ is not in the market snapshot"]);
	assert.equal(ANY_DEX_MARKET.source, "\\b[a-z]{2,8}:[A-Z][A-Z0-9]+\\b", "the R10 pattern shared with copy-contract.test.mjs is not the checker's");
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	qa.items[1].a = "See xyz:Q on the page.";
	writeFileSync(join(directory, "en.json"), JSON.stringify(qa));
	assert.deepEqual(
		problemsOf(check({ type: "market-qa", files: [join(directory, "en.json")] })).filter((problem) => problem.rule === "contracts").map((problem) => problem.message),
		["xyz:Q is not in the market snapshot"],
	);
});

test("the wording rules read parsed JSON and YAML strings and Markdown as shown, not raw bytes", () => {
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
	const rulesFor = (type, name) => problemsOf(check({ type, files: [join(directory, name)] })).map((problem) => problem.rule);
	assert.ok(rulesFor("market-qa", "qa/en.json").includes("R12"), "an escaped answer is checked as the page shows it");
	assert.ok(rulesFor("ui", "common/en.json").includes("R5"), "an escaped dictionary value is checked as the page shows it");
	assert.ok(rulesFor("learn", "escaped/en.md").includes("R12"), "an escaped front matter value is checked as the page shows it");
	const emphasis = problemsOf(check({ type: "learn", files: [join(directory, "emphasis/en.md")] }));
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

test("a draft or Q&A file that names a product feature without claims is reported (R14)", () => {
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
	const article = problemsOf(check({ type: "learn", files: [join(directory, "article/en.md")] })).filter((problem) => problem.rule === "R14");
	assert.deepEqual(article.map((problem) => /\((.+?)\)/.exec(problem.message)[1]).sort(), ["order.reduce-only", "order.scale"]);
	assert.equal(article[0].line, 20);
	const answer = problemsOf(check({ type: "market-qa", files: [join(directory, "qa/en.json")] })).filter((problem) => problem.rule === "R14");
	assert.deepEqual(answer.map((problem) => /\((.+?)\)/.exec(problem.message)[1]), ["order.twap"]);
	const cited = problemsOf(check({ type: "learn", files: [join(directory, "cited/en.md")] })).filter((problem) => problem.rule === "R14");
	assert.deepEqual(
		cited.map((problem) => problem.message),
		['claim "orders.scale" is not in src/config/feature-claims.ts'],
		"with claims the feature words pass; the claim itself must be registered",
	);
	const termsOf = (name) =>
		problemsOf(check({ type: "learn", files: [join(directory, name, "en.md")] }))
			.filter((problem) => problem.rule === "R14")
			.map((problem) => /\((.+?)\)/.exec(problem.message)[1]);
	assert.ok(termsOf("emphasis").includes("order.stop-market"), "an emphasised word is read as shown");
	assert.deepEqual(termsOf("login"), ["signin.email"]);
	const japanese = problemsOf(check({ type: "learn", files: [join(directory, "ja/ja.md")] })).filter((problem) => problem.rule === "R14");
	assert.deepEqual(japanese.map((problem) => /\((.+?)\)/.exec(problem.message)[1]), ["ja.order-types"]);
});

test("every feature term compiles and names where the feature was confirmed", () => {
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

test("a faithful translation passes against its English draft", () => {
	for (const file of ["tests/fixtures/check-content/normal/ja.md", "tests/fixtures/check-content/normal/zh-hans.md"]) {
		const result = check({ type: "learn", files: [file], against: "tests/fixtures/check-content/normal/en.md" });
		assert.deepEqual(result.files[0].problems, [], file);
		assert.equal(result.ok, true);
	}
});

test("a translation that drops a token, changes a number, loses a section or swaps an anchor is reported", () => {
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
	const run = (name) => problemsOf(check({ type: "learn", files: [join(directory, name, "ja.md")], against: join(directory, "en.md") }));
	const translationProblems = (name) => run(name).filter((problem) => problem.rule === "translation").map((problem) => problem.message);
	const reports = (name, pattern) => assert.ok(translationProblems(name).some((message) => pattern.test(message)), `${name}: ${translationProblems(name).join(" | ")}`);
	assert.deepEqual(translationProblems("faithful"), []);
	reports("dropped-token", /the lead: missing value tokens "fee\.taker\.base"/);
	reports("changed-number", /#first-section: missing numbers "2"/);
	reports("changed-number", /#first-section: numbers "4" not in the English draft/);
	reports("decimal-moved", /#first-section: missing numbers "10\|5"/);
	reports("sign-dropped", /#first-section: missing numbers "-10"/);
	reports("missing-section", /sections differ from the English draft/);
	reports("swapped-anchor", /sections differ.*found #first-section, #other-section/);
	reports("changed-link", /missing links "\/terms\/#22-restricted-persons"/);
	reports("other-language", /the lead: links "\/de\/markets\/" not in the English draft/);
	reports("legal-page-translated", /the lead: links "\/ja\/risk\/" not in the English draft/);
	reports("reference-changed", /#second-section: links "\/privacy\/" not in the English draft/);
	reports("html-link-changed", /#second-section: links "\/privacy\/" not in the English draft/);
	assert.deepEqual(translationProblems("stale"), [], "a stale translation's anchors and tokens are not compared");
	assert.ok(run("stale-wording").some((problem) => problem.rule === "R5"), "a stale translation's wording is still checked");
	reports("ahead", /translatedFrom is 4 but the English draft is only revision 3/);
});

test("problems of the English draft itself are reported on its translations, not dropped", () => {
	const english = readFileSync(join(FIXTURES, "normal/en.md"), "utf8").replace("nativeReviewed: false", "nativeReviewed: maybe");
	const directory = tempDir({ "en.md": english });
	const result = check({ type: "learn", files: ["tests/fixtures/check-content/normal/ja.md"], against: join(directory, "en.md") });
	assert.equal(result.ok, false);
	assert.ok(
		problemsOf(result).some((problem) => problem.rule === "translation" && /English draft .* has a problem of its own \(front-matter\): "nativeReviewed" must be true or false/.test(problem.message)),
		JSON.stringify(problemsOf(result)),
	);
});

test("a Q&A translation keeps the English items, tokens and numbers", () => {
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
	const run = (name) => check({ type: "market-qa", files: [join(directory, name, "ja.json")], against: join(directory, "en.json") });
	assert.deepEqual(problemsOf(run("ok")), []);
	assert.ok(problemsOf(run("swapped")).some((problem) => problem.rule === "translation" && /items differ/.test(problem.message)));
});

// --------------------------------------------------------------------------------------------------------------
// Writing system (acceptance 6) and residual English

test("a simplified draft labelled traditional and an English draft labelled Japanese are reported", () => {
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
	const traditional = problemsOf(check({ type: "learn", files: [join(directory, "zh-hant.md")] }, ruleSet));
	assert.ok(traditional.some((problem) => problem.rule === "script" && /simplified-only characters/.test(problem.message)), JSON.stringify(traditional));
	const japanese = problemsOf(check({ type: "learn", files: [join(directory, "ja.md")] }));
	assert.ok(japanese.some((problem) => problem.rule === "script" && /no kana/.test(problem.message)));
	assert.ok(japanese.some((problem) => problem.rule === "residual-english"));
	assert.deepEqual(problemsOf(check({ type: "learn", files: ["tests/fixtures/check-content/normal/zh-hans.md"] })), []);
});

test("the residual-English share ignores contract codes, tokens and names kept in Latin script", () => {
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
	const kept = problemsOf(check({ type: "learn", files: [join(directory, "ja.md")] })).filter((problem) => ["script", "residual-english"].includes(problem.rule));
	assert.deepEqual(kept, []);
	const left = problemsOf(check({ type: "learn", files: [join(directory, "untranslated/ja.md")] }));
	assert.ok(left.some((problem) => problem.rule === "residual-english"), JSON.stringify(left));
});

// --------------------------------------------------------------------------------------------------------------
// Interface dictionaries (deliverable 5, acceptance 10)

test("every interface dictionary of the three namespaces passes the checker as --type ui", () => {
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

test("a forbidden wording in a dictionary is reported", () => {
	const common = JSON.parse(readFileSync(resolve(WEBSITE_ROOT, "src/i18n/ui/common/en.json"), "utf8"));
	const directory = tempDir({
		"common/en.json": JSON.stringify({ ...common, "cta.trade": "Trade with max leverage" }, null, "\t"),
		"learn/ja.json": JSON.stringify({ "date.published": "{date} に公開。最大レバレッジで取引できます。" }, null, "\t"),
		"markets/zh-hans.json": JSON.stringify({ "cta.trade": "在这里买特斯拉股票" }, null, "\t"),
	});
	const result = check({ type: "ui", files: ["common/en.json", "learn/ja.json", "markets/zh-hans.json"].map((file) => join(directory, file)) });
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
