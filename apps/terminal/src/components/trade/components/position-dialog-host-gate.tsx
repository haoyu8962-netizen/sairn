import { Suspense, useEffect, useRef } from "react";
import { LazyDialogErrorBoundary } from "@/components/ui/lazy-dialog-boundary";
import { useHasBeenActive } from "@/hooks/ui/use-has-been-active";
import {
	endPositionDialogSessionsOnHostUnmount,
	useHasPositionDialogSession,
} from "@/stores/use-position-dialog-store";
import { PositionDialogHost } from "./lazy-global-modals";

export function PositionDialogHostGate() {
	const hasSession = useHasPositionDialogSession();
	const hasBeenActive = useHasBeenActive(hasSession);
	const unmountPendingRef = useRef(false);

	useEffect(() => {
		unmountPendingRef.current = false;
		return () => {
			unmountPendingRef.current = true;
			queueMicrotask(() => {
				if (unmountPendingRef.current) endPositionDialogSessionsOnHostUnmount();
			});
		};
	}, []);

	if (!hasBeenActive) return null;

	return (
		<LazyDialogErrorBoundary
			open={hasSession}
			onOpenChange={(open) => !open && endPositionDialogSessionsOnHostUnmount()}
			presentation="modal"
		>
			<Suspense fallback={null}>
				<PositionDialogHost />
			</Suspense>
		</LazyDialogErrorBoundary>
	);
}
