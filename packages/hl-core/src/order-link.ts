import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { isPerpAssetId, isSpotAssetId } from "./asset-id.ts";
import { isDraftId } from "./cloid.ts";
import { readBoundedDecimal } from "./decimal.ts";
import {
	type DraftNetwork,
	formatMarketId,
	type MarketDirectory,
	type MarketEntry,
	parseMarketId,
	USDC_TOKEN_INDEX,
} from "./market-ids.ts";

/**
 * The confirmation link an AI hands to the user (plan §21.2, ADR 0065): `<origin>/agents/order#<fragment>`.
 * The checksum catches a link copied with a changed character; it is not a signature, so the page still checks
 * every value against its own data and the user confirms the order.
 */
export const ORDER_LINK_PATH = "/agents/order";
export const ORDER_LINK_VERSION = "1";
export const ORDER_LINK_ACTION = "order";
export const ORDER_LINK_MAX_FRAGMENT_LENGTH = 1000;
export const ORDER_LINK_TTL_SECONDS = 600;
export const ORDER_LINK_CLOCK_SKEW_SECONDS = 30;

export type OrderLinkErrorCode =
	| "empty"
	| "too-long"
	| "malformed"
	| "checksum"
	| "unsupported"
	| "invalid"
	| "expired"
	| "not-yet-valid";

export type OrderDraftTif = "Gtc" | "Ioc" | "Alo";

export interface OrderDraft {
	network: DraftNetwork;
	account?: `0x${string}`;
	/** The canonical market ID, `perp:BTC` or `spot:BTC/USDC`. */
	market: string;
	assetId: number;
	side: "buy" | "sell";
	type: "limit" | "market";
	tif?: OrderDraftTif;
	reduceOnly: boolean;
	/** Exactly one of `size` (base units) and `notional` (USDC) is set. */
	size?: string;
	notional?: string;
	limitPrice?: string;
	takeProfit?: string;
	stopLoss?: string;
	/** Unix seconds. */
	expiresAt: number;
	id: `0x${string}`;
}

export type OrderLinkDecodeResult = { ok: true; draft: OrderDraft } | { ok: false; code: OrderLinkErrorCode };

const PARAMETER_ORDER = [
	"v",
	"net",
	"act",
	"acct",
	"mkt",
	"a",
	"side",
	"type",
	"tif",
	"ro",
	"sz",
	"ntl",
	"px",
	"tp",
	"sl",
	"exp",
	"id",
	"c",
] as const;
type ParameterName = (typeof PARAMETER_ORDER)[number];
const PARAMETER_NAMES: ReadonlySet<string> = new Set(PARAMETER_ORDER);
/** Parameters every link carries besides `c`; a missing one makes the link invalid (the type-dependent ones are checked with the values). */
const REQUIRED_PARAMETERS: readonly ParameterName[] = ["v", "net", "act", "mkt", "a", "side", "type", "exp", "id"];

const CHECKSUM_LENGTH = 8;
const NETWORKS: ReadonlySet<string> = new Set<DraftNetwork>(["mainnet", "testnet"]);
const TIFS: ReadonlySet<string> = new Set<OrderDraftTif>(["Gtc", "Ioc", "Alo"]);
const CANONICAL_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/;
const CANONICAL_INTEGER = /^(?:0|[1-9]\d*)$/;
const ACCOUNT = /^0x[0-9a-f]{40}$/;
/** Characters RFC 3986 allows in a fragment, besides percent escapes. */
const FRAGMENT_CHARACTERS = /^[A-Za-z0-9\-._~!$&'()*+,;=:@/?%]*$/;
const PERCENT_ESCAPE = /%(?![0-9A-Fa-f]{2})/;
/** Characters no value may hold: the checksum joins `name=value` pairs with `&`, so a value with either could hide one. */
const FORBIDDEN_VALUE_CHARACTER = /[&=\p{Cc}]/u;
/** Characters a value keeps unescaped; everything else is percent-encoded. */
const PLAIN_VALUE_CHARACTER = /^[A-Za-z0-9\-._~:@/+]$/;

function isCanonicalPositiveDecimal(value: string): boolean {
	return CANONICAL_DECIMAL.test(value) && value !== "0";
}

/** Plain notation for a decimal the encoder was given; length and exponent are bounded before `toFixed` expands it. */
function canonicalPositiveDecimal(value: string, field: string): string {
	const parsed = readBoundedDecimal(value);
	if (!parsed) throw new RangeError(`Invalid order draft: ${field}`);
	const text = parsed.toFixed();
	if (!isCanonicalPositiveDecimal(text)) throw new RangeError(`Invalid order draft: ${field}`);
	return text;
}

function encodeValue(value: string): string {
	let encoded = "";
	for (const character of value) {
		encoded += PLAIN_VALUE_CHARACTER.test(character) ? character : encodeURIComponent(character);
	}
	return encoded;
}

/**
 * Decodes a value strictly: every `%` starts a valid escape, `+` is a plus sign, and the value must be written
 * exactly as `encodeValue` writes it (uppercase escapes, only for characters that need one), so two different
 * fragments never carry the same parameters and any changed character is caught.
 */
function decodeValue(value: string): string | null {
	if (PERCENT_ESCAPE.test(value)) return null;
	let decoded: string;
	try {
		decoded = decodeURIComponent(value);
	} catch {
		return null;
	}
	if (FORBIDDEN_VALUE_CHARACTER.test(decoded)) return null;
	return encodeValue(decoded) === value ? decoded : null;
}

/** The first eight hex digits of SHA-256 over every parameter but `c`, sorted by name, decoded, joined with `&`. */
export function computeOrderLinkChecksum(parameters: ReadonlyMap<string, string>): string {
	const text = [...parameters]
		.filter(([name]) => name !== "c")
		.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
		.map(([name, value]) => `${name}=${value}`)
		.join("&");
	return bytesToHex(sha256(utf8ToBytes(text))).slice(0, CHECKSUM_LENGTH);
}

/** The rules every draft follows, whatever produced it; returns the first parameter that breaks one. */
function findInvalidField(draft: OrderDraft): string | null {
	if (!NETWORKS.has(draft.network)) return "net";
	if (draft.account !== undefined && !ACCOUNT.test(draft.account)) return "acct";
	const market = parseMarketId(draft.market);
	if (!market || formatMarketId(market) !== draft.market) return "mkt";
	if (!Number.isSafeInteger(draft.assetId)) return "a";
	if (market.kind === "perp" ? !isPerpAssetId(draft.assetId) : !isSpotAssetId(draft.assetId)) return "a";
	if (draft.side !== "buy" && draft.side !== "sell") return "side";
	if (draft.type !== "limit" && draft.type !== "market") return "type";
	if (draft.type === "limit" ? draft.tif === undefined || !TIFS.has(draft.tif) : draft.tif !== undefined) return "tif";
	if (typeof draft.reduceOnly !== "boolean") return "ro";
	if (draft.reduceOnly && market.kind === "spot") return "ro";
	if ((draft.size === undefined) === (draft.notional === undefined)) return "sz";
	if (draft.size !== undefined && !isCanonicalPositiveDecimal(draft.size)) return "sz";
	if (draft.notional !== undefined && !isCanonicalPositiveDecimal(draft.notional)) return "ntl";
	if (draft.type === "limit" ? draft.limitPrice === undefined : draft.limitPrice !== undefined) return "px";
	if (draft.limitPrice !== undefined && !isCanonicalPositiveDecimal(draft.limitPrice)) return "px";
	for (const [field, value] of [
		["tp", draft.takeProfit],
		["sl", draft.stopLoss],
	] as const) {
		if (value === undefined) continue;
		if (draft.reduceOnly || market.kind === "spot" || !isCanonicalPositiveDecimal(value)) return field;
	}
	if (!Number.isSafeInteger(draft.expiresAt) || draft.expiresAt <= 0) return "exp";
	if (!isDraftId(draft.id)) return "id";
	return null;
}

/** The draft with every value in its canonical form: decimals in plain notation without padding, a lowercase account. */
function canonicalDraft(draft: OrderDraft): OrderDraft {
	const market = parseMarketId(draft.market);
	return {
		...draft,
		...(draft.account === undefined ? null : { account: draft.account.toLowerCase() as `0x${string}` }),
		market: market ? formatMarketId(market) : draft.market,
		...(draft.size === undefined ? null : { size: canonicalPositiveDecimal(draft.size, "sz") }),
		...(draft.notional === undefined ? null : { notional: canonicalPositiveDecimal(draft.notional, "ntl") }),
		...(draft.limitPrice === undefined ? null : { limitPrice: canonicalPositiveDecimal(draft.limitPrice, "px") }),
		...(draft.takeProfit === undefined ? null : { takeProfit: canonicalPositiveDecimal(draft.takeProfit, "tp") }),
		...(draft.stopLoss === undefined ? null : { stopLoss: canonicalPositiveDecimal(draft.stopLoss, "sl") }),
	};
}

function toParameters(draft: OrderDraft): Map<ParameterName, string> {
	const values: Partial<Record<ParameterName, string>> = {
		v: ORDER_LINK_VERSION,
		net: draft.network,
		act: ORDER_LINK_ACTION,
		acct: draft.account,
		mkt: draft.market,
		a: String(draft.assetId),
		side: draft.side,
		type: draft.type,
		tif: draft.tif,
		ro: draft.reduceOnly ? "1" : undefined,
		sz: draft.size,
		ntl: draft.notional,
		px: draft.limitPrice,
		tp: draft.takeProfit,
		sl: draft.stopLoss,
		exp: String(draft.expiresAt),
		id: draft.id,
	};
	const parameters = new Map<ParameterName, string>();
	for (const name of PARAMETER_ORDER) {
		const value = values[name];
		if (value !== undefined) parameters.set(name, value);
	}
	parameters.set("c", computeOrderLinkChecksum(parameters));
	return parameters;
}

/** Writes the fragment (without `#`); throws a RangeError for a draft the decoder would refuse or one too long. */
export function encodeOrderFragment(draft: OrderDraft): string {
	const canonical = canonicalDraft(draft);
	const invalid = findInvalidField(canonical);
	if (invalid) throw new RangeError(`Invalid order draft: ${invalid}`);
	const fragment = [...toParameters(canonical)].map(([name, value]) => `${name}=${encodeValue(value)}`).join("&");
	if (fragment.length > ORDER_LINK_MAX_FRAGMENT_LENGTH) throw new RangeError("Order link is too long");
	return fragment;
}

export function buildOrderLink(origin: string, draft: OrderDraft): string {
	return `${new URL(origin).origin}${ORDER_LINK_PATH}#${encodeOrderFragment(draft)}`;
}

function readParameters(fragment: string): Map<string, string> | null {
	if (!FRAGMENT_CHARACTERS.test(fragment)) return null;
	const parameters = new Map<string, string>();
	for (const part of fragment.split("&")) {
		const separator = part.indexOf("=");
		if (separator <= 0) return null;
		const name = part.slice(0, separator);
		const value = decodeValue(part.slice(separator + 1));
		if (!PARAMETER_NAMES.has(name) || parameters.has(name) || value === null) return null;
		parameters.set(name, value);
	}
	return parameters.has("c") ? parameters : null;
}

function readDraft(parameters: ReadonlyMap<string, string>): OrderDraft | null {
	if (!REQUIRED_PARAMETERS.every((name) => parameters.has(name))) return null;
	const read = (name: ParameterName) => parameters.get(name);
	const assetId = read("a");
	const expiresAt = read("exp");
	const ro = read("ro");
	if (assetId === undefined || !CANONICAL_INTEGER.test(assetId)) return null;
	if (expiresAt === undefined || !CANONICAL_INTEGER.test(expiresAt)) return null;
	if (ro !== undefined && ro !== "1") return null;
	const draft = {
		network: read("net"),
		account: read("acct"),
		market: read("mkt"),
		assetId: Number(assetId),
		side: read("side"),
		type: read("type"),
		tif: read("tif"),
		reduceOnly: ro === "1",
		size: read("sz"),
		notional: read("ntl"),
		limitPrice: read("px"),
		takeProfit: read("tp"),
		stopLoss: read("sl"),
		expiresAt: Number(expiresAt),
		id: read("id"),
	} as OrderDraft;
	if (findInvalidField(draft)) return null;
	for (const key of Object.keys(draft) as (keyof OrderDraft)[]) {
		if (draft[key] === undefined) delete draft[key];
	}
	return draft;
}

/**
 * Reads a confirmation-link fragment (with or without its `#`) strictly, in a fixed order: length, structure
 * (a missing `c` included), checksum, a present but unsupported version/action/network, values (a missing required
 * parameter included), then time. `now` is in milliseconds.
 */
export function decodeOrderFragment(fragment: string, options: { now: number }): OrderLinkDecodeResult {
	const body = fragment.startsWith("#") ? fragment.slice(1) : fragment;
	if (body.length === 0) return { ok: false, code: "empty" };
	if (body.length > ORDER_LINK_MAX_FRAGMENT_LENGTH) return { ok: false, code: "too-long" };
	const parameters = readParameters(body);
	if (!parameters) return { ok: false, code: "malformed" };
	if (parameters.get("c") !== computeOrderLinkChecksum(parameters)) return { ok: false, code: "checksum" };
	const version = parameters.get("v");
	const action = parameters.get("act");
	const network = parameters.get("net");
	if (
		(version !== undefined && version !== ORDER_LINK_VERSION) ||
		(action !== undefined && action !== ORDER_LINK_ACTION) ||
		(network !== undefined && !NETWORKS.has(network))
	) {
		return { ok: false, code: "unsupported" };
	}
	const draft = readDraft(parameters);
	if (!draft) return { ok: false, code: "invalid" };
	if (draft.expiresAt * 1000 < options.now - ORDER_LINK_CLOCK_SKEW_SECONDS * 1000)
		return { ok: false, code: "expired" };
	if (draft.expiresAt * 1000 > options.now + (ORDER_LINK_TTL_SECONDS + ORDER_LINK_CLOCK_SKEW_SECONDS) * 1000) {
		return { ok: false, code: "not-yet-valid" };
	}
	return { ok: true, draft };
}

/**
 * Pair indexes of the spot markets a link may draft (BTC, ETH, SOL and HYPE against USDC), pinned per network
 * so a token that copies a name never qualifies. The asset ID is 10000 + the pair index.
 */
export const DRAFT_SPOT_PAIRS: Readonly<Record<DraftNetwork, Readonly<Record<string, number>>>> = {
	mainnet: { "spot:BTC/USDC": 142, "spot:ETH/USDC": 151, "spot:SOL/USDC": 156, "spot:HYPE/USDC": 107 },
	testnet: { "spot:BTC/USDC": 1054, "spot:ETH/USDC": 1137, "spot:SOL/USDC": 1165, "spot:HYPE/USDC": 1035 },
};

/**
 * Whether a link may draft an order on this market: every listed main-DEX perp whose collateral is token 0 (USDC),
 * or one of the pinned spot pairs, whose quote must be token 0 too. Names never decide: a token called USDC at
 * another index does not qualify.
 */
export function isDraftMarket(network: DraftNetwork, entry: MarketEntry): boolean {
	if (entry.quoteToken !== USDC_TOKEN_INDEX || entry.quote !== "USDC") return false;
	if (entry.kind === "perp") return isPerpAssetId(entry.assetId) && entry.id === `perp:${entry.coin}`;
	const pairs = DRAFT_SPOT_PAIRS[network];
	if (!Object.hasOwn(pairs, entry.id)) return false;
	const pairIndex = pairs[entry.id];
	return entry.kind === "spot" && entry.assetId === 10000 + pairIndex && entry.coin === `@${pairIndex}`;
}

/** The directory entry a decoded draft names, when its market ID and asset ID agree and the market may be drafted. */
export function matchDraftMarket(directory: MarketDirectory, draft: OrderDraft): MarketEntry | null {
	if (directory.network !== draft.network) return null;
	const entry = directory.byAssetId.get(draft.assetId);
	if (!entry || entry.id !== draft.market) return null;
	if ((directory.byId.get(entry.id)?.length ?? 0) !== 1) return null;
	return isDraftMarket(directory.network, entry) ? entry : null;
}
