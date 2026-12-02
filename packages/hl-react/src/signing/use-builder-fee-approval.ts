import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { useExchange } from "../hooks/useExchange";
import { BuilderFeeApprovalInProgressError } from "../internal/exchange/builder-fee-approval-errors";
import { submitBuilderFeeIfNeeded } from "../internal/exchange/builder-fee-approval-lock";
import {
	ExchangeRequestInvalidatedError,
	type ExchangeSigningDeadlineSlot,
	startExchangeActionDeadline,
} from "../internal/exchange/request-scheduler";
import { useHyperliquid } from "../provider";
import { infoKey } from "../query/info";
import { convertFeeToPercentageString } from "./agent-utils";
import { useHyperliquidOwnerSigner } from "./owner-signer-provider";
import type { RegistrationStatus } from "./types";
import { AgentStatusError } from "./use-agent-status";
import { useTradingStatus } from "./use-trading-status";
import { withWalletApprovalTimeout } from "./wallet-approval-timeout";

const WALLET_CHANGED_MESSAGE = "Wallet changed during builder fee approval";

export interface UseBuilderFeeApprovalResult {
	/** `deadline` is the explicit authorization's (ADR 0053); without it the approval starts its own. */
	approve: (deadline?: ExchangeSigningDeadlineSlot) => Promise<void>;
	status: RegistrationStatus;
	error: Error | null;
	reset: () => void;
}

export function useBuilderFeeApproval(): UseBuilderFeeApprovalResult {
	const { builderConfig, clientKey, env, exchangeSession, info } = useHyperliquid();
	const queryClient = useQueryClient();
	const builderRef = useRef(builderConfig);
	builderRef.current = builderConfig;
	const ownerSigner = useHyperliquidOwnerSigner();
	const address = clientKey === "disconnected" ? undefined : (clientKey as Address);
	const addressRef = useRef(address);
	addressRef.current = address;
	const [isAwaitingWallet, setIsAwaitingWallet] = useState(false);
	const mountedRef = useRef(true);
	const agentStatus = useTradingStatus();
	const approveBuilderFee = useExchange("approveBuilderFee", { retry: false });

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	function setAwaitingWallet(value: boolean) {
		if (mountedRef.current) setIsAwaitingWallet(value);
	}

	function assertSameWallet(startAddress: Address) {
		ownerSigner?.assertCurrent();
		if (addressRef.current?.toLowerCase() !== startAddress.toLowerCase()) {
			throw new Error(WALLET_CHANGED_MESSAGE);
		}
		if (
			!exchangeSession.active ||
			builderRef.current?.b?.toLowerCase() !== builderConfig?.b?.toLowerCase() ||
			builderRef.current?.f !== builderConfig?.f
		) {
			throw new ExchangeRequestInvalidatedError();
		}
	}

	function walletChangedAfterSubmission(error: unknown): unknown {
		if (error instanceof ExchangeRequestInvalidatedError) return new Error(WALLET_CHANGED_MESSAGE, { cause: error });
		return error;
	}

	function assertSameWalletAfterSubmission(startAddress: Address) {
		try {
			assertSameWallet(startAddress);
		} catch (error) {
			throw walletChangedAfterSubmission(error);
		}
	}

	async function confirmAfterSubmission() {
		try {
			return await agentStatus.refetchBuilderFee();
		} catch (error) {
			throw walletChangedAfterSubmission(error);
		}
	}

	const approval = useMutation({
		mutationKey: ["hl", "builderFeeApproval", address],
		networkMode: "always",
		retry: false,
		mutationFn: async (deadline: ExchangeSigningDeadlineSlot): Promise<void> => {
			if (deadline.startedOffline) throw new AgentStatusError("network");
			const startAddress = address;
			if (!startAddress) throw new Error("No wallet connected");
			assertSameWallet(startAddress);

			const requirements = await agentStatus.refetchBuilderFee();
			assertSameWallet(startAddress);
			if (!requirements.needsBuilderFee) return;
			if (!builderConfig?.b || builderConfig.f === undefined)
				throw new Error("Builder fee configuration is unavailable");
			const approveAndConfirm = async (onWalletTimeout: (error: Error) => void) => {
				const result = await submitBuilderFeeIfNeeded(
					{
						env,
						owner: startAddress,
						builder: builderConfig,
						info,
						deadline,
						assertCurrent: () => assertSameWallet(startAddress),
					},
					async () => {
						setAwaitingWallet(true);
						const submission = approveBuilderFee.mutateAsync({
							builder: builderConfig.b,
							maxFeeRate: convertFeeToPercentageString(builderConfig.f),
						});
						// The visible timeout leaves the shared attempt pending until the SDK settles.
						void withWalletApprovalTimeout(submission, {
							onTimeout: () => onWalletTimeout(new BuilderFeeApprovalInProgressError()),
						})
							.catch(() => undefined)
							.finally(() => setAwaitingWallet(false));
						await submission;
					},
				);
				if (result.allowance !== undefined) {
					const checkOwner = result.submitted ? assertSameWalletAfterSubmission : assertSameWallet;
					const key = infoKey("maxBuilderFee", { user: startAddress, builder: builderConfig.b }, env);
					checkOwner(startAddress);
					await queryClient.cancelQueries({ queryKey: key, exact: true });
					checkOwner(startAddress);
					queryClient.setQueryData(key, result.allowance);
					return;
				}
				assertSameWalletAfterSubmission(startAddress);
				const confirmed = await confirmAfterSubmission();
				assertSameWalletAfterSubmission(startAddress);
				if (confirmed.needsBuilderFee) throw new Error("Builder fee approval could not be confirmed");
			};

			return new Promise<void>((resolve, reject) => {
				approveAndConfirm(reject).then(resolve, reject);
			});
		},
	});

	let status: RegistrationStatus = "idle";
	if (approval.isError) status = "error";
	else if (approval.isPending) status = isAwaitingWallet ? "approving_fee" : "verifying";

	function reset() {
		approval.reset();
		setIsAwaitingWallet(false);
	}

	return {
		approve: (deadline = startExchangeActionDeadline()) => approval.mutateAsync(deadline),
		status,
		error: approval.error,
		reset,
	};
}
