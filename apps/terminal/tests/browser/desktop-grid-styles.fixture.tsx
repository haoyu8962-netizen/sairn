import { createRoot } from "react-dom/client";
import { Responsive, useContainerWidth } from "react-grid-layout";
import { useDesktopGridLayout } from "@/components/trade/layout/use-desktop-grid-layout";
import { TradeCtaView } from "@/components/trade/tradebox/trade-cta-view";
import "./desktop-grid-styles.css";

const PANELS = ["favoriteCoins", "coinInfo", "chart", "marketData", "tradingInterface", "accountTable", "accountInfo"];
const CTA_VARIANTS = ["buy", "sell", "cyan", "restricted"] as const;

function CtaSamples() {
	return (
		<section data-cta-samples className="grid w-96 grid-cols-2 gap-2 bg-surface p-2">
			{CTA_VARIANTS.flatMap((variant) =>
				[false, true].flatMap((mobile) =>
					[false, true].map((disabled) => (
						<TradeCtaView
							key={`${variant}-${mobile}-${disabled}`}
							label="Place order"
							variant={variant}
							mobile={mobile}
							disabled={disabled}
							data-cta={`${variant}-${mobile ? "mobile" : "desktop"}-${disabled ? "disabled" : "enabled"}`}
						/>
					)),
				),
			)}
		</section>
	);
}

function Fixture() {
	const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
	const { gridProps, accountContentRef } = useDesktopGridLayout(width, mounted);
	return (
		<>
			<CtaSamples />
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
