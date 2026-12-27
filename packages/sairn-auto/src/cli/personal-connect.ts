import { join } from "node:path";
import type { Access, Scope } from "../personal/contract.ts";
import { shellLine } from "./command.ts";

export const CLIENTS = ["claude", "desktop", "codex", "chatgpt", "stdio"] as const;
export function claudeSessionName({ network }: Scope) {
	return `Sairn · ${network}`;
}

/** Only network, an opaque profile ID and the access level are carried to a client. */
export function clientSettings({ network, profileId }: Scope, access: Access) {
	const args = [
		"--experimental-strip-types",
		"--disable-warning=ExperimentalWarning",
		join(import.meta.dirname, "..", "mcp", "personal-main.ts"),
		"--network",
		network,
		"--profile",
		profileId,
		"--access",
		access,
	];
	return { type: "stdio", command: process.execPath, args };
}
export function connection(scope: Scope, client: (typeof CLIENTS)[number]) {
	const settings = clientSettings(scope, client === "chatgpt" ? "preview" : "local");
	const server = `sairn-personal-${scope.network}`;
	const json = JSON.stringify({ mcpServers: { [server]: settings } });
	const words = [settings.command, ...settings.args];
	switch (client) {
		case "claude":
			return shellLine([
				"claude",
				"--restricted",
				"--no-chrome",
				"--tools",
				"",
				"--permission-mode",
				"manual",
				"--strict-mcp-config",
				"--name",
				claudeSessionName(scope),
				"--mcp-config",
				json,
			]);
		case "desktop":
			return JSON.stringify(JSON.parse(json), null, 2);
		case "codex":
			return shellLine(["codex", "mcp", "add", server, "--", ...words]);
		case "stdio":
			return JSON.stringify(settings, null, 2);
		case "chatgpt": {
			const profile = `${server}-preview`;
			return [
				"仅限你自己可用的私有连接。服务器只有查询和起草工具，不能提交。请先由本人在 OpenAI 设置创建专用隧道。",
				"将命令中的 YOUR_TUNNEL_ID 在本机替换为隧道标识。不要把凭据或隧道信息发给智能体。",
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
					shellLine(words),
				]),
				shellLine(["tunnel-client", "doctor", "--profile", profile, "--explain"]),
				shellLine(["tunnel-client", "run", "--profile", profile]),
				"ChatGPT → Plugins → Add custom MCP server → Tunnel。只做本人私有测试，不能分享。执行器启动时须显式选择 --allow-preview。",
			].join("\n");
		}
	}
}
