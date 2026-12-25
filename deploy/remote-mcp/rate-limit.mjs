#!/usr/bin/env node
// The two rate rules of the remote MCP address (ADR 0071): one for the addresses the hosted AI clients call from, one
// for everybody else. `refresh` reads the clients' official lists into `ai-egress.json`, to be committed. `show` reads
// what the web ACL of the distribution holds. `apply` puts the committed list and both rules there, after it saved what
// was there; `restore` writes that back. An authorized operator runs these, one approval per command; without
// `--execute`, `apply` and `restore` only say what they would do and change nothing.
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { resolveAwsProfile } from "../cloudfront/deploy.mjs";
import { AI_IP_SET_NAME, createRateRule, createRateRules, FUNCTION_NAME, ORIGIN_ID } from "./config.mjs";
import { AwsError, createAwsCli, createRedactor, hasRefused } from "./operate.mjs";

export const LIST_FILE = resolve(dirname(fileURLToPath(import.meta.url)), "ai-egress.json");
const SCOPE = ["--scope", "CLOUDFRONT"];
/** Web ACLs of CloudFront live there, wherever the function is. */
const REGION = "us-east-1";
const RANGE = /^(?:\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/;
/** What a web ACL holds that an update replaces as a whole; what is not sent is lost. */
const KEPT_SETTINGS = ["DefaultAction", "Description", "VisibilityConfig", "CustomResponseBodies", "CaptchaConfig", "ChallengeConfig", "TokenDomains", "AssociationConfig", "DataProtectionConfig", "OnSourceDDoSProtectionConfig", "ApplicationConfig"];

/** What it holds besides: identity and what AWS works out itself. Anything else would be lost without a word. */
const OTHER_FIELDS = ["Name", "Id", "ARN", "Rules", "Capacity", "LabelNamespace", "ManagedByFirewallManager", "RetrofittedByFirewallManager", "PreProcessFirewallManagerRuleGroups", "PostProcessFirewallManagerRuleGroups"];

/** Whether everything in `expected` is in `actual`; AWS may add fields of its own to what it was sent. */
export function holds(actual, expected) {
	if (typeof expected !== "object" || expected === null) return actual === expected;
	if (typeof actual !== "object" || actual === null) return false;
	if (Array.isArray(expected) && (!Array.isArray(actual) || actual.length !== expected.length)) return false;
	return Object.entries(expected).every(([key, value]) => holds(actual[key], value));
}

/** The official lists. Each reader returns the IPv4 ranges the client calls MCP servers from. */
export const CLIENTS = Object.freeze({
	anthropic: {
		url: "https://platform.claude.com/docs/en/api/ip-addresses.md",
		read(text) {
			const outbound = text.split(/^## /m).find((section) => /^Outbound IP addresses/.test(section)) ?? "";
			const block = /### IPv4\s+```[^\n]*\n([^`]+)```/.exec(outbound)?.[1] ?? "";
			return block.split(/\s+/).filter(Boolean);
		},
	},
	openai: {
		url: "https://openai.com/chatgpt-connectors.json",
		read: (text) => JSON.parse(text).prefixes.flatMap(({ ipv4Prefix }) => ipv4Prefix ?? []),
	},
});

/** Neither list may be empty or hold anything but ranges: both are what lets an address send fifteen times as much. */
export function readRanges(name, text) {
	const ranges = [...new Set(CLIENTS[name].read(text))].sort();
	const isTooWide = (range) => Number(range.split("/")[1]) < 16;
	if (ranges.length === 0 || ranges.length > 5_000 || ranges.some((range) => !RANGE.test(range) || isTooWide(range))) {
		throw new Error(`the list of ${name} cannot be read as IPv4 ranges: look at ${CLIENTS[name].url}`);
	}
	return ranges;
}

export function readList(file = LIST_FILE) {
	const { readAt, clients } = JSON.parse(readFileSync(file, "utf8"));
	return { readAt, ranges: [...new Set(Object.values(clients).flat())].sort() };
}

function describeRule({ Name, Statement, Action }) {
	const rate = Statement?.RateBasedStatement;
	if (!rate) return `  ${Name}: no rate rule`;
	const scope = rate.ScopeDownStatement;
	const whose = scope?.IPSetReferenceStatement ? "AI clients" : scope?.NotStatement ? "everybody else" : "everybody";
	return `  ${Name}: ${whose}, ${rate.Limit} requests per ${rate.AggregateKeyType} in ${rate.EvaluationWindowSec ?? 300} seconds, then ${Object.keys(Action ?? {}).join()}`;
}

export function createRateLimiter({ aws, say, list = readList, now = () => new Date(), pause = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
	const ownRules = new Set([AI_IP_SET_NAME, createRateRule().Name]);

	/**
	 * The web ACL of the remote address, and of no other distribution. The query keeps the rest of the distribution, which
	 * holds the edge secret, out of the answer.
	 */
	function readAcl(distributionId) {
		const query = "Distribution.DistributionConfig.{acl:WebACLId,reference:CallerReference,origin:Origins.Items[0].Id}";
		const { acl: arn, reference, origin } = aws(["cloudfront", "get-distribution", "--id", distributionId, "--query", query]) ?? {};
		if (reference !== FUNCTION_NAME || origin !== ORIGIN_ID) throw new Error("--distribution-id is not the distribution of the remote MCP address; nothing was changed");
		const [, name, id] = /:global\/webacl\/([^/]+)\/([^/]+)$/.exec(arn ?? "") ?? [];
		if (!id) throw new Error("the distribution has no web ACL; nothing was changed");
		const { WebACL, LockToken } = aws(["wafv2", "get-web-acl", ...SCOPE, "--name", name, "--id", id]);
		const unknown = Object.keys(WebACL).filter((key) => ![...KEPT_SETTINGS, ...OTHER_FIELDS].includes(key));
		if (unknown.length > 0) throw new Error(`the web ACL has settings this tool would lose (${unknown.join(", ")}); nothing was changed`);
		return { name, id, lock: LockToken, acl: WebACL };
	}

	/** An empty description comes back from AWS but is not taken by it. */
	const settingsOf = (acl) => Object.fromEntries([...KEPT_SETTINGS, "Rules"].filter((key) => acl[key] !== undefined && acl[key] !== "").map((key) => [key, acl[key]]));

	function requireOwnRules(acl) {
		const others = acl.Rules.filter(({ Name }) => !ownRules.has(Name)).map(({ Name }) => Name);
		if (others.length > 0) throw new Error(`the web ACL has rules this tool does not write (${others.join(", ")}); nothing was changed`);
	}

	/**
	 * AWS can take some minutes until a new IP set may be named in a rule. An answer can get lost after AWS has written, so
	 * the CLI asks once: only then does a refusal mean that nothing changed. After anything else, and when the lock is an
	 * old one, the rules are read.
	 */
	async function writeAcl(distributionId, { name, id, lock }, settings) {
		const body = { Name: name, Scope: "CLOUDFRONT", Id: id, LockToken: lock, ...settings };
		for (let attempt = 1; ; attempt += 1) {
			try {
				aws(["wafv2", "update-web-acl"], { body, once: true });
				return;
			} catch (error) {
				if (!(error instanceof AwsError)) throw error;
				if (error.code === "WAFOptimisticLockException" || !hasRefused(error)) {
					if (holds(settingsOf(readAcl(distributionId).acl), settings)) return;
					throw new Error(`${error.message}; the web ACL does not hold the new rules, somebody else may have changed it: run show`);
				}
				if (error.code !== "WAFUnavailableEntityException" || attempt === 20) throw new Error(`${error.message}; the rules of the web ACL are as they were`);
				if (attempt === 1) say("AWS is still spreading the new addresses; waiting up to five minutes.");
				await pause(15_000);
			}
		}
	}

	function readIpSet() {
		const found = aws(["wafv2", "list-ip-sets", ...SCOPE, "--limit", "100"]).IPSets.find(({ Name }) => Name === AI_IP_SET_NAME);
		if (!found) return null;
		const { IPSet, LockToken } = aws(["wafv2", "get-ip-set", ...SCOPE, "--name", found.Name, "--id", found.Id]);
		return { id: found.Id, arn: found.ARN, lock: LockToken, ranges: [...IPSet.Addresses].sort() };
	}

	function writeIpSet(current, { ranges, source }) {
		const body = { Name: AI_IP_SET_NAME, Scope: "CLOUDFRONT", Description: `AI clients, ${source}`, Addresses: ranges };
		if (current) {
			aws(["wafv2", "update-ip-set"], { body: { ...body, Id: current.id, LockToken: current.lock } });
			return current.arn;
		}
		return aws(["wafv2", "create-ip-set"], { body: { ...body, IPAddressVersion: "IPV4" } }).Summary.ARN;
	}

	function requireSame(distributionId, settings, what) {
		const { acl } = readAcl(distributionId);
		if (!holds(settingsOf(acl), settings)) throw new Error(`the web ACL does not hold ${what}: look at show, and at the console`);
	}

	/** The rules name the set, not what is in it, and the set has a lock of its own: another run can write it in between. */
	function requireAddresses(ranges) {
		if (isDeepStrictEqual(readIpSet()?.ranges, [...ranges].sort())) return;
		throw new Error("the web ACL holds the rules, but the IP set does not hold the addresses that were written, somebody else may have changed it: run show");
	}

	return {
		show({ distributionId }) {
			const { acl } = readAcl(distributionId);
			const ipSet = readIpSet();
			const { readAt, ranges } = list();
			say(["Rules of the web ACL:", ...acl.Rules.map(describeRule)].join("\n"));
			say(`Addresses of the AI clients: ${ipSet ? `${ipSet.ranges.length} ranges` : "none"} online; the committed lists of ${readAt} hold ${ranges.length}.`);
			if (ipSet) say(isDeepStrictEqual(ipSet.ranges, ranges) ? "They are the same." : "They differ: run apply.");
		},

		async apply({ distributionId, backup }) {
			if (existsSync(backup)) throw new Error("--backup names a file that exists: choose another name; nothing was changed");
			const found = readAcl(distributionId);
			requireOwnRules(found.acl);
			const ipSet = readIpSet();
			const before = settingsOf(found.acl);
			const saved = { savedAt: now().toISOString(), webAcl: found.id, settings: before, addresses: ipSet?.ranges ?? null };
			writeFileSync(backup, `${JSON.stringify(saved, null, "\t")}\n`, { flag: "wx", mode: 0o600 });
			say(`Saved the rules and the addresses that were online to ${backup}.`);
			const { readAt, ranges } = list();
			const arn = writeIpSet(ipSet, { ranges, source: `lists of ${readAt}` });
			const settings = { ...before, Rules: createRateRules(arn) };
			await writeAcl(distributionId, found, settings);
			requireSame(distributionId, settings, "the two rules");
			requireAddresses(ranges);
			say("The web ACL holds both rules. It can take a few minutes until every edge has them.");
		},

		async restore({ distributionId, backup }) {
			const { webAcl, settings, addresses } = JSON.parse(readFileSync(backup, "utf8"));
			if (!Array.isArray(settings?.Rules) || settings.Rules.length === 0) throw new Error("--backup holds no rules; nothing was changed");
			const found = readAcl(distributionId);
			if (found.id !== webAcl) throw new Error("--backup was saved from another web ACL; nothing was changed");
			requireOwnRules(found.acl);
			if (addresses !== null) {
				const ipSet = readIpSet();
				if (ipSet) writeIpSet(ipSet, { ranges: addresses, source: "restored" });
			}
			await writeAcl(distributionId, found, settings);
			requireSame(distributionId, settings, "what was saved");
			if (addresses !== null) requireAddresses(addresses);
			say(`The web ACL holds what was saved${addresses === null ? "; the addresses of the AI clients stay as an unused IP set" : ", the addresses of the AI clients included"}.`);
		},
	};
}

/** Reads the official lists; this and nothing else contacts the clients' own pages. */
export async function refresh({ fetch: get = fetch, file = LIST_FILE, now = () => new Date(), say }) {
	const clients = {};
	for (const [name, { url }] of Object.entries(CLIENTS)) {
		const response = await get(url, { signal: AbortSignal.timeout(20_000) });
		if (!response.ok) throw new Error(`${url} answers ${response.status}; the file was not changed`);
		clients[name] = readRanges(name, await response.text());
	}
	const before = existsSync(file) ? readList(file).ranges : [];
	writeFileSync(file, `${JSON.stringify({ readAt: now().toISOString().slice(0, 10), clients }, null, "\t")}\n`);
	const after = readList(file).ranges;
	say(`${after.length} ranges; ${after.filter((range) => !before.includes(range)).length} new, ${before.filter((range) => !after.includes(range)).length} gone. Commit the file, then run apply.`);
}

const VALUE_OPTIONS = { "--distribution-id": "distributionId", "--backup": "backup", "--profile": "profile" };
export const COMMANDS = Object.freeze({
	refresh: { required: [], does: "Reads the official address lists of the AI clients into ai-egress.json." },
	show: { required: ["--distribution-id"], does: "Reads the rules and the addresses that are online." },
	apply: { required: ["--distribution-id", "--backup"], changes: true, does: "Saves the rules and the addresses to --backup, writes the committed addresses into an IP set, replaces the rate rule by one for the AI clients and one for everybody else, and reads both back." },
	restore: { required: ["--distribution-id", "--backup"], changes: true, does: "Writes back what apply saved." },
});

export function readArgs(argv) {
	const [command, ...rest] = argv;
	const names = Object.keys(COMMANDS).join(" | ");
	if (!Object.hasOwn(COMMANDS, command ?? "")) throw new Error(`usage: node deploy/remote-mcp/rate-limit.mjs ${names} [--distribution-id <id>] [--backup <file>] [--profile <name>] [--execute]`);
	const { required } = COMMANDS[command];
	const options = { command, execute: false };
	for (let index = 0; index < rest.length; index += 1) {
		const flag = rest[index];
		if (flag === "--execute") {
			options.execute = true;
			continue;
		}
		if (flag !== "--profile" && !required.includes(flag)) throw new Error(`${command} takes ${[...required, "--profile", "--execute"].join(", ")}`);
		const value = rest[++index];
		if (value === undefined || value.startsWith("--") || value === "" || Object.hasOwn(options, VALUE_OPTIONS[flag])) throw new Error(`${flag} requires one value`);
		options[VALUE_OPTIONS[flag]] = value;
	}
	for (const flag of required) if (!Object.hasOwn(options, VALUE_OPTIONS[flag])) throw new Error(`${command} requires ${flag}`);
	return options;
}

async function main(argv) {
	const { redact } = createRedactor();
	const say = (text) => process.stdout.write(`${redact(text)}\n`);
	try {
		const { command, execute, profile, ...options } = readArgs(argv);
		const { changes, does } = COMMANDS[command];
		if (changes && !execute) return say(`${command} would do this; nothing was contacted or changed. Add --execute to run it.\n- ${does}`);
		if (command === "refresh") return await refresh({ say });
		const aws = createAwsCli({ profile: resolveAwsProfile({ profile }), region: REGION });
		if (/:root$/.test(aws(["sts", "get-caller-identity"])?.Arn ?? ":root")) throw new Error("refusing to run as the account root");
		await createRateLimiter({ aws, say })[command](options);
	} catch (error) {
		process.stderr.write(`${redact(error instanceof Error ? error.message : "failed")}\n`);
		process.exitCode = 1;
	}
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
