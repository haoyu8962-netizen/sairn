import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area";
import { type ComponentPropsWithoutRef, forwardRef, type HTMLProps } from "react";
import { cn } from "@/lib/cn";

interface ScrollAreaProps extends ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root> {
	scrollableRegionLabel?: string;
}

function createRegionViewport(label: string) {
	return function renderRegionViewport(
		viewportProps: HTMLProps<HTMLDivElement>,
		state: ScrollAreaPrimitive.Viewport.State,
	) {
		const regionProps = state.hasOverflowX || state.hasOverflowY ? { role: "region", "aria-label": label } : {};
		return <div {...viewportProps} {...regionProps} />;
	};
}

const ScrollArea = forwardRef<HTMLDivElement, ScrollAreaProps>(
	({ className, children, scrollableRegionLabel, ...props }, ref) => (
		<ScrollAreaPrimitive.Root ref={ref} data-slot="scroll-area" className={cn("relative", className)} {...props}>
			<ScrollAreaPrimitive.Viewport
				data-slot="scroll-area-viewport"
				className="size-full rounded-[inherit] outline-none focus-visible:ring-[2px] focus-visible:ring-stroke-focus/40"
				render={scrollableRegionLabel ? createRegionViewport(scrollableRegionLabel) : undefined}
			>
				{children}
			</ScrollAreaPrimitive.Viewport>
		</ScrollAreaPrimitive.Root>
	),
);
ScrollArea.displayName = "ScrollArea";

export { ScrollArea };
