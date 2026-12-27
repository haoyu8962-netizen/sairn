import { i18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AGENT_DRAFT_BRIDGE } from "@/components/agents/order-draft/agent-draft-bridge-impl";
import { registerAgentDraftBridge } from "@/lib/agents/order-draft-bridge";
import { MobileTradeOrderSplit } from "@/components/trade/mobile/mobile-trade-order-split";
import { MobileTradeView } from "@/components/trade/mobile/mobile-trade-view";
import { TradeFormFields } from "@/components/trade/tradebox/trade-form-fields";
import { ADVANCED_ORDER_TYPES, getCompactOrderTypeMessage, ORDER_TYPE_MESSAGES } from "@/config/trade";
import { TRADE_PANEL_LABELS } from "@/config/trade-panel-labels";
import { useOrderEntryData } from "@/hooks/trade/use-order-entry-data";
import { useIsMobile } from "@/hooks/use-mobile";
import { areFontsReady, fontTextForLocale, waitForFonts } from "@/lib/fonts/font-readiness";
import { dynamicActivate, i18nReady } from "@/lib/i18n";
import { createI18nRoot } from "@/lib/tests/harness/react";
import { toNumberOrZero } from "@/lib/trade/numbers";
import { messages as ar } from "@/locales/ar/messages.po";
import { messages } from "@/locales/en/messages.po";
import { messages as es } from "@/locales/es/messages.po";
import { messages as fr } from "@/locales/fr/messages.po";
import { messages as hi } from "@/locales/hi/messages.po";
import { messages as id } from "@/locales/id/messages.po";
import { messages as ja } from "@/locales/ja/messages.po";
import { messages as ko } from "@/locales/ko/messages.po";
import { messages as pt } from "@/locales/pt/messages.po";
import { messages as ru } from "@/locales/ru/messages.po";
import { messages as tr } from "@/locales/tr/messages.po";
import { messages as vi } from "@/locales/vi/messages.po";
import { messages as chineseMessages } from "@/locales/zh/messages.po";
import { messages as zhTW } from "@/locales/zh-TW/messages.po";
import { useSetTheme, useTheme } from "@/stores/use-global-settings-store";
import { getOrderEntryFormSnapshot, getOrderFormFillSignature, getOrderFormGeneration, useLimitPrice, useOrderEntryActions, useOrderSide, useOrderSize, useOrderType, useReduceOnly, useSizeMode } from "@/stores/use-order-entry-store";
import { type AgentDraftContext, getAgentDraft, setAgentDraft } from "@/stores/use-agent-draft-store";
import { setFixtureAgentDraftLoadState } from "./agent-draft-loader.fixture";
import { DesktopOrderEntryGrid } from "./desktop-order-entry-grid.fixture";
import {
	getFixtureState,
	type FixtureMarginMode,
	setFixtureState,
	useFixtureState,
	useSelectedMarketInfo,
	useUserPositions,
} from "./mobile-trade-all-orders.browser";
import "./mobile-orderbook-cls.css";

const desktopFieldsWidth = Number(new URLSearchParams(window.location.search).get("desktop-width") ?? "300");
const fixturePosition = new URLSearchParams(window.location.search).get("position") ?? "0";

function DesktopFields() {
	const fixtureState = useFixtureState();
	const { data: market } = useSelectedMarketInfo();
	const side = useOrderSide();
	const sizeMode = useSizeMode();
	const sizeInput = useOrderSize();
	const limitPrice = useLimitPrice();
	const reduceOnly = useReduceOnly();
	const positions = useUserPositions();
	const data = useOrderEntryData({
		market,
		side,
		markPx: toNumberOrZero(fixtureState.markPx),
		sizeMode,
		sizeInput,
		limitPx: toNumberOrZero(limitPrice),
		marketOrderSizing: null,
		reduceOnly,
		positionSnapshot: {
			ready: !positions.isLoading && !positions.hasError && !positions.isStale,
			receivedAt: positions.receivedAt,
			signedSize:
				positions.getPosition(market.name, market.kind === "builderPerp" ? market.dex : undefined)?.szi ?? "0",
		},
	});
	return (
		<div data-fixture-desktop className="trade-panel-container p-3" style={{ width: desktopFieldsWidth }}>
			<TradeFormFields
				orderEntryData={data}
				visibleValidationErrors={[]}
				price={toNumberOrZero(limitPrice)}
				positionSize={toNumberOrZero(fixturePosition)}
				swapTargetToken={new URLSearchParams(window.location.search).get("swap")}
				onSizeModeToggle={data.toggleSizeDenomination}
				onSizePercentApply={data.applySizePercent}
				onSwapClick={() => {}}
			/>
		</div>
	);
}

const searchParams = new URLSearchParams(window.location.search);
const quietAudit = searchParams.has("quiet-audit");
const catalogs = { en: messages, zh: chineseMessages, "zh-TW": zhTW, ja, ko, vi, id, hi, es, pt, fr, tr, ru, ar };
const initialLocale = searchParams.get("locale") ?? "en";
if (!Object.hasOwn(catalogs, initialLocale)) throw new Error(`Fixture has no catalog for ${initialLocale}`);

let fixtureOrderActions: ReturnType<typeof useOrderEntryActions> | null = null;
const AGENT_DRAFT_ID: `0x${string}` = "0x53410100aaaaaaaaaaaaaaaaaaaaaaaa";
const FIXTURE_ACCOUNT = "0x0000000000000000000000000000000000000001";
const FIXTURE_OTHER_ACCOUNT = "0x00000000000000000000000000000000000000a2";
type FixtureAgentDraftPhase =
	| "filled"
	| "filled-check-failed"
	| "filled-aged"
	| "offered"
	| "offered-aged"
	| "account-mismatch"
	| "check-failed"
	| "submitted"
	| "ended"
	| "load-failed";
let unregisterBridge: (() => void) | null = null;

function getFixtureContextPhase(phase: Exclude<FixtureAgentDraftPhase, "load-failed">): AgentDraftContext["phase"] {
	if (phase === "filled-check-failed" || phase === "filled-aged") return "filled";
	if (phase === "offered-aged") return "offered";
	return phase;
}

const ORDER_ENTRY_FONT_SPECS = ["400", "500", "600", "700"].map((weight) => `${weight} 13px "IBM Plex Sans Variable"`);

/**
 * Switches the interface language the way the language menu does (`dynamicActivate` with the real lazy catalog),
 * without adding a control that would change the fixture's layout, and reads the expected header labels from the
 * active catalog through the same message descriptors the order form renders.
 */
const orderEntryFixture = {
	async activate(locale: string) {
		await dynamicActivate(locale);
		const text = fontTextForLocale(locale);
		await waitForFonts(ORDER_ENTRY_FONT_SPECS, text);
		await document.fonts.ready;
		return { locale: i18n.locale, fontsReady: areFontsReady(ORDER_ENTRY_FONT_SPECS, text) };
	},
	setMarginMode(marginMode: FixtureMarginMode) {
		setFixtureState({ marginMode });
	},
	setAccountStatus(accountStatus: "loading" | "success" | "stale") {
		setFixtureState({ accountStatus });
	},
	setFunding(funded: boolean, depositUnavailable: boolean) {
		setFixtureState({ funded, depositUnavailable });
	},
	setMarkPx(markPx: string) {
		setFixtureState({ markPx });
	},
	setAvailableBalance(availableBalance: number) {
		setFixtureState({ availableBalance });
	},
	setMaxTradeSize(maxTradeSize: number) {
		setFixtureState({ maxTradeSize });
	},
	/**
	 * Shows one state of the AI draft hint row with the real bridge registered, as the draft host does. `filled`
	 * fills the form first; `load-failed` unregisters the bridge and marks the draft code as failed to load.
	 */
	showAgentDraft(phase: FixtureAgentDraftPhase, tpSl: boolean) {
		const actions = fixtureOrderActions;
		if (!actions) throw new Error("Fixture actions are not ready");
		unregisterBridge?.();
		unregisterBridge = null;
		setAgentDraft(null);
		if (phase === "load-failed") {
			setFixtureAgentDraftLoadState("failed");
			return;
		}
		setFixtureAgentDraftLoadState("loaded");
		unregisterBridge = registerAgentDraftBridge(AGENT_DRAFT_BRIDGE);
		const fill = {
			side: "buy" as const,
			orderType: "limit" as const,
			sizeMode: "base" as const,
			size: "1",
			limitPrice: "99",
			tif: "Gtc" as const,
			reduceOnly: false,
			tpSlEnabled: tpSl,
			tpPrice: tpSl ? "110" : "",
			slPrice: tpSl ? "90" : "",
		};
		const filled = phase === "filled" || phase === "filled-check-failed" || phase === "filled-aged" || phase === "ended";
		const aged = phase === "filled-aged" || phase === "offered-aged";
		const contextPhase = getFixtureContextPhase(phase);
		if (filled) actions.fillOrderForm(fill, "0123456789abcdef0123456789abcdef");
		const now = Date.now();
		const context: AgentDraftContext = {
			id: AGENT_DRAFT_ID,
			instance: "0123456789abcdef0123456789abcdef",
			draftedAt: aged ? now - 12 * 60_000 : now,
			expiresAt: now + 600_000,
			network: "mainnet",
			account: FIXTURE_ACCOUNT,
			draftAccount: phase === "account-mismatch" ? FIXTURE_OTHER_ACCOUNT : null,
			marketIdentity: null,
			assetId: 0,
			phase: contextPhase,
			...(phase === "ended" && { endReason: "used" as const }),
			idStatus: phase === "filled-check-failed" || phase === "check-failed" ? "failed" : "unused",
			autoOpen: "done",
			autoOpenGate: "never",
			fill,
			fillSignature: filled ? getOrderFormFillSignature() : null,
			formGeneration: getOrderFormGeneration(),
		};
		setAgentDraft(context);
	},
	/**
	 * Fills the form the way the draft host does and leaves the one-time automatic review to the surfaces: the
	 * draft is filled, its ID unused and its automatic review ready, so whichever surface is on screen decides it.
	 */
	fillAgentDraftForReview(tpSl: boolean) {
		const actions = fixtureOrderActions;
		if (!actions) throw new Error("Fixture actions are not ready");
		unregisterBridge?.();
		setFixtureAgentDraftLoadState("loaded");
		unregisterBridge = registerAgentDraftBridge(AGENT_DRAFT_BRIDGE);
		const fill = {
			side: "buy" as const,
			orderType: "limit" as const,
			sizeMode: "base" as const,
			size: "1",
			limitPrice: "99",
			tif: "Gtc" as const,
			reduceOnly: false,
			tpSlEnabled: tpSl,
			tpPrice: tpSl ? "110" : "",
			slPrice: tpSl ? "90" : "",
		};
		actions.fillOrderForm(fill, "fedcba9876543210fedcba9876543210");
		const now = Date.now();
		setAgentDraft({
			id: AGENT_DRAFT_ID,
			instance: "fedcba9876543210fedcba9876543210",
			draftedAt: now,
			expiresAt: now + 600_000,
			network: "mainnet",
			account: FIXTURE_ACCOUNT,
			draftAccount: null,
			marketIdentity: null,
			assetId: 0,
			phase: "filled",
			idStatus: "unused",
			autoOpen: "pending",
			autoOpenGate: "ready",
			fill,
			fillSignature: getOrderFormFillSignature(),
			formGeneration: getOrderFormGeneration(),
		});
	},
	/** The draft context, the form fields a draft fills, and what the submit path received. */
	readAgentDraft() {
		const draft = getAgentDraft();
		const form = getOrderEntryFormSnapshot();
		return {
			draft: draft && { id: draft.id, instance: draft.instance, phase: draft.phase, autoOpen: draft.autoOpen },
			formAtFill: draft !== null && draft.fillSignature === getOrderFormFillSignature(),
			form: {
				side: form.side,
				orderType: form.orderType,
				sizeMode: form.sizeMode,
				size: form.size,
				limitPrice: form.limitPrice,
				tif: form.tif,
				reduceOnly: form.reduceOnly,
				tpSlEnabled: form.tpSlEnabled,
				tpPrice: form.tpPrice,
				slPrice: form.slPrice,
			},
			submissions: getFixtureState().submissions.map((input) => ({
				clientOrderId: input.clientOrderId ?? null,
				claimed: input.claimClientOrderId !== undefined,
				side: input.side,
				orderType: input.orderType,
				size: input.sizeForOrder ?? String(input.sizeValue),
			})),
		};
	},
	hideAgentDraft() {
		setAgentDraft(null);
		unregisterBridge?.();
		unregisterBridge = null;
		setFixtureAgentDraftLoadState("idle");
	},
	labels() {
		return {
			orderType: i18n._(TRADE_PANEL_LABELS.orderType),
			advancedOrderTypes: i18n._(TRADE_PANEL_LABELS.advancedOrderTypes),
			orders: [
				i18n._(ORDER_TYPE_MESSAGES.market),
				i18n._(TRADE_PANEL_LABELS.limit),
				...ADVANCED_ORDER_TYPES.map((type) => i18n._(ORDER_TYPE_MESSAGES[type])),
			],
			triggers: [
				i18n._(ORDER_TYPE_MESSAGES.market),
				i18n._(TRADE_PANEL_LABELS.limit),
				...ADVANCED_ORDER_TYPES.map((type) => i18n._(getCompactOrderTypeMessage(type) ?? ORDER_TYPE_MESSAGES[type])),
			],
			cross: i18n._(TRADE_PANEL_LABELS.cross),
			isolated: i18n._(msg`Isolated`),
			marginMode: i18n._(TRADE_PANEL_LABELS.marginMode),
			size: i18n._(TRADE_PANEL_LABELS.size),
			useMax: i18n._(msg`Use max available balance`),
			price: i18n._(msg`Price`),
			startPrice: i18n._(msg`Start Price`),
			endPrice: i18n._(msg`End Price`),
			advancedSettings: i18n._(msg`Advanced Settings`),
			triggerPrice: i18n._(msg`Trigger Price`),
			maxPrice: i18n._(msg`Max Price`),
		};
	},
};

declare global {
	interface Window {
		__orderEntryFixture?: typeof orderEntryFixture;
	}
}
window.__orderEntryFixture = orderEntryFixture;

function Fixture() {
	const { data: market } = useSelectedMarketInfo();
	const theme = useTheme();
	const setTheme = useSetTheme();
	const sizeMode = useSizeMode();
	const mobile = useIsMobile();
	const state = useFixtureState();
	const actions = useOrderEntryActions();
	fixtureOrderActions = actions;
	const orderType = useOrderType();
	return (
		<div className="flex h-svh flex-col bg-surface">
			<nav
				className={
					quietAudit
						? "flex h-[50px] shrink-0 gap-2 overflow-x-auto whitespace-nowrap text-xs"
						: "flex min-h-[50px] shrink-0 flex-wrap gap-2 text-xs"
				}
			>
				<button type="button" onClick={() => i18n.loadAndActivate({ locale: "en", messages })}>
					English
				</button>
				<button type="button" onClick={() => i18n.loadAndActivate({ locale: "zh", messages: chineseMessages })}>
					中文
				</button>
				<button type="button" onClick={() => setFixtureState({ connected: !state.connected })}>
					Connection
				</button>
				<button type="button" onClick={() => setFixtureState({ funded: !state.funded })}>
					Funding
				</button>
				<button
					type="button"
					onClick={() => setFixtureState({ status: state.status === "success" ? "stale" : "success" })}
				>
					Freshness
				</button>
				{quietAudit && (
					<>
						{(["success", "loading", "stale", "error"] as const).map((status) => (
							<button type="button" key={status} onClick={() => setFixtureState({ status, accountStatus: "success" })}>
								Market {status}
							</button>
						))}

						{(["success", "loading", "stale", "error"] as const).map((accountStatus) => (
							<button type="button" key={accountStatus} onClick={() => setFixtureState({ accountStatus })}>
								Account {accountStatus}
							</button>
						))}
						<button type="button" onClick={() => setFixtureState({ positionPending: !state.positionPending })}>
							Positions pending
						</button>
						{(["success", "loading", "stale", "error"] as const).map((positionStatus) => (
							<button type="button" key={positionStatus} onClick={() => setFixtureState({ positionStatus })}>
								Positions {positionStatus}
							</button>
						))}
					</>
				)}
				<button type="button" onClick={() => actions.resetForm()}>
					Reset
				</button>
				<button
					type="button"
					aria-pressed={theme === "dark"}
					onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
				>
					Theme
				</button>
			</nav>
			<main data-fixture-page className="min-h-0 flex-1 overflow-y-auto">
				{mobile || !quietAudit ? <div className="h-[62px]">{market.pairName}</div> : null}
				{mobile ? (
					<MobileTradeOrderSplit
						orderbook={
							<div data-fixture-book className="absolute inset-0 border-l border-stroke">
								Order book
							</div>
						}
					>
						<div
							data-fixture-form
							data-order-type={orderType}
							className="flex min-h-0 min-w-0 flex-[1.53] flex-col self-stretch"
						>
							<MobileTradeView embedded sizeMode={sizeMode} onSizeModeChange={actions.setSizeMode} />
						</div>
					</MobileTradeOrderSplit>
				) : quietAudit ? (
					<DesktopOrderEntryGrid />
				) : (
					<DesktopFields />
				)}
				<section data-fixture-positions className="h-[200px]">
					Positions
				</section>
			</main>
			<footer className="h-[57px] shrink-0">
				Navigation<output aria-label="Captured orders">{JSON.stringify(state.submissions)}</output>
			</footer>
		</div>
	);
}
const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
void i18nReady.then(() => {
	if (searchParams.has("locale")) {
		i18n.loadAndActivate({ locale: initialLocale, messages: catalogs[initialLocale as keyof typeof catalogs] });
		document.documentElement.lang = initialLocale;
		document.documentElement.dir = initialLocale === "ar" ? "rtl" : "ltr";
	}
	createI18nRoot(root).render(
		<QueryClientProvider client={new QueryClient()}>
			<Fixture />
		</QueryClientProvider>,
	);
});
