import { useHyperliquid } from "@sairn/hl-react/provider";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { type ExternalToast, toast } from "sonner";
import {
	type AccountScope,
	getAccountInFront,
	subscribeAccountInFront,
} from "@/components/funds-action/account-in-front";
import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";

function isSameAccount(a: AccountScope, b: AccountScope): boolean {
	return a.env === b.env && a.owner?.toLowerCase() === b.owner?.toLowerCase();
}

function isInFront(scope: AccountScope): boolean {
	const front = getAccountInFront();
	return front === null || isSameAccount(front, scope);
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

type Kind = "success" | "warning" | "error";
type Options = Pick<ExternalToast, "duration" | "closeButton" | "icon"> & { description?: ReactNode };

let sequence = 0;

/**
 * Notices that only the account of `scope` may see. With `waitsForAccount`, for the outcome of a request that was
 * sent, a notice that has not mounted for that account yet is shown once it is in front instead of being lost: one
 * handed to Sonner just before the account changed again is shown the next time that account is back. Waiting
 * outcomes live in memory only, so a page reload drops them.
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
		/** Handed to Sonner, whose notice has not mounted yet. */
		let mounting = false;
		function showInFront() {
			if (mounting || !isInFront(scope)) return;
			mounting = true;
			show(kind, title, options, (shown) => {
				mounting = false;
				if (shown) stopWaiting();
			});
		}
		const stopWaiting = subscribeAccountInFront(showInFront);
		showInFront();
	}
	return {
		success: (title: ReactNode, options?: Options) => publish("success", title, options),
		warning: (title: ReactNode, options?: Options) => publish("warning", title, options),
		error: (title: ReactNode, options?: Options) => publish("error", title, options),
	};
}
