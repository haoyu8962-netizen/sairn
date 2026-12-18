import { useEffect, useState, useSyncExternalStore } from "react";
import { AGENTS_FEATURES } from "@/config/agents-features";
import { watchOrderFormForAutoOpen } from "@/lib/agents/order-draft-form-watch";
import { hasStoredOrderDraft, readStoredOrderDraft, startAutoOpenWatch } from "@/lib/agents/order-draft-session";
import { getOrderFormAgentSource } from "@/stores/use-order-entry-store";
import {
	getAgentDraftLoadState,
	getLoadedAgentDraftModules,
	loadAgentDraftModules,
	subscribeAgentDraftLoadState,
} from "./agent-draft-loader";

interface Props {
	orderEntryDraftReady: boolean;
}

export function AgentDraftHostMount({ orderEntryDraftReady }: Props) {
	const [hasDraft] = useState(
		() =>
			AGENTS_FEATURES.enabled &&
			(hasStoredOrderDraft() || getOrderFormAgentSource() !== null || getLoadedAgentDraftModules() !== null),
	);
	useEffect(() => {
		if (!hasDraft) return;
		const record = readStoredOrderDraft();
		if (record) startAutoOpenWatch(record.instance);
		return watchOrderFormForAutoOpen();
	}, [hasDraft]);

	if (!hasDraft) return null;
	return <LoadedAgentDraftHost orderEntryDraftReady={orderEntryDraftReady} />;
}

function LoadedAgentDraftHost({ orderEntryDraftReady }: Props) {
	const loadState = useSyncExternalStore(subscribeAgentDraftLoadState, getAgentDraftLoadState, getAgentDraftLoadState);

	useEffect(() => {
		if (getAgentDraftLoadState() === "idle") loadAgentDraftModules().catch(() => {});
	}, []);

	const modules = loadState === "loaded" ? getLoadedAgentDraftModules() : null;
	if (!modules) return null;
	const { AgentDraftHost } = modules;
	return <AgentDraftHost orderEntryDraftReady={orderEntryDraftReady} />;
}
