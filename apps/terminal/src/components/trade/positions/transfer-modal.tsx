import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { ArrowsLeftRightIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { ExchangeRequestInvalidatedError } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { Button, ButtonIcon, ModalContent, ModalDescription, ModalHeader, ModalTitle } from "@sairn/ui";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { StatusGlyph } from "@/components/brand/status-glyph";
import { accountOutcomeToast } from "@/components/funds-action/account-outcome-toast";
import { OutcomeToastContent } from "@/components/funds-action/outcome-toast-content";
import { NumberInput } from "@/components/ui/number-input";
import { DEFAULT_QUOTE_TOKEN, USDC_TRANSFER_DECIMALS } from "@/config/app";
import { exceedsBalance, isAmountWithinBalance } from "@/domain/market";
import { getSpotBalance, getSpotTransferableValue, isQuoteBalanceSharedWithPerps } from "@/domain/trade/balances";
import { getFundsAvailabilityNotice } from "@/domain/trade/data-presentation";
import { assertFreshFundsAmount, FundsExecutionError } from "@/domain/trade/funds-execution-guard";
import {
	AccountAbstractionExecutionError,
	useAccountAbstractionPreExecutionGuard,
} from "@/hooks/trade/use-account-abstraction-guard";
import { isSupportedAccountAbstraction, useDefaultDexBalances } from "@/hooks/trade/use-account-balances";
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
import { useNumberFormat } from "@/lib/format";
import { type ExchangeParams, useExchange, useHyperliquid } from "@/lib/hyperliquid";
import {
	FundsActionFeedbackCause,
	formatFundsActionFeedback,
	fundsActionFeedbackCause,
} from "@/lib/trade/funds-action-feedback";
import { floorToString, limitDecimalInput, toPlainDecimal } from "@/lib/trade/numbers";
import { PendingActionModal } from "../components/pending-action-modal";

type TransferDirection = "toSpot" | "toPerp";

interface TransferSubmission {
	identity: object;
	sequence: number;
	outcome: FundsRequestAttempt;
	amount: string;
	toPerp: boolean;
}

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	initialDirection?: TransferDirection;
}

export function TransferModal({ open, onOpenChange, initialDirection = "toSpot" }: Props) {
	return (
		<TransferModalBody
			key={`${initialDirection}:${open ? "open" : "closed"}`}
			onOpenChange={onOpenChange}
			initialDirection={initialDirection}
			open={open}
		/>
	);
}

interface BodyProps {
	onOpenChange: (open: boolean) => void;
	initialDirection: TransferDirection;
	open: boolean;
}

function TransferModalBody({ onOpenChange, initialDirection, open }: BodyProps) {
	const { t } = useLingui();
	const amountErrorId = useId();
	const { formatDecimalString } = useNumberFormat();
	const submissionSequenceRef = useRef(0);
	const submissionIdentityRef = useRef<object | null>(null);
	const submissionRef = useRef<TransferSubmission | null>(null);
	const requestSubmissionsRef = useRef(new WeakMap<object, TransferSubmission>());
	const unsentFailuresRef = useRef(new WeakSet<object>());
	const [direction, setDirection] = useState<TransferDirection>(initialDirection);
	const [amount, setAmount] = useState("");

	const {
		address,
		hasWalletAccess,
		isResolving,
		sessionMode: walletSessionMode,
		walletAddress,
		walletIntent,
	} = useWalletSession();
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
	const accountModeReady = isSupportedAccountAbstraction(accountAbstraction);
	const { clientKey, env, exchangeLifecycle, sessionMode: exchangeSessionMode } = useHyperliquid();
	const toast = accountOutcomeToast({ env, owner: clientKey }, { waitsForAccount: true });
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
	const liveSessionTokenRef = useLiveSessionToken(liveSubmissionIdentityKey, isResolving);
	useLayoutEffect(() => {
		const identity = { exchangeLifecycle, key: submissionIdentityKey };
		submissionIdentityRef.current = identity;
		return () => {
			if (submissionIdentityRef.current === identity) submissionIdentityRef.current = null;
			if (submissionRef.current?.identity === identity) submissionRef.current = null;
			submissionSequenceRef.current += 1;
		};
	}, [exchangeLifecycle, submissionIdentityKey]);
	const fundsActionAvailability = useFundsActionAvailability({
		accountDataReady,
		accountAbstraction,
		fundsActionsEnabled: true,
		hasWalletAccess,
		internalTransfersEnabled: !isQuoteBalanceSharedWithPerps(accountAbstraction),
	});
	const accountDataReadyRef = useRef(accountDataReady);
	accountDataReadyRef.current = accountDataReady;
	const availableBalanceRef = useRef({ value: "0", receivedAt: undefined as number | undefined, direction });
	const assertAccountAbstraction = useAccountAbstractionPreExecutionGuard(accountAbstraction, walletAddress);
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
	function assertCurrentFundsAmount(amount: unknown, available: unknown, receivedAt: number | undefined) {
		try {
			assertFreshFundsAmount(amount, available, receivedAt);
		} catch (error) {
			if (!(error instanceof FundsExecutionError)) throw error;
			throw fundsActionFeedbackCause(error.reason === "balance-changed" ? "balance-changed" : "balance-unavailable");
		}
	}
	function assertCurrentTransferBalance(params: ExchangeParams<"usdClassTransfer">) {
		if (!accountDataReadyRef.current) throw fundsActionFeedbackCause("balance-unavailable");
		const current = availableBalanceRef.current;
		if (params.toPerp !== (current.direction === "toPerp")) {
			throw fundsActionFeedbackCause("balance-unavailable");
		}
		assertCurrentFundsAmount(params.amount, current.value, current.receivedAt);
	}
	function assertCurrentTransferSubmission(params: ExchangeParams<"usdClassTransfer">): void {
		const submission = submissionRef.current;
		const boundSubmission = requestSubmissionsRef.current.get(params);
		if (
			!submission ||
			!exchangeLifecycle.active ||
			submission.identity !== submissionIdentityRef.current ||
			submission.sequence !== submissionSequenceRef.current ||
			(boundSubmission && boundSubmission !== submission) ||
			submission.amount !== params.amount ||
			submission.toPerp !== params.toPerp
		) {
			throw new ExchangeRequestInvalidatedError();
		}
		requestSubmissionsRef.current.set(params, submission);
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
	const { mutateAsync: usdClassTransfer, isPending } = useExchange("usdClassTransfer", {
		onRequestStart: () => requestOutcome.markStarted(submissionRef.current?.outcome),
		executionGuard: (params) => {
			try {
				assertCurrentTransferSubmission(params);
				assertCurrentTransferBalance(params);
			} catch (error) {
				rejectUnsent(error);
			}
		},
		preExecutionGuard: async (params, signal) => {
			try {
				assertCurrentTransferBalance(params);
				await Promise.all([assertCurrentAccountAbstraction(signal), assertCurrentGeo(signal)]);
				signal.throwIfAborted();
				assertCurrentTransferBalance(params);
			} catch (error) {
				rejectUnsent(error);
			}
		},
	});

	const spotUsdcBal = getSpotBalance(spotBalances, DEFAULT_QUOTE_TOKEN);
	const internalTransfersDisabled = !fundsActionAvailability.internalTransfer.available;
	const internalTransfersDisabledReason = getFundsAvailabilityNotice(fundsActionAvailability.internalTransfer);
	const availableBalanceExact =
		accountModeReady && accountDataReady
			? direction === "toSpot"
				? String(withdrawable)
				: getSpotTransferableValue(spotUsdcBal)
			: "0";
	const amountExceedsBalance = accountDataReady && exceedsBalance(amount, availableBalanceExact);
	availableBalanceRef.current = {
		value: availableBalanceExact,
		receivedAt: direction === "toSpot" ? perpStateReceivedAt : spotStateReceivedAt,
		direction,
	};

	const isValidAmount =
		open &&
		fundsActionAvailability.internalTransfer.available &&
		isAmountWithinBalance(amount, availableBalanceExact) &&
		hasWalletAccess &&
		!!walletAddress;

	const fromLabel = direction === "toSpot" ? t`Perp` : t`Spot`;
	const toLabel = direction === "toSpot" ? t`Spot` : t`Perp`;

	function handleFlip() {
		if (internalTransfersDisabled || !accountDataReady || isPending) return;
		setDirection((prev) => (prev === "toSpot" ? "toPerp" : "toSpot"));
		setAmount("");
	}

	function notifyTransferFailure(error: unknown) {
		if (error instanceof FundsActionFeedbackCause) {
			toast.error(<OutcomeToastContent render={(translate) => formatFundsActionFeedback(error.code, translate)} />);
			return;
		}
		if (isAmbiguousExchangeActionError(error)) {
			toast.warning(<OutcomeToastContent render={(translate) => translate(msg`Transfer status unknown`)} />, {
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
			return;
		}
		toast.error(
			<OutcomeToastContent
				render={(translate, numberFormat) =>
					formatExchangeActionError(error, translate(msg`Transfer failed`), translate, numberFormat)
				}
			/>,
		);
	}

	async function handleTransfer() {
		if (!open || !isValidAmount || !accountDataReady || isPending || !walletAddress || internalTransfersDisabled)
			return;

		const submissionIdentity = submissionIdentityRef.current;
		const submissionSession = liveSessionTokenRef.current;
		if (!submissionIdentity || !submissionSession || submissionRef.current) return;
		const submissionSequence = ++submissionSequenceRef.current;
		const submission: TransferSubmission = {
			identity: submissionIdentity,
			sequence: submissionSequence,
			outcome: requestOutcome.begin(() => onOpenChange(false)),
			amount,
			toPerp: direction === "toPerp",
		};
		submissionRef.current = submission;
		const isCurrentSubmission = () =>
			submissionIdentityRef.current === submissionIdentity && submissionSequenceRef.current === submissionSequence;
		const transferSummary = (
			<OutcomeToastContent
				render={(translate, numberFormat) => (
					<span>
						<bdi dir="ltr">
							{numberFormat.formatDecimalString(toPlainDecimal(amount))} {DEFAULT_QUOTE_TOKEN}
						</bdi>{" "}
						· {translate(direction === "toSpot" ? msg`Perp` : msg`Spot`)} →{" "}
						{translate(direction === "toSpot" ? msg`Spot` : msg`Perp`)}
					</span>
				)}
			/>
		);
		let failure: { error: unknown } | null = null;
		try {
			await usdClassTransfer({ amount, toPerp: direction === "toPerp" });
		} catch (error) {
			failure = { error };
		}
		const settled = requestOutcome.settle(submission.outcome);
		const isCurrent = isCurrentSubmission();
		if (submissionRef.current === submission) submissionRef.current = null;
		const cancelledBeforeSending =
			failure !== null &&
			!settled.unmounted &&
			isUnsentFailure(failure.error) &&
			liveSessionTokenRef.current !== submissionSession;
		if (cancelledBeforeSending) return;
		if (isCurrent || settled.reports) {
			if (failure) notifyTransferFailure(failure.error);
			else {
				toast.success(<OutcomeToastContent render={(translate) => translate(msg`Transfer confirmed`)} />, {
					description: transferSummary,
				});
			}
		}
		if (isCurrent || settled.closes) onOpenChange(false);
	}

	function handleAmountChange(value: string) {
		setAmount(limitDecimalInput(value, USDC_TRANSFER_DECIMALS));
	}

	function handleMaxClick() {
		if (internalTransfersDisabled || !accountDataReady || isPending) return;
		setAmount(floorToString(availableBalanceExact, USDC_TRANSFER_DECIMALS));
	}

	return (
		<PendingActionModal open={open} onOpenChange={onOpenChange} isPending={isPending}>
			<ModalHeader>
				<ModalTitle>{t`Transfer USDC`}</ModalTitle>
				<ModalDescription>{t`Move USDC between your Perp and Spot accounts.`}</ModalDescription>
			</ModalHeader>

			<ModalContent>
				<div className="space-y-4">
					{!hasWalletAccess && !isResolving && walletSessionMode !== "agent-only" && (
						<div className="flex items-center gap-2 rounded-8 border border-stroke-warning-weak bg-warning-soft p-2.5 text-xs text-warning">
							<WarningCircleIcon className="size-3.5 shrink-0" />
							<span className="flex-1">{t`Connect your wallet to transfer funds.`}</span>
						</div>
					)}
					{internalTransfersDisabledReason && (
						<div className="flex items-center gap-2 rounded-8 border border-stroke-info-weak bg-info-soft p-2.5 text-xs text-info">
							<WarningCircleIcon className="size-3.5 shrink-0" />
							<span className="flex-1">{internalTransfersDisabledReason}</span>
						</div>
					)}

					{accountModeReady ? (
						<>
							<div className="flex items-center justify-center gap-3 py-2">
								<div className="flex flex-col items-center">
									<span
										className={cn(
											"bg-fill-weak text-xs px-2 py-1 font-medium",
											direction === "toSpot" ? "text-scope-perp" : "text-scope-spot",
										)}
									>
										{fromLabel}
									</span>
								</div>
								<ButtonIcon
									type="button"
									variant="ghost"
									intent="neutral"
									size="sm"
									onClick={handleFlip}
									aria-label={t`Flip transfer direction`}
									disabled={internalTransfersDisabled || isPending}
									className="text-fg-muted not-data-disabled:hover:text-action"
								>
									<ArrowsLeftRightIcon className="size-4" />
								</ButtonIcon>
								<div className="flex flex-col items-center">
									<span
										className={cn(
											"bg-fill-weak text-xs px-2 py-1 font-medium",
											direction === "toPerp" ? "text-scope-perp" : "text-scope-spot",
										)}
									>
										{toLabel}
									</span>
								</div>
							</div>

							<NumberInput
								label={t`Amount`}
								labelValue={
									<>
										{t`Available`}:{" "}
										<span className="underline decoration-dashed underline-offset-2 decoration-stroke-weak">
											{formatDecimalString(floorToString(availableBalanceExact, USDC_TRANSFER_DECIMALS))} USDC
										</span>
									</>
								}
								onLabelValueClick={handleMaxClick}
								aria-describedby={amountExceedsBalance ? amountErrorId : undefined}
								placeholder="0.00"
								value={amount}
								onChange={(e) => handleAmountChange(e.target.value)}
								disabled={internalTransfersDisabled || isPending}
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
						</>
					) : null}

					<Button
						variant="filled"
						intent="neutral"
						onClick={handleTransfer}
						disabled={!isValidAmount || isPending}
						className="w-full"
					>
						{isPending && walletIntent === "external" ? t`Confirm in wallet` : t`Transfer`}
					</Button>
				</div>
			</ModalContent>
		</PendingActionModal>
	);
}
