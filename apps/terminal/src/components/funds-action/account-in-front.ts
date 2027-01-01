export interface AccountScope {
	env: string;
	owner: string | undefined;
}

let accountInFront: AccountScope | null = null;
const listeners = new Set<() => void>();

/** The account the page shows, or the one a resolving session holds; `null` while `AccountOutcomeHost` is not mounted. */
export function getAccountInFront(): AccountScope | null {
	return accountInFront;
}

export function setAccountInFront(account: AccountScope | null): void {
	accountInFront = account;
	if (account) for (const listener of listeners) listener();
}

export function subscribeAccountInFront(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
