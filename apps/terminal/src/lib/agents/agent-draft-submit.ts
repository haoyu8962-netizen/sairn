import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { toast } from "sonner";
import { readDraftIdAnswer } from "@/domain/agents/order-draft";
import type {
	ClientOrderIdClaimContext,
	ForcedOrderSubmit,
	OrderReviewIdentity,
} from "@/domain/trade/forced-order-review";
import type { OrderActionStage } from "@/domain/trade/order-action-stage";
import { describeEndedAgentDraft } from "@/lib/agents/agent-draft-end-reason";
import { CLAIM_WINDOW_MS, claimDraftId } from "@/lib/agents/draft-claims";
import { removeStoredOrderDraft } from "@/lib/agents/order-draft-session";
import { isScaleOrderType, isTwapOrderType } from "@/lib/trade/order-types";
import {
	type AgentDraftAutoOpenGate,
	type AgentDraftContext,
	findAgentDraft,
	getAgentDraft,
	updateAgentDraft,
} from "@/stores/use-agent-draft-store";
import {
	getOrderEntryFormSnapshot,
	getOrderFormAgentSource,
	getOrderFormGeneration,
} from "@/stores/use-order-entry-store";

const NETWORK_BY_ENV = { Mainnet: "mainnet", Testnet: "testnet" } as const;
/** The cap on the one `orderStatus` request a draft's submission makes after its claim; the signing deadline still applies. */
export const DRAFT_ID_CHECK_TIMEOUT_MS = 5_000;

function isSubmittable(draft: AgentDraftContext | null, instance: string, account: string): boolean {
	return (
		draft !== null &&
		draft.instance === instance &&
		draft.phase === "filled" &&
		draft.idStatus === "unused" &&
		!draft.idUsedBeforeSend &&
		draft.formGeneration === getOrderFormGeneration() &&
		getOrderFormAgentSource() === instance &&
		(draft.account === null || draft.account === account)
	);
}

/**
 * Asks the exchange once, without any cache, whether it knows the draft ID for the account: `unused` only for an
 * explicit `unknownOid`; a failure, a timeout or an answer of another shape is `unchecked`.
 */
async function checkDraftIdWithExchange(
	context: ClientOrderIdClaimContext,
	account: string,
	id: `0x${string}`,
): Promise<"unused" | "used" | "unchecked"> {
	let answer: unknown;
	try {
		answer = await context.info.orderStatus(
			{ user: account as `0x${string}`, oid: id },
			AbortSignal.timeout(DRAFT_ID_CHECK_TIMEOUT_MS),
		);
	} catch {
		return "unchecked";
	}
	const read = readDraftIdAnswer(answer, id);
	return read.kind === "unreadable" ? "unchecked" : read.kind;
}

function blockUnmatchedForm(): "blocked" {
	toast.info(
		t`This form was filled from an AI draft that no longer applies. Clear the form before you place an order.`,
	);
	return "blocked";
}

/**
 * The forced review an order-entry surface submits through, decided by the form's mark (`getOrderFormAgentSource`):
 * the opening of a link whose AI draft filled the form, kept through the user's edits until the form is reset or
 * moves to another market. Without a mark the order is the user's own (`undefined`). With one, it is never an
 * ordinary order, whatever the saved confirmation preference says:
 * - the marked draft is `filled`: the forced review. The draft ID goes on the first submission's entry order once the
 *   exchange said it was unused; that submission claims it in this browser right before it is sent (the draft must
 *   still be the same opening, filled, unused and on the form it filled after the claim, `isCurrent` checks it again
 *   after the margin check and at the exchange call, together with the claim's own record, `isHeld`) and ends the
 *   draft when it reaches the exchange (`handedOff`, unknown included). After the claim the submission asks the
 *   exchange once more, with a fresh `orderStatus` request for the claimed account and ID capped at
 *   `DRAFT_ID_CHECK_TIMEOUT_MS`, read by `readDraftIdAnswer` like the page's own check: only an explicit `unknownOid`
 *   goes on; an ID the exchange knows releases the claim and ends the draft as used (`"used"`), and a failed, late or
 *   unreadable answer releases it and keeps the draft (`"unchecked"`). A claim whose record is gone, taken over or
 *   unreadable by then sends nothing (`null`), and so does a browser that cannot keep claims at all (`"unsupported"`,
 *   which tells the user to place the order themselves). While the ID is checked or the check failed, or once the
 *   draft is more than `CLAIM_WINDOW_MS` past its expiry, nothing is sent.
 * - the marked draft is `submitted` (handed to the exchange, the form not cleared): the forced review without the ID
 *   and without a claim, for the draft's own account and network only; under another one `"blocked"` with the notice
 *   to clear the form.
 * - the marked draft `ended` (replaced by a newer link included) or no draft matches the mark: `"blocked"` with a
 *   notice that says to clear the form.
 * A TWAP or Scale order cannot carry the draft ID, so a marked form does not send one. Every update is bound to the
 * marked opening, so a late result of an earlier draft leaves a newer one alone.
 */
export function prepareAgentDraftSubmit(
	getIdentity: () => OrderReviewIdentity | null,
	source: string | null = getOrderFormAgentSource(),
): ForcedOrderSubmit | "blocked" | undefined {
	if (source === null) return undefined;
	const draft = findAgentDraft(source);
	if (!draft || draft.formGeneration !== getOrderFormGeneration()) return blockUnmatchedForm();
	if (draft.phase === "ended") {
		toast.info(describeEndedAgentDraft(draft.endReason ?? "used", (descriptor) => i18n._(descriptor)));
		return "blocked";
	}
	if (draft.phase !== "filled" && draft.phase !== "submitted") return blockUnmatchedForm();
	if (draft.phase === "filled" && draft.idUsedBeforeSend) {
		toast.info(describeEndedAgentDraft("used", (descriptor) => i18n._(descriptor)));
		return "blocked";
	}
	if (draft.phase === "filled" && Date.now() > draft.expiresAt + CLAIM_WINDOW_MS) {
		updateAgentDraft(draft.instance, { phase: "ended", endReason: "expired", autoOpen: "done", autoOpenGate: "never" });
		toast.info(describeEndedAgentDraft("expired", (descriptor) => i18n._(descriptor)));
		return "blocked";
	}
	const { orderType } = getOrderEntryFormSnapshot();
	if (isTwapOrderType(orderType) || isScaleOrderType(orderType)) {
		toast.info(
			t`An AI draft can't be sent as a TWAP or Scale order. Switch back to its order type, or clear the form to place this order yourself.`,
		);
		return "blocked";
	}
	const identity = getIdentity();
	if (!identity) return "blocked";
	const account = identity.accountAddress.toLowerCase();
	if (NETWORK_BY_ENV[identity.network] !== draft.network || (draft.account !== null && draft.account !== account)) {
		return draft.phase === "submitted" ? blockUnmatchedForm() : "blocked";
	}
	const review = {
		network: identity.network,
		accountAddress: identity.accountAddress as `0x${string}`,
		source: "ai-draft",
	} as const;
	if (draft.phase === "submitted") return { review };
	if (draft.idStatus !== "unused") {
		toast.info(
			draft.idStatus === "failed"
				? t`Couldn't check whether this AI draft was already submitted. Use Retry next to the order button.`
				: t`Still checking this AI draft. Try again in a moment.`,
		);
		return "blocked";
	}
	const { id, instance, expiresAt, network } = draft;
	return {
		review,
		clientOrderId: id,
		claimClientOrderId: async (context) => {
			if (NETWORK_BY_ENV[context.network] !== network) return null;
			if (!isSubmittable(getAgentDraft(), instance, account)) return null;
			const result = await claimDraftId(account, id, expiresAt);
			if (!result.ok) return result.reason === "unsupported" ? "unsupported" : null;
			if (!isSubmittable(getAgentDraft(), instance, account)) {
				await result.claim.settle(false);
				return null;
			}
			const check = await checkDraftIdWithExchange(context, account, id);
			if (check !== "unused") {
				await result.claim.settle(false);
				if (check === "used") updateAgentDraft(instance, { idUsedBeforeSend: true });
				return check;
			}
			const isCurrent = () => result.claim.isHeld() && isSubmittable(getAgentDraft(), instance, account);
			if (!isCurrent()) {
				await result.claim.settle(false);
				return null;
			}
			return {
				settle: (handedOff) => result.claim.settle(handedOff),
				isCurrent,
			};
		},
		onSettled: ({ handedOff }) => {
			if (!handedOff) return;
			removeStoredOrderDraft(instance);
			updateAgentDraft(instance, { phase: "submitted", account });
		},
	};
}

export type AgentDraftAutoOpenDecision = "open" | "wait" | "never";

export interface AgentDraftAutoOpenInput {
	gate: AgentDraftAutoOpenGate;
	/** The surface is the one on screen (the phone trade view is mounted but may be hidden). */
	active: boolean;
	formAtDraft: boolean;
	otherDialogOpen: boolean;
	stage: OrderActionStage;
	isMarkReady: boolean;
	canSubmit: boolean;
}

/**
 * The surface's half of the one-time automatic review (plan §22.4). Data that is still loading waits; a step
 * the user has to take (connect, terms, enable, deposit, switch), another dialog, an edited form or a form
 * that does not validate once its data is in means it never opens by itself for this draft.
 */
export function decideAgentDraftAutoOpen(input: AgentDraftAutoOpenInput): AgentDraftAutoOpenDecision {
	if (input.gate === "never" || !input.formAtDraft || input.otherDialogOpen) return "never";
	if (input.stage !== "submit" && input.stage !== "balanceLoading") return "never";
	if (input.stage === "balanceLoading" || input.gate === "wait" || !input.isMarkReady || !input.active) return "wait";
	return input.canSubmit ? "open" : "never";
}
