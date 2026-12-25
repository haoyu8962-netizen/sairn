#!/usr/bin/env node
// Runs the alerts (ADR 0072): deploys the two templates, takes the Telegram bot's token, tries the way to the phone and
// reads how things stand. Without `--execute` a command that changes something only says what it would do and contacts
// nothing. An authorized operator runs this, one approval per command. The token is typed at a prompt that shows
// nothing and goes to AWS through a pipe; neither it nor the e-mail address is ever an argument.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveAwsProfile } from "../cloudfront/deploy.mjs";
import { askHidden, createAwsCli, createRedactor } from "../remote-mcp/operate.mjs";
import {
	createEdgeTemplate,
	createMainTemplate,
	EDGE_REGION,
	FAILURE_TOPIC,
	FILTERS,
	MAIN_REGION,
	MCP_FUNCTION,
	MCP_LOG_GROUP,
	NAMESPACE,
	PREFIX,
	RELAY_LOG_GROUP,
	STACKS,
	TELEGRAM_PARAMETER,
	TOPIC,
	WEB_LOG_GROUP,
} from "./config.mjs";
import { SAMPLES } from "./samples.mjs";

export const COMMANDS = Object.freeze({
	status: { required: [], does: ["Reads the stacks, the alarms, the e-mail subscriptions and whether a token is stored; never the token."] },
	"check-filters": { required: [], does: ["Has AWS run every filter pattern on sample lines and compares what matches. Reads only."] },
	"deploy-main": {
		required: [],
		changes: true,
		does: [
			`Asks for the e-mail address of the fallback, compares the template with what is online in ${MAIN_REGION} and lists every change.`,
			"Stops before anything is changed when something would be replaced or removed (add --allow-replacement after reading the list).",
			"Then applies the changes and waits.",
		],
	},
	"deploy-edge": { required: ["--distribution-id"], changes: true, does: [`As deploy-main, for ${EDGE_REGION}, after deploy-main. --distribution-id is the one of the AI address; its web ACL is watched.`] },
	"set-telegram": {
		required: [],
		changes: true,
		does: ["Asks for the bot's token without showing it, lists the groups the bot was added to and sends a test message to the one you choose. Only when Telegram took that, the token and the group are stored, encrypted, over what was stored before."],
	},
	test: { required: [], changes: true, does: ["Sends a test alarm through the topic of each region. Two messages must reach Telegram, and two e-mails the fallback."] },
});

export function readArgs(argv) {
	const [command, ...rest] = argv;
	if (!Object.hasOwn(COMMANDS, command ?? "")) throw new Error(`usage: node deploy/alerts/operate.mjs ${Object.keys(COMMANDS).join(" | ")} [--distribution-id <id>] [--profile <name>] [--allow-replacement] [--execute]`);
	const { required } = COMMANDS[command];
	const options = { command, execute: false, allowReplacement: false };
	const names = { "--distribution-id": "distributionId", "--profile": "profile" };
	for (let index = 0; index < rest.length; index += 1) {
		const flag = rest[index];
		if (flag === "--execute") options.execute = true;
		else if (flag === "--allow-replacement" && command.startsWith("deploy-")) options.allowReplacement = true;
		else if (flag === "--profile" || required.includes(flag)) {
			const value = rest[++index];
			if (!value || value.startsWith("--") || Object.hasOwn(options, names[flag])) throw new Error(`${flag} requires one value`);
			options[names[flag]] = value;
		} else throw new Error(`${command} does not take ${flag}`);
	}
	for (const flag of required) if (!Object.hasOwn(options, names[flag])) throw new Error(`${command} requires ${flag}`);
	return options;
}

/** What to do about a stack that takes no update. */
const STUCK = {
	ROLLBACK_COMPLETE: "its first creation failed and was taken back: read why under Events in the console, delete the stack, then run this again",
	ROLLBACK_FAILED: "its first creation failed and was not cleaned up: delete the stack in the console, then run this again",
	UPDATE_ROLLBACK_FAILED: "an update failed and could not be taken back: choose Continue update rollback in the console",
	REVIEW_IN_PROGRESS: "a creation was prepared and never run: delete the stack in the console, then run this again",
};

export function createOperator({
	aws,
	learn,
	say,
	ask = askHidden,
	telegram = askTelegram,
	pause = (ms) => new Promise((done) => setTimeout(done, ms)),
	stamp = () => new Date().toISOString(),
}) {
	const orNull = (run, codes) => {
		try {
			return run();
		} catch (error) {
			if (codes.includes(error.code)) return null;
			throw error;
		}
	};
	const at = (region) => (args, options) => aws(region, args, options);
	const readStack = ({ name, region }) => orNull(() => at(region)(["cloudformation", "describe-stacks", "--stack-name", name]).Stacks[0], ["ValidationError"]);
	const outputOf = (stack, key) => stack?.Outputs?.find(({ OutputKey }) => OutputKey === key)?.OutputValue;
	const accountOf = () => at(MAIN_REGION)(["sts", "get-caller-identity"]).Account;
	const topicOf = (region, name) => `arn:aws:sns:${region}:${accountOf()}:${name}`;

	/** Ours have data as long as their logs have lines; those of Lambda may have none until something fails. */
	const ownMetricsOf = ({ Metrics = [] }) => Metrics.flatMap(({ MetricStat }) => (MetricStat?.Metric.Namespace === NAMESPACE ? [MetricStat] : []));

	/**
	 * The alarms that look at a metric of ours without any data, with its name. AWS shows an alarm on nothing as fine, and
	 * where one adds up several metrics the others hide the one that is missing, so each is asked for by itself.
	 */
	function readBlind(region, alarms) {
		const metrics = new Map(alarms.flatMap(ownMetricsOf).map((metric) => [metric.Metric.MetricName, metric]));
		if (metrics.size === 0) return [];
		const names = [...metrics.keys()];
		const end = Date.parse(stamp());
		const range = { StartTime: new Date(end - 3 * 3_600_000).toISOString(), EndTime: new Date(end).toISOString() };
		const MetricDataQueries = names.map((name, index) => ({ Id: `m${index}`, MetricStat: metrics.get(name), ReturnData: true }));
		const { MetricDataResults } = at(region)(["cloudwatch", "get-metric-data"], { body: { MetricDataQueries, ...range } });
		const silent = names.filter((_, index) => !MetricDataResults.some(({ Id, Values }) => Id === `m${index}` && Values.length > 0));
		return alarms.flatMap((alarm) => {
			const missing = ownMetricsOf(alarm).map(({ Metric }) => Metric.MetricName).filter((name) => silent.includes(name));
			return missing.length > 0 ? [`${alarm.AlarmName} (${missing.join(", ")})`] : [];
		});
	}

	function hasLogGroup(group) {
		const { logGroups } = at(MAIN_REGION)(["logs", "describe-log-groups", "--log-group-name-prefix", group]);
		return logGroups.some(({ logGroupName }) => logGroupName === group);
	}

	function requireLogGroups() {
		for (const group of [MCP_LOG_GROUP, WEB_LOG_GROUP]) if (!hasLogGroup(group)) throw new Error(`the log group ${group} does not exist in ${MAIN_REGION}; nothing was changed`);
		/** It outlives a deleted stack, and a new stack cannot be made over it. */
		if (readStack(STACKS.main) === null && hasLogGroup(RELAY_LOG_GROUP)) throw new Error(`the log group ${RELAY_LOG_GROUP} is left from an earlier stack: delete it in the console, then run this again; nothing was changed`);
	}

	/** The alarm for half the capacity goes by what is online, which can be behind the number in the code. */
	function readMcpConcurrency() {
		const reserved = at(MAIN_REGION)(["lambda", "get-function-concurrency", "--function-name", MCP_FUNCTION])?.ReservedConcurrentExecutions;
		return reserved > 0 ? reserved : undefined;
	}

	async function waitFor(read, isOver, label) {
		for (let attempt = 0; attempt < 120; attempt += 1) {
			const found = read();
			if (isOver(found)) return found;
			await pause(5_000);
		}
		throw new Error(`${label} takes longer than ten minutes: look at the console`);
	}

	/** Prepares the changes, shows them, and applies them only when they replace and remove nothing or that was allowed. */
	async function deploy(stack, template, parameters, allowReplacement) {
		const call = at(stack.region);
		const current = readStack(stack);
		const status = current?.StackStatus;
		if (STUCK[status]) throw new Error(`the stack ${stack.name} is stuck (${status}): ${STUCK[status]}`);
		if (status?.endsWith("_IN_PROGRESS")) throw new Error(`the stack ${stack.name} is being changed right now (${status}): wait and run this again`);
		const name = `alerts-${stamp().replace(/[^0-9]/g, "").slice(0, 14)}`;
		const id = ["--stack-name", stack.name, "--change-set-name", name];
		const known = new Set((current?.Parameters ?? []).map(({ ParameterKey }) => ParameterKey));
		const Parameters = Object.entries(parameters)
			.filter(([key, value]) => value !== null || !known.has(key))
			.map(([ParameterKey, value]) => ({ ParameterKey, ParameterValue: value ?? "" }));
		for (const [ParameterKey, value] of Object.entries(parameters)) if (value === null && known.has(ParameterKey)) Parameters.push({ ParameterKey, UsePreviousValue: true });
		call(["cloudformation", "create-change-set"], {
			body: { StackName: stack.name, ChangeSetName: name, ChangeSetType: current ? "UPDATE" : "CREATE", TemplateBody: JSON.stringify(template), Parameters, Capabilities: ["CAPABILITY_IAM"] },
		});
		const prepared = await waitFor(() => call(["cloudformation", "describe-change-set", ...id]), ({ Status }) => ["CREATE_COMPLETE", "FAILED"].includes(Status), "preparing the changes");
		const drop = () => call(["cloudformation", "delete-change-set", ...id]);
		if (prepared.Status === "FAILED") {
			drop();
			if (/didn't contain changes|No updates are to be performed/.test(prepared.StatusReason ?? "")) return say(`${stack.name}: nothing to change.`);
			throw new Error(`the changes of ${stack.name} could not be prepared: ${prepared.StatusReason}`);
		}
		const changes = prepared.Changes.map(({ ResourceChange }) => ResourceChange);
		say([`${stack.name}: ${changes.length} changes`, ...changes.map(({ Action, LogicalResourceId, ResourceType, Replacement }) => `  ${Action} ${LogicalResourceId} (${ResourceType})${["True", "Conditional"].includes(Replacement) ? ", replaced" : ""}`)].join("\n"));
		const drastic = changes.filter(({ Action, Replacement }) => Action === "Remove" || ["True", "Conditional"].includes(Replacement));
		if (drastic.length > 0 && !allowReplacement) {
			drop();
			throw new Error(`${drastic.length} of them remove or replace something, so nothing was changed: read the list, then add --allow-replacement`);
		}
		call(["cloudformation", "execute-change-set", ...id]);
		const done = await waitFor(() => readStack(stack), ({ StackStatus }) => !StackStatus.endsWith("_IN_PROGRESS"), "applying the changes");
		if (!["CREATE_COMPLETE", "UPDATE_COMPLETE"].includes(done.StackStatus)) throw new Error(`${stack.name} ended as ${done.StackStatus}; ${STUCK[done.StackStatus] ?? "what was online before is online again"}`);
		say(`${stack.name}: done.`);
	}

	async function askMail(stack) {
		const known = readStack(stack) !== null;
		const address = learn(await ask(`E-mail address for the fallback (not shown), or Enter ${known ? "to leave it as it is" : "for none"}: `));
		if (address === "") return known ? null : "";
		if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(address)) throw new Error("that is no e-mail address; nothing was changed");
		return address;
	}

	function describeMails(count, open) {
		if (count === 0) return "NO e-mail: run the deployment again with another address, then once more with this one";
		return `${count} e-mail, ${open === 0 ? "confirmed" : `${open} NOT confirmed: open the message AWS sent and confirm it, within two days`}`;
	}

	function readAlarms(region) {
		return at(region)(["cloudwatch", "describe-alarms", "--alarm-name-prefix", `${PREFIX}-`]).MetricAlarms;
	}

	return {
		status() {
			for (const stack of Object.values(STACKS)) say(`${stack.name}: ${readStack(stack)?.StackStatus ?? "not deployed"}`);
			const stored = at(MAIN_REGION)(["ssm", "describe-parameters", "--parameter-filters", `Key=Name,Values=${TELEGRAM_PARAMETER}`]).Parameters.length > 0;
			say(`Telegram: ${stored ? "a token is stored" : "no token yet, run set-telegram"}`);
			for (const { region } of Object.values(STACKS)) {
				const alarms = readAlarms(region);
				const inState = (state) => alarms.filter(({ StateValue }) => StateValue === state).map(({ AlarmName }) => AlarmName);
				say(`${region}: ${alarms.length} alarms, ${inState("OK").length} fine; firing: ${inState("ALARM").join(", ") || "none"}; not judged yet: ${inState("INSUFFICIENT_DATA").join(", ") || "none"}`);
				const blind = readBlind(region, alarms);
				if (blind.length > 0) say(`${region}: no data in the last three hours for ${blind.join(", ")}. That is normal in the first hour; later the logs or the filters of these metrics are broken, and what they count sets off no alarm.`);
			}
			for (const [region, name] of [[MAIN_REGION, TOPIC], [MAIN_REGION, FAILURE_TOPIC], [EDGE_REGION, TOPIC]]) {
				const answer = orNull(() => at(region)(["sns", "list-subscriptions-by-topic", "--topic-arn", topicOf(region, name)]), ["NotFound", "NotFoundException"]);
				const mails = (answer?.Subscriptions ?? []).filter(({ Protocol }) => Protocol === "email");
				const open = mails.filter(({ SubscriptionArn }) => !SubscriptionArn.startsWith("arn:")).length;
				say(`${region} ${name}: ${answer ? describeMails(mails.length, open) : "does not exist yet"}`);
			}
		},

		"check-filters"() {
			let wrong = 0;
			for (const { id, group, pattern } of FILTERS) {
				const lines = SAMPLES[group].map(({ line }) => line);
				const { matches } = at(MAIN_REGION)(["logs", "test-metric-filter"], { body: { filterPattern: pattern, logEventMessages: lines } });
				const found = matches.map(({ eventNumber }) => eventNumber - 1).sort((left, right) => left - right);
				const expected = SAMPLES[group].flatMap(({ matches: ids }, index) => (ids.includes(id) ? [index] : []));
				if (found.join() === expected.join()) continue;
				wrong += 1;
				say(`${id}: ${pattern}\n  matches the samples ${found.join(", ") || "none"}, expected ${expected.join(", ") || "none"}`);
			}
			if (wrong > 0) throw new Error(`${wrong} of ${FILTERS.length} patterns do not match what they should`);
			say(`All ${FILTERS.length} patterns match what they should.`);
		},

		async "deploy-main"({ allowReplacement }) {
			requireLogGroups();
			const AlertEmail = await askMail(STACKS.main);
			const mcpConcurrency = readMcpConcurrency();
			await deploy(STACKS.main, createMainTemplate({ mcpConcurrency }), { AlertEmail }, allowReplacement);
			say(`The alarm for half the capacity goes by ${mcpConcurrency ?? "the planned number of"} concurrent executions. Run this again after that number changes.`);
			say("Confirm the two e-mails AWS sent to the fallback address. Then run set-telegram, unless a token is stored.");
		},

		async "deploy-edge"({ distributionId, allowReplacement }) {
			const RelayArn = outputOf(readStack(STACKS.main), "RelayArn");
			if (!RelayArn) throw new Error("run deploy-main first; nothing was changed");
			/** The query keeps the rest of the distribution, which holds the edge secret, out of the answer. */
			const acl = at(EDGE_REGION)(["cloudfront", "get-distribution", "--id", distributionId, "--query", "Distribution.DistributionConfig.WebACLId"]);
			const [, name, id] = /:global\/webacl\/([^/]+)\/([^/]+)$/.exec(acl ?? "") ?? [];
			if (!id) throw new Error("the distribution has no web ACL; nothing was changed");
			const { WebACL } = at(EDGE_REGION)(["wafv2", "get-web-acl", "--scope", "CLOUDFRONT", "--name", name, "--id", id]);
			const AlertEmail = await askMail(STACKS.edge);
			await deploy(STACKS.edge, createEdgeTemplate(), { AlertEmail, RelayArn, WebAclMetric: WebACL.VisibilityConfig.MetricName }, allowReplacement);
			say("Confirm the e-mail AWS sent to the fallback address, then run test.");
		},

		async "set-telegram"() {
			const token = learn(await ask("Token of the bot, from @BotFather (not shown): "));
			if (!/^[0-9]{5,}:[A-Za-z0-9_-]{30,}$/.test(token)) throw new Error("that is no bot token; nothing was changed");
			const groups = await telegram.groups(token);
			if (groups.length === 0) throw new Error("the bot sees no group: add it to the group, send /start there, then run this again; nothing was changed");
			say(["Groups the bot is in:", ...groups.map(({ title }, index) => `  ${index + 1}. ${title}`)].join("\n"));
			const chosen = groups.length === 1 ? groups[0] : groups[Number(await ask("Number of the group: ")) - 1];
			if (!chosen) throw new Error("there is no group with that number; nothing was changed");
			/** A bot can see a group it may not write to, and what works now must not be overwritten by that. */
			await telegram.send(token, chosen.id, "⚪ 测试｜Sairn 的报警准备接到这个群。").catch((error) => {
				throw new Error(`the bot could not write to that group (${error.message}); nothing was changed`);
			});
			say(`The group “${chosen.title}” got a test message.`);
			try {
				/** The value goes through the pipe alone; AWS stores the JSON text. */
				at(MAIN_REGION)(["ssm", "put-parameter", "--name", TELEGRAM_PARAMETER, "--type", "SecureString", "--overwrite", "--value", "file:///dev/stdin"], { input: { token, chatId: chosen.id } });
			} catch (error) {
				throw new Error(`${error.message}; the group may not be stored, and then alarms go where they went before: run this again`);
			}
			say("Stored. The relay uses it within five minutes; then run test.");
		},

		test() {
			const AlarmDescription = "⚪ 演练｜这是一次测试\n影响：没有。\n先做：不用做什么。";
			for (const { region } of Object.values(STACKS)) {
				const message = { AlarmName: `${PREFIX}-test`, AlarmDescription: `${AlarmDescription}\n来自：${region}`, NewStateValue: "ALARM", StateChangeTime: stamp() };
				at(region)(["sns", "publish"], { body: { TopicArn: topicOf(region, TOPIC), Message: JSON.stringify(message) } });
			}
			say("Sent through both regions. Two messages must arrive in Telegram and two e-mails within a minute; if one is missing, run status.");
		},
	};
}

/** The bot's own view; an error never carries the address, which holds the token. */
const askTelegram = {
	async call(token, method, body = {}) {
		const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
			redirect: "error",
			signal: AbortSignal.timeout(15_000),
		}).catch(() => {
			throw new Error("Telegram cannot be reached from this computer");
		});
		if (!response.ok) throw new Error(`Telegram answered ${response.status}${response.status === 401 ? ": the token is not valid" : ""}`);
		return (await response.json()).result;
	},
	async groups(token) {
		return readGroups(await askTelegram.call(token, "getUpdates", { allowed_updates: ["message", "my_chat_member"] }));
	},
	send: (token, chatId, text) => askTelegram.call(token, "sendMessage", { chat_id: chatId, text }),
};

/** Every group the updates name, once; one that the bot was removed from since is left out. */
export function readGroups(updates) {
	const groups = new Map();
	for (const { message, my_chat_member: member } of updates) {
		const chat = member?.chat ?? message?.chat;
		if (!chat || !["group", "supergroup"].includes(chat.type)) continue;
		if (["left", "kicked"].includes(member?.new_chat_member?.status)) groups.delete(String(chat.id));
		else groups.set(String(chat.id), { id: String(chat.id), title: chat.title ?? "?" });
		/** A group that became a supergroup goes on under another number. */
		if (message?.migrate_to_chat_id) groups.delete(String(chat.id));
	}
	return [...groups.values()];
}

async function main(argv) {
	const { learn, redact } = createRedactor();
	const say = (text) => process.stdout.write(`${redact(text)}\n`);
	try {
		const { command, execute, profile, ...options } = readArgs(argv);
		const { changes, does } = COMMANDS[command];
		if (changes && !execute) return say([`${command} would do this; nothing was contacted or changed. Add --execute to run it.`, ...does.map((line) => `- ${line}`)].join("\n"));
		const clients = new Map();
		const aws = (region, ...call) => {
			if (!clients.has(region)) clients.set(region, createAwsCli({ profile: resolveAwsProfile({ profile }), region }));
			return clients.get(region)(...call);
		};
		if (/:root$/.test(aws(MAIN_REGION, ["sts", "get-caller-identity"])?.Arn ?? ":root")) throw new Error("refusing to run as the account root");
		await createOperator({ aws, learn, say })[command](options);
	} catch (error) {
		process.stderr.write(`${redact(error instanceof Error ? error.message : "failed")}\n`);
		process.exitCode = 1;
	}
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
