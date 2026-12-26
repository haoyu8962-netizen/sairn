import { Trans, useLingui } from "@lingui/react/macro";
import { EXECUTOR_AGENT_NAME, type ExecutorPairingInput } from "@sairn/hl-core/executor-pairing";
import { Button, TextInput } from "@sairn/ui";
import { useState } from "react";
import { useCopyToClipboard } from "@/hooks/ui/use-copy-to-clipboard";

export interface ExecutorEntry {
	open: boolean;
	disabled: boolean;
	onToggle: () => void;
	onReview: (input: ExecutorPairingInput) => boolean;
	accountCode?: () => string | null;
}

/** Entered here only. Do not hydrate from URLs, storage or the clipboard. */
export function ExecutorForm({ executor, hasAgents }: { executor: ExecutorEntry; hasAgents: boolean }) {
	const { t } = useLingui();
	const { copy } = useCopyToClipboard();
	const [request, setRequest] = useState("");
	const [check, setCheck] = useState("");
	const [invalid, setInvalid] = useState(false);
	const disabled = executor.disabled || hasAgents;

	return (
		<div className="space-y-3 border-b border-api-wallet-stroke-card px-4 pb-4 min-[1001px]:px-5">
			{executor.accountCode && !hasAgents && (
				<div className="flex flex-wrap items-center gap-2">
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={disabled}
						onClick={() => {
							const code = executor.accountCode?.();
							if (code) void copy(code);
						}}
					>
						<Trans>Copy account code</Trans>
					</Button>
					<p className="min-w-0 flex-1 basis-56 text-xs leading-5 text-api-wallet-muted">
						<Trans>
							Contains your public address. Paste only into your own executor within 10 minutes. Do not send it to an
							AI.
						</Trans>
					</p>
				</div>
			)}
			<p className="text-xs leading-5 text-api-wallet-muted">
				{hasAgents ? (
					<Trans>Use a dedicated account with no other named API wallets. Check the list below.</Trans>
				) : (
					<Trans>
						Use only the request and code from your own executor on another device. Never enter a private key.
					</Trans>
				)}
			</p>
			<div className="grid grid-cols-1 items-end gap-3 min-[1001px]:grid-cols-4">
				<div className="min-w-0 min-[1001px]:col-span-2">
					<TextInput
						label={t`Connection request`}
						dir="ltr"
						value={request}
						autoComplete="off"
						autoCapitalize="none"
						spellCheck={false}
						maxLength={112}
						disabled={disabled}
						placeholder={`${EXECUTOR_AGENT_NAME}:1:…`}
						onChange={(event) => {
							const value = event.target.value.trim();
							const allowed = value.startsWith(EXECUTOR_AGENT_NAME) || EXECUTOR_AGENT_NAME.startsWith(value);
							setRequest(allowed ? value : "");
							setCheck("");
							setInvalid(!allowed);
						}}
					/>
				</div>
				<TextInput
					label={t`Check code`}
					dir="ltr"
					value={check}
					autoComplete="off"
					autoCapitalize="none"
					spellCheck={false}
					disabled={disabled || !request}
					onChange={(event) => {
						const value = event.target.value.trim();
						const allowed = /^[0-9a-f]{0,8}$/i.test(value);
						setCheck(allowed ? value : "");
						setInvalid(!allowed);
					}}
				/>
				<Button
					type="button"
					disabled={disabled || check.length !== 8}
					onClick={() => setInvalid(!executor.onReview({ request, check }))}
				>
					<Trans>Review request</Trans>
				</Button>
			</div>
			{invalid ? (
				<p role="alert" className="text-xs leading-5 text-error">
					<Trans>
						Check the request, code, account, network and both devices’ clocks. Requests expire in 10 minutes.
					</Trans>
				</p>
			) : null}
		</div>
	);
}
