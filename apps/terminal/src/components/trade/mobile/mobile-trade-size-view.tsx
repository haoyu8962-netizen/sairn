import { CaretDownIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import {
	mobileFieldActionClass,
	mobileFieldFrameWithActionClass,
	mobileFieldLabelClass,
	mobileFieldValueClass,
} from "@/lib/ui/trading-input";
import { TradeInputFrameView } from "../tradebox/trade-input-frame-view";
import { TradeSizeSliderRowView } from "../tradebox/trade-size-slider-row-view";

export const sizeFrame = mobileFieldFrameWithActionClass;
export const sizeLabel = mobileFieldLabelClass;
export const sizeValue = cn(
	mobileFieldValueClass,
	"h-7 bg-transparent px-0 text-right text-base font-semibold tabular-nums text-trading-panel-fg",
);
export const sizeUnit = cn(mobileFieldActionClass, "gap-1 text-trading-panel-fg @max-[12.4375rem]/trade-panel:gap-0.5");
export const sizePercent = "h-[31px] w-20 shrink-0 rounded-[8px] px-2";

interface Props {
	label: string;
	unit: string | null;
	unitId?: string;
	disabled: boolean;
	input?: ReactNode;
	slider: ReactNode;
	percent: ReactNode;
	onUnitClick?: () => void;
}
export function MobileTradeSizeView({ label, unit, unitId, disabled, input, slider, percent, onUnitClick }: Props) {
	return (
		<div className="space-y-2">
			<TradeInputFrameView
				mobile
				label={label}
				labelClassName={sizeLabel}
				frameClassName={cn(sizeFrame, disabled && "opacity-50")}
				className={sizeValue}
				input={input}
				disabled={disabled}
				placeholder="0.00"
				defaultValue=""
				aria-label={label}
				trailing={
					<button type="button" onClick={onUnitClick} disabled={disabled} className={sizeUnit}>
						<span id={unitId} className={cn(unit === null && "invisible")}>
							{unit ?? "BTC"}
						</span>
						<CaretDownIcon className="size-3 text-trading-panel-subtle @max-[12.4375rem]/trade-panel:-me-0.5" />
					</button>
				}
			/>
			<TradeSizeSliderRowView mobile slider={slider} percent={percent} />
		</div>
	);
}
