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
	return `把 AI 客户端接到这台电脑上的执行器。用哪个就做哪个，做完要完全退出那个客户端再打开。

【Claude Code】在终端里运行：
  claude mcp add --scope user ${SERVER} -- ${line}

【Codex CLI】在终端里运行：
  codex mcp add ${SERVER} -- ${line}
再在 ~/.codex/config.toml 的最后加上下面两行。不加的话，下单的确认框里可能有“以后都允许”一类的选项，选过一次就不再问：
  [mcp_servers.${SERVER}.tools.place_order]
  approval_mode = "prompt"

【Claude Desktop】打开“设置（Settings）→ 开发者（Developer）→ 编辑配置（Edit Config）”，在 claude_desktop_config.json 里写上：
${settings}
文件里已经有 "mcpServers" 时，只把 "${SERVER}" 那一段加进去，和原来的几段之间用逗号隔开。
改完要用 Cmd+Q 退出，只关窗口不会生效。

注意：
  · Claude Code 每次下单前都会先问你，跳过确认的模式也一样；没有人能回答的时候（例如 claude -p）下不了单。
  · 其他客户端正常情况下也会先问。请不要把下单工具（place_order）设成自动允许。
    Codex 开着跳过确认的模式（--dangerously-bypass-approvals-and-sandbox）时，加了上面两行也会直接下单。
  · 这里没有钥匙，钥匙只在执行器那边。下单要先在另一个终端窗口里启动执行器。
  · 移动了这个仓库，或者换了 Node，要重新运行这个命令，照新的内容再接一次。
    Claude Code 要先运行 claude mcp remove --scope user ${SERVER}，再添加。
  · 可选：在 Claude Code 的 ~/.claude/settings.json 里加上下面这条，不让它读执行器的目录。它挡得住直接读文件，挡不住在终端里运行的命令。
    ${denied}`;
}
