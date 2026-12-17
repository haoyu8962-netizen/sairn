import { createFileRoute } from "@tanstack/react-router";
import { AgentsPage } from "@/components/agents/agents-page";
import { AGENTS_FEATURES } from "@/config/agents-features";
import { BRAND_NAME } from "@/config/brand";
import { bootDashboardRoute } from "@/lib/navigation/boot-dashboard-route";
import { buildPageHead } from "@/lib/seo";

export const Route = createFileRoute("/agents/")({
	beforeLoad: () => bootDashboardRoute(),
	ssr: false,
	head: () =>
		buildPageHead({
			title: "AI Trading",
			description: `Use your own AI to check markets and draft orders that you confirm on ${BRAND_NAME}.`,
			path: "/agents",
			noIndex: !AGENTS_FEATURES.enabled,
		}),
	component: AgentsRoute,
});

function AgentsRoute() {
	return <AgentsPage available={AGENTS_FEATURES.enabled} />;
}
