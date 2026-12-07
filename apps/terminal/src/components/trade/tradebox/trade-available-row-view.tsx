import type { ReactNode } from "react";

interface Props {
	label: ReactNode;
	value?: ReactNode;
	action?: ReactNode;
	positionLabel?: ReactNode;
	positionValue?: ReactNode;
}

export function TradeAvailableRowView({ label, value, action, positionLabel, positionValue }: Props) {
	return (
		<div
			data-slot="trade-available-row"
			className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 text-xs leading-snug"
		>
			<div className="inline-flex min-w-0 flex-wrap items-baseline gap-x-1.5">
				{label}
				<span className="inline-flex items-center">{value}</span>
				{action}
			</div>
			{positionLabel != null && (
				<div className="ms-auto inline-flex shrink-0 items-baseline gap-x-1.5">
					{positionLabel}
					{positionValue}
				</div>
			)}
		</div>
	);
}
