import { create } from "zustand";
import type {
	IsolatedMarginPositionTarget,
	LimitClosePositionTarget,
	TpSlPositionTarget,
} from "@/components/trade/positions/position-dialog-types";
import type { PositionCloseAllSnapshot } from "@/domain/trade/position-close-all";
import { isForeignPositionSession, type PositionSessionIdentity } from "@/domain/trade/position-session-identity";
import type { PositionReverseTarget } from "@/hooks/trade/use-position-reverse-submit";

/**
 * `submitted`: the user confirmed and the owner component runs the request; it ends the session itself when
 * the request settles. `detached`: the page-level host unmounted while the request ran, so the session is no
 * longer shown and only keeps the slot (a second open stays ignored) until the running request ends it.
 */
interface PositionDialogSessionLifecycle {
	sessionId: string;
	submitted?: true;
	detached?: true;
}

export interface PositionCloseAllSession extends PositionDialogSessionLifecycle {
	snapshot: PositionCloseAllSnapshot;
}

export interface PositionReverseSession extends PositionDialogSessionLifecycle {
	target: PositionReverseTarget;
}

export interface PositionLimitCloseSession extends PositionDialogSessionLifecycle {
	position: LimitClosePositionTarget;
}

export interface PositionTpSlSession extends PositionDialogSessionLifecycle {
	position: TpSlPositionTarget;
}

export interface PositionIsolatedMarginSession extends PositionDialogSessionLifecycle {
	position: IsolatedMarginPositionTarget;
}

export type PositionDialogKind = "closeAll" | "reverse" | "limitClose" | "tpSl" | "isolatedMargin";

interface PositionDialogActions {
	openCloseAll: (snapshot: PositionCloseAllSnapshot) => void;
	refreshCloseAll: (sessionId: string, snapshot: PositionCloseAllSnapshot) => void;
	endCloseAll: (sessionId: string) => void;
	openReverse: (target: PositionReverseTarget) => void;
	endReverse: (sessionId: string) => void;
	openLimitClose: (position: LimitClosePositionTarget) => void;
	endLimitClose: (sessionId: string) => void;
	openTpSl: (position: TpSlPositionTarget) => void;
	endTpSl: (sessionId: string) => void;
	openIsolatedMargin: (position: IsolatedMarginPositionTarget) => void;
	endIsolatedMargin: (sessionId: string) => void;
	markSubmitted: (kind: PositionDialogKind, sessionId: string) => void;
}

interface PositionDialogStore {
	closeAll: PositionCloseAllSession | null;
	reverse: PositionReverseSession | null;
	limitClose: PositionLimitCloseSession | null;
	tpSl: PositionTpSlSession | null;
	isolatedMargin: PositionIsolatedMarginSession | null;
	actions: PositionDialogActions;
}

let sessionCount = 0;

function nextSessionId(kind: string): string {
	sessionCount += 1;
	return `${kind}:${sessionCount}`;
}

function isSameIdentity(a: { owner: string; env: string }, b: { owner: string; env: string }): boolean {
	return a.owner === b.owner && a.env === b.env;
}

type PositionDialogSlots = Pick<PositionDialogStore, PositionDialogKind>;

function getSessionIdentity(
	kind: PositionDialogKind,
	slots: PositionDialogSlots,
): { owner: string; env: string } | null {
	if (kind === "closeAll") return slots.closeAll?.snapshot ?? null;
	if (kind === "reverse") return slots.reverse?.target ?? null;
	return slots[kind]?.position ?? null;
}

const usePositionDialogStore = create<PositionDialogStore>((set) => ({
	closeAll: null,
	reverse: null,
	limitClose: null,
	tpSl: null,
	isolatedMargin: null,
	actions: {
		openCloseAll: (snapshot) =>
			set((state) => {
				if (state.closeAll && (state.closeAll.submitted || isSameIdentity(state.closeAll.snapshot, snapshot)))
					return state;
				return { closeAll: { sessionId: nextSessionId("close-all"), snapshot } };
			}),
		refreshCloseAll: (sessionId, snapshot) =>
			set((state) => {
				if (state.closeAll?.sessionId !== sessionId || !isSameIdentity(state.closeAll.snapshot, snapshot)) return state;
				return { closeAll: { ...state.closeAll, snapshot } };
			}),
		endCloseAll: (sessionId) => set((state) => (state.closeAll?.sessionId === sessionId ? { closeAll: null } : state)),
		openReverse: (target) =>
			set((state) => {
				if (state.reverse && (state.reverse.submitted || isSameIdentity(state.reverse.target, target))) return state;
				return { reverse: { sessionId: nextSessionId("reverse"), target } };
			}),
		endReverse: (sessionId) => set((state) => (state.reverse?.sessionId === sessionId ? { reverse: null } : state)),
		openLimitClose: (position) =>
			set((state) => {
				if (state.limitClose) return state;
				return { limitClose: { sessionId: nextSessionId("limit-close"), position } };
			}),
		endLimitClose: (sessionId) =>
			set((state) => (state.limitClose?.sessionId === sessionId ? { limitClose: null } : state)),
		openTpSl: (position) =>
			set((state) => {
				if (state.tpSl && (state.tpSl.submitted || isSameIdentity(state.tpSl.position, position))) return state;
				return { tpSl: { sessionId: nextSessionId("tpsl"), position } };
			}),
		endTpSl: (sessionId) => set((state) => (state.tpSl?.sessionId === sessionId ? { tpSl: null } : state)),
		openIsolatedMargin: (position) =>
			set((state) => {
				if (
					state.isolatedMargin &&
					(state.isolatedMargin.submitted || isSameIdentity(state.isolatedMargin.position, position))
				)
					return state;
				return { isolatedMargin: { sessionId: nextSessionId("isolated-margin"), position } };
			}),
		endIsolatedMargin: (sessionId) =>
			set((state) => (state.isolatedMargin?.sessionId === sessionId ? { isolatedMargin: null } : state)),
		markSubmitted: (kind, sessionId) =>
			set((state) => {
				const session = state[kind];
				if (session?.sessionId !== sessionId || session.submitted) return state;
				return { [kind]: { ...session, submitted: true } };
			}),
	},
}));

export function usePositionCloseAllSession(): PositionCloseAllSession | null {
	return usePositionDialogStore((state) => state.closeAll);
}

export function usePositionReverseSession(): PositionReverseSession | null {
	return usePositionDialogStore((state) => state.reverse);
}

export function usePositionLimitCloseSession(): PositionLimitCloseSession | null {
	return usePositionDialogStore((state) => state.limitClose);
}

export function usePositionTpSlSession(): PositionTpSlSession | null {
	return usePositionDialogStore((state) => state.tpSl);
}

export function usePositionIsolatedMarginSession(): PositionIsolatedMarginSession | null {
	return usePositionDialogStore((state) => state.isolatedMargin);
}

export function useHasPositionDialogSession(): boolean {
	return usePositionDialogStore(
		(state) =>
			state.closeAll !== null ||
			state.reverse !== null ||
			state.limitClose !== null ||
			state.tpSl !== null ||
			state.isolatedMargin !== null,
	);
}

export function usePositionDialogActions(): PositionDialogActions {
	return usePositionDialogStore((state) => state.actions);
}

const POSITION_DIALOG_KINDS: PositionDialogKind[] = ["closeAll", "reverse", "limitClose", "tpSl", "isolatedMargin"];
const IDENTITY_BOUND_KINDS: PositionDialogKind[] = ["closeAll", "reverse", "limitClose"];

/**
 * Called when the page-level host unmounts (the user left the page). Sessions nobody confirmed end; a session
 * whose request is still running is detached instead, so it is never shown again and keeps its slot until
 * the request settles and ends it. The host defers this call by a microtask and cancels it when the same
 * host instance runs its effect again, so StrictMode's simulated unmount ends nothing.
 */
export function endPositionDialogSessionsOnHostUnmount(): void {
	usePositionDialogStore.setState((state) => {
		const next: Partial<PositionDialogSlots> = {};
		for (const kind of POSITION_DIALOG_KINDS) {
			const session = state[kind];
			if (!session) continue;
			if (!session.submitted) next[kind] = null;
			else if (!session.detached) Object.assign(next, { [kind]: { ...session, detached: true } });
		}
		return Object.keys(next).length > 0 ? next : state;
	});
}

/**
 * Ends Close All, Reverse and Limit Close sessions that nobody confirmed and that belong to another account or
 * network than the resolved signing identity. TP/SL and isolated margin keep their own in-dialog changed-data
 * state, and a confirmed session stays with its running request.
 */
export function endIdlePositionDialogSessionsOutside(identity: PositionSessionIdentity): void {
	if (!identity.resolved) return;
	usePositionDialogStore.setState((state) => {
		const next: Partial<PositionDialogSlots> = {};
		for (const kind of IDENTITY_BOUND_KINDS) {
			const session = state[kind];
			const sessionIdentity = getSessionIdentity(kind, state);
			if (session && !session.submitted && sessionIdentity && isForeignPositionSession(sessionIdentity, identity)) {
				next[kind] = null;
			}
		}
		return Object.keys(next).length > 0 ? next : state;
	});
}

export function resetPositionDialogSessions(): void {
	usePositionDialogStore.setState({
		closeAll: null,
		reverse: null,
		limitClose: null,
		tpSl: null,
		isolatedMargin: null,
	});
}
