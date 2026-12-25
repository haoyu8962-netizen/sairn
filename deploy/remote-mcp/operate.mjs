#!/usr/bin/env node
// Runs the steps of the remote MCP address that touch the edge secret (ADR 0068): creating the function and the
// distribution, shipping code, rolling back, rotating, stopping, reopening and withdrawing.
//
// Nobody ever sees or types the secret. This process generates it, gives it to the function and to the distribution,
// and otherwise reads it back from AWS into memory. It goes to the AWS CLI through a pipe, never in an argument, a file
// or the environment, and everything printed passes `redact`. The same holds for the source of mainnet (ADR 0071), which
// the operator types at a prompt that shows nothing. Without `--execute` a command only says what it would do
// and contacts nothing; `status` reads and changes nothing. An authorized operator runs this, one approval per command.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { resolveAwsProfile } from "../cloudfront/deploy.mjs";
import {
	ALLOWED_ORIGINS_VARIABLE,
	createDistributionConfig,
	EDGE_SECRET,
	EDGE_SECRET_VARIABLE,
	INFO_TOKEN_VARIABLE,
	INFO_URL_VARIABLE,
	FUNCTION_ALIAS,
	FUNCTION_NAME,
	FUNCTION_SETTINGS,
	isAllowedOrigins,
	isInfoSource,
	LOG_GROUP,
	ORIGIN_ID,
	readApexDomain,
	REPOSITORY_ROOT,
	requireRateLimit,
	SECRET_VARIABLES,
	sentSecret,
	toLive,
	toStaged,
	VARIABLES,
	withSentSecret,
	ZIP,
} from "./config.mjs";

const VALUE_OPTIONS = {
	"--region": "region",
	"--profile": "profile",
	"--distribution-id": "distributionId",
	"--to": "to",
	"--allowed-origins": "allowedOrigins",
	"--certificate-arn": "certificateArn",
	"--role-arn": "roleArn",
	"--origin-request-policy-id": "originRequestPolicyId",
	"--info-source": "infoSource",
};

/** `does` is what `--execute` does, in order; without it a command prints this and nothing else. */
export const COMMANDS = Object.freeze({
	status: {
		required: ["--region"],
		optional: ["--distribution-id"],
		readOnly: true,
		does: ["Reads the live version, the latest versions, the concurrency and the distribution; prints no value, number or ARN of the account."],
	},
	"create-function": {
		required: ["--region", "--role-arn"],
		optional: ["--allowed-origins"],
		does: [
			"Bundles and scans the package from a clean worktree and generates the edge secret.",
			`Creates the function unless it exists, stops it, publishes a version, checks it and creates the alias ${FUNCTION_ALIAS}. The address stays stopped until reopen.`,
			"Refuses when the alias exists (use update), and before any change when the function has another role or settings added by hand.",
		],
	},
	"create-distribution": {
		required: ["--region", "--origin-request-policy-id"],
		optional: [],
		does: ["Creates the distribution disabled and without a domain name; it sends the secret the live version accepts. Prints its ID."],
	},
	enable: {
		required: ["--region", "--distribution-id", "--certificate-arn"],
		optional: [],
		does: ["Enables the distribution on its domain name with the certificate. Refuses without a web ACL; it cannot tell whether that ACL holds the rate rule. A stopped function stays stopped."],
	},
	update: {
		required: ["--region", "--distribution-id"],
		optional: ["--allowed-origins"],
		does: [
			"Bundles and scans the package from a clean worktree.",
			"Publishes it with the settings live has now (--allowed-origins replaces the allowed origins), checks the version, moves the alias.",
			"Asks /healthz; when it does not answer 200 the alias goes back to the version it named before.",
		],
	},
	"roll-back": {
		required: ["--region", "--distribution-id", "--to"],
		optional: [],
		does: [
			"Takes the code of version --to and publishes it again with the settings live has now; an old version's own environment is never used.",
			"Then as update.",
		],
	},
	configure: {
		required: ["--region", "--distribution-id", "--info-source"],
		optional: [],
		does: [
			"--info-source own: asks for the address and the token of a source for mainnet, shows neither, and refuses one that does not answer or is a minute behind (ADR 0071).",
			"--info-source official: takes that source out again. This is the way back when it fails; nothing falls back by itself.",
			"Publishes the code live runs with the changed setting, then as update. The checked-out commit is not shipped.",
		],
	},
	rotate: {
		required: ["--region", "--distribution-id"],
		optional: [],
		does: [
			"Generates a new edge secret and publishes the code live runs with it. Only the new value is accepted once the alias names that version.",
			"Makes the distribution send the new value, waits until it is deployed and compares both sides. Until then the address refuses requests (a few minutes).",
			"Broken off at any point: run it again. It starts over with another new value.",
		],
	},
	stop: {
		required: ["--region"],
		optional: [],
		does: [
			"Sets the reserved concurrency to 0: Lambda refuses new requests with 429; a request already running ends by itself.",
			"Marks the alias first, so that a command running elsewhere cannot move it afterwards, and a reopen running elsewhere stops the address again when it compares.",
			"A reopen killed between its write and that comparison leaves the address open: when one may be running, let it end and run stop again.",
			"Every command but reopen leaves the address stopped.",
		],
	},
	reopen: {
		required: ["--region", "--distribution-id"],
		optional: [],
		does: [
			`Opens the address, also the first time: reserves ${FUNCTION_SETTINGS.reservedConcurrency} concurrent executions and asks /healthz; when it does not answer 200, or somebody runs stop meanwhile, an address that was stopped is stopped again.`,
			`An address that is open already stays open: with another number reserved it gets ${FUNCTION_SETTINGS.reservedConcurrency}, or keeps its own when AWS refuses.`,
			"Broken off: run stop, then reopen.",
			"Refuses while the distribution is not enabled on its domain name, not deployed, without a web ACL, or does not send the secret the live version accepts.",
			"After a leak run rotate first: reopen cannot know that a value leaked.",
		],
	},
	withdraw: {
		required: ["--region", "--distribution-id"],
		optional: [],
		does: ["Stops the function, disables the distribution, takes the domain name off it and stops the function again. To come back: enable, the DNS record, reopen."],
	},
});

export function readArgs(argv) {
	const [command, ...rest] = argv;
	if (!Object.hasOwn(COMMANDS, command ?? "")) throw new Error(usage());
	const { required, optional } = COMMANDS[command];
	const allowed = new Set([...required, ...optional, "--profile"]);
	const options = { command, execute: false };
	for (let index = 0; index < rest.length; index += 1) {
		const flag = rest[index];
		if (flag === "--execute") {
			options.execute = true;
			continue;
		}
		if (!allowed.has(flag)) throw new Error(`${command} does not take this option; it takes ${[...allowed, "--execute"].join(", ")}`);
		const key = VALUE_OPTIONS[flag];
		const value = rest[++index];
		if (Object.hasOwn(options, key)) throw new Error(`${flag} is given twice`);
		if (value === undefined || value.startsWith("--") || (value === "" && flag !== "--allowed-origins")) throw new Error(`${flag} requires a value`);
		options[key] = value;
	}
	for (const flag of required) if (!Object.hasOwn(options, VALUE_OPTIONS[flag])) throw new Error(`${command} requires ${flag}`);
	if (options.to !== undefined && !/^[1-9][0-9]*$/.test(options.to)) throw new Error("--to must be a version number");
	if (options.allowedOrigins !== undefined && !isAllowedOrigins(options.allowedOrigins)) {
		throw new Error("--allowed-origins must be https origins separated by commas, or empty for none");
	}
	if (options.infoSource !== undefined && !["official", "own"].includes(options.infoSource)) throw new Error("--info-source must be official or own");
	if (options.roleArn !== undefined && !/^arn:aws:iam::[0-9]+:role\//.test(options.roleArn)) throw new Error("--role-arn must be the ARN of an IAM role");
	return options;
}

function usage() {
	const lines = Object.entries(COMMANDS).map(([name, { required, optional }]) =>
		["  ", name, ...required.map((flag) => ` ${flag} <value>`), ...optional.map((flag) => ` [${flag} <value>]`)].join(""),
	);
	return ["usage: node deploy/remote-mcp/operate.mjs <command> [--profile <name>] [--execute]", ...lines].join("\n");
}

/** Asks at the terminal without showing what is typed; the answer goes nowhere but back to the caller. */
export async function askHidden(question, { input = process.stdin, output = process.stderr } = {}) {
	if (!input.isTTY) throw new Error("this needs a terminal: the address and the token are typed, never passed on");
	const reader = createInterface({ input, output, terminal: true });
	output.write(question);
	/** readline writes what is typed itself; from here on it writes nothing. */
	reader._writeToOutput = () => {};
	try {
		return await new Promise((resolve, reject) => {
			reader.once("line", (line) => resolve(line.trim()));
			reader.once("close", () => reject(new Error("nothing was entered, so nothing was changed")));
		});
	} finally {
		reader.close();
		output.write("\n");
	}
}

/** How far the clock of a source is behind this computer's, in seconds; every way it can fail says no more than that. */
async function askSource({ url, token }) {
	try {
		const response = await fetch(url, {
			method: "POST",
			headers: { "content-type": "application/json", ...(token ? { "x-token": token } : {}) },
			body: JSON.stringify({ type: "exchangeStatus" }),
			redirect: "error",
			signal: AbortSignal.timeout(10_000),
		});
		const { time } = await response.json();
		if (response.ok && Number.isFinite(time)) return Math.round((Date.now() - time) / 1000);
	} catch {
		/** The reason can quote the address. */
	}
	return null;
}

/**
 * Every secret this process generated or read, so that nothing it prints can contain one. ARNs and account numbers,
 * which the AWS CLI repeats in its refusals, are masked as well.
 */
export function createRedactor() {
	const secrets = new Set();
	return {
		learn(value) {
			if (typeof value === "string" && value !== "") secrets.add(value);
			return value;
		},
		redact(text) {
			let result = String(text);
			for (const secret of secrets) result = result.replaceAll(secret, "<secret>");
			return result.replace(/\barn:aws[a-z-]*:[^\s"',]+/g, "<arn>").replace(/\b[0-9]{12}\b/g, "<account>");
		},
	};
}

/** The error codes that may be repeated. Everything else a failing AWS CLI writes can quote the secret. */
const AWS_ERROR_CODES = new Set([
	...["AccessDenied", "AccessDeniedException", "ExpiredToken", "ExpiredTokenException", "InvalidClientTokenId", "SignatureDoesNotMatch", "InvalidSignatureException", "UnrecognizedClientException"],
	...["Throttling", "ThrottlingException", "TooManyRequestsException", "InternalError", "ServiceException", "ServiceUnavailable"],
	...["ResourceNotFoundException", "ResourceConflictException", "PreconditionFailedException", "InvalidParameterValueException", "CodeStorageExceededException", "CodeVerificationFailedException"],
	...["NoSuchDistribution", "NoSuchOriginRequestPolicy", "DistributionAlreadyExists", "TooManyDistributions", "PreconditionFailed", "InvalidIfMatchVersion", "IllegalUpdate", "InvalidArgument", "InvalidOrigin"],
	...["InvalidViewerCertificate", "CNAMEAlreadyExists", "InvalidWebACLId", "MissingBody"],
	...["ValidationError", "NotFound", "NotFoundException", "ParameterNotFound", "WAFOptimisticLockException", "WAFInvalidParameterException", "WAFNonexistentItemException", "WAFUnavailableEntityException", "WAFLimitsExceededException"],
]);

/** With these AWS does not say whether it wrote. Any other code is a refusal: it wrote nothing. */
const UNCLEAR_CODES = new Set(["InternalError", "ServiceException", "ServiceUnavailable"]);
export const hasRefused = (error) => error instanceof AwsError && error.code !== undefined && !UNCLEAR_CODES.has(error.code);

/** What the AWS CLI's own exit codes mean. */
const AWS_EXIT_REASONS = {
	252: "the AWS CLI did not accept the command",
	253: "the AWS CLI has no usable configuration or credentials for this profile",
	254: "AWS refused, with an error code this tool does not repeat",
};

export class AwsError extends Error {
	constructor(message, code) {
		super(message);
		this.code = code;
	}
}

/**
 * The AWS CLI: `input` is what `file:///dev/stdin` in `args` reads, for one parameter that holds a secret. The CLI reads
 * that name twice when it is given to --cli-input-json and then finds nothing, so a whole request goes as `body`: a file
 * only this user can read, deleted as soon as the CLI has ended. No secret may be in a body. `input` goes through `cat`,
 * because Node gives a child a socket as its standard input, which cannot be opened by name. Answers are parsed and
 * returned, never printed. Nor is what the CLI writes when it fails: it can quote its input, and an answer it cannot
 * parse in full, including a secret this process has not read yet. Only a known error code, or the meaning of the exit
 * code, is repeated.
 *
 * The CLI asks again by itself when an answer gets lost, and then reports only the last one. `once` turns that off for a
 * write whose refusal is taken to mean that nothing was written: a refusal of the second request says nothing about the
 * first.
 */
export function createAwsCli({ profile, region, env = process.env }) {
	const childEnv = { ...env, AWS_PAGER: "", AWS_CLI_AUTO_PROMPT: "off" };
	const common = ["--profile", profile, "--region", region, "--output", "json"];
	const options = (input, once = false) => ({ encoding: "utf8", env: once ? { ...childEnv, AWS_MAX_ATTEMPTS: "1" } : childEnv, maxBuffer: 16 * 1024 * 1024, ...(input === undefined ? { stdio: ["ignore", "pipe", "pipe"] } : { input }) });
	const history = spawnSync("aws", ["configure", "get", "cli_history", "--profile", profile], options());
	if (history.error) throw new Error("the AWS CLI could not be started");
	if (history.stdout.trim() === "enabled") {
		throw new Error("the AWS CLI keeps a history of its requests (cli_history = enabled), which would store the secret: turn it off first");
	}
	const run = (full, input, once) =>
		input === undefined ? spawnSync("aws", full, options(undefined, once)) : spawnSync("/bin/sh", ["-c", 'cat | aws "$@"', "aws", ...full], options(JSON.stringify(input), once));
	function runWithBody(full, body, once) {
		const directory = mkdtempSync(join(tmpdir(), "aws-request-"));
		try {
			const file = join(directory, "body.json");
			writeFileSync(file, JSON.stringify(body), { mode: 0o600 });
			return run([...full, "--cli-input-json", `file://${file}`], undefined, once);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	}
	return (args, { input, body, once } = {}) => {
		const full = [...args, ...common];
		const result = body === undefined ? run(full, input, once) : runWithBody(full, body, once);
		const name = args.slice(0, args[1] === "wait" ? 3 : 2).join(" ");
		if (result.error || result.status !== 0) {
			const found = /An error occurred \((\w+)\) when calling/.exec(result.stderr ?? "")?.[1];
			const code = AWS_ERROR_CODES.has(found) ? found : undefined;
			throw new AwsError(`aws ${name} failed: ${code ?? AWS_EXIT_REASONS[result.status] ?? "no answer that could be read"}`, code);
		}
		if (result.stdout.trim() === "") return null;
		try {
			return JSON.parse(result.stdout);
		} catch {
			throw new AwsError(`aws ${name} gave an answer that could not be read`);
		}
	};
}

function sha256Base64(bytes) {
	return createHash("sha256").update(bytes).digest("base64");
}

/** Bundles the checked-out commit; a change that is not committed would ship code no commit describes. */
function bundleCheckout() {
	const git = (...args) => execFileSync("git", ["-C", REPOSITORY_ROOT, ...args], { encoding: "utf8" }).trim();
	if (git("status", "--porcelain") !== "") throw new Error("the worktree has uncommitted or untracked files: ship a clean checkout of one commit");
	execFileSync("pnpm", ["--dir", REPOSITORY_ROOT, "install", "--frozen-lockfile"], { stdio: ["ignore", "ignore", "inherit"] });
	execFileSync("pnpm", ["--dir", REPOSITORY_ROOT, "--filter", "@sairn/remote-mcp", "bundle"], { stdio: ["ignore", "inherit", "inherit"] });
	return { commit: git("rev-parse", "HEAD"), code: readFileSync(join(REPOSITORY_ROOT, ZIP)) };
}

async function download(url) {
	try {
		const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
		if (response.ok) return Buffer.from(await response.arrayBuffer());
	} catch {
		/** The reason can quote the address, which is signed. */
	}
	throw new Error("the version's code could not be downloaded; nothing was changed");
}

async function askHealth(host) {
	try {
		const response = await fetch(`https://${host}/healthz`, { redirect: "error", signal: AbortSignal.timeout(10_000) });
		return response.status;
	} catch {
		return "no answer";
	}
}

/** Versions from before ADR 0071 ignore the source without an error, so a version says that its code knows it. */
const KNOWS_SOURCE = "source=yes";
const describeCommit = (commit) => `commit=${commit} ${KNOWS_SOURCE}`;

export function createOperator({
	aws,
	learn,
	say,
	host = `mcp.${readApexDomain()}`,
	bundle = bundleCheckout,
	fetchCode = download,
	health = askHealth,
	ask = askHidden,
	source = askSource,
	pause = (ms) => new Promise((done) => setTimeout(done, ms)),
	generateSecret = () => randomBytes(32).toString("hex"),
}) {
	const fn = ["--function-name", FUNCTION_NAME];
	const newSecret = () => learn(generateSecret());

	function learnSecrets(variables = {}) {
		for (const name of SECRET_VARIABLES) learn(variables[name]);
	}

	function readVersion(qualifier) {
		const version = aws(["lambda", "get-function-configuration", ...fn, "--qualifier", qualifier]);
		const variables = version.Environment?.Variables ?? {};
		learnSecrets(variables);
		return { version: version.Version, sha256: version.CodeSha256, description: version.Description ?? "", variables, role: version.Role, added: addedSettings(version), changed: changedSettings(version) };
	}

	/**
	 * Settings this tool does not write. Lambda keeps what an update does not mention, so a layer or a network somebody
	 * added to `$LATEST` by hand would be published with the next version, beside the secret.
	 */
	function addedSettings(version) {
		return [
			...(version.Layers?.length ? ["Layers"] : []),
			...(version.FileSystemConfigs?.length ? ["FileSystemConfigs"] : []),
			...(version.VpcConfig?.VpcId ? ["VpcConfig"] : []),
			...(version.DeadLetterConfig?.TargetArn ? ["DeadLetterConfig"] : []),
		];
	}

	/** Settings this tool writes that hold something else. */
	function changedSettings(version) {
		const s = FUNCTION_SETTINGS;
		const wanted = { Runtime: s.runtime, Handler: s.handler, MemorySize: s.memoryMb, Timeout: s.timeoutSeconds };
		return [
			...Object.keys(wanted).filter((name) => version[name] !== wanted[name]),
			...(version.Architectures?.join() === s.architecture ? [] : ["Architectures"]),
			...(version.LoggingConfig?.LogGroup === LOG_GROUP ? [] : ["LoggingConfig"]),
		];
	}

	function requireOwnSettings(name, names, outcome) {
		if (names.length === 0) return;
		throw new Error(`${name} has settings this tool does not write (${names.join(", ")}): set them back on the function by hand, then run this again; ${outcome}`);
	}

	function unlessMissing(read) {
		try {
			return read();
		} catch (error) {
			if (error instanceof AwsError && error.code === "ResourceNotFoundException") return null;
			throw error;
		}
	}

	function functionUrlHost() {
		return new URL(aws(["lambda", "get-function-url-config", ...fn, "--qualifier", FUNCTION_ALIAS]).FunctionUrl).hostname;
	}

	/**
	 * Reads the distribution and refuses any other than this address's own: the terminal's above all, and a copy, which
	 * has the same origin but not the reference this tool created the distribution with.
	 */
	function readDistribution(id) {
		const answer = aws(["cloudfront", "get-distribution", "--id", id]);
		const config = answer.Distribution.DistributionConfig;
		const origins = config.Origins?.Items ?? [];
		const own = config.CallerReference === FUNCTION_NAME && origins.length === 1 && origins[0].Id === ORIGIN_ID && origins[0].DomainName === functionUrlHost();
		if (!own) throw new Error("--distribution-id is not the distribution of the remote MCP address; nothing was changed");
		if (config.Enabled && (config.Aliases?.Items ?? []).join() !== host) {
			throw new Error(`the distribution is enabled but not on ${host} alone: set its domain names back by hand; nothing was changed`);
		}
		return { id, etag: answer.ETag, deployed: answer.Distribution.Status === "Deployed", config, sent: learn(sentSecret(config)) };
	}

	/** The reserved concurrency: 0 when stopped, null when none is reserved. */
	function readConcurrency() {
		return aws(["lambda", "get-function-concurrency", ...fn])?.ReservedConcurrentExecutions ?? null;
	}

	function readAlias() {
		return aws(["lambda", "get-alias", ...fn, "--name", FUNCTION_ALIAS]);
	}

	/** The version the alias names, with the alias's revision: moving the alias later fails if anybody touched it since. */
	function readLive() {
		const alias = readAlias();
		return { ...readVersion(alias.FunctionVersion), revision: alias.RevisionId };
	}

	function readState(id) {
		const live = readLive();
		const distribution = readDistribution(id);
		const secret = live.variables[EDGE_SECRET_VARIABLE];
		const concurrency = readConcurrency();
		return { live, distribution, concurrency, stopped: concurrency === 0, sameSecret: EDGE_SECRET.test(secret ?? "") && secret === distribution.sent };
	}

	function requireSettled({ sameSecret, distribution }) {
		if (!sameSecret) throw new Error("the distribution does not send the value the live version accepts, so the address refuses every request: run rotate (again)");
		if (!distribution.deployed) throw new Error("the distribution is still being deployed: wait until status says deployed, then run this again");
	}

	function reserve(count, options) {
		aws(["lambda", "put-function-concurrency", ...fn, "--reserved-concurrent-executions", String(count)], options);
	}

	/**
	 * Stops the function while another process may be in the middle of a command. Writing the alias gives it a new
	 * revision, so that a command which read the old one can no longer move it, and reopen, which compares the revision
	 * before and after it reserves the concurrency, stops the function itself. The second round covers a command that
	 * began between the first mark and the first 0. Lambda has no conditional write for the concurrency, so a reopen
	 * that is killed between its write and its second comparison leaves the function open.
	 */
	function stopFunction() {
		let unmarked = false;
		for (const round of [1, 2]) {
			try {
				aws(["lambda", "update-alias", ...fn, "--name", FUNCTION_ALIAS, "--description", `last stop ${new Date().toISOString()} ${round}`]);
			} catch (error) {
				if (!(error instanceof AwsError)) throw error;
				unmarked ||= error.code !== "ResourceNotFoundException";
			}
			reserve(0);
		}
		say("Stopped: the reserved concurrency is 0, so Lambda refuses new requests with 429.");
		if (unmarked) say("The alias could not be marked: if another command is running, wait for it to end and run stop again.");
	}

	/** What the address has now, for a message; it can have been stopped by somebody else since this command began. */
	function describeShare() {
		try {
			const now = readConcurrency();
			if (now === 0) return ", and the address is stopped";
			return `, and the address serves with ${now === null ? "the account's shared capacity" : `${now} concurrent executions`}`;
		} catch (error) {
			if (!(error instanceof AwsError)) throw error;
			return ": look at status";
		}
	}

	/** Ends a command that opened the address and may not leave it open. */
	function stopAgain(problem, advice = "look at status, then run reopen") {
		try {
			reserve(0);
		} catch (error) {
			if (!(error instanceof AwsError)) throw error;
			throw new Error(`${problem}, and the address could not be stopped, so it may be open: run stop`);
		}
		throw new Error(`${problem}, so the address is STOPPED now: ${advice}`);
	}

	/**
	 * Reserves the concurrency if nothing changed since `state` was read, and takes it back if something did meanwhile.
	 * What AWS refuses leaves the address as it was. When the new number was or may have been written and cannot be
	 * compared, an address that was serving gets its old number back; only when that cannot be told either is it stopped,
	 * because somebody may have stopped it. Every way that ends stopped says so.
	 */
	async function openFunction(distributionId, state) {
		const reason = "somebody stopped the address or changed it since this command began";
		const isChanged = async () => {
			for (let attempt = 1; ; attempt += 1) {
				try {
					const now = readState(distributionId);
					return now.live.revision !== state.live.revision || now.distribution.etag !== state.distribution.etag;
				} catch (error) {
					if (!(error instanceof AwsError) || attempt === 3) throw error;
					await pause(1_000);
				}
			}
		};
		/** `kept`: written and nobody else changed anything. Whoever stops the address later writes their 0 later. */
		const attempt = async (count, options) => {
			let isWritten = false;
			try {
				reserve(count, options);
				isWritten = true;
				return (await isChanged()) ? { problem: reason, isWritten } : { kept: true };
			} catch (error) {
				if (!(error instanceof AwsError)) throw error;
				return { problem: error.message, isWritten: isWritten || !hasRefused(error) };
			}
		};
		if (await isChanged()) throw new Error(`${reason}, so nothing was opened: look at status before reopening`);
		const { concurrency: before } = state;
		const opened = await attempt(FUNCTION_SETTINGS.reservedConcurrency, { once: true });
		if (opened.kept) return;
		if (!opened.isWritten) throw new Error(`${opened.problem}; this command changed nothing${describeShare()}`);
		let { problem } = opened;
		if (before > 0 && problem !== reason) {
			const restored = await attempt(before);
			if (restored.kept) throw new Error(`${problem}; the address serves with ${before} concurrent executions, as before`);
			problem = restored.problem;
		}
		stopAgain(problem);
	}

	function waitForUpdate() {
		aws(["lambda", "wait", "function-updated-v2", ...fn]);
	}

	/** The environment of the next version: the live one's with `changes`; an empty value takes a setting out. */
	function environment(variables, changes, description) {
		const unknown = Object.keys(variables).filter((name) => !VARIABLES.includes(name));
		if (unknown.length > 0) {
			throw new Error(`the live version has settings this tool does not know (${unknown.join(", ")}): use the tool of the commit that wrote them; nothing was changed`);
		}
		const merged = { ...variables, ...changes };
		if (merged[INFO_URL_VARIABLE] && !description.includes(KNOWS_SOURCE)) {
			throw new Error("that version's code does not know a source of our own and would read the official interface without a word: run update first, or configure --info-source official; nothing was changed");
		}
		return Object.fromEntries(VARIABLES.filter((name) => merged[name]).map((name) => [name, merged[name]]));
	}

	/**
	 * Writes the code, the settings and the whole environment, publishes them as a version and reads that version back.
	 * `$LATEST` holds whatever the last run, or a person, left there: what this does not write is checked instead.
	 */
	function publish({ code, description, variables, role }) {
		const s = FUNCTION_SETTINGS;
		const latest = readVersion("$LATEST");
		requireOwnSettings("the function", [...latest.added, ...(latest.role === role ? [] : ["Role"])], "nothing was changed");
		const directory = mkdtempSync(join(tmpdir(), "remote-mcp-"));
		try {
			const zip = join(directory, "code.zip");
			writeFileSync(zip, code);
			try {
				waitForUpdate();
			} catch (error) {
				/** An earlier update that failed stays failed until the next one; one still running refuses the next itself. */
				if (!(error instanceof AwsError)) throw error;
			}
			aws(["lambda", "update-function-code", ...fn, "--architectures", s.architecture, "--zip-file", `fileb://${zip}`]);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
		waitForUpdate();
		const settings = ["--runtime", s.runtime, "--handler", s.handler, "--memory-size", String(s.memoryMb), "--timeout", String(s.timeoutSeconds), "--logging-config", `LogGroup=${LOG_GROUP}`];
		aws(["lambda", "update-function-configuration", ...fn, ...settings, "--environment", "file:///dev/stdin"], { input: { Variables: variables } });
		waitForUpdate();
		const sha256 = sha256Base64(code);
		const { Version: version } = aws(["lambda", "publish-version", ...fn, "--code-sha256", sha256, "--description", description]);
		aws(["lambda", "wait", "published-version-active", ...fn, "--qualifier", version]);
		const published = readVersion(version);
		const names = Object.keys(variables);
		const sameVariables = Object.keys(published.variables).length === names.length && names.every((name) => published.variables[name] === variables[name]);
		if (published.version !== version || published.sha256 !== sha256 || !sameVariables) {
			throw new Error(`version ${version} does not hold what was sent (somebody else changed the function?); the alias was not moved`);
		}
		requireOwnSettings(`version ${version}`, [...published.added, ...published.changed, ...(published.role === role ? [] : ["Role"])], "the alias was not moved");
		say(`Published version ${version} (${description}) and checked its code and environment.`);
		return version;
	}

	/** Moves the alias from the state that was read, and takes every request: no share stays with another version. */
	function pointAlias(version, revision) {
		try {
			const alias = aws(["lambda", "update-alias", ...fn, "--name", FUNCTION_ALIAS, "--function-version", version, "--routing-config", "AdditionalVersionWeights={}", "--revision-id", revision]);
			say(`The alias ${FUNCTION_ALIAS} names version ${version}.`);
			return alias.RevisionId;
		} catch (error) {
			if (error.code !== "PreconditionFailedException") throw error;
			throw new Error(`somebody moved the alias or stopped the address since this command began, so the alias was not pointed at version ${version}: look at status before running anything else`);
		}
	}

	/** null when the address cannot answer by design; otherwise whether /healthz came to answer 200. */
	async function isHealthy({ enabled, stopped }) {
		const skip = (reason) => {
			say(`Not checked through the address: ${reason}.`);
			return null;
		};
		if (!enabled) return skip("the distribution is disabled");
		if (stopped) return skip("the function is stopped");
		let status;
		for (let attempt = 1; attempt <= 5; attempt += 1) {
			if (attempt > 1) await pause(3_000);
			status = await health(host);
			if (status === 200) {
				say("/healthz answers 200.");
				return true;
			}
		}
		if (readConcurrency() === 0) return skip("somebody stopped the function meanwhile");
		say(`/healthz does not answer 200 (last: ${status}).`);
		return false;
	}

	/** New code for an address whose secret does not change; the version before holds the same secret and can come back. */
	async function ship(state, { code, description, changes = {} }) {
		const { live, distribution, stopped } = state;
		const version = publish({ code, description, variables: environment(live.variables, changes, description), role: live.role });
		const revision = pointAlias(version, live.revision);
		if ((await isHealthy({ enabled: distribution.config.Enabled, stopped })) === false) {
			if (live.version === version) {
				throw new Error(`version ${version} was live already and does not answer: use roll-back --to an earlier version (status lists them) or stop`);
			}
			pointAlias(live.version, revision);
			throw new Error(`version ${version} did not answer, so the alias names version ${live.version} again; look at the function log`);
		}
	}

	async function codeOf({ version, sha256 }) {
		const { Code } = aws(["lambda", "get-function", ...fn, "--qualifier", version]);
		const code = await fetchCode(Code.Location);
		if (sha256Base64(code) !== sha256) throw new Error(`the downloaded code is not the code of version ${version}`);
		return code;
	}

	/** Writes over the distribution that was read when the command began, and over no other. */
	function updateDistribution({ id, etag }, config) {
		try {
			aws(["cloudfront", "update-distribution", "--id", id, "--if-match", etag, "--distribution-config", "file:///dev/stdin"], { input: config });
		} catch (error) {
			if (error.code !== "PreconditionFailed") throw error;
			throw new Error("somebody changed the distribution since this command began, so it was left as it is: look at status; if it says so, run rotate");
		}
		say("The distribution is updated; waiting until it is deployed (a few minutes).");
		aws(["cloudfront", "wait", "distribution-deployed", "--id", id]);
	}

	return {
		status({ distributionId }) {
			const live = unlessMissing(readLive);
			if (live === null) return say(`There is no function with an alias ${FUNCTION_ALIAS} yet.`);
			say(`Live: version ${live.version} (${live.description || "no description"}), allowed origins: ${live.variables[ALLOWED_ORIGINS_VARIABLE] ?? "none"}.`);
			const versions = aws(["lambda", "list-versions-by-function", ...fn]).Versions.filter(({ Version }) => Version !== "$LATEST");
			for (const { Environment } of versions) learnSecrets(Environment?.Variables);
			for (const { Version, Description } of versions.slice(-8)) say(`  version ${Version}: ${Description || "no description"}`);
			const hasSource = Boolean(live.variables[INFO_URL_VARIABLE]);
			say(`Mainnet is read from ${hasSource && live.description.includes(KNOWS_SOURCE) ? "a source of our own" : "the official interface"}.${hasSource && !live.description.includes(KNOWS_SOURCE) ? " A source is set, but this version does not know it: run update." : ""}`);
			const concurrency = readConcurrency();
			say(concurrency === 0 ? "Stopped: the reserved concurrency is 0." : `Not stopped: ${concurrency ?? "no"} concurrent executions are reserved.`);
			if (distributionId === undefined) return;
			const { distribution, sameSecret } = readState(distributionId);
			const { config } = distribution;
			say(`Distribution: ${config.Enabled ? `enabled on ${(config.Aliases?.Items ?? []).join(", ") || "no domain name"}` : "disabled"}, ${distribution.deployed ? "deployed" : "still being deployed"}, web ACL ${config.WebACLId ? "attached" : "missing"}.`);
			say(sameSecret ? "The distribution sends the value the live version accepts." : "The distribution does not send the value the live version accepts: run rotate.");
		},

		async "create-function"({ roleArn, allowedOrigins = "" }) {
			if (unlessMissing(readLive) !== null) throw new Error(`the alias ${FUNCTION_ALIAS} exists: use update`);
			const { commit, code } = await bundle();
			const variables = environment({}, { [EDGE_SECRET_VARIABLE]: newSecret(), [ALLOWED_ORIGINS_VARIABLE]: allowedOrigins }, "");
			if (unlessMissing(() => readVersion("$LATEST")) === null) {
				const s = FUNCTION_SETTINGS;
				const directory = mkdtempSync(join(tmpdir(), "remote-mcp-"));
				try {
					const zip = join(directory, "code.zip");
					writeFileSync(zip, code);
					aws(["lambda", "create-function", ...fn, "--role", roleArn, "--runtime", s.runtime, "--handler", s.handler, "--architectures", s.architecture, "--zip-file", `fileb://${zip}`]);
				} finally {
					rmSync(directory, { recursive: true, force: true });
				}
				aws(["lambda", "wait", "function-active-v2", ...fn]);
			}
			const version = publish({ code, description: describeCommit(commit), variables, role: roleArn });
			reserve(0);
			aws(["lambda", "create-alias", ...fn, "--name", FUNCTION_ALIAS, "--function-version", version]);
			say(`The alias ${FUNCTION_ALIAS} names version ${version}. The function is stopped until reopen.`);
		},

		"create-distribution"({ originRequestPolicyId }) {
			const edgeSecret = readLive().variables[EDGE_SECRET_VARIABLE];
			const config = createDistributionConfig({ functionUrlDomain: functionUrlHost(), originRequestPolicyId, edgeSecret });
			const { Distribution } = aws(["cloudfront", "create-distribution", "--distribution-config", "file:///dev/stdin"], { input: config });
			say(`Created distribution ${Distribution.Id}, disabled.`);
		},

		enable({ distributionId, certificateArn }) {
			const state = readState(distributionId);
			requireSettled(state);
			updateDistribution(state.distribution, toLive(state.distribution.config, { host, certificateArn }));
			say(`The distribution is enabled on ${host}.${state.stopped ? " The function is stopped: run reopen." : ""}`);
		},

		async update({ distributionId, allowedOrigins }) {
			const { commit, code } = await bundle();
			const state = readState(distributionId);
			requireSettled(state);
			await ship(state, { code, description: describeCommit(commit), changes: allowedOrigins === undefined ? {} : { [ALLOWED_ORIGINS_VARIABLE]: allowedOrigins } });
		},

		async configure({ distributionId, infoSource }) {
			const changes = { [INFO_URL_VARIABLE]: "", [INFO_TOKEN_VARIABLE]: "" };
			if (infoSource === "own") {
				if (!readLive().description.includes(KNOWS_SOURCE)) throw new Error("the live version does not know a source of our own: run update first; nothing was changed");
				const url = learn(await ask("Address of the source (https, not shown): "));
				const token = learn(await ask("Its token for the header x-token, or Enter for none (not shown): "));
				if (!isInfoSource({ url, token })) throw new Error("that is no https address, or no token, the function would accept; nothing was changed");
				const behind = await source({ url, token });
				if (behind === null || Math.abs(behind) > 60) {
					throw new Error(`the source ${behind === null ? "does not answer" : `is ${behind} seconds behind`}, so nothing was changed`);
				}
				say(`The source answers; it is ${behind} seconds behind.`);
				Object.assign(changes, { [INFO_URL_VARIABLE]: url, [INFO_TOKEN_VARIABLE]: token });
			}
			const state = readState(distributionId);
			requireSettled(state);
			await ship(state, { code: await codeOf(state.live), description: state.live.description, changes });
			say(`Mainnet is read from ${infoSource === "own" ? "the source" : "the official interface"} now. /healthz does not ask it: call a tool on mainnet to see that it answers.`);
		},

		async "roll-back"({ distributionId, to }) {
			const state = readState(distributionId);
			requireSettled(state);
			const target = readVersion(to);
			await ship(state, { code: await codeOf(target), description: target.description });
		},

		async rotate({ distributionId }) {
			const { live, distribution, stopped } = readState(distributionId);
			const secret = newSecret();
			const code = await codeOf(live);
			const variables = environment(live.variables, { [EDGE_SECRET_VARIABLE]: secret }, live.description);
			const version = publish({ code, description: live.description, variables, role: live.role });
			pointAlias(version, live.revision);
			say("The live version accepts only the new value. The address refuses requests until the distribution sends it.");
			if (readAlias().FunctionVersion !== version) {
				throw new Error("another command moved the alias meanwhile, so the distribution was left to it: look at status; if it says so, run rotate");
			}
			updateDistribution(distribution, withSentSecret(distribution.config, secret));
			if (!readState(distributionId).sameSecret) throw new Error("another command changed the address meanwhile and the two sides hold different values: run rotate again");
			if ((await isHealthy({ enabled: distribution.config.Enabled, stopped })) === false) {
				throw new Error("the rotation is done but the address does not answer: look at the function log, then use update, roll-back or stop");
			}
		},

		stop() {
			stopFunction();
		},

		async reopen({ distributionId }) {
			const state = readState(distributionId);
			requireSettled(state);
			if (!state.distribution.config.Enabled) throw new Error("the distribution is disabled, so nothing was reopened: run enable, add the DNS record, then run this again");
			requireRateLimit(state.distribution.config);
			if (state.concurrency !== FUNCTION_SETTINGS.reservedConcurrency) await openFunction(distributionId, state);
			let healthy;
			try {
				healthy = await isHealthy({ enabled: true, stopped: false });
				/** Lambda ends a request it has begun, so a 200 can still come after somebody stopped the address. */
				if (healthy && readConcurrency() === 0) healthy = null;
			} catch (error) {
				if (state.stopped) stopAgain(error.message);
				throw error;
			}
			if (healthy === null) throw new Error("the address is stopped");
			if (!healthy) {
				const advice = "look at the function log, then use update or roll-back";
				if (state.stopped) stopAgain("the address did not answer", advice);
				throw new Error(`the address did not answer and is still open: it was open before this command; if it should not serve, for example after a reopen that was broken off, run stop; ${advice}`);
			}
			say("The address is open.");
		},

		withdraw({ distributionId }) {
			const distribution = readDistribution(distributionId);
			stopFunction();
			updateDistribution(distribution, toStaged(distribution.config));
			/** A reopen that ran while the distribution was being deployed would otherwise leave the function open. */
			stopFunction();
			say("The distribution is disabled and has no domain name.");
		},
	};
}

async function main(argv) {
	const { learn, redact } = createRedactor();
	const say = (text) => process.stdout.write(`${redact(text)}\n`);
	try {
		const { command, execute, profile, region, ...options } = readArgs(argv);
		const { does, readOnly } = COMMANDS[command];
		if (!execute && !readOnly) {
			say([`${command} would do this; nothing was contacted or changed. Add --execute to run it.`, ...does.map((line) => `- ${line}`)].join("\n"));
			return;
		}
		const aws = createAwsCli({ profile: resolveAwsProfile({ profile }), region });
		if (/:root$/.test(aws(["sts", "get-caller-identity"])?.Arn ?? ":root")) throw new Error("refusing to run as the account root");
		await createOperator({ aws, learn, say })[command](options);
	} catch (error) {
		process.stderr.write(`${redact(error instanceof Error ? error.message : "failed")}\n`);
		process.exitCode = 1;
	}
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
	await main(process.argv.slice(2));
}
