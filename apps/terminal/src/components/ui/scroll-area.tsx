import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area";
import { type ComponentPropsWithoutRef, forwardRef } from "react";
import { cn } from "@/lib/cn";

const ScrollArea = forwardRef<HTMLDivElement, ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root>>(
	({ className, children, ...props }, ref) => (
		<ScrollAreaPrimitive.Root ref={ref} data-slot="scroll-area" className={cn("relative", className)} {...props}>
			<ScrollAreaPrimitive.Viewport
				data-slot="scroll-area-viewport"
				className="size-full rounded-[inherit] outline-none focus-visible:ring-[2px] focus-visible:ring-stroke-focus/40"
			>
				{children}
			</ScrollAreaPrimitive.Viewport>
		</ScrollAreaPrimitive.Root>
	),
);
ScrollArea.displayName = "ScrollArea";

export { ScrollArea };
