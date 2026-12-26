import { type AbstractWallet, signL1Action } from "@nktkas/hyperliquid/signing";
import type { SpotIocOrder } from "../exchange-port.ts";

/**
 * The one action this package signs. The order of the fields is part of what is signed; the exchange hashes them in
 * this order (`a, b, p, s, r, t, c`).
 */
function spotIocAction({ assetId, side, limitPrice, size, cloid }: SpotIocOrder) {
	const order = {
		a: assetId,
		b: side === "buy",
		p: limitPrice,
		s: size,
		r: false,
		t: { limit: { tif: "Ioc" } },
		c: cloid,
	};
	return { type: "order", orders: [order], grouping: "na" };
}

/** The signed request. Its signature names testnet, so it is worth nothing on mainnet. */
export async function signSpotIoc(wallet: AbstractWallet, order: SpotIocOrder) {
	const action = spotIocAction(order);
	const { sentAt: nonce, expiresAfter } = order;
	const signature = await signL1Action({ wallet, action, nonce, expiresAfter, isTestnet: true });
	return { action, nonce, signature, expiresAfter };
}
