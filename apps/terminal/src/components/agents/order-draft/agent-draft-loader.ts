import type { AgentDraftHost } from "./agent-draft-host";

/**
 * The AI-draft code is loaded only when the tab holds an order link: the trade page's startup path keeps
 * just this module and the bridge, which own no static import of the link decoder, the market directory,
 * the hashing library or the draft store. The load state is observable so the order-entry surfaces can say
 * that the draft could not be loaded and offer Retry without the lazy module itself.
 */
interface AgentDraftModules {
	AgentDraftHost: typeof AgentDraftHost;
}

export type AgentDraftLoadState = "idle" | "loading" | "loaded" | "failed";

let loaded: AgentDraftModules | null = null;
let pending: Promise<AgentDraftModules> | null = null;
let state: AgentDraftLoadState = "idle";
const listeners = new Set<() => void>();

function setState(next: AgentDraftLoadState): void {
	state = next;
	for (const listener of listeners) listener();
}

export function loadAgentDraftModules(): Promise<AgentDraftModules> {
	if (loaded) return Promise.resolve(loaded);
	if (!pending) {
		setState("loading");
		pending = import("./agent-draft-host").then(
			(host) => {
				loaded = { AgentDraftHost: host.AgentDraftHost };
				setState("loaded");
				return loaded;
			},
			(error: unknown) => {
				pending = null;
				setState("failed");
				throw error;
			},
		);
	}
	return pending;
}

export function getLoadedAgentDraftModules(): AgentDraftModules | null {
	return loaded;
}

export function getAgentDraftLoadState(): AgentDraftLoadState {
	return state;
}

export function subscribeAgentDraftLoadState(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
