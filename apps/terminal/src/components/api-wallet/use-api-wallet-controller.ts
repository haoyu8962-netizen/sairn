import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { createExecutorAccountCode, type ExecutorPairingInput } from "@sairn/hl-core/executor-pairing";
import { useActiveAgentOwner } from "@sairn/hl-react";
import { startExchangeActionDeadline } from "@sairn/hl-react/internal/exchange/request-scheduler";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Address, Hex } from "viem";
import { AGENTS_FEATURES } from "@/config/agents-features";
import { useDataReceivedSinceMount } from "@/hooks/portfolio/use-data-received-since-mount";
import { useFundsSessionHold } from "@/hooks/trade/use-funds-session-hold";
import { useMasterWalletActionReason } from "@/hooks/trade/use-master-wallet-action-reason";
import { getExplicitApprovalDelivery } from "@/hooks/wallet/explicit-approval-delivery";
import { useExplicitAgentApproval } from "@/hooks/wallet/use-explicit-agent-approval";
import { useHeldWhileResolving } from "@/hooks/wallet/use-held-while-resolving";
import { useReconnectWallet, useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { type ActionFailure, classifyActionErrorOr, formatActionFailure } from "@/lib/errors/action-error";
import { formatDateTime, type NumberFormatters, useNumberFormat } from "@/lib/format";
import { type InfoResponse, infoQueryOptions, useHyperliquid, useInfo } from "@/lib/hyperliquid";
import type { Translate } from "@/lib/translate";
import {
	type ApiWalletActionState,
	createApiWalletActionState,
	isApiWalletActionLocked,
	transitionApiWalletAction,
} from "./api-wallet-action-state";
import { classifyApiWalletApprovalFailure } from "./api-wallet-approval-errors";
import {
	type ApiWalletCredential,
	createApiWalletCredential,
	downloadApiWalletCredential,
} from "./api-wallet-credentials";
import {
	type ApiWalletReconciliationTarget,
	type ApiWalletSnapshotResult,
	reconcileApiWalletAction,
} from "./api-wallet-reconciliation";
import {
	type ApiWalletSessionIdentity,
	canKeepApiWalletActionAway,
	createApiWalletIdentityKey,
	isUnsavedApiWalletAuthorization,
	type ObservedWalletAccount,
	settleApiWalletIdentity,
} from "./api-wallet-session";
import {
	type ApiWalletAgentTuple,
	type ApiWalletApproval,
	type ApiWalletExpiryDays,
	type ApiWalletRemoval,
	createApiWalletApproval,
	createApiWalletRemoval,
	createExecutorApproval,
	deriveApiWalletAgentStatus,
	deriveApiWalletListState,
	deriveApiWalletPageState,
	isApiWalletExtraAgentSnapshot,
	isApiWalletPageOperable,
	validateApiWalletName,
} from "./api-wallet-state";
import type {
	ApiWalletActionSigner,
	ApiWalletActionView,
	ApiWalletAgentStatus,
	ApiWalletAgentView,
	ApiWalletViewProps,
} from "./api-wallet-view";

type ExtraAgentsResponse = InfoResponse<"extraAgents">;

const API_WALLET_REQUEST_REJECTED = msg`The API wallet request was rejected.`;
const API_WALLET_PREFLIGHT_UNAVAILABLE = msg`Fresh API wallet data could not be verified before signing.`;
const API_WALLET_REQUEST_NOT_COMPLETED = msg`The request could not be completed. Try again.`;
const API_WALLET_READ_TIMEOUT_MS = 10_000;

interface ActiveAction {
	state: ApiWalletActionState;
	identityKey: string;
	identity: ApiWalletSessionIdentity;
	/** The settled identity this action was kept under after its own identity left (E2). */
	keptUnder?: string;
	/** How the signature was requested, fixed at that moment so a reconnect cannot change the progress copy. */
	signer?: ApiWalletActionSigner;
	ownerAddress: string;
	approval?: ApiWalletApproval;
	removal?: ApiWalletRemoval;
	failure?: ActionFailure;
	isPreflighting?: boolean;
	privateKeyVisible: boolean;
	credentialDownloaded: boolean;
}

interface ExecutionLease {
	abortController: AbortController;
	identityKey: string;
	token: symbol;
}

interface LastValidAgents {
	sourceKey: string;
	agents: ExtraAgentsResponse | undefined;
}

interface BoundCredential extends ApiWalletCredential {
	identityKey: string;
}

export interface ApiWalletControllerOptions {
	createCredential?: () => ApiWalletCredential;
}

export interface ApiWalletController extends Omit<ApiWalletViewProps, "onConfirmAction" | "onVerifyAgain"> {
	onConfirmAction: () => Promise<void>;
	onVerifyAgain: () => Promise<void>;
}

export function useApiWalletController({
	createCredential = createApiWalletCredential,
}: ApiWalletControllerOptions = {}): ApiWalletController {
	const { t, i18n } = useLingui();
	const translate: Translate = (descriptor) => t(descriptor);
	const numberFormat = useNumberFormat();
	const wallet = useWalletSession();
	const { env, info } = useHyperliquid();
	const queryClient = useQueryClient();
	const sessionHeld = useFundsSessionHold();
	const activeAgentOwner = useActiveAgentOwner();
	const approvalMutation = useExplicitAgentApproval();
	const { reconnectWallet } = useReconnectWallet();
	const masterWalletReason = useMasterWalletActionReason();
	const accountAddress =
		wallet.sessionMode === "agent-only"
			? activeAgentOwner?.env === env
				? activeAgentOwner.address
				: undefined
			: wallet.address;
	const signingAddress = wallet.hasWalletAccess ? wallet.walletAddress : undefined;
	const actionSigner: ApiWalletActionSigner = wallet.walletIntent === "embedded" ? "embedded" : "external";
	const liveIdentity: ApiWalletSessionIdentity = {
		env,
		accountAddress: accountAddress?.toLowerCase(),
		signingAddress: signingAddress?.toLowerCase(),
		sessionMode: wallet.sessionMode,
	};
	const heldAccountAddress = useHeldWhileResolving(liveIdentity.accountAddress, sessionHeld);
	const heldSigningAddress = useHeldWhileResolving(liveIdentity.signingAddress, sessionHeld);
	const heldSessionMode = useHeldWhileResolving(liveIdentity.sessionMode, sessionHeld);
	const sessionIdentity = settleApiWalletIdentity(liveIdentity, {
		accountAddress: heldAccountAddress,
		signingAddress: heldSigningAddress,
		sessionMode: heldSessionMode,
	});
	const agentsQuery = useInfo(
		"extraAgents",
		{ user: accountAddress ?? "" },
		{ enabled: Boolean(accountAddress), requestTimeoutMs: 10_000, retry: false },
	);
	const [name, setName] = useState("");
	const [validityDays, setValidityDays] = useState<ApiWalletExpiryDays>(90);
	const [executorOpen, setExecutorOpen] = useState(false);
	const [generatedAddress, setGeneratedAddress] = useState<Address>();
	const credentialRef = useRef<BoundCredential | undefined>(undefined);
	const [activeAction, setActiveAction] = useState<ActiveAction | undefined>(undefined);
	const activeActionRef = useRef<ActiveAction | undefined>(undefined);
	const executionRef = useRef<ExecutionLease | undefined>(undefined);
	const mountedRef = useRef(true);
	const identityKey = createApiWalletIdentityKey(sessionIdentity);
	const identityKeyRef = useRef(identityKey);
	const sessionHeldRef = useRef(sessionHeld);
	const identityBoundAction = bindActionToIdentity(activeAction, identityKey, sessionIdentity, {
		signedIn: wallet.authenticated === true,
		connected: wallet.walletConnected,
		address: wallet.connectedWalletAddress,
	});
	const actionLeftIdentity = activeAction !== undefined && identityBoundAction === undefined;
	const credentialIdentityKey = identityBoundAction?.identityKey ?? identityKey;
	const identityBoundCredential =
		credentialRef.current?.identityKey === credentialIdentityKey ? credentialRef.current : undefined;
	const validatedAgents = isApiWalletExtraAgentSnapshot(agentsQuery.data) ? agentsQuery.data : undefined;
	const agentsSourceKey = `${env}:${accountAddress ?? ""}`;
	const agentsReceivedSinceMount = useDataReceivedSinceMount(agentsSourceKey, agentsQuery.dataUpdatedAt);
	const hasMalformedSnapshot = agentsQuery.data !== undefined && validatedAgents === undefined;
	const [lastValidAgents, setLastValidAgents] = useState<LastValidAgents>({
		sourceKey: agentsSourceKey,
		agents: undefined,
	});
	if (lastValidAgents.sourceKey !== agentsSourceKey) {
		setLastValidAgents({ sourceKey: agentsSourceKey, agents: undefined });
	} else if (validatedAgents && agentsReceivedSinceMount && lastValidAgents.agents !== validatedAgents) {
		setLastValidAgents({ sourceKey: agentsSourceKey, agents: validatedAgents });
	}
	const retainedAgents =
		hasMalformedSnapshot && lastValidAgents.sourceKey === agentsSourceKey ? lastValidAgents.agents : undefined;
	const presentedAgents = validatedAgents ?? retainedAgents;

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			executionRef.current?.abortController.abort();
			executionRef.current = undefined;
			credentialRef.current = undefined;
		};
	}, []);

	useLayoutEffect(() => {
		identityKeyRef.current = identityKey;
		sessionHeldRef.current = sessionHeld;
		activeActionRef.current = identityBoundAction;
	});

	useEffect(() => {
		executionRef.current?.abortController.abort();
		executionRef.current = undefined;
		setGeneratedAddress(undefined);
		setExecutorOpen(false);
		const boundAction = activeActionRef.current;
		if (!boundAction) {
			credentialRef.current = undefined;
			setActiveAction(undefined);
			return;
		}
		const keptUnder = boundAction.identityKey === identityKey ? undefined : identityKey;
		if (boundAction.keptUnder === keptUnder) return;
		const next = { ...boundAction, keptUnder };
		activeActionRef.current = next;
		setActiveAction(next);
	}, [identityKey]);

	useEffect(() => {
		if (!actionLeftIdentity) return;
		credentialRef.current = undefined;
		setActiveAction(undefined);
	}, [actionLeftIdentity]);

	const pageStateInput = {
		isConnected: wallet.isConnected,
		accountAddress,
		signingAddress,
		isError: agentsQuery.isError || hasMalformedSnapshot,
		agents: presentedAgents,
		receivedSinceMount: validatedAgents ? agentsReceivedSinceMount : retainedAgents !== undefined,
	};
	const pageState = deriveApiWalletPageState(pageStateInput);
	const listState = deriveApiWalletListState(pageStateInput);
	const agents = createAgentViews(presentedAgents ?? [], i18n.locale, Date.now(), translate);
	const nameValidation = validateApiWalletName(name, presentedAgents);
	const nameError = getNameError(name, nameValidation.error, translate);
	const canOperate = isApiWalletPageOperable(pageState) && !identityBoundAction && !approvalMutation.isPending;
	const canGenerate = canOperate && !executorOpen;
	const canPair = AGENTS_FEATURES.autoEnabled && canOperate && !sessionHeld && pageState === "empty";
	const visibleGeneratedAddress = identityBoundCredential ? generatedAddress : undefined;
	const canAuthorize =
		canGenerate && nameValidation.valid && Boolean(visibleGeneratedAddress && identityBoundCredential);

	function updateAction(next: ActiveAction | undefined): void {
		activeActionRef.current = next;
		setActiveAction(next);
	}

	function handleNameChange(nextName: string): void {
		if (!canOperate) return;
		if (generatedAddress) clearCredential();
		setName(nextName);
	}

	function handleValidityChange(nextValidity: ApiWalletExpiryDays): void {
		if (!canOperate) return;
		if (generatedAddress) clearCredential();
		setValidityDays(nextValidity);
	}

	function handleGenerate(): void {
		if (!canGenerate) return;
		const credential = { ...createCredential(), identityKey };
		credentialRef.current = credential;
		setGeneratedAddress(credential.address);
	}

	function handleAuthorize(): void {
		if (
			!canAuthorize ||
			!accountAddress ||
			!visibleGeneratedAddress ||
			!identityBoundCredential ||
			!nameValidation.valid
		) {
			return;
		}
		reviewApproval(createApiWalletApproval(nameValidation.name, visibleGeneratedAddress, validityDays), accountAddress);
	}

	function toggleExecutor(): void {
		if (activeActionRef.current || (!executorOpen && (!canOperate || sessionHeld))) return;
		clearCredential();
		setExecutorOpen(!executorOpen);
	}

	function executorAccountCode(): string | null {
		if (
			!canPair ||
			!executorOpen ||
			!accountAddress ||
			activeActionRef.current ||
			identityKey !== identityKeyRef.current
		)
			return null;
		return createExecutorAccountCode(env === "Testnet" ? "testnet" : "mainnet", accountAddress, Date.now());
	}

	function reviewExecutor(input: ExecutorPairingInput): boolean {
		if (
			!canPair ||
			!executorOpen ||
			!accountAddress ||
			activeActionRef.current ||
			identityKey !== identityKeyRef.current
		)
			return false;
		const approval = createExecutorApproval(input, env, accountAddress, Date.now());
		if (!approval) return false;
		clearCredential();
		setExecutorOpen(false);
		reviewApproval(approval, accountAddress);
		return true;
	}

	function reviewApproval(approval: ApiWalletApproval, owner: string): void {
		const kind = approval.requestExpiresAt === undefined ? "authorize" : "executor";
		updateAction({
			state: transitionApiWalletAction(createApiWalletActionState(kind), { type: "review" }),
			identityKey,
			identity: sessionIdentity,
			ownerAddress: owner,
			approval,
			privateKeyVisible: false,
			credentialDownloaded: false,
		});
	}

	function handleRemove(agentView: ApiWalletAgentView): void {
		if (!canOperate || !accountAddress) return;
		const agent = agentsQuery.data?.find(
			(item) => `${item.name}:${item.address}:${item.validUntil ?? "none"}` === agentView.id,
		);
		if (!agent) return;
		clearCredential();
		setExecutorOpen(false);
		const removal = createApiWalletRemoval(agent);
		updateAction({
			state: transitionApiWalletAction(createApiWalletActionState("remove"), { type: "review" }),
			identityKey,
			identity: sessionIdentity,
			ownerAddress: accountAddress,
			removal,
			privateKeyVisible: false,
			credentialDownloaded: false,
		});
	}

	function closeAction(): void {
		const current = activeActionRef.current;
		if (!current || current.isPreflighting || isApiWalletActionLocked(current.state)) return;
		if (isUnsavedApiWalletAuthorization(current.state)) return;
		abortExecution();
		clearCredential();
		updateAction(undefined);
	}

	async function confirmAction(): Promise<void> {
		const deadline = startExchangeActionDeadline();
		const current = activeActionRef.current;
		if (!current || current.isPreflighting) return;
		if (!actionIdentityIsCurrent(current, identityKeyRef.current)) return;
		if (current.state.stage === "done") {
			const retriedState = transitionApiWalletAction(current.state, { type: "retry" });
			if (retriedState === current.state || retriedState.stage !== "review") return;
			updateAction({ ...current, state: retriedState, failure: undefined });
			return;
		}
		if (current.state.stage !== "review") return;
		if (sessionHeld) {
			updateAction({ ...current, failure: API_WALLET_PREFLIGHT_UNAVAILABLE });
			return;
		}

		const target = toReconciliationTarget(current);
		if (!target || !isCurrentIdentityOperable(current.identityKey, identityKeyRef.current, pageState)) {
			closeAction();
			return;
		}
		if (
			current.state.action === "authorize" &&
			(!current.approval ||
				!credentialRef.current ||
				credentialRef.current.address.toLowerCase() !== current.approval.address.toLowerCase())
		) {
			closeAction();
			return;
		}
		if (current.state.action === "executor" && !(Date.now() < (current.approval?.requestExpiresAt ?? 0))) {
			updateAction({ ...current, failure: msg`Connection request expired. Start again on your executor.` });
			return;
		}
		if (deadline.startedOffline) {
			updateAction({ ...current, failure: API_WALLET_PREFLIGHT_UNAVAILABLE });
			return;
		}
		const lease = startExecution(current.identityKey);
		updateAction({ ...current, failure: undefined, isPreflighting: true });
		const freshSnapshot = await readAgentsSnapshot(current.ownerAddress, lease.abortController.signal);
		try {
			if (!executionIsCurrent(lease)) return;
			if (sessionHeldRef.current || freshSnapshot.error != null || !isApiWalletExtraAgentSnapshot(freshSnapshot.data)) {
				const latest = activeActionRef.current;
				if (latest) {
					updateAction({
						...latest,
						failure: API_WALLET_PREFLIGHT_UNAVAILABLE,
						isPreflighting: false,
					});
				}
				finishExecution(lease);
				return;
			}
			if (!preflightApiWalletAction(current, freshSnapshot.data)) {
				const latest = activeActionRef.current;
				if (latest) {
					updateAction({
						...latest,
						failure: msg`API wallet data changed before signing. Close this request and review the refreshed list.`,
						isPreflighting: false,
					});
				}
				finishExecution(lease);
				return;
			}
			const preflighted = activeActionRef.current;
			if (!preflighted) return;
			updateAction({
				...preflighted,
				state: transitionApiWalletAction(preflighted.state, { type: "requestSignature" }),
				signer: actionSigner,
				isPreflighting: false,
			});
			await approvalMutation.mutateAsync(getApprovalParameters(current), {
				signal: lease.abortController.signal,
				applicationReview: "confirmed",
				requestExpiresAt: current.approval?.requestExpiresAt,
				deadline,
			});
			if (!executionIsCurrent(lease)) return;
			const awaiting = activeActionRef.current;
			if (!awaiting) return;
			const submittedState = transitionApiWalletAction(awaiting.state, { type: "signatureAccepted" });
			const reconcilingState = transitionApiWalletAction(submittedState, { type: "submissionAccepted" });
			updateAction({ ...awaiting, state: reconcilingState });
			await reconcileCurrentAction(lease, target, current.ownerAddress);
		} catch (error) {
			if (!executionIsCurrent(lease) || lease.abortController.signal.aborted) return;
			const latest = activeActionRef.current;
			if (!latest) return;
			const failure = classifyApiWalletApprovalFailure(error, getExplicitApprovalDelivery(error));
			if (failure.kind === "not-sent") {
				updateAction({
					...latest,
					state: current.state,
					failure: classifyActionErrorOr(failure.reason, API_WALLET_REQUEST_NOT_COMPLETED),
					isPreflighting: false,
				});
				finishExecution(lease);
				return;
			}
			if (failure.kind === "wallet-rejected") {
				updateAction({
					...latest,
					state: transitionApiWalletAction(latest.state, { type: "resolve", result: "rejected" }),
				});
				finishExecution(lease);
				return;
			}
			if (failure.kind === "maybe-sent") {
				const submitted =
					latest.state.stage === "awaiting"
						? transitionApiWalletAction(latest.state, { type: "signatureAccepted" })
						: latest.state;
				updateAction({ ...latest, state: transitionApiWalletAction(submitted, { type: "reconcile" }) });
				await reconcileCurrentAction(lease, target, current.ownerAddress);
				return;
			}
			const submitted =
				latest.state.stage === "awaiting"
					? transitionApiWalletAction(latest.state, { type: "signatureAccepted" })
					: latest.state;
			updateAction({
				...latest,
				state: transitionApiWalletAction(submitted, { type: "resolve", result: "apiError" }),
				failure: classifyActionErrorOr(error, API_WALLET_REQUEST_REJECTED),
			});
			finishExecution(lease);
		}
	}

	async function readAgentsSnapshot(owner: string, signal: AbortSignal): Promise<ApiWalletSnapshotResult> {
		const params = { user: owner as Address };
		const { queryKey } = infoQueryOptions(info, "extraAgents", params, env);
		const updatesBeforeRead = queryClient.getQueryState(queryKey)?.dataUpdateCount ?? 0;
		const read = new AbortController();
		const stopRead = () => read.abort();
		const timeout = window.setTimeout(stopRead, API_WALLET_READ_TIMEOUT_MS);
		signal.addEventListener("abort", stopRead, { once: true });
		try {
			signal.throwIfAborted();
			const data = await settleBeforeAbort(info.extraAgents(params, read.signal), read.signal);
			signal.throwIfAborted();
			if (isApiWalletExtraAgentSnapshot(data)) {
				await queryClient.cancelQueries({ exact: true, queryKey });
				signal.throwIfAborted();
				const updatesAfterRead = queryClient.getQueryState(queryKey)?.dataUpdateCount ?? 0;
				if (updatesAfterRead === updatesBeforeRead) queryClient.setQueryData(queryKey, data);
			}
			return { data };
		} catch (error) {
			return { error };
		} finally {
			window.clearTimeout(timeout);
			signal.removeEventListener("abort", stopRead);
		}
	}

	async function reconcileCurrentAction(
		lease: ExecutionLease,
		target: ApiWalletReconciliationTarget,
		owner: string,
	): Promise<void> {
		try {
			const result = await reconcileApiWalletAction({
				target,
				signal: lease.abortController.signal,
				loadSnapshot: () => readAgentsSnapshot(owner, lease.abortController.signal),
			});
			if (!executionIsCurrent(lease)) return;
			const current = activeActionRef.current;
			if (!current) return;
			updateAction({
				...current,
				state: transitionApiWalletAction(current.state, {
					type: "resolve",
					result: result.status === "success" ? "success" : "unknown",
				}),
				failure:
					result.status === "unknown" && result.reason === "conflict"
						? msg`Another API wallet with this exact name appeared while removal was being verified.`
						: undefined,
			});
			if (result.status !== "success" && current.state.action === "authorize") {
				setGeneratedAddress(current.approval?.address as Address | undefined);
			}
			finishExecution(lease);
		} catch {
			if (!executionIsCurrent(lease) || lease.abortController.signal.aborted) return;
			const current = activeActionRef.current;
			if (!current) return;
			updateAction({
				...current,
				state: transitionApiWalletAction(current.state, { type: "resolve", result: "unknown" }),
			});
			finishExecution(lease);
		}
	}

	async function verifyAgain(): Promise<void> {
		const current = activeActionRef.current;
		if (!mountedRef.current || !current || current.state.stage !== "done" || current.state.result !== "unknown") {
			return;
		}
		const target = toReconciliationTarget(current);
		if (
			!target ||
			!isCurrentIdentityReadable(current.identityKey, identityKeyRef.current, pageState, sessionHeldRef.current)
		) {
			return;
		}
		const lease = startExecution(current.identityKey);
		updateAction({ ...current, state: transitionApiWalletAction(current.state, { type: "retry" }) });
		await reconcileCurrentAction(lease, target, current.ownerAddress);
	}

	function handleCredentialSavedChange(saved: boolean): void {
		const current = activeActionRef.current;
		if (!current || !current.credentialDownloaded || saved === current.state.credentialsSaved) return;
		if (!saved) return;
		updateAction({
			...current,
			state: transitionApiWalletAction(current.state, { type: "acknowledgeCredentials" }),
		});
	}

	function handleDownloadCredential(): void {
		const current = activeActionRef.current;
		const credential = credentialRef.current;
		if (
			current?.state.action !== "authorize" ||
			!current.approval ||
			!credential ||
			current.state.result !== "success" ||
			credential.identityKey !== current.identityKey ||
			credential.address.toLowerCase() !== current.approval.address.toLowerCase()
		) {
			return;
		}
		downloadApiWalletCredential({
			accountAddress: current.ownerAddress,
			agentAddress: credential.address,
			agentName: current.approval.baseName,
			privateKey: credential.privateKey,
		});
		updateAction({ ...current, credentialDownloaded: true });
	}

	function finishAction(): void {
		const current = activeActionRef.current;
		if (!current || current.state.stage !== "done" || current.state.result !== "success") return;
		if (current.state.action === "authorize" && !current.state.credentialsSaved) return;
		abortExecution();
		clearCredential();
		setName("");
		updateAction(undefined);
		if (accountAddress) void agentsQuery.refetch({ cancelRefetch: true });
	}

	const actionView = createActionView(
		identityBoundAction,
		identityBoundCredential?.privateKey,
		i18n.locale,
		identityBoundAction?.signer ?? actionSigner,
		sessionHeld,
		translate,
		numberFormat,
	);

	return {
		pageState,
		listState,
		masterWalletReason,
		accountAddress,
		accountLabel: env === "Testnet" ? t`Testnet` : t`Mainnet`,
		name,
		nameError,
		executor: AGENTS_FEATURES.autoEnabled
			? {
					open: executorOpen,
					disabled: !canOperate || sessionHeld,
					onToggle: toggleExecutor,
					accountCode: executorAccountCode,
					onReview: reviewExecutor,
				}
			: undefined,
		generatedAddress: visibleGeneratedAddress,
		validityDays,
		agents,
		action: actionView,
		canGenerate,
		canAuthorize,
		isRefreshing: agentsQuery.isFetching,
		onNameChange: handleNameChange,
		onValidityChange: handleValidityChange,
		onGenerate: handleGenerate,
		onAuthorize: handleAuthorize,
		onRemove: handleRemove,
		onRetry: () => void agentsQuery.refetch({ cancelRefetch: true }),
		onConnect: () => void reconnectWallet(),
		onCloseAction: closeAction,
		onConfirmAction: confirmAction,
		onVerifyAgain: verifyAgain,
		onTogglePrivateKey: () => {
			const current = activeActionRef.current;
			if (!current || current.state.result !== "success") return;
			updateAction({ ...current, privateKeyVisible: !current.privateKeyVisible });
		},
		onDownloadCredential: handleDownloadCredential,
		onCredentialSavedChange: handleCredentialSavedChange,
		onFinishAction: finishAction,
	};

	function startExecution(key: string): ExecutionLease {
		abortExecution();
		const lease = { abortController: new AbortController(), identityKey: key, token: Symbol("api-wallet-action") };
		executionRef.current = lease;
		return lease;
	}

	function executionIsCurrent(lease: ExecutionLease): boolean {
		return (
			mountedRef.current &&
			executionRef.current?.token === lease.token &&
			!lease.abortController.signal.aborted &&
			identityKeyRef.current === lease.identityKey
		);
	}

	function abortExecution(): void {
		executionRef.current?.abortController.abort();
		executionRef.current = undefined;
	}

	function finishExecution(lease: ExecutionLease): void {
		if (executionRef.current?.token === lease.token) executionRef.current = undefined;
	}

	function clearCredential(): void {
		credentialRef.current = undefined;
		setGeneratedAddress(undefined);
	}
}

function createActionView(
	action: ActiveAction | undefined,
	privateKey: Hex | undefined,
	locale: string,
	signer: ApiWalletActionSigner,
	sessionHeld: boolean,
	translate: Translate,
	numberFormat: NumberFormatters,
): ApiWalletActionView | null {
	if (!action || action.state.stage === "input") return null;
	const approval = action.approval;
	const target = approval ?? action.removal?.target;
	if (!target) return null;
	const result = action.state.result ?? undefined;
	return {
		open: true,
		kind: action.state.action,
		executorOwner: action.state.action === "executor" ? action.ownerAddress : undefined,
		executorNetwork: action.state.action === "executor" ? action.identity.env : undefined,
		stage: action.state.stage,
		signer,
		result,
		agentName: approval?.baseName ?? action.removal?.target.name ?? "",
		agentAddress: approval?.address ?? action.removal?.target.address ?? "",
		validityLabel: approval
			? formatValidityDays(Math.ceil((approval.validUntil - Date.now()) / 86_400_000), translate)
			: formatValidityDate(action.removal?.target.validUntil ?? null, locale, translate),
		errorMessage: action.failure ? formatApiWalletFailure(action.failure, translate, numberFormat) : undefined,
		privateKey: result === "success" && action.state.action === "authorize" ? privateKey : undefined,
		privateKeyVisible: action.privateKeyVisible,
		credentialDownloaded: action.credentialDownloaded,
		credentialSaved: action.state.credentialsSaved,
		locked: isApiWalletActionLocked(action.state) || action.isPreflighting === true,
		confirmDisabled: sessionHeld,
	};
}

function formatApiWalletFailure(failure: ActionFailure, translate: Translate, numberFormat: NumberFormatters): string {
	return formatActionFailure(failure, translate, numberFormat) ?? translate(API_WALLET_REQUEST_REJECTED);
}

function createAgentViews(
	agents: ExtraAgentsResponse,
	locale: string,
	nowMs: number,
	translate: Translate,
): ApiWalletAgentView[] {
	return agents.map((agent) => {
		const status = deriveApiWalletAgentStatus(agent.validUntil, nowMs);
		return {
			id: `${agent.name}:${agent.address}:${agent.validUntil ?? "none"}`,
			name: agent.name,
			address: agent.address,
			expiresAt: agent.validUntil === null ? null : new Date(agent.validUntil).toISOString(),
			expiryLabel: formatValidityDate(agent.validUntil, locale, translate),
			status: mapAgentStatus(status),
			statusDetail: getStatusDetail(status, agent.validUntil, nowMs, translate),
		};
	});
}

function mapAgentStatus(status: ReturnType<typeof deriveApiWalletAgentStatus>): ApiWalletAgentStatus {
	return status;
}

function getStatusDetail(
	status: ReturnType<typeof deriveApiWalletAgentStatus>,
	validUntil: number | null,
	nowMs: number,
	translate: Translate,
): string | undefined {
	if (status === "today") return translate(msg`Expires today`);
	if (status !== "expiring" || validUntil === null) return undefined;
	const days = Math.max(1, Math.ceil((validUntil - nowMs) / 86_400_000));
	return translate(msg`${days} days left`);
}

function getNameError(
	name: string,
	error: ReturnType<typeof validateApiWalletName>["error"],
	translate: Translate,
): string | undefined {
	if (!name) return undefined;
	if (error === "required") return translate(msg`Enter an API wallet name.`);
	if (error === "format") return translate(msg`Use 2–16 letters, numbers, underscores, or hyphens.`);
	if (error === "duplicate") {
		return translate(msg`This name already exists. A duplicate would replace the existing API wallet.`);
	}
	return undefined;
}

function formatValidityDays(days: number, translate: Translate): string {
	return translate(msg`${days} days`);
}

function formatValidityDate(validUntil: number | null, locale: string, translate: Translate): string {
	if (validUntil === null) return translate(msg`Not reported`);
	return formatDateTime(validUntil, { locale, dateStyle: "medium" });
}

function toReconciliationTarget(action: ActiveAction): ApiWalletReconciliationTarget | undefined {
	if (action.approval) return { kind: "authorize", approval: action.approval };
	if (action.removal) return { kind: "remove", removal: action.removal };
	return undefined;
}

function getApprovalParameters(action: ActiveAction): { agentAddress: string; agentName: string } {
	if (action.approval) return action.approval.approveAgent;
	if (action.removal) return action.removal.approveAgent;
	throw new Error("API wallet action is missing approval parameters");
}

function preflightApiWalletAction(action: ActiveAction, agents: readonly ApiWalletAgentTuple[]): boolean {
	if (action.state.action === "executor") {
		return agents.length === 0 && Date.now() < (action.approval?.requestExpiresAt ?? 0);
	}
	if (action.approval) {
		const normalizedName = action.approval.baseName.toLowerCase();
		return !agents.some((agent) => agent.name.toLowerCase() === normalizedName);
	}
	if (action.removal) {
		const sameNameAgents = agents.filter((agent) => agent.name === action.removal?.target.name);
		return (
			sameNameAgents.length === 1 &&
			sameNameAgents[0]?.address.toLowerCase() === action.removal.target.address.toLowerCase() &&
			sameNameAgents[0]?.validUntil === action.removal.target.validUntil
		);
	}
	return false;
}

function isCurrentIdentityOperable(
	expected: string,
	current: string,
	pageState: ApiWalletViewProps["pageState"],
): boolean {
	return expected === current && isApiWalletPageOperable(pageState);
}

function isCurrentIdentityReadable(
	expected: string,
	current: string,
	pageState: ApiWalletViewProps["pageState"],
	sessionHeld: boolean,
): boolean {
	return expected === current && (sessionHeld || (pageState !== "disconnected" && pageState !== "nonMaster"));
}

/**
 * The action the page shows for the settled identity: the one started under it, or a successful authorization
 * whose one-time key had not been saved when the wallet left without anyone else taking its place
 * (`canKeepApiWalletActionAway`). Once kept, saving the key does not end it, so the user can still finish; any
 * further identity change does.
 */
function bindActionToIdentity(
	action: ActiveAction | undefined,
	identityKey: string,
	identity: ApiWalletSessionIdentity,
	observedWallet: ObservedWalletAccount,
): ActiveAction | undefined {
	if (!action) return undefined;
	if (action.identityKey === identityKey) return action;
	if (!canKeepApiWalletActionAway(action.identity, identity, observedWallet)) return undefined;
	return isUnsavedApiWalletAuthorization(action.state) || action.keptUnder === identityKey ? action : undefined;
}

/**
 * Settles with `promise`, or rejects as soon as `signal` aborts (the read's ten-second timer or the action's lease),
 * so a read that is held by the network or the browser cannot keep an action from reaching its outcome.
 */
function settleBeforeAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const abort = () => reject(new DOMException("API wallet data did not arrive in time.", "AbortError"));
		promise.then(
			(value) => {
				signal.removeEventListener("abort", abort);
				resolve(value);
			},
			(error: unknown) => {
				signal.removeEventListener("abort", abort);
				reject(error);
			},
		);
		if (signal.aborted) abort();
		else signal.addEventListener("abort", abort, { once: true });
	});
}

function actionIdentityIsCurrent(action: ActiveAction, currentIdentityKey: string): boolean {
	return action.identityKey === currentIdentityKey;
}
