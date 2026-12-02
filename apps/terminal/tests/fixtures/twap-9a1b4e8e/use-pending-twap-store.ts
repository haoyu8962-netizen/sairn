import { STORAGE_KEYS } from "@/config/app";
import { TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS } from "@/domain/trade/twap";
import type { PendingTwapSubmission as CurrentSubmission } from "@/stores/use-pending-twap-store";

// The compatibility fixture implements the old tab's submission-row protocol used by the frozen hook.
// The old writer knows only these fields. It neither enumerates evidence keys nor preserves a new twapId.
export type PendingTwapSubmission = Omit<CurrentSubmission, "twapId">;
type AddInput = Omit<PendingTwapSubmission, "id" | "createdAt">;
const prefix = `${STORAGE_KEYS.PENDING_TWAPS}:submission:`;

export class PendingTwapPersistenceError extends Error {}

function records(storage: Storage): Array<[string, PendingTwapSubmission]> {
	const result: Array<[string, PendingTwapSubmission]> = [];
	for (let index = 0; index < storage.length; index += 1) {
		const key = storage.key(index);
		if (!key?.startsWith(prefix)) continue;
		const raw = storage.getItem(key);
		if (raw === null) continue;
		const { id, env, user, queueId, createdAt, unconfirmedAt, intent, activeBaseline, historyBaseline } = JSON.parse(
			raw,
		) as PendingTwapSubmission;
		result.push([key, { id, env, user, queueId, createdAt, unconfirmedAt, intent, activeBaseline, historyBaseline }]);
	}
	return result;
}

export function createPendingTwapStore(storage: Storage = window.localStorage) {
	const active = new Set<string>();
	const actions = {
		add(input: AddInput): PendingTwapSubmission {
			const id = crypto.randomUUID();
			const user = input.user.toLowerCase() as PendingTwapSubmission["user"];
			const submission = { ...input, id, user, createdAt: Date.now() };
			const key = `${prefix}${input.env}:${user}:${encodeURIComponent(id)}`;
			const raw = JSON.stringify(submission);
			storage.setItem(key, raw);
			if (storage.getItem(key) !== raw) throw new PendingTwapPersistenceError();
			return submission;
		},
		markActive(id: string) {
			active.add(id);
		},
		clearActive(id: string) {
			active.delete(id);
		},
		markUnconfirmed(id: string, unconfirmedAt: number) {
			const entry = records(storage).find(([, item]) => item.id === id);
			if (!entry || entry[1].unconfirmedAt !== undefined) return null;
			const marked = { ...entry[1], unconfirmedAt };
			storage.setItem(entry[0], JSON.stringify(marked));
			return marked;
		},
		remove(id: string) {
			const entry = records(storage).find(([, item]) => item.id === id);
			if (entry) storage.removeItem(entry[0]);
			active.delete(id);
		},
	};
	return {
		getState: () => ({
			actions,
			get submissions() {
				return records(storage).map(([, submission]) => submission);
			},
		}),
	};
}

const tab = createPendingTwapStore();

export function getPendingTwapActions() {
	return tab.getState().actions;
}

export function getPersistedPendingTwapAssetState(
	env: string,
	user: string,
	assetId: number,
): "pending" | "clear" | "unavailable" {
	let snapshot: ReturnType<typeof records>;
	try {
		snapshot = records(window.localStorage);
	} catch {
		return "unavailable";
	}
	const pending = snapshot.some(
		([, submission]) =>
			submission.env === env &&
			submission.user === user.toLowerCase() &&
			submission.intent.assetId === assetId &&
			submission.unconfirmedAt === undefined &&
			Date.now() - submission.createdAt < TWAP_RECONCILIATION_CONFIRMATION_WINDOW_MS,
	);
	return pending ? "pending" : "clear";
}
