import { t } from "@lingui/core/macro";
import { toast } from "sonner";
import { prepareAgentDraftSubmit } from "@/lib/agents/agent-draft-submit";
import type { AgentDraftBridge } from "@/lib/agents/order-draft-bridge";
import { removeStoredOrderDraft, stopAutoOpenWatch } from "@/lib/agents/order-draft-session";
import { clearAgentDraft, findAgentDraft, getAgentDraft, getReplacedAgentDraft } from "@/stores/use-agent-draft-store";
import { AgentDraftSurface } from "./agent-draft-surface";

/** What the draft host registers for the order-entry surfaces and the order-entry store while it is mounted. */
export const AGENT_DRAFT_BRIDGE: AgentDraftBridge = {
	prepareSubmit: (getIdentity) => prepareAgentDraftSubmit(getIdentity),
	endOnFormReset: (cause, source) => {
		const ended = cause === "market" ? [getAgentDraft(), getReplacedAgentDraft()] : [findAgentDraft(source)];
		for (const current of ended) {
			if (!current) continue;
			removeStoredOrderDraft(current.instance);
			stopAutoOpenWatch(current.instance);
			clearAgentDraft(current.instance);
		}
		const current = ended[0];
		if (cause === "market" && current && current.phase !== "submitted" && current.phase !== "ended") {
			toast.info(t`The market changed, so the AI draft was cleared.`, { duration: 10_000 });
		}
	},
	Surface: AgentDraftSurface,
};
