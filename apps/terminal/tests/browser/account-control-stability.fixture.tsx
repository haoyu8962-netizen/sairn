import { i18n } from "@lingui/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { useState } from "react";
import { Responsive, useContainerWidth } from "react-grid-layout";
import { useDesktopGridLayout } from "@/components/trade/layout/use-desktop-grid-layout";
import { MobileAccountTransfersTab } from "@/components/trade/mobile/mobile-account-transfers-tab";
import { MobileAccountView } from "@/components/trade/mobile/mobile-account-view";
import { MobileBottomNav, type MobileTab } from "@/components/trade/mobile/mobile-bottom-nav";
import { MobileHeaderView } from "@/components/trade/mobile/mobile-header-view";
import { MobileTerminalFrameView, MobileWorkspaceView } from "@/components/trade/mobile/mobile-terminal-frame-view";
import { MobilePositionsView } from "@/components/trade/mobile/mobile-positions-view";
import { PositionsPanel } from "@/components/trade/positions/positions-panel";
import { DASHBOARD_MAIN_CLASS } from "@/config/dashboard-frames";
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
import "react-grid-layout/css/styles.css";
import "./account-tables.css";

/**
 * Account surfaces whose controls must stay put while their data, selection or account state changes
 * (docs/layout-integrity.md, 账户面板与账户页签的控件位置): the desktop account panel in the real grid
 * (`surface=desktop`), the phone Account view in the real phone terminal frame (`surface=account`) and the
 * phone Portfolio account activity with its Transfers tab (`surface=portfolio`). The state switches through
 * `window.__accountControl` (account-control-stability.browser.tsx); no request leaves the page.
 */
const catalogs = { en, zh, "zh-TW": zhTW, ja, ko, vi, id, hi, es, pt, fr, tr, ru, ar };

function DesktopWorkspace() {
	const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
	const { gridProps } = useDesktopGridLayout(width, mounted);
	return (
		<main ref={containerRef} className="min-h-svh bg-grid-container">
			{mounted && (
				<Responsive className="desktop-terminal-grid" {...gridProps}>
					<div key="favoriteCoins" className="desktop-grid-panel overflow-hidden bg-surface" />
					<div key="coinInfo" className="desktop-grid-panel overflow-hidden bg-surface" />
					<div key="chart" className="desktop-grid-panel overflow-hidden bg-surface" />
					<div key="marketData" className="desktop-grid-panel overflow-hidden bg-surface" />
					<div key="tradingInterface" className="desktop-grid-panel overflow-hidden bg-surface" />
					<div key="accountTable" data-panel="accountTable" className="desktop-grid-panel overflow-hidden bg-surface">
						<PositionsPanel includeTransfers={params.get("transfers") === "1"} />
					</div>
					<div key="accountInfo" className="account-panel-container desktop-grid-panel overflow-hidden bg-surface" />
				</Responsive>
			)}
		</main>
	);
}

function PhoneAccountTerminal() {
	const [activeTab, setActiveTab] = useState<MobileTab>("account");
	return (
		<MobileTerminalFrameView
			className="overflow-hidden overscroll-none"
			header={
				<div data-mobile-header-region="" className="shrink-0">
					<MobileHeaderView drawer={null} logo={null} account={null} language={null} settings={null} />
				</div>
			}
			content={
				<MobileWorkspaceView>
					<div className="relative flex-1 min-h-0 overflow-hidden">
						<div data-panel="mobileAccountView" className="absolute inset-0 z-10 min-h-0 w-full pointer-events-auto">
							<MobileAccountView />
						</div>
					</div>
				</MobileWorkspaceView>
			}
			nav={<MobileBottomNav activeTab={activeTab} onTabChange={setActiveTab} />}
		/>
	);
}

function PortfolioActivity() {
	return (
		<div className="min-h-svh bg-portfolio-canvas font-sans text-fg">
			<main data-panel="mobileAccount" className={DASHBOARD_MAIN_CLASS}>
				<section className="mt-2 overflow-hidden rounded-24 bg-surface shadow-raised">
					<MobilePositionsView
						className="min-h-80 py-1 [&_[data-account-card]]:rounded-16"
						scrollMode="page"
						includeBottomNavSpacer={false}
						transfersContent={<MobileAccountTransfersTab scrollMode="page" />}
					/>
				</section>
			</main>
		</div>
	);
}

function Fixture() {
	const setTheme = useSetTheme();
	window.__accountControlTheme = setTheme;
	if (surface === "account") return <PhoneAccountTerminal />;
	if (surface === "portfolio") return <PortfolioActivity />;
	return <DesktopWorkspace />;
}

declare global {
	interface Window {
		__accountControlTheme?: (theme: "light" | "dark") => void;
		__accountControlLocale?: (locale: keyof typeof catalogs) => void;
	}
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
const params = new URLSearchParams(location.search);
const locale = params.get("locale") ?? "en";
const surface = params.get("surface") ?? "desktop";
if (!Object.hasOwn(catalogs, locale)) throw new Error(`Fixture has no catalog for ${locale}`);
function activateLocale(next: keyof typeof catalogs) {
	i18n.loadAndActivate({ locale: next, messages: catalogs[next] });
	document.documentElement.lang = next;
	document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
}
window.__accountControlLocale = activateLocale;
activateLocale(locale as keyof typeof catalogs);
const router = createRouter({
	routeTree: createRootRoute({ component: Fixture }),
	history: createMemoryHistory({ initialEntries: ["/"] }),
});
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
createI18nRoot(root).render(
	<BaseUiDirectionProvider>
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>
	</BaseUiDirectionProvider>,
);
