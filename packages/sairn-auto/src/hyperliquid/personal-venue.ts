import type { AbstractWallet } from "@nktkas/hyperliquid/signing";
import { EXECUTOR_AGENT_NAME } from "@sairn/hl-core/executor-pairing";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { ageOf, ExchangeClock, type LocalClock, type Moment, momentOf, systemClock } from "../clock.ts";
import { ACTION_LIFETIME_MS, ACTION_SETTLE_MARGIN_MS, READ_TIMEOUT_MS, SNAPSHOT_MAX_AGE_MS } from "../limits.ts";
import { ensure, type Intent, type Market, Refused } from "../personal/contract.ts";
import { type Inputs, increasesRisk, isProtected, type Plan } from "../personal/plan.ts";
import type { ActiveProfile, Mode, Profile } from "../personal/profile.ts";
import { localEnd, usableUntil } from "../personal/profile.ts";
import { readAgents, readLegalAllowed, readOwner, readRequestBudget } from "./account-answers.ts";
import { readInteger, readList, readObject } from "./fields.ts";
import { createPost, getRegion, NoAnswerError, type Post, TESTNET_ORIGIN } from "./http.ts";
import { signPersonal } from "./personal-action.ts";
import { type Receipt, readReceipt, readStatus } from "./personal-receipt.ts";
import {
	accountReport,
	findInstrument,
	type Instrument,
	instruments,
	readable,
	readCapacity,
	readQuote,
	readSnapshot,
	unsigned,
} from "./personal-snapshots.ts";
import { weightOf } from "./request-weight.ts";

const CATALOG_MS = 300_000;
const WINDOW_WEIGHT = 1_100;
const EXIT_RESERVE = 300;
// Measured against the calls in the full setup, trade and reconciliation flows.
const DIRECTORY_WEIGHT = weightOf("meta") + weightOf("spotMeta");
const ACCOUNT_WEIGHT =
	weightOf("clearinghouseState") + weightOf("spotClearinghouseState") + weightOf("frontendOpenOrders");
const ENTRY_PREVIEW_WEIGHT = 88;
const ENTRY_SEND_WEIGHT = 217 + ACCOUNT_WEIGHT; // Includes one exceptional second protection check.
const QUOTE_WEIGHT = 104; // The first one, with the directory.
const PROTECTED_LOOKUP_WEIGHT = weightOf("orderStatus") + weightOf("exchangeStatus") + ACCOUNT_WEIGHT;
const ENDPOINTS = {
	mainnet: { exchange: "https://api.hyperliquid.xyz", region: "https://app.sairn.ai/api/geo" },
	testnet: { exchange: TESTNET_ORIGIN, region: "https://testnet.sairn.ai/api/geo" },
} as const;

export function personalVenue(network: DraftNetwork) {
	const { exchange, region } = ENDPOINTS[network];
	return new PersonalVenue(network, createPost(exchange), (signal) => getRegion(region, signal));
}

const OTHER_NAMED = "已有具名 API 钱包，请先在 Sairn 确认其用途。本机不会覆盖授权。";
const NOT_CONFIRMED = "未能确认该账户的唯一 sairn-ai 授权和归属，请在 Sairn 核对，避免重复签名。";

/** The list and the key's own role agree that no approval exists now. Neither can tell one that was removed before. */
export class NotApprovedError extends Refused {
	constructor() {
		super("APPROVAL", NOT_CONFIRMED);
	}
}

function isAbsent(answer: unknown) {
	const record = readObject(answer);
	return record.status === "unknownOid" && Object.keys(record).length === 1;
}

/** A bounded, demand-only adapter. No endpoint, signer, owner or raw action comes from MCP. */
export class PersonalVenue {
	readonly network: DraftNetwork;
	readonly clock: LocalClock;
	readonly #post: Post;
	readonly #region: (signal: AbortSignal) => Promise<unknown>;
	readonly #exchange: ExchangeClock;
	#usage: { at: Moment; weight: number }[] = [];
	#catalog?: { at: Moment; value: Map<Market, Instrument> };
	constructor(
		network: DraftNetwork,
		post: Post,
		region: (signal: AbortSignal) => Promise<unknown>,
		clock: LocalClock = systemClock,
	) {
		this.network = network;
		this.#post = post;
		this.#region = region;
		this.clock = clock;
		this.#exchange = new ExchangeClock(clock);
	}
	now() {
		const time = this.#exchange.now();
		ensure(time !== null, "CLOCK", "无法可靠核对交易所时间，请校准系统时钟。");
		return time;
	}
	#limit(weight: number, ceiling = WINDOW_WEIGHT) {
		this.#usage = this.#usage.filter((v) => ageOf(v.at, this.clock) < 60_000);
		ensure(
			this.#usage.reduce((sum, v) => sum + v.weight, 0) + weight <= ceiling,
			"RATE_LIMIT",
			"本机一分钟查询预算不足，请稍后重查，不自动重试。",
		);
		if (weight > 0) this.#usage.push({ at: momentOf(this.clock), weight });
	}
	/** Waits, a minute at most, until earlier reads leave room for a first quote and the preview of an entry. */
	async settle(onWait: () => void, signal: AbortSignal) {
		const ceiling = WINDOW_WEIGHT - EXIT_RESERVE - ENTRY_SEND_WEIGHT - ENTRY_PREVIEW_WEIGHT - QUOTE_WEIGHT;
		let used = this.#usage.reduce((sum, v) => sum + (ageOf(v.at, this.clock) < 60_000 ? v.weight : 0), 0);
		let wait = 0;
		for (const { at, weight } of this.#usage) {
			if (used <= ceiling) break;
			const left = 60_000 - ageOf(at, this.clock);
			if (left <= 0) continue;
			used -= weight;
			wait = Math.max(wait, left);
		}
		if (wait === 0) return;
		onWait();
		await new Promise<void>((resolve, reject) => {
			const stop = () => {
				cancel();
				reject(signal.reason);
			};
			const cancel = this.clock.after(wait, () => {
				signal.removeEventListener("abort", stop);
				resolve();
			});
			if (signal.aborted) stop();
			else signal.addEventListener("abort", stop, { once: true });
		});
	}
	async #info(type: string, fields: Record<string, unknown> = {}, signal?: AbortSignal): Promise<unknown> {
		this.#limit(weightOf(type));
		return this.#post("/info", { type, ...fields }, signal ?? AbortSignal.timeout(READ_TIMEOUT_MS));
	}
	async refresh(signal?: AbortSignal) {
		const sent = momentOf(this.clock);
		const time = readInteger(readObject(await this.#info("exchangeStatus", {}, signal)).time);
		ensure(
			this.#exchange.record(time, sent) && Math.abs(this.clock.wallNow() - time) < 30_000,
			"CLOCK",
			"交易所时钟不可用或本机时钟偏差过大。",
		);
		return this.now();
	}
	async #regionCheck(signal: AbortSignal) {
		const verdict = readObject(await this.#region(signal));
		ensure(
			typeof verdict.country === "string" &&
				/^[A-Z]{2}$/.test(verdict.country) &&
				verdict.proxy === false &&
				verdict.tradeRestricted === false,
			"REGION",
			"此地区尚无法确认可交易。",
		);
	}
	async #mode(user: string, signal: AbortSignal): Promise<Mode> {
		const mode = await this.#info("userAbstraction", { user }, signal);
		ensure(mode === "disabled" || mode === "unifiedAccount", "ACCOUNT_MODE", "仅支持手动和统一账户，不会自动切换。");
		return mode;
	}
	async #legal(user: string, signal: AbortSignal) {
		ensure(
			readLegalAllowed(await this.#info("legalCheck", { user }, signal)),
			"LEGAL",
			"条款或交易资格未通过，请本人在 Sairn 核对。",
		);
	}
	async confirmOwner(owner: string, signal = AbortSignal.timeout(READ_TIMEOUT_MS)) {
		const role = readObject(await this.#info("userRole", { user: owner }, signal)).role;
		ensure(role === "user", "OWNER", "需要本人的普通主账户。");
	}
	async prepareOwner(owner: string) {
		const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
		const [mode, , agents] = await Promise.all([
			this.#mode(owner, signal),
			this.confirmOwner(owner, signal),
			this.#agents(owner, signal),
			this.#legal(owner, signal),
			this.#regionCheck(signal),
			this.refresh(signal),
		]);
		ensure(agents.length === 0, "AGENT_EXISTS", OTHER_NAMED);
		return mode;
	}
	/** The mode and the exchange's time once more, for after a question that a person may leave open for days. */
	async recheckMode(owner: string) {
		const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
		const [mode] = await Promise.all([this.#mode(owner, signal), this.refresh(signal)]);
		return mode;
	}
	async #agents(user: string, signal: AbortSignal) {
		return readAgents(await this.#info("extraAgents", { user }, signal));
	}
	/** When the approval ends; null only when it is certain that there is none, which takes the key's role to tell. */
	async #authorization(p: Profile, signal: AbortSignal, verifyOwner: boolean, exclusive = false) {
		ensure(p.network === this.network, "WRONG_NETWORK", "网络不匹配。");
		const [agents, role, mode] = await Promise.all([
			this.#agents(p.owner, signal),
			verifyOwner ? this.#info("userRole", { user: p.agent }, signal) : undefined,
			this.#mode(p.owner, signal),
		]);
		ensure(mode === p.mode, "MODE_CHANGED", "账户模式已变化，请本人核对。");
		// Other named wallets must never mask a replacement or duplicate of this binding.
		const matches = agents.filter((a) => a.name.toLowerCase() === EXECUTOR_AGENT_NAME || a.address === p.agent);
		if (verifyOwner && matches.length === 0 && readObject(role).role === "missing") {
			ensure(!exclusive || agents.length === 0, "AGENT_EXISTS", OTHER_NAMED);
			return null;
		}
		const listed = matches[0];
		ensure(
			(!verifyOwner || readOwner(role) === p.owner) &&
				matches.length === 1 &&
				listed.address === p.agent &&
				listed.name === EXECUTOR_AGENT_NAME &&
				listed.validUntil !== null,
			"APPROVAL",
			NOT_CONFIRMED,
		);
		ensure(
			!exclusive || agents.length === 1,
			"OTHER_APPROVAL",
			"有其他具名授权。请在 Sairn 核对，当前仅允许查询和降低风险。",
		);
		return listed.validUntil;
	}
	async verify(p: Profile, trade = true, signal = AbortSignal.timeout(READ_TIMEOUT_MS)) {
		const [until] = await Promise.all([
			this.#authorization(p, signal, true, trade),
			this.refresh(signal),
			this.#legal(p.owner, signal),
			trade ? this.#regionCheck(signal) : undefined,
		]);
		const now = this.now();
		if (until === null) {
			ensure(p.issuedAt <= now + 2_000, "CLOCK", "交易所时间早于这份绑定的开始时间，请核对系统时钟，不必清理绑定。");
			throw new NotApprovedError();
		}
		ensure(
			p.issuedAt <= now + 2_000 &&
				Math.min(until, localEnd(p)) > now + ACTION_LIFETIME_MS &&
				until <= now + (localEnd(p) - p.issuedAt) + 60_000,
			"EXPIRED",
			"授权到期或期限异常。",
		);
		if ("approvedUntil" in p)
			ensure(p.approvedUntil === until, "APPROVAL_CHANGED", "授权有效期已改变。请本人重新核对。");
		return until;
	}
	async revoked(p: Profile) {
		const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
		const [agents, role] = await Promise.all([
			this.#agents(p.owner, signal),
			this.#info("userRole", { user: p.agent }, signal),
		]);
		return (
			readObject(role).role === "missing" &&
			!agents.some((a) => a.name === EXECUTOR_AGENT_NAME || a.address === p.agent)
		);
	}
	async #directory(signal: AbortSignal) {
		if (this.#catalog && ageOf(this.#catalog.at, this.clock) < CATALOG_MS) return this.#catalog.value;
		const at = momentOf(this.clock);
		const [perp, spot] = await Promise.all([this.#info("meta", {}, signal), this.#info("spotMeta", {}, signal)]);
		const value = instruments(this.network, perp, spot);
		this.#catalog = { at, value };
		return value;
	}
	async #account(user: string, signal: AbortSignal) {
		const [perp, spot, orders] = await Promise.all(
			["clearinghouseState", "spotClearinghouseState", "frontendOpenOrders"].map((type) =>
				this.#info(type, { user }, signal),
			),
		);
		return readSnapshot(perp, spot, orders);
	}
	#fresh(time: number) {
		const age = this.now() - time;
		ensure(
			age >= -2_000 && age <= SNAPSHOT_MAX_AGE_MS,
			"STALE_ACCOUNT",
			"持仓快照过期或时间异常。请按原编号核对订单，不要重发。",
		);
	}
	async account(p: ActiveProfile) {
		this.#limit(0, 550);
		const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
		const [data, directory, until] = await Promise.all([
			this.#account(p.owner, signal),
			this.#directory(signal),
			this.#authorization(p, signal, false),
			this.refresh(signal),
		]);
		ensure(until === p.approvedUntil && usableUntil(p) > this.now(), "EXPIRED", "授权已失效。");
		this.#fresh(data.time);
		return {
			...accountReport(data, directory, p.mode === "unifiedAccount"),
			mode: p.mode,
			scope: "主交易所及支持的四个现货交易对，不含子账户、其他交易所和 TWAP。",
		};
	}
	async #market(
		p: ActiveProfile,
		id: Market,
		signal: AbortSignal,
		action?: Intent["action"],
	): Promise<Omit<Inputs, "account">> {
		const market = findInstrument(await this.#directory(signal), id);
		const { coin } = market;
		if (action === "cancel") return { market };
		const leverage = action === "set_leverage";
		const [active, book] = await Promise.all([
			market.kind === "perp"
				? this.#info("activeAssetData", { user: p.owner, coin }, signal)
				: this.#info("spotMetaAndAssetCtxs", {}, signal),
			leverage ? undefined : this.#info("l2Book", { coin }, signal),
		]);
		if (market.kind === "perp") {
			const capacity = readCapacity(active, p.owner, coin);
			return { market, capacity, ...(leverage ? {} : { quote: readQuote(market, capacity.mark, book, this.now()) }) };
		}
		const [metadata, ctxs] = readList(active);
		const live = findInstrument(instruments(this.network, null, metadata), id);
		readable(live.assetId === market.assetId && live.token === market.token && live.szDecimals === market.szDecimals);
		const selected = readList(ctxs)
			.map(readObject)
			.filter((c) => c.coin === coin);
		readable(selected.length === 1);
		return { market, quote: readQuote(market, unsigned(selected[0].markPx, true), book, this.now()) };
	}
	async quote(p: ActiveProfile, id: Market) {
		this.#limit(0, 550);
		const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
		const [until] = await Promise.all([this.#authorization(p, signal, false), this.refresh(signal)]);
		ensure(until === p.approvedUntil && usableUntil(p) > this.now(), "EXPIRED", "授权已失效。");
		const { market, quote, capacity } = await this.#market(p, id, signal);
		return { market: id, sizeDecimals: market.szDecimals, maxLeverage: market.maxLeverage, quote, capacity };
	}
	async inputs(p: ActiveProfile, intent: Intent, approved?: Plan): Promise<Inputs> {
		const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
		const opening = increasesRisk(intent);
		// A spot sale is a trade under Sairn's regional rules. Only explicit
		// perpetual exits, TP/SL and cancels may use the exit path.
		const trade = opening || intent.action === "sell_spot";
		// Keep 300 of 1100 for a reduce-only preview and send (259 + 40 on a cold
		// directory). Even a run of exit previews must leave room to send.
		if (trade) {
			const cold = !this.#catalog || ageOf(this.#catalog.at, this.clock) >= CATALOG_MS - READ_TIMEOUT_MS;
			const cost = ENTRY_SEND_WEIGHT + (approved ? 0 : ENTRY_PREVIEW_WEIGHT) + (cold ? DIRECTORY_WEIGHT : 0);
			this.#limit(0, WINDOW_WEIGHT - EXIT_RESERVE - cost);
		} else if (!approved) this.#limit(0, WINDOW_WEIGHT - EXIT_RESERVE);
		if (approved) {
			const [, budget, lookup, child] = await Promise.all([
				this.verify(p, trade, signal),
				opening ? this.#info("userRateLimit", { user: p.owner }, signal) : undefined,
				approved.type === "order" ? this.#lookup(p.owner, approved.cloid, signal) : undefined,
				approved.type === "order" && approved.stop ? this.#lookup(p.owner, approved.stop.cloid, signal) : undefined,
			]);
			ensure(
				!opening || readRequestBudget(budget) >= 1000,
				"REQUEST_BUDGET",
				"账户请求额度不足，已为减仓或撤单保留余量。",
			);
			if (approved.type === "order") ensure(isAbsent(lookup), "DUPLICATE", "交易所已知该编号，请先查单。");
			if (approved.type === "order" && approved.stop)
				ensure(isAbsent(child), "DUPLICATE", "交易所已知该保护单编号，请先查单。");
		} else {
			const [until] = await Promise.all([this.#authorization(p, signal, false, trade), this.refresh(signal)]);
			ensure(until === p.approvedUntil && usableUntil(p) > this.now(), "EXPIRED", "授权已失效。");
		}
		ensure(
			!opening || usableUntil(p) - this.now() > 86_400_000,
			"EXPIRING",
			"授权不足 24 小时，仅接受降低风险的操作。",
		);
		const [market, account] = await Promise.all([
			this.#market(p, intent.market, signal, intent.action),
			this.#account(p.owner, signal),
		]);
		this.#fresh(account.time);
		return { ...market, account };
	}
	#lookup(user: string, oid: string | number, signal: AbortSignal) {
		return this.#info("orderStatus", { user, oid }, signal);
	}
	async coverage(
		owner: string,
		plan: Plan,
		receipt: Receipt,
		nonce: number,
		phase: "submitted" | "lookup",
	): Promise<Receipt> {
		if (plan.type !== "order" || !plan.stop || ["rejected", "not_sent"].includes(receipt.state)) return receipt;
		const signal = AbortSignal.timeout(3_000);
		const hasFill = !!receipt.filledSize && receipt.filledSize !== "0";
		const earliest = Math.max(nonce, receipt.statusAt ?? nonce);
		const trigger = plan.stop.trigger;
		const inspect = async (): Promise<NonNullable<Receipt["protection"]>> => {
			const snapshot = await this.#account(owner, signal);
			if (snapshot.time < earliest) return "unverified";
			this.#fresh(snapshot.time);
			if (isProtected(snapshot, plan.coin, trigger)) return "verified";
			if (isProtected(snapshot, plan.coin)) return "other_stop";
			const settled = receipt.state === "filled" || receipt.state === "partial" || receipt.state === "canceled";
			if (
				phase !== "lookup" ||
				!settled ||
				snapshot.positions.some((pos) => pos.coin === plan.coin && pos.size !== "0")
			)
				return "unverified";
			// The snapshot time is retrieval time, not a guarantee that the node
			// has seen the fill. Wait through expiry and allow time for a late status.
			const flatAfter = Math.max(nonce + ACTION_LIFETIME_MS, earliest) + ACTION_SETTLE_MARGIN_MS;
			const noFill = receipt.state === "canceled" && receipt.filledSize === "0";
			return noFill || Math.min(this.now(), snapshot.time) > flatAfter ? "flat" : "unverified";
		};
		try {
			let protection = await inspect();
			// Both the position and the attached stop may appear after the fill.
			if (phase === "submitted" && hasFill && protection === "unverified") {
				await new Promise<void>((resolve) => setTimeout(resolve, 150));
				signal.throwIfAborted();
				protection = await inspect();
			}
			return { ...receipt, protection };
		} catch {}
		return { ...receipt, protection: "unverified" };
	}
	async lookup(owner: string, plan: Plan, previous: Receipt): Promise<Receipt> {
		// A protected lookup can read order status, the clock and one account snapshot.
		this.#limit(0, WINDOW_WEIGHT - EXIT_RESERVE - PROTECTED_LOOKUP_WEIGHT);
		const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
		if (plan.type === "updateLeverage") {
			const actual = readCapacity(
				await this.#info("activeAssetData", { user: owner, coin: plan.coin }, signal),
				owner,
				plan.coin,
			);
			return actual.marginMode === plan.after.marginMode && actual.leverage === plan.after.leverage
				? { state: "observed" }
				: previous;
		}
		const oid = plan.type === "cancel" ? plan.target.oid : plan.cloid;
		const [result] = await Promise.all([
			this.#lookup(owner, oid, signal),
			plan.type === "order" && plan.stop ? this.refresh(signal) : undefined,
		]);
		return readStatus(result, plan, previous);
	}
	async send(
		wallet: AbstractWallet,
		plan: Plan,
		nonce: number,
		expiresAfter: number,
		check: () => void,
	): Promise<Receipt> {
		let sent = false;
		try {
			this.#limit(1);
			check();
			const body = await signPersonal(wallet, this.network, plan, nonce, expiresAfter);
			check();
			sent = true;
			const answer = await this.#post("/exchange", body, AbortSignal.timeout(8_000));
			return readReceipt(answer, plan);
		} catch (error) {
			return { state: !sent || (error instanceof NoAnswerError && error.isUnsent) ? "not_sent" : "unknown" };
		}
	}
}
