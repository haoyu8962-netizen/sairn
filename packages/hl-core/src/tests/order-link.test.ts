import { describe, expect, it } from "vitest";
import {
	buildOrderLink,
	computeOrderLinkChecksum,
	decodeOrderFragment,
	encodeOrderFragment,
	ORDER_LINK_MAX_FRAGMENT_LENGTH,
	ORDER_LINK_PATH,
	type OrderDraft,
	type OrderLinkErrorCode,
} from "../order-link.ts";

const EXPIRES_AT = 1_797_496_200;
const NOW = (EXPIRES_AT - 300) * 1000;
const DRAFT_ID = "0x53410100a1b2c3d4e5f60718293a4b5c";
const ACCOUNT = "0x00000000000000000000000000000000000000a1";

/** The example of plan §21.2, values written without percent-encoding. */
const PLAN_EXAMPLE: [string, string][] = [
	["v", "1"],
	["net", "mainnet"],
	["act", "order"],
	["mkt", "spot:BTC/USDC"],
	["a", "10142"],
	["side", "buy"],
	["type", "limit"],
	["ntl", "100"],
	["px", "95000"],
	["tif", "Gtc"],
	["exp", String(EXPIRES_AT)],
	["id", DRAFT_ID],
];

function fragmentOf(parameters: [string, string][], checksum = computeOrderLinkChecksum(new Map(parameters))): string {
	return [...parameters, ["c", checksum]].map(([name, value]) => `${name}=${value}`).join("&");
}

/** Replaces or removes parameters and writes a valid checksum, so a test reaches the check after the checksum. */
function withParameters(changes: Record<string, string | null>, base = PLAN_EXAMPLE): string {
	const parameters = new Map(base);
	for (const [name, value] of Object.entries(changes)) {
		if (value === null) parameters.delete(name);
		else parameters.set(name, value);
	}
	return fragmentOf([...parameters]);
}

function codeOf(fragment: string, now = NOW): OrderLinkErrorCode | "ok" {
	const result = decodeOrderFragment(fragment, { now });
	return result.ok ? "ok" : result.code;
}

const PERP_DRAFT: OrderDraft = {
	network: "testnet",
	account: ACCOUNT,
	market: "perp:BTC",
	assetId: 3,
	side: "sell",
	type: "limit",
	tif: "Alo",
	reduceOnly: false,
	size: "0.015",
	limitPrice: "101250.5",
	takeProfit: "90000",
	stopLoss: "105000",
	expiresAt: EXPIRES_AT,
	id: DRAFT_ID,
};

describe("order link checksum", () => {
	it("matches the known value of the plan's example", () => {
		expect(computeOrderLinkChecksum(new Map(PLAN_EXAMPLE))).toBe("7c836997");
	});

	it("decodes the plan's example as written", () => {
		const result = decodeOrderFragment(`#${fragmentOf(PLAN_EXAMPLE, "7c836997")}`, { now: NOW });
		expect(result).toEqual({
			ok: true,
			draft: {
				network: "mainnet",
				market: "spot:BTC/USDC",
				assetId: 10142,
				side: "buy",
				type: "limit",
				tif: "Gtc",
				reduceOnly: false,
				notional: "100",
				limitPrice: "95000",
				expiresAt: EXPIRES_AT,
				id: DRAFT_ID,
			},
		});
	});
});

describe("order link encoding", () => {
	it("round-trips limit, market, reduce-only and account drafts", () => {
		const drafts: OrderDraft[] = [
			PERP_DRAFT,
			{ ...PERP_DRAFT, type: "market", tif: undefined, limitPrice: undefined, size: undefined, notional: "25.5" },
			{
				...PERP_DRAFT,
				account: undefined,
				reduceOnly: true,
				takeProfit: undefined,
				stopLoss: undefined,
				side: "buy",
				tif: "Ioc",
			},
			{
				network: "mainnet",
				market: "spot:HYPE/USDC",
				assetId: 10107,
				side: "sell",
				type: "market",
				reduceOnly: false,
				size: "3",
				expiresAt: EXPIRES_AT,
				id: DRAFT_ID,
			},
		];
		for (const draft of drafts) {
			const expected = Object.fromEntries(Object.entries(draft).filter(([, value]) => value !== undefined));
			expect(decodeOrderFragment(encodeOrderFragment(draft), { now: NOW })).toEqual({ ok: true, draft: expected });
		}
	});

	it("writes parameters in the documented order and keeps market names readable", () => {
		expect(encodeOrderFragment(PERP_DRAFT)).toBe(
			`v=1&net=testnet&act=order&acct=${ACCOUNT}&mkt=perp:BTC&a=3&side=sell&type=limit&tif=Alo&sz=0.015` +
				`&px=101250.5&tp=90000&sl=105000&exp=${EXPIRES_AT}&id=${DRAFT_ID}&c=${computeOrderLinkChecksum(
					new Map([
						["v", "1"],
						["net", "testnet"],
						["act", "order"],
						["acct", ACCOUNT],
						["mkt", "perp:BTC"],
						["a", "3"],
						["side", "sell"],
						["type", "limit"],
						["tif", "Alo"],
						["sz", "0.015"],
						["px", "101250.5"],
						["tp", "90000"],
						["sl", "105000"],
						["exp", String(EXPIRES_AT)],
						["id", DRAFT_ID],
					]),
				)}`,
		);
	});

	it("normalises decimals, the account and the market kind before writing", () => {
		const fragment = encodeOrderFragment({
			...PERP_DRAFT,
			account: ACCOUNT.toUpperCase().replace("0X", "0x") as `0x${string}`,
			market: "PERP:BTC",
			size: "0001.50",
			limitPrice: "1e5",
			takeProfit: "90000.000",
		});
		const result = decodeOrderFragment(fragment, { now: NOW });
		expect(result.ok && result.draft).toMatchObject({
			account: ACCOUNT,
			market: "perp:BTC",
			size: "1.5",
			limitPrice: "100000",
			takeProfit: "90000",
		});
	});

	it("builds the full link on the given origin", () => {
		expect(buildOrderLink("https://app.example/", PERP_DRAFT)).toBe(
			`https://app.example${ORDER_LINK_PATH}#${encodeOrderFragment(PERP_DRAFT)}`,
		);
	});

	it("refuses a draft the decoder would refuse", () => {
		const invalid: Partial<OrderDraft>[] = [
			{ notional: "10" },
			{ size: undefined },
			{ size: "0" },
			{ size: "-1" },
			{ size: "abc" },
			{ type: "market" },
			{ tif: undefined },
			{ limitPrice: undefined },
			{ reduceOnly: true },
			{ market: "spot:BTC/USDC" },
			{ assetId: 10003 },
			{ market: "perp:BTC/USDC" },
			{ id: "0x53410200a1b2c3d4e5f60718293a4b5c" },
			{ account: "0x1234" as `0x${string}` },
			{ expiresAt: 0 },
		];
		for (const change of invalid) {
			expect(() => encodeOrderFragment({ ...PERP_DRAFT, ...change }), JSON.stringify(change)).toThrow(RangeError);
		}
		expect(() =>
			encodeOrderFragment({
				...PERP_DRAFT,
				market: "spot:BTC/USDC",
				assetId: 10142,
				takeProfit: undefined,
				stopLoss: "1",
			}),
		).toThrow(RangeError);
	});
});

describe("order link decimal bounds", () => {
	it("refuses huge exponents and long digit strings quickly, before expanding them", () => {
		const started = performance.now();
		for (const value of ["1e100000000", "1e-100000000", "1".repeat(1_000_000), `0.${"0".repeat(100_000)}1`, "1e41"]) {
			for (const field of ["size", "limitPrice", "takeProfit", "stopLoss"] as const) {
				expect(() => encodeOrderFragment({ ...PERP_DRAFT, [field]: value }), `${field} ${value.slice(0, 20)}`).toThrow(
					RangeError,
				);
			}
			expect(() => encodeOrderFragment({ ...PERP_DRAFT, size: undefined, notional: value })).toThrow(RangeError);
		}
		expect(performance.now() - started).toBeLessThan(1000);
	});

	it("still normalises ordinary exponents", () => {
		const result = decodeOrderFragment(encodeOrderFragment({ ...PERP_DRAFT, size: "1e-7", limitPrice: "1.0125e5" }), {
			now: NOW,
		});
		expect(result.ok && result.draft).toMatchObject({ size: "0.0000001", limitPrice: "101250" });
	});
});

describe("order link decoding errors", () => {
	const valid = withParameters({});

	it("accepts the valid fixture", () => {
		expect(codeOf(valid)).toBe("ok");
	});

	it("reports an empty fragment", () => {
		expect(codeOf("")).toBe("empty");
		expect(codeOf("#")).toBe("empty");
	});

	it("reports a fragment longer than the limit before reading it", () => {
		expect(codeOf("x".repeat(ORDER_LINK_MAX_FRAGMENT_LENGTH + 1))).toBe("too-long");
		expect(codeOf(`#${"x".repeat(ORDER_LINK_MAX_FRAGMENT_LENGTH)}`)).toBe("malformed");
		expect(codeOf(`${valid}&${"x".repeat(ORDER_LINK_MAX_FRAGMENT_LENGTH)}`)).toBe("too-long");
	});

	it("refuses a value that hides another parameter although the checksum text is unchanged", () => {
		const valid = fragmentOf(PLAN_EXAMPLE);
		for (const hidden of ["%26id%3D", "%26id="]) {
			const merged = valid.replace("&id=", hidden);
			expect(merged).not.toBe(valid);
			expect(codeOf(merged), merged).toBe("malformed");
		}
		expect(codeOf(withParameters({ mkt: "perp:A%0AB" }))).toBe("malformed");
	});

	it("reports structural problems as malformed", () => {
		const malformed = [
			"v=1",
			`${valid}&`,
			`&${valid}`,
			valid.replace("&side=", "&&side="),
			valid.replace("side=buy", "side"),
			valid.replace("side=buy", "=buy"),
			`${valid}&zz=1`,
			`${valid}&side=buy`,
			valid.replace(/&c=[0-9a-f]+$/, ""),
			valid.replace("side=buy", "side=b%zzy"),
			valid.replace("side=buy", "side=b%2"),
			valid.replace("side=buy", "side=%E0%A4"),
			valid.replace("side=buy", "side=%62uy"),
			valid.replace("mkt=spot:BTC/USDC", "mkt=spot%3ABTC/USDC"),
			valid.replace("side=buy", "side=b uy"),
			valid.replace("side=buy", "side=b#uy"),
			valid.replace("side=buy", "SIDE=buy"),
		];
		for (const fragment of malformed) expect(codeOf(fragment), fragment).toBe("malformed");
	});

	it("reports a changed value as a checksum mismatch", () => {
		expect(codeOf(valid.replace("ntl=100", "ntl=1000"))).toBe("checksum");
		expect(codeOf(valid.replace(/c=([0-9a-f]+)$/, "c=00000000"))).toBe("checksum");
		expect(codeOf(valid.replace(/c=([0-9a-f]+)$/, (_, c: string) => `c=${c.toUpperCase()}`))).toBe("checksum");
	});

	it("reports a present but unknown version, action or network as unsupported", () => {
		expect(codeOf(withParameters({ v: "2" }))).toBe("unsupported");
		expect(codeOf(withParameters({ act: "cancel" }))).toBe("unsupported");
		expect(codeOf(withParameters({ net: "devnet" }))).toBe("unsupported");
		expect(codeOf(withParameters({ v: "", act: null }))).toBe("unsupported");
		expect(codeOf(withParameters({ net: "Mainnet" }))).toBe("unsupported");
	});

	it("reports each missing required parameter as invalid, and only a missing checksum as malformed", () => {
		for (const name of ["v", "net", "act", "mkt", "a", "side", "type", "exp", "id"]) {
			expect(codeOf(withParameters({ [name]: null })), name).toBe("invalid");
		}
		expect(codeOf(withParameters({ px: null })), "px").toBe("invalid");
		expect(codeOf(withParameters({ tif: null })), "tif").toBe("invalid");
		expect(codeOf(withParameters({ ntl: null })), "sz and ntl").toBe("invalid");
		expect(codeOf(withParameters({ ntl: null, sz: "1" })), "sz instead of ntl").toBe("ok");
		expect(codeOf(fragmentOf(PLAN_EXAMPLE).replace(/&c=[0-9a-f]+$/, ""))).toBe("malformed");
		expect(codeOf(withParameters({ v: null, net: "devnet" }))).toBe("unsupported");
	});

	it("reports values outside the rules as invalid", () => {
		const invalid: Record<string, string | null>[] = [
			{ ntl: "100.0" },
			{ ntl: "0100" },
			{ ntl: "+100" },
			{ ntl: "1e2" },
			{ ntl: "0" },
			{ ntl: "-5" },
			{ ntl: null },
			{ sz: "1" },
			{ px: null },
			{ px: "95000.50" },
			{ tif: null },
			{ tif: "gtc" },
			{ type: "market" },
			{ type: "market", px: null },
			{ type: "stop" },
			{ side: "long" },
			{ side: null },
			{ ro: "1" },
			{ ro: "0" },
			{ tp: "100000" },
			{ sl: "90000" },
			{ a: "142" },
			{ a: "010142" },
			{ a: "100142" },
			{ a: null },
			{ mkt: "spot:btc/usdc".toUpperCase() },
			{ mkt: "SPOT:BTC/USDC" },
			{ mkt: "BTC" },
			{ acct: "0x00000000000000000000000000000000000000A1" },
			{ acct: "0x1234" },
			{ exp: "1.5" },
			{ exp: "0" },
			{ exp: null },
			{ id: "0x53410200a1b2c3d4e5f60718293a4b5c" },
			{ id: DRAFT_ID.toUpperCase().replace("0X", "0x") },
			{ id: null },
		];
		for (const change of invalid) expect(codeOf(withParameters(change)), JSON.stringify(change)).toBe("invalid");
	});

	it("rejects reduce-only and TP/SL where they cannot apply", () => {
		const perp = withParameters({ mkt: "perp:BTC", a: "0" });
		expect(codeOf(perp)).toBe("ok");
		const perpBase = [...new Map(PLAN_EXAMPLE).set("mkt", "perp:BTC").set("a", "0")];
		expect(codeOf(withParameters({ ro: "1" }, perpBase))).toBe("ok");
		expect(codeOf(withParameters({ ro: "1", tp: "99000" }, perpBase))).toBe("invalid");
		expect(codeOf(withParameters({ tp: "99000", sl: "90000" }, perpBase))).toBe("ok");
		expect(codeOf(withParameters({ ro: "1" }))).toBe("invalid");
	});

	it("reads a plus sign literally", () => {
		expect(codeOf(withParameters({ ntl: "+100" }))).toBe("invalid");
		expect(codeOf(withParameters({ ntl: "%2B100" }))).toBe("malformed");
	});

	it("accepts a link inside the clock allowance and rejects one outside it", () => {
		expect(codeOf(valid, (EXPIRES_AT + 30) * 1000)).toBe("ok");
		expect(codeOf(valid, (EXPIRES_AT + 30) * 1000 + 1)).toBe("expired");
		expect(codeOf(valid, (EXPIRES_AT - 630) * 1000)).toBe("ok");
		expect(codeOf(valid, (EXPIRES_AT - 630) * 1000 - 1)).toBe("not-yet-valid");
	});

	it("checks length, structure, checksum, version, values and time in that order", () => {
		const late = (EXPIRES_AT + 3600) * 1000;
		const tooLongAndMalformed = `zz=1&${"x".repeat(ORDER_LINK_MAX_FRAGMENT_LENGTH)}`;
		expect(codeOf(tooLongAndMalformed)).toBe("too-long");
		expect(codeOf(`${valid.replace("ntl=100", "ntl=1000")}&zz=1`)).toBe("malformed");
		expect(codeOf(withParameters({ v: "2" }).replace(/c=[0-9a-f]+$/, "c=00000000"))).toBe("checksum");
		expect(codeOf(withParameters({ v: "2", ntl: "bad" }))).toBe("unsupported");
		expect(codeOf(withParameters({ ntl: "bad" }), late)).toBe("invalid");
		expect(codeOf(valid, late)).toBe("expired");
	});
});

/** Mulberry32: a small seeded generator, so the property run is the same on every machine. */
function seededRandom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const MUTATION_CHARACTERS = "0123456789abcdefABCDEFxyzXYZ.-_~:/@+%&=!$'()*,; #é";

describe("order link single-character changes", () => {
	it("never accepts a link with one character replaced or removed", () => {
		const random = seededRandom(0x5341);
		const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)];
		const drafts: OrderDraft[] = [];
		for (let index = 0; index < 40; index += 1) {
			const isLimit = random() < 0.5;
			const isSpot = random() < 0.3;
			drafts.push({
				network: pick(["mainnet", "testnet"] as const),
				...(random() < 0.5 ? { account: ACCOUNT } : null),
				market: isSpot ? pick(["spot:BTC/USDC", "spot:ETH/USDC"]) : pick(["perp:BTC", "perp:kPEPE", "perp:HYPE"]),
				assetId: isSpot ? 10000 + Math.floor(random() * 2000) : Math.floor(random() * 300),
				side: pick(["buy", "sell"] as const),
				type: isLimit ? "limit" : "market",
				...(isLimit
					? { tif: pick(["Gtc", "Ioc", "Alo"] as const), limitPrice: String(1 + Math.floor(random() * 1e6) / 100) }
					: null),
				reduceOnly: !isSpot && random() < 0.3,
				...(random() < 0.5
					? { size: String(Math.floor(random() * 1e5) / 1000 + 0.001) }
					: { notional: String(10 + Math.floor(random() * 1e4)) }),
				expiresAt: EXPIRES_AT,
				id: `0x53410100${Array.from({ length: 24 }, () => pick([..."0123456789abcdef"])).join("")}`,
			});
		}
		let mutations = 0;
		for (const draft of drafts) {
			const fragment = encodeOrderFragment(draft);
			expect(codeOf(fragment)).toBe("ok");
			for (let position = 0; position < fragment.length; position += 1) {
				const removed = fragment.slice(0, position) + fragment.slice(position + 1);
				expect(codeOf(removed), removed).not.toBe("ok");
				let replacement = pick([...MUTATION_CHARACTERS]);
				while (replacement === fragment[position]) replacement = pick([...MUTATION_CHARACTERS]);
				const replaced = fragment.slice(0, position) + replacement + fragment.slice(position + 1);
				expect(codeOf(replaced), replaced).not.toBe("ok");
				mutations += 2;
			}
		}
		expect(mutations).toBeGreaterThan(10_000);
	});
});

/** Characters from every corner a market name could reach: ASCII, Latin, CJK, emoji, marks, spaces and controls. */
const NAME_CHARACTERS = [
	..."ABCxyz019-_.~!$'()*,;@",
	..."éßÆΩЖ中文한글日本",
	"😀",
	"🇯🇵",
	"\u0301",
	"\u00a0",
	"\u2028",
	"\u200b",
	"\u200d",
	"\u200e",
	"\u202e",
	"\u2066",
	"\ufeff",
	"\u00ad",
	"\u0000",
	"\u0007",
	"\u007f",
	"\u0085",
	"\ud800",
	"\udfff",
	"\ue000",
	"\uffff",
	" ",
	"\t",
	"/",
	"%",
	"&",
	"=",
	"#",
	"+",
	":",
	"?",
];

describe("order link market names", () => {
	it("decodes every draft it encodes to the same draft (seeded property)", () => {
		const random = seededRandom(0x4d4b54);
		const pick = <T>(values: readonly T[]) => values[Math.floor(random() * values.length)];
		let encoded = 0;
		let refused = 0;
		for (let index = 0; index < 3000; index += 1) {
			const name = Array.from({ length: 1 + Math.floor(random() * 6) }, () => pick(NAME_CHARACTERS)).join("");
			const isSpot = random() < 0.5;
			const draft: OrderDraft = {
				...PERP_DRAFT,
				...(isSpot
					? { market: `spot:${name}/USDC`, assetId: 10142, takeProfit: undefined, stopLoss: undefined }
					: { market: `perp:${name}`, assetId: 3 }),
			};
			let fragment: string;
			try {
				fragment = encodeOrderFragment(draft);
			} catch (error) {
				expect(error, JSON.stringify(name)).toBeInstanceOf(RangeError);
				refused += 1;
				continue;
			}
			encoded += 1;
			const expected = Object.fromEntries(Object.entries(draft).filter(([, value]) => value !== undefined));
			expect(decodeOrderFragment(fragment, { now: NOW }), JSON.stringify(name)).toEqual({ ok: true, draft: expected });
		}
		expect(encoded).toBeGreaterThan(100);
		expect(refused).toBeGreaterThan(100);
	});

	it("refuses control, format and bidirectional characters in a name", () => {
		for (const character of [
			"\u0000",
			"\u0085",
			"\u200b",
			"\u200e",
			"\u202e",
			"\u2066",
			"\ufeff",
			"\u00ad",
			"\ud800",
		]) {
			expect(() => encodeOrderFragment({ ...PERP_DRAFT, market: `perp:BT${character}C` }), escape(character)).toThrow(
				RangeError,
			);
		}
	});
});
