import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
	createDistributionConfig,
	createExecutionRolePolicy,
	createOriginRequestPolicyConfig,
	createRateRule,
	FORWARDED_HEADERS,
	FUNCTION_SETTINGS,
	isAllowedOrigins,
	MANAGED_CACHE_DISABLED,
	readApexDomain,
	toLive,
	toStaged,
} from "./config.mjs";
import { COMMANDS, readArgs } from "./operate.mjs";
import { createPlan } from "./plan.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SECRET = "ab".repeat(32);
const OPTIONS = { functionUrlDomain: "abc123.lambda-url.us-east-1.on.aws", originRequestPolicyId: "00000000-0000-4000-8000-000000000000", edgeSecret: SECRET };
const CERTIFICATE = "arn:aws:acm:us-east-1:<ACCOUNT_ID>:certificate/example";
const LIVE = { host: "mcp.example.test", certificateArn: CERTIFICATE };

test("the origin request policy forwards the protocol headers and Origin, no cookie and no query string", () => {
	const policy = createOriginRequestPolicyConfig();
	assert.deepEqual(policy.HeadersConfig.Headers.Items, ["Accept", "Content-Type", "MCP-Protocol-Version", "Mcp-Method", "Mcp-Name", "Origin"]);
	assert.equal(policy.HeadersConfig.Headers.Quantity, FORWARDED_HEADERS.length);
	assert.ok(!FORWARDED_HEADERS.some((header) => /^(cookie|host|authorization)$/i.test(header)));
	assert.equal(policy.CookiesConfig.CookieBehavior, "none");
	assert.equal(policy.QueryStringsConfig.QueryStringBehavior, "none");
});

test("a new distribution is disabled, has no domain name, caches nothing and sends the secret to its one origin", () => {
	const config = createDistributionConfig(OPTIONS);
	assert.equal(config.Enabled, false);
	assert.deepEqual(config.Aliases, { Quantity: 0, Items: [] });
	assert.deepEqual(config.ViewerCertificate, { CloudFrontDefaultCertificate: true });
	assert.equal(config.DefaultCacheBehavior.CachePolicyId, MANAGED_CACHE_DISABLED);
	assert.equal(config.DefaultCacheBehavior.ViewerProtocolPolicy, "https-only");
	assert.equal(config.CacheBehaviors.Quantity, 0);
	assert.equal(config.Origins.Quantity, 1);
	const [origin] = config.Origins.Items;
	assert.equal(origin.CustomOriginConfig.OriginProtocolPolicy, "https-only");
	assert.ok(origin.CustomOriginConfig.OriginReadTimeout > FUNCTION_SETTINGS.timeoutSeconds);
	assert.deepEqual(origin.CustomHeaders, { Quantity: 1, Items: [{ HeaderName: "X-Sairn-Edge-Secret", HeaderValue: SECRET }] });
	for (const bad of [{ functionUrlDomain: "evil.example" }, { originRequestPolicyId: "" }, { edgeSecret: undefined }, { edgeSecret: "short" }]) {
		assert.throws(() => createDistributionConfig({ ...OPTIONS, ...bad }));
	}
});

test("going live needs the web ACL and a us-east-1 certificate, and both stages keep everything else", () => {
	const staged = { ...createDistributionConfig(OPTIONS), WebACLId: "acl", AddedByAws: { kept: true } };
	const live = toLive(staged, LIVE);
	assert.equal(live.Enabled, true);
	assert.deepEqual(live.Aliases, { Quantity: 1, Items: [LIVE.host] });
	assert.equal(live.ViewerCertificate.ACMCertificateArn, CERTIFICATE);
	assert.equal(live.ViewerCertificate.MinimumProtocolVersion, "TLSv1.2_2021");
	assert.deepEqual(toStaged(live), staged);
	assert.throws(() => toLive({ ...staged, WebACLId: "" }, LIVE), /no web ACL/);
	assert.throws(() => toLive(staged, { ...LIVE, certificateArn: "arn:aws:acm:eu-west-1:x:certificate/y" }), /us-east-1/);
	assert.throws(() => toLive(staged, { ...LIVE, certificateArn: undefined }), /us-east-1/);
});

test("allowed origins follow the function's rule", () => {
	for (const value of ["", "https://a.example", "https://a.example, https://b.example"]) assert.ok(isAllowedOrigins(value), value);
	for (const value of ["*", "http://a.example", "https://a.example/", "https://a.example/x", "a.example"]) assert.ok(!isAllowedOrigins(value), value);
});

test("the function settings keep the reserved concurrency, the time limits, the log retention and the rate rule", () => {
	assert.equal(FUNCTION_SETTINGS.reservedConcurrency, 100);
	assert.ok(FUNCTION_SETTINGS.timeoutSeconds > 21 && FUNCTION_SETTINGS.timeoutSeconds < 30);
	assert.equal(FUNCTION_SETTINGS.logRetentionDays, 30);
	assert.deepEqual(createExecutionRolePolicy().Statement[0].Action, ["logs:CreateLogStream", "logs:PutLogEvents"]);
	assert.deepEqual(createRateRule().Statement.RateBasedStatement, { Limit: 2000, EvaluationWindowSec: 300, AggregateKeyType: "IP" });
});

test("traffic is opened last: budget and rate limit first, a disabled distribution, then enabling and DNS", () => {
	const ids = createPlan("example.test").map((step) => step.id);
	const order = ["budget", "log-group", "role", "function", "function-url", "distribution-staged", "rate-limit", "enable", "dns", "reopen", "verify"].map((id) => ids.indexOf(id));
	assert.ok(!order.includes(-1));
	assert.deepEqual([...order].sort((a, b) => a - b), order);
	assert.ok(ids.indexOf("certificate") < ids.indexOf("enable") && ids.indexOf("origin-request-policy") < ids.indexOf("distribution-staged"));
});

test("every step names who runs it, and every step that changes something needs its own approval", () => {
	const readOnly = new Set(["check-concurrency", "bundle"]);
	const plan = createPlan("example.test");
	for (const step of plan) {
		assert.ok(["operator", "agent"].includes(step.who), step.id);
		assert.equal(step.approval, !readOnly.has(step.id), step.id);
		assert.ok(step.commands.length > 0 || step.manual, step.id);
		for (const command of step.commands) if (/^(aws|curl) |operate\.mjs/.test(command)) assert.equal(step.who, "operator", `${step.id}: ${command}`);
	}
	assert.equal(plan[0].id, "check-concurrency");
	assert.match(plan[0].check, /at least 900 /);
});

test("every printed command is one a shell takes as it is, and every operate.mjs command is one it accepts", () => {
	for (const { id, commands } of createPlan("example.test")) {
		for (const command of commands) {
			assert.doesNotMatch(command, /(^|\s)#/, `${id}: an interactive zsh passes a comment on as arguments`);
			const filled = command
				.replaceAll("<CERTIFICATE_ARN>", "arn:aws:acm:us-east-1:0:certificate/x")
				.replaceAll("<ACCOUNT_ID>", "0")
				.replaceAll(/<[A-Z_0-9]+>/g, "1");
			assert.doesNotMatch(filled, /[<>](?!\/dev\/)/, `${id}: ${filled}`);
			assert.equal(spawnSync("/bin/sh", ["-n", "-c", filled]).status, 0, `${id}: ${command}`);
			const operate = filled.match(/^node deploy\/remote-mcp\/operate\.mjs (.*)$/)?.[1];
			if (operate) {
				const options = readArgs(operate.split(" "));
				assert.equal(options.execute, !COMMANDS[options.command].readOnly, command);
			}
			assert.doesNotMatch(command, /secret/i, `${id}: only operate.mjs handles the secret`);
		}
	}
});

test("no printed AWS command can repeat the function's environment or the origin's headers", () => {
	const commands = createPlan("example.test").flatMap((step) => step.commands);
	const aws = commands.filter((command) => command.startsWith("aws "));
	assert.ok(aws.length > 8);
	for (const command of aws) {
		assert.doesNotMatch(command, /^aws lambda (?:create-function |update-function|publish-version|get-function|list-)|^aws cloudfront (?:create-distribution|update-distribution|get-distribution|list-distributions)/);
	}
});

test("the log check proves the test call was captured before it searches for the address, and says what is not evidence", () => {
	const verify = createPlan("example.test").find((step) => step.id === "verify");
	const at = (pattern) => verify.commands.findIndex((command) => pattern.test(command));
	const captured = at(/filter-log-events .*"get_account".*length\(events\)/);
	assert.ok(captured >= 0 && captured < at(/filter-log-events .*<TEST_ADDRESS_WITHOUT_0X>.*length\(events\)/));
	assert.match(verify.check, /captured nothing, so they are not evidence/);
	assert.match(verify.check, /first show that it captured the test request/);
});

test("the script prints the plan and the JSON its commands take", () => {
	const run = (...args) => execFileSync(process.execPath, [resolve(HERE, "plan.mjs"), ...args], { encoding: "utf8" });
	assert.match(run(), new RegExp(`mcp\\.${readApexDomain().replaceAll(".", "\\.")}`));
	assert.deepEqual(JSON.parse(run("--origin-request-policy-config")), createOriginRequestPolicyConfig());
	assert.deepEqual(JSON.parse(run("--rate-rule")), createRateRule());
	assert.equal(JSON.parse(run("--trust-policy")).Statement[0].Principal.Service, "lambda.amazonaws.com");
	assert.equal(JSON.parse(run("--execution-role-policy", "us-east-1", "0")).Statement[0].Resource, "arn:aws:logs:us-east-1:0:log-group:/aws/lambda/sairn-remote-mcp:*");
	assert.notEqual(spawnSync(process.execPath, [resolve(HERE, "plan.mjs"), "--execute"]).status, 0);
});

test("the sources and the printed plan carry no account number or key", () => {
	const files = ["config.mjs", "operate.mjs", "plan.mjs", "README.md"].map((file) => readFileSync(resolve(HERE, file), "utf8"));
	for (const text of [...files, execFileSync(process.execPath, [resolve(HERE, "plan.mjs")], { encoding: "utf8" })]) {
		assert.doesNotMatch(text, /(?<![0-9a-f-])\d{12}(?![0-9a-f])/);
		assert.doesNotMatch(text, /AKIA[0-9A-Z]{16}/);
	}
});
