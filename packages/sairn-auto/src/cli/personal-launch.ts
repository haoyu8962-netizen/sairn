import { ensure, Refused } from "../personal/contract.ts";
import { personalDirectory } from "../personal/paths.ts";
import { claudeArgs, connection, tunnelArgs } from "./personal-connect.ts";
import { checkSession } from "./personal-session.ts";

// Invoked by the second interactive launcher. Emit data, never shell source. Keep stdout machine-readable.
async function launch() {
	const [, , network, target] = process.argv;
	ensure(
		process.stdin.isTTY &&
			process.argv.length === 4 &&
			(network === "mainnet" || network === "testnet") &&
			(target === "claude" || target === "chatgpt" || target === "desktop"),
		"USAGE",
		"请本人从 Sairn 菜单选择网络和客户端。",
	);
	const scope = await checkSession(personalDirectory(network), network, target === "chatgpt");
	if (target === "claude") return claudeArgs(scope).join("\0");
	if (target === "desktop") return connection(scope, target);
	return tunnelArgs(scope).join("\0");
}

launch()
	.then((value) => {
		process.stdout.write(value);
	})
	.catch((error: unknown) => {
		process.stdout.write(
			error instanceof Refused
				? `${error.code} · ${error.message}`
				: "CONNECTION_CHECK · 请在原执行器窗口核对状态，勿重复授权。",
		);
		process.exitCode = 1;
	});
