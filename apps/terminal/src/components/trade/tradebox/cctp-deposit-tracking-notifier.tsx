import { useLingui } from "@lingui/react/macro";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import type { Hash } from "viem";
import { arbitrum, arbitrumSepolia } from "viem/chains";
import { StatusGlyph } from "@/components/brand/status-glyph";
import { FUNDS_OUTCOME_TOAST_DURATION_MS } from "@/config/time";
import { useCctpDepositTracking } from "@/hooks/trade/use-cctp-deposit-tracking";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { STATUS_GLYPH_UNKNOWN } from "@/lib/brand/status-glyph.gen";
import { formatTransferError } from "@/lib/errors/format";
import { useNumberFormat } from "@/lib/format";
import { isDefinitiveDepositSourceFailure } from "@/lib/hyperliquid/deposit-source-error";
import {
	getCctpDepositNotificationKey,
	takeCctpDepositNoticeHandoff,
	takeCctpDepositNoticeHandoffs,
} from "@/lib/trade/cctp-deposit-notice-handoff";
import { CctpDepositOutcomeUnknownError, CctpForwardFailedError } from "@/lib/trade/cctp-deposit-tracking";
import { useDepositModalOpen } from "@/stores/use-global-modal-store";
import { useIsTestnet } from "@/stores/use-global-settings-store";
import { DepositExplorerLink } from "./deposit-explorer-link";

interface DepositNotification {
	presentationId: string;
	sourceHash: Hash;
	phase: "dialog-unknown" | "forwarding" | "success" | "failed" | "unknown";
	error: Error | null;
	statusUnavailable: boolean;
	locale: string;
	dismissed: boolean;
	retired: boolean;
}

let presentationSequence = 0;

export function CctpDepositTrackingNotifier() {
	const { t, i18n } = useLingui();
	const numberFormat = useNumberFormat();
	const isTestnet = useIsTestnet();
	const depositModalOpen = useDepositModalOpen();
	const { walletAddress, embeddedWalletAddress, walletIntent } = useWalletSession();
	const isEmbeddedOwner = walletIntent === "embedded";
	const owner = isEmbeddedOwner ? embeddedWalletAddress : walletAddress;
	const tracking = useCctpDepositTracking({
		enabled: !!owner,
		env: isTestnet ? "Testnet" : "Mainnet",
		owner,
		poll: !isEmbeddedOwner && !depositModalOpen,
		removeOnForwardSubmitted: !isEmbeddedOwner && !depositModalOpen,
	});
	const notificationsRef = useRef(new Map<string, DepositNotification>());
	const identity = `${isTestnet ? "Testnet" : "Mainnet"}:${owner?.toLowerCase() ?? "disconnected"}`;
	const sourceHash = tracking.recoveryRecord?.sourceHash ?? tracking.trackedSourceHash;
	const trackingEnv = isTestnet ? "Testnet" : "Mainnet";
	const notificationKey = sourceHash && owner ? getCctpDepositNotificationKey(trackingEnv, owner, sourceHash) : null;
	const forwardSubmitted = tracking.data?.status === "forward-submitted";
	const definitiveFailure = isDefinitiveDepositSourceFailure(tracking.error) ? tracking.error : null;
	const outcomeUnknown = tracking.error instanceof CctpDepositOutcomeUnknownError;
	const statusUnavailable = tracking.isError && !definitiveFailure && !outcomeUnknown;
	const txChain = isTestnet ? arbitrumSepolia : arbitrum;
	const { acknowledgeOutcome, unacknowledgedOutcomes } = tracking;

	useLayoutEffect(() => {
		const notifications = notificationsRef.current;
		const prefix = `cctp-deposit:${identity}:`;
		return () => {
			for (const [id, notification] of notifications) {
				if (!id.startsWith(prefix)) continue;
				notification.retired = true;
				toast.dismiss(notification.presentationId);
				notifications.delete(id);
			}
			for (const handoff of takeCctpDepositNoticeHandoffs(prefix)) toast.dismiss(handoff.presentationId);
		};
	}, [identity]);

	const describeNotificationError = useEffectEvent((error: Error | null) =>
		formatTransferError(error, (descriptor) => t(descriptor), numberFormat),
	);

	// biome-ignore lint/correctness/useExhaustiveDependencies: describeNotificationError is an effect event, so a number-format change does not re-run the notices
	useEffect(() => {
		const notifications = notificationsRef.current;
		for (const [id, notification] of notifications) {
			if (notification.phase === "dialog-unknown" && depositModalOpen && id === notificationKey) {
				if (!notification.dismissed) {
					notification.dismissed = true;
					toast.dismiss(notification.presentationId);
				}
				continue;
			}
			const followsTracking = notification.phase === "forwarding" || notification.phase === "dialog-unknown";
			const followsOutcome = notification.phase === "failed" || notification.phase === "unknown";
			const isAcknowledged =
				followsOutcome && !unacknowledgedOutcomes.some((outcome) => outcome.sourceHash === notification.sourceHash);
			if (isAcknowledged || (followsTracking && (depositModalOpen || id !== notificationKey))) {
				notification.retired = true;
				toast.dismiss(notification.presentationId);
				notifications.delete(id);
			}
		}
		function adoptDialogNotice(key: string, noticeSourceHash: Hash) {
			if (notifications.has(key)) return;
			const handoff = takeCctpDepositNoticeHandoff(key);
			if (!handoff) return;
			notifications.set(key, {
				presentationId: handoff.presentationId,
				sourceHash: noticeSourceHash,
				phase: "dialog-unknown",
				error: null,
				statusUnavailable: false,
				locale: "",
				dismissed: handoff.dismissed,
				retired: false,
			});
		}
		if (owner && !depositModalOpen) {
			if (notificationKey && sourceHash) adoptDialogNotice(notificationKey, sourceHash);
			for (const outcome of unacknowledgedOutcomes) {
				const outcomeKey = getCctpDepositNotificationKey(trackingEnv, owner, outcome.sourceHash);
				adoptDialogNotice(outcomeKey, outcome.sourceHash);
				const previous = notifications.get(outcomeKey);
				if (!previous || previous.phase === "forwarding" || previous.phase === "dialog-unknown") {
					const presentationId = previous?.dismissed ? undefined : previous?.presentationId;
					notifications.set(outcomeKey, {
						presentationId: presentationId ?? `${outcomeKey}:presentation:${++presentationSequence}`,
						sourceHash: outcome.sourceHash,
						phase: isDefinitiveDepositSourceFailure(outcome.error) ? "failed" : "unknown",
						error: outcome.error,
						statusUnavailable: false,
						locale: "",
						dismissed: false,
						retired: false,
					});
				}
			}
		}
		if (notificationKey && sourceHash && !depositModalOpen && !definitiveFailure && !outcomeUnknown) {
			const previous = notifications.get(notificationKey);
			const phase: DepositNotification["phase"] = forwardSubmitted ? "success" : "forwarding";
			if (
				!previous ||
				(previous.phase === "forwarding" &&
					(previous.phase !== phase || previous.statusUnavailable !== statusUnavailable)) ||
				(previous.phase === "dialog-unknown" && phase === "success")
			) {
				const presentationId = previous?.dismissed ? undefined : previous?.presentationId;
				notifications.set(notificationKey, {
					presentationId: presentationId ?? `${notificationKey}:presentation:${++presentationSequence}`,
					sourceHash,
					phase,
					error: null,
					statusUnavailable,
					locale: "",
					dismissed: false,
					retired: false,
				});
			}
		}

		for (const notification of notifications.values()) {
			if (notification.dismissed || notification.locale === i18n.locale) continue;
			notification.locale = i18n.locale;
			const explorerLink = (
				<DepositExplorerLink txHash={notification.sourceHash} txChain={txChain} label={t`View on explorer`} />
			);
			const onDismiss = () => {
				notification.dismissed = true;
				if (!notification.retired && (notification.phase === "failed" || notification.phase === "unknown")) {
					acknowledgeOutcome(notification.sourceHash);
				}
			};
			const lifecycle = { id: notification.presentationId, onDismiss, onAutoClose: onDismiss };
			if (notification.phase === "failed") {
				toast.error(t`Deposit failed`, {
					...lifecycle,
					icon: undefined,
					description: (
						<span className="flex flex-col gap-1">
							<span>{describeNotificationError(notification.error)}</span>
							{explorerLink}
						</span>
					),
					duration: Number.POSITIVE_INFINITY,
					closeButton: true,
				});
			} else if (notification.phase === "dialog-unknown") {
				toast.warning(t`Deposit status unknown`, {
					...lifecycle,
					icon: <StatusGlyph glyph={STATUS_GLYPH_UNKNOWN} />,
					description: (
						<span className="flex flex-col gap-1">
							<span>
								{t`The Arbitrum transaction was submitted, but its final status could not be verified. Check the transaction before retrying.`}
							</span>
							{explorerLink}
						</span>
					),
					duration: Number.POSITIVE_INFINITY,
					closeButton: true,
				});
			} else if (notification.phase === "unknown") {
				toast.warning(t`Deposit status unknown`, {
					...lifecycle,
					icon: undefined,
					description: (
						<span className="flex flex-col gap-1">
							<span>
								{notification.error instanceof CctpForwardFailedError
									? t`Circle has not completed this transfer. Your USDC has not been credited to Hyperliquid yet. Check the transaction before you deposit again.`
									: t`The Arbitrum transaction was submitted, but its final status could not be verified. Check the transaction before retrying.`}
							</span>
							{explorerLink}
						</span>
					),
					duration: Number.POSITIVE_INFINITY,
					closeButton: true,
				});
			} else if (notification.phase === "success") {
				toast.success(t`Deposit submitted to Hyperliquid`, {
					...lifecycle,
					icon: undefined,
					closeButton: undefined,
					description: (
						<span className="flex flex-col gap-1">
							<span>{t`Your balance updates once Hyperliquid credits it.`}</span>
							{explorerLink}
						</span>
					),
					duration: FUNDS_OUTCOME_TOAST_DURATION_MS,
				});
			} else {
				toast.loading(t`Forwarding deposit`, {
					...lifecycle,
					description: (
						<span className="flex flex-col gap-1">
							<span>
								{notification.statusUnavailable
									? t`The Arbitrum transaction was submitted, but Circle status is temporarily unavailable. Tracking will resume when you return.`
									: t`Circle is forwarding your USDC to Hyperliquid. Do not submit this deposit again.`}
							</span>
							{explorerLink}
						</span>
					),
					duration: Number.POSITIVE_INFINITY,
				});
			}
		}
	}, [
		acknowledgeOutcome,
		definitiveFailure,
		depositModalOpen,
		forwardSubmitted,
		i18n.locale,
		identity,
		outcomeUnknown,
		owner,
		sourceHash,
		statusUnavailable,
		t,
		notificationKey,
		trackingEnv,
		txChain,
		unacknowledgedOutcomes,
	]);

	return null;
}
