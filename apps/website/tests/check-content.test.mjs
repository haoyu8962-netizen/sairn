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
import { FrontMatterError, splitFrontMatter } from "../scripts/content-rules/frontmatter.mjs";
import { validateLocaleList } from "../scripts/content-rules/locale-lists.mjs";
import { UI_NAMESPACES } from "../src/i18n/ui.ts";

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
			].join("\n"),
		}),
	});
	const messages = problemsOf(check({ type: "learn", files: [join(directory, "en.md")] })).map((problem) => `${problem.rule} ${problem.message}`);
	for (const expected of [/structure the body has an H1/, /has no \{#anchor\}/, /"Bad_Anchor" may use only/, /"same" is used twice/, /qa- prefix is reserved/, /answers\[0\] points at #nowhere/]) {
		assert.ok(messages.some((message) => expected.test(message)), `${expected}: ${messages.join("\n")}`);
	}
	assert.equal(messages.filter((message) => /has an H1/.test(message)).length, 1, "a # line inside a code fence is not an H1");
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

test("value tokens must be registered; hard-coded rates and amounts are reported outside worked examples", () => {
	const body = [
		"The taker fee is {{value:fee.taker.base}} on this market. A {{broken}} token.",
		"",
		"## Worked example {#worked-example}",
		"",
		"Assume a 1,000 USDC position and a 0.045% fee.",
		"",
		"## Other section {#other-section}",
		"",
		"Funding was 0.01% last hour and HIP-3 markets differ.",
	].join("\n");
	const directory = tempDir({
		"en.md": draft({ body, answers: "\n  - group: test.what_is\n    anchor: other-section" }),
		"facts.json": JSON.stringify({ key: "learn/fixture-test", facts: [{ id: "F1", critical: true, anchors: ["worked-example"] }] }),
	});
	const without = problemsOf(check({ type: "learn", files: [join(directory, "en.md")] }));
	assert.deepEqual(without.filter((problem) => problem.rule === "values").map((problem) => problem.line), [20, 20]);
	assert.deepEqual(
		without.filter((problem) => problem.rule === "numbers").map((problem) => [problem.line, /"(.+?)"/.exec(problem.message)[1]]),
		[
			[24, "0.045%"],
			[24, "1,000 USDC"],
			[28, "0.01%"],
		],
	);
	const withFacts = problemsOf(check({ type: "learn", files: [join(directory, "en.md")], facts: join(directory, "facts.json") }));
	assert.deepEqual(
		withFacts.filter((problem) => problem.rule === "numbers").map((problem) => problem.line),
		[28],
		"a section anchored by a critical fact may hold a worked example",
	);
});

test("Q&A answers write no numbers at all; contract codes must be in the snapshot", () => {
	const qa = JSON.parse(readFileSync(join(FIXTURES, "qa/en.json"), "utf8"));
	qa.items[0].a = "Trading runs 24/7 and HIP-3 sets the rules; the fee is {{value:fee.taker.base}}.";
	qa.items[1].a = "Compare it with xyz:NOPE and xyz:NVDA on the page.";
	const directory = tempDir({ "en.json": JSON.stringify(qa, null, "\t") });
	const problems = problemsOf(check({ type: "market-qa", files: [join(directory, "en.json")] }));
	const numbers = problems.filter((problem) => problem.rule === "numbers");
	assert.equal(numbers.length, 1);
	assert.match(numbers[0].message, /qa-what-is-tsm writes the number 24, 7/);
	assert.deepEqual(problems.filter((problem) => problem.rule === "contracts").map((problem) => problem.message), ["xyz:NOPE is not in the market snapshot"]);
	assert.ok(problems.some((problem) => problem.rule === "values"), "tokens are checked in Q&A too");
	qa.market = "xyz:NOPE";
	writeFileSync(join(directory, "en.json"), JSON.stringify(qa));
	assert.ok(problemsOf(check({ type: "market-qa", files: [join(directory, "en.json")] })).some((problem) => /market "xyz:NOPE"/.test(problem.message)));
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
			"The fee is {{value:fee.taker.base}} and the cap is 3 markets. See [risk](/risk/).",
			"",
			"## First section {#first-section}",
			"",
			"The first section has 2 examples.",
			"",
			"## Second section {#second-section}",
			"",
			"The second section links to [the terms](/terms/#22-restricted-persons).",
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
	const faithful = [
		"手数料は {{value:fee.taker.base}} で、上限は 3 市場です。[リスク](/ja/risk/)を参照してください。",
		"",
		"## 最初の節 {#first-section}",
		"",
		"最初の節には 2 つの例があります。",
		"",
		"## 二番目の節 {#second-section}",
		"",
		"二番目の節は[規約](/terms/#22-restricted-persons)にリンクします。",
	].join("\n");
	const variants = {
		faithful,
		"dropped token": faithful.replace("{{value:fee.taker.base}}", "所定の料率"),
		"changed number": faithful.replace("2 つの例", "4 つの例"),
		"missing section": faithful.split("\n## 二番目の節")[0],
		"swapped anchor": faithful.replace("{#second-section}", "{#other-section}"),
		"changed link": faithful.replace("/terms/#22-restricted-persons", "/terms/#23-no-evasion"),
	};
	const files = { "en.md": english, "stale/ja.md": japanese(faithful, { translatedFrom: 2 }) };
	for (const [name, body] of Object.entries(variants)) files[`${name.replace(" ", "-")}/ja.md`] = japanese(body);
	const directory = tempDir(files);
	const translationProblems = (name) =>
		problemsOf(check({ type: "learn", files: [join(directory, name, "ja.md")], against: join(directory, "en.md") }))
			.filter((problem) => problem.rule === "translation")
			.map((problem) => problem.message);
	assert.deepEqual(translationProblems("faithful"), []);
	assert.ok(translationProblems("dropped-token").some((message) => /the lead: missing value tokens "fee\.taker\.base"/.test(message)));
	assert.ok(translationProblems("changed-number").some((message) => /#first-section: missing numbers "2"/.test(message)));
	assert.ok(translationProblems("changed-number").some((message) => /#first-section: numbers "4" not in the English draft/.test(message)));
	assert.ok(translationProblems("missing-section").some((message) => /sections differ from the English draft/.test(message)));
	assert.ok(translationProblems("swapped-anchor").some((message) => /sections differ.*found #first-section, #other-section/.test(message)));
	assert.ok(translationProblems("changed-link").some((message) => /missing links "\/terms\/#22-restricted-persons"/.test(message)));
	assert.ok(translationProblems("stale").some((message) => /translatedFrom is 2 but the English draft is revision 3/.test(message)));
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
