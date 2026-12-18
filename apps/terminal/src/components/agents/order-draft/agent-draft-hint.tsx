import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { getDraftAgeMinutes, getDraftReceiptLine, shortenAccount } from "@/domain/agents/order-draft";
import { useCopyToClipboard } from "@/hooks/ui/use-copy-to-clipboard";
import { describeEndedAgentDraft } from "@/lib/agents/agent-draft-end-reason";
import { useHyperliquid } from "@/lib/hyperliquid";
import { type AgentDraftContext, useAgentDraft, useReplacedAgentDraft } from "@/stores/use-agent-draft-store";
import { useIsTestnet } from "@/stores/use-global-settings-store";
import { useOrderEntryActions, useOrderFormAgentSource } from "@/stores/use-order-entry-store";
import { type AgentDraftCommand, sendAgentDraftCommand } from "./agent-draft-commands";
import { type AgentDraftHintAction, AgentDraftHintRow } from "./agent-draft-hint-row";

interface Props {
	variant: "desktop" | "mobile";
}

const AGE_REFRESH_MS = 30_000;

function command(key: AgentDraftCommand, label: string, instance: string): AgentDraftHintAction {
	return { key, label, onPress: () => sendAgentDraftCommand(key, instance) };
}

/**
 * The draft the row speaks for: the current one while it offers, holds or sent the form, otherwise a draft a newer
 * link replaced while the form still holds it (so its Clear stays in reach while the newer one waits or was dropped),
 * otherwise the current one.
 */
function pickShownDraft(current: AgentDraftContext | null, replaced: AgentDraftContext | null) {
	if (current && current.phase !== "account-mismatch" && current.phase !== "check-failed") return current;
	return replaced ?? current;
}

function useNow(enabled: boolean) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!enabled) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), AGE_REFRESH_MS);
		return () => clearInterval(timer);
	}, [enabled]);
	return now;
}

export function AgentDraftHint({ variant }: Props) {
	const { t } = useLingui();
	const current = useAgentDraft();
	const replaced = useReplacedAgentDraft();
	const source = useOrderFormAgentSource();
	const { resetForm } = useOrderEntryActions();
	const { clientKey } = useHyperliquid();
	const network = useIsTestnet() ? "testnet" : "mainnet";
	const { copy } = useCopyToClipboard();
	const draft = pickShownDraft(current, replaced);
	const showsAge = draft?.phase === "filled" || draft?.phase === "offered";
	const now = useNow(showsAge);
	if (!draft) {
		if (source === null) return null;
		return (
			<AgentDraftHintRow
				variant={variant}
				phase="ended"
				text={t`This form was filled from an AI draft that no longer applies. Clear the form before you place an order.`}
				actions={[{ key: "clear", label: t`Clear`, onPress: resetForm }]}
			/>
		);
	}
	if (draft.phase === "submitted" && source === draft.instance && !isSubmittedDraftSession(draft)) {
		return (
			<AgentDraftHintRow
				variant={variant}
				phase="ended"
				text={t`This form was filled from an AI draft that no longer applies. Clear the form before you place an order.`}
				actions={[command("clear", t`Clear`, draft.instance)]}
			/>
		);
	}
	if (draft.phase === "submitted" && draft.receiptDismissed) {
		if (source !== draft.instance) return null;
		return (
			<AgentDraftHintRow
				variant={variant}
				phase="submitted"
				text={t`This form holds an AI draft that was already sent. Clear the form to place your own order.`}
				actions={[command("clear", t`Clear`, draft.instance)]}
			/>
		);
	}

	function isSubmittedDraftSession(sent: AgentDraftContext): boolean {
		if (sent.network !== network) return false;
		return clientKey === "disconnected" || sent.account === null || sent.account === clientKey.toLowerCase();
	}

	const ageMinutes = showsAge ? getDraftAgeMinutes(draft.draftedAt, now) : null;
	const { text, actions } = describeHint(draft, ageMinutes);

	function describeHint(
		draft: AgentDraftContext,
		ageMinutes: number | null,
	): { text: string; actions: AgentDraftHintAction[] } {
		const { instance } = draft;
		const signedIn = clientKey !== "disconnected";
		const ignore = command("ignore", t`Ignore`, instance);
		switch (draft.phase) {
			case "offered":
				return {
					text:
						ageMinutes === null
							? t`Received an AI draft`
							: t`Received an AI draft from ${ageMinutes} min ago. Check the prices.`,
					actions: [command("fill", t`Fill in`, instance), ignore],
				};
			case "account-mismatch": {
				const expected = shortenAccount(draft.draftAccount ?? "");
				if (clientKey === "disconnected") {
					return {
						text: t`This AI draft is for account ${expected}. Connect that account to fill it in.`,
						actions: [ignore],
					};
				}
				const current = shortenAccount(clientKey);
				return {
					text: t`This AI draft is for account ${expected}. You're signed in as ${current}.`,
					actions: [ignore],
				};
			}
			case "check-failed":
				return {
					text: t`Couldn't check whether this AI draft was already submitted.`,
					actions: signedIn ? [command("retry", t`Retry`, instance), ignore] : [ignore],
				};
			case "submitted": {
				const account = draft.account;
				const copyReceipt: AgentDraftHintAction = {
					key: "copy",
					label: t`Copy`,
					onPress: () => {
						if (account) void copy(getDraftReceiptLine(account, draft.id));
					},
				};
				const dismiss = command("dismiss", t`Dismiss`, instance);
				return {
					text: t`AI draft sent. Copy the account and draft ID for your AI.`,
					actions:
						source === instance ? [copyReceipt, command("clear", t`Clear`, instance), dismiss] : [copyReceipt, dismiss],
				};
			}
			case "ended":
				return {
					text: describeEndedAgentDraft(draft.endReason ?? "used", (descriptor) => t(descriptor)),
					actions: [command("clear", t`Clear`, instance)],
				};
			case "filled": {
				const clear = command("clear", t`Clear`, instance);
				if (draft.idStatus === "failed" && signedIn) {
					return {
						text: t`Couldn't check whether this AI draft was already submitted.`,
						actions: [command("retry", t`Retry`, instance), clear],
					};
				}
				return {
					text: ageMinutes === null ? t`AI draft` : t`AI draft from ${ageMinutes} min ago. Check the prices.`,
					actions: [clear],
				};
			}
		}
	}

	return <AgentDraftHintRow variant={variant} phase={draft.phase} text={text} actions={actions} />;
}
