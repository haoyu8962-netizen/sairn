import { defaultDirectory } from "../journal/directory.ts";
import { programOf, shellLine } from "./command.ts";

const SERVER = "sairn-auto";

/** The directory in the notation of Claude Code's permission rules, where `//` begins an absolute path. */
function permissionPath(directory: string): string {
	return directory === defaultDirectory("testnet") ? "~/.sairn-auto/**" : `/${directory}/**`;
}

/** How each supported AI client is told where the tools are. */
export function describeConnections(directory: string): string {
	const [command, ...args] = programOf("mcp", [], directory);
	const line = shellLine([command, ...args]);
	const settings = JSON.stringify({ mcpServers: { [SERVER]: { command, args } } }, null, 2);
	const denied = JSON.stringify({ permissions: { deny: [`Read(${permissionPath(directory)})`] } });
	return `把 AI 客户端接到这台电脑上的执行器。用哪个就做哪个，做完要重新打开那个客户端。

【Claude Code】在终端里运行：
  claude mcp add --scope user ${SERVER} -- ${line}

【Codex CLI】在终端里运行：
  codex mcp add ${SERVER} -- ${line}

【Claude Desktop】打开“设置 → 开发者 → 编辑配置”，把下面的内容合并进 claude_desktop_config.json：
${settings}

注意：
  · 正常情况下，每次下单前客户端会先问你。请不要把下单工具（place_order）设成自动允许；开着跳过确认的模式时，AI 会直接下单。
  · 这里没有钥匙，钥匙只在执行器那边。下单要先在另一个终端窗口里启动执行器。
  · 移动了这个仓库，或者换了 Node，要重新运行这个命令，照新的内容再接一次。
  · 可选：在 Claude Code 的 ~/.claude/settings.json 里加上下面这条，不让它读执行器的目录。它挡得住直接读文件，挡不住在终端里运行的命令。
    ${denied}`;
}
