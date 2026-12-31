# @sairn/hl-core

Pure Hyperliquid protocol rules shared by the terminal and the Sairn for Agents tools ([ADR 0065](../../docs/adr/0065-agents-entry-and-confirm-link.md)). No React, DOM, Lingui or Hyperliquid SDK: the only dependencies are `big.js` and `@noble/hashes` (synchronous SHA-256), so the same source runs in the browser and in Node.

Source-shipped workspace package with no build step and no index barrel: each file is its own export, `import { decodeOrderFragment } from "@sairn/hl-core/order-link"`. Imports inside the package carry the `.ts` extension so Node can run the source with type stripping.

## Files

| Export | Contents |
| --- | --- |
| `asset-id` | Asset ID ranges (perp, spot `10000 + pair`, builder perps) and their parsing; moved from `@sairn/hl-react` |
| `executor-pairing` | Public connection request and copy check for a dedicated Sairn API wallet ([ADR 0074](../../docs/adr/0074-sairn-executor-approval.md)). Both devices verify the same network, owner, address and time. The user checks the source. |
| `decimal` | `Numeric` and `toBig`, which the terminal's `lib/trade/numbers.ts` re-exports, and `readBoundedDecimal` for untrusted decimal text (64 characters, 10^±40) |
| `trading-rules` | Protocol constants: minimum order value, price significant figures and decimal caps, quote input decimals, default market slippage, draft limit-price deviation caps |
| `rounding` | Order price and size rounding, the off-tick example, the frontend market price and the quote-to-size conversion; `formatPriceForInput` stays in the terminal |
| `spot-token-display-names` | The official spot display-name table and `getSpotTokenDisplayNames` ([spot market names](../../docs/spot-market-names.md)) |
| `market-ids` | `perp:BTC` / `spot:BTC/USDC` market IDs, the market directory built from `meta` and `spotMeta`, and name resolution (`found`, `ambiguous`, `not-found`); the quote follows the protocol token index, and only index 0 is USDC |
| `order-status` | Strict no-record response and known exchange status groups shared by draft checks, order queries and local reconciliation |
| `cloid` | Draft order IDs: `0x5341`, a source byte, `00`, 12 random bytes |
| `auto-order-id` | The order ID of the local executor (`@sairn/auto`): the same layout with source byte `02` and twelve bytes of a hash over network, account, request ID and order index, so one request always has one ID. Only the executor imports it |
| `order-link` | The confirmation link (`/agents/order#…`): encoding, strict decoding, checksum and the draft market list |
| `draft-check` | Issue codes a draft may have, without wording; the tools and the page share them |

Text that users read, and anything that needs React or the SDK, stays in the consuming app.

## Checks

```bash
pnpm --filter @sairn/hl-core typecheck
pnpm --filter @sairn/hl-core test
```

The tests run in Node and refuse network connections (ADR 0056). `src/tests/package-boundary.test.ts` walks every production file under `src/` with the TypeScript parser, keeps the exports equal to them and every import, re-export, `import()` and `require()` limited to the package itself, `big.js` and `@noble/hashes`. The terminal's `decimal-display-contract` and `module-import-cycle-contract` scan `src/` too.
