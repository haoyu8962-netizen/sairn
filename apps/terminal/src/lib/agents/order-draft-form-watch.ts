import { blockStoredAutoOpen, getAutoOpenWatch, subscribeStoredOrderDraft } from "@/lib/agents/order-draft-session";
import {
	getOrderEntryFormSnapshot,
	getOrderFormFillSignature,
	hasUserOrderInput,
	subscribeOrderEntryForm,
} from "@/stores/use-order-entry-store";

function readPreferences(): string {
	const { side, orderType, sizeMode } = getOrderEntryFormSnapshot();
	return JSON.stringify([side, orderType, sizeMode]);
}

/**
 * The trade page's half of the automatic-review watch (`startAutoOpenWatch`), running from the page's mount, before
 * the draft code has loaded: while an opening's review is still possible, the user's input before the fill (or a
 * changed side, order type or size unit) and any form after it that differs from what was filled rule it out for
 * good, so changing a value and changing it back does not bring it back. Prefills and market resets are not input.
 */
export function watchOrderFormForAutoOpen(): () => void {
	let baseline: { instance: string; preferences: string } | null = null;
	function check() {
		const current = getAutoOpenWatch();
		if (!current || current.filling) return;
		if (current.fillSignature !== null) {
			if (getOrderFormFillSignature() !== current.fillSignature) blockStoredAutoOpen(current.instance);
			return;
		}
		const preferences = readPreferences();
		if (baseline?.instance !== current.instance) baseline = { instance: current.instance, preferences };
		if (hasUserOrderInput() || preferences !== baseline.preferences) blockStoredAutoOpen(current.instance);
	}
	check();
	const unsubscribeForm = subscribeOrderEntryForm(check);
	const unsubscribeSession = subscribeStoredOrderDraft(check);
	return () => {
		unsubscribeForm();
		unsubscribeSession();
	};
}
