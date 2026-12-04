import { Activity, Suspense } from "react";
import { NotificationLaneView } from "@/components/ui/notification-lane-view";
import { BRAND_NAME } from "@/config/brand";
import { useHasBeenActive } from "@/hooks/ui/use-has-been-active";
import { useWalletSession } from "@/hooks/wallet/use-wallet-session";
import { cn } from "@/lib/cn";
import { useHyperliquid } from "@/lib/hyperliquid";
import { GeoRestrictionBanner } from "../geo/geo-restriction-banner";
import { MobileAccountView } from "./mobile-account-view";
import { MobileBottomNav } from "./mobile-bottom-nav";
import { MobileHeader } from "./mobile-header";
import { MobileMarketBarProvider } from "./mobile-market-bar-provider";
import { MobileTerminalFrameView, MobileWorkspaceView } from "./mobile-terminal-frame-view";
import { MobileTradeLayout } from "./mobile-trade-layout";
import { OfflineBanner } from "./offline-banner";
import { useMobileAccountViewIdentity } from "./use-mobile-account-view-identity";
import { useMobilePositionsDisclosureStates } from "./use-mobile-disclosure-set";
import { useMobileTerminalTab } from "./use-mobile-terminal-tab";

interface Props {
	className?: string;
	marketReady?: boolean;
	orderEntryDraftReady?: boolean;
}

export function MobileTerminal({ className, marketReady = true, orderEntryDraftReady = true }: Props) {
	const { activeTab, setActiveTab } = useMobileTerminalTab();
	const marketsRetained = useHasBeenActive(activeTab === "markets");
	const { address, isConnected } = useWalletSession();
	const { env } = useHyperliquid();
	const accountIdentity = isConnected && address ? `${env}:${address.toLowerCase()}` : null;
	const disclosureStates = useMobilePositionsDisclosureStates(useMobileAccountViewIdentity());

	return (
		<MobileTerminalFrameView
			className={cn("overflow-hidden overscroll-none", className)}
			header={
				<>
					<div data-mobile-header-region="" className="shrink-0">
						<MobileHeader />
						<GeoRestrictionBanner />
						<OfflineBanner />
					</div>
					<NotificationLaneView />
				</>
			}
			content={
				<Suspense
					fallback={
						<MobileWorkspaceView busy>
							<output className="sr-only">{`Loading ${BRAND_NAME}...`}</output>
						</MobileWorkspaceView>
					}
				>
					{marketReady ? (
						<MobileMarketBarProvider enabled={activeTab !== "account"}>
							<MobileWorkspaceView>
								<div className="relative flex-1 min-h-0 overflow-hidden">
									<Activity mode={marketsRetained ? "visible" : "hidden"}>
										<div
											aria-hidden={activeTab !== "markets"}
											className={cn(
												"absolute inset-0 min-h-0 w-full",
												activeTab === "markets"
													? "visible z-10 pointer-events-auto"
													: "invisible z-0 pointer-events-none",
											)}
										>
											<MobileTradeLayout
												orderEntryDraftReady={orderEntryDraftReady}
												active={activeTab === "markets"}
												showMarketBar={activeTab === "markets"}
												showOrderForm={false}
												disclosureStates={disclosureStates}
											/>
										</div>
									</Activity>
									<div
										aria-hidden={activeTab !== "trade"}
										className={cn(
											"absolute inset-0 min-h-0 w-full",
											activeTab === "trade" ? "visible z-10 pointer-events-auto" : "invisible z-0 pointer-events-none",
										)}
									>
										<MobileTradeLayout
											orderEntryDraftReady={orderEntryDraftReady}
											active={activeTab === "trade"}
											showMarketBar={activeTab === "trade"}
											disclosureStates={disclosureStates}
										/>
									</div>
									<Activity
										key={accountIdentity ?? "disconnected"}
										mode={activeTab === "account" ? "visible" : "hidden"}
									>
										<div
											aria-hidden={activeTab !== "account"}
											className="absolute inset-0 z-10 min-h-0 w-full pointer-events-auto"
										>
											<MobileAccountView />
										</div>
									</Activity>
								</div>
							</MobileWorkspaceView>
						</MobileMarketBarProvider>
					) : (
						<MobileWorkspaceView busy>
							<output className="sr-only">{`Loading ${BRAND_NAME}...`}</output>
						</MobileWorkspaceView>
					)}
				</Suspense>
			}
			nav={<MobileBottomNav activeTab={activeTab} onTabChange={setActiveTab} />}
		/>
	);
}
