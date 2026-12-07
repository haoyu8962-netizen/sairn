import { createRoot } from "react-dom/client";
import { Responsive, useContainerWidth } from "react-grid-layout";
import { useDesktopGridLayout } from "@/components/trade/layout/use-desktop-grid-layout";
import { TradeCtaView } from "@/components/trade/tradebox/trade-cta-view";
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

function Fixture() {
	const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
	const { gridProps, accountContentRef } = useDesktopGridLayout(width, mounted);
	if (new URLSearchParams(location.search).has("cta")) return <CtaSamples />;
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
document.documentElement.classList.toggle("dark", new URLSearchParams(location.search).get("theme") === "dark");
createRoot(root).render(<Fixture />);
