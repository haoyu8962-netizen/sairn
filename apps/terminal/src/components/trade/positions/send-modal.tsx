import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { InfoIcon, PaperPlaneTiltIcon, WarningCircleIcon } from "@phosphor-icons/react";
import {
	ExchangeRequestInvalidatedError,
	hasExchangeActionDeadlinePassed,
	startExchangeActionDeadline,
} from "@sairn/hl-react/internal/exchange/request-scheduler";
import {
	Button,
	Checkbox,
	ModalContent,
	ModalDescription,
	ModalHeader,
	ModalTitle,
	Select,
	TextInput,
} from "@sairn/ui";
import { type ChangeEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { StatusGlyph } from "@/components/brand/status-glyph";
import { accountOutcomeToast } from "@/components/funds-action/account-outcome-toast";
import { OutcomeToastContent } from "@/components/funds-action/outcome-toast-content";
import { NumberInput } from "@/components/ui/number-input";
import { DEFAULT_QUOTE_TOKEN } from "@/config/app";
import { exceedsBalance, getTokenTransferDecimals, isAmountWithinBalance } from "@/domain/market";
import { getAccountModeAvailability } from "@/domain/trade/account-abstraction";
import {
	type BalanceRow,
	getSpotTransferable,
	getSpotTransferableValue,
	isQuoteBalanceSharedWithPerps,
} from "@/domain/trade/balances";
import { getFundsAvailabilityNotice } from "@/domain/trade/data-presentation";
import { isFundsDestinationAddress } from "@/domain/trade/funds-destination-address";
import { assertFreshFundsAmount, FundsExecutionError } from "@/domain/trade/funds-execution-guard";
import { isHyperCoreSystemAddress } from "@/domain/trade/hypercore-system-address";
import { PreTransferCheckExecutionError } from "@/domain/trade/pre-transfer-check";
import {
	assertSendDestinationUnchanged,
	getSendDestinationVerdict,
	type SendDestinationReview,
	UNREVIEWED_SEND_DESTINATION,
} from "@/domain/trade/send-destination";
import {
	AccountAbstractionExecutionError,
	useAccountAbstractionPreExecutionGuard,
} from "@/hooks/trade/use-account-abstraction-guard";
import {
	isSupportedAccountAbstraction,
	isTokenSpotBalance,
	useDefaultDexBalances,
} from "@/hooks/trade/use-account-balances";
import { FundsActionGeoExecutionError, useFundsActionAvailability } from "@/hooks/trade/use-funds-action-availability";
import { type FundsRequestAttempt, useFundsRequestOutcome } from "@/hooks/trade/use-funds-request-outcome";
import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useHeldWhileResolving } from "@/hooks/wallet/use-held-while-resolving";
import { useLiveSessionToken } from "@/hooks/wallet/use-live-session-token";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { STATUS_GLYPH_UNKNOWN } from "@/lib/brand/status-glyph.gen";
import { cn } from "@/lib/cn";
import {
	formatExchangeActionError,
	isAmbiguousExchangeActionError,
	isExchangeRequestNotSentError,
} from "@/lib/errors/format";
import { LocalizedActionError } from "@/lib/errors/localized-action-error";
import { type NumberFormatters, useNumberFormat } from "@/lib/format";
import { type ExchangeParams, useExchange, useHyperliquid } from "@/lib/hyperliquid";
import { useSpotTokens } from "@/lib/hyperliquid/markets/use-spot-tokens";
import {
	FundsActionFeedbackCause,
	formatFundsActionFeedback,
	fundsActionFeedbackCause,
} from "@/lib/trade/funds-action-feedback";
import { floorToString, limitDecimalInput, toPlainDecimal } from "@/lib/trade/numbers";
import { formatTokenId } from "@/lib/trade/token-id";
import type { Translate } from "@/lib/translate";
import { clearSendDraft, getSendDraft, saveSendDraft } from "@/stores/use-send-draft-store";
import { PendingActionModal } from "../components/pending-action-modal";

type AccountType = "perp" | "spot";

const SYSTEM_ADDRESS_DESTINATION = msg`This is a HyperCore system address used for transfers to HyperEVM. Send cannot transfer to it.`;

interface SendSubmission {
	identity: object;
	sequence: number;
	outcome: FundsRequestAttempt;
	method: "sendAsset" | "spotSend";
	amount: string;
	destination: string;
	source: string;
	reviewedDestination: SendDestinationReview;
	token: string;
	sourceDex: string | undefined;
	destinationDex: string | undefined;
}

interface SendDraft {
	destination: string;
	amount: string;
	token: string;
	accountType: AccountType;
}

interface SendReview extends SendDraft {
	identity: object;
	identityKey: string;
	fee: string;
	feeDue: boolean;
	destinationHasSentTx: boolean;
}

function isSameSendDraft(current: SendDraft, checked: SendDraft): boolean {
	return (
		current.destination === checked.destination &&
		current.amount === checked.amount &&
		current.token === checked.token &&
		current.accountType === checked.accountType
	);
}

function getSendFailureText(error: unknown, translate: Translate, numberFormat: NumberFormatters): string {
	if (error instanceof FundsActionFeedbackCause) return formatFundsActionFeedback(error.code, translate);
	if (!(error instanceof PreTransferCheckExecutionError)) {
		return formatExchangeActionError(error, translate(msg`Send failed`), translate, numberFormat);
	}
	if (error.reason === "sanctioned") return translate(msg`Unable to send funds to this address.`);
	if (error.reason === "changed") return formatFundsActionFeedback("withdrawal-activation-fee-changed", translate);
	return translate(msg`Unable to check the destination address. Nothing was sent.`);
}

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	initialAsset?: string;
	initialAccountType?: AccountType;
}

export function SendModal({
	open,
	onOpenChange,
	initialAsset = DEFAULT_QUOTE_TOKEN,
	initialAccountType = "spot",
}: Props) {
	return (
		<SendModalBody
			key={`${initialAsset}:${initialAccountType}:${open ? "open" : "closed"}`}
			onOpenChange={onOpenChange}
			initialAsset={initialAsset}
			initialAccountType={initialAccountType}
			open={open}
		/>
	);
}

interface BodyProps {
	onOpenChange: (open: boolean) => void;
	initialAsset: string;
	initialAccountType: AccountType;
	open: boolean;
}

function SendModalBody({ onOpenChange, initialAsset, initialAccountType, open }: BodyProps) {
	const { t } = useLingui();
	const amountErrorId = useId();
	const { formatDecimalString } = useNumberFormat();
	const submissionSequenceRef = useRef(0);
	const submissionIdentityRef = useRef<object | null>(null);
	const submissionRef = useRef<SendSubmission | null>(null);
	const requestSubmissionsRef = useRef(new WeakMap<object, SendSubmission>());
	const unsentFailuresRef = useRef(new WeakSet<object>());
	const { clientKey, env, exchangeLifecycle, info, sessionMode: exchangeSessionMode } = useHyperliquid();
	const draftOwnerKey = `${env}:${clientKey.toLowerCase()}`;
	const [restoredDraft] = useState(() => getSendDraft(draftOwnerKey));
	const restoresAsset =
		restoredDraft !== null && restoredDraft.token === initialAsset && restoredDraft.accountType === initialAccountType;
	const [destination, setDestination] = useState(restoredDraft?.destination ?? "");
	const [accountType, setAccountType] = useState<AccountType>(initialAccountType);
	const [selectedToken, setSelectedToken] = useState(initialAsset);
	const [amount, setAmount] = useState(restoresAsset ? restoredDraft.amount : "");
	const [review, setReview] = useState<SendReview | null>(null);
	const [reviewAcknowledged, setReviewAcknowledged] = useState(false);
	const [isCheckingDestination, setIsCheckingDestination] = useState(false);

	const { getToken } = useSpotTokens();
	const {
		spotBalances,
		accountAbstraction,
		withdrawable,
		spotStateStatus,
		perpStateStatus,
		spotStateReceivedAt,
		perpStateReceivedAt,
		isDataStale,
		hasError: hasBalanceError,
	} = useDefaultDexBalances();
	const accountDataReady =
		spotStateStatus === "success" && perpStateStatus === "success" && !isDataStale && !hasBalanceError;
	const accountDataReadyRef = useRef(accountDataReady);
	accountDataReadyRef.current = accountDataReady;
	const balanceExecutionRef = useRef({
		available: "0",
		receivedAt: undefined as number | undefined,
		tokenId: "",
		source: "spot" as "spot" | "perp",
	});
	const {
		address,
		hasWalletAccess,
		isResolving,
		sessionMode: walletSessionMode,
		walletAddress,
		walletIntent,
	} = useWalletSession();
	const liveSubmissionIdentityKey = [
		env,
		clientKey.toLowerCase(),
		exchangeSessionMode,
		address?.toLowerCase() ?? "disconnected",
		walletAddress?.toLowerCase() ?? "no-wallet",
		walletSessionMode,
		accountAbstraction,
	].join(":");
	const fundsSessionHeld = useFundsSessionHold();
	const submissionIdentityKey = useHeldWhileResolving(liveSubmissionIdentityKey, fundsSessionHeld);
	const requestOutcome = useFundsRequestOutcome(
		useHeldWhileResolving(`${env}:${clientKey.toLowerCase()}`, fundsSessionHeld),
	);
	const destinationCheckRef = useRef<AbortController | null>(null);
	const liveSessionTokenRef = useLiveSessionToken(liveSubmissionIdentityKey, isResolving, () => {
		destinationCheckRef.current?.abort();
		destinationCheckRef.current = null;
		setIsCheckingDestination(false);
	});
	useLayoutEffect(() => {
		const identity = { exchangeLifecycle, key: submissionIdentityKey };
		submissionIdentityRef.current = identity;
		return () => {
			if (submissionIdentityRef.current === identity) submissionIdentityRef.current = null;
			if (submissionRef.current?.identity === identity) submissionRef.current = null;
			submissionSequenceRef.current += 1;
			setReview(null);
			setReviewAcknowledged(false);
		};
	}, [exchangeLifecycle, submissionIdentityKey]);
	const assertAccountAbstraction = useAccountAbstractionPreExecutionGuard(accountAbstraction, address);
	const fundsActionAvailability = useFundsActionAvailability({
		accountDataReady,
		accountAbstraction,
		fundsActionsEnabled: true,
		hasWalletAccess,
		internalTransfersEnabled: !isQuoteBalanceSharedWithPerps(accountAbstraction),
	});
	const sendAvailability = fundsActionAvailability.withdrawal;
	async function assertCurrentGeo(signal: AbortSignal) {
		try {
			await fundsActionAvailability.assertFreshGeoAllowed(signal);
		} catch (error) {
			if (signal.aborted) throw signal.reason ?? error;
			if (error instanceof FundsActionGeoExecutionError) {
				throw fundsActionFeedbackCause(error.reason === "restricted" ? "geo-restricted" : "geo-unavailable");
			}
			throw error;
		}
	}
	async function assertCurrentAccountAbstraction(signal: AbortSignal) {
		try {
			await assertAccountAbstraction(signal);
		} catch (error) {
			if (signal.aborted) throw signal.reason ?? error;
			if (error instanceof AccountAbstractionExecutionError) {
				throw fundsActionFeedbackCause(
					error.reason === "changed" ? "account-mode-changed" : "account-mode-unavailable",
				);
			}
			throw error;
		}
	}
	function assertCurrentFundsAmount(amount: unknown, available: unknown, receivedAt: number | undefined) {
		try {
			assertFreshFundsAmount(amount, available, receivedAt);
		} catch (error) {
			if (!(error instanceof FundsExecutionError)) throw error;
			throw fundsActionFeedbackCause(error.reason === "balance-changed" ? "balance-changed" : "balance-unavailable");
		}
	}
	function assertCurrentSendAssetBalance(params: ExchangeParams<"sendAsset">) {
		if (!accountDataReadyRef.current) throw fundsActionFeedbackCause("balance-unavailable");
		const current = balanceExecutionRef.current;
		if (params.token !== current.tokenId || params.sourceDex !== (current.source === "spot" ? "spot" : "")) {
			throw fundsActionFeedbackCause("balance-unavailable");
		}
		assertCurrentFundsAmount(params.amount, current.available, current.receivedAt);
	}
	function assertCurrentSpotSendBalance(params: ExchangeParams<"spotSend">) {
		if (!accountDataReadyRef.current) throw fundsActionFeedbackCause("balance-unavailable");
		const current = balanceExecutionRef.current;
		if (current.source !== "spot" || params.token !== current.tokenId) {
			throw fundsActionFeedbackCause("balance-unavailable");
		}
		assertCurrentFundsAmount(params.amount, current.available, current.receivedAt);
	}
	function assertCurrentSendSubmission(
		method: SendSubmission["method"],
		params: ExchangeParams<"sendAsset"> | ExchangeParams<"spotSend">,
	): void {
		if (isHyperCoreSystemAddress(params.destination)) throw new LocalizedActionError(SYSTEM_ADDRESS_DESTINATION);
		const submission = submissionRef.current;
		const boundSubmission = requestSubmissionsRef.current.get(params);
		if (
			!submission ||
			!exchangeLifecycle.active ||
			submission.identity !== submissionIdentityRef.current ||
			submission.sequence !== submissionSequenceRef.current ||
			(boundSubmission && boundSubmission !== submission) ||
			submission.method !== method ||
			submission.amount !== params.amount ||
			submission.destination !== params.destination ||
			submission.token !== params.token ||
			submission.sourceDex !== ("sourceDex" in params ? params.sourceDex : undefined) ||
			submission.destinationDex !== ("destinationDex" in params ? params.destinationDex : undefined)
		) {
			throw new ExchangeRequestInvalidatedError();
		}
		requestSubmissionsRef.current.set(params, submission);
	}
	async function assertCurrentSendDestination(
		method: SendSubmission["method"],
		params: ExchangeParams<"sendAsset"> | ExchangeParams<"spotSend">,
		signal: AbortSignal,
	): Promise<void> {
		assertCurrentSendSubmission(method, params);
		const submission = requestSubmissionsRef.current.get(params);
		if (!submission) throw new ExchangeRequestInvalidatedError();
		let check: unknown;
		try {
			check = await info.preTransferCheck({ user: submission.destination, source: submission.source }, signal);
		} catch (error) {
			if (signal.aborted) throw signal.reason ?? error;
			throw new PreTransferCheckExecutionError("unavailable");
		}
		signal.throwIfAborted();
		assertSendDestinationUnchanged(submission.reviewedDestination, check);
	}
	function rejectUnsent(error: unknown): never {
		if (typeof error === "object" && error !== null) unsentFailuresRef.current.add(error);
		throw error;
	}
	function isUnsentFailure(error: unknown): boolean {
		return (
			isExchangeRequestNotSentError(error) ||
			(typeof error === "object" && error !== null && unsentFailuresRef.current.has(error))
		);
	}
	const { mutateAsync: sendAsset, isPending: isSendAssetPending } = useExchange("sendAsset", {
		onRequestStart: () => requestOutcome.markStarted(submissionRef.current?.outcome),
		executionGuard: (params) => {
			try {
				assertCurrentSendSubmission("sendAsset", params);
				assertCurrentSendAssetBalance(params);
			} catch (error) {
				rejectUnsent(error);
			}
		},
		preExecutionGuard: async (params, signal) => {
			try {
				assertCurrentSendAssetBalance(params);
				await assertCurrentGeo(signal);
				await assertCurrentAccountAbstraction(signal);
				signal.throwIfAborted();
				assertCurrentSendAssetBalance(params);
				await assertCurrentSendDestination("sendAsset", params, signal);
			} catch (error) {
				rejectUnsent(error);
			}
		},
	});
	const { mutateAsync: spotSend, isPending: isSpotSendPending } = useExchange("spotSend", {
		onRequestStart: () => requestOutcome.markStarted(submissionRef.current?.outcome),
		executionGuard: (params) => {
			try {
				assertCurrentSendSubmission("spotSend", params);
				assertCurrentSpotSendBalance(params);
			} catch (error) {
				rejectUnsent(error);
			}
		},
		preExecutionGuard: async (params, signal) => {
			try {
				assertCurrentSpotSendBalance(params);
				await assertCurrentGeo(signal);
				await assertCurrentAccountAbstraction(signal);
				signal.throwIfAborted();
				assertCurrentSpotSendBalance(params);
				await assertCurrentSendDestination("spotSend", params, signal);
			} catch (error) {
				rejectUnsent(error);
			}
		},
	});

	const isPending = isSendAssetPending || isSpotSendPending;
	const draftLocked = isPending || isCheckingDestination;
	const accountModeReady = isSupportedAccountAbstraction(accountAbstraction);
	const usesTradingAccount = isQuoteBalanceSharedWithPerps(accountAbstraction);
	const activeAccountType = usesTradingAccount ? "spot" : accountType;
	const draftRef = useRef<SendDraft>({ destination, amount, token: selectedToken, accountType: activeAccountType });
	draftRef.current = { destination, amount, token: selectedToken, accountType: activeAccountType };

	const availableSpotTokens = useMemo((): BalanceRow[] => {
		if (!accountModeReady || !accountDataReady || !spotBalances?.length) return [];
		return spotBalances
			.filter(isTokenSpotBalance)
			.filter((b) => {
				const available = getSpotTransferable(b);
				return available > 0;
			})
			.map((b) => ({
				asset: b.coin,
				type: "spot" as const,
				available: getSpotTransferableValue(b),
				transferable: getSpotTransferableValue(b),
				inOrder: b.hold,
				total: b.total,
				usdValue: b.coin === DEFAULT_QUOTE_TOKEN ? b.total : b.entryNtl,
				entryNtl: b.entryNtl,
			}));
	}, [accountDataReady, accountModeReady, spotBalances]);

	const tokenOptions = useMemo(() => {
		if (activeAccountType === "perp") {
			return [DEFAULT_QUOTE_TOKEN];
		}
		return availableSpotTokens.map((b) => b.asset);
	}, [activeAccountType, availableSpotTokens]);

	function getTokenDisplayName(tokenName: string) {
		return getToken(tokenName)?.displayName ?? tokenName;
	}

	const tokenInfo = getToken(selectedToken);
	const tokenId = tokenInfo ? formatTokenId(tokenInfo) : "";

	const decimals = getTokenTransferDecimals(tokenInfo);

	const selectedSpotBalance = spotBalances?.find((balance) => balance.coin === selectedToken);
	const availableBalanceExact =
		!accountModeReady || !accountDataReady
			? "0"
			: activeAccountType === "perp"
				? String(withdrawable)
				: getSpotTransferableValue(selectedSpotBalance);
	balanceExecutionRef.current = {
		available: availableBalanceExact,
		receivedAt: activeAccountType === "perp" ? perpStateReceivedAt : spotStateReceivedAt,
		tokenId,
		source: activeAccountType,
	};

	const isValidDestination = isFundsDestinationAddress(destination);
	const isSystemDestination = isHyperCoreSystemAddress(destination);
	function getDestinationError(): string | undefined {
		if (!destination) return undefined;
		if (!isValidDestination) return t`Enter a valid Ethereum address.`;
		if (isSystemDestination) return t(SYSTEM_ADDRESS_DESTINATION);
		return undefined;
	}
	const destinationError = getDestinationError();
	const isValidAmount = isAmountWithinBalance(amount, availableBalanceExact);
	const amountExceedsBalance = accountDataReady && exceedsBalance(amount, availableBalanceExact);
	const canSend =
		open &&
		sendAvailability.available &&
		accountModeReady &&
		accountDataReady &&
		hasWalletAccess &&
		isValidDestination &&
		!isSystemDestination &&
		isValidAmount &&
		!!tokenId &&
		!isPending &&
		!isCheckingDestination;
	const sendUnavailableNotice =
		(hasWalletAccess || walletSessionMode === "agent-only") &&
		(sendAvailability.reason === "agent-only-session" ||
			sendAvailability.reason === "geo-restricted" ||
			sendAvailability.reason === "geo-unresolved")
			? getFundsAvailabilityNotice(sendAvailability)
			: null;
	const reviewIsCurrent =
		review !== null &&
		review.destination === destination &&
		review.amount === amount &&
		review.token === selectedToken &&
		review.accountType === activeAccountType &&
		review.identityKey === submissionIdentityKey;

	function handleAccountTypeChange(value: string | null) {
		if (!value || usesTradingAccount || !accountDataReady || draftLocked) return;
		const v = value as AccountType;
		setAccountType(v);
		if (v === "perp") {
			setSelectedToken(DEFAULT_QUOTE_TOKEN);
		} else if (!availableSpotTokens.some((t) => t.asset === selectedToken)) {
			setSelectedToken(availableSpotTokens[0]?.asset ?? DEFAULT_QUOTE_TOKEN);
		}
		setAmount("");
	}

	function handleTokenChange(value: string | null) {
		if (!value || !accountDataReady || draftLocked) return;
		setSelectedToken(value);
		setAmount("");
	}

	function handleAmountChange(value: string) {
		if (!accountDataReady || draftLocked) return;
		setAmount(limitDecimalInput(value, decimals));
	}

	function handleMaxClick() {
		if (!accountDataReady || draftLocked) return;
		setAmount(floorToString(availableBalanceExact, decimals));
	}

	function getReviewConfirmLabel(): string {
		if (isPending && walletIntent === "external") return t`Confirm in wallet`;
		return review?.feeDue ? t`Send with Fee` : t`Send`;
	}

	function closeReview() {
		setReview(null);
		setReviewAcknowledged(false);
	}

	async function handleSendClick() {
		const deadline = startExchangeActionDeadline();
		if (!canSend || !address) return;
		const checked: SendDraft = { destination, amount, token: selectedToken, accountType: activeAccountType };
		const checkedIdentity = submissionIdentityRef.current;
		const checkedSession = liveSessionTokenRef.current;
		if (!checkedIdentity || !checkedSession) return;
		const destinationCheck = new AbortController();
		destinationCheckRef.current?.abort();
		destinationCheckRef.current = destinationCheck;
		setIsCheckingDestination(true);
		let verdict: ReturnType<typeof getSendDestinationVerdict>;
		try {
			verdict = getSendDestinationVerdict(
				await info.preTransferCheck({ user: destination, source: address }, destinationCheck.signal),
			);
		} catch {
			verdict = { kind: "unavailable" };
		} finally {
			if (destinationCheckRef.current === destinationCheck) {
				destinationCheckRef.current = null;
				setIsCheckingDestination(false);
			}
		}
		if (
			submissionIdentityRef.current !== checkedIdentity ||
			liveSessionTokenRef.current !== checkedSession ||
			!isSameSendDraft(draftRef.current, checked)
		) {
			return;
		}
		if (verdict.kind === "sanctioned") {
			toast.error(t`Unable to send funds to this address.`);
			return;
		}
		if (verdict.kind === "unavailable") {
			toast.error(t`Unable to check the destination address. Nothing was sent.`);
			return;
		}
		if (verdict.kind === "review") {
			setReviewAcknowledged(false);
			setReview({
				...checked,
				identity: checkedIdentity,
				identityKey: submissionIdentityKey,
				fee: verdict.fee,
				feeDue: verdict.feeDue,
				destinationHasSentTx: verdict.destinationHasSentTx,
			});
			return;
		}
		if (hasExchangeActionDeadlinePassed(deadline)) {
			toast.error(t`Unable to check the destination address. Nothing was sent.`);
			return;
		}
		await submitSend(UNREVIEWED_SEND_DESTINATION);
	}

	async function handleReviewConfirm() {
		if (!open || !reviewIsCurrent || !reviewAcknowledged || review?.identity !== submissionIdentityRef.current) return;
		await submitSend({ fee: review.fee, destinationHasSentTx: review.destinationHasSentTx });
	}

	async function submitSend(reviewedDestination: SendDestinationReview) {
		const submissionSession = liveSessionTokenRef.current;
		if (!canSend || !address || !submissionSession) return;

		const submissionIdentity = submissionIdentityRef.current;
		if (!submissionIdentity || submissionRef.current) return;
		const submissionSequence = ++submissionSequenceRef.current;
		const method = usesTradingAccount || activeAccountType === "perp" ? "sendAsset" : "spotSend";
		const dex = usesTradingAccount ? "spot" : "";
		const toast = accountOutcomeToast({ env, owner: clientKey }, { waitsForAccount: true });
		const submission: SendSubmission = {
			identity: submissionIdentity,
			sequence: submissionSequence,
			outcome: requestOutcome.begin(() => onOpenChange(false)),
			method,
			amount,
			destination,
			source: address,
			reviewedDestination,
			token: tokenId,
			sourceDex: method === "sendAsset" ? dex : undefined,
			destinationDex: method === "sendAsset" ? dex : undefined,
		};
		submissionRef.current = submission;
		const isCurrentSubmission = () =>
			submissionIdentityRef.current === submissionIdentity && submissionSequenceRef.current === submissionSequence;
		const draftAmount = amount;
		const draftToken = selectedToken;
		const sentToken = getTokenDisplayName(selectedToken);
		let failure: { error: unknown } | null = null;
		try {
			if (usesTradingAccount) {
				await sendAsset({
					destination,
					sourceDex: "spot",
					destinationDex: "spot",
					token: tokenId,
					amount,
				});
			} else if (activeAccountType === "perp") {
				await sendAsset({
					destination,
					sourceDex: "",
					destinationDex: "",
					token: tokenId,
					amount,
				});
			} else {
				await spotSend({
					destination,
					token: tokenId,
					amount,
				});
			}
		} catch (error) {
			failure = { error };
		}
		const settled = requestOutcome.settle(submission.outcome);
		const isCurrent = isCurrentSubmission();
		const reports = isCurrent || settled.reports;
		if (submissionRef.current === submission) submissionRef.current = null;
		if (!failure) {
			clearSendDraft(draftOwnerKey);
			if (reports) {
				toast.success(
					<OutcomeToastContent
						render={(translate, numberFormat) => {
							const sentAmount = numberFormat.formatDecimalString(toPlainDecimal(draftAmount));
							return translate(msg`Sent ${sentAmount} ${sentToken}`);
						}}
					/>,
				);
			}
		} else if (isAmbiguousExchangeActionError(failure.error)) {
			clearSendDraft(draftOwnerKey);
			if (reports) {
				toast.warning(<OutcomeToastContent render={(translate) => translate(msg`Send status unknown`)} />, {
					icon: <StatusGlyph glyph={STATUS_GLYPH_UNKNOWN} />,
					description: (
						<OutcomeToastContent
							render={(translate) =>
								translate(msg`Check your balances and the Deposits & Withdrawals history before retrying.`)
							}
						/>
					),
					duration: Number.POSITIVE_INFINITY,
					closeButton: true,
				});
			}
		} else if (
			!settled.unmounted &&
			isUnsentFailure(failure.error) &&
			liveSessionTokenRef.current !== submissionSession
		) {
			return;
		} else if (reports) {
			saveSendDraft({
				ownerKey: draftOwnerKey,
				destination,
				amount: draftAmount,
				token: draftToken,
				accountType: activeAccountType,
			});
			const { error } = failure;
			toast.error(
				<OutcomeToastContent
					render={(translate, numberFormat) => getSendFailureText(error, translate, numberFormat)}
				/>,
			);
		}
		if (isCurrent || settled.closes) onOpenChange(false);
	}

	const accountTypeOptions = !accountModeReady
		? []
		: usesTradingAccount
			? [{ value: "spot", label: t`Trading Account` }]
			: [
					{ value: "perp", label: t`Perps Account` },
					{ value: "spot", label: t`Spot Account` },
				];

	const tokenSelectOptions = tokenOptions.map((tokenName) => ({
		value: tokenName,
		label: getTokenDisplayName(tokenName),
	}));

	const reviewFee = review ? formatDecimalString(review.fee) : "";

	return (
		<PendingActionModal open={open} onOpenChange={onOpenChange} isPending={isPending}>
			<ModalHeader>
				<ModalTitle>{t`Send Tokens`}</ModalTitle>
				<ModalDescription>{t`Send to another Hyperliquid account. To receive USDC on Arbitrum, use Withdraw.`}</ModalDescription>
			</ModalHeader>

			<ModalContent>
				{reviewIsCurrent && review ? (
					<div className="space-y-4">
						<div className="space-y-2 text-xs">
							<div className="flex items-start justify-between gap-3">
								<span className="shrink-0 text-fg-muted">{t`Destination address`}</span>
								<span className="min-w-0 break-all text-end font-mono">{review.destination}</span>
							</div>
							<div className="flex items-center justify-between gap-3">
								<span className="text-fg-muted">{t`Amount`}</span>
								<span className="tabular-nums">
									{formatDecimalString(review.amount)} {getTokenDisplayName(review.token)}
								</span>
							</div>
						</div>
						{review.feeDue && (
							<div className="flex items-start gap-2 rounded-16 border border-stroke-info-weak bg-info-soft p-2.5 text-xs text-info">
								<InfoIcon className="mt-0.5 size-3.5 shrink-0 text-icon-info" />
								<span className="flex-1">
									{t`This transfer will incur a one-time fee of ${reviewFee} in a USD stablecoin to activate the destination account.`}
								</span>
							</div>
						)}
						{!review.destinationHasSentTx && (
							<div className="flex items-start gap-2 rounded-16 border border-stroke-warning-weak bg-warning-soft p-2.5 text-xs text-warning">
								<WarningCircleIcon className="mt-0.5 size-3.5 shrink-0 text-icon-warning" />
								<span className="flex-1">
									{t`The destination address has never sent a transaction on Hyperliquid. Do not use Send to transfer to an exchange or another platform that does not support the Hyperliquid blockchain, or your funds will be lost. To move USDC to Arbitrum, use Withdraw instead.`}
								</span>
							</div>
						)}
						<Checkbox
							size="lg"
							checked={reviewAcknowledged}
							onCheckedChange={setReviewAcknowledged}
							disabled={isPending}
							label={
								<span className="text-fg-muted">
									{t`I am sending assets on the Hyperliquid blockchain, not withdrawing to another chain. Assets sent to a platform that does not support Hyperliquid will be lost.`}
								</span>
							}
						/>
						<div className="flex gap-2">
							<Button variant="outline" intent="neutral" onClick={closeReview} disabled={isPending} className="flex-1">
								{t`Back`}
							</Button>
							<Button
								variant="filled"
								intent="neutral"
								onClick={handleReviewConfirm}
								disabled={!canSend || !reviewAcknowledged}
								className="flex-1"
							>
								{getReviewConfirmLabel()}
							</Button>
						</div>
					</div>
				) : (
					<div className="space-y-4">
						<div className="flex items-center justify-between gap-3 text-sm">
							<span className="shrink-0 text-fg-muted">{t`Network`}</span>
							<span className="text-end">Hyperliquid (HyperCore)</span>
						</div>
						{!hasWalletAccess && !isResolving && walletSessionMode !== "agent-only" && (
							<div className="flex items-center gap-2 rounded-8 border border-stroke-warning-weak bg-warning-soft p-2.5 text-xs text-warning">
								<WarningCircleIcon className="size-3.5 shrink-0" />
								<span className="flex-1">{t`Connect your wallet to send funds.`}</span>
							</div>
						)}
						{hasWalletAccess && getAccountModeAvailability(accountAbstraction) === "unsupported" ? (
							<p className="text-xs text-fg-muted">{t`Select a supported account mode before moving funds.`}</p>
						) : null}
						{sendUnavailableNotice && (
							<div className="flex items-center gap-2 rounded-16 border border-stroke-warning-weak bg-warning-soft p-2.5 text-xs text-warning">
								<WarningCircleIcon className="size-3.5 shrink-0 text-icon-warning" />
								<span className="flex-1">{sendUnavailableNotice}</span>
							</div>
						)}
						<TextInput
							placeholder={t`Destination address`}
							aria-label={t`Destination address`}
							value={destination}
							onChange={(e: ChangeEvent<HTMLInputElement>) => {
								if (!draftLocked) setDestination(e.target.value);
							}}
							dir="auto"
							autoCapitalize="none"
							autoComplete="off"
							spellCheck={false}
							error={destinationError}
							disabled={draftLocked || !accountModeReady || !accountDataReady}
							mobileSafe
							className="max-[1000px]:min-h-11"
						/>

						<div className="flex gap-2">
							<Select
								value={accountModeReady ? activeAccountType : ""}
								onValueChange={handleAccountTypeChange}
								options={accountTypeOptions}
								triggerAriaLabel={t`Account`}
								disabled={!accountModeReady || !accountDataReady || usesTradingAccount || draftLocked}
								className="flex-1"
							/>

							<Select
								value={accountModeReady ? selectedToken : ""}
								onValueChange={handleTokenChange}
								options={tokenSelectOptions}
								triggerAriaLabel={t`Asset`}
								disabled={draftLocked || !accountModeReady || !accountDataReady}
								className="flex-1"
							/>
						</div>

						<NumberInput
							label={t`Amount`}
							labelValue={
								<>
									{t`Available`}:{" "}
									<span className="underline decoration-dashed underline-offset-2 decoration-fg-muted/50">
										{accountModeReady && accountDataReady
											? `${formatDecimalString(floorToString(availableBalanceExact, decimals))} ${getTokenDisplayName(selectedToken)}`
											: "—"}
									</span>
								</>
							}
							onLabelValueClick={handleMaxClick}
							aria-describedby={amountExceedsBalance ? amountErrorId : undefined}
							placeholder="0.00"
							value={amount}
							onChange={(e: ChangeEvent<HTMLInputElement>) => handleAmountChange(e.target.value)}
							disabled={draftLocked || !accountModeReady || !accountDataReady}
							mobileSafe
							className={cn(
								"w-full tabular-nums max-[1000px]:h-11",
								amountExceedsBalance && "border-stroke-error-strong focus:border-stroke-error-strong",
							)}
						/>
						{amountExceedsBalance ? (
							<span id={amountErrorId} hidden>
								{t`Insufficient balance`}
							</span>
						) : null}

						<Button variant="filled" intent="neutral" onClick={handleSendClick} disabled={!canSend} className="w-full">
							<PaperPlaneTiltIcon className="me-2 size-3.5" />
							{isPending && walletIntent === "external" ? t`Confirm in wallet` : t`Send`}
						</Button>
					</div>
				)}
			</ModalContent>
		</PendingActionModal>
	);
}
