import { Trans } from "@lingui/react/macro";
import { InfoIcon, WalletIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { Button } from "@sairn/ui";
import { CopyValueButton } from "@/components/ui/copy-value-button";
import { shortenAddress } from "@/lib/format";
import { ApiWalletActionModal } from "./api-wallet-action-modal";
import type { ApiWalletAction } from "./api-wallet-action-state";
import { type ExecutorEntry, ExecutorForm } from "./api-wallet-executor-form";
import { ApiWalletForm } from "./api-wallet-form";
import { ApiWalletList } from "./api-wallet-list";

export type ApiWalletPageState = "normal" | "empty" | "loading" | "error" | "retained" | "disconnected" | "nonMaster";

export type ApiWalletListState = Exclude<ApiWalletPageState, "nonMaster">;

export type ApiWalletValidityDays = 30 | 90 | 180;

export type ApiWalletAgentStatus = "active" | "expiring" | "today" | "expired" | "noExpiry" | "unknown";

export interface ApiWalletAgentView {
	id: string;
	name: string;
	address: string;
	expiresAt: string | null;
	expiryLabel: string;
	status: ApiWalletAgentStatus;
	statusDetail?: string;
}

export type ApiWalletActionKind = ApiWalletAction;

export type ApiWalletActionStage = "review" | "awaiting" | "submitted" | "reconciling" | "done";

export type ApiWalletActionResult = "success" | "rejected" | "apiError" | "unknown";

export type ApiWalletActionSigner = "embedded" | "external";

export interface ApiWalletActionView {
	open: boolean;
	kind: ApiWalletActionKind;
	executorOwner?: string;
	executorNetwork?: string;
	stage: ApiWalletActionStage;
	signer?: ApiWalletActionSigner;
	result?: ApiWalletActionResult;
	agentName: string;
	agentAddress: string;
	validityLabel?: string;
	errorMessage?: string;
	privateKey?: string;
	privateKeyVisible?: boolean;
	credentialDownloaded?: boolean;
	credentialSaved?: boolean;
	locked: boolean;
	confirmDisabled?: boolean;
}

export interface ApiWalletViewProps {
	pageState: ApiWalletPageState;
	listState: ApiWalletListState;
	masterWalletReason?: string | null;
	accountAddress?: string;
	accountLabel?: string;
	name: string;
	nameError?: string;
	executor?: ExecutorEntry;
	generatedAddress?: string;
	validityDays: ApiWalletValidityDays;
	agents: ApiWalletAgentView[];
	action: ApiWalletActionView | null;
	canGenerate: boolean;
	canAuthorize: boolean;
	isRefreshing?: boolean;
	onNameChange: (name: string) => void;
	onValidityChange: (validityDays: ApiWalletValidityDays) => void;
	onGenerate: () => void;
	onAuthorize: () => void;
	onRemove: (agent: ApiWalletAgentView) => void;
	onRetry: () => void;
	onConnect: () => void;
	onCloseAction: () => void;
	onConfirmAction: () => void;
	onVerifyAgain: () => void;
	onTogglePrivateKey: () => void;
	onDownloadCredential: () => void;
	onCredentialSavedChange: (saved: boolean) => void;
	onFinishAction: () => void;
}

export function ApiWalletView({
	pageState,
	listState,
	masterWalletReason = null,
	accountAddress,
	accountLabel,
	executor,
	agents,
	action,
	isRefreshing = false,
	onRemove,
	onRetry,
	onCloseAction,
	onConfirmAction,
	onVerifyAgain,
	onTogglePrivateKey,
	onDownloadCredential,
	onCredentialSavedChange,
	onFinishAction,
	...browserForm
}: ApiWalletViewProps) {
	return (
		<section
			data-api-wallet-state={pageState}
			className="mx-auto flex w-full max-w-[var(--api-wallet-content-max)] flex-col overflow-hidden rounded-24 bg-surface text-api-wallet-fg shadow-api-wallet-page min-[1001px]:min-h-[var(--api-wallet-page-min-height)]"
		>
			<header className="flex flex-wrap items-start justify-between gap-4 pt-4 pb-3 px-4 min-[1001px]:px-5">
				<div className="max-w-[var(--api-wallet-description-max)]">
					<p className="text-2xs text-api-wallet-subtle">
						<Trans>Account / API Wallet</Trans>
					</p>
					<h1 className="mt-1 text-xl font-bold tracking-heading-1 text-api-wallet-fg">
						<Trans>API Wallet</Trans>
					</h1>
				</div>

				{accountAddress ? (
					<div className="flex items-center gap-2 rounded-20 border border-api-wallet-stroke-input px-3 py-2">
						<WalletIcon className="size-4 shrink-0 text-api-wallet-subtle" />
						<div className="min-w-0">
							<p className="text-3xs text-api-wallet-subtle">{accountLabel ?? <Trans>Owner</Trans>}</p>
							<p className="font-mono text-xs font-semibold tabular-nums text-api-wallet-fg">
								<bdi dir="ltr">{shortenAddress(accountAddress)}</bdi>
							</p>
						</div>
						<CopyValueButton value={accountAddress} appearance="icon" />
					</div>
				) : null}
			</header>

			<div className="mb-4 flex items-start gap-3 py-3 mx-4 min-[1001px]:mx-5">
				<InfoIcon className="mt-0.5 size-4 shrink-0 text-api-wallet-subtle" />
				<div className="min-w-0 space-y-1">
					<p className="text-xs font-semibold text-api-wallet-fg">
						<Trans>Understand the approval boundary</Trans>
					</p>
					<p className="text-xs leading-5 text-api-wallet-muted">
						<Trans>
							An approved API wallet can sign delegated L1 actions such as placing and cancelling orders and adjusting
							leverage or margin mode. Approval is not scoped per action. Master-only actions, including external
							withdrawals, still require the master wallet.
						</Trans>
					</p>
					{executor ? (
						<Button
							type="button"
							variant="link"
							intent="brand"
							size="sm"
							className="h-auto max-w-full whitespace-normal px-0 text-start"
							disabled={!executor.open && executor.disabled}
							onClick={executor.onToggle}
						>
							{executor.open ? <Trans>Back</Trans> : <Trans>Connect local executor</Trans>}
						</Button>
					) : null}
				</div>
			</div>

			{pageState === "nonMaster" && masterWalletReason ? (
				<div className="mb-3 flex items-start gap-3 rounded-16 border border-stroke-weak px-3.5 py-3 mx-4 min-[1001px]:mx-5">
					<InfoIcon className="mt-0.5 size-4 shrink-0 text-api-wallet-subtle" />
					<p className="text-xs leading-5 text-api-wallet-muted">{masterWalletReason}</p>
				</div>
			) : null}

			{pageState === "nonMaster" && !masterWalletReason ? (
				<div
					role="alert"
					className="mb-3 flex items-start gap-3 rounded-16 bg-error-soft px-3.5 py-3 mx-4 min-[1001px]:mx-5"
				>
					<WarningCircleIcon className="mt-0.5 size-4 shrink-0 text-error" weight="fill" />
					<div>
						<p className="text-2sm font-bold text-api-wallet-fg">
							<Trans>The active wallet is not this account's master wallet</Trans>
						</p>
						<p className="mt-0.5 text-xs leading-5 text-api-wallet-muted">
							<Trans>
								Only the matching master wallet can approve or remove API wallets. Switch wallets to continue.
							</Trans>
						</p>
					</div>
				</div>
			) : null}

			{executor?.open ? (
				<ExecutorForm executor={executor} hasAgents={pageState === "normal"} />
			) : (
				<ApiWalletForm pageState={pageState} {...browserForm} />
			)}

			<ApiWalletList
				listState={listState}
				canRemove={pageState === "normal"}
				agents={agents}
				isRefreshing={isRefreshing}
				onRemove={onRemove}
				onRetry={onRetry}
			/>

			{action?.open ? (
				<ApiWalletActionModal
					action={action}
					onClose={onCloseAction}
					onConfirm={onConfirmAction}
					onVerifyAgain={onVerifyAgain}
					onTogglePrivateKey={onTogglePrivateKey}
					onDownloadCredential={onDownloadCredential}
					onCredentialSavedChange={onCredentialSavedChange}
					onFinish={onFinishAction}
				/>
			) : null}
		</section>
	);
}
