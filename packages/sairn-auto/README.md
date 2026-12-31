# @sairn/auto

**Two separate entry points.** The [personal account guide](PERSONAL.md) covers the opt-in `personal` command for spot and perpetual orders with independent confirmation, including real mainnet funds. The original `cli` command and its storage remain separate. The rest of this document describes that original testnet executor.

## Original testnet executor

The local executor of Sairn for Agents: a program on the user's own computer that places small spot orders for their AI, under limits the AI cannot change. Private workspace package; [ADR 0066](../../docs/adr/0066-local-executor-core.md) owns the decisions about journal, limits and stop, [ADR 0070](../../docs/adr/0070-testnet-executor.md) those about the exchange, the key and the AI clients.

The original CLI trades only on testnet. Its network gate stays closed to mainnet and its signer always names testnet.

```bash
pnpm --filter @sairn/auto --silent cli authorize   # a person makes a key and approves it; needs a terminal
pnpm --filter @sairn/auto --silent cli run         # the executor, in the foreground of a terminal, until Ctrl-C or the window closes
pnpm --filter @sairn/auto --silent cli connect     # how Claude Code, Codex CLI and Claude Desktop are told about it
pnpm --filter @sairn/auto --silent cli status      # reads what is on the disk; --network testnet|mainnet or --directory <absolute path>, not both
pnpm --filter @sairn/auto --silent cli stop        # stops buying on both networks, or on the one named; an executor may be running
pnpm --filter @sairn/auto --silent cli demo        # ten scenes against the simulated exchange, in a temporary directory
pnpm --filter @sairn/auto test
pnpm --filter @sairn/auto typecheck
```

Node 22.15 or later runs the TypeScript directly (`--experimental-strip-types`), so imports carry their `.ts` extension and only syntax that can be erased is allowed.

## The parts

```text
AI client ── stdio ── src/mcp/main.ts ── executor.sock ── cli run ── https ── Hyperliquid testnet
             (one process per session,                     (one process,
              no key, no network code)                     has the key)
```

- **The account.** B is an account of its own that only the AI uses, in Sairn’s Manual mode (`disabled`, also called Standard), with accepted terms, its USDC in the spot account and none of these: sub-accounts, vaults it leads or has money in, staking, borrowing or lending, perpetual positions on the main DEX. A perpetual balance without a position and positions on other DEXs are not looked for. Its wallet is never used on the computer the AI runs on. Have test USDC ready when testing. The Sairn terminal has no faucet. If needed, a holder of test USDC can use **Send** on [Sairn testnet Portfolio](https://testnet.sairn.ai/portfolio) to send test funds to B. Never use real funds for testnet. The first transfer to a new account costs 1 USDC more, and which side pays is not documented, so do not send everything.
- **The key.** `authorize` makes a new agent key every time, shows its address and waits until the person has approved it as `sairn-ai` for 30 days, on the matching Sairn API Wallet page on another device. A key that did not come to be used is deleted again, also when a signal or the closed window ends the command while the approval is being checked, and one that did replaces the others. What a killed process left behind is listed by `status` and deleted by the next `authorize`. When its file cannot be deleted, the person is told so, and where to delete the approval all the same. An approval without a name, without an end, of another account or next to other named agents is not accepted. An agent without a name, such as the one the web page makes when trading is enabled there, is not seen.
- **The executor.** `run` first asks the person about every order whose outcome is unknown and about trades it did not make; Enter leaves either for later, and a verdict that is not accepted yet is asked for again. Then it answers on `executor.sock` and prints every request with its answer. The first Ctrl-C ends it once the order that is being sent has its outcome; another one more than a second later ends it at once, and the next start calls that order `unknown`. A second signal within that second is the same request: a package manager passes on what the terminal has already sent.
- **The AI's tools.** `get_status`, `get_account`, `place_order`, `get_order` and `stop_buying`. `place_order` tells Claude Code to ask the person before every call, in every mode; without anybody to answer (`claude -p`) it is turned down. Codex CLI does the same with a setting that `connect` prints, except when it runs without approvals and sandbox. Claude Desktop has to be left on asking. A buy pays its fee in the coins received. Read the sale estimate below before placing a sell. Each answer is one text: the sentence for the person, an empty line and the same facts as JSON, with a `code` whenever something was refused. `stop_buying` removes the permit itself before it asks the executor, so it works without one. A question that gets no answer within 50 seconds ends as `RESULT_UNKNOWN` for an order, `NO_ANSWER` for a reading and `NOT_CONFIRMED` for a stop; an order that reaches the executor later than that is not placed.
- **Not possible for the AI through these tools:** authorizing, resuming, raising a limit, settling an unknown order, accepting trades it did not make. An AI that may run commands on this computer is not held by that: it can read the key file, or make itself a terminal.

## Connecting the executor to Sairn

First verify that **Connect local executor** is available in the Sairn build for your network. It requires both Agents build flags. If it is missing, stop and wait for the website update. Keep both clocks synchronized. Run `authorize` yourself. On another device, open [Sairn testnet API Wallet](https://testnet.sairn.ai/api-wallet). Confirm the network and dedicated account. Choose **Connect local executor**. Enter the connection request and the separate check code from your own running terminal. Requests expire after ten minutes. Neither value authenticates the sender. Never accept them from a third party or share a private key.

Compare the network, owner, full executor address, name and term on both devices before you sign. Review any existing named wallet before removing it. If the result is uncertain, choose **Verify again** and check the list without signing again. After verification press Enter in the original terminal to check ownership and approval. Stop buying and remove the exact named wallet on the same Sairn page when finished. Verify removal separately from the outcome of any pending order. See [ADR 0074](../../docs/adr/0074-sairn-executor-approval.md).

## One order

`Executor.submit({ requestId, market, side, size, limitPrice })` answers with a refusal or with the order. A buy may name `notional`, the most USDC it may cost, in place of `size`; a sell takes only `size`. `limitPrice` is optional. In sequence:

1. Read the request strictly. One write runs at a time; a second one is `BUSY` or `IN_PROGRESS`.
2. Compare the request ID with the journal: the same ID with other contents is `REQUEST_ID_REUSED`. Refresh unresolved orders within the ordinary read budget and a two-second deadline. A standalone `get_order` refreshes only the requested order when the executor is idle and capacity permits. Otherwise the journal's uncertain result stands. A sell with a missing answer can delay another sell on the same market until the result is known or five seconds after the first order expires. A request that was sent before then returns its recorded order.
3. For a buy, refuse when buying is stopped, when trades wait for a person's look, or when this computer has asked the exchange so much within a minute that a sell could go without an answer: that is about two or three looks at the account and as many buys. The permit is looked at once, and whoever finds it gone writes the stop to the journal.
4. Ask the exchange whether it already has an order with this request's ID. Only a clear no goes on: a no that also names an order or a fill is none, and refuses the order. A yes means that the journal is incomplete: buying stops and the answer is `DUPLICATE_ORDER`. When the directory is not this executor's any more, the order may be another one's: nothing is stopped then and the answer is `JOURNAL_UNAVAILABLE`.
5. On startup and for every new buy, verify the agent's current owner with `userRole` in parallel with `extraAgents`. A sell only checks the listing for an earlier expiry. Duplicate listings fail the check. The executor records any earlier deadline immediately and stops buying if it cannot save it. A buy needs the answer, within five seconds. A sell waits for it at most two seconds and goes on without one; an answer that comes later is dropped, and the next order asks again. The first buy of a process also asks for the things that B must not have (see above). Then read the exchange's time, market list, book and balances, and for a buy the terms, the account's mode, its request budget, its open orders and its fills of the last 24 hours. One missing answer refuses the order. A fill that no order in the journal explains is written down and ends all buying until a person has accepted it or authorized anew, which shows it first.
6. Judge every rule once, on that one set of readings (`admission.ts`, `rules/`). For a buy, `config.json` is read again here.
7. Write `sending` to the journal and flush it to the disk. If that fails, nothing is sent.
8. Check the journal, the stop, the clock, the authorization's end and the age of everything that was read again, at most 20 seconds since the first question, the lookups of step 2 included, for buys and sells alike, then hand the order to the exchange once.
9. Record the outcome. An answer counts only when it has exactly the fields of its kind, each of the right type (`settlement.ts`); any other, and one that is missing, late or impossible for this order, is `unknown`. An answer that came in time stands, however old the readings are by then. An outcome that cannot be written down is told with `isRecorded` false.

What the exchange says counts for this executor also when the journal does not take it: the outcome of an order, from its answer or from a lookup, and an earlier end of the authorization. It then sends nothing any more, and `status` and the answer to `stop` go by what it knows. The next executor has only the journal: an order that it finds as `sending` is `unknown` to it.

An `unknown` order holds back every buy until a lookup finds its final state or a person settles it. That the exchange does not know the order is not a final state, so an order that never arrived, or that the exchange turned down as a whole because it came after its `expiresAfter`, stays `unknown` until a person settles it when `run` starts. A person can settle it only once its deadline is 5 seconds past on both clocks and the exchange, asked after that, still has no final state to report; as not executed only when the exchange then says clearly that it has no such order. Nothing is ever sent a second time by itself.

A refusal means that this call sent nothing. It says nothing about earlier calls: whatever the code, a request that was ever submitted is asked again under its own ID, never under a new one. `JOURNAL_UNAVAILABLE` also leaves open whether the step was written down: after a restart the order may be `unknown`, the authorization in force for selling, or the person's verdict counted, so read the status first. Every refusal carries `isStopDurable: "false"` while a stop that the executor knows of is not certain to outlive it, and `mayOthersBuy: "true"` when another executor may be buying in spite of it (see below).

## Limits

`src/limits.ts` holds them. An optional `config.json` can only lower them. An executor does not start with a file it cannot use; when the file becomes unusable later, buys are refused and sells go on.

| Rule | Buy | Sell |
| --- | --- | --- |
| Markets | the spot pairs pinned in `@sairn/hl-core/order-link` | the same |
| Per order | 12 to 1,000 USD | from 10 USD, no upper limit |
| Per rolling 24 hours | 3,000 USD, 50 orders, 200 sends, 5 seconds between decisions | no limit |
| Worst price | 1% above the lower of mark and mid price | 3% below the higher of mark and best bid |
| Balance | free USDC | free coins |
| After a stop | refused | allowed |
| While an outcome is unknown | refused | allowed; on a market with an unsettled sell only 5 seconds after that sell's deadline |
| Last 24 hours of the authorization | refused | allowed |
| After the authorization's end, and in the 5 seconds before it by the exchange's time | refused | refused |
| Terms, account mode, request budget, open orders, other trades, other holdings | checked | not checked |

Order type is always immediate-or-cancel at a limit price. A buy counts with its fill once that is known, and with the most it can cost until then. A buy that a person settled as not executed keeps counting with the most it can cost: a wrong verdict must not make an executed order disappear from the limit. The 5 seconds lie between the moments two buys were judged; a slow disk or network can bring the sends themselves closer together.

An activity check compares client and exchange order IDs, market, side, time, limit and the sum of partial fills. A conflicting trade pauses buys for review. After review, only buys carrying an executor client ID count toward the executor's rolling limit. Buys without a client ID and web drafts fall outside it. With no local send time, the five-second interval starts at its last fill. A distinct exchange order using the same executor client ID counts separately. The executor takes the higher of the journal reservation and the corresponding fills. Missing exchange IDs, duplicated trades, nonpositive amounts and a full 2,000-row answer prevent admission. Local status still reports the journal alone. Only a new buy obtains the exchange's activity.

The journal keeps one digest of the visible unexplained fills per review. A late fill or a change at the same timestamp can prompt another review. Each time some fills leave the 24-hour window, the remaining ones may need review again. An older journal can be read and may prompt a new review. Once a new review is written, older executors reject the added field. If an older executor reports a corrupt journal after a downgrade, reopen the original directory with the updated version first. Keep the directory, keys and order history intact. For a version mismatch, disregard any advice from the old CLI to delete keys, move the directory or authorize again.

A lookup must identify the submitted spot IOC, with no trigger, child order or reduce-only flag. Inconsistent sizes, unfamiliar status names and incomplete records leave a previous send unresolved. Check the exchange before deciding the outcome by hand.

For each fill history query the executor reserves up to 100 extra weight points for 2,000 rows. Once a list arrives, the extra charge is one point per 20 returned rows, rounded up. A lost response keeps the full charge for the original minute. The local estimate starts at dispatch. The exchange's timing has not been verified.

The service cancels an account view still in progress when it records a new order outcome, including when a lookup or repeat request resolves an earlier unknown order. Reading a result it already knows leaves the view intact. If that view returns `DATA_UNAVAILABLE`, ask for `get_account` again. Requests already sent still count toward the budget.

Within a process, the monotonic clock also enforces the five-second interval and measures the one-minute request budget. Restarting loses this clock. The exchange clock and local wall clock govern the persisted deadlines. An authorization has ended when either says so. A buy leaves the 24-hour window, and an unknown order can be settled by a person, only when both have passed the moment that the order's deadline sets, this computer's later by as much as it was ahead when the order was written down. So one clock that is wrong, corrected or jumps frees nothing early; a computer clock that is behind or is set back keeps the usage for longer by as much. The 5 seconds between buys and the wait before the next sell leave out a computer clock while it reads earlier than the order was written down, because it would hold up trading for as long; setting it back can make them begin again, for at most 5 seconds and 20 seconds. The exchange's own time is not left out before the next sell: until the deadline it was given, the exchange may still accept the first one. `status` falls back to this computer's time while the exchange's is not known, and then calls the usage an estimate. The usage leaves out what was bought from another directory: only the judgement of a buy, which reads the account's fills, counts that. `buying` accounts for the authorization, permit, journal, unresolved activity and local limits. `status` fails if `config.json` cannot be used.

The authorization's end is the earliest one that the journal holds or that this executor was told. The exchange is asked when an executor opens, and before every buy and every sell. An earlier end is written to the journal as soon as it is heard, whatever becomes of the order, and holds from then on, for buys and sells, even if the answer was wrong; only a new authorization moves it. When the exchange does not list the key at all any more, or turns an order down because it does not know the key, `buying` is `approval-gone` in this executor until the listing and owner are both verified again; buys are refused, and a sell is still handed to the exchange, which turns it down. The answer to such an order asks for a new authorization, and no longer once there is one. Another process does not know any of this and still says `allowed`. Opening and selling wait for the answer at most two seconds: without one by then, the end that is known so far decides.

The `buying` field returned by `authorize` describes permission at the time of authorization. It is not `allowed` when, for example, the permit could not be written, somebody stopped meanwhile, an outcome is unknown or no more than 24 hours are left. With `journal-unavailable` this executor sells nothing either; the next one does.

The CLI status and `get_status` also check whether the local limits leave room for even one minimum buy. A closed market list, a low per-order limit or remaining daily budget, and exhausted order or send counts give `no-markets`, `order-limit`, `daily-limit`, `order-count-limit` or `send-count-limit`. A stop, unknown outcome or other permission problem takes priority. When `buying` is `allowed`, wait out `usage.intervalRemainingMs` before a new buy. The actual order still has to pass the live checks, including fills missing from this journal. `allowed` does not guarantee a whole size step can fit. For instance, at 95,000 USDC per BTC with 12.20 USDC left, 0.00012 BTC falls below the 12 USDC minimum and 0.00013 BTC exceeds the budget.

In `get_account`, `available` includes any fraction smaller than a size step. `sellable` rounds down to the step and checks the minimum at the same default protected sell price used by the order planner. With a positive free balance but no usable estimate, `sellable` is `"0"` and `sellIssue.code` explains why. `BELOW_MINIMUM` includes `notional` and `minimum` in USDC, `BELOW_SIZE_STEP` means only dust is free, and `PRICE_UNAVAILABLE` covers missing or inconsistent prices. If the default estimate falls short but the current bid would meet the minimum, `sellIssue.sizeAtBid` gives the rounded quantity. Only use it with a higher sell limit explicitly chosen by the user. Never raise the limit or buy more on the user's behalf to meet the minimum. No fill is guaranteed.

`quoteTimeMismatch` warns of a possible stale book or local clock error when the timestamps differ by more than five seconds. The estimate still uses the prices just read and makes no extra requests. An order always rechecks freshness against exchange time.

Once the user consents and the local journal is open, the authorization holds the permit file before the first recovery request. A previously stopped account starts with an empty file that permits no buy. A stop at this point invalidates the pending authorization, even a repeated stop during renewal. Start a fresh authorization to resume. Ordinary startup never creates a permit.

If the executor gives no answer, `stop_buying` reads the journal after attempting to remove the permit. Repeated stops still name a pending buy. With no readable journal, `seesOrders` is false and `network` is null. Without an answer or readable journal, the tool returns `NOT_CONFIRMED` and the CLI exits with an error, even when the local permit was removed. Verify the order and fills before trying again. If the limit settings are unreadable but the journal is intact, the stop command reports the network and any unresolved buy ID before reporting the configuration error. It also explains where to revoke the key on that network. It still exits with an error. A successful stop says nothing about whether an earlier order filled. The testnet MCP tools return `WRONG_NETWORK` on a mainnet journal. A stop still applies to the directory selected. Verify the intended network separately. The CLI can report and stop either directory. This build cannot trade on mainnet.

A stop holds at once in the executor that was told. It outlives that executor when the permit was removed for certain or the stop was written down and flushed; `isStopDurable` is false in `status` and in the refusals while a disk took neither, and again once neither is there any more: a permit was put back, and the journal does not hold the stop or was cut, replaced or taken away. A directory that was only moved takes its journal along and leaves nothing behind that could buy, so moving it changes nothing by itself; a `stop` that is asked for again is another matter (see below). Until it is closed, the executor tries again with every call, whatever becomes of that call, and with every look at the status, and once more when it closes. At the same moments it looks for a stop from another process, and treats what it finds like its own: it writes it down or, when its journal takes nothing any more, flushes the removal. When it ends before the disk works again, the next one may buy. Whoever is told `false` revokes the key on the web page. Another process cannot know it: for `cli status` it is null, and a running executor may know of a stop, a dead journal or an order's outcome that the files do not show. `shouldRevoke` is true after every stop and after the authorization's end, also while the journal cannot be written.

The answer to `stop` names the buy that it cannot take back. That is what this executor knows: with `seesOrders` false the directory is not its own any more, as after `close` or once the lock file was deleted, and another one may be sending a buy that is not named. Such an executor can still stop the other one by removing the permit. `mayOthersBuy` is true when that failed as well, or when a permit is there again and the journal does not keep the stop: buying may then go on at once, without any restart. What it stopped for certain it does not stop a second time there, because that permit may be a later authorization's; it only tells. A `stop` that is asked for again answers for whoever may be buying by then: only removing the permit makes that one certain. A permit that it finds gone without having stopped itself is a stop that it cannot vouch for, and `isStopDurable` is false; a directory that was only moved is none. Both fields speak of the last stop only: once a person has authorized another executor there with a new key, that one buys by right, and the old executor's status does not mention it. Another process that asks for the status gets null for both.

An executor relies on nothing it has read before it has flushed the journal and its directory itself, because the one before may have been ended between writing and flushing. When that fails, it does not start. Nor does it when the journal no longer has the length it was read with or the lock file is gone: another executor may have repaired the journal already and added to it.

What nobody can notice from here:

- A wrong answer that is possible is believed: a smaller fill, a lower price, a time that is off while this computer's clock is off as well. Two different faults, one of each clock, can free the 24-hour window early.
- While the exchange's clock stays far ahead, a second sell on a market can be sent before the first one's deadline.
- When an earlier end could not be written down and this executor has ended, the next one knows it only from the exchange. While the exchange does not answer, or has taken it back, sells go on until the end that is recorded. Buying has ended by then, unless the disk did not take the stop either.
- Linux can report a flush as done after an earlier one of the same data has failed. A line written by an executor whose disk failed is then taken for safe by the next one although it is not.
- An exchange time that was ahead when a sell was sent whose outcome is unknown closes that market for the next sell until that late deadline. Whoever has to get out sooner sells on the exchange's own page.

These limits are a brake for honest mistakes, not the last line of defence. A program running as the same user can read the key, edit the journal and trade without this executor; what it can lose is what the user put into the separate account.

## Files

One directory per network, `~/.sairn-auto/<network>`, mode `0700`, refused when it is a link, belongs to someone else or is open to others.

| File | Content |
| --- | --- |
| `journal.jsonl` | One line per event with its number and the hash of its content, only appended, flushed to the disk before the next step. On opening, a last line that is complete except for its newline is kept and gets one, and one that was not written completely is removed (`journal/rest.ts`). Everything else that is not a line in its place refuses to start: a changed, moved or missing line, and an end that one interrupted write cannot leave behind. So does a last line whose first byte was lost in a power cut while the byte after it was kept, which looks like a changed one |
| `journal-created` | Empty. With it, a missing `journal.jsonl` was lost and nothing starts; without it, the directory was never used |
| `buying-allowed` | A random text that belongs to one authorization and is in the journal too; buying needs both to agree. `stop` deletes it, which needs no free disk space and works from another process |
| `lock.sqlite` | Locked by the running executor; the operating system releases it when the process ends |
| `agent-<address>.key` | The key of the agent with that address, in plain text, mode `0600`. It stays after the authorization has ended: revoke the approval on Sairn and verify that the name and address have disappeared |
| `executor.sock` | Where a running executor listens, mode `0600`; one request and one answer per connection, a line of JSON each. Two seconds after the answer it hangs up |
| `config.json` | Optional, lower limits, amounts with at most two decimals. A file you create needs `chmod 600`: like the directory, it is refused when others can read or write it |

What the files cannot tell:

- Complete lines missing at the end, a last line that another program cut short or changed so that what is left still reads as the beginning of a line (from inside a text, a number or a name on), a line from another journal with the same number, or an older copy of the whole directory look like a valid journal. What the missing buys cost is then forgotten, with a stop or an earlier end among them, and an old copy brings its permit back. A disk that reports a flush it did not do, or whose last sectors turn to zeros later (at most the last few bytes of the file stay), can lose several last lines that way.
- A journal is created only in a directory that was never used. Deleting `journal-created` together with the journal starts anew, like deleting the directory.
- A stop from another process deletes the permit. The executor records it when it next looks: when it starts, with every call and every look at the status, again before a buy is sent and while it authorizes, and when it closes. Until then, putting the file back undoes the stop. When the journal did not take a stop, a running executor whose directory is still its own removes a file that is put back at its next look; once it has ended, putting the file back undoes that stop too.
- Between the last look at the journal and the change to it lies a moment. When somebody deletes the lock file and starts another executor within it, both write.
- Before it touches the permit, an executor makes sure that its directory is still the one it opened. When another one takes its place between that look and the next step, the permit in there is deleted or emptied, which stops buying there. Its journal is never written over, and its permit never allows buying here.

The journal contains the account's address and every order. It must not be shared or committed, and neither must a key file.

## Layout

| Path | Responsibility |
| --- | --- |
| `src/executor.ts` | The sequence above, `authorize`, `stop`, `settleByHand`, `status`, `close` |
| `src/admission.ts`, `src/rules/` | Pure rules: authorization, account, price, size, limits, usage |
| `src/settlement.ts` | What an answer or a lookup proves about an order |
| `src/shape.ts` | Checks that a value has exactly the fields of a type; for records and for the exchange's answers |
| `src/journal/` | Directory, lock, journal file, its unfinished end (`rest.ts`), record shapes, ledger replay, permit |
| `src/exchange-port.ts` | The only way to an exchange, real or simulated |
| `src/hyperliquid/` | The testnet behind that interface: requests, signature, what each answer means, how much was asked |
| `src/keys/agent-key.ts` | Makes, reads and deletes key files |
| `src/service.ts`, `src/answers.ts`, `src/account-view.ts` | What a running executor answers to an AI, as text and as facts |
| `src/socket/` | The local socket, how long its path may be and the five requests it takes |
| `src/mcp/` | The AI's process: five tools on top of the socket |
| `src/observer.ts` | What another process may do: read the status and stop |
| `src/testing/` | The simulated exchange and a manual clock, used by the demo and the tests |
| `src/cli/` | The commands, with all Chinese texts; `ending.ts` is how each of them is told to end |

`src/tests/boundary.test.ts` pins every import and every use of `process` by name, keeps the key, the signature and the network each in their own files and out of everything that the AI's process loads, and fails on the known names that reach the network, the environment or another process without an import. It catches an oversight, not code that hides what it does. `src/tests/processes.test.ts` runs the lock and a trading loop in real processes and kills them. `src/tests/programs.test.ts` and `person-commands.test.ts` run the real commands and a real MCP client against `fake-hyperliquid.ts`, a server on this computer that checks signatures and can break connections. No test leaves this computer.

## Verification still needed

A real testnet check is still required per client. Keep only the build, client version, network, time and redacted result of each step. A local SDK run or an unfilled order cannot establish a completed round trip.

| Client | Per-order prompt, denial and cancellation | Filled buy, fee and sale of the available balance | Reopen, reconcile and retry the original request | Stop buying and revoke on the exchange |
| --- | --- | --- | --- | --- |
| Claude Code | Pending | Pending | Pending | Pending |
| Codex CLI | Pending | Pending | Pending | Pending |
| Claude Desktop | Pending | Pending | Pending | Pending |

Check which server is selected when the read-only tools are also installed. Confirm that a partial fill below the minimum is reported separately, an unknown outcome blocks buying, the same request cannot be sent twice, and a stopped authorization window cannot resume buying. Keep real approvals and revocation with the operator.

The testnet buy reported on 2026-12-24 did not fill within the price limit. There is no complete buy, sell and revocation result for each of the three clients. Further checks with a real approval must show that the exchange turns down an order after its `expiresAfter` and in which words, that a new approval under the same name ends the old one, that the executor's own fills carry its order ID and pay their fee as the public ones do, and which side pays for the first transfer to a new account. Then perpetuals. Mainnet needs a decision of its own.
