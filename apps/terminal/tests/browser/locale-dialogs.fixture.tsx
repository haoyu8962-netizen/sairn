import { i18n } from "@lingui/core";
import { Button } from "@sairn/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { useLayoutEffect, useState } from "react";
import { SpotSwapModal } from "@/components/trade/components/spot-swap-modal";
import { MobilePositionsView } from "@/components/trade/mobile/mobile-positions-view";
import { PositionDialogHost } from "@/components/trade/positions/position-dialog-host";
import { PositionMarketCloseModal } from "@/components/trade/positions/position-market-close-modal";
import { PositionsPanel } from "@/components/trade/positions/positions-panel";
import { SendModal } from "@/components/trade/positions/send-modal";
import { TransferModal } from "@/components/trade/positions/transfer-modal";
import { LeverageModal } from "@/components/trade/tradebox/leverage-modal";
import { MarginModeModal } from "@/components/trade/tradebox/margin-mode-modal";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSwapModalActions } from "@/stores/use-global-modal-store";
import { useSetTheme } from "@/stores/use-global-settings-store";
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
import { FundsFormsFixture } from "./funds-forms.fixture";
import "./account-tables.css";

const catalogs = { en, zh, "zh-TW": zhTW, ja, ko, vi, id, hi, es, pt, fr, tr, ru, ar };
/** `?leverage=drawer` opens the phone order form's leverage drawer in place of the desktop leverage dialog. */
const leverageDrawer = new URLSearchParams(location.search).get("leverage") === "drawer";
type FixtureDialog = "leverage" | "margin" | "transfer" | "send" | null;

function Fixture() {
	const mobile = useIsMobile();
	const [dialog, setDialog] = useState<FixtureDialog>(null);
	const [pendingLeverage, setPendingLeverage] = useState<number | null>(null);
	const swap = useSwapModalActions();
	const close = (open: boolean) => {
		if (!open) setDialog(null);
	};
	return (
		<div className="min-h-svh bg-background text-fg">
			<nav data-fixture-controls className="flex flex-wrap gap-2 p-2">
				<Button onClick={() => setDialog("leverage")}>Open leverage</Button>
				<Button onClick={() => setDialog("margin")}>Open margin mode</Button>
				<Button onClick={() => setDialog("transfer")}>Open transfer</Button>
				<Button onClick={() => setDialog("send")}>Open send</Button>
				<Button onClick={() => swap.open("USDC", "HYPE")}>Open swap</Button>
			</nav>
			<FundsFormsFixture />
			<main data-panel={mobile ? "mobileAccount" : "accountTable"} className="h-[640px]">
				{mobile ? <MobilePositionsView scrollMode="page" includeBottomNavSpacer={false} /> : <PositionsPanel />}
			</main>
			<PositionDialogHost />
			<PositionMarketCloseModal />
			<LeverageModal
				open={dialog === "leverage" && !leverageDrawer}
				onOpenChange={close}
				currentLeverage={10}
				pendingLeverage={pendingLeverage}
				maxLeverage={40}
				onPendingLeverageChange={setPendingLeverage}
				isUpdating={false}
				onApply={async (leverage) => leverage}
				marketIdentity="BTC"
				quoteSymbol="USDC"
			/>
			{leverageDrawer && (
				<MarginModeModal
					open={dialog === "leverage"}
					onOpenChange={close}
					currentMode="cross"
					currentLeverage={10}
					pendingLeverage={pendingLeverage}
					maxLeverage={40}
					onPendingLeverageChange={setPendingLeverage}
					hasPosition={false}
					positionStateReady
					allowsCrossMargin
					allowsIsolatedMarginRemoval
					isUpdating={false}
					showLeverage
					onApply={async (_mode, leverage) => leverage}
					presentation="drawer"
					mobileView="leverage"
					marketIdentity="BTC"
					marketLabel="BTC-USDC"
					quoteSymbol="USDC"
				/>
			)}
			<MarginModeModal
				open={dialog === "margin"}
				onOpenChange={close}
				currentMode="cross"
				currentLeverage={10}
				pendingLeverage={pendingLeverage}
				maxLeverage={40}
				onPendingLeverageChange={setPendingLeverage}
				hasPosition={false}
				positionStateReady
				allowsCrossMargin
				allowsIsolatedMarginRemoval
				isUpdating={false}
				showLeverage
				onApply={async (_mode, leverage) => leverage}
				presentation={mobile ? "drawer" : "modal"}
				marketIdentity="BTC"
				marketLabel="BTC-USDC"
				quoteSymbol="USDC"
			/>
			<TransferModal open={dialog === "transfer"} onOpenChange={close} />
			<SendModal open={dialog === "send"} onOpenChange={close} />
			<SpotSwapModal />
		</div>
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
const theme = params.get("theme") === "light" ? "light" : "dark";

/** Sets the theme through the real settings store, whose document sync owns the root class. */
function FixtureTheme() {
	const setTheme = useSetTheme();
	useLayoutEffect(() => setTheme(theme), [setTheme]);
	return null;
}

const router = createRouter({
	routeTree: createRootRoute({ component: Fixture }),
	history: createMemoryHistory({ initialEntries: ["/"] }),
});
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
createI18nRoot(root).render(
	<QueryClientProvider client={queryClient}>
		<FixtureTheme />
		<RouterProvider router={router} />
	</QueryClientProvider>,
);
