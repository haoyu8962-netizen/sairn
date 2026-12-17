import { useLingui } from "@lingui/react/macro";
import { checkOrderDraft } from "@sairn/hl-core/draft-check";
import { decodeOrderFragment, matchDraftMarket, type OrderDraft } from "@sairn/hl-core/order-link";
import { useInfo } from "@sairn/hl-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { BRAND_NAME } from "@/config/brand";
import {
	buildDraftMarketDirectory,
	type DraftIdQueryState,
	deriveDraftIdStatus,
	getDraftCheckVerdict,
	getDraftedAt,
	getDraftMarketLookup,
	getDraftReferencePrices,
	readDraftIdAnswer,
	toAgentDraftFormFill,
} from "@/domain/agents/order-draft";
import { isLabelledHistoricalOrderStatus, useOrderDisplayLabels } from "@/hooks/trade/use-order-display-labels";
import { useGeoRestriction } from "@/hooks/use-geo-restriction";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { describeEndedAgentDraft } from "@/lib/agents/agent-draft-end-reason";
import { canClaimDraftIds, readDraftClaimState, subscribeDraftClaims } from "@/lib/agents/draft-claims";
import { registerAgentDraftBridge } from "@/lib/agents/order-draft-bridge";
import {
	beginAutoOpenFill,
	blockStoredAutoOpen,
	finishAutoOpen,
	getAutoOpenBlockVersion,
	getStoredOrderDraftRaw,
	hasOpenDialog,
	isAutoOpenBlocked,
	isAwaitingDraftAccount,
	isStoredOrderDraftPastRetention,
	markAwaitingDraftAccount,
	noteAutoOpenFilled,
	parseStoredOrderDraft,
	removeStoredOrderDraft,
	type StoredOrderDraft,
	stopAutoOpenWatch,
	subscribeStoredOrderDraft,
} from "@/lib/agents/order-draft-session";
import { useNumberFormat } from "@/lib/format";
import { useHyperliquid, useLegalStatus, useMarketsInfo, useSelectedMarketInfo } from "@/lib/hyperliquid";
import { useMarkets } from "@/lib/hyperliquid/markets";
import { useExchangeScope } from "@/providers/exchange-scope";
import {
	type AgentDraftAutoOpenGate,
	type AgentDraftContext,
	type AgentDraftEndReason,
	type AgentDraftIdStatus,
	clearAgentDraft,
	findAgentDraft,
	getAgentDraft,
	getReplacedAgentDraft,
	replaceAgentDraft,
	setAgentDraft,
	updateAgentDraft,
	useAgentDraft,
	useReplacedAgentDraft,
} from "@/stores/use-agent-draft-store";
import { useIsTestnet } from "@/stores/use-global-settings-store";
import {
	getOrderFormAgentSource,
	getOrderFormFillSignature,
	getOrderFormGeneration,
	hasUserOrderInput,
	useOrderEntryActions,
	useOrderEntryMarketIdentity,
	useOrderFormAgentSource,
	useOrderFormGeneration,
} from "@/stores/use-order-entry-store";
import { AGENT_DRAFT_BRIDGE } from "./agent-draft-bridge-impl";
import { type AgentDraftCommand, subscribeAgentDraftCommands } from "./agent-draft-commands";

interface Props {
	orderEntryDraftReady: boolean;
}

function readLinkDraft(record: StoredOrderDraft | null): OrderDraft | null {
	if (!record || record.acceptedAt === undefined) return null;
	const decoded = decodeOrderFragment(record.fragment, { now: record.openedAt });
	return decoded.ok ? decoded.draft : null;
}

function isFormAtFill(draft: AgentDraftContext): boolean {
	return draft.fillSignature !== null && getOrderFormFillSignature() === draft.fillSignature;
}

function isOnFilledForm(draft: AgentDraftContext): boolean {
	return draft.formGeneration === getOrderFormGeneration();
}

export function AgentDraftHost({ orderEntryDraftReady }: Props) {
	const { t } = useLingui();
	const { formatPercent } = useNumberFormat();
	const { getHistoricalOrderStatusLabel } = useOrderDisplayLabels();
	const storedRaw = useSyncExternalStore(subscribeStoredOrderDraft, getStoredOrderDraftRaw, () => null);
	useSyncExternalStore(subscribeStoredOrderDraft, getAutoOpenBlockVersion, getAutoOpenBlockVersion);
	useOrderFormGeneration();
	useOrderFormAgentSource();
	useReplacedAgentDraft();
	const record = parseStoredOrderDraft(storedRaw);
	const linkDraft = readLinkDraft(record);
	const marketIdentity = useOrderEntryMarketIdentity();
	const agentDraft = useAgentDraft();
	const { fillOrderForm, resetForm } = useOrderEntryActions();
	const network = useIsTestnet() ? "testnet" : "mainnet";
	const { data: selectedMarket } = useSelectedMarketInfo();
	const { routeMarketName } = useExchangeScope();
	const { getMarketByName, getMarketInfo } = useMarketsInfo();
	const routeMarket = routeMarketName
		? (getMarketByName(routeMarketName) ?? getMarketInfo(routeMarketName))
		: undefined;
	const { catalogQueries, catalogState } = useMarkets();
	const { isResolving } = useWalletSession();
	const { clientKey, sessionMode } = useHyperliquid();
	const account = clientKey === "disconnected" || sessionMode === "disconnected" ? null : clientKey.toLowerCase();
	const legalStatus = useLegalStatus();
	const geoRestriction = useGeoRestriction();
	const [checkSince] = useState(() => Date.now());
	const [, setClaimsSeen] = useState(0);

	const draftId = record ? linkDraft?.id : agentDraft?.id;
	const orderStatus = useInfo(
		"orderStatus",
		{ user: (account ?? "") as `0x${string}`, oid: draftId ?? "0x" },
		{
			enabled: Boolean(account && draftId),
			staleTime: 0,
			gcTime: 0,
			retry: 1,
			refetchOnWindowFocus: false,
			refetchOnReconnect: false,
		},
	);
	const idStatus: AgentDraftIdStatus =
		account && draftId ? deriveDraftIdStatus(orderStatus as DraftIdQueryState, checkSince, draftId) : "unchecked";

	useEffect(() => registerAgentDraftBridge(AGENT_DRAFT_BRIDGE), []);

	function endDraft(instance: string, notice: string | null, options: { resetForm?: boolean } = {}) {
		removeStoredOrderDraft(instance);
		stopAutoOpenWatch(instance);
		const current = getAgentDraft();
		if (current?.instance === instance) {
			if (current.phase === "filled" && options.resetForm && isFormAtFill(current)) resetForm();
			if (current.phase !== "submitted") clearAgentDraft(instance);
		}
		if (notice) toast.info(notice, { duration: 10_000 });
	}

	/**
	 * A filled draft that can no longer be submitted. On the form as it was filled, the form is reset and the draft
	 * cleared; on a form the user edited, the edits stay and the draft turns `ended`, which blocks every order from
	 * the form until it is cleared, so the edited order is never sent as an ordinary one. A `null` notice ends it
	 * without one, when the user was already told why.
	 */
	function endFilledDraft(current: AgentDraftContext, reason: AgentDraftEndReason, notice: string | null) {
		if (isFormAtFill(current)) {
			endDraft(current.instance, notice, { resetForm: true });
			return;
		}
		removeStoredOrderDraft(current.instance);
		stopAutoOpenWatch(current.instance);
		updateAgentDraft(current.instance, { phase: "ended", endReason: reason, autoOpen: "done", autoOpenGate: "never" });
		if (notice === null) return;
		toast.info(
			describeEndedAgentDraft(reason, (descriptor) => t(descriptor)),
			{ duration: 10_000 },
		);
	}

	function usedNotice(): string {
		const answer = readDraftIdAnswer(orderStatus.data, draftId ?? "");
		if (answer.kind !== "used") {
			return t`This AI draft was already submitted from this browser. Ask your AI to draft a new order.`;
		}
		if (!isLabelledHistoricalOrderStatus(answer.status)) {
			return t`This AI draft was already submitted. Ask your AI to draft a new order.`;
		}
		return t`This AI draft was already submitted (${getHistoricalOrderStatusLabel(answer.status)}). Ask your AI to draft a new order.`;
	}

	function claimedNotice(): string {
		return t`This AI draft is being submitted or was already submitted from another tab. Check your orders first.`;
	}

	function canRetry(current: AgentDraftContext): boolean {
		if (!account) return false;
		if (current.phase === "check-failed") return current.draftAccount === null || current.draftAccount === account;
		if (current.phase !== "filled" || current.idStatus !== "failed") return false;
		const bound = current.account ?? current.draftAccount;
		return bound === null || bound === account;
	}

	function handleCommand(command: AgentDraftCommand, instance: string) {
		const source = getOrderFormAgentSource();
		const target = findAgentDraft(instance);
		if (command === "clear") {
			const onForm = source === instance;
			if (
				target &&
				target.phase !== "filled" &&
				target.phase !== "ended" &&
				!(onForm && target.phase === "submitted")
			) {
				return;
			}
			if (!target && source !== instance) return;
			if (source === instance) resetForm();
			if (target) clearAgentDraft(instance);
			return;
		}
		const current = getAgentDraft();
		if (!current || current.instance !== instance) return;
		if (command === "retry") {
			if (canRetry(current)) void orderStatus.refetch();
			return;
		}
		if (command === "dismiss") {
			if (current.phase !== "submitted") return;
			if (source === instance) updateAgentDraft(instance, { receiptDismissed: true });
			else clearAgentDraft(instance);
			return;
		}
		if (command === "fill") {
			if (current.phase === "offered") {
				updateAgentDraft(instance, { fillRequested: true, fillRequestSignature: getOrderFormFillSignature() });
			}
			return;
		}
		if (current.phase === "filled" || current.phase === "submitted" || current.phase === "ended") return;
		endDraft(instance, null);
	}

	const handleCommandRef = useRef(handleCommand);
	handleCommandRef.current = handleCommand;
	useEffect(() => subscribeAgentDraftCommands((command, instance) => handleCommandRef.current(command, instance)), []);

	/**
	 * Another tab claimed the ID: it ends the filled opening on screen when that claim is about it, and nothing later.
	 * An opening not filled yet reads the claims as they are whenever it is prepared, so a released claim lets it go on.
	 */
	function handleClaimedElsewhere(claimAccount: string, claimId: string) {
		const current = getAgentDraft();
		if (
			current?.phase === "filled" &&
			current.id === claimId &&
			isOnFilledForm(current) &&
			(current.account ?? current.draftAccount ?? claimAccount) === claimAccount
		) {
			endFilledDraft(current, "claimed", claimedNotice());
			return;
		}
		setClaimsSeen((count) => count + 1);
	}

	const handleClaimedElsewhereRef = useRef(handleClaimedElsewhere);
	handleClaimedElsewhereRef.current = handleClaimedElsewhere;
	useEffect(() => {
		if (!account || !draftId) return;
		return subscribeDraftClaims(account, draftId, () => handleClaimedElsewhereRef.current(account, draftId));
	}, [account, draftId]);

	useEffect(() => {
		const replaced = getReplacedAgentDraft();
		if (replaced && getOrderFormAgentSource() !== replaced.instance) clearAgentDraft(replaced.instance);
		if (record) {
			handleStoredDraft(record);
			return;
		}
		if (!agentDraft) return;
		const afterFill = agentDraft.phase === "filled" || agentDraft.phase === "ended" || agentDraft.phase === "submitted";
		if (afterFill && !isOnFilledForm(agentDraft)) {
			clearAgentDraft(agentDraft.instance);
			if (agentDraft.phase === "filled") {
				toast.info(t`The market changed, so the AI draft was cleared.`, { duration: 10_000 });
			}
			return;
		}
		if (agentDraft.phase === "submitted" || agentDraft.phase === "ended") return;
		if (agentDraft.phase === "filled") monitorFilledDraft(agentDraft);
		else clearAgentDraft(agentDraft.instance);
	});

	function handleStoredDraft(stored: StoredOrderDraft) {
		if (!linkDraft) {
			endDraft(
				stored.instance,
				t`The order link hadn't finished opening, so nothing was filled in. Open the link again.`,
			);
			return;
		}
		if (isStoredOrderDraftPastRetention(stored, Date.now())) {
			endDraft(
				stored.instance,
				t`This AI draft is more than 12 hours past its expiry, so it was not filled in. Ask your AI to draft the order again.`,
			);
			return;
		}
		if (
			agentDraft?.instance === stored.instance &&
			(agentDraft.phase === "filled" || agentDraft.phase === "submitted")
		) {
			removeStoredOrderDraft(stored.instance);
			if (agentDraft.phase === "filled") monitorFilledDraft(agentDraft);
			return;
		}
		if (agentDraft && agentDraft.instance !== stored.instance) {
			retireForNewerLink(agentDraft);
			return;
		}
		if (linkDraft.network !== network) {
			endDraft(stored.instance, t`This AI draft is for another network, so it was not filled in.`);
			return;
		}
		prepareDraft(stored, linkDraft);
	}

	/**
	 * A newer link takes over. A form the earlier draft filled and nobody changed is reset; a form it filled that the
	 * user edited, or whose draft already ended or was sent, is kept and the earlier draft turns `ended` (`replaced`),
	 * which blocks orders from that form until it is cleared or the newer draft is filled in. A draft the form does not
	 * hold is dropped.
	 */
	function retireForNewerLink(previous: AgentDraftContext) {
		const onForm = getOrderFormAgentSource() === previous.instance && isOnFilledForm(previous);
		if (onForm && previous.phase === "filled" && isFormAtFill(previous)) {
			resetForm();
			clearAgentDraft(previous.instance);
		} else if (onForm) {
			replaceAgentDraft(previous.instance);
		} else {
			clearAgentDraft(previous.instance);
		}
	}

	function monitorFilledDraft(current: AgentDraftContext) {
		if (!isOnFilledForm(current)) {
			clearAgentDraft(current.instance);
			return;
		}
		if (current.network !== network) {
			endFilledDraft(current, "network", t`The network changed, so the AI draft was cleared.`);
			return;
		}
		if (current.idUsedBeforeSend) {
			endFilledDraft(current, "used", null);
			return;
		}
		if (account) {
			const bound = current.account ?? current.draftAccount;
			if (bound !== null && bound !== account) {
				endFilledDraft(current, "account", t`The account changed, so the AI draft was cleared.`);
				return;
			}
			if (idStatus === "used") {
				endFilledDraft(current, "used", usedNotice());
				return;
			}
			if (current.account !== account || current.idStatus !== idStatus) {
				updateAgentDraft(current.instance, { account, idStatus });
			}
		} else if (current.idStatus !== "unchecked") {
			updateAgentDraft(current.instance, { idStatus: "unchecked" });
		}
		if (current.autoOpen === "done") return;
		const gate = getAutoOpenGate(current);
		if (gate === "never") {
			finishAutoOpen(current.instance);
			updateAgentDraft(current.instance, { autoOpenGate: "never", autoOpen: "done" });
		} else if (gate !== current.autoOpenGate) {
			updateAgentDraft(current.instance, { autoOpenGate: gate });
		}
	}

	function getAutoOpenGate(current: AgentDraftContext): AgentDraftAutoOpenGate {
		if (current.autoOpenGate === "never" || isAutoOpenBlocked(current.instance)) return "never";
		if (!isFormAtFill(current)) return "never";
		if (isResolving) return "wait";
		if (!account) return "never";
		if (legalStatus.data) {
			const { acceptedTerms, userAllowed, canPerformActions } = legalStatus.data;
			if (!acceptedTerms || !userAllowed || !canPerformActions) return "never";
		} else if (legalStatus.isError) {
			return "never";
		} else {
			return "wait";
		}
		if (!geoRestriction.isResolved) return "wait";
		if (geoRestriction.tradeRestricted || geoRestriction.actionsBlocked) return "never";
		if (idStatus === "unused") return "ready";
		return idStatus === "checking" || idStatus === "unchecked" ? "wait" : "never";
	}

	function rulesOutAutoOpen(instance: string, draftAccount: string | null): boolean {
		if (isAutoOpenBlocked(instance)) return true;
		if (document.visibilityState !== "visible" || hasOpenDialog()) return true;
		if (!isResolving && !account) return true;
		if (account && draftAccount && draftAccount !== account) return true;
		if (legalStatus.isError) return true;
		const legal = legalStatus.data;
		if (legal && (!legal.acceptedTerms || !legal.userAllowed || !legal.canPerformActions)) return true;
		if (geoRestriction.isResolved && (geoRestriction.tradeRestricted || geoRestriction.actionsBlocked)) return true;
		return idStatus === "failed";
	}

	function prepareDraft(stored: StoredOrderDraft, link: OrderDraft) {
		const draftAccount = link.account ?? null;
		const otherAccount = Boolean(!isResolving && account && draftAccount && draftAccount !== account);
		if (otherAccount) markAwaitingDraftAccount(stored);
		const autoOpenBlocked = rulesOutAutoOpen(stored.instance, draftAccount);
		if (autoOpenBlocked) blockStoredAutoOpen(stored.instance);
		if (!orderEntryDraftReady || !selectedMarket) return;
		if (selectedMarket.assetId !== link.assetId) {
			if (routeMarket?.assetId !== link.assetId) {
				endDraft(stored.instance, t`The market changed, so the AI draft was cleared.`);
			}
			return;
		}
		const directory = buildDraftMarketDirectory(
			network,
			catalogQueries.allPerpMetas.data,
			catalogQueries.spotMeta.data,
		);
		const matched = directory ? matchDraftMarket(directory, link) : null;
		const entry = matched?.coin === selectedMarket.name ? matched : null;
		const lookup = getDraftMarketLookup(entry !== null, directory !== null, catalogState);
		if (lookup === "not-found") {
			endDraft(stored.instance, t`AI drafts don't support this market yet. You can still place the order yourself.`);
			return;
		}
		if (!entry) return;
		if (!canClaimDraftIds()) {
			endDraft(
				stored.instance,
				t`This browser can't keep a record of AI drafts, so this one wasn't filled in. Open the link in an up-to-date browser that allows site data for ${BRAND_NAME}.`,
			);
			return;
		}
		if (isResolving) return;
		const base: AgentDraftContext = {
			id: link.id,
			instance: stored.instance,
			draftedAt: getDraftedAt(link),
			expiresAt: link.expiresAt * 1000,
			network: link.network,
			account: account ?? draftAccount,
			draftAccount,
			marketIdentity,
			assetId: link.assetId,
			phase: "offered",
			idStatus,
			autoOpen: autoOpenBlocked ? "done" : "pending",
			autoOpenGate: autoOpenBlocked ? "never" : "wait",
			fill: toAgentDraftFormFill(link),
			fillSignature: null,
			formGeneration: getOrderFormGeneration(),
		};
		if (otherAccount || (!account && draftAccount && isAwaitingDraftAccount(stored))) {
			if (agentDraft?.phase !== "account-mismatch") setAgentDraft({ ...base, phase: "account-mismatch" });
			return;
		}
		if (account) {
			const claim = readDraftClaimState(account, link.id);
			if (claim === "pending" || claim === "submitted") {
				endDraft(stored.instance, claim === "pending" ? claimedNotice() : usedNotice());
				return;
			}
			if (idStatus === "checking") return;
			if (idStatus === "used") {
				endDraft(stored.instance, usedNotice());
				return;
			}
			if (idStatus === "failed") {
				if (agentDraft?.phase !== "check-failed") setAgentDraft({ ...base, phase: "check-failed" });
				return;
			}
		}
		const issues = checkOrderDraft({
			market: entry,
			side: link.side,
			type: link.type,
			size: link.size,
			notional: link.notional,
			limitPrice: link.limitPrice,
			takeProfit: link.takeProfit,
			stopLoss: link.stopLoss,
			reduceOnly: link.reduceOnly,
			reference: getDraftReferencePrices(selectedMarket, Date.now()),
		});
		const verdict = getDraftCheckVerdict(issues, link.limitPrice);
		if (verdict.kind === "wait") return;
		if (verdict.kind === "deviation") {
			const deviation = formatPercent(verdict.deviation, 2);
			const limit = formatPercent(verdict.maxDeviation, 0);
			endDraft(
				stored.instance,
				t`This price is ${deviation} from the market price, more than the ${limit} allowed. Ask your AI to draft the order again.`,
			);
			return;
		}
		if (verdict.kind === "rejected") {
			endDraft(stored.instance, t`This AI draft doesn't pass the order checks. Ask your AI to draft the order again.`);
			return;
		}
		if (agentDraft?.fillRequested && agentDraft.fillRequestSignature !== getOrderFormFillSignature()) {
			updateAgentDraft(agentDraft.instance, { fillRequested: false, fillRequestSignature: undefined });
			return;
		}
		if (agentDraft?.phase === "offered" && !agentDraft.fillRequested) return;
		if (!agentDraft?.fillRequested && hasUserOrderInput()) {
			blockStoredAutoOpen(stored.instance);
			setAgentDraft({ ...base, autoOpen: "done", autoOpenGate: "never" });
			return;
		}
		fillDraft(stored, base);
	}

	function fillDraft(stored: StoredOrderDraft, base: AgentDraftContext) {
		beginAutoOpenFill(stored.instance);
		fillOrderForm(base.fill, stored.instance);
		const fillSignature = getOrderFormFillSignature();
		noteAutoOpenFilled(stored.instance, fillSignature);
		setAgentDraft({
			...base,
			phase: "filled",
			fillRequested: false,
			fillRequestSignature: undefined,
			fillSignature,
			formGeneration: getOrderFormGeneration(),
		});
		removeStoredOrderDraft(stored.instance);
		const replaced = getReplacedAgentDraft();
		if (replaced) clearAgentDraft(replaced.instance);
	}

	return null;
}
