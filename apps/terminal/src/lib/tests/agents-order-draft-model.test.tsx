// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { encodeOrderFragment, type OrderDraft } from "@sairn/hl-core/order-link";
import { IDBFactory } from "fake-indexeddb";
import { act, useEffect, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendAgentDraftCommand } from "@/components/agents/order-draft/agent-draft-commands";
import { AgentDraftHost } from "@/components/agents/order-draft/agent-draft-host";
import { AgentDraftSurface } from "@/components/agents/order-draft/agent-draft-surface";
import type { ClientOrderIdClaim, ForcedOrderSubmit } from "@/domain/trade/forced-order-review";
import { useMarketNavigation } from "@/hooks/trade/use-market-navigation";
import { type AgentDraftAutoOpenInput, prepareAgentDraftOrder } from "@/lib/agents/order-draft-bridge";
import { watchOrderFormForAutoOpen } from "@/lib/agents/order-draft-form-watch";
import {
	getAutoOpenWatch,
	readStoredOrderDraft,
	removeStoredOrderDraft,
	resetOrderDraftSessionForTests,
	stopAutoOpenWatch,
	storeOpenedOrderLink,
	updateStoredOrderDraft,
} from "@/lib/agents/order-draft-session";
import { getAgentDraft, getReplacedAgentDraft, setAgentDraft } from "@/stores/use-agent-draft-store";
import {
	getOrderEntryDraftResetToken,
	getOrderEntryFormSnapshot,
	getOrderFormAgentSource,
	getOrderFormFillSignature,
	useOrderEntryActions,
} from "@/stores/use-order-entry-store";
import { installFakeLockManager } from "./harness/fake-lock-manager";
import { createI18nRoot } from "./harness/react";

/**
 * A seeded random walk over the AI-draft lifecycle on the trade page (L2b round 4): the real draft host, hint row and
 * automatic review, the real order-entry and draft stores, session record, bridge and same-browser claims; the
 * account, network answers, market data and the order button's submission are doubles the walk drives. After every
 * step it checks the invariants below, and at the end of each walk that the user can get back to ordering.
 *
 * The exchange's record of draft IDs (`env.exchangeIds`) is kept apart from what this page last heard about one
 * (`env.pageAnswers`): the page learns only from a request it actually makes, the host's ID query when its key changes,
 * it mounts or the user retries, and the submission's own request after its claim (round 5 [25]). Another device and
 * another tab of this browser run the same code: each asks the exchange right before it sends. Every step is atomic,
 * so the walk never draws the one interleaving no client can rule out (two devices that both ask before either sends);
 * ADR 0065 names it as the known limit of the cross-device guarantee.
 *
 * Order IDs are unique per account, not across accounts (round 6 [29]): the exchange's record, the hand-off count, the
 * other tab's and the other device's submissions and the claims are all keyed by the lowercase `account:ID`, and both
 * of the page's queries are answered for the `user` they ask about. A submission's claim may also lose its record while
 * the exchange is asked (browser data cleared, round 6 [28]); such a submission must not go on.
 *
 * Scale it locally with `AGENT_DRAFT_MODEL_RUNS`, `AGENT_DRAFT_MODEL_FOCUS_RUNS`, `AGENT_DRAFT_MODEL_STEPS` and
 * `AGENT_DRAFT_MODEL_SEED`; CI runs the fixed small default.
 */

const OWNER = "0x1111111111111111111111111111111111111111";
const OTHER_OWNER = "0x2222222222222222222222222222222222222222";
const START = 1_800_000_000_000;
const CLAIMS_KEY = "agents-draft-claims-v1";

const RUNS = Number(process.env.AGENT_DRAFT_MODEL_RUNS ?? 30);
const STEPS = Number(process.env.AGENT_DRAFT_MODEL_STEPS ?? 18);
const SEED = Number(process.env.AGENT_DRAFT_MODEL_SEED ?? 20261217);
const FOCUS_RUNS = Number(process.env.AGENT_DRAFT_MODEL_FOCUS_RUNS ?? 400);
const CLAIM_RUNS = Number(process.env.AGENT_DRAFT_MODEL_CLAIM_RUNS ?? 300);

/** Answers to `orderStatus` the page cannot read (round 6 [25]): each must leave the draft unchecked, never used or unused. */
const UNREADABLE_ANSWERS: readonly unknown[] = [
	{ status: "?" },
	{ status: "order" },
	{ status: "order", order: {} },
	{ status: "order", order: { order: {}, status: 5 } },
	{ status: "order", order: { order: {}, status: "" } },
	{ status: "order", order: { status: "filled" } },
	{ status: "order", order: { order: { cloid: `0x${"f".repeat(32)}` }, status: "filled" } },
	[],
	null,
];

/**
 * The events of the claim walks (round 5 [25] and [26]): another tab or device takes the ID while this page's opening
 * is filled, waiting for data or not opened yet, then this page opens the same link again or confirms.
 */
const CLAIM_FOCUS = new Set([
	"open link (plain)",
	"open link (same link again)",
	"other tab claims",
	"other tab releases",
	"other tab submits",
	"another device submits the ID",
	"ID check answers",
	"ID check fails",
	"catalog late",
	"catalog arrives",
	"market data late",
	"market data arrives",
	"edit size",
	"press Fill in",
	"press order",
	"confirm (success)",
	"confirm (unknown)",
	"confirm (not-sent)",
	"leave the trade page",
]);

/**
 * The events of the account walks: a named account seen, replaced and signed out while the market data, the catalog or
 * the reference prices are still missing takes three or four of these in a row, which the full walk rarely draws.
 */
const ACCOUNT_FOCUS = new Set([
	"open link (named-owner)",
	"open link (named-other)",
	"sign in A",
	"sign in B",
	"sign out",
	"wallet resolving",
	"wallet resolved",
	"market data late",
	"market data arrives",
	"catalog late",
	"catalog arrives",
	"prices stale",
	"prices recover",
	"ID check fails",
	"press Retry on a row drawn before the last change",
	"leave the trade page",
]);

const env = vi.hoisted(() => ({
	clock: 0,
	owner: null as string | null,
	isResolving: false,
	market: "BTC" as "BTC" | "ETH",
	pricesFresh: true,
	marketReady: true,
	catalogReady: true,
	queryMode: "answered" as "answered" | "failed" | "fetching",
	/** The `account:ID` pairs (lowercase) the exchange holds an order for. */
	exchangeIds: new Set<string>(),
	/** This page's last answer per `account:ID`: whether the exchange held the ID when the page asked. */
	pageAnswers: new Map<string, boolean>(),
	pageQueryKey: null as string | null,
	freshChecks: 0,
	refetches: 0,
	toastInfo: vi.fn(),
	navigate: vi.fn(),
	/** Components reading the account or the session, told on every render as the real providers would on a change. */
	sessionListeners: new Set<() => void>(),
}));

function subscribeSession(listener: () => void) {
	env.sessionListeners.add(listener);
	return () => env.sessionListeners.delete(listener);
}

const MARKETS: Record<string, { assetId: number; name: string }> = {
	BTC: { assetId: 0, name: "BTC" },
	ETH: { assetId: 1, name: "ETH" },
};

vi.mock("sonner", async (importOriginal) => {
	const actual = await importOriginal<typeof import("sonner")>();
	return { ...actual, toast: Object.assign(vi.fn(), actual.toast, { info: env.toastInfo }) };
});
function idKey(account: string, id: string): string {
	return `${account.toLowerCase()}:${id.toLowerCase()}`;
}

/** Whether the exchange holds an order with this client order ID for this account; another account's says nothing. */
function askExchange(user: string, oid: string): boolean {
	return env.exchangeIds.has(idKey(user, oid));
}

vi.mock("@sairn/hl-react", () => ({
	useInfo: (_method: string, params: { user: string; oid: string }, options: { enabled: boolean }) => {
		const key = options.enabled ? `${params.user.toLowerCase()}:${params.oid.toLowerCase()}` : null;
		if (key !== env.pageQueryKey) {
			env.pageAnswers.clear();
			env.pageQueryKey = key;
		}
		if (key !== null && env.queryMode === "answered" && !env.pageAnswers.has(key)) {
			env.pageAnswers.set(key, askExchange(params.user, params.oid));
		}
		const refetch = () => {
			env.refetches += 1;
			if (key !== null && env.queryMode === "answered") env.pageAnswers.set(key, askExchange(params.user, params.oid));
		};
		if (env.queryMode === "fetching") {
			return {
				data: undefined,
				isSuccess: false,
				isError: false,
				fetchStatus: "fetching",
				dataUpdatedAt: 0,
				errorUpdatedAt: 0,
				refetch,
			};
		}
		if (env.queryMode === "failed") {
			return {
				data: undefined,
				isSuccess: false,
				isError: true,
				fetchStatus: "idle",
				dataUpdatedAt: 0,
				errorUpdatedAt: env.clock + 1,
				refetch,
			};
		}
		const used = key !== null && env.pageAnswers.get(key) === true;
		return {
			data: used ? { status: "order", order: { order: {}, status: "filled" } } : { status: "unknownOid" },
			isSuccess: true,
			isError: false,
			fetchStatus: "idle",
			dataUpdatedAt: env.clock + 1,
			errorUpdatedAt: 0,
			refetch,
		};
	},
}));
vi.mock("@/lib/hyperliquid", () => ({
	useHyperliquid: () => {
		const owner = useSyncExternalStore(subscribeSession, () => env.owner);
		return { clientKey: owner ?? "disconnected", sessionMode: owner ? "wallet" : "disconnected" };
	},
	useLegalStatus: () => ({ data: { acceptedTerms: true, userAllowed: true, canPerformActions: true } }),
	useMarketsInfo: () => ({
		getMarketByName: (name: string) => MARKETS[name],
		getMarketInfo: () => undefined,
	}),
	useSelectedMarketInfo: () => {
		if (!env.marketReady) return { data: undefined };
		const receivedAt = env.pricesFresh ? env.clock : env.clock - 60_000;
		const price = env.market === "BTC" ? "100000" : "3000";
		return {
			data: {
				...MARKETS[env.market],
				kind: "perp",
				markPx: price,
				midPx: price,
				markPriceStatus: "success",
				markPriceReceivedAt: receivedAt,
				midPriceReceivedAt: receivedAt,
			},
		};
	},
}));
vi.mock("@/lib/hyperliquid/markets", async () => {
	const { AUTHORITATIVE_CATALOG_STATE, catalogPerpMeta, catalogSpotMeta } = await import(
		"./harness/agent-draft-catalog"
	);
	return {
		useMarkets: () => ({
			catalogState: env.catalogReady
				? AUTHORITATIVE_CATALOG_STATE
				: { ...AUTHORITATIVE_CATALOG_STATE, status: "loading", canResolveNotFound: false },
			catalogQueries: {
				allPerpMetas: {
					data: env.catalogReady
						? [
								catalogPerpMeta([
									{ name: "BTC", szDecimals: 5, maxLeverage: 40 },
									{ name: "ETH", szDecimals: 4, maxLeverage: 25 },
								]),
							]
						: undefined,
				},
				spotMeta: { data: catalogSpotMeta([{ name: "USDC", index: 0, szDecimals: 8 }]) },
			},
		}),
	};
});
vi.mock("@/providers/exchange-scope", () => ({
	useExchangeScope: () => ({
		routeMarketName: env.market,
		marketName: env.market,
		scope: "perp",
		setScope: vi.fn(),
	}),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
	...(await importOriginal<typeof import("@tanstack/react-router")>()),
	useNavigate: () => env.navigate,
	useLocation: () => ({ pathname: `/trade/${env.market}` }),
}));
vi.mock("@/stores/use-global-settings-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/stores/use-global-settings-store")>()),
	useIsTestnet: () => false,
}));
vi.mock("@/hooks/wallet/use-wallet-session", () => ({
	useWalletSession: () => ({ isResolving: useSyncExternalStore(subscribeSession, () => env.isResolving) }),
}));
vi.mock("@/hooks/use-geo-restriction", () => ({
	useGeoRestriction: () => ({ isResolved: true, tradeRestricted: false, actionsBlocked: false }),
}));

/** A seeded generator (mulberry32), so a failing walk is replayed from its seed. */
function createRandom(seed: number) {
	let state = seed >>> 0;
	function next() {
		state = (state + 0x6d2b79f5) >>> 0;
		let value = state;
		value = Math.imul(value ^ (value >>> 15), value | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
	}
	return {
		next,
		pick<T>(items: readonly T[]): T {
			return items[Math.floor(next() * items.length)];
		},
	};
}

type Page = "away" | "loading" | "ready";
type LinkVariant =
	| "plain"
	| "manual"
	| "named-owner"
	| "named-other"
	| "other-market"
	| "expired"
	| "abandoned"
	| "storage-fail"
	| "same link again";
type Outcome = "success" | "unknown" | "not-sent";

interface PendingReview {
	forced: ForcedOrderSubmit;
	token: ReturnType<typeof getOrderEntryDraftResetToken>;
	account: string;
}

let actions: ReturnType<typeof useOrderEntryActions>;
let navigateToMarket: ReturnType<typeof useMarketNavigation>;

interface ProbeProps {
	page: Page;
	surfaceKey: number;
	readAutoOpenInput: () => AgentDraftAutoOpenInput;
	openReview: () => void;
}

function Probe({ page, surfaceKey, readAutoOpenInput, openReview }: ProbeProps) {
	actions = useOrderEntryActions();
	navigateToMarket = useMarketNavigation();
	useEffect(() => (page === "away" ? undefined : watchOrderFormForAutoOpen()), [page]);
	if (page === "away") return null;
	return (
		<>
			{page === "ready" ? <AgentDraftHost orderEntryDraftReady /> : null}
			{page === "ready" ? (
				<AgentDraftSurface
					key={surfaceKey}
					variant="desktop"
					readAutoOpenInput={readAutoOpenInput}
					openReview={openReview}
				/>
			) : null}
		</>
	);
}

function identity() {
	return env.owner ? ({ network: "Mainnet", accountAddress: env.owner } as const) : null;
}

class Walk {
	page: Page = "ready";
	surfaceKey = 0;
	pending: PendingReview | null = null;
	dialog: HTMLElement | null = null;
	sentWithId = new Map<string, number>();
	sentOrdinary = 0;
	userForm: string | null = null;
	nextId = 1;
	/** The ID of the last link opened: "same link again" opens it once more (a released claim must not block it). */
	lastLinkId: string | null = null;
	ids = new Map<string, string>();
	/** The account each opening's link names, when it names one. */
	namedAccounts = new Map<string, string>();
	/** Openings whose named account the host saw another account replace, before that account signed in. */
	awaitingNamed = new Set<string>();
	/** Openings a newer link took over while the form did not hold them or held them unedited: the user's action. */
	superseded = new Set<string>();
	/** Openings that existed while a claim record on their ID was in this browser's storage (round 5 [26]). */
	claimSeen = new Set<string>();
	/**
	 * The user pressed Fill in on this opening while the form was `form`: the host may fill it later, once its data
	 * arrives, as long as the form is still the one the user saw (round 3 [18]).
	 */
	fillPermission: { instance: string; form: string } | null = null;
	log: string[] = [];
	/** The accounts the submission's own exchange checks asked about, in order. */
	checkedAccounts: string[] = [];
	stepAllowsFormChange = false;
	stepAllowsDrop = false;

	constructor(
		readonly root: Root,
		readonly random: ReturnType<typeof createRandom>,
		readonly focus: ReadonlySet<string> | null = null,
		/** Event names to run in order instead of drawing them; the submission's exchange check then always answers. */
		readonly script: string[] | null = null,
	) {}

	async render() {
		await act(async () => {
			for (const listener of env.sessionListeners) listener();
			this.root.render(
				<Probe
					page={this.page}
					surfaceKey={this.surfaceKey}
					readAutoOpenInput={() => ({
						active: true,
						surfaceDialogOpen: this.pending !== null,
						stage: "submit",
						isMarkReady: true,
						canSubmit: true,
					})}
					openReview={() => this.pressOrder("auto")}
				/>,
			);
		});
		await act(async () => {
			await Promise.resolve();
		});
	}

	/** One order carrying the ID reached the exchange for this account, and the exchange now holds it. */
	countHandoff(account: string, id: string) {
		const key = idKey(account, id);
		this.sentWithId.set(key, (this.sentWithId.get(key) ?? 0) + 1);
		env.exchangeIds.add(key);
	}

	newDraft(variant: LinkVariant): OrderDraft {
		const id =
			variant === "same link again" && this.lastLinkId
				? this.lastLinkId
				: `0x53410100${String(this.nextId++).padStart(24, "0")}`;
		this.lastLinkId = id;
		const market = variant === "other-market" ? "ETH" : "BTC";
		const price = market === "BTC" ? "99000" : "2990";
		return {
			network: "mainnet",
			market: `perp:${market}`,
			assetId: MARKETS[market].assetId,
			side: "buy",
			type: this.random.next() < 0.5 ? "limit" : "market",
			...(this.random.next() < 0.5 ? { tif: "Gtc", limitPrice: price } : {}),
			reduceOnly: false,
			size: "0.01",
			expiresAt: Math.floor(env.clock / 1000) + (variant === "expired" ? -10 : 300),
			id: id as `0x${string}`,
			...(variant === "named-owner" ? { account: OWNER as `0x${string}` } : {}),
			...(variant === "named-other" ? { account: OTHER_OWNER as `0x${string}` } : {}),
		} as OrderDraft;
	}

	normalizeDraft(draft: OrderDraft): OrderDraft {
		if (draft.type === "market") {
			const { limitPrice: _price, tif: _tif, ...rest } = draft as OrderDraft & { limitPrice?: string; tif?: string };
			return rest as OrderDraft;
		}
		if (!draft.limitPrice) return { ...draft, tif: "Gtc", limitPrice: draft.market === "perp:BTC" ? "99000" : "2990" };
		return draft;
	}

	leavePage() {
		this.page = "away";
		this.pending = null;
		env.pageAnswers.clear();
		env.pageQueryKey = null;
	}

	async leaveAndRender() {
		this.leavePage();
		await this.render();
	}

	/** The trade page mounts again: the panel claims its market (the draft code is not loaded yet). */
	returnToPage() {
		this.page = "loading";
		if (getOrderEntryDraftResetToken().marketIdentity !== `perp:${env.market}`) {
			this.stepAllowsFormChange = true;
			this.stepAllowsDrop = true;
		}
		act(() => actions.resetFormForMarket(`perp:${env.market}`));
	}

	async openLink(variant: LinkVariant) {
		this.leavePage();
		await this.render();
		const marker = getOrderFormAgentSource();
		const current = getAgentDraft();
		const unedited =
			current?.phase === "filled" &&
			current.instance === marker &&
			current.fillSignature === getOrderFormFillSignature();
		for (const instance of liveOpenings()) if (instance !== marker || unedited) this.superseded.add(instance);
		const draft = this.normalizeDraft(this.newDraft(variant));
		if (variant === "storage-fail") {
			const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
				throw new Error("quota");
			});
			storeOpenedOrderLink(encodeOrderFragment(draft), env.clock);
			setItem.mockRestore();
			return;
		}
		storeOpenedOrderLink(encodeOrderFragment(draft), env.clock, { autoOpenBlocked: variant === "manual" });
		const instance = readStoredOrderDraft()?.instance;
		if (!instance) return;
		this.ids.set(instance, draft.id);
		if (variant === "named-owner") this.namedAccounts.set(instance, OWNER);
		if (variant === "named-other") this.namedAccounts.set(instance, OTHER_OWNER);
		if (variant === "expired") {
			removeStoredOrderDraft(instance);
			stopAutoOpenWatch(instance);
			return;
		}
		if (variant === "abandoned") return;
		updateStoredOrderDraft(instance, { acceptedAt: env.clock, expiresAt: draft.expiresAt * 1000 });
		if (variant === "other-market") env.market = "ETH";
		else env.market = "BTC";
	}

	pressOrder(from: "button" | "auto") {
		if (this.pending) return;
		const forced = prepareAgentDraftOrder(getOrderFormAgentSource(), identity);
		this.log.push(`  press(${from}) -> ${describeForced(forced)}`);
		count(`press:${from}:${describeForced(forced).replace(/\(.*\)/, "")}`);
		if (forced === "blocked" || forced === "unloaded") return;
		if (forced === undefined) {
			if (getOrderFormAgentSource() !== null) throw new Error("an ordinary order from a form an AI draft filled");
			const outcome = this.random.pick<Outcome>(["success", "unknown", "not-sent"]);
			if (outcome !== "not-sent") this.sentOrdinary += 1;
			if (outcome === "success") {
				this.stepAllowsFormChange = true;
				actions.resetFormIfCurrent(getOrderEntryDraftResetToken());
			}
			return;
		}
		const account = identity()?.accountAddress;
		if (!account) throw new Error("a forced review without an account");
		this.pending = { forced, token: getOrderEntryDraftResetToken(), account };
	}

	async confirm(outcome: Outcome) {
		const pending = this.pending;
		if (!pending) return;
		this.pending = null;
		const { forced, token } = pending;
		const current = identity();
		if (!current || current.accountAddress.toLowerCase() !== forced.review.accountAddress.toLowerCase()) {
			forced.onSettled?.({ handedOff: false });
			return;
		}
		const now = getOrderEntryDraftResetToken();
		if (now.marketIdentity !== token.marketIdentity || now.draftRevision !== token.draftRevision) {
			forced.onSettled?.({ handedOff: false });
			return;
		}
		let claim: ClientOrderIdClaim | null = null;
		const sentAs = forced.review.accountAddress;
		if (forced.claimClientOrderId) {
			const answer = this.script
				? "exchange"
				: this.random.pick([
						"exchange",
						"exchange",
						"exchange",
						"exchange",
						"exchange",
						"fails",
						"unreadable",
						"clears browser data",
					] as const);
			const result = await forced.claimClientOrderId({
				network: "Mainnet",
				info: {
					orderStatus: async ({ user, oid }) => {
						env.freshChecks += 1;
						this.checkedAccounts.push(user.toLowerCase());
						count(`fresh check:${answer}`);
						if (answer === "fails") throw new Error("network");
						if (answer === "unreadable") return this.random.pick(UNREADABLE_ANSWERS);
						if (answer === "clears browser data") localStorage.removeItem(CLAIMS_KEY);
						return askExchange(user, oid)
							? { status: "order", order: { order: { cloid: oid }, status: "filled", statusTimestamp: env.clock } }
							: { status: "unknownOid" };
					},
				},
			});
			count(`claim:${typeof result === "object" && result !== null ? "claimed" : String(result)}`);
			if (answer === "clears browser data" && typeof result === "object" && result !== null) {
				throw new Error("a submission whose claim was cleared during the exchange check went on");
			}
			if (result === "used") {
				this.stepAllowsDrop = true;
				this.stepAllowsFormChange = true;
			}
			if (result === null || typeof result === "string") {
				forced.onSettled?.({ handedOff: false });
				return;
			}
			claim = result;
			if (!claim.isCurrent()) {
				await claim.settle(false);
				forced.onSettled?.({ handedOff: false });
				return;
			}
		}
		const handedOff = outcome !== "not-sent";
		if (handedOff) {
			count(forced.clientOrderId ? "sent with ID" : "sent forced without ID");
			if (forced.clientOrderId) this.countHandoff(sentAs, forced.clientOrderId);
			else this.sentOrdinary += 1;
		}
		if (outcome === "success") actions.resetFormIfCurrent(token);
		await claim?.settle(handedOff);
		forced.onSettled?.({ handedOff });
	}

	currentDraftId(): string | null {
		const record = readStoredOrderDraft();
		if (record) return this.ids.get(record.instance) ?? null;
		return getAgentDraft()?.id ?? null;
	}

	/**
	 * Another tab of this browser. Its submission claims the ID (`pending`, seen here through a storage event), asks the
	 * exchange as this page does, then records `submitted` and sends, or releases the claim when the exchange already
	 * holds the ID.
	 */
	otherTab(kind: "claim" | "release" | "submit") {
		const claims = JSON.parse(localStorage.getItem(CLAIMS_KEY) ?? "{}") as Record<
			string,
			{ token: string; state: string; expiresAt: number }
		>;
		if (kind === "release") {
			const held = Object.keys(claims).find(
				(key) => claims[key].token === "other-tab" && claims[key].state === "pending",
			);
			if (!held) return;
			delete claims[held];
			this.writeClaims(claims);
			return;
		}
		const draft = getAgentDraft();
		const id = draft?.id ?? this.currentDraftId() ?? this.lastLinkId;
		if (!id) return;
		const account = (draft?.account ?? draft?.draftAccount ?? env.owner ?? OWNER).toLowerCase();
		const expiresAt = draft?.expiresAt ?? env.clock + 300_000;
		const key = `${account}:${id.toLowerCase()}`;
		const existing = claims[key];
		if (kind === "claim") {
			if (existing) return;
			claims[key] = { token: "other-tab", state: "pending", expiresAt };
		} else {
			if (existing && !(existing.token === "other-tab" && existing.state === "pending")) return;
			if (!existing) {
				claims[key] = { token: "other-tab", state: "pending", expiresAt };
				this.writeClaims(claims);
			}
			if (askExchange(account, id)) {
				count("other tab found the ID used");
				delete claims[key];
			} else {
				claims[key] = { token: "other-tab", state: "submitted", expiresAt };
				this.countHandoff(account, id);
			}
		}
		this.writeClaims(claims);
	}

	/**
	 * Writes the claims and tells this page as a storage event would. An opening whose ID the written value claims and
	 * that ends while the event is handled ended for a claim it had (invariant 10).
	 */
	writeClaims(claims: Record<string, { token: string; state: string; expiresAt: number }>) {
		const claimedKeys = new Set(Object.keys(claims));
		const live = [...liveOpenings()].filter((instance) => isOpeningClaimed(this, instance, claimedKeys));
		const newValue = Object.keys(claims).length === 0 ? null : JSON.stringify(claims);
		if (newValue === null) localStorage.removeItem(CLAIMS_KEY);
		else localStorage.setItem(CLAIMS_KEY, newValue);
		act(() => {
			window.dispatchEvent(new StorageEvent("storage", { key: CLAIMS_KEY, newValue }));
		});
		for (const instance of live) if (isEndedForClaim(instance, liveOpenings())) this.claimSeen.add(instance);
	}

	hintButtons(): HTMLButtonElement[] {
		return [...document.querySelectorAll<HTMLButtonElement>('[data-slot="agent-draft-hint"] button')];
	}

	pressHint(name: string): boolean {
		const button = this.hintButtons().find((candidate) => candidate.textContent === name);
		if (!button) return false;
		act(() => button.click());
		return true;
	}

	setVisibility(state: "visible" | "hidden") {
		Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
		act(() => {
			document.dispatchEvent(new Event("visibilitychange"));
		});
	}

	/** One random step; returns its name. */
	async step(): Promise<string> {
		const r = this.random;
		this.stepAllowsFormChange = false;
		this.stepAllowsDrop = false;
		const scripted = this.script?.shift();
		if (scripted === "return to the trade page") {
			this.returnToPage();
			return scripted;
		}
		if (scripted === "draft code loads") {
			this.page = "ready";
			return scripted;
		}
		if (!this.script && this.page === "away" && r.next() < 0.8) {
			this.returnToPage();
			return "return to the trade page";
		}
		if (!this.script && this.page === "loading" && r.next() < 0.6) {
			this.page = "ready";
			return "draft code loads";
		}
		if (!this.script && this.pending && r.next() < 0.4) {
			const outcome = r.pick<Outcome | "cancel">(["success", "success", "unknown", "not-sent", "cancel"]);
			if (outcome === "cancel") {
				this.pending = null;
				return "cancel review";
			}
			this.stepAllowsFormChange = outcome === "success";
			await act(async () => {
				await this.confirm(outcome);
			});
			return `confirm (${outcome})`;
		}
		const events: Array<[number, string, () => void | Promise<void>]> = [
			[6, "edit size", () => act(() => actions.setSize(r.pick(["0.02", "0.03", "0.05"])))],
			[2, "edit limit price", () => act(() => actions.setLimitPrice(r.pick(["98000", "98500"])))],
			[
				2,
				"edit order type",
				() => act(() => actions.setOrderType(r.pick(["twap", "scale", "limit", "market"] as const))),
			],
			[
				2,
				"clear form",
				() => {
					this.stepAllowsFormChange = true;
					this.stepAllowsDrop = true;
					act(() => actions.resetForm());
				},
			],
			[
				2,
				"change market",
				() => {
					this.stepAllowsFormChange = true;
					this.stepAllowsDrop = true;
					const target = env.market === "BTC" ? "ETH" : "BTC";
					act(() => navigateToMarket(target));
					env.market = target;
					act(() => actions.resetFormForMarket(`perp:${target}`));
				},
			],
			[
				2,
				"prices stale",
				() => {
					env.pricesFresh = false;
				},
			],
			[
				2,
				"prices recover",
				() => {
					env.pricesFresh = true;
				},
			],
			[
				2,
				"catalog late",
				() => {
					env.catalogReady = false;
				},
			],
			[
				2,
				"market data late",
				() => {
					env.marketReady = false;
				},
			],
			[
				2,
				"market data arrives",
				() => {
					env.marketReady = true;
				},
			],
			[
				2,
				"catalog arrives",
				() => {
					env.catalogReady = true;
				},
			],
			[
				2,
				"sign out",
				() => {
					env.owner = null;
					env.isResolving = false;
				},
			],
			[
				3,
				"sign in A",
				() => {
					env.owner = OWNER;
					env.isResolving = false;
				},
			],
			[
				2,
				"sign in B",
				() => {
					env.owner = OTHER_OWNER;
					env.isResolving = false;
				},
			],
			[
				1,
				"wallet resolving",
				() => {
					env.isResolving = true;
				},
			],
			[
				1,
				"wallet resolved",
				() => {
					env.isResolving = false;
				},
			],
			[1, "other tab claims", () => this.otherTab("claim")],
			[1, "other tab releases", () => this.otherTab("release")],
			[1, "other tab submits", () => this.otherTab("submit")],
			[
				2,
				"ID check answers",
				() => {
					if (env.queryMode !== "answered") env.pageAnswers.clear();
					env.queryMode = "answered";
				},
			],
			[
				2,
				"another device submits the ID",
				() => {
					const id = this.currentDraftId();
					if (!id) return;
					const draft = getAgentDraft();
					const bound = draft?.id === id ? (draft.account ?? draft.draftAccount) : null;
					const account =
						bound ?? (this.random.next() < 0.3 ? this.random.pick([OWNER, OTHER_OWNER]) : (env.owner ?? OWNER));
					if (askExchange(account, id)) return;
					count(`another device sent as ${account === env.owner ? "the page's account" : "another account"}`);
					this.countHandoff(account, id);
				},
			],
			[
				1,
				"ID check fails",
				() => {
					env.queryMode = "failed";
				},
			],
			[
				1,
				"ID check in progress",
				() => {
					env.queryMode = "fetching";
				},
			],
			...(
				[
					"plain",
					"manual",
					"named-owner",
					"named-other",
					"other-market",
					"expired",
					"abandoned",
					"storage-fail",
					"same link again",
				] as const
			).map(
				(variant) =>
					[
						variant === "plain" ? 8 : 2,
						`open link (${variant})`,
						async () => {
							this.stepAllowsDrop = true;
							await this.openLink(variant);
						},
					] as [number, string, () => Promise<void>],
			),
			[
				3,
				"press Fill in",
				() => {
					this.stepAllowsFormChange = true;
					const offered = getAgentDraft();
					const form = JSON.stringify(getOrderEntryFormSnapshot());
					if (this.pressHint("Fill in") && offered?.phase === "offered") {
						this.fillPermission = { instance: offered.instance, form };
					}
				},
			],
			[
				2,
				"press Ignore",
				() => {
					this.stepAllowsDrop = true;
					this.pressHint("Ignore");
				},
			],
			[
				2,
				"press Clear",
				() => {
					this.stepAllowsFormChange = true;
					this.stepAllowsDrop = true;
					this.pressHint("Clear");
				},
			],
			[1, "press Retry", () => void this.pressHint("Retry")],
			[1, "press Dismiss", () => void this.pressHint("Dismiss")],
			[
				1,
				"press Retry on a row drawn before the last change",
				() => {
					const instance = getAgentDraft()?.instance;
					if (instance) act(() => sendAgentDraftCommand("retry", instance));
				},
			],
			[
				1,
				"page hidden and back",
				() => {
					this.setVisibility("hidden");
					this.setVisibility("visible");
				},
			],
			[
				1,
				"another dialog opens or closes",
				async () => {
					if (this.dialog) {
						const dialog = this.dialog;
						this.dialog = null;
						await act(async () => dialog.remove());
						return;
					}
					const dialog = document.createElement("div");
					dialog.setAttribute("role", "dialog");
					this.dialog = dialog;
					await act(async () => {
						document.body.append(dialog);
					});
				},
			],
			[1, "leave the trade page", () => this.leaveAndRender()],
			[
				1,
				"breakpoint remount",
				() => {
					this.surfaceKey += 1;
					this.pending = null;
				},
			],
			[
				2,
				"time +30s",
				() => {
					env.clock += 30_000;
				},
			],
			[
				1,
				"time past expiry",
				() => {
					env.clock += 6 * 60_000;
				},
			],
			[
				1,
				"time past 12 hours",
				() => {
					env.clock += 12 * 60 * 60_000 + 60_000;
				},
			],
			[
				8,
				"press order",
				() => {
					if (this.page !== "away") act(() => this.pressOrder("button"));
				},
			],
			[
				1,
				"cancel review",
				() => {
					this.pending = null;
				},
			],
			...(["success", "unknown", "not-sent"] as const).map(
				(outcome) =>
					[
						outcome === "success" ? 4 : 2,
						`confirm (${outcome})`,
						async () => {
							this.stepAllowsFormChange = outcome === "success";
							await act(async () => {
								await this.confirm(outcome);
							});
						},
					] as [number, string, () => Promise<void>],
			),
		];
		for (const name of this.focus ?? []) {
			if (!events.some(([, event]) => event === name)) throw new Error(`no event named ${name}`);
		}
		if (scripted !== undefined) {
			const event = events.find(([, name]) => name === scripted);
			if (!event) throw new Error(`no event named ${scripted}`);
			await event[2]();
			return scripted;
		}
		const drawn = this.focus ? events.filter(([, name]) => this.focus?.has(name)) : events;
		const total = drawn.reduce((sum, [weight]) => sum + weight, 0);
		let roll = r.next() * total;
		for (const [weight, name, run] of drawn) {
			roll -= weight;
			if (roll > 0) continue;
			await run();
			return name;
		}
		return "nothing";
	}
}

/** What the order button would submit through, inside `act` because a filled draft past its claim window ends here. */
function askOrderButton(source: string | null): ReturnType<typeof prepareAgentDraftOrder> {
	let answer: ReturnType<typeof prepareAgentDraftOrder>;
	act(() => {
		answer = prepareAgentDraftOrder(source, identity);
	});
	return answer;
}

function describeForced(forced: ReturnType<typeof prepareAgentDraftOrder>): string {
	if (forced === undefined || typeof forced === "string") return String(forced);
	return forced.clientOrderId ? `forced(${forced.clientOrderId.slice(-4)})` : "forced(no ID)";
}

function describeState(walk: Walk): string {
	const draft = getAgentDraft();
	const replaced = getReplacedAgentDraft();
	const record = readStoredOrderDraft();
	return JSON.stringify({
		page: walk.page,
		owner: env.owner?.slice(0, 4) ?? null,
		resolving: env.isResolving,
		market: env.market,
		marketData: env.marketReady,
		catalog: env.catalogReady,
		query: env.queryMode,
		marker: getOrderFormAgentSource()?.slice(0, 6) ?? null,
		record: record ? { instance: record.instance.slice(0, 6), accepted: Boolean(record.acceptedAt) } : null,
		draft: draft
			? { instance: draft.instance.slice(0, 6), phase: draft.phase, id: draft.idStatus, end: draft.endReason }
			: null,
		replaced: replaced ? replaced.instance.slice(0, 6) : null,
		size: getOrderEntryFormSnapshot().size,
		hint: document.querySelector('[data-slot="agent-draft-hint"]')?.textContent ?? null,
	});
}

function endReasonOf(instance: string) {
	for (const draft of [getAgentDraft(), getReplacedAgentDraft()])
		if (draft?.instance === instance) return draft.endReason;
	return undefined;
}

/** An opening that is gone or ended because another tab claimed its ID (or for any reason while the claim's event was handled). */
function isEndedForClaim(instance: string, live: Set<string>): boolean {
	return !live.has(instance) || endReasonOf(instance) === "claimed";
}

/**
 * Whether a claim record stands on the opening's ID for an account the host could have asked about in this step: the
 * host reads and subscribes to claims under the signed-in account only.
 */
function isOpeningClaimed(
	walk: Walk,
	instance: string,
	claimedKeys: ReadonlySet<string>,
	accounts: ReadonlyArray<string | null> = [env.owner],
): boolean {
	const id = openingId(walk, instance);
	if (!id) return false;
	return accounts.some((account) => account !== null && claimedKeys.has(idKey(account, id)));
}

function openingId(walk: Walk, instance: string): string | undefined {
	for (const draft of [getAgentDraft(), getReplacedAgentDraft()])
		if (draft?.instance === instance) return draft.id.toLowerCase();
	return walk.ids.get(instance)?.toLowerCase();
}

/** The openings whose context the user still has to act on: the stored link, and any draft not yet sent. */
function liveOpenings(): Set<string> {
	const openings = new Set<string>();
	const record = readStoredOrderDraft();
	if (record) openings.add(record.instance);
	const draft = getAgentDraft();
	if (draft && draft.phase !== "submitted") openings.add(draft.instance);
	const replaced = getReplacedAgentDraft();
	if (replaced) openings.add(replaced.instance);
	return openings;
}

const stats = new Map<string, number>();
let currentStep = "";
function count(key: string) {
	stats.set(key, (stats.get(key) ?? 0) + 1);
}

async function runWalk(
	root: Root,
	seed: number,
	steps: number,
	focus: ReadonlySet<string> | null = null,
	script: string[] | null = null,
): Promise<{ log: string[]; walk: Walk }> {
	const walk = new Walk(root, createRandom(seed), focus, script);
	await walk.render();
	act(() => {
		actions.resetFormForMarket("perp:BTC");
		actions.resetForm();
	});
	await walk.render();
	for (let index = 0; index < steps; index += 1) {
		const before = liveOpenings();
		const openedBefore = new Set(walk.ids.keys());
		const claimedBefore = new Set([...before].filter((instance) => endReasonOf(instance) === "claimed"));
		const unacceptedRecord = readStoredOrderDraft();
		const unacceptedBefore = unacceptedRecord?.acceptedAt === undefined ? unacceptedRecord?.instance : undefined;
		const formBefore = JSON.stringify(getOrderEntryFormSnapshot());
		const markerBefore = getOrderFormAgentSource();
		const ownerBefore = env.owner;
		const refetchesBefore = env.refetches;
		env.toastInfo.mockClear();
		currentStep = `${seed}#${index + 1}`;
		const fail = (message: string): never => {
			throw new Error(`seed ${seed}: ${message}\n${walk.log.join("\n")}`);
		};
		let name = "";
		try {
			name = await walk.step();
			await walk.render();
			await walk.render();
		} catch (error) {
			walk.log.push(`${index + 1}. ${name || "(step)"} threw`);
			fail(String(error));
		}
		walk.log.push(`${index + 1}. ${name} => ${describeState(walk)}`);
		count(`phase:${getAgentDraft()?.phase ?? "none"}`);
		if (getReplacedAgentDraft()) count("replaced");
		if (getOrderFormAgentSource() !== null && !getAgentDraft() && !getReplacedAgentDraft()) count("orphan");
		const marker = getOrderFormAgentSource();
		const formAfter = JSON.stringify(getOrderEntryFormSnapshot());
		const noticed = env.toastInfo.mock.calls.length > 0;

		// 1 and 6: a form an AI draft filled is never an ordinary order; any other form always is.
		const answer = askOrderButton(marker);
		if (marker !== null && answer === undefined) fail("a marked form would submit as an ordinary order");
		if (marker === null && answer !== undefined) fail(`an unmarked form submits through ${describeForced(answer)}`);
		// 2: within one account an ID reaches the exchange at most once, from this tab, another tab or another device;
		// the same ID under two accounts is two orders (round 6 [29]).
		for (const [key, count] of walk.sentWithId) if (count > 1) fail(`draft ID ${key} handed off ${count} times`);
		// 3: the user's own input changes only by the user's action (Fill in, clearing, a market change, a sent order).
		// The order type is remembered with the side and size unit, not counted as input, so a fill may replace it.
		if (name.startsWith("edit") && name !== "edit order type") walk.userForm = formAfter;
		else if (name === "edit order type") {
			if (walk.userForm !== null) walk.userForm = formAfter;
		} else if (walk.userForm !== null && formAfter !== formBefore) {
			const permitted =
				walk.fillPermission !== null &&
				marker === walk.fillPermission.instance &&
				markerBefore !== marker &&
				formBefore === walk.fillPermission.form;
			if (!walk.stepAllowsFormChange && !permitted) fail("the user's input changed without the user's action");
			walk.userForm = null;
		} else if (walk.stepAllowsFormChange && formAfter !== formBefore) walk.userForm = null;
		if (marker !== null && marker !== markerBefore) walk.userForm = null;
		// 4: an opening the user still has to act on disappears only by the user's action or with a notice.
		const after = liveOpenings();
		const refilled = marker !== null && marker !== markerBefore;
		if (walk.stepAllowsDrop && markerBefore !== null && marker !== markerBefore) walk.superseded.add(markerBefore);
		for (const instance of before) {
			if (after.has(instance) || getAgentDraft()?.instance === instance || walk.superseded.has(instance)) continue;
			if (!walk.stepAllowsDrop && !noticed && !refilled) fail(`opening ${instance.slice(0, 6)} vanished silently`);
		}
		// 5: no watch stays behind once nothing can open the review by itself.
		const watch = getAutoOpenWatch();
		if (watch) {
			const record = readStoredOrderDraft();
			const draft = getAgentDraft();
			const capable =
				record?.instance === watch.instance ||
				(draft?.instance === watch.instance && draft.autoOpen === "pending" && draft.phase === "filled");
			if (!capable) fail(`the auto-open watch of ${watch.instance.slice(0, 6)} stayed behind`);
		}
		// 10: an opening ends for another tab's claim only while that claim stands, for the account the host asked about
		// (round 6 [29]): when the claim's event arrives, or
		// when the opening is prepared and reads it from storage (round 5 [26]). A claim released before, or one an
		// earlier opening of the same link saw, never ends it. A stored link `/agents/order` never accepted is removed by
		// the trade page whatever happens, so a claim notice for another opening in the same step does not count for it.
		const claimNotice = env.toastInfo.mock.calls.some(([text]) =>
			/from another tab|already submitted from this browser/.test(String(text)),
		);
		const storedClaims = new Set(Object.keys(JSON.parse(localStorage.getItem(CLAIMS_KEY) ?? "{}")));
		const openedNow = [...walk.ids.keys()].filter((instance) => !openedBefore.has(instance));
		for (const instance of new Set([...before, ...openedNow])) {
			if (claimedBefore.has(instance) || walk.superseded.has(instance)) continue;
			const endedForClaim =
				endReasonOf(instance) === "claimed" || (claimNotice && !after.has(instance) && instance !== unacceptedBefore);
			if (!endedForClaim) continue;
			if (walk.claimSeen.has(instance)) continue;
			if (isOpeningClaimed(walk, instance, storedClaims, [ownerBefore, env.owner])) continue;
			fail(`opening ${instance.slice(0, 6)} ended for a claim that did not stand`);
		}
		// 8: once the host saw another account replace the one a link names, the link waits for that account, even
		// signed out (round 4 [20]).
		for (const [instance, named] of walk.namedAccounts) {
			if (!env.isResolving && env.owner === named) {
				walk.awaitingNamed.delete(instance);
				continue;
			}
			if (walk.awaitingNamed.has(instance) && marker === instance && markerBefore !== instance) {
				fail(`opening ${instance.slice(0, 6)} filled the form before its account ${named.slice(0, 6)} signed in`);
			}
			const seen = walk.page === "ready" && !env.isResolving && env.owner !== null;
			if (seen && readStoredOrderDraft()?.instance === instance) walk.awaitingNamed.add(instance);
		}
		// 9: without an account the draft ID is never asked again and no Retry is offered (round 4 [24]).
		if (env.owner === null) {
			if (ownerBefore === null && env.refetches > refetchesBefore)
				fail("the draft ID was checked again while signed out");
			if (walk.hintButtons().some((button) => button.textContent === "Retry")) fail("Retry offered while signed out");
			const draft = getAgentDraft();
			if (walk.page === "ready" && draft?.phase === "filled" && draft.idStatus !== "unchecked") {
				fail(`a filled draft kept the ID status ${draft.idStatus} while signed out`);
			}
		}
	}
	// 7: from wherever the walk ended, the hint row's buttons lead back to an ordinary order (`undefined`), whatever
	// the order type.
	walk.pending = null;
	if (walk.page !== "ready") {
		if (walk.page === "away") walk.returnToPage();
		walk.page = "ready";
	}
	env.isResolving = false;
	env.owner ??= OWNER;
	env.queryMode = "answered";
	env.catalogReady = true;
	env.marketReady = true;
	env.pricesFresh = true;
	if (walk.dialog) {
		const dialog = walk.dialog;
		walk.dialog = null;
		await act(async () => dialog.remove());
	}
	await walk.render();
	await walk.render();
	for (let attempt = 0; attempt < 6; attempt += 1) {
		const answer = askOrderButton(getOrderFormAgentSource());
		if (answer === undefined) return { log: walk.log, walk };
		const pressed = ["Clear", "Ignore", "Dismiss"].some((name) => walk.pressHint(name));
		if (!pressed) {
			throw new Error(
				`seed ${seed}: no way back to ordering (${String(answer)}) ${describeState(walk)}\n${walk.log.join("\n")}`,
			);
		}
		await walk.render();
		await walk.render();
	}
	throw new Error(
		`seed ${seed}: still blocked after the hint's buttons ${describeState(walk)}\n${walk.log.join("\n")}`,
	);
}

describe("AI draft lifecycle, random walks", () => {
	let root: Root;
	let container: HTMLDivElement;
	let restoreLocks: () => void;

	beforeEach(() => {
		i18n.loadAndActivate({ locale: "en", messages: {} });
		env.clock = START;
		vi.spyOn(Date, "now").mockImplementation(() => env.clock);
		restoreLocks = installFakeLockManager();
		if (process.env.AGENT_DRAFT_MODEL_STATS) {
			const original = console.error;
			vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
				if (String(args[0]).includes("not wrapped in act")) count(`act warning after ${currentStep}`);
				else original(...args);
			});
		}
		container = document.createElement("div");
		document.body.append(container);
		root = createI18nRoot(container);
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		restoreLocks();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	async function reset() {
		await act(async () => root.render(null));
		for (const element of document.querySelectorAll('[role="dialog"]')) element.remove();
		sessionStorage.clear();
		vi.stubGlobal("indexedDB", new IDBFactory());
		localStorage.clear();
		resetOrderDraftSessionForTests();
		Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
		env.clock += 48 * 60 * 60_000;
		env.owner = OWNER;
		env.isResolving = false;
		env.market = "BTC";
		env.pricesFresh = true;
		env.catalogReady = true;
		env.marketReady = true;
		env.queryMode = "answered";
		env.exchangeIds = new Set();
		env.pageAnswers = new Map();
		env.pageQueryKey = null;
		env.freshChecks = 0;
		env.toastInfo.mockReset();
		setAgentDraft(null);
	}

	describe("draft IDs are counted per account (round 6 [29])", () => {
		const FIRST_ID = `0x53410100${"1".padStart(24, "0")}`;
		const FILL_AND_SEND = ["return to the trade page", "draft code loads", "press order", "confirm (success)"];

		async function runScript(script: string[]) {
			const { walk } = await runWalk(root, SEED, script.length, null, [...script]);
			return walk;
		}

		it("lets account B send a link account A already sent, once for each account", async () => {
			await reset();
			const walk = await runScript([
				"open link (plain)",
				...FILL_AND_SEND,
				"sign in B",
				"ID check answers",
				"open link (same link again)",
				...FILL_AND_SEND,
			]);
			expect(walk.lastLinkId).toBe(FIRST_ID);
			expect(walk.sentWithId.get(idKey(OWNER, FIRST_ID))).toBe(1);
			expect(walk.sentWithId.get(idKey(OTHER_OWNER, FIRST_ID))).toBe(1);
			expect(walk.checkedAccounts).toEqual([OWNER, OTHER_OWNER]);
		});

		it("lets account A send a link whose ID account B already used", async () => {
			await reset();
			env.exchangeIds.add(idKey(OTHER_OWNER, FIRST_ID));
			const walk = await runScript(["open link (plain)", ...FILL_AND_SEND]);
			expect(walk.sentWithId.get(idKey(OWNER, FIRST_ID))).toBe(1);
			expect(walk.checkedAccounts).toEqual([OWNER]);
		});

		it("asks about the submitting account right before sending, after another device used the ID", async () => {
			await reset();
			const walk = await runScript([
				"open link (plain)",
				"return to the trade page",
				"draft code loads",
				"press order",
				"another device submits the ID",
				"confirm (success)",
			]);
			expect(walk.sentWithId.get(idKey(OWNER, FIRST_ID))).toBe(1);
			expect(walk.checkedAccounts).toEqual([OWNER]);
		});
	});

	it(
		`keeps the invariants over ${RUNS} walks of ${STEPS} steps from seed ${SEED}`,
		async () => {
			let steps = 0;
			for (let run = 0; run < RUNS; run += 1) {
				await reset();
				const { log } = await runWalk(root, SEED + run, STEPS);
				if (process.env.AGENT_DRAFT_MODEL_PRINT) console.info(log.join("\n"));
				steps += log.filter((line) => /^\d+\./.test(line)).length;
			}
			expect(steps).toBe(RUNS * STEPS);
			if (process.env.AGENT_DRAFT_MODEL_STATS) {
				console.info(JSON.stringify(Object.fromEntries([...stats].sort(([a], [b]) => a.localeCompare(b)))));
			}
		},
		Math.max(30_000, RUNS * STEPS * 50),
	);

	it(
		`keeps the invariants over ${FOCUS_RUNS} walks of ${STEPS} steps through accounts and late data`,
		async () => {
			for (let run = 0; run < FOCUS_RUNS; run += 1) {
				await reset();
				const { log } = await runWalk(root, SEED + 500_000 + run, STEPS, ACCOUNT_FOCUS);
				if (process.env.AGENT_DRAFT_MODEL_PRINT) console.info(log.join("\n"));
			}
		},
		Math.max(30_000, FOCUS_RUNS * STEPS * 50),
	);

	it(
		`keeps the invariants over ${CLAIM_RUNS} walks of ${STEPS} steps through other tabs, devices and the same link`,
		async () => {
			for (let run = 0; run < CLAIM_RUNS; run += 1) {
				await reset();
				const { log } = await runWalk(root, SEED + 900_000 + run, STEPS, CLAIM_FOCUS);
				if (process.env.AGENT_DRAFT_MODEL_PRINT) console.info(log.join("\n"));
			}
			if (process.env.AGENT_DRAFT_MODEL_STATS) {
				console.info(JSON.stringify(Object.fromEntries([...stats].sort(([a], [b]) => a.localeCompare(b)))));
			}
		},
		Math.max(30_000, CLAIM_RUNS * STEPS * 50),
	);
});
