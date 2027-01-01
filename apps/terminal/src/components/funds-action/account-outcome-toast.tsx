import { useHyperliquid } from "@sairn/hl-react/provider";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type ExternalToast, toast } from "sonner";
import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";

interface AccountScope {
	env: string;
	owner: string | undefined;
}

interface ContentProps {
	scope: AccountScope;
	dismissId?: string;
	children: ReactNode;
}

function AccountOutcomeContent({ scope, dismissId, children }: ContentProps) {
	const { env, clientKey } = useHyperliquid();
	const sessionHeld = useFundsSessionHold();
	const { walletConnected, connectedWalletAddress } = useWalletSession();
	const [retired, setRetired] = useState(false);
	const owner = scope.owner?.toLowerCase();
	const sameOwner = owner === clientKey.toLowerCase();
	const otherWalletConnected =
		walletConnected && connectedWalletAddress !== undefined && connectedWalletAddress.toLowerCase() !== owner;
	const visible = scope.env === env && (sameOwner || (sessionHeld && !otherWalletConnected));
	if (!visible && !retired) setRetired(true);
	useEffect(() => {
		if (retired && dismissId) toast.dismiss(dismissId);
	}, [retired, dismissId]);
	return !retired && visible ? children : null;
}

let accountInFront: AccountScope | null = null;
let waiting: Array<{ scope: AccountScope; show: () => void }> = [];

function isInFront({ env, owner }: AccountScope): boolean {
	return (
		accountInFront === null ||
		(accountInFront.env === env && accountInFront.owner?.toLowerCase() === owner?.toLowerCase())
	);
}

/**
 * Tells `accountOutcomeToast` which account the page shows, and shows the outcomes that waited for it. A reconnect
 * keeps the account it interrupted; a session that settled without a wallet, signed out or on another account does
 * not. Waiting outcomes live in memory only, so a page reload drops them.
 */
export function AccountOutcomeHost() {
	const { env, clientKey } = useHyperliquid();
	const sessionHeld = useFundsSessionHold();
	const ownerRef = useRef<string | undefined>(undefined);
	useLayoutEffect(() => {
		if (clientKey !== "disconnected") ownerRef.current = clientKey;
		else if (!sessionHeld) ownerRef.current = undefined;
		accountInFront = { env, owner: ownerRef.current };
		const ready = waiting.filter((outcome) => isInFront(outcome.scope));
		waiting = waiting.filter((outcome) => !ready.includes(outcome));
		for (const outcome of ready) outcome.show();
	}, [env, clientKey, sessionHeld]);
	useLayoutEffect(
		() => () => {
			accountInFront = null;
		},
		[],
	);
	return null;
}

type Options = Pick<ExternalToast, "duration" | "closeButton" | "icon"> & { description?: ReactNode };

let sequence = 0;

/**
 * Notices that only the account of `scope` may see. With `waitsForAccount`, for the outcome of a request that was
 * sent, a notice published while that account is not in front is shown once it is again instead of being lost.
 */
export function accountOutcomeToast(scope: AccountScope, { waitsForAccount = false } = {}) {
	function publish(
		kind: "success" | "warning" | "error",
		title: ReactNode,
		options?: Options,
	): string | number | undefined {
		if (!scope.owner || scope.owner === "disconnected") return;
		if (waitsForAccount && !isInFront(scope)) {
			waiting.push({ scope, show: () => publish(kind, title, options) });
			return;
		}
		const id = `funds-outcome:${++sequence}`;
		return toast[kind](
			<AccountOutcomeContent scope={scope} dismissId={id}>
				{title}
			</AccountOutcomeContent>,
			{
				...options,
				id,
				description: options?.description && (
					<AccountOutcomeContent scope={scope}>{options.description}</AccountOutcomeContent>
				),
			},
		);
	}
	return {
		success: (title: ReactNode, options?: Options) => publish("success", title, options),
		warning: (title: ReactNode, options?: Options) => publish("warning", title, options),
		error: (title: ReactNode, options?: Options) => publish("error", title, options),
	};
}
