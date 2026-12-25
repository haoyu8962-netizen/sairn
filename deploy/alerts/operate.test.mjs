import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { hasAwsCli, withAwsCli, xmlAnswer, xmlError } from "../aws-cli-harness.mjs";
import { createAwsCli, createRedactor } from "../remote-mcp/operate.mjs";
import { createEdgeTemplate, createMainTemplate, FILTERS, MCP_LOG_GROUP, readRelaySource, RELAY_LOG_GROUP, STACKS, WEB_LOG_GROUP } from "./config.mjs";
import { COMMANDS, createOperator, readArgs, readGroups } from "./operate.mjs";
import { matches } from "./pattern.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOKEN = `12345678:${"T".repeat(35)}`;
const MAIL = "someone@example.test";
const RELAY = "arn:aws:lambda:ap-northeast-1:<ACCOUNT_ID>:function:sairn-alert-relay";
const ACL = "arn:aws:wafv2:us-east-1:<ACCOUNT_ID>:global/webacl/remote/1234";

/** CloudFormation as far as a deployment sees it, and the few reads around it. */
function createWorld({ stacks = {}, changes, reason, ends, groups = [{ id: "-100", title: "Ops" }] } = {}) {
	const world = { stacks, sets: {}, calls: [], said: [], answers: [], sent: [], stored: null, silent: [], published: [], counting: [], concurrency: { ReservedConcurrentExecutions: 20 }, logGroups: [MCP_LOG_GROUP, WEB_LOG_GROUP] };
	const { learn, redact } = createRedactor();
	const value = (args, flag) => args[args.indexOf(flag) + 1];
	const answers = {
		"sts get-caller-identity": () => ({ Account: "<ACCOUNT_ID>" }),
		"logs describe-log-groups": (_, args) => ({ logGroups: world.logGroups.filter((name) => name.startsWith(value(args, "--log-group-name-prefix"))).map((logGroupName) => ({ logGroupName })) }),
		"logs test-metric-filter": (_, __, { filterPattern, logEventMessages }) => ({ matches: logEventMessages.flatMap((line, index) => (matches(filterPattern, line) ? [{ eventNumber: index + 1 }] : [])).reverse() }),
		"lambda get-function-concurrency": () => world.concurrency,
		"cloudformation describe-stacks": (region, args) => {
			const stack = world.stacks[value(args, "--stack-name")];
			if (!stack) throw Object.assign(new Error("none"), { code: "ValidationError" });
			assert.equal(region, stack.region ?? region);
			if (stack.StackStatus.endsWith("_IN_PROGRESS") && stack.next) Object.assign(stack, { StackStatus: stack.next, next: null });
			return { Stacks: [structuredClone(stack)] };
		},
		"cloudformation create-change-set": (region, _, input) => {
			world.sets[input.ChangeSetName] = { ...input, region };
			return {};
		},
		"cloudformation describe-change-set": () => ({
			Status: reason ? "FAILED" : "CREATE_COMPLETE",
			StatusReason: reason,
			Changes: (changes ?? [{ Action: "Add", LogicalResourceId: "Relay", ResourceType: "AWS::Lambda::Function" }]).map((ResourceChange) => ({ ResourceChange })),
		}),
		"cloudformation delete-change-set": () => null,
		"cloudformation execute-change-set": (_, args) => {
			const { StackName, ChangeSetType, Parameters } = world.sets[value(args, "--change-set-name")];
			world.stacks[StackName] = {
				StackStatus: `${ChangeSetType}_IN_PROGRESS`,
				next: ends ?? `${ChangeSetType}_COMPLETE`,
				Parameters: Parameters.map(({ ParameterKey }) => ({ ParameterKey, ParameterValue: "****" })),
				Outputs: [{ OutputKey: "RelayArn", OutputValue: RELAY }],
			};
			return null;
		},
		"cloudfront get-distribution": (_, args) => {
			assert.equal(value(args, "--query"), "Distribution.DistributionConfig.WebACLId", "the edge secret must not be part of the answer");
			return world.acl ?? ACL;
		},
		"wafv2 get-web-acl": () => ({ WebACL: { VisibilityConfig: { MetricName: "remote-acl" } } }),
		"ssm put-parameter": (_, args, input) => {
			assert.equal(value(args, "--value"), "file:///dev/stdin");
			if (world.refusal) throw world.refusal;
			world.stored = { name: value(args, "--name"), type: value(args, "--type"), input };
			return {};
		},
		"ssm describe-parameters": () => ({ Parameters: world.stored ? [{}] : [] }),
		"cloudwatch describe-alarms": (region) => ({ MetricAlarms: region === "us-east-1" ? [{ AlarmName: "sairn-alert-probe-web", StateValue: "ALARM" }] : [{ AlarmName: "sairn-alert-web-api", StateValue: "OK" }, ...world.counting] }),
		"cloudwatch get-metric-data": (_, __, { MetricDataQueries, StartTime, EndTime }) => {
			assert.equal(Date.parse(EndTime) - Date.parse(StartTime), 3 * 3_600_000);
			return { MetricDataResults: MetricDataQueries.map(({ Id, MetricStat, ReturnData }) => ({ Id, Values: ReturnData && !world.silent.includes(MetricStat.Metric.MetricName) ? [0] : [] })) };
		},
		"sns list-subscriptions-by-topic": (region, args) => {
			if (region === "us-east-1") throw Object.assign(new Error("none"), { code: "NotFound" });
			if (value(args, "--topic-arn").endsWith("failures")) return { Subscriptions: [] };
			return { Subscriptions: [{ Protocol: "email", SubscriptionArn: "PendingConfirmation" }] };
		},
		"sns publish": (region, _, input) => void world.published.push({ region, ...input }),
	};
	const operator = createOperator({
		aws: (region, args, { input, body } = {}) => {
			const name = args.slice(0, 2).join(" ");
			world.calls.push({ name, args, region });
			assert.ok(!JSON.stringify(body ?? "").includes("TTTT"), "a body goes through a file, and a token must not");
			return answers[name](region, args, input ?? body);
		},
		learn,
		say: (text) => world.said.push(redact(text)),
		ask: async () => world.answers.shift() ?? "",
		pause: async () => {},
		stamp: () => "2026-12-24T01:02:03.456Z",
		telegram: {
			groups: async (token) => {
				assert.equal(token, TOKEN);
				return groups;
			},
			send: async (...message) => {
				assert.equal(world.stored, null, "what works now is overwritten only after the group was reached");
				if (world.muted) throw new Error("Telegram answered 400");
				world.sent.push(message);
			},
		},
	});
	world.run = async (command, options = {}, typed = []) => {
		world.calls = [];
		world.said = [];
		world.answers = typed;
		await operator[command]({ allowReplacement: false, ...options });
	};
	world.names = () => world.calls.map(({ name }) => name);
	return world;
}

const wrote = (world) => world.names().filter((name) => /execute|put-|publish/.test(name));

test("the first deployment creates both stacks, the second one only after the first", async () => {
	const world = createWorld();
	await assert.rejects(world.run("deploy-edge", { distributionId: "E1" }), /run deploy-main first/);
	await world.run("deploy-main", {}, [MAIL]);
	const [main] = Object.values(world.sets);
	assert.equal(main.region, "ap-northeast-1");
	assert.equal(main.ChangeSetType, "CREATE");
	assert.deepEqual(main.Parameters, [{ ParameterKey: "AlertEmail", ParameterValue: MAIL }]);
	assert.deepEqual(JSON.parse(main.TemplateBody), JSON.parse(JSON.stringify(createMainTemplate({ mcpConcurrency: 20 }))), "half the capacity goes by what is online");
	assert.equal(world.stacks[STACKS.main.name].StackStatus, "CREATE_COMPLETE");
	world.sets = {};
	await world.run("deploy-edge", { distributionId: "E1" }, [""]);
	const [edge] = Object.values(world.sets);
	assert.equal(edge.region, "us-east-1");
	assert.deepEqual(Object.fromEntries(edge.Parameters.map(({ ParameterKey, ParameterValue }) => [ParameterKey, ParameterValue])), { AlertEmail: "", RelayArn: RELAY, WebAclMetric: "remote-acl" });
	assert.deepEqual(JSON.parse(edge.TemplateBody), JSON.parse(JSON.stringify(createEdgeTemplate())));
});

test("while the AI address is stopped or has no number, the planned one counts", async () => {
	for (const concurrency of [{ ReservedConcurrentExecutions: 0 }, null]) {
		const world = createWorld();
		world.concurrency = concurrency;
		await world.run("deploy-main");
		assert.deepEqual(JSON.parse(Object.values(world.sets)[0].TemplateBody), JSON.parse(JSON.stringify(createMainTemplate())));
	}
});

test("a log group left from an earlier stack is named before a new one fails on it", async () => {
	const world = createWorld();
	world.logGroups.push(RELAY_LOG_GROUP);
	await assert.rejects(world.run("deploy-main"), /sairn-alert-relay is left from an earlier stack: delete it in the console/);
	assert.ok(!world.names().includes("cloudformation create-change-set"));
	const later = createWorld({ stacks: { [STACKS.main.name]: { StackStatus: "CREATE_COMPLETE" } } });
	later.logGroups.push(RELAY_LOG_GROUP);
	await later.run("deploy-main");
});

test("a later deployment keeps the e-mail address unless another one is typed", async () => {
	const world = createWorld();
	await world.run("deploy-main", {}, [MAIL]);
	world.sets = {};
	await world.run("deploy-main", {}, [""]);
	assert.deepEqual(Object.values(world.sets)[0].Parameters, [{ ParameterKey: "AlertEmail", UsePreviousValue: true }]);
	assert.equal(Object.values(world.sets)[0].ChangeSetType, "UPDATE");
});

test("changes that remove or replace something are listed and stop there, unless that was allowed", async () => {
	const changes = [
		{ Action: "Modify", LogicalResourceId: "Relay", ResourceType: "AWS::Lambda::Function", Replacement: "False" },
		{ Action: "Modify", LogicalResourceId: "Topic", ResourceType: "AWS::SNS::Topic", Replacement: "Conditional" },
		{ Action: "Remove", LogicalResourceId: "AlarmMcpSlow", ResourceType: "AWS::CloudWatch::Alarm" },
	];
	const world = createWorld({ changes });
	await assert.rejects(world.run("deploy-main"), /2 of them remove or replace something, so nothing was changed/);
	assert.match(world.said[0], /Modify Topic \(AWS::SNS::Topic\), replaced\n {2}Remove AlarmMcpSlow/);
	assert.deepEqual(wrote(world), []);
	assert.equal(world.names().at(-1), "cloudformation delete-change-set");
	await world.run("deploy-main", { allowReplacement: true });
	assert.deepEqual(wrote(world), ["cloudformation execute-change-set"]);
});

test("a deployment says when there is nothing to do, when the stack is stuck and when it was taken back", async () => {
	const same = createWorld({ reason: "The submitted information didn't contain changes. Submit different information to create a change set." });
	await same.run("deploy-main");
	assert.equal(same.said[0], "sairn-alerts-main: nothing to change.");
	await assert.rejects(createWorld({ reason: "Template error" }).run("deploy-main"), /could not be prepared: Template error/);
	for (const [StackStatus, advice] of [["ROLLBACK_COMPLETE", /read why under Events in the console, delete the stack/], ["UPDATE_ROLLBACK_FAILED", /Continue update rollback/], ["UPDATE_IN_PROGRESS", /wait and run this again/]]) {
		const world = createWorld({ stacks: { [STACKS.main.name]: { StackStatus } } });
		await assert.rejects(world.run("deploy-main"), advice);
		assert.ok(!world.names().includes("cloudformation create-change-set"));
	}
	await assert.rejects(createWorld({ ends: "ROLLBACK_COMPLETE" }).run("deploy-main"), /ended as ROLLBACK_COMPLETE; its first creation failed/);
	const taken = createWorld({ stacks: { [STACKS.main.name]: { StackStatus: "CREATE_COMPLETE" } }, ends: "UPDATE_ROLLBACK_COMPLETE" });
	await assert.rejects(taken.run("deploy-main"), /what was online before is online again/);
});

test("what a deployment needs is checked before anything is prepared", async () => {
	const world = createWorld();
	world.logGroups = [MCP_LOG_GROUP, `${WEB_LOG_GROUP}-csp-report`];
	await assert.rejects(world.run("deploy-main"), new RegExp(`${WEB_LOG_GROUP} does not exist`));
	const bad = createWorld();
	await assert.rejects(bad.run("deploy-main", {}, ["not an address"]), /no e-mail address; nothing was changed/);
	const bare = createWorld({ stacks: { [STACKS.main.name]: { StackStatus: "CREATE_COMPLETE", Outputs: [{ OutputKey: "RelayArn", OutputValue: RELAY }] } } });
	bare.acl = "none";
	await assert.rejects(bare.run("deploy-edge", { distributionId: "E1" }), /no web ACL/);
	for (const each of [world, bad, bare]) assert.ok(!each.names().includes("cloudformation create-change-set"));
});

test("the token is tried with a message to the chosen group, then stored encrypted; it is shown nowhere", async () => {
	const world = createWorld({ groups: [{ id: "-1", title: "A" }, { id: "-2", title: "B" }] });
	await world.run("set-telegram", {}, [TOKEN, "2"]);
	assert.deepEqual(world.sent.map(([token, chat]) => [token, chat]), [[TOKEN, "-2"]]);
	assert.match(world.sent[0][2], /^⚪ 测试｜/);
	assert.deepEqual(world.stored, { name: "/sairn/alerts/telegram", type: "SecureString", input: { token: TOKEN, chatId: "-2" } });
	for (const text of [...world.said, ...world.calls.flatMap(({ args }) => args)]) assert.doesNotMatch(text, /TTTT/);
});

test("a token or group that cannot be used stores nothing", async () => {
	for (const [options, typed, reason] of [
		[{}, ["12345"], /no bot token/],
		[{ groups: [] }, [TOKEN], /sees no group/],
		[{ groups: [{ id: "-1", title: "A" }, { id: "-2", title: "B" }] }, [TOKEN, "3"], /no group with that number/],
	]) {
		const world = createWorld(options);
		await assert.rejects(world.run("set-telegram", {}, typed), reason);
		assert.equal(world.stored, null);
		assert.deepEqual(world.sent, []);
	}
});

test("a group the bot may not write to leaves what was stored, and a store that fails says what may still hold", async () => {
	const muted = createWorld();
	muted.muted = true;
	await assert.rejects(muted.run("set-telegram", {}, [TOKEN]), /could not write to that group \(Telegram answered 400\); nothing was changed/);
	assert.deepEqual(muted.names(), []);
	const refused = createWorld();
	refused.refusal = new Error("aws ssm put-parameter failed: AccessDeniedException");
	await assert.rejects(refused.run("set-telegram", {}, [TOKEN]), /AccessDeniedException; the group may not be stored, and then alarms go where they went before: run this again/);
	assert.doesNotMatch(refused.said.join("\n"), /Stored/);
});

test("the groups are read from the updates: once each, without private chats and groups the bot has left", () => {
	const chat = (id, type = "group") => ({ id, type, title: `g${id}` });
	const updates = [
		{ message: { chat: { id: 5, type: "private" } } },
		{ my_chat_member: { chat: chat(-1), new_chat_member: { status: "member" } } },
		{ message: { chat: chat(-1) } },
		{ my_chat_member: { chat: chat(-2), new_chat_member: { status: "member" } } },
		{ my_chat_member: { chat: chat(-2), new_chat_member: { status: "kicked" } } },
		{ message: { chat: chat(-3), migrate_to_chat_id: -1003 } },
		{ message: { chat: chat(-1003, "supergroup") } },
		{},
	];
	assert.deepEqual(readGroups(updates), [{ id: "-1", title: "g-1" }, { id: "-1003", title: "g-1003" }]);
});

test("a test alarm goes through both regions in the form the fallback e-mail and the relay take", async () => {
	const world = createWorld();
	await world.run("test");
	assert.deepEqual(world.published.map(({ region, TopicArn }) => [region, TopicArn]), [
		["ap-northeast-1", "arn:aws:sns:ap-northeast-1:<ACCOUNT_ID>:sairn-alerts"],
		["us-east-1", "arn:aws:sns:us-east-1:<ACCOUNT_ID>:sairn-alerts"],
	]);
	for (const { Message } of world.published) assert.equal(JSON.parse(Message).AlarmName, "sairn-alert-test");
});

test("status names what is missing and changes nothing", async () => {
	const world = createWorld();
	await world.run("status");
	assert.deepEqual(world.said, [
		"sairn-alerts-main: not deployed",
		"sairn-alerts-edge: not deployed",
		"Telegram: no token yet, run set-telegram",
		"ap-northeast-1: 1 alarms, 1 fine; firing: none; not judged yet: none",
		"us-east-1: 1 alarms, 0 fine; firing: sairn-alert-probe-web; not judged yet: none",
		"ap-northeast-1 sairn-alerts: 1 e-mail, 1 NOT confirmed: open the message AWS sent and confirm it, within two days",
		"ap-northeast-1 sairn-alert-relay-failures: NO e-mail: run the deployment again with another address, then once more with this one",
		"us-east-1 sairn-alerts: does not exist yet",
	]);
	assert.deepEqual(wrote(world), []);
});

test("check-filters compares AWS's own matches with the samples", async () => {
	const world = createWorld();
	await world.run("check-filters");
	assert.deepEqual(world.said, [`All ${FILTERS.length} patterns match what they should.`]);
});

test("without --execute nothing is contacted, and options are checked first", () => {
	for (const [command, { changes, required }] of Object.entries(COMMANDS)) {
		if (!changes) continue;
		const args = required.flatMap((flag) => [flag, "E1"]);
		const { status, stdout } = spawnSync(process.execPath, [resolve(HERE, "operate.mjs"), command, ...args], { encoding: "utf8", env: { PATH: "" } });
		assert.equal(status, 0, command);
		assert.match(stdout, /nothing was contacted or changed/);
	}
	for (const args of [[], ["other"], ["deploy-edge"], ["test", "--allow-replacement"], ["test", "--token", "x"], ["deploy-main", "--profile"]]) assert.throws(() => readArgs(args));
});

test("the relay's source fits into a template", () => {
	assert.ok(Buffer.byteLength(JSON.stringify(createMainTemplate())) < 51_200, "CloudFormation takes 51,200 bytes in a request");
	assert.equal(readRelaySource(), readFileSync(resolve(HERE, "relay.cjs"), "utf8"));
});

test("status names every metric of ours that holds nothing with its alarm, also where another metric of the alarm has data", async () => {
	const world = createWorld();
	const alarmsOf = ({ Resources }) => Object.values(Resources).filter(({ Type }) => Type === "AWS::CloudWatch::Alarm").map(({ Properties }) => ({ ...Properties, StateValue: "OK" }));
	world.counting = alarmsOf(createMainTemplate());
	await world.run("status");
	assert.doesNotMatch(world.said.join("\n"), /no data in the last three hours/);
	world.silent = ["WebFailures", "GeoProbeFailures", "Errors", "Throttles"];
	await world.run("status");
	const blind = world.said.filter((text) => /no data in the last three hours/.test(text));
	assert.equal(blind.length, 1);
	assert.match(blind[0], /^ap-northeast-1: no data in the last three hours for sairn-alert-geo-probe \(GeoProbeFailures\), sairn-alert-geo-silent \(GeoProbeFailures\), sairn-alert-web-api \(WebFailures\)\. /);
});

const skip = hasAwsCli ? false : "AWS CLI 2 is not installed";

/** The commands as they are, with the installed CLI in between. */
function throughCli({ env, typed = [] }) {
	const { learn, redact } = createRedactor();
	const said = [];
	const operator = createOperator({
		aws: (region, ...call) => createAwsCli({ profile: "test", region, env })(...call),
		learn,
		say: (text) => said.push(redact(text)),
		ask: async () => typed.shift() ?? "",
		pause: async () => {},
		stamp: () => "2026-12-24T01:02:03.456Z",
		telegram: { groups: async () => [{ id: "-100", title: "Ops" }], send: async () => {} },
	});
	return { operator, said };
}

test("the real AWS CLI takes the token through the pipe and stores exactly it", { skip }, () =>
	withAwsCli({ PutParameter: { Version: 1 } }, async ({ env, read }) => {
		await throughCli({ env, typed: [TOKEN] }).operator["set-telegram"]();
		const [{ operation, input }] = read();
		assert.equal(operation, "PutParameter");
		assert.deepEqual({ ...input, Value: JSON.parse(input.Value) }, { Name: "/sairn/alerts/telegram", Type: "SecureString", Overwrite: true, Value: { token: TOKEN, chatId: "-100" } });
	}));

test("the real AWS CLI sends the test alarm to both topics", { skip }, () =>
	withAwsCli({ GetCallerIdentity: xmlAnswer("GetCallerIdentity", "<Account>1</Account>"), Publish: xmlAnswer("Publish", "<MessageId>1</MessageId>") }, async ({ env, read }) => {
		throughCli({ env }).operator.test();
		const sent = read().filter(({ operation }) => operation === "Publish");
		assert.deepEqual(sent.map(({ input }) => input.TopicArn), ["arn:aws:sns:ap-northeast-1:1:sairn-alerts", "arn:aws:sns:us-east-1:1:sairn-alerts"]);
		for (const { input } of sent) assert.match(JSON.parse(input.Message).AlarmDescription, /^⚪ 演练｜/);
	}));

test("the real AWS CLI sends every pattern with its samples", { skip }, () =>
	withAwsCli({ TestMetricFilter: { matches: [] } }, async ({ env, read }) => {
		assert.throws(() => throughCli({ env }).operator["check-filters"](), /do not match what they should/);
		const sent = read().map(({ input }) => input);
		assert.deepEqual(sent.map(({ filterPattern }) => filterPattern), FILTERS.map(({ pattern }) => pattern));
		assert.ok(sent.every(({ logEventMessages }) => logEventMessages.length > 1));
	}));

test("the real AWS CLI deploys the first stack: what it reads, what it prepares and what it runs", { skip }, () => {
	const stack = (status) => xmlAnswer("DescribeStacks", `<Stacks><member><StackName>sairn-alerts-main</StackName><StackStatus>${status}</StackStatus></member></Stacks>`);
	const none = xmlError("ValidationError", "Stack with id sairn-alerts-main does not exist");
	const change = "<member><Type>Resource</Type><ResourceChange><Action>Add</Action><LogicalResourceId>Relay</LogicalResourceId><ResourceType>AWS::Lambda::Function</ResourceType></ResourceChange></member>";
	const answers = {
		DescribeLogGroups: [{ logGroups: [{ logGroupName: MCP_LOG_GROUP }] }, { logGroups: [{ logGroupName: WEB_LOG_GROUP }] }, { logGroups: [] }],
		"GET /2019-09-30/functions/sairn-remote-mcp/concurrency": "{\"ReservedConcurrentExecutions\":20}",
		DescribeStacks: [none, none, none, stack("CREATE_IN_PROGRESS"), stack("CREATE_COMPLETE")],
		CreateChangeSet: xmlAnswer("CreateChangeSet", "<Id>arn:set</Id><StackId>arn:stack</StackId>"),
		DescribeChangeSet: xmlAnswer("DescribeChangeSet", `<Status>CREATE_COMPLETE</Status><Changes>${change}</Changes>`),
		ExecuteChangeSet: xmlAnswer("ExecuteChangeSet"),
	};
	return withAwsCli(answers, async ({ env, read }) => {
		const { operator, said } = throughCli({ env, typed: [MAIL] });
		await operator["deploy-main"]({ allowReplacement: false });
		const { input } = read().find(({ operation }) => operation === "CreateChangeSet");
		assert.equal(input.ChangeSetType, "CREATE");
		assert.deepEqual([input["Parameters.member.1.ParameterKey"], input["Parameters.member.1.ParameterValue"]], ["AlertEmail", MAIL]);
		assert.equal(input["Capabilities.member.1"], "CAPABILITY_IAM");
		assert.deepEqual(JSON.parse(input.TemplateBody), JSON.parse(JSON.stringify(createMainTemplate({ mcpConcurrency: 20 }))));
		assert.ok(said.includes("sairn-alerts-main: 1 changes\n  Add Relay (AWS::Lambda::Function)"));
		assert.ok(said.includes("sairn-alerts-main: done."));
	});
});
