import type { CctpDepositEnvironment } from "@/lib/trade/cctp-deposit-tracking";

/**
 * One deposit keeps one notification, as on the official terminal: when the deposit dialog closes on an unverified
 * external-wallet deposit whose tracking record was saved, its "Deposit status unknown" notice is presented under an
 * id from this registry, and the page-level CctpDepositTrackingNotifier adopts that id for the same network, owner and
 * source hash, so the later verified outcome replaces the notice in place instead of appearing next to it.
 */
export interface CctpDepositNoticeHandoff {
	presentationId: string;
	dismissed: boolean;
}

const handoffs = new Map<string, CctpDepositNoticeHandoff>();
let presentationSequence = 0;

export function getCctpDepositNotificationKey(env: CctpDepositEnvironment, owner: string, sourceHash: string): string {
	return `cctp-deposit:${env}:${owner.toLowerCase()}:${sourceHash.toLowerCase()}`;
}

export function startCctpDepositNoticeHandoff(key: string): CctpDepositNoticeHandoff {
	presentationSequence += 1;
	const handoff = { presentationId: `${key}:presentation:dialog-${presentationSequence}`, dismissed: false };
	handoffs.set(key, handoff);
	return handoff;
}

export function markCctpDepositNoticeHandoffDismissed(key: string, presentationId: string): void {
	const handoff = handoffs.get(key);
	if (handoff?.presentationId === presentationId) handoff.dismissed = true;
}

export function takeCctpDepositNoticeHandoff(key: string): CctpDepositNoticeHandoff | null {
	const handoff = handoffs.get(key) ?? null;
	handoffs.delete(key);
	return handoff;
}

export function takeCctpDepositNoticeHandoffs(keyPrefix: string): CctpDepositNoticeHandoff[] {
	const taken: CctpDepositNoticeHandoff[] = [];
	for (const [key, handoff] of handoffs) {
		if (!key.startsWith(keyPrefix)) continue;
		taken.push(handoff);
		handoffs.delete(key);
	}
	return taken;
}
