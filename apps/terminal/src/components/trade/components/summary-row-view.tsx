import type { ReactNode } from "react";
import { FALLBACK_VALUE_PLACEHOLDER } from "@/config/app";
import { cn } from "@/lib/cn";

interface Props {
	compact?: boolean;
	label: string;
	children: ReactNode;
}

export function SummaryRow({ label, children, compact }: Props) {
	return (
		<div className={cn("flex min-w-0 flex-wrap items-center justify-between gap-x-2", compact ? "py-0.5" : "py-1.5")}>
			<span data-slot="summary-label" className="min-w-0 [overflow-wrap:anywhere] text-xs text-trading-panel-muted">
				{label}
			</span>
			<span className="ms-auto min-w-0 text-end text-xs font-semibold tabular-nums text-trading-panel-fg">
				<span dir="ltr">
					{children === null || typeof children === "string" ? (
						<span className={cn("whitespace-nowrap", children === null && "font-normal text-trading-panel-muted")}>
							{children ?? FALLBACK_VALUE_PLACEHOLDER}
						</span>
					) : (
						children
					)}
				</span>
			</span>
		</div>
	);
}
