import { userInfo } from "node:os";
import { join } from "node:path";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";

/** Neither HOME, MCP arguments nor a project file may redirect the key directory. */
export function personalDirectory(network: DraftNetwork) {
	return join(userInfo().homedir, `.sairn-trading-${network}`);
}
