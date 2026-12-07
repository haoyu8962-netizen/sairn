import { createRoot } from "react-dom/client";
import { Responsive, useContainerWidth } from "react-grid-layout";
import { useDesktopGridLayout } from "@/components/trade/layout/use-desktop-grid-layout";
import { FavoritesStripView } from "@/components/trade/header/favorites-strip-view";
import { MarketOverviewView } from "@/components/trade/market-overview-view";
import { AccountTableHeaderView } from "@/components/trade/positions/account-table-header-view";
import { TradeCtaView } from "@/components/trade/tradebox/trade-cta-view";
import "@/stores/use-global-settings-store";
import "./desktop-grid-styles.css";

const PANELS = ["favoriteCoins", "coinInfo", "chart", "marketData", "tradingInterface", "accountTable", "accountInfo"];
const CTA_VARIANTS = ["buy", "sell", "cyan", "restricted"] as const;
const CTA_BACKGROUNDS = [
	{ name: "surface", className: "bg-surface" },
	{ name: "modal", className: "bg-modal" },
] as const;
const CTA_DIRECTIONS = ["ltr", "rtl"] as const;

function CtaSamples() {
	return (
		<div className="flex flex-wrap gap-2 p-2">
			{CTA_BACKGROUNDS.flatMap((background) =>
				CTA_DIRECTIONS.map((direction) => (
					<section
						key={`${background.name}-${direction}`}
						dir={direction}
						data-cta-samples={`${background.name}-${direction}`}
						className={`grid w-96 grid-cols-2 gap-2 p-2 ${background.className}`}
					>
						{CTA_VARIANTS.flatMap((variant) =>
							[false, true].flatMap((mobile) =>
								[false, true].map((disabled) => (
									<TradeCtaView
										key={`${variant}-${mobile}-${disabled}`}
										label="Place order"
										variant={variant}
										mobile={mobile}
										disabled={disabled}
										data-cta={`${background.name}-${direction}-${variant}-${mobile ? "mobile" : "desktop"}-${disabled ? "disabled" : "enabled"}`}
									/>
								)),
							),
						)}
					</section>
				)),
			)}
		</div>
	);
}

const SCROLL_ITEMS = Array.from({ length: 15 }, (_, index) => `COIN${index}`);

function ScrollSamples() {
	return (
		<div className="flex w-80 flex-col gap-2 bg-surface p-2">
			<section data-scroll-sample="favorites">
				<FavoritesStripView
					items={SCROLL_ITEMS.map((name, index) => ({ name, label: `${name}-USDC`, changeText: "+1.00%", changeTone: "up", active: index === 0 }))}
					emptyLabel="No favorites"
				/>
			</section>
			<section data-scroll-sample="market-overview">
				<MarketOverviewView
					ariaLabel="Market overview"
					stats={SCROLL_ITEMS.map((id) => ({ id, label: `${id} statistic`, value: "123,456.78" }))}
				/>
			</section>
			<section data-scroll-sample="account-header">
				<AccountTableHeaderView
					tabs={
						<div className="flex w-max gap-4">
							{SCROLL_ITEMS.map((name) => (
								<span key={name}>{name} account tab</span>
							))}
						</div>
					}
				/>
			</section>
		</div>
	);
}

function Fixture() {
	const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
	const { gridProps, accountContentRef } = useDesktopGridLayout(width, mounted);
	if (new URLSearchParams(location.search).has("cta")) return <CtaSamples />;
	if (new URLSearchParams(location.search).has("scroll")) return <ScrollSamples />;
	return (
		<>
			<main ref={containerRef} data-main-workspace className="min-h-0 flex-1 bg-grid-container">
				{mounted ? (
					<Responsive className="desktop-terminal-grid" {...gridProps}>
						{PANELS.map((panel) => (
							<div key={panel} data-panel={panel} className="desktop-grid-panel overflow-hidden bg-surface">
								{panel === "accountInfo" ? (
									<div ref={accountContentRef}>
										<div data-grid-content-part style={{ height: 200 }}>
											{panel}
										</div>
									</div>
								) : (
									panel
								)}
							</div>
						))}
					</Responsive>
				) : null}
			</main>
		</>
	);
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
createRoot(root).render(<Fixture />);
