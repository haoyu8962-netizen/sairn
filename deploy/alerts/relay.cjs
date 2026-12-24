// The function `sairn-alert-relay` (ADR 0072), written into its CloudFormation template as it stands: it sends alarms to
// Telegram, sends the daily summary, and asks the website's region check whether it answers. It logs nothing but the
// outcome of that check. The bot's token is part of the address it calls, so an error never carries the address, the
// cause or the answer.
const TELEGRAM_LIMIT = 4_000;
const ATTEMPTS = 4;
const LONGEST_WAIT_SECONDS = 15;
const TOKEN_KEPT_MS = 300_000;
const DAY_SECONDS = 86_400;

function formatTime(date) {
	const options = { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
	const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", options).formatToParts(date).map(({ type, value }) => [type, value]));
	return `${parts.month}-${parts.day} ${parts.hour}:${parts.minute}（北京时间）`;
}

/**
 * What an alarm says is written in its description (`config.mjs`); its first line is `<level>｜<title>`. An alarm that was
 * just made tells of its first state, too. That it is fine is no news, so it is null. One that takes missing data for
 * trouble starts with an alarm before its first data came: said without the red, because CloudWatch tells of changes
 * only, and nothing more would come if the trouble were real.
 */
function formatAlarm({ AlarmName, AlarmDescription, NewStateValue, OldStateValue, NewStateReason, StateChangeTime }) {
	const isNew = OldStateValue === "INSUFFICIENT_DATA";
	if (isNew && NewStateValue === "OK") return null;
	const description = AlarmDescription || `🟠 重要｜${AlarmName}`;
	const time = formatTime(new Date(StateChangeTime));
	const [first] = description.split("\n");
	const title = first.split("｜").at(-1);
	if (isNew && NewStateValue === "ALARM" && /no datapoints were received/.test(NewStateReason ?? "")) {
		return `⚪ 还没有数据｜${title}\n刚开始盯这一项。几分钟内会收到“已恢复”；没有收到，就当它真的出了事。\n时间：${time}`;
	}
	if (NewStateValue === "ALARM") return `${description}\n时间：${time}`;
	return NewStateValue === "OK" ? `🟢 已恢复｜${title}\n时间：${time}` : `⚪ 没有数据｜${title}\n时间：${time}`;
}

/** Alarms come as CloudWatch writes them, everything of our own as `{ text }`. Null for what nobody has to read. */
function formatMessage(message) {
	let content;
	try {
		content = JSON.parse(message);
	} catch {
		return "⚪ 收到一条读不懂的报警，请到 AWS 控制台的 CloudWatch 查看。";
	}
	if (typeof content?.text === "string") return content.text;
	if (typeof content?.AlarmName === "string" && typeof content.StateChangeTime === "string") return formatAlarm(content);
	return "⚪ 收到一条读不懂的报警，请到 AWS 控制台的 CloudWatch 查看。";
}

function createRelay({ env, aws, fetch, now = Date.now, wait = (ms) => new Promise((done) => setTimeout(done, ms)), log = (line) => process.stdout.write(`${line}\n`) }) {
	let telegram = null;

	async function readTelegram() {
		if (telegram && now() - telegram.readAt < TOKEN_KEPT_MS) return telegram;
		const { token, chatId } = JSON.parse(await aws.readParameter(env.TELEGRAM_PARAMETER));
		telegram = { token, chatId, readAt: now() };
		return telegram;
	}

	/** Retried while Telegram is busy or away. What it refuses for good fails at once; the e-mail has the alarm, too. */
	async function send(text) {
		for (let attempt = 1; ; attempt += 1) {
			const { token, chatId } = await readTelegram().catch(() => {
				throw new Error("the Telegram parameter cannot be read");
			});
			const body = JSON.stringify({ chat_id: chatId, text: text.slice(0, TELEGRAM_LIMIT), link_preview_options: { is_disabled: true } });
			const answer = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body,
				redirect: "error",
				signal: AbortSignal.timeout(8_000),
			}).catch(() => null);
			if (answer?.ok) return;
			const status = answer?.status ?? 0;
			if (status === 401) telegram = null;
			const mayPass = status === 0 || status === 429 || status >= 500;
			if (!mayPass || attempt === ATTEMPTS) throw new Error(status === 0 ? "Telegram did not answer" : `Telegram answered ${status}`);
			const asked = status === 429 ? Number((await answer.json().catch(() => null))?.parameters?.retry_after) : 0;
			await wait(Math.min(asked > 0 ? asked : 2 ** attempt, LONGEST_WAIT_SECONDS) * 1_000);
		}
	}

	/** One line for a metric filter. The check counts as answered only when it holds what the website needs to trade. */
	async function probe() {
		let ok = false;
		for (let attempt = 1; attempt <= 2 && !ok; attempt += 1) {
			if (attempt > 1) await wait(3_000);
			try {
				const response = await fetch(env.GEO_URL, { redirect: "error", signal: AbortSignal.timeout(10_000) });
				const { country, proxy, tradeRestricted } = await response.json();
				ok = response.status === 200 && /^[A-Z]{2}$/.test(country) && typeof proxy === "boolean" && typeof tradeRestricted === "boolean";
			} catch {
				ok = false;
			}
		}
		log(JSON.stringify({ event: "geo_probe", ok }));
	}

	/** A query that failed comes back empty and must not pass for a quiet day. */
	function requireComplete(results) {
		if (results.some(({ StatusCode }) => StatusCode !== undefined && StatusCode !== "Complete")) throw new Error("the metrics cannot be read in full");
		return results;
	}

	async function readDay() {
		const end = new Date(Math.floor(now() / 60_000) * 60_000);
		const range = { StartTime: new Date(end.getTime() - DAY_SECONDS * 1_000), EndTime: end };
		const own = (Id, MetricName, Stat = "Sum") => ({ Id, MetricStat: { Metric: { Namespace: env.NAMESPACE, MetricName }, Period: DAY_SECONDS, Stat } });
		const queries = [
			own("requests", "McpRequests"),
			own("limited", "McpRateLimited"),
			own("upstream", "McpUpstreamFailed"),
			own("internal", "McpInternal"),
			own("asked", "McpUpstreamRequests"),
			own("health", "McpHealthChecks"),
			own("crashes", "BrowserCrashes"),
			{ Id: "weblogs", MetricStat: { Metric: { Namespace: "AWS/Logs", MetricName: "IncomingLogEvents", Dimensions: [{ Name: "LogGroupName", Value: env.WEB_LOG_GROUP }] }, Period: DAY_SECONDS, Stat: "Sum" } },
			{
				Id: "busiest",
				MetricStat: {
					Metric: { Namespace: "AWS/Lambda", MetricName: "ConcurrentExecutions", Dimensions: [{ Name: "FunctionName", Value: env.MCP_FUNCTION }] },
					Period: DAY_SECONDS,
					Stat: "Maximum",
				},
			},
		];
		const results = requireComplete(await aws.readMetrics(env.AWS_REGION, { ...range, MetricDataQueries: queries }));
		const valueOf = (id) => {
			const values = results.find((result) => result.Id === id)?.Values ?? [];
			return id === "busiest" ? Math.max(0, ...values) : values.reduce((sum, value) => sum + value, 0);
		};
		return Object.fromEntries(queries.map(({ Id }) => [Id, valueOf(Id)]));
	}

	/** Certificates report the days they have left twice a day, in us-east-1 for CloudFront. */
	async function readCertificateDays() {
		const range = { StartTime: new Date(now() - 2 * DAY_SECONDS * 1_000), EndTime: new Date(now()) };
		const Expression = `SEARCH('{AWS/CertificateManager,CertificateArn} MetricName="DaysToExpiry"', 'Minimum', ${DAY_SECONDS})`;
		const results = requireComplete(await aws.readMetrics(env.EDGE_REGION, { ...range, MetricDataQueries: [{ Id: "days", Expression }] }));
		const latest = results.flatMap(({ Values }) => (Values?.length ? [Values[0]] : []));
		return { least: latest.length > 0 ? Math.min(...latest) : null };
	}

	const titleOf = ({ AlarmName, AlarmDescription }) => AlarmDescription?.split("\n")[0].split("｜").at(-1) ?? AlarmName;

	async function readAlarms() {
		const alarms = (await Promise.all([env.AWS_REGION, env.EDGE_REGION].map((region) => aws.readAlarms(region, env.ALARM_PREFIX)))).flat();
		return {
			firing: alarms.filter(({ StateValue }) => StateValue === "ALARM").map(titleOf),
			unclear: alarms.filter(({ StateValue }) => StateValue === "INSUFFICIENT_DATA").map(titleOf),
			disabled: alarms.filter(({ ActionsEnabled }) => ActionsEnabled === false).map(titleOf),
		};
	}

	/** The topics that no confirmed e-mail hangs on. AWS deletes a subscription nobody confirmed after two days. */
	async function readWithoutMail() {
		const topics = [["告警", env.AWS_REGION, env.TOPIC], ["网站探测", env.EDGE_REGION, env.EDGE_TOPIC], ["转发失败", env.AWS_REGION, env.FAILURE_TOPIC]];
		const missing = await Promise.all(
			topics.map(async ([name, region, topic]) => {
				const subscriptions = await aws.readSubscriptions(region, topic);
				return subscriptions.some(({ Protocol, SubscriptionArn }) => Protocol === "email" && SubscriptionArn.startsWith("arn:")) ? [] : [name];
			}),
		);
		return missing.flat();
	}

	/**
	 * Goes the way of the alarms, through the topics of both regions, so that a morning without it means a broken way. The
	 * other region goes first and may fail: then the summary says so, and is not sent again because of it.
	 */
	async function sendDay() {
		const edge = await aws
			.publish(env.EDGE_REGION, env.EDGE_TOPIC, JSON.stringify({ text: "⚪ 网站探测这一路的报警也通。两条都收到，说明报警在工作。" }))
			.then(() => true, () => false);
		const unread = [];
		const read = (what, ask) => ask().catch(() => unread.push(what) && null);
		const [day, certificates, alarms, withoutMail] = await Promise.all([
			read("用量", readDay),
			read("证书", readCertificateDays),
			read("告警状态", readAlarms),
			read("邮件订阅", readWithoutMail),
		]);
		const list = (items) => (items.length > 0 ? items.join("、") : "无");
		const lines = [`⚪ 每日汇总｜${formatTime(new Date(now()))}`];
		if (alarms) lines.push(`还没恢复的告警：${list(alarms.firing)}`);
		if (day) {
			lines.push(
				`AI 地址：${day.requests} 次请求；被限频 ${day.limited}，上游出错 ${day.upstream}，内部错误 ${day.internal}`,
				`最忙时同时处理 ${day.busiest} 个，上限 ${env.MCP_CONCURRENCY}；向上游问了 ${day.asked} 次`,
				`浏览器崩溃 ${day.crashes} 次`,
			);
		}
		if (certificates?.least != null) lines.push(`证书最短还剩 ${certificates.least} 天`);
		const problems = [];
		if (!edge) problems.push("网站探测这一路发不出消息（us-east-1 的模板还没部署，或坏了）");
		if (unread.length > 0) problems.push(`读不到：${unread.join("、")}`);
		if (day && day.health === 0) problems.push("AI 地址一天没有一条日志（停用时是正常的）");
		if (day && day.weblogs === 0) problems.push("网站接口一天没有一条日志，它的告警可能都失灵了");
		if (certificates && certificates.least === null) problems.push("没有查到证书的剩余天数");
		if (certificates?.least != null && certificates.least < 20) problems.push("有证书快到期，没有自动续上");
		if (alarms?.unclear.length) problems.push(`状态不明的告警：${list(alarms.unclear)}`);
		if (alarms?.disabled.length) problems.push(`被关掉通知的告警：${list(alarms.disabled)}`);
		if (withoutMail?.length) problems.push(`没有已确认的后备邮箱：${list(withoutMail)}`);
		lines.push(problems.length > 0 ? `要看一下：\n· ${problems.join("\n· ")}` : "自检：正常");
		await aws.publish(env.AWS_REGION, env.TOPIC, JSON.stringify({ text: lines.join("\n") }));
	}

	return async function handle(event) {
		if (event?.task === "probe") return probe();
		if (event?.task === "day") return sendDay();
		for (const { Sns } of event?.Records ?? []) {
			const text = formatMessage(Sns.Message);
			if (text !== null) await send(text);
		}
	};
}

/** The SDK is part of the Lambda runtime; the clients are made when they are first needed. */
function createAws() {
	const clients = new Map();
	const ask = async (name, client, region, command, input) => {
		const sdk = require(name);
		const key = `${client} ${region}`;
		if (!clients.has(key)) clients.set(key, new sdk[client]({ region }));
		return clients.get(key).send(new sdk[command](input));
	};
	async function readAll(page, items) {
		const found = [];
		let NextToken;
		do {
			const answer = await page(NextToken);
			found.push(...(answer[items] ?? []));
			NextToken = answer.NextToken;
		} while (NextToken);
		return found;
	}
	const cloudwatch = (region, command, input) => ask("@aws-sdk/client-cloudwatch", "CloudWatchClient", region, command, input);
	const sns = (region, command, input) => ask("@aws-sdk/client-sns", "SNSClient", region, command, input);
	return {
		readParameter: async (Name) => (await ask("@aws-sdk/client-ssm", "SSMClient", process.env.AWS_REGION, "GetParameterCommand", { Name, WithDecryption: true })).Parameter.Value,
		readMetrics: (region, input) => readAll((NextToken) => cloudwatch(region, "GetMetricDataCommand", { ...input, NextToken }), "MetricDataResults"),
		readAlarms: (region, AlarmNamePrefix) => readAll((NextToken) => cloudwatch(region, "DescribeAlarmsCommand", { AlarmNamePrefix, NextToken }), "MetricAlarms"),
		readSubscriptions: (region, TopicArn) => readAll((NextToken) => sns(region, "ListSubscriptionsByTopicCommand", { TopicArn, NextToken }), "Subscriptions"),
		publish: (region, TopicArn, Message) => sns(region, "PublishCommand", { TopicArn, Message }),
	};
}

let relay = null;
exports.handler = (event) => {
	relay ??= createRelay({ env: process.env, aws: createAws(), fetch: globalThis.fetch });
	return relay(event);
};
exports.createRelay = createRelay;
exports.formatMessage = formatMessage;
