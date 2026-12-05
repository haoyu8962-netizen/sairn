import { useLingui } from "@lingui/react/macro";
import { ArrowsInLineVerticalIcon, ArrowsOutLineVerticalIcon } from "@phosphor-icons/react";
import { useId } from "react";
import { TOUCH_PRESS_FADE_CLASS } from "@/components/ui/touch-press";
import { cn } from "@/lib/cn";
import type { MobileDisclosureSetController } from "./use-mobile-disclosure-set";

interface Props {
	positionKeys: readonly string[];
	disclosure: MobileDisclosureSetController;
	canCloseAll: boolean;
	onCloseAll: () => void;
	unavailableReason: string | null;
}

const toggleClassName =
	"relative inline-flex size-[27px] shrink-0 cursor-pointer items-center justify-center rounded-12 text-market-close-fg transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-1/2 after:size-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:text-fg-disabled";

const closeAllClassName =
	"relative inline-flex h-[27px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-12 border border-market-close-danger px-2 text-xs font-medium leading-4 text-market-close-danger transition-colors duration-[120ms] after:absolute after:top-1/2 after:left-0 after:h-11 after:w-full after:-translate-y-1/2 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-market-close-focus disabled:cursor-not-allowed disabled:border-market-close-stroke-card disabled:text-fg-disabled";

export function MobilePositionActions({ positionKeys, disclosure, canCloseAll, onCloseAll, unavailableReason }: Props) {
	const { t } = useLingui();
	const unavailableId = useId();
	const allExpanded = positionKeys.length > 0 && positionKeys.every((key) => disclosure.expandedKeys.has(key));
	const ToggleIcon = allExpanded ? ArrowsInLineVerticalIcon : ArrowsOutLineVerticalIcon;

	function toggleDetails() {
		if (allExpanded) disclosure.collapseAll(positionKeys);
		else disclosure.expandAll(positionKeys);
	}

	return (
		<div className="flex shrink-0 items-center gap-3" data-testid="mobile-position-actions">
			<button
				type="button"
				data-testid="toggle-position-details"
				disabled={positionKeys.length === 0}
				onClick={toggleDetails}
				aria-label={allExpanded ? t`Collapse all` : t`Expand all`}
				className={cn(toggleClassName, TOUCH_PRESS_FADE_CLASS)}
			>
				<ToggleIcon aria-hidden="true" className="size-4" />
			</button>
			{unavailableReason ? (
				<span id={unavailableId} className="sr-only">
					{unavailableReason}
				</span>
			) : null}
			<button
				type="button"
				data-testid="mobile-close-all-positions"
				disabled={!canCloseAll}
				onClick={onCloseAll}
				aria-describedby={unavailableReason ? unavailableId : undefined}
				className={cn(closeAllClassName, TOUCH_PRESS_FADE_CLASS)}
			>
				{t`Close all`}
			</button>
		</div>
	);
}
