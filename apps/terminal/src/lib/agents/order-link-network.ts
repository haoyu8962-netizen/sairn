import { ORDER_LINK_PATH } from "@sairn/hl-core/order-link";
import { getCanonicalNetworkForHostname, getPublicOrigin, type PublicNetwork } from "@/config/public-origins";
import { MANUAL_REVIEW_QUERY, removeStoredOrderDraft } from "@/lib/agents/order-draft-session";
import { switchNetwork } from "@/lib/network";

/**
 * Switches to the network an order link names, through the page's own network switch. On the two public hosts
 * each network has its own origin, whose session storage this tab cannot carry over, so the link itself is
 * opened there again; elsewhere the network setting changes and the page reloads, and this tab's stored link
 * is read again by `/agents/order`. Either way the switch rules out the automatic review for the draft: the caller
 * marks the stored record, and the link opened on the other origin carries `MANUAL_REVIEW_QUERY`.
 */
export function switchToOrderLinkNetwork(
	target: PublicNetwork,
	instance: string,
	fragment: string,
	setNetwork: (network: PublicNetwork) => void,
	hostname: string = window.location.hostname,
	navigate: (url: string) => void = (url) => window.location.assign(url),
): void {
	if (!getCanonicalNetworkForHostname(hostname)) {
		setNetwork(target);
		return;
	}
	switchNetwork(target, hostname, () => {
		removeStoredOrderDraft(instance);
		navigate(`${getPublicOrigin(target)}${ORDER_LINK_PATH}?${MANUAL_REVIEW_QUERY}#${fragment}`);
	});
}
