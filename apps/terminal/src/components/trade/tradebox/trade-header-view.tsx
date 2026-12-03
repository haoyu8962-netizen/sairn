import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface Props {
	controls: ReactNode;
	tabs: ReactNode;
	sideToggle: ReactNode;
	compact?: boolean;
}

export function TradeHeaderView({ controls, tabs, sideToggle, compact = true }: Props) {
	return (
		<div className={compact ? "min-w-0 space-y-2" : "min-w-0 space-y-4"}>
			<div className={cn("trade-control-grid grid min-w-0", compact && "gap-1.5")}>{controls}</div>
			<div className="trade-order-type-strip grid min-w-0">{tabs}</div>
			{sideToggle}
		</div>
	);
}
