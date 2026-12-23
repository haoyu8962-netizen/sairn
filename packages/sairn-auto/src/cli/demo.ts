import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Executor, type OrderAnswer } from "../executor.ts";
import { FakeExchange, TOKEN } from "../testing/fake-exchange.ts";
import { ManualClock } from "../testing/manual-clock.ts";
import { describeOrder, describeRefusal, formatDuration, formatNumber, formatUsd } from "./text.ts";

const HOUR = 60 * 60 * 1_000;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 0, 5, 2);
const ACCOUNT = `0x${"a".repeat(40)}`;

function describeAnswer(answer: OrderAnswer): string {
	if (answer.kind === "refused") return `✗ 拒绝：${describeRefusal(answer.refusal)}`;
	const { order, isRepeat } = answer;
	const mark = order.state === "executed" ? "✓" : "?";
	return isRepeat ? `= 不重发，返回原来的结果：${describeOrder(order)}` : `${mark} ${describeOrder(order)}`;
}

/** Runs the real executor against the fake exchange and prints what it really answered. */
class Demo {
	readonly #write: (line: string) => void;
	readonly #directory: string;
	readonly #clock = new ManualClock(START);
	readonly #exchange = new FakeExchange(this.#clock);
	#executor: Executor | null = null;
	#scene = 0;
	#agents = 0;

	constructor(write: (line: string) => void, directory: string) {
		this.#write = write;
		this.#directory = directory;
	}

	async run(): Promise<void> {
		this.#write("Sairn 执行器演示");
		this.#write("全部是模拟的：交易所、资金和时间。没有联网，没有钥匙，没有真实订单。");
		await this.#open();
		await this.#authorizeAndBuy();
		await this.#repeat();
		await this.#limits();
		await this.#lostAnswer();
		await this.#restart();
		await this.#dailyLimit();
		await this.#selling();
		await this.#stop();
		await this.#expiry();
		await this.#summary();
	}

	async close(): Promise<void> {
		await this.#executor?.close();
	}

	get #running(): Executor {
		if (!this.#executor) throw new Error("The demo has not opened its executor.");
		return this.#executor;
	}

	async #open(): Promise<void> {
		this.#executor = await Executor.open({ directory: this.#directory, port: this.#exchange, clock: this.#clock });
	}

	#title(text: string): void {
		this.#scene += 1;
		this.#write("");
		this.#write(`【${this.#scene}】${text}`);
	}

	#say(text: string): void {
		this.#write(`   ${text}`);
	}

	#buy(label: string, requestId: string, base: string, notional: string, limitPrice?: string): Promise<void> {
		const request = { requestId, market: `spot:${base}/USDC`, side: "buy", notional };
		return this.#ask(label, limitPrice === undefined ? request : { ...request, limitPrice });
	}

	#sell(label: string, requestId: string, base: string, size: string): Promise<void> {
		return this.#ask(label, { requestId, market: `spot:${base}/USDC`, side: "sell", size });
	}

	async #ask(label: string, request: Record<string, string>): Promise<void> {
		this.#clock.advance(6_000);
		this.#write(`   AI：${label}`);
		this.#write(`     ${describeAnswer(await this.#running.submit(request))}`);
	}

	#sayUsage(prefix = ""): void {
		const { spentUsd, remainingUsd } = this.#running.status().usage;
		this.#say(`${prefix}24 小时已用 ${formatUsd(spentUsd)} USDC，还可用 ${formatUsd(remainingUsd)} USDC`);
	}

	async #authorize(validFor: number): Promise<void> {
		this.#agents += 1;
		const agent = `0x${String(this.#agents).padStart(40, "0")}`;
		this.#exchange.permissions = { legalAllowed: true, agentValidUntil: this.#clock.wallNow() + validFor };
		const answer = await this.#running.authorize({ account: ACCOUNT, agent });
		this.#say(
			answer.kind === "authorized"
				? `人：授权第 ${this.#agents} 把钥匙，${formatDuration(validFor)}后到期`
				: `✗ ${describeRefusal(answer.refusal)}`,
		);
	}

	async #authorizeAndBuy(): Promise<void> {
		this.#title("授权后买入");
		await this.#buy("买 100 USDC 的 BTC（还没授权）", "a-0", "BTC", "100");
		await this.#authorize(7 * DAY);
		await this.#buy("买 100 USDC 的 BTC", "a-1", "BTC", "100");
		this.#sayUsage();
	}

	async #repeat(): Promise<void> {
		this.#title("同一笔不会下两次");
		await this.#buy("再发一次 a-1（一模一样）", "a-1", "BTC", "100");
		await this.#buy("还是编号 a-1，金额改成 200", "a-1", "BTC", "200");
		this.#say(`交易所实际收到 ${this.#exchange.orders.length} 笔`);
	}

	async #limits(): Promise<void> {
		this.#title("超出规则的都拒绝");
		await this.#buy("买 1,200 USDC 的 BTC", "b-1", "BTC", "1200");
		await this.#buy("买 50 USDC 的 PURR", "b-2", "PURR", "50");
		await this.#buy("用 98,000 买 BTC（行情 95,000）", "b-3", "BTC", "100", "98000");
	}

	async #lostAnswer(): Promise<void> {
		this.#title("订单发出后断网");
		this.#exchange.placeFault = "answer-lost";
		this.#exchange.hidesOrders = true;
		await this.#buy("买 200 USDC 的 ETH", "c-1", "ETH", "200");
		await this.#buy("买 50 USDC 的 SOL（交易所还查不到上一笔）", "c-2", "SOL", "50");
		this.#exchange.hidesOrders = false;
		this.#say("网络恢复，交易所能查到了：");
		await this.#buy("再问 c-1", "c-1", "ETH", "200");
		await this.#buy("买 50 USDC 的 SOL", "c-2", "SOL", "50");
	}

	async #restart(): Promise<void> {
		this.#title("模拟重启：关闭后从账本重新打开");
		this.#sayUsage("重启前：");
		await this.#running.close();
		await this.#open();
		this.#sayUsage("重启后：");
		await this.#buy("再发一次 a-1", "a-1", "BTC", "100");
	}

	async #dailyLimit(): Promise<void> {
		this.#title("每天的总额用完就停");
		for (const requestId of ["d-1", "d-2", "d-3"]) {
			await this.#buy("买 1,000 USDC 的 BTC", requestId, "BTC", "1000");
		}
		this.#sayUsage();
	}

	async #selling(): Promise<void> {
		this.#title("卖出不受买入额度限制，但不能卖超");
		await this.#sell("卖 0.01 BTC", "e-1", "BTC", "0.01");
		await this.#sell("卖 5 BTC", "e-2", "BTC", "5");
	}

	async #stop(): Promise<void> {
		this.#title("AI 可以停，不能自己恢复");
		this.#clock.advance(25 * HOUR);
		this.#say("（过了 25 小时，买入额度已经恢复）");
		this.#running.stop("ai", "demo");
		this.#say("AI：停止");
		await this.#buy("买 100 USDC 的 BTC", "f-1", "BTC", "100");
		await this.#sell("卖 0.01 BTC", "f-2", "BTC", "0.01");
		await this.#running.close();
		await this.#open();
		this.#say("重启以后：");
		await this.#buy("买 100 USDC 的 BTC", "f-3", "BTC", "100");
	}

	async #expiry(): Promise<void> {
		this.#title("到期自己停");
		await this.#authorize(3 * DAY);
		await this.#buy("买 100 USDC 的 BTC", "g-1", "BTC", "100");
		this.#clock.advance(2 * DAY);
		this.#say("（过了 2 天，授权剩不到 24 小时）");
		await this.#buy("买 100 USDC 的 BTC", "g-2", "BTC", "100");
		await this.#sell("卖 0.001 BTC", "g-3", "BTC", "0.001");
		this.#clock.advance(DAY);
		this.#say("（又过了 1 天，授权已到期）");
		await this.#sell("卖 0.001 BTC", "g-4", "BTC", "0.001");
	}

	async #summary(): Promise<void> {
		this.#title("对账");
		const executed = this.#exchange.orders.filter(({ found }) => found.state === "filled").length;
		const counted = this.#running.status().counts.executed;
		this.#say(`交易所成交 ${executed} 笔，账本记录成交 ${counted} 笔${executed === counted ? "，一致" : "，不一致！"}`);
		const usdc = formatUsd(this.#exchange.balanceOf(TOKEN.USDC));
		this.#say(`模拟账户剩余 ${usdc} USDC、${formatNumber(this.#exchange.balanceOf(TOKEN.BTC))} BTC`);
	}
}

/** Uses a temporary directory of its own and removes it again. */
export async function runDemo(write: (line: string) => void): Promise<void> {
	const directory = mkdtempSync(join(tmpdir(), "sairn-auto-demo-"));
	const demo = new Demo(write, directory);
	try {
		await demo.run();
	} finally {
		await demo.close();
		rmSync(directory, { recursive: true, force: true });
	}
}
