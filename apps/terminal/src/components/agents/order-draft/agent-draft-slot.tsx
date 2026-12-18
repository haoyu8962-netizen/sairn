import { useLingui } from "@lingui/react/macro";
import { useSyncExternalStore } from "react";
import {
	type AgentDraftSurfaceProps,
	getAgentDraftBridge,
	subscribeAgentDraftBridge,
} from "@/lib/agents/order-draft-bridge";
import { useOrderEntryActions, useOrderFormAgentSource } from "@/stores/use-order-entry-store";
import { AgentDraftHintRow } from "./agent-draft-hint-row";
import { getAgentDraftLoadState, loadAgentDraftModules, subscribeAgentDraftLoadState } from "./agent-draft-loader";

export function AgentDraftSlot(props: AgentDraftSurfaceProps) {
	const { t } = useLingui();
	const bridge = useSyncExternalStore(subscribeAgentDraftBridge, getAgentDraftBridge, getAgentDraftBridge);
	const loadState = useSyncExternalStore(subscribeAgentDraftLoadState, getAgentDraftLoadState, getAgentDraftLoadState);
	const source = useOrderFormAgentSource();
	const { resetForm } = useOrderEntryActions();
	if (bridge) {
		const { Surface } = bridge;
		return <Surface {...props} />;
	}
	if (loadState !== "failed") return null;
	const retry = { key: "retry", label: t`Retry`, onPress: () => void loadAgentDraftModules().catch(() => {}) };
	return (
		<AgentDraftHintRow
			variant={props.variant}
			phase="load-failed"
			text={t`Couldn't load the AI draft. You can still place orders yourself.`}
			actions={source === null ? [retry] : [retry, { key: "clear", label: t`Clear`, onPress: resetForm }]}
		/>
	);
}
