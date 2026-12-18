import { createFileRoute, redirect } from "@tanstack/react-router";
import { AgentsPage } from "@/components/agents/agents-page";
import { AGENTS_FEATURES } from "@/config/agents-features";
import { MANUAL_REVIEW_QUERY, storeOpenedOrderLink } from "@/lib/agents/order-draft-session";
import { bootDashboardRoute } from "@/lib/navigation/boot-dashboard-route";
import { buildPageHead } from "@/lib/seo";

/** The fragment exactly as the browser received it; the router's copy may already be decoded. */
function readRawFragment(routerHash: string): string {
	if (typeof window !== "undefined" && window.location.hash.length > 1) return window.location.hash.slice(1);
	return routerHash;
}

export const Route = createFileRoute("/agents/order")({
	beforeLoad: ({ location }) => {
		if (location.hash || location.searchStr) {
			const fragment = readRawFragment(location.hash);
			if (AGENTS_FEATURES.enabled && fragment) {
				const manualReview = (location.searchStr ?? "").replace(/^\?/, "").split("&").includes(MANUAL_REVIEW_QUERY);
				storeOpenedOrderLink(fragment, Date.now(), { autoOpenBlocked: manualReview });
			}
			throw redirect({ to: "/agents/order", replace: true });
		}
		return bootDashboardRoute();
	},
	ssr: false,
	head: () => buildPageHead({ title: "AI Trading", path: "/agents/order", noIndex: true }),
	component: AgentsOrderRoute,
});

function AgentsOrderRoute() {
	return <AgentsPage available={AGENTS_FEATURES.enabled} view="order" />;
}
