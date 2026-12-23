import { createPost, TESTNET_ORIGIN } from "../hyperliquid/http.ts";
import { TestnetPort } from "../hyperliquid/testnet-port.ts";
import { readAgentKey } from "../keys/agent-key.ts";

/** The testnet with the keys that lie in the executor's directory. */
export function openTestnetPort(directory: string): TestnetPort {
	return new TestnetPort({
		post: createPost(TESTNET_ORIGIN),
		findWallet: (agent) => readAgentKey(directory, agent),
	});
}

export const API_PAGE = "https://app.hyperliquid-testnet.xyz/API";
export const AGENT_NAME = "sairn-ai";
