import { cn } from "@/lib/cn";

export const tradingInputFrameClass = cn(
	"flex h-10 min-w-0 items-center rounded-[10px] border border-trading-panel-stroke-input bg-surface px-3",
	"focus-within:border-trading-panel-focus focus-within:ring-2 focus-within:ring-trading-panel-focus/10",
	"[&_[data-slot=input]]:border-0 [&_[data-slot=input]]:rounded-none [&_[data-slot=input]]:ring-0",
);

export const mobileFieldFrameClass = "h-8 px-2.5 @max-[12.4375rem]/trade-panel:px-1.5";

export const mobileFieldFrameWithActionClass = "h-8 ps-2.5 pe-0 @max-[12.4375rem]/trade-panel:ps-1.5";

export const mobileFieldLabelClass = "me-1 min-w-min shrink-[999] text-2xs leading-tight text-trading-panel-subtle";

export const mobileFieldValueClass = "min-w-0 flex-1 basis-15";

export const mobileFieldActionClass =
	"relative inline-flex h-8 min-w-11 shrink-0 items-center justify-end whitespace-nowrap ps-1 pe-2.5 text-xs font-semibold @max-[12.4375rem]/trade-panel:pe-1.5 after:absolute after:inset-0 after:content-[''] disabled:cursor-not-allowed";

export const tradingInputFrameErrorClass =
	"border-trading-panel-error focus-within:border-trading-panel-error focus-within:ring-trading-panel-error/10";
