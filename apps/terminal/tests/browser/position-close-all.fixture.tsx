import { i18n } from "@lingui/core";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { useLayoutEffect, useState } from "react";
import { Hip3DeployerDisclaimer } from "@/components/trade/components/hip3-deployer-disclaimer";
import { MobileHeaderView } from "@/components/trade/mobile/mobile-header-view";
import { MobilePositionsTab } from "@/components/trade/mobile/mobile-positions-tab";
import { useMobileDisclosureSetState } from "@/components/trade/mobile/use-mobile-disclosure-set";
import { OrderNotificationHost } from "@/components/trade/order-notification-host";
import { PositionDialogHost } from "@/components/trade/positions/position-dialog-host";
import { PositionsTab } from "@/components/trade/positions/positions-tab";
import { Toaster } from "@/components/ui/sonner";
import { ALL_POSITION_MARKETS } from "@/domain/trade/position-toolbar";
import { useIsMobile } from "@/hooks/use-mobile";
import { createI18nRoot } from "@/lib/tests/harness/react";
import { messages as ar } from "@/locales/ar/messages.po";
import { messages as en } from "@/locales/en/messages.po";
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
import { messages as zh } from "@/locales/zh/messages.po";
import { messages as zhTW } from "@/locales/zh-TW/messages.po";
import { BaseUiDirectionProvider } from "@/providers/base-ui-direction";
import { useSetTheme } from "@/stores/use-global-settings-store";
import { usePositionCloseAllSession } from "@/stores/use-position-dialog-store";
import { releaseCloseAllFixture, setCloseAllFixture, useCloseAllFixture } from "./position-close-all.browser";
import "./mobile-orderbook-cls.css";

const catalogs = { en, zh, "zh-TW": zhTW, ja, ko, vi, id, pt, fr, tr, ru, ar, es, hi };

// The same disclaimer has a longer exit label on the trade page than in Close All.
function MarketDisclaimer() {
	const [open, setOpen] = useState(true);
	const setTheme = useSetTheme();
	useLayoutEffect(() => setTheme(params.get("theme") === "light" ? "light" : "dark"), [setTheme]);
	return (
		<Hip3DeployerDisclaimer
			open={open}
			documentationUrl="https://example.com"
			exit="leave-market"
			onExit={() => setOpen(false)}
		/>
	);
}

function Fixture() {
	const state = useCloseAllFixture();
	const session = usePositionCloseAllSession();
	const [showPositions, setShowPositions] = useState(true);
	const mobile = useIsMobile();
	const disclosure = useMobileDisclosureSetState(`${state.env}:${state.owner}`);
	return (
		<main className="min-h-svh bg-background text-fg">
			{mobile && (
				<MobileHeaderView drawer={null} logo="Fixture header" account={null} language={null} settings={null} />
			)}
			<nav className="flex flex-wrap gap-3 p-2 text-xs">
				{Object.entries(catalogs).map(([locale, messages]) => (
					<button
						type="button"
						key={locale}
						onClick={() => {
							document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
							i18n.loadAndActivate({ locale, messages });
						}}
					>
						{locale}
					</button>
				))}
				<button type="button" onClick={() => setShowPositions(!showPositions)}>
					Switch tab
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ connected: !state.connected })}>
					Connection
				</button>
				{(["ready", "loading", "stale", "error"] as const).map((status) => (
					<button type="button" key={status} onClick={() => setCloseAllFixture({ status })}>
						{status}
					</button>
				))}
				<button type="button" onClick={() => setCloseAllFixture({ marketsReady: !state.marketsReady })}>
					Markets
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ hold: "preflight" })}>
					Hold preflight
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ hold: "exchange" })}>
					Hold exchange
				</button>
				<button type="button" onClick={releaseCloseAllFixture}>
					Release
				</button>
				<button
					type="button"
					onClick={() =>
						setCloseAllFixture({ positions: state.positions.map((position) => ({ ...position, szi: "3" })) })
					}
				>
					Change size
				</button>
				<button
					type="button"
					onClick={() =>
						setCloseAllFixture({
							positions: state.positions.map((position) => ({
								...position,
								szi: position.szi.startsWith("-") ? "-0.5" : "0.5",
							})),
						})
					}
				>
					Shrink size
				</button>
				<button
					type="button"
					onClick={() =>
						setCloseAllFixture({
							positions: state.positions.map((position) => ({
								...position,
								szi: position.szi.startsWith("-") ? position.szi.slice(1) : `-${position.szi}`,
							})),
						})
					}
				>
					Reverse size
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ positions: state.positions.slice(1) })}>
					Remove position
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ positions: [] })}>
					Empty account
				</button>
				<button
					type="button"
					onClick={() => setCloseAllFixture({ clientKey: "0x2222222222222222222222222222222222222222" })}
				>
					Mismatch owner
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ clientKey: state.owner })}>
					Restore owner
				</button>
				<button
					type="button"
					onClick={() => setCloseAllFixture({ env: state.env === "Mainnet" ? "Testnet" : "Mainnet" })}
				>
					Network
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ activeTwap: true })}>
					Active TWAP
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ hip3Accepted: false })}>
					Require HIP-3 disclaimer
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ outcome: "partial" })}>
					Partial
				</button>
				<button type="button" onClick={() => setCloseAllFixture({ outcome: "ambiguous" })}>
					Ambiguous
				</button>
				<output data-testid="session-id">{session?.sessionId ?? "none"}</output>
				<output data-testid="sent-orders">{JSON.stringify(state.orders)}</output>
			</nav>
			<section className="flex min-h-0 flex-col" data-testid="positions-surface">
				{showPositions &&
					(mobile ? (
						<MobilePositionsTab disclosureState={disclosure} scrollMode="page" />
					) : (
						<PositionsTab
							directionFilter="all"
							marketFilter={ALL_POSITION_MARKETS}
							currentMarket={null}
							pnlMode="roe"
							onPnlModeChange={() => undefined}
						/>
					))}
			</section>
			<PositionDialogHost />
			<Toaster />
			<OrderNotificationHost />
		</main>
	);
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
const params = new URLSearchParams(location.search);
const locale = params.get("locale") ?? "en";
if (!Object.hasOwn(catalogs, locale)) throw new Error(`Fixture has no catalog for ${locale}`);
i18n.loadAndActivate({ locale, messages: catalogs[locale as keyof typeof catalogs] });
document.documentElement.lang = locale;
document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
const router = createRouter({
	routeTree: createRootRoute({ component: params.has("market-disclaimer") ? MarketDisclaimer : Fixture }),
	history: createMemoryHistory({ initialEntries: ["/"] }),
});
createI18nRoot(root).render(
	<BaseUiDirectionProvider>
		<RouterProvider router={router} />
	</BaseUiDirectionProvider>,
);
