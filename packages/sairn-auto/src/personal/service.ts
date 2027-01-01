import { randomUUID } from "node:crypto";
import { ageOf, type Moment, momentOf } from "../clock.ts";
import type { Receipt } from "../hyperliquid/personal-receipt.ts";
import type { PersonalVenue } from "../hyperliquid/personal-venue.ts";
import { ACTION_LIFETIME_MS, ACTION_MIN_REMAINING_MS, SNAPSHOT_MAX_AGE_MS } from "../limits.ts";
import type { ExecutorAnswer } from "../socket/protocol.ts";
import type { Attempt, PersonalBook } from "./book.ts";
import {
	ensure,
	exactKeys,
	ID_PATTERN,
	isMarket,
	isRequestId,
	METHODS,
	type Message,
	Refused,
	readIntent,
	readScope,
	validInput,
} from "./contract.ts";
import { type Decision, decide, describePlan, increasesRisk, openingLimitWarning, previewDetails } from "./plan.ts";
import { type ActiveProfile, entriesUntil, usableUntil } from "./profile.ts";

type AbstractWallet = Parameters<PersonalVenue["send"]>[0];
const PREVIEW_MS = 120_000;
const HUMAN_MS = 30_000;
type Confirmation = (description: string, signal: AbortSignal) => Promise<boolean>;
interface Preview {
	id: string;
	decision: Decision;
	at: Moment;
	localOnly: boolean;
}
function reply(text: string, data: Record<string, unknown>, isError = false): ExecutorAnswer {
	return { isError, text, data };
}
export function safeError(error: unknown) {
	return error instanceof Refused
		? reply(error.message, { code: error.code }, true)
		: reply("无法完整核对交易所或本机记录。请查原编号，不要重发。", { code: "UNAVAILABLE" }, true);
}
const RESULTS: Record<Receipt["state"], string> = {
	unknown: "结果不明。请在 Sairn 核对，用原编号查单，禁止重发。",
	not_sent: "确认未发送。重新交易须由本人重新预览和确认。",
	rejected: "交易所拒绝或目标委托已成交。请核对，没有重试。",
	open: "交易所仍有挂单，可能已部分成交。",
	filled: "已成交。",
	partial: "已部分成交，请核对剩余数量。",
	canceled: "已撤销，撤单前可能已有成交。",
	updated: "交易所已接受杠杆设置。",
	observed: "交易所当前设置与请求相同，无法单独证明是哪次请求导致。",
	triggered: "已触发，触发不保证成交。请在 Sairn 核对。",
	reviewed: "本人已核对并解除本机阻塞，执行结果以交易所记录为准。",
};
export function describeReceipt(receipt: Receipt) {
	const coverage = {
		verified: " 当前仓位有匹配触发价的市价止损。",
		other_stop: " 当前仓位有其他触发价的市价止损覆盖，请核对新的保护条件。",
		flat: " 当前快照未见该市场仓位，请结合回执核对成交和剩余委托。",
		unverified: " 未核实止损覆盖。请立即在 Sairn 核对仓位，必要时补挂止损或只减仓平仓。",
	};
	const note = receipt.protection ? coverage[receipt.protection] : "";
	return RESULTS[receipt.state] + note;
}
function report(attempt: Attempt) {
	const { plan, receipt } = attempt;
	return reply(
		describeReceipt(receipt),
		{ requestId: plan.intent.requestId, market: plan.intent.market, action: plan.intent.action, ...receipt },
		receipt.protection === "unverified" || ["unknown", "not_sent", "rejected"].includes(receipt.state),
	);
}
function readMessage(input: unknown, p: ActiveProfile, now: number) {
	validInput(input !== null && typeof input === "object" && !Array.isArray(input));
	exactKeys(input as Record<string, unknown>, ["profileId", "network", "method", "args", "askedAt", "access"]);
	const m = input as Message;
	readScope(m.network, m.profileId);
	validInput(m.access === "local" || m.access === "preview");
	if (m.access === "preview") validInput(m.method !== "place_order" && m.method !== "stop_trading");
	ensure(
		m.network === p.network && m.profileId === p.profileId,
		"SESSION_CHANGED",
		"网络或绑定已改变。请本人重新连接智能体。",
	);
	validInput(
		METHODS.includes(m.method) &&
			typeof m.args === "object" &&
			m.args !== null &&
			!Array.isArray(m.args) &&
			Number.isSafeInteger(m.askedAt),
	);
	ensure(Math.abs(now - m.askedAt) <= 5000, "STALE_REQUEST", "请求已过期。");
	return m;
}

export class TradingService {
	readonly #profile: ActiveProfile;
	readonly #book: PersonalBook;
	readonly #venue: PersonalVenue;
	readonly #wallet: () => AbstractWallet;
	readonly #confirm: Confirmation;
	readonly #stop = new AbortController();
	readonly #allowPreview: boolean;
	#busy = false;
	#preview?: Preview;
	constructor(
		book: PersonalBook,
		venue: PersonalVenue,
		wallet: () => AbstractWallet,
		confirm: Confirmation,
		allowPreview = false,
	) {
		const profile = book.active;
		ensure(profile && profile.network === venue.network, "NO_PROFILE", "尚未完成当前网络的账户绑定。");
		this.#profile = profile;
		this.#book = book;
		this.#venue = venue;
		this.#wallet = wallet;
		this.#confirm = confirm;
		this.#allowPreview = allowPreview;
	}
	stop() {
		this.#stop.abort();
		this.#preview = undefined;
		return reply("本次运行已停止新签名。已发出的请求、交易所挂单和 API 钱包授权仍需另行核对。", { stopped: true });
	}
	#remaining(preview: Preview) {
		return Math.ceil(Math.max(0, PREVIEW_MS - ageOf(preview.at, this.#venue.clock)) / 1000);
	}
	/** For the local operator only. Displaying a draft never consumes or promotes it. */
	privateDraft() {
		const preview = this.#preview;
		if (!preview?.localOnly) return "没有待核对的私有草稿。已提交的操作请用 lookup 和原请求编号查单。";
		const seconds = this.#remaining(preview);
		if (!seconds) return "私有草稿已过期，无法提交。请重新核对并预览。";
		const code = preview.id.slice(0, 8);
		return [
			`私有草稿 · ${this.#profile.network} · 未提交 · 剩余约 ${seconds} 秒`,
			describePlan(preview.decision),
			`请求编号 ${preview.decision.plan.intent.requestId}`,
			`输入 review ${code} 逐笔核对，或 discard ${code} 丢弃。此处尚未签名。`,
		].join("\n");
	}
	discardPrivate(code: string) {
		if (this.#busy) return "正在核对操作，未丢弃。请在当前提示中取消。";
		const preview = this.#preview;
		if (!preview?.localOnly || preview.id.slice(0, 8) !== code) return "未找到对应的私有草稿。";
		this.#preview = undefined;
		return "已丢弃这份未提交的私有草稿。交易所委托未变。";
	}
	async answer(input: unknown, disconnected: AbortSignal): Promise<ExecutorAnswer> {
		let ownsSlot = false;
		try {
			const p = this.#profile,
				v = this.#venue;
			const { method, args, access } = readMessage(input, p, v.clock.wallNow());
			const localOnly = access === "preview";
			if (localOnly) {
				ensure(this.#allowPreview, "PREVIEW_DISABLED", "本人未启用私有查询与起草通道。");
				this.#running();
				ensure(!this.#busy, "BUSY", "请等待当前请求结束。");
				ownsSlot = true;
				this.#busy = true;
				const ok = await this.#askPerson(
					"私有 MCP · " +
						p.network +
						" · " +
						method +
						"\n仅允许本次查询或生成草稿，账户数据将交给正在连接的客户端。未亲自发起请拒绝。不会签名。",
					disconnected,
				);
				if (!ok) this.#running();
				ensure(ok, "DECLINED", "本机未同意这次数据请求。");
			}
			if (method === "stop_trading") {
				exactKeys(args, []);
				return this.stop();
			}
			this.#book.check();
			if (method === "get_status") {
				exactKeys(args, []);
				const warning = openingLimitWarning(p.policy);
				return reply("本机绑定状态。滚动额度按本机时间估算，交易所授权和额度会在实际操作前重查。", {
					network: p.network,
					access,
					privateDraftsEnabled: this.#allowPreview,
					confirmation: localOnly ? "operator_review" : "local_confirmation",
					estimatedBudget: this.#book.estimateBudget(p.policy.maxDaily, v.clock.wallNow()),
					mode: p.mode,
					policy: p.policy,
					...(this.#book.hasSessionLimits ? { sessionLimits: true } : {}),
					...(warning ? { openingLimitWarning: warning } : {}),
					expiresAt: usableUntil(p),
					stopped: this.#stop.signal.aborted,
					busy: this.#busy && !ownsSlot,
					unresolved: this.#book.unresolved.map((a) => a.plan.intent.requestId),
				});
			}
			ensure(ownsSlot || !this.#busy, "BUSY", "正在处理另一笔请求，请等待原结果。不会排队或自动重试。");
			ownsSlot = true;
			this.#busy = true;
			if (method === "get_account") {
				exactKeys(args, []);
				return reply(
					p.mode === "disabled" ? "手动模式（disabled），现货和永续分开计入资金。" : "统一账户的资金不可重复相加。",
					await v.account(p),
				);
			}
			if (method === "get_quote") {
				exactKeys(args, ["market"]);
				validInput(isMarket(args.market));
				return reply("报价仅供预览。", await v.quote(p, args.market));
			}
			if (method === "get_order") {
				exactKeys(args, ["requestId"]);
				validInput(isRequestId(args.requestId));
				const attempt = this.#book.find(args.requestId);
				const draft = this.#preview;
				if (
					!attempt &&
					draft &&
					draft.localOnly === localOnly &&
					draft.decision.plan.intent.requestId === args.requestId
				) {
					const seconds = this.#remaining(draft);
					ensure(seconds > 0, "STALE_PREVIEW", "本次预览已过期，未提交。");
					return reply("该编号仍为待确认的预览，未提交。", {
						requestId: args.requestId,
						state: "not_submitted",
						expiresInSeconds: seconds,
						nextStep: localOnly ? "operator_review" : "local_confirmation",
					});
				}
				ensure(attempt, "UNKNOWN_REQUEST", "本机没有该请求的提交记录。不要据此认定交易所没有订单。");
				return await this.#lookup(attempt);
			}
			const signal = AbortSignal.any([this.#stop.signal, disconnected]);
			this.#live(signal);
			if (method === "preview_order") {
				const intent = readIntent(args);
				ensure(p.policy.markets.includes(intent.market), "MARKET_DENIED", "该市场未获本人授权。");
				ensure(!this.#book.find(intent.requestId), "DUPLICATE", "此编号已经使用，请按原编号查单。");
				const decision = decide(p, intent, await v.inputs(p, intent));
				this.#book.checkBudget(decision.plan, decision.charge, v.now());
				this.#live(signal);
				const id = randomUUID();
				this.#preview = { id, decision, at: momentOf(v.clock), localOnly };
				const next = localOnly
					? `请本人在 Sairn 执行器查看 draft，核对后输入 review ${id.slice(0, 8)} 并独立确认。聊天中不能提交。`
					: "请展示以下条件并征得用户明确确认。";
				return reply(`预览，尚未下单。${next}\n${describePlan(decision)}`, {
					network: p.network,
					...(localOnly ? { reviewCode: id.slice(0, 8) } : { previewId: id }),
					nextStep: localOnly ? "operator_review" : "local_confirmation",
					order: previewDetails(decision),
					requestId: intent.requestId,
					expiresInSeconds: PREVIEW_MS / 1000,
					expiresAt: this.#preview.at.wall + PREVIEW_MS,
					state: "not_submitted",
				});
			}
			exactKeys(args, ["previewId", "requestId"]);
			validInput(isRequestId(args.requestId) && typeof args.previewId === "string" && ID_PATTERN.test(args.previewId));
			const prior = this.#book.find(args.requestId);
			if (prior) {
				// The fill is historical, but protection describes the current position.
				if (!prior.receipt.protection) return report(prior);
				try {
					return await this.#lookup(prior);
				} catch (error) {
					const failure = safeError(error);
					return reply(
						`本机已有提交记录，本次未重发。请用原编号查单。\n${failure.text}`,
						{ ...failure.data, requestId: args.requestId },
						true,
					);
				}
			}
			const preview = this.#preview;
			ensure(
				preview &&
					!preview.localOnly &&
					preview.id === args.previewId &&
					preview.decision.plan.intent.requestId === args.requestId,
				"NEED_PREVIEW",
				"预览缺失或已经使用。请按原编号查单或重新预览。",
			);
			this.#preview = undefined;
			return await this.#submit(preview, signal);
		} catch (error) {
			return safeError(error);
		} finally {
			if (ownsSlot) this.#busy = false;
		}
	}
	async #lookup(attempt: Attempt) {
		const { plan, receipt, nonce, owner } = attempt;
		if (["unknown", "open", "partial", "triggered"].includes(receipt.state) || receipt.protection) {
			const current = await this.#venue.lookup(owner, plan, receipt);
			const next = await this.#venue.coverage(owner, plan, current, nonce, "lookup");
			if (JSON.stringify(next) !== JSON.stringify(receipt))
				this.#book.save({ type: "receipt", data: { requestId: plan.intent.requestId, receipt: next } });
		}
		return report(attempt);
	}
	/** Only the human's foreground terminal can promote a private, draft-only preview. No socket command maps here. */
	async review(code: string): Promise<ExecutorAnswer> {
		if (this.#busy) return reply("执行器忙，请稍后确认。", { code: "BUSY" }, true);
		this.#busy = true;
		try {
			const preview = this.#preview;
			ensure(preview?.localOnly && preview.id.slice(0, 8) === code, "NEED_PREVIEW", "未找到对应的私有草稿。");
			this.#preview = undefined;
			return await this.#submit(preview, this.#stop.signal);
		} catch (error) {
			return safeError(error);
		} finally {
			this.#busy = false;
		}
	}
	/** A stopped run also ends every pending question. That is not the person's refusal. */
	#running() {
		ensure(
			!this.#stop.signal.aborted,
			"STOPPED",
			"本次运行已停止，没有提供数据，也没有签名。查单请在执行器窗口输入 lookup 和原请求编号，或用本机客户端。",
		);
	}
	#live(signal: AbortSignal) {
		ensure(!signal.aborted, "STOPPED", "执行器已停止或连接已断开。不会再签名。");
		this.#book.check();
	}
	/** Timers can pause while a laptop sleeps. Check both clocks after the actual decision. */
	async #askPerson(description: string, signal: AbortSignal) {
		const clock = this.#venue.clock;
		const started = momentOf(clock);
		const approval = AbortSignal.any([signal, AbortSignal.timeout(HUMAN_MS), this.#stop.signal]);
		if (approval.aborted) return false;
		const ok = await this.#confirm(description, approval);
		return ok && !approval.aborted && ageOf(started, clock) < HUMAN_MS;
	}
	async #submit(preview: Preview, signal: AbortSignal) {
		const p = this.#profile,
			book = this.#book,
			v = this.#venue;
		const { plan } = preview.decision;
		const { requestId } = plan.intent;
		const checkPreview = () => {
			this.#live(signal);
			ensure(ageOf(preview.at, v.clock) < PREVIEW_MS, "STALE_PREVIEW", "预览已过期，请重新核对。");
		};
		checkPreview();
		const prompt = [
			p.network === "mainnet" ? "主网 · 真实资金" : "测试网 · 测试币",
			`账户 ${p.owner}`,
			...(book.hasSessionLimits ? ["本次运行使用临时金额上限。"] : []),
			...(preview.localOnly ? [`本人核对私有草稿 ${preview.id.slice(0, 8)} · 确认后将提交`] : []),
			...(book.unresolved.some((a) => a.plan.intent.market === plan.intent.market)
				? ["本市场仍有未明操作，请先核对最新仓位和委托。此次为独立操作，不会解除原记录。"]
				: []),
			describePlan(preview.decision),
			`编号 ${requestId}`,
		].join("\n");
		const accepted = await this.#askPerson(prompt, signal);
		if (!accepted) this.#running();
		ensure(accepted, "DECLINED", "本人未确认或确认超时，未签名。");
		checkPreview();
		const start = momentOf(v.clock);
		const fresh = decide(p, plan.intent, await v.inputs(p, plan.intent, plan), plan);
		ensure(JSON.stringify(fresh.plan) === JSON.stringify(plan), "CHANGED", "仓位、杠杆或订单条件变化，请重新预览。");
		const now = v.now(),
			nonce = book.nextNonce(now),
			opening = increasesRisk(plan.intent),
			// A signature of an entry must not outlive the time for entries either.
			expiresAfter = Math.min(now + ACTION_LIFETIME_MS, opening ? entriesUntil(p) : usableUntil(p));
		const check = () => {
			checkPreview();
			ensure(
				!opening || entriesUntil(p) - v.now() >= ACTION_MIN_REMAINING_MS,
				"EXPIRING",
				"授权即将只剩 24 小时，来不及安全提交，未提交。仅接受降低风险的操作。",
			);
			ensure(
				ageOf(start, v.clock) <= SNAPSHOT_MAX_AGE_MS && expiresAfter - v.now() >= ACTION_MIN_REMAINING_MS,
				"EXPIRED",
				"确认后的交易数据已过期，未提交。",
			);
		};
		check();
		book.checkBudget(plan, fresh.charge, now);
		const wallet = this.#wallet();
		check();
		book.save({ type: "reserved", data: { plan, charge: fresh.charge, nonce, expiresAfter } });
		const result = await v.send(wallet, plan, nonce, expiresAfter, check);
		const receipt = await v.coverage(p.owner, plan, result, nonce, "submitted");
		try {
			book.save({ type: "receipt", data: { requestId, receipt } });
		} catch {
			return reply("结果落盘失败，请停止交易并按原编号查单，切勿重试。", { code: "UNKNOWN", requestId }, true);
		}
		const attempt = book.find(requestId);
		validInput(attempt);
		return report(attempt);
	}
}
