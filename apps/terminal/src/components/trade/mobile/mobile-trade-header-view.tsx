import { CaretDownIcon } from "@phosphor-icons/react";
import type { ComponentPropsWithRef, ReactNode } from "react";
import { cn } from "@/lib/cn";

export const orderControl =
	"relative flex h-[35px] min-w-0 items-center gap-1 min-[390px]:gap-1.5 whitespace-nowrap rounded-none bg-surface px-0 text-xs font-semibold text-trading-panel-fg";
export const orderCaret = "h-1.5 w-[9px] shrink-0 text-trading-panel-subtle";

export const MOBILE_ORDER_CONTROL_CLASS = cn(
	orderControl,
	"transition-opacity active:opacity-70 focus-visible:z-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-trading-panel-focus",
	"disabled:cursor-not-allowed disabled:text-fg-disabled",
);
interface Props {
	orderTypeControl: ReactNode;
	sideToggle: ReactNode;
	isLeveraged?: boolean;
	marginLabel: string;
	marginAriaLabel?: string;
	leverageLabel: string;
	leverageAriaLabel?: string;
	onMarginClick?: () => void;
	onLeverageClick?: () => void;
}
export function MobileTradeHeaderView({
	orderTypeControl,
	sideToggle,
	isLeveraged,
	marginLabel,
	marginAriaLabel,
	leverageLabel,
	leverageAriaLabel,
	onMarginClick,
	onLeverageClick,
}: Props) {
	return (
		<div className="min-w-0 space-y-0.5">
			<div
				data-slot="mobile-order-header"
				className={cn("min-w-0 bg-surface", isLeveraged ? "flex" : "grid grid-cols-1")}
			>
				{orderTypeControl}
				{isLeveraged && (
					<>
						<button
							type="button"
							onClick={onMarginClick}
							aria-label={marginAriaLabel}
							className={cn(MOBILE_ORDER_CONTROL_CLASS, "flex-[2_0_auto] justify-center px-1 min-[390px]:px-1.5")}
							aria-haspopup="dialog"
						>
							<span className="truncate">{marginLabel}</span>
							<CaretDownIcon viewBox="32 72 192 128" className={orderCaret} />
						</button>
						<button
							type="button"
							onClick={onLeverageClick}
							aria-label={leverageAriaLabel}
							className={cn(
								MOBILE_ORDER_CONTROL_CLASS,
								"flex-[1_0_auto] justify-end px-1 min-[390px]:ps-1.5 min-[390px]:pe-2.5",
							)}
							aria-haspopup="dialog"
						>
							<span className="truncate tabular-nums">{leverageLabel}</span>
							<CaretDownIcon viewBox="32 72 192 128" className={orderCaret} />
						</button>
					</>
				)}
			</div>

			{sideToggle}
		</div>
	);
}

export function MobileOrderTypeTriggerView({
	label,
	fullLabel,
	isLeveraged,
	className,
	...props
}: ComponentPropsWithRef<"button"> & { label: string; fullLabel?: string; isLeveraged?: boolean }) {
	return (
		<button
			type="button"
			{...props}
			className={cn(
				"group inline-flex items-center justify-center cursor-pointer select-none rounded-8 border-0 bg-transparent shadow-none appearance-none font-normal transition-colors duration-150 motion-reduce:transition-none hover:text-fg data-[popup-open]:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stroke-focus data-disabled:text-fg-disabled data-disabled:cursor-not-allowed gap-0.5 px-1.5 py-0.5 text-xs",
				MOBILE_ORDER_CONTROL_CLASS,
				"w-full justify-start",
				className,
			)}
		>
			<span
				className={cn(
					"inline-flex min-w-0 items-center justify-center gap-1",
					isLeveraged ? "min-[390px]:gap-1.5 min-[390px]:pe-1.5" : "min-[390px]:gap-3",
				)}
			>
				<span className="line-clamp-2 min-w-0 whitespace-normal text-start leading-tight" title={fullLabel ?? label}>
					{label}
				</span>
				<CaretDownIcon viewBox="32 72 192 128" className={cn(orderCaret, isLeveraged && "pointer-events-none")} />
			</span>
		</button>
	);
}
