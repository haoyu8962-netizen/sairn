import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { AI_IP_SET_NAME, createRateRule, createRateRules } from "./config.mjs";
import { CLIENTS, createRateLimiter, holds, readArgs, readList, readRanges, refresh } from "./rate-limit.mjs";

const TOOL = resolve(dirname(fileURLToPath(import.meta.url)), "rate-limit.mjs");
const ACL_ARN = "arn:aws:wafv2:us-east-1:<ACCOUNT_ID>:global/webacl/remote-mcp/11111111-2222-4333-8444-555555555555";
const LIST = { readAt: "2026-12-24", ranges: ["192.0.2.0/24", "198.51.100.7/32"] };

function withDirectory(run) {
	const directory = mkdtempSync(join(tmpdir(), "rate-limit-"));
	return Promise.resolve(run(directory)).finally(() => rmSync(directory, { recursive: true, force: true }));
}

/** The parts of AWS WAF this tool uses: an update replaces everything, needs the last lock, and defaults are filled in. */
function createWorld({ acl = {}, ipSet = null } = {}) {
	const world = {
		calls: [],
		said: [],
		aclArn: ACL_ARN,
		lock: 1,
		acl: { DefaultAction: { Allow: {} }, Description: "remote", VisibilityConfig: { MetricName: "acl" }, Rules: [createRateRule()], ...acl },
		ipSet,
	};
	const answers = {
		"cloudfront get-distribution": () => world.aclArn,
		"wafv2 get-web-acl": () => ({ LockToken: `l${world.lock}`, WebACL: { Name: "remote-mcp", Id: "1", ARN: ACL_ARN, Capacity: 4, LabelNamespace: "x", ...structuredClone(world.acl) } }),
		"wafv2 update-web-acl": ({ LockToken, Name, Scope, Id, ...settings }) => {
			assert.deepEqual([Name, Scope, Id], ["remote-mcp", "CLOUDFRONT", "11111111-2222-4333-8444-555555555555"]);
			assert.equal(LockToken, `l${world.lock}`);
			world.lock += 1;
			world.acl = structuredClone(settings);
			for (const rule of world.acl.Rules) rule.AddedByAws = true;
			return { NextLockToken: `l${world.lock}` };
		},
		"wafv2 list-ip-sets": () => ({ IPSets: world.ipSet ? [{ Name: AI_IP_SET_NAME, Id: "s1", ARN: "arn:ip-set" }] : [{ Name: "another", Id: "s0", ARN: "arn:other" }] }),
		"wafv2 get-ip-set": () => ({ LockToken: "s-lock", IPSet: { Addresses: world.ipSet } }),
		"wafv2 create-ip-set": ({ Name, Scope, IPAddressVersion, Addresses }) => {
			assert.deepEqual([Name, Scope, IPAddressVersion], [AI_IP_SET_NAME, "CLOUDFRONT", "IPV4"]);
			world.ipSet = Addresses;
			return { Summary: { ARN: "arn:ip-set" } };
		},
		"wafv2 update-ip-set": ({ Id, LockToken, Addresses }) => {
			assert.deepEqual([Id, LockToken], ["s1", "s-lock"]);
			world.ipSet = Addresses;
			return {};
		},
	};
	const aws = (args, { input } = {}) => {
		const name = args.slice(0, 2).join(" ");
		world.calls.push(name);
		return structuredClone(answers[name](input));
	};
	world.tool = createRateLimiter({ aws, say: (text) => world.said.push(text), list: () => LIST });
	return world;
}

const changesOf = (world) => world.calls.filter((name) => /update|create/.test(name));

test("every address falls under exactly one of the two rules, and the AI clients get more", () => {
	const [ai, others] = createRateRules("arn:ip-set");
	const rate = (rule) => rule.Statement.RateBasedStatement;
	assert.equal(rate(ai).Limit, 30_000);
	assert.equal(rate(others).Limit, 2_000);
	assert.deepEqual(rate(others).ScopeDownStatement, { NotStatement: { Statement: rate(ai).ScopeDownStatement } });
	for (const rule of [ai, others]) {
		assert.deepEqual(rule.Action, { Block: {} });
		assert.equal(rate(rule).AggregateKeyType, "IP");
		assert.equal(rate(rule).EvaluationWindowSec, 300);
		assert.equal(rule.VisibilityConfig.MetricName, rule.Name);
	}
	assert.notEqual(ai.Priority, others.Priority);
	assert.equal(others.Name, createRateRule().Name, "the rule that is online is replaced, not joined by another");
});

test("apply saves what was there, writes both rules, keeps every other setting, and restore brings it back", () =>
	withDirectory((directory) => {
		const world = createWorld();
		const before = structuredClone(world.acl);
		const backup = join(directory, "acl.json");
		world.tool.apply({ distributionId: "E1", backup });
		assert.deepEqual(world.ipSet, LIST.ranges);
		assert.ok(holds(world.acl.Rules, createRateRules("arn:ip-set")));
		const { Rules: _rules, ...others } = world.acl;
		assert.deepEqual(others, { DefaultAction: { Allow: {} }, Description: "remote", VisibilityConfig: { MetricName: "acl" } });
		world.tool.show({ distributionId: "E1" });
		assert.match(world.said.at(-3), /AI clients, 30000 requests per IP in 300 seconds, then Block\n.*everybody else, 2000 requests/);
		assert.equal(world.said.at(-1), "They are the same.");

		world.tool.apply({ distributionId: "E1", backup: join(directory, "second.json") });
		assert.equal(world.acl.Rules.length, 2, "applying it again changes nothing");
		assert.throws(() => world.tool.apply({ distributionId: "E1", backup }), /exists; nothing was changed/);

		world.tool.restore({ distributionId: "E1", backup });
		assert.ok(holds(world.acl, before));
		assert.equal(world.acl.Rules.length, 1);
	}));

test("a web ACL with rules or settings of somebody else, or none at all, is refused before a change", () =>
	withDirectory((directory) => {
		const backup = join(directory, "acl.json");
		const foreign = { ...createRateRule(), Name: "added-by-hand" };
		for (const [world, reason] of [
			[createWorld({ acl: { Rules: [createRateRule(), foreign] } }), /rules this tool does not write \(added-by-hand\)/],
			[createWorld({ acl: { NewSetting: {} } }), /would lose \(NewSetting\)/],
			[Object.assign(createWorld(), { aclArn: "" }), /no web ACL/],
		]) {
			assert.throws(() => world.tool.apply({ distributionId: "E1", backup }), reason);
			assert.deepEqual(changesOf(world), []);
		}
	}));

test("an answer that does not hold what was written is an error", () =>
	withDirectory((directory) => {
		const world = createWorld();
		const settle = world.acl;
		Object.defineProperty(world, "acl", { get: () => settle, set: () => {} });
		assert.throws(() => world.tool.apply({ distributionId: "E1", backup: join(directory, "acl.json") }), /does not hold the two rules/);
	}));

test("the lists are read from the form their owners publish them in, and anything else is refused", () => {
	const anthropic = (ranges) => `# IP addresses\n\n## Outbound IP addresses\n\nText\n\n### IPv4\n\n\`\`\`text wrap\n${ranges}\n\`\`\`\n\n## Inbound IP addresses\n\n### IPv4\n\n\`\`\`text wrap\n203.0.113.0/24\n\`\`\`\n`;
	assert.deepEqual(readRanges("anthropic", anthropic("198.51.100.0/24\n192.0.2.0/24\n192.0.2.0/24")), ["192.0.2.0/24", "198.51.100.0/24"]);
	const openai = (prefixes) => JSON.stringify({ creationTime: "x", prefixes });
	assert.deepEqual(readRanges("openai", openai([{ ipv4Prefix: "192.0.2.0/24" }, { ipv6Prefix: "2001:db8::/32" }])), ["192.0.2.0/24"]);
	for (const [name, text] of [
		["anthropic", anthropic("")],
		["anthropic", "## Something else"],
		["anthropic", anthropic("0.0.0.0/0")],
		["anthropic", anthropic("10.0.0.0/8")],
		["anthropic", anthropic("not a range")],
		["openai", openai([])],
	]) {
		assert.throws(() => readRanges(name, text), /cannot be read as IPv4 ranges/);
	}
});

test("refresh writes both lists or none", () =>
	withDirectory(async (directory) => {
		const file = join(directory, "list.json");
		const said = [];
		const pages = {
			[CLIENTS.anthropic.url]: "## Outbound IP addresses\n### IPv4\n```text\n192.0.2.0/24\n```\n",
			[CLIENTS.openai.url]: '{"prefixes":[{"ipv4Prefix":"198.51.100.7/32"}]}',
		};
		const options = { file, say: (text) => said.push(text), now: () => new Date("2026-12-24T01:00:00Z") };
		await refresh({ ...options, fetch: async (url) => new Response(pages[url]) });
		assert.deepEqual(readList(file), LIST);
		assert.match(said[0], /^2 ranges; 2 new, 0 gone/);
		const before = readFileSync(file, "utf8");
		const broken = async (url) => new Response(pages[url], { status: url === CLIENTS.openai.url ? 503 : 200 });
		await assert.rejects(refresh({ ...options, fetch: broken }), /answers 503; the file was not changed/);
		assert.equal(readFileSync(file, "utf8"), before);
	}));

test("the committed lists can be used", () => {
	const { readAt, ranges } = readList();
	assert.match(readAt, /^20\d\d-\d\d-\d\d$/);
	assert.ok(ranges.length > 2 && ranges.length <= 10_000, "AWS WAF takes 10,000 ranges in one set");
	assert.ok(ranges.includes("160.79.104.0/21"));
});

test("without --execute nothing is contacted, and options are checked first", () => {
	for (const command of ["apply", "restore"]) {
		const { status, stdout } = spawnSync(process.execPath, [TOOL, command, "--distribution-id", "E1", "--backup", "x"], { encoding: "utf8", env: { PATH: "" } });
		assert.equal(status, 0);
		assert.match(stdout, /nothing was contacted or changed/);
	}
	for (const args of [[], ["other"], ["show"], ["apply", "--distribution-id", "E1"], ["show", "--distribution-id"], ["show", "--distribution-id", "E1", "--backup", "x"]]) {
		assert.throws(() => readArgs(args));
	}
});

test("a file that holds no rules is not restored", () =>
	withDirectory((directory) => {
		const backup = join(directory, "acl.json");
		writeFileSync(backup, '{"settings":{"Rules":[]}}');
		const world = createWorld();
		assert.throws(() => world.tool.restore({ distributionId: "E1", backup }), /holds no rules/);
		assert.deepEqual(changesOf(world), []);
	}));
