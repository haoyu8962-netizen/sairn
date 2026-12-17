import { Suspense } from "react";
import { DashboardHeader, FooterBar, GlobalModals } from "@/components/dashboard/dashboard-chrome";
import { DashboardFrameView } from "@/components/dashboard/dashboard-frame-view";
import { DASHBOARD_FRAMES } from "@/config/dashboard-frames";
import { useIsMobile } from "@/hooks/use-mobile";
import { useIsTestnet } from "@/stores/use-global-settings-store";
import { AgentsUnavailableView } from "./agents-unavailable-view";
import { AgentsView } from "./agents-view";

interface Props {
	available: boolean;
}

export function AgentsPage({ available }: Props) {
	const isMobile = useIsMobile();
	const isTestnet = useIsTestnet();

	return (
		<>
			<DashboardFrameView
				{...DASHBOARD_FRAMES["/agents"]}
				isMobile={isMobile}
				bannerOffset={isTestnet}
				testnet={isTestnet}
				header={<DashboardHeader isMobile={isMobile} />}
				main={available ? <AgentsView network={isTestnet ? "testnet" : "mainnet"} /> : <AgentsUnavailableView />}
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
