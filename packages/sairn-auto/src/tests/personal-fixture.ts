import { randomUUID } from "node:crypto";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { afterEach } from "vitest";
import type { LocalClock } from "../clock.ts";
import type { Post } from "../hyperliquid/http.ts";
import { PersonalVenue } from "../hyperliquid/personal-venue.ts";
import { weightOf } from "../hyperliquid/request-weight.ts";
import { createAgentKey, readAgentKey } from "../keys/agent-key.ts";
import { PersonalBook } from "../personal/book.ts";
import { type Access, MARKETS, type Message, type Method } from "../personal/contract.ts";
import type { Mode, Policy, Profile, SessionAmounts } from "../personal/profile.ts";
import { TradingService } from "../personal/service.ts";
import { temporaryDirectory } from "./harness.ts";

export const OWNER = `0x${"7".repeat(40)}`;
export const SPOT = { market: "spot:BTC/USDC", requestId: "spot-1", action: "buy_spot", notional: "16" };
export const LONG = {
	market: "perp:BTC",
	requestId: "long-1",
	action: "open_long",
	size: "0.00015",
	stopLoss: "96000",
};
export const SET = {
	market: "perp:BTC",
	requestId: "setting-1",
	action: "set_leverage",
	marginMode: "isolated",
	leverage: 3,
};
export const CANCEL = { market: "perp:BTC", requestId: "cancel-1", action: "cancel", oid: 501 };
export const POLICY: Policy = {
	markets: [...MARKETS],
	maxDaily: "75",
	maxPosition: "60",
	maxOrder: "25",
	maxLeverage: 3,
};
export const noAbort = () => new AbortController().signal;
interface Submitted {
	action: {
		type: string;
		cancels?: { a: number; o: number }[];
		orders?: {
			a: number;
			b: boolean;
			p: string;
			s: string;
			r: boolean;
			c: string;
			t: { trigger?: { isMarket: boolean; triggerPx: string; tpsl: string } };
		}[];
		grouping?: string;
		leverage?: number;
	};
	nonce: number;
	expiresAfter: number;
}
export class Fixture {
	now = Date.now();
	clock: LocalClock = { wallNow: () => this.now, monotonicNow: () => this.now, after: () => () => {} };
	directory = temporaryDirectory();
	network: DraftNetwork;
	owner = OWNER;
	agent = "";
	profileId = randomUUID();
	approved = true;
	until = this.now + 6 * 86_400_000;
	roleOwner = OWNER;
	allowed = true;
	region = true;
	mode = "disabled";
	spot = "20";
	hold = "0";
	perp = "25";
	budget = 3000;
	longMax = "0.0004";
	shortMax = "0.0004";
	contract = { name: "BTC", maxLeverage: 40, szDecimals: 5 };
	fillPrice = "100000";
	liquidation = { long: "55000", short: "145000" };
	mark = "100000";
	bid = "99999";
	ask = "100000";
	quoteDelay = 0;
	positionDelay = 0;
	isolated = true;
	leverage = 2;
	orders: Record<string, unknown>[] = [];
	position = "0";
	ack = true;
	incomplete = false;
	stopExists = true;
	rejection = false;
	status: unknown = { status: "unknownOid" };
	postOverride?: (body: Submitted) => unknown;
	infoOverride?: (q: Record<string, unknown>) => unknown;
	submitted: Submitted[] = [];
	reads: string[] = [];
	get weight() {
		return this.reads.reduce((total, type) => total + weightOf(type), this.submitted.length);
	}
	venue: PersonalVenue;
	book: PersonalBook;
	service!: TradingService;
	accepted = true;
	promptTexts: string[] = [];
	confirm?: (description: string, signal: AbortSignal) => Promise<boolean>;
	calls = 0;
	/** Runs once a signature exists, before the venue sends it. */
	signed?: () => void;
	constructor(network: DraftNetwork = "mainnet", bound = true, policy: Policy = POLICY, mode: Mode = "disabled") {
		this.network = network;
		this.mode = mode;
		this.book = PersonalBook.open(this.directory, network);
		this.venue = new PersonalVenue(
			network,
			this.post,
			async () => ({ country: "DE", proxy: false, tradeRestricted: !this.region }),
			this.clock,
		);
		if (bound) {
			this.agent = createAgentKey(this.directory);
			const p: Profile = {
				profileId: this.profileId,
				network,
				owner: this.owner,
				agent: this.agent,
				issuedAt: this.now,
				mode,
				policy,
			};
			this.book.save({ type: "pending", data: p });
			this.book.save({ type: "approved", data: { until: this.until } });
			this.start();
		}
		cleanups.push(() => this.book.close());
	}
	start(allowPreview = true) {
		this.service = new TradingService(
			this.book,
			this.venue,
			() => {
				this.calls++;
				const key = readAgentKey(this.directory, this.agent);
				if (!key) throw new Error("missing test wallet");
				return {
					...key,
					signTypedData: async (message: Parameters<typeof key.signTypedData>[0]) => {
						const signature = await key.signTypedData(message);
						this.signed?.();
						return signature;
					},
				} as typeof key;
			},
			async (text, signal) => {
				this.promptTexts.push(text);
				return this.confirm ? this.confirm(text, signal) : this.accepted;
			},
			allowPreview,
		);
	}
	restart() {
		this.service.stop();
		this.book.close();
		this.book = PersonalBook.open(this.directory, this.network);
		this.venue = new PersonalVenue(
			this.network,
			this.post,
			async () => ({ country: "DE", proxy: false, tradeRestricted: !this.region }),
			this.clock,
		);
		this.start();
	}
	message(method: Method, args: Record<string, unknown> = {}, access: Access = "local"): Message {
		return { network: this.network, profileId: this.profileId, method, args, askedAt: this.now, access };
	}
	send(method: Method, args: Record<string, unknown> = {}, access: Access = "local") {
		return this.service.answer(this.message(method, args, access), noAbort());
	}
	async preview(intent: Record<string, unknown>) {
		const result = await this.send("preview_order", intent);
		if (result.isError) throw new Error(`failed to preview ${result.data.code}`);
		return { requestId: intent.requestId, previewId: result.data.previewId };
	}
	async place(intent: Record<string, unknown>) {
		return this.send("place_order", await this.preview(intent));
	}
	order(props: Record<string, unknown> = {}) {
		return {
			coin: this.contract.name,
			oid: 501,
			side: "A",
			sz: "0.00015",
			origSz: "0.00015",
			limitPx: "101000",
			orderType: "Limit",
			reduceOnly: false,
			isTrigger: false,
			isPositionTpsl: false,
			triggerPx: "0",
			children: [],
			...props,
		};
	}
	protectedOrder() {
		return this.order({ orderType: "Stop Market", isTrigger: true, triggerPx: "96000", reduceOnly: true });
	}
	entryStatus(status: string, remaining = "0") {
		const first = this.submitted[0].action.orders?.[0];
		const order = this.order({
			side: "B",
			origSz: first?.s,
			cloid: first?.c,
			limitPx: first?.p,
			sz: remaining,
			oid: 987,
		});
		return { status: "order", order: { order, status, statusTimestamp: this.now } };
	}
	post: Post = async (path, body) => {
		if (path === "/exchange") {
			const sent = body as Submitted;
			this.submitted.push(sent);
			if (this.postOverride) return this.postOverride(sent);
			if (!this.ack) throw new Error("lost answer");
			const a = sent.action;
			if (a.type === "updateLeverage") {
				this.leverage = a.leverage as number;
				return { status: "ok", response: { type: "default" } };
			}
			if (a.type === "cancel") {
				this.orders = this.orders.filter((o) => !a.cancels?.some((target) => target.o === o.oid));
				return { status: "ok", response: { type: "cancel", data: { statuses: ["success"] } } };
			}
			const [first, child] = a.orders ?? [];
			if (this.rejection)
				return { status: "ok", response: { type: "order", data: { statuses: [{ error: `rejected ${this.owner}` }] } } };
			const size = this.incomplete ? "0.00010" : first.s;
			if (child) {
				this.position = first.b ? size : `-${size}`;
				if (this.stopExists)
					this.orders = [
						this.order({
							orderType: "Stop Market",
							side: first.b ? "A" : "B",
							isTrigger: true,
							reduceOnly: true,
							triggerPx: child.t.trigger?.triggerPx,
							sz: size,
							origSz: child.s,
							limitPx: child.p,
						}),
					];
			} else if (first.r && !first.t.trigger && this.position === (first.b ? `-${size}` : size)) {
				// A full exit can appear before the venue removes an attached stop.
				this.position = "0";
			}
			const row = first.t.trigger
				? { resting: { oid: 987, cloid: first.c } }
				: { filled: { oid: 987, cloid: first.c, totalSz: size, avgPx: this.fillPrice } };
			return {
				status: "ok",
				response: { type: "order", data: { statuses: [row, ...(child ? ["waitingForTrigger"] : [])] } },
			};
		}
		const q = body as { type: string; user?: string; coin?: string };
		this.reads.push(q.type);
		const replaced = this.infoOverride?.(q);
		if (replaced !== undefined) return replaced;
		const spotIndex = this.network === "mainnet" ? 142 : 1054,
			coin = this.network === "mainnet" ? "UBTC" : "UNIT",
			token = this.network === "mainnet" ? 197 : 1129;
		const spotMeta = {
			tokens: [
				{ name: "USDC", index: 0, szDecimals: 2 },
				{ name: coin, index: token, szDecimals: 5 },
			],
			universe: [{ index: spotIndex, name: `@${spotIndex}`, tokens: [token, 0] }],
		};
		const lev = { type: this.isolated ? "isolated" : "cross", value: this.leverage };
		switch (q.type) {
			case "exchangeStatus":
				return { time: this.now };
			case "userRole":
				return q.user === this.owner
					? { role: "user" }
					: this.approved
						? { role: "agent", data: { user: this.roleOwner } }
						: { role: "missing" };
			case "extraAgents":
				return this.approved ? [{ address: this.agent, name: "sairn-ai", validUntil: this.until }] : [];
			case "userAbstraction":
				return this.mode;
			case "legalCheck":
				return { acceptedTerms: this.allowed, userAllowed: true, restrictions: "n" };
			case "userRateLimit":
				return { nRequestsCap: this.budget, nRequestsUsed: 0 };
			case "meta":
				return { collateralToken: 0, universe: [this.contract] };
			case "spotMeta":
				return spotMeta;
			case "spotMetaAndAssetCtxs":
				return [spotMeta, [{ coin: `@${spotIndex}`, markPx: "100000" }]];
			case "l2Book":
				return { coin: q.coin, time: this.now - this.quoteDelay, levels: [[{ px: this.bid }], [{ px: this.ask }]] };
			case "activeAssetData":
				return {
					user: this.owner,
					coin: q.coin,
					leverage: lev,
					maxTradeSzs: [this.longMax, this.shortMax],
					availableToTrade: [this.perp, this.perp],
					markPx: this.mark,
				};
			case "clearinghouseState":
				return {
					time: this.now - this.positionDelay,
					withdrawable: this.perp,
					marginSummary: { accountValue: this.perp },
					assetPositions:
						this.position === "0"
							? []
							: [
									{
										position: {
											coin: this.contract.name,
											szi: this.position,
											leverage: lev,
											entryPx: this.fillPrice,
											positionValue: "15",
											unrealizedPnl: "0",
											liquidationPx: this.position.startsWith("-") ? this.liquidation.short : this.liquidation.long,
										},
									},
								],
				};
			case "spotClearinghouseState":
				return {
					balances: [
						{ coin: "USDC", token: 0, hold: this.hold, total: this.spot },
						{ coin, token, total: "0.0005", hold: "0" },
					],
				};
			case "frontendOpenOrders":
				return this.orders;
			case "orderStatus":
				return this.status;
			default:
				throw new Error("unknown fixture query");
		}
	};
}

/** Deterministic SOL book for both directions, with no external exchange transport. */
export function solFixture(amounts?: SessionAmounts) {
	const f = new Fixture("testnet", true, { ...POLICY, ...amounts, markets: ["perp:SOL"], maxLeverage: 2 });
	f.contract = { name: "SOL", maxLeverage: 20, szDecimals: 2 };
	f.mark = f.fillPrice = f.ask = "100";
	f.bid = "99.99";
	f.longMax = f.shortMax = "0.5";
	f.liquidation = { long: "55", short: "145" };
	return f;
}
const cleanups: (() => void)[] = [];
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
});
