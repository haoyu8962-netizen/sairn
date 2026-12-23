# @sairn/auto

The core of the local executor of Sairn for Agents: a program on the user's own computer that places small spot orders for their AI, under limits the AI cannot change. Private workspace package; [ADR 0066](../../docs/adr/0066-local-executor-core.md) owns the decisions.

**This version cannot trade.** It holds no key, contains no network code and has only a simulated exchange. Both networks are closed in `src/network-gate.ts`, and an `ExchangePort` that says it is live is refused. There is no MCP server yet.

```bash
pnpm --filter @sairn/auto --silent cli demo     # ten scenes against the simulated exchange, in a temporary directory
pnpm --filter @sairn/auto --silent cli status   # reads a journal; --network testnet|mainnet or --directory <absolute path>, not both
pnpm --filter @sairn/auto --silent cli stop     # stops buying on both networks, or on the one named; an executor may be running
pnpm --filter @sairn/auto test
pnpm --filter @sairn/auto typecheck
```

Node 22.15 or later runs the TypeScript directly (`--experimental-strip-types`), so imports carry their `.ts` extension and only syntax that can be erased is allowed.

## One order

`Executor.submit({ requestId, market, side, size, limitPrice })` answers with a refusal or with the order. A buy may name `notional`, the most USDC it may cost, in place of `size`; a sell takes only `size`. `limitPrice` is optional. In sequence:

1. Read the request strictly. One write runs at a time; a second one is `BUSY` or `IN_PROGRESS`.
2. Compare the request ID with the journal: the same ID with other contents is `REQUEST_ID_REUSED`. Look up every unresolved order, with a two-second limit. A request that was sent before then returns its recorded order.
3. For a buy, refuse when buying is stopped.
4. Ask the exchange whether it already has an order with this request's ID. Only a clear no goes on. A yes means that the journal is incomplete: buying stops and the answer is `DUPLICATE_ORDER`.
5. For a buy, read the permissions; an earlier end of the authorization is written down at once. Then read the exchange's time, market list, book and balances. One missing answer refuses the order.
6. Judge every rule once, on that one set of readings (`admission.ts`, `rules/`). For a buy, `config.json` is read again here.
7. Write `sending` to the journal and flush it to the disk. If that fails, nothing is sent.
8. Check the stop, the clock, the authorization's end and the age of the readings again, then hand the order to the exchange once.
9. Record the outcome. An answer that is missing, late or impossible for this order is `unknown`. An answer that came in time stands, however old the readings are by then.

An `unknown` order holds back every buy until a lookup finds its final state or a person settles it. That the exchange does not know the order is not a final state. A person can settle it only once its deadline is 5 seconds past on both clocks and the exchange, asked after that, still has no final state to report. Nothing is ever sent a second time by itself.

A refusal means that this call sent nothing. It says nothing about earlier calls: whatever the code, a request that was ever submitted is asked again under its own ID, never under a new one.

## Limits

`src/limits.ts` holds them. An optional `config.json` can only lower them. An executor does not start with a file it cannot use; when the file becomes unusable later, buys are refused and sells go on.

| Rule | Buy | Sell |
| --- | --- | --- |
| Markets | the spot pairs pinned in `@sairn/hl-core/order-link` | the same |
| Per order | 12 to 1,000 USD | from 10 USD, no upper limit |
| Per rolling 24 hours | 3,000 USD, 50 orders, 200 sends, 5 seconds apart | no limit |
| Worst price | 1% above the lower of mark and mid price | 3% below the higher of mark and best bid |
| Balance | free USDC | free coins |
| After a stop | refused | allowed |
| While an outcome is unknown | refused | allowed; on a market with an unsettled sell only 5 seconds after that sell's deadline |
| Last 24 hours of the authorization | refused | allowed |
| After the authorization's end | refused | refused |
| Terms, account mode, request budget | checked | not checked |

Order type is always immediate-or-cancel at a limit price. A buy counts with its fill once that is known, and with the most it can cost until then. A buy that a person settled as not executed keeps counting with the most it can cost: a wrong verdict must not make an executed order disappear from the limit. The 5 seconds lie between the moments two buys were judged; a slow disk or network can bring the sends themselves closer together.

Two clocks decide: the exchange's and this computer's. An authorization has ended when either says so. A buy leaves the 24-hour window, and an unknown order can be settled by a person, only when the time has passed on both, each compared with what it said when the order was judged and written down. So one clock that is wrong, corrected or jumps frees nothing early; a computer clock that is set back keeps the usage for longer. The 5 seconds between buys and the wait before the next sell leave out a computer clock that was set back since, because it would hold up trading for as long. `status` falls back to this computer's time while the exchange's is not known, and then calls the usage an estimate.

The authorization's end is the earliest one the exchange has listed since. An earlier end is written to the journal as soon as a buy is told of it, whatever becomes of that buy, and holds from then on, for sells too, even if the answer was wrong; only a new authorization moves it. An executor that opens asks for it too, for at most two seconds.

What nobody can notice from here:

- A wrong answer that is possible is believed: a smaller fill, a lower price, a time that is off while this computer's clock is off as well. Two different faults, one of each clock, can free the 24-hour window early.
- While the exchange's clock stays far ahead, a second sell on a market can be sent before the first one's deadline.
- When an earlier end can neither be written down nor be asked for again on the next start, sells go on until the end that is recorded.

These limits are a brake for honest mistakes, not the last line of defence. A program running as the same user can read the key, edit the journal and trade without this executor; what it can lose is what the user put into the separate account.

## Files

One directory per network, `~/.sairn-auto/<network>`, mode `0700`, refused when it is a link, belongs to someone else or is open to others.

| File | Content |
| --- | --- |
| `journal.jsonl` | One line per event with its number and the hash of its content, only appended, flushed to the disk before the next step. A torn last line is removed on opening; a changed, moved or missing line in between refuses to start |
| `journal-created` | Empty. With it, a missing `journal.jsonl` was lost and nothing starts; without it, the directory was never used |
| `buying-allowed` | Names the authorized agent. Needed for buying, but not enough: the journal must agree. `stop` deletes it, which needs no free disk space and works from another process |
| `lock.sqlite` | Locked by the running executor; the operating system releases it when the process ends |
| `config.json` | Optional, lower limits, amounts with at most two decimals |

What the files cannot tell:

- Complete lines missing at the end, a line from another journal with the same number, or an older copy of the whole directory look like a valid journal. What the missing buys cost is then forgotten, and an old copy brings its permit back.
- A journal is created only in a directory that was never used. Deleting `journal-created` together with the journal starts anew, like deleting the directory.
- A stop from another process deletes the permit. The executor records it when it next looks: when it starts, before a buy and while it authorizes. Until then, putting the file back undoes the stop.
- Before it touches the permit, an executor makes sure that its directory is still the one it opened. When another one takes its place between that look and the next step, the permit in there is deleted or emptied, which stops buying there.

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

`src/tests/boundary.test.ts` pins every import and every use of `process` by name and fails on the known names that reach the network, the environment or another process without an import. It catches an oversight, not code that hides what it does. `src/tests/processes.test.ts` runs the lock and a trading loop in real processes and kills them.

## Left for the next step

A real adapter for the exchange (signing, nonces, error texts without addresses), the key and its import, the MCP server, the person's commands for authorizing and settling, orders and fills that this journal does not know, rebuilding the usage after a lost journal, and measuring on testnet that the exchange enforces `expiresAfter` and keeps `l2Book.time` moving on a quiet book.
