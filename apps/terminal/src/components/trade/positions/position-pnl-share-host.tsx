import { LazyDialogHost } from "@/components/ui/lazy-dialog-host";
import { createRetryableLazyComponent } from "@/lib/lazy";
import type { PositionPnlShareData } from "./position-dialog-types";

const PositionPnlShareModal = createRetryableLazyComponent(
	() => import("./position-pnl-share-modal"),
	"PositionPnlShareModal",
);

/** Spread onto the controls that open the PNL share dialog, while they can open it. */
export const positionPnlShareIntentProps = {
	onPointerEnter: PositionPnlShareModal.preload,
	onPointerDown: PositionPnlShareModal.preload,
	onFocus: PositionPnlShareModal.preload,
} as const;

interface Props {
	position: PositionPnlShareData | null;
	onOpenChange: (open: boolean) => void;
}

export function PositionPnlShareHost({ position, onOpenChange }: Props) {
	return (
		<LazyDialogHost open={position !== null} onOpenChange={onOpenChange} presentation="modal">
			<PositionPnlShareModal position={position} onOpenChange={onOpenChange} />
		</LazyDialogHost>
	);
}
