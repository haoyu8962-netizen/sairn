import type { AccountView } from "./account-view.ts";
import {
	describeAccount,
	describeOrder,
	describeRefusal,
	describeStatus,
	describeStop,
	formatTime,
	SETTLE_BY_HAND,
	TESTNET_PAGE,
} from "./cli/text.ts";
import type { OrderAnswer, StopAnswer } from "./executor.ts";
import { isUnresolved, type OrderAttempt } from "./journal/ledger.ts";
import type { Refusal, RefusalCode } from "./refusal.ts";
import { isDepositMissing, isKeyUnknown } from "./settlement.ts";
import type { ExecutorAnswer } from "./socket/protocol.ts";
import type { ExecutorStatus } from "./status.ts";

/** What the AI is told: one text for the person and the same facts for the program. */

function toIso(ms: number): string {
	return new Date(ms).toISOString();
}

/** An order without what only the executor needs. */
function orderData(order: OrderAttempt) {
	const { requestId, market, side, size, limitPrice, state, filledSize, averagePrice, reason, sentAt } = order;
	return {
		requestId,
		market,
		side,
		size,
		limitPrice,
		state,
		filledSize,
		averagePrice,
		reason,
		sentAt: toIso(sentAt),
	};
}

const ASK_AGAIN = `弄清之前不会再买入。请稍后用同一个编号查询，不要换编号重新下单。${SETTLE_BY_HAND}。`;
const ID_IS_USED = "要再下请用新编号。";
const KEY_IS_GONE =
	"请用户先到执行器的窗口按 Ctrl-C，再运行 authorize 重新授权，之后再用新编号下；在那之前换编号也没有用。";
const NOT_RECORDED = "注意：这个结果没能记进账本，执行器不会再发出任何订单；重启后这一笔会显示为结果不明。";

/** `authorizedAt` is when the authorization that is in force was given. An order from before it says nothing about its key. */
function adviceOn(order: OrderAttempt, authorizedAt: number): string {
	const { state, reason, sentAt } = order;
	if (isUnresolved(order)) return ASK_AGAIN;
	if (state !== "rejected") return state === "not-executed" ? ID_IS_USED : "";
	const isKeyGone = sentAt >= authorizedAt && (isKeyUnknown(reason) || isDepositMissing(reason));
	return isKeyGone ? KEY_IS_GONE : ID_IS_USED;
}

function describeResult(order: OrderAttempt, authorizedAt: number): string {
	return `${describeOrder(order)}。${adviceOn(order, authorizedAt)}`;
}

/** These say themselves what became of the request; "nothing was ordered" could be taken for the outcome of the order. */
const ABOUT_ANOTHER_CALL: readonly RefusalCode[] = ["BUSY", "IN_PROGRESS"];

export function refusalAnswer(refusal: Refusal, prefix = ""): ExecutorAnswer {
	return { isError: true, text: `${prefix}${describeRefusal(refusal)}。`, data: { ...refusal } };
}

export function orderAnswer(answer: OrderAnswer, authorizedAt: number): ExecutorAnswer {
	if (answer.kind === "refused") {
		const { refusal } = answer;
		return refusalAnswer(refusal, ABOUT_ANOTHER_CALL.includes(refusal.code) ? "" : "这次没有下单：");
	}
	const { order, isRepeat, isRecorded } = answer;
	const repeated = isRepeat ? `这是 ${formatTime(order.sentAt)} 的那一笔，这次没有下新单。` : "";
	return {
		isError: false,
		text: `${repeated}${describeResult(order, authorizedAt)}${isRecorded ? "" : NOT_RECORDED}`,
		data: { order: orderData(order), isRepeat, isRecorded },
	};
}

export function foundOrderAnswer(requestId: string, order: OrderAttempt | null, authorizedAt: number): ExecutorAnswer {
	if (order) {
		return {
			isError: false,
			text: `${formatTime(order.sentAt)} ${describeResult(order, authorizedAt)}`,
			data: { order: orderData(order) },
		};
	}
	const text = `这个账本里没有编号 ${requestId} 的记录。如果换过账户或目录，以前的订单要到 ${TESTNET_PAGE} 上查。`;
	return { isError: false, text, data: { order: null } };
}

export function statusAnswer(status: ExecutorStatus, directory: string): ExecutorAnswer {
	const { network, buying, authorization, usage, limits, otherTrades, isStopDurable, mayOthersBuy, shouldRevoke } =
		status;
	return {
		isError: false,
		text: describeStatus(status, directory).join("\n"),
		data: {
			network,
			buying,
			validUntil: authorization && toIso(authorization.validUntil),
			usage,
			limits,
			unresolved: status.unresolved.map(orderData),
			recent: status.recent.map(orderData),
			otherTrades: otherTrades && { ...otherTrades, time: toIso(otherTrades.time) },
			isStopDurable,
			mayOthersBuy,
			shouldRevoke,
		},
	};
}

export function accountAnswer(view: AccountView): ExecutorAnswer {
	return { isError: false, text: describeAccount(view).join("\n"), data: { ...view } };
}

export function stopAnswer(answer: StopAnswer): ExecutorAnswer {
	return { isError: !answer.isDurable, text: describeStop(answer), data: { ...answer } };
}
