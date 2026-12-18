import type { ComponentType } from "react";
import type { ForcedOrderSubmit, OrderReviewIdentity } from "@/domain/trade/forced-order-review";
import type { OrderActionStage } from "@/domain/trade/order-action-stage";

/** What an order-entry surface knows for the one-time automatic review, read only when a draft asks. */
export interface AgentDraftAutoOpenInput {
	/** The surface is the one on screen (the phone trade view is mounted but may be hidden). */
	active: boolean;
	/** A dialog this surface owns is open (wallet, margin, slippage, a pending review). */
	surfaceDialogOpen: boolean;
	stage: OrderActionStage;
	isMarkReady: boolean;
	canSubmit: boolean;
}

export interface AgentDraftSurfaceProps {
	variant: "desktop" | "mobile";
	readAutoOpenInput: () => AgentDraftAutoOpenInput;
	/** Presses the order button: the same path as a click, which opens the forced review. */
	openReview: () => void;
}

/**
 * The AI-draft code an order-entry surface calls into. The surfaces and the order-entry store import only this
 * module, which holds types and one registration point; the lazily loaded draft host registers the
 * implementation while it is mounted. With the feature off, or without a stored link, nothing registers.
 */
export interface AgentDraftBridge {
	/** The forced review the order button submits through while a draft is filled; `"blocked"` sends nothing. */
	prepareSubmit(getIdentity: () => OrderReviewIdentity | null): ForcedOrderSubmit | "blocked" | undefined;
	/**
	 * The order form was reset (`reset`) or moved to another market (`market`). A reset ends the draft that filled the
	 * form (`source`, the form's mark before the reset); a market change ends every draft of the page.
	 */
	endOnFormReset(cause: "reset" | "market", source: string | null): void;
	/** The hint row and the automatic review, rendered by the surface's slot. */
	Surface: ComponentType<AgentDraftSurfaceProps>;
}

let current: AgentDraftBridge | null = null;
const listeners = new Set<() => void>();

export function registerAgentDraftBridge(bridge: AgentDraftBridge): () => void {
	current = bridge;
	for (const listener of listeners) listener();
	return () => {
		if (current !== bridge) return;
		current = null;
		for (const listener of listeners) listener();
	};
}

export function getAgentDraftBridge(): AgentDraftBridge | null {
	return current;
}

/**
 * What the order button submits through: the bridge's answer, `undefined` for a form no AI draft filled, and
 * `"unloaded"` (send nothing) for a form an AI draft filled while no draft code is mounted to answer for it.
 */
export function prepareAgentDraftOrder(
	source: string | null,
	getIdentity: () => OrderReviewIdentity | null,
): ForcedOrderSubmit | "blocked" | "unloaded" | undefined {
	if (current) return current.prepareSubmit(getIdentity);
	return source === null ? undefined : "unloaded";
}

export function subscribeAgentDraftBridge(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}
