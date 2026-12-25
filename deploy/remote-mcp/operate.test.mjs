import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { withAwsCli } from "../aws-cli-harness.mjs";
import { FUNCTION_SETTINGS, sentSecret } from "./config.mjs";
import { callFakeAws, emptyState } from "./fake-aws.mjs";
import { AwsError, askHidden, COMMANDS, createAwsCli, createOperator, createRedactor, hasRefused, readArgs } from "./operate.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const POLICY = "00000000-0000-4000-8000-000000000000";
const CERTIFICATE = "arn:aws:acm:us-east-1:<ACCOUNT_ID>:certificate/example";
const ROLE = "arn:aws:iam::0:role/example";
const ORIGINS = "https://a.example";
const HOST = "mcp.example.test";
const RESERVED = FUNCTION_SETTINGS.reservedConcurrency;
const READS = /^(?:sts |lambda (?:get-|list-|wait )|cloudfront (?:get-|wait ))/;

/**
 * An address in the fake AWS, and the operator's commands on it. Every secret is told apart by its number. `step` wraps
 * whatever a command asks of the outside, so that `createContender` can hold a command between two steps.
 */
function createWorld(saved, { step = (ask) => ask(), secrets } = {}) {
	const state = saved ?? emptyState();
	const world = { state, calls: [], said: [], asked: [], answers: [], sources: [], behind: 0, source: "code-1", healthOverride: null, interrupt: null, beforeCall: null, secrets: secrets ?? world_secrets(state) };
	const { learn, redact } = createRedactor();
	const aws = (args, { input, once: isAskedOnce = false } = {}) => {
		const name = args.slice(0, args[1] === "wait" ? 3 : 2).join(" ");
		world.calls.push({ name, args, input, isAskedOnce });
		world.beforeCall?.(name);
		const at = world.interrupt?.at === world.calls.length - 1 ? world.interrupt.when : null;
		if (at === "before") throw new Error("interrupted");
		let answer;
		try {
			answer = callFakeAws(state, args, input);
		} catch (error) {
			if (at === "after") throw new Error("interrupted");
			throw error.code ? new AwsError(error.message, error.code) : error;
		}
		world.afterCall?.(name);
		if (at === "after") throw new Error("interrupted");
		world.alterAnswer?.(name, answer);
		return answer === null ? null : structuredClone(answer);
	};
	const operator = createOperator({
		aws: (...call) => step(() => aws(...call)),
		learn,
		say: (text) => world.said.push(redact(text)),
		host: HOST,
		bundle: () => ({ commit: "0123abc", code: Buffer.from(world.source) }),
		health: (host) => {
			assert.equal(host, HOST);
			return step(() => world.healthOverride?.(world) ?? world.answer());
		},
		pause: async () => {},
		ask: async (question) => {
			world.asked.push(question);
			return world.answers.shift() ?? "";
		},
		source: async (source) => {
			world.sources.push(source);
			return world.behind;
		},
		generateSecret: () => {
			const secret = (world.secrets.length + 1).toString(16).padStart(64, "0");
			world.secrets.push(secret);
			return secret;
		},
	});
	world.run = (command, options = {}) => {
		world.calls = [];
		world.said = [];
		return Promise.resolve().then(() => operator[command]({ ...(COMMANDS[command].required.includes("--distribution-id") ? { distributionId: "E1" } : {}), ...options }));
	};
	world.redact = redact;
	world.live = () => state.versions.find(({ version }) => version === state.aliases.live?.version);
	world.accepted = () => world.live()?.environment.SAIRN_MCP_EDGE_SECRET ?? null;
	world.distribution = () => state.distributions.E1;
	/** What a client gets through the address, with the edges sending what is deployed. */
	world.answer = () => {
		const deployed = world.distribution().deployedConfig;
		if (!deployed?.Enabled) return "no answer";
		if (state.concurrency === 0) return 429;
		return sentSecret(deployed) === world.accepted() ? 200 : 403;
	};
	return world;
}

function world_secrets(state) {
	return [...new Set(state.versions.map(({ environment }) => environment.SAIRN_MCP_EDGE_SECRET))];
}

async function firstRelease() {
	const world = createWorld();
	await world.run("create-function", { roleArn: ROLE, allowedOrigins: ORIGINS });
	world.state.functionUrl = "https://abc123.lambda-url.us-east-1.on.aws/";
	await world.run("create-distribution", { originRequestPolicyId: POLICY });
	world.distribution().config.WebACLId = "arn:aws:wafv2:us-east-1:<ACCOUNT_ID>:global/webacl/example";
	callFakeAws(world.state, ["cloudfront", "wait", "distribution-deployed", "--id", "E1"]);
	await world.run("enable", { certificateArn: CERTIFICATE });
	assert.equal(world.answer(), 429, "nothing is served before reopen");
	await world.run("reopen");
	assert.equal(world.answer(), 200);
	return world;
}

test("the first release ends with one secret on both sides, the settings of the plan, and the address opened last", async () => {
	const world = createWorld();
	await world.run("create-function", { roleArn: ROLE });
	assert.deepEqual(Object.keys(world.live().environment), ["SAIRN_MCP_EDGE_SECRET"]);
	assert.equal(world.live().description, "commit=0123abc source=yes");
	assert.equal(world.state.concurrency, 0);
	assert.deepEqual(world.live().settings, {
		Role: ROLE,
		Runtime: "nodejs22.x",
		Handler: "index.handler",
		Architectures: ["arm64"],
		MemorySize: 512,
		Timeout: 25,
		LoggingConfig: { LogGroup: "/aws/lambda/sairn-remote-mcp" },
	});
	await assert.rejects(world.run("create-function", { roleArn: ROLE }), /use update/);
	world.state.functionUrl = "https://abc123.lambda-url.us-east-1.on.aws/";
	await world.run("create-distribution", { originRequestPolicyId: POLICY });
	const { config } = world.distribution();
	assert.equal(config.Enabled, false);
	assert.equal(config.Aliases.Quantity, 0);
	assert.equal(sentSecret(config), world.accepted());
	await assert.rejects(world.run("create-distribution", { originRequestPolicyId: POLICY }), /DistributionAlreadyExists/);
	await assert.rejects(world.run("enable", { certificateArn: CERTIFICATE }), /still being deployed/);
	callFakeAws(world.state, ["cloudfront", "wait", "distribution-deployed", "--id", "E1"]);
	await assert.rejects(world.run("enable", { certificateArn: CERTIFICATE }), /no web ACL/);
	assert.equal(world.distribution().config.Enabled, false);
	config.WebACLId = "acl";
	world.distribution().deployedConfig.WebACLId = "acl";
	await world.run("enable", { certificateArn: CERTIFICATE });
	assert.equal(world.distribution().config.WebACLId, "acl");
	assert.deepEqual(world.distribution().config.Aliases, { Quantity: 1, Items: [HOST] });
	assert.equal(world.answer(), 429);
	await world.run("reopen");
	assert.equal(world.state.concurrency, RESERVED);
	assert.equal(world.answer(), 200);
});

test("an update keeps the secret and the origins, takes nothing from $LATEST, and replaces the origins only when told", async () => {
	const world = await firstRelease();
	Object.assign(world.state.latest, { code: Buffer.from("left by somebody").toString("base64"), environment: { STRAY: "x" } });
	world.source = "code-2";
	await world.run("update");
	assert.equal(Buffer.from(world.live().code, "base64").toString(), "code-2");
	assert.deepEqual(world.live().environment, { SAIRN_MCP_EDGE_SECRET: world.secrets[0], SAIRN_MCP_ALLOWED_ORIGINS: ORIGINS });
	await world.run("update", { allowedOrigins: "" });
	assert.deepEqual(world.live().environment, { SAIRN_MCP_EDGE_SECRET: world.secrets[0] });
	assert.equal(world.answer(), 200);
});

test("an update or a rollback that does not answer puts the alias back at the version before", async () => {
	const world = await firstRelease();
	world.source = "broken";
	world.healthOverride = () => (Buffer.from(world.live().code, "base64").toString() === "broken" ? 502 : null);
	await assert.rejects(world.run("update"), /names version 1 again/);
	assert.equal(world.live().version, "1");
	assert.equal(world.answer(), 200);
	await assert.rejects(world.run("roll-back", { to: "2" }), /names version 1 again/);
	assert.equal(world.live().version, "1");
});

test("an update broken off with code that does not answer is named by the next run, and status shows where to go back", async () => {
	const world = await firstRelease();
	world.source = "broken";
	world.healthOverride = () => (Buffer.from(world.live().code, "base64").toString() === "broken" ? 502 : null);
	world.afterCall = (name) => {
		if (name === "lambda update-alias") throw new Error("interrupted");
	};
	await assert.rejects(world.run("update"), /interrupted/);
	world.afterCall = null;
	await assert.rejects(world.run("update"), /version 2 was live already and does not answer: use roll-back/);
	await world.run("status");
	assert.match(world.said.join("\n"), / version 1: commit=0123abc source=yes\n {2}version 2: commit=0123abc source=yes/);
	await world.run("roll-back", { to: "1" });
	assert.equal(world.answer(), 200);
});

test("an earlier update that failed does not block the next one", async () => {
	for (const [command, options] of [["update"], ["rotate"], ["roll-back", { to: "1" }]]) {
		const world = await firstRelease();
		Object.assign(world.state.latest, { pending: false, failed: true });
		world.source = "code-2";
		await world.run(command, options);
		assert.equal(world.answer(), 200, command);
		world.afterCall = (name) => {
			if (name === "lambda update-function-configuration") world.state.latest.failed = true;
		};
		const before = world.live().version;
		await assert.rejects(world.run(command, options), /terminal failure/, command);
		assert.equal(world.live().version, before, "a failure of this run's own update stops it");
	}
});

test("settings changed while a version is published keep the alias where it is", async () => {
	for (const [name, value] of [["Layers", [{ Arn: "layer" }]], ["Role", "another role"], ["Timeout", 900]]) {
		const world = await firstRelease();
		world.source = "code-2";
		world.beforeCall = (call) => {
			if (call === "lambda publish-version") world.state.latest.settings[name] = value;
		};
		await assert.rejects(world.run("update"), new RegExp(`version 2 has settings .*\\(${name}\\).*the alias was not moved`));
		assert.equal(world.live().version, "1");
	}
});

test("settings somebody added by hand are not published beside the secret", async () => {
	for (const [name, value] of Object.entries({
		Layers: [{ Arn: "layer" }],
		VpcConfig: { VpcId: "vpc" },
		FileSystemConfigs: [{ Arn: "files" }],
		DeadLetterConfig: { TargetArn: "queue" },
		Role: "another role",
	})) {
		for (const command of ["update", "rotate"]) {
			const world = await firstRelease();
			world.state.latest.settings[name] = value;
			await assert.rejects(world.run(command), new RegExp(`does not write \\(${name}\\)`));
			assert.equal(world.live().version, "1");
			assert.equal(world.answer(), 200);
		}
	}
	const plain = await firstRelease();
	Object.assign(plain.state.latest.settings, { Layers: [], VpcConfig: { VpcId: "", SubnetIds: [] } });
	await plain.run("update");
	assert.equal(plain.answer(), 200);
});

test("a rollback runs the old code with the environment of today, also from before a rotation", async () => {
	const world = await firstRelease();
	world.source = "code-2";
	await world.run("update", { allowedOrigins: "https://b.example" });
	await world.run("rotate");
	await world.run("roll-back", { to: "1" });
	assert.equal(Buffer.from(world.live().code, "base64").toString(), "code-1");
	assert.equal(world.live().description, "commit=0123abc source=yes");
	assert.deepEqual(world.live().environment, { SAIRN_MCP_EDGE_SECRET: world.secrets[1], SAIRN_MCP_ALLOWED_ORIGINS: "https://b.example" });
	assert.equal(world.answer(), 200);
	await assert.rejects(world.run("roll-back", { to: "99" }), /ResourceNotFoundException/);
});

test("a rotation changes the secret on both sides and nothing else; the old value is dead once the alias moves", async () => {
	const world = await firstRelease();
	const before = structuredClone(world.distribution().config);
	world.source = "uncommitted work in this checkout";
	let acceptedWhileSwitching;
	world.beforeCall = (name) => {
		if (name === "cloudfront update-distribution") acceptedWhileSwitching = world.accepted();
	};
	await world.run("rotate");
	assert.equal(acceptedWhileSwitching, world.secrets[1]);
	assert.equal(Buffer.from(world.live().code, "base64").toString(), "code-1", "the code live ran");
	assert.equal(world.live().environment.SAIRN_MCP_ALLOWED_ORIGINS, ORIGINS);
	const after = structuredClone(world.distribution().config);
	assert.equal(sentSecret(after), world.secrets[1]);
	before.Origins.Items[0].CustomHeaders = after.Origins.Items[0].CustomHeaders;
	assert.deepEqual(after, before);
	assert.equal(world.answer(), 200);
});

/** Runs `command` once for every AWS call it makes, broken off just before or just after that call. */
async function everyInterruption(prepare, command, options, check) {
	const rehearsal = await prepare();
	await rehearsal.run(command, options);
	const total = rehearsal.calls.length;
	assert.ok(total >= 3);
	for (let at = 0; at < total; at += 1) {
		for (const when of ["before", "after"]) {
			const world = await prepare();
			world.interrupt = { at, when };
			await assert.rejects(world.run(command, options), /interrupted/);
			world.interrupt = null;
			await check(world, `${command}, ${when} call ${at} (${world.calls.at(-1).name})`);
		}
	}
}

test("a rotation broken off anywhere is finished by running it again, and the retired value never comes back", async () => {
	for (const stopped of [false, true]) {
		const prepare = async () => {
			const world = await firstRelease();
			if (stopped) await world.run("stop");
			return world;
		};
		await everyInterruption(prepare, "rotate", {}, async (world, label) => {
			const [leaked] = world.secrets;
			const moved = world.accepted() !== leaked;
			world.afterCall = () => assert.ok(!moved || world.accepted() !== leaked, label);
			if (world.accepted() !== sentSecret(world.distribution().config)) {
				for (const [command, options] of [["update"], ["roll-back", { to: "1" }], ["reopen"], ["enable", { certificateArn: CERTIFICATE }]]) {
					await assert.rejects(world.run(command, options), /run rotate/, label);
				}
			}
			await world.run("rotate");
			assert.notEqual(world.accepted(), leaked, label);
			assert.equal(world.answer(), stopped ? 429 : 200, label);
			assert.equal(world.state.concurrency, stopped ? 0 : RESERVED, label);
			await world.run("roll-back", { to: "1" });
			assert.notEqual(world.accepted(), leaked, label);
			if (stopped) await world.run("reopen");
			assert.equal(world.answer(), 200, label);
		});
	}
});

const codeIn = (version) => Buffer.from(version.code, "base64").toString();

/** An address that ran `code-1` first and runs `code-2` now, in a checkout that holds `code-3`. */
async function secondRelease() {
	const world = await firstRelease();
	world.source = "code-2";
	await world.run("update");
	world.source = "code-3";
	return world;
}

test("every other command broken off anywhere can be run again, and an update never leaves the address refusing", async () => {
	for (const [command, options, wanted] of [["update", {}, "code-3"], ["roll-back", { to: "1" }, "code-1"]]) {
		await everyInterruption(secondRelease, command, options, async (world, label) => {
			assert.equal(world.answer(), 200, label);
			await world.run(command, options);
			assert.equal(world.answer(), 200, label);
			assert.equal(codeIn(world.live()), wanted, label);
		});
	}
	await everyInterruption(firstRelease, "withdraw", {}, async (world, label) => {
		await world.run("withdraw");
		assert.equal(world.state.concurrency, 0, label);
		assert.equal(world.distribution().deployedConfig.Enabled, false, label);
	});
	await everyInterruption(firstRelease, "stop", {}, async (world, label) => {
		await world.run("stop");
		assert.equal(world.answer(), 429, label);
	});
	await everyInterruption(stoppedRelease, "reopen", {}, async (world, label) => {
		await world.run("reopen");
		assert.equal(world.answer(), 200, label);
	});
	const withdrawn = async () => {
		const world = await firstRelease();
		await world.run("withdraw");
		return world;
	};
	await everyInterruption(withdrawn, "enable", { certificateArn: CERTIFICATE }, async (world, label) => {
		if (world.distribution().deployedConfig.Enabled === false) callFakeAws(world.state, ["cloudfront", "wait", "distribution-deployed", "--id", "E1"]);
		await world.run("enable", { certificateArn: CERTIFICATE });
		await world.run("reopen");
		assert.equal(world.answer(), 200, label);
	});
	await everyInterruption(async () => createWorld(), "create-function", { roleArn: ROLE }, async (world, label) => {
		const complete = Boolean(world.state.aliases.live);
		const again = world.run("create-function", { roleArn: ROLE });
		if (complete) await assert.rejects(again, /use update/, label);
		else await again;
		assert.equal(world.accepted()?.length, 64, label);
		assert.equal(world.state.concurrency, 0, label);
	});
	const functionOnly = async () => {
		const world = createWorld();
		await world.run("create-function", { roleArn: ROLE });
		world.state.functionUrl = "https://abc123.lambda-url.us-east-1.on.aws/";
		return world;
	};
	await everyInterruption(functionOnly, "create-distribution", { originRequestPolicyId: POLICY }, async (world, label) => {
		const complete = Boolean(world.distribution());
		const again = world.run("create-distribution", { originRequestPolicyId: POLICY });
		if (complete) await assert.rejects(again, /DistributionAlreadyExists/, label);
		else await again;
		assert.equal(sentSecret(world.distribution().config), world.accepted(), label);
		assert.equal(Object.keys(world.state.distributions).length, 1, label);
	});
});

class Held extends Error {}

/**
 * A command in a process of its own on a shared state, run in parts. `advance(count)` takes it to its `count`-th step
 * (an AWS call or a question to /healthz) and holds it there: the command starts again each time, with the steps it
 * already took answered from the record instead of taken twice. `outcome` is set once it ended.
 */
function createContender(state, name, command, options = {}, prepare = () => {}) {
	const record = [];
	const contender = { outcome: null, steps: () => record.length };
	contender.advance = async (count = Number.POSITIVE_INFINITY) => {
		if (contender.outcome) return contender.outcome;
		let at = 0;
		const step = (ask) => {
			const index = at++;
			if (index < record.length) {
				if (record[index].error) throw record[index].error;
				return structuredClone(record[index].answer);
			}
			if (index >= count) throw new Held();
			try {
				record.push({ answer: ask() });
			} catch (error) {
				record.push({ error });
				throw error;
			}
			return structuredClone(record[index].answer);
		};
		/** Secrets in a range of its own, the same ones on every start. */
		const world = createWorld(state, { step, secrets: Array(name === "a" ? 100 : 200).fill("") });
		prepare(world);
		try {
			await world.run(command, options);
			contender.outcome = { ok: true, said: world.said };
		} catch (error) {
			if (!(error instanceof Held)) contender.outcome = { ok: false, error, said: world.said };
		}
		return contender.outcome;
	};
	return contender;
}

async function countSteps(prepare, command, options, setup) {
	const contender = createContender((await prepare()).state, "a", command, options, setup);
	await contender.advance();
	return contender.steps();
}

/** A to step `a`, B to step `b`, A to its end, B to its end, for every `a` and `b`. */
async function everyCrossing(prepare, first, second, check) {
	const base = JSON.stringify((await prepare()).state);
	const fresh = async () => ({ state: JSON.parse(base) });
	const [stepsA, stepsB] = [await countSteps(fresh, ...first), await countSteps(fresh, ...second)];
	for (let a = 0; a <= stepsA; a += 1) {
		for (let b = 0; b <= stepsB; b += 1) {
			const { state } = await fresh();
			const A = createContender(state, "a", ...first);
			const B = createContender(state, "b", ...second);
			const world = createWorld(state);
			await A.advance(a);
			const between = structuredClone(state);
			await B.advance(b);
			await A.advance();
			await B.advance();
			await check({ world, A: A.outcome, B: B.outcome, between: createWorld(between), label: `${first[0]} held at ${a}, ${second[0]} at ${b}` });
		}
	}
}

test("two rotations at once: a refusing address is always reported, and the retired value never comes back", async () => {
	for (const [prepare, healthy] of [[firstRelease, 200], [stoppedRelease, 429]]) {
		let both = 0;
		await everyCrossing(prepare, ["rotate", {}], ["rotate", {}], async ({ world, A, B, label }) => {
			const leaked = world.state.versions[0].environment.SAIRN_MCP_EDGE_SECRET;
			const sameSecret = () => world.accepted() === sentSecret(world.distribution().config);
			if (!sameSecret()) assert.equal(B.ok, false, `${label}: the last one to end did not report it`);
			if (A.ok || B.ok) assert.notEqual(world.accepted(), leaked, label);
			if (A.ok && B.ok) both += 1;
			const used = world.accepted();
			await world.run("rotate");
			assert.ok(sameSecret(), label);
			assert.equal(world.answer(), healthy, label);
			assert.notEqual(world.accepted(), used, label);
		});
		assert.ok(both > 0, "one after the other both succeed");
	}
});

test("a rotation that another command overtook says so, also while the address is stopped", async () => {
	for (const at of ["lambda update-alias", "cloudfront update-distribution"]) {
		const world = await firstRelease();
		await world.run("stop");
		world.afterCall = (name) => {
			if (name !== at) return;
			world.afterCall = null;
			world.state.versions.push({ ...structuredClone(world.live()), version: "77", environment: { SAIRN_MCP_EDGE_SECRET: "f".repeat(64) } });
			world.state.aliases.live = { version: "77", revision: "moved" };
		};
		const before = sentSecret(world.distribution().config);
		const left = at === "lambda update-alias";
		await assert.rejects(world.run("rotate"), left ? /the distribution was left to it/ : /the two sides hold different values: run rotate again/);
		assert.equal(sentSecret(world.distribution().config) === before, left);
	}
});

test("a rotation crossing an update, a rollback or enable never ends refusing without a report", async () => {
	const setup = (world) => (world.source = "code-3");
	for (const other of [["update", {}, setup], ["roll-back", { to: "1" }], ["enable", { certificateArn: CERTIFICATE }]]) {
		for (const pair of [[["rotate", {}], other], [other, ["rotate", {}]]]) {
			await everyCrossing(secondRelease, ...pair, async ({ world, A, B, label }) => {
				if (world.answer() !== 200) {
					assert.ok(!A.ok || !B.ok, label);
					await world.run("rotate");
				}
				assert.equal(world.answer(), 200, label);
			});
		}
	}
});

test("stop wins over every command it crosses, and harmful code that was replaced never becomes live again", async () => {
	const commands = [["update", {}, (world) => (world.source = "code-3")], ["roll-back", { to: "1" }], ["rotate", {}], ["enable", { certificateArn: CERTIFICATE }], ["withdraw", {}]];
	for (const command of commands) {
		for (const pair of [[command, ["stop", {}]], [["stop", {}], command]]) {
			await everyCrossing(secondRelease, ...pair, async ({ world, between, label }) => {
				assert.equal(world.state.concurrency, 0, label);
				if (codeIn(between.live()) !== "code-2") assert.notEqual(codeIn(world.live()), "code-2", label);
			});
		}
	}
});

async function stoppedRelease() {
	const world = await firstRelease();
	await world.run("stop");
	return world;
}

/** The step at which reopen writes the concurrency: it reads the address in five calls, compares it in five more, then writes. */
const REOPEN_WRITE = 5 + 5 + 1;

test("once stop and reopen have both ended the address is stopped, in every order of their steps, unless reopen began after the second mark", async () => {
	const base = JSON.stringify((await stoppedRelease()).state);
	const fresh = async () => ({ state: JSON.parse(base) });
	assert.equal(await countSteps(fresh, "stop", {}), 4);
	/** Where in reopen each of the four steps of stop (mark, 0, mark, 0) falls; two more for the questions a refused /healthz adds. */
	const last = (await countSteps(fresh, "reopen", {})) + 2;
	let reopenedAfterwards = 0;
	for (let mark = 0; mark <= last; mark += 1) {
		for (let zero = mark; zero <= last; zero += 1) {
			for (let markAgain = zero; markAgain <= last; markAgain += 1) {
				for (let zeroAgain = markAgain; zeroAgain <= last; zeroAgain += 1) {
					const places = [mark, zero, markAgain, zeroAgain];
					const { state } = await fresh();
					const reopen = createContender(state, "a", "reopen");
					const stop = createContender(state, "b", "stop");
					for (const [index, place] of places.entries()) {
						await reopen.advance(place);
						await stop.advance(index + 1);
					}
					await stop.advance();
					await reopen.advance();
					assert.ok(stop.outcome.ok);
					/** Begun after the second mark, reopen is the later decision and holds unless the last 0 falls after its write. */
					const reopened = markAgain === 0 && zeroAgain < REOPEN_WRITE;
					assert.equal(state.concurrency, reopened ? RESERVED : 0, `stop at ${places}`);
					if (reopened) reopenedAfterwards += 1;
				}
			}
		}
	}
	assert.equal(reopenedAfterwards, REOPEN_WRITE);
});

/** Lambda has no conditional write for the concurrency; this pins how long a reopen can be ahead of a stop it missed. */
test("a stop that a running reopen missed is undone only between its write and its comparison, and a second stop closes a reopen killed there", async () => {
	const base = JSON.stringify((await stoppedRelease()).state);
	const fresh = async () => ({ state: JSON.parse(base) });
	const total = await countSteps(fresh, "reopen", {});
	const exposed = [];
	for (let at = 1; at <= total; at += 1) {
		const { state } = await fresh();
		const reopen = createContender(state, "a", "reopen");
		await reopen.advance(at);
		const stop = createContender(state, "b", "stop");
		await stop.advance();
		const open = [];
		for (let step = at + 1; step <= total + 2 && !reopen.outcome; step += 1) {
			await reopen.advance(step);
			if (state.concurrency !== 0) open.push(step);
			if (state.concurrency !== 0) {
				const killed = createWorld(structuredClone(state));
				await killed.run("stop");
				assert.equal(killed.state.concurrency, 0);
			}
		}
		await reopen.advance();
		assert.equal(state.concurrency, 0);
		if (open.length > 0) exposed.push([at, open]);
	}
	/**
	 * After the write come the steps of one comparison (the alias, its version, the distribution, the function URL, the
	 * concurrency), /healthz and the concurrency once more.
	 */
	const write = total - 7;
	assert.equal(write, REOPEN_WRITE);
	const window = Array.from({ length: 6 }, (_, index) => write + index);
	assert.deepEqual(exposed, window.slice(0, 5).map((_, index) => [write - 5 + index, window]));
});

test("a comparison that fails after reopen wrote the concurrency stops the address again", async () => {
	for (const name of ["lambda get-alias", "lambda get-function-configuration", "cloudfront get-distribution", "lambda get-function-url-config", "lambda get-function-concurrency"]) {
		const world = await stoppedRelease();
		world.beforeCall = (call) => {
			if (call === name && world.state.concurrency === RESERVED) throw new AwsError("timed out");
		};
		await assert.rejects(world.run("reopen"), /timed out/);
		assert.equal(world.state.concurrency, 0, name);
	}
	const unanswered = await stoppedRelease();
	unanswered.healthOverride = () => {
		unanswered.beforeCall = (call) => {
			if (call === "lambda get-function-concurrency") throw new AwsError("timed out");
		};
		return 502;
	};
	await assert.rejects(unanswered.run("reopen"), /timed out/);
	assert.equal(unanswered.state.concurrency, 0);
});

test("reopen refuses an address without the rate limit, also one that loses it meanwhile", async () => {
	const world = await stoppedRelease();
	const found = world.distribution();
	const change = (WebACLId) => {
		Object.assign(found, { etag: `v${Number(found.etag.slice(1)) + 1}`, config: { ...found.config, WebACLId } });
		found.deployedConfig = structuredClone(found.config);
	};
	const { WebACLId } = found.config;
	change("");
	await assert.rejects(world.run("reopen"), /no web ACL/);
	assert.deepEqual(world.calls.filter(({ name }) => !READS.test(name)), []);
	change(WebACLId);
	world.afterCall = (name) => {
		if (name !== "lambda put-function-concurrency") return;
		world.afterCall = null;
		change("");
	};
	await assert.rejects(world.run("reopen"), /so the address is STOPPED now/);
	assert.equal(world.state.concurrency, 0);
});

test("a reopen killed before it asked /healthz leaves the address open, the next one says so, and stop first makes the check count", async () => {
	const { state } = await stoppedRelease();
	const killed = createContender(state, "a", "reopen");
	await killed.advance(REOPEN_WRITE + 5);
	assert.equal(killed.outcome, null);
	assert.equal(state.concurrency, RESERVED);
	const world = createWorld(state);
	world.healthOverride = () => 503;
	await assert.rejects(world.run("reopen"), /did not answer and is still open: .*run stop/);
	assert.equal(state.concurrency, RESERVED);
	await world.run("stop");
	await assert.rejects(world.run("reopen"), /did not answer, so the address is STOPPED now: look at the function log/);
	assert.equal(state.concurrency, 0);
});

test("a withdrawal that crosses reopen ends stopped and disabled", async () => {
	for (const prepare of [firstRelease, stoppedRelease]) {
		for (const pair of [[["withdraw", {}], ["reopen", {}]], [["reopen", {}], ["withdraw", {}]]]) {
			await everyCrossing(prepare, ...pair, async ({ world, label }) => {
				assert.equal(world.state.concurrency, 0, label);
				assert.equal(world.distribution().config.Enabled, false, label);
			});
		}
	}
});

test("stopping holds through every command, and only reopen ends it", async () => {
	const world = await firstRelease();
	await world.run("stop");
	assert.equal(world.answer(), 429);
	world.healthOverride = () => assert.fail("a stopped address is not asked");
	for (const [command, options] of [["update"], ["roll-back", { to: "1" }], ["rotate"], ["enable", { certificateArn: CERTIFICATE }], ["status", { distributionId: "E1" }]]) {
		await world.run(command, options);
		assert.equal(world.state.concurrency, 0, command);
	}
	world.healthOverride = () => 502;
	await assert.rejects(world.run("reopen"), /so the address is STOPPED now/);
	assert.equal(world.state.concurrency, 0);
	world.healthOverride = null;
	await world.run("reopen");
	assert.equal(world.answer(), 200);
	world.healthOverride = () => 502;
	await assert.rejects(world.run("reopen"), /did not answer and is still open/);
	assert.equal(world.state.concurrency, RESERVED, "an address that was open is not stopped by a failed check");
});

test("a stop while a command asks /healthz is named, and reopen does not claim an open address", async () => {
	const stopMeanwhile = (world) => (world.healthOverride = () => ((world.state.concurrency = 0), null));
	const reopened = await firstRelease();
	await reopened.run("stop");
	stopMeanwhile(reopened);
	await assert.rejects(reopened.run("reopen"), /^Error: the address is stopped$/);
	assert.doesNotMatch(reopened.said.join("\n"), /is open/);
	/** Lambda ends what it has begun: the 200 is of a request from before the stop. */
	for (const before of [0, RESERVED]) {
		const answered = await openWith(before);
		answered.healthOverride = () => ((answered.state.concurrency = 0), 200);
		await assert.rejects(answered.run("reopen"), /^Error: the address is stopped$/);
		assert.doesNotMatch(answered.said.join("\n"), /is open/);
	}
	const updated = await firstRelease();
	updated.source = "code-2";
	stopMeanwhile(updated);
	await updated.run("update");
	assert.equal(codeIn(updated.live()), "code-2");
	assert.match(updated.said.join("\n"), /Not checked through the address: somebody stopped the function meanwhile/);
});

test("stop still stops when the alias cannot be marked, and says what that leaves open", async () => {
	const world = await firstRelease();
	world.beforeCall = (name) => {
		if (name === "lambda update-alias") throw new AwsError("refused", "TooManyRequestsException");
	};
	await world.run("stop");
	assert.equal(world.state.concurrency, 0);
	assert.match(world.said.join("\n"), /could not be marked: .*run stop again/);
	const early = createWorld();
	await assert.rejects(early.run("stop"), /ResourceNotFoundException/, "there is no function to stop");
});

test("a withdrawn address comes back with enable and reopen, also after a rotation in between", async () => {
	const world = await firstRelease();
	await world.run("rotate");
	let whileDisabling;
	world.beforeCall = (name) => {
		if (name === "cloudfront update-distribution") whileDisabling = world.state.concurrency;
	};
	await world.run("withdraw");
	world.beforeCall = null;
	assert.equal(whileDisabling, 0, "stopped before the distribution starts to change");
	const { config } = world.distribution();
	assert.equal(config.Enabled, false);
	assert.equal(config.Aliases.Quantity, 0);
	assert.ok(config.WebACLId, "the rate limit stays attached");
	assert.equal(world.state.concurrency, 0);
	await assert.rejects(world.run("reopen"), /run enable, add the DNS record/);
	assert.equal(world.state.concurrency, 0, "reopening a withdrawn address changes nothing");
	await world.run("rotate");
	assert.equal(world.distribution().config.Enabled, false, "rotating does not enable the distribution");
	await world.run("enable", { certificateArn: CERTIFICATE });
	assert.equal(world.answer(), 429);
	await world.run("reopen");
	assert.equal(world.answer(), 200);
	assert.equal(world.accepted(), world.secrets[2]);
});

test("a change somebody else makes meanwhile stops the command instead of being overwritten", async () => {
	for (const command of ["update", "rotate"]) {
		const world = await firstRelease();
		world.source = "code-2";
		world.beforeCall = (name) => {
			if (name !== "lambda update-alias") return;
			world.beforeCall = null;
			world.state.aliases.live.revision = "moved-by-somebody";
		};
		await assert.rejects(world.run(command), /somebody moved the alias or stopped the address/);
		assert.equal(world.live().version, "1", command);
		assert.equal(world.answer(), 200, command);
		const other = await firstRelease();
		other.source = "code-2";
		other.beforeCall = (name) => {
			if (name === "lambda wait published-version-active") Object.assign(other.state.versions.at(-1).environment, { SAIRN_MCP_EDGE_SECRET: "f".repeat(64) });
		};
		await assert.rejects(other.run(command), /does not hold what was sent/);
		assert.equal(other.live().version, "1", command);
		const swapped = await firstRelease();
		swapped.source = "code-2";
		swapped.beforeCall = (name) => {
			if (name === "lambda wait published-version-active") swapped.state.versions.at(-1).code = Buffer.from("other").toString("base64");
		};
		await assert.rejects(swapped.run(command), /does not hold what was sent/);
		assert.equal(swapped.live().version, "1", command);
	}
});

test("a distribution that is enabled on another name is refused before a change", async () => {
	for (const names of [[], ["other.example.test"], [HOST, "other.example.test"]]) {
		const world = await firstRelease();
		world.distribution().config.Aliases = { Quantity: names.length, Items: names };
		for (const command of ["update", "rotate", "withdraw", "reopen", "enable"]) {
			await assert.rejects(world.run(command, { certificateArn: CERTIFICATE }), /enabled but not on mcp\.example\.test alone/);
			assert.deepEqual(world.calls.filter(({ name }) => !READS.test(name)), [], command);
		}
	}
});

const OWN_SOURCE = { SAIRN_MCP_INFO_URL: "https://node.example/key-1/info", SAIRN_MCP_INFO_TOKEN: "token-1" };

function setSource(world, { SAIRN_MCP_INFO_URL: url, SAIRN_MCP_INFO_TOKEN: token } = OWN_SOURCE) {
	world.answers = [url, token];
	return world.run("configure", { infoSource: "own" });
}

test("a source of our own is set on the code that runs, stays through every release, and is taken out again", async () => {
	const world = await firstRelease();
	const secret = world.accepted();
	const before = world.live();
	world.source = "code-2";
	await setSource(world);
	assert.deepEqual(world.sources, [{ url: OWN_SOURCE.SAIRN_MCP_INFO_URL, token: OWN_SOURCE.SAIRN_MCP_INFO_TOKEN }]);
	const expected = { SAIRN_MCP_EDGE_SECRET: secret, SAIRN_MCP_ALLOWED_ORIGINS: ORIGINS, ...OWN_SOURCE };
	assert.deepEqual(world.live().environment, expected);
	assert.equal(world.live().code, before.code, "the checked-out commit is not shipped");
	assert.equal(world.live().description, before.description);
	assert.equal(world.answer(), 200);
	await world.run("status");
	assert.ok(world.said.includes("Mainnet is read from a source of our own."));

	await world.run("update");
	assert.deepEqual(world.live().environment, expected);
	await world.run("update", { allowedOrigins: "" });
	const { SAIRN_MCP_ALLOWED_ORIGINS: _origins, ...withoutOrigins } = expected;
	assert.deepEqual(world.live().environment, withoutOrigins);
	await world.run("roll-back", { to: before.version });
	assert.deepEqual(world.live().environment, withoutOrigins, "a version from before the source was set does not bring its environment back");
	await world.run("rotate");
	assert.notEqual(world.accepted(), secret);
	assert.deepEqual(world.live().environment, { ...withoutOrigins, SAIRN_MCP_EDGE_SECRET: world.accepted() });

	await world.run("configure", { infoSource: "official" });
	assert.deepEqual(world.live().environment, { SAIRN_MCP_EDGE_SECRET: world.accepted() });
	assert.deepEqual(world.asked.length, 2, "taking it out asks for nothing");
	await world.run("status");
	assert.ok(world.said.includes("Mainnet is read from the official interface."));
});

test("a source without a token holds none, also after one with a token", async () => {
	const world = await firstRelease();
	await setSource(world);
	await setSource(world, { SAIRN_MCP_INFO_URL: "https://node.example/key-2/info", SAIRN_MCP_INFO_TOKEN: "" });
	assert.equal(world.live().environment.SAIRN_MCP_INFO_URL, "https://node.example/key-2/info");
	assert.ok(!Object.hasOwn(world.live().environment, "SAIRN_MCP_INFO_TOKEN"));
});

test("what is typed at the prompt is not shown, and without a terminal nothing is asked", async () => {
	const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} });
	const output = new PassThrough();
	const answer = askHidden("Address: ", { input, output });
	input.write(" https://node.example/key-1 \n");
	assert.equal(await answer, "https://node.example/key-1");
	assert.equal(output.read().toString(), "Address: \n");
	await assert.rejects(askHidden("Address: ", { input: new PassThrough(), output }), /needs a terminal/);
	const closed = askHidden("Address: ", { input: Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} }).end(), output });
	await assert.rejects(closed, /nothing was entered/);
});

test("a source that cannot be used changes nothing and is not repeated", async () => {
	const world = await firstRelease();
	const live = world.live().version;
	for (const [url, token, behind] of [
		["http://node.example/key-1", "", 0],
		["node.example/key-1", "", 0],
		["", "", 0],
		["https://user:key-1@node.example/", "", 0],
		["https://node.example/key-1", "to ken-1", 0],
		["https://node.example/key-1", "token-1", null],
		["https://node.example/key-1", "token-1", 61],
		["https://node.example/key-1", "token-1", -61],
	]) {
		world.behind = behind;
		await assert.rejects(setSource(world, { SAIRN_MCP_INFO_URL: url, SAIRN_MCP_INFO_TOKEN: token }), (error) => {
			assert.match(error.message, /nothing was changed/);
			assert.doesNotMatch(error.message, /key-1|ken-1|node\.example/);
			return true;
		});
		assert.deepEqual(world.calls.filter(({ name }) => !READS.test(name)), []);
	}
	assert.equal(world.live().version, live);
});

test("a source whose release does not answer is taken back with the version", async () => {
	const world = await firstRelease();
	const live = world.live().version;
	world.healthOverride = () => (world.live().version === live ? 200 : 503);
	await assert.rejects(setSource(world), /names version 1 again/);
	assert.equal(world.live().version, live);
});

test("no command shows the source or puts it into an argument", async () => {
	const world = await firstRelease();
	const seen = [];
	for (const [command, options] of [["configure", { infoSource: "own" }], ["status"], ["update"], ["rotate"], ["configure", { infoSource: "official" }]]) {
		world.answers = Object.values(OWN_SOURCE);
		await world.run(command, options);
		seen.push(...world.said, ...world.calls.flatMap(({ args }) => args));
	}
	for (const text of seen) assert.doesNotMatch(text, /key-1|token-1/);
	/** Another process learns it from the versions it reads, the ones that are not live included. */
	const later = createWorld(world.state);
	await later.run("status");
	assert.equal(later.redact("https://node.example/key-1/info token-1"), "<secret> <secret>");
});

test("a setting of the live version that this tool does not know stops every release before a change", async () => {
	const world = await firstRelease();
	world.live().environment.SAIRN_MCP_LATER = "x";
	for (const [command, options] of [["update"], ["roll-back", { to: "1" }], ["rotate"], ["configure", { infoSource: "official" }]]) {
		await assert.rejects(world.run(command, options), /does not know \(SAIRN_MCP_LATER\).*nothing was changed/);
		assert.deepEqual(world.calls.filter(({ name }) => !READS.test(name)), [], command);
	}
});

/** An address that is open with another number than the plan's, as after the plan changed. */
async function openWith(count) {
	const world = await firstRelease();
	world.state.concurrency = count;
	return world;
}

test("reopen gives an open address the number of the plan without stopping it", async () => {
	const world = await openWith(20);
	const written = [];
	world.afterCall = (name) => name === "lambda put-function-concurrency" && written.push(world.state.concurrency);
	await world.run("reopen");
	assert.deepEqual(written, [100]);
	await world.run("status");
	assert.ok(world.said.includes("Not stopped: 100 concurrent executions are reserved."));
});

const refusal = (code) => new AwsError(`aws lambda put-function-concurrency failed: ${code ?? "no answer that could be read"}`, code);

test("what AWS refuses leaves an open address as it was, whatever was reserved, and nothing is written after it", async () => {
	for (const before of [20, null]) {
		const world = await openWith(before);
		world.beforeCall = (name) => {
			if (name === "lambda put-function-concurrency") throw refusal("InvalidParameterValueException");
		};
		await assert.rejects(world.run("reopen"), new RegExp(`InvalidParameterValueException; this command changed nothing, and the address serves with ${before === null ? "the account's shared capacity" : "20 concurrent executions"}`));
		assert.equal(world.state.concurrency, before);
		assert.equal(world.answer(), 200);
		assert.equal(world.calls.filter(({ name }) => name === "lambda put-function-concurrency").length, 1);
	}
});

/** Reads fail `failures` times once the new number was written. */
function failAfterWrite(world, failures) {
	let left = failures;
	world.beforeCall = (name) => {
		const isWritten = world.calls.some((call) => call.name === "lambda put-function-concurrency");
		if (name !== "lambda get-alias" || !isWritten || left === 0) return;
		left -= 1;
		throw new AwsError("aws lambda get-alias failed: Throttling", "Throttling");
	};
}

test("an open address gets the new number after a hiccup, its own back after more, and says so when it had to be stopped", async () => {
	const hiccup = await openWith(20);
	failAfterWrite(hiccup, 2);
	await hiccup.run("reopen");
	assert.equal(hiccup.state.concurrency, RESERVED);

	const longer = await openWith(20);
	failAfterWrite(longer, 3);
	await assert.rejects(longer.run("reopen"), /Throttling; the address serves with 20 concurrent executions, as before/);
	assert.equal(longer.state.concurrency, 20);

	for (const before of [20, null]) {
		const gone = await openWith(before);
		failAfterWrite(gone, Number.POSITIVE_INFINITY);
		await assert.rejects(gone.run("reopen"), /Throttling, so the address is STOPPED now: look at status, then run reopen/);
		assert.equal(gone.state.concurrency, 0);
	}
});

test("a number that may have been written is taken back, and when nothing can be written the message says what to run", async () => {
	const world = await openWith(20);
	world.beforeCall = (name) => {
		if (name === "lambda put-function-concurrency" && world.calls.at(-1).args.at(-1) === String(RESERVED)) {
			world.state.concurrency = RESERVED;
			throw refusal();
		}
	};
	await assert.rejects(world.run("reopen"), /serves with 20 concurrent executions, as before/);
	assert.equal(world.state.concurrency, 20);
	world.beforeCall = (name) => {
		if (name === "lambda put-function-concurrency") throw refusal();
	};
	await assert.rejects(world.run("reopen"), /could not be stopped, so it may be open: run stop/);
});

test("an answer that leaves open whether AWS wrote is no refusal, and a stop by somebody else is told", async () => {
	const failing = await openWith(0);
	let left = 1;
	failing.beforeCall = (name) => {
		if (name !== "lambda put-function-concurrency" || left-- <= 0) return;
		failing.state.concurrency = RESERVED;
		throw refusal("ServiceException");
	};
	await assert.rejects(failing.run("reopen"), /ServiceException, so the address is STOPPED now/);
	assert.equal(failing.state.concurrency, 0);

	const world = await openWith(20);
	world.beforeCall = (name) => {
		if (name !== "lambda put-function-concurrency") return;
		world.state.concurrency = 0;
		throw refusal("InvalidParameterValueException");
	};
	await assert.rejects(world.run("reopen"), /InvalidParameterValueException; this command changed nothing, and the address is stopped/);
});

test("reopen that cannot leave the address open says whether it could stop it", async () => {
	for (const refuses of [false, true]) {
		const world = await openWith(0);
		world.healthOverride = () => 503;
		world.beforeCall = (name) => {
			if (refuses && name === "lambda put-function-concurrency" && world.calls.at(-1).args.at(-1) === "0") throw refusal("Throttling");
		};
		await assert.rejects(world.run("reopen"), refuses ? /did not answer, and the address could not be stopped, so it may be open: run stop/ : /did not answer, so the address is STOPPED now: look at the function log/);
		assert.equal(world.state.concurrency, refuses ? RESERVED : 0);
	}
	const unread = await openWith(0);
	let wasAsked = false;
	unread.healthOverride = () => ((wasAsked = true), 503);
	unread.beforeCall = (name) => {
		if (name === "lambda get-function-concurrency" && wasAsked) throw new AwsError("aws lambda get-function-concurrency failed: Throttling", "Throttling");
	};
	await assert.rejects(unread.run("reopen"), /Throttling, so the address is STOPPED now/);
	assert.equal(unread.state.concurrency, 0);
});

test("a source is never carried to a version whose code does not know it", async () => {
	const world = await firstRelease();
	const old = world.live();
	old.description = "commit=0000000";
	await assert.rejects(setSource(world), /does not know a source of our own: run update first; nothing was changed/);
	assert.deepEqual(world.asked, [], "nothing is typed for nothing");
	world.source = "code-2";
	await world.run("update");
	await setSource(world);
	const { version } = world.live();
	await assert.rejects(world.run("roll-back", { to: old.version }), /does not know a source.*configure --info-source official; nothing was changed/);
	assert.deepEqual(world.calls.filter(({ name }) => !READS.test(name)), []);
	assert.equal(world.live().version, version);
	await world.run("configure", { infoSource: "official" });
	await world.run("roll-back", { to: old.version });
	assert.equal(world.live().description, "commit=0000000");

	const other = await firstRelease();
	await setSource(other);
	other.live().description = "commit=0000000";
	await other.run("status");
	assert.ok(other.said.includes("Mainnet is read from the official interface. A source is set, but this version does not know it: run update."));
});

test("a stop that crosses reopen on an open address holds, whether AWS takes the new number or not", async () => {
	for (const refuses of [false, true]) {
		for (let at = 0; ; at += 1) {
			const world = await openWith(20);
			const other = createWorld(world.state);
			let stopping;
			world.beforeCall = (name) => {
				if (world.calls.length - 1 === at) stopping = other.run("stop");
				if (refuses && name === "lambda put-function-concurrency" && world.calls.at(-1).args.at(-1) === "100") {
					throw new AwsError("aws lambda put-function-concurrency failed: InvalidParameterValueException", "InvalidParameterValueException");
				}
			};
			await world.run("reopen").catch(() => {});
			if (!stopping) break;
			await stopping;
			assert.equal(world.state.concurrency, 0, `stop before call ${at}, ${refuses ? "refused" : "taken"}`);
		}
	}
});

test("creating the function again takes over only its own unfinished function", async () => {
	const unfinished = async () => {
		const world = createWorld();
		world.beforeCall = (name) => {
			if (name === "lambda create-alias") throw new Error("interrupted");
		};
		await assert.rejects(world.run("create-function", { roleArn: ROLE }), /interrupted/);
		world.beforeCall = null;
		return world;
	};
	for (const [name, value] of [["Role", "arn:aws:iam::0:role/other"], ["Layers", [{ Arn: "layer" }]]]) {
		const world = await unfinished();
		world.state.latest.settings[name] = value;
		const before = structuredClone(world.state);
		await assert.rejects(world.run("create-function", { roleArn: ROLE }), new RegExp(`does not write \\(${name}\\).*nothing was changed`));
		assert.deepEqual(world.state, before, "no code, value or concurrency was written");
	}
});

test("creating the function never opens it, whatever else runs meanwhile", async () => {
	const world = createWorld();
	const seen = new Set();
	world.beforeCall = () => {
		if (world.state.aliases.live) seen.add(world.state.concurrency);
	};
	world.afterCall = world.beforeCall;
	await world.run("create-function", { roleArn: ROLE });
	assert.deepEqual([...seen], [0], "stopped from the moment the alias exists");
	assert.deepEqual(world.calls.filter(({ name }) => name === "lambda put-function-concurrency").map(({ args }) => args.at(-1)), ["0"]);
	assert.match(world.said.join("\n"), /stopped until reopen/);
});

test("code that was swapped on the way down is not published", async () => {
	const world = await firstRelease();
	const { version, code } = world.live();
	world.beforeCall = (name) => {
		if (name === "lambda get-function") world.live().code = Buffer.from("swapped").toString("base64");
		else world.live().code = code;
	};
	await assert.rejects(world.run("rotate"), /not the code of version 1/);
	assert.equal(world.live().version, version);
	assert.equal(world.state.versions.length, 1);
});

test("a download that fails does not repeat the signed address", async () => {
	const world = await firstRelease();
	for (const address of ["not an address, signature=0123", "http://127.0.0.1:1/code?signature=0123"]) {
		world.alterAnswer = (name, answer) => {
			if (name === "lambda get-function") answer.Code.Location = address;
		};
		await assert.rejects(world.run("rotate"), /^Error: the version's code could not be downloaded; nothing was changed$/);
	}
	assert.equal(world.live().version, "1");
});

test("any distribution but this address's own is refused before a change", async () => {
	for (const change of [
		(config) => (config.Origins.Items[0].Id = "terminal"),
		(config) => (config.Origins.Items[0].DomainName = "other.lambda-url.us-east-1.on.aws"),
		(config) => config.Origins.Items.push({ Id: "second" }),
		(config) => (config.CallerReference = "a copy with the same origin"),
	]) {
		for (const command of ["update", "rotate", "withdraw", "reopen", "enable", "roll-back"]) {
			const world = await firstRelease();
			change(world.distribution().config);
			await assert.rejects(world.run(command, { to: "1", certificateArn: CERTIFICATE }), /is not the distribution of the remote MCP address/);
			assert.deepEqual(world.calls.filter(({ name }) => !READS.test(name)), [], command);
		}
	}
});

test("no command puts the secret into an argument or a message", async () => {
	const world = await firstRelease();
	const runs = [["status", { distributionId: "E1" }], ["update"], ["roll-back", { to: "1" }], ["rotate"], ["stop"], ["status", { distributionId: "E1" }], ["reopen"], ["withdraw"]];
	for (const [command, options] of runs) {
		await world.run(command, options);
		for (const secret of world.secrets) {
			assert.ok(!world.calls.some(({ args }) => args.join(" ").includes(secret)), command);
			assert.ok(!world.said.join("\n").includes(secret), command);
		}
		assert.doesNotMatch(world.said.join("\n"), /arn:aws|ACCOUNT_ID/, command);
	}
});

test("status names what is wrong", async () => {
	const world = createWorld();
	await world.run("status");
	assert.match(world.said.join("\n"), /no function with an alias live yet/);
	const released = await firstRelease();
	await released.run("status", { distributionId: "E1" });
	assert.match(released.said.join("\n"), /version 1 \(commit=0123abc source=yes\), allowed origins: https:\/\/a\.example/);
	assert.match(released.said.join("\n"), /enabled on mcp\.example\.test, deployed, web ACL attached/);
	assert.match(released.said.join("\n"), /sends the value the live version accepts/);
	released.live().environment.SAIRN_MCP_EDGE_SECRET = "e".repeat(64);
	const reader = createWorld(released.state);
	await reader.run("status", { distributionId: "E1" });
	assert.match(reader.said.join("\n"), /does not send the value .*run rotate/);
	assert.equal(reader.redact(`${"e".repeat(64)} ${released.secrets[0]}`), "<secret> <secret>", "both values it read are kept out of messages");
	assert.deepEqual(reader.calls.filter(({ name }) => !READS.test(name)), []);
});

test("options are checked before anything is contacted", () => {
	const base = ["--region", "us-east-1", "--distribution-id", "E1"];
	assert.deepEqual(readArgs(["rotate", ...base]), { command: "rotate", execute: false, region: "us-east-1", distributionId: "E1" });
	assert.equal(readArgs(["rotate", ...base, "--execute"]).execute, true);
	assert.equal(readArgs(["update", ...base, "--allowed-origins", ""]).allowedOrigins, "");
	for (const [args, reason] of [
		[[], /usage/],
		[["toString"], /usage/],
		[["rotate", "--region", "us-east-1"], /requires --distribution-id/],
		[["rotate", "--distribution-id", "E1"], /requires --region/],
		[["rotate", ...base, "--to", "1"], /does not take/],
		[["rotate", ...base, "--region", "x"], /twice/],
		[["rotate", "--region", "--distribution-id", "E1"], /requires a value/],
		[["rotate", "--region", "", "--distribution-id", "E1"], /requires a value/],
		[["roll-back", ...base, "--to", "live"], /version number/],
		[["roll-back", ...base, "--to", "$LATEST"], /version number/],
		[["update", ...base, "--allowed-origins", "http://a.example"], /https origins/],
		[["create-function", "--region", "x", "--role-arn", "role"], /--role-arn/],
	]) {
		assert.throws(() => readArgs(args), reason, args.join(" "));
	}
});

/** The real process with an `aws` on its PATH that answers from the fake and writes down its arguments and input. */
function withFakeCli(state, run) {
	const directory = mkdtempSync(join(tmpdir(), "remote-mcp-cli-"));
	try {
		const files = { state: join(directory, "state.json"), log: join(directory, "log.jsonl") };
		writeFileSync(files.state, JSON.stringify(state));
		writeFileSync(files.log, "");
		writeFileSync(join(directory, "stub.mjs"), `
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { callFakeAws } from ${JSON.stringify(pathToFileURL(resolve(HERE, "fake-aws.mjs")).href)};
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(files.log)}, JSON.stringify([args, process.env, execFileSync("ps", ["-ww", "-o", "args=", "-p", String(process.ppid)], { encoding: "utf8" })]) + "\\n");
const state = JSON.parse(readFileSync(${JSON.stringify(files.state)}, "utf8"));
if (args[0] === "configure" && args.slice(1).join(" ") !== "get cli_history --profile test") throw new Error("configure");
if (args[0] === "configure") { process.stdout.write(state.cliHistory ?? ""); process.exit(state.cliHistory ? 0 : 1); }
const end = args.indexOf("--profile");
if (args.slice(end).join(" ") !== "--profile test --region us-east-1 --output json") throw new Error("options");
const input = args.includes("file:///dev/stdin") ? readFileSync("/dev/stdin", "utf8") : undefined;
if (state.failWith && args[1] === state.failWith.operation) { process.stderr.write(state.failWith.message.replace("INPUT", input)); process.exit(state.failWith.status ?? 254); }
if (state.garble === args[1]) { process.stdout.write(JSON.stringify(callFakeAws(state, args.slice(0, end))).slice(0, -1)); process.exit(0); }
try {
	const answer = callFakeAws(state, args.slice(0, end), input && JSON.parse(input));
	writeFileSync(${JSON.stringify(files.state)}, JSON.stringify(state));
	if (answer !== null) process.stdout.write(JSON.stringify(answer));
} catch (error) { process.stderr.write(error.message); process.exit(254); }
`);
		const stub = join(directory, "aws");
		writeFileSync(stub, `#!/bin/sh\nexec "${process.execPath}" "${join(directory, "stub.mjs")}" "$@"\n`);
		chmodSync(stub, 0o755);
		const temporary = mkdtempSync(join(directory, "tmp-"));
		return run({
			operate: (...args) => {
				const env = { ...process.env, PATH: `${directory}${delimiter}${process.env.PATH}`, AWS_PROFILE: "test", TMPDIR: temporary };
				const { status, stdout, stderr } = spawnSync(process.execPath, [resolve(HERE, "operate.mjs"), ...args], { encoding: "utf8", env });
				return { status, stdout, stderr };
			},
			change: (update) => writeFileSync(files.state, JSON.stringify({ ...JSON.parse(readFileSync(files.state, "utf8")), ...update })),
			state: () => JSON.parse(readFileSync(files.state, "utf8")),
			log: () => readFileSync(files.log, "utf8"),
			temporary,
		});
	} finally {
		rmSync(directory, { recursive: true });
	}
}

test("the real process: the secret goes through the pipe only, and a failure never repeats it", async () => {
	const { state } = await firstRelease();
	await createWorld(state).run("withdraw");
	const target = ["--region", "us-east-1", "--distribution-id", "E1"];
	withFakeCli(state, ({ operate, change, state: read, log, temporary }) => {
		const first = read().versions[0].environment.SAIRN_MCP_EDGE_SECRET;
		const planned = operate("rotate", ...target);
		assert.equal(planned.status, 0);
		assert.match(planned.stdout, /nothing was contacted or changed/);
		assert.equal(log(), "", "without --execute the CLI is not started");

		const rotated = operate("rotate", ...target, "--execute");
		assert.deepEqual([rotated.status, rotated.stderr], [0, ""]);
		const now = read();
		const second = now.versions.at(-1).environment.SAIRN_MCP_EDGE_SECRET;
		assert.match(second, /^[0-9a-f]{64}$/);
		assert.notEqual(second, first);
		assert.equal(sentSecret(now.distributions.E1.config), second);
		assert.ok(!log().includes(first) && !log().includes(second));
		assert.ok(!rotated.stdout.includes(second));
		assert.deepEqual(spawnSync("ls", ["-A", temporary], { encoding: "utf8" }).stdout, "", "no file is left behind");

		for (const operation of ["update-function-configuration", "update-distribution"]) {
			change({ failWith: { operation, message: "Invalid type for parameter, value: INPUT" } });
			const failed = operate("rotate", ...target, "--execute");
			assert.equal(failed.status, 1);
			assert.match(failed.stderr, new RegExp(`^aws \\w+ ${operation} failed: AWS refused, with an error code this tool does not repeat\n$`));
			assert.doesNotMatch(failed.stderr + failed.stdout, /[0-9a-f]{64}/);
		}
		change({ failWith: { operation: "get-alias", message: "User: arn:aws:iam::123456789012:user/op may not: lambda:GetAlias on arn:aws:lambda:us-east-1:123456789012:function:x (123456789012)" } });
		const refused = operate("status", "--region", "us-east-1");
		assert.equal(refused.stderr, "aws lambda get-alias failed: AWS refused, with an error code this tool does not repeat\n");
		change({ failWith: { operation: "get-alias", message: "\nAn error occurred (AccessDeniedException) when calling the GetAlias operation: User: arn:aws:iam::123456789012:user/op\n" } });
		assert.equal(operate("status", "--region", "us-east-1").stderr, "aws lambda get-alias failed: AccessDeniedException\n");
		const value = read().versions.at(-1).environment.SAIRN_MCP_EDGE_SECRET;
		change({ failWith: { operation: "get-distribution", message: `An error occurred (${value}) when calling the GetDistribution operation` } });
		assert.equal(operate("withdraw", ...target, "--execute").stderr, "aws cloudfront get-distribution failed: AWS refused, with an error code this tool does not repeat\n");
		/** What AWS CLI 2 writes when an answer breaks off: the raw answer, with a secret no one has read yet. */
		change({ failWith: { operation: "get-distribution", status: 255, message: `\naws: [ERROR]: Unable to parse response (no element found: line 1, column 99), invalid XML received. Further retries may succeed:\nb'<HeaderValue>${value}</HeaderValue>'\n` } });
		for (const command of ["withdraw", "rotate", "reopen"]) {
			const broken = operate(command, ...target, "--execute");
			assert.equal(broken.status, 1);
			assert.equal(broken.stderr, "aws cloudfront get-distribution failed: no answer that could be read\n");
			assert.doesNotMatch(broken.stdout, /[0-9a-f]{20}/);
		}
		change({ failWith: undefined, garble: "get-function-configuration" });
		const garbled = operate("rotate", ...target, "--execute");
		assert.equal(garbled.status, 1);
		assert.match(garbled.stderr, /an answer that could not be read\n$/);
		assert.doesNotMatch(garbled.stderr + garbled.stdout, /[0-9a-f]{20}/);

		const used = log();
		change({ garble: undefined, cliHistory: "enabled\n" });
		assert.match(operate("rotate", ...target, "--execute").stderr, /cli_history/);
		change({ cliHistory: undefined, identity: "arn:aws:iam::0:root" });
		const root = operate("rotate", ...target, "--execute");
		assert.match(root.stderr, /^refusing to run as the account root\n$/);
		assert.doesNotMatch(log().slice(used.length), /update-|publish-|put-/);
	});
});

const hasAwsCli = /^aws-cli\/2/.test(spawnSync("aws", ["--version"], { encoding: "utf8" }).stdout ?? "");

/** The installed AWS CLI against a server on this machine, with a home directory and credentials of its own. */
test("the real AWS CLI: an answer that breaks off is not repeated", { skip: hasAwsCli ? false : "AWS CLI 2 is not installed" }, async () => {
	const directory = mkdtempSync(join(tmpdir(), "remote-mcp-real-cli-"));
	const secret = "5".repeat(64);
	writeFileSync(join(directory, "config"), "[profile test]\nregion = us-east-1\n");
	writeFileSync(join(directory, "credentials"), "[test]\naws_access_key_id = example\naws_secret_access_key = example\n");
	const identity = "<GetCallerIdentityResponse xmlns='https://sts.amazonaws.com/doc/2011-06-15/'><GetCallerIdentityResult><Arn>user/example</Arn></GetCallerIdentityResult></GetCallerIdentityResponse>";
	const broken = `<?xml version="1.0"?><Distribution><Id>E1</Id><HeaderValue>${secret}</HeaderValue><Origins>`;
	const program = `
		const server = require("node:http").createServer((request, response) => {
			request.resume();
			response.setHeader("content-type", "text/xml");
			response.end(request.url.includes("/distribution/") ? ${JSON.stringify(broken)} : ${JSON.stringify(identity)});
		});
		server.listen(0, "127.0.0.1", () => console.log(server.address().port));`;
	const server = spawn(process.execPath, ["-e", program], { stdio: ["ignore", "pipe", "inherit"] });
	try {
		const [port] = await once(server.stdout, "data");
		const env = {
			PATH: process.env.PATH,
			HOME: directory,
			AWS_CONFIG_FILE: join(directory, "config"),
			AWS_SHARED_CREDENTIALS_FILE: join(directory, "credentials"),
			AWS_EC2_METADATA_DISABLED: "true",
			AWS_MAX_ATTEMPTS: "1",
			AWS_ENDPOINT_URL: `http://127.0.0.1:${String(port).trim()}`,
		};
		const target = ["--region", "us-east-1", "--profile", "test"];
		const raw = spawnSync("aws", ["cloudfront", "get-distribution", "--id", "E1", ...target], { encoding: "utf8", env });
		assert.ok(raw.stderr.includes(secret), "the CLI itself repeats the answer, which is what this test is about");
		const { status, stdout, stderr } = spawnSync(process.execPath, [resolve(HERE, "operate.mjs"), "withdraw", ...target, "--distribution-id", "E1", "--execute"], { encoding: "utf8", env });
		assert.deepEqual([status, stdout, stderr], [1, "", "aws cloudfront get-distribution failed: no answer that could be read\n"]);
	} finally {
		server.kill();
		rmSync(directory, { recursive: true });
	}
});

/** After a first request whose answer got lost the CLI asks again, and what it reports is the answer to the second. */
test("the real AWS CLI: a refusal counts as nothing written only when it was asked once", { skip: hasAwsCli ? false : "AWS CLI 2 is not installed" }, async () => {
	const operation = "PUT /2017-10-31/functions/sairn-remote-mcp/concurrency";
	const refused = { status: 400, body: JSON.stringify({ __type: "InvalidParameterValueException", message: "x" }) };
	for (const [options, asked, isRefused] of [[undefined, 2, true], [{ once: true }, 1, false]]) {
		await withAwsCli(
			{ [operation]: [{ isLost: true }, refused] },
			async ({ env, read }) => {
				const aws = createAwsCli({ profile: "test", region: "us-east-1", env });
				assert.throws(
					() => aws(["lambda", "put-function-concurrency", "--function-name", "sairn-remote-mcp", "--reserved-concurrent-executions", "100"], options),
					(error) => hasRefused(error) === isRefused,
				);
				assert.equal(read().length, asked);
			},
			{ attempts: 3 },
		);
	}
	const world = await openWith(20);
	await world.run("reopen");
	assert.deepEqual(world.calls.filter(({ name }) => name === "lambda put-function-concurrency").map(({ isAskedOnce }) => isAskedOnce), [true]);
});

test("started through a symbolic link the tool still runs", () => {
	const directory = mkdtempSync(join(tmpdir(), "remote-mcp-link-"));
	try {
		for (const file of ["operate.mjs", "plan.mjs"]) {
			symlinkSync(resolve(HERE, file), join(directory, file));
			assert.notEqual(spawnSync(process.execPath, [join(directory, file), "unknown"]).status, 0, file);
		}
	} finally {
		rmSync(directory, { recursive: true });
	}
});
