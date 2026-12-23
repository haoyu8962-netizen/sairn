import Big from "big.js";
import { readAccountView } from "../account-view.ts";
import { systemClock } from "../clock.ts";
import type { ExchangePort } from "../exchange-port.ts";
import { type AuthorizeAnswer, Executor } from "../executor.ts";
import { createAgentKey, deleteAgentKey, listAgents } from "../keys/agent-key.ts";
import { HARD_MAX_DAILY_BUY_USD, HARD_MAX_ORDER_USD, MIN_BUY_USD } from "../limits.ts";
import { type Refusal, RefusedError } from "../refusal.ts";
import { commandLine } from "./command.ts";
import { openPrompt, type Prompt, PromptClosedError } from "./prompt.ts";
import { AGENT_NAME, API_PAGE, openTestnetPort } from "./testnet.ts";
import { describeAccount, describeBuying, describeRefusal, formatTime, formatUsd, SWITCH_ACCOUNT } from "./text.ts";

const DISCLOSURE = `授权 AI 在测试网上做现货交易。请先看完：
  · 这一版只连 Hyperliquid 测试网，只用测试币。
  · 下面会在这台电脑上生成一把交易钥匙，存成一个文件。能读你文件的程序，包括能在这台电脑上运行命令的 AI，
    都能拿到它，绕过本机的全部限额。
  · 这把钥匙能动用账户 B 里的全部资产去交易，包括以后转进去的，也可能把钱存进别人的金库或转进质押。
    唯一硬的上限是 B 里的全部资产，所以 B 里只放你能全部亏掉的钱。它能不能提现没有实测过，不作承诺。
  · 本机限额：单笔最多买 ${formatUsd(HARD_MAX_ORDER_USD)} USDC，24 小时最多买 ${formatUsd(HARD_MAX_DAILY_BUY_USD)} USDC。没有亏损线，也没有止损。
  · 不要在这台电脑上登录 B 的钱包；批准和删除钥匙都用另一台设备。授权期间不要用 B 手动交易。
  · 到期以后钥匙文件还在，交易所也不一定会拦。要彻底失效，请到 Hyperliquid 网页的 API 页面删除它。
  · 执行器不检查你所在的地区。`;

const ACCOUNT_HELP = `账户 B 是只给 AI 用的独立账户，不要用你日常的账户。
请填在测试网页面上用浏览器钱包登录 B 之后显示的地址。`;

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
	return code === "JOURNAL_UNAVAILABLE" || (code === "NOT_AUTHORIZED" && FINAL_REASONS.includes(detail.reason));
}

interface Session {
	directory: string;
	port: ExchangePort;
	executor: Executor;
	prompt: Prompt;
	write: (line: string) => void;
}

/** Null when the account cannot be used as it is. */
async function chooseAccount({ executor, prompt, write }: Session): Promise<string | null> {
	const known = executor.authorization?.account;
	if (known) write(`账户 B：${known}（和以前一样。${SWITCH_ACCOUNT}）`);
	else write(ACCOUNT_HELP);
	const account = known ?? (await prompt.ask("账户 B 的地址："));
	const refusal = await executor.checkAccount(account);
	if (!refusal) return account;
	const text = refusal.code === "INVALID_REQUEST" ? "这不是一个地址" : describeRefusal(refusal);
	write(`${text}。没有生成钥匙，处理好以后请重新运行。`);
	return null;
}

type Approved = Extract<AuthorizeAnswer, { kind: "authorized" }>;

async function waitForApproval(session: Session, account: string, agent: string): Promise<Approved | null> {
	const { executor, prompt, write } = session;
	for (;;) {
		await prompt.ask("批准之后按回车核对（不做了按 Ctrl-C）：");
		const answer = await executor.authorize({ account, agent });
		if (answer.kind === "authorized") return answer;
		const { refusal } = answer;
		write(`还没有生效：${describeRefusal(refusal)}。`);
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
			write(`买入至少要 ${MIN_BUY_USD} USDC，请先给 B 的现货账户转入测试 USDC。`);
		}
	} catch (error) {
		if (!(error instanceof RefusedError)) throw error;
		write(`没有读到账户余额（${describeRefusal(error.refusal)}），启动执行器以后再看。`);
	}
}

/** Every authorization gets a new key. One that did not come to be used is deleted again. */
async function authorizeNewKey(session: Session, account: string): Promise<boolean> {
	const { directory, write } = session;
	const agent = createAgentKey(directory);
	let approved: Approved | null = null;
	try {
		write(describeSteps(agent));
		approved = await waitForApproval(session, account, agent);
	} finally {
		if (!approved) {
			deleteAgentKey(directory, agent);
			write("\n新钥匙已经从这台电脑上删除，没有授权。如果已经批准过它，请到批准它的那个页面删除。");
		}
	}
	if (!approved) return false;
	write(`授权成功，到期时间 ${formatTime(approved.authorization.validUntil)}。`);
	if (approved.buying !== "allowed") write(`注意：${describeBuying(approved.buying)}。`);
	for (const other of listAgents(directory)) if (other !== agent) deleteAgentKey(directory, other);
	await showAccount(session, account);
	write(`\n接下来启动执行器，让这个窗口一直开着：\n  ${commandLine("run", directory)}`);
	return true;
}

/** Leads a person through authorizing a new key. Returns the exit code. */
export async function authorize(directory: string, write: (line: string) => void): Promise<number> {
	write(DISCLOSURE);
	const prompt = openPrompt();
	let executor: Executor | null = null;
	try {
		if ((await prompt.ask("看懂并同意，请输入“同意”：")) !== "同意") {
			write("没有输入“同意”，什么都没有做。");
			return 1;
		}
		const port = openTestnetPort(directory);
		executor = await Executor.open({ directory, port });
		const session = { directory, port, executor, prompt, write };
		const account = await chooseAccount(session);
		return account !== null && (await authorizeNewKey(session, account)) ? 0 : 1;
	} catch (error) {
		if (!(error instanceof PromptClosedError)) throw error;
		write("\n已退出。");
		return 1;
	} finally {
		prompt.close();
		await executor?.close();
	}
}
