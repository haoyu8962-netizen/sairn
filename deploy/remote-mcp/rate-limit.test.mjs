import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { hasAwsCli, withAwsCli } from "../aws-cli-harness.mjs";
import { AI_IP_SET_NAME, createRateRule, createRateRules } from "./config.mjs";
import { AwsError, createAwsCli } from "./operate.mjs";
import { CLIENTS, createRateLimiter, holds, readArgs, readList, readRanges, refresh } from "./rate-limit.mjs";

const TOOL = resolve(dirname(fileURLToPath(import.meta.url)), "rate-limit.mjs");
const ACL_ARN = "arn:aws:wafv2:us-east-1:<ACCOUNT_ID>:global/webacl/remote-mcp/11111111-2222-4333-8444-555555555555";
const LIST = { readAt: "2026-12-24", ranges: ["192.0.2.0/24", "198.51.100.7/32"] };

function withDirectory(run) {
	const directory = mkdtempSync(join(tmpdir(), "rate-limit-"));
	return Promise.resolve(run(directory)).finally(() => rmSync(directory, { recursive: true, force: true }));
}

/** The parts of AWS WAF this tool uses: an update replaces everything, needs the last lock, and defaults are filled in. */
function createWorld({ acl = {}, ipSet = null, unavailable = 0 } = {}) {
	const world = {
		calls: [],
		said: [],
		distribution: { acl: ACL_ARN, reference: "sairn-remote-mcp", origin: "sairn-remote-mcp" },
		waits: 0,
		lock: 1,
		acl: { DefaultAction: { Allow: {} }, Description: "remote", VisibilityConfig: { MetricName: "acl" }, Rules: [createRateRule()], ...acl },
		ipSet,
	};
	const answers = {
		"cloudfront get-distribution": () => world.distribution,
		"wafv2 get-web-acl": () => ({ LockToken: `l${world.lock}`, WebACL: { Name: "remote-mcp", Id: "1", ARN: ACL_ARN, Capacity: 4, LabelNamespace: "x", ...structuredClone(world.acl) } }),
		"wafv2 update-web-acl": ({ LockToken, Name, Scope, Id, ...settings }) => {
			assert.deepEqual([Name, Scope, Id], ["remote-mcp", "CLOUDFRONT", "11111111-2222-4333-8444-555555555555"]);
			assert.equal(LockToken, `l${world.lock}`);
			assert.notEqual(settings.Description, "", "AWS takes no empty description");
			world.beforeUpdate?.(settings);
			if (unavailable-- > 0) throw new AwsError("aws wafv2 update-web-acl failed: WAFUnavailableEntityException", "WAFUnavailableEntityException");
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
	const aws = (args, { body, once = false } = {}) => {
		const name = args.slice(0, 2).join(" ");
		world.calls.push(name);
		assert.equal(once, name === "wafv2 update-web-acl", "only this one takes a refusal for nothing written");
		return structuredClone(answers[name](body));
	};
	world.tool = createRateLimiter({ aws, say: (text) => world.said.push(text), list: () => world.list ?? LIST, pause: async () => (world.waits += 1) });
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

const ID = { distributionId: "E1" };

test("apply saves what was there, writes both rules, keeps every other setting, and restore brings it back", () =>
	withDirectory(async (directory) => {
		const world = createWorld();
		const before = structuredClone(world.acl);
		const backup = join(directory, "acl.json");
		await world.tool.apply({ ...ID, backup });
		assert.deepEqual(world.ipSet, LIST.ranges);
		assert.ok(holds(world.acl.Rules, createRateRules("arn:ip-set")));
		const { Rules: _rules, ...others } = world.acl;
		assert.deepEqual(others, { DefaultAction: { Allow: {} }, Description: "remote", VisibilityConfig: { MetricName: "acl" } });
		world.tool.show(ID);
		assert.match(world.said.at(-3), /AI clients, 30000 requests per IP in 300 seconds, then Block\n.*everybody else, 2000 requests/);
		assert.equal(world.said.at(-1), "They are the same.");
		await assert.rejects(world.tool.apply({ ...ID, backup }), /exists: choose another name; nothing was changed/);
		await world.tool.restore({ ...ID, backup });
		assert.ok(holds(world.acl, before));
		assert.equal(world.acl.Rules.length, 1);
		assert.match(world.said.at(-1), /stay as an unused IP set/);
	}));

test("a later apply that wrote a wrong list is taken back with its addresses", () =>
	withDirectory(async (directory) => {
		const world = createWorld();
		await world.tool.apply({ ...ID, backup: join(directory, "1.json") });
		world.list = { readAt: "2027-01-24", ranges: ["203.0.113.0/24"] };
		await world.tool.apply({ ...ID, backup: join(directory, "2.json") });
		assert.equal(world.acl.Rules.length, 2, "the rules are replaced, not added to");
		assert.deepEqual(world.ipSet, ["203.0.113.0/24"]);
		await world.tool.restore({ ...ID, backup: join(directory, "2.json") });
		assert.deepEqual(world.ipSet, LIST.ranges);
		assert.equal(world.acl.Rules.length, 2);
		assert.match(world.said.at(-1), /addresses of the AI clients included/);
	}));

test("addresses another run wrote in between are no success, for apply and restore", () =>
	withDirectory(async (directory) => {
		const world = createWorld();
		await world.tool.apply({ ...ID, backup: join(directory, "1.json") });
		await world.tool.apply({ ...ID, backup: join(directory, "2.json") });
		world.beforeUpdate = () => (world.ipSet = ["203.0.113.0/24"]);
		await assert.rejects(world.tool.apply({ ...ID, backup: join(directory, "3.json") }), /does not hold the addresses that were written, somebody else may have changed it: run show/);
		await assert.rejects(world.tool.restore({ ...ID, backup: join(directory, "2.json") }), /does not hold the addresses that were written/);
		world.beforeUpdate = null;
		await world.tool.restore({ ...ID, backup: join(directory, "2.json") });
		assert.deepEqual(world.ipSet, LIST.ranges);
	}));

test("a web ACL without a description is written without one", () =>
	withDirectory(async (directory) => {
		const world = createWorld({ acl: { Description: "" } });
		await world.tool.apply({ ...ID, backup: join(directory, "acl.json") });
		assert.ok(!Object.hasOwn(world.acl, "Description"));
	}));

test("a write whose answer got lost is looked up, and only a refusal is told as unchanged", () =>
	withDirectory(async (directory) => {
		const lost = (world, code, writes) => {
			world.beforeUpdate = (settings) => {
				if (writes) world.acl = structuredClone(settings);
				throw new AwsError(`aws wafv2 update-web-acl failed: ${code ?? "no answer that could be read"}`, code);
			};
			return world;
		};
		for (const [index, code] of ["WAFOptimisticLockException", undefined, "InternalError"].entries()) {
			const written = lost(createWorld(), code, true);
			await written.tool.apply({ ...ID, backup: join(directory, `${index}a.json`) });
			assert.match(written.said.at(-1), /holds both rules/);
			await assert.rejects(lost(createWorld(), code, false).tool.apply({ ...ID, backup: join(directory, `${index}b.json`) }), /does not hold the new rules, somebody else may have changed it: run show/);
		}
		await assert.rejects(lost(createWorld(), "WAFInvalidParameterException", false).tool.apply({ ...ID, backup: join(directory, "c.json") }), /WAFInvalidParameterException; the rules of the web ACL are as they were/);
	}));

test("a new IP set that AWS does not know everywhere yet is waited for, and in the end the message says what holds", () =>
	withDirectory(async (directory) => {
		const world = createWorld({ unavailable: 3 });
		await world.tool.apply({ ...ID, backup: join(directory, "1.json") });
		assert.equal(world.waits, 3);
		assert.equal(world.acl.Rules.length, 2);
		const never = createWorld({ unavailable: 99 });
		await assert.rejects(never.tool.apply({ ...ID, backup: join(directory, "2.json") }), /WAFUnavailableEntityException; the rules of the web ACL are as they were/);
		assert.equal(never.waits, 19);
		assert.equal(never.acl.Rules.length, 1);
	}));

test("another distribution, or rules and settings of somebody else, are refused before a change, by restore as well", () =>
	withDirectory(async (directory) => {
		const saved = join(directory, "saved.json");
		await createWorld().tool.apply({ ...ID, backup: saved });
		const foreign = { ...createRateRule(), Name: "added-by-hand" };
		const rules = { acl: { Rules: [createRateRule(), foreign] } };
		const other = (distribution) => Object.assign(createWorld(), { distribution });
		for (const [create, reason] of [
			[() => createWorld(rules), /rules this tool does not write \(added-by-hand\)/],
			[() => createWorld({ acl: { NewSetting: {} } }), /would lose \(NewSetting\)/],
			[() => other({ acl: "", reference: "sairn-remote-mcp", origin: "sairn-remote-mcp" }), /no web ACL/],
			[() => other({ acl: ACL_ARN, reference: "terminal", origin: "s3" }), /is not the distribution of the remote MCP address/],
		]) {
			for (const [command, backup] of [["apply", join(directory, "new.json")], ["restore", saved]]) {
				const world = create();
				await assert.rejects(world.tool[command]({ ...ID, backup }), reason, command);
				assert.deepEqual(changesOf(world), []);
			}
		}
		const moved = other({ acl: ACL_ARN.replace("11111111", "99999999"), reference: "sairn-remote-mcp", origin: "sairn-remote-mcp" });
		await assert.rejects(moved.tool.restore({ ...ID, backup: saved }), /saved from another web ACL; nothing was changed/);
	}));

test("an answer that does not hold what was written is an error", () =>
	withDirectory(async (directory) => {
		const world = createWorld();
		const settle = world.acl;
		Object.defineProperty(world, "acl", { get: () => settle, set: () => {} });
		await assert.rejects(world.tool.apply({ ...ID, backup: join(directory, "acl.json") }), /does not hold the two rules/);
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
	withDirectory(async (directory) => {
		const backup = join(directory, "acl.json");
		writeFileSync(backup, '{"settings":{"Rules":[]}}');
		const world = createWorld();
		await assert.rejects(world.tool.restore({ distributionId: "E1", backup }), /holds no rules/);
		assert.deepEqual(changesOf(world), []);
	}));

test("the real AWS CLI takes what apply and restore send", { skip: hasAwsCli ? false : "AWS CLI 2 is not installed" }, () =>
	withDirectory(async (directory) => {
		const aclArn = ACL_ARN.replace("<ACCOUNT_ID>", "1");
		const acl = (Rules) => ({ LockToken: "11111111-2222-4333-8444-555555555555", WebACL: { Name: "remote-mcp", Id: "1", ARN: aclArn, DefaultAction: { Allow: {} }, Description: "", VisibilityConfig: { SampledRequestsEnabled: false, CloudWatchMetricsEnabled: true, MetricName: "acl" }, Rules } });
		const one = acl([createRateRule()]);
		const two = acl(createRateRules("arn:aws:wafv2:us-east-1:1:global/ipset/x/1"));
		const Summary = { Name: AI_IP_SET_NAME, Id: "11111111-2222-4333-8444-555555555555", ARN: "arn:aws:wafv2:us-east-1:1:global/ipset/x/1" };
		const distribution = `<Distribution><Id>E1</Id><DistributionConfig><CallerReference>sairn-remote-mcp</CallerReference><Origins><Quantity>1</Quantity><Items><Origin><Id>sairn-remote-mcp</Id><DomainName>x</DomainName></Origin></Items></Origins><WebACLId>${aclArn}</WebACLId></DistributionConfig></Distribution>`;
		const answers = {
			"GET /2020-05-31/distribution/E1": distribution,
			GetWebACL: [one, two, two, one],
			ListIPSets: [{ IPSets: [] }, { IPSets: [Summary] }],
			GetIPSet: { LockToken: "11111111-2222-4333-8444-555555555555", IPSet: { ...Summary, IPAddressVersion: "IPV4", Addresses: LIST.ranges } },
			CreateIPSet: { Summary },
			UpdateWebACL: { NextLockToken: "11111111-2222-4333-8444-555555555555" },
		};
		await withAwsCli(answers, async ({ env, read }) => {
			const tool = createRateLimiter({ aws: createAwsCli({ profile: "test", region: "us-east-1", env }), say: () => {}, list: () => LIST, pause: async () => {} });
			const backup = join(directory, "acl.json");
			await tool.apply({ ...ID, backup });
			await tool.restore({ ...ID, backup });
			const sent = read().filter(({ operation }) => /^(?:Create|Update)/.test(operation));
			assert.deepEqual(sent.map(({ operation }) => operation), ["CreateIPSet", "UpdateWebACL", "UpdateWebACL"]);
			assert.deepEqual(sent[0].input.Addresses, LIST.ranges);
			assert.deepEqual(sent[1].input.Rules, createRateRules(Summary.ARN));
			assert.ok(!Object.hasOwn(sent[1].input, "Description"));
			assert.deepEqual(sent[2].input.Rules, [createRateRule()]);
		});
	}));
