import { i18n } from "@lingui/core";
import { MobileTradeOrderSplit } from "@/components/trade/mobile/mobile-trade-order-split";
import { MobileTradeView } from "@/components/trade/mobile/mobile-trade-view";
import { TradeFormFields } from "@/components/trade/tradebox/trade-form-fields";
import { useOrderEntryData } from "@/hooks/trade/use-order-entry-data";
import { useIsMobile } from "@/hooks/use-mobile";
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
import {
	useLimitPrice,
	useOrderEntryActions,
	useOrderSide,
	useOrderSize,
	useOrderType,
	useReduceOnly,
	useSizeMode,
} from "@/stores/use-order-entry-store";
import { DesktopOrderEntryGrid } from "./desktop-order-entry-grid.fixture";
import {
	setFixtureState,
	useFixtureState,
	useSelectedMarketInfo,
	useUserPositions,
} from "./mobile-trade-all-orders.browser";
import "./mobile-orderbook-cls.css";

function DesktopFields() {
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
		markPx: 100,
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
		<div data-fixture-desktop className="trade-panel-container w-[300px] p-3">
			<TradeFormFields
				orderEntryData={data}
				visibleValidationErrors={[]}
				price={toNumberOrZero(limitPrice)}
				positionSize={0}
				swapTargetToken={null}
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

function Fixture() {
	const { data: market } = useSelectedMarketInfo();
	const theme = useTheme();
	const setTheme = useSetTheme();
	const sizeMode = useSizeMode();
	const mobile = useIsMobile();
	const state = useFixtureState();
	const actions = useOrderEntryActions();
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
i18n.loadAndActivate({ locale: initialLocale, messages: catalogs[initialLocale as keyof typeof catalogs] });
document.documentElement.lang = initialLocale;
document.documentElement.dir = initialLocale === "ar" ? "rtl" : "ltr";
createI18nRoot(root).render(<Fixture />);
