import { useEffect } from "react";
import { create } from "zustand";
import { readTwapFacts, type TwapEvent, type TwapFacts } from "@/domain/trade/twap";
import { getNetwork } from "@/lib/network";

type FactsById = ReadonlyMap<number, TwapFacts>;

interface TwapFactsState {
	byAccount: Readonly<Record<string, FactsById>>;
}

interface ConfirmedTwapFactsInput {
	user: string | undefined;
	/** The IDs the active list names, or undefined before it arrived. */
	activeIds: readonly number[] | undefined;
	/** Whether the active list is current, so an ID it does not name has left it. */
	isActiveListCurrent: boolean;
	events: readonly TwapEvent[] | undefined;
}

const NO_FACTS: FactsById = new Map();
const useTwapFactsStore = create<TwapFactsState>(() => ({ byAccount: {} }));
let consumers = 0;

/**
 * What the history once said about the TWAPs of the active list, or about every TWAP while that list is not current. The history keeps a limited number of events and is
 * replaced after a reconnect, so a start or an ending it reported can leave it while the TWAP is still listed. Kept in
 * memory per network and account until a current list no longer names the TWAP or the last consumer unmounts.
 */
export function useConfirmedTwapFacts({
	user,
	activeIds,
	isActiveListCurrent,
	events,
}: ConfirmedTwapFactsInput): FactsById {
	const facts = useTwapFactsStore((state) => (user ? state.byAccount[getAccountKey(user)] : undefined));

	useEffect(() => {
		consumers += 1;
		return () => {
			consumers -= 1;
			if (consumers === 0) useTwapFactsStore.setState({ byAccount: {} });
		};
	}, []);

	useEffect(() => {
		if (user) confirmTwapFacts(getAccountKey(user), activeIds, isActiveListCurrent, events ?? []);
	}, [user, activeIds, events, isActiveListCurrent]);

	return facts ?? NO_FACTS;
}

function getAccountKey(user: string): string {
	return `${getNetwork()}:${user.toLowerCase()}`;
}

function confirmTwapFacts(
	account: string,
	activeIds: readonly number[] | undefined,
	isActiveListCurrent: boolean,
	events: readonly TwapEvent[],
): void {
	const { byAccount } = useTwapFactsStore.getState();
	const known = byAccount[account] ?? NO_FACTS;
	const isListCurrent = activeIds !== undefined && isActiveListCurrent;
	const next = new Map(isListCurrent ? [] : known);
	const eventsById = new Map<number, TwapEvent[]>();
	for (const event of events) {
		if (event.twapId === undefined) continue;
		const own = eventsById.get(event.twapId);
		if (own) own.push(event);
		else eventsById.set(event.twapId, [event]);
	}
	for (const twapId of isListCurrent ? activeIds : eventsById.keys()) {
		const facts = readTwapFacts(twapId, eventsById.get(twapId) ?? [], known.get(twapId));
		if (facts.activatedAt !== undefined || facts.hasEnded) next.set(twapId, facts);
	}
	if (isSameFacts(known, next)) return;
	useTwapFactsStore.setState({ byAccount: { ...byAccount, [account]: next } });
}

function isSameFacts(left: FactsById, right: FactsById): boolean {
	if (left.size !== right.size) return false;
	return [...left].every(([twapId, facts]) => {
		const other = right.get(twapId);
		return other !== undefined && other.activatedAt === facts.activatedAt && other.hasEnded === facts.hasEnded;
	});
}
