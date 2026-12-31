import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPOSITORY_ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEST_RUNNER = /^(?:vitest run|playwright test|node --test)$/;
const TEST_RUNNER_IN_TEXT = /(?<!\S)(?:vitest\s+run|playwright\s+test|node\s+--test)(?!\S)/g;
const SHELL_OPERATOR = /^(?:&&|\|\|?|;)$/;
const CONCURRENCY_GROUP = "group: ${{ github.workflow }}-${{ github.ref }}";
// The browser regressions run in four jobs (operator decision of 2026-12-10, docs/work-memory/sessions/2026-12-08-ui-audit-integration.md).
const BROWSER_SHARDS = 4;
// The account control stability suite runs in its own job of the same workflow (operator decision of 2026-12-10),
// with as many shards as keep each one at or under 15 minutes on macOS.
const ACCOUNT_CONTROL_SHARDS = 2;
// The two suites that made the fourth browser shard outrun its limit run in their own job (2026-12-26, ADR 0016 D6).
const SELECTOR_CONNECTION_SHARDS = 2;
const SELECTOR_CONNECTION_CONFIGS = [
	"tests/browser/market-selector-layout.playwright.config.ts",
	"tests/browser/connection-dialog-shift.playwright.config.ts",
];
const ACCOUNT_CONTROL_CONFIG = "tests/browser/account-control-stability.playwright.config.ts";
// The browser job's steps, in order, by the Playwright config each one runs.
const BROWSER_JOB_CONFIGS = [
	"tests/browser/playwright.config.ts",
	"tests/browser/playwright.config.ts",
	"tests/browser/mobile-trade-all-orders.playwright.config.ts",
	"tests/browser/account-actions.playwright.config.ts",
	"tests/browser/position-close-all.playwright.config.ts",
	"tests/browser/notifications.playwright.config.ts",
	"tests/browser/brand-surfaces.playwright.config.ts",
	"tests/browser/top-nav-connected.playwright.config.ts",
	"tests/browser/trade-cta-real-panel.playwright.config.ts",
	"tests/browser/low-risk-layout.playwright.config.ts",
	"tests/browser/mobile-form-layout.playwright.config.ts",
];
const SHARD_FLAGS = `--fully-parallel --shard=\${{ matrix.shard }}/${BROWSER_SHARDS}`;
const PULL_REQUEST_WORKFLOWS = [
	"production-build.yml",
	"terminal-tests.yml",
	"static-checks.yml",
	"website-build.yml",
	"slider-browser.yml",
	"account-tables-browser.yml",
	"claude-code-review.yml",
	"check.yml",
];
const TERMINAL_VITEST_STEP = "Test every terminal Vitest file";
const TERMINAL_VITEST_FLAGS = ["--maxWorkers=4", "--shard=expression/2"];
// Each pull request workflow that used to wait for a promotion coverage decision, with its jobs (ADR 0055). The
// browser workflow has a second, independent job for the account control stability suite since 2026-12-10.
const WORKFLOW_JOBS = {
	"terminal-tests.yml": ["terminal-tests"],
	"slider-browser.yml": ["terminal-browser", "selector-connection-layout", "account-control-stability"],
	"account-tables-browser.yml": ["account-tables"],
	"production-build.yml": ["terminal"],
	"website-build.yml": ["website"],
	"check.yml": ["check", "other-workflows"],
};

function readWorkflow(name) {
	return readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");
}

/** A workflow's jobs by id, each as the text of the lines below its id. */
function workflowJobs(source) {
	const jobs = {};
	let id;
	for (const line of (/^jobs:\n([\s\S]*)$/m.exec(source)?.[1] ?? "").split("\n")) {
		const start = /^ {2}([\w-]+):$/.exec(line);
		if (start) {
			id = start[1];
			jobs[id] = [];
		} else if (id && !/^ {0,2}\S/.test(line)) {
			jobs[id].push(line);
		}
	}
	return Object.fromEntries(Object.entries(jobs).map(([job, lines]) => [job, lines.join("\n")]));
}

function jobValue(job, key) {
	return new RegExp(`^ {4}${key}: (.+)$`, "m").exec(job)?.[1];
}

function countOccurrences(source, needle) {
	return source.split(needle).length - 1;
}

function workflowListItems(source) {
	const items = [];
	let item;
	for (const line of source.split("\n")) {
		const indent = line.search(/\S/);
		if (item && (indent < 0 || indent > item.indent)) {
			item.lines.push(line);
			continue;
		}
		const start = /^( *)- (.*)$/.exec(line);
		item = start ? { indent: start[1].length, lines: [`${start[1]}  ${start[2]}`] } : undefined;
		if (item) items.push(item);
	}
	return items;
}

function stepCommands(step) {
	const keyIndent = step.indent + 2;
	let directory = ".";
	let commands = [];
	for (const [index, line] of step.lines.entries()) {
		if (line.search(/\S/) !== keyIndent) continue;
		const [, key, value] = /^\s*([\w-]+):\s*(.*)$/.exec(line) ?? [];
		if (key === "working-directory") directory = value;
		if (key !== "run") continue;
		const block = /^([>|])[+-]?$/.exec(value);
		if (!block) {
			commands = [value];
			continue;
		}
		const end = step.lines.findIndex(
			(next, nextIndex) => nextIndex > index && next.trim() !== "" && next.search(/\S/) <= keyIndent,
		);
		const body = step.lines.slice(index + 1, end < 0 ? undefined : end).map((next) => next.trim());
		commands = block[1] === ">" ? [body.join(" ")] : body.join("\n").replaceAll("\\\n", " ").split("\n");
	}
	return { directory, commands: commands.filter((command) => !command.startsWith("#")) };
}

function testRunnerCalls(directory, command) {
	const tokens = command
		.replace(/\$\{\{.*?\}\}/g, "expression")
		.split(/\s+/)
		.filter(Boolean);
	return tokens.flatMap((token, index) => {
		const runner = `${token} ${tokens[index + 1]}`;
		if (!TEST_RUNNER.test(runner)) return [];
		const commandStart = tokens.slice(0, index).findLastIndex((other) => SHELL_OPERATOR.test(other)) + 1;
		const prefix = tokens.slice(commandStart, index);
		const directoryFlag = prefix.findLastIndex((other) => other === "--dir" || other === "-C");
		const rest = tokens.slice(index + 2);
		const end = rest.findIndex((other) => SHELL_OPERATOR.test(other));
		return [
			{
				runner,
				directory: directoryFlag < 0 ? directory : join(directory, prefix[directoryFlag + 1]),
				paths: rest.slice(0, end < 0 ? undefined : end).filter((argument) => !argument.startsWith("-")),
			},
		];
	});
}

function matchesAnyFile(directory, listed) {
	const path = join(REPOSITORY_ROOT, directory, listed);
	if (!listed.includes("*")) return existsSync(path);
	const pattern = basename(listed)
		.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
		.replaceAll("*", ".*");
	const name = new RegExp(`^${pattern}$`);
	const parent = dirname(path);
	return existsSync(parent) && readdirSync(parent).some((entry) => !entry.startsWith(".") && name.test(entry));
}

test("cancels superseded runs in pull request workflows and never in the comment-driven one", () => {
	for (const name of PULL_REQUEST_WORKFLOWS) {
		const workflow = readWorkflow(name);
		assert.equal(workflow.includes(CONCURRENCY_GROUP), true, `${name} is missing the concurrency group`);
		assert.equal(workflow.includes("cancel-in-progress: true"), true, `${name} does not cancel superseded runs`);
	}
	assert.equal(/^concurrency:/m.test(readWorkflow("claude.yml")), false);
});

test("runs both required checks on every pull request, unfiltered, and lets neither fail quietly", () => {
	const workflow = readWorkflow("check.yml");
	assert.match(
		workflow,
		/^on:\n {2}pull_request:\n\n/m,
		"check.yml starts for every pull request: a path filter would leave the required checks pending",
	);
	assert.equal(/^\s+paths(?:-ignore)?:/m.test(workflow), false, "check.yml must not filter by path");
	for (const key of ["if", "continue-on-error", "needs", "shell"]) {
		assert.equal(new RegExp(`^\\s*(?:- )?${key}:`, "m").test(workflow), false, `check.yml must not set ${key}`);
	}
	const { check, "other-workflows": others } = workflowJobs(workflow);
	const required = "branch protection on main requires this exact job name; rename both together";
	assert.equal(jobValue(check, "name"), "Check (scripts/check.sh)", required);
	assert.equal(jobValue(others, "name"), "Other workflows passed", required);
	assert.match(check, /^ {10}fetch-depth: 0$/m, "check.sh compares with origin/main and verifies cited commits");
	assert.match(check, /^ {10}CHECK_REQUIRE_CHART_LIBRARY: "1"$/m, "CI must not skip the chart library steps");
	assert.equal(/CHECK_(?:BASE|TEST_LIMIT|TIME_LIMIT)/.test(check), false, "CI runs check.sh with its defaults");
	assert.match(check, /^ {8}run: bash scripts\/check\.sh$/m);
});

test("the second required check waits for the other workflows and fails when one of them did", () => {
	const script = readWorkflow("check.yml")
		.split(/^ {8}run: \|\n/m)
		.at(-1)
		.replace(/^ {10}/gm, "");
	const directory = mkdtempSync(join(tmpdir(), "other-workflows-"));
	const run = (name, status, conclusion, createdAt = "2026-12-22T10:00:00Z") => ({
		workflowName: name,
		status,
		conclusion,
		createdAt,
		url: `https://example.invalid/${name}`,
	});
	try {
		// `gh` answers with the next prepared list and applies the filter the script passes; `sleep` returns at once.
		writeFileSync(
			join(directory, "gh"),
			`#!/bin/bash
n=$(cat "$ANSWERS/n"); echo $((n + 1)) >"$ANSWERS/n"
[ -f "$ANSWERS/$n.json" ] || { echo "no answer $n" >&2; exit 1; }
while [ "$1" != --jq ]; do shift; done
exec jq -r "$2" "$ANSWERS/$n.json"
`,
			{ mode: 0o755 },
		);
		writeFileSync(join(directory, "sleep"), "#!/bin/bash\n", { mode: 0o755 });
		// The last answer is repeated: the job wants to see the same finished list twice.
		const outcome = (...given) => {
			const answers = [...given, given.at(-1)];
			writeFileSync(join(directory, "n"), "0");
			for (const [index, answer] of answers.entries()) writeFileSync(join(directory, `${index}.json`), JSON.stringify(answer));
			return spawnSync("bash", ["-e", "-c", script], {
				encoding: "utf8",
				timeout: 20_000,
				env: { ANSWERS: directory, PATH: `${directory}:${process.env.PATH}`, COMMIT: "abc", FIRST_WAIT: "0" },
			}).status;
		};
		const own = run("Check", "in_progress", "");
		assert.equal(outcome([own]), 0, "a documentation-only change starts no other workflow");
		assert.equal(outcome([own, run("Terminal Tests", "completed", "success")]), 0);
		assert.equal(
			outcome([own, run("Terminal Tests", "in_progress", "")], [own, run("Terminal Tests", "completed", "failure")]),
			1,
			"a workflow that fails later still fails the check",
		);
		assert.equal(
			outcome([own, run("Terminal Tests", "queued", "")], [own, run("Terminal Tests", "completed", "success")]),
			0,
			"a workflow that has not finished is waited for, not judged",
		);
		assert.equal(outcome([run("Terminal Tests", "completed", "success"), run("Static Checks", "completed", "cancelled")]), 1);
		assert.equal(outcome([own], [own, run("Terminal Tests", "completed", "failure")]), 1, "a run that is registered late still counts");
		assert.equal(
			outcome([
				run("Terminal Tests", "completed", "failure", "2026-12-22T09:00:00Z"),
				run("Terminal Tests", "completed", "success", "2026-12-22T11:00:00Z"),
			]),
			0,
			"only the latest run of a workflow counts",
		);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test("builds both pairing states, with the AI trading gates following them, on every run of the production build", () => {
	const builds = readWorkflow("production-build.yml");
	const { terminal } = workflowJobs(builds);
	assert.match(
		terminal,
		/^ {8}pairing:\n {10}- enabled: "false"\n {10}- enabled: "true"\n(?! {10}-)/m,
		"the build matrix must list exactly the pairing-off and pairing-on states",
	);
	for (const variable of ["VITE_MOBILE_PAIRING_ENABLED", "VITE_AGENTS_ENABLED", "VITE_AGENTS_AUTO_ENABLED"]) {
		assert.equal(
			terminal.match(new RegExp(`^ {10}${variable}: \\$\\{\\{ matrix\\.pairing\\.enabled \\}\\}$`, "gm"))?.length,
			1,
			`${variable} must follow the pairing state, so one build has every gate off and the other every gate on`,
		);
	}
	assert.equal(/^  workflow_dispatch:/m.test(builds), true);
});

test("runs every pull request job unconditionally: one branch, no promotion step", () => {
	for (const [name, expected] of Object.entries(WORKFLOW_JOBS)) {
		const jobs = workflowJobs(readWorkflow(name));
		assert.deepEqual(Object.keys(jobs), expected, `${name} must have exactly the ${expected.join(" and ")} jobs`);
		for (const job of expected) {
			assert.equal(jobValue(jobs[job], "needs"), undefined, `${name}: ${job} must not wait for another job`);
			assert.equal(jobValue(jobs[job], "if"), undefined, `${name}: ${job} must run for every event that starts the workflow`);
		}
	}
	for (const name of PULL_REQUEST_WORKFLOWS) {
		const source = readWorkflow(name);
		assert.equal(/promotion-coverage|needs\.coverage/.test(source), false, `${name} still refers to promotion coverage`);
		assert.equal(/github\.(?:base_ref|head_ref)/.test(source), false, `${name} must not depend on the branch names of a pull request`);
		assert.equal(
			/^\s+branches(?:-ignore)?:/m.test(source),
			false,
			`${name}: a base-branch filter would stop a pull request from a release tag's fix branch from running it`,
		);
	}
	assert.equal(existsSync(new URL("./promotion-coverage.mjs", import.meta.url)), false);
});

test("starts the release builds for release tags only, never for archive tags", () => {
	const builds = readWorkflow("production-build.yml");
	const tagPatterns = [.../^  push:\n    tags:\n((?:      - .+\n)+)/m.exec(builds)[1].matchAll(/- "([^"]+)"/g)].map(
		(match) => match[1],
	);

	assert.deepEqual(tagPatterns, ["v[0-9]*", "cloudfront-[0-9]*"]);
	assert.equal(/^\s+tags-ignore:/m.test(builds), false, "tags and tags-ignore cannot be combined");

	const matchesAnyPattern = (tag) =>
		tagPatterns.some((pattern) =>
			new RegExp(`^${pattern.replace(/[.+?^${}()|\\]/g, "\\$&").replace(/\*/g, "[^/]*")}$`).test(tag),
		);
	for (const tag of ["v0.1.0", "v1", "cloudfront-2026-09-17-p21"]) {
		assert.equal(matchesAnyPattern(tag), true, `${tag} should start the release builds`);
	}
	for (const tag of ["archive/2026-09-10/huagan", "archive/v1", "vault-backup", "cloudfront-draft", "v"]) {
		assert.equal(matchesAnyPattern(tag), false, `${tag} must not start four production builds`);
	}
});

/** The Playwright configs a job's steps run, in order. */
function playwrightConfigsOfJob(job) {
	return workflowListItems(job)
		.filter((item) => item.lines.some((line) => /^\s*run:/.test(line)))
		.flatMap((step) => {
			const { directory, commands } = stepCommands(step);
			return commands.flatMap((command) => testRunnerCalls(directory, command));
		})
		.filter((call) => call.runner === "playwright test")
		.map((call) => {
			const configs = call.paths.filter((path) => path.endsWith(".playwright.config.ts") || path.endsWith("/playwright.config.ts"));
			assert.equal(configs.length, 1, "every Playwright call names exactly one config");
			return configs[0];
		});
}

/** Fails unless the job's matrix numbers `shards` jobs 1..N and every call divides by that number exactly once. */
function assertShardedJob(job, jobId, shards, title) {
	assert.ok(job, `the ${jobId} job exists`);
	const matrix = /^ {6}matrix:\n {8}shard: \[([^\]]*)\]\n {4}name: /m.exec(job);
	assert.ok(matrix, `${jobId}: the matrix lists the shard numbers and nothing else: an include or exclude entry would drop or add a job`);
	const listed = matrix[1].split(",").map((value) => Number(value.trim()));
	assert.deepEqual(
		listed,
		Array.from({ length: listed.length }, (_, index) => index + 1),
		`${jobId}: the matrix numbers its jobs 1 to N, each once`,
	);
	assert.equal(listed.length, shards, `${jobId} runs in ${shards} jobs`);
	const code = job
		.split("\n")
		.filter((line) => !line.trim().startsWith("#"))
		.join("\n");
	const invocations = countOccurrences(code, "exec playwright test");
	assert.equal(invocations >= 1, true);
	assert.equal(countOccurrences(code, "--shard"), invocations, `${jobId}: every invocation passes --shard exactly once`);
	assert.equal(
		countOccurrences(code, `--fully-parallel --shard=\${{ matrix.shard }}/${shards}`),
		invocations,
		`${jobId}: an unsharded invocation runs in full in every job`,
	);
	const denominators = [...code.matchAll(/--shard=\$\{\{ matrix\.shard \}\}\/(\d+)/g)].map((match) => Number(match[1]));
	assert.equal(denominators.length, invocations, `${jobId}: every --shard takes its number from the matrix`);
	assert.deepEqual(
		[...new Set(denominators)],
		[listed.length],
		`${jobId}: every --shard divides by the number of jobs in the matrix: a larger divisor never runs a part, a smaller one runs a part twice`,
	);
	assert.equal(
		new RegExp(`^ {4}name: ${title} \\(\\$\\{\\{ matrix\\.shard \\}\\}\\/(\\d+)\\)$`, "m").exec(job)?.[1],
		String(listed.length),
		`${jobId}: the job name shows the same number of jobs as its matrix`,
	);
	assert.equal(Number(jobValue(job, "timeout-minutes")) >= 25, true, `${jobId}: keep at least 25 minutes`);
}

test("shards every browser invocation by test, in four browser jobs, the selector and connection jobs and the account control jobs", () => {
	const browser = readWorkflow("slider-browser.yml");
	const jobs = workflowJobs(browser);

	assert.equal(/^\s+branches:/m.test(browser), false);
	assert.equal(/pnpm --dir apps\/terminal test:browser/.test(browser), false, "package scripts bypass the shard flags");
	assertShardedJob(jobs["terminal-browser"], "terminal-browser", BROWSER_SHARDS, "Terminal browser regressions");
	assertShardedJob(
		jobs["selector-connection-layout"],
		"selector-connection-layout",
		SELECTOR_CONNECTION_SHARDS,
		"Market selector and connection dialog regressions",
	);
	assertShardedJob(jobs["account-control-stability"], "account-control-stability", ACCOUNT_CONTROL_SHARDS, "Account control stability regressions");
	assert.deepEqual(
		playwrightConfigsOfJob(jobs["terminal-browser"]),
		BROWSER_JOB_CONFIGS,
		"the browser job runs exactly its eleven steps, in order, and none of the suites that have their own job",
	);
	assert.deepEqual(
		playwrightConfigsOfJob(jobs["selector-connection-layout"]),
		SELECTOR_CONNECTION_CONFIGS,
		"the selector and connection job runs those two suites once each and nothing else",
	);
	for (const config of SELECTOR_CONNECTION_CONFIGS) {
		assert.equal(countOccurrences(browser, config), 1, `${config} runs exactly once in the workflow`);
	}
	assert.deepEqual(
		playwrightConfigsOfJob(jobs["account-control-stability"]),
		[ACCOUNT_CONTROL_CONFIG],
		"the account control stability job runs that suite once and nothing else",
	);
	assert.equal(countOccurrences(browser, ACCOUNT_CONTROL_CONFIG), 1, "the account control stability suite runs exactly once in the workflow");
	const setup = (job) => job.slice(job.indexOf("    steps:\n"), job.indexOf("      - name: Install Chromium"));
	for (const jobId of ["selector-connection-layout", "account-control-stability"]) {
		assert.equal(
			setup(jobs[jobId]),
			setup(jobs["terminal-browser"]),
			`${jobId} checks out, installs the chart library and dependencies the same way as the browser job`,
		);
		assert.equal(jobValue(jobs[jobId], "runs-on"), jobValue(jobs["terminal-browser"], "runs-on"));
	}
	assert.equal(
		browser.includes("--config tests/browser/notifications.playwright.config.ts"),
		true,
		"the notification lifecycle regression must run in the browser job",
	);
	assert.equal(
		browser.includes("--config tests/browser/top-nav-connected.playwright.config.ts"),
		true,
		"the connected header width regression must run in the browser job",
	);
	assert.equal(
		browser.includes("--config tests/browser/brand-surfaces.playwright.config.ts"),
		true,
		"the brand surface regression must run in the browser job",
	);
	assert.equal(
		Number(jobValue(jobs["terminal-browser"], "timeout-minutes")) >= 25,
		true,
		"a shard runs every browser suite and outran a 15-minute limit; keep at least 25 minutes",
	);
});

test("runs the account table locale regression in its own sharded workflow, started like the browser regressions", () => {
	const tables = readWorkflow("account-tables-browser.yml");
	const browser = readWorkflow("slider-browser.yml");
	const pathFilters = (source) => [.../^      - "([^"]+)"$/gm[Symbol.matchAll](source)].map((match) => match[1]);

	assert.deepEqual(pathFilters(tables), [
		".github/workflows/account-tables-browser.yml",
		...pathFilters(browser).filter((path) => path !== ".github/workflows/slider-browser.yml"),
	], "both browser workflows must start for the same changes, each also for its own file");
	assert.match(tables, /\n    strategy:\n      fail-fast: false\n      matrix:\n        shard: \[1, 2, 3\]\n    name: /);
	assert.equal(countOccurrences(tables, "exec playwright test"), 1);
	assert.equal(
		tables.includes(
			"--config tests/browser/account-tables.playwright.config.ts\n          --fully-parallel --shard=${{ matrix.shard }}/3",
		),
		true,
		"the account table suite must run sharded by test in all three jobs",
	);
	assert.equal(browser.includes("account-tables.playwright.config.ts"), false, "the suite would run twice");
	assert.equal(Number(jobValue(workflowJobs(tables)["account-tables"], "timeout-minutes")) >= 25, true);
});

/** The one Vitest call of `terminal-tests.yml`: every collected file of apps/terminal, without path filters. */
function terminalVitestCall() {
	const steps = workflowListItems(readWorkflow("terminal-tests.yml")).filter((item) =>
		item.lines.some((line) => /^\s*run:/.test(line)),
	);
	const calls = steps
		.map(stepCommands)
		.flatMap(({ directory, commands }) =>
			commands.flatMap((command) => testRunnerCalls(directory, executableCommand(command))),
		)
		.filter((call) => call.runner === "vitest run");
	assert.equal(calls.length, 1, "terminal-tests.yml runs Vitest in exactly one step");
	assert.equal(calls[0].directory, "apps/terminal", "the Vitest step runs in apps/terminal");
	assert.deepEqual(calls[0].paths, [], "a path argument turns the full run into a filter that drops every other file");
	return calls[0];
}

/** Fails unless `file` is a test file of apps/terminal that the full Vitest step collects. */
function assertRunsInTerminalTests(file) {
	terminalVitestCall();
	assert.match(file, /^(?:src|tests)\/.+\.test\.tsx?$/, `${file} is not a file Vitest collects by default`);
	assert.equal(existsSync(join(REPOSITORY_ROOT, "apps/terminal", file)), true, `${file} is missing`);
}

test("runs every terminal Vitest file in one step split across two jobs, and the other steps once", () => {
	const terminalTests = readWorkflow("terminal-tests.yml");

	assert.match(
		terminalTests,
		/\n    strategy:\n      fail-fast: false\n      matrix:\n        shard: \[1, 2\]\n    name: /,
		"the matrix is exactly two shards: an include or exclude entry would drop or add a job",
	);
	terminalVitestCall();
	assert.equal(countOccurrences(terminalTests, "exec vitest run"), 1, "a second Vitest step reruns files the full step already ran");

	const steps = workflowListItems(terminalTests).filter((item) => item.lines.some((line) => /^\s*run:/.test(line)));
	const onceOnly = steps.filter((step) => {
		const body = step.lines.join("\n");
		return /node --test|pnpm test:cloudfront|pnpm brand:check|pnpm --filter @sairn\/(?:(?:hl-core|agent|auto|remote-mcp) test|remote-mcp bundle)/.test(body);
	});
	assert.equal(
		onceOnly.length,
		8,
		"the release validators, CloudFront tooling, brand check, the hl-core, agent, auto and remote-mcp package tests and the remote MCP bundle are eight steps",
	);
	for (const step of onceOnly) {
		assert.equal(
			step.lines.some((line) => line.trim() === "if: matrix.shard == 1"),
			true,
			`${step.lines[0].trim()} would run in both shards`,
		);
	}
	const gated = steps.filter((step) => step.lines.some((line) => line.trim().startsWith("if:")));
	assert.equal(gated.length, onceOnly.length, "a Vitest step gated to one shard would skip half of the suite");

	const vitestStep = steps.filter((step) => step.lines.some((line) => line.trim() === `name: ${TERMINAL_VITEST_STEP}`));
	assert.equal(vitestStep.length, 1, `terminal-tests.yml has exactly one step named ${TERMINAL_VITEST_STEP}`);
	const [command] = stepCommands(vitestStep[0]).commands.map(executableCommand);
	const tokens = command
		.replace(/\$\{\{.*?\}\}/g, "expression")
		.split(/\s+/)
		.filter(Boolean);
	const start = tokens.findIndex((token, index) => token === "vitest" && tokens[index + 1] === "run");
	assert.equal(start >= 0, true, `${TERMINAL_VITEST_STEP} runs Vitest`);
	assert.deepEqual(
		tokens.slice(start + 2).sort(),
		[...TERMINAL_VITEST_FLAGS].sort(),
		"without --shard each job runs the whole suite; --passWithNoTests would let an empty selection pass, and a filter flag drops files",
	);
});

test("collects every test file with Vitest's defaults, so nothing outside a list is left behind", () => {
	const config = readFileSync(join(REPOSITORY_ROOT, "apps/terminal/vitest.config.ts"), "utf8");
	for (const key of ["include", "exclude", "dir", "root", "testNamePattern", "allowOnly", "passWithNoTests"]) {
		assert.equal(
			new RegExp(`\\b${key}\\s*:`).test(config),
			false,
			`apps/terminal/vitest.config.ts sets ${key}, which changes what the full CI step selects`,
		);
	}
});

test("runs the number bidi browser regression in an unconditional, unfiltered step", () => {
	const spec = "tests/browser/number-bidi.pw.ts";
	const workflow = readWorkflow("slider-browser.yml");
	const job = workflowJobs(workflow)["terminal-browser"];
	assert.ok(job, "slider-browser.yml has its terminal-browser job");
	assert.equal(jobValue(job, "if"), undefined, "the browser job runs on every trigger");
	assert.equal(jobValue(job, "continue-on-error"), undefined, "a failing browser job fails the run");
	const steps = workflowListItems(job).filter((item) => item.lines.some((line) => /^\s*run:/.test(line)));
	const listing = steps.filter((step) =>
		stepCommands(step).commands.some((command) =>
			testRunnerCalls(stepCommands(step).directory, command).some((call) => call.paths.includes(spec)),
		),
	);
	assert.equal(listing.length, 1, `exactly one step runs ${spec}`);
	const [step] = listing;
	const keys = step.lines
		.filter((line) => line.search(/\S/) === step.indent + 2)
		.map((line) => /^\s*([\w-]+):/.exec(line)?.[1]);
	for (const key of ["if", "continue-on-error"]) {
		assert.equal(keys.includes(key), false, `the step that runs ${spec} has no ${key}`);
	}
	const { directory, commands } = stepCommands(step);
	const calls = commands.flatMap((command) => testRunnerCalls(directory, command));
	assert.equal(calls.length, 1);
	assert.equal(calls[0].runner, "playwright test");
	assert.equal(calls[0].directory, "apps/terminal");
	const tokens = commands.join(" ").split(/\s+/);
	for (const filter of ["--grep", "-g", "--grep-invert", "--list", "--pass-with-no-tests", "--only-changed", "--last-failed"]) {
		assert.equal(
			tokens.some((token) => token === filter || token.startsWith(`${filter}=`)),
			false,
			`the step that runs ${spec} must not narrow or skip its tests with ${filter}`,
		);
	}
});

/**
 * The browser specs and suites the 2026-12-07 UI audit added (batches 2, 3, 6, 13, 14, 15 and 19) and the phone form
 * suite of issue #146, with the workflow and job that run each and that job's shard count. Deleting a step, a listed spec, a config's `testMatch` entry or
 * the shard flags fails here; `number-bidi.pw.ts` (batch 1) has its own test above.
 */
const UI_AUDIT_BROWSER_RUNS = [
	["slider-browser.yml", "terminal-browser", BROWSER_SHARDS, "tests/browser/playwright.config.ts", "tests/browser/static-fallback-theme.pw.ts"],
	["slider-browser.yml", "terminal-browser", BROWSER_SHARDS, "tests/browser/mobile-trade-all-orders.playwright.config.ts", "tests/browser/order-entry-stability.pw.ts"],
	["slider-browser.yml", "terminal-browser", BROWSER_SHARDS, "tests/browser/trade-cta-real-panel.playwright.config.ts", "tests/browser/trade-cta-real-panel.pw.ts"],
	["slider-browser.yml", "terminal-browser", BROWSER_SHARDS, "tests/browser/low-risk-layout.playwright.config.ts", "tests/browser/low-risk-layout.pw.ts"],
	["slider-browser.yml", "terminal-browser", BROWSER_SHARDS, "tests/browser/mobile-form-layout.playwright.config.ts", "tests/browser/mobile-form-layout.pw.ts"],
	["slider-browser.yml", "selector-connection-layout", SELECTOR_CONNECTION_SHARDS, "tests/browser/market-selector-layout.playwright.config.ts", "tests/browser/market-selector-layout.e2e.ts"],
	["slider-browser.yml", "selector-connection-layout", SELECTOR_CONNECTION_SHARDS, "tests/browser/connection-dialog-shift.playwright.config.ts", "tests/browser/connection-dialog-shift.e2e.ts"],
	["slider-browser.yml", "account-control-stability", ACCOUNT_CONTROL_SHARDS, ACCOUNT_CONTROL_CONFIG, "tests/browser/account-control-stability.e2e.ts"],
	["account-tables-browser.yml", "account-tables", 3, "tests/browser/account-tables.playwright.config.ts", "tests/browser/account-tables-scrollbar.pw.ts"],
];
const SHARED_BROWSER_CONFIG = "tests/browser/playwright.config.ts";

/** The literal entries of a Playwright config's `testMatch` or `testIgnore`, read from its source. */
function playwrightConfigEntries(config, key) {
	const source = readFileSync(join(REPOSITORY_ROOT, "apps/terminal", config), "utf8");
	const value = new RegExp(`\\b${key}:\\s*(\\[[^\\]]*\\]|"[^"]*")`).exec(source)?.[1] ?? "";
	return [...value.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

for (const [workflow, jobId, shards, config, spec] of UI_AUDIT_BROWSER_RUNS) {
	test(`runs ${basename(spec)} in one unconditional, unfiltered, sharded step of ${workflow}`, () => {
		const job = workflowJobs(readWorkflow(workflow))[jobId];
		assert.ok(job, `${workflow} has its ${jobId} job`);
		assert.equal(jobValue(job, "if"), undefined, `the ${jobId} job runs on every trigger`);
		assert.equal(jobValue(job, "continue-on-error"), undefined, `a failing ${jobId} job fails the run`);
		// The shared config runs only the specs its step lists; any other config runs its whole `testMatch`.
		const listed = config === SHARED_BROWSER_CONFIG;
		const steps = workflowListItems(job).filter((item) => item.lines.some((line) => /^\s*run:/.test(line)));
		const listing = steps.filter((step) => {
			const { directory, commands } = stepCommands(step);
			return commands
				.flatMap((command) => testRunnerCalls(directory, command))
				.some(
					(call) =>
						call.runner === "playwright test" &&
						call.directory === "apps/terminal" &&
						call.paths.includes(config) &&
						(listed ? call.paths.includes(spec) : call.paths.length === 1),
				);
		});
		assert.equal(listing.length, 1, `exactly one step runs ${spec} through ${config}`);
		const [step] = listing;
		const keys = step.lines
			.filter((line) => line.search(/\S/) === step.indent + 2)
			.map((line) => /^\s*([\w-]+):/.exec(line)?.[1]);
		for (const key of ["if", "continue-on-error"]) {
			assert.equal(keys.includes(key), false, `the step that runs ${spec} has no ${key}`);
		}
		const command = stepCommands(step).commands.join(" ");
		assert.equal(
			command.includes(`--fully-parallel --shard=\${{ matrix.shard }}/${shards}`),
			true,
			`the step that runs ${spec} is sharded by test across the ${shards} jobs`,
		);
		const tokens = command.split(/\s+/);
		for (const filter of ["--grep", "-g", "--grep-invert", "--list", "--pass-with-no-tests", "--only-changed", "--last-failed"]) {
			assert.equal(
				tokens.some((token) => token === filter || token.startsWith(`${filter}=`)),
				false,
				`the step that runs ${spec} must not narrow or skip its tests with ${filter}`,
			);
		}
		assert.equal(existsSync(join(REPOSITORY_ROOT, "apps/terminal", spec)), true, `${spec} is missing`);
		const name = basename(spec);
		const matches = playwrightConfigEntries(config, "testMatch");
		assert.equal(
			matches.includes(name) || (matches.includes("*.pw.ts") && name.endsWith(".pw.ts")),
			true,
			`${config} collects ${name}`,
		);
		assert.equal(playwrightConfigEntries(config, "testIgnore").includes(name), false, `${config} does not ignore ${name}`);
		if (!listed && name.endsWith(".pw.ts")) {
			assert.equal(
				playwrightConfigEntries(SHARED_BROWSER_CONFIG, "testIgnore").includes(name),
				true,
				`the shared config ignores ${name}, which ${config} runs, so it does not run twice`,
			);
		}
	});
}

test("does not start the browser regressions for a change to unit tests only", () => {
	const browser = readWorkflow("slider-browser.yml");
	const paths = [.../^      - "([^"]+)"$/gm[Symbol.matchAll](browser)].map((match) => match[1]);
	const source = paths.indexOf("apps/terminal/src/**");

	assert.equal(source >= 0, true);
	for (const excluded of ["!apps/terminal/src/**/*.test.ts", "!apps/terminal/src/**/*.test.tsx"]) {
		assert.equal(paths.indexOf(excluded) > source, true, `${excluded} must come after the pattern it narrows`);
	}
	// GitHub applies the patterns in order and the last one that matches a file decides, so a positive
	// pattern added after the exclusions would start the workflow for unit tests again.
	const startsFor = (file) => {
		let started = false;
		for (const pattern of paths) {
			const negated = pattern.startsWith("!");
			const expression = (negated ? pattern.slice(1) : pattern)
				.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
				.replaceAll("**", "\u0000")
				.replaceAll("*", "[^/]*")
				.replaceAll("\u0000", ".*");
			if (new RegExp(`^${expression}$`).test(file)) started = !negated;
		}
		return started;
	};
	for (const [file, expected] of [
		["apps/terminal/src/lib/tests/format.test.ts", false],
		["apps/terminal/src/components/staking/__tests__/staking-view.test.tsx", false],
		["apps/terminal/src/lib/tests/harness/react.tsx", true],
		["apps/terminal/src/locales/zh/messages.po", true],
		["apps/terminal/src/hooks/trade/use-order-entry-data.ts", true],
		["apps/terminal/tests/browser/account-actions.pw.ts", true],
		["packages/ui/src/modal.tsx", true],
		["docs/agent-handbook.md", false],
	]) {
		assert.equal(startsFor(file), expected, `${file} ${expected ? "must" : "must not"} start the browser regressions`);
	}
	assert.deepEqual(
		paths.filter((path) => path.startsWith("!")),
		["!apps/terminal/src/**/*.test.ts", "!apps/terminal/src/**/*.test.tsx"],
		"only *.test files are excluded: fixtures import src/lib/tests/harness, and catalogs change rendered text",
	);
});

test("keeps the merged static checks in one job", () => {
	const staticChecks = readWorkflow("static-checks.yml");

	for (const command of ["pnpm typecheck", "pnpm check", "pnpm i18n:extract"]) {
		assert.equal(staticChecks.includes(`run: ${command}`), true, `static checks no longer run ${command}`);
	}
	assert.equal(countOccurrences(staticChecks, "runs-on:"), 1);
	assert.equal(staticChecks.includes('- "apps/terminal/src/locales/**/*.po"'), true);
	for (const replaced of ["typecheck.yml", "i18n-check.yml"]) {
		assert.equal(existsSync(new URL(`../.github/workflows/${replaced}`, import.meta.url)), false);
	}
});

// Only `import type` / `export type` with a brace list, `*`, `* as N` or one name before `from` is type-only.
// `import { type A } from` still loads the module under Node's type stripping and verbatimModuleSyntax.
function withoutTypeImports(source) {
	return source.replace(/^[ \t]*(?:import|export)\s+type\s+(?:\{[^{}]*\}|\*(?:\s+as\s+\w+)?|\w+)\s+from\s+["'][^"']+["']/gm, "");
}

test("keeps runtime imports after a comment and alongside named types", () => {
	assert.match(withoutTypeImports('// import type checks run here\nimport { x } from "../a";'), /from "\.\.\/a"/);
	assert.match(withoutTypeImports('import Fmt, { type Opts } from "../b";'), /from "\.\.\/b"/);
	assert.match(withoutTypeImports('export type { A }\nimport { x } from "../a";'), /from "\.\.\/a"/);
	assert.match(withoutTypeImports('import { type A } from "../a";'), /from "\.\.\/a"/);
	assert.match(withoutTypeImports('import type { T } from "../a";\nexport { type B } from "../b";'), /from "\.\.\/b"/);
	assert.doesNotMatch(
		withoutTypeImports('import type {\n\tA,\n\tB,\n} from "../a";\nexport type * from "../b";\nimport type * as N from "../c";\nimport type D from "../d";'),
		/\.\.\//,
	);
});

const WEBSITE = "apps/website";

// Every website file Git knows: tracked, plus untracked but not ignored, so a new file is checked before it is staged.
function websiteFiles(root, env = process.env) {
	const listed = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", WEBSITE], { cwd: root, encoding: "utf8", env });
	assert.equal(listed.status, 0, "git ls-files failed: " + listed.stderr);
	const files = listed.stdout.split("\0").filter((file) => file && existsSync(join(root, file)));
	assert.ok(files.includes(`${WEBSITE}/astro.config.mjs`), "git listed no website files");
	return files;
}

// Reads path literals that start with `../`, `./../` or `@/` (normalised first). Not covered: `${REPO_ROOT}/…`
// templates and resolve(REPO_ROOT, "…"), split or computed paths, CSS/Markdown links, paths listed in JSON,
// package names other than the @sairn/hl-core subpaths below, the imports of other directly imported packages/
// modules, reads of a whole directory and run-time directory listings. Only terminal runtime imports are
// followed, including the @sairn/hl-core subpaths they import (whose own relative imports are followed too);
// text reads are leaves.
function websiteWorkflowInputs(root, files) {
	const site = WEBSITE;
	// Vite's config chain, and the package.json whose "type" sets how Node loads the terminal .ts files tests import.
	const inputs = new Set(["apps/terminal/tsconfig.json", "tsconfig.base.json", "apps/terminal/package.json"]);
	const localTemplates = [
		"../${path}", "../assets/coins/${marketIconFileName(coin)}",
		"../../i18n/ui/${namespace}/${file}.json", "../../i18n/ui/common/${file}.json",
	];
	const roots = [".", "apps", "apps/terminal", "apps/terminal/src"];
	const top = new Set(["terminal", ...readdirSync(root)]);
	const queue = new Set(files.filter((file) => /[^/]\.(?:astro|[cm]?[jt]s|[jt]sx)$/.test(file)));
	const literals = /(?:(\bfrom|\bimport\s*\(?|\brequire\()\s*)?["'`]((?:@|\.\.?)\/[^"'\n`]*|@sairn\/hl-core\/[^"'\n`]*)["'`]/g;
	const followed = (file) => file.startsWith("apps/terminal/") || file.startsWith("packages/hl-core/");
	const siteBase = /(?:\b(?:resolve|join)\(\s*(?:WEBSITE_ROOT|fromWebsite|website),|\bbase:|\bbuildRender\([^,\n]+,)\s*$/;
	for (const file of queue) {
		const terminal = followed(file);
		const source = withoutTypeImports(readFileSync(join(root, file), "utf8"));
		for (const match of source.matchAll(literals)) {
			const [, imported, raw] = match;
			assert.ok(!/^@\/(?:.*\/)?\.\.(?:\/|$)/.test(raw), file + ": alias leaves its root " + raw);
			const value = posix.normalize(raw);
			if (terminal ? !imported : !value.startsWith("../") || localTemplates.includes(raw)) continue;
			// Checked before normalising, which would drop `${x}/..`.
			assert.ok(!raw.includes("${"), file + ": dynamic path " + raw);
			const name = value.replace(/^(?:\.\.\/)+/, "").split("/")[0];
			if (name === "node_modules") continue; // installed packages are outside the workflow inputs
			const base = siteBase.test(source.slice(0, match.index)) ? site : dirname(file);
			const path = value.startsWith("@/")
				? "apps/terminal/src/" + value.slice(2)
				: value.startsWith("@sairn/hl-core/")
					? "packages/hl-core/src/" + value.slice("@sairn/hl-core/".length)
					: join(base, value.split("?")[0]).replace(/\/$/, "");
			const suffixes = imported ? [".ts", ".tsx", "/index.ts", ""] : [""];
			const candidates = /^\.\.(\/|$)/.test(path) ? [] : suffixes.map((suffix) => path + suffix);
			const input = candidates.find((file) => existsSync(join(root, file)));
			assert.ok(input || (!terminal && !top.has(name)), file + ": unresolved " + value);
			if (!input || input === site || input.startsWith(site + "/") || roots.includes(input)) continue;
			const directory = input === "brand" || input === "legal";
			assert.ok(directory || statSync(join(root, input)).isFile(), "Unexpected directory: " + input);
			inputs.add(directory ? input + "/**" : input);
			if (imported && followed(input)) queue.add(input);
		}
	}
	const workflow = readFileSync(join(root, ".github/workflows/website-build.yml"), "utf8");
	const paths = /\n {2}pull_request:\n {4}paths:\n((?: {6}- "[^"]+"\n)+)/.exec(workflow);
	assert.ok(paths, "Cannot read website pull request paths");
	const filters = [...paths[1].matchAll(/"([^"]+)"/g)].map((match) => globToPattern(match[1]));
	const missing = [...inputs].filter((file) => !filters.some((pattern) => pattern.test(file)));
	return { inputs: [...inputs].sort(), missing: missing.sort() };
}

test("covers external website inputs in the website workflow", () => {
	const { missing } = websiteWorkflowInputs(REPOSITORY_ROOT, websiteFiles(REPOSITORY_ROOT));
	assert.deepEqual(missing, [], "Missing website workflow paths: " + missing.join(", "));
});

// A Git hook and `git rebase -x` export GIT_DIR and GIT_INDEX_FILE. With them, `git init` or `git add` in a fixture
// would write to the caller's repository, so no fixture command inherits a GIT_* variable.
function fixtureEnv(root) {
	const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"));
	return { ...Object.fromEntries(inherited), GIT_CEILING_DIRECTORIES: dirname(root) };
}

function fixtureGit(root, ...args) {
	const result = spawnSync("git", args, { cwd: root, encoding: "utf8", env: fixtureEnv(root) });
	assert.equal(result.status, 0, `git ${args[0]} failed: ${result.stderr}`);
}

function websiteFixture(t, files) {
	const root = mkdtempSync(join(tmpdir(), "website-inputs-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const base = {
		".github/workflows/website-build.yml": `on:\n  pull_request:\n    paths:\n${[
			"apps/website/**",
			"apps/terminal/src/config/**",
			"apps/terminal/package.json",
			"apps/terminal/tsconfig.json",
			"tsconfig.base.json",
		]
			.map((path) => `      - "${path}"\n`)
			.join("")}`,
		"apps/website/astro.config.mjs": "",
		"apps/website/tests/site.test.mjs": "",
		"apps/website/scripts/site.mjs": "",
		"apps/website/src/site.ts": "",
		"apps/website/integrations/site.mjs": "",
		"apps/terminal/src/config/hyperliquid.ts": "export const covered = 1;\n",
		"apps/terminal/src/lib/uncovered.ts": "export const uncovered = 1;\n",
		"packages/ui/src/uncovered.ts": "export const uncovered = 1;\n",
	};
	for (const [file, text] of Object.entries({ ...base, ...files })) {
		mkdirSync(dirname(join(root, file)), { recursive: true });
		writeFileSync(join(root, file), text);
	}
	fixtureGit(root, "init", "-q");
	return root;
}

test("finds website inputs written in forms the contract once missed", async (t) => {
	const terminal = "apps/terminal/src/lib/uncovered.ts";
	const cases = [
		["./../ import", { "apps/website/tests/a.test.mjs": 'import "./../../terminal/src/lib/uncovered.ts";\n' }, terminal],
		[
			"./../ text read",
			{ "apps/website/tests/a.test.mjs": 'readFileSync(new URL("./../../../packages/ui/src/uncovered.ts", import.meta.url));\n' },
			"packages/ui/src/uncovered.ts",
		],
		["module under build-steps", { "apps/website/build-steps/10-step.mjs": 'import "../../terminal/src/lib/uncovered.ts";\n' }, terminal],
		["new top-level directory", { "apps/website/lib/step.mjs": 'import "../../terminal/src/lib/uncovered.ts";\n' }, terminal],
		["non-ASCII file name", { "apps/website/build-steps/步骤.mjs": 'import "../../terminal/src/lib/uncovered.ts";\n' }, terminal],
		[
			"script a test imports, formerly excluded as manual",
			{
				"apps/website/scripts/capture-hero.mjs": 'export { uncovered } from "../../terminal/src/lib/uncovered.ts";\n',
				"apps/website/tests/a.test.mjs": 'import "../scripts/capture-hero.mjs";\n',
			},
			terminal,
		],
		["export type without a semicolon", { "apps/website/src/a.ts": 'export type { A }\nimport { uncovered } from "../../terminal/src/lib/uncovered.ts";\n' }, terminal],
		["inline type import", { "apps/website/src/a.ts": 'import { type A } from "../../terminal/src/lib/uncovered.ts";\n' }, terminal],
		["inline type re-export", { "apps/website/src/a.ts": 'export { type A } from "../../terminal/src/lib/uncovered.ts";\n' }, terminal],
		[
			"uncovered module behind a covered terminal module",
			{
				"apps/website/src/a.ts": 'import { covered } from "../../terminal/src/config/hyperliquid.ts";\n',
				"apps/terminal/src/config/hyperliquid.ts": 'export { uncovered as covered } from "../lib/uncovered";\n',
			},
			terminal,
		],
		["alias leaving its root", { "apps/website/src/a.ts": 'import "@/../../terminal/src/lib/uncovered.ts";\n' }, /alias leaves its root/],
		// Already caught: a substitution that normalising would remove, and a substitution in front of an allowed template.
		["substitution normalised away", { "apps/website/tests/a.test.mjs": 'import(`../${x}/../../terminal/src/config/hyperliquid.ts`);\n' }, /dynamic path/],
		["substitution before a template", { "apps/website/tests/a.test.mjs": "import(`../${x}/../${path}`);\n" }, /dynamic path/],
	];
	for (const [form, files, expected] of cases) {
		await t.test(form, (t) => {
			const root = websiteFixture(t, files);
			const inputs = () => websiteWorkflowInputs(root, websiteFiles(root, fixtureEnv(root)));
			if (expected instanceof RegExp) assert.throws(inputs, expected);
			else assert.deepEqual(inputs().missing, [expected]);
		});
	}
});

test("lists website files through Git and refuses an empty listing", (t) => {
	const outside = mkdtempSync(join(tmpdir(), "website-files-"));
	t.after(() => rmSync(outside, { recursive: true, force: true }));
	assert.throws(() => websiteFiles(outside, fixtureEnv(outside)), /git ls-files failed/);
	fixtureGit(outside, "init", "-q");
	assert.throws(() => websiteFiles(outside, fixtureEnv(outside)), /no website files/);

	const root = websiteFixture(t, { "apps/website/src/deleted.ts": "" });
	fixtureGit(root, "add", "apps/website/src/deleted.ts");
	rmSync(join(root, "apps/website/src/deleted.ts"));
	assert.deepEqual(websiteFiles(root, fixtureEnv(root)).sort(), [
		"apps/website/astro.config.mjs",
		"apps/website/integrations/site.mjs",
		"apps/website/scripts/site.mjs",
		"apps/website/src/site.ts",
		"apps/website/tests/site.test.mjs",
	]);
});

test("keeps website fixtures out of the repository a Git hook points at", (t) => {
	const caller = mkdtempSync(join(tmpdir(), "website-caller-"));
	const hook = { GIT_DIR: join(caller, "git-dir"), GIT_INDEX_FILE: join(caller, "index") };
	const previous = Object.keys(hook).map((name) => [name, process.env[name]]);
	t.after(() => {
		for (const [name, value] of previous) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
		rmSync(caller, { recursive: true, force: true });
	});
	Object.assign(process.env, hook);

	const root = websiteFixture(t, {});
	fixtureGit(root, "add", "apps/website/src/site.ts");
	assert.ok(existsSync(join(root, ".git/index")));
	assert.ok(websiteFiles(root, fixtureEnv(root)).includes("apps/website/src/site.ts"));
	assert.deepEqual(readdirSync(caller), []);
});

test("keeps brand coverage when the website workflow only starts for its own inputs", () => {
	const website = readWorkflow("website-build.yml");
	const packageScripts = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts;

	assert.equal(website.includes("run: pnpm test:brand"), true);
	for (const path of [
		"apps/website/**",
		"designs/og-cards/**",
		"scripts/generate-og-cards.mjs",
		"tests/**",
		"apps/terminal/public/og-terminal-1200x630.png",
		"apps/terminal/src/styles.css",
		"packages/ui/src/globals.css",
	]) {
		assert.equal(website.includes(`- "${path}"`), true, `website workflow does not start for ${path}`);
	}

	const terminalBrandTests = packageScripts["test:brand"].match(/src\/lib\/tests\/\S+\.test\.tsx?/g) ?? [];
	assert.equal(terminalBrandTests.length >= 5, true);
	assert.equal(
		terminalBrandTests.includes("src/lib/tests/status-motion-surface-contract.test.ts"),
		true,
		"the spinner registry must run with the brand tests",
	);
	for (const file of terminalBrandTests) assertRunsInTerminalTests(file);
	assert.equal(/vitest run|pnpm test:brand/.test(readWorkflow("production-build.yml")), false);
});

test("re-runs the brand and legal guards whenever the brand source or legal text changes", () => {
	const filtersOf = (name) => new Set([...readWorkflow(name).matchAll(/^      - "([^"]+)"$/gm)].map((match) => match[1]));

	for (const [name, paths] of [
		["terminal-tests.yml", ["brand/**", "legal/**", "scripts/brand*.mjs"]],
		["production-build.yml", ["brand/**", "legal/**"]],
		["static-checks.yml", ["brand/brand.json"]],
		[
			"website-build.yml",
			[
				"brand/**",
				"legal/**",
				"apps/terminal/public/manifest.json",
				"apps/terminal/public/robots.txt",
				"apps/terminal/public/sitemap.xml",
				"apps/terminal/src/config/**",
			],
		],
	]) {
		const filters = filtersOf(name);
		for (const path of paths) {
			assert.equal(filters.has(path), true, `${name} does not start for ${path}`);
		}
	}

	const terminalTests = readWorkflow("terminal-tests.yml");
	assert.equal(terminalTests.includes("run: pnpm brand:check"), true, "terminal tests never check the brand source");
	for (const file of [
		"public-origins.test.ts",
		"brand-catalog-contract.test.ts",
		"pwa-manifest.test.ts",
		"network-storage.test.ts",
		"referral-join.test.ts",
		"referral.test.ts",
		"terms-content.test.ts",
		"legal-policy-contract.test.ts",
		"order-summary.test.tsx",
		"twap-order-summary.test.tsx",
	]) {
		assertRunsInTerminalTests(`src/lib/tests/${file}`);
	}
});

test("never lists a test path that matches no file", () => {
	const workflowNames = readdirSync(new URL("../.github/workflows/", import.meta.url));
	const missing = [];
	for (const name of workflowNames.filter((file) => file.endsWith(".yml"))) {
		const workflow = readWorkflow(name);
		const calls = workflowListItems(workflow)
			.map(stepCommands)
			.flatMap(({ directory, commands }) => commands.flatMap((command) => testRunnerCalls(directory, command)));
		const callsInText = workflow
			.split("\n")
			.filter((line) => !line.trim().startsWith("#"))
			.join("\n")
			.match(TEST_RUNNER_IN_TEXT);
		assert.equal(calls.length, callsInText?.length ?? 0, `${name} has a test runner call whose paths are not read`);
		for (const { directory, paths } of calls) {
			for (const listed of paths) {
				assert.equal(dirname(listed).includes("*"), false, `${name}: ${listed} has a wildcard outside the file name`);
				if (!matchesAnyFile(directory, listed)) missing.push(`${name}: ${join(directory, listed)}`);
			}
		}
	}
	assert.deepEqual(
		missing,
		[],
		"vitest and Playwright read a path that matches no file as a filter that selects nothing, and the step still passes",
	);
});

/** The part of a shell command that runs: everything from the first `#` token on is a comment. */
function executableCommand(command) {
	const tokens = command.split(/\s+/);
	const comment = tokens.findIndex((token) => token.startsWith("#"));
	return (comment < 0 ? tokens : tokens.slice(0, comment)).join(" ");
}

test("runs both TradingView loader handshake tests in the full terminal Vitest step", () => {
	for (const file of [
		"src/lib/tests/chart-library-loader-handshake-contract.test.ts",
		"src/lib/tests/chart-library-loader-handshake.test.ts",
	]) {
		assertRunsInTerminalTests(file);
	}
});

test("ignores a terminal Vitest step whose runner is commented out inline", () => {
	const workflow = readWorkflow("terminal-tests.yml");
	const step = workflowListItems(workflow).find((item) =>
		item.lines.some((line) => line.trim() === `name: ${TERMINAL_VITEST_STEP}`),
	);
	const runLine = step.lines.findIndex((line) => line.trim().startsWith("run:"));
	const commentedOut = [...step.lines];
	commentedOut[runLine] = commentedOut[runLine].replace("run: ", "run: true # ");
	const { directory, commands } = stepCommands({ ...step, lines: commentedOut });
	assert.equal(commands.flatMap((command) => testRunnerCalls(directory, command)).length > 0, true);
	assert.deepEqual(
		commands.flatMap((command) => testRunnerCalls(directory, executableCommand(command))),
		[],
		"a runner behind an inline comment must not count as selected",
	);
});

test("rebuilds and re-checks chunking when a dependency patch changes", () => {
	for (const name of ["terminal-tests.yml", "production-build.yml"]) {
		assert.equal(readWorkflow(name).includes('- "patches/**"'), true, `${name} does not start for patches/**`);
	}
	assertRunsInTerminalTests("src/lib/tests/vite-manual-chunks.test.ts");
});

test("runs the release metadata, CSP and card funding guards on pull requests", () => {
	for (const file of [
		"src/lib/tests/build-meta.test.ts",
		"src/lib/tests/security-policy-docs.test.ts",
		"src/lib/tests/privy-fiat-funding.test.ts",
		"src/lib/tests/privy-fiat-funding-host.test.tsx",
		"src/lib/tests/privy-fiat-funding-host-gate.test.tsx",
		"src/lib/tests/use-privy-fiat-funding-offer.test.tsx",
		"src/lib/tests/deposit-method-chooser.test.tsx",
		"src/lib/tests/deposit-modal-withdrawal-routing-guard.test.tsx",
		"src/lib/tests/use-deposit-routing-guard.test.tsx",
		"tests/mobile-trade-size-validation-a11y.test.tsx",
		"tests/trade-panel-open-interest-cap.test.tsx",
		"src/lib/tests/use-explicit-agent-approval.test.tsx",
		"src/lib/tests/agent-verification-status.test.ts",
		"src/lib/tests/use-agent-status-verification.test.tsx",
		"src/lib/tests/use-agent-status-mobile-cleanup.test.tsx",
		"src/lib/tests/use-agent-registration-race.test.tsx",
		"src/lib/tests/owner-trading-status.test.tsx",
		"src/lib/tests/trading-authorization.test.tsx",
		"src/lib/tests/use-agent-status-cache.test.tsx",
		"src/lib/tests/use-agent-wallet.test.tsx",
		"src/lib/tests/establish-connection-modal.test.tsx",
		"src/lib/tests/use-connection-wallet-client.test.tsx",
		"src/lib/tests/use-terms-acceptance.test.tsx",
		"src/lib/tests/owner-trading-signer.test.tsx",
		"src/lib/tests/dialog-notice-radius-contract.test.ts",
		"src/lib/tests/loading-placeholder-contract.test.ts",
		"src/lib/tests/funds-modal-scroll-contract.test.ts",
		"src/lib/tests/global-modals-hip3-disclaimer.test.tsx",
		"src/lib/tests/deposit-modal-warm.test.ts",
		"src/lib/tests/i18n-reactivity-contract.test.ts",
		"src/lib/tests/agent-session.test.ts",
		"src/lib/tests/use-agent-status-mobile-ended.test.tsx",
		"src/lib/tests/mobile-agent-ended-notifier.test.tsx",
		"src/lib/tests/trading-guard-session.test.tsx",
		"src/lib/tests/use-privy-owner-signer.test.tsx",
		"src/lib/tests/api-wallet-view-agent-only.test.tsx",
		"src/lib/tests/portfolio-page-agent-only.test.tsx",
		"src/lib/tests/referral-dashboard-agent-only.test.tsx",
		"src/lib/tests/mobile-agent-qr-scanner-load.test.ts",
		"src/lib/tests/trading-activation.test.ts",
		"src/components/staking/__tests__/use-staking-controller.test.tsx",
		"src/components/vaults/__tests__/use-vault-action-controller.test.tsx",
	]) {
		assertRunsInTerminalTests(file);
	}
});

function stepIndex(steps, command) {
	return steps.findIndex((step) => stepCommands(step).commands.includes(command));
}

test("tests the built website after building it, and keeps the source tests in the brand step", () => {
	const website = readWorkflow("website-build.yml");
	const websiteScripts = JSON.parse(readFileSync(new URL("../apps/website/package.json", import.meta.url), "utf8")).scripts;
	const steps = workflowListItems(website).filter((item) => item.lines.some((line) => /^\s*run:/.test(line)));

	const build = stepIndex(steps, "pnpm --filter @sairn/website build");
	const dist = stepIndex(steps, "pnpm --filter @sairn/website test:dist");
	assert.equal(build >= 0, true, "the website workflow no longer builds the site");
	assert.equal(dist > build, true, "test:dist reads apps/website/dist, so it must run after the build step");
	assert.equal(stepIndex(steps, "pnpm test:brand") < build, true, "the source tests run before the build");

	assert.match(websiteScripts.test, /--test tests\/\*\.test\.mjs$/, "`test` runs the source-only tests");
	assert.match(websiteScripts["test:dist"], /--test tests\/built\/\*\.test\.mjs$/, "`test:dist` runs the tests that read dist/");
	assert.equal(matchesAnyFile("apps/website", "tests/built/*.test.mjs"), true, "test:dist selects no file");
	const ignored = spawnSync("git", ["check-ignore", "-q", "apps/website/tests/built/site.test.mjs"], { cwd: REPOSITORY_ROOT });
	assert.equal(ignored.status, 1, "the built-site tests must not sit in a directory that .gitignore drops, such as dist/");
	assert.match(
		JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts["test:brand"],
		/pnpm --filter @sairn\/website test(?!:)/,
		"the brand step runs the website source tests",
	);
});

// Astro 7 requires Node >=22.23.4 (apps/website/package.json engines), above the repository's >=22.15.0, so the two
// website workflows pin their own exact 22.x; the terminal workflows keep theirs (ADR 0016, 2026-10-26 note).
const WEBSITE_NODE_VERSION = "22.23.4";

test("runs the website workflows on an exact Node version that satisfies the website's engines", () => {
	const engines = JSON.parse(readFileSync(new URL("../apps/website/package.json", import.meta.url), "utf8")).engines.node;
	const minimum = /^>=(\d+)\.(\d+)\.(\d+)$/.exec(engines);
	assert.ok(minimum, `apps/website engines.node is ${engines}, expected a >=x.y.z minimum`);
	const pinned = WEBSITE_NODE_VERSION.split(".").map(Number);
	const required = minimum.slice(1).map(Number);
	const compare = pinned.map((part, index) => part - required[index]).find((difference) => difference !== 0) ?? 0;
	assert.equal(compare >= 0, true, `Node ${WEBSITE_NODE_VERSION} does not satisfy ${engines}`);
	assert.equal(pinned[0], required[0], "stay on the same Node major as the website's minimum");
	for (const name of ["website-build.yml"]) {
		const versions = [...readWorkflow(name).matchAll(/node-version: (\S+)/g)].map((match) => match[1]);
		assert.deepEqual(versions, [WEBSITE_NODE_VERSION], `${name} must set node-version: ${WEBSITE_NODE_VERSION}`);
	}
});

test("runs nothing on a schedule and never asks the exchange for data from a workflow", () => {
	const directory = new URL("../.github/workflows/", import.meta.url);
	const names = readdirSync(directory).filter((name) => /\.ya?ml$/.test(name));
	assert.ok(names.length > 0);
	for (const name of names) {
		const source = readFileSync(new URL(name, directory), "utf8");
		assert.equal(/^\s*schedule:/m.test(source), false, `${name}: no workflow runs on a timer (ADR 0056)`);
		assert.equal(/\bcron:/.test(source), false, `${name}: no workflow runs on a timer (ADR 0056)`);
		assert.equal(
			/markets:(?:snapshot|icons)/.test(source),
			false,
			`${name}: the market snapshot scripts call the exchange's public API and run on a developer machine only`,
		);
	}
	assert.equal(existsSync(new URL("website-markets-check.yml", directory)), false);
	const websiteScripts = JSON.parse(readFileSync(new URL("../apps/website/package.json", import.meta.url), "utf8")).scripts;
	assert.match(websiteScripts["markets:snapshot"], /scripts\/markets-snapshot\.mjs$/);
});

test("builds the Lambda bundles on every production build and checks each entry before the client build", () => {
	const builds = readWorkflow("production-build.yml");
	const steps = workflowListItems(builds).filter((item) => item.lines.some((line) => /^\s*run:/.test(line)));
	const lambda = stepIndex(steps, "pnpm --filter @sairn/terminal build:lambda");
	assert.equal(lambda >= 0, true, "production-build.yml no longer builds the Lambda bundles");
	const executable = stepCommands(steps[lambda]).commands.map(executableCommand);
	const build = executable.indexOf("pnpm --filter @sairn/terminal build:lambda");
	for (const command of [
		"node deploy/cloudfront/deploy.mjs check-lambda",
		"node --check apps/terminal/dist-lambda/index.mjs",
		"node --check apps/terminal/dist-lambda/csp-report.mjs",
	]) {
		assert.equal(executable.indexOf(command) > build, true, `${command} must run after build:lambda`);
	}
	assert.equal(lambda < stepIndex(steps, "pnpm --filter @sairn/terminal build"), true, "the short Lambda check fails before the long client build");
	assert.equal(
		steps[lambda].lines.some((line) => /^\s*if:/.test(line)),
		false,
		"every matrix entry checks the Lambda bundles",
	);
	assert.equal(
		/^\s*continue-on-error:/m.test(builds),
		false,
		"a failed Lambda check, or any other production build step, must fail the job",
	);
});

/** Node test files that no workflow runs, each with the local command that runs it and the file that documents it. */
const LOCAL_ONLY_NODE_TESTS = {
	"scripts/agents-docs.test.mjs": { command: "pnpm memory:test", documentedIn: "AGENTS.md" },
	"scripts/work-memory.test.mjs": { command: "pnpm memory:test", documentedIn: "AGENTS.md" },
};

function readPackageScripts(directory) {
	return JSON.parse(readFileSync(join(REPOSITORY_ROOT, directory, "package.json"), "utf8")).scripts ?? {};
}

function workspacePackageDirectories() {
	const directories = new Map();
	for (const parent of ["apps", "packages"]) {
		for (const entry of readdirSync(join(REPOSITORY_ROOT, parent))) {
			const manifest = join(REPOSITORY_ROOT, parent, entry, "package.json");
			if (existsSync(manifest)) directories.set(JSON.parse(readFileSync(manifest, "utf8")).name, join(parent, entry));
		}
	}
	return directories;
}

/**
 * The file globs, relative to the repository root, that `node --test` receives from a command,
 * following `pnpm <script>`, `pnpm --filter <package> <script>` and `pnpm --dir <directory> <script>`
 * into the package scripts they run.
 */
function nodeTestGlobs(directory, command, packages, seen = new Set()) {
	const globs = [];
	for (const segment of command.split(/\s*(?:&&|\|\||;|\|)\s*/)) {
		const tokens = segment.trim().split(/\s+/).filter(Boolean);
		if (tokens[0] === "node" && tokens.includes("--test")) {
			for (const token of tokens.slice(1)) if (!token.startsWith("-")) globs.push(join(directory, token));
			continue;
		}
		if (tokens[0] !== "pnpm") continue;
		let scriptDirectory = directory;
		let index = 1;
		while (tokens[index]?.startsWith("-")) {
			const flag = tokens[index];
			const takesValue = flag === "--filter" || flag === "--dir" || flag === "-C";
			if (flag === "--filter") scriptDirectory = packages.get(tokens[index + 1]) ?? scriptDirectory;
			if (flag === "--dir" || flag === "-C") scriptDirectory = join(directory, tokens[index + 1]);
			index += takesValue ? 2 : 1;
		}
		if (tokens[index] === "run") index++;
		const script = tokens[index];
		const body = script === undefined ? undefined : readPackageScripts(scriptDirectory)[script];
		const key = `${scriptDirectory}#${script}`;
		if (typeof body !== "string" || seen.has(key)) continue;
		globs.push(...nodeTestGlobs(scriptDirectory, body, packages, new Set([...seen, key])));
	}
	return globs;
}

function globToPattern(glob) {
	const pattern = glob
		.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
		.replaceAll("**", "\u0000")
		.replaceAll("*", "[^/]*")
		.replaceAll("\u0000", ".*");
	return new RegExp(`^${pattern}$`);
}

function workflowCommands(name) {
	return workflowListItems(readWorkflow(name))
		.map(stepCommands)
		.flatMap(({ directory, commands }) => commands.map((command) => ({ directory, command: executableCommand(command) })));
}

function pullRequestPathFilters(name) {
	return [...readWorkflow(name).matchAll(/^      - "([^"]+)"$/gm)].map((match) => globToPattern(match[1]));
}

test("runs every node test file in a workflow or lists it as local-only", () => {
	const packages = workspacePackageDirectories();
	const nodeTestFiles = spawnSync("git", ["ls-files", "*.test.mjs"], { cwd: REPOSITORY_ROOT, encoding: "utf8" })
		.stdout.split("\n")
		.filter(Boolean)
		// Vitest collects the `.test.mjs` files that import it, with its default include, in their package.
		.filter((file) => !/from\s+["']vitest["']/.test(readFileSync(join(REPOSITORY_ROOT, file), "utf8")));
	const selected = readdirSync(new URL("../.github/workflows/", import.meta.url))
		.filter((name) => name.endsWith(".yml"))
		.flatMap(workflowCommands)
		.flatMap(({ directory, command }) => nodeTestGlobs(directory, command, packages))
		.map(globToPattern);
	const isSelected = (file) => selected.some((pattern) => pattern.test(file));

	assert.equal(nodeTestFiles.includes("scripts/ci-workflows.test.mjs"), true, "the node test file list is empty");
	assert.deepEqual(
		nodeTestFiles.filter((file) => !isSelected(file) && !(file in LOCAL_ONLY_NODE_TESTS)),
		[],
		"a node test file that no workflow runs never fails a pull request; run it in a workflow or list it as local-only",
	);
	for (const [file, { command, documentedIn }] of Object.entries(LOCAL_ONLY_NODE_TESTS)) {
		assert.equal(nodeTestFiles.includes(file), true, `${file} is listed as local-only but is not a node test file`);
		assert.equal(isSelected(file), false, `${file} runs in a workflow; remove it from the local-only list`);
		assert.equal(
			nodeTestGlobs(".", command, packages).some((glob) => globToPattern(glob).test(file)),
			true,
			`${command} does not run ${file}`,
		);
		assert.equal(
			readFileSync(join(REPOSITORY_ROOT, documentedIn), "utf8").includes(command),
			true,
			`${documentedIn} does not tell agents to run ${command}`,
		);
	}
});

test("starts the terminal tests and the production build for every repository script and node test they run", () => {
	const packages = workspacePackageDirectories();
	for (const name of ["terminal-tests.yml", "production-build.yml"]) {
		const filters = pullRequestPathFilters(name);
		const inputs = new Set();
		for (const { directory, command } of workflowCommands(name)) {
			for (const glob of nodeTestGlobs(directory, command, packages)) {
				inputs.add(glob);
				const subject = glob.replace(/\.test\.mjs$/, ".mjs");
				if (subject !== glob && !subject.includes("*") && existsSync(join(REPOSITORY_ROOT, subject))) inputs.add(subject);
			}
			for (const [, script] of command.matchAll(/(?:^|\s)node\s+(?:--[\w-]+\s+)*((?:scripts|deploy)\/\S+\.mjs)(?=\s|$)/g)) {
				inputs.add(join(directory, script));
			}
		}
		assert.equal(inputs.size > 0, true, `${name} runs no repository script`);
		const missing = [...inputs].filter((input) => !input.includes("*") && !filters.some((filter) => filter.test(input)));
		assert.deepEqual(missing, [], `${name} does not start when these files change`);
	}
});
