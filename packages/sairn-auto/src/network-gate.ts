import type { DraftNetwork } from "@sairn/hl-core/market-ids";

/**
 * Whether this build may send orders to a network. The operator opened testnet on 2026-12-24; mainnet stays closed until
 * a decision of its own. A setting, a flag or an environment variable never opens one.
 */
export const NETWORK_GATES: Readonly<Record<DraftNetwork, boolean>> = Object.freeze({ mainnet: false, testnet: true });
