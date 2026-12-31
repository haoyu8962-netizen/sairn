import { unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import { checkPrivateDirectory, checkPrivateFile, readTextIfPresent } from "../journal/directory.ts";
import { ensure, readScope, type Scope } from "../personal/contract.ts";
import { askExecutor, ExecutorNotRunningError } from "../socket/client.ts";
import { socketPath } from "../socket/path.ts";
import { readExecutorAnswer } from "../socket/protocol.ts";

const NAME = "client-session";
const MISSING = "请保留此网络的执行器窗口。若尚未启动，请先用菜单 1 或 2 启动，再另开本窗口。";

/** The executor holds the exclusive directory lock for the whole lifetime of this hint. Never serialize a profile. */
export function offerSession(directory: string, { network, profileId }: Scope, allowPreview: boolean) {
	ensure(checkPrivateDirectory(directory), "NO_SESSION", MISSING);
	const path = join(directory, NAME);
	if (checkPrivateFile(path)) unlinkSync(path);
	writeFileSync(path, [network, profileId, allowPreview ? "preview" : "local"].join(" "), { flag: "wx", mode: 0o600 });
	return () => {
		if (checkPrivateFile(path)) unlinkSync(path);
	};
}

/** Only the human's second launcher uses this. A running MCP never discovers or switches profiles. */
export async function checkSession(directory: string, network: DraftNetwork, privateClient: boolean) {
	ensure(checkPrivateDirectory(directory), "NO_SESSION", MISSING);
	const descriptor = readTextIfPresent(join(directory, NAME));
	ensure(descriptor, "NO_SESSION", MISSING);
	const [source, id, mode, ...extra] = descriptor.split(" ");
	ensure(source === network && !extra.length && (mode === "preview" || mode === "local"), "SESSION_CHANGED", MISSING);
	const scope = readScope(source, id);
	ensure(!privateClient || mode === "preview", "PREVIEW_DISABLED", "未开启私有起草。核对后用菜单 2 或 6 启动。");
	// This local check neither exports status to a client nor queries an exchange. In particular it is not proof of login.
	const status = await askExecutor(
		socketPath(directory),
		{ ...scope, access: "local", method: "get_status", args: {}, askedAt: Date.now() },
		3000,
	)
		.then(readExecutorAnswer)
		.catch((error: unknown) => {
			ensure(!(error instanceof ExecutorNotRunningError), "EXECUTOR_NOT_RUNNING", MISSING);
			throw error;
		});
	ensure(
		!status.isError && status.data.network === network,
		"SESSION_CHANGED",
		"无法核对绑定，请在原窗口输入 status。",
	);
	ensure(status.data.stopped === false, "STOPPED", "本次已停机。请先在原窗口核对 status。");
	ensure(
		!privateClient || status.data.privateDraftsEnabled === true,
		"PREVIEW_DISABLED",
		"运行中的执行器未开启私有起草。核对后用菜单 2 或 6 启动。",
	);
	return scope;
}
