import { createFileRoute } from "@tanstack/react-router";
import { StartupFallback } from "@/components/startup-fallback";
import { ROUTE_SEO } from "@/config/seo";
import { createLazyComponent } from "@/lib/lazy";
import { buildPageHead } from "@/lib/seo";
import { bootTradeRoute } from "@/lib/trade/trade-route-boot";

const TradeTerminalPage = createLazyComponent(
	() => import("@/components/trade/trade-terminal-page"),
	"TradeTerminalPage",
);

export const Route = createFileRoute("/builders-perp/")({
	ssr: false,
	pendingMinMs: 0,
	pendingComponent: StartupFallback,
	beforeLoad: ({ context }) => {
		void TradeTerminalPage.preload?.();
		bootTradeRoute(context.queryClient);
	},
	head: () => buildPageHead(ROUTE_SEO.BUILDERS_PERP),
	component: TradeTerminalPage,
});
