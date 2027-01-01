import type { ExchangeClient } from "@nktkas/hyperliquid";
import { type UseMutationResult, useMutation, useQueryClient } from "@tanstack/react-query";
import { assertExchange, WalletAccountMismatchError } from "../errors";
import { assertExchangeMutationAllowed, usePortfolioMarginActivationPolicy } from "../exchange-policy";
import { assertExchangeActionAcknowledged } from "../internal/exchange/action-acknowledgement";
import { requiresFundsActionLock, runWithFundsActionLock } from "../internal/exchange/funds-action-lock";
import { getExchangeLegalCapability, verifyLegalActionAllowed } from "../internal/exchange/legal-execution";
import {
	captureExchangeRequestGeneration,
	ExchangeRequestInvalidatedError,
	type ExchangeRequestStartGate,
	getExchangeRequestPriority,
	getExchangeStartDeadlineMs,
	scheduleExchangeRequest,
	unwrapExchangeSignerGuardError,
} from "../internal/exchange/request-scheduler";
import { type HyperliquidExchangeSessionLease, useHyperliquid } from "../provider";
import { getExchangeMethodConfig } from "../registries/exchange";
import {
	type AgentRegistrationExecutionLease,
	type AgentRegistrationPreExecutionGuard,
	captureAgentRegistrationExecutionLease,
	runPreExecutionGuard,
	startAgentRegistrationExecution,
} from "../signing/agent-registration-session";
import { type HyperliquidOwnerSigner, useHyperliquidOwnerSigner } from "../signing/owner-signer-provider";
import type { HyperliquidQueryError, MutationParameter } from "../types";
import type { ExchangeMethod, ExchangeParams, ExchangeResponse } from "../types/clients";
import { useHyperliquidClients } from "./useClients";

export type IsolatedManagementExchangeMethod = "topUpIsolatedOnlyMargin" | "updateIsolatedMargin" | "updateLeverage";

/** Runs before enqueue and again at the SDK boundary; keep it synchronous and read volatile state from refs. */
export type ExchangeExecutionGuard<M extends ExchangeMethod> = (params: ExchangeParams<M>) => void;

/**
 * Runs for user-signed methods, and for the trading-signed funds actions in
 * `TRADING_PRE_EXECUTION_GUARD_METHODS`, under the signing-session lock after queueing. Funds actions
 * run it inside the cross-tab funds lock, so it sees any funds action another tab completed first.
 * User-signed funds actions await legal verification afterward; trading-signed ones verify it before.
 * For `updateLeverage` it runs after queueing and the legal check but before the signing-session lock,
 * so that a slow answer never holds back the requests of another tab; the action can still wait for
 * that lock, the exchange's clock and the nonce afterwards, so check the age of what the guard learned in
 * signatureGuard.
 * Use executionGuard for final synchronous SDK-boundary checks. Honor the signal and do not call
 * another Exchange mutation or signing-session API from this guard.
 */
export type ExchangePreExecutionGuard<M extends ExchangeMethod> = (
	params: ExchangeParams<M>,
	signal: AbortSignal,
) => Promise<void>;

export type ExchangeMutationOptions<M extends ExchangeMethod> = MutationParameter<
	ExchangeResponse<M>,
	ExchangeParams<M>
> & {
	executionGuard?: ExchangeExecutionGuard<M>;
	preExecutionGuard?: ExchangePreExecutionGuard<M>;
	/**
	 * Runs right before the wallet call that signs this request, after every wait inside the SDK (the exchange's
	 * clock, the nonce lock), for conditions that must hold at the signature itself. Keep it synchronous; throwing
	 * stops the request with nothing signed.
	 */
	signatureGuard?: ExchangeExecutionGuard<M>;
	/**
	 * Called with the params given to `mutate` once every guard has passed, synchronously before the
	 * SDK call that signs and sends the request. Until it runs, nothing was sent; once it has, the
	 * request may have reached the exchange. A listener that throws does not affect the request.
	 */
	onRequestStart?: (params: ExchangeParams<M>) => void;
	/**
	 * Called with the params given to `mutate` right before the signed request is handed to the transport. Before it
	 * runs the exchange cannot have applied anything, whatever error the request ends with. `expires` says whether the
	 * exchange must refuse the request at most 15 seconds later; without it the request may be applied at any later time.
	 */
	onRequestSend?: (params: ExchangeParams<M>, request: { expires: boolean }) => void;
};

export type GuardedExchangeMutationOptions<M extends IsolatedManagementExchangeMethod> = Omit<
	ExchangeMutationOptions<M>,
	"executionGuard"
> & {
	executionGuard: ExchangeExecutionGuard<M>;
};

export interface ExchangeSigningIdentity {
	exchangeSession: HyperliquidExchangeSessionLease;
	ownerSigner: HyperliquidOwnerSigner | null;
	registrationLease: AgentRegistrationExecutionLease;
}

/** Same signer generation as the scheduler's request identity: session lease, owner binding, Agent key and epochs. */
export function isSameExchangeSigningIdentity(
	expected: ExchangeSigningIdentity,
	live: ExchangeSigningIdentity | null,
): boolean {
	return (
		live !== null &&
		live.exchangeSession === expected.exchangeSession &&
		live.ownerSigner === expected.ownerSigner &&
		live.registrationLease.epoch.epoch === expected.registrationLease.epoch.epoch &&
		live.registrationLease.agentPublicKey === expected.registrationLease.agentPublicKey &&
		live.registrationLease.activeOwner?.activationEpoch === expected.registrationLease.activeOwner?.activationEpoch
	);
}

type ExchangeMutationResult<M extends ExchangeMethod> = UseMutationResult<
	ExchangeResponse<M>,
	HyperliquidQueryError,
	ExchangeParams<M>
> & { captureSigningIdentity: () => ExchangeSigningIdentity | null };

const EXECUTION_GUARD_REQUIRED_MESSAGE = "An execution guard is required for isolated margin management";
const ASYNC_EXECUTION_GUARD_MESSAGE = "Execution guards must complete synchronously";
const PRE_EXECUTION_GUARD_USER_CLIENT_MESSAGE =
	"Pre-execution guards are supported only for user-signed methods, opted-in trading funds actions and updateLeverage";

// Trading-signed funds actions that may re-read account state inside the funds lock before signing.
const TRADING_PRE_EXECUTION_GUARD_METHODS: ReadonlySet<ExchangeMethod> = new Set([
	"agentSetAbstraction",
	"borrowLend",
	"vaultTransfer",
]);

/** Trading-signed, outside the funds lock, and available to Agent-only sessions, whose lease takes no guard. */
function runsGuardBeforeSessionLock(method: ExchangeMethod): boolean {
	return method === "updateLeverage";
}

function supportsTradingPreExecutionGuard(method: ExchangeMethod): boolean {
	return (
		runsGuardBeforeSessionLock(method) ||
		(TRADING_PRE_EXECUTION_GUARD_METHODS.has(method) && requiresFundsActionLock(method))
	);
}

function requiresExecutionGuard(method: ExchangeMethod): method is IsolatedManagementExchangeMethod {
	return method === "topUpIsolatedOnlyMargin" || method === "updateIsolatedMargin" || method === "updateLeverage";
}

/**
 * Before a request starts, an owner signer that is no longer current means the request was never sent:
 * the app's own error becomes the quiet "not sent" error that funds dialogs handle (ADR 0058).
 */
function assertOwnerSignerBeforeStart(ownerSigner: HyperliquidOwnerSigner | null): void {
	try {
		ownerSigner?.assertCurrent();
	} catch (error) {
		if (error instanceof ExchangeRequestInvalidatedError) throw error;
		throw new ExchangeRequestInvalidatedError("before-start", { cause: error });
	}
}

function assertExecutionAllowed<M extends ExchangeMethod>(
	method: M,
	params: ExchangeParams<M>,
	executionGuard: ExchangeExecutionGuard<M> | undefined,
): void {
	if (!executionGuard) {
		if (requiresExecutionGuard(method)) throw new Error(EXECUTION_GUARD_REQUIRED_MESSAGE);
		return;
	}
	const result = executionGuard(params) as unknown;
	if (result && (typeof result === "object" || typeof result === "function") && "then" in result) {
		void Promise.resolve(result).catch(() => {});
		throw new Error(ASYNC_EXECUTION_GUARD_MESSAGE);
	}
}

function notifyRequestStart<M extends ExchangeMethod>(
	listener: ((params: ExchangeParams<M>) => void) | undefined,
	params: ExchangeParams<M>,
): void {
	try {
		listener?.(params);
	} catch {
		// A presentation listener must never stop or alter a request that passed its guards.
	}
}

export function useExchange<M extends IsolatedManagementExchangeMethod>(
	method: M,
	options: GuardedExchangeMutationOptions<M>,
): ExchangeMutationResult<M>;
export function useExchange<M extends Exclude<ExchangeMethod, IsolatedManagementExchangeMethod>>(
	method: M,
	options?: ExchangeMutationOptions<M>,
): ExchangeMutationResult<M>;
export function useExchange<M extends ExchangeMethod>(
	method: M,
	options: ExchangeMutationOptions<M> = {},
): ExchangeMutationResult<M> {
	const { agentPublicKey, trading, user, userWalletMismatch } = useHyperliquidClients();
	const ownerSigner = useHyperliquidOwnerSigner();
	const { builderConfig, clientKey, enforceLegalActions, env, exchangeLifecycle, exchangeSession, info, sessionMode } =
		useHyperliquid();
	const queryClient = useQueryClient();
	const portfolioMarginActivationEnabled = usePortfolioMarginActivationPolicy();
	const { executionGuard, preExecutionGuard, signatureGuard, onRequestStart, onRequestSend, ...mutationOptions } =
		options;

	const config = getExchangeMethodConfig(method);
	const exchange = config.client === "user" ? user : trading;
	const fundsAction = requiresFundsActionLock(method);

	const mutationKey = config.useClientKey ? ["hl", method, clientKey] : ["hl", method];

	function captureRegistrationLease() {
		if (clientKey === "disconnected") return null;
		const requiresAgent = config.client === "trading" && !ownerSigner;
		if (requiresAgent && !agentPublicKey) return null;
		return captureAgentRegistrationExecutionLease(
			env,
			clientKey as `0x${string}`,
			requiresAgent
				? { agentPublicKey: agentPublicKey ?? undefined, requireActiveOwner: sessionMode === "agent-only" }
				: undefined,
		);
	}

	function captureSigningIdentity(): ExchangeSigningIdentity | null {
		if (!exchange || !exchangeSession.active) return null;
		try {
			ownerSigner?.assertCurrent();
		} catch {
			return null;
		}
		const registrationLease = captureRegistrationLease();
		return registrationLease ? { exchangeSession, ownerSigner, registrationLease } : null;
	}

	const mutationFn = (params: ExchangeParams<M>): Promise<ExchangeResponse<M>> => {
		assertOwnerSignerBeforeStart(ownerSigner);
		if (preExecutionGuard && config.client !== "user" && !supportsTradingPreExecutionGuard(method)) {
			throw new Error(PRE_EXECUTION_GUARD_USER_CLIENT_MESSAGE);
		}
		assertExchangeMutationAllowed(method, params, portfolioMarginActivationEnabled);
		const requestParams =
			params != null && typeof params === "object" && !Array.isArray(params)
				? { ...params, ...(config.injectBuilder ? { builder: builderConfig } : {}) }
				: params;
		assertExecutionAllowed(method, requestParams as ExchangeParams<M>, executionGuard);
		if (config.client === "user" && userWalletMismatch) throw new WalletAccountMismatchError();
		assertExchange(exchange);
		const registrationLease = captureRegistrationLease();
		if (!registrationLease) throw new ExchangeRequestInvalidatedError();
		const requiresAgent = config.client === "trading" && !ownerSigner;
		const requestGeneration = captureExchangeRequestGeneration(env, clientKey, sessionMode, {
			signer: requiresAgent ? "agent" : "user",
			registrationEpoch: registrationLease.epoch.epoch,
			agentPublicKey: registrationLease.agentPublicKey,
			activeOwnerActivationEpoch: registrationLease.activeOwner?.activationEpoch,
			lifecycle: exchangeLifecycle,
		});
		const fn = (exchange as ExchangeClient)[method] as (...args: unknown[]) => Promise<ExchangeResponse<M>>;
		const priority = getExchangeRequestPriority(method, requestParams);
		const defaultPreExecutionGuard: AgentRegistrationPreExecutionGuard | undefined = preExecutionGuard
			? (signal) => preExecutionGuard(requestParams as ExchangeParams<M>, signal)
			: undefined;
		const verifyLegalAccess = async (forceFresh: boolean, signal: AbortSignal) => {
			if (!enforceLegalActions) return;
			await verifyLegalActionAllowed({
				queryClient,
				info,
				env,
				owner: clientKey as `0x${string}`,
				capability: getExchangeLegalCapability(method),
				forceFresh,
				signal,
			});
		};
		const startWithSessionLease = async (
			start: Parameters<ExchangeRequestStartGate>[0],
			signal: AbortSignal,
			guard: AgentRegistrationPreExecutionGuard | undefined,
		) => {
			const guarded = await startAgentRegistrationExecution(
				registrationLease,
				() => {
					assertOwnerSignerBeforeStart(ownerSigner);
					return exchangeLifecycle.active;
				},
				() => Promise.resolve(start()),
				guard,
				signal,
			);
			return guarded.status === "started" ? await guarded.execution : { status: "invalidated" as const };
		};
		const startWithLegalGate: ExchangeRequestStartGate = async (start, signal) => {
			if (!fundsAction) {
				await verifyLegalAccess(false, signal);
				if (!defaultPreExecutionGuard || !runsGuardBeforeSessionLock(method)) {
					return startWithSessionLease(start, signal, defaultPreExecutionGuard);
				}
				if (signal.aborted) return { status: "invalidated" };
				await runPreExecutionGuard(defaultPreExecutionGuard, signal);
				return startWithSessionLease(start, signal, undefined);
			}
			return runWithFundsActionLock(env, clientKey, async () => {
				if (signal.aborted) return { status: "invalidated" };
				let fundsPreExecutionGuard: AgentRegistrationPreExecutionGuard | undefined;
				if (config.client === "user") {
					fundsPreExecutionGuard = async (guardSignal) => {
						await defaultPreExecutionGuard?.(guardSignal);
						await verifyLegalAccess(true, guardSignal);
					};
				} else {
					await verifyLegalAccess(true, signal);
					fundsPreExecutionGuard = defaultPreExecutionGuard;
				}

				const started = await startWithSessionLease(start, signal, fundsPreExecutionGuard);
				if (started.status === "invalidated") return started;
				const response = await started.execution;
				return { status: "started", execution: Promise.resolve(response) };
			});
		};
		return scheduleExchangeRequest(
			exchange,
			priority,
			() => {
				assertOwnerSignerBeforeStart(ownerSigner);
				assertExchangeMutationAllowed(method, requestParams, portfolioMarginActivationEnabled);
				assertExecutionAllowed(method, requestParams as ExchangeParams<M>, executionGuard);
				notifyRequestStart(onRequestStart, params);
				return (requestParams !== undefined ? fn.call(exchange, requestParams) : fn.call(exchange)).then((response) => {
					assertExchangeActionAcknowledged(method, response);
					return response;
				}, unwrapExchangeSignerGuardError);
			},
			requestGeneration,
			startWithLegalGate,
			getExchangeStartDeadlineMs(method),
			{
				beforeSignature: signatureGuard
					? () => assertExecutionAllowed(method, requestParams as ExchangeParams<M>, signatureGuard)
					: undefined,
				onSend: onRequestSend ? (request) => onRequestSend(params, request) : undefined,
			},
		);
	};

	const mutation = useMutation({
		...mutationOptions,
		// A user may retry explicitly after reconciling balances/history, but a
		// post-signing transport failure must never be replayed automatically.
		...(fundsAction ? { retry: false } : {}),
		mutationKey,
		mutationFn,
		// Never paused while offline and replayed later without a new confirmation (ADR 0053).
		networkMode: "always",
	});
	return { ...mutation, captureSigningIdentity };
}
