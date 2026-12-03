import { Trans } from "@lingui/react/macro";
import { useInfo } from "@/lib/hyperliquid";
import { useFundsActionLedger } from "./funds-action-ledger";
import type { FundsActionReference } from "./funds-action-marker";
import {
	getFundsActionHistoryStartTime,
	reconcileStakingFundsAction,
	reconcileVaultFundsAction,
} from "./funds-action-reconciliation";

interface Props {
	marker: FundsActionReference;
}

export function FundsRecoveryHistoryMatch({ marker }: Props) {
	const vault = marker.method === "vaultTransfer";
	const vaultHistory = useFundsActionLedger(
		{ user: marker.owner, startTime: getFundsActionHistoryStartTime(marker.startedAt) },
		{ enabled: vault, refetchInterval: 5_000 },
	);
	const stakingHistory = useInfo(
		"delegatorHistory",
		{ user: marker.owner },
		{ enabled: !vault, retry: false, refetchInterval: 5_000 },
	);
	const match = vault
		? reconcileVaultFundsAction(marker, vaultHistory.data)
		: reconcileStakingFundsAction(marker, stakingHistory.data);
	if (!match) return null;
	return (
		<output className="block rounded-16 bg-success-soft px-3 py-2 text-xs leading-5 text-success">
			<Trans>
				A new exact history event matches this request. Open the related page to verify fresh account state; the record
				remains locked until both checks pass.
			</Trans>
		</output>
	);
}
