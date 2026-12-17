import { Trans, useLingui } from "@lingui/react/macro";
import { RadioGroup, RadioGroupItem } from "@sairn/ui";
import { useId, useState } from "react";
import { ApiWalletCopyButton } from "@/components/api-wallet/api-wallet-copy-button";
import {
	type AgentClientConfig,
	type AgentClientId,
	getAgentsConnectionUrl,
	getVisibleAgentClients,
} from "@/config/agents";
import type { PublicNetwork } from "@/config/public-origins";

interface Props {
	network: PublicNetwork;
	clients?: readonly AgentClientConfig[];
}

export function AgentsClientSetup({ network, clients }: Props) {
	const { t } = useLingui();
	const valueId = useId();
	const visibleClients = getVisibleAgentClients(clients);
	const [selectedId, setSelectedId] = useState<AgentClientId>(visibleClients[0]?.id ?? "other");
	const selected = visibleClients.find((client) => client.id === selectedId) ?? visibleClients[0];
	if (!selected) return null;

	const url = getAgentsConnectionUrl(network);
	const value = selected.setup.kind === "command" ? selected.setup.command(url) : url;

	return (
		<div className="flex flex-col gap-3">
			{visibleClients.length > 1 && (
				<RadioGroup
					aria-label={t`Your AI`}
					value={selectedId}
					onValueChange={(next) => setSelectedId(next as AgentClientId)}
					className="flex-row flex-wrap gap-x-6 gap-y-7"
				>
					{visibleClients.map((client) => (
						<RadioGroupItem
							key={client.id}
							value={client.id}
							label={typeof client.name === "string" ? client.name : t(client.name)}
						/>
					))}
				</RadioGroup>
			)}
			<div className="flex flex-col gap-2 rounded-16 border border-stroke-weak p-3">
				<div className="flex items-center justify-between gap-3">
					<p className="text-xs text-fg-muted">
						{selected.setup.kind === "command" ? <Trans>Command</Trans> : <Trans>Connection address</Trans>}
					</p>
					<ApiWalletCopyButton value={value} describedBy={valueId} />
				</div>
				<code
					id={valueId}
					dir="ltr"
					data-agents-setup-value=""
					className="block whitespace-pre-wrap break-all text-left font-mono text-xs text-fg min-[1001px]:text-2sm"
				>
					{value}
				</code>
			</div>
			<ol className="flex list-decimal flex-col gap-1 ps-5 text-2sm text-fg-muted">
				{selected.steps.map((step) => (
					<li key={step.id}>{t(step)}</li>
				))}
			</ol>
			<p className="text-2sm text-fg-muted" data-agents-local-control="">
				{selected.runsCommands ? (
					<Trans>
						An AI like this can run programs on your computer and may control your browser. Confirm orders on your
						phone, and don't turn on Stay Connected for your everyday account on this computer.
					</Trans>
				) : (
					<Trans>
						If your AI can run programs on your computer or control your browser, confirm orders on your phone, and
						don't turn on Stay Connected for your everyday account on this computer.
					</Trans>
				)}
			</p>
		</div>
	);
}
