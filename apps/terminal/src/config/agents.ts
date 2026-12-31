import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { BRAND_FILE_STEM, BRAND_PRIMARY_DOMAINS } from "./brand";
import type { PublicNetwork } from "./public-origins";

export const PERSONAL_EXECUTOR_GUIDE = `https://github.com/haoyu8962-netizen/${BRAND_FILE_STEM}/blob/main/packages/${BRAND_FILE_STEM}-auto/PERSONAL.md`;

/** One connection address per network, on the `mcp.` subdomain of the primary domain (plan §21.5). */
export function getAgentsConnectionUrl(network: PublicNetwork): string {
	return `https://mcp.${BRAND_PRIMARY_DOMAINS.apex}/v1/${network}`;
}

export type AgentClientId = "claude-code" | "codex" | "other";

export type AgentClientSetup = { kind: "command"; command: (url: string) => string } | { kind: "address" };

export interface AgentClientConfig {
	id: AgentClientId;
	name: string | MessageDescriptor;
	/** Set only after the client passed the recorded client test (plan §23.3 items 1, 2, 3, 5 and 7). */
	verified: boolean;
	/** The client can run programs on the user's computer: the local-control warning is a statement, otherwise a condition. */
	runsCommands: boolean;
	setup: AgentClientSetup;
	/** At most three steps. */
	steps: readonly MessageDescriptor[];
}

const RUN_IN_TERMINAL = msg`Run this command in a terminal.`;
const START_NEW_SESSION = msg`Start a new session so your AI loads the new tools.`;
const ASK_FOR_PRICE = msg`Ask your AI for the BTC price to check the connection.`;

export const AGENT_CLIENTS: readonly AgentClientConfig[] = [
	{
		id: "claude-code",
		name: "Claude Code",
		verified: false,
		runsCommands: true,
		setup: {
			kind: "command",
			command: (url) => `claude mcp add --transport http ${BRAND_FILE_STEM} --scope user ${url}`,
		},
		steps: [RUN_IN_TERMINAL, START_NEW_SESSION, ASK_FOR_PRICE],
	},
	{
		id: "codex",
		name: "Codex",
		verified: false,
		runsCommands: true,
		setup: { kind: "command", command: (url) => `codex mcp add ${BRAND_FILE_STEM} --url ${url}` },
		steps: [RUN_IN_TERMINAL, START_NEW_SESSION, ASK_FOR_PRICE],
	},
	{
		id: "other",
		name: msg`Other`,
		verified: false,
		runsCommands: false,
		setup: { kind: "address" },
		steps: [
			msg`In your AI app's settings, add a custom MCP server or connector.`,
			msg`Paste the connection address. It needs no sign-in: if asked, choose no authentication.`,
			msg`Start a new chat and ask for the BTC price to check the connection.`,
		],
	},
];

/** Untested clients stay out of the page entirely; the generic entry is always offered. */
export function getVisibleAgentClients(clients: readonly AgentClientConfig[] = AGENT_CLIENTS) {
	return clients.filter((client) => client.verified || client.id === "other");
}
