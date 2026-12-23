import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { DRAFT_SPOT_PAIRS } from "@sairn/hl-core/order-link";
import Big, { type RoundingMode } from "big.js";
import type { AccountView } from "../account-view.ts";
import type { StopAnswer } from "../executor.ts";
import { UnsafePathError } from "../journal/directory.ts";
import { AlreadyRunningError } from "../journal/instance-lock.ts";
import { JournalDamagedError, JournalMissingError, JournalUnavailableError } from "../journal/journal-file.ts";
import { JournalNewerError, type OrderAttempt } from "../journal/ledger.ts";
import type { OtherTrades, StoppedBy } from "../journal/records.ts";
import { LimitSettingsError } from "../limits.ts";
import type { OutsideStop } from "../observer.ts";
import type { Refusal, RefusalCode } from "../refusal.ts";
import { PORT_REASON } from "../settlement.ts";
import type { BuyingState, ExecutorStatus } from "../status.ts";

const HOUR = 60 * 60 * 1_000;

export function formatUsd(value: string, rounding: RoundingMode = Big.roundHalfUp): string {
	const [whole, fraction] = Big(value).toFixed(2, rounding).split(".");
	return `${whole.replace(/\B(?=(\d{3})+$)/g, ",")}.${fraction}`;
}

/** Whole numbers with separators, digits after the point as they are. */
export function formatNumber(value: string): string {
	const [whole, fraction] = Big(value).toFixed().split(".");
	const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ",");
	return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/** Never less than it is: whoever comes back after that time must not have to wait again. */
export function formatDuration(ms: number): string {
	if (ms >= 48 * HOUR) return `${Math.ceil(ms / (24 * HOUR))} 天`;
	if (ms >= HOUR) return `${Math.ceil(ms / HOUR)} 小时`;
	if (ms >= 60_000) return `${Math.ceil(ms / 60_000)} 分钟`;
	return `${Math.ceil(ms / 1_000)} 秒`;
}

function baseOf(market: string): string {
	return market.replace(/^spot:/, "").replace(/\/USDC$/, "");
}

const SIDES = { buy: "买入", sell: "卖出" } as const;

const NOT_SENT_REASONS: Readonly<Record<string, string>> = {
	stopped: "准备过程中收到了停止",
	permit: "读不到买入许可文件，没法确认有没有人停止过",
	journal: "账本或锁文件读不到，或者刚被移走、替换或改动",
	clock: "时间校准失效",
	"too-late": "订单剩余的有效时间不足 5 秒（准备太久，或者授权马上到期）",
	stale: "向交易所问到的内容已经过时",
	expired: "授权已到期，或只剩 24 小时以内，不能再买入",
	closing: "执行器正在关闭",
	"too-old": "请求等得太久，AI 已经不再等它的结果",
};

/** The text of an own reason; the port's is shown as it is and named as such. */
function notSentReason(reason: string): string {
	if (reason.startsWith(PORT_REASON)) return `交易所接口给的原因是 ${reason.slice(PORT_REASON.length)}`;
	return Object.hasOwn(NOT_SENT_REASONS, reason) ? NOT_SENT_REASONS[reason] : reason;
}

const NOT_AUTHORIZED_REASONS: Readonly<Record<string, string>> = {
	"never-authorized": "还没有授权",
	"agent-not-listed": "交易所上没有这把钥匙的授权",
	"agent-without-name": "这把钥匙批准了，但交易所的列表里没有它：多半是批准时没有填名字",
	"approval-ended": "这把钥匙的授权已经到期，没有启用",
	"no-end": "交易所没有给出这把钥匙的到期时间，没有启用",
	"no-permit": "买入许可文件写不进去，没有启用",
};

const CANNOT_SETTLE_REASONS: Readonly<Record<string, string>> = {
	"no-open-question": "这个编号没有等待人工核对的订单",
	"too-early": "还不能确认这笔订单不会再成交，现在不能人工登记",
	"no-clear-no": "交易所没有明确回答“没有这笔订单”，不能登记为没有成交",
};

const DATA_SOURCES: Readonly<Record<string, string>> = {
	time: "交易所时间",
	"spot-meta": "市场列表",
	order: "历史订单",
	permissions: "授权状态",
	market: "行情",
	account: "账户信息",
	activity: "挂单和成交记录",
	holdings: "账户里的其他资产",
};

const DELETE_THE_KEY = "请到 Hyperliquid 网页的 API 页面删除这把钥匙";
const STOP_AT_RISK = `买入已经停止，但不能确认已经写进磁盘，重启后可能失效，${DELETE_THE_KEY}`;
const OTHERS_MAY_BUY = `不能确认买入已经停止，别的执行器可能还在买入，${DELETE_THE_KEY}`;
const STOP_FAILED = `没能停止买入，执行器可能还会继续买入，${DELETE_THE_KEY}`;

export function describeStop({ isDurable, mayOthersBuy, buyInFlight, seesOrders }: StopAnswer): string {
	const stopped = "已停止买入，要由人重新授权才能恢复。卖出不受影响。";
	const lines = [isDurable && !mayOthersBuy ? stopped : `${mayOthersBuy ? OTHERS_MAY_BUY : STOP_AT_RISK}。`];
	if (buyInFlight) lines.push(`编号 ${buyInFlight} 的买入已经发给交易所，撤不回来，结果还不清楚。`);
	if (!seesOrders) lines.push("这个目录已经不归这个执行器，别的执行器可能正在发送买入。");
	return lines.join("");
}

function describePrice(value: string | null): string {
	return value === null ? "没有" : formatNumber(value);
}

export function describeAccount({ usdc, markets, problem }: AccountView): string[] {
	const describeHolding = ({ total, available }: AccountView["usdc"], name: string) =>
		`${formatNumber(total)} ${name}${Big(total).eq(available) ? "" : `（可用 ${formatNumber(available)}）`}`;
	const coins = markets
		.filter(({ total }) => Big(total).gt(0))
		.map((market) => describeHolding(market, baseOf(market.id)));
	return [
		`余额：${[describeHolding(usdc, "USDC"), ...coins].join("、")}（只列能交易的币）`,
		...markets.map(({ id, mark, bestBid, bestAsk }) => {
			return `${baseOf(id)}：标记价 ${formatNumber(mark)}，买一 ${describePrice(bestBid)}，卖一 ${describePrice(bestAsk)}`;
		}),
		...(problem ? [`现在不能买入：${describeRefusal(problem)}`] : []),
	];
}

const HOLDINGS: Readonly<Record<string, string>> = {
	"sub-accounts": "子账户",
	"led-vaults": "自己开的金库",
	"vault-deposits": "金库存款",
	staking: "质押",
	"borrow-lend": "借贷",
	"perp-positions": "永续仓位",
};

export const SWITCH_ACCOUNT = "要换账户，先到原来的账户在 API 页面删除旧钥匙，再把这个目录改名留存，然后重新授权";

const PRIVATE_RULE = "必须是你自己的、别人不能读写的普通文件或目录：文件 chmod 600，目录 chmod 700";

type Describe = (detail: Readonly<Record<string, string>>) => string;

const REFUSALS: Readonly<Record<RefusalCode, Describe>> = {
	INVALID_REQUEST: ({ field }) => `请求内容有误（${field}）`,
	REQUEST_ID_REUSED: ({ requestId }) => `编号 ${requestId} 已经用于另一笔不同的订单，先查原来那一笔的结果`,
	CLOSED: () => "执行器正在关闭",
	BUSY: () => "正在处理另一笔请求，一次只处理一笔",
	IN_PROGRESS: () => "同一笔请求正在处理中",
	JOURNAL_UNAVAILABLE: ({ reason }) =>
		`账本写不进去，什么都不会再发出；刚才这一步有没有记下，要重启后看状态（${reason}）`,
	LIMITS_UNREADABLE: ({ reason }) =>
		`config.json 里的限额设置有误或读不出来，不能买入（${reason === "UNSAFE_PATH" ? PRIVATE_RULE : reason}）`,
	NOT_AUTHORIZED: ({ reason, owner, agents }) => {
		if (reason === "other-account")
			return `这把钥匙是另一个账户 ${owner} 批准的，没有启用；请到那个账户的 API 页面删除它`;
		if (reason === "other-agents") return `账户里还有别的钥匙，请先在 API 页面删除：${agents}`;
		return NOT_AUTHORIZED_REASONS[reason];
	},
	AUTH_EXPIRED: () => "授权已经到期，不再发出任何订单",
	AUTH_EXPIRING: () => "授权只剩 24 小时以内，只能卖出，不能买入",
	STOPPED: () => "已经停止买入，需要由人重新授权",
	PERMIT_UNREADABLE: () => "读不到买入许可文件，现在不能买入，也没法确认有没有人停止过",
	PENDING_UNKNOWN: ({ side, requestId }) =>
		side === "sell"
			? `这个市场上一笔卖出 ${requestId} 的结果还不清楚，先等它不可能再成交`
			: `订单 ${requestId} 的结果还不清楚，弄清之前不再买入`,
	DATA_UNAVAILABLE: ({ source }) => `没有及时读到可靠的${DATA_SOURCES[source] ?? "交易所数据"}`,
	LEGAL_NOT_ALLOWED: () =>
		"交易所条款状态不允许买入（没有接受条款，或者受到限制），请用这个账户登录 Hyperliquid 网页查看",
	ACCOUNT_MODE: ({ mode }) =>
		`账户类型是 ${mode}，只支持 Standard（disabled）；请到 Hyperliquid 网页的账户类型（Account Type）里改成 Standard`,
	NOT_DEDICATED: ({ holdings }) => {
		const names = holdings.split(", ").map((name) => HOLDINGS[name] ?? name);
		return `账户里还有现货以外的东西（${names.join("、")}），请换一个专门给 AI 用的账户，或者先清空`;
	},
	OPEN_ORDERS: ({ count }) => `账户里有 ${count} 笔挂单，不是执行器下的，撤掉之后才能买入`,
	OTHER_TRADES: ({ count }) => `账户里有 ${count} 笔成交不是执行器下的，要由人重新启动执行器并确认之后才能买入`,
	REQUEST_BUDGET: ({ left }) => `交易所剩余请求次数只有 ${left}，留给卖出用`,
	MARKET_NOT_ALLOWED: ({ market }) => `${market} 不在允许的市场里`,
	PRICE_OFF_TICK: ({ price, example }) => `价格 ${price} 不符合最小变动单位，可以用 ${example}`,
	PRICE_OUT_OF_RANGE: ({ price, worst }) =>
		price ? `价格 ${formatNumber(price)} 偏离行情太多，最差只接受 ${formatNumber(worst)}` : "行情价格异常",
	SIZE_PRECISION: ({ size, maxDecimals }) => `数量 ${size} 的小数太多，最多 ${maxDecimals} 位`,
	BELOW_MINIMUM: ({ notional, minimum }) => `金额 ${formatNumber(notional)} USDC 低于最低 ${minimum} USDC`,
	ORDER_LIMIT: ({ notional, limit }) => `金额 ${formatNumber(notional)} USDC 超过单笔上限 ${formatUsd(limit)} USDC`,
	DAILY_LIMIT: ({ used, limit }) =>
		`24 小时内已用 ${formatNumber(used)} USDC，这一笔会超过上限 ${formatUsd(limit)} USDC`,
	TOO_FREQUENT: ({ rule, limit }) => {
		if (rule === "interval") return "两次买入之间至少隔 5 秒";
		if (rule === "requests") return "一分钟内向交易所问得太多，剩下的留给卖出";
		return `24 小时内的买入次数已到上限 ${limit} 次`;
	},
	INSUFFICIENT_BALANCE: ({ needed, available }) =>
		`余额不够：需要 ${formatNumber(needed)}，可用 ${formatNumber(available)}`,
	DUPLICATE_ORDER: ({ requestId }) =>
		`交易所上已经有编号 ${requestId} 的订单，但账本里没有它发出过的记录；账本不完整，已停止买入`,
	NOT_SENT: ({ reason, isRecorded }) =>
		`没有发出：${notSentReason(reason)}${isRecorded === "true" ? "" : "。没法确认这一点已经记进账本；重启后先看状态，这一笔可能显示为结果不明"}`,
	CANNOT_SETTLE: ({ reason }) => CANNOT_SETTLE_REASONS[reason],
	AGENT_REUSED: () => "这把钥匙以前用过，请换一把新的",
	ACCOUNT_MISMATCH: () => `账户和之前授权的不是同一个。${SWITCH_ACCOUNT}`,
};

export function describeRefusal({ code, detail, retryAfterMs }: Refusal): string {
	const wait = retryAfterMs === undefined ? "" : `（${formatDuration(retryAfterMs)}后可以再试）`;
	const risk = detail.mayOthersBuy === "true" ? OTHERS_MAY_BUY : STOP_AT_RISK;
	const warning = detail.isStopDurable === "false" ? `。${risk}` : "";
	return `${REFUSALS[code](detail)}${wait}${warning}`;
}

export function describeOrder(order: OrderAttempt): string {
	const { side, market, size, filledSize, averagePrice, limitPrice, reason } = order;
	const base = baseOf(market);
	switch (order.state) {
		case "executed": {
			if (filledSize === null) {
				const counted = side === "buy" ? "（按最高金额计入限额）" : "";
				return `${SIDES[side]} ${base}：已成交，成交数量未知${counted}`;
			}
			const total = Big(filledSize)
				.times(averagePrice ?? limitPrice)
				.toFixed();
			const price =
				averagePrice === null
					? `成交均价未知，${side === "buy" ? "最多" : "至少"} ${formatNumber(total)} USDC`
					: `均价 ${formatNumber(averagePrice)}，共 ${formatUsd(total)} USDC`;
			const partial = Big(filledSize).lt(size) ? `（要求 ${size}，只成交了一部分）` : "";
			return `${SIDES[side]} ${filledSize} ${base}${partial}，${price}`;
		}
		case "rejected":
			return `${SIDES[side]} ${size} ${base}：没有成交（${reason ?? "被拒绝"}）`;
		case "not-sent":
			return `${SIDES[side]} ${size} ${base}：没有发出（${notSentReason(reason ?? "")}）`;
		case "not-executed":
			return `${SIDES[side]} ${size} ${base}：经人工核对，没有成交${side === "buy" ? "（24 小时内仍按最高金额计入限额）" : ""}`;
		default:
			return `${SIDES[side]} ${size} ${base}：结果不明（可能已成交，也可能没有）`;
	}
}

const STOPPED_BY: Readonly<Record<StoppedBy, string>> = {
	ai: "由 AI 停止",
	person: "由你停止",
	executor: "执行器自己停止",
	outside: "买入许可文件不见了，或者不是给这次授权的；谁停的没有记录",
};

const BUYING: Readonly<Record<BuyingState, string>> = {
	allowed: "可以买入",
	"not-authorized": "还没有授权",
	"waiting-for-outcome": "暂停买入：有订单结果不明",
	"waiting-for-review": "暂停买入：账户里有不是执行器下的成交",
	stopped: "已停止买入",
	"permit-unreadable": "读不到买入许可文件，现在不能买入",
	expiring: "授权只剩 24 小时以内，只能卖出",
	expired: "授权已到期，什么都不会发出",
	"journal-unavailable": "账本写不进去，什么都不会发出",
};

export function describeBuying(state: BuyingState): string {
	return BUYING[state];
}

function pad(value: number): string {
	return String(value).padStart(2, "0");
}

export function formatTime(ms: number): string {
	const date = new Date(ms);
	const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
	return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatClock(ms: number): string {
	return `${formatTime(ms).slice(11)}:${pad(new Date(ms).getSeconds())}`;
}

export function describeOtherTrades(trades: OtherTrades, network: DraftNetwork): string {
	const { count, coin, side, size, price, time } = trades;
	const market = Object.entries(DRAFT_SPOT_PAIRS[network]).find(([, pair]) => coin === `@${pair}`);
	const last = `${formatTime(time)} ${SIDES[side]} ${size} ${market ? baseOf(market[0]) : coin}，价格 ${formatNumber(price)}`;
	return `不是执行器下的成交：${count} 笔，最近一笔是 ${last}`;
}

const REVOKE_REMINDER =
	"提醒：这里的停止和到期只是本机刹车。要让钥匙彻底失效，请到 Hyperliquid 网页的 API 页面删除它。";

const FILES_ONLY = "以上只是磁盘上的内容：正在运行的执行器如果写不进磁盘，它知道的停止、故障或订单结果这里看不到。";

export function describeStatus(status: ExecutorStatus): string[] {
	const { authorization, stop, usage, limits, unresolved, recent } = status;
	const lines = [`网络：${status.network === "mainnet" ? "主网" : "测试网"}`, `状态：${BUYING[status.buying]}`];
	if (stop) lines.push(`停止：${formatTime(stop.at)} ${STOPPED_BY[stop.by]}`);
	if (status.isStopDurable === false) lines.push(`注意：${status.mayOthersBuy ? OTHERS_MAY_BUY : STOP_AT_RISK}。`);
	if (authorization) lines.push(`授权到期：${formatTime(authorization.validUntil)}`);
	const estimate = usage.isEstimate ? "；按本机时间估算，买入前会用交易所时间再核对" : "";
	lines.push(
		`24 小时买入：已用 ${formatUsd(usage.spentUsd, Big.roundUp)} USDC，还可用 ${formatUsd(usage.remainingUsd, Big.roundDown)} USDC（${usage.orders} 笔${estimate}）`,
		`单笔上限：${formatUsd(limits.maxOrderUsd)} USDC；卖出没有单笔上限`,
	);
	for (const order of unresolved) lines.push(`结果不明：${order.requestId} ${describeOrder(order)}`);
	if (status.otherTrades) lines.push(describeOtherTrades(status.otherTrades, status.network));
	if (recent.length > 0) lines.push("最近的订单：");
	for (const order of recent) lines.push(`  ${formatTime(order.sentAt)} ${order.requestId} ${describeOrder(order)}`);
	if (status.shouldRevoke) lines.push(REVOKE_REMINDER);
	if (status.isStopDurable === null) lines.push(FILES_ONLY);
	return lines;
}

const WAY_OUT =
	"为了安全，执行器不会自己修复它。处理方法：先到 Hyperliquid 网页删除这把 API 钥匙，再把整个目录改名留存，然后重新授权一把新钥匙（新的账本不记得以前的订单）。";

/** What a person can do about an error that ended the command; null for one that is a bug. */
export function describeFailure(error: unknown, directory: string): string | null {
	if (error instanceof AlreadyRunningError) return "已经有一个执行器在使用这个目录。";
	if (error instanceof JournalDamagedError) {
		return `账本已损坏：${directory}/journal.jsonl 第 ${error.line} 行。${WAY_OUT}`;
	}
	if (error instanceof JournalMissingError)
		return `账本不见了：${directory} 以前用过，但里面没有 journal.jsonl。${WAY_OUT}`;
	if (error instanceof JournalUnavailableError) return `账本不能用：${error.message}`;
	if (error instanceof JournalNewerError) return "账本来自更新的版本，请先升级本程序。";
	if (error instanceof UnsafePathError) return `文件不安全：${error.message}。${PRIVATE_RULE}。`;
	if (error instanceof LimitSettingsError) return `config.json 里的限额设置有误：${error.message}`;
	const { code, message } = error as NodeJS.ErrnoException;
	return code ? `读写文件失败：${message}` : null;
}

export function describeError(error: unknown, directory: string): string {
	return describeFailure(error, directory) ?? `程序内部错误：${(error as Error).stack}`;
}

export function describeStopFailure(
	{ kind, error }: Extract<OutsideStop, { error: unknown }>,
	directory: string,
): string {
	const text = kind === "failed" ? STOP_FAILED : `已停止买入，但断电后可能失效，${DELETE_THE_KEY}`;
	return `${text}。${describeError(error, directory)}`;
}
