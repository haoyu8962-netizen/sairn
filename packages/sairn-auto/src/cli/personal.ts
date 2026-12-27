import { parseArgs } from "node:util";
import { personalVenue } from "../hyperliquid/personal-venue.ts";
import { AlreadyRunningError } from "../journal/instance-lock.ts";
import { PersonalBook } from "../personal/book.ts";
import { ensure, Refused } from "../personal/contract.ts";
import { personalDirectory } from "../personal/paths.ts";
import { usableUntil } from "../personal/profile.ts";
import { whenAskedToEnd } from "./ending.ts";
import { CLIENTS, connection } from "./personal-connect.ts";
import { bindAccount, removeAccount, reviewUnknown, runPersonal } from "./personal-operator.ts";
import { isPersonPresent, openPrompt, PromptClosedError } from "./prompt.ts";

const write = (value: string) => {
	process.stdout.write(`${value}\n`);
};
const HELP =
	"Sairn 个人交易 · 仅本人操作\npersonal setup|bind|status|start|session|disconnect|resolve <requestId>|config <claude|desktop|codex|stdio|chatgpt> --network mainnet|testnet\nsession 仅在本次运行使用本人重新确认的金额上限。启动可选 --terminal（终端内确认）、--allow-preview（私有查询及起草）。运行时输入 stop 停止。";
async function main() {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			network: { type: "string" },
			terminal: { type: "boolean" },
			"allow-preview": { type: "boolean" },
			help: { type: "boolean" },
		},
	});
	if (values.help || !positionals.length) {
		write(HELP);
		return;
	}
	const [command, arg] = positionals,
		network = values.network;
	ensure(
		(network === "mainnet" || network === "testnet") &&
			["setup", "bind", "status", "start", "session", "disconnect", "resolve", "config"].includes(command) &&
			positionals.length === (command === "config" || command === "resolve" ? 2 : 1) &&
			(command === "start" ||
				command === "setup" ||
				command === "session" ||
				(!values.terminal && !values["allow-preview"])),
		"USAGE",
		HELP,
	);
	ensure(
		isPersonPresent() && process.stdout.isTTY,
		"TERMINAL",
		"请本人在交互终端中操作，不能从智能体、管道或后台启动。",
	);
	const directory = personalDirectory(network);
	const book = PersonalBook.open(directory, network);
	const prompt = openPrompt();
	whenAskedToEnd(() => prompt.close());
	try {
		const operator = { book, venue: personalVenue(network), directory, prompt, write };
		switch (command) {
			case "bind":
				await bindAccount(operator);
				write(`绑定已完成。本人运行 personal start --network ${network} 启动，启动后输入客户端名称获取连接配置。`);
				break;
			case "status": {
				const profile = book.active;
				write(
					JSON.stringify({
						network,
						state: profile ? "configured" : book.current ? "pending" : "not_bound",
						policy: profile?.policy,
						expiresAt: profile ? usableUntil(profile) : undefined,
						unknown: book.unresolved.map((a) => a.plan.intent.requestId),
					}),
				);
				break;
			}
			case "setup":
			case "start":
			case "session":
				await runPersonal(operator, values.terminal === true, values["allow-preview"] === true, command);
				break;
			case "disconnect":
				await removeAccount(operator);
				break;
			case "resolve":
				await reviewUnknown(operator, arg);
				break;
			case "config": {
				const client = CLIENTS.find((c) => c === arg);
				ensure(client, "CLIENT", HELP);
				const profile = book.active;
				ensure(profile, "NO_PROFILE", "请先正常绑定账户。");
				write(connection(profile, client));
				break;
			}
		}
	} finally {
		prompt.close();
		book.close();
	}
}
main().catch((error) => {
	if (error instanceof PromptClosedError) {
		write("已退出，不再签名。请在 Sairn 核对委托和授权状态。");
		return;
	}
	if (error instanceof AlreadyRunningError) write("另一窗口正在操作此网络，请在运行窗口中输入客户端名称或 stop。");
	else if (error instanceof Refused) write(error.message);
	else write("未能完成本机或交易所核对。保留现有记录，检查网络和操作步骤，不要重发。使用 --help 查看命令。");
	process.exitCode = 1;
});
