import Big from "big.js";
import { readAccountView } from "../account-view.ts";
import { systemClock } from "../clock.ts";
import type { ExchangePort } from "../exchange-port.ts";
import { type AuthorizeAnswer, Executor } from "../executor.ts";
import { TESTNET_ORIGIN } from "../hyperliquid/http.ts";
import { createAgentKey, deleteAgentKey, findUnusedKeys } from "../keys/agent-key.ts";
import { HARD_MAX_DAILY_BUY_USD, HARD_MAX_ORDER_USD, MIN_BUY_USD } from "../limits.ts";
import { type Refusal, RefusedError } from "../refusal.ts";
import { commandLine } from "./command.ts";
import { whenAskedToEnd } from "./ending.ts";
import { openPrompt, type Prompt, PromptClosedError } from "./prompt.ts";
import { AGENT_NAME, openTestnetPort } from "./testnet.ts";
import {
	API_PAGE,
	describeAccount,
	describeBuying,
	describeError,
	describeOtherTrades,
	describeRefusal,
	describeUnusedKey,
	formatTime,
	formatUsd,
	SOMEBODY_ELSE,
	TESTNET_PAGE,
} from "./text.ts";

const DISCLOSURE = `授权 AI 在测试网上做现货交易。请先看完：
  · 这一版只连 Hyperliquid 测试网，只用测试币。
  · 下面会在这台电脑上生成一把交易钥匙，存成一个文件。能读你文件的程序，包括能在这台电脑上运行命令的 AI，
    都能拿到它，绕过本机的全部限额。
  · 这把钥匙能动用账户 B 里的全部资产去交易，包括以后转进去的，也可能把钱存进别人的金库或转进质押。
    唯一硬的上限是 B 里的全部资产，所以 B 里只放你能全部亏掉的钱。
    2026-12-23 在测试网上试过，这种钥匙签的提现和转账都被拒绝；主网没有试过，不作承诺。
  · 本机限额：单笔最多买 ${formatUsd(HARD_MAX_ORDER_USD)} USDC，24 小时最多买 ${formatUsd(HARD_MAX_DAILY_BUY_USD)} USDC。没有亏损线，也没有止损。
  · 不要在这台电脑上登录 B 的钱包；批准和删除钥匙都用另一台设备。授权期间不要用 B 手动交易。
  · 到期以后钥匙文件还在，交易所也不一定会拦。要彻底失效，请到 ${API_PAGE} 删除它。
  · 执行器不检查你所在的地区。`;

const ACCOUNT_HELP = `账户 B 是只给 AI 用的独立账户，不要用你日常的账户。还没有准备好的话，先按 Ctrl-C，在另一台设备上做完下面几步：
  1. 用一个在主网入过金的地址，到 ${TESTNET_PAGE}/drip 领测试 USDC（官方只发给这样的地址）。
  2. 把测试 USDC 转给 B。第一次转给新账户另收 1 USDC 激活费，所以不要全额转，至少留 1 USDC。
  3. 用浏览器钱包登录 B，接受条款，把账户类型（Account Type）改成 Standard，把 USDC 放在现货（Spot）里。
地址请填 B 登录 ${TESTNET_PAGE} 以后显示的那一个。`;

const CONNECTION_HELP = `可能是测试网自己出了故障，过几分钟再试。一直这样的话，请检查这台电脑能不能连上 ${TESTNET_ORIGIN}。这个程序不使用浏览器里设置的代理。`;

function describeSteps(agent: string): string {
	return `
请在另一台设备上批准这把新钥匙：
  1. 用 B 的钱包登录 ${API_PAGE}
     先看清地址栏是 app.hyperliquid-testnet.xyz。主网的页面长得一样，不要在那里批准。
  2. 名字填 ${AGENT_NAME}（一定要填）
  3. 地址填下面这一个，不要点生成（Generate）：
       ${agent}
     它是公开的地址，不是密钥，可以用聊天软件发给自己。填好后和这里逐位核对。
  4. 点授权，有效天数填 30（不填是 90 天），用 B 的钱包签名。
`;
}

const HINTS: Readonly<Record<string, string>> = {
	"agent-not-listed": `刚批准的话，等几秒再按回车。也请看一眼地址栏是不是 app.hyperliquid-testnet.xyz：
如果是在主网页面批准的，请马上在那里删除它，再按 Ctrl-C 退出，重新授权一把新钥匙。`,
	"agent-without-name": `填了名字的话，等几秒再按回车。没有填的话，按 Ctrl-C 退出，重新授权一次，名字填 ${AGENT_NAME}。`,
};

/** With one of these the key itself is of no use any more. */
const FINAL_REASONS = ["other-account", "approval-ended", "no-end"];

function isFinal({ code, detail }: Refusal): boolean {
	return (
		code === "STOPPED" ||
		code === "JOURNAL_UNAVAILABLE" ||
		(code === "NOT_AUTHORIZED" && FINAL_REASONS.includes(detail.reason))
	);
}

function describeObstacle(refusal: Refusal): string {
	if (refusal.code !== "STOPPED" || refusal.detail.isStopDurable === "false") return describeRefusal(refusal);
	return "授权期间有人停止了买入，这次授权作废";
}

interface Session {
	directory: string;
	port: ExchangePort;
	executor: Executor;
	prompt: Prompt;
	write: (line: string) => void;
}

/** A new authorization ends the wait for a person's look at them, so they are shown before it. */
function showOtherTrades({ executor, write }: Session): void {
	const { otherTrades, network } = executor.status();
	if (!otherTrades) return;
	write(`注意：${describeOtherTrades(otherTrades, network)}`);
	write(`${SOMEBODY_ELSE}重新授权以后，不会再为它停止买入。`);
}

/** Null when the account cannot be used as it is. */
async function chooseAccount({ directory, executor, prompt, write }: Session): Promise<string | null> {
	const known = executor.authorization?.account;
	if (known) {
		write(`账户 B：${known}（和以前一样）`);
		write(
			`要换账户：先按 Ctrl-C 退出，用原来的账户到 ${API_PAGE} 删除旧钥匙，再把目录 ${directory} 改名留存，然后重新授权。`,
		);
	} else write(ACCOUNT_HELP);
	const account = known ?? (await prompt.ask("账户 B 的地址："));
	const refusal = await executor.checkAccount(account);
	if (!refusal) return account;
	const text = refusal.code === "INVALID_REQUEST" ? "这不是一个地址" : describeObstacle(refusal);
	write(`${text}。没有生成钥匙，处理好以后请重新运行。`);
	if (refusal.code === "DATA_UNAVAILABLE") write(CONNECTION_HELP);
	return null;
}

type Approved = Extract<AuthorizeAnswer, { kind: "authorized" }>;

async function waitForApproval(session: Session, account: string, agent: string): Promise<Approved | null> {
	const { executor, prompt, write } = session;
	for (;;) {
		await prompt.ask("批准之后按回车核对（不做了按 Ctrl-C）：");
		const answer = await prompt.during(executor.authorize({ account, agent, signal: prompt.ended }));
		if (answer.kind === "authorized") return answer;
		const { refusal } = answer;
		write(`还没有生效：${describeObstacle(refusal)}。`);
		if (isFinal(refusal)) return null;
		const hint = refusal.code === "NOT_AUTHORIZED" ? HINTS[refusal.detail.reason] : undefined;
		if (hint) write(hint);
	}
}

/** What still keeps the account from buying; it is a reminder, the authorization stands either way. */
async function showAccount({ port, write }: Session, account: string): Promise<void> {
	try {
		const view = await readAccountView(port, systemClock, account);
		for (const line of describeAccount(view)) write(line);
		if (Big(view.usdc.available).lt(MIN_BUY_USD)) {
			write(`买入至少要 ${MIN_BUY_USD} USDC，请先给 B 的现货账户转入测试 USDC；如果 USDC 在永续账户里，请划到现货。`);
		}
	} catch (error) {
		if (!(error instanceof RefusedError)) throw error;
		write(`没有读到账户余额（${describeRefusal(error.refusal)}），启动执行器以后再看。`);
	}
}

/** Keys that an authorization left behind which was ended from outside. One of them may have been approved. */
function removeUnusedKeys({ directory, executor, write }: Session): void {
	for (const agent of findUnusedKeys(directory, executor.authorization)) {
		deleteAgentKey(directory, agent);
		write(describeUnusedKey(agent, "已经从这台电脑上删除"));
	}
}

/** Why the file could not be deleted; null when it was. */
function findDeletionProblem(directory: string, agent: string): string | null {
	try {
		deleteAgentKey(directory, agent);
		return null;
	} catch (error) {
		return describeError(error, directory);
	}
}

/** Whatever becomes of the file: the key may have been approved, and only the person can undo that. */
function discardKey({ directory, executor, write }: Session, agent: string): void {
	const problem = findDeletionProblem(directory, agent);
	write(
		problem
			? `\n没有授权。新钥匙没能从这台电脑上删除，文件可能还在。${problem}`
			: "\n新钥匙已经从这台电脑上删除，没有授权。",
	);
	write(`如果已经批准过它，请到批准它的页面（${API_PAGE}）删除：${agent}`);
	if (executor.authorization) {
		write("如果已经批准过新钥匙，以前那把同名的钥匙可能已经失效，那就要重新授权一次。");
	}
}

/** Every authorization gets a new key. One that did not come to be used is deleted again. */
async function authorizeNewKey(session: Session, account: string): Promise<boolean> {
	const { directory, prompt, write } = session;
	prompt.ended.throwIfAborted();
	const agent = createAgentKey(directory);
	let approved: Approved | null = null;
	try {
		write(describeSteps(agent));
		approved = await waitForApproval(session, account, agent);
	} finally {
		if (!approved) discardKey(session, agent);
	}
	if (!approved) return false;
	write(`授权成功，到期时间 ${formatTime(approved.authorization.validUntil)}。`);
	if (approved.buying !== "allowed") write(`注意：${describeBuying(approved.buying)}。`);
	for (const other of findUnusedKeys(directory, approved.authorization)) {
		const problem = findDeletionProblem(directory, other);
		if (problem) write(`旧钥匙 ${other} 没能从这台电脑上删除。${problem}`);
	}
	await showAccount(session, account);
	write("提醒：B 如果在网页上启用过交易，还有一把没有名字的钥匙，这里看不到。");
	write(`\n接下来启动执行器，让这个窗口一直开着：\n  ${commandLine("run", directory)}`);
	write(`第一次用的话，还要把 AI 客户端接上，做法见：\n  ${commandLine("connect", directory)}`);
	return true;
}

/** Leads a person through authorizing a new key. Returns the exit code. */
export async function authorize(directory: string, write: (line: string) => void): Promise<number> {
	write(DISCLOSURE);
	const prompt = openPrompt();
	whenAskedToEnd(() => prompt.close());
	let executor: Executor | null = null;
	try {
		if ((await prompt.ask("看懂并同意，请输入“同意”：")) !== "同意") {
			write("没有输入“同意”，什么都没有做。");
			return 1;
		}
		const port = openTestnetPort(directory);
		executor = await Executor.open({ directory, port }, "authorize");
		const session = { directory, port, executor, prompt, write };
		removeUnusedKeys(session);
		showOtherTrades(session);
		const account = await chooseAccount(session);
		return account !== null && (await authorizeNewKey(session, account)) ? 0 : 1;
	} catch (error) {
		if (!executor && error instanceof RefusedError) {
			write(`没有开始授权：${describeObstacle(error.refusal)}。`);
			return 1;
		}
		if (!(error instanceof PromptClosedError)) throw error;
		write("\n已退出。");
		return 1;
	} finally {
		prompt.close();
		await executor?.close();
	}
}
