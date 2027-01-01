import { useHyperliquid } from "@sairn/hl-react/provider";
import { useLayoutEffect } from "react";
import { getAccountInFront, setAccountInFront, useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";

/**
 * Tells `accountOutcomeToast` which account the page shows. A reconnect keeps the account it interrupted while the
 * network stays the same; a session that settled without a wallet, signed out or on another account does not. It runs
 * from startup, so the notices themselves load with the dialogs that publish them and not before.
 */
export function AccountOutcomeHost() {
	const { env, clientKey } = useHyperliquid();
	const sessionHeld = useFundsSessionHold();
	useLayoutEffect(() => {
		const keepsAccount = clientKey === "disconnected" && sessionHeld && getAccountInFront()?.env === env;
		if (!keepsAccount) setAccountInFront({ env, owner: clientKey });
	}, [env, clientKey, sessionHeld]);
	useLayoutEffect(() => () => setAccountInFront(null), []);
	return null;
}
