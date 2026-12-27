import { type AbstractWallet, signL1Action } from "@nktkas/hyperliquid/signing";
import type { DraftNetwork } from "@sairn/hl-core/market-ids";
import type { Plan } from "../personal/plan.ts";

/** Exhaustive narrow translation; field ordering is part of the exchange's signed message. */
export function actionFor(plan: Plan) {
	switch (plan.type) {
		case "updateLeverage":
			return {
				type: "updateLeverage",
				asset: plan.asset,
				isCross: plan.after.marginMode === "cross",
				leverage: plan.after.leverage,
			};
		case "cancel":
			return { type: "cancel", cancels: [{ a: plan.asset, o: plan.target.oid }], f: true };
		case "order": {
			const primary = {
				a: plan.asset,
				b: plan.buy,
				p: plan.limitPrice,
				s: plan.size,
				r: plan.reduceOnly,
				t: plan.orderType,
				c: plan.cloid,
			};
			const stop = plan.stop;
			if (!stop) return { type: "order", orders: [primary], grouping: "na" };
			const child = {
				a: plan.asset,
				b: !plan.buy,
				p: stop.price,
				s: plan.size,
				r: true,
				t: { trigger: { isMarket: true, triggerPx: stop.trigger, tpsl: "sl" } },
				c: stop.cloid,
			};
			return { type: "order", orders: [primary, child], grouping: "normalTpsl" };
		}
	}
}
export async function signPersonal(
	wallet: AbstractWallet,
	network: DraftNetwork,
	plan: Plan,
	nonce: number,
	expiresAfter: number,
) {
	const action = actionFor(plan);
	const signature = await signL1Action({ wallet, action, nonce, expiresAfter, isTestnet: network === "testnet" });
	return { action, nonce, signature, expiresAfter };
}
