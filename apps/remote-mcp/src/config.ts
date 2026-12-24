import brand from "../../../brand/brand.json" with { type: "json" };

export type Network = "mainnet" | "testnet";

/** CloudFront adds this header to every origin request; its value is shared only by the distribution and the function. */
export const EDGE_SECRET_HEADER = "x-sairn-edge-secret";
/** A shorter value is refused at start; `deploy/remote-mcp/operate.mjs` generates 64 hexadecimal characters. */
export const MIN_EDGE_SECRET_LENGTH = 32;
const VISIBLE_ASCII = /^[\x21-\x7e]+$/;

/** Environment variables the function reads. The values are set by the operator and never written to the repository. */
export const ENV = {
	edgeSecret: "SAIRN_MCP_EDGE_SECRET",
	allowedOrigins: "SAIRN_MCP_ALLOWED_ORIGINS",
	infoUrl: "SAIRN_MCP_INFO_URL",
	infoToken: "SAIRN_MCP_INFO_TOKEN",
} as const;

/** The Sairn web app each network's confirmation links open, from `brand/brand.json`. */
export const APP_ORIGINS: Readonly<Record<Network, string>> = {
	mainnet: `https://${brand.domains.primary.app}`,
	testnet: `https://${brand.domains.primary.testnet}`,
};

/** A server that answers mainnet's `/info` requests in place of the official interface (ADR 0071). Both are secrets. */
export interface InfoSourceConfig {
	readonly url: string;
	readonly token?: string;
}

export interface RemoteMcpConfig {
	readonly edgeSecret: string;
	/** Browser origins allowed to call; a request without an `Origin` header (servers, command-line clients) is not checked. */
	readonly allowedOrigins: ReadonlySet<string>;
	readonly appOrigins: Readonly<Record<Network, string>>;
	/** Null while mainnet is read from the official interface. */
	readonly infoSource: InfoSourceConfig | null;
}

export type ConfigProblem =
	| "edge-secret-missing"
	| "edge-secret-too-short"
	| "edge-secret-invalid"
	| "allowed-origin-invalid"
	| "info-source-invalid";

export type ConfigResult = { ok: true; config: RemoteMcpConfig } | { ok: false; problem: ConfigProblem };

function readSecret(value: string | undefined): "missing" | "too-short" | "invalid" | string {
	if (value === undefined || value === "") return "missing";
	if (!VISIBLE_ASCII.test(value)) return "invalid";
	if (value.length < MIN_EDGE_SECRET_LENGTH) return "too-short";
	return value;
}

function readOrigin(value: string): string | null {
	try {
		const url = new URL(value);
		if (url.protocol !== "https:" || url.origin !== value) return null;
		return url.origin;
	} catch {
		return null;
	}
}

const MAX_INFO_VALUE_LENGTH = 2_048;

/** Undefined for a setting that cannot be used; a token without an address is one, too. */
function readInfoSource(url: string | undefined, token: string | undefined): InfoSourceConfig | null | undefined {
	if (!url && !token) return null;
	if (!url || url.length > MAX_INFO_VALUE_LENGTH || !URL.canParse(url)) return undefined;
	const { protocol, username, password, hash } = new URL(url);
	if (protocol !== "https:" || username !== "" || password !== "" || hash !== "") return undefined;
	if (!token) return { url };
	if (token.length > MAX_INFO_VALUE_LENGTH || !VISIBLE_ASCII.test(token)) return undefined;
	return { url, token };
}

/** Reads and checks the configuration; a problem names only which setting is wrong, never its value. */
export function readRemoteMcpConfig(env: Readonly<Record<string, string | undefined>>): ConfigResult {
	const current = readSecret(env[ENV.edgeSecret]);
	if (current === "missing") return { ok: false, problem: "edge-secret-missing" };
	if (current === "too-short") return { ok: false, problem: "edge-secret-too-short" };
	if (current === "invalid") return { ok: false, problem: "edge-secret-invalid" };
	const allowedOrigins = new Set<string>();
	for (const entry of (env[ENV.allowedOrigins] ?? "").split(",")) {
		const value = entry.trim();
		if (value === "") continue;
		const origin = readOrigin(value);
		if (origin === null) return { ok: false, problem: "allowed-origin-invalid" };
		allowedOrigins.add(origin);
	}
	const infoSource = readInfoSource(env[ENV.infoUrl], env[ENV.infoToken]);
	if (infoSource === undefined) return { ok: false, problem: "info-source-invalid" };
	return { ok: true, config: { edgeSecret: current, allowedOrigins, appOrigins: APP_ORIGINS, infoSource } };
}
