import assert from "node:assert/strict";
import test from "node:test";
import { createLambdaHandler } from "../../apps/remote-mcp/src/lambda.ts";
import { TOOL_ERROR_CODES } from "../../apps/remote-mcp/src/log.ts";
import { createMcpRequestHandler } from "../../packages/sairn-agent/src/mcp/handler.ts";
import { FUNCTION_SETTINGS } from "../remote-mcp/config.mjs";
import {
	createEdgeTemplate,
	createMainAlarms,
	createMainTemplate,
	createProbes,
	EDGE_REGION,
	FILTERS,
	MCP_LOG_GROUP,
	NAMESPACE,
	readRelaySource,
	RELAY_ALARM,
	RELAY_LOG_GROUP,
	TELEGRAM_PARAMETER,
} from "./config.mjs";
import { matches } from "./pattern.mjs";
import { mcpRequest, SAMPLES } from "./samples.mjs";

const SECRET = "a".repeat(40);
const alarmsOf = (template) => Object.values(template.Resources).filter(({ Type }) => Type === "AWS::CloudWatch::Alarm");
const matchedBy = (group, line) => FILTERS.filter((filter) => filter.group === group && matches(filter.pattern, line)).map(({ id }) => id);

test("every filter matches its samples and no other, and every filter has one", () => {
	const seen = new Set();
	for (const [group, samples] of Object.entries(SAMPLES)) {
		for (const { line, matches: expected } of samples) {
			assert.deepEqual(matchedBy(group, line).sort(), [...expected].sort(), line);
			for (const id of expected) seen.add(id);
		}
	}
	assert.deepEqual(FILTERS.filter(({ id }) => !seen.has(id)), []);
	assert.equal(new Set(FILTERS.map(({ id }) => id)).size, FILTERS.length);
});

/** Lines the real function writes: the real adapter, entry and tools, and an exchange that fails in every way. */
async function realLines() {
	const lines = [];
	const event = (path, body, method = "POST") => ({
		rawPath: path,
		headers: { "x-sairn-edge-secret": SECRET, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
		requestContext: { http: { method } },
		...(body ? { body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: body }), isBase64Encoded: false } : {}),
	});
	const env = { SAIRN_MCP_EDGE_SECRET: SECRET };
	const start = (upstream, createHandler = (options) => createMcpRequestHandler({ ...options, fetch: upstream && ((url, init) => options.fetch(url, init)) })) => createLambdaHandler({ env, log: (line) => lines.push(line), createHandler });
	const realFetch = globalThis.fetch;
	const quote = { name: "get_quote", arguments: { market: "perp:BTC" } };
	try {
		for (const answer of [() => new Response("", { status: 429 }), () => new Response("", { status: 400 }), () => new Response("not json"), () => new Response("[]")]) {
			globalThis.fetch = async () => answer();
			await start(true)(event("/v1/mainnet", quote));
		}
	} finally {
		globalThis.fetch = realFetch;
	}
	await start(false, () => async () => new Response("", { status: 500 }))(event("/v1/mainnet", quote));
	await start(false, () => () => Promise.reject(new Error("x")))(event("/v1/testnet", quote));
	await start(false)(event("/healthz", null, "GET"));
	createLambdaHandler({ env: { ...env, SAIRN_MCP_INFO_URL: "http://x" }, log: (line) => lines.push(line), createHandler: () => assert.fail() });
	return lines;
}

test("the filters match what the real remote function writes when something fails", async () => {
	const lines = await realLines();
	const found = lines.map((line) => matchedBy(MCP_LOG_GROUP, line));
	const count = (id) => found.filter((ids) => ids.includes(id)).length;
	assert.equal(count("McpRateLimited"), 1);
	assert.equal(count("McpUpstreamFailed:error"), 1);
	assert.equal(count("McpUpstreamFailed:invalid"), 2);
	assert.equal(count("McpInternal:outcome"), 2);
	assert.equal(count("McpInternal:start"), 1);
	assert.equal(count("McpHealthChecks"), 1);
	assert.equal(count("McpRequests"), 6);
	assert.equal(count("McpUpstreamRequests"), 4);
	const [request] = lines.filter((line) => line.includes("RATE_LIMITED")).map((line) => JSON.parse(line));
	assert.deepEqual(Object.keys(request), Object.keys(JSON.parse(mcpRequest())), "the samples have the fields of a real line");
	for (const code of ["INTERNAL_ERROR", "RATE_LIMITED", "UPSTREAM_ERROR", "UPSTREAM_TIMEOUT", "UPSTREAM_INVALID", "STALE_DATA"]) assert.ok(TOOL_ERROR_CODES.includes(code));
	assert.deepEqual(TOOL_ERROR_CODES.filter((code) => code.startsWith("UPSTREAM_")).length, 3, "a new upstream error needs a filter");
});

test("every alarm reads a metric that a filter or AWS writes, and says what happened, whom it hits and what to do", () => {
	const written = new Set(FILTERS.map(({ metric }) => metric));
	const all = [...createMainAlarms(), RELAY_ALARM];
	assert.equal(new Set(all.map(({ id }) => id)).size, all.length);
	for (const { id, message, metrics } of all) {
		for (const { Namespace, MetricName } of metrics) assert.ok(Namespace === "AWS/Lambda" || (Namespace === NAMESPACE && written.has(MetricName)), `${id}: ${MetricName}`);
		assert.match(message, /^(?:🔴 紧急|🟠 重要)｜[^\n]+\n影响：[^\n]+\n先做：[^\n]+$/, id);
	}
	const half = (alarms) => alarms.find(({ id }) => id === "mcp-half-full").threshold;
	assert.equal(half(createMainAlarms()), FUNCTION_SETTINGS.reservedConcurrency / 2);
	assert.equal(half(createMainAlarms(20)), 10);
	assert.equal(createMainTemplate({ mcpConcurrency: 20 }).Resources.Relay.Properties.Environment.Variables.MCP_CONCURRENCY, "20");
});

test("missing data is fine for a count of errors and trouble for what has to report by itself; every alarm tells of its end", () => {
	const mainAlarms = alarmsOf(createMainTemplate());
	const edgeAlarms = alarmsOf(createEdgeTemplate());
	const breaching = [...mainAlarms, ...edgeAlarms].filter(({ Properties }) => Properties.TreatMissingData === "breaching").map(({ Properties }) => Properties.AlarmName);
	assert.deepEqual(breaching, ["sairn-alert-geo-silent", ...createProbes().map(({ id }) => `sairn-alert-probe-${id}`)]);
	for (const { Properties } of [...mainAlarms, ...edgeAlarms]) {
		assert.ok(["breaching", "notBreaching"].includes(Properties.TreatMissingData), Properties.AlarmName);
		assert.deepEqual(Properties.OKActions, Properties.AlarmActions);
		assert.equal(Properties.AlarmActions.length, 1);
		assert.ok(Properties.AlarmDescription.length <= 1024);
		assert.ok(Properties.DatapointsToAlarm <= Properties.EvaluationPeriods);
	}
	assert.equal(mainAlarms.length, createMainAlarms().length + 1);
});

test("a quiet period is a 0 for everything that is written only when something happens", () => {
	for (const template of [createMainTemplate(), createEdgeTemplate()]) {
		for (const { Properties } of alarmsOf(template)) {
			if (Properties.Namespace === "AWS/Route53") continue;
			assert.equal(Properties.MetricName, undefined, Properties.AlarmName);
			const [total, ...metrics] = Properties.Metrics;
			assert.equal(total.Expression, metrics.map(({ Id }) => `FILL(${Id},0)`).join("+"));
			assert.deepEqual(Properties.Metrics.filter(({ ReturnData }) => ReturnData), [total]);
		}
	}
});

test("the relay's own failure goes to the topic that does not lead to the relay", () => {
	const { Resources } = createMainTemplate();
	assert.deepEqual(Resources.AlarmRelay.Properties.AlarmActions, [{ Ref: "FailureTopic" }]);
	const lambdas = Object.values(Resources).filter(({ Type, Properties }) => Type === "AWS::SNS::Subscription" && Properties.Protocol === "lambda");
	assert.deepEqual(lambdas.map(({ Properties }) => Properties.TopicArn), [{ Ref: "Topic" }]);
});

test("the fallback e-mail is chosen by the body, because an alarm carries no attribute", () => {
	for (const template of [createMainTemplate(), createEdgeTemplate()]) {
		const { Properties, Condition } = template.Resources.Mail;
		assert.equal(Condition, "HasMail");
		assert.equal(Properties.FilterPolicyScope, "MessageBody");
		assert.deepEqual(Properties.FilterPolicy, { AlarmName: [{ exists: true }] });
		assert.equal(template.Parameters.AlertEmail.NoEcho, true);
	}
	assert.equal(createMainTemplate().Resources.FailureMail.Properties.FilterPolicy, undefined);
});

test("the relay may read one parameter, write its own log and publish to two topics", () => {
	const { Resources } = createMainTemplate();
	const [{ PolicyDocument }] = Resources.RelayRole.Properties.Policies;
	const actions = Object.fromEntries(PolicyDocument.Statement.flatMap(({ Action, Resource }) => [Action].flat().map((action) => [action, Resource])));
	assert.deepEqual(Object.keys(actions).sort(), [
		"cloudwatch:DescribeAlarms",
		"cloudwatch:GetMetricData",
		"logs:CreateLogStream",
		"logs:PutLogEvents",
		"sns:ListSubscriptionsByTopic",
		"sns:Publish",
		"ssm:GetParameter",
	]);
	assert.match(actions["ssm:GetParameter"]["Fn::Sub"], new RegExp(`parameter${TELEGRAM_PARAMETER}$`));
	assert.equal(actions["sns:Publish"].length, 2);
	assert.equal(Resources.Relay.Properties.ReservedConcurrentExecutions, 5);
	assert.equal(Resources.Relay.Properties.Code.ZipFile, readRelaySource());
	const sources = [Resources.TopicMayInvoke, Resources.EdgeTopicMayInvoke].map(({ Properties }) => JSON.stringify(Properties.SourceArn));
	assert.match(sources[1], new RegExp(`:sns:${EDGE_REGION}:`));
	assert.notEqual(sources[0], sources[1]);
});

test("log groups that exist are named and not created; the relay's own stays when the stack goes", () => {
	const { Resources } = createMainTemplate();
	const groups = Object.values(Resources).filter(({ Type }) => Type === "AWS::Logs::LogGroup");
	assert.deepEqual(groups.map(({ Properties }) => Properties.LogGroupName), [RELAY_LOG_GROUP]);
	assert.equal(groups[0].DeletionPolicy, "RetainExceptOnCreate", "a first deployment that fails leaves nothing in the way of the next");
	const filters = Object.values(Resources).filter(({ Type }) => Type === "AWS::Logs::MetricFilter");
	assert.equal(filters.length, FILTERS.length);
	for (const { Properties } of filters) {
		const [transformation] = Properties.MetricTransformations;
		assert.equal(transformation.Dimensions, undefined, "no dimension could carry something personal");
		assert.equal(transformation.DefaultValue, 0, "a metric that was never written is nothing to add up");
	}
});

test("the templates hold no account number, address or key", () => {
	for (const template of [createMainTemplate(), createEdgeTemplate()]) {
		const text = JSON.stringify(template);
		assert.doesNotMatch(text, /(?<![0-9a-f-])\d{12}(?![0-9a-f])/);
		assert.doesNotMatch(text, /AKIA|[a-z0-9._-]+@[a-z0-9-]+\.[a-z]+|\d{5,}:[A-Za-z0-9_-]{30,}/i);
	}
});
