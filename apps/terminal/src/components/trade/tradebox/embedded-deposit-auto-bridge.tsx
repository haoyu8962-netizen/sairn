import { useLingui } from "@lingui/react/macro";
import { useLegalStatus } from "@sairn/hl-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { formatUnits } from "viem";
import { isCctpSponsoredDepositEnabled } from "@/config/cctp-deposit";
import { USDC_DECIMALS } from "@/config/contracts";
import { DEPOSIT_BALANCE_REFRESH_MS } from "@/config/time";
import { getUsdcRoutingQueryStatus } from "@/domain/trade/usdc-routing";
import { useCctpDepositFee } from "@/hooks/trade/use-cctp-deposit-fee";
import { useCctpDepositTracking } from "@/hooks/trade/use-cctp-deposit-tracking";
import { UsdcDepositRouteError, useUsdcRouting } from "@/hooks/trade/use-usdc-routing";
import { useEmailEmbeddedWallet } from "@/hooks/wallet/use-email-embedded-wallet";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { formatTransferError, isSmartWalletNonceConflict } from "@/lib/errors/format";
import { useNumberFormat } from "@/lib/format";
import { isDefinitiveDepositSourceFailure } from "@/lib/hyperliquid/deposit-source-error";
import { useDeposit } from "@/lib/hyperliquid/use-deposit";
import { meetsCctpDepositMinimum } from "@/lib/trade/cctp-deposit";
import {
	CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS,
	type CctpSponsoredAuthorizationIntent,
	inspectCctpSponsoredAuthorizationIntent,
	isCctpAuthorizationIntentLocallyActive,
	readCctpSponsoredAuthorizationIntent,
} from "@/lib/trade/cctp-deposit-tracking";
import { formatFundsActionFeedback } from "@/lib/trade/funds-action-feedback";
import { runWithExclusiveBrowserLock } from "@/lib/wallet/exclusive-browser-lock";
import { getPrivyEmailAddress } from "@/lib/wallet/privy-wagmi";
import { useDepositModalOpen } from "@/stores/use-global-modal-store";
import { useIsTestnet } from "@/stores/use-global-settings-store";

const AUTO_DEPOSIT_TOAST_PREFIX = "embedded-cctp-auto-deposit";
const AUTO_DEPOSIT_RETRY_DELAY_MS = 30_000;
const AUTO_DEPOSIT_MAX_RETRY_DELAY_MS = 5 * 60_000;
let notificationPresentationSequence = 0;

interface UnresolvedAuthorizationState {
	kind: "unresolved";
	recheckAtSeconds: number;
	locallyActive: boolean;
}

type SponsoredAuthorizationState = { kind: "none" } | UnresolvedAuthorizationState | { kind: "unreadable" };

function toUnresolvedAuthorizationState(intent: CctpSponsoredAuthorizationIntent): UnresolvedAuthorizationState {
	const nowMs = Date.now();
	const locallyActive = isCctpAuthorizationIntentLocallyActive(intent, nowMs);
	return {
		kind: "unresolved",
		locallyActive,
		recheckAtSeconds: locallyActive
			? intent.validBefore
			: Math.floor(nowMs / 1000) + CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS,
	};
}

function readSponsoredAuthorizationState(env: "Mainnet" | "Testnet", owner: string): SponsoredAuthorizationState {
	try {
		const intent = readCctpSponsoredAuthorizationIntent(env, owner.toLowerCase());
		return intent ? toUnresolvedAuthorizationState(intent) : { kind: "none" };
	} catch {
		return { kind: "unreadable" };
	}
}

export function EmbeddedDepositAutoBridge() {
	const { t } = useLingui();
	const numberFormat = useNumberFormat();
	const isTestnet = useIsTestnet();
	const depositModalOpen = useDepositModalOpen();
	const automaticDepositEnabled = isCctpSponsoredDepositEnabled(isTestnet);
	const { user, embeddedWalletAddress, walletIntent } = useWalletSession();
	const {
		emailAddress: emailWalletAddress,
		embeddedWalletAddress: ensuredEmbeddedWalletAddress,
		shouldUseEmbeddedWallet: shouldUseEmailEmbeddedWallet,
		needsEmbeddedWallet,
		isCreatingEmbeddedWallet,
		embeddedWalletError,
	} = useEmailEmbeddedWallet();
	const emailAddress = getPrivyEmailAddress(user) ?? emailWalletAddress;
	const depositEmbeddedWalletAddress = embeddedWalletAddress ?? ensuredEmbeddedWalletAddress;
	const isEmbeddedDeposit = !!emailAddress && walletIntent === "embedded" && shouldUseEmailEmbeddedWallet;
	const cctpTrackingEnv = isTestnet ? "Testnet" : "Mainnet";
	const legalStatus = useLegalStatus().data;
	const legalActionsAllowed =
		legalStatus?.userAllowed === true && legalStatus.canPerformActions && legalStatus.acceptedTerms;
	const notificationIdentity =
		isEmbeddedDeposit && depositEmbeddedWalletAddress
			? `${AUTO_DEPOSIT_TOAST_PREFIX}:${cctpTrackingEnv}:${depositEmbeddedWalletAddress.toLowerCase()}`
			: null;
	const cctpDepositTracking = useCctpDepositTracking({
		enabled: isEmbeddedDeposit && !!depositEmbeddedWalletAddress,
		env: cctpTrackingEnv,
		owner: depositEmbeddedWalletAddress,
		removeOnForwardSubmitted: !depositModalOpen,
	});
	const usdcRoutingQuery = useUsdcRouting(
		automaticDepositEnabled && isEmbeddedDeposit && !!depositEmbeddedWalletAddress,
	);
	const usdcRoutingStatus = getUsdcRoutingQueryStatus({
		data: usdcRoutingQuery.data,
		isError: usdcRoutingQuery.isError,
		isFetching: usdcRoutingQuery.isFetching,
	});
	const selectedDepositRoute = usdcRoutingQuery.data?.depositRoute ?? "cctp";
	const autoCctpRouteAvailable = usdcRoutingStatus === "ready" && usdcRoutingQuery.data?.depositRoute === "cctp";
	const shouldMonitorDepositBalance =
		isEmbeddedDeposit &&
		!!depositEmbeddedWalletAddress &&
		automaticDepositEnabled &&
		legalActionsAllowed &&
		autoCctpRouteAvailable &&
		!cctpDepositTracking.recoveryRecord;
	const attemptKeyRef = useRef<string | null>(null);
	const lastEligibleKeyRef = useRef<string | null>(null);
	const retryKeyRef = useRef<string | null>(null);
	const retryCountRef = useRef(0);
	const retryTimeoutRef = useRef<number | null>(null);
	const authorizationRecheckTimeoutRef = useRef<number | null>(null);
	const authorizationRecheckScopeRef = useRef<string | null>(null);
	const authorizationRecheckDueMsRef = useRef<number | null>(null);
	const authorizationRecheckAbortRef = useRef<AbortController | null>(null);
	const [attemptWake, setAttemptWake] = useState(0);
	const legalActionsAllowedRef = useRef(legalActionsAllowed);
	legalActionsAllowedRef.current = legalActionsAllowed;
	const activeAttemptAbortRef = useRef<AbortController | null>(null);
	const activeAttemptIdentityRef = useRef<string | null>(null);
	const reconciledErrorRef = useRef<Error | null>(null);
	const loadingToastActiveRef = useRef(false);
	const notificationPresentationRef = useRef<string | null>(null);

	const {
		maxDepositRaw,
		status: depositStatus,
		error: depositError,
		hash: depositHash,
		submissionOutcomeUnknown,
		deposit,
		refreshBalance,
		reset: resetDeposit,
		networkName,
		sponsoredCctpEnabled,
	} = useDeposit({
		balanceEnabled: shouldMonitorDepositBalance,
		balancePollIntervalMs: DEPOSIT_BALANCE_REFRESH_MS,
		depositRoute: selectedDepositRoute,
		executionScope: "automatic",
		mode: "smart",
		walletAddress: isEmbeddedDeposit ? depositEmbeddedWalletAddress : undefined,
	});
	const depositFeeQuery = useCctpDepositFee({
		amountRaw: maxDepositRaw,
		enabled: shouldMonitorDepositBalance,
		isTestnet,
	});
	const depositFeeQuote = depositFeeQuery.data?.feeQuote;

	const balanceEligibleKey =
		isEmbeddedDeposit &&
		automaticDepositEnabled &&
		legalActionsAllowed &&
		sponsoredCctpEnabled &&
		!cctpDepositTracking.recoveryRecord &&
		!needsEmbeddedWallet &&
		!isCreatingEmbeddedWallet &&
		!embeddedWalletError &&
		depositEmbeddedWalletAddress &&
		maxDepositRaw !== undefined &&
		depositFeeQuery.calculation !== null
			? `${networkName}:${depositEmbeddedWalletAddress.toLowerCase()}:${maxDepositRaw.toString()}`
			: null;
	const eligibleDepositKey = balanceEligibleKey && autoCctpRouteAvailable ? balanceEligibleKey : null;
	const depositIdentityKey =
		isEmbeddedDeposit && depositEmbeddedWalletAddress
			? `${networkName}:${depositEmbeddedWalletAddress.toLowerCase()}`
			: null;
	const authorizationScope =
		isEmbeddedDeposit && depositEmbeddedWalletAddress
			? `${cctpTrackingEnv}:${depositEmbeddedWalletAddress.toLowerCase()}`
			: null;
	const authorizationScopeRef = useRef(authorizationScope);
	authorizationScopeRef.current = authorizationScope;

	useEffect(() => {
		return () => {
			if (retryTimeoutRef.current) window.clearTimeout(retryTimeoutRef.current);
			if (authorizationRecheckTimeoutRef.current) window.clearTimeout(authorizationRecheckTimeoutRef.current);
			authorizationRecheckTimeoutRef.current = null;
			authorizationRecheckScopeRef.current = null;
			authorizationRecheckDueMsRef.current = null;
			authorizationRecheckAbortRef.current?.abort();
			authorizationRecheckAbortRef.current = null;
			activeAttemptAbortRef.current?.abort();
			attemptKeyRef.current = null;
			lastEligibleKeyRef.current = null;
			retryKeyRef.current = null;
			retryCountRef.current = 0;
			retryTimeoutRef.current = null;
			activeAttemptAbortRef.current = null;
			activeAttemptIdentityRef.current = null;
			reconciledErrorRef.current = null;
			loadingToastActiveRef.current = false;
		};
	}, []);

	useLayoutEffect(() => {
		if (!notificationIdentity) return;
		return () => {
			const presentationId = notificationPresentationRef.current;
			if (presentationId) toast.dismiss(presentationId);
			notificationPresentationRef.current = null;
			loadingToastActiveRef.current = false;
		};
	}, [notificationIdentity]);

	useEffect(() => {
		function resetFailedAttempt() {
			attemptKeyRef.current = null;
			resetDeposit();
		}

		function scheduleRetry(retryKey: string, release: () => void) {
			if (retryTimeoutRef.current) return;

			retryKeyRef.current = retryKey;
			const retryDelay = Math.min(
				AUTO_DEPOSIT_RETRY_DELAY_MS * 2 ** Math.min(retryCountRef.current, 3),
				AUTO_DEPOSIT_MAX_RETRY_DELAY_MS,
			);
			retryCountRef.current += 1;
			retryTimeoutRef.current = window.setTimeout(() => {
				retryTimeoutRef.current = null;
				retryKeyRef.current = null;
				release();
			}, retryDelay);
		}

		function clearAuthorizationRecheck() {
			if (authorizationRecheckTimeoutRef.current) window.clearTimeout(authorizationRecheckTimeoutRef.current);
			authorizationRecheckTimeoutRef.current = null;
			authorizationRecheckScopeRef.current = null;
			authorizationRecheckDueMsRef.current = null;
			authorizationRecheckAbortRef.current?.abort();
			authorizationRecheckAbortRef.current = null;
		}

		function releaseAttemptLatch() {
			attemptKeyRef.current = null;
			setAttemptWake((count) => count + 1);
		}

		function scheduleAuthorizationRecheck(validBeforeSeconds: number, owner: string) {
			const scope = `${cctpTrackingEnv}:${owner.toLowerCase()}`;
			if (authorizationScopeRef.current !== scope) return;
			const dueMs = Math.max(Date.now() + 1_000, validBeforeSeconds * 1_000 + 1_000);
			if (
				authorizationRecheckScopeRef.current === scope &&
				(authorizationRecheckAbortRef.current !== null ||
					(authorizationRecheckDueMsRef.current !== null && authorizationRecheckDueMsRef.current <= dueMs))
			) {
				return;
			}
			clearAuthorizationRecheck();
			authorizationRecheckScopeRef.current = scope;
			authorizationRecheckDueMsRef.current = dueMs;
			authorizationRecheckTimeoutRef.current = window.setTimeout(() => {
				authorizationRecheckTimeoutRef.current = null;
				authorizationRecheckDueMsRef.current = null;
				if (authorizationScopeRef.current !== scope) {
					authorizationRecheckScopeRef.current = null;
					return;
				}
				authorizationRecheckScopeRef.current = null;
				const authorization = readSponsoredAuthorizationState(cctpTrackingEnv, owner);
				if (authorization.kind === "unreadable") {
					scheduleAuthorizationRecheck(Math.floor(Date.now() / 1000) + CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS, owner);
					return;
				}
				if (authorization.kind === "none") {
					releaseAttemptLatch();
					return;
				}
				if (authorization.locallyActive) {
					scheduleAuthorizationRecheck(authorization.recheckAtSeconds, owner);
					return;
				}
				const inspection = new AbortController();
				authorizationRecheckAbortRef.current = inspection;
				authorizationRecheckScopeRef.current = scope;
				void inspectCctpSponsoredAuthorizationIntent(cctpTrackingEnv, owner.toLowerCase(), {
					signal: inspection.signal,
				}).then(
					(result) => {
						if (inspection.signal.aborted || authorizationRecheckAbortRef.current !== inspection) return;
						authorizationRecheckAbortRef.current = null;
						authorizationRecheckScopeRef.current = null;
						if (authorizationScopeRef.current !== scope) return;
						if (result.status === "unresolved") {
							scheduleAuthorizationRecheck(toUnresolvedAuthorizationState(result.intent).recheckAtSeconds, owner);
							return;
						}
						let current: CctpSponsoredAuthorizationIntent | null;
						try {
							current = readCctpSponsoredAuthorizationIntent(cctpTrackingEnv, owner.toLowerCase());
						} catch {
							scheduleAuthorizationRecheck(
								Math.floor(Date.now() / 1000) + CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS,
								owner,
							);
							return;
						}
						const finishedNonce = result.status === "can-no-longer-execute" ? result.intent.authNonce : null;
						if (current && current.authNonce !== finishedNonce) {
							scheduleAuthorizationRecheck(toUnresolvedAuthorizationState(current).recheckAtSeconds, owner);
							return;
						}
						releaseAttemptLatch();
					},
					() => {
						if (authorizationRecheckAbortRef.current !== inspection) return;
						authorizationRecheckAbortRef.current = null;
						authorizationRecheckScopeRef.current = null;
						if (authorizationScopeRef.current !== scope) return;
						scheduleAuthorizationRecheck(
							Math.floor(Date.now() / 1000) + CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS,
							owner,
						);
					},
				);
			}, dueMs - Date.now());
		}

		if (authorizationRecheckScopeRef.current !== null && authorizationRecheckScopeRef.current !== authorizationScope) {
			clearAuthorizationRecheck();
		}

		if (activeAttemptIdentityRef.current && activeAttemptIdentityRef.current !== depositIdentityKey) {
			activeAttemptAbortRef.current?.abort();
			activeAttemptAbortRef.current = null;
			activeAttemptIdentityRef.current = null;
		}

		if (lastEligibleKeyRef.current !== eligibleDepositKey) {
			lastEligibleKeyRef.current = eligibleDepositKey;
			retryCountRef.current = 0;
		}

		if (retryTimeoutRef.current && retryKeyRef.current !== eligibleDepositKey) {
			window.clearTimeout(retryTimeoutRef.current);
			retryTimeoutRef.current = null;
			retryKeyRef.current = null;
			retryCountRef.current = 0;
		}

		if (!eligibleDepositKey || maxDepositRaw === undefined) {
			attemptKeyRef.current = null;
			if (retryTimeoutRef.current) {
				window.clearTimeout(retryTimeoutRef.current);
				retryTimeoutRef.current = null;
			}
			retryKeyRef.current = null;
			retryCountRef.current = 0;
			if (depositStatus === "success" || depositStatus === "error") resetDeposit();
			return;
		}

		if (depositStatus === "pending" || depositStatus === "confirming") return;

		if (depositStatus === "success") {
			clearAuthorizationRecheck();
			reconciledErrorRef.current = null;
			if (retryTimeoutRef.current) {
				window.clearTimeout(retryTimeoutRef.current);
				retryTimeoutRef.current = null;
			}
			retryKeyRef.current = null;
			retryCountRef.current = 0;

			if (attemptKeyRef.current !== eligibleDepositKey) {
				attemptKeyRef.current = null;
				resetDeposit();
			}
			return;
		}

		if (depositStatus === "error") {
			if (isSmartWalletNonceConflict(depositError) && reconciledErrorRef.current !== depositError) {
				reconciledErrorRef.current = depositError;
				void refreshBalance();
			}

			if (attemptKeyRef.current !== eligibleDepositKey) {
				if (retryTimeoutRef.current) {
					window.clearTimeout(retryTimeoutRef.current);
					retryTimeoutRef.current = null;
				}
				retryKeyRef.current = null;
				attemptKeyRef.current = null;
				resetDeposit();
				return;
			}

			// A rejected smart-account submission can still have reached the bundler.
			// Keep the failed attempt latched until its balance/identity changes, or until
			// its unresolved authorization expires, instead of signing a second EIP-3009
			// authorization automatically. A failure before
			// any authorization reached the bundler (no hash, no unresolved intent, no
			// unknown outcome) left nothing in flight, so it is retried with backoff; a
			// retry already scheduled for this key is kept across re-renders.
			const authorization: SponsoredAuthorizationState = depositEmbeddedWalletAddress
				? readSponsoredAuthorizationState(cctpTrackingEnv, depositEmbeddedWalletAddress)
				: { kind: "unreadable" };
			const retrySafe = !depositHash && !submissionOutcomeUnknown && authorization.kind === "none";
			if (retrySafe) {
				scheduleRetry(eligibleDepositKey, resetFailedAttempt);
				return;
			}
			if (retryTimeoutRef.current) {
				window.clearTimeout(retryTimeoutRef.current);
				retryTimeoutRef.current = null;
			}
			retryKeyRef.current = null;
			if (authorization.kind === "unresolved" && depositEmbeddedWalletAddress) {
				scheduleAuthorizationRecheck(authorization.recheckAtSeconds, depositEmbeddedWalletAddress);
			}
			if (authorization.kind === "unreadable" && depositEmbeddedWalletAddress) {
				scheduleAuthorizationRecheck(
					Math.floor(Date.now() / 1000) + CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS,
					depositEmbeddedWalletAddress,
				);
			}
			return;
		}

		if (attemptKeyRef.current === eligibleDepositKey) return;
		if (!depositEmbeddedWalletAddress || attemptWake < 0) return;

		attemptKeyRef.current = eligibleDepositKey;
		const abortController = new AbortController();
		activeAttemptAbortRef.current = abortController;
		activeAttemptIdentityRef.current = depositIdentityKey;
		const normalizedWalletAddress = depositEmbeddedWalletAddress.toLowerCase();
		const lockName = `sairn:embedded-cctp-deposit:${networkName}:${normalizedWalletAddress}`;
		let depositCalled = false;

		const retryBeforeDeposit = () => {
			if (abortController.signal.aborted || depositCalled) return;
			if (activeAttemptAbortRef.current !== abortController || attemptKeyRef.current !== eligibleDepositKey) return;
			scheduleRetry(eligibleDepositKey, releaseAttemptLatch);
		};

		void runWithExclusiveBrowserLock({
			name: lockName,
			signal: abortController.signal,
			task: async () => {
				if (readCctpSponsoredAuthorizationIntent(cctpTrackingEnv, normalizedWalletAddress)) {
					const earlierAuthorization = await inspectCctpSponsoredAuthorizationIntent(
						cctpTrackingEnv,
						normalizedWalletAddress,
						{ signal: abortController.signal },
					);
					if (abortController.signal.aborted) return;
					if (earlierAuthorization.status === "unresolved") {
						scheduleAuthorizationRecheck(
							toUnresolvedAuthorizationState(earlierAuthorization.intent).recheckAtSeconds,
							normalizedWalletAddress,
						);
						return;
					}
				}
				const currentBalanceRaw = await refreshBalance();
				if (abortController.signal.aborted) return;
				if (!legalActionsAllowedRef.current) {
					attemptKeyRef.current = null;
					return;
				}
				if (currentBalanceRaw === undefined) {
					retryBeforeDeposit();
					return;
				}
				if (!depositFeeQuote || !meetsCctpDepositMinimum(currentBalanceRaw, depositFeeQuote)) {
					return;
				}

				attemptKeyRef.current = `${networkName}:${normalizedWalletAddress}:${currentBalanceRaw.toString()}`;
				depositCalled = true;
				await deposit(formatUnits(currentBalanceRaw, USDC_DECIMALS));
			},
		})
			.catch(retryBeforeDeposit)
			.finally(() => {
				if (activeAttemptAbortRef.current === abortController) {
					activeAttemptAbortRef.current = null;
					activeAttemptIdentityRef.current = null;
				}
			});
	}, [
		attemptWake,
		authorizationScope,
		cctpTrackingEnv,
		deposit,
		depositEmbeddedWalletAddress,
		depositError,
		depositFeeQuote,
		depositHash,
		depositStatus,
		depositIdentityKey,
		eligibleDepositKey,
		maxDepositRaw,
		networkName,
		refreshBalance,
		resetDeposit,
		submissionOutcomeUnknown,
	]);

	const describeDepositError = useEffectEvent((error: Error | null) =>
		formatTransferError(error, (descriptor) => t(descriptor), numberFormat, t`Automatic USDC deposit failed`),
	);

	// biome-ignore lint/correctness/useExhaustiveDependencies: describeDepositError is an effect event, so a number-format change does not reopen a notice
	useEffect(() => {
		if (!notificationIdentity) return;
		function getNotificationOptions() {
			const id = notificationPresentationRef.current ?? `${notificationIdentity}:${++notificationPresentationSequence}`;
			notificationPresentationRef.current = id;
			function clearPresentation() {
				if (notificationPresentationRef.current === id) notificationPresentationRef.current = null;
			}
			return { id, onDismiss: clearPresentation, onAutoClose: clearPresentation };
		}
		if (isEmbeddedDeposit && balanceEligibleKey && !autoCctpRouteAvailable) {
			if (usdcRoutingStatus === "loading") {
				loadingToastActiveRef.current = true;
				toast.loading(t`Checking the current Hyperliquid deposit route...`, getNotificationOptions());
			} else {
				loadingToastActiveRef.current = false;
				toast.error(
					t`Unable to verify the current Hyperliquid deposit route. Automatic deposits are paused.`,
					getNotificationOptions(),
				);
			}
			return;
		}

		if (!isEmbeddedDeposit || depositStatus === "idle") {
			if (loadingToastActiveRef.current) {
				const presentationId = notificationPresentationRef.current;
				if (presentationId) toast.dismiss(presentationId);
				notificationPresentationRef.current = null;
				loadingToastActiveRef.current = false;
			}
			return;
		}

		if (depositStatus === "pending") {
			loadingToastActiveRef.current = true;
			toast.loading(t`Preparing automatic USDC deposit...`, getNotificationOptions());
			return;
		}

		if (depositStatus === "confirming") {
			loadingToastActiveRef.current = true;
			toast.loading(t`Depositing USDC to Hyperliquid...`, getNotificationOptions());
			return;
		}

		if (depositStatus === "success") {
			loadingToastActiveRef.current = false;
			toast.success(t`USDC deposit confirmed on Arbitrum`, getNotificationOptions());
			return;
		}

		if (depositStatus === "error") {
			loadingToastActiveRef.current = false;
			const depositStatusUnknown =
				submissionOutcomeUnknown || (!!depositHash && !isDefinitiveDepositSourceFailure(depositError));
			if (depositStatusUnknown) {
				toast.warning(t`Deposit status unknown`, {
					...getNotificationOptions(),
					description: depositHash
						? t`The Arbitrum transaction was submitted, but its final status could not be verified. Check the transaction before retrying.`
						: t`The wallet did not return a transaction hash, so the deposit could not be confirmed. A signed authorization may still be active. Check your wallet activity before retrying.`,
					duration: Number.POSITIVE_INFINITY,
					closeButton: true,
				});
				return;
			}
			const depositErrorMessage =
				depositError instanceof UsdcDepositRouteError
					? formatFundsActionFeedback(
							depositError.reason === "changed" ? "deposit-route-changed" : "deposit-route-unavailable",
							(descriptor) => t(descriptor),
						)
					: describeDepositError(depositError);
			toast.error(depositErrorMessage, getNotificationOptions());
		}
	}, [
		balanceEligibleKey,
		autoCctpRouteAvailable,
		depositError,
		depositHash,
		depositStatus,
		isEmbeddedDeposit,
		notificationIdentity,
		submissionOutcomeUnknown,
		usdcRoutingStatus,
		t,
	]);

	return null;
}
