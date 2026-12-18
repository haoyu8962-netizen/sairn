import { useEffect, useSyncExternalStore } from "react";
import { decideAgentDraftAutoOpen } from "@/lib/agents/agent-draft-submit";
import type { AgentDraftSurfaceProps } from "@/lib/agents/order-draft-bridge";
import {
	finishAutoOpen,
	getAutoOpenBlockVersion,
	hasOpenDialog,
	isAutoOpenBlocked,
	subscribeStoredOrderDraft,
} from "@/lib/agents/order-draft-session";
import { updateAgentDraft, useAgentDraft } from "@/stores/use-agent-draft-store";
import { getOrderFormFillSignature } from "@/stores/use-order-entry-store";
import { AgentDraftHint } from "./agent-draft-hint";

export function AgentDraftSurface({ variant, readAutoOpenInput, openReview }: AgentDraftSurfaceProps) {
	const draft = useAgentDraft();
	useSyncExternalStore(subscribeStoredOrderDraft, getAutoOpenBlockVersion, getAutoOpenBlockVersion);

	useEffect(() => {
		if (!draft || draft.phase !== "filled" || draft.autoOpen !== "pending") return;
		const input = readAutoOpenInput();
		const decision = decideAgentDraftAutoOpen({
			gate: isAutoOpenBlocked(draft.instance) ? "never" : draft.autoOpenGate,
			active: input.active,
			formAtDraft: draft.fillSignature !== null && getOrderFormFillSignature() === draft.fillSignature,
			otherDialogOpen: input.surfaceDialogOpen || hasOpenDialog(),
			stage: input.stage,
			isMarkReady: input.isMarkReady,
			canSubmit: input.canSubmit,
		});
		if (decision === "wait") return;
		finishAutoOpen(draft.instance);
		updateAgentDraft(
			draft.instance,
			decision === "open" ? { autoOpen: "done" } : { autoOpen: "done", autoOpenGate: "never" },
		);
		if (decision === "open") openReview();
	});

	return <AgentDraftHint variant={variant} />;
}
