import { createFileRoute, redirect } from "@tanstack/react-router";
import { AgentsPage } from "@/components/agents/agents-page";
import { bootDashboardRoute } from "@/lib/navigation/boot-dashboard-route";
import { buildPageHead } from "@/lib/seo";

export const Route = createFileRoute("/agents/order")({
	beforeLoad: ({ location }) => {
		if (location.hash || location.searchStr) throw redirect({ to: "/agents/order", replace: true });
		return bootDashboardRoute();
	},
	ssr: false,
	head: () => buildPageHead({ title: "AI Trading", path: "/agents/order", noIndex: true }),
	component: AgentsOrderRoute,
});

function AgentsOrderRoute() {
	return <AgentsPage available={false} />;
}
