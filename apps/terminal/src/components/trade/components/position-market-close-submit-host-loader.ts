import type { ComponentType } from "react";

let loadedHost: ComponentType | null = null;
let isLoading = false;
const listeners = new Set<() => void>();

/**
 * The Market Close submit host is not part of the trade startup closure: it is asked for on intent (a pointer, press
 * or focus reaching a positions surface, a Market Close session opening, or its confirmation dialog mounting), so its
 * bytes stay out of the runtime startup profile in the same way as the order-form dialogs.
 *
 * It is imported from the confirmation dialog's module, whose chunk the idle preload of the global dialogs downloads
 * after the page has settled, so a visible confirm button means the host is downloaded too:
 * a confirmed close never waits for a second download that can fail. A failed load is forgotten; the next intent, or
 * the dialog once it loads, asks again.
 */
export function warmPositionMarketCloseSubmitHost(): void {
	if (loadedHost || isLoading) return;
	isLoading = true;
	void import("../positions/position-market-close-modal").then(
		(module) => {
			isLoading = false;
			loadedHost = module.PositionMarketCloseSubmitHost;
			for (const listener of [...listeners]) listener();
		},
		() => {
			isLoading = false;
		},
	);
}

export function subscribeToPositionMarketCloseSubmitHost(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function getLoadedPositionMarketCloseSubmitHost(): ComponentType | null {
	return loadedHost;
}

export function getUnloadedPositionMarketCloseSubmitHost(): null {
	return null;
}
