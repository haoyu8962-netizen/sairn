export type AgentDraftCommand = "fill" | "ignore" | "clear" | "retry" | "dismiss";

type Listener = (command: AgentDraftCommand, instance: string) => void;

const listeners = new Set<Listener>();

/**
 * The hint row's buttons, each naming the opening of the link its row showed; the draft host, which owns the draft's
 * storage and checks, carries them out only while that opening is still the one the command can act on.
 */
export function sendAgentDraftCommand(command: AgentDraftCommand, instance: string): void {
	for (const listener of listeners) listener(command, instance);
}

export function subscribeAgentDraftCommands(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
