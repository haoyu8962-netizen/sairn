import { cn } from "@/lib/cn";

interface Props {
	className?: string;
}

export function NotificationLaneView({ className }: Props) {
	return (
		<div
			aria-hidden="true"
			data-notification-lane=""
			className={cn("h-[var(--top-notification-lane,0px)] shrink-0 bg-background", className)}
		/>
	);
}
