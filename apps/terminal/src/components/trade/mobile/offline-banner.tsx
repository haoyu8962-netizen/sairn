import { Trans, useLingui } from "@lingui/react/macro";
import { ArrowClockwiseIcon, WifiHighIcon, WifiSlashIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useOnlineStatus } from "@/hooks/use-mobile";
import { cn } from "@/lib/cn";

interface Props {
	className?: string;
}

export function OfflineBanner({ className }: Props) {
	const { t } = useLingui();
	const isOnline = useOnlineStatus();
	const [dismissed, setDismissed] = useState(false);
	const [showReconnected, setShowReconnected] = useState(false);
	const wasOfflineRef = useRef(false);

	useEffect(() => {
		if (!isOnline) {
			wasOfflineRef.current = true;
			setDismissed(false);
			setShowReconnected(false);
			return;
		}

		if (!wasOfflineRef.current) return;

		setShowReconnected(true);
		const timer = setTimeout(() => {
			setShowReconnected(false);
			wasOfflineRef.current = false;
		}, 3000);

		return () => clearTimeout(timer);
	}, [isOnline]);

	if (isOnline && !showReconnected) return null;
	if (!isOnline && dismissed) return null;

	return (
		<div
			role="alert"
			aria-live="polite"
			className={cn(
				"shrink-0 py-2.5 pl-[max(0.75rem,var(--sal))] pr-[max(0.75rem,var(--sar))]",
				"flex items-center justify-between gap-2",
				"text-xs font-medium",
				isOnline
					? "bg-success-soft text-success border-b border-stroke-success-weak"
					: "bg-warning-soft text-warning border-b border-stroke-warning-weak/20",
				className,
			)}
		>
			<div className="flex min-h-11 items-center gap-2">
				{isOnline ? (
					<>
						<WifiHighIcon className="size-4" />
						<span>
							<Trans>Back online</Trans>
						</span>
					</>
				) : (
					<>
						<WifiSlashIcon className="size-4" />
						<span>
							<Trans>You're offline</Trans>
						</span>
					</>
				)}
			</div>

			{!isOnline && (
				<div className="flex items-center gap-1">
					<button
						type="button"
						onClick={() => window.location.reload()}
						className="touch-target flex items-center gap-1 rounded-8 bg-warning-soft px-2 py-1 text-xs font-medium transition hover:bg-warning-soft/80 active:scale-[0.97] motion-reduce:active:scale-100 touch-manipulation"
					>
						<ArrowClockwiseIcon className="size-3" />
						<Trans>Retry</Trans>
					</button>
					<button
						type="button"
						onClick={() => setDismissed(true)}
						className="touch-target flex items-center justify-center rounded-8 transition hover:bg-warning-soft active:scale-[0.97] motion-reduce:active:scale-100 touch-manipulation"
						aria-label={t`Dismiss`}
					>
						<XIcon className="size-3.5" />
					</button>
				</div>
			)}
		</div>
	);
}
