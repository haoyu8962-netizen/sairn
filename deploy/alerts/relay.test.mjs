import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createEdgeTemplate, createMainAlarms, createMainTemplate } from "./config.mjs";

const { createRelay, formatMessage } = createRequire(import.meta.url)("./relay.cjs");
const TOKEN = `12345678:${"T".repeat(35)}`;
const NOW = Date.UTC(2026, 11, 24, 1, 0, 30);
const { Variables } = createMainTemplate().Resources.Relay.Properties.Environment;
const ENV = { ...Variables, AWS_REGION: "ap-northeast-1", TOPIC: "arn:main", FAILURE_TOPIC: "arn:failure", EDGE_TOPIC: "arn:edge" };

function createWorld({ answers = [], aws = {} } = {}) {
	const world = { asked: [], waits: [], lines: [], published: [], reads: 0, now: NOW };
	const metric = (Id, ...Values) => ({ Id, Values });
	world.relay = createRelay({
		env: ENV,
		now: () => world.now,
		wait: async (ms) => world.waits.push(ms),
		log: (line) => world.lines.push(line),
		fetch: async (url, init) => {
			world.asked.push({ url, init });
			const answer = answers.length > 1 ? answers.shift() : answers[0];
			if (answer instanceof Error) throw answer;
			return typeof answer === "function" ? answer() : new Response("{}", { status: answer ?? 200 });
		},
		aws: {
			readParameter: async (name) => {
				world.reads += 1;
				assert.equal(name, "/sairn/alerts/telegram");
				return JSON.stringify({ token: TOKEN, chatId: "-100" });
			},
			readMetrics: async (region, { MetricDataQueries }) =>
				region === "us-east-1"
					? [metric("days", 200, 201), metric("days", 45), metric("days")]
					: MetricDataQueries.map(({ Id }) => (Id === "busiest" ? metric(Id, 3, 14) : metric(Id, 20, 5))),
			readAlarms: async () => [],
			readSubscriptions: async () => [{ Protocol: "email", SubscriptionArn: "arn:aws:sns:x" }],
			publish: async (region, topic, message) => world.published.push({ region, topic, text: JSON.parse(message).text }),
			...aws,
		},
	});
	world.texts = () => world.asked.map(({ init }) => JSON.parse(init.body).text);
	return world;
}

const alarm = (fields = {}) => ({ AlarmName: "sairn-alert-geo-lookups", AlarmDescription: "🔴 紧急｜标题\n影响：谁。\n先做：什么。", NewStateValue: "ALARM", OldStateValue: "OK", StateChangeTime: "2026-12-24T01:02:03.000+0000", ...fields });
const records = (...messages) => ({ Records: messages.map((message) => ({ Sns: { Message: typeof message === "string" ? message : JSON.stringify(message) } })) });

test("an alarm says what the description says and when, in Beijing time; its end names what is over", () => {
	assert.equal(formatMessage(JSON.stringify(alarm())), "🔴 紧急｜标题\n影响：谁。\n先做：什么。\n时间：12-24 09:02（北京时间）");
	assert.equal(formatMessage(JSON.stringify(alarm({ NewStateValue: "OK" }))), "🟢 已恢复｜标题\n时间：12-24 09:02（北京时间）");
	assert.match(formatMessage(JSON.stringify(alarm({ AlarmDescription: null }))), /^🟠 重要｜sairn-alert-geo-lookups\n/);
	assert.equal(formatMessage('{"text":"⚪ 每日"}'), "⚪ 每日");
	for (const strange of ["", "text", "null", "[]", "{}", '{"AlarmName":"x"}']) assert.match(formatMessage(strange), /读不懂的报警/);
});

test("an alarm that was just made is no news, one that found trouble at once is", async () => {
	const born = { OldStateValue: "INSUFFICIENT_DATA" };
	assert.equal(formatMessage(JSON.stringify(alarm({ ...born, NewStateValue: "OK" }))), null);
	const noData = "Threshold Crossed: no datapoints were received for 2 periods and 2 missing datapoints were treated as [Breaching].";
	const early = formatMessage(JSON.stringify(alarm({ ...born, NewStateReason: noData })));
	assert.match(early, /^⚪ 还没有数据｜[^\n]+\n.*没有收到，就当它真的出了事。\n时间：/, "CloudWatch says nothing more if the trouble is real");
	assert.match(formatMessage(JSON.stringify(alarm({ ...born, NewStateReason: "Threshold Crossed: 1 datapoint [0.0] was less than the threshold (1.0)." }))), /^🔴/);
	assert.match(formatMessage(JSON.stringify(alarm({ NewStateReason: noData }))), /^🔴/, "one that falls silent later is news");
	const world = createWorld();
	await world.relay(records(alarm({ ...born, NewStateValue: "OK" })));
	assert.equal(world.asked.length, 0);
	assert.equal(world.reads, 0, "a new alarm does not fail for want of a token");
});

test("a message goes to the group once, and the token is read again only after a while", async () => {
	const world = createWorld();
	await world.relay(records(alarm(), alarm({ NewStateValue: "OK" })));
	assert.deepEqual(world.asked.map(({ url }) => url), Array(2).fill(`https://api.telegram.org/bot${TOKEN}/sendMessage`));
	assert.equal(JSON.parse(world.asked[0].init.body).chat_id, "-100");
	assert.equal(world.asked[0].init.redirect, "error");
	assert.equal(world.reads, 1);
	world.now += 300_001;
	await world.relay(records(alarm()));
	assert.equal(world.reads, 2);
	assert.deepEqual(world.lines, []);
});

test("a busy or absent Telegram is asked again, as long as it says and never longer than the function lives", async () => {
	const limited = () => new Response('{"parameters":{"retry_after":7}}', { status: 429 });
	const forever = () => new Response('{"parameters":{"retry_after":900}}', { status: 429 });
	const world = createWorld({ answers: [limited, 502, new TypeError("offline"), 200] });
	await world.relay(records(alarm()));
	assert.deepEqual(world.waits, [7_000, 4_000, 8_000]);
	assert.equal(world.asked.length, 4);
	const stuck = createWorld({ answers: [forever] });
	await assert.rejects(stuck.relay(records(alarm())), /^Error: Telegram answered 429$/);
	assert.deepEqual(stuck.waits, [15_000, 15_000, 15_000]);
	const { Timeout } = createMainTemplate().Resources.Relay.Properties;
	assert.ok(4 * 8 + 3 * 15 < Timeout, "four attempts and three waits fit into the function's time");
});

test("what Telegram refuses for good is not asked again, and a new token is used at once", async () => {
	for (const status of [400, 401, 403]) {
		const world = createWorld({ answers: [status] });
		await assert.rejects(world.relay(records(alarm())), { message: `Telegram answered ${status}` });
		assert.equal(world.asked.length, 1);
	}
	const world = createWorld({ answers: [401, 200] });
	await assert.rejects(world.relay(records(alarm())));
	await world.relay(records(alarm()));
	assert.equal(world.reads, 2);
});

test("no failure carries the token, the address or the answer", async () => {
	const leaking = Object.assign(new TypeError(`fetch failed for https://api.telegram.org/bot${TOKEN}/sendMessage`), { cause: new Error(TOKEN) });
	const cases = [
		createWorld({ answers: [leaking] }),
		createWorld({ answers: [() => new Response(`{"description":"${TOKEN}"}`, { status: 400 })] }),
		createWorld({ answers: [() => new Response(TOKEN, { status: 429 })] }),
		createWorld({ aws: { readParameter: async () => `{"token":"${TOKEN}"` } }),
		createWorld({ aws: { readParameter: () => Promise.reject(new Error(TOKEN)) } }),
	];
	for (const world of cases) {
		const error = await world.relay(records(alarm())).then(() => assert.fail(), (reason) => reason);
		assert.equal(error.cause, undefined);
		assert.doesNotMatch(`${error.stack}${world.lines.join()}`, /TTTT|api\.telegram\.org/);
	}
});

test("the region check counts only an answer that lets people trade", async () => {
	const good = () => Response.json({ country: "JP", proxy: false, tradeRestricted: false });
	for (const [answers, ok] of [
		[[good], true],
		[[503, good], true],
		[[503], false],
		[[new TypeError("offline")], false],
		[[() => Response.json({ country: null, proxy: false, tradeRestricted: false })], false],
		[[() => Response.json({ country: "JP", proxy: false })], false],
		[[() => new Response("<html>")], false],
	]) {
		const world = createWorld({ answers });
		await world.relay({ task: "probe" });
		assert.deepEqual(world.lines, [JSON.stringify({ event: "geo_probe", ok })]);
		assert.match(world.asked[0].url, /^https:\/\/app\.[a-z.]+\/api\/geo$/);
	}
});

test("the daily message goes through the topics of both regions and not to Telegram by itself", async () => {
	const world = createWorld();
	await world.relay({ task: "day" });
	assert.equal(world.asked.length, 0);
	assert.deepEqual(world.published.map(({ region, topic }) => [region, topic]), [["us-east-1", "arn:edge"], ["ap-northeast-1", "arn:main"]]);
	assert.equal(
		world.published[1].text,
		[
			"⚪ 每日汇总｜12-24 09:00（北京时间）",
			"还没恢复的告警：无",
			"AI 地址：25 次请求；被限频 25，上游出错 25，内部错误 25",
			`最忙时同时处理 14 个，上限 ${ENV.MCP_CONCURRENCY}；向上游问了 25 次`,
			"浏览器崩溃 25 次",
			"证书最短还剩 45 天",
			"自检：正常",
		].join("\n"),
	);
});

test("the daily message names what needs a look, and what could not be read", async () => {
	const [first] = createMainAlarms();
	const [edge] = Object.values(createEdgeTemplate().Resources).filter(({ Type }) => Type === "AWS::CloudWatch::Alarm");
	const world = createWorld({
		aws: {
			readMetrics: async (region) => (region === "us-east-1" ? [{ Id: "days", Values: [12, 13] }] : []),
			readAlarms: async (region) =>
				region === "us-east-1"
					? [{ AlarmName: "x", AlarmDescription: edge.Properties.AlarmDescription, StateValue: "INSUFFICIENT_DATA", ActionsEnabled: false }]
					: [{ AlarmName: "y", AlarmDescription: first.message, StateValue: "ALARM", ActionsEnabled: true }],
			readSubscriptions: async (_, topic) => (topic === "arn:main" ? [{ Protocol: "email", SubscriptionArn: "arn:ok" }] : topic === "arn:edge" ? [{ Protocol: "email", SubscriptionArn: "PendingConfirmation" }] : [{ Protocol: "lambda", SubscriptionArn: "arn:x" }]),
		},
	});
	await world.relay({ task: "day" });
	const { text } = world.published[1];
	assert.match(text, /还没恢复的告警：地区检查不可用\n/);
	assert.match(text, /证书最短还剩 12 天\n/);
	assert.deepEqual(text.split("要看一下：\n")[1].split("\n"), [
		"· AI 地址一天没有一条日志（停用时是正常的）",
		"· 网站接口一天没有一条日志，它的告警可能都失灵了",
		"· 有证书快到期，没有自动续上",
		"· 状态不明的告警：网站打不开",
		"· 被关掉通知的告警：网站打不开",
		"· 没有已确认的后备邮箱：网站探测、转发失败",
	]);

	const refuse = () => Promise.reject(new Error("AccessDenied"));
	const blind = createWorld({ aws: { readMetrics: refuse, readAlarms: refuse, readSubscriptions: refuse } });
	await blind.relay({ task: "day" });
	assert.match(blind.published[1].text, /要看一下：\n· 读不到：用量、证书、告警状态、邮件订阅$/);
});

test("a query that failed is no zero, and no certificate found is said", async () => {
	const failed = createWorld({ aws: { readMetrics: async (region) => (region === "us-east-1" ? [] : [{ Id: "internal", Values: [], StatusCode: "InternalError" }]) } });
	await failed.relay({ task: "day" });
	const { text } = failed.published[1];
	assert.doesNotMatch(text, /内部错误/);
	assert.match(text, /要看一下：\n· 读不到：用量\n· 没有查到证书的剩余天数$/);
});

test("without the other region the summary goes out once and says so; without its own it fails", async () => {
	const publish = (closed) => async (region, topic, message) => {
		if (region === closed) throw new Error("NotFound");
		published.push(JSON.parse(message).text);
	};
	let published = [];
	await createWorld({ aws: { publish: publish("us-east-1") } }).relay({ task: "day" });
	assert.equal(published.length, 1);
	assert.match(published[0], /要看一下：\n· 网站探测这一路发不出消息（us-east-1 的模板还没部署，或坏了）$/);
	published = [];
	await assert.rejects(createWorld({ aws: { publish: publish("ap-northeast-1") } }).relay({ task: "day" }));
});
