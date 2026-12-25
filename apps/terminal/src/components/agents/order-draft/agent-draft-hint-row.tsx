import { useLingui } from "@lingui/react/macro";
import { InfoIcon } from "@phosphor-icons/react";
import { Tooltip } from "@sairn/ui";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { TOUCH_PRESS_FADE_CLASS } from "@/components/ui/touch-press";
import { cn } from "@/lib/cn";

export interface AgentDraftHintAction {
	key: string;
	label: string;
	onPress: () => void;
}

interface Props {
	variant: "desktop" | "mobile";
	phase: string;
	text: string;
	actions: readonly AgentDraftHintAction[];
}

function useIsTruncated(ref: RefObject<HTMLElement | null>, enabled: boolean, text: string): boolean {
	const [truncated, setTruncated] = useState(false);
	useLayoutEffect(() => {
		const node = ref.current;
		if (!enabled || !node || text === "") {
			setTruncated(false);
			return;
		}
		function measure() {
			if (node) setTruncated(node.scrollWidth > node.clientWidth);
		}
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(node);
		return () => observer.disconnect();
	}, [ref, enabled, text]);
	return truncated;
}

export function AgentDraftHintRow({ variant, phase, text, actions }: Props) {
	const { t } = useLingui();
	const mobile = variant === "mobile";
	const textRef = useRef<HTMLOutputElement>(null);
	const truncated = useIsTruncated(textRef, !mobile, text);

	return (
		<div
			data-slot="agent-draft-hint"
			data-phase={phase}
			className={cn(
				"flex text-xs text-trading-panel-muted",
				mobile ? "mt-2 min-h-10 flex-wrap items-start gap-x-2" : "h-5 items-center gap-2",
			)}
		>
			<output
				ref={textRef}
				data-slot="agent-draft-hint-text"
				className={cn("min-w-0", mobile ? "grow basis-32 py-2 leading-4 break-words" : "flex-1 truncate leading-5")}
			>
				{text}
			</output>
			{truncated && (
				<Tooltip
					content={
						<span data-slot="agent-draft-hint-full" className="block max-w-xs">
							{text}
						</span>
					}
					side="top"
				>
					<button
						type="button"
						data-slot="agent-draft-hint-more"
						aria-label={t`Show the whole message`}
						className="flex shrink-0 items-center rounded-8 p-0.5 text-trading-panel-fg"
					>
						<InfoIcon size={14} aria-hidden />
					</button>
				</Tooltip>
			)}
			<div className={cn("flex shrink-0", mobile ? "ms-auto gap-1" : "items-center gap-2")}>
				{actions.map((action) => (
					<button
						key={action.key}
						type="button"
						onClick={action.onPress}
						className={cn(
							"shrink-0 rounded-8 font-medium text-trading-panel-fg hover:underline",
							mobile ? cn("mt-1 min-h-8 px-2", TOUCH_PRESS_FADE_CLASS) : "px-1 py-0.5",
						)}
					>
						{action.label}
					</button>
				))}
			</div>
		</div>
	);
}
