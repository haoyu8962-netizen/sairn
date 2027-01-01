import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { ExchangeRequestInvalidatedError } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { ModalContent, ModalDescription, ModalHeader, ModalTitle, Select } from "@sairn/ui";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { StatusGlyph } from "@/components/brand/status-glyph";
import { accountOutcomeToast } from "@/components/funds-action/account-outcome-toast";
import { OutcomeToastContent } from "@/components/funds-action/outcome-toast-content";
import { PendingActionModal } from "@/components/trade/components/pending-action-modal";
import { TradingActionButton } from "@/components/trade/components/trading-action-button";
import { InfoRow, InfoRowGroup } from "@/components/ui/info-row";
import { NumberInput } from "@/components/ui/number-input";
import { FUNDS_OUTCOME_TOAST_DURATION_MS } from "@/config/time";
import {
	type EarnAssetRow,
	type EarnFullPosition,
	type EarnMinimumIssue,
	type EarnOperation,
	type EarnSnapshot,
	findEarnPositionRow,
	getEarnFullPosition,
	getEarnMaxAmount,
	getEarnMinimumIssue,
	getEarnOperationRows,
	toEarnProtocolAmount,
	validateEarnAmount,
} from "@/domain/earn";
import {
	type EarnSubmissionRequest,
	EarnSubmissionStaleError,
	getEarnProtocolAmount,
	verifyEarnSubmissionAtBoundary,
	verifyFreshEarnSubmission,
} from "@/domain/earn-submission";
import { assertFreshFundsAmount, FundsExecutionError } from "@/domain/trade/funds-execution-guard";
import type { EarnData } from "@/hooks/earn/use-earn-data";
import {
	AccountAbstractionExecutionError,
	useAccountAbstractionPreExecutionGuard,
} from "@/hooks/trade/use-account-abstraction-guard";
import { FundsActionGeoExecutionError, useFundsActionAvailability } from "@/hooks/trade/use-funds-action-availability";
import { type FundsRequestAttempt, useFundsRequestOutcome } from "@/hooks/trade/use-funds-request-outcome";
import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useIsMobile } from "@/hooks/use-mobile";
import { useHeldWhileResolving } from "@/hooks/wallet/use-held-while-resolving";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { STATUS_GLYPH_UNKNOWN } from "@/lib/brand/status-glyph.gen";
import { cn } from "@/lib/cn";
import { formatExchangeActionError, isAmbiguousExchangeActionError } from "@/lib/errors/format";
import { type NumberFormatters, useNumberFormat } from "@/lib/format";
import { type ExchangeParams, useExchange, useHyperliquid } from "@/lib/hyperliquid";
import { formatBalanceAmount, formatDebtAmount } from "@/lib/trade/balance-format";
import {
	FundsActionFeedbackCause,
	formatFundsActionFeedback,
	fundsActionFeedbackCause,
} from "@/lib/trade/funds-action-feedback";
import { limitDecimalInput } from "@/lib/trade/numbers";

interface Props {
	open: boolean;
	sessionId: number;
	operation: EarnOperation;
	initialToken: number | null;
	data: EarnData;
	onOpenChange: (open: boolean) => void;
}

const VISIBLE_RESTRICTIONS = new Set(["agent-only-session", "geo-restricted"]);
const MINIMUM_SUPPLY_EXCHANGE_ERROR = /minimum amount supplied is \$1/i;

interface EarnSubmission {
	identity: object;
	sequence: number;
	outcome: FundsRequestAttempt;
	request: EarnSubmissionRequest;
	enqueued: boolean;
	verified: { at: number; snapshot: EarnSnapshot } | null;
}

export function EarnActionModal({ open, sessionId, operation, initialToken, data, onOpenChange }: Props) {
	return (
		<EarnActionModalBody
			key={sessionId}
			open={open}
			sessionId={sessionId}
			operation={operation}
			initialToken={initialToken}
			data={data}
			onOpenChange={onOpenChange}
		/>
	);
}

function EarnActionModalBody({ open, operation, initialToken, data, onOpenChange }: Props) {
	const { t } = useLingui();
	const { formatDecimalString } = useNumberFormat();
	const translate = (descriptor: MessageDescriptor) => t(descriptor);
	const isMobile = useIsMobile();
	const { hasWalletAccess, walletAddress } = useWalletSession();
	const { clientKey, env, exchangeLifecycle, sessionMode } = useHyperliquid();
	const snapshot = data.snapshot;
	const rows = snapshot ? getEarnOperationRows(operation, snapshot) : [];
	const [selectedToken, setSelectedToken] = useState<number | null>(initialToken ?? rows[0]?.token ?? null);
	const [amount, setAmount] = useState("");
	const [fullIntent, setFullIntent] = useState<EarnFullIntent | null>(null);
	const amountErrorId = useId();
	const [openedPosition, setOpenedPosition] = useState<EarnPositionBaseline | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const dataRef = useRef(data);
	dataRef.current = data;
	const submissionSequenceRef = useRef(0);
	const submissionIdentityRef = useRef<object | null>(null);
	const submissionRef = useRef<EarnSubmission | null>(null);

	const identityKey = [
		env,
		clientKey.toLowerCase(),
		sessionMode,
		data.ownerAddress?.toLowerCase() ?? "disconnected",
		walletAddress?.toLowerCase() ?? "no-wallet",
		data.accountAbstraction,
	].join(":");
	const fundsSessionHeld = useFundsSessionHold();
	const requestOutcome = useFundsRequestOutcome(
		`${env}:${useHeldWhileResolving(clientKey.toLowerCase(), fundsSessionHeld)}`,
	);
	const draftOwnerAddress = [clientKey.toLowerCase(), data.ownerAddress?.toLowerCase() ?? "disconnected"].join(":");
	const draftOwnerKey = `${env}:${useHeldWhileResolving(draftOwnerAddress, fundsSessionHeld)}`;
	const [draftOwner, setDraftOwner] = useState(draftOwnerKey);
	if (draftOwner !== draftOwnerKey) {
		setDraftOwner(draftOwnerKey);
		setAmount("");
		setFullIntent(null);
		setOpenedPosition(null);
	}
	useLayoutEffect(() => {
		const identity = { exchangeLifecycle, key: identityKey };
		submissionIdentityRef.current = identity;
		return () => {
			if (submissionIdentityRef.current === identity) submissionIdentityRef.current = null;
			if (submissionRef.current?.identity === identity) submissionRef.current = null;
			submissionSequenceRef.current += 1;
		};
	}, [exchangeLifecycle, identityKey]);

	const fundsAvailability = useFundsActionAvailability({
		accountDataReady: data.accountStatus === "ready",
		accountAbstraction: data.accountAbstraction,
		fundsActionsEnabled: true,
		hasWalletAccess,
		internalTransfersEnabled: true,
	});
	const availability = fundsAvailability.withdrawal;
	const assertAccountAbstraction = useAccountAbstractionPreExecutionGuard(data.accountAbstraction, data.ownerAddress);

	const row = rows.find((candidate) => candidate.token === selectedToken) ?? null;
	const positionRow =
		snapshot && selectedToken !== null ? findEarnPositionRow(operation, snapshot, selectedToken) : null;
	const accountReady = data.accountStatus === "ready";
	const dataReady = accountReady && data.publicStatus === "ready";
	if (positionRow && accountReady && openedPosition?.token !== positionRow.token) {
		setOpenedPosition(createPositionBaseline(positionRow));
	}
	const positionChanged = Boolean(
		positionRow && accountReady && openedPosition && hasPositionChanged(openedPosition, positionRow),
	);
	const spotAvailable = row ? getSpotAvailable(data, row.token) : null;
	const maxAmount =
		snapshot && row && dataReady
			? getEarnMaxAmount({ operation, row, summary: snapshot.summary, spotAvailable })
			: null;
	const currentFull =
		snapshot && positionRow && dataReady
			? getEarnFullPosition({
					operation,
					row: positionRow,
					summary: snapshot.summary,
					spotAvailable: getSpotAvailable(data, positionRow.token),
				})
			: null;
	const fullIntentStatus = getFullIntentStatus(fullIntent, {
		ownerKey: draftOwnerKey,
		operation,
		token: selectedToken,
		verifiable: Boolean(snapshot && dataReady),
		current: currentFull,
	});
	if (fullIntentStatus === "lost" && fullIntent && !fullIntent.invalidated) {
		setFullIntent({ ...fullIntent, invalidated: true });
	}
	const fullPosition = fullIntentStatus === "valid" ? currentFull : null;
	const validation = row ? validateEarnAmount(amount, maxAmount, row.weiDecimals) : "unavailable";
	const minimumIssue =
		row && validation === "valid" && !fullIntent ? getEarnMinimumIssue(operation, row, amount) : null;
	const { mutateAsync: borrowLend, isPending } = useExchange("borrowLend", {
		onRequestStart: () => requestOutcome.markStarted(submissionRef.current?.outcome),
		executionGuard: assertCurrentSubmission,
		preExecutionGuard: verifyInsideFundsLock,
	});
	const pending = isSubmitting || isPending;
	const reviewable = open && !pending;
	const canSubmit =
		open &&
		dataReady &&
		availability.available &&
		!data.portfolioMargin &&
		validation === "valid" &&
		minimumIssue === null &&
		(fullIntentStatus === "none" || fullIntentStatus === "valid") &&
		!pending;
	const visibleRestriction =
		availability.reason && VISIBLE_RESTRICTIONS.has(availability.reason) ? availability.unavailableReason : null;

	function getMatchingSubmission(params: ExchangeParams<"borrowLend">): EarnSubmission {
		const submission = submissionRef.current;
		if (
			!submission ||
			!exchangeLifecycle.active ||
			submission.identity !== submissionIdentityRef.current ||
			submission.sequence !== submissionSequenceRef.current ||
			params.operation !== submission.request.operation ||
			params.token !== submission.request.token ||
			params.amount !== getEarnProtocolAmount(submission.request)
		) {
			throw new ExchangeRequestInvalidatedError();
		}
		return submission;
	}

	function assertCurrentSubmission(params: ExchangeParams<"borrowLend">) {
		const submission = getMatchingSubmission(params);
		if (!submission.enqueued) {
			submission.enqueued = true;
			return;
		}
		if (!submission.verified) throw new ExchangeRequestInvalidatedError();
		const latest = dataRef.current;
		verifyEarnSubmissionAtBoundary({
			request: submission.request,
			verifiedAt: submission.verified.at,
			now: Date.now(),
			verifiedSnapshot: submission.verified.snapshot,
			latestSnapshot: latest.snapshot,
			accountReady: latest.accountStatus === "ready" && latest.publicStatus === "ready",
			portfolioMargin: latest.portfolioMargin,
			spotAvailable: getSpotAvailable(latest, submission.request.token),
		});
	}

	async function verifyInsideFundsLock(params: ExchangeParams<"borrowLend">, signal: AbortSignal) {
		const submission = getMatchingSubmission(params);
		const snapshot = await verifyFreshState(submission.request, signal);
		if (getMatchingSubmission(params) !== submission) throw new ExchangeRequestInvalidatedError();
		submission.verified = { at: Date.now(), snapshot };
	}

	async function assertCurrentAccountMode(signal: AbortSignal) {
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
			await fundsAvailability.assertFreshGeoAllowed(signal);
		} catch (error) {
			if (signal.aborted) throw signal.reason ?? error;
			if (error instanceof FundsActionGeoExecutionError) {
				throw fundsActionFeedbackCause(error.reason === "restricted" ? "geo-restricted" : "geo-unavailable");
			}
			throw error;
		}
	}

	async function verifyFreshState(request: EarnSubmissionRequest, signal: AbortSignal): Promise<EarnSnapshot> {
		const [, , fresh] = await Promise.all([
			assertCurrentAccountMode(signal),
			assertCurrentGeo(signal),
			dataRef.current.fetchFreshState(signal),
		]);
		signal.throwIfAborted();
		const latest = dataRef.current;
		if (!fresh) throw fundsActionFeedbackCause("balance-unavailable");
		if (request.operation === "supply" || request.operation === "repay") {
			try {
				assertFreshFundsAmount(request.amount, getSpotAvailable(latest, request.token), latest.spotStateReceivedAt);
			} catch (error) {
				if (!(error instanceof FundsExecutionError)) throw error;
				throw fundsActionFeedbackCause(error.reason === "balance-changed" ? "balance-changed" : "balance-unavailable");
			}
		}
		return verifyFreshEarnSubmission({
			request,
			reserves: fresh.reserves,
			userState: fresh.userState,
			inputs: latest.snapshotInputs,
			spotAvailable: getSpotAvailable(latest, request.token),
		}).snapshot;
	}

	async function handleSubmit() {
		if (!canSubmit || !row || maxAmount === null || submissionRef.current) return;
		const identity = submissionIdentityRef.current;
		if (!identity) return;
		const sequence = ++submissionSequenceRef.current;
		const request: EarnSubmissionRequest = {
			operation,
			token: row.token,
			amount: toEarnProtocolAmount(amount),
			displayedMax: maxAmount,
			full: fullPosition,
		};
		const submission: EarnSubmission = {
			identity,
			sequence,
			outcome: requestOutcome.begin(() => onOpenChange(false)),
			request,
			enqueued: false,
			verified: null,
		};
		submissionRef.current = submission;
		const isCurrent = () => submissionIdentityRef.current === identity && submissionSequenceRef.current === sequence;
		const tokenLabel = row.displayName;
		const notices = accountOutcomeToast({ env, owner: clientKey }, { waitsForAccount: true });
		let failure: { error: unknown } | null = null;
		setIsSubmitting(true);
		try {
			await borrowLend({
				operation: request.operation,
				token: request.token,
				amount: getEarnProtocolAmount(request),
			});
		} catch (error) {
			failure = { error };
		}
		const settled = requestOutcome.settle(submission.outcome);
		const current = isCurrent();
		if (submissionRef.current === submission) submissionRef.current = null;
		setIsSubmitting(false);
		dataRef.current.retryAccount();
		dataRef.current.retryPublic();
		if (!current && !settled.reports) return;
		if (failure) reportFailure(failure.error, notices);
		else {
			notices.success(
				<OutcomeToastContent
					render={(translateMessage, numberFormat) =>
						translateMessage(
							getSuccessMessage(operation, tokenLabel, request.full ? null : numberFormat.formatNumber(request.amount)),
						)
					}
				/>,
				{ duration: FUNDS_OUTCOME_TOAST_DURATION_MS },
			);
		}
		if (current || settled.sameAccount) onOpenChange(false);
	}

	function reportFailure(error: unknown, notices: ReturnType<typeof accountOutcomeToast>) {
		if (isAmbiguousExchangeActionError(error)) {
			notices.warning(
				<OutcomeToastContent render={(translateMessage) => translateMessage(msg`Earn request status unknown`)} />,
				{
					icon: <StatusGlyph glyph={STATUS_GLYPH_UNKNOWN} />,
					description: (
						<OutcomeToastContent
							render={(translateMessage) => translateMessage(msg`Check Earn Action History before retrying.`)}
						/>
					),
					duration: Number.POSITIVE_INFINITY,
					closeButton: true,
				},
			);
			return;
		}
		notices.error(
			<OutcomeToastContent
				render={(translateMessage, numberFormat) => getFailureText(error, translateMessage, numberFormat)}
			/>,
		);
	}

	function handleTokenChange(value: string | null) {
		if (pending || value === null) return;
		setSelectedToken(Number(value));
		setOpenedPosition(null);
		setAmount("");
		setFullIntent(null);
	}

	function handleAmountChange(value: string) {
		if (!row) return;
		setAmount(limitDecimalInput(value, row.weiDecimals));
		setFullIntent(null);
	}

	function handleMaxClick() {
		if (pending || maxAmount === null || !row) return;
		setAmount(maxAmount);
		setFullIntent(
			currentFull
				? { ownerKey: draftOwnerKey, operation, token: row.token, principal: currentFull.principal, invalidated: false }
				: null,
		);
	}

	const title = getTitle(operation, row, translate);
	const description = getDescription(operation, row, translate);
	const tokenOptions = getTokenOptions(operation, rows, translate);
	const amountError = getAmountError(
		validation,
		minimumIssue,
		fullIntentStatus === "lost" && row !== null && reviewable,
		translate,
	);
	const submitLabel = getSubmitLabel(operation, translate);

	return (
		<PendingActionModal
			open={open}
			onOpenChange={onOpenChange}
			isPending={pending}
			presentation={isMobile ? "drawer" : "modal"}
		>
			<ModalHeader>
				<ModalTitle>{title}</ModalTitle>
				{description ? <ModalDescription>{description}</ModalDescription> : null}
			</ModalHeader>
			<ModalContent>
				<div className="space-y-4">
					{visibleRestriction ? (
						<div className="flex items-center gap-2 rounded-16 border border-stroke-info-weak bg-info-soft p-2.5 text-xs text-info">
							<WarningCircleIcon aria-hidden="true" className="size-3.5 shrink-0 text-icon-info" />
							<span className="flex-1">{visibleRestriction}</span>
						</div>
					) : null}
					<Select
						value={row ? String(row.token) : null}
						onValueChange={handleTokenChange}
						options={tokenOptions}
						disabled={pending || rows.length === 0}
						triggerAriaLabel={t`Asset`}
						className="w-full"
					/>
					<div className="space-y-1">
						<NumberInput
							label={operation === "repay" ? t`Amount to repay` : t`Amount`}
							labelValue={
								row && maxAmount !== null ? (
									<>
										{operation === "borrow" ? t`Estimated max` : t`Max`}:{" "}
										<bdi dir="ltr" className="underline decoration-dashed underline-offset-2 decoration-stroke-weak">
											{formatDecimalString(maxAmount)} {row.displayName}
										</bdi>
									</>
								) : null
							}
							onLabelValueClick={handleMaxClick}
							placeholder="0.00"
							value={amount}
							maxAllowedDecimals={row?.weiDecimals}
							onChange={(event) => handleAmountChange(event.target.value)}
							disabled={pending || !row}
							mobileSafe
							aria-invalid={amountError ? true : undefined}
							aria-describedby={amountError ? amountErrorId : undefined}
							className={cn(
								"w-full tabular-nums max-[1000px]:h-11",
								amountError && "border-stroke-error-strong focus:border-stroke-error-strong",
							)}
						/>
						{amountError ? (
							<p id={amountErrorId} role="alert" className="text-2xs text-error">
								{amountError}
							</p>
						) : null}
					</div>
					{row ? <EarnActionSummary operation={operation} row={row} maxAmount={maxAmount} /> : null}
					{row && fullPosition ? (
						<p className="px-2 text-2xs text-fg-muted">{translate(getFullPositionNote(operation, row.displayName))}</p>
					) : null}
					<div aria-live="polite">
						{positionChanged && reviewable ? (
							<p className="rounded-16 border border-stroke-info-weak bg-info-soft p-2.5 text-xs text-info">
								{t`Your position changed since you opened this dialog. Review the amounts before confirming.`}
							</p>
						) : null}
					</div>
					<TradingActionButton
						requiresBuilderFee={false}
						requireReadyConfirmation
						onClick={handleSubmit}
						disabled={!canSubmit}
						className="w-full"
						containerClassName="w-full items-stretch"
					>
						{submitLabel}
					</TradingActionButton>
				</div>
			</ModalContent>
		</PendingActionModal>
	);
}

interface SummaryProps {
	operation: EarnOperation;
	row: EarnAssetRow;
	maxAmount: string | null;
}

function EarnActionSummary({ operation, row, maxAmount }: SummaryProps) {
	const { t } = useLingui();
	const numberFormat = useNumberFormat();
	if (operation === "repay") {
		return (
			<InfoRowGroup>
				<InfoRow
					label={t`Total Borrowed`}
					value={formatAssetAmount(row.borrowed, row, formatDebtAmount, numberFormat)}
				/>
			</InfoRowGroup>
		);
	}
	if (operation === "borrow") {
		if (maxAmount === null) return null;
		return (
			<p className="px-2 text-2xs text-fg-muted">
				{t`Estimated from your collateral and the pool's available liquidity. Hyperliquid also applies account and global borrow caps, which this terminal cannot read, so a borrow within this amount can still be rejected.`}
			</p>
		);
	}
	if (operation === "withdraw") {
		return (
			<div className="space-y-1.5">
				<InfoRowGroup>
					<InfoRow
						label={t`Total Supplied`}
						value={formatAssetAmount(row.supplied, row, formatBalanceAmount, numberFormat)}
					/>
					<InfoRow
						label={t`Available to Withdraw`}
						value={maxAmount === null ? "-" : formatAssetAmount(maxAmount, row, formatBalanceAmount, numberFormat)}
					/>
				</InfoRowGroup>
				{row.isCollateral ? (
					<p className="px-2 text-2xs text-fg-muted">{t`Repay borrows to withdraw collateral.`}</p>
				) : null}
			</div>
		);
	}
	return null;
}

function formatAssetAmount(
	value: string,
	row: EarnAssetRow,
	formatAmount: typeof formatBalanceAmount,
	numberFormat: NumberFormatters,
) {
	return (
		<bdi dir="ltr">{formatAmount(value, { decimals: row.amountDecimals, symbol: row.displayName }, numberFormat)}</bdi>
	);
}

function getSpotAvailable(data: EarnData, token: number): string | null {
	if (data.accountStatus !== "ready") return null;
	return data.snapshotInputs.spotBalances.get(token)?.available ?? "0";
}

type Translate = (descriptor: MessageDescriptor) => string;

function getTitle(operation: EarnOperation, row: EarnAssetRow | null, translate: Translate) {
	if (operation === "supply")
		return row?.isCollateral ? translate(msg`Supply to Borrow`) : translate(msg`Supply to Earn`);
	if (operation === "withdraw") return translate(msg`Withdraw`);
	if (operation === "borrow") return translate(msg`Borrow`);
	return translate(msg`Repay`);
}

function getDescription(operation: EarnOperation, row: EarnAssetRow | null, translate: Translate) {
	if (operation === "borrow")
		return translate(msg`Borrow against your supplied collateral. To borrow, manually supply HYPE or BTC.`);
	if (operation === "repay" && row) {
		const token = row.displayName;
		return translate(msg`Repay borrows from your ${token} available balance.`);
	}
	return null;
}

function getSubmitLabel(operation: EarnOperation, translate: Translate) {
	if (operation === "supply") return translate(msg`Supply`);
	if (operation === "withdraw") return translate(msg`Withdraw`);
	if (operation === "borrow") return translate(msg`Borrow`);
	return translate(msg`Repay`);
}

function getTokenOptions(operation: EarnOperation, rows: readonly EarnAssetRow[], translate: Translate) {
	const toOption = (row: EarnAssetRow) => ({ value: String(row.token), label: row.displayName });
	if (operation !== "supply") return rows.map(toOption);
	const earning = rows.filter((row) => !row.isCollateral).map(toOption);
	const collateral = rows.filter((row) => row.isCollateral).map(toOption);
	return [
		...(earning.length > 0 ? [{ label: translate(msg`Supply to Earn`), options: earning }] : []),
		...(collateral.length > 0 ? [{ label: translate(msg`Supply to Borrow`), options: collateral }] : []),
	];
}

function getAmountError(
	validation: ReturnType<typeof validateEarnAmount>,
	minimumIssue: EarnMinimumIssue,
	fullIntentLost: boolean,
	translate: Translate,
): string | null {
	if (fullIntentLost) return translate(msg`This position changed. Use Max again or enter an amount.`);
	if (validation === "invalid") return translate(msg`Enter a valid amount`);
	if (validation === "exceedsMax") return translate(msg`Insufficient funds`);
	if (minimumIssue === "supplyBelowMinimum") return translate(msg`The minimum supply is $1.`);
	if (minimumIssue === "withdrawLeavesDust") {
		return translate(msg`Withdraw everything with Max, or leave at least $1 supplied.`);
	}
	return null;
}

function getFullPositionNote(operation: EarnOperation, token: string): MessageDescriptor {
	if (operation === "repay")
		return msg`Repays your entire ${token} borrow at the moment it executes, including accrued interest.`;
	return msg`Withdraws your entire ${token} supply at the moment it executes, including accrued interest.`;
}

interface EarnFullIntent {
	ownerKey: string;
	operation: EarnOperation;
	token: number;
	principal: string;
	invalidated: boolean;
}

type EarnFullIntentStatus = "none" | "valid" | "unverified" | "lost";

interface EarnFullIntentContext {
	ownerKey: string;
	operation: EarnOperation;
	token: number | null;
	verifiable: boolean;
	current: EarnFullPosition | null;
}

function getFullIntentStatus(intent: EarnFullIntent | null, context: EarnFullIntentContext): EarnFullIntentStatus {
	if (!intent) return "none";
	if (intent.invalidated) return "lost";
	if (!context.verifiable) return "unverified";
	const current = context.current;
	const matches =
		current !== null &&
		intent.ownerKey === context.ownerKey &&
		intent.operation === context.operation &&
		intent.token === context.token &&
		intent.principal === current.principal;
	return matches ? "valid" : "lost";
}

function getSuccessMessage(operation: EarnOperation, token: string, amount: string | null): MessageDescriptor {
	if (amount === null) {
		if (operation === "repay") return msg`Repaid entire ${token} borrow`;
		return msg`Withdrew entire ${token} supply`;
	}
	const quantity = isolate(`${amount} ${token}`);
	if (operation === "supply") return msg`Supplied ${quantity}`;
	if (operation === "withdraw") return msg`Withdrew ${quantity}`;
	if (operation === "borrow") return msg`Borrowed ${quantity}`;
	return msg`Repaid ${quantity}`;
}

function isolate(value: string): string {
	return `\u2068${value}\u2069`;
}

function getFailureText(error: unknown, translate: Translate, numberFormat: NumberFormatters): string {
	if (error instanceof FundsActionFeedbackCause) return formatFundsActionFeedback(error.code, translate);
	if (error instanceof EarnSubmissionStaleError) {
		return translate(msg`Earn balances changed before submission. Review the updated amounts and try again.`);
	}
	if (error instanceof Error && MINIMUM_SUPPLY_EXCHANGE_ERROR.test(error.message)) {
		return translate(
			msg`Hyperliquid requires at least $1 to stay supplied. Withdraw everything with Max, or leave at least $1.`,
		);
	}
	return formatExchangeActionError(error, translate(msg`Earn request failed`), translate, numberFormat);
}

interface EarnPositionBaseline {
	token: number;
	suppliedBasis: string;
	borrowedBasis: string;
}

function createPositionBaseline(row: EarnAssetRow): EarnPositionBaseline {
	return { token: row.token, suppliedBasis: row.suppliedBasis, borrowedBasis: row.borrowedBasis };
}

function hasPositionChanged(baseline: EarnPositionBaseline, row: EarnAssetRow): boolean {
	return (
		baseline.token === row.token &&
		(baseline.suppliedBasis !== row.suppliedBasis || baseline.borrowedBasis !== row.borrowedBasis)
	);
}
