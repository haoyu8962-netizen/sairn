# @sairn/auto

The core of the local executor of Sairn for Agents: a program on the user's own computer that places small spot orders for their AI, under limits the AI cannot change. Private workspace package; [ADR 0066](../../docs/adr/0066-local-executor-core.md) owns the decisions.

**This version cannot trade.** It holds no key, contains no network code and has only a simulated exchange. Both networks are closed in `src/network-gate.ts`, and an `ExchangePort` that says it is live is refused. There is no MCP server yet.

```bash
pnpm --filter @sairn/auto --silent cli demo     # ten scenes against the simulated exchange, in a temporary directory
pnpm --filter @sairn/auto --silent cli status   # reads a journal; --network testnet|mainnet, --directory <path>
pnpm --filter @sairn/auto --silent cli stop     # stops buying, also while an executor runs in another process
pnpm --filter @sairn/auto test
pnpm --filter @sairn/auto typecheck
```

Node 22.15 or later runs the TypeScript directly (`--experimental-strip-types`), so imports carry their `.ts` extension and only syntax that can be erased is allowed.

## One order

`Executor.submit({ requestId, market, side, amount, limitPrice })` answers with a refusal (nothing was sent) or with the order. In sequence:

1. Read the request strictly. One write runs at a time; a second one is `BUSY` or `IN_PROGRESS`.
2. Compare the request ID with the journal. The same request returns the recorded order; the same ID with other contents is `REQUEST_ID_REUSED`. Unresolved orders are looked up first, with a two-second limit.
3. For a buy, refuse when buying is stopped.
4. Read the exchange's time, market list, book, balances and, for a buy, permissions; ask whether the exchange already has this order ID. One missing answer refuses the order.
5. Judge every rule once, on that one set of readings (`admission.ts`, `rules/`).
6. Write `sending` to the journal and flush it to the disk. If that fails, nothing is sent.
7. Check the stop, the clock and the age of the readings again, then hand the order to the exchange once.
8. Record the outcome. An answer that is missing, late or impossible for this order is `unknown`.

An `unknown` order holds back every buy until a lookup finds its final state or a person settles it. That the exchange does not know the order is not a final state. Nothing is ever sent a second time by itself.

## Limits

`src/limits.ts` holds them; an optional `config.json` can only lower them, and a typo in it is an error.

| Rule | Buy | Sell |
| --- | --- | --- |
| Markets | the spot pairs pinned in `@sairn/hl-core/order-link` | the same |
| Per order | 12 to 1,000 USD | from 10 USD, no upper limit |
| Per rolling 24 hours | 3,000 USD, 50 orders, 200 sends, 5 seconds apart | no limit |
| Worst price | 1% above the lower of mark and mid price | 3% below the higher of mark and best bid |
| Balance | free USDC | free coins |
| After a stop | refused | allowed |
| While an outcome is unknown | refused | allowed, except on a market with an unsettled sell |
| Last 24 hours of the authorization | refused | allowed |
| After the authorization's end | refused | refused |
| Terms, account mode, request budget | checked | not checked |

Order type is always immediate-or-cancel at a limit price. A buy counts with its fill once that is known, and with the most it can cost until then.

These limits are a brake for honest mistakes, not the last line of defence. A program running as the same user can read the key, edit the journal and trade without this executor; what it can lose is what the user put into the separate account.

## Files

One directory per network, `~/.sairn-auto/<network>`, mode `0700`, refused when it is a link, belongs to someone else or is open to others.

| File | Content |
| --- | --- |
| `journal.jsonl` | One hashed line per event, only appended, flushed to the disk before the next step. A torn last line is removed on opening; any other damage refuses to start |
| `buying-allowed` | Exists only while buying is allowed. `stop` deletes it, which needs no free disk space and works from another process |
| `lock.sqlite` | Locked by the running executor; the operating system releases it when the process ends |
| `config.json` | Optional, lower limits |

The journal contains the account's address and every order. It must not be shared or committed.

## Layout

| Path | Responsibility |
| --- | --- |
| `src/executor.ts` | The sequence above, `authorize`, `stop`, `settleByHand`, `status`, `close` |
| `src/admission.ts`, `src/rules/` | Pure rules: authorization, account, price, size, limits, usage |
| `src/settlement.ts` | What an answer or a lookup proves about an order |
| `src/journal/` | Directory, lock, journal file, record shapes, ledger replay, permit |
| `src/exchange-port.ts` | The only way out: the seven calls a real adapter will implement |
| `src/observer.ts` | What another process may do: read the status and stop |
| `src/testing/` | The simulated exchange and a manual clock, used by the demo and the tests |
| `src/cli/` | The demo, `status` and `stop`, with their Chinese texts |

`src/tests/boundary.test.ts` pins the allowed imports and fails on network, process or key-handling code. `src/tests/processes.test.ts` runs the lock and a trading loop in real processes and kills them.

## Left for the next step

A real adapter for the exchange (signing, nonces, error texts without addresses), the key and its import, the MCP server, the person's commands for authorizing and settling, orders and fills that this journal does not know, rebuilding the usage after a lost journal, and measuring on testnet that the exchange enforces `expiresAfter` and keeps `l2Book.time` moving on a quiet book.
