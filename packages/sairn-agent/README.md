# @sairn/agent

The seven read-and-draft MCP tools of Sairn for Agents, stage 1 (plan §14; [ADR 0065](../../docs/adr/0065-agents-entry-and-confirm-link.md) owns the entry, the confirmation link and `@sairn/hl-core`). Private, source-shipped workspace package; `import { createMcpRequestHandler } from "@sairn/agent/mcp"`.

| Tool | Reads | Result |
| --- | --- | --- |
| `get_markets` | `metaAndAssetCtxs`, `spotMetaAndAssetCtxs` | Market IDs, asset IDs, precision, minimum value, `canDraft`; at most 50 per call, `truncated` and `matched` say how many more match |
| `get_quote` | the two above, `l2Book` | Best bid and ask, mid from the book, mark, oracle, 24h change and volume, hourly funding and the next funding time, up to 20 levels per side |
| `get_candles` | `candleSnapshot` | Up to 500 rows `[openTimeMs, open, high, low, close, volume]`, oldest first; `olderEndTime` pages back |
| `get_account` | `userAbstraction`, `clearinghouseState`, `spotClearinghouseState`, `frontendOpenOrders` | Account mode, equity and its basis, available USDC, spot balances, main-DEX perp positions with liquidation distance and, only when `include` names them, open orders (100 each, `omitted` counts the rest) |
| `get_history` | `userFills`, `userFunding`, `historicalOrders` | Fills, funding payments or past orders (by the time they were placed), newest first, 200 per call, `nextCursor` (funding's carries the first page's window); `source` marks AI order IDs |
| `draft_order` | the market lists | `draftId`, a summary that says the order is not submitted, `confirmUrl`, expiry, estimates and warnings |
| `get_order_status` | `orderStatus`, `userFills` | `waiting_for_trigger`, `resting`, `partially_filled`, `filled`, `canceled`, `rejected` or `unknown` (also when the exchange has no record of the ID, which does not prove that nothing was submitted); the average price and fees only when the fills cover the filled size |

## Boundaries

- **Read only.** The one upstream is Hyperliquid's public `/info` of the handler's network (`info-client.ts`, fixed per network), or the `infoSource` the entry gives in its place: a server that answers the same requests, for a network whose official interface allows too few of them ([ADR 0071](../../docs/adr/0071-remote-mcp-capacity.md)). Its address and token are in no answer, error or event, a redirect is refused, and nothing falls back to the official interface when it fails. No code here names another Hyperliquid path, signs anything or holds a key; `src/mcp/tests/boundary.test.ts` checks the imports and the source text.
- **Protocol only.** `createMcpRequestHandler` answers MCP over the official SDK's stateless handler, for 2025-era clients (`initialize`) and 2026-07-28 envelope clients alike. It does **not** check the URL path, the HTTP method, the `Origin` header, a shared secret between the edge and the function, or serve `/healthz`; the entry that calls it (the remote function of task 1-5, or a later local entry) owns those. `subscriptions/listen` is refused (`maxSubscriptions: 0`): a function that answers one request at a time keeps no stream open.
- **No authorization links.** The only link a result carries is `draft_order`'s `confirmUrl`, an `/agents/order#…` confirmation link built and read back with `@sairn/hl-core/order-link` before it is returned. Nothing is submitted until the user confirms it in Sairn.
- **Text written by others** (a spot token's full name) is returned only in `untrustedText`, cut to 200 characters. So is any protocol label outside the known list (a fill direction, an order type, time in force or status, an account mode, a fee token or balance name the spot token list does not have): its field is `null` and its text is in `untrustedText`, never in a field the AI reads as Sairn's.
- **Accounts are an argument.** There is no login: `get_account`, `get_history` and `get_order_status` answer `ACCOUNT_NOT_SET` without an address. `draft_order` works without one; with one, the link carries it.

## Results and errors

Every result has `network`, the shortened `account` and `asOf`, one with prices of the market lists also `pricesAsOf` (when they were read, up to about five seconds earlier), and is returned as `structuredContent` plus the same JSON as text. The whole `tools/call` result stays under 40,000 characters (`result.ts`): long lists keep the largest prefix that fits and say so. A result that still does not fit (a success, or an error) is the error `RESULT_TOO_LARGE`, never cut text; so is a history page where records match but not one fits.

Business errors are `isError: true` with `{ code, message, next }` as JSON text and no `structuredContent`. The SDK answers a schema failure with plain text, so it is given a validator that accepts everything and each tool checks its arguments itself (`arguments.ts`) against the strict schema it publishes. Codes: the plan's `INVALID_ARGUMENT`, `AMBIGUOUS_MARKET`, `MARKET_NOT_FOUND`, `MARKET_NOT_ALLOWED`, `MIN_NOTIONAL`, `PRICE_DEVIATION`, `STALE_DATA`, `ACCOUNT_NOT_SET`, `RATE_LIMITED` (with `retryAfterSeconds`), and this package's `UPSTREAM_TIMEOUT`, `UPSTREAM_ERROR`, `UPSTREAM_INVALID`, `RESULT_TOO_LARGE` and `INTERNAL_ERROR`. Error messages never repeat what was typed. An unreadable or incomplete upstream answer is an error, never a zero or an empty list, wherever it would change a total or an identity (balances, positions, margin, one order's status, the fills of the order asked about, duplicate keys); in the account lists (open orders, fills, past orders, funding) a record Sairn cannot read is left out and counted (`unreadableOpenOrders`, `skippedRecords`) so one unknown record does not hide the rest. An internal error never shows its message.

A tool call has 20 seconds, one retry of a network failure or 5xx included. A 429 of the official interface, which counts by the minute, is passed on as `RATE_LIMITED`; one of an `infoSource`, which counts by the second, is waited out twice for one to two seconds. The instance caches the market list for 60 seconds and prices for five, keyed by network, and concurrent requests for the same data share one upstream request; failures are not cached. A shared request has its own 20-second deadline and abort signal: a caller that gives up stops waiting without cancelling it for the others. A market list with entries Sairn cannot read is kept for five seconds only.

### Balances

Every `/info` answer is checked for meaning before it is used (`upstream.ts`): identity (the order, market, coin and candle window asked for), sign and range (prices above zero, `midPx: null` is the protocol's "no mid"), protocol identifiers and token names against the characters they use, and duplicate keys. A market list with unreadable entries is never drafted from: `draft_order` and market resolution answer `UPSTREAM_INVALID`, and `get_markets` counts the skipped entries (`unreadableEntries`, `hiddenEntries`). `draft_order` resolves the market argument in the cached list and again in one round of fresh, complete perp and spot answers (each as old as the price cache allows): a second match makes it `AMBIGUOUS_MARKET`, a different or changed market `STALE_DATA`, and the prices come from those same answers. `get_quote` compares its market with fresh answers built the same way. Account answers may name outcome markets (`#N`, and `+N` / `oN` balances) besides the market list's coins (`BTC`, `xyz:HOOD`, `@N`, `PURR/USDC`); they are shown as read and never resolved or drafted. Order state comes from `order-state.ts`, a table of every status group against every size relation (`origSz` is the original size and `sz` the remaining size): a combination that contradicts itself or a status without a known meaning is `unknown`, with no filled size and `fillsComplete: false`; `get_order_status` then still reports what the order's readable fills add up to (`fillsSize`). When the fills exceed the record, the record and the fills are read once more: trades of both answers are merged by trade ID, a trade that changed between them or a record of another order fails the answer, and a lasting disagreement is `unknown`.

`get_account` reads open orders only when `include` names them; otherwise `openOrders` is `null` and the note says that they were not read, which is not that there are none. An account state older than a minute is `STALE_DATA`. The totals follow the terminal's account overview: in a unified or portfolio-margin account perp margin is part of the spot USDC balance, so `equityUsdc` is the value of the spot balances alone and `perp.includedInSpotBalances` is true; in a separate (`disabled`) account perp account value and spot balances add up; any other mode gets no total. Spot tokens without a USDC pair price are listed in `unpricedTokens` and left out of equity. Only main-DEX perp positions are read, and open orders cover the main perp DEX and spot; the result says so in `scope` (`perpDexs: "main_only"`, `otherPerpDexs: "not_read"`), so `equityUsdc` is main DEX plus spot only. Unpriced tokens list at most 20 names, with `unpricedCount` for all of them.

### Draft estimates

`draft_order` checks the draft with `@sairn/hl-core/draft-check` against mark and mid prices at most about five seconds old (`estimate.pricesAsOf`; the page checks the order again with its own prices) and maps the issues to error codes, each with an English message and, where one exists, a valid example. Estimates are labelled: market orders use the mid (or the mark) for the average and the price at Sairn's default 2.5% slippage as the worst price, which the summary, the warnings and `worstPriceBasis` say is not the bound that applies: the link carries no slippage, the page uses the user's own setting, and its confirmation shows the real one; the fee uses the order form's base taker rate (maker for ALO) and leaves out the builder fee and any discount.

## Local server

```bash
node --experimental-strip-types packages/sairn-agent/src/dev/serve-local.ts --network testnet [--port 8978] [--app-origin http://localhost:3005]
```

It listens on 127.0.0.1 only, answers POST on `/v1/<network>`, refuses requests with an `Origin` header and reads the real public `/info`. Point a local MCP client at `http://127.0.0.1:8978/v1/testnet`. It holds no secret and is not the deployed entry.

## Checks

```bash
pnpm --filter @sairn/agent typecheck
pnpm --filter @sairn/agent test
```

The tests answer `/info` with a local fake and refuse network connections (ADR 0056). They drive the handler with the official `@modelcontextprotocol/client` in both protocol eras without a socket, and cover every error code, the size limits, the cache, timeouts, malformed upstream data, the injection text in `untrustedText` and the published output schemas (the SDK validates every structured result against them).
