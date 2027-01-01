import { useHyperliquid } from "@sairn/hl-react/provider";
import { useLayoutEffect } from "react";
import { getAccountInFront, setAccountInFront } from "@/components/funds-action/account-in-front";
import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";

/**
 * Tells `accountOutcomeToast` which account the page shows. A reconnect keeps the account it interrupted while the
 * network stays the same; a session that settled without a wallet, signed out or on another account does not. It runs
 * from startup, so the notices themselves load with the dialogs that publish them and not before.
 */
export function AccountOutcomeHost() {
	const { env, clientKey } = useHyperliquid();
	const sessionHeld = useFundsSessionHold();
	useLayoutEffect(() => {
		if (clientKey !== "disconnected") setAccountInFront({ env, owner: clientKey });
		else if (!sessionHeld || getAccountInFront()?.env !== env) setAccountInFront({ env, owner: undefined });
	}, [env, clientKey, sessionHeld]);
	useLayoutEffect(() => () => setAccountInFront(null), []);
	return null;
}
