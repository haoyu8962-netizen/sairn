// Names, settings and configuration JSON of the remote MCP address (ADR 0068), shared by the printed plan (`plan.mjs`)
// and the operator's tool (`operate.mjs`). Nothing here talks to any service.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function readApexDomain(root = REPOSITORY_ROOT) {
	const brand = JSON.parse(readFileSync(resolve(root, "brand/brand.json"), "utf8"));
	const apex = brand?.domains?.primary?.apex;
	if (typeof apex !== "string" || !/^[a-z0-9.-]+$/.test(apex)) throw new Error("brand/brand.json has no primary apex domain");
	return apex;
}

export const FUNCTION_NAME = "sairn-remote-mcp";
export const FUNCTION_ALIAS = "live";
export const LOG_GROUP = `/aws/lambda/${FUNCTION_NAME}`;
export const ROLE_NAME = `${FUNCTION_NAME}-role`;
export const ORIGIN_ID = FUNCTION_NAME;
export const ORIGIN_REQUEST_POLICY_NAME = FUNCTION_NAME;
export const EDGE_SECRET_HEADER = "X-Sairn-Edge-Secret";
export const MANAGED_CACHE_DISABLED = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad";

/** The function's settings (plan §21.5): the reserved concurrency is both its floor and its ceiling. */
export const FUNCTION_SETTINGS = Object.freeze({
	runtime: "nodejs22.x",
	architecture: "arm64",
	handler: "index.handler",
	memoryMb: 512,
	/** Above the entry's 20-second limit plus its 1-second margin, below CloudFront's 30-second origin read timeout. */
	timeoutSeconds: 25,
	reservedConcurrency: 20,
	logRetentionDays: 30,
	/** AWS keeps at least this many unreserved; the account needs reservedConcurrency more before the step. */
	unreservedFloor: 100,
});

/** Headers CloudFront passes to the function. No cookie, no query string, never `Host` (a function URL needs its own). */
export const FORWARDED_HEADERS = Object.freeze([
	"Accept",
	"Content-Type",
	"MCP-Protocol-Version",
	"Mcp-Method",
	"Mcp-Name",
	"Origin",
]);

/** The rate rule of the distribution's firewall: per source IP, five-minute window (plan §21.5, ADR 0068). */
export const RATE_LIMIT = Object.freeze({ requests: 2000, windowSeconds: 300 });

const ALL_METHODS = ["GET", "HEAD", "OPTIONS", "PUT", "PATCH", "POST", "DELETE"];
const READ_METHODS = ["GET", "HEAD"];

function list(items) {
	return { Quantity: items.length, Items: [...items] };
}

export function createOriginRequestPolicyConfig() {
	return {
		Name: ORIGIN_REQUEST_POLICY_NAME,
		Comment: "Remote MCP: protocol headers and Origin only",
		HeadersConfig: { HeaderBehavior: "whitelist", Headers: list(FORWARDED_HEADERS) },
		CookiesConfig: { CookieBehavior: "none" },
		QueryStringsConfig: { QueryStringBehavior: "none" },
	};
}

export const EDGE_SECRET_VARIABLE = "SAIRN_MCP_EDGE_SECRET";
export const ALLOWED_ORIGINS_VARIABLE = "SAIRN_MCP_ALLOWED_ORIGINS";
/** What `operate.mjs` generates; the function itself accepts any 32 or more visible ASCII characters. */
export const EDGE_SECRET = /^[0-9a-f]{64}$/;
export const ZIP = "apps/remote-mcp/dist/remote-mcp.zip";

/** The function's own rule for the allowed origins (`apps/remote-mcp/src/config.ts`): one bad entry stops it. */
export function isAllowedOrigins(value) {
	return value.split(",").every((entry) => {
		const origin = entry.trim();
		if (origin === "") return true;
		try {
			const url = new URL(origin);
			return url.protocol === "https:" && url.origin === origin;
		} catch {
			return false;
		}
	});
}

/** The certificate and domain name part of the distribution; `staged` can be reached only by the CloudFront name. */
function stageFields(live) {
	if (live === null) return { Enabled: false, Aliases: list([]), ViewerCertificate: { CloudFrontDefaultCertificate: true } };
	return {
		Enabled: true,
		Aliases: list([live.host]),
		ViewerCertificate: {
			ACMCertificateArn: live.certificateArn,
			SSLSupportMethod: "sni-only",
			MinimumProtocolVersion: "TLSv1.2_2021",
			CloudFrontDefaultCertificate: false,
		},
	};
}

/** A distribution configuration taken out of service: disabled and without its domain name; all else is kept. */
export function toStaged(config) {
	return { ...config, ...stageFields(null) };
}

/** Nothing is put into service without a web ACL. That it holds the rate rule is checked by hand (plan step rate-limit). */
export function requireRateLimit(config) {
	if (!config.WebACLId) throw new Error("the distribution has no web ACL, so no rate limit: attach it first (plan step rate-limit)");
}

/** The same configuration in service on `host`. It must already carry the rate limit. */
export function toLive(config, { host, certificateArn }) {
	if (!/^arn:aws:acm:us-east-1:/.test(certificateArn ?? "")) throw new Error("--certificate-arn must be an ACM certificate in us-east-1");
	requireRateLimit(config);
	return { ...config, ...stageFields({ host, certificateArn }) };
}

/** The value the distribution sends to the function, or null when it sends none. */
export function sentSecret(config) {
	const headers = config.Origins?.Items?.[0]?.CustomHeaders?.Items ?? [];
	return headers.find(({ HeaderName }) => HeaderName.toLowerCase() === EDGE_SECRET_HEADER.toLowerCase())?.HeaderValue ?? null;
}

export function withSentSecret(config, secret) {
	const [origin] = config.Origins.Items;
	return { ...config, Origins: list([{ ...origin, CustomHeaders: list([{ HeaderName: EDGE_SECRET_HEADER, HeaderValue: secret }]) }]) };
}

/** The new distribution: disabled, no domain name, the default certificate, no cache, one origin. */
export function createDistributionConfig({ functionUrlDomain, originRequestPolicyId, edgeSecret }) {
	if (!/^[a-z0-9]+\.lambda-url\.[a-z0-9-]+\.on\.aws$/.test(functionUrlDomain ?? "")) {
		throw new Error("the function URL is not a Lambda function URL");
	}
	if (!/^[0-9a-f-]{36}$/.test(originRequestPolicyId ?? "")) throw new Error("--origin-request-policy-id must be the policy's ID");
	if (!EDGE_SECRET.test(edgeSecret ?? "")) throw new Error("the function holds no usable edge secret");
	return {
		/** Fixed, so that running the command twice cannot create a second distribution. */
		CallerReference: FUNCTION_NAME,
		Comment: "Remote MCP",
		Origins: list([
			{
				Id: ORIGIN_ID,
				DomainName: functionUrlDomain,
				OriginPath: "",
				CustomHeaders: list([{ HeaderName: EDGE_SECRET_HEADER, HeaderValue: edgeSecret }]),
				CustomOriginConfig: {
					HTTPPort: 80,
					HTTPSPort: 443,
					OriginProtocolPolicy: "https-only",
					OriginSslProtocols: list(["TLSv1.2"]),
					OriginReadTimeout: 30,
					OriginKeepaliveTimeout: 5,
				},
				ConnectionAttempts: 3,
				ConnectionTimeout: 10,
				OriginShield: { Enabled: false },
			},
		]),
		DefaultCacheBehavior: {
			TargetOriginId: ORIGIN_ID,
			ViewerProtocolPolicy: "https-only",
			AllowedMethods: { ...list(ALL_METHODS), CachedMethods: list(READ_METHODS) },
			Compress: false,
			CachePolicyId: MANAGED_CACHE_DISABLED,
			OriginRequestPolicyId: originRequestPolicyId,
			SmoothStreaming: false,
			FieldLevelEncryptionId: "",
			LambdaFunctionAssociations: list([]),
			FunctionAssociations: list([]),
		},
		CacheBehaviors: list([]),
		CustomErrorResponses: list([]),
		PriceClass: "PriceClass_All",
		HttpVersion: "http2and3",
		IsIPV6Enabled: true,
		...stageFields(null),
		Restrictions: { GeoRestriction: { RestrictionType: "none", Quantity: 0 } },
		Logging: { Enabled: false, IncludeCookies: false, Bucket: "", Prefix: "" },
		DefaultRootObject: "",
		WebACLId: "",
	};
}

/** The firewall rule, for the flat-rate plan's rate limit or an equivalent web ACL rule. */
export function createRateRule() {
	return {
		Name: `${FUNCTION_NAME}-per-ip`,
		Priority: 0,
		Action: { Block: {} },
		Statement: {
			RateBasedStatement: {
				Limit: RATE_LIMIT.requests,
				EvaluationWindowSec: RATE_LIMIT.windowSeconds,
				AggregateKeyType: "IP",
			},
		},
		VisibilityConfig: {
			SampledRequestsEnabled: false,
			CloudWatchMetricsEnabled: true,
			MetricName: `${FUNCTION_NAME}-per-ip`,
		},
	};
}

/** The execution role may write to its own log group and nothing else. */
export function createExecutionRolePolicy({ region = "<REGION>", accountId = "<ACCOUNT_ID>" } = {}) {
	return {
		Version: "2012-10-17",
		Statement: [
			{
				Effect: "Allow",
				Action: ["logs:CreateLogStream", "logs:PutLogEvents"],
				Resource: `arn:aws:logs:${region}:${accountId}:log-group:${LOG_GROUP}:*`,
			},
		],
	};
}

export const TRUST_POLICY = Object.freeze({
	Version: "2012-10-17",
	Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
});
