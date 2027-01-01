import { randomUUID } from "node:crypto";
import { platform } from "node:os";
import { EXECUTOR_CODE_LIFETIME_MS, readExecutorAccountCode } from "@sairn/hl-core/executor-pairing";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { NotApprovedError, type PersonalVenue } from "../hyperliquid/personal-venue.ts";
import { AlreadyRunningError } from "../journal/instance-lock.ts";
import { createAgentKey, deleteAgentKey, listAgents, readAgentKey } from "../keys/agent-key.ts";
import { ACTION_SETTLE_MARGIN_MS, NO_BUY_BEFORE_EXPIRY_MS } from "../limits.ts";
import type { PersonalBook } from "../personal/book.ts";
import { ensure, isRequestId, Refused } from "../personal/contract.ts";
import { checkAddress, localEnd, type Profile, sessionPolicy, usableUntil } from "../personal/profile.ts";
import { describeReceipt, TradingService } from "../personal/service.ts";
import { listenOnSocket } from "../socket/server.ts";
import { describeExecutorApproval } from "./executor-approval.ts";
import { confirmDialog, TerminalConfirmation } from "./personal-confirm.ts";
import { claudeSessionName, connection } from "./personal-connect.ts";
import { askPolicy, askSessionAmounts, describePolicy } from "./personal-policy.ts";
import { offerSession } from "./personal-session.ts";
import { type Prompt, PromptClosedError } from "./prompt.ts";

const PAGE = { mainnet: "https://app.sairn.ai/api-wallet", testnet: "https://testnet.sairn.ai/api-wallet" };
const RISK =
	"API 钱包拥有账户级操作权限。能读取本机密钥的程序可能绕过所有本机限额并造成账户资产损失，含以后转入的资金。仅在可信设备上使用。请勿给 AI 文件、命令或屏幕控制权限。";
type Write = (line: string) => void;
export interface Operator {
	book: PersonalBook;
	venue: PersonalVenue;
	directory: string;
	prompt: Prompt;
	write: Write;
}

/** A launcher may hold the last message open after closing the book. Dismissal can never retry the command. */
export async function reportPersonalFailure(error: unknown, write: Write, prompt?: Prompt) {
	if (error instanceof PromptClosedError) {
		write("已退出，不再签名。请在 Sairn 核对委托和授权状态。");
		return 0;
	}
	let code = "CHECK_FAILED";
	if (error instanceof AlreadyRunningError) {
		write("另一窗口正在操作此网络，请在运行窗口中输入客户端名称或 stop。");
		code = "ALREADY_RUNNING";
	} else if (error instanceof Refused) {
		write(error.message);
		if (/^[A-Z][A-Z_]{0,39}$/.test(error.code)) code = error.code;
	} else write("未能完成本机或交易所核对。保留现有记录，检查网络和操作步骤，不要重发。使用 --help 查看命令。");
	if (prompt && !prompt.ended.aborted) {
		// Drain input queued while the synchronous journal lock was busy before asking for a new Return.
		await new Promise<void>((resolve) => setImmediate(resolve));
		if (!prompt.ended.aborted) await prompt.ask(`错误码 ${code}。求助时只需提供错误码。按回车退出 > `).catch(() => {});
	}
	return 1;
}

export function accountFromInput(value: string, network: DraftNetwork, now: number) {
	const account = value.startsWith("sairn-account:")
		? readExecutorAccountCode(value, network, now)
		: value.toLowerCase();
	ensure(account, "ACCOUNT_CODE", "账户码网络不符、错误或已过期。请在 Sairn 重新复制。");
	checkAddress(account);
	return account;
}
async function accept(prompt: Prompt, words: string) {
	ensure((await prompt.ask(`本人确认请输入 ${words}，否则退出 > `)) === words, "DECLINED", "已取消。");
}
function wallet(directory: string, agent: string) {
	const key = readAgentKey(directory, agent);
	ensure(key && key.address.toLowerCase() === agent, "KEY", "找不到匹配的本机 API 钱包，请先在 Sairn 撤销原授权。");
	return key;
}

/** The account mode is part of the binding, so setup can only start over once it differs. */
const MODE_CHANGED =
	"账户模式与绑定时不同，这份绑定不能继续，请勿再次签名。若已签过授权，先在 Sairn 移除 sairn-ai。再重开启动器，选同一网络，用选项 4 清理，再用选项 1 重新绑定。";

/** A failed check says nothing about what the person signed: an earlier request may have been approved elsewhere. */
const UNVERIFIED = "尚未核实授权状态。保留记录，稍后重新选 1 核对，不要直接重签。";

/**
 * What a new request needs left: entries stop in the last 24 hours, the request can be signed for ten minutes, and
 * the start that follows may wait one more for the query limit.
 */
const TERM_TO_BIND_MS = NO_BUY_BEFORE_EXPIRY_MS + EXECUTOR_CODE_LIFETIME_MS + 60_000;

async function verifySetup(venue: PersonalVenue, p: Profile, clockNote = UNVERIFIED) {
	try {
		return await venue.verify(p);
	} catch (error) {
		if (!(error instanceof Refused)) throw error;
		if (error.code === "MODE_CHANGED") throw new Refused(error.code, MODE_CHANGED);
		if (error.code === "CLOCK") throw new Refused(error.code, error.message + clockNote);
		throw error;
	}
}

/** When the approval of an unfinished binding ends; null when it certainly has none now and its term allows a request. */
async function findApproval(venue: PersonalVenue, p: Profile) {
	try {
		return await verifySetup(venue, p, `本次没有显示新的连接请求。${UNVERIFIED}`);
	} catch (error) {
		// Only a certain absence may lead to another signature request. Any other refusal would outlast it.
		if (!(error instanceof NotApprovedError)) throw error;
	}
	ensure(
		localEnd(p) - venue.now() > TERM_TO_BIND_MS,
		"BINDING_EXPIRED",
		"这份未完成的绑定剩余不超过 24 小时 11 分钟或已到期，签完可能来不及新增仓位，不再显示新的连接请求。请重开启动器，选同一网络，用选项 4 清理，再用选项 1 重新绑定。",
	);
	return null;
}

export async function bindAccount({ book, venue: v, directory, prompt, write }: Operator) {
	const network = book.network;
	write(`Sairn · ${network} · ${PAGE[network]}\n${RISK}`);
	ensure(!book.active, "ALREADY_BOUND", "已有绑定。可运行 start，换账户需先停止并在网页撤权。");
	if (!book.current) {
		const owner = accountFromInput(
			await prompt.ask(
				"在 Sairn 连接自己的主钱包，复制「连接本机执行器」里的账户码。旧版可粘贴公开地址。切勿输入密钥或助记词 > ",
			),
			network,
			Date.now(),
		);
		const mode = await prompt.during(v.prepareOwner(owner));
		write(
			"请本人逐位核对将绑定的账户 " +
				owner +
				" · " +
				(mode === "disabled" ? "手动" : "统一账户") +
				"\n现货与永续均为可选，仅交易以下市场。",
		);
		const policy = await askPolicy(prompt, write);
		write(
			`请核对绑定 · ${network} · ${owner}\n${describePolicy(policy)}\n` +
				"以上限额仅由本机执行，不代表最大亏损。每笔操作仍需本人确认。\n" +
				"确认后才会创建本机 API 钱包。主钱包签名后将授予账户级交易权限。",
		);
		await accept(prompt, `BIND ${network}`);
		ensure(
			(await prompt.during(v.recheckMode(owner))) === mode,
			"MODE_CHANGED",
			"填写期间账户模式已变化，尚未创建 API 钱包，也没有签名。请重新绑定。",
		);
		const issuedAt = v.now();
		book.check();
		const agent = createAgentKey(directory);
		book.save({ type: "pending", data: { owner, network, agent, mode, policy, issuedAt, profileId: randomUUID() } });
	} else {
		const p = book.current;
		write("发现未完成的绑定。只核对同一授权，不会生成第二把钥匙。");
		const until = await prompt.during(findApproval(v, p));
		if (until !== null) {
			wallet(directory, p.agent);
			write(`已有链上授权。核对账户 ${p.owner} 和执行器 ${p.agent}\n${describePolicy(p.policy)}`);
			await accept(prompt, `RESUME ${network}`);
			book.save({ type: "approved", data: { until: await prompt.during(verifySetup(v, p)) } });
			return;
		}
		await prompt.during(v.confirmOwner(p.owner));
		write(
			`请核对原绑定 · ${network} · ${p.owner}\n${describePolicy(p.policy)}\n` +
				"重新显示请求会沿用原来的 API 钱包和限额。若限额不符合你的意愿，请退出，不要签名。",
		);
		await accept(prompt, `SHOW ${network}`);
		// The question has no time limit, so nothing that was checked before it still counts.
		ensure(
			(await prompt.during(findApproval(v, p))) === null,
			"ALREADY_APPROVED",
			"等待期间查到了原授权，没有显示新的请求，请勿再次签名。请重开启动器，选同一网络，用选项 1 核对后继续。",
		);
	}
	const p = book.current;
	ensure(p, "BOOK", "未能保存绑定。");
	wallet(directory, p.agent);
	write(describeExecutorApproval(network, PAGE[network], p.owner, p.agent, "personal"));
	await prompt.ask("本人在 Sairn 完成签名后按回车核对，未确认时按 Ctrl-C 退出 > ");
	const until = await prompt.during(verifySetup(v, p));
	book.save({ type: "approved", data: { until } });
}

export async function removeAccount({ book, venue, directory, prompt, write }: Operator) {
	const p = book.current;
	ensure(p, "NO_PROFILE", "没有本机绑定。");
	write(
		"先在 " +
			PAGE[p.network] +
			" 移除 sairn-ai，核对账户 " +
			p.owner +
			"、执行器 " +
			p.agent +
			"。这不会撤销挂单或平仓。",
	);
	await accept(prompt, `REMOVED ${p.network}`);
	ensure(
		await prompt.during(venue.revoked(p)),
		"STILL_APPROVED",
		"无法核实授权已经移除，请在 Sairn 复核。保留本机记录。",
	);
	book.check();
	if (listAgents(directory).includes(p.agent)) deleteAgentKey(directory, p.agent);
	book.save({ type: "removed", data: {} });
	write("已核对撤权并移除本地 API 密钥。历史回执和额度记录保留。");
}

export async function reviewUnknown({ book, venue: v, prompt, write }: Operator, requestId: string) {
	ensure(isRequestId(requestId), "REQUEST", "请提供原请求编号。");
	const a = book.find(requestId);
	ensure(a && a.receipt.state === "unknown", "NO_UNKNOWN", "没有该编号的未明操作。");
	const now = await prompt.during(v.refresh());
	ensure(now > a.expiresAfter + ACTION_SETTLE_MARGIN_MS, "WAIT", "上一笔仍可能到达交易所。请稍后再查。");
	const result = await prompt.during(v.lookup(a.owner, a.plan, a.receipt));
	const receipt = await prompt.during(v.coverage(a.owner, a.plan, result, a.nonce, "lookup"));
	if (JSON.stringify(receipt) !== JSON.stringify(a.receipt))
		book.save({ type: "receipt", data: { requestId, receipt } });
	write(`${describeReceipt(receipt)}\n${JSON.stringify(receipt)}`);
	if (receipt.state !== "unknown") return;
	write(
		"请在 Sairn 逐项核对历史、持仓、杠杆、止损和挂单。\n" +
			JSON.stringify(a.plan.intent) +
			"\n无法确认请退出。核对后解除阻塞仍保留预算和编号，不会重发。",
	);
	await accept(prompt, `REVIEWED ${requestId}`);
	// Preserve the observed execution facts. The protection snapshot above
	// belongs to the review, not to subsequent reads of this manual decision.
	const { protection: _protection, ...facts } = receipt;
	book.save({ type: "receipt", data: { requestId, receipt: { ...facts, state: "reviewed" } } });
}

export async function runPersonal(
	operator: Operator,
	terminal: boolean,
	allowPreview: boolean,
	command: "setup" | "start" | "session" = "start",
) {
	const { book, venue, directory, prompt, write } = operator;
	const firstSetup = command === "setup" && !book.active;
	if (firstSetup) await bindAccount(operator);
	const p = book.active;
	ensure(p, "NO_PROFILE", "请先在本机运行 bind 完成账户授权。");
	const temporary = command === "session";
	ensure(!temporary || !book.unresolved.length, "UNRESOLVED", "请按原限额启动，用原编号核对未明请求后再调整。");
	wallet(directory, p.agent);
	// bindAccount just verified this exact grant before saving it. There is
	// no intervening user wait. Every later start and every send verifies anew.
	if (!firstSetup && !temporary) await prompt.during(venue.verify(p, false));
	if (temporary)
		write(
			`Sairn · ${p.network} · 原绑定金额上限\n${describePolicy(p.policy)}\n` +
				"若有其他具名授权，本次调整无法启动。可用选项 1 按原限额启动，查询、减仓或撤单。",
		);
	const amounts = temporary ? await askSessionAmounts(prompt, write) : undefined;
	const summary = amounts
		? `仅本次运行，停止后恢复原上限\n${describePolicy(sessionPolicy(p.policy, amounts))}`
		: describePolicy(p.policy);
	write(`Sairn · ${p.network} · ${p.owner}\n${summary}\n${RISK}\n本机截止 ${new Date(usableUntil(p)).toISOString()}`);
	if (allowPreview) write("允许私有客户端逐次请求读取账户和起草。不要在共享隧道或公开插件使用。");
	if (book.unresolved.length)
		write(`请按原编号先查明未决操作 ${book.unresolved.map((a) => a.plan.intent.requestId).join(" ")}`);
	if (amounts) {
		const budget = book.estimateBudget(amounts.maxDaily, venue.clock.wallNow());
		write(
			`按本机时间估算，滚动 24 小时已用 ${budget.spent} USDC，本次上限下剩余 ${budget.remaining} USDC。新增风险操作还剩 ${budget.remainingActions} 次。\n` +
				"账户余额需另查。预览和提交时会按交易所时间复核额度。\n" +
				"保留原 API 钱包、市场、杠杆上限和截止时间。原客户端可按本次上限请求操作。每笔仍需本人确认。\n" +
				"核对以上金额后再启动。此处不签名、不开仓。",
		);
		await accept(prompt, `START ${p.network} LIMITS`);
		// Fresh checks after the person has finished, before the socket is available.
		await prompt.during(venue.verify(p));
		ensure(!prompt.ended.aborted, "DECLINED", "已取消本次启动。");
		return book.withSessionLimits(amounts, () => servePersonal(operator, terminal, allowPreview));
	}
	await accept(prompt, `START ${p.network}`);
	// A resumed setup checks the approval up to three times. Without a pause the first entry would meet the query limit.
	if (firstSetup)
		await prompt.during(
			venue.settle(
				() => write("绑定时已多次核对授权，正在等待本机查询额度恢复，最多一分钟，随后自动启动。"),
				prompt.ended,
			),
		);
	return servePersonal(operator, terminal, allowPreview);
}

async function servePersonal(
	{ book, venue, directory, prompt, write }: Operator,
	terminal: boolean,
	allowPreview: boolean,
) {
	const p = book.active;
	ensure(p && !prompt.ended.aborted, "NO_PROFILE", "启动已取消，请本人重新核对绑定。");
	const panel = new TerminalConfirmation(write);
	const dialog = platform() === "darwin" && !terminal;
	const service = new TradingService(
		book,
		venue,
		() => wallet(directory, p.agent),
		dialog ? confirmDialog : (message, signal) => panel.ask(message, signal),
		allowPreview,
	);
	prompt.ended.addEventListener("abort", () => service.stop(), { once: true });
	// A peer can leave after submission. Closing the socket server alone would
	// let the caller release the journal lock before the final receipt is saved.
	const pending = new Set<ReturnType<TradingService["answer"]>>();
	const listener = await listenOnSocket(directory, (input, signal) => {
		const task = service.answer(input, signal).then((answer) => {
			if (!answer.isError && answer.data.reviewCode) write(`\n${service.privateDraft()}\nSairn > `);
			return answer;
		});
		pending.add(task);
		return task.finally(() => pending.delete(task));
	});
	let foreground: Promise<void> | undefined;
	let withdraw: (() => void) | undefined;
	const display = (answer: ReturnType<TradingService["answer"]>, status = false) => {
		foreground = answer
			.then((r) => {
				let text = r.text;
				if (status && !r.isError && Array.isArray(r.data.unresolved)) {
					if (r.data.sessionLimits) text += "\n仅本次运行，停止后恢复原上限。";
					text += `\n${p.network} · 本机截止 ${new Date(usableUntil(p)).toISOString()}\n${describePolicy(p.policy)}`;
					text += `\n本机未明请求 ${r.data.unresolved.length} 笔。`;
					if (r.data.unresolved.length) text += "请用 lookup 和原请求编号查单，不要重发。";
					if (r.data.stopped) text += "已停止新签名。";
				}
				write(`${text}\n${JSON.stringify(r.data)}`);
			})
			.finally(() => {
				foreground = undefined;
			});
	};
	try {
		try {
			withdraw = offerSession(directory, p, allowPreview);
		} catch {
			write("快捷连接不可用，仍可在本窗口输入客户端名称查看手动配置。");
		}
		write(
			`已启动 ${p.network} · ${dialog ? "macOS 逐笔弹窗" : "本终端逐笔确认"}${book.hasSessionLimits ? " · 本次临时上限" : ""}。不要关闭此窗口。`,
		);
		if (withdraw)
			write(
				`Mac 快捷连接 · 再打开一次 Sairn.command，选择 ${p.network}，输入 C 启动 Claude Code、D 复制桌面版配置${allowPreview ? "、G 启动 ChatGPT 私有起草" : ""}。`,
			);
		write(
			"输入 claude、desktop、codex、stdio" +
				(allowPreview ? "、chatgpt。draft 查看私有草稿，review 八位编号 核对，discard 八位编号 丢弃" : "") +
				"。status 查状态，lookup 请求编号 查单。输入 stop 或按 Ctrl-C 停止。",
		);
		while (!prompt.ended.aborted) {
			const line = await prompt.ask("Sairn > ");
			if (line === "stop") break;
			if (panel.answer(line)) continue;
			if (line === "chatgpt" && !allowPreview) {
				write(
					"本次没有开启 ChatGPT 私有起草。请先用 status 和原编号核对未明操作。确认可停机后用菜单 2 或 6 启动，无需重新绑定。",
				);
				continue;
			}
			if (
				line === "claude" ||
				line === "desktop" ||
				line === "codex" ||
				line === "stdio" ||
				(line === "chatgpt" && allowPreview)
			) {
				if (line === "claude") {
					write(
						"此处只生成启动命令。保留本窗口，先用 status 核对限额和未明请求。\n" +
							"把下一整行复制到另一个可信终端运行，不要发到聊天里。\n" +
							`仅在新会话「${claudeSessionName(p)}」里输入 /mcp，核对 sairn-personal-${p.network} 已连接。\n` +
							"首次只查询 get_status。已有对话不会自动连接，无须全局添加服务。",
					);
				}
				write(connection(p, line));
				continue;
			}
			if (allowPreview && (line === "draft" || line === "review")) {
				write(service.privateDraft());
				continue;
			}
			if (allowPreview && /^discard [0-9a-f]{8}$/.test(line)) {
				write(service.discardPrivate(line.slice(8)));
				continue;
			}
			if (!foreground && allowPreview && /^review [0-9a-f]{8}$/.test(line)) {
				display(service.review(line.slice(7)));
				continue;
			}
			const requestId = line.startsWith("lookup ") ? line.slice(7) : "";
			if (!foreground && (line === "status" || isRequestId(requestId))) {
				display(
					service.answer(
						{
							network: p.network,
							profileId: p.profileId,
							access: "local",
							askedAt: venue.clock.wallNow(),
							method: requestId ? "get_order" : "get_status",
							args: requestId ? { requestId } : {},
						},
						prompt.ended,
					),
					line === "status",
				);
				continue;
			}
			write("未知命令或正在确认。输入 stop 可随时停止。");
		}
	} finally {
		service.stop();
		await Promise.all([listener.close(), foreground]);
		await Promise.allSettled(pending);
		try {
			withdraw?.();
		} catch {
			write("未能清理连接提示。执行器已关闭，旧提示无法启动交易。");
		}
		write(`已停止新签名。已提交订单请在 Sairn 核对。撤销 API 钱包请打开 ${PAGE[p.network]}`);
	}
}
