import { systemClock } from "../clock.ts";
import type { ExchangePort } from "../exchange-port.ts";
import { Executor } from "../executor.ts";
import type { OrderAttempt } from "../journal/ledger.ts";
import { KeyFileError, readAgentKey } from "../keys/agent-key.ts";
import { Service } from "../service.ts";
import { listenOnSocket } from "../socket/server.ts";
import { commandLine } from "./command.ts";
import { whenAskedToEnd } from "./ending.ts";
import { openPrompt, type Prompt, PromptClosedError } from "./prompt.ts";
import { openTestnetPort } from "./testnet.ts";
import {
	describeOrder,
	describeOtherTrades,
	describeRefusal,
	describeStatus,
	formatTime,
	SOMEBODY_ELSE,
	TESTNET_PAGE,
} from "./text.ts";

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
	write(`请在另一台设备上打开 ${TESTNET_PAGE}，到 B 的成交记录（Trade History）里找这一笔。`);
	for (;;) {
		const verdict = VERDICTS[await prompt.ask("1 有成交；2 没有成交；直接回车以后再说：")];
		if (!verdict) return;
		const answer = await executor.settleByHand({ requestId, verdict, reason: "seen on the exchange's page" });
		if (answer.kind === "order") return write(`已登记：${describeOrder(answer.order)}`);
		write(`没有登记：${describeRefusal(answer.refusal)}。`);
	}
}

/** Asks about everything that holds back buying and that only a person can settle. Each of it can be left for later. */
async function review(executor: Executor, write: Write): Promise<void> {
	const { unresolved, otherTrades, network } = executor.status();
	if (unresolved.length === 0 && !otherTrades) return;
	const prompt = openPrompt();
	try {
		for (const order of unresolved) await settleOrder(executor, prompt, order, write);
		if (otherTrades) {
			write(`\n${describeOtherTrades(otherTrades, network)}`);
			write(`${SOMEBODY_ELSE}删除以后按 Ctrl-C，再运行 authorize 重新授权。`);
			const answer = await prompt.ask("都是我自己做的，恢复买入，请输入“是”；直接回车以后再说：");
			if (answer === "是") executor.acceptOtherTrades(otherTrades.time);
		}
		// Ctrl-C while the last answer was being recorded: nothing asks any more that would notice it.
		prompt.ended.throwIfAborted();
	} finally {
		prompt.close();
	}
}

async function serve(executor: Executor, port: ExchangePort, directory: string, write: Write): Promise<void> {
	const service = new Service({ executor, port, clock: systemClock, directory, write });
	const end = new Promise<void>((resolve) => whenAskedToEnd(resolve));
	const listener = await listenOnSocket(directory, (request) => service.answer(request));
	write("\n执行器在运行，AI 可以连上来了。按 Ctrl-C 或关掉这个窗口就停。");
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
		for (const line of describeStatus(executor.status(), directory)) write(line);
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
