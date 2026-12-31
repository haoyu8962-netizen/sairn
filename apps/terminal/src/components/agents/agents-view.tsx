import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { CaretDownIcon } from "@phosphor-icons/react";
import { RadioGroup, RadioGroupItem } from "@sairn/ui";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { CopyValueButton } from "@/components/ui/copy-value-button";
import { TOUCH_PRESS_CLASS } from "@/components/ui/touch-press";
import { PERSONAL_EXECUTOR_GUIDE } from "@/config/agents";
import { AGENTS_FEATURES } from "@/config/agents-features";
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
		answer: msg`Not through this connection. ${BRAND_NAME} sends AI-drafted orders only after confirmation but can't tell who clicked Confirm. If AI controls your browser, confirm on your phone.`,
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
		answer: msg`Hyperliquid balances, positions and trades are public. No account is needed to connect. Check your AI app's permissions too.`,
	},
	{
		question: msg`My AI doesn't show the ${BRAND_NAME} tools`,
		answer: msg`Reload your AI app's MCP servers or start a new session to refresh its tools.`,
	},
];

export function AgentsView({ network }: Props) {
	const { t } = useLingui();
	const { formatNumber, formatPercent } = useNumberFormat();
	const titleId = useId();
	const { actionsBlocked, tradeRestricted } = useGeoRestriction();
	const [mode, setMode] = useState<"web" | "personal">("web");
	const canConnect = AGENTS_FEATURES.autoEnabled && !actionsBlocked;
	const personal = canConnect && mode === "personal";
	const draftAmount = formatNumber(100);
	const draftOffset = formatPercent(0.02, { decimals: 0, signDisplay: "auto" });
	const prompts = personal
		? [
				{
					id: "status",
					text: t`Call get_status on ${network}. Show the network, limits and unresolved requests. Do not place orders.`,
				},
				{
					id: "preview",
					text: t`Preview a spot purchase. Ask me for the market and amount first. Show the quantity and price limit. Do not submit.`,
				},
				{
					id: "receipt",
					text: t`Check the last order by its original request ID. Show the fill and remaining quantity. Do not resubmit.`,
				},
			]
		: [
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

			{canConnect && (
				<RadioGroup
					aria-label={t`Connect your AI`}
					value={mode}
					onValueChange={(value) => {
						if (value === "web" || value === "personal") setMode(value);
					}}
					orientation="horizontal"
					className="flex-wrap gap-x-6 gap-y-7 px-4 py-1"
				>
					<RadioGroupItem value="web" label={t`Web drafts`} />
					<RadioGroupItem value="personal" label={t`Personal executor`} />
				</RadioGroup>
			)}

			<div className="grid grid-cols-1 gap-3 min-[1001px]:grid-cols-2">
				<section className={SECTION_CLASS}>
					<h2 className={HEADING_CLASS}>
						{personal ? <Trans>Connect local executor</Trans> : <Trans>Connect your AI</Trans>}
					</h2>
					{tradeRestricted && (
						<p className="mt-2 text-2sm text-fg-muted" data-agents-region-note="">
							<Trans>You can't place orders on {BRAND_NAME} from your region. Your AI can still look up markets.</Trans>
						</p>
					)}
					<div className="mt-3">
						{personal ? <PersonalSetup network={network} /> : <AgentsClientSetup network={network} />}
					</div>
				</section>

				<div className="flex flex-col gap-3">
					<section className={SECTION_CLASS}>
						<h2 className={HEADING_CLASS}>
							<Trans>What your AI can see</Trans>
						</h2>
						{personal ? (
							<p className="mt-2 text-2sm text-fg-muted">
								<Trans>
									Your AI can see data from the linked account. A private tunnel requires your consent for each request
									and can only read and draft. Confirm each trade on your computer.
								</Trans>
							</p>
						) : (
							<>
								<p className="mt-2 text-2sm text-fg-muted">
									<Trans>
										By default your AI can only look up public market data and draft orders. To let it see your
										positions, tell it your account address.
									</Trans>
								</p>
								<p className="mt-2 text-2sm text-fg-muted">
									<Trans>
										Sharing your address tells the AI provider it's yours. {BRAND_NAME} never shares it for you.
									</Trans>
								</p>
							</>
						)}
					</section>

					<section className={SECTION_CLASS}>
						<h2 className={HEADING_CLASS}>
							<Trans>Try asking</Trans>
						</h2>
						<ul className="mt-1 flex flex-col divide-y divide-stroke-weak">
							{prompts.map((prompt) => (
								<PromptRow key={prompt.id} text={prompt.text} />
							))}
						</ul>
						{personal ? (
							<p className="mt-2 text-2sm text-fg-muted">
								<Trans>
									For a private draft, type draft in the executor to check the order and time left. Only you can submit
									it there.
								</Trans>
							</p>
						) : (
							<p className="mt-2 text-2sm text-fg-muted">
								<Trans>
									USDC market orders use the mark price for size (rounded down) and Order Value. AI estimates use the
									mid price when available. The fill value may exceed your USDC amount.
								</Trans>
							</p>
						)}
					</section>
				</div>
			</div>

			{!personal && (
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
			)}
		</div>
	);
}

function PersonalSetup({ network }: Props) {
	const launcher = `${BRAND_NAME}.command`;
	const link = cn(
		"inline-flex min-h-10 items-center font-medium text-fg underline underline-offset-4",
		TOUCH_PRESS_CLASS,
	);
	return (
		<div className="flex flex-col gap-3 text-2sm text-fg-muted" data-personal-setup="">
			<div className="flex flex-wrap items-center justify-between gap-x-3">
				<span className="font-medium text-fg">
					{network === "mainnet" ? <Trans>Mainnet</Trans> : <Trans>Testnet</Trans>}
				</span>
				<a className={link} href={PERSONAL_EXECUTOR_GUIDE} target="_blank" rel="noopener noreferrer">
					<Trans>Setup guide</Trans>
				</a>
			</div>
			<ol className="flex list-decimal flex-col gap-2 ps-5">
				<li>
					<Trans>
						Open {launcher} on your Mac. Select {network}, then 1 for a local client or 2 for a private tunnel.
					</Trans>
				</li>
				<li>
					<Trans>
						In API Wallet, choose Connect local executor. Paste the account code only into your executor. Never send it
						to AI.
					</Trans>
				</li>
				<li>
					<Trans>Keep the executor open. Open {launcher} again, select the same network and choose your client.</Trans>
				</li>
			</ol>
			<p>
				<Trans>
					Approving an API wallet grants account-wide trading access. Local limits cannot protect a leaked key.
				</Trans>
			</p>
			<Link className={cn(link, "self-start")} to="/api-wallet">
				<Trans>Open API Wallet</Trans>
			</Link>
		</div>
	);
}

function PromptRow({ text }: { text: string }) {
	const id = useId();
	return (
		<li className="flex items-start justify-between gap-3 py-2.5">
			<p id={id} className="min-w-0 text-2sm text-fg">
				{text}
			</p>
			<CopyValueButton value={text} describedBy={id} />
		</li>
	);
}
