import { Trans, useLingui } from "@lingui/react/macro";
import { decodeOrderFragment, matchDraftMarket, type OrderLinkDecodeResult } from "@sairn/hl-core/order-link";
import { Button, buttonVariants } from "@sairn/ui";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PassiveDataPlaceholder } from "@/components/trade/positions/passive-data-placeholder";
import { BRAND_NAME } from "@/config/brand";
import type { PublicNetwork } from "@/config/public-origins";
import {
	buildDraftMarketDirectory,
	type DraftMarketLookup,
	getDraftMarketLookup,
	getOrderLinkProblem,
	type OrderLinkProblem,
} from "@/domain/agents/order-draft";
import {
	blockStoredAutoOpen,
	didOrderLinkOpenFail,
	getOrderLinkOpening,
	isStoredOrderDraftPastRetention,
	readStoredOrderDraft,
	removeStoredOrderDraft,
	type StoredOrderDraft,
	startAutoOpenWatch,
	stopAutoOpenWatch,
	subscribeStoredOrderDraft,
	updateStoredOrderDraft,
} from "@/lib/agents/order-draft-session";
import { switchToOrderLinkNetwork } from "@/lib/agents/order-link-network";
import { cn } from "@/lib/cn";
import { useMarketsInfo } from "@/lib/hyperliquid";
import { getTradePathForMarket } from "@/lib/hyperliquid/market-route";
import { useMarkets } from "@/lib/hyperliquid/markets";
import { useGlobalSettingsActions } from "@/stores/use-global-settings-store";

interface Props {
	network: PublicNetwork;
}

interface OpenedLink {
	record: StoredOrderDraft;
	result: OrderLinkDecodeResult;
}

const SECTION_CLASS = "rounded-24 bg-surface p-4 shadow-raised min-[1001px]:p-5";
const TRADING_LINK_CLASS = cn(buttonVariants({ variant: "outline", intent: "neutral" }));

function openStoredLink(): OpenedLink | null {
	const record = readStoredOrderDraft();
	if (!record) return null;
	return { record, result: decodeOrderFragment(record.fragment, { now: record.openedAt }) };
}

function readOpeningOnServer(): number {
	return 0;
}

function forgetOpenedLink(instance: string | undefined) {
	if (!instance) return;
	removeStoredOrderDraft(instance);
	stopAutoOpenWatch(instance);
}

export function AgentsOrderView({ network }: Props) {
	const opening = useSyncExternalStore(subscribeStoredOrderDraft, getOrderLinkOpening, readOpeningOnServer);
	return <OpenedOrderLink key={opening} network={network} />;
}

function OpenedOrderLink({ network }: Props) {
	const { t } = useLingui();
	const navigate = useNavigate();
	const { setNetwork } = useGlobalSettingsActions();
	const [opened] = useState(openStoredLink);
	const [forwarded, setForwarded] = useState(false);
	const [storageFailed, setStorageFailed] = useState(didOrderLinkOpenFail);
	const [pastRetention, setPastRetention] = useState(false);
	const { catalogQueries, catalogState, retryMarketCatalog } = useMarkets();
	const { getMarketByName } = useMarketsInfo();
	const draft = opened?.result.ok ? opened.result.draft : null;
	const directory = draft
		? buildDraftMarketDirectory(network, catalogQueries.allPerpMetas.data, catalogQueries.spotMeta.data)
		: null;
	const entry = draft && directory && draft.network === network ? matchDraftMarket(directory, draft) : null;
	const market = entry ? getMarketByName(entry.coin) : undefined;
	const lookup =
		draft && draft.network === network
			? getDraftMarketLookup(Boolean(market), directory !== null, catalogState)
			: "wait";
	const problem = getStoredProblem(storageFailed, pastRetention) ?? getProblem(opened, lookup);

	const instance = opened?.record.instance;
	useEffect(() => {
		if (problem) forgetOpenedLink(instance);
		else if (instance) startAutoOpenWatch(instance);
	}, [problem, instance]);

	useEffect(() => {
		if (!opened || !draft || !market || forwarded || storageFailed) return;
		setForwarded(true);
		if (isStoredOrderDraftPastRetention(opened.record, Date.now())) {
			setPastRetention(true);
			return;
		}
		const accepted = updateStoredOrderDraft(opened.record.instance, {
			acceptedAt: Date.now(),
			expiresAt: draft.expiresAt * 1000,
		});
		if (!accepted) {
			setStorageFailed(true);
			return;
		}
		void navigate({
			to: getTradePathForMarket(market),
			replace: true,
			state: (previous) => ({ ...previous, displayedContent: "trade" }),
		});
	}, [opened, draft, market, forwarded, storageFailed, navigate]);

	function handleSwitchNetwork(target: PublicNetwork) {
		if (!opened) return;
		if (!blockStoredAutoOpen(opened.record.instance)) {
			setStorageFailed(true);
			return;
		}
		switchToOrderLinkNetwork(target, opened.record.instance, opened.record.fragment, setNetwork);
	}

	function describeProblem(current: PageProblem): string {
		switch (current) {
			case "missing":
				return t`There's no order to show. Open the order link your AI gave you.`;
			case "damaged":
				return t`This link is incomplete. Ask your AI to generate it again.`;
			case "unsupported":
				return t`This link was made for a different version of ${BRAND_NAME}. Ask your AI to generate it again.`;
			case "invalid":
				return t`This link has a value ${BRAND_NAME} can't use. Ask your AI to draft the order again.`;
			case "expired":
				return t`This draft has expired. Ask your AI to draft it again.`;
			case "clock":
				return t`This link's time is ahead of your device's clock. Check your device's time, or ask your AI to draft it again.`;
			case "market":
				return t`AI drafts don't support this market yet. You can still place the order yourself.`;
			case "storage":
				return t`This browser didn't let ${BRAND_NAME} save the order for this tab, so it wasn't opened. Allow site data for ${BRAND_NAME} and open the link again.`;
		}
	}

	if (problem) {
		return (
			<section className={SECTION_CLASS}>
				<h1 className="text-xl font-bold text-fg">
					<Trans>Order link</Trans>
				</h1>
				<p className="mt-2 text-sm text-fg-muted">{describeProblem(problem)}</p>
				<div className="mt-4">
					<Link to="/" className={TRADING_LINK_CLASS}>
						<Trans>Go to trading</Trans>
					</Link>
				</div>
			</section>
		);
	}

	if (draft && draft.network !== network) {
		const linkNetwork = draft.network === "testnet" ? t`Testnet` : t`Mainnet`;
		const currentNetwork = network === "testnet" ? t`Testnet` : t`Mainnet`;
		return (
			<section className={SECTION_CLASS}>
				<h1 className="text-xl font-bold text-fg">
					<Trans>Order link</Trans>
				</h1>
				<p className="mt-2 text-sm text-fg-muted">
					<Trans>
						This order is for {linkNetwork}. You're on {currentNetwork}. Switch networks to see the order; nothing is
						submitted until you confirm it.
					</Trans>
				</p>
				<dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
					<div className="rounded-16 border border-stroke-weak p-3">
						<dt className="text-xs text-fg-muted">
							<Trans>Order link</Trans>
						</dt>
						<dd className="mt-1 font-medium text-fg">{linkNetwork}</dd>
					</div>
					<div className="rounded-16 border border-stroke-weak p-3">
						<dt className="text-xs text-fg-muted">
							<Trans>{BRAND_NAME} now</Trans>
						</dt>
						<dd className="mt-1 font-medium text-fg">{currentNetwork}</dd>
					</div>
				</dl>
				<div className="mt-4 flex flex-wrap gap-2">
					<Button onClick={() => handleSwitchNetwork(draft.network)}>
						<Trans>Switch to {linkNetwork}</Trans>
					</Button>
					<Link to="/" className={TRADING_LINK_CLASS} onClick={() => forgetOpenedLink(opened?.record.instance)}>
						<Trans>Stay on {currentNetwork}</Trans>
					</Link>
				</div>
			</section>
		);
	}

	function retryMarketList() {
		if (catalogState.canResolveNotFound) {
			void Promise.all([catalogQueries.allPerpMetas.refetch(), catalogQueries.spotMeta.refetch()]);
			return;
		}
		void retryMarketCatalog();
	}

	if (lookup === "unavailable") {
		return (
			<section className={SECTION_CLASS}>
				<h1 className="text-xl font-bold text-fg">
					<Trans>Order link</Trans>
				</h1>
				<p className="mt-2 text-sm text-fg-muted">
					<Trans>Couldn't load the market list. Check your connection and try again.</Trans>
				</p>
				<div className="mt-4">
					<Button onClick={retryMarketList}>
						<Trans>Retry</Trans>
					</Button>
				</div>
			</section>
		);
	}

	return (
		<section className={SECTION_CLASS} aria-busy="true">
			<h1 className="text-xl font-bold text-fg">
				<Trans>Order link</Trans>
			</h1>
			<div className="min-h-24">
				<PassiveDataPlaceholder busy />
			</div>
			<p className="sr-only">
				<Trans>Opening your order</Trans>
			</p>
		</section>
	);
}

type PageProblem = OrderLinkProblem | "market" | "storage";

function getStoredProblem(storageFailed: boolean, pastRetention: boolean): PageProblem | null {
	if (storageFailed) return "storage";
	return pastRetention ? "expired" : null;
}

function getProblem(opened: OpenedLink | null, lookup: DraftMarketLookup): PageProblem | null {
	if (!opened) return "missing";
	if (!opened.result.ok) return getOrderLinkProblem(opened.result.code);
	return lookup === "not-found" ? "market" : null;
}
