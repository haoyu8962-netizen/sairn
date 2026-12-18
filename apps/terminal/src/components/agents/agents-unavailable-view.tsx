import { Trans } from "@lingui/react/macro";

export function AgentsUnavailableView() {
	return (
		<section className="rounded-24 bg-surface p-4 shadow-raised min-[1001px]:p-5">
			<h1 className="text-xl font-bold text-fg">
				<Trans>AI Trading</Trans>
			</h1>
			<p className="mt-1 text-sm text-fg-muted">
				<Trans>Not available yet.</Trans>
			</p>
		</section>
	);
}
