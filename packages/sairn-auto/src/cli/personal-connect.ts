import { join } from "node:path";
import type { Access, Scope } from "../personal/contract.ts";
import { shellLine } from "./command.ts";

export const CLIENTS = ["claude", "desktop", "codex", "chatgpt", "stdio"] as const;
export function claudeSessionName({ network }: Scope) {
	return `Sairn · ${network}`;
}

/** Only network, an opaque profile ID and the access level are carried to a client. */
export function clientSettings({ network, profileId }: Scope, access: Access) {
	const entry = import.meta.filename.endsWith(".mjs") ? "personal-main.mjs" : "personal-main.ts";
	const args = [
		"--experimental-strip-types",
		"--disable-warning=ExperimentalWarning",
		join(import.meta.dirname, "..", "mcp", entry),
		"--network",
		network,
		"--profile",
		profileId,
		"--access",
		access,
	];
	return { type: "stdio", command: process.execPath, args };
}

function desktopConfig(scope: Scope) {
	return { mcpServers: { [`sairn-personal-${scope.network}`]: clientSettings(scope, "local") } };
}

export function claudeArgs(scope: Scope) {
	const server = `sairn-personal-${scope.network}`;
	return [
		"--restricted",
		"--no-chrome",
		"--tools",
		"",
		"--permission-mode",
		"manual",
		"--strict-mcp-config",
		"--name",
		claudeSessionName(scope),
		"--append-system-prompt",
		`本会话只用 ${server}。首次请求先 get_status 核对 ${scope.network}、有效期、停止状态和未明请求。连接不符就停下，不切换服务。预览不等于成交。每笔提交须本人在本机独立确认。禁止重发。`,
		"--mcp-config",
		JSON.stringify(desktopConfig(scope)),
	];
}

/** Keep the tunnel's environment out of the stdio server. No token, tunnel ID or account is an argument. */
export function tunnelCommand(scope: Scope) {
	const { command, args } = clientSettings(scope, "preview");
	return shellLine(["/usr/bin/env", "-i", command, ...args]);
}

// An older tunnel profile must never attach to a replacement binding on the same network.
function tunnelProfile({ network, profileId }: Scope) {
	return `sairn-personal-${network}-preview-${profileId}`;
}

export function tunnelArgs(scope: Scope) {
	return [
		"--profile",
		tunnelProfile(scope),
		"--mcp.command",
		tunnelCommand(scope),
		"--mcp.stdio-failure-policy",
		"exit",
		"--admin-ui.enabled=false",
		"--health.listen-addr",
		"127.0.0.1:0",
	];
}

export function connection(scope: Scope, client: (typeof CLIENTS)[number]) {
	const server = `sairn-personal-${scope.network}`;
	switch (client) {
		case "claude":
			return shellLine(["claude", ...claudeArgs(scope)]);
		case "desktop":
			return JSON.stringify(desktopConfig(scope), null, 2);
		case "codex": {
			const { command, args } = clientSettings(scope, "local");
			return shellLine(["codex", "mcp", "add", server, "--", command, ...args]);
		}
		case "stdio":
			return JSON.stringify(clientSettings(scope, "local"), null, 2);
		case "chatgpt": {
			const profile = tunnelProfile(scope);
			return [
				"仅限你自己可用的私有连接。服务器只有查询和起草工具，不能提交。请先由本人在 OpenAI 设置创建专用隧道。",
				"首次使用本次绑定，请在本机将 YOUR_TUNNEL_ID 换成新的专用隧道标识后运行 init。默认配置从隧道环境读取 CONTROL_PLANE_API_KEY。不要把凭据或隧道信息发给智能体。",
				shellLine([
					"tunnel-client",
					"init",
					"--sample",
					"sample_mcp_stdio_local",
					"--profile",
					profile,
					"--tunnel-id",
					"YOUR_TUNNEL_ID",
					"--mcp-command",
					tunnelCommand(scope),
				]),
				shellLine(["tunnel-client", "doctor", ...tunnelArgs(scope), "--explain"]),
				"检查通过后，在配置好运行凭据的终端打开 Sairn.command，选择同一网络和 G。也可单独运行以下命令。",
				shellLine(["tunnel-client", "run", ...tunnelArgs(scope)]),
				"ChatGPT → Plugins → Add custom MCP server → Tunnel。只做本人私有测试，不能分享。执行器启动时须显式选择 --allow-preview。",
			].join("\n");
		}
	}
}
