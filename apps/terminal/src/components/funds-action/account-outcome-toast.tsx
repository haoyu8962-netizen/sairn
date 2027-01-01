import { useHyperliquid } from "@sairn/hl-react/provider";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { type ExternalToast, toast } from "sonner";
import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";

interface AccountScope {
	env: string;
	owner: string | undefined;
}

interface WaitingOutcome {
	scope: AccountScope;
	show: () => void;
	/** Handed to Sonner, whose notice has not mounted yet. */
	mounting: boolean;
}

/** The account the page shows, or the one a resolving session holds; `null` while `AccountOutcomeHost` is not mounted. */
let accountInFront: AccountScope | null = null;
const frontListeners = new Set<() => void>();
let waiting: WaitingOutcome[] = [];

function getAccountInFront(): AccountScope | null {
	return accountInFront;
}

function subscribeAccountInFront(listener: () => void): () => void {
	frontListeners.add(listener);
	return () => frontListeners.delete(listener);
}

function isSameAccount(a: AccountScope, b: AccountScope): boolean {
	return a.env === b.env && a.owner?.toLowerCase() === b.owner?.toLowerCase();
}

function isInFront(scope: AccountScope): boolean {
	return accountInFront === null || isSameAccount(accountInFront, scope);
}

interface ContentProps {
	scope: AccountScope;
	dismissId?: string;
	onMounted?: (shown: boolean) => void;
	children: ReactNode;
}

function AccountOutcomeContent({ scope, dismissId, onMounted, children }: ContentProps) {
	const { env, clientKey } = useHyperliquid();
	const sessionHeld = useFundsSessionHold();
	const { walletConnected, connectedWalletAddress } = useWalletSession();
	const front = useSyncExternalStore(subscribeAccountInFront, getAccountInFront, getAccountInFront);
	const [retired, setRetired] = useState(false);
	const owner = scope.owner?.toLowerCase();
	const sameOwner = owner === clientKey.toLowerCase();
	const otherWalletConnected =
		walletConnected && connectedWalletAddress !== undefined && connectedWalletAddress.toLowerCase() !== owner;
	const heldForOwner = sessionHeld && !otherWalletConnected && front !== null && isSameAccount(front, scope);
	const visible = scope.env === env && (sameOwner || heldForOwner);
	if (!visible && !retired) setRetired(true);
	useEffect(() => {
		onMounted?.(!retired);
		if (retired && dismissId) toast.dismiss(dismissId);
	}, [retired, dismissId, onMounted]);
	return !retired && visible ? children : null;
}

/**
 * Tells `accountOutcomeToast` which account the page shows, and shows the outcomes that waited for it. A reconnect
 * keeps the account it interrupted while the network stays the same; a session that settled without a wallet, signed
 * out or on another account does not. An outcome waits until its notice has mounted for its own account: one handed to
 * Sonner just before the account changed again is shown the next time that account is back. Waiting outcomes live in
 * memory only, so a page reload drops them.
 */
export function AccountOutcomeHost() {
	const { env, clientKey } = useHyperliquid();
	const sessionHeld = useFundsSessionHold();
	const heldRef = useRef<AccountScope>({ env, owner: undefined });
	useLayoutEffect(() => {
		if (clientKey !== "disconnected") heldRef.current = { env, owner: clientKey };
		else if (!sessionHeld || heldRef.current.env !== env) heldRef.current = { env, owner: undefined };
		accountInFront = heldRef.current;
		for (const listener of frontListeners) listener();
		for (const outcome of waiting) {
			if (!outcome.mounting && isInFront(outcome.scope)) outcome.show();
		}
	}, [env, clientKey, sessionHeld]);
	useLayoutEffect(
		() => () => {
			accountInFront = null;
		},
		[],
	);
	return null;
}

type Kind = "success" | "warning" | "error";
type Options = Pick<ExternalToast, "duration" | "closeButton" | "icon"> & { description?: ReactNode };

let sequence = 0;

/**
 * Notices that only the account of `scope` may see. With `waitsForAccount`, for the outcome of a request that was
 * sent, a notice that has not mounted for that account yet is shown once it is in front instead of being lost.
 */
export function accountOutcomeToast(scope: AccountScope, { waitsForAccount = false } = {}) {
	function show(kind: Kind, title: ReactNode, options?: Options, onMounted?: (shown: boolean) => void) {
		const id = `funds-outcome:${++sequence}`;
		return toast[kind](
			<AccountOutcomeContent scope={scope} dismissId={id} onMounted={onMounted}>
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
	function publish(kind: Kind, title: ReactNode, options?: Options): string | number | undefined {
		if (!scope.owner || scope.owner === "disconnected") return;
		if (!waitsForAccount) return show(kind, title, options);
		const outcome: WaitingOutcome = {
			scope,
			mounting: false,
			show: () => {
				outcome.mounting = true;
				show(kind, title, options, (shown) => {
					outcome.mounting = false;
					if (shown) waiting = waiting.filter((entry) => entry !== outcome);
				});
			},
		};
		waiting = [...waiting, outcome];
		if (isInFront(scope)) outcome.show();
	}
	return {
		success: (title: ReactNode, options?: Options) => publish("success", title, options),
		warning: (title: ReactNode, options?: Options) => publish("warning", title, options),
		error: (title: ReactNode, options?: Options) => publish("error", title, options),
	};
}
