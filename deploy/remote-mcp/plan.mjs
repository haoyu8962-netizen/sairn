#!/usr/bin/env node
// The ordered steps that bring up the remote MCP address (ADR 0068): a Lambda function URL behind its own CloudFront
// distribution on `mcp.<apex domain>`. This script only prints: the steps, and the JSON some of them take. The steps
// that touch the edge secret, and everything after the first release, are commands of `operate.mjs`. Values that
// identify an account stay placeholders. No printed command carries a trailing comment: an interactive zsh would pass
// it on as arguments.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	createExecutionRolePolicy,
	createOriginRequestPolicyConfig,
	createRateRule,
	FUNCTION_ALIAS,
	FUNCTION_NAME,
	FUNCTION_SETTINGS,
	LOG_GROUP,
	RATE_LIMIT,
	readApexDomain,
	ROLE_NAME,
	TRUST_POLICY,
	ZIP,
} from "./config.mjs";

const OPERATE = "node deploy/remote-mcp/operate.mjs";
const PLAN = "node deploy/remote-mcp/plan.mjs";

/**
 * `who` is `operator` (needs the operator's AWS or Cloudflare identity) or `agent` (local only); `approval` says
 * whether the step needs its own approval before it runs (AGENTS.md: one approval covers one action). `manual` is what
 * is done in a console rather than typed.
 */
export function createPlan(apex = readApexDomain()) {
	const host = `mcp.${apex}`;
	const s = FUNCTION_SETTINGS;
	const fn = FUNCTION_NAME;
	return [
		{
			id: "check-concurrency",
			who: "operator",
			approval: false,
			title: `Check that the account can reserve ${s.reservedConcurrency} (read-only)`,
			commands: [
				"aws lambda get-account-settings --region <REGION> --query 'AccountLimit.[ConcurrentExecutions,UnreservedConcurrentExecutions]' --output text",
			],
			check: `UnreservedConcurrentExecutions must be at least ${s.reservedConcurrency + s.unreservedFloor} (${s.reservedConcurrency} reserved + ${s.unreservedFloor} for the website and the other functions). If not, request a quota increase first and stop here.`,
		},
		{
			id: "bundle",
			who: "agent",
			approval: false,
			title: "Bundle and scan the package locally",
			commands: ["pnpm --filter @sairn/remote-mcp bundle", `shasum -a 256 ${ZIP}`],
			check: "The bundle command exits 0 only when the module-graph and text scans find nothing. create-function bundles again itself, from the same commit.",
		},
		{
			id: "budget",
			who: "operator",
			approval: true,
			title: "Create the budget alarm before any resource exists",
			manual: "AWS console, Billing and Cost Management, Budgets: a monthly cost budget",
			commands: [],
			check: "An e-mail alert at 80% actual and 100% forecast; the amount and address are the operator's.",
		},
		{
			id: "log-group",
			who: "operator",
			approval: true,
			title: `Create the log group with ${s.logRetentionDays}-day retention before the function exists`,
			commands: [
				`aws logs create-log-group --region <REGION> --log-group-name ${LOG_GROUP}`,
				`aws logs put-retention-policy --region <REGION> --log-group-name ${LOG_GROUP} --retention-in-days ${s.logRetentionDays}`,
			],
		},
		{
			id: "role",
			who: "operator",
			approval: true,
			title: "Create the execution role (logs only)",
			commands: [
				`aws iam create-role --role-name ${ROLE_NAME} --assume-role-policy-document "$(${PLAN} --trust-policy)" --query Role.RoleName --output text`,
				`aws iam put-role-policy --role-name ${ROLE_NAME} --policy-name ${fn}-logs --policy-document "$(${PLAN} --execution-role-policy <REGION> <ACCOUNT_ID>)"`,
			],
		},
		{
			id: "function",
			who: "operator",
			approval: true,
			title: `Create the function, stopped, with a generated edge secret, a version and the alias ${FUNCTION_ALIAS}`,
			commands: [
				`${OPERATE} create-function --region <REGION> --role-arn arn:aws:iam::<ACCOUNT_ID>:role/${ROLE_NAME} --execute`,
			],
			check: "The function stays stopped (reserved concurrency 0) until the step reopen. Broken off before the alias exists: run it again. A new role can take a moment before Lambda accepts it. Browser origins are refused unless --allowed-origins lists them.",
		},
		{
			id: "function-url",
			who: "operator",
			approval: true,
			title: "Create the function URL on the alias (AuthType NONE; the edge secret is the gate) and its two permissions",
			commands: [
				`aws lambda create-function-url-config --region <REGION> --function-name ${fn} --qualifier ${FUNCTION_ALIAS} --auth-type NONE --invoke-mode BUFFERED --query FunctionUrl --output text`,
				`aws lambda add-permission --region <REGION> --function-name ${fn} --qualifier ${FUNCTION_ALIAS} --statement-id function-url-public --action lambda:InvokeFunctionUrl --principal '*' --function-url-auth-type NONE --query Statement --output text`,
				`aws lambda add-permission --region <REGION> --function-name ${fn} --qualifier ${FUNCTION_ALIAS} --statement-id function-url-invoke --action lambda:InvokeFunction --principal '*' --invoked-via-function-url --query Statement --output text`,
				"curl -sS -o /dev/null -w '%{http_code}\\n' <FUNCTION_URL>healthz",
			],
			check: "The last command prints 429: the function is stopped. Keep <FUNCTION_URL> for the step verify.",
		},
		{
			id: "certificate",
			who: "operator",
			approval: true,
			title: `Request the us-east-1 certificate for ${host} and validate it in Cloudflare`,
			commands: [
				`aws acm request-certificate --region us-east-1 --domain-name ${host} --validation-method DNS --query CertificateArn --output text`,
				"aws acm describe-certificate --region us-east-1 --certificate-arn <CERTIFICATE_ARN> --query 'Certificate.[Status,DomainValidationOptions[0].ResourceRecord]'",
			],
			manual: "Cloudflare: add the validation CNAME the second command shows (DNS only)",
			check: "ISSUED before the step enable. The first command prints <CERTIFICATE_ARN>; keep it for that step.",
		},
		{
			id: "origin-request-policy",
			who: "operator",
			approval: true,
			title: "Create the origin request policy",
			commands: [
				`aws cloudfront create-origin-request-policy --origin-request-policy-config "$(${PLAN} --origin-request-policy-config)" --query OriginRequestPolicy.Id --output text`,
			],
		},
		{
			id: "distribution-staged",
			who: "operator",
			approval: true,
			title: "Create the distribution disabled and without the domain name; it sends the edge secret to the function",
			commands: [`${OPERATE} create-distribution --region <REGION> --origin-request-policy-id <POLICY_ID> --execute`],
			check: "Prints <DISTRIBUTION_ID>. Nothing reaches the function through it yet. Running it twice cannot create two.",
		},
		{
			id: "rate-limit",
			who: "operator",
			approval: true,
			title: `Attach the rate limit to the disabled distribution: ${RATE_LIMIT.requests} requests per source IP per ${RATE_LIMIT.windowSeconds / 60} minutes`,
			manual: "AWS console, CloudFront, the distribution, Security: the pricing plan (Free or Pro) and its rate limit, or a web ACL in us-east-1 with the rule --rate-rule prints",
			commands: [`${PLAN} --rate-rule`, `${OPERATE} status --region <REGION> --distribution-id <DISTRIBUTION_ID>`],
			check: "status must say: disabled, deployed, web ACL attached. status, enable and reopen see only that a web ACL is attached, not what is in it: check in the console that its rate rule has this threshold and window, counts per source IP and blocks. The free tier cannot customize the response code; 2,000 is the initial value in ADR 0068, revised from the logs.",
		},
		{
			id: "enable",
			who: "operator",
			approval: true,
			title: `After the owner approves going live: enable the distribution on ${host} with its certificate, keeping the web ACL`,
			commands: [`${OPERATE} enable --region <REGION> --distribution-id <DISTRIBUTION_ID> --certificate-arn <CERTIFICATE_ARN> --execute`],
			check: "It refuses a distribution without a web ACL. That the ACL holds the rate rule was checked in the step rate-limit.",
		},
		{
			id: "dns",
			who: "operator",
			approval: true,
			title: `Point ${host} at the distribution in Cloudflare`,
			manual: "Cloudflare: CNAME mcp to <DISTRIBUTION>.cloudfront.net, DNS only (grey cloud)",
			commands: [],
			check: `https://${host}/healthz answers 429 once the record has spread: the address exists and is still stopped.`,
		},
		{
			id: "reopen",
			who: "operator",
			approval: true,
			title: `Open the address: reserve ${s.reservedConcurrency} concurrent executions and check /healthz`,
			commands: [`${OPERATE} reopen --region <REGION> --distribution-id <DISTRIBUTION_ID> --execute`],
			check: "It must say that the address is open. When /healthz does not answer 200, for example because the DNS record has not spread yet, it stops the address again: run it again later. Broken off before it printed a result: run stop first, then this again, because an address that is open already stays open when the check fails.",
		},
		{
			id: "verify",
			who: "operator",
			approval: true,
			title: `Verify through ${host} (plan §25.1 items 5 and 7)`,
			manual: `After the first five commands connect an MCP client to https://${host}/v1/testnet and call get_account with a test address; note the time in milliseconds as <START_MS>`,
			commands: [
				`curl -sS -o /dev/null -w '%{http_code}\\n' https://${host}/healthz`,
				`curl -sS -o /dev/null -w '%{http_code}\\n' -X POST -H 'content-type: application/json' -H 'origin: https://example.invalid' --data '{}' https://${host}/v1/mainnet`,
				`curl -sS -o /dev/null -w '%{http_code}\\n' -X GET https://${host}/v1/mainnet`,
				`head -c 70000 /dev/zero | tr '\\0' ' ' | curl -sS -o /dev/null -w '%{http_code}\\n' -X POST -H 'content-type: application/json' --data-binary @- https://${host}/v1/mainnet`,
				"curl -sS -o /dev/null -w '%{http_code}\\n' <FUNCTION_URL>healthz",
				`aws logs filter-log-events --region <REGION> --log-group-name ${LOG_GROUP} --start-time <START_MS> --filter-pattern '"get_account"' --query 'length(events)' --output text`,
				`aws logs filter-log-events --region <REGION> --log-group-name ${LOG_GROUP} --start-time <START_MS> --filter-pattern '"<TEST_ADDRESS_WITHOUT_0X>"' --query 'length(events)' --output text`,
			],
			check:
				"In order: 200, 403, 405, 413, 403 (the function URL without the edge secret), at least 1, 0. The last one, a search for the address, counts only once the one before shows the test call was captured; if that finds nothing, the log is not evidence. CloudFront standard logs and firewall logs are not enabled and firewall request sampling is off: they captured nothing, so they are not evidence that the address stays out of them. If either is enabled later, first show that it captured the test request, then search it. While a load test runs against the MCP address, /api/geo of the terminal must keep answering.",
		},
	];
}

export function formatSteps(steps) {
	const lines = [];
	for (const [index, step] of steps.entries()) {
		lines.push(`${index + 1}. [${step.who}, ${step.approval ? "needs its own approval" : "no approval needed"}] ${step.title}`);
		if (step.manual) lines.push(`     by hand: ${step.manual}`);
		for (const command of step.commands) lines.push(`     ${command}`);
		if (step.check) lines.push(`     check: ${step.check}`);
	}
	return lines.join("\n");
}

function main([command, ...rest]) {
	const json = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
	if (command === "--origin-request-policy-config") return json(createOriginRequestPolicyConfig());
	if (command === "--rate-rule") return json(createRateRule());
	if (command === "--trust-policy") return json(TRUST_POLICY);
	if (command === "--execution-role-policy") return json(createExecutionRolePolicy({ region: rest[0], accountId: rest[1] }));
	if (command !== undefined) throw new Error(`Unknown argument ${command}`);
	process.stdout.write(
		`Remote MCP deployment plan. Nothing was run; every step below is for the person named in brackets.\n\n${formatSteps(createPlan())}\n\nAfter the first release (status, update, roll-back, rotate, stop, reopen, withdraw): ${OPERATE}\n`,
	);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main(process.argv.slice(2));
}
