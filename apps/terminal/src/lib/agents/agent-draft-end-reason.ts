import { msg } from "@lingui/core/macro";
import type { Translate } from "@/lib/translate";
import type { AgentDraftEndReason } from "@/stores/use-agent-draft-store";

const MESSAGES = {
	used: msg`This AI draft was already submitted, so it no longer applies. Clear the form before you place an order.`,
	claimed: msg`This AI draft is being submitted or was already submitted from another tab, so it no longer applies. Check your orders, then clear the form before you place an order.`,
	account: msg`The account changed, so the AI draft no longer applies. Clear the form before you place an order.`,
	network: msg`The network changed, so the AI draft no longer applies. Clear the form before you place an order.`,
	expired: msg`This AI draft is more than 12 hours past its expiry, so it no longer applies. Clear the form before you place an order.`,
	replaced: msg`A newer order link was opened, so this AI draft no longer applies. Clear the form before you place an order.`,
} as const;

/** What the hint row and a refused order say about a draft that ended while the user had edited its form. */
export function describeEndedAgentDraft(reason: AgentDraftEndReason, translate: Translate): string {
	return translate(MESSAGES[reason]);
}
