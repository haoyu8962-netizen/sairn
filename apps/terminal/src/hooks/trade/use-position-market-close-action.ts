import { useLingui } from "@lingui/react/macro";
import { toast } from "sonner";
import type { PositionMarketCloseRef } from "@/components/trade/positions/position-dialog-types";
import { getPositionDex } from "@/domain/market";
import { useLegalGate } from "@/hooks/trade/use-legal-gate";
import { type UnifiedMarket, useHyperliquid, useMarkets, useTradingStatus } from "@/lib/hyperliquid";
import { readPositionMarketCloseConfirmationPreference } from "@/lib/trade/position-market-close-confirmation-preference";
import {
	hasPositionMarketCloseSubmitter,
	submitPositionMarketClose,
} from "@/lib/trade/position-market-close-submitter";
import {
	getPositionMarketCloseModal,
	usePendingPositionMarketCloseAssetId,
	usePositionMarketCloseActions,
} from "@/stores/use-global-modal-store";
import { useHasAcceptedHip3Disclaimer } from "@/stores/use-hip3-disclaimer-store";

const EVM_ADDRESS_PATTERN = /^0x[a-f0-9]{40}$/;
const BUSY_TOAST_ID = "position-market-close-busy";

/**
 * The single entry point for position Market actions. A saved preference may skip
 * presentation only; it never skips legal, trading authorization, market, or HIP-3 gates.
 */
export function usePositionMarketCloseAction() {
	const { t } = useLingui();
	const actions = usePositionMarketCloseActions();
	const { clientKey, env } = useHyperliquid();
	const identityOwner = clientKey.trim().toLowerCase();
	const pendingAssetId = usePendingPositionMarketCloseAssetId(
		EVM_ADDRESS_PATTERN.test(identityOwner) ? { owner: identityOwner as `0x${string}`, env } : null,
	);
	const markets = useMarkets();
	const legalGate = useLegalGate();
	const tradingStatus = useTradingStatus();
	const hasAcceptedHip3 = useHasAcceptedHip3Disclaimer();

	function open(position: PositionMarketCloseRef): string | null {
		const owner = clientKey.trim().toLowerCase();
		const market = markets.getMarket(position.coin);
		const preference = readPositionMarketCloseConfirmationPreference({ owner, env });
		const direct =
			EVM_ADDRESS_PATTERN.test(owner) &&
			preference === "dismissed" &&
			hasPositionMarketCloseSubmitter() &&
			legalGate.state === "accepted" &&
			tradingStatus.isReady &&
			!tradingStatus.isLoading &&
			!markets.isLoading &&
			!markets.error &&
			isSameTradableMarket(position, market) &&
			(market?.kind !== "builderPerp" || hasAcceptedHip3);

		const sessionId = actions.open(position, direct ? "direct" : "confirmation");
		if (sessionId && direct) void submitPositionMarketClose({ sessionId, confirmedCloseSize: null });
		if (!sessionId && EVM_ADDRESS_PATTERN.test(owner) && getPositionMarketCloseModal() !== null) {
			toast.info(t`Another Market Close is still in progress. Try again when it finishes.`, { id: BUSY_TOAST_ID });
		}
		return sessionId;
	}

	return { open, pendingAssetId };
}

function isSameTradableMarket(position: PositionMarketCloseRef, market: UnifiedMarket | undefined): boolean {
	return (
		!!market &&
		market.kind !== "spot" &&
		market.assetId === position.assetId &&
		market.szDecimals === position.szDecimals &&
		getPositionDex(market) === position.dex
	);
}
