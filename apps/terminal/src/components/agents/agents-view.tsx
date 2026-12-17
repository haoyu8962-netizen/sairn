import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useId } from "react";
import { ApiWalletCopyButton } from "@/components/api-wallet/api-wallet-copy-button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { TOUCH_PRESS_CLASS } from "@/components/ui/touch-press";
import { BRAND_NAME } from "@/config/brand";
import type { PublicNetwork } from "@/config/public-origins";
import { useGeoRestriction } from "@/hooks/use-geo-restriction";
import { cn } from "@/lib/cn";
import { useNumberFormat } from "@/lib/format";
import { AgentsClientSetup } from "./agents-client-setup";

interface Props {
	network: PublicNetwork;
}

const SECTION_CLASS = "rounded-24 bg-surface p-4 shadow-raised min-[1001px]:p-5";
const HEADING_CLASS = "text-base font-semibold text-fg";

const FAQ: readonly { question: MessageDescriptor; answer: MessageDescriptor }[] = [
	{
		question: msg`Do I need to code?`,
		answer: msg`No. Add one address to your AI app, then talk to it as usual.`,
	},
	{
		question: msg`Can my AI place orders by itself?`,
		answer: msg`Not through this connection: it can only draft orders, not submit them. An order is sent only after it's confirmed on the ${BRAND_NAME} website. But ${BRAND_NAME} can't tell whether you or a program controlling your browser clicked Confirm, so if your AI can control your browser, confirm orders on your phone.`,
	},
	{
		question: msg`What happens when my computer is off?`,
		answer: msg`Connecting doesn't install a background program on your computer. Turning it off doesn't affect orders already on the exchange.`,
	},
	{
		question: msg`Who charges fees?`,
		answer: msg`Connecting your AI is free. Orders you confirm pay the usual Hyperliquid fees and the same ${BRAND_NAME} builder fee as orders you place yourself.`,
	},
	{
		question: msg`What data is public?`,
		answer: msg`Balances, positions and trades of every Hyperliquid address are public. The connection address needs no account. What your AI can see also depends on the permissions and settings you give it.`,
	},
	{
		question: msg`My AI doesn't show the ${BRAND_NAME} tools`,
		answer: msg`Start a new session or reload the MCP servers in your AI app. Some apps load their tool list only when a session starts.`,
	},
];

export function AgentsView({ network }: Props) {
	const { t } = useLingui();
	const { formatNumber, formatPercent } = useNumberFormat();
	const titleId = useId();
	const { tradeRestricted } = useGeoRestriction();
	const draftAmount = formatNumber(100);
	const draftOffset = formatPercent(0.02, { decimals: 0, signDisplay: "auto" });
	const prompts = [
		{ id: "markets", text: t`What are the BTC and ETH perp prices and funding rates on ${BRAND_NAME}?` },
		{ id: "liquidation", text: t`How far are my positions from liquidation?` },
		{
			id: "draft",
			text: t`Draft a limit order to buy ${draftAmount} USDC of BTC spot, ${draftOffset} below the current price.`,
		},
	];

	return (
		<div className="flex flex-col gap-3" data-agents-page="">
			<section className={SECTION_CLASS} aria-labelledby={titleId}>
				<h1 id={titleId} className="text-xl font-bold text-fg">
					<Trans>AI Trading</Trans>
				</h1>
				<p className="mt-1 max-w-3xl text-sm text-fg-muted">
					<Trans>
						Use your own AI to check markets, look at your account and draft orders. You confirm every order on{" "}
						{BRAND_NAME}.
					</Trans>
				</p>
			</section>

			<div className="grid grid-cols-1 gap-3 min-[1001px]:grid-cols-2">
				<section className={SECTION_CLASS}>
					<h2 className={HEADING_CLASS}>
						<Trans>Connect your AI</Trans>
					</h2>
					{tradeRestricted && (
						<p className="mt-2 text-2sm text-fg-muted" data-agents-region-note="">
							<Trans>You can't place orders on {BRAND_NAME} from your region. Your AI can still look up markets.</Trans>
						</p>
					)}
					<div className="mt-3">
						<AgentsClientSetup network={network} />
					</div>
				</section>

				<div className="flex flex-col gap-3">
					<section className={SECTION_CLASS}>
						<h2 className={HEADING_CLASS}>
							<Trans>What your AI can see</Trans>
						</h2>
						<p className="mt-2 text-2sm text-fg-muted">
							<Trans>
								By default your AI can only look up public market data and draft orders. To let it see your positions,
								tell it your account address.
							</Trans>
						</p>
						<p className="mt-2 text-2sm text-fg-muted">
							<Trans>
								An address's balances, positions and history are public on chain anyway. But once you tell your AI, that
								AI company knows the address is yours. {BRAND_NAME} never shares your address for you.
							</Trans>
						</p>
					</section>

					<section className={SECTION_CLASS}>
						<h2 className={HEADING_CLASS}>
							<Trans>Try asking</Trans>
						</h2>
						<ul className="mt-2 flex flex-col gap-2">
							{prompts.map((prompt) => (
								<PromptRow key={prompt.id} text={prompt.text} />
							))}
						</ul>
					</section>
				</div>
			</div>

			<section className={SECTION_CLASS}>
				<h2 className={HEADING_CLASS}>
					<Trans>Questions</Trans>
				</h2>
				<div className="mt-2 flex flex-col divide-y divide-stroke-weak">
					{FAQ.map((item) => (
						<Collapsible key={item.question.id}>
							<CollapsibleTrigger
								className={cn(
									"group flex w-full items-center justify-between gap-3 py-3 text-start text-2sm font-medium text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus",
									TOUCH_PRESS_CLASS,
								)}
							>
								{t(item.question)}
								<CaretDownIcon
									aria-hidden
									className="size-4 shrink-0 text-fg-muted transition-transform group-data-panel-open:rotate-180 motion-reduce:transition-none"
								/>
							</CollapsibleTrigger>
							<CollapsibleContent>
								<p className="pb-3 text-2sm text-fg-muted">{t(item.answer)}</p>
							</CollapsibleContent>
						</Collapsible>
					))}
				</div>
			</section>
		</div>
	);
}

function PromptRow({ text }: { text: string }) {
	const id = useId();
	return (
		<li className="flex items-start justify-between gap-3 rounded-16 border border-stroke-weak p-3">
			<p id={id} className="min-w-0 text-2sm text-fg">
				{text}
			</p>
			<ApiWalletCopyButton value={text} describedBy={id} />
		</li>
	);
}
