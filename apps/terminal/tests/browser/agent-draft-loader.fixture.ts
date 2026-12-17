import type { AgentDraftLoadState } from "@/components/agents/order-draft/agent-draft-loader";

/**
 * Stands in for the AI-draft loader in the order-entry fixture: the fixture registers the real bridge itself and
 * sets the load state, so the hint row's `load-failed` state can be shown without breaking a real chunk.
 */
let state: AgentDraftLoadState = "idle";
const listeners = new Set<() => void>();

export function setFixtureAgentDraftLoadState(next: AgentDraftLoadState): void {
	state = next;
	for (const listener of listeners) listener();
}

export async function loadAgentDraftModules(): Promise<never> {
	setFixtureAgentDraftLoadState("failed");
	throw new Error("The fixture loads no AI-draft chunk");
}

export function getLoadedAgentDraftModules(): null {
	return null;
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
