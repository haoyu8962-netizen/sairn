import { create } from "zustand";
import type { OrderFormFill } from "@/stores/use-order-entry-store";

export type AgentDraftPhase = "offered" | "account-mismatch" | "check-failed" | "filled" | "ended" | "submitted";
/** Why a filled draft the user had edited stopped being submittable; the form keeps the edits until it is cleared. */
export type AgentDraftEndReason = "used" | "claimed" | "account" | "network" | "expired" | "replaced";
export type AgentDraftIdStatus = "unchecked" | "checking" | "unused" | "used" | "failed";
export type AgentDraftAutoOpenGate = "wait" | "ready" | "never";

/**
 * The AI draft this form is working on (Sairn for Agents, plan §21.2 and §22.4), in memory only. While its phase
 * is `filled`, every order from this form goes through the forced review. Clearing or resetting the form and a
 * market change end it; the draft host ends it on an account or network change and the first submission handed
 * to the exchange marks it `submitted`. When such a change finds the filled form edited by the user, the draft
 * becomes `ended` instead: the edits stay and nothing is sent from the form until it is cleared, the market
 * changes or a new link is opened. This store is loaded only with the draft host.
 */
export interface AgentDraftContext {
	id: `0x${string}`;
	/** This opening of the link: settlements and checks of another opening leave the context alone. */
	instance: string;
	/** The link's expiry minus its fixed lifetime (ms). */
	draftedAt: number;
	/** The link's expiry (ms); the draft ID can be claimed until 12 hours after it. */
	expiresAt: number;
	network: "mainnet" | "testnet";
	/** The account the draft is bound to once known: the link's `acct`, or the account that checked it. */
	account: string | null;
	/** The link's `acct`, when it named one. */
	draftAccount: string | null;
	marketIdentity: string | null;
	assetId: number;
	phase: AgentDraftPhase;
	idStatus: AgentDraftIdStatus;
	/** The one-time automatic review: `pending` until a surface decided it. */
	autoOpen: "pending" | "done";
	/** `never` once anything since the link was opened ruled the automatic review out; it never turns back. */
	autoOpenGate: AgentDraftAutoOpenGate;
	fill: OrderFormFill;
	/** The form right after the fill (`getOrderFormFillSignature`), to tell whether the user changed it since. */
	fillSignature: string | null;
	/** `getOrderFormGeneration()` when the form was filled; any other value means the filled form is gone. */
	formGeneration: number;
	/** Set with the `ended` phase. */
	endReason?: AgentDraftEndReason;
	/** The user pressed Fill in on an offered draft; the host fills once its checks pass again. */
	fillRequested?: boolean;
	/**
	 * The form when Fill in was pressed (`getOrderFormFillSignature`): a form that differs by the time the checks pass
	 * was edited since, so the request is withdrawn and Fill in offered again instead of overwriting the edit.
	 */
	fillRequestSignature?: string;
	/**
	 * The exchange answered, when a submission checked the ID right before sending it, that it already knows the ID
	 * (submitted from another browser or device): the draft host ends the draft as used.
	 */
	idUsedBeforeSend?: true;
	/** A submitted draft whose form still holds it: the user dismissed its receipt row. */
	receiptDismissed?: true;
}

interface AgentDraftStore {
	agentDraft: AgentDraftContext | null;
	/**
	 * A draft a newer link replaced while the order form still held it (edited, ended or submitted): `ended` with the
	 * reason `replaced`, it keeps every order from that form blocked until the form is cleared or the newer draft is
	 * filled in, whatever happens to the newer draft meanwhile.
	 */
	replacedDraft: AgentDraftContext | null;
}

const useAgentDraftStore = create<AgentDraftStore>()(() => ({ agentDraft: null, replacedDraft: null }));

/** Sets the current draft; `null` forgets every draft of the page, a replaced one included. */
export function setAgentDraft(agentDraft: AgentDraftContext | null): void {
	useAgentDraftStore.setState(agentDraft === null ? { agentDraft: null, replacedDraft: null } : { agentDraft });
}

/** Updates the context only while it is still the given opening of the link. */
export function updateAgentDraft(instance: string, patch: Partial<Omit<AgentDraftContext, "instance">>): void {
	useAgentDraftStore.setState((state) =>
		state.agentDraft?.instance === instance ? { agentDraft: { ...state.agentDraft, ...patch } } : state,
	);
}

/** Ends the context of the given opening of the link, current or replaced. */
export function clearAgentDraft(instance: string): void {
	useAgentDraftStore.setState((state) => {
		const agentDraft = state.agentDraft?.instance === instance ? null : state.agentDraft;
		const replacedDraft = state.replacedDraft?.instance === instance ? null : state.replacedDraft;
		return agentDraft === state.agentDraft && replacedDraft === state.replacedDraft
			? state
			: { agentDraft, replacedDraft };
	});
}

/** A newer link replaces the current draft whose form the user kept: it turns `ended` (`replaced`) beside the newer one. */
export function replaceAgentDraft(instance: string): void {
	useAgentDraftStore.setState((state) => {
		const previous = state.agentDraft;
		if (previous?.instance !== instance) return state;
		return {
			agentDraft: null,
			replacedDraft: {
				...previous,
				phase: "ended",
				endReason: "replaced",
				autoOpen: "done",
				autoOpenGate: "never",
				fillRequested: false,
				fillRequestSignature: undefined,
			},
		};
	});
}

export function getAgentDraft(): AgentDraftContext | null {
	return useAgentDraftStore.getState().agentDraft;
}

export function getReplacedAgentDraft(): AgentDraftContext | null {
	return useAgentDraftStore.getState().replacedDraft;
}

/** The context of the given opening, current or replaced. */
export function findAgentDraft(instance: string | null): AgentDraftContext | null {
	if (instance === null) return null;
	const { agentDraft, replacedDraft } = useAgentDraftStore.getState();
	if (agentDraft?.instance === instance) return agentDraft;
	return replacedDraft?.instance === instance ? replacedDraft : null;
}

export function useAgentDraft(): AgentDraftContext | null {
	return useAgentDraftStore((state) => state.agentDraft);
}

export function useReplacedAgentDraft(): AgentDraftContext | null {
	return useAgentDraftStore((state) => state.replacedDraft);
}
