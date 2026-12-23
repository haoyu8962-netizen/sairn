import type { DraftNetwork } from "@sairn/hl-core/market-ids";

/**
 * Whether this build may send orders to a network. Both stay closed until the operator opens one: testnet needs the
 * second step's approval, mainnet its own decision. A setting, a flag or an environment variable never opens them.
 */
export const NETWORK_GATES: Readonly<Record<DraftNetwork, boolean>> = Object.freeze({ mainnet: false, testnet: false });
