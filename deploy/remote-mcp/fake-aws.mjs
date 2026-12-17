// A small stand-in for the parts of Lambda and CloudFront `operate.mjs` uses, for its tests. It keeps what makes the
// steps hard: versions freeze their code and environment, `$LATEST` keeps whatever was written last, a change is
// refused while the last one is still in progress, an update that failed stays failed until the next, every write of an
// alias gives it a new revision and a move names the one it was read at, and the edges may send the old header value
// until the distribution is deployed. Every change takes effect at once: how long the real services take to apply one,
// and requests that are already running, are not modelled. The state is plain JSON, so a process can save it.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export class FakeAwsFailure extends Error {
	constructor(code, message = code) {
		super(`An error occurred (${code}) when calling the operation: ${message}`);
		this.code = code;
	}
}

export function emptyState() {
	return { latest: null, versions: [], aliases: {}, concurrency: null, functionUrl: null, distributions: {}, revision: 0, identity: "arn:aws:iam::<ACCOUNT_ID>:user/operator" };
}

const sha256 = (base64) => createHash("sha256").update(Buffer.from(base64, "base64")).digest("base64");

function parse(args) {
	const [service, operation, ...rest] = args;
	const name = operation === "wait" ? `wait ${rest.shift()}` : operation;
	const flags = {};
	for (let index = 0; index < rest.length; index += 2) {
		if (!rest[index].startsWith("--") || rest[index + 1] === undefined || Object.hasOwn(flags, rest[index])) throw new Error(`bad arguments: ${args.join(" ")}`);
		flags[rest[index]] = rest[index + 1];
	}
	return { name: `${service} ${name}`, flags };
}

export function callFakeAws(state, args, input) {
	const { name, flags } = parse(args);
	const take = (flag) => {
		if (!Object.hasOwn(flags, flag)) throw new Error(`${name} without ${flag}`);
		const value = flags[flag];
		delete flags[flag];
		return value;
	};
	const answer = run();
	if (Object.keys(flags).length > 0) throw new Error(`${name} does not know ${Object.keys(flags).join(", ")}`);
	return answer;

	function zip() {
		return readFileSync(take("--zip-file").replace(/^fileb:\/\//, "")).toString("base64");
	}
	function stdin(flag) {
		if (take(flag) !== "file:///dev/stdin" || input === undefined) throw new Error(`${name}: ${flag} must come through the pipe`);
		return structuredClone(input);
	}
	function resolveQualifier(qualifier) {
		if (state.latest === null) throw new FakeAwsFailure("ResourceNotFoundException");
		if (qualifier === "$LATEST") return { ...state.latest, version: "$LATEST" };
		const version = state.aliases[qualifier]?.version ?? qualifier;
		const found = state.versions.find((entry) => entry.version === version);
		if (!found) throw new FakeAwsFailure("ResourceNotFoundException");
		return found;
	}
	function describe({ version, code, description, environment, settings }) {
		return { Version: version, CodeSha256: sha256(code), Description: description, ...structuredClone(settings), ...(environment ? { Environment: { Variables: { ...environment } } } : {}) };
	}
	function ready() {
		if (state.latest === null) throw new FakeAwsFailure("ResourceNotFoundException");
		if (state.latest.pending) throw new FakeAwsFailure("ResourceConflictException", "an update is in progress");
	}
	function touchAlias(alias, version) {
		if (!state.versions.some((entry) => entry.version === version)) throw new FakeAwsFailure("ResourceNotFoundException");
		state.revision += 1;
		state.aliases[alias] = { version, revision: `r${state.revision}` };
		return { Name: alias, FunctionVersion: version, RevisionId: `r${state.revision}` };
	}
	function run() {
		if (name.startsWith("lambda ")) {
			if (take("--function-name") !== "sairn-remote-mcp") throw new Error("another function");
		}
		switch (name) {
			case "sts get-caller-identity":
				return { Arn: state.identity };
			case "lambda get-function-configuration": {
				return describe(resolveQualifier(take("--qualifier")));
			}
			case "lambda list-versions-by-function":
				return { Versions: [describe({ ...state.latest, version: "$LATEST" }), ...state.versions.map(describe)] };
			case "lambda get-function":
				return { Code: { Location: `data:application/zip;base64,${resolveQualifier(take("--qualifier")).code}` } };
			case "lambda get-alias": {
				const alias = state.aliases[take("--name")];
				if (!alias) throw new FakeAwsFailure("ResourceNotFoundException");
				return { FunctionVersion: alias.version, RevisionId: alias.revision };
			}
			case "lambda get-function-concurrency":
				return state.concurrency === null ? null : { ReservedConcurrentExecutions: state.concurrency };
			case "lambda put-function-concurrency":
				if (state.latest === null) throw new FakeAwsFailure("ResourceNotFoundException");
				state.concurrency = Number(take("--reserved-concurrent-executions"));
				return { ReservedConcurrentExecutions: state.concurrency };
			case "lambda create-function":
				if (state.latest !== null) throw new FakeAwsFailure("ResourceConflictException");
				state.latest = {
					description: "",
					environment: null,
					pending: true,
					settings: { Role: take("--role"), Runtime: take("--runtime"), Handler: take("--handler"), Architectures: [take("--architectures")], MemorySize: 128, Timeout: 3, LoggingConfig: { LogGroup: "/aws/lambda/sairn-remote-mcp" } },
					code: zip(),
				};
				return { State: "Pending" };
			case "lambda update-function-code":
				ready();
				state.latest.settings.Architectures = [take("--architectures")];
				Object.assign(state.latest, { code: zip(), pending: true, failed: false });
				return { LastUpdateStatus: "InProgress" };
			case "lambda update-function-configuration":
				ready();
				Object.assign(state.latest.settings, {
					Runtime: take("--runtime"),
					Handler: take("--handler"),
					MemorySize: Number(take("--memory-size")),
					Timeout: Number(take("--timeout")),
					LoggingConfig: { LogGroup: take("--logging-config").replace(/^LogGroup=/, "") },
				});
				Object.assign(state.latest, { environment: stdin("--environment").Variables, pending: true, failed: false });
				return { LastUpdateStatus: "InProgress", Environment: { Variables: state.latest.environment } };
			case "lambda wait function-updated-v2":
			case "lambda wait function-active-v2":
				if (state.latest === null) throw new FakeAwsFailure("ResourceNotFoundException");
				state.latest.pending = false;
				if (state.latest.failed) throw new FakeAwsFailure("WaiterError", "a terminal failure state");
				return null;
			case "lambda wait published-version-active":
				resolveQualifier(take("--qualifier"));
				return null;
			case "lambda publish-version": {
				ready();
				const { code, environment, settings } = state.latest;
				if (take("--code-sha256") !== sha256(code)) throw new FakeAwsFailure("InvalidParameterValueException");
				const description = take("--description");
				const last = state.versions.at(-1);
				if (last && last.code === code && JSON.stringify([last.environment, last.settings]) === JSON.stringify([environment, settings])) return { Version: last.version };
				const version = String(state.versions.length + 1);
				state.versions.push({ version, code, description, environment: { ...environment }, settings: structuredClone(settings) });
				return { Version: version, Environment: { Variables: environment } };
			}
			case "lambda create-alias": {
				const alias = take("--name");
				if (state.aliases[alias]) throw new FakeAwsFailure("ResourceConflictException");
				return touchAlias(alias, take("--function-version"));
			}
			case "lambda update-alias": {
				const alias = take("--name");
				if (!state.aliases[alias]) throw new FakeAwsFailure("ResourceNotFoundException");
				if (Object.hasOwn(flags, "--description")) {
					take("--description");
					return touchAlias(alias, state.aliases[alias].version);
				}
				if (take("--routing-config") !== "AdditionalVersionWeights={}") throw new Error("routing");
				if (take("--revision-id") !== state.aliases[alias]?.revision) throw new FakeAwsFailure("PreconditionFailedException");
				return touchAlias(alias, take("--function-version"));
			}
			case "lambda get-function-url-config":
				if (take("--qualifier") !== "live" || state.functionUrl === null) throw new FakeAwsFailure("ResourceNotFoundException");
				return { FunctionUrl: state.functionUrl };
			case "cloudfront create-distribution": {
				const config = stdin("--distribution-config");
				const taken = Object.values(state.distributions).some((entry) => entry.config.CallerReference === config.CallerReference);
				if (taken) throw new FakeAwsFailure("DistributionAlreadyExists");
				const id = `E${Object.keys(state.distributions).length + 1}`;
				state.distributions[id] = { config, deployedConfig: null, etag: "v1" };
				return { Distribution: { Id: id, Status: "InProgress", DistributionConfig: config } };
			}
			case "cloudfront get-distribution": {
				const found = state.distributions[take("--id")];
				if (!found) throw new FakeAwsFailure("NoSuchDistribution");
				const deployed = JSON.stringify(found.config) === JSON.stringify(found.deployedConfig);
				return { ETag: found.etag, Distribution: { Status: deployed ? "Deployed" : "InProgress", DistributionConfig: structuredClone(found.config) } };
			}
			case "cloudfront update-distribution": {
				const found = state.distributions[take("--id")];
				if (take("--if-match") !== found.etag) throw new FakeAwsFailure("PreconditionFailed");
				Object.assign(found, { config: stdin("--distribution-config"), etag: `v${Number(found.etag.slice(1)) + 1}` });
				return { Distribution: { Status: "InProgress", DistributionConfig: found.config } };
			}
			case "cloudfront wait distribution-deployed": {
				const found = state.distributions[take("--id")];
				found.deployedConfig = structuredClone(found.config);
				return null;
			}
			default:
				throw new Error(`the fake AWS does not know ${name}`);
		}
	}
}
