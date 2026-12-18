import { Suspense } from "react";
import { DashboardHeader, FooterBar, GlobalModals } from "@/components/dashboard/dashboard-chrome";
import { DashboardFrameView } from "@/components/dashboard/dashboard-frame-view";
import { PassiveDataPlaceholder } from "@/components/trade/positions/passive-data-placeholder";
import { DASHBOARD_FRAMES } from "@/config/dashboard-frames";
import { useIsMobile } from "@/hooks/use-mobile";
import { createLazyComponent } from "@/lib/lazy";
import { useIsTestnet } from "@/stores/use-global-settings-store";
import { AgentsUnavailableView } from "./agents-unavailable-view";
import { AgentsView } from "./agents-view";

const AgentsOrderView = createLazyComponent(() => import("./agents-order-view"), "AgentsOrderView");

interface Props {
	available: boolean;
	view?: "overview" | "order";
}

export function AgentsPage({ available, view = "overview" }: Props) {
	const isMobile = useIsMobile();
	const isTestnet = useIsTestnet();
	const network = isTestnet ? "testnet" : "mainnet";

	function renderMain() {
		if (!available) return <AgentsUnavailableView />;
		if (view === "overview") return <AgentsView network={network} />;
		return (
			<Suspense fallback={<PassiveDataPlaceholder busy />}>
				<AgentsOrderView network={network} />
			</Suspense>
		);
	}

	return (
		<>
			<DashboardFrameView
				{...DASHBOARD_FRAMES["/agents"]}
				isMobile={isMobile}
				bannerOffset={isTestnet}
				testnet={isTestnet}
				header={<DashboardHeader isMobile={isMobile} />}
				main={renderMain()}
				footer={
					isMobile ? null : (
						<Suspense fallback={null}>
							<FooterBar />
						</Suspense>
					)
				}
			/>
			<Suspense fallback={null}>
				<GlobalModals />
			</Suspense>
		</>
	);
}
