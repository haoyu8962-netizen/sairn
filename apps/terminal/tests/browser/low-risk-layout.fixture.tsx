import { Pagination } from "@sairn/ui";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useState } from "react";
import { PortfolioPerformanceChart } from "@/components/portfolio/portfolio-performance-chart";
import { GeoRestrictionBanner } from "@/components/trade/geo/geo-restriction-banner";
import { MobileHeader } from "@/components/trade/mobile/mobile-header";
import { OfflineBanner } from "@/components/trade/mobile/offline-banner";
import { PositionPnlShareModal } from "@/components/trade/positions/position-pnl-share-modal";
import type { PositionPnlShareData } from "@/components/trade/positions/position-dialog-types";
import { dynamicActivate, i18nReady } from "@/lib/i18n";
import { createI18nRoot } from "@/lib/tests/harness/react";
import { useSetTheme, useTheme } from "@/stores/use-global-settings-store";
import "./trade-slider.css";

declare global {
	interface Window {
		__sairnLowRiskLayout?: { ready: boolean; locale: string; theme: "dark" | "light" };
		__sairnFormSubmits?: number;
	}
}

const params = new URLSearchParams(window.location.search);
const locale = params.get("locale") ?? "en";
const scenario = params.get("scenario") ?? "header";
const requestedTheme = params.get("theme") === "light" ? "light" : "dark";

const SHARE_POSITION: PositionPnlShareData = {
	coin: "BTC",
	dex: "",
	env: "Mainnet",
	symbol: "BTC-USDC",
	quoteSymbol: "USDC",
	signedPositionSize: "0.5",
	entryPx: "64250.5",
	markPx: "67890.1",
	unrealizedPnl: "1819.8",
	returnOnEquity: "0.2832",
	leverage: "10",
	szDecimals: 5,
	capturedAtMs: Date.UTC(2026, 11, 8, 9, 30),
};

const DAY_MS = 86_400_000;
const HISTORY_START = Date.UTC(2026, 10, 1);
const HISTORY = Array.from(
	{ length: 30 },
	(_, index) => [HISTORY_START + index * DAY_MS, String(10_000 + index * 125 - (index % 4) * 310)] as [number, string],
);

const SHORT_HISTORY = Array.from(
	{ length: 9 },
	(_, index) => [HISTORY_START + index * 3 * 3_600_000, String(index * 1_125_000)] as [number, string],
);

function Terminal() {
	return (
		<div className="flex h-dvh flex-col bg-background">
			<div data-mobile-header-region="" className="shrink-0">
				<MobileHeader />
				<GeoRestrictionBanner />
				<OfflineBanner />
			</div>
			<main data-fixture-workspace="" className="min-h-0 flex-1 p-4 text-sm text-fg">
				Workspace
			</main>
		</div>
	);
}

function PaginationScenario() {
	const [page, setPage] = useState(5);
	return (
		<form
			data-fixture-form=""
			className="flex flex-col gap-8 p-6"
			onSubmit={(event) => {
				event.preventDefault();
				window.__sairnFormSubmits = (window.__sairnFormSubmits ?? 0) + 1;
			}}
		>
			<input aria-label="Fixture field" className="border border-stroke-weak" />
			<Pagination data-fixture-pagination="desktop" currentPage={page} totalPages={10} onPageChange={setPage} />
			<Pagination
				data-fixture-pagination="mobile"
				variant="mobile"
				currentPage={page}
				totalPages={10}
				onPageChange={setPage}
			/>
			<Pagination data-fixture-pagination="single" currentPage={1} totalPages={1} />
		</form>
	);
}

function Scenario() {
	if (scenario === "pnl") return <PositionPnlShareModal position={SHARE_POSITION} onOpenChange={() => undefined} />;
	if (scenario === "pagination") return <PaginationScenario />;
	if (scenario === "chart" || scenario === "chart-short") {
		const history = scenario === "chart" ? HISTORY : SHORT_HISTORY;
		return (
			<div className="flex flex-col gap-4 p-4">
				<PortfolioPerformanceChart
					accountValueHistory={history}
					pnlHistory={history}
					perpsPnlHistory={history}
					isLoading={false}
					isUnavailable={false}
					hasConfirmedHistory
					period="month"
					onRetry={() => undefined}
				/>
				<button type="button" data-fixture-after="">
					After chart
				</button>
			</div>
		);
	}
	return <Terminal />;
}

function Fixture() {
	const theme = useTheme();
	const setTheme = useSetTheme();
	const themeApplied = theme === requestedTheme;

	useLayoutEffect(() => {
		if (!themeApplied) setTheme(requestedTheme);
	}, [themeApplied, setTheme]);

	useEffect(() => {
		if (themeApplied) window.__sairnLowRiskLayout = { ready: true, locale, theme: requestedTheme };
	}, [themeApplied]);

	if (!themeApplied) return null;
	return <Scenario />;
}

async function boot() {
	await i18nReady;
	await dynamicActivate(locale);
	const root = document.getElementById("root");
	if (!root) throw new Error("Missing fixture root");
	const router = createRouter({
		routeTree: createRootRoute({ component: Fixture }),
		history: createMemoryHistory({ initialEntries: ["/trade/HYPE"] }),
	});
	createI18nRoot(root).render(<RouterProvider router={router} />);
}

void boot();
