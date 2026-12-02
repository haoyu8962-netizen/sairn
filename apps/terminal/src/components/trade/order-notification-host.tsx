import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { ORDER_TOAST_SUCCESS_DURATION_MS, TOAST_DEFAULT_DURATION_MS } from "@/config/time";
import { useIsMobile } from "@/hooks/use-mobile";
import { useHyperliquid } from "@/lib/hyperliquid";
import {
	createOrderNotificationPresentation,
	type OrderNotificationPresentation,
} from "@/lib/trade/order-notification-presentation";
import {
	dismissOrderQueueItem,
	getOrderQueueItem,
	type OrderQueueItem,
	useOrderQueue,
} from "@/stores/use-order-queue-store";
import { OrderNotification } from "./order-notification";

function getDisplayDuration(order: OrderQueueItem) {
	if (order.status === "pending" || order.status === "confirming") return Infinity;
	if (order.status === "success") return order.successDurationMs ?? ORDER_TOAST_SUCCESS_DURATION_MS;
	return TOAST_DEFAULT_DURATION_MS;
}

interface DisplayedOrder {
	order: OrderQueueItem;
	presentation: OrderNotificationPresentation;
	atTop: boolean;
}

function dismissPresentation(presentation: OrderNotificationPresentation) {
	presentation.invalidate();
	toast.dismiss(presentation.toastId);
}

export function OrderNotificationHost() {
	const { clientKey, env } = useHyperliquid();
	const orders = useOrderQueue();
	const isMobile = useIsMobile();
	const displayed = useRef(new Map<string, DisplayedOrder>());
	const owner = clientKey === "disconnected" ? null : clientKey.toLowerCase();

	useEffect(() => {
		let canceled = false;
		queueMicrotask(() => {
			if (canceled) return;
			const visible = orders.filter((order) => order.owner === owner && order.env === env && !order.dismissed);
			const activeIds = new Set(visible.map((order) => order.id));
			for (const [id, entry] of displayed.current) {
				if (activeIds.has(id)) continue;
				displayed.current.delete(id);
				dismissPresentation(entry.presentation);
			}
			for (const order of visible) {
				const previous = displayed.current.get(order.id);
				if (previous?.order === order) continue;
				const presentation = previous?.presentation ?? createOrderNotificationPresentation(order.id);
				// Moving a live toast to another Sonner list would remount it and restart its timer.
				const atTop = previous?.atTop ?? (isMobile && Boolean(order.operation || order.orderType || order.side));
				displayed.current.set(order.id, { order, presentation, atTop });
				function dismissDisplayed(renderedOrder: OrderQueueItem) {
					const current = displayed.current.get(order.id);
					if (
						current?.presentation === presentation &&
						presentation.getSnapshot() &&
						getOrderQueueItem(order.id) === renderedOrder
					) {
						displayed.current.delete(order.id);
						dismissPresentation(presentation);
						dismissOrderQueueItem(order.id);
					}
				}
				toast.custom(() => <OrderNotification presentation={presentation} onDismiss={dismissDisplayed} />, {
					id: presentation.toastId,
					duration: getDisplayDuration(order),
					budgetKey: JSON.stringify([
						order.status,
						order.outcome,
						order.title?.id,
						order.message?.id,
						order.error && typeof order.error === "object" && "id" in order.error ? order.error.id : order.error,
						order.execution,
						order.children,
						order.acceptedCount,
						order.totalCount,
						order.positionsClosed,
					]),
					...(atTop && { position: "top-center" }),
					dismissible: true,
					onDismiss: () => dismissDisplayed(order),
					onAutoClose: () => dismissDisplayed(order),
					className: "w-[var(--width)]",
				});
			}
		});
		return () => {
			canceled = true;
		};
	}, [env, orders, owner, isMobile]);

	useEffect(() => {
		const current = displayed.current;
		return () => {
			const presentations = [...current.values()].map((entry) => entry.presentation);
			current.clear();
			for (const presentation of presentations) dismissPresentation(presentation);
		};
	}, []);
	return null;
}
