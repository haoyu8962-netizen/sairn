import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { getPositionReverseTargetStatus, type PositionReverseTargetStatus } from "@/domain/trade/position-reverse";
import { isForeignPositionSession } from "@/domain/trade/position-session-identity";
import { useHip3DisclaimerRequirement } from "@/hooks/trade/use-hip3-disclaimer";
import { useHip3DisclaimerPresentation } from "@/hooks/trade/use-hip3-disclaimer-presentation";
import { type PositionReverseTarget, usePositionReverseSubmit } from "@/hooks/trade/use-position-reverse-submit";
import { usePositionSessionIdentity } from "@/hooks/trade/use-position-session-identity";
import { useLingeringValue } from "@/hooks/use-lingering-value";
import { useNumberFormat } from "@/lib/format";
import { useMarkets, useUserPositions } from "@/lib/hyperliquid";
import { toBig } from "@/lib/trade/numbers";
import type { PositionReverseSession } from "@/stores/use-position-dialog-store";
import { Hip3DeployerDisclaimer } from "../components/hip3-deployer-disclaimer";
import { PositionReverseConfirmationModal } from "./position-reverse-confirmation-modal";

interface Props {
	session: PositionReverseSession | null;
	onSessionEnd: (sessionId: string) => void;
	onSessionSubmit?: (sessionId: string) => void;
}

const DIALOG_EXIT_MS = 250;

export function PositionReverseConfirmationController({ session, onSessionEnd, onSessionSubmit }: Props) {
	const displayedSession = useLingeringValue(session, DIALOG_EXIT_MS);
	if (!displayedSession) return null;
	return (
		<PositionReverseDisclaimerGate
			key={displayedSession.sessionId}
			target={displayedSession.target}
			open={session?.sessionId === displayedSession.sessionId}
			onOpenChange={(open) => {
				if (!open) onSessionEnd(displayedSession.sessionId);
			}}
			onSubmitStart={() => onSessionSubmit?.(displayedSession.sessionId)}
		/>
	);
}

interface ContentProps {
	target: PositionReverseTarget;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onSubmitStart: () => void;
}

function PositionReverseDisclaimerGate({ target, open, onOpenChange, onSubmitStart }: ContentProps) {
	const hip3Requirement = useHip3DisclaimerRequirement(target.coin);
	const hip3Disclaimer = useHip3DisclaimerPresentation(hip3Requirement, "cancel", DIALOG_EXIT_MS);

	if (hip3Disclaimer) {
		return (
			<Hip3DeployerDisclaimer
				key={hip3Disclaimer.dex}
				open={open && hip3Disclaimer.open}
				documentationUrl={hip3Disclaimer.documentationUrl}
				exit={hip3Disclaimer.exit}
				onExit={() => onOpenChange(false)}
			/>
		);
	}

	return (
		<PositionReverseConfirmationContent
			target={target}
			open={open}
			onOpenChange={onOpenChange}
			onSubmitStart={onSubmitStart}
		/>
	);
}

function PositionReverseConfirmationContent({ target, open, onOpenChange, onSubmitStart }: ContentProps) {
	const { t } = useLingui();
	const { formatToken } = useNumberFormat();
	const markets = useMarkets();
	const userPositions = useUserPositions();
	const identity = usePositionSessionIdentity();
	const livePosition = userPositions.getPosition(target.coin, target.dex);
	const submission = usePositionReverseSubmit(target);
	const submittedRef = useRef(false);
	const [isSubmitted, setIsSubmitted] = useState(false);
	const market = markets.getMarket(target.coin);
	const marketLabel = market?.pairName ?? market?.shortName ?? target.coin;
	const sizeSymbol = market?.shortName ?? target.coin.split(":").pop() ?? target.coin;
	const signedSize = toBig(target.signedPositionSize);
	const reverseSize = signedSize?.abs().times(2).toString() ?? "0";
	const reverseSizeLabel = formatToken(reverseSize, { decimals: target.szDecimals, symbol: sizeSymbol });
	const currentDirection = signedSize?.gt(0) ? "long" : "short";
	const targetStatus = getPositionReverseTargetStatus(target, {
		pending:
			!identity.resolved ||
			isForeignPositionSession(target, identity) ||
			userPositions.isLoading ||
			userPositions.hasError ||
			userPositions.isStale,
		marketsLoaded: !markets.isLoading && !markets.error,
		market,
		position: livePosition ? { szi: livePosition.szi, marginMode: livePosition.leverage.type } : undefined,
	});
	const noticeMessage = getTargetStatusNotice(targetStatus);
	const notice = noticeMessage ? t(noticeMessage) : undefined;

	async function handleConfirm() {
		if (!open || targetStatus !== "ready" || submittedRef.current) return;
		submittedRef.current = true;
		setIsSubmitted(true);
		onSubmitStart();
		try {
			await submission.submit();
		} catch {
			return;
		} finally {
			onOpenChange(false);
		}
	}

	function handleOpenChange(nextOpen: boolean) {
		if (submittedRef.current) return;
		onOpenChange(nextOpen);
	}

	return (
		<PositionReverseConfirmationModal
			open={open && !isSubmitted}
			marketLabel={marketLabel}
			currentDirection={currentDirection}
			reverseSizeLabel={reverseSizeLabel}
			notice={notice}
			isConfirmDisabled={!open || isSubmitted || targetStatus !== "ready"}
			onOpenChange={handleOpenChange}
			onConfirm={() => void handleConfirm()}
		/>
	);
}

function getTargetStatusNotice(status: PositionReverseTargetStatus): MessageDescriptor | undefined {
	if (status === "closed") return msg`This position is no longer open.`;
	if (status === "side-changed")
		return msg`This position changed sides. Close and reopen this dialog before submitting.`;
	if (status === "changed")
		return msg`Trading data changed while this dialog was open. Close and reopen it before submitting.`;
	return undefined;
}
