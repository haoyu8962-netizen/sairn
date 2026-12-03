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
				className="peer size-full rounded-[inherit] outline-none"
				render={scrollableRegionLabel ? createRegionViewport(scrollableRegionLabel) : undefined}
			>
				{scrollableRegionLabel ? (
					<ScrollAreaPrimitive.Content data-slot="scroll-area-content">{children}</ScrollAreaPrimitive.Content>
				) : (
					children
				)}
			</ScrollAreaPrimitive.Viewport>
			<span
				aria-hidden="true"
				data-slot="scroll-area-focus-ring"
				className="pointer-events-none absolute inset-0 z-4 rounded-[inherit] peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-stroke-focus"
			/>
		</ScrollAreaPrimitive.Root>
	),
);
ScrollArea.displayName = "ScrollArea";

export { ScrollArea };
