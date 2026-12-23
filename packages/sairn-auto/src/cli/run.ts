import { systemClock } from "../clock.ts";
import type { ExchangePort } from "../exchange-port.ts";
import { Executor } from "../executor.ts";
import { directoryPaths } from "../journal/directory.ts";
import type { OrderAttempt } from "../journal/ledger.ts";
import { KeyFileError, readAgentKey } from "../keys/agent-key.ts";
import { Service } from "../service.ts";
import { listenOnSocket } from "../socket/server.ts";
import type { BuyingState } from "../status.ts";
import { commandLine } from "./command.ts";
import { openPrompt, type Prompt, PromptClosedError } from "./prompt.ts";
import { API_PAGE, openTestnetPort } from "./testnet.ts";
import { describeOrder, describeOtherTrades, describeRefusal, describeStatus, formatTime } from "./text.ts";

type Write = (line: string) => void;

function findKeyProblem(directory: string, agent: string): string | null {
	try {
		return readAgentKey(directory, agent) ? null : "这台电脑上没有这次授权的钥匙文件";
	} catch (error) {
		if (error instanceof KeyFileError) return "钥匙文件的内容不对";
		throw error;
	}
}

const VERDICTS: Readonly<Record<string, "executed" | "not-executed">> = { "1": "executed", "2": "not-executed" };

async function settleOrder(executor: Executor, prompt: Prompt, order: OrderAttempt, write: Write): Promise<void> {
	const { requestId } = order;
	write(`\n结果不明：${formatTime(order.sentAt)} ${requestId} ${describeOrder(order)}`);
	write("请在另一台设备上，到 B 的成交记录（Trade History）里找这一笔。");
	const verdict = VERDICTS[await prompt.ask("1 有成交；2 没有成交；直接回车以后再说：")];
	if (!verdict) return;
	const answer = await executor.settleByHand({ requestId, verdict, reason: "seen on the exchange's page" });
	write(
		answer.kind === "refused"
			? `没有登记：${describeRefusal(answer.refusal)}。`
			: `已登记：${describeOrder(answer.order)}`,
	);
}

/** Asks about everything that holds back buying and that only a person can settle. Each of it can be left for later. */
async function review(executor: Executor, write: Write): Promise<void> {
	const { unresolved, otherTrades, network } = executor.status();
	if (unresolved.length === 0 && !otherTrades) return;
	const prompt = openPrompt();
	try {
		for (const order of unresolved) await settleOrder(executor, prompt, order, write);
		if (!otherTrades) return;
		write(`\n${describeOtherTrades(otherTrades, network)}`);
		write(`如果不是你自己做的，说明有别人在用这个账户：请马上到 ${API_PAGE} 删除钥匙。`);
		if ((await prompt.ask("都是我自己做的，恢复买入，请输入“是”；直接回车以后再说：")) !== "是") return;
		executor.acceptOtherTrades(otherTrades.time);
	} finally {
		prompt.close();
	}
}

const NEED_AUTHORIZATION: readonly BuyingState[] = ["stopped", "expiring", "expired"];

const ENDING_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** The first signal of each kind only asks for the end; a second one ends the process. */
function untilToldToEnd(): Promise<void> {
	return new Promise((resolve) => {
		for (const signal of ENDING_SIGNALS) process.once(signal, () => resolve());
	});
}

async function serve(executor: Executor, port: ExchangePort, directory: string, write: Write): Promise<void> {
	const service = new Service({ executor, port, clock: systemClock, directory, write });
	const end = untilToldToEnd();
	const listener = await listenOnSocket(directoryPaths(directory).socket, (request) => service.answer(request));
	write("\n执行器在运行，AI 可以下单了。按 Ctrl-C 或关掉这个窗口就停。");
	await end;
	write(
		"\n正在停止。如果有一笔正在发送，要等它的结果，最多约 20 秒；再按一次 Ctrl-C 会立刻退出，那一笔会记为结果不明。",
	);
	// The socket goes first: its file has to be gone before another executor can take over the directory.
	await Promise.all([listener.close(), executor.close()]);
	write("执行器已停止。");
}

/** Runs the executor in this terminal until it is told to end. Returns the exit code. */
export async function run(directory: string, write: Write): Promise<number> {
	const port = openTestnetPort(directory);
	const executor = await Executor.open({ directory, port });
	try {
		const { authorization } = executor;
		const problem = authorization ? findKeyProblem(directory, authorization.agent) : "还没有授权";
		if (!authorization || problem) {
			write(`${problem}。请先运行：\n  ${commandLine("authorize", directory)}`);
			return 1;
		}
		if (executor.repairedBytes > 0) write("上次退出时有一条记录没有写完，已经清除；其他记录完好。");
		await review(executor, write);
		write(`账户 B：${authorization.account}`);
		const status = executor.status();
		for (const line of describeStatus(status)) write(line);
		if (NEED_AUTHORIZATION.includes(status.buying)) {
			write(`要恢复买入，先停下执行器，再运行：\n  ${commandLine("authorize", directory)}`);
		}
		await serve(executor, port, directory, write);
		return 0;
	} catch (error) {
		if (!(error instanceof PromptClosedError)) throw error;
		write("\n已退出，执行器没有启动。");
		return 1;
	} finally {
		await executor.close();
	}
}
