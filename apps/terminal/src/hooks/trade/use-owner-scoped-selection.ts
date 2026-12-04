import { useState } from "react";
import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { useHyperliquid } from "@/lib/hyperliquid";

interface OwnedSelection<T> {
	ownerKey: string;
	value: T;
}

/**
 * A selection made for one account, such as the PnL share card. It stays while the wallet session resolves
 * without an account only as long as `useFundsSessionHold()` holds, so a resolving session that already observes
 * another connected wallet account drops it like every other per-account view state. It is hidden while another
 * account is shown and is dropped once a different (or no) account has resolved, so switching back never reopens
 * it without a click.
 */
export function useOwnerScopedSelection<T>() {
	const { address } = useWalletSession();
	const held = useFundsSessionHold();
	const { env } = useHyperliquid();
	const ownerKey = address ? `${env}:${address.toLowerCase()}` : null;
	const [selection, setSelection] = useState<OwnedSelection<T> | null>(null);
	const ownsSelection = selection !== null && selection.ownerKey === ownerKey;

	if (selection && !held && !ownsSelection) setSelection(null);

	function select(value: T) {
		if (ownerKey) setSelection({ ownerKey, value });
	}

	function clear() {
		setSelection(null);
	}

	const shown = ownsSelection || (held && ownerKey === null);
	return { value: shown ? (selection?.value ?? null) : null, select, clear };
}
