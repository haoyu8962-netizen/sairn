// What is watched, when it counts as trouble and what the message says (ADR 0072), and the two CloudFormation templates
// made from it. Nothing here talks to any service.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FUNCTION_NAME as MCP_FUNCTION, FUNCTION_SETTINGS, LOG_GROUP as MCP_LOG_GROUP } from "../remote-mcp/config.mjs";

export { MCP_FUNCTION, MCP_LOG_GROUP };

const HERE = dirname(fileURLToPath(import.meta.url));

export const MAIN_REGION = "ap-northeast-1";
/** Route 53, CloudFront and the firewall of CloudFront report only there, and an alarm reaches only a topic of its region. */
export const EDGE_REGION = "us-east-1";
export const WEB_FUNCTION = "gatu-terminal-api";
export const WEB_LOG_GROUP = `/aws/lambda/${WEB_FUNCTION}`;
export const PREFIX = "sairn-alert";
export const RELAY_FUNCTION = `${PREFIX}-relay`;
export const RELAY_LOG_GROUP = `/aws/lambda/${RELAY_FUNCTION}`;
export const TOPIC = `${PREFIX}s`;
export const FAILURE_TOPIC = `${PREFIX}-relay-failures`;
export const TELEGRAM_PARAMETER = "/sairn/alerts/telegram";
export const NAMESPACE = "Sairn/Alerts";
export const STACKS = Object.freeze({
	main: { name: `${PREFIX}s-main`, region: MAIN_REGION },
	edge: { name: `${PREFIX}s-edge`, region: EDGE_REGION },
});

export function readHosts() {
	const { apex, app } = JSON.parse(readFileSync(resolve(HERE, "../../brand/brand.json"), "utf8")).domains.primary;
	return { app, mcp: `mcp.${apex}` };
}

/**
 * The metric filters. The remote function writes bare JSON lines, so its patterns are JSON patterns. The website's
 * function writes through `console`, and Lambda puts a time and a request number before each line: that is no JSON any
 * more, and only patterns of quoted words match it. A pattern that matches nothing fails without a sound, so
 * `deploy/alerts/config.test.mjs` and `alert-filters-contract.test.ts` of the terminal run every one of them on lines
 * the real code wrote, and `operate.mjs check-filters` has AWS do the same.
 */
const TOOL_ROUTES = '($.route = "mainnet" || $.route = "testnet")';
const mcp = (metric, pattern, { part = null, value = "1" } = {}) => ({ id: part ? `${metric}:${part}` : metric, group: MCP_LOG_GROUP, metric, pattern, value });
const web = (metric, event, part = null, isOneOfSeveral = true) => ({
	id: part && isOneOfSeveral ? `${metric}:${part}` : metric,
	group: WEB_LOG_GROUP,
	metric,
	pattern: [event, part].filter(Boolean).map((word) => `"${word}"`).join(" "),
	value: "1",
});

export const CRASH_KINDS = Object.freeze(["react_boundary", "router_boundary", "react_uncaught", "window_error", "unhandled_rejection"]);
export const GEO_OUTAGES = Object.freeze(["provider_error", "missing_config", "invalid_response", "missing_ip"]);

export const FILTERS = Object.freeze([
	mcp("McpRequests", `{ $.event = "mcp_request" && ${TOOL_ROUTES} }`),
	mcp("McpHealthChecks", '{ $.event = "mcp_request" && $.route = "healthz" }'),
	mcp("McpInternal", '{ $.event = "mcp_start" && $.config != "ok" }', { part: "start" }),
	mcp("McpInternal", '{ $.event = "mcp_request" && ($.outcome = "config-invalid" || $.outcome = "internal-error" || $.outcome = "handler-error") }', { part: "outcome" }),
	mcp("McpInternal", '{ $.toolCalls[*].errorCode = "INTERNAL_ERROR" }', { part: "tool" }),
	mcp("McpRateLimited", '{ $.toolCalls[*].errorCode = "RATE_LIMITED" }'),
	mcp("McpUpstreamFailed", '{ $.toolCalls[*].errorCode = "UPSTREAM_ERROR" }', { part: "error" }),
	mcp("McpUpstreamFailed", '{ $.toolCalls[*].errorCode = "UPSTREAM_TIMEOUT" }', { part: "timeout" }),
	mcp("McpUpstreamFailed", '{ $.toolCalls[*].errorCode = "UPSTREAM_INVALID" }', { part: "invalid" }),
	mcp("McpUpstreamFailed", '{ $.toolCalls[*].errorCode = "STALE_DATA" }', { part: "stale" }),
	mcp("McpUpstreamFailed", '{ $.event = "mcp_request" && $.outcome = "timeout" }', { part: "late" }),
	mcp("McpSlow", `{ $.event = "mcp_request" && ${TOOL_ROUTES} && $.durationMs > 10000 }`),
	mcp("McpUpstreamRequests", '{ $.route = "mainnet" && $.upstreamRequests > 0 }', { value: "$.upstreamRequests" }),
	web("WebFailures", "api_handler_failure"),
	...GEO_OUTAGES.map((reason) => web("GeoOutages", "geo_lookup_failure", reason)),
	web("GeoBudget", "geo_lookup_failure", "budget_exhausted", false),
	...CRASH_KINDS.map((kind) => web("BrowserCrashes", "client_runtime_error", kind)),
	{ id: "GeoProbeAnswers", group: RELAY_LOG_GROUP, metric: "GeoProbeAnswers", pattern: '{ $.event = "geo_probe" && $.ok IS TRUE }', value: "1" },
	{ id: "GeoProbeFailures", group: RELAY_LOG_GROUP, metric: "GeoProbeFailures", pattern: '{ $.event = "geo_probe" && $.ok IS FALSE }', value: "1" },
]);

const MINUTES = 60;
const URGENT = "🔴 紧急";
const IMPORTANT = "🟠 重要";
const own = (name) => ({ Namespace: NAMESPACE, MetricName: name });
const lambda = (name, functionName) => ({ Namespace: "AWS/Lambda", MetricName: name, Dimensions: [{ Name: "FunctionName", Value: functionName }] });

/**
 * One alarm each. `metrics` are added up. `missing` says what no data means: for a count of errors it is none, for
 * something that has to report by itself it is trouble. The first line of the message is its title.
 */
const alarm = (id, level, title, effect, first, { metrics, threshold, minutes = 5, stat = "Sum", when = "GreaterThanOrEqualToThreshold", missing = "notBreaching", periods = 1, of = periods }) => ({
	id,
	level,
	message: `${level}｜${title}\n影响：${effect}\n先做：${first}`,
	metrics,
	threshold,
	period: minutes * MINUTES,
	stat,
	when,
	missing,
	periods,
	of,
});

export const createMainAlarms = (mcpConcurrency = FUNCTION_SETTINGS.reservedConcurrency) => [
	alarm("geo-probe", URGENT, "地区检查不可用", "整个网站不能下单。", `打开 https://${readHosts().app}/api/geo 看是否报错；多半是 IPdata 的额度用完或它出了故障。`, { metrics: [own("GeoProbeFailures")], threshold: 1 }),
	alarm("geo-silent", IMPORTANT, "地区检查的自动探测停了", "地区检查坏了也不会马上知道。", "看转发函数 sairn-alert-relay 和它的定时任务还在不在。", {
		metrics: [own("GeoProbeAnswers"), own("GeoProbeFailures")],
		threshold: 1,
		minutes: 30,
		when: "LessThanThreshold",
		missing: "breaching",
	}),
	alarm("geo-lookups", URGENT, "用户的地区检查失败", "遇到的用户不能下单。", "到 IPdata 后台看额度和状态；再看网站接口的日志。", { metrics: [own("GeoOutages")], threshold: 2 }),
	alarm("web-api", URGENT, "网站接口出错", "地区检查、排行榜和错误上报可能不可用。", `在 Lambda 控制台打开 ${WEB_FUNCTION}，看报错和是否被限流。`, {
		metrics: [lambda("Errors", WEB_FUNCTION), lambda("Throttles", WEB_FUNCTION), own("WebFailures")],
		threshold: 3,
	}),
	alarm("mcp-errors", URGENT, "AI 地址内部出错", "用户的 AI 可能查不到数据、起草不了订单。", "如果刚发布过，先退回上一个版本。", {
		metrics: [lambda("Errors", MCP_FUNCTION), own("McpInternal")],
		threshold: 1,
	}),
	alarm("mcp-rate-limited", IMPORTANT, "AI 地址被限频", "一部分用户的 AI 会被要求等一会儿。", "看是不是用的人多了：是就按扩容手册进入下一步。", { metrics: [own("McpRateLimited")], threshold: 3 }),
	alarm("mcp-upstream", IMPORTANT, "AI 地址读不到行情或账户", "一部分用户的 AI 查询失败。", "看 Hyperliquid 是否故障或落后；用的是付费来源时，看它的状态，必要时改回官方接口。", { metrics: [own("McpUpstreamFailed")], threshold: 5 }),
	alarm("mcp-throttled", IMPORTANT, "AI 地址拒绝了请求", "同时用的人超过上限，一部分请求没有处理。", "看并发和用量；有意停用时这是正常的。", { metrics: [lambda("Throttles", MCP_FUNCTION)], threshold: 5 }),
	alarm("mcp-half-full", IMPORTANT, "AI 地址用到一半容量", "现在还正常，再多就会有人被拒绝。", "准备扩容。", {
		metrics: [lambda("ConcurrentExecutions", MCP_FUNCTION)],
		threshold: mcpConcurrency / 2,
		minutes: 1,
		stat: "Maximum",
		periods: 3,
		of: 5,
	}),
	alarm("mcp-slow", IMPORTANT, "AI 地址变慢", "有请求超过 10 秒才回答。", "看上游是否变慢。", { metrics: [own("McpSlow")], threshold: 3 }),
	alarm("mcp-usage", IMPORTANT, "AI 地址向上游问得太多", "用付费来源时会很快用掉额度。", "看是用户多了还是有人在刷；有人刷就先停用地址或收紧限速。", { metrics: [own("McpUpstreamRequests")], threshold: 30_000, minutes: 60 }),
	alarm("geo-budget", IMPORTANT, "有人在大量查询地区", "通常只影响那一个网络。", "同时有“地区检查不可用”时按那一条处理，否则先观察。", { metrics: [own("GeoBudget")], threshold: 30 }),
	alarm("browser-crashes", IMPORTANT, "用户的页面在崩溃", "有用户看到错误页或白屏，分不清是一个人还是多个人。", "刚发布过网站就先检查那次改动。", { metrics: [own("BrowserCrashes")], threshold: 5 }),
];

/**
 * It cannot report its own failure through itself, so this one goes to a topic with nothing but the e-mail. It counts
 * what Lambda gave up: an error or a throttle is tried again and usually still arrives.
 */
export const RELAY_ALARM = alarm("relay", URGENT, "有报警没能发到 Telegram", "那一条只在这个邮箱里；没修好之前后面的也是。", "确认机器人还在群里；重新运行 set-telegram，再运行 test。", {
	metrics: [lambda("AsyncEventsDropped", RELAY_FUNCTION)],
	threshold: 1,
});

export function createProbes({ app, mcp: mcpHost } = readHosts()) {
	return [
		{ id: "web", host: app, path: "/", title: "网站打不开", effect: "用户不能使用网站。" },
		{ id: "web-health", host: app, path: "/api/health", title: "网站接口连不上", effect: "整个网站不能下单。" },
		{ id: "mcp-health", host: mcpHost, path: "/healthz", title: "AI 地址连不上", effect: "用户的 AI 不能使用 Sairn。" },
	];
}

/** Three is the fewest Route 53 takes; together they ask about once a second or two. */
const PROBE_REGIONS = ["us-east-1", "ap-northeast-1", "eu-west-1"];

const logicalId = (id) => id.replace(/(?:^|-)([a-z0-9])/g, (_, letter) => letter.toUpperCase());

/**
 * CloudWatch goes on with old data points as long as there are enough of them, whatever `missing` says: a count that is
 * written only when something fails would keep its alarm on, or off, long after the last one. FILL makes each quiet
 * period a 0. AWS does not say what it makes of a metric that was never written; the filters write a 0 from their first
 * minute with any line on (`DefaultValue`), so that there is none. A check from outside reports all the time and needs
 * neither.
 */
function createAlarm({ id, message, metrics, threshold, period, stat, when, missing, periods, of }, topic) {
	const single = metrics.length === 1 && metrics[0].Namespace === "AWS/Route53";
	return {
		Type: "AWS::CloudWatch::Alarm",
		Properties: {
			AlarmName: `${PREFIX}-${id}`,
			AlarmDescription: message,
			ComparisonOperator: when,
			Threshold: threshold,
			EvaluationPeriods: of,
			DatapointsToAlarm: periods,
			TreatMissingData: missing,
			AlarmActions: [{ Ref: topic }],
			OKActions: [{ Ref: topic }],
			...(single
				? { ...metrics[0], Period: period, Statistic: stat }
				: {
						Metrics: [
							{ Id: "total", Expression: metrics.map((_, index) => `FILL(m${index},0)`).join("+"), ReturnData: true },
							...metrics.map((Metric, index) => ({ Id: `m${index}`, MetricStat: { Metric, Period: period, Stat: stat }, ReturnData: false })),
						],
					}),
		},
	};
}

const describeTemplate = (Description, { Parameters, Conditions, Resources, Outputs }) => ({ AWSTemplateFormatVersion: "2010-09-09", Description, Parameters, ...(Conditions ? { Conditions } : {}), Resources, ...(Outputs ? { Outputs } : {}) });

const MAIL_PARAMETER = { Type: "String", NoEcho: true, Default: "", Description: "Address of the e-mail that gets every alarm, too; empty for none" };
const HAS_MAIL = { HasMail: { "Fn::Not": [{ "Fn::Equals": [{ Ref: "AlertEmail" }, ""] }] } };
const topicArn = (region, name) => ({ "Fn::Sub": `arn:aws:sns:${region}:\${AWS::AccountId}:${name}` });

/**
 * The e-mail gets alarms, not the daily messages. It is told by the body: a message without any attribute, as
 * CloudWatch sends them, matches no filter on attributes, not even one that asks for a missing attribute.
 */
function createMail(topic, { alarmsOnly }) {
	return {
		Type: "AWS::SNS::Subscription",
		Condition: "HasMail",
		Properties: {
			TopicArn: { Ref: topic },
			Protocol: "email",
			Endpoint: { Ref: "AlertEmail" },
			...(alarmsOnly ? { FilterPolicyScope: "MessageBody", FilterPolicy: { AlarmName: [{ exists: true }] } } : {}),
		},
	};
}

export function readRelaySource() {
	return readFileSync(resolve(HERE, "relay.cjs"), "utf8");
}

const assumedBy = (service, condition) => ({
	Version: "2012-10-17",
	Statement: [{ Effect: "Allow", Principal: { Service: service }, Action: "sts:AssumeRole", ...(condition ? { Condition: condition } : {}) }],
});

export function createMainTemplate({ mcpConcurrency = FUNCTION_SETTINGS.reservedConcurrency } = {}) {
	const { app } = readHosts();
	const relayArn = { "Fn::GetAtt": ["Relay", "Arn"] };
	const parameterArn = { "Fn::Sub": `arn:aws:ssm:\${AWS::Region}:\${AWS::AccountId}:parameter${TELEGRAM_PARAMETER}` };
	const filters = FILTERS.map(({ group, metric, pattern, value }, index) => [
		`Filter${String(index + 1).padStart(2, "0")}${metric}`,
		{
			Type: "AWS::Logs::MetricFilter",
			...(group === RELAY_LOG_GROUP ? { DependsOn: "RelayLogs" } : {}),
			Properties: { LogGroupName: group, FilterPattern: pattern, MetricTransformations: [{ MetricNamespace: NAMESPACE, MetricName: metric, MetricValue: value, DefaultValue: 0 }] },
		},
	]);
	const schedule = (expression, task, timezone) => ({
		Type: "AWS::Scheduler::Schedule",
		Properties: {
			ScheduleExpression: expression,
			...(timezone ? { ScheduleExpressionTimezone: timezone } : {}),
			FlexibleTimeWindow: { Mode: "OFF" },
			Target: { Arn: relayArn, RoleArn: { "Fn::GetAtt": ["ScheduleRole", "Arn"] }, Input: JSON.stringify({ task }), RetryPolicy: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 600 } },
		},
	});
	const invokedBy = (SourceArn) => ({ Type: "AWS::Lambda::Permission", Properties: { FunctionName: relayArn, Action: "lambda:InvokeFunction", Principal: "sns.amazonaws.com", SourceArn } });
	return describeTemplate("Sairn alerts (ADR 0072): log metrics, alarms, the relay to Telegram and the daily summary", {
		Parameters: { AlertEmail: MAIL_PARAMETER },
		Conditions: HAS_MAIL,
		Resources: {
			Topic: { Type: "AWS::SNS::Topic", Properties: { TopicName: TOPIC } },
			FailureTopic: { Type: "AWS::SNS::Topic", Properties: { TopicName: FAILURE_TOPIC } },
			Mail: createMail("Topic", { alarmsOnly: true }),
			FailureMail: createMail("FailureTopic", { alarmsOnly: false }),
			RelayLogs: { Type: "AWS::Logs::LogGroup", DeletionPolicy: "RetainExceptOnCreate", UpdateReplacePolicy: "Retain", Properties: { LogGroupName: RELAY_LOG_GROUP, RetentionInDays: 30 } },
			RelayRole: {
				Type: "AWS::IAM::Role",
				Properties: {
					AssumeRolePolicyDocument: assumedBy("lambda.amazonaws.com"),
					Policies: [
						{
							PolicyName: "relay",
							PolicyDocument: {
								Version: "2012-10-17",
								Statement: [
									{ Effect: "Allow", Action: ["logs:CreateLogStream", "logs:PutLogEvents"], Resource: { "Fn::GetAtt": ["RelayLogs", "Arn"] } },
									{ Effect: "Allow", Action: "ssm:GetParameter", Resource: parameterArn },
									/** Neither of the two can be limited to single metrics or alarms. */
									{ Effect: "Allow", Action: ["cloudwatch:GetMetricData", "cloudwatch:DescribeAlarms"], Resource: "*" },
									{ Effect: "Allow", Action: ["sns:ListSubscriptionsByTopic"], Resource: [{ Ref: "Topic" }, { Ref: "FailureTopic" }, topicArn(EDGE_REGION, TOPIC)] },
									{ Effect: "Allow", Action: ["sns:Publish"], Resource: [{ Ref: "Topic" }, topicArn(EDGE_REGION, TOPIC)] },
								],
							},
						},
					],
				},
			},
			Relay: {
				Type: "AWS::Lambda::Function",
				Properties: {
					FunctionName: RELAY_FUNCTION,
					Runtime: "nodejs22.x",
					Architectures: ["arm64"],
					Handler: "index.handler",
					MemorySize: 256,
					Timeout: 90,
					/** Its own share, so that alarms still go out while the website uses up everything else. */
					ReservedConcurrentExecutions: 5,
					LoggingConfig: { LogGroup: { Ref: "RelayLogs" } },
					Role: { "Fn::GetAtt": ["RelayRole", "Arn"] },
					Code: { ZipFile: readRelaySource() },
					Environment: {
						Variables: {
							TELEGRAM_PARAMETER,
							NAMESPACE,
							EDGE_REGION,
							ALARM_PREFIX: `${PREFIX}-`,
							TOPIC: { Ref: "Topic" },
							FAILURE_TOPIC: { Ref: "FailureTopic" },
							EDGE_TOPIC: topicArn(EDGE_REGION, TOPIC),
							GEO_URL: `https://${app}/api/geo`,
							MCP_FUNCTION,
							MCP_CONCURRENCY: String(mcpConcurrency),
							WEB_LOG_GROUP,
						},
					},
				},
			},
			RelaySubscription: { Type: "AWS::SNS::Subscription", Properties: { TopicArn: { Ref: "Topic" }, Protocol: "lambda", Endpoint: relayArn } },
			TopicMayInvoke: invokedBy({ Ref: "Topic" }),
			EdgeTopicMayInvoke: invokedBy(topicArn(EDGE_REGION, TOPIC)),
			ScheduleRole: {
				Type: "AWS::IAM::Role",
				Properties: {
					AssumeRolePolicyDocument: assumedBy("scheduler.amazonaws.com", { StringEquals: { "aws:SourceAccount": { Ref: "AWS::AccountId" } } }),
					Policies: [{ PolicyName: "invoke", PolicyDocument: { Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "lambda:InvokeFunction", Resource: relayArn }] } }],
				},
			},
			DailySummary: schedule("cron(0 9 * * ? *)", "day", "Asia/Shanghai"),
			GeoProbe: schedule("rate(5 minutes)", "probe"),
			...Object.fromEntries(filters),
			...Object.fromEntries(createMainAlarms(mcpConcurrency).map((entry) => [`Alarm${logicalId(entry.id)}`, createAlarm(entry, "Topic")])),
			AlarmRelay: createAlarm(RELAY_ALARM, "FailureTopic"),
		},
		Outputs: { RelayArn: { Value: relayArn } },
	});
}

export function createEdgeTemplate() {
	const probes = createProbes().flatMap(({ id, host, path, title, effect }) => {
		const check = `Check${logicalId(id)}`;
		const definition = alarm(`probe-${id}`, URGENT, title, effect, `打开 https://${host}${path} 看一眼；刚发布过就先退回，刚停用过就不用管。`, {
			metrics: [{ Namespace: "AWS/Route53", MetricName: "HealthCheckStatus", Dimensions: [{ Name: "HealthCheckId", Value: { Ref: check } }] }],
			threshold: 1,
			minutes: 1,
			stat: "Minimum",
			when: "LessThanThreshold",
			missing: "breaching",
			periods: 2,
		});
		return [
			[
				check,
				{
					Type: "AWS::Route53::HealthCheck",
					Properties: {
						HealthCheckConfig: { Type: "HTTPS", FullyQualifiedDomainName: host, Port: 443, ResourcePath: path, EnableSNI: true, RequestInterval: 30, FailureThreshold: 3, Regions: PROBE_REGIONS },
						HealthCheckTags: [{ Key: "Name", Value: `${PREFIX}-${id}` }],
					},
				},
			],
			[`Alarm${logicalId(definition.id)}`, createAlarm(definition, "Topic")],
		];
	});
	const blocked = alarm("firewall", IMPORTANT, "防火墙在大量拦截", "可能有人在刷 AI 地址，也可能误拦了 AI 厂商。", "运行 rate-limit.mjs show，看厂商的地址清单是否过期。", {
		metrics: [{ Namespace: "AWS/WAFV2", MetricName: "BlockedRequests", Dimensions: [{ Name: "WebACL", Value: { Ref: "WebAclMetric" } }, { Name: "Rule", Value: "ALL" }] }],
		threshold: 100,
	});
	return describeTemplate("Sairn alerts (ADR 0072): checks from outside and the firewall of the AI address", {
		Parameters: {
			AlertEmail: MAIL_PARAMETER,
			RelayArn: { Type: "String", AllowedPattern: `arn:aws:lambda:${MAIN_REGION}:[0-9]{12}:function:${RELAY_FUNCTION}` },
			WebAclMetric: { Type: "String", MinLength: 1, Description: "Metric name of the web ACL of the AI address" },
		},
		Conditions: HAS_MAIL,
		Resources: {
			Topic: { Type: "AWS::SNS::Topic", Properties: { TopicName: TOPIC } },
			Mail: createMail("Topic", { alarmsOnly: true }),
			RelaySubscription: { Type: "AWS::SNS::Subscription", Properties: { TopicArn: { Ref: "Topic" }, Protocol: "lambda", Endpoint: { Ref: "RelayArn" } } },
			...Object.fromEntries(probes),
			AlarmFirewall: createAlarm(blocked, "Topic"),
		},
	});
}
