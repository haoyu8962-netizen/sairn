# Changelog

This project follows a lightweight Keep a Changelog style. Entries remain under
`Unreleased` until a release version is cut. This is a summary of repository
changes, not evidence that a build has been deployed or accepted on real devices.

## Unreleased

### Fixed

- A candle that closes while the chart loads, reconnects or shows another market now gets its final prices and volume from
  the exchange. It used to keep the prices it had at that moment until the chart was loaded again.
- After a reconnect the chart fills in only the candles it missed and keeps the older ones you had scrolled to. When more
  than 500 were missed, all candles load again, unless the clock of your device is too far behind for that; the missed ones
  are then added. A market that had no trades yet shows its first candle too.
- Switching market or interval while the chart is loading no longer leaves missing hours or a blank chart when you come
  back.
- A market whose candles failed to load no longer stays blank when you come back to it, and Retry keeps your indicators
  and drawings. When older candles fail to load, the ones already shown stay. Going far back in a market that trades rarely
  no longer skips candles.
- Indicators that use daily prices, such as 52 Week High/Low, now draw on shorter intervals, where they stayed empty.
- Token balances and available amounts are never shown higher than what you hold. Small differences used to round up, so
  9.993 could read 10 and an order for 10 was rejected. This covers the order form, Balances, swaps, deposits, withdrawals,
  vault deposits and your supplied and withdrawable amounts on Earn. What you owe on Earn is never shown lower than it is.
- The browser tab no longer keeps showing an old price when live prices stop arriving, for example while you are offline or
  right after you switch markets. It shows the market name alone until a current price is there, also right after the page
  opens. It no longer replaces the title of a page you just moved to, and names such as PUMP-26/USDC keep their hyphen.
- Order history now shows "Close Position" as the size of a TP/SL order that covers your whole position, where it used to
  show 0. Exported files keep the size the exchange sent.
- When an order only reduces a cross position, the estimated liquidation price in the order summary now uses your account's
  real equity. With little equity left it used to look much safer than it was, and the warning for a price within 5% did
  not appear.
- Disconnect in the "Reconnect wallet" dialog now works after you reload the page while your wallet is locked, removed or
  switched to another account. It used to fail every time, so you could neither leave the dialog nor log in with the
  other account.
- Reconnect wallet now gives the wallet window the address to connect, to show above its wallet list. It is a reminder
  only: you still choose the wallet, and another account is still refused.
- Trade history and TWAP fills no longer show a small fee as zero or round it heavily. A spot buy pays its fee in the
  coin you bought, so the fee on a $500 BTC buy read 0.00000 BTC; it now reads 0.0000035 BTC. Fees below 0.001 are shown
  exactly.
- The TWAP option "Randomize timing" is now called "Randomize size". On Hyperliquid it varies the size of each suborder by
  up to 20%, while the suborders still go out at a fixed interval. What it does has not changed.
- A TWAP that is still waiting for its trigger price now says so under TWAP › Current, with the price it waits for.
  Before, it looked like a running TWAP whose remaining time ran down to zero. The time now counts from its activation,
  and so does Total Run Time under TWAP › History, which could include the wait. Either one is blank while the
  activation is not known, and the list says that a TWAP waits only when its history shows it, also after a reconnect
  or a long history. A TWAP that is known to have ended no longer shows a remaining time or Terminate while the list
  still names it.
- TWAP › Current no longer says that every TWAP trades every 30 seconds. Hyperliquid spaces the suborders by size and
  running time, with 30 seconds as the minimum, and does not report the interval, so the column is gone.
- A TWAP with a trigger price keeps blocking new orders that add risk in its market while it waits or runs, for up to
  7 days after it is created. The block used to end two minutes after its running time counted from creation, even when
  it had not started. A block that an earlier version set and that has not ended yet is lengthened the same way.
- TWAP sizes on a market that is no longer listed keep every decimal, where a small one used to show as 0.0000, and
  the trade value of its fills no longer claims to be in USDC. Trade values in USDT0 now read USDT, like the fee.
- TWAP history no longer calls a TWAP "Filled" when it ended before buying or selling its whole size. It now reads
  "Partially filled", or "Finished" when nothing was executed, and only a complete one is green.
- A vault withdrawal in Deposits & Withdrawals and its CSV now shows the amount you received, with the leader commission
  as the fee. Before, the two were added together and the fee was blank.
- A Limit Close that the exchange fills only in part at once is now headed "Partially filled" instead of "Filled". It and
  a partly filled swap show the half-filled icon instead of a warning sign, and the swap is headed "Partially filled"
  instead of "Partially completed".
- The TP/SL dialog now rewrites a trigger price with too many digits as soon as you leave the field, so the price you see
  is the one that is sent. It used to keep showing 88000.5 while sending 88001.
- Typing a leverage above the maximum, or clearing the field, no longer leaves its first digits selected: the slider goes
  back to the leverage you had before typing, and so does the field when you leave it or press Esc.
- A leverage you never chose is no longer left ready to confirm when the account's leverage changes while a rejected
  number is in the field, and Confirm works again when the maximum changes at that moment.
- An order reply that contradicts itself, names another order, answers another kind of request, or reports a fill without
  a valid size or price is no longer shown as a fill or an accepted order: the terminal asks the exchange what happened
  first, and does not take another order's status as the answer. A reply of another kind to an order change is shown as
  unconfirmed.
- When the exchange answers a new price for an open limit order with its Post Only rejection, the message now says that an
  edited limit order, like a Post Only order, can only rest in the order book. It used to speak of a Post Only order you
  never chose. To trade right away, check in Open Orders what became of the order before you cancel it and place a new one.
- When a TP/SL change cancels the old order and the new one turns out to be rejected only after a lost reply, the
  notification now says that the old TP/SL was cancelled and the new one was not placed, also after a reload.
- A TP/SL change, a market or limit close, Close All, Reverse or a swap whose reply is lost no longer stays on
  "Confirming — do not resubmit" when the exchange had already reported the result before the request timed out. The
  notification now shows that result.
- In the TP/SL dialog, a stop loss set on the profit side of your entry price, or a take profit on the loss side, no longer
  shows its amount as an ordinary loss or profit. The amount stays blank, as the percentage already did, so editing it
  cannot start from a wrong number.
- TP/SL no longer shows a Risk/Reward ratio when the take profit would also close at a loss. It used to count that loss as
  the reward.
- Changing the market while the TP/SL dialog is open no longer lets the dialog, or the page you return to, show another
  market's price after the browser was in the background. Recent trades can no longer stay empty when you change the market
  before its first trades arrive.
- Typing a decimal over a selected number no longer loses its point. With `1.5` selected, typing `.5` gave `5`, ten times
  the size or price you meant, in the order form and every other number field that uses the same input.
- The number of orders in a Scale order can be cleared and retyped. Clearing it used to put 4 back at once, so typing `2`
  gave 42 orders. An empty field now keeps the order button off until you type a number.
- Number fields that take no negative value now ignore a pasted or inserted minus sign, as they already ignored the key.
- Switching the size unit no longer keeps the number when it cannot be converted. `0.5` USDC used to become `0.5` BTC. An
  amount below the smallest order size is now cleared, and the unit stays as it is while no price is available. The same
  happened with any amount when the browser had no storage space left for the setting; both now change together.
- Send, Transfer and Withdraw now tell you what happened to a request that was already sent, also when you go back to
  another page or the legal check fails while it is pending. If your wallet is away when the answer arrives, you see it
  once the same account is back, unless you reload the page. Before, the result was lost and an empty dialog could come
  back, as if nothing had been sent.
- Transfer and Send opened from the Balances tab now work like the same dialogs elsewhere. On phones, Transfer keeps the
  amount when your wallet briefly reconnects and no longer comes back empty after you sent it. The address and amount you
  typed are cleared when you switch account or network or sign out.
- Earn keeps the amount you typed when your wallet briefly reconnects, and tells you what happened to a request that was
  already sent in the same way, also after you leave the page. Its "status unknown" warning stays through a reconnect.
- An empty Swap dialog no longer appears on the next page when you leave while a swap is being submitted.
- In a Manual account, Balances now lists the balance of every perp DEX whatever market you have open, on desktop and on
  phones. With a HIP-3 market selected, the main trading balance used to disappear, and an account with funds could be
  told that it had none and should deposit. Each HIP-3 balance carries its DEX's name and is valued in its own collateral.
  The number on the desktop tab counts every row of the list, also those that Hide small hides, and while a balance the
  list needs is missing, could not be refreshed or is out of date, both wait instead of asking for a deposit.
- On desktop, opening Margin mode before your account's settings have loaded no longer offers to switch you to the mode
  this browser remembered. The dialog waits for the account's own mode and sends a switch only when you choose one. Settings
  that arrive without a readable mode or leverage count as not loaded on phones too, and cannot be changed.
- Switching only the margin mode never changes your leverage, on desktop or phones. If your leverage is above the market's
  current maximum, the switch is refused before signing instead of lowering the leverage without telling you.
- Before it signs a change of only the margin mode or only the leverage, Sairn now asks Hyperliquid for the other setting
  and sends nothing if it is not the one you saw, or if there is no answer. Hyperliquid always sets both together, so a
  setting you had just changed here or on another device could be put back.
  With Transaction Delay Protection off, a change that got no answer can still be applied later, so Sairn then asks you to
  reload the page before it sends one that would conflict with it.
- A liquidation in Deposits & Withdrawals and its CSV no longer shows your account's value at that moment as the amount
  you lost. Hyperliquid reports no such amount, so it is blank. Liquidations with a negative account value were missing
  from the list and are now shown.
- Paying for extra API requests (`reserveRequestWeight`) now shows in Deposits & Withdrawals and its CSV as a cost on
  Perps, where Hyperliquid takes it from. It used to be listed on Spot with the sign Hyperliquid sent, so a positive
  amount looked like money received.
- The phone's Manage TP/SL sheet no longer runs its two options together: "Configure amount" and "Limit execution" now
  have a column each and stay there when you tick one. Prices, returns, shortcuts and buttons share the same edges, the
  two limit prices are labelled, and the position summary scrolls with the form, so small and landscape phones have room.
  Its messages wait until you let go of the amount slider, so the slider stays under your finger.
- Phone dialogs no longer hide what you need to read. The order confirmation shows all its rows on a 375 × 667 phone, the
  terms dialog keeps both required options reachable in landscape, and in those two, the account type dialog and the
  Close All list a line shows that more follows below.
- Six-digit limit, trigger, TWAP and attached TP/SL prices stay whole in the phone's order form at 320px. With an
  external wallet, Withdraw shows the full destination address on phones.
- Limit Close now closes on the first click of ×. Pressing anything while the price was empty used to show a message that
  moved the dialog away from the pointer. Messages in TP/SL, Market Close and Limit Close also wait until you let go of
  the amount slider, so the slider no longer moves during a drag.
- Labels in the phone's order form and order summary are shown in full in every language, and six-digit Scale
  prices and sizes stay whole at 320px, except sizes with a long coin name such as FARTCOIN. In Arabic, summary values now
  line up at the end of the row.
- On desktop, the TP/SL dialog no longer scrolls its title away in a short window and aligns all its numbers in Arabic,
  the two leverage buttons are the same width, and the swap arrow is no longer squeezed.
- Tidied phone controls that were out of line: the figures and title of Market Close and Limit Close, the position card
  actions, the leverage and max slippage buttons, the settings switches, and notices that sat against a button.
- The chart now shows which interval is selected. The selected interval, starred chart type and active drawing tool have
  a filled background in both themes; before, only a barely different text colour marked them.
- More markets show their icon: kPEPE, kSHIB, kBONK, kLUNC, kFLOKI and kNEIRO, and 23 HIP-3 markets such as io:NVDA,
  which now use the icon of another deployer's market on the same company, fund or commodity. Icons that were hard to see on one
  of the themes, such as ETH, XRP and NEAR in dark, now have a background. The spot market LZCC is now called CC, as
  on Hyperliquid, and its address is `/trade/CC/USDC`.
- More markets show an icon instead of letters: natural gas, US Treasury yields, funds such as EWT and GDX, and spot tokens
  that wrap Monero, XRP and Conflux. The funds show their ticker on a coloured disc.
  The Terms of Use now say that names and marks are shown only to identify a market and imply no affiliation or endorsement.
- More real icons: tokenised stocks such as AAPL, GOOGL and TSLAX, Unit and other wrapped tokens, markets on companies such as
  Anduril, Kalshi, Kraken, Polymarket, Unity, Tencent, eBay, Xiaomi, IonQ, Boeing, Arm and Qualcomm, and projects such
  as Derive, Variational, Lisk, Kite, HyBridge, Pearl and ConstitutionDAO. Every perp now has an icon; a spot market that
  still has none shows its ticker on a coloured disc instead of two grey letters.
- Icons that failed to load while you were offline load again when the connection returns.
- The order book on desktop and the phone's full order book update about twice a second again. Hyperliquid now sends
  the stream they used only about every 18 seconds, so prices stood still and the book then went blank for a moment,
  again and again. Every order book now uses the live stream the phone's compact book already used, with 20 levels per
  side. A market that does not trade keeps its book on screen, and it is back almost at once when you return to the page.
- Fixed the phone's compact order book sometimes dropping to five levels for a minute right after it opened or after
  a grouping change, and a rare mix of two price groupings when the connection took more than five seconds to open.
- Swap quotes refresh every 3 seconds instead of waiting for that slow stream, and the quote you confirm no longer
  changes while the order is being sent.
- Personal trading now warns when the order cap rules out both perpetual directions or the rolling
  daily cap cannot cover one long and one short. Setup, startup and status checks leave limits unchanged.
- After trading is stopped, the private preview client is told that the run has stopped and how to look up an order.
  It used to report that the person had declined, although nobody was asked.
- Resuming an unfinished personal executor setup no longer asks for a wallet signature that cannot be used. When 24 hours
  and 11 minutes or less of the original term remain, so that signing could leave no time to open a position, or the
  account switched between manual and unified mode, it stops first and explains how to start over. It checks again after you confirm, however long that took, and asks for a new signature
  only when the exchange shows no approval for this executor at that moment. It cannot tell one that you approved and
  removed before. A first setup also stops if the mode changes meanwhile. When all of this took less than a minute, it
  waits out the rest of that minute before it starts, so the first quote and order preview are not refused. When the
  clock check fails, it says that the approval is unverified, never that nothing was signed.
- The personal executor no longer sends a new position, a spot buy or a leverage change once 24 hours or less of the
  approval remain. An order confirmed just before that moment could still go out just after it. It now stops when less
  than five seconds are left before the limit. Closes, stops, take profits, cancels and spot sales are unaffected.
- A trailing stop still waiting for its activation price no longer makes the personal executor refuse every request.
  Closes, stops, cancels and order lookups keep working. It is listed as an unsupported order and never counts as a stop.
- AI tools: a trailing stop still waiting for its activation price is listed without a trigger price, and its status can
  be looked up. Lists left it out and only counted it, and the status lookup failed.
- The personal executor now rechecks stop coverage when a client repeats a recorded submission.
  A removed stop could previously appear active. The executor still sends each order only once.
- Personal trading setup now explains and checks each limit separately. You can correct a market or limit
  without repeating the account check, review all four limits before binding, or quit without creating an API wallet.
  Returning to an unfinished setup also shows the saved limits before you request a new pairing code.
- The local executor shows a readable summary of trading limits and unresolved requests in `status`.
  The Claude Code command names the session by network. The executor explains where to run it and
  how to check the connection with `/mcp`.
- The Mac personal trading launcher now explains invalid or empty input and keeps the current menu open.
  Choose M for Mainnet (real funds) or T for Testnet, then check the network before choosing an action.
- Phone position cards: tapping the left part of the expand arrow on 375 to 430px phones no longer opens Share PNL.
- Rejecting the Enable Trading signature no longer blocks withdrawals, transfers and sends until you reconnect.
- Enabling trading in a second browser tab no longer disables trading in the first one while its wallet prompt is still
  open. The first tab stops only when the new approval is submitted, because the exchange then replaces its key.
- A finished or cancelled TWAP no longer keeps blocking other orders, TP/SL and margin changes in its market for the
  rest of its planned time. When a running TWAP is the reason, the message now says so.
- Cancel all no longer fails when one of the orders fills or is cancelled while the confirmation is open: the rest are
  cancelled. An order you did not see in the confirmation still stops it.
- A market order is less often refused as changed because a check of your terms status delayed it after you confirmed:
  that status is now refreshed when the confirmation opens, if it is older than 15 seconds. Orders sent without the
  confirmation, or confirmed before the refresh returns, can still meet the delay.
- Replacing a TP or SL checks the new order against the current price and position before it cancels the old one, and
  keeps the old one if that check fails. If the exchange refuses the new order after the cancel, the position is still
  left without it, and the notification says so.
- Spot orders, Swap and the spot tokens in Balances show what you can really spend, the total minus what is on hold, as
  on the official app. They could offer more than that on unified accounts, which the exchange may refuse. In the
  order form, portfolio margin accounts can still sell supplied tokens up to about the debt the sale repays. With a
  perp market selected, the row of its margin token in Balances still shows what is available to trade there.
- Staking no longer offers more Spot HYPE than you can move when HYPE backs your margin or a loan.
- The estimated liquidation price in the order form no longer goes blank for some cross positions because of rounding.
- The Balances tab no longer counts the USDC of a unified account twice.
- Price updates no longer redraw every row of a long open orders list on desktop.
- When the region check fails, the page asks again by itself instead of keeping trading blocked until you reload it.
- Settings, Search, Swap, Transfer, Send, Deposit, the position dialogs and the wallet drawer of the order form show an
  error you can close or retry when their code could not be downloaded, instead of reloading the page, which cleared
  an unsent order. A confirmed Market Close no longer waits for a separate download that could fail every time.
- One lost connection no longer moves the page to the slower market data stream until it is reloaded, and spot markets
  keep their prices when that stream is used.
- A deposit that Circle reports as failed to forward now says that it has not been credited, instead of staying in
  progress without end.
- Authorizing an executor's API wallet warns you to stop if someone sent you the request. Expired API wallets are no
  longer crossed out, so their expiry date is readable.
- Website: the live BTC order book on the home page stays live instead of returning to the recorded picture every few
  seconds.
- Crash reports name the release of the page that failed and the file of each position, so a report can be traced.
- AI Trading now rejects invalid dates, missing time zones, future history start times and order book
  or account timestamps too far ahead of the server. Account estimates identify partial totals when prices are missing.
  Market drafts explain why the AI's mid-price estimate can differ from Order Value at the mark price.
  When two updated tabs in the same browser storage partition confirm the same AI draft, a database transaction
  prevents duplicate submissions even if one tab reads stale local storage. Refresh older tabs before confirming.
  If a draft may already have been submitted, check your orders first. Desktop draft messages give taller
  characters more room in Firefox. On a broken or wrong-network order link, the way back to trading now
  uses standard link controls. After you confirm an AI draft, the order button stays disabled until the
  submission attempt finishes.
  The confirmation reminds you to use one device to avoid duplicate orders. Reload your AI app's MCP tools
  or start a new session if it still checks results against the previous format.
- AI tools: an account's available USDC and token balances are now the total minus what is on hold, as in Sairn. In
  unified and portfolio margin accounts they could show more than you can spend. A position's funding is negative when
  you paid it, as in Sairn and the funding history. When a funding period holds too many payments, the answer says to
  ask for a later start. When you ask for candles older than the 5,000 Hyperliquid keeps, the answer says why they are
  missing. Reload your AI app's MCP tools or start a new session if it still checks results against the previous format.
- AI tools: for a unified or portfolio margin account, the answer now says that the perp account value and withdrawable
  amount are not usable balances, and that portfolio margin orders can spend more than the available amount by borrowing.
- AI tools: an account still in the discontinued DEX abstraction mode is now named as such instead of as an unknown mode.
  It still gets no total. This takes effect only once the remote address is updated, which is deployed separately.
- The local testnet executor honors a repeated stop during renewal, including while it checks the old approval.
  It distinguishes a removed permit from a confirmed stop and reports pending buys and exhausted budgets.
  The stop command keeps the network and pending buy visible when limit settings are invalid.
  Recovery instructions for a damaged mainnet journal now point to the mainnet API page.
  Sell estimates explain the minimum at the protected price and warn about clock differences without hiding a tradable balance.

- Account equity, PnL, margin and leverage of an account that holds tokens other than USDC no longer fall back to zero
  for about ten seconds each time the phone Account page is opened again after Markets or Trade, and they appear
  sooner on first load, on desktop and Portfolio as well: token prices come from the market price stream the page
  already keeps open. A token whose order book has no mid price is now valued at its mark price instead of its last
  trade. A browser or connection that cannot use that stream (`DecompressionStream("deflate-raw")` missing, or the
  stream stopped after a frame it could not read) still uses the slower one and still waits.
- The USD value of a token in the Balances list shows a dash until token prices have arrived, instead of $0.00, and
  "hide small balances" no longer hides the token meanwhile.
- Fixed mirrored or clipped order book prices, sizes and midpoint values in Safari.
- Website articles and glossary terms: tables have padding, row lines and a header background, fit four columns on a
  375px phone, and otherwise scroll sideways inside their own container (reachable from the keyboard, with a shade on
  the side that has more) instead of widening the page. Key points show **bold** as bold, and the content checks
  reject any other markup there. Body text is 16px at every width, Chinese, Japanese and Korean pages get a taller
  line height, the breadcrumb and date line drop capitals and letter spacing in Chinese, Japanese, Korean, Arabic and
  Hindi, and so do the title and section headings their negative letter spacing; the title is smaller on phones. Body
  images carry their size, load lazily after the first, and fail the build when the file is missing or its name
  differs in letter case. A caption under an image and the closing note are small print, upright in Chinese, Japanese
  and Korean; a Chinese title breaks after its question in browsers that support it, and Chinese section headings
  break at punctuation in every browser. Table cells and related links no longer leave one character on their last
  line. The Learn directory's description covers coins and buying them as well as perpetuals, in all ten languages.
  A heading id no longer contains the name of a value token. Quotes, lists and the skip link
  sit on the reading side in right-to-left languages, and long German footer links no longer widen the page at 320px.
- The copy button of API wallet addresses no longer keeps showing Copied after the address beside it changes.
- Portfolio performance chart: axis labels no longer round $2.5M and $7.5M to $3M and $8M, the Account Value
  tooltip no longer shows a plus sign, and a short history keeps a date label at both ends (with the time when it
  covers about a day). The tooltip now sits beside the selected point with the date and the amount on separate
  lines. On narrow phones the amount has its own row, so the chart keeps its height in every language. On desktop
  the header no longer shows $0.00 while the chart is loading or has failed. The PNL lines are now green or red by
  their latest value, as on the Vault chart, and the zero line is fainter.
- Automatic USDC deposits from email wallets no longer stop after one failed balance read, browser lock or
  authorization check. They now retry after 30, 60 and 120 seconds, then every 240 seconds, without a page refresh.
- Vault and Staking actions that the wallet fails to sign (for example a timeout or a disconnect) now say that the
  wallet could not sign the request and can be tried again at once; they no longer wait for a history check and then
  block later Vault and Staking actions until the record is cleared. A wallet rejection is still reported as a
  rejection. A Staking signature that does not match the account, or cannot be read, now names that mismatch as the
  reason.
- Vault deposits and withdrawals whose signature does not match the account are reported as not submitted and no
  longer block later Vault and Staking actions. A gateway error is no longer shown as a wallet rejection: the
  transfer stays pending until it is checked against the account history.
- A deposit blocked by unreadable recovery data now says so and points to support, instead of asking to allow site
  storage. The block itself is unchanged.
- The website states that the terminal is available in 14 languages instead of six.
- Market selector: a search now looks through every market instead of only the open category, lists markets
  whose name matches first, and no longer comes back with the previous query. Tapping a category while searching
  narrows that search. Changing a favorite keeps the rows in place until the selector is opened again. On phones
  the sort buttons are twice as tall, and pulling the list down no longer drags or closes the full-screen selector.
- The HIP-3 disclaimer keeps both buttons the same size when a translated label wraps.
  The documentation and Terms of Use links are now underlined in both themes.
- On the mobile order form, the margin dropdown arrow is now clearly separated from the leverage value,
  including in right-to-left layouts. Extra space is split evenly on both sides of the margin selector.
  Adjacent buttons no longer cover the keyboard focus outline.
- Open orders reserve space for batch cancellation and keep TP/SL clear of row actions. Changing layouts
  preserves committed triggers, and selecting the same order side keeps invalid returns blocked.
- Wallet and terms dialogs keep action targets stable through errors. Small screens allow long summary rows to
  wrap and fit long prices in the market list and order book. Scale and TWAP fee estimates use the market quote
  token. Tiny non-USDC estimates show a bound instead of zero.

- Position cards and the Reverse confirmation (UI audit 2026-12-07, batch 4): a phone position card with very
  long values (nine-digit sizes and PNL, long market names) moves PNL to its own row instead of pushing PNL, the
  share button and the arrow out of the card. The Reverse confirmation's button now takes the colour of the side it
  opens (Buy / Long in the buy colour, Sell / Short in the sell colour) instead of always red; disabled, it keeps
  the neutral disabled colours and no longer fades on hover or press, and on desktop a press fades no more than a
  hover. Nothing about what these dialogs submit changed.

### Added

- The Mac launcher can start a dedicated Claude Code session, copy a Claude Desktop configuration
  or start a configured private ChatGPT tunnel. The executor shows private drafts and their time
  left. Only the person at the executor can submit a private draft. A request to close an entire
  long or short position on one market now previews the exact quantity. A change in position
  requires a fresh preview. The AI Trading page separates web drafts from personal setup.

- You can ask a personal MCP client to propose trade parameters for your review. Perpetual quotes
  can calculate the smallest order that meets both the entry and stop minimums at the proposed prices.
  Each order still needs a separate preview and your confirmation on the executor device.
- The Mac launcher keeps executor errors visible until Return and shows a short support code.
  Waiting for dismissal does not hold the executor lock or retry the operation.

- The personal executor can now start with spending and position limits confirmed by the operator
  for one run. Use option 5 on Mac or `personal session`. Existing API wallet permissions, approved
  markets, leverage limits and rolling usage stay in place. A normal restart uses the saved limits.

- Sairn API Wallet can copy a ten-minute account code for the personal executor. The optional local `personal` command supports explicit account binding, spot and isolated perpetual orders, attached stops, order lookup, and individual approval on mainnet or testnet. The private preview connection exposes account reads and drafts only. Public MCP and the existing testnet CLI retain their current permissions. See the [personal account guide](packages/sairn-auto/PERSONAL.md).

- When the local executor feature is enabled, API Wallet can approve a local executor from a time-limited request without moving its private key. Review and remove it on the same Sairn network. The public executor still trades on testnet only.

- Website articles about a coin or another spot topic can carry the front matter field `riskSentence: spot`. Their
  risk disclosure then says that crypto prices are volatile and the money put in can be lost, in every site language,
  instead of the perpetuals sentence about leverage and margin. Articles without the field, glossary terms and market
  pages keep the perpetuals sentence. Any other value, a term with the field, or languages of one article that pick
  different sentences, a translation not yet updated to the latest revision included, fail the build and the content
  checks (the checker compares a translation's sentence when it is given the original).
- The local Sairn for Agents executor can place spot orders on Hyperliquid testnet only. The account owner
  approves it separately and starts it in a terminal. Stopping buys leaves sells available and does not
  revoke the exchange approval. The remote AI tools still only read data and draft orders.
- AI Trading (Sairn for Agents), stage 1. Behind the `VITE_AGENTS_ENABLED` build flag, which stays off by default in
  the source; release p46 (2026-12-18) was built with it on, so the entry is live, and its remote address was
  deployed the same day. An AI client the user connects can read public Hyperliquid data and the
  account address it is given, and can draft an order; it holds no key and cannot place, change or cancel one. A draft
  is a link that opens Sairn and fills the ordinary order form, where every check runs again. Each order is reviewed
  and confirmed by the user in Sairn, also when order confirmation is switched off in the settings.
- Sorting for phone positions: an icon at the start of the Positions filter row sorts the cards by PNL, ROE,
  position value or market name, high to low or low to high (A to Z or Z to A for markets). Default keeps the
  existing order. Sorting changes only the order of the cards: filters, expanded cards and Close all are
  unaffected. It resets when the account or network changes and is not saved. HIP-3 positions are compared by
  their raw amounts, whatever their collateral.
- Traditional Chinese descriptions in the spot asset information dialog. In Traditional Chinese the dialog used
  to show only the local copy of a few assets or the generic market sentence; it now shows a reviewed Taiwanese
  translation of Hyperliquid's descriptions, keeps the reviewed local copy for HYPE, SPCXD, UBTC and USOL, and never
  shows Simplified Chinese.
- Indonesian interface language (Bahasa Indonesia) in the language menu, including the TradingView
  chart and Indonesian dates; numbers keep following the separate number-format setting.
- Brazilian Portuguese interface language (Português) in the language menu, including the TradingView
  chart and Portuguese dates; numbers keep following the separate number-format setting. `?lang=pt`,
  `pt-BR` or `pt-PT` links open it.
- Russian interface language (Русский) in the language menu, including the TradingView chart and
  Russian dates; numbers keep following the separate number-format setting, and the first screen
  waits for the Cyrillic letters as it does for the Latin ones.
- Turkish interface language (Türkçe) in the language menu, including the TradingView chart and
  Turkish dates; numbers keep following the separate number-format setting, and the first screen
  waits for the letters ğ, ş and İ as it does for the Latin letters.
- Settings → About → Diagnostics copies a local record of the last ten startups (timings and counts)
  and connection recoveries, to help explain a blank screen or a long wait for data. Nothing is sent
  anywhere and it contains no addresses or account data.
- Vietnamese interface language (Tiếng Việt) in the language menu, including the TradingView chart and
  Vietnamese dates; numbers keep following the separate number-format setting. Letters with tone marks
  are drawn in the interface fonts everywhere, and the first screen waits for them as it does for the
  Latin letters.
- Traditional Chinese interface language (繁體中文) with Taiwanese wording, including the TradingView chart
  and Traditional Chinese dates. `?lang=zh-TW`, `zh-HK` or `zh-Hant` links open it; other Chinese tags
  keep opening Simplified Chinese.
- Korean interface language (한국어) in the language menu, including the TradingView chart and
  Korean dates; numbers keep following the separate number-format setting.
- Japanese interface language (日本語) in the language menu, including the TradingView chart and
  Japanese dates; numbers keep following the separate number-format setting.
- A link can open the terminal in a language: `?lang=ja` (or any other interface language) shows the
  first screen, including the HIP-3 deployer disclaimer, in that language and keeps it as the chosen
  language; the parameter is removed from the address bar and the other link parameters are kept.
- Card funding, off by default: when a network's flag is on, the Deposit dialog opens on two
  separate choices, as on the official terminal: transfer USDC on Arbitrum, or buy USDC by card or
  bank transfer through Privy's payment providers (the amount is prefilled with 100 US dollars and
  can be changed). The USDC goes only to your own trading wallet on Arbitrum (your email wallet, or
  the external wallet you are connected with), and the active email session deposits it automatically.
  External wallets deposit manually and need a little Arbitrum ETH for that step. Notifications say a purchase was confirmed, is still
  processing or has an unknown status (the last two stay until you dismiss them), never that USDC
  has arrived; they are shown only to the account and network that made the purchase and follow
  the interface language. On Testnet the purchase is a provider sandbox test, and its notification
  says that nothing was charged and no USDC will arrive. Releasing it on Mainnet needs the Privy
  funding setup, reviewed legal text and an explicit release option (ADR 0034).
- Earn is live. The new `/earn` page lists Hyperliquid's borrow and lend reserves with their LTV,
  APY, oracle price and totals, your supplied and borrowed amounts, interest and liquidation
  prices, plus your health factor, and lets you supply, withdraw, borrow and repay. Max follows the
  official terminal's rules; for supplies and borrows the amount you see is the most that is sent,
  withdraw-all and repay-all with Max close the whole position including interest accrued until it
  executes, amounts that would leave less than $1 supplied are blocked with an explanation, and the
  request stops if your balances changed before it was submitted. Portfolio Margin accounts see the
  automatic-mode explanation with manual actions disabled. Earn is now a regular navigation entry on desktop and
  in the mobile menu; between 1101px and 1150px the lower navigation entries move into More so
  French labels still fit.
- A Funding view next to the desktop chart and a fourth Funding tab in the mobile Markets view
  show a perpetual or HIP-3 market's funding rate history with its cumulative rate, over 1h
  buckets for 7 days, 8h buckets for 30 days (default) or daily buckets for 90 days. It loads
  only when first opened, keeps TradingView mounted while it is shown, and spot markets show only
  Chart. See [market funding history](docs/market-funding-history.md).
- A Funding Comparison page (`/fundingComparison`, in the desktop More menu and the mobile drawer)
  compares the predicted funding of Hyperliquid main perpetual markets with Binance and Bybit for
  an hourly, 8-hour, daily, weekly or yearly period, with each venue's difference to Hyperliquid.
  See [funding comparison](docs/funding-comparison.md).
- When the exchange reports a perpetual or HIP-3 market at its open-interest cap, Limit, Stop
  Limit and Take Profit Limit orders are disabled with an explanation on desktop and mobile, and
  the submission guard checks it again; market, trigger-market, TWAP and Scale orders stay
  available. HIP-3 asset information shows the market's open-interest cap. No reachable market is
  capped today, so this has only test evidence. See [open-interest cap](docs/open-interest-cap.md)
  and [ADR 0023](docs/adr/0023-open-interest-cap-advisory-check.md).
- Manage TP/SL warns when the position is large enough that a market TP/SL may slip heavily,
  using Hyperliquid's maximum market order value for the position's current leverage; submission
  is unchanged. See [TP/SL slippage warning](docs/position-tpsl-slippage-warning.md).
- TWAP Fill History can be exported as CSV on desktop and mobile. The export pages the complete
  TWAP slice fill history rather than the 2,000 fills shown in the table, keeps the latest 10,000
  with a warning when that limit is reached, and paces its requests; the trade history export
  still excludes TWAP fills. See the Export section of
  [TWAP regression tests](docs/twap-regression-tests.md).
- The leverage dialog on desktop and mobile shows the maximum position size allowed at the
  selected leverage for markets with more than one margin tier (for example BTC above 20x:
  $150,000,000). See [leverage position limit](docs/leverage-position-limit.md).

### Changed

- Dashboard pages (Staking, Vaults, Leaderboard, Funding Comparison, API Wallet, Referrals, Earn and AI Trading) are
  calmer: boxes inside a page surface no longer have their own outline, phone lists use divided rows instead of
  outlined cards, and subtitles, breadcrumbs, badges and icons that repeated what the page already showed are gone.
  On Staking the bottom notice is now part of the Staking rewards tab, and the transfer-queue note shows only while a
  transfer to Spot is pending. Labels in Settings, the footer, the order form's TP/SL fields and the TP/SL, Swap,
  Transfer, account-type and margin-mode dialogs are no longer in capitals. Risk and private-key notices, actions and
  amounts are unchanged.
- Phone account tabs have fewer lines: the filter buttons (also in the phone order book header), Close all, the TWAP
  Terminate button and the Balances buttons no longer have an outline. Filters sit on a light fill and Close all is
  plain red text like Cancel all; sizes, touch areas and behaviour are unchanged.
- The selected category under the phone market selector's tabs (All, Stocks, Indices and so on) no longer has an
  outline either; it is marked by its fill. Sizes and touch areas are unchanged, and so is the desktop selector.
- Phone position cards are shorter: each column shows two lines (market and
  side, size and unit, PNL and return) without the repeated headings, which screen readers still read. Expanded cards
  put the entry, mark and liquidation prices on one line. The phone account cards have one light fill instead of an
  outline.
- AI tools: prices are kept for five seconds and every answer with prices says when they were read, and looking at an
  account no longer reads its open orders unless they are asked for (the answer says that they were not read). The
  remote address can serve more people at once this way. Operator tooling for a larger limit and for alarms sent to
  Telegram is in the repository; neither is online yet.
- Deposit methods now share one list on desktop and mobile. The deposit sheet stays centered on wider screens.
  New accounts with a confirmed zero balance and no positions show the account value and a short position summary
  while awaiting their first deposit.
- Developer tooling only: the website workflow also runs when the terminal fee rules, market categories, shared
  market types or TypeScript configuration it reads change, and a check derives those inputs from the website sources.
- The Share PNL dialog of position rows and cards is downloaded when the pointer, a press or keyboard focus reaches
  its button, not with the trading page. On a slow connection its first opening shows a short loading state.
- Status illustrations in deposit, bridge, API wallet, and vault dialogs (`wallet-awaiting`, `submitting`,
  `awaiting-result`, `success`, `error`, `cancelled`, `unknown`) now render as concentric centred badges without a
  shrunk brand mark above them — hollow rings for in-progress steps and filled discs for final results — keeping all
  surfaces compliant with the logo kit's minimum mark height and 25% clear-space rules, eliminating layout jumps
  between in-progress and result states, aligning glyph proportions, and removing the dark-theme mint/success colour
  clash.
- The pull-request browser regressions (`Terminal Browser Tests`) run in four parallel jobs instead of two, because two
  jobs had outgrown their 25-minute limit in local measurements; the jobs are named `Terminal browser regressions (1/4)`
  to `(4/4)`. The account control stability suite runs in a separate job of the same workflow, in two parts named
  `Account control stability regressions (1/2)` and `(2/2)`. Developer tooling only; nothing in the terminal changes.
- The phone market bar lays out the market selector and the price side by side, as the official terminal does:
  the selector no longer reaches under the price, so a tap anywhere on the selector opens it and the price and
  24h change never sit under it. When room runs short the 24h change wraps below the price, a long USDC perp name
  drops its `-USDC` (`FARTCOIN-USDC` shows `FARTCOIN`; `HYPE-USDC` and shorter names stay whole; spot and HIP-3
  names never drop their quote), and a spot name that still does not fit is cut with an ellipsis. The full name
  stays in the name's tooltip and in the market list. The price is never cut.
- Website: the home page no longer features Anthropic (`io:ANTH`), which the exchange now lists as a stock
  perpetual rather than a Pre-IPO market; OpenAI is the only Pre-IPO market named in the hero. The website is
  served from a new hosting account after the previous one became unreachable on 2026-12-08.
- Website section directories open directly on the section title. The learning directory shows article summaries and publication dates in cards that stack on small screens. Glossary entries remain easy to scan by term.
- Website readers can return to their language’s homepage or browse its sections from the header on phones and desktops. Learning articles and glossary entries now end with a link back to their directory.

- Phone order receipts (orders, closes, cancels and other tasks with a market) now float over the header row
  instead of opening a lane below it, so the page no longer moves down and back when a receipt appears and
  leaves. While a receipt is shown, the header buttons it covers (menu, address, language, settings) cannot be
  pressed; a multi-line or batch receipt taller than the header also covers the top of what lies below it (the
  market bar on the Trade page). This replaces the lane described under Fixed below.
- Phone position cards show Market, Size and PNL on one row when the card is wide enough (375 and 390px phones
  on the Trade and Portfolio pages); narrower cards, such as on 320px phones, keep PNL on a second row. Numbers
  never break or truncate: a value that does not fit moves to the next line as a whole. The Size unit is smaller
  and lighter, and the share icon follows the PNL directly.
- The phone account cards' expand arrow points down and turns up when a card opens (positions, open orders,
  trade history, order history and funding), in both reading directions.
- The phone Positions toolbar shows Expand all / Collapse all as an icon button and Close all as a small red
  outlined button at the end of the row; their names, conditions and behaviour are unchanged.
- Dark theme: the TradingView chart's toolbars, dialogs (Indicators, Chart settings and the others), drop-down
  menus, tooltips and inputs now use the terminal background colour instead of the raised navy-grey, so the chart
  reads as one surface with the rest of the terminal; dialogs, menus and tooltips get a thin outline as their edge.
  The light theme is unchanged.
- The desktop account tables (Positions, Open Orders, TWAP, histories, Balances and the others) no longer
  show scrollbars. They still scroll with the mouse wheel, a trackpad, touch and the arrow keys; Shift + wheel
  scrolls a wide table sideways. The Positions table keeps each row's Limit, Market and Reverse buttons and
  Close All Positions pinned at the end of the row while the other columns scroll under them, in left-to-right and
  right-to-left layouts, and keyboard focus no longer stops under the table header or that pinned column. A
  button that keyboard focus brings in from the table's bottom or starting edge shows its whole focus ring, not
  one cut off by that edge. In right-to-left layouts the TP/SL and Adjust Margin tooltips open away from the
  pinned buttons, not over them, and the Share PNL tooltip now lines up with the end of its button, so it stays
  off the pinned column in a narrow window.
- An empty phone Positions list keeps its filter row, with Close all and expand/collapse disabled, and Go to Trade
  no longer appears on the Trade page itself.
- The TP and SL labels in the desktop positions table and the desktop “Asset:” filter are translated as whole
  phrases, so Chinese shows its own take-profit and stop-loss words and its own colon.
- Trading is blocked when the IP location service places a visitor in Myanmar, in Crimea (including
  Sevastopol) or in the Donetsk or Luhansk region of Ukraine, which the Terms (§2.2) name as restricted.
  Visitors there can still browse. IP location is less precise for these regions: the whole Donetsk and
  Luhansk regions are blocked, and a visitor in Ukraine whose region the service cannot determine sees
  that the region cannot be verified instead of being able to trade (ADR 0062). The website's release
  check now fails while the live terminal does not block these places.
- On phones, email and WalletConnect now appear before “Link Desktop Wallet”. Signed-in users see “Reconnect wallet” first.

- Preview order values and fees on desktop and mobile by entering prices and sizes before connecting a wallet or funding an account. Connecting keeps the draft.
- Desktop perpetual order forms now show “Buy / Long” and “Sell / Short”. Phones show the full labels only in Simplified Chinese, Traditional Chinese and Korean. All other languages use their existing “Long” and “Short” translations to fit the narrower order column at 320px, including builder markets and Scale orders. Spot forms keep “Buy” and “Sell”.

- The Earn borrow dialog labels its maximum "Estimated max" and explains under the amount that it is
  estimated from collateral and pool liquidity: Hyperliquid also applies account and global borrow
  caps that the terminal cannot read, so a borrow within that amount can still be rejected.
- For Unified and Portfolio Margin accounts, the check that follows a Vault deposit or withdrawal now
  compares the account's spot USDC, where Hyperliquid keeps these accounts' balances, instead of the
  main perp balance, which Hyperliquid documents as not meaningful for them. The exact ledger entry is
  still required. Only the Vault equity counts when the account mode now keeps the balance somewhere
  other than where it was read before signing; when the account mode cannot be read, the check does not
  pass and the transfer stays unconfirmed. A deposit from such an account is no longer stopped, or held
  past its signing deadline, by the unused perp balance; a spot balance list with an entry that names no
  token counts as unreadable instead of as no USDC; and a Portfolio Margin account that is borrowing
  USDC shows nothing available to deposit instead of a balance that could not be verified, and a deposit
  in an account mode that cannot fund it no longer waits for either balance read before it is refused. Before signing a withdrawal, an unreadable account
  mode or spot balance makes the terminal use the perp balance for its baseline.
- The Send and Transfer dialogs now have a test that renders the real dialog, submits through the real
  exchange path and compares the amount, asset, recipient and direction the dialog showed with the
  request it sent. It found no difference; deposits are not covered yet.
- The last mark price kept for the selected market is written to browser storage at most once every
  five seconds instead of on every price change, and right away when the page is hidden or closed.
  Entries older than an hour are removed when the store is read or written, and a damaged store is
  replaced instead of blocking later saves.
- The market selector and the ⌘K command menu keep their search index while open instead of rebuilding
  it on every price frame (about once a second). Results, favourites, categories and searches in every language are
  unchanged; the index is rebuilt only when the market catalog, the perp annotations or the language
  changes.
- The leaderboard API parses each trader's sort value once per sort instead of in every comparison, which
  shortens the first sort after a snapshot refresh; the order is unchanged.
- The Vaults list sorts once when the Vault data or your account changes instead of on every keystroke
  of the search box, as long as every open Vault has a usable TVL (otherwise each search result is sorted
  as before); the order is unchanged. The public Vault list request now gives up when its response
  has not started within 20 seconds, when the list then stops arriving for 20 seconds, or after five
  minutes in all, and shows the usual Retry instead of loading indefinitely; a slow connection that
  keeps receiving the list still loads it, as long as the whole list arrives within those five minutes.
- The terminal's interface text uses one web font, IBM Plex Sans. The order book, most of the order
  form and the other surfaces that used Inter now match the header, the account tables and the website;
  the chart keeps its system font. Chinese keeps its regional system fonts; Japanese, Korean, Hindi and
  Arabic text on the surfaces that were already in IBM Plex Sans now falls back to the system interface
  font instead of PingFang SC. The first screen preloads one Latin font file instead of two (languages
  with letters beyond Latin still wait for their extra IBM Plex subsets).
- The chart's toolbar, menus, links, checkboxes and switches use the terminal's neutral black and white
  instead of the blue-violet that came with the chart library; filled primary buttons, checked boxes
  and radios, calendar dates and the selected row in chart lists use the terminal's primary-button
  colours (white with dark text in the dark theme, near-black with white text in the light theme), and
  the chart's loading spinner is neutral. The chart's red and green buttons keep their text colour.
  Indicator and drawing default colours and the Portfolio and Vault performance lines keep their colour.
- The dashboard pages (Portfolio, Earn, Vaults, Staking, Referrals and the others) sit on the same dark
  background as the gaps between the trading panels instead of a dark green.
- An active TWAP shows only Terminate, on desktop and on the phone: the disabled Pause button next to
  it is gone, because Hyperliquid has no pause for a TWAP and the official terminal shows none.
- The Recent Trades column headings (Price, Size, Time) are no longer upper-case with wide letter
  spacing, on desktop and on phones. They now match the order book headings and the official terminal.
- The surfaces set in IBM Plex Sans (header, market overview, token selector, account tables, menus and
  funds dialogs) now draw Latin Extended, Vietnamese, Cyrillic and Greek letters, for example in a token
  name, in IBM Plex instead of a system font. Hovering, pressing or focusing the language button starts
  loading the letters of the language names, so they are usually ready when the menu opens.
- Portfolio, Earn, Vaults, Staking, Referrals, Leaderboard, Funding Comparison, API Wallet and the
  history pages now share one page frame: the same side margin, top spacing, maximum width (1440px)
  and title size on desktop and on phones, so the content no longer changes width or jumps when you
  switch pages. On phones Leaderboard, Funding Comparison and API Wallet are inset panels like the
  other pages instead of full-width sheets.
- The TWAP sub-tabs (Current, History, Fill History) now start on the same edge and use the same
  weight as the account tabs above them and line up with the filter rows of the other account tabs,
  on phones and on desktop. The desktop Order History filters read `Type` and `Status` when nothing
  is filtered, like the phone layout and the other account tabs.
- Checking Reduce Only now clears an attached TP/SL and checking TP/SL clears Reduce Only, as on the
  official terminal, so a reduce-only order can no longer carry TP/SL orders that cannot protect the
  rest of the position.
- A cross order whose leverage is above its margin tier's maximum shows an estimated liquidation price,
  computed at the tier's maximum leverage as on the official terminal, instead of N/A.
- The order form now estimates a liquidation price for orders that partly reduce or reverse a position,
  and for reduce-only orders, as on the official terminal: the order is added to the position (a
  reduce-only order counts only up to the position), isolated margin is released in proportion to the
  closed size, and an order that closes the position exactly shows no liquidation price.
- Scale orders can have up to 100 orders instead of 20, the official terminal's limit.
- A `/join/<code>` invitation link shows and applies its code in upper case, as the official terminal
  does; a lower-case link still opens the invitation.
- A leaderboard trader without a display name shows the full address when the pointer rests on the
  shortened one.
- Order history filters (phone and desktop) and the phone funding Direction filter now search past the
  latest 30 rows, as the official terminal does: while a filter is on they load the order history
  snapshot (up to 2,000 orders) or the 30-day funding window and merge it with the live rows. The list
  stays quiet while that loads, offers Retry if it fails, and says no rows match only once it can tell;
  order types and statuses that only older orders have can now be chosen.
- A trade history CSV export that is rate-limited without a `Retry-After` waits a full minute before
  retrying, as the official export does, instead of 10 seconds.
- While a signed-in wallet session is only reconnecting or still starting up, the order button on
  desktop and phone, the Send, Transfer, isolated margin and TP/SL dialogs and the desktop account tabs
  no longer say the wallet is disconnected or that trading data changed: they stay as they were with
  their actions disabled and keep what was typed, for at most 10 seconds. A wallet that is really
  disconnected, a changed account and a visitor who never signed in are shown as before. On the phone
  Account view the Deposit, Withdraw, transfer and Bridge buttons stay in place, disabled, while the
  region check is unresolved.
- The compact order book returns to twenty levels on its own after it fell back to five.
  While the book is hidden, including the ten seconds it stays subscribed after you leave it, the
  retry waits instead of starting.
- Terminating a TWAP while another action on the same market is in progress now waits up to 15
  seconds instead of failing at once. A waiting termination is dropped without signing when the
  trading session or its signing key changes, even for the same account, and a termination clicked
  while offline is not sent. Once it has its turn, a termination that still cannot be signed within
  15 seconds is reported as not sent instead of staying in progress, so it can be clicked again.
- Favorites follow other tabs, and two tabs no longer overwrite each other's favorites; each tab keeps
  its own selected market.
- CI runs every terminal unit test on each pull request. The daily website market check is removed: no
  workflow runs on a schedule or calls a third-party API (ADR 0056).
- The repository moved to `haoyu8962-netizen/sairn` and is public. The licensed chart library is
  no longer tracked: `pnpm chart:fetch` installs it from a private repository and verifies it against
  its manifest (ADR 0054). Commit hashes from before 2026-11-13 refer to the previous repository.
- `pnpm chart:fetch` rejects a manifest path that passes through a symbolic link, passes the
  repository to `git clone` after `--`, and leaves credentials in `CHART_LIBRARY_REPOSITORY` out of
  its clone error.
- `deploy.mjs` rejects ambiguous options (`--execute=false` used to count as given), its dry runs no
  longer contact AWS or the site, and `verify` checks the status, type, caching and content of `sw.js`
  and of every startup file the shell lists against the local build (`deploy/cloudfront/README.md`).
- The repository keeps one long-lived branch, `main`. Pull requests go straight into it, the `dev`
  branch and the promotion pull request are gone, and a release is marked by its `cloudfront-*` tag
  (ADR 0055). Every production build run now builds both states of the mobile pairing switch.

### Fixed

- Offline Share Studio keeps older token card drafts when the price differs from the last chart point.
  It flags the mismatch for correction before export and warns when edits to a template have not been saved.
- With the `1 234,56` number format and the Arabic interface, numbers no longer read backwards in groups
  (`10 000` drawn as `000 10`) in the order book, recent trades, balances, orders and the withdraw form: the
  format now groups digits with a no-break space, which keeps a number in one piece in right-to-left text and has
  the same width as the space it replaces. Copied numbers carry that no-break space instead of an ordinary space.
- Order entry stays put and shows balances in full (2026-12-07 UI audit, batch 2): a long available balance is no
  longer cut at its first digits on phones or squeezed by the position on desktop, the row wraps instead; the
  desktop order button no longer jumps up when a reason for a disabled button appears (the reason now sits above
  the button, with the other feedback); the TP/SL return unit and the typed return survive crossing the
  1000/1001px layout switch (and only that: other ways of leaving the form still reset them, as before); a balance
  update during a size-slider drag no longer moves the slider; the Swap entry beside the desktop balance no longer
  makes that row taller; and the TWAP duration inputs wrap onto two rows instead of shrinking to a few pixels in
  long translations.
- Desktop panel resizing, disabled trading buttons and the phone position filters follow the terminal's own
  styles again: while a panel is resized its outline is the theme's neutral fill instead of a red block, the
  resize corner uses the theme's stroke colour, a disabled Buy, Sell or Connect button in the light theme shows
  its label in muted dark ink (at least 4.5:1 instead of white text at about 1.5:1), disabled Buy, Sell and
  restricted buttons no longer fade under the pointer or when pressed (which had dropped their label contrast in
  both themes), and the phone position filter row no longer shows a native scrollbar.
- Funds inputs and dialogs: a long amount no longer runs under the `Max: …` label or unit of the Withdraw,
  close-size and margin fields. In the Withdraw form a Max label wider than half the field moves below the amount.
  Elsewhere the field keeps its height, so any slider under it keeps its place; a unit is shortened with an ellipsis
  only when the amount would otherwise keep less than about four digits, and then its full text is available as a
  desktop tooltip (not on touch screens) and is read with the field, and pressing it still focuses the field (the market names of the repository samples, such as `SMALL2000` in a 320px
  close dialog, stay whole). The Bridge amount field grows with the amount and steps its font down, so the leading
  digits stay readable, also in Arabic, without moving the Continue button. The Withdraw and Deposit buttons no
  longer jump when data fails or the funding address fails, and Bridge Confirm no longer jumps when a quote notice
  appears over an existing quote. The pending funds-operation notification wraps its text but keeps the amount and
  asset whole. The "Powered by LI.FI" credit is readable in the light theme.
- Small layout fixes from the 2026-12-07 interface audit (batch 6): on phones the restricted-jurisdiction banner
  uses smaller type and keeps its full text, so it pushes the page down about half as far (English at 320px: 144px
  instead of 284px); the offline banner and its "Back online" notice take the same height, so the page moves only
  when the banner appears and when it leaves; the PNL share dialog scrolls as a whole on short landscape screens
  and its button labels wrap instead of overflowing, and the saved image draws a large ROE or PNL in a smaller
  size, down to 12px, instead of cutting it off (at 12px a ROE row holds a sign, 33 grouped digits and `.9%`, a
  PNL row a sign, 30 grouped digits, `.99` and ` USDC`; anything longer still ends in an ellipsis, as before); the Portfolio chart tooltip stays inside the chart and closes when keyboard focus
  leaves it; the phone header's Settings button no longer takes taps meant for the language button at 320px; the
  shared pagination buttons no longer submit a surrounding form and no longer share tap area with their neighbours.
- Order summaries of a market quoted in another token (a HIP-3 market settled in USDH, a spot pair quoted in
  USDH, 2026-12-07 UI audit, batch 7): the desktop summary's liquidation price and the Scale and TWAP prices on
  both surfaces are no longer written as dollars, and the desktop order value and margin and the Scale order value
  and margin are written in that token (`150,000.00 USDH`), as the phone summary already wrote them. USDC markets
  keep their dollar format, and the estimated fee amount is still written in dollars. The phone summary of market,
  limit and the four trigger orders still shows no fee row: the current documents disagree on whether it should,
  so that waits for an operator decision.
- Phone split order book: the `Total (unit)` heading may use the room the short `Price` heading leaves (the half
  width less its 8px side insets, the 4px gap and the price heading), so it is no longer cut at 320px in Japanese,
  Traditional Chinese, Turkish and Arabic with the USDC unit.
- On a phone held sideways, the full-screen market selector now covers the left and right safe-area strips
  (beside the notch) instead of leaving them transparent, so the page header and bottom navigation no longer show through;
  the search field, close button and list keep clear of those strips as before. Portrait screens are unchanged.
- In the phone market selector list, narrower than 390px, the last-price column is 3px wider (the two column gaps are
  2px narrower each, 8 → 6px), so prices with ten characters such as `0.00000123` show their last digit.
- Connection dialogs no longer move the button you are about to press when their state changes (2026-12-08):
  on phones the wallet drawer decides whether to offer the PWA when it opens, so an install prompt that arrives
  while it is open no longer pushes Email, WalletConnect and Link Desktop Wallet up (it is offered the next
  time the drawer opens, and an offer whose prompt is used up disappears instead of staying as a dead button);
  an unreadable QR shrinks the camera preview instead of pushing Start camera and Back down; an acceptance
  failure in the terms dialog appears above the two acknowledgements, so they and the Confirm and Decline
  buttons stay put; and a connection error keeps Establish Connection where it was, with Reset trading
  connection appearing above it, while the connection dialog's error and its missing-connection notice now
  appear above Stay Connected instead of below it. In the centred desktop dialogs (wider than 1000px) both
  grow by the same height below their last control, so they get taller than before in an error state; phone
  sheets, 1000px wide included, do not. Stay Connected and the close button of the connection dialog still
  move, and Reset can land where Stay Connected was; a dialog that reaches its maximum height still scrolls.
- Account tabs keep more of their controls in place (2026-12-08 UI audit, batch 15): ticking open orders no longer
  slides the Type and Direction filters sideways (the selection count and Cancel selected now appear after the order
  count and before the filters); the phone Portfolio Transfers tab keeps Export CSV at the top of the tab while the
  history loads, fails, is empty or arrives, instead of jumping from the bottom to the top (the "No deposits or
  withdrawals found." notice sits about 44px lower, under the title row, and the record count shows only while the
  records are listed); and the open-orders Direction column shows labels such as `Close Short` in full in every
  language by wrapping them to a second line inside the unchanged 60px column and row (English, Japanese,
  Vietnamese, Indonesian, Spanish, Portuguese, French, Turkish, Russian and Arabic), with every column width unchanged.
  Keyboard focus in the open-orders toolbar still goes Type, Direction, Cancel selected, Cancel all, so after the
  filters it moves back to Cancel selected, which now sits before them. Still open: with rows selected the toolbar
  grows into the account tab strip, so Cancel selected can take the place of an account tab, and at the narrowest
  account table it does not fit; the phone Account view's Deposit / Withdraw still move when the Perps ↔ Spot or
  Bridge row appears. Both wait for a design decision.
- The not-found page for a missing file and the "Something went wrong" page shown when the terminal cannot
  start now follow the light theme: with the light theme chosen in Settings they are white with dark text
  instead of the dark canvas. As in the terminal, the system light or dark setting does not change them, and
  the dark theme keeps their previous colours.
- The PNL share dialog no longer shows a thin rectangular frame around the share card and its buttons.
- The PNL share card shows long entry and mark prices in full where they fit: the saved image divides the row by
  the width each price needs instead of two fixed columns, and the desktop preview leaves the two prices more room.
  A price that still does not fit ends in an ellipsis.
- Positions and their dialogs (2026-12-03 review of both surfaces):
  - A HIP-3 position whose market or collateral token has not loaded shows its PnL, margin, funding and value as
    a bare number instead of a guessed USDC amount, and Share PnL waits for the collateral. The Market Close,
    Limit Close and TP/SL dialogs write a HIP-3 position's PnL in its collateral token and its prices without a
    dollar sign, and the TP/SL dialog's estimated take-profit and stop-loss PnL and Risk/Reward amounts use the
    same collateral (a bare number while it is unknown). The button that switches the dialog's return fields
    between percent and an amount names that collateral too (`USDT`, not the protocol name `USDT0`); while the
    collateral is unknown it still reads `USDC`. The isolated-margin dialog writes its current margin,
    liquidation price and amount unit in that DEX's collateral, which is what the transfer moves. The
    isolated-margin dialog and the Close All list name a HIP-3 market by its display name and deployer (for
    example `GOLD (xyz)`), and the TP/SL size row writes the size in the market's base symbol (`GOLD`) instead of
    the protocol coin (`xyz:GOLD`).
  - Position dialogs no longer present values from a positions snapshot that is not current. The isolated-margin
    dialog shows a neutral placeholder for its current margin, effective leverage and liquidation price while
    the snapshot is loading, failed, stale or another account's, when it no longer contains the position, and
    when the position has no liquidation price, and it keeps the draft. The TP/SL dialog does the same for its
    entry price, liquidation price and unrealized PnL while the snapshot is failed, stale or refreshing, while
    the wallet reconnects and while its open orders are not current; another account or a closed position
    replaces the form with a message, as before. Market Close and Limit Close show the placeholder for their
    entry price and estimated PnL while the position is loading, failed, stale, closed or has changed sides;
    their mark price is unchanged. The TP/SL dialog also waits for current open orders before it fills in an
    existing take-profit or stop-loss, so opening it on stale orders no longer ends in a false “Trading data
    changed” notice. While it has no form to show yet, its waiting placeholder stays marked as busy for screen
    readers for as long as open orders, the position or the wallet session are still awaited (a failed orders
    stream on its own is not marked as busy); a form that is already on screen stays as it is, with Confirm
    disabled, until current orders are back. A TP/SL dialog closed while it shows “No active positions.” keeps
    that message instead of switching to a loading state as it fades out. The phone card no longer shows “no
    TP/SL” while open orders are loading, stale or failed, and the phone Positions tab no longer marks itself
    busy when its data has failed or is stale.
  - Position values no longer round with guessed decimals while a market's details are missing: the desktop row
    and the phone card show the exchange's exact size and its prices with up to eight decimals. The PnL share
    card writes prices with the same digits as the row.
  - Position dialogs left open when you leave the Trade or Portfolio page no longer reappear on their own when
    you come back or block new dialogs. A confirmed Market Close, Close All or Reverse that had not reached the
    exchange yet is cancelled and reported as failed, an order already sent keeps its result, and a confirmed
    Limit Close, TP/SL or isolated-margin change still finishes on the data the dialog last showed.
  - Switching to another account or network closes an unconfirmed Close All, Limit Close, Reverse or Market Close
    confirmation instead of hiding it, so it no longer reopens without a click when you switch back; a confirmed one
    is not closed: if it had not reached the exchange yet, its own account check stops it and its notification says
    so, and one already sent reports its result. While the wallet reconnects, Close All, Market Close and Limit Close
    stay open with their controls disabled and no message; Market Close and Limit Close no longer say “This position
    is no longer open.” and keep what you entered (the close size, and Limit Close's price) when the same account
    returns. A Close All, Reverse, TP/SL or isolated-margin request that is still running is no longer interrupted
    when the same dialog is opened from another account or network after a switch; that open does nothing until the
    request has finished. A TP/SL update you confirmed no longer reopens when the account changes or the position
    closes during submission, and the PnL share card no longer reopens with another account's data.
  - The Reverse confirmation says when the position was closed, changed sides, or changed size or margin mode
    while it was open, and disables its confirm button while the position differs from what you confirmed; it is
    also disabled while positions are loading, stale or failed to load, or while markets are loading or failed to
    load.
  - Clicking Market Close while another Market Close is still in progress shows a short notice instead of doing
    nothing, and the “closing” state shows only for the account and network that started the close. A Market
    Close running in the background no longer stops Deposit, Settings, Swap, Send, Transfer, Link mobile device or
    the command menu from opening, and switching to a third-party (HIP-3) market you have not accepted during
    that time shows the market's disclaimer at once instead of after the close finishes.
  - Screen readers hear the market in every desktop position action and the phone TP/SL entry (for example
    “Limit Close BTC”, “Edit TP/SL for BTC”, and “Market Close CXMT (xyz)” for a HIP-3 market, so two deployers'
    positions on the same base have different names), the desktop market cell is the row header, the market
    button carries the direction and leverage, the Mark Price, PnL, Liquidation Price and Funding headers read
    their help text, the phone card explains a disabled Share PnL and a region-blocked Reverse, and the scrolling
    table is a region named “Positions” while it overflows, also when positions open or close without the panel
    changing size. A desktop account table that has keyboard focus shows its focus ring inside the panel; the
    ring used to be cut off by the panel edge. Each position button's visible label is part of its name in every
    interface language (Chinese now writes 反手 throughout the Reverse flow and 止盈止损 in the phone TP/SL names;
    the French, Spanish and Arabic market buttons say their own long and short words; Russian, Hindi, Indonesian
    and Portuguese names were adjusted).
  - After you confirm Market Close, keyboard focus returns to the row's Market Close button on both surfaces
    instead of being lost; while the row closes, its Limit, Market and Reverse buttons on desktop and its Market
    Close button on the phone stay focusable but inactive.
  - In Arabic, position values stay in one piece on both surfaces and in the share card, as do the Funding tab's
    payments, the amounts and prices in the isolated-margin and TP/SL dialogs, and the estimated profit, loss
    and Risk/Reward amounts of the TP/SL fields in the TP/SL dialog and the order form, and each desktop column
    lines up with its header. Arabic order, trade and position counts use the dual and the other plural forms
    the count needs, and Hindi writes margin, long, short and the close buttons in Devanagari.
  - The phone cards respond to a press on every control, Limit Close, Market Close and Reverse have 44px tap targets,
    and `PNL (ROE %)` is translated as one phrase. Phone position filters stay set when switching account tabs or
    between Markets and Trade and while the wallet reconnects to the same account, expanded position cards stay open
    through such a reconnect, and an open PnL share card no longer restarts when the positions list reloads, goes
    stale or fails to load. The phone filter row is no longer rebuilt when the list empties, reloads or fills again,
    so its scroll position is kept, and keyboard focus stays on a filter while the list empties or fills again (the
    filters are disabled while the list reloads, as before). The desktop PnL percentage mode is kept when switching
    account tabs.
  - The isolated-margin target-leverage hint is one translatable sentence.
- Link mobile device offers the QR only after Hyperliquid answers the Mobile Agent approval with its documented
  acknowledgement (`{"status":"ok","response":{"type":"default"}}`). The pinned SDK also resolves other answers,
  including `{}`, as success; such an answer now shows that the request status could not be confirmed, offers no QR
  and lets the user approve again.
- Disconnecting in one tab no longer lets another tab's session-only trading key (`Stay Connected` off) come back
  after the same wallet logs in again. Each verified disconnect retires the session-only keys that other tabs of this
  browser still hold for that owner, so the next connection there approves a new Agent; `Stay Connected` keys,
  which every tab shares, behave as before.
- A staking request signed by a wallet other than the account's owner no longer blocks new Vault and Staking actions.
  The request was discarded before it was sent, yet the Staking page reported its outcome as unknown and kept the
  `Pending funds operation` notice: unless matching history and balance changes turned up, Vault and Staking
  submissions for that account on that network stayed blocked until the user chose `Clear record`. It now reports
  `Request not submitted` and clears the record, as it already did when the start deadline passed or the session was
  replaced just before sending. If clearing the record itself fails, the notice stays and `Clear record` still works.
- A staking request whose failed response reads like a wallet rejection (a gateway error page saying "User
  rejected", for example) is no longer reported as rejected in the wallet. The request had already been sent, so the
  Staking page now checks history and balances read-only, as it does after any other transport failure: it reports
  success when they match and otherwise ends unknown and keeps the `Pending funds operation` notice, instead of
  clearing it and allowing a second submission.
- On the phone, an order or TWAP you have already confirmed is no longer dropped when you switch to Markets or
  Account before it is sent. The order form stays behind the other tab, so the final check before sending no longer
  treats the switch as a closed form, and the notification no longer says the order's market does not match. If the
  form really closes first (for example because the market changed), the order is not sent and the notification says
  so in every interface language.
- The mobile trade header shows `0` until a valid quote arrives. Order book placeholders align with live
  prices and sizes, and the grouping selector waits for available options. Open order and TWAP counts
  wait for their own first snapshots.
- Mobile margin and leverage controls show confirmed account settings and keep an open draft while account
  data refreshes or resubscribes; a wallet reconnect still discards it. While the first trading
  authorization check loads, the mobile order button keeps the selected direction; afterwards Enable
  Trading stays available as on desktop, including while a check refreshes or has failed.
- Mobile order receipts appear in a lane below the header that moves the page down instead of covering it,
  including on a scrolled dashboard page. The lane does not resize while a pointer is pressed outside the
  price chart, or between a tap and its click, so a press lands on the control where it started. (Superseded on
  2026-12-05: receipts now float over the header and the lane is gone; see Changed above.) A verified
  single-position market close shows its filled quantity inline. Timed notifications keep their remaining
  reading time while covered, in the background, or focused with the keyboard.
- The page scrolls again when the pointer rests on an order notification whose text fits. The notification's text
  areas kept the mouse wheel to themselves even when they had nothing to scroll; they now do so only while their
  content overflows.
- On desktop the page scrolls again while the pointer is over the order form. In Chrome 144 and later a scroll
  that started there did nothing unless the form itself had something to scroll. A form that is taller than its
  panel still scrolls inside the panel first.
- The desktop order form shows the selected advanced order type and the margin, leverage and account cards in
  full in every interface language at 1440 and 1100px. The three order-type tabs and the three cards stay equal
  unless one label needs more room, the take-profit types use the same short names as the phone (`TP Market`,
  `TP Limit`; French, Vietnamese and Arabic now shorten them too), and the full name stays in the menu and the tab's
  title. The active tab's underline no longer slides between tabs.
- The phone order form shows the whole order-type name in every interface language at 320, 375 and 390px
  wide; it used to cut off `Stop Market` and both take-profit types even in English. The name now takes the
  room left by the margin and leverage buttons and wraps onto a second line when needed; the two take-profit
  types read `TP Market` / `TP Limit` on that button (and the matching short form in Spanish, Portuguese,
  Russian, Indonesian and Hindi), while the menu and every other screen keep the full names.
- The Portfolio page's fee-market, period and account-scope selects no longer cut off their value in French,
  Russian, Japanese, Spanish, Portuguese, Turkish, Vietnamese or Indonesian (and the account scope in English at
  medium desktop widths); summary amounts no longer break in the middle of the number; in Arabic the
  performance chart's date labels stay inside the chart. On phones the fee card's market select moves
  under the card's title when the two do not fit side by side, so it stays inside the card and the page
  does not scroll sideways on a 320px phone; desktop widths keep both on one row.
- Send no longer accepts a HyperCore system address as its destination (`0x2222…2222` for HYPE, or
  `0x2000…` followed by a token index, in any letter case). Those addresses move tokens to HyperEVM, and
  Hyperliquid's guide says assets other than HYPE sent to `0x2222…` are lost; Send only moves funds
  between Hyperliquid accounts. The destination field explains why and Send stays disabled from the
  Perps, Spot and unified Trading accounts, and the last check before signing refuses such a destination
  and reports that nothing was sent. The official terminal still lets a token go to its own system
  address from its Send dialog; this terminal has no HyperEVM transfer dialog yet, so it refuses that
  case too. Withdrawals, which go to another chain, are unchanged.
- An external-wallet CCTP deposit that ends the deposit dialog in "Deposit status unknown" keeps one
  notification: when the deposit is later verified, failed or settled as unknown, that result replaces
  the unknown notice in place instead of appearing next to it. A notice that was dismissed is not shown
  again until the result changes.
- Spot Swap no longer signs a price past the 1% slippage tolerance. The protection price used to be
  rounded to the market's tick only when the order was built, so a buy could round up (for example
  0.0005151 to 0.00052) and spend more than the quote checked against the balance; it is now rounded
  toward the user (down for a buy, up for a sell) before the quote is computed, the same price sizes
  the depth, the maximum spend and the order, and the last check before signing refuses an order
  whose maximum spend (price times size for a buy, the size for a sell) exceeds the confirmed maximum
  or the balance of the token it spends.
- A Vault deposit or withdrawal is reconciled against the whole ledger window, not only its first
  page: on a busy account the new transfer could sit on the second page, so the result stayed
  unconfirmed even after the Vault changed. The window is read to its end however many entries the
  exchange puts on a page. A ledger that cannot be read completely now stops the
  request before signing and keeps the pending record after signing. A record saved by an earlier
  version is no longer confirmed automatically, because its baseline holds only the first page; it
  stays pending until it is checked and cleared by hand.
- While a Vault deposit or withdrawal runs its checks after Confirm, Close and Back now work at once
  until the request's pending record is saved, the last step before signing: they cancel the checks,
  including the ledger read they started, where they used to do nothing until the checks ended. The
  checks also stop 15 seconds after the click, the limit that already applied to the signature, and
  the review then says that nothing was signed or sent instead of waiting for a slow, rate-limited or
  offline read.
- Close All and other multi-order confirmations no longer let an older order status replace a newer
  one: a late reply that said an order was still open could undo its confirmed fill and leave the
  whole batch unconfirmed. A final status never goes back to open, reports carrying an exchange
  status time are ordered by it, and a repeated status still moves that time forward.
- The funding chart and the deposits and withdrawals list now share the per-minute history budget
  with the exports, and that budget reserves a request's weight when it lets it through and releases
  it only for that request, so reads that start together can no longer pass one check and exceed it.
- Reconnects of the shared WebSocket now count against the same per-minute connection budget as the
  order-book connections. A recovery still starts at once while there is room; a tab whose network
  kept dropping could otherwise open more new connections a minute than Hyperliquid allows.
- On a 320px phone in Russian or Turkish, the Start Price and End Price fields of a Scale order no
  longer shrink to a few pixels next to their long labels: the input keeps at least 48px and the
  label ends with an ellipsis, with its full name in a tooltip.
- An external-wallet CCTP deposit that was sped up in the wallet while the deposit dialog stayed open
  reports "Deposit submitted to Hyperliquid" once the dialog closes. When the dialog's own wait for the
  original transaction timed out after the replacement had already been verified, it used to show
  "Deposit status unknown" and delete the tracked deposit, so the verified result never followed. The
  dialog now also finds the tracked deposit when the wallet returned the transaction hash in upper case.
- A scale order sized in USD no longer sends levels that cost more than the amount typed. When no
  whole-lot size splits into levels within that amount, the form says "Order value exceeds the amount
  entered" and blocks the order instead of sending the larger size; submission re-checks the signed
  levels against the amount, including when the confirmation is skipped.
- Switching the order size between the base token and USD now converts the exact quantity instead of
  a rounded number, so a very large quantity (past about 9 quadrillion units) can no longer come back
  one unit larger than the one entered.
- A scale order's start or end price that is not on the market's tick is now rejected in the form
  with a valid example inside the range, as limit prices already were, instead of being rounded past
  the range or to a different price than the confirmation showed.
- A position TP/SL limit (execution) price that is not on the market's tick is now rejected with a
  valid example instead of being rounded to a worse price when sent; nothing is cancelled or placed
  while it is off the tick.
- A CCTP deposit whose wallet never returned a transaction hash keeps blocking another deposit until
  Arbitrum shows that its authorization can no longer execute. The block used to lift when the
  device clock passed the authorization's expiry, so a device whose clock ran ahead of the chain
  could sign a second deposit while the first could still go through.
- Adding a take profit to a position no longer cancels and re-places an existing market stop loss
  that another terminal created with a slightly different protection price.
- A TWAP is reported started, finished or terminated only by the TWAP id the exchange returned for
  it. A later ending in the history now wins over an earlier activation or a lagging active list,
  and a TWAP with the same settings started elsewhere is no longer claimed as this order; without a
  returned id the order is reported unconfirmed instead. An ending that arrives while the terminal
  waits for another tab is reported instead of "started".
- A TWAP termination whose result was unknown is no longer reported as Terminated, or as finished before it
  could be terminated, when the newest second of the TWAP's history lists two different endings and no later
  entry settles it; it then stays unconfirmed.
- An order modification whose request timed out is no longer reported as Modified when the original
  order simply filled down to the requested size. Modifications follow the order id the exchange
  returns, and a modification that filled at once is reported as filled, or as partially filled when
  the exchange reports less than the requested size. A modification is no longer called gone or
  changed from open orders received before its confirmation timed out, and cancelling the original
  order id no longer reports the replacement order as canceled while it is still open.
- Builder fee approval: two tabs of the same account no longer each ask the wallet to approve the same
  builder fee. Approvals for one network, account and builder now wait for each other, and the second
  re-reads the approved amount and signs nothing when it is already approved. Browsers without the Web
  Locks API cannot approve the builder fee, as they already cannot run funds actions. While one tab's
  approval is still open in the wallet, another tab says so instead of asking again; once that tab is
  closed, the next approval re-reads the approved amount and continues.
- API wallet authorization and removal report a request that never reached Hyperliquid as not sent. Terms not
  accepted, an account that may not trade, a legal check that timed out, was rate limited or ran offline, a
  signature from another account, a wallet that changed while it signed or a signing failure used to start eight
  verification reads and end with "may have succeeded"; parameters the SDK rejected before signing and the
  signing deadline used to show "Hyperliquid rejected the request". All of them now return the dialog to the
  review with the reason, and the same key can be signed again. Only Hyperliquid's own rejection keeps the
  "Hyperliquid rejected the request" result, and a request that reached the network is verified even when its
  error reads like a rejection in the wallet.
- A reconnect of the same wallet while the session resolves no longer clears the API wallet dialog: the review,
  the one-time key and an approval waiting in the wallet stay. An approval the wallet answers after the session
  settles reaches its result; one it answers before is not sent and returns to the review. Confirm is disabled
  during the reconnect, and a preflight that finishes during it signs nothing. When a signed-in session loses its
  wallet without another account appearing, only a successful authorization whose key is not yet saved stays,
  until it is downloaded and confirmed; every other stage, including an approval already sent, is still cleared.
  Another account, another network, an Agent-only session or signing out clears the key at once.
- API wallet verification reads no longer pause while offline. Each read before and after signing asks
  Hyperliquid directly and stops after ten seconds, so an authorization or removal always reaches its result or
  "status unknown".
- A trading connection, Enable, API wallet authorization or removal, or Link mobile device confirmed while offline
  now fails at once with the existing message. If the connection came back within a few seconds, the old
  click could still open the wallet approval; you now confirm again once you are online.
- TWAP confirmation never reports success it cannot prove: a TWAP that was terminated is no longer shown
  as started when its history also lists the earlier start; a TWAP without a returned ID stays unconfirmed
  once its two-minute window has passed instead of being matched to a later TWAP with the same
  parameters; and a full or failing browser storage no longer loops the page or confirms one TWAP twice.
- TWAP: while confirming a new TWAP waits for another tab to release the market's order lock, the
  two-minute confirmation limit still applies, so the notification turns to unconfirmed instead of
  staying on confirming. Another tab of the same account and network can take over and confirm a TWAP
  whose exchange ID was saved; without that ID the notification becomes unconfirmed at the deadline, or on
  the first check after a request that was still being sent returns.
- TWAP: a later TWAP with the same market, side, size and duration no longer marks an earlier TWAP whose
  result was unknown as created. When the exchange returns the TWAP's ID it is kept and used to confirm
  that exact TWAP, also after a reload once the ID was saved before the page closed. Without an ID the
  TWAP is not matched by its parameters, not even on the page that submitted it, and stays unconfirmed.
- Open Orders on desktop and phones: while the market catalog is loading, unavailable, paused or not yet
  able to say that the order's market is missing, the edit buttons are disabled instead of answering
  "Market metadata changed". That message now appears only when the catalog can confirm that the
  market is gone; an order whose market is already in a partly loaded catalog can be edited.
- Desktop Open Orders: `Cancel selected` is disabled while another cancellation is still pending, as
  `Cancel all` already was. It used to stay enabled and a click did nothing.
- Offline start after a release on a nearly full device: when storing the new page shell ran out of space,
  the service worker emptied its asset cache and then recorded the new startup scripts as cached without
  fetching them, so a later offline start could load the new shell without its entry script. It now fetches
  and checks them first, and keeps trying on later visits until they are stored, also after a restart of the
  service worker. When even the retried shell does not fit, the previous shell's assets are fetched back so
  the shell left in the cache can still start offline.
- Market Close and Reverse on a position whose market has a running TWAP now say that a TWAP is
  active, as Close All already did, instead of "Another order for this market is still being
  confirmed.", which suggested that waiting would help. Nothing is sent in either case.
- On a phone, a position card's PnL and return no longer break in the middle of a number: they have
  their own row under the market and size, with the share button at its end.
- Exporting a long funding, trade, TWAP fill or deposit and withdrawal history, or opening the
  funding history page of a large account, no longer uses up the per-IP request budget that orders
  and cancels share: within a tab these downloads now pace themselves together, leaving part of
  that budget free, and can take a few minutes for a large history.
- In the desktop account panel, the position actions (Limit, Market, Reverse) and the order
  history's time, price, status and update time have room for their longest translations, so
  Vietnamese, French, Turkish, Spanish, Portuguese, Japanese and Traditional Chinese text no longer
  runs into the next column. The order history keeps fitting a 1440px window without scrolling
  sideways.
- The desktop order book and Recent Trades column headings no longer cut off a unit of up to four letters
  (such as USDC or HYPE) at the default 1421px layout. Spanish, Indonesian, Turkish, Russian and Arabic use a short form in these columns
  only (`Tam.`, `Ukr.`, `Mik.` / `Top.`, `Разм.`, `إجمالي`), and other screens keep the full word. Two
  cases were still cut when measured with the earlier interface font (Inter). Vietnamese `Lượng` in the
  order book size column, with USDC as the unit, was less than 1.7px short at panel widths above 261px
  and up to 266px. Arabic `إجمالي` in the order book total column, with USDC as the unit, was cut on
  Linux at the default 1421px layout, because the interface fonts have no Arabic letters and the Linux
  system font draws them wider than macOS does. Since the terminal moved to IBM Plex Sans, both fit at
  the widths the browser test samples (261.5, 262 and 263px) on macOS and on Linux. When you narrow the panel to 261px or less, the
  headings drop the unit and keep the whole word, instead of cutting it off. Before, the unit was only
  dropped at 239px or less. Symbols longer than four letters still shorten after the full word.
- The Circle deposit limits, the referral code volume threshold and the leaderboard exclusion rule
  now follow the number-format setting (for example `10.000.000 USDC` or `10 000 000 USDC`), in the
  deposit form, in its error messages and notifications, and on the Referrals and Leaderboard pages.
  In Arabic a limit grouped with spaces keeps its digits in reading order.
- In Arabic, every desktop trading panel is visible again: the grid panels used to start from the
  right edge and were pushed off the screen.
- A TWAP order with a trigger price is no longer sent when the mark price crossed the trigger
  between your confirmation and the submission: nothing is signed and the notification asks you to
  review the order and submit it again. A trigger, max or min price field that holds something that
  is not a price (such as a lone `.`) is now marked as invalid, instead of the order being placed
  without that condition.
- The TWAP sub-tabs in the account panel use the same tabs as the rest of the panel (arrow keys,
  right-to-left order) and the phone's second account row no longer scrolls up and down.
- "Reload terminal" on the route error screen reloads the page. It used to retry inside the page,
  where a page whose code had failed to download threw the same remembered error again at once.
- TWAP and bridge durations longer than a day keep their minutes, and their units follow the
  interface language.
- The Chinese confirmation for cancelling one order now says the position may no longer be
  protected, not that it will not be.
- The market selector stays busy, instead of offering Retry, while the Traditional Finance and
  Pre-launch lists are still loading, and its Retry reloads whatever failed. A market removed from
  Favorites no longer comes back as the highlighted entry when another tab adds it again.
- Dialog close buttons and several shared controls are placed and announced correctly in
  right-to-left languages, and the light theme's buy and sell fills have enough contrast for their
  labels.
- The price of a market trigger order (desktop and phone open orders) and of a position reversal now
  reads as the market order type in every language, as in the order form: Japanese shows 成行 instead of
  市場 (market), Korean 시장가 instead of 마켓, Traditional Chinese 市價 instead of 市場. English is
  unchanged.
- Market search (token selector and command menu), the Vault name search, the Funding Comparison market
  search and the Leaderboard name search ignore case and accents the same way for names and what you
  type: a Turkish `İNİT` or `ınıt` finds INIT, `istanbul` finds a Vault or trader named İstanbul and
  `dong` finds Đồng. In a Turkish browser, typing `INIT` now finds INIT on the Leaderboard as well.
  Addresses are still matched as before.
- Spanish and French no longer rewrite the numbers fixed in a few messages (the Circle deposit limits,
  the referral code volume threshold and the leaderboard exclusion rule) in their own separators: they
  show the same digits as every other language, such as 10,000,000 USDC.
- Deposit, Transfer, Send and Swap no longer reset what you typed when the wallet reconnects for a
  moment, on every page including those that check the terms of use (Trade, Portfolio, Vaults and the
  history pages): while the wallet session is being resolved (at most 10 seconds) the dialog stays
  mounted, and it starts over if the session settles on another account, session mode or wallet
  kind, settles without its wallet, is confirmed signed out or is still unresolved after 10 seconds,
  if the wallet is seen connected to another address (also while the session is still being
  resolved, once it had settled on an account), or if the network is switched. A wallet that reports
  a disconnect while you stay signed in is not a reconnect: the dialog still starts over then, as
  before. The Deposit dialog shows a quiet busy area instead of "Wallet not connected" while the
  session is being resolved; the Bridge tab's own selections are still lost then.
- A transfer, send or withdrawal that was already on its way when the wallet reconnected to the same
  account now reports its result and closes the dialog, instead of leaving the form open and ready to
  be sent again, also when the withdrawal route changes while it is on its way; if the account mode
  changes after it was sent, its result may still go unreported, as before. A deposit you have just
  submitted keeps its progress screen while the wallet reconnects; the forwarding screen of an
  earlier deposit, reopened from its saved record, can still disappear meanwhile. When Deposit, Send
  or Transfer is opened again while a withdrawal, send or transfer is on its way, that result is still
  notified and also closes the dialog opened again, so what you typed there is lost. A
  withdrawal's result is notified only while the Deposit dialog that sent it stays mounted: if Deposit
  is opened again while a reconnect is holding the terms-of-use check, the earlier dialog can be
  unmounted and that result then goes unnotified (a known gap). A withdrawal whose route was refreshed
  while it waited, and that was then stopped before it was sent (the terms-of-use recheck refused or
  could not verify the account, the funds lock was unavailable or not acquired in time, a check before
  sending failed or timed out, or the request was dropped or too late to start), no longer shows an
  error or closes the dialog: what you typed stays; without such a refresh it still reports the
  failure and closes, as before. A swap submitted just before a
  reconnect no longer leaves an invisible dialog that blocked opening Swap and the command menu, and
  opening Swap again while an earlier swap is still being sent shows the new form once that swap has
  finished. A swap that was still waiting its turn when the wallet reconnected to the same account is
  not sent; its notification reports it as failed and you can swap again. A check that was still running before a send, deposit or withdrawal is
  cancelled when the wallet starts reconnecting, without asking the wallet to sign; what you typed
  stays, and you can submit again once the wallet is back. The same holds for a request that was
  still waiting its turn when the reconnect cancelled it, and for a withdrawal that a reconnect held
  up until it was too late to start. On pages that check the terms of use, when
  the reconnect interrupts the terms-of-use check, only the dialog that was already open stays on
  screen; a dialog opened meanwhile appears once the reconnect is over, unless the command menu is
  opened in its place. A
  transfer or send that was stopped before it was sent because the account mode or the session
  changed after you clicked no longer shows an error or closes the dialog when the dialog had already
  seen the change, whichever of the dialog's own checks before sending stopped it, including the
  send's last check of the destination (activation fee changed, sanctioned or unavailable); when
  only the dialog's own check notices the new account mode, it may still show the error.
- The wallet is no longer asked to sign a Hyperliquid request, a deposit or an Agent approval after
  the wallet session changed since you clicked (ADR 0058). For Hyperliquid requests signed by an
  external wallet or an Agent key, a signature that comes back while the wallet is only reconnecting
  to the same account is still sent, as on the official terminal; one that comes back after the
  session settled on another account is dropped and reported as not sent. Approving an API wallet or
  linking a phone no longer opens the wallet prompt after another tab ended or replaced that pending
  approval, or once its 15-second start limit has passed while it waited for that check. Every
  wallet request of a manual deposit, including the switch to Arbitrum and adding the network, goes
  through the same check. After you sign the deposit authorization, the deposit waits once, up to 30
  seconds, for the wallet to be back on the same account, then checks the route, Circle fee, balances
  and terms of use again before it asks for the transaction (external wallet) or hands it to the email
  wallet's sponsored sender. If the wallet comes back on another account or the dialog is closed, the
  deposit stops without a message; if the dialog stays open and the wallet is not back within 30
  seconds, it shows "Wallet not connected" and nothing is sent (on most pages the dialog starts over
  for the disconnected wallet first, and the deposit then stops without a message); if the wallet
  drops out again after that wait, the deposit stops without sending, and a check that failed
  meanwhile is shown as usual. Once the email wallet's sponsored sender has the deposit, switching
  accounts no longer stops it; it deposits your own signed USDC into your own account, and its result
  is shown only to that account, once it is the active one again, never in the other account's view. An
  external-wallet deposit whose wallet gave an unclear answer to the transaction is never sent a
  second time and keeps its unknown status, and one that never reached the wallet's transaction
  prompt is reported as a plain failure instead of an unknown status.
- A late result of a send from one account no longer clears or replaces the retry draft saved by
  another account: each network and account keeps its own retry draft until the page reloads.
- The API wallet page no longer shows a red warning block or "Loading…", "Refreshing…" and
  "Unavailable" for its list. A first read that is still waiting, also while offline, shows a blank
  busy area; a failed first read offers a neutral Retry; a failed refresh, including one that answers
  malformed data, keeps the last valid list received since the page started reading, for the same
  network and account, with management disabled and a Retry below it. A wallet that is not the
  account's master wallet sees the list the same way and is no longer told "No API wallets
  authorized" before the list has loaded.
- Transfer, Send and the phone's Account type tab no longer submit from a dialog that is closing:
  during the exit animation their confirm controls are disabled and their handlers do nothing.
- Phone trade, order and funding history cards name spot and HIP-3 markets as the official terminal
  does (`HYPE/USDC`, `TSLA`) instead of the protocol coin (`@107`, `xyz:TSLA`); tapping a card still
  opens the same market.
- The Time In Force tooltip and order-form validation messages follow a language switch instead of
  keeping the previous language.
- The desktop account panel keeps Deposit, Withdraw and Perps / Spot in place and disabled while the
  region check is still running, instead of replacing them with a regional sentence; Bridge is
  disabled meanwhile. Deposit buttons on the account toolbar, Balances tab, top bar and Portfolio
  keep the name Deposit while data or the region is still being resolved; only a confirmed
  restriction shows "Deposit unavailable" and its reason. The positions toolbar's Withdraw is
  disabled from its availability, not from whether an explanation exists. While the account mode is
  still loading, disabled funds buttons tell screen readers that it is loading instead of asking for
  a mode to be selected.
- Phone trade history cards on the Trade History page show the fill's type, fee and explorer link,
  and history, Vault, API wallet and leaderboard cards wrap long values instead of cutting them off.
- Corners that were silently square (footer links and shortcut key, Settings copy control, markdown
  link focus ring, Swap token panels) now use the defined radius scale, and dialog notices that used
  faded strong borders use the weak notice border.
- The phone order book's size-unit menu is no longer shown on the Trades view, where sizes are always
  in the base asset; the desktop Trades tab no longer flashes every row after a market switch; the
  phone order form never shows TP/SL fields for a market without TP/SL; a second trading-approval
  error is no longer cleared early by the first one's timer.

- Website Live market view: a one-sided best bid/offer keeps the quote withdrawn when an order-book
  snapshot from the same block arrives after it; only a newer snapshot or bbo restores it. The 02
  market section keeps its static content instead of failing when its inline market list is unreadable.
- Release and setup scripts: `deploy.mjs sync` sends at most 500 files per upload command, as
  `reupload` already did; `reupload` refuses file names with AWS CLI wildcard characters; `aliases`
  removes its temporary distribution config even when the update fails, and stops without removing a
  file of the same name that it did not create; `pnpm chart:fetch` moves the
  installed chart library aside instead of deleting it before the swap, restores it if the swap fails,
  and recovers it on the next run after an interruption.
- An external-wallet deposit whose wallet returned no transaction hash (for example after a
  disconnect) now blocks another deposit signature for the same account and network, across
  reloads and tabs, until the wallet's earlier authorization is shown to be used or has expired
  (about one hour; since 2026-12-01 the expiry is read from Arbitrum, so the block lasts while
  Arbitrum cannot be reached). A rejection in the wallet still allows an immediate retry.
- A deposit that the wallet sped up is now followed through the transaction that actually used the
  authorization, and one that was cancelled or dropped is settled once its authorization expires,
  instead of waiting on the original hash for up to 30 days.
- Following a sped-up deposit no longer asks Arbitrum for every block since the deposit in one
  request: it searches in 2,000-block steps and stops at the authorization's expiry, waits while the
  network's node has not reached the deposit's block yet, and remembers the transaction it found so
  later checks look only at that transaction. When Arbitrum shows that an authorization expired
  unused, the next deposit is no longer blocked until this device's own clock passes the expiry.
- When Arbitrum shows that a deposit's authorization was used but no complete search finds the
  transaction that used it, the deposit is reported as status unknown about ten minutes after the
  authorization's expiry and stops blocking the next deposit, instead of blocking it for up to 30
  days. Failed or timed-out searches never count toward that conclusion.
- A tracked deposit that ends as status unknown or as failed while the Deposit dialog is open now
  stays on screen in the dialog with the transaction link until you close it, instead of the dialog
  silently returning to an unlocked deposit form. A result the dialog did not show is still announced
  once the dialog closes, even if a later deposit is being tracked by then.
- A deposit whose checks finish more than 15 seconds after the click now says that the checks took
  too long and nothing was signed or sent, instead of reporting the deposit route as unverifiable.
- After switching account or network, a pending check of the previous one's deposit authorization no
  longer restarts the automatic email-wallet deposit of the current one.
- Send asks Hyperliquid about the destination again right before signing and sends nothing when the
  destination became sanctioned, the activation fee changed, or a loss warning the user did not see
  now applies; a destination check answer without the full documented shape sends nothing.
- Send and email-wallet withdrawals refuse the zero address as a destination.
- A send, transfer or withdrawal that the exchange answers without its documented acknowledgement
  is reported as status unknown instead of as a success.
- A deposit no longer holds the funds lock indefinitely while its regional check waits for the
  network: it stops after 15 seconds and signs nothing.
- An automatic email-wallet deposit whose own submission ended without a hash now starts again once
  its authorization has expired, instead of waiting for a balance change or a reload.
- The withdrawal minimum is rounded up to an amount the two-decimal field accepts, Max shows the
  exact amount it fills, and the Send and Transfer notifications show the exact amount sent.
- While this terminal cannot verify your region, or your region is restricted, creating an API wallet,
  linking a mobile device and editing an open order that is not reduce-only are refused before anything
  is signed, as placing a new order already was. Removing an API wallet, cancelling orders and editing
  reduce-only orders stay available.
- Order confirmation, market-order max slippage and transaction delay protection are now stored on their own, so a
  tab running an older version, an unrelated settings change in another tab or a settings record from a newer
  version can no longer turn them back off or widen them. Other open tabs follow a stricter choice at once; a looser
  choice applies to the tab where you made it and to tabs opened afterwards (ADR 0057).
- When the browser's storage is full or read-only, opening the terminal keeps your stricter order
  confirmation, max slippage and delay protection choices instead of resetting them to the defaults,
  storage that cannot be read starts from the strictest values, and changing a setting no longer
  raises an error. Clearing site data in another tab now tightens these protections in open tabs to
  what a new tab would start with (ADR 0057). A damaged settings or market record that the storage
  refuses to delete no longer makes the terminal skip these protections at startup (it no longer
  falls back to the default 2.5% slippage) or makes favorites fail to save.
- Favorites and selected markets stored by a newer version of the terminal are no longer erased or
  overwritten when an older version is opened; changes made there stay in that tab.
- The desktop Funding tab no longer shows a "Funding shown" total of $0.00 while an empty funding
  snapshot is stale, offline or failed; the phone trade history no longer announces "0 trades" to
  screen readers while a filter search is loading or failed, and the three phone history tabs reset
  their filters when you switch between Mainnet and Testnet.
- On phones, the isolated margin button of a position now reads its margin amount to screen readers.
- The estimated liquidation price of a cross reduce-only draft deducts the trading fee only for the
  size that would fill, so a same-side reduce-only draft no longer moves it.
- CSV exports also neutralize a formula character that follows leading spaces.
- Trading links with dots in market names open correctly when visited directly or refreshed.
- Once the terminal has read the exchange's clock, the counter that numbers each signed action follows
  that clock instead of the device's, so a device whose clock is wrong by more than a day can still
  trade instead of having every action refused.
- An order with TP/SL whose main order the exchange rejected, while it marked the TP/SL orders as
  waiting, is no longer reported as partially accepted: the notice stays at confirming while the
  terminal looks the three orders up, then shows what the lookup found, or that the result is
  unconfirmed after two minutes.
- Screen readers now hear the size unit with the order size, the available balance as the name of the
  Max button (its `Use max …` text is now a description), the TP/SL prices and the margin of each
  position, the visible PNL column name instead of the toggle hint, "Near liquidation" next to a
  liquidation price close to the mark price, the reason a trigger or limit price or a Send or Transfer
  amount is invalid, and a failed Enable Trading as an alert. In Arabic, the arrow in the reverse
  confirmation points towards the new direction.
- Funding totals on the desktop and phone Funding tabs are shown per collateral instead of adding USDC
  and other collaterals together.
- Closed PNL of a fill in a market not quoted in USDC is shown in the market's quote token instead of as
  dollars, and the TWAP fill tables label their PNL with that quote token instead of the fee token.
- History CSV exports: the funding Size keeps every decimal the exchange sent, Payment Token is the
  token's protocol name (for example `USDT0`), the funding history page and the phone Funding tab export
  the rows their filters select, and a text cell that a spreadsheet would read as a formula gets a
  leading quote, while protocol numbers and spot market names such as `@107` are written as sent. The
  TWAP fill export warns about its 10,000-fill limit only when fills were actually left out.
- The portfolio chart's one-day view shows the time with the date of the point under the pointer, and
  its latest value ignores malformed history points.
- "No recent reward claims." and Earn's "No earn actions yet" appear only while the device is online,
  the ledger stream is live and current and no refresh is running; after a failed refresh Earn no longer
  says it has no actions.
- On desktop, "No TWAP history found.", "No TWAP fills found.", the order history's "No orders match
  these filters." with its order count, and "No orders" on an order book side appear only from current
  data; otherwise the area stays blank.
- A Vault deposit or withdrawal checks the Vault, your balances and account mode again once it holds the
  funds lock, so a change made in another tab just before is caught before anything is signed.
- Earn withdraws everything including interest only when the reserve's liquidity and, for a collateral,
  your borrowing capacity cover the whole supply, compared exactly instead of after rounding; otherwise
  it sends the exact amount.
- The Vault withdrawal limit shows the amount Max fills, rounded down (for example $9.999999 instead of
  $10.00), and a Vault with a very small APR shows it instead of `--`.
- Staking: a verification that finishes after you switched account no longer reports to the new account,
  an open staking dialog closes when the account or network changes, and a very small HYPE balance is
  read correctly.
- A referral request whose outcome has to be checked is checked for the account that made it, also after
  you switched account, and is reported on that account's task. A `/join` link whose code the referral
  form could not apply (spaces, symbols, letters outside A–Z) is refused. A leaderboard trader with a
  blank display name shows the address. The API wallet page rechecks a request with an unknown result
  also while its actions are unavailable, and stops once you leave the page.
- Website: the Live market view clears its numbers at once when the book loses a side, and follows the
  order book when the best bid or offer has moved without a new `bbo` frame; Live activity sums every
  venue whose markets the page shows; the 404 page's terminal link carries the campaign parameters and
  the risk sentence.

### Changed

- An order, order change or funds action is no longer signed more than 15 seconds after it reaches
  the trading request queue: it fails with a notice that nothing was signed or sent, and you can submit it again. Before, if
  the access check before signing hit a network error and you switched away from the page, the action
  could be sent when you came back, minutes or hours later. The time your own wallet takes to show and
  confirm a signature request is not counted. With the existing 15-second expiry turned on (the
  default), an order reaches the exchange within about 30 seconds of entering that queue or not at
  all (about 45 seconds from your click when trading had to be enabled first or a dialog ran its
  own checks before queueing; a TP/SL replacement follows its cancel, however long that took);
  withdrawals, transfers and approvals have no such expiry. When a resting limit order fills is not
  affected. Cancels are not limited this way, so a busy queue never leaves an order
  on the book that you asked to cancel.
- An action that reaches the trading request queue while offline now fails at once instead of
  waiting and being sent automatically when the connection returns.
- Dialogs that run their own checks before that point (staking, vaults, withdrawals and manual
  deposits, Send, referrals, TP/SL and the close dialogs) now count those checks from your click:
  when they finish more than 15 seconds later, for example because the connection dropped and came
  back, nothing is signed or sent and you are asked to try again. Once TP/SL has cancelled the old
  orders it still places the new ones, however long the cancel took; if the new ones are refused,
  the notice says that the old TP/SL was cancelled and the new one was not placed. A manual deposit
  from an external wallet is still confirmed in the wallet itself.
- After such a timeout, the next funds action can start at once instead of waiting about 10 seconds
  and reporting that another funds operation is in progress, also when the timeout falls during the
  checks just before signing.
- Enabling trading no longer asks for the builder-fee or Agent approval signature more than 15 seconds
  after you clicked, counting the status checks before them, for example after the connection dropped
  and came back; the request fails and you can click again. An Agent key saved for such an approval
  but never submitted is removed. The same limit applies to approving or removing an API wallet,
  to Link mobile device and to the approval a vault deposit asks for. When enabling trading from an
  external wallet needs two confirmations, the time you take in the wallet for the first is not
  counted against the second, and if the second still comes too late the message no longer claims
  that nothing was signed.
- When a confirm button showing Enable finishes enabling trading more than 15 seconds after your
  click, the order, swap, TP/SL, margin or leverage change is no longer sent automatically: trading
  is enabled and the button is ready, so you review the current values and confirm again.
- The mobile order summary follows the official terminal:
  - empty values read `N/A` in the value colour;
  - order value and margin required are written in the market's collateral, for example `84.20 USDC`;
  - the liquidation price is a plain price;
  - the estimated slippage reads `0%` before a size is entered;
  - the maximum slippage is no longer red;
  - the estimated fee row is gone.

  Tapping the slippage on desktop or mobile opens its own Adjust Max Slippage panel instead of the
  whole Settings dialog. The allowed range stays 0.1%–5%.
- A `dev` → `main` promotion no longer repeats the checks that `dev` already passed on the same tree
  ([ADR 0016](docs/adr/0016-dev-first-pull-requests-and-ci-tiers.md) D8). `Terminal Tests`, the
  browser regressions, `Production Builds` and `Website and Brand` each start with a
  `Promotion coverage` job. When the last pull request merged into `dev` that changed the workflow's
  inputs (its diff matches the workflow's `paths` filter, or the workflow ran for it) passed it on a
  merge that no later change to those inputs followed, the workflow's jobs are skipped and
  `Production Builds` builds only the pairing-on terminal; any doubt runs everything as before, and
  `Static Checks` always runs. A covered promotion is expected to take about 14 billed minutes
  instead of about 70; the coverage jobs' own cost has not been measured on GitHub yet.
- The order book and the order form share one size unit, as on the official terminal. The unit menu
  in the order book (on desktop in a new control row above the columns, opposite the price grouping;
  on mobile in the order book's chip row) switches the order form's size unit and converts the size
  already entered, and the separate "Order book in quote asset" setting is gone. Recent trades always
  show sizes in the base asset.
- Order book sizes and totals are shown in full (`11,780,616` instead of `11.8M`) and are no longer
  cut off, and the price grouping no longer gets truncated inside the desktop Price column header.
  Amounts in the quote asset are rounded to whole units like the official book; values below one keep
  their decimals. The compact book beside the mobile order form abbreviates a size only when the
  phone is too narrow to show it in full beside its price.
- The market selector (desktop and phone) prices markets like the trade header and the official
  terminal: price, 24h change and their sorts use the live mid price, falling back to the mark price
  only when a market has no mid, while open interest and market cap stay on the mark price. Prices
  show five significant figures within the market's decimal limit with trailing zeros, an unchanged
  price reads `+0.00%`, and a stale price shows the placeholder instead of an old value.
- Market statistics are no longer restored from a copy saved in the browser tab. Before the first live
  update the selector, favorites bar and other lists show their placeholders instead of values up to
  five minutes old, and returning from Referrals, Join or Leaderboard no longer mixes live prices with
  an old 24h reference price.
- Spot tokens and pairs use the official terminal's names (for example FARTCOIN, PENGU, 2Z, PEAR,
  PUMP-26, MONPRO), in the selector and in balances, fee columns, deposits and withdrawals and the
  Send dialog; CSV exports keep the exchange's names. PUMP, ANSEM, MON, MOG and SPYX against USDC now
  open instead of the not-found page, and `/trade/PEAR/USDC` opens the pair the official terminal
  calls PEAR. `/trade/0x<token ID>` addresses open their pair, a pair address with an unknown quote
  opens the pair against USDC, `@N` addresses switch to the pair's name, and an address that names no
  market opens the default market instead of the not-found page.
- The HIP-3 deployer notice for EntropyIO markets (the `io` deployer, such as the OpenAI and
  Anthropic pre-IPO markets) now links to EntropyIO's documentation, as it already did for the
  other listed deployers.
- Japan is no longer a restricted region. Visitors located in Japan can place orders, enable
  trading, deposit and withdraw like visitors from other unrestricted countries; access through a
  VPN or proxy is still blocked, and the countries and regions named in the Terms are unchanged
  (ADR 0042).
- A new account no longer has to choose an account type before it can be used. As on the official
  terminal, once a new account has funds, has accepted the terms and has not traded yet, the
  terminal sets it to Unified account by itself, without a prompt: an email account signs with its
  own wallet, an external wallet with its trading key, and nothing is signed unless the account is
  still in its initial state. Until the first deposit a new account looks like any empty account:
  the order button offers Deposit, Balances shows the deposit entry, and Account type shows Unified
  account selected with a note that it is set automatically after the first deposit; the mode can
  be changed there afterwards. Accounts that already have orders, a phone session that uses a
  desktop-approved key and accounts the exchange refuses keep the manual choice, where Unified
  account is now preselected (ADR 0041).
- The build version has moved from the footer to the Settings dialog: a new About section shows the
  release and short commit (for example `p30 · ff11eee5`, or `dev` in a local build), and clicking
  it copies the complete version with the full release ID. The footer keeps the
  connection status, the command-menu shortcut, the links and the clock, and shows the same
  build label only while market data is still loading and Settings cannot be opened.

- Every dialog now dims the page behind it the same way, following the official terminal: a phone
  sheet sits on a stronger navy-dark scrim without a border, and a desktop dialog keeps its thin
  border on a lighter scrim with a slight blur. Before, each dialog chose its own scrim and the
  Deposit, Withdraw, order confirmation and position dialogs on phones used a faint one, so in the
  dark theme they read as part of the page instead of a layer above it.
- Enable Trading with an external wallet now approves Hyperliquid's unnamed default API wallet,
  as the official terminal does, instead of a named `sairn` API wallet. A named wallet counted
  against the account's limit of named API wallets, which the exchange raises with trading volume
  and reported as three for the affected account, rejecting the approval with `Too many extra
  agents for cumulative volume traded. Current limit is 3` once other named wallets (for example
  the retired `gatu` wallet, a Link mobile device wallet or wallets from other apps) had filled it. The
  default wallet is shared with app.hyperliquid.xyz and any other app that uses it: establishing a
  connection on one of them replaces the key of the others, which then ask to connect again. Named
  wallets remain for the API Wallet page and Link mobile device, and that limit rejection is now
  translated with the reported limit. A browser that still holds a working `sairn` key keeps
  trading with it until it next needs a new connection. Previously approved `sairn` and `gatu`
  wallets stay on the account until they expire or you remove them on the API Wallet page
  (ADR 0038).
- The deposit dialog is tidier and no longer shows a scrollbar. The close and back buttons and the
  form's title stay in place while the content scrolls underneath on short screens, and nothing scrolls on common desktop
  and phone sizes. Asset and network sit on one row with their icons, the QR code carries the USDC
  mark in its centre, the address and its copy button share one field, and the email deposit form opens
  with the same USDC mark above its title as the wallet form. Withdraw, Bridge and the
  deposit status and switch-network screens use the same frame, and the phone sheet and the desktop dialog are built from the same components,
  with the paddings and corners each surface already had.

- Deposits follow the CCTP rules instead of the retired bridge's. The fixed 5 USDC minimum is gone:
  a deposit now has to be at least twice the current Circle fee (0.40 USDC while the fee is 0.20).
  The dialog shows that minimum once the fee is known, and an amount below it is marked on the
  amount field with the smallest amount that would be accepted. If the fee rises between
  the review and the click so that the amount no longer reaches the minimum, the dialog says the fee
  changed instead of reporting a routing problem. A Circle quote whose rate exceeds 10% of the amount
  is treated as unavailable, and no deposit is offered while it lasts. The notice under the deposit address no
  longer repeats a minimum; it says to send only native USDC on Arbitrum and that other assets or
  networks are not credited to the trading account. A new HyperCore account still pays Hyperliquid's
  1 USDC activation fee on its first withdrawal or transfer out, so a very small first deposit cannot
  be moved out again until the balance covers it.

- Loading states no longer show an outdated outline of the page. Opening Deposit, Withdraw or Bridge
  before its code has loaded shows the dialog frame with a small spinner instead of a grey sketch of
  the deposit form that no longer matched it and made the dialog jump taller. The dialog's code is
  now fetched when the pointer, a press or focus reaches an enabled button that opens it, instead of
  only after the click; a failed early fetch is forgotten and the click loads it as before. The
  Funding tab of the account table, the Referrals page, a Vault's detail page and the API wallet list
  wait on a blank area like the other tabs and pages instead of grey blocks shaped like an older
  layout, and the fee rows in the deposit dialog keep the same plain layout while they load.
- The Privy wallet SDK is updated to React Auth 3.46.0 and Privy wagmi 4.0.17. Login, wallet
  ordering, signing and the theme-following login window behave as before; the patch that keeps a
  wallet session from reconnecting on a theme toggle is carried over to the new version.
- The product is now Sairn. The terminal and the website show the Sairn name, the logo kit v1.3
  (lockup, mark and its two-colour signal and choice panels), new favicons, PWA and Apple touch
  icons, the Sairn logo in the Privy login window and on the position PNL share image, and new link preview
  images for the terminal and the website. The page title, the startup announcement,
  the installed app name and every translated message use the new name, and the legal documents
  name Sairn Corp. The chart's first load shows the Sairn page-loading motion (the two panels
  breathe in turn; a static mark when reduced motion is on). Links, brand text and focus rings use
  the Sairn accent (teal in the light theme, mint in the dark theme) instead of lime; primary buttons
  stay neutral and waiting spinners are grey. The desktop logo is now 24px high, so
  the header has 9px less room before its navigation collapses; see
  [brand assets](docs/brand-assets.md).
- Notifications, funds and signing status screens and wallet handshake buttons use the Sairn
  motion kit instead of spinning icons: order notifications show a glyph for submitting,
  confirming, unconfirmed, partially filled (only for a verified partial fill; a batch that was
  only partly accepted, or that has rejected, cancelled or unknown orders, shows a warning),
  filled or accepted, cancelled and failed; standard notifications show success, info, warning,
  error and pending glyphs; results whose status is unknown always show the amber unknown glyph,
  never an error, and waiting indicators are never green. Deposit, Vault, API wallet and bridge
  status screens show the kit's illustrations, 64px while waiting for the wallet, submitting or
  awaiting the result and 48px or larger for success, error, unknown and cancelled results;
  buttons waiting for a wallet show the breathing two-panel indicator in the button's own colour,
  and 16px copy buttons draw a check. Passive loading, lazy dialog placeholders, refresh buttons and chart
  recovery keep the neutral spinner. Reduced motion shows every glyph in its final state. The
  partial, info and warning glyphs are drawn by the kit's own engine pending the designer's
  confirmation; see [brand assets](docs/brand-assets.md) and
  [ADR 0029](docs/adr/0029-brand-status-motion.md).
- The mobile order button now matches desktop: while an order is being sent it keeps its Buy or
  Sell name and shows no indicator, because the order's status appears in the notifications. Only
  the Enable Trading wallet signature shows progress, with the Sairn button indicator instead of
  the spinning icon it showed in both cases before.
- The canonical domain is now `sairn.ai` (`app.sairn.ai`, `testnet.sairn.ai`, `support@sairn.ai`).
  When the domain switches, `gatu.ai` goes offline without a redirect, and settings, sign-in and saved
  trading keys from `gatu.ai` do not carry over. Browser storage keys, the Hyperliquid Agent slot,
  internal headers, build variables and package names now use `sairn`, so external wallets must
  approve a new Agent once. Email sign-in moves to a new Privy app, so an email account gets a new
  embedded wallet address; move funds from the old address before the switch. See
  [ADR 0032](docs/adr/0032-gatu-offline-cutover-to-sairn.md) and the
  [cutover plan](docs/sairn-domain-cutover-plan.md).
- The terminal no longer recognises the retired `gatu.ai` hosts. `gatu.ai` has served no pages
  since 2026-10-02, so visitors see no change; on those hostnames the network would no longer be
  fixed by the hostname and `/join/<code>` links would not resolve. The transitional
  `x-gatu-forwarded-host` header and `x-gatu-route` marker are no longer written or read, and
  `pnpm brand:check` fails when a `gatu.ai` host returns to `brand/brand.json` or the legal text.
  AWS resource names and the repository keep the `gatu` name.
- Notices on the Staking page and in the Staking, Referral, API wallet and Vault dialogs are rounded
  8px like the other notices; they were 4px to 10px.

- Dashboard pages share one set of corners. Page panels are rounded 12px and carry the same soft
  shadow, and the cards, sections and notices inside them are rounded 8px, including the position,
  order and history cards Portfolio shows on phones (the Trade page keeps its own cards). Before,
  Portfolio, Staking, Vaults and the history pages used 6px panels, Referrals and API Wallet 16px,
  Portfolio, Earn and Staking had no shadow, and cards used anything from 2px to 14px.

- When a transfer or send may have gone through but its result could not be confirmed, for example
  after a timeout or a lost connection, the notification now stays on screen as a warning, "Transfer
  status unknown" or "Send status unknown", and asks you to check your balances and the Deposits &
  Withdrawals history before retrying. It used to look like a failure and disappear after three
  seconds. A send whose result is unknown no longer refills the recipient and amount the next time
  you open Send, so it cannot be repeated with one tap.

- The notification after a withdrawal is submitted is shorter: under `Withdrawal submitted` it now
  says only how much you'll receive on Arbitrum after confirmation, for example "You'll receive
  $239.80 on Arbitrum after confirmation." The route fee is no longer repeated there, since the form
  showed it before you confirmed; a one-time account activation fee still appears when it was
  charged. The Chinese text no longer calls the pending amount "实际到账" or mixes 提现 and 提款.

- The terminal no longer cancels a withdrawal because Circle's forwarding fee changed after you
  pressed Withdraw. The withdrawal uses the fee read when you press Withdraw, and the `Withdrawal
  submitted` notification estimates the amount you'll receive from that fee. It still stops and
  keeps the form open if the fee cannot be read or your amount is below the minimum at that fee.
  See [withdrawals](docs/withdrawals.md#cctp-route).

- Trading notifications are more accurate and repeat less:
  - When a Position TP/SL update cannot be confirmed, the notification says "TP/SL may have
    changed. Review this position's TP/SL before retrying." It no longer claims an order was
    submitted and tells you not to retry, which could be false after the old TP/SL were canceled.
  - When an accepted order is canceled afterward, the notification says so in one sentence
    instead of joining "Canceled" to a second sentence.
  - Terminate TWAP notifications say "termination" throughout, matching the Terminate button.
  - Margin mode and account type changes state what was applied, such as "Switched to Isolated
    margin at 7x" or "Switched to Unified account".
  - A generic reason that only repeats "Failed" (such as "Order failed" or "Failed to close
    position") is no longer shown under a failed notification; specific reasons still are.
  - Successful cancel, modify, isolated margin and TP/SL updates end with "Canceled", "Modified"
    or "Updated" instead of restating the action, and the confirming step uses the standard
    "Confirming — do not resubmit" line.
  - An unconfirmed result that already has a line explaining what to review is summarized as
    "Unconfirmed" instead of repeating the advice.
  - A partial fill of a single position (Market Close, Reverse, Swap) says "Partially filled" and
    "Review positions" instead of "Partially completed" and "Fully filled 0/1".
  - A Swap's market line shows the pair name, such as HYPE/USDC, instead of an internal id such as
    @107. Filled close, reverse and swap results say "Filled" instead of "Order filled".
  - In Chinese, order results use 委托 like the Open Orders tab, cancellations use 取消 like the
    Cancel buttons, and the accepted and fully filled labels match their count lines.

- Funds notifications say what happened and stop repeating themselves:
  - A withdrawal whose status is unknown now says "Check your balance and withdrawal history before
    retrying." instead of restating that the status could not be confirmed.
  - The automatic testnet deposit reports "USDC deposit confirmed on Arbitrum" when the Arbitrum
    transaction confirms, instead of claiming it was already submitted to Hyperliquid.
  - Once Circle forwards a CCTP deposit, the notification and the deposit screen say "Deposit
    submitted to Hyperliquid" and "Your balance updates once Hyperliquid credits it." While
    forwarding, they say "Circle is forwarding your USDC to Hyperliquid. Do not submit this
    deposit again."
  - Vault results are titled "Vault deposit confirmed" or "Vault withdrawal confirmed". A
    withdrawal says "You received X USDC." and lists the leader commission and closing cost only
    when they are above zero. The transaction is a short explorer link instead of the full hash.
    A rejected authorization says "No operation was submitted."
  - Staking results name the action and amount, such as "Delegated 10 HYPE". A request that
    failed its checks before sending is titled "Request not submitted" instead of "Request
    rejected".
  - Earn results are one line with the amount, such as "Borrowed 5,029.4 USDC". Max withdrawals
    and repayments say "Withdrew entire USDC supply" or "Repaid entire USDC borrow".
  - A referral request that definitely failed is no longer titled "Request not confirmed", and a
    successful one says "Changes may take a moment to appear."
  - Transfer and Send amounts follow the number-format setting.

- Chinese text now uses 存款 for deposits and 提款 for withdrawals, matching the Deposit and
  Withdraw buttons. Forty-eight messages that said 充值, 提现 or 入金 were updated, including
  the withdrawal form's `Withdraw to Arbitrum` button, the deposit address and status messages,
  and the deposit and withdrawal notifications. Thirty more labels that said 存入 or 提取 now
  follow the same buttons, among them the desktop positions toolbar's Deposit and Withdraw buttons
  (previously 存入 and 提取), the Vault and staking withdrawal labels (提款已锁定, 提款规则, 从金库提款,
  待处理提款) and the funds recovery reminders. Phrases with an object keep 存入 and 提取, such as
  提取金库权益, and Earn keeps 存入 for Supply.

- Other notifications follow the buttons they come from:
  - Disconnect failures start with "Disconnect failed:" instead of "Secure disconnect failed
    because", and an unavailable email wallet says "Disconnect, then log in again with the same
    email." like the Disconnect button.
  - Saving a PnL share image says "Image saved" only after the image was downloaded. When a phone
    opens the share sheet instead, no notification appears. A failure says "Failed to save image".
  - In Chinese, TWAP Fill History is 成交记录 instead of 填充历史 on the tab, the table and the
    export messages, and the export progress messages use the same ellipsis as the others.

- The phone navigation drawer no longer shows the Navigation and More headings. As on the
  official terminal, a divider now separates the main destinations from Funding Comparison,
  Statistics, API Wallet, Docs and Support, which leaves more room for the list on small screens.
  Screen readers still announce the two groups as the primary navigation and More.

- Docs, Support, Terms, Privacy Policy, Risk Disclosure and Cookie Policy now open inside the
  normal application chrome: the same top navigation and footer as the trading and dashboard
  pages on desktop, and the application mobile header on phones. Their separate document
  navigation is gone, and the account menu, Deposit and connection controls work on these pages.
  Opening one directly now shows the usual blank startup until the app is ready, then waits like
  the other dashboard pages for the footer and dialog host, and the pages are no longer
  prerendered as standalone HTML. As on the official terminal, the Cookie Policy is reached from
  Section 4 of the Privacy Policy (updated September 27, 2026) instead of a footer
  link, and the phone navigation drawer now lists Docs and Support. Releases replace the old
  standalone page files with the app, so a URL such as `/terms/index.html` no longer shows an
  outdated copy.

- Opening a dashboard page directly (Portfolio, Vaults, Staking, Referrals and referral
  invitation links, Leaderboard, API wallet and the history pages) now waits up to 1.5 seconds,
  the same limit as the trade page, for the footer and the global dialog host to load. When they
  load in time they appear together with the page instead of a moment later, so Ctrl/⌘K works
  from the first frame unless the terms-acceptance prompt is showing. The command menu itself
  still loads on first use, and a slow connection reveals the page when the limit is reached.

- The HIP-3 deployer disclaimer now always has a way out. On the trade page, Leave this market
  returns to BTC; the scrim and Esc still do not dismiss it. Close All and Reverse now show the
  same cancellable disclaimer as Market Close and Limit Close before their confirmation instead of
  failing at submission, and Close All reads the account again when the disclaimer is accepted, so
  its 30-second preview restarts at that moment. The disclaimer fades out after Confirm, Leave or
  Cancel instead of disappearing, and it no longer shows a close button because its footer holds
  the way out. Limit Close now fades out as well when it is cancelled or submitted, like Close All
  and Reverse, and its confirm button is disabled while it closes.

- Link mobile device is now one sentence, one warning and one action. The header QR icon is the
  only entry (it loads the dialog while you hover or focus it, so the click opens the dialog
  directly instead of a "Connecting" shell), the dialog approves the 30-day trading key with a single click (an email wallet signs
  without a second prompt), a 2-second hold that counts down on the button reveals the QR (the progress ring now follows the hold exactly and the QR is drawn the moment the hold completes) and it closes after 60 seconds, immediately if the page is hidden. The phone
  page scrubs the link, shows one sentence and imports on a single tap; a reload asks for a new scan.
  The link now carries a plain payload in the URL fragment instead of an encrypted envelope, the
  revoke panel is gone (approving again replaces the key and the API wallet page removes it), and
  the two build switches became one `VITE_MOBILE_PAIRING_ENABLED`, still off in production.

- Email users no longer see a second Privy signature prompt when approving or revoking
  mobile trading access from the Link mobile device dialog, or when authorizing or removing an
  API wallet. Each dialog's own review step is the confirmation, so the embedded wallet signs
  silently like every other reviewed action, and the API wallet progress view says so instead
  of asking for a wallet confirmation. The revoke confirmation in the Link mobile device dialog
  says "Confirm revoke" for email users and keeps "Confirm revoke in wallet" for external
  wallets; the phone pairing page formats the key's expiry in the interface language.

- The Link mobile device dialog no longer stacks grey boxes: the master wallet is a plain
  label row, "pairing temporarily unavailable" and "keep this window open" are info callouts,
  "trading key approved" and "mobile access revoked" are success callouts, and the approval,
  reveal, scan and revoke cards are outlined on the dialog surface. Warning callouts use the
  semantic error stroke instead of an opacity modifier. The phone pairing page, the staking
  operation reference and the pending-CCTP-deposit notice follow the same three tiers.

- With the `1.234,56` or `1 234,56` number format, typing a comma in any amount, size or price
  field now enters the decimal point instead of being ignored, so the decimal key on German and
  French keyboards works; the field still shows the protocol value with a dot.

- The chart now follows the number-format setting: its price axis, legend and crosshair
  labels use the same decimal sign and grouping separator as the rest of the terminal, and a
  setting change rebuilds the chart with its layout preserved instead of leaving `1.234,56`
  in the tables next to `1.234` on the axis.

- Dates and times keep Latin digits in every language (the Arabic interface previously
  showed Arabic-Indic digits next to Latin-digit prices). Recent trades and the pairing pages,
  which formatted times with the browser's own locale, now follow the interface language;
  vault and API-wallet timestamps already did and keep their date-only or date-time shape.

- Switching the interface language in the dark theme no longer flashes a light chart for a
  moment. The chart's initialization mask now becomes opaque immediately when the
  TradingView widget is rebuilt (it still fades out), so the library's default light body
  background stays hidden until the terminal theme stylesheet has loaded inside the iframe.

- Market Close submissions now run in a page-level host. A brief legal-status recheck
  (wallet reconnect or a failed background refresh) no longer cancels a confirmed close or
  releases its in-flight guard early, and switching the account tab, mobile view or layout
  during a direct close no longer lets the order go out on frozen position data. A
  confirmation is sealed at the click even while the host is still loading: the dialog
  closes, the pending notification appears, the size can no longer change, and repeated
  confirmations of the same session reuse that one attempt.

- Stacked order options in the trading panel keep each click or tap target inside its own
  28px row. Previously the checkbox's 44px hit layer let a click on the lower edge of
  Reduce Only toggle TP/SL; each label now also answers across the adjacent half gap.
  Desktop TWAP options (Randomize size, Reduce Only, Advanced Settings) follow the same
  rule, so a click near one option no longer toggles its neighbour.

- Partial fills of market or limit orders that carried TP/SL now add a neutral note stating
  Hyperliquid's documented rule: attached TP/SL is placed only if the order fully fills, or
  if its remainder is canceled for insufficient margin. The note asks the user to review the
  position's TP/SL and does not claim the attached orders' actual state.

- Settings and the command menu remain usable while the legal status check is
  pending. Trading and funds dialogs stay gated until the account's legal state
  is resolved.

- Market-order partial fills now retain their execution result when the `FrontendMarket`
  remainder is canceled during reconciliation. Ordinary TP/SL cancellations caused by the
  same partially filled parent no longer add a contradictory order-canceled error; abnormal
  cancellations and rejected children remain visible. Overflowing notification bodies now
  use a distinct accessible details label.

- Accepted Scale ladders now show successful submission even when only some levels fill
  immediately. Reconciled IOC remainders with matching partial-fill evidence retain their
  execution result without a misleading cancellation error. Execution averages follow the
  selected number separators, and only overflowing notification content adds a keyboard
  scroll stop. Partial-result notifications retain their three-second duration.

- Trading notifications now use concise result sentences and compact, wrapping layouts on
  desktop and mobile. Immediate order-entry fills show actual executed quantity and average price from
  the exchange response; request prices are no longer presented as execution prices. Partial
  fills, attached-order failures and uncertain outcomes remain distinct, with order-status-only
  confirmations omitting unknown execution values. Both layouts share the existing notification
  stack, account isolation and display durations.

- Trading notifications no longer create duplicate submission cards during development
  effect replay or leave stale progress behind after an asynchronous close. Each card
  follows its current task, and closing a notice cannot discard a result arriving in the
  same update. Existing account isolation, background reconciliation and durations remain.

- Trading feedback now shares one notification stack across application pages. Market Close,
  Close All, Limit Close, Reverse, TP/SL, margin updates, order edits and cancellations show an
  immediate task that updates as the request is confirmed. Close All lists each market's result;
  partial fills, uncertain outcomes, failures and cancellations hide after three seconds at the
  front of the stack, while submission and confirmation progress stays visible. Late confirmations clear
  outdated errors and remain tied to the account and network that started the request. Pending
  orders can restore their feedback after a reload without inventing missing trade details.
  Successful tasks get their display time when they reach the front of the stack, and mobile
  notifications stay above the bottom navigation. Funds recovery reminders share the stack while
  keeping their existing review panels; dismissing a trading notice does not cancel its request.

- Mobile Positions now has a `Close all` action beside its single expand/collapse toggle.
  It opens the same market-close confirmation as desktop for all perpetual positions in the
  account, including positions hidden by list filters. The confirmation lists each market,
  direction and quantity before submission. Unready data disables the entry, and a pending
  submission stays active through tab and desktop/mobile layout changes.

- Reduce Only now sizes percentages and Max from the current opposite position on desktop and
  mobile, including when opening availability is zero. Oversized or wrong-direction orders are
  blocked across ordinary, trigger, TWAP and Scale orders; Scale checks the combined size.
  Quote-unit selections preserve their exact base quantity through confirmation and submission,
  and Reduce Only displays no opening-margin requirement.
  Follow-up fixes preserve valid available balances while position data is unavailable,
  label the Reduce Only Max action accurately in both layouts, and restore the original
  price basis for ordinary mobile order margin estimates.

- The remaining trading dialogs no longer show progress in their buttons. TP/SL, Adjust Isolated
  Margin, Cancel All Orders, the phone's Modify Order sheet, Swap and Account type close as soon as
  you confirm, and the result arrives as a notification in the bottom-right corner: updated,
  blocked by another pending action, submitted and still being confirmed, or failed. Their buttons
  keep their names instead of turning into `Submitting...`, `Updating...`, `Canceling...`,
  `Modifying...`, `Waiting for confirmation...`, `Swapping...` or `Switching...`, and submit errors
  no longer appear inside these dialogs. In the open orders list `Cancel all`, `Cancel selected`,
  the row `Cancel` button and the TWAP `Terminate` button also keep their names while a request is
  pending, the desktop inline size and trigger editor collapses when you confirm, and a confirmed
  cancellation now shows `Order cancellation confirmed.` The Account type dialog can be closed
  while a wallet signature is still pending.
- Adjust leverage and Margin mode close as soon as you confirm. The button no longer spins or turns
  into `Updated to 10x` before closing by itself; a notification reports `Leverage updated to 10x`,
  `Margin mode updated` or the reason the update failed, and it always states the leverage that was
  actually applied. Both dialogs can be closed while a request is pending. The desktop order button
  no longer spins while an order is being sent.
- Transfer, Send, Deposit and Withdraw buttons keep their names while a request is pending instead
  of turning into `Transferring...`, `Sending...` or `Processing...`; with an external wallet they
  read `Confirm in wallet` while the signature is pending. These dialogs stay open until the request
  settles, then close, and the result arrives as a notification in the bottom-right corner:
  `Transfer confirmed`, `Sent 25 USDC`, `Withdrawal submitted` with the net amount and fees, or the
  reason it failed. A withdrawal whose status could not be confirmed stays on screen as a warning
  until you dismiss it. A failed Send keeps the destination and amount for the next time you open
  Send. A deposit that fails before it is broadcast returns to the form so you can retry.
- Referral dialogs (enter a code, create a code, claim rewards) close as soon as you confirm and
  report the result as a notification; a request whose status could not be confirmed stays on
  screen as a warning until you dismiss it.
- Vault deposits and withdrawals and staking operations still show their progress while the
  request is signed, submitted and verified, but a verified result now closes the dialog and
  arrives as a notification (a vault transfer lists the final amount, commission and closing cost),
  and a rejected request shows a notification and returns to the review step. A result that could
  not be verified stays in the dialog with `Verify again`, as before. The staking dialog no longer
  shows a disabled `Operation in progress` button, and its error explanations, which were rendering
  empty, are now shown and translated.
- The API wallet dialog keeps its buttons named `Sign and authorize` and `Confirm removal` while
  fresh data is checked, and no longer shows a `Processing…` placeholder button. The rest of that
  dialog is unchanged because it has to show the one-time key.
- The order confirmation (desktop dialog and phone sheet) now lists only the action, size, price and
  estimated liquidation price, with the action and size coloured by direction. Market, slippage,
  leverage, order value, margin and fee rows were removed; they remain in the order form summary.
  Rows that define an advanced order still appear when they apply: the order type (advanced types
  and limit orders that are not good-till-cancelled), trigger, scale and TWAP parameters, take
  profit / stop loss and reduce only. The dialog has a single action button (`Buy / Long` or
  `Sell / Short`; `Buy` or `Sell` on spot) and no Cancel button, because the close button already
  dismisses it, and its rows are spaced further apart.
- Amounts and transaction hashes in transfer, swap, deposit, withdrawal, vault and staking
  notifications keep their left-to-right order when the interface language is Arabic.
- After a USDC deposit is confirmed on Arbitrum the Deposit dialog closes. While Circle forwards it
  to Hyperliquid, a single notification with an explorer link shows the progress, keeps tracking
  after you close the dialog or reload the page, and turns into the result. Reopening Deposit while
  a transfer is still forwarding shows its status instead of the form, as before.
- Limit Close, Reverse Position and the order confirmation now behave like Market Close and Close
  All Positions. Their confirm buttons keep their names (`Place Limit Close`, `Buy / Long` or
  `Sell / Short`, the order side) instead of turning into `Validating...`, `Submitting...`,
  `Confirming...` or `Reversing...`. The dialog closes as soon as you confirm, the order is sent in the
  background and the outcome arrives as a notification in the bottom-right corner, including an
  order that is still being confirmed, one blocked by another pending order, and a failure. Submit
  errors and the `still being confirmed` notice no longer appear inside these dialogs.
- The Close All Positions confirmation works like Market Close. Its button always reads
  `Close All Positions`: the number of positions stays in the summary above it, and it no longer
  turns into `Validating positions...`, `Submitting close orders...`, `Confirming exchange status...`
  or `Partial result`. The dialog closes as soon as you confirm and the outcome arrives as a
  notification in the bottom-right corner: all filled, submitted and still being confirmed, partly
  accepted, blocked by another pending order, or failed. While that runs the `Close All Positions`
  entry in the positions table is disabled.
- The Market Close confirmation button always reads `Market Close`; the size being closed stays in
  the `Close size` field above it (and in the button's accessible description). The size shown when
  you click is now a ceiling: the close size is still recalculated from the latest position, and if
  that result is larger than what was shown, nothing is closed and a notice asks you to reopen
  Market Close and review the new size. Max and percentage closes follow a position that shrank; a
  typed size is sent as typed and is still rejected when the remaining position is smaller. While
  the dialog is open it says when the position size differs from when it was opened, and a line
  under the button states that the estimated PnL excludes fees.
- A slider drag is no longer thrown away when balance or position data briefly goes stale or reloads
  in the middle of it, for example around a reconnect. The drag pauses: nothing is applied while
  the data is unreadable, the held value is applied as soon as it is readable again, and releasing
  while it is still unreadable cancels. This covers the desktop and mobile order forms, Market
  Close and Limit Close. Closing a dialog, submitting, disconnecting or a changed market still
  cancel the drag at once.
- Size, percentage and order value now follow a slider continuously on 120Hz and faster displays.
  Previews used to wait for a 15 ms pause in pointer movement, which never came during a smooth drag
  on those displays, so the numbers froze until release. They are now published at most once every
  15 ms while the pointer keeps moving.
- A slider grabbed while its dialog was still opening no longer snaps back to where it started. The
  dialog's 200 ms scale animation made the slider believe it had been resized and cancel the drag.
- The Market Close and Limit Close dialogs no longer show the `25% / 50% / 75% / Max` quick buttons. The
  slider already marks those stops, the percentage field accepts any value, and dragging or typing
  `100` still selects Max. This matches the order form, which dropped its quick percentage buttons
  earlier.
- Submit buttons no longer grey out while a slider is being dragged. This applies to the desktop and
  mobile order forms, Market Close, Limit Close, TP/SL, and the leverage and margin mode dialogs.
  Dragging no longer affects whether a button looks enabled; everything else that disables it (no
  size, too large, missing price, unavailable data, a request in flight) is unchanged, and a
  confirm that lands in the middle of a drag is still ignored.
- `/build-meta.json` also reports which gated deposit paths the build exposes (`cctpDeposits`). The
  CloudFront release refuses to upload a build that exposes sponsored Mainnet deposits or Mobile
  Agent pairing unless the operator acknowledges it with `--allow-sponsored-mainnet-deposits` or
  `--allow-mobile-pairing`, and `verify` compares those gates between the live site and the build.
- The margin mode, leverage and account mode dialogs of the order form load when first needed instead of with the
  terminal. If one cannot be loaded, the order form stays as it is and the dialog offers `Try again` and
  `Reload page`; the page never reloads on its own.
- Linking a phone no longer uses a server ticket. The desktop creates the QR entirely in the
  browser, the QR stays visible for 60 seconds after reveal and phones accept it for 2 minutes after
  it was created (previously 10). A phone refuses a QR it already imported without disturbing the
  access it already holds, refuses a QR whose time is ahead of the phone, QR codes created by an
  older page are rejected with a prompt to refresh both devices, and the success panel reminds the user
  to revoke from desktop if they did not import it themselves. A second phone scanning the same
  code within those 2 minutes is no longer rejected. `/mobile-agent-sync-ticket` is removed and
  answers 404.
- Every desktop navigation control (Deposit, More, language, display menu, account chip, `Connect`
  and reconnect) is 36px tall, and the header account chip, `Connect` button and reconnect button
  share that height on mobile; mobile keeps a 44px touch area through a pseudo element, drops the chip shadow and shows
  the email local part in the chip with the full address as its tooltip.
- The mobile header drops its theme toggle (the navigation drawer keeps it), shows a brand-filled
  `Connect` button that no longer truncates at 390px, and gives the language and settings icons
  one radius and token set; the desktop `Connect Wallet` button uses the same brand fill.
- The expanded mobile market bar no longer draws a divider between its two detail rows, and the
  spot `More Info` cell keeps the full shortened token address on one row with its explorer, copy
  and social actions beside it instead of clipping the address and wrapping the actions below.
- The mobile order book header is a single 36px chip row: price grouping on the left, the
  spread in the middle and a display-unit dropdown on the right; the separate spread row is gone
  and the ladder headings read `Total (unit)`, so the ladder starts about 47px higher.
- Mobile account tabs share one 36px toolbar row and one filter-chip style (27px, 7px radius,
  auto width, placeholder labels such as Type / Direction / Role / Status), the tab row is 40px
  with a 44px touch area, and the TWAP sub-view row matches the toolbar height.
- The mobile Account tab now shows the zero-value overview with inert Deposit / Withdraw while
  disconnected, and every mobile account tab (positions, balances, orders, TWAP and history)
  keeps its filter toolbar inert above an empty list, matching the desktop disconnected
  presentation; the Connect prompt stays with the header and order entry.
- Confirming a market close now closes the dialog immediately and runs the order in the
  background; the outcome arrives as a notification (an unconfirmed fill warns first and the shared
  reconciliation reports the final result), failures release the session so the
  position can be retried at once, and unconfirmed fills are reported by the shared order
  reconciliation notifications instead of reopening the dialog (ADR 0014).
- Tappable mobile surfaces (position, order and history cards, market rows, the trade summary
  and size-unit toggles) now show press feedback on touch screens.
- Desktop navigation keeps Vaults, Staking, Referrals and Leaderboard visible for disconnected
  visitors down to 1101px, moves the Earn placeholder into More at compact widths, and drives the
  More menu from one navigation configuration.
- Link mobile device gains a header QR icon beside settings and a matching compact utilities
  menu entry; both share the user-menu modal instance and appear only for an exact-owner session
  with the create-and-reveal flag enabled (ADR 0015).
- The Link mobile device modal approves in one step: opening runs read-only checks, the single
  `Approve mobile trading key` button signs, and the pending label reads
  `Approve QR code with wallet...`.
- The pre-approval panel merges the create and review points, lists what the key can and cannot
  do, and adds phone instructions (open Sairn on the phone, tap Connect, then Link Desktop
  Wallet); the screen-sharing warning now appears before `Hold to reveal QR`.
- `Hold to reveal QR` draws its progress as a ring inside the button, and the revealed panel
  shows a visible seconds countdown to auto-close derived from the envelope expiry and the
  60-second reveal window.
- On a phone using a desktop-authorised trading key, Deposit, Withdraw and Transfer stay visible
  but disabled with one reason that the master wallet must be connected on desktop.
- The Link Desktop scanner selects the back camera after the stream starts and tells the user to
  tap the QR icon in the desktop header; importing stores the key in this phone's local scope and
  says so, together with the expiry date and the desktop revoke path.

### Fixed

- Filter results and empty lists no longer draw a conclusion from data that is not current. On the phone,
  "No orders match these filters." and "No funding payments match this direction." appear only while the
  history is current; during a reconnect, offline or after a failed update the list area stays blank and
  busy, and the screen-reader count and funding total show a dash. "No TWAP history found." and "No TWAP
  fills found." wait for a successful, finished request and a live stream, and are withdrawn while the
  phone is offline. On the Trade History, Order
  History and Funding History pages the "No matching …" message waits for a successful snapshot that is
  not refreshing; a failed refresh offers Retry below the filters instead.
- The phone order book no longer says "No orders" on an empty side while it waits for a live book, for
  example during a reconnect; that side shows blank rows until the book arrives.
- The phone Modify Order sheet stays quiet while market data is catching up: an edited field is no longer
  marked red, and "Mark price is unavailable…" or "Market metadata changed…" no longer appears, because
  the mark price, the open-orders list or the market list is not current. Modify Order stays disabled
  until the data is back, on the order card too while the market list is loading, and a submitted change
  that is refused still says why.
- Settings no longer overwrite each other across tabs: a tab that still held older settings used to write all of
  them back when you changed anything in it. Each tab now writes only what it changed and follows the others; the
  visible table tab stays per window.
- After your wallet signs a withdrawal, transfer, approval or the terms, the terminal checks that the signature was
  made by the selected account before sending it. A signature from another account of the same wallet, or one that
  cannot be checked (for example from a contract wallet), is not sent and is reported as a wallet mismatch.
- The phone import page now shows the account the scanned key belongs to, before and after importing, and says
  when importing replaces the trading session already on the phone.
- The page footer shows Connecting or Offline while the market data connection is down instead of Connected, the
  order book's mid price is treated as out of date during a disconnect, and balances no longer fall back to loading
  for a moment right after signing in.
- Startup no longer waits without limit for the language file: after three seconds the terminal opens in English
  and switches when the file arrives. When the app's main script cannot be loaded at all, a reload screen appears
  instead of a blank page.
- A damaged local nonce record no longer blocks every action of that signer until site data is cleared, and a
  trading key record written by a newer version is no longer deleted by an older tab because of fields it does not
  know (this protects from this version on).
- The region check (`/api/geo`) limits how many lookups one network can cause and how many each server instance
  makes, and logs its failures, so address rotation can no longer use up the lookup quota unnoticed. Verdicts stay
  per address.

- Release tooling (ADR 0051): `deploy.mjs sync` uploads with `aws s3 cp` every file it does not
  classify as immutable by path (everything outside `assets/` and the hashed chart files), so a
  rollback from an older build of the same size now writes the shell and `build-meta.json` back
  instead of skipping them while reporting success; it refuses file names, and a build directory whose path holds a character, that the AWS CLI would
  read as filter wildcards, the build metadata goes before the shell, the shell is the last upload,
  both are compared with the local build by content, and an interrupted upload reports only what
  that run wrote, including how many commands of the failed stage did not run, and names the failed
  command and its exit code instead of repeating the whole command line. `deploy.mjs lambda` prints only the version, code size, code hash and state of the
  update instead of the function's configuration (which included its environment variables),
  refuses a Lambda output with a split-out chunk, and probes `/api/health` and `/api/geo` through
  the site right after the update, with a 10-second deadline per request that `verify` shares. The
  production build workflow now builds and checks the Lambda bundles.
- Opening the installed terminal after a new version was released usually no longer has to
  download most of the app again while the screen is still blank. When the terminal notices a new
  version, it switches to it on the next start as before, and meanwhile downloads that version's
  startup files in the background and keeps them on the device, so the next start reads them from
  the device instead of the network. The translation files of the other interface languages are
  kept the same way, so a non-English start does not wait for its language either. If the app is closed before that finishes, or a file cannot be
  downloaded, the next start fetches the missing files from the network and the download continues
  later. Files of older versions are removed from the device when a new version arrives, and when
  the device runs out of room for a new version, the stored files are cleared so the update still
  goes through. The "Reload terminal" button on the startup error screen also clears these
  files first. The interface fonts are now kept on the device as intended (they were never stored
  before), so startup no longer waits for them when the browser has dropped its own copy. Each
  release is still downloaded once in the background (about 1.5 MB, plus about 0.2 MB for the six
  language files), and the first start after
  installing, or after this update, still loads from the network. Not yet confirmed on a phone
  (ADR 0052).
- A cancel whose result never came back is no longer reported as Canceled just because the order
  left your open orders. The terminal first asks the exchange what happened to each order and
  reports a result only when every order is accounted for: canceled, filled before it could be
  canceled, or a mix of both. If any order is still open or its status cannot be read, the
  notification asks you to check your open orders or fills instead of claiming a result. A TWAP
  termination counts as done only when the exchange confirms it; otherwise the terminal waits up
  to 15 seconds for the TWAP history and reports a TWAP that finished on its own as such. An
  unconfirmed cancel notification you closed stays closed until a definite result arrives, also
  when the order or TWAP turns out to be still active.
- With the terminal open in two tabs on the same account, an order or TWAP sent in one tab no
  longer leaves a "Confirming" notification in the other tab that never goes away, and the other
  tab no longer settles it first. If the sending tab closes, another tab on the same account and
  network takes it over; tabs on another account, or not connected, leave it alone. When another
  tab took over and settled it, the first tab drops its own "Confirming" notification instead
  of keeping it forever; the result is shown in the tab that settled it. When the other tab could
  not confirm it, the first tab shows it as unconfirmed too. A market close whose result was still
  pending no longer blocks deposits, settings and other dialogs after you disconnect or switch
  accounts, and an unconfirmed order-change notice you closed is not shown again without news. Such an
  order is kept for up to 24 hours waiting for a tab of its account; after that it is dropped
  without a notification.
- Reopening the terminal after it sat in the background brings prices, the order book and account
  data back sooner. The terminal now checks its connections the moment the page is shown again,
  or the network returns, instead of up to five seconds later; it retries at once instead of
  finishing a wait of up to thirty seconds left over from attempts that failed in the background;
  and it replaces an order-book connection that went silent instead of leaving it for up to forty
  seconds. In Chrome and other Chromium browsers a dead connection is replaced immediately instead
  of after up to a minute. A connection that still answers is left alone, so switching
  tabs does not reset the chart. Opening the terminal in a background tab no longer leaves market
  data blank until the next update. Not yet confirmed on a phone, and the white screen that iOS
  shows before the page appears is not addressed by this change (ADR 0050).
- A connection that died while the phone was in the background is no longer mistaken for a live one
  because data held back during the suspension arrives first: the terminal now waits for the
  server's answer to a heartbeat, both on the main connection and on order-book connections, and
  replaces the connection within a few seconds when it does not come. While the page stays open, a
  connection that has been quiet for fifteen seconds is checked the same way, as on the official
  terminal, and given five seconds to answer, instead of waiting forty-five seconds. An order-book
  connection that is still being set up is no longer closed for missing that answer. Pages that
  Chrome unfreezes while still in the background now recover when they are actually shown. Not yet
  confirmed on a phone (ADR 0050).
- Live mark and mid prices for the market list no longer stop silently after one damaged update.
  If that stream delivers data the terminal cannot read, the list switches to prices from the regular
  market data instead of retrying it endlessly, and the list prices are briefly blank while that
  data reloads once. A brief connection problem is retried as before and the live prices come back. Browsers
  that cannot decompress the compact channels use those prices from the start. These prices count
  as current only while the data is about ten seconds old or newer.
- On a phone, opening a trade page no longer opens an extra order-book connection that the phone
  layout does not use, which leaves more room under the exchange's per-address connection limit.
- A cross order larger than the account can open now shows a liquidation price. This covers a new
  position or an add to a position in the same direction, including from an empty account or when the
  fee would use up the equity. As on the official terminal, the estimate assumes the account is topped
  up to the position's initial margin. Reducing and reversing orders still show none.
- TWAP history and TWAP fills show up to eight decimals for a market missing from the catalog, as the
  other history tables do, instead of two (a price of 0.00001234 read $0).
- The order size field keeps every size decimal when the slider, the percentage box, the phone's
  Available amount, the unit toggle or a Reduce Only selection fills it (0.80 HYPE rather than 0.8), as
  on the official terminal, so a nonzero size no longer changes width while the slider moves within the
  same whole number. A size that rounds down to zero still shows 0. Typed sizes stay as typed, and
  orders still send the size without trailing zeros.
- Market prices show the decimals the official terminal shows: five significant figures within the
  market's protocol decimals, with trailing zeros kept (85.810 rather than 85.81, BTC as a whole
  number). This covers positions, open orders, running TWAP orders, the TP/SL, close and order
  confirmation dialogs, the order summary's estimated liquidation price and Scale and TWAP summaries,
  the phone order form's market price, market search and the tab title, so a live price keeps its
  width as it moves within the same order of magnitude; an entry price averaged beyond five
  significant figures now rounds to them, as on the official terminal. History tables (fills, order
  history and TWAP history) keep every decimal of the market's tick, so an average fill price such as
  88,140.5 is no longer rounded to five significant figures.
- Prices the terminal fills into a price field (Mid, an order book row, Limit Close's Mid, an order
  being edited, an existing TP/SL) carry the same decimals, and Limit Close no longer drops them when
  the field loses focus; an order being edited starts from a size with every size decimal. A TP/SL
  price worked out from a percentage or a PNL amount is rounded once to five significant figures as
  it is worked out, so the field shows the price the order carries (it used to show one decimal more
  and was rounded again when the order was sent, which occasionally sent a price one tick away) and
  the PNL shown for it is the PNL at that price.
- Max in Swap, Earn, Vaults and Staking fills an amount with at least two decimals where the token
  allows them (12.50 rather than 12.5) and keeps any further exact digits; Swap no longer risks
  exponent notation for a tiny balance.
- A language link (`?lang=`) loads the current shell from the network instead of the offline shell
  cache, so a returning visitor still gets the link's language after a release. The cached shell is
  used only when the network fails or the server returns a 5xx error, and the first navigation
  still handled by a previously installed Service Worker can show the previous version (takes effect
  with the next release).
- Phone trade history filters search older fills too, up to the latest 2,000, instead of only the 30
  most recent, and a matching fill that arrives while a filter is on stays listed. "No fills match
  these filters." appears only after that search has finished and covers every fill since it, and
  names the 2,000 limit when it was reached; while the search loads, matches already received keep
  showing and an otherwise empty list stays blank, and a failed search, or one that no longer reaches
  the live fills, offers Retry.
- Staking, Referrals and Vaults no longer show "Refreshing…" lines, red error boxes or warning icons
  for data they load in the background. A failed first load offers Retry, unknown values read `--`
  instead of 0, and a failed refresh keeps the values on screen and holds the actions that depend on
  them, with Retry, until a refresh succeeds. Vault Deposit and Withdraw stay available during a
  background refresh.
- Clicking a price in the order book no longer turns every order into a limit order. As on the official
  terminal, a market order becomes a limit order and a stop market a stop limit at that price, limit-priced
  orders take the price, and take-profit market, Scale and TWAP orders stay untouched.
- A spot balance without a market price is now worth $0 in the balances table, as on the official
  terminal, instead of showing what it cost as its value; with Hide small balances on, such a token is
  hidden like any other balance under $5, except HYPE, which always stays.
- Trade history dates now include the year, like the order history, on the desktop tab, the full page
  and in CSV exports, and the market order summary shows the maximum slippage in the accent colour instead
  of the error red. Funding history, TWAP history and fill history, and deposits and withdrawals show the
  year on desktop, on the funding history page and in their exports too; the Trade page's phone cards keep
  the short date.
- Returning to a Portfolio browser tab after a while no longer flashes "Something went wrong" and $0
  while its statistics and history reload: the last figures stay until the refresh answers, as on the
  official terminal.
- When Hyperliquid rejects a staking action, the notification now shows the exchange's reason (translated
  when it is a known one) instead of only "No changes were made."
- A Vault transfer or API wallet change that Hyperliquid rejects is no longer reported as declined in
  the wallet when the exchange's reason happens to mention a user rejection; the notification shows that
  reason.
- The ⌘K market search now follows the interface language (title, field, empty result and market
  type) and shows spot prices with the spot price precision instead of the perp one.
- In Arabic, a plus or minus sign now stays in front of its number, as in the 24h change, PnL and
  funding rates, instead of appearing after the digits.
- Spanish, French, Hindi and Arabic now translate the Link mobile device, phone import and API
  wallet email-signing messages (31 per language) that still showed in English.
- Unified and portfolio-margin accounts holding an outcome token or a token without a market price now
  show their portfolio value, as the official terminal does: an outcome token is valued at its outcome
  market's price and a token without a price counts as zero instead of hiding the whole value.
- Send's Max and balance check now use the exact balance, so Max on a large balance no longer fills an
  amount above it that the final check refuses on every retry.
- Switching between mainnet and testnet no longer briefly shows the other network's last mark price
  (for a spot pair, possibly another token's) before the live price arrives: the cached marks are kept
  per network.
- Explorer links on testnet now open the testnet explorer at `app.hyperliquid-testnet.xyz` (the old host
  did not resolve), and the token links in the market header and the phone's market bar follow the
  active network instead of always opening mainnet.
- On a phone, Settings no longer opens with the slippage field focused (which raised the keyboard), and
  it no longer offers the desktop layout reset, which the phone does not use; the official terminal
  shows layout options only on desktop.
- The trade, order and funding history pages no longer show warning banners or large warning icons
  when a refresh fails or the connection drops: loaded rows stay, a neutral Retry replaces the error
  page, and an empty cached result that failed to refresh, or is still refreshing, no longer claims
  there are no records. The deposits and withdrawals tabs follow the same rule.
- The position TP/SL dialog no longer shows a Loading... warning while the mark price is not live;
  Confirm stays disabled until it is, as before.
- The desktop Deposits and Withdrawals tab no longer shows a red load error: it keeps a neutral Retry
  (or the display-limit note), as the phone and the passive data rules already do.
- Orders, cancels and other trading actions now expire if the exchange has not accepted them within
  15 seconds, as with the official terminal's default Transaction Delay Protection, so a delayed
  request is rejected instead of executing late. The 15 seconds follow the exchange's clock, not the
  device's: once it has been read, changing the device's clock cannot stretch them. Transfers,
  withdrawals and approvals are unaffected (ADR 0045). As on the official
  terminal, Settings › Trading › Transaction delay protection turns it off.
- A limit or trigger price that is not a multiple of the market's tick (at most 5 significant figures
  and the market's decimal limit) is no longer rounded silently when the order is sent: the order
  form explains the rule, suggests a valid price and keeps the order button disabled. The same applies
  to a TWAP's trigger price and price limit under Advanced Settings.
- Scale orders entered in USD are sized at the size-weighted average price of their levels instead of
  the mark price, so their value, fees and margin match the orders that are placed. Where whole lots
  would make the levels cost more than the amount typed, the size is lowered by lots until they do
  not, so a USD amount is never exceeded, as with the other order types.
- Send checks the destination before anything is signed, as the official terminal does: a
  sanctioned address is refused, and sending to a new account (which costs a one-time activation
  fee of 1 USD stablecoin) or to an address that has never sent a transaction on Hyperliquid shows
  the fee and a loss warning and needs an explicit confirmation first.
- Email withdrawals no longer accept your own wallet address, which the automatic deposit would put
  straight back, or the USDC token contract address, where the funds would be lost.
- Send, Swap and Reverse Position follow the regional restriction like order entry and withdrawals:
  they are unavailable where trading or funds actions are restricted, and Send and Reverse check the
  region again just before submitting.
- Vault deposits work for Unified accounts and Portfolio Margin: the available amount is the spot
  USDC that is not on hold, as on the official terminal, instead of the perp balance, which is zero
  in those modes. A Vault leader can add to its own Vault after closing it to other depositors, the
  official minimum deposit (5 USDC, or 10 USDC above $100M of TVL) is explained before review, and a
  Max control fills the verified amount.
- The Portfolio 14-day volume no longer counts the current, unfinished day and drops the oldest
  completed one; it sums the fourteen completed days, as the official terminal does.
- The Referrals page no longer becomes unavailable when the exchange adds a field to its referral
  data. Referral codes are typed and applied in upper case and accept only letters and digits, as on
  the official terminal, so a code from a link is confirmed after it is applied.
- Trade history no longer marks a fill as liquidated because someone else was liquidated against
  your order: like the official terminal, only your own liquidation reads "Market Order
  Liquidation", a fill against another account's liquidation reads "(Price Improved)" in its normal
  colour, and backstop, borrow and auto-deleveraging fills keep their own names. Spot Buy/Sell and
  position flips are now translated.
- History prices keep the digits the market allows: trade history no longer compacts `29780.5` to
  `$29.78K`, and order history no longer cuts `0.18342` to `$0.18`.
- Funding history shows whether each payment was on a long or a short position and states payments
  of HIP-3 markets in that market's collateral. HIP-3 positions show their PNL, margin and funding in
  the collateral token, like their position value.
- Funding and order history CSV exports write the exchange's values unformatted (funding now has
  Side, Size and Payment Token columns), like the trade-history export.
- Deposits and withdrawals list USDC moved over CCTP as Deposit or Withdrawal instead of Send, and
  transfers between HyperCore and HyperEVM as Transfer, with HyperEVM as their source or destination.
  The chain beyond HyperEVM is not shown yet: the official terminal reads it from Across's transfer
  records, which this terminal does not use.
- As on the official terminal, Deposits and withdrawals labels transfers with your sub-accounts as
  Sub-account Transfer and open interest reward payments as Open Interest Reward instead of Send.
- Weekly (1W) and monthly (1M) charts show bars and live updates. They used to stay empty, and the
  daily chart opened after them stayed empty too.
- The chart's liquidation line is labelled "Liq. Price" in the interface language, and the position
  line writes its size in the number format you chose.
- Orders placed in this terminal can be modified again: their size, and for limit orders their
  price, can be changed from the open-orders table on desktop and from Modify Order on mobile. They
  used to be refused because this terminal tags its orders with a client order id. A price change
  that is partly filled before the open-orders list confirms it is still reported as modified.
  Reduce-only Stop and Take Profit orders can change their size and trigger price, as on the official
  terminal; a trigger order that can open a position still has to be cancelled and placed again.
- A limit order resting below mark (a buy) or above mark (a sell) has a maximum size based on the
  margin its own price reserves, as on the official terminal: a passive buy may be larger than the
  maximum of a market order, and a passive sell is held to the margin its higher price needs. Scale
  orders count each level at the price it rests at, and the order is checked the same way when it is
  sent.
- Stop and Take Profit orders are no longer limited by the free balance or the maximum size when they
  are placed, as on the official terminal; the exchange checks their margin when they trigger, and an
  account that holds nothing is still asked to deposit.
- A TWAP's Max or Min Price is checked against its trigger price when one is set, instead of the mark
  price, as on the official terminal.
- The TWAP summary shows the approximate size of each suborder (one every 30 seconds of the runtime,
  each at least the $10 minimum) instead of a fixed "Every 30 seconds", which a small order does not
  follow.
- A market order's TP/SL is checked against the same reference price when it is sent as when it was
  built, so a TP/SL between the mid and the mark price is no longer rejected at submission.
- A spot market buy is checked in the form against what it locks at the slippage limit, the price it is
  sent at, instead of failing only at submission; "Insufficient USDC balance at max slippage" says
  when only the slippage does not fit.
- The phone's open order card now shows the attached TP/SL trigger prices, as the desktop table does.
- Hide small balances now hides balances under $5 instead of $1 and always keeps HYPE, as the official
  terminal does.
- Trade history now shows each fill's closed PNL net of its fee, as the official terminal does, so an
  opening fill shows its fee and a closing fill matches the official figure; the CSV export still
  carries the exchange's PNL and fee as sent.
- Order history now explains why an order was canceled or rejected, as the official terminal does: a
  tooltip on desktop and a line on the phone card. A margin cancellation reads Margin Canceled and a
  filled order with size still open reads Partially filled.
- Canceling several orders when only some of them can be canceled now reports Canceled n/total with
  the exchange's reason for each failure, as the official terminal does, instead of reporting the whole
  batch as failed; the canceled orders leave the selection and the others can be retried at once.
- Order history no longer turns blank, and its CSV export no longer fails, when it holds a Trailing
  Stop order placed on the official terminal: the type reads Trailing Stop, its trigger condition shows
  the activation or trigger price with the retracement as the official terminal does, any other new
  order type is shown as the exchange sends it, and a trailing stop no longer counts as a position TP/SL.
- The Market order-type tab and menu entry in the order form use the order-type wording instead of
  the market-list wording: 市价 in Chinese, 成行 in Japanese, मार्केट in Hindi, Au marché in French
  and سعر السوق in Arabic (English and Spanish are unchanged). The compact account-mode placeholder
  on narrow desktop panels has its own short Japanese label (口座) so it is no longer cut off.

- CSV exports of trade history, TWAP fills and the trade-history page write prices, sizes, fees and
  PNL exactly as the exchange reports them, in a plain numeric form, with the fee token in its own
  column. They used to go through the on-screen formatter, which compacted `95001.5` to `$95K`,
  rounded small prices to `$0.00` and localized separators; negative numbers also carried a leading
  apostrophe that turned them into text in spreadsheets.
- Changing a position's TP/SL no longer reports a replacement the exchange refused as an uncertain
  outcome: when the old order was cancelled and the new one was rejected, the notification says so,
  shows the exchange's reason, and the market is not locked for two minutes behind a reconciliation
  that could never finish.
- An automatic email-wallet deposit that failed before anything reached the bundler (a fee quote or
  route that could not be read, for example) now retries with backoff instead of staying failed until
  the balance changes; a submission that may have reached the bundler is still never repeated.
- Staking and Vault actions treat a signature the wallet declined as a rejection even when the SDK
  wrapped it, instead of ending in "status unknown" and blocking further Vault and staking actions
  until the record was cleared by hand. A Vault action that stopped before the SDK boundary (funds
  lock timeout, legal or identity change) is reported as a failure, not an unknown outcome.
- Email-wallet trading no longer loses an in-flight or queued signed request when Privy re-renders,
  which happens on token refresh, wallet directory updates and theme changes.
- The referral region check accepts at most twelve requests per minute from one address per server
  instance and rejects oversized bodies, which bounds how fast one client can spend the region
  provider's quota.
- Double-clicking the order button with confirmations turned off no longer produces a false "another
  order is still being confirmed" notification.
- In an external-wallet session, a request signed by the wallet itself (approving an Agent or a
  builder fee, withdrawing, transferring) no longer cancels an order that the Agent had queued, and
  the reverse; each signer keeps its own queue, and replacing or removing the Agent key cancels only
  the Agent's queued requests. Ending the trading session or switching wallets still cancels both.
- An external-wallet deposit whose wallet was asked to broadcast the transaction but returned an
  error instead of a hash is reported as "status unknown" with a check-before-retrying notice,
  unless the wallet refused before broadcasting; it used to be reported as a plain failure that
  invited a second, duplicate deposit. Circle fee and capacity requests and the balance re-read made
  while the funds lock is held now time out after 15 seconds instead of holding the lock open.
- Spot swap's Max and its insufficient-balance check use the exact balance string, so a large
  balance no longer loses its last digits to floating point.
- Ledger amounts below 0.0000001 are written as plain decimals instead of `1e-7`.
- Error reports are limited to ten per minute from one address per server instance, on top of the
  shared limit, so one client cannot exhaust it for everyone.
- Document links in Docs, Support and the legal pages accept only `http`, `https`, `mailto` and
  relative targets; any other scheme renders as text.
- The browser tab says "Page Not Found" when the terminal cannot find a market, not only on the
  catch-all route.

- Automatic email-wallet deposits now wait until your terms acceptance and access status are
  confirmed instead of trying first and reporting a failure; they start by themselves once the
  terms are accepted. The legal check before signing is tied to the exact wallet that signs, and
  while an earlier deposit authorization is still unresolved no new attempt starts, so its
  "status unknown" notice stays visible.

- Dragging the size slider no longer makes the quantity flicker between neighbouring lots on
  markets with a small maximum (for example HYPE): the percentage is applied to the maximum
  and price captured when the drag starts, instead of to every price tick that arrives during
  the drag. Validation still checks the live maximum when the order is placed. In quote
  denomination the amount shown in the size field stays the amount the order is placed for.

- A sponsored deposit that returns no transaction hash now says its submission is unconfirmed,
  instead of claiming an Arbitrum transaction was submitted. An active unresolved authorization
  has a separate retry-blocking message from an actual pending CCTP transfer. Submission errors
  are recorded through the existing sanitized diagnostic channel before the dialog resets;
  authorization expiry and duplicate-deposit protection remain in place.

- Email wallets now automatically deposit eligible Arbitrum USDC into the trading account on
  Mainnet while the app is running, matching the existing Testnet flow. The funding dialog
  explains automatic deposits and no longer asks for a second Deposit click. Exact-wallet,
  current fee, duplicate-submission and recovery checks remain in place, and the automatic
  deposit re-reads the wallet balance right before signing and before broadcasting, so a
  transfer that arrives mid-attempt is deposited in full on the next attempt instead of
  leaving a remainder behind. It checks your legal status before signing, and when the
  wallet returns no transaction hash, or a submitted transaction cannot be confirmed, the
  notification says the status is unknown instead of reporting a failure.

- Link mobile device (still off in production builds): a phone linked from an owner that had never
  approved the builder fee could not place orders or close positions, showing a dead "Enable
  Trading" button or a misleading wallet error. Linking now only links: an account that has not
  activated trading yet is asked to deposit and place a first order on desktop before linking (that
  order approves the builder fee, silently for email accounts), and the phone shows one "finish
  trading authorization on desktop" reason instead of an Enable it cannot sign. A key imported on a
  phone now takes precedence over a wallet login on that phone, as on the official terminal, so
  logging in no longer hides or deletes it, and Disconnect removes only the imported key. The phone
  key now uses the same `Mobile QR` name as the official terminal's phone link, so linking in either
  app replaces one shared API wallet slot instead of taking another, and when an account's base
  named API wallet slots are used up the dialog says before you sign that the approval may be
  rejected, lists them with their expiry and links to the API Wallet page. The dialog warns that
  approving again replaces the linked phone, including one linked in the Hyperliquid app; a QR that
  fails to draw can be revealed again without a new signature; the phone tells you which account's
  access expired or was replaced and asks for a new scan; the account menu shows the imported
  account instead of a masked email login; the scanner separates a clock mismatch and a scanner that
  failed to load from other errors; and on iOS the import page says the key stays in that browser.
  Funds and other master-wallet actions on the phone (vaults, referrals, account mode, staking, API
  wallets, portfolio, the desktop account panel and balance rows) are shown disabled with the same
  desktop-required reason instead of being hidden, reconnecting or using other wording (ADR 0039).
- The Deposit / Withdraw dialog no longer flashes and jumps while it loads on a cold open. Its
  shell, backdrop and enter transition are now mounted once; only the form loads lazily inside it,
  on desktop and on the phone sheet. The Arbitrum USDC balance of an email wallet refreshes in the
  background, so the Deposit button no longer flips to `--` and grey every five seconds.

- The order button no longer asks an external wallet to "Switch to Arbitrum" before Enable
  Trading, and an external wallet on a network the terminal does not list can now enable
  trading, approve the builder fee and send other wallet-signed requests instead of failing
  with a wallet mismatch: those requests are signed on the network the wallet is already on,
  as on the official terminal. Only a USDC deposit needs Arbitrum, and that dialog asks for
  the switch when you press Deposit.
- Depositing from an external wallet on a phone no longer fails with "Wallet is not connected to
  Arbitrum One" when the wallet is already on Arbitrum. The deposit dialog no longer opens on a
  "Switch to Arbitrum" screen: as on the official terminal, a wallet on another network is asked
  to switch when you press Deposit (the status screen says "Switching network"), the terminal
  waits for the wallet to report Arbitrum instead of re-reading immediately, and a declined
  switch, or a wallet that still reports another network ten seconds after accepting the
  request, is reported through the deposit failure notification.
- On iPhone and iPad Safari, the chart no longer stays on the loading mark and then shows
  "Something went wrong" after you leave the trade page and come back, switch back to a language
  the chart had already shown, change the number format or press Retry. The TradingView loader
  registered its ready listener a moment too late when Safari replayed the chart files from
  memory; the loader is patched to listen first.
- Switching the number format in the language menu (for example `1,234.56` to `1.234,56`) now
  rewrites at once the figures in positions, open orders, balances, trade, funding and order
  histories, TWAP, the order book, desktop and mobile account summaries, order entry summaries and
  TP/SL estimates, the order confirmation, the market header, Earn, Portfolio, Referrals and the
  other dashboard pages, Deposits & Withdrawals and the position labels on the chart. Most of them
  used to keep the previous format until their data changed. See
  [ADR 0036](docs/adr/0036-render-time-number-formatters.md).
- Figures that were formatted by hand now follow the number-format setting as well:
  - staking amounts and ratios, vault amounts, and bridge amounts and wallet balances;
  - the mobile market bar's 24h change and the mobile trade view's change percent;
  - order fee rates (with the `1.234,56` format, `0.0450% ($1,23)` now reads `0,0450% ($1,23)`),
    slippage, Scale size skew and the TP/SL risk/reward ratio;
  - filled sizes in order notifications, available balances in Transfer and Send, the desktop order
    form's position size and the minimum withdrawal message;
  - order-book price grouping options, the TWAP activation hint and the Mid buttons' screen-reader
    names;
  - the deposit wallet balance and fee, the amount of a deposit in progress, the pending funds
    operation amount and the Vault review amount, which now show the amount as submitted (`0005`
    reads `5`);
  - the slippage range in Settings.

  Most keep their exact digits and rounding, so only the separators change; a tiny staking ratio
  now reads `0%` instead of `—%`, and slippage and Scale size skew show at most 3 and 4 decimals.
  With the default format,
  figures that had no thousands separator gain one (`+2345` becomes `+2,345`). Bridge send amounts
  from 99,999.5 up no longer appear in exponent notation. Atomic amounts and operation references
  stay unformatted. See [ADR 0037](docs/adr/0037-exact-decimal-display-separators.md).
- Dates in the referral histories, staking rewards, actions and lock times, the funding history
  range, open orders, Earn interest, the bridge success screen and the pending-operation details
  now switch to the new language at once instead of keeping the previous language until their
  data changed.
- The desktop footer clock keeps time again. It used to stay at the minute the footer appeared,
  even after a language switch; it now changes at the start of every minute, follows a language
  switch at once with Latin digits, and pauses while the page is hidden, catching up as soon as
  the page is visible again.
- The Vaults page shows its fetched time in the new language's format right after a language
  switch; it used to keep the previous format until the next refresh. The portfolio performance
  chart likewise rewrites the selected point's date after a language switch, and its axis labels
  and selected value after a number-format change, instead of keeping the previous format until
  the history, period or chart size changed.
- `Terminal Tests` runs the geo API handler and client tests (`geo-api.test.ts`). They replaced
  `geo-server-functions.test.ts` on 2026-09-13, but the geo step still listed the deleted file,
  which vitest reads as a filter that selects nothing, so the step passed with one test file fewer
  than it listed. `scripts/ci-workflows.test.mjs` now fails when a workflow passes vitest,
  Playwright or `node --test` a path that matches no file.
- A notification that waited behind others and came back to the front while the pointer was
  holding the stack open (or while the page was hidden) no longer disappears the moment the
  pointer leaves; it now gets its full time on screen. This affected order results as well.
- The chart now formats prices by Hyperliquid's price rules for the market: each price is shown with
  at most five significant figures and no more decimals than the market allows, and whole-number
  prices are never cut, so HYPE around $90 reads `90.086` and BTC at its current price shows whole
  dollars.
  Each chart load or rebuild (first load, language or number-format change, recovery) used to take
  its precision from whatever digits the mark price had at that moment, so the same market could
  show 2, 3 or 4 decimals. When a price crosses a power of ten, its precision changes without
  reloading the chart. See [ADR 0035](docs/adr/0035-chart-price-precision-from-market-rules.md).
- Signing up with email no longer shows Privy's "Creating your wallet" and welcome screens next to
  the terms dialog. The wallet is now created in the background after the email code is accepted,
  and the terms dialog opens only after the login window has closed and the new wallet is ready.
  While the wallet is being created the page waits instead of asking you to reconnect. If it is
  not ready after 20 seconds, a "Wallet not ready" dialog offers Retry and Disconnect, Reconnect
  wallet also retries, and Disconnect now works for an email login that has no wallet yet. The
  terms dialog's reconnect and verification-error states offer Disconnect as well. Privy can still
  show its own creation screen when its wallet service does not start within 30 seconds; until
  that service is ready, Reload page remains the only recovery. See
  [ADR 0033](docs/adr/0033-silent-email-wallet-creation.md).
- In the light theme, browsers that tint their toolbar or status bar from the page's theme color
  (Safari 15 and later, Chrome on Android) now use white like the page header instead of the dark
  terminal teal. The theme color follows the theme chosen in Settings from the first paint and on
  every switch; the dark theme and the installed app's manifest color stay `#0F1A1F`.
- The Vault dialog shows an unknown result in amber with the unknown glyph instead of a red error
  icon, and an API wallet signature you declined shows a neutral cancelled glyph, because nothing
  was submitted.
- The website's copy now matches the product: it no longer calls the terminal open source, MIT
  licensed or self-hostable (the repository is private and the Terms forbid redistribution), shows
  Hyperliquid's fee together with the 0.01% builder fee, no longer claims 50× leverage, "no
  email" or "no backend", lists the current wallets and the Arbitrum USDC deposit, fixes the footer
  anchors on inner pages and drops the placeholder blog post. The hero screenshots show the Sairn
  terminal and are served from hashed paths. A release runbook is in `deploy/website/README.md`;
  the website has not been released since 2026-07-19.
- The support page and product docs describe the current phone linking (scan a short-lived QR
  code from the desktop header, where available) and USDC deposits from Arbitrum, instead of a
  pairing code and a built-in bridge; the legal documents carry the date of the Sairn rename.
- With a wallet connected, the desktop header no longer overlaps between 1182px and about 1450px:
  in Spanish and French the deposit button covered More (clicking More opened the deposit dialog)
  and Settings could be pushed off screen. The header now switches to its compact layout at 1379px
  instead of 1181px, and a deposit button that is unavailable shows only its icon, with the reason
  in its tooltip. On 1280px and 1366px screens the connected header therefore shows Trade,
  Portfolio and Earn with the rest in More, and the disconnected header shows the language icon
  without its name. See [ADR 0013](docs/adr/0013-desktop-navigation-collapse.md).
- On phones, Vault cards no longer run off the right edge of the screen when the list contains a
  long Vault name, so APR, equity, age and the performance line stay visible; a long name wraps onto
  more lines instead of being cut off, on phones and in the desktop table alike. On desktop, the
  Vault and Leader column headers line up with their columns. A Vault's mark now skips punctuation
  and emoji, so `[ Systemic Strategies ] …` shows `SY` instead of `[`.

- On phones, the Vaults, Vault detail and Referrals pages (including referral invitation links) now
  keep the same 16px side margin as Staking, Earn and Portfolio instead of pressing a rounded panel
  against the screen edges. Vault cards show each value under its label, so leader addresses stay
  complete at the narrower width. The three referral steps (Trade, Create code, Invite traders)
  now wrap onto more lines instead of being cut off with an ellipsis, which the narrower width had
  started to do in Chinese and several labels already did in English and French.

- On phones, the Referrals page shows your whole referral code, wrapping a long code onto another
  line instead of cutting it off. At 320px the referral card no longer grows 25px wider than its
  column, where the panel cut off its right edge. Chinese step labels no longer leave a single
  character on a line of its own.

- The Vaults list no longer repeats its Vaults title as a group heading. When Vaults are not
  classified as official or user, or the Deposited or Leading filter is on, the list is a single
  group with no heading; a classified list still shows Official Vaults and User Vaults.

- On a Vault's page, the Account value or PNL figure sits above the chart instead of on top of it,
  where the line could run through the number. In Chinese, the page's notices say 金库 like the rest
  of the page instead of the English word Vault.

- Mobile navigation now finishes closing the menu before switching pages, while preloading the
  destination during the exit animation to avoid the menu disappearing abruptly.

- The Privy login window now follows theme changes immediately, while unchanged wallets keep
  their connection instead of reconnecting on each toggle.

- Error messages follow the interface language. The order and cancellation rejections that
  Hyperliquid documents (such as tick size, minimum order value, insufficient margin, reduce-only,
  post-only, open-interest caps, oracle price limits and maximum position), not having enough cross
  margin to decrease leverage, an expired action and a required first deposit are translated and
  keep the amounts, prices and account address the exchange reported. As on the official terminal,
  an order rejected for insufficient margin while the account holds an opposite position suggests
  Reduce Only. Any other exchange message is still shown word for word, but no longer cut to its
  first line or 100 characters, and a rejected Market Close or Close All no longer repeats each
  market's message on its summary line. Wallet, signing, network and other failures that do not
  come from the exchange show a translated explanation instead of English technical text. Trading
  notifications and dialog errors that are already on screen change language with the page; short
  confirmations that close by themselves keep the language they opened in. See
  [ADR 0024](docs/adr/0024-translate-action-errors-at-render.md).
- Vault action errors, staking amount errors and the API wallet name check, expiry and status labels
  are no longer blank. The helpers that built them returned empty text in every language. A Vault
  transfer the exchange rejects shows the exchange's reason, and a Vault request that fails on the
  network is reported as a failed operation, not as a change of wallet or network.
- On phones, a leverage change made in the leverage drawer is reported under Adjust leverage. Its
  notifications were titled Margin mode even when the margin mode did not change.
- An order that the exchange rejected or canceled after it was submitted shows the reason in words,
  such as a rejection for insufficient margin, instead of a status code such as
  `perpMarginRejected`.
- The chart reports a translated reason when market history cannot be loaded instead of the
  network error text.
- The Previous, Next and page labels of the history tables, the Clear search button, the
  screen-reader names of the notification region and its close buttons, the embedded wallet's Agent
  approval prompt, the LI.FI credit and the bridge quote countdown are translated.
- The Docs page no longer shows its placeholder table of unfinished guide links, whose entries all
  pointed nowhere, or the note telling authors to replace them.
- The Quick Links on the Support page, and its other link to Troubleshooting, now jump to their
  section and stop below the header on desktop, on testnet and on phones. Headings had no anchor,
  so these links did nothing.
- Italic text on the Docs and Support pages no longer shows its underscores or asterisks, and a
  numbered list with nested bullets keeps one numbering instead of restarting at 1 for every entry.
- Arabic, Spanish, French and Hindi translate 12 more strings that fell back to English, including
  the mobile order book's `Total` column header, the TWAP trigger hints and the Display and
  language menu. Two English source entries that were empty are filled.
- A request for a missing file with a longer extension, such as `/missing.webmanifest`, or for a
  file whose name starts with a dot, such as `/.env`, now returns Not Found from CloudFront, the
  application server and the Service Worker instead of the application page.
- Setting the computer's clock back no longer keeps stopped market or account data looking live.
  Prices, order books, market contexts and account streams that stop updating are marked stale
  after their usual threshold (for market contexts about 25 seconds while the page is visible)
  whatever the clock does, and order books and market contexts that keep arriving are no longer
  held back for as long as the clock was moved back. Staleness thresholds and reconnection are
  unchanged.

- Setting the computer's clock back no longer leaves order cancellations, order edits and TWAP
  cancellations waiting for confirmation for as long as the clock was moved back. A fresh
  open-orders or active-TWAP update confirms them as usual, a request with no answer is reported as
  unconfirmed after the usual 15 seconds, and an update that arrived before the request is no longer
  taken as its result. A connection that stops sending data is still reconnected, and after a change
  of order-book grouping the book waits no longer than its usual five seconds for the previous
  grouping to close. Pending orders that are shared between browser tabs still follow the
  computer's clock.

- On phones the Market Close and Limit Close sheets have a close button again. Since the redesign
  they could only be left by swiping down, tapping outside or pressing Esc, and the only button on
  the sheet was the confirm button. The close button takes the place of the `Price: Market` and
  `Limit` labels in the sheet header, which repeated the title.
- The leverage slider in the desktop Adjust leverage dialog and the mobile leverage sheet no longer
  moves under the pointer when a drag crosses 10x. The high-leverage warning below the field used to
  appear or disappear in the middle of the drag, which moved the centred desktop dialog by about
  35px and the bottom sheet by about 70px. The warning now keeps the state it had when the drag began
  and follows the released value. Typed values and arrow keys still update it at once, and Confirm
  still submits the released value.
- On the desktop order form the size slider no longer jumps up or down while it is being dragged.
  The size message under the quantity field (`Min order $10`, `Enter size`, `Exceeds max size`)
  used to appear or disappear in the middle of a drag and move the slider row by 24px. A message
  that was not showing when the drag began now waits until the slider is released, and one that
  was showing keeps its line, at the same height, until then. Whether the order can be submitted is unchanged.
- Dragging a size or leverage slider no longer snaps back to where it started. In an embedded
  browser a real mouse could report that the slider lost the pointer a few milliseconds before the
  button was released, and the slider treated that as a cancelled drag, so most drags were thrown
  away. Losing the pointer is no longer a cancellation: the drag keeps following and the release
  applies the value as usual. The slider also records why its last drag ended, to make any further
  report of a jump answerable from the page.
- In the dark terminal, dropdown menus, tooltips, toasts and the desktop market selector use a raised
  surface in the terminal's own hue (`#212d33`) instead of the shared purple-grey default, and the
  scrim behind an open dialog no longer tints the page navy. The new surface has the same luminance
  as the old one, so text contrast is unchanged. The disabled `Reset` entry of the language menu is
  legible in dark mode (60% white instead of 12%).
- The header `More`, account and language menus, the display menu and the order-type menus share
  one look: 12px corners, 4px padding, 34px entries with 8px corners in IBM Plex Sans, and 44px
  entries on phones. Previously the corner radius was 10 or 12px, entries were 34 or 36px tall and
  the order-type menus opened in Inter under an IBM Plex Sans trigger. The language menu now uses
  the standard menu shadow and open animation, and its disabled `Reset` entry is legible in light
  mode as well.
- Every desktop dialog has 16px corners and a 1px edge. Settings, leverage, margin mode, account
  mode, wallet, connection and asset-information dialogs previously had 6 or 8px corners, and most
  dialogs had no edge at all, so in the dark theme they blended into the page. Phone sheets without
  their own design default to 16px top corners instead of 6px.
- Hovering the header `Connect Wallet` button changes only its fill. It used to fade the whole
  button to 90% as well, which in the dark theme cancelled the brighter hover fill (the button got
  slightly dimmer instead) and snapped instead of animating; the press scale now animates too. The
  order form's `Connect Wallet` button now brightens on hover in the dark theme, where its hover
  fill used to equal its resting fill.
- Linking a phone no longer refuses an account whose whole balance sits on a builder dex: the
  desktop check reads every perp dex before it reports `No balance on Hyperliquid`. When a balance
  cannot be read, or Hyperliquid answers with an incomplete snapshot, the dialog says the account
  could not be checked, that nothing was signed, and offers `Retry check` instead of that message
  or a raw network error.
- The pairing page is served with `no-store` and `no-referrer` on the CloudFront host, as it was on
  the previous host (takes effect with the next release of the edge functions).
- A scanned pairing link leaves the address bar as soon as the page starts loading instead of after
  the application code has downloaded, including links whose path uses different letter case. The
  pairing page always loads from the network rather than from the offline shell cache. When a link
  cannot be removed from the address bar, the page now explains what to do in the user's language
  instead of staying blank.
- Modals and drawers now animate in even when a store change mounts them already open, and
  store-driven global modals, the order confirmation, reverse and close-all dialogs stay mounted
  for their exit transition instead of vanishing; the position, order-confirmation and cancel-all
  dialogs no longer suppress those transitions.
- The lazy global modal chunks warm during idle time after the terminal settles, so the first
  Market Close, settings, swap, transfer, send or command-menu open no longer shows the
  shared loading spinner.
- The mobile Markets view stays mounted after its first visit, so switching to Trade or
  Account and back reuses the existing TradingView chart instead of rebuilding it.
- Visitors without a stored Privy session now see `Connect Wallet` on the first rendered frame
  instead of a brief `Connecting...`, dashboard pages resolve the account menu before revealing,
  compact headers keep ENS names, the utilities menu has its own accessible name, and connected
  headers no longer show duplicate theme, language and settings controls while the market loads.
- The terminal no longer stays blank when the persisted locale and the startup fonts become
  usable between its first render and its readiness effect, which reliably happened in
  development builds where React runs effects twice.

### Known

- Some figures still ignore the number-format setting: the position size on chart position lines
  (no grouping, a `.` decimal point), the `0.00` that Swap shows before a quote arrives, and counts
  written by Lingui plurals such as `1,234 orders`, which follow the interface language instead.
  The other hand-formatted figures listed here before now follow the setting (ADR 0037). Funds
  notifications keep the number format they were raised with.
- Mobile pairing stays compiled out in production: both `VITE_MOBILE_PAIRING_*` flags remain off
  until the physical-device acceptance for the client-only transfer (ADR 0015 D7, option B) has
  been run.

### Changed

- Refreshing the trading terminal now reveals the page as soon as its first-render pieces
  have loaded instead of about 300 ms later, on warm and cold loads alike.
- Desktop widths from 1001px to 1420px now stack the trading panel above the order book and
  account information in a wider right column, with the account table beneath the chart column,
  matching the reference terminal. Saved desktop layouts for that breakpoint reset to the new
  default; wider layouts are kept.
- Removed startup skeletons: refresh now waits for the persisted locale, then shows real chrome and market content without route or language flashes.
- The market header metric row now appears once with the first market snapshot instead of
  reflowing from dashes to values, on refresh and on market switches.
- Webfonts are now declared with `font-display: block`, and startup waits (bounded) for the
  preloaded Inter and IBM Plex faces, so navigation, market names, badges and the market
  metrics no longer shrink when the fonts arrive.

- Dashboard startup now shares each page’s frame, responsive navigation and fixed
  desktop footer, preserving route-specific canvas colors, widths and padding.

- Mobile startup placeholders now share the six real mobile surfaces and terminal
  frame, including route labels, persisted tabs and the disconnected order controls.

- Desktop account startup placeholders now share the real tab header and disconnected
  overview, including five formatted zero values and locale-aware runtime tabs.

- Desktop order-entry startup placeholders now share the real panel header, default
  field frames, action button and summary chrome, keeping their geometry stable as
  the trading interface becomes ready.

- Desktop order-book startup chrome now shares the real column headers, side
  containers, grouping trigger and spread row, with matching tab-strip geometry.

- Desktop startup placeholders now share the real top navigation, footer and outer
  frame, including compact navigation, hidden Soon labels, footer dividers and an
  invisible clock slot. The anonymous Connect Wallet button now has the same
  144px minimum width as its connecting and loading states.

- Desktop market headers and favorites now share their real display components with
  startup placeholders. Unknown placeholder text now reserves typical value widths
  invisibly, while runtime placeholders show known route names and market kinds
  and select the matching favorite. Market statistics use title-case labels and content-sized
  columns with 32px gaps to fit all six perpetual metrics at 1440px; horizontal
  scrolling remains available at narrower widths. Mobile details use the same labels.

### Performance

- Warm terminal visits save the query cache synchronously after restore when the page
  hides or leaves, and can seed a complete market catalog up to seven days old while
  normal freshness checks refetch it. The general client cache still expires after 24 hours.
- Service Worker v9 serves a shared application shell and separately cached document
  pages immediately while refreshing them in the background. Referral and server routes
  bypass this cache; the first navigation after a release may use the previous shell.
- Navigation refreshes clone cacheable HTML before awaiting cache storage, so a page
  consuming its first network response cannot prevent the shell from being saved.
- Mobile startup defers the retained Markets view with React Activity while Trade
  renders synchronously. Adaptive modals share a media query for their 768px breakpoint,
  avoiding viewport-width layout reads even when closed.

### Added

- Email wallet export in the account menu and Settings, with exact-owner checks;
  compact layouts retain email identity, and Send identifies the Hyperliquid network.

- Cumulative order-book depth tooltips for mouse, keyboard and touch selection,
  preserving ordinary click-to-fill and touch scrolling. See
  [order-book interaction behavior](docs/orderbook-hover.md).
- A shared Animate Orderbook preference for new-level pulses and quantity-change
  feedback across desktop and mobile. System reduced-motion settings take
  precedence. See [animation behavior](docs/orderbook-new-level-animation.md).

- The production build now also prerenders a client-rendered application shell
  (`_shell.html`) and static HTML for the document routes, and
  `pnpm --filter @gatu/terminal serve:spa` serves the client output like a CDN.
  The Nitro server remains the deployed shape; static hosting still requires a
  host that routes `/api/*` to the server handlers. See
  [ADR 0005](docs/adr/0005-spa-static-shell.md).
- Geo checks call `/api/geo` and `/api/referral-geo` and client error reports
  post to `/api/client-error-report` instead of TanStack server functions, so
  the same handlers can run on an edge runtime. `/build-meta.json` is also
  written as a static file at build time. `serve:spa --api <origin>` proxies
  the server-only paths for local end-to-end checks.
- Runtime server rendering is off: the production server answers navigations
  from the prerendered shell and document pages, keeps the route-rule security
  headers, answers `/_serverFn/*` with 404, answers wrong-method or unknown
  server paths with 405/404 instead of a page, and keeps
  `POST /client-error-report` as a temporary alias. Deployment health checks now also probe `/api/geo`
  with the production IPdata key. See [ADR 0005](docs/adr/0005-spa-static-shell.md).
- The same API handlers can run on an AWS Lambda function URL behind CloudFront
  (`pnpm --filter @gatu/terminal build:lambda`), and `deploy/cloudfront/` holds the
  CloudFront Functions, header policies, distribution generator and static deployment
  script for the S3 + Lambda target that retires the EC2 server. Browser `POST`
  requests to the same-origin API now carry `x-amz-content-sha256`, which CloudFront's
  signed Lambda origin requires. The first CloudFront releases ran on the
  `*.cloudfront.net` domains; since 2026-09-15 `app.gatu.ai` and `testnet.gatu.ai` point at
  the distributions (`deploy.mjs aliases` attaches the hostnames and the ACM certificate),
  with the EC2 server kept for one release cycle as the rollback. The edge now serves the shell and
  document pages from cache for a minute with background refresh, and TradingView's
  content-hashed bundles are immutable instead of revalidated on every chart load.
  The build writes the trade startup chunks into the shell as `modulepreload` links,
  the bootstrap entry prefetches `/api/geo` before the wallet runtime loads, and the
  Lambda answers `GET /api/health` for a five-minute keep-warm schedule. The shell also
  preloads the TradingView loader on desktop widths and hands surface-specific startup chunks
  and the chart iframe's main bundles to the bootstrap entry, so phones no longer download
  desktop panels or chart bundles up front; the loader is cached as immutable behind its
  commit query. Dashboard routes now hydrate against the prerendered terminal skeleton
  instead of discarding it (no more recoverable-error reports per dashboard navigation),
  the bootstrap entry stays dependency-free until the mobile credential scrub, and the
  leaderboard API is cached at the edge with a 30 s function timeout so the first load no
  longer times out.

- Repository cleanup: removed eleven modules nothing imported (three wallet icons, the
  superseded leverage control, four unused UI hooks, the close-toast helper, the
  `order-entry-calcs` re-export barrel and the unused hl-react test provider), the root
  `vercel.json` left over from the terminal's Vercel period, and moved the mobile wallet
  PWA scratch notes under `research/`. `pnpm check` is clean again (compiled Lingui
  catalogs are ignored, `createLazyComponent` no longer uses `any`) and now runs in CI.

- A stricter candidate Content-Security-Policy (image sources limited to known hosts, no
  `blob:` scripts) can be sent in report-only mode by the edge, with violations logged by a
  dedicated report receiver Lambda; the edge sends the header whenever
  `deploy/cloudfront/edge-config.json` names the receiver URL. See ADR 0007.
- The report-only policy names the prerendered pages' inline scripts by `sha256` hash instead
  of `'unsafe-inline'`: the build lists the hashes, the release writes the current and previous
  sets into the CloudFront Function, `deploy.mjs sync` refuses to upload pages the live policy
  does not allow, and `verify` checks every page against the live header. The edge enforces the
  hashed `script-src` (no `'unsafe-inline'`, no `blob:`, violations reported) and the narrowed
  `img-src` (known hosts only) since the same day; `cspScriptHashes` and `cspImageSources` in
  the edge config switch either back to report-only, and the report-only header is omitted while
  it would repeat the enforced policy. See ADR 0007 and
  [the inline script hash plan](docs/csp-inline-script-hashes-plan.md).

### Changed

- Pull requests target `dev`, and only `dev` is promoted into `main`. Pull request checks use
  about half the GitHub Actions minutes and finish sooner
  ([ADR 0016](docs/adr/0016-dev-first-pull-requests-and-ci-tiers.md)): a newer push cancels the
  superseded run of the same pull request; the unit and release-tooling tests moved out of the
  build matrix into `Terminal Tests`, which runs them once instead of four times; type check, Biome
  and the translation catalog check share one `Static Checks` job; the website and brand job runs
  only when its inputs change; browser regressions run as two parallel shards. Pull requests
  build the terminal once with both pairing switches off, and the other three switch combinations
  build for pull requests into `main`, for `v[0-9]*` or `cloudfront-[0-9]*` tags, and on a manual run of
  `Production Builds`.
- All-market statistics now arrive on the public WebSocket's compact `pac`/`sac` channels (one
  compressed frame each, about a sixth of the bytes of `allDexsAssetCtxs`/`spotAssetCtxs`) whenever
  the browser can inflate them; a stream that cannot be decoded falls back to the plain channels for
  the session and reports once. Spot contexts are matched by market name.
- The order book no longer waits for a new WebSocket connection and a subscribe round trip after
  the terminal renders: trade routes open the pooled full-book stream for the URL market while the
  market catalog loads, and the panel that subscribes next receives the freshest snapshot at once.
- The first real terminal render no longer waits on React's Suspense fallback throttle: the
  client runtime gate switches synchronously once the wallet runtime module has loaded, and the
  trade entry routes resolve every lazy piece of the first render (user menu, panels, chart,
  default positions tab, footer, overlays) while the market catalog loads. The market-loading
  workspace draws the same frame as the shell instead of empty panels.
- The prerendered application shell now draws the terminal's real frame (navigation,
  market header, order book and order-entry chrome, account tabs, footer) with `-`
  placeholders instead of an empty grid, so the first paint already looks like the terminal
  while the runtime loads. Labels are English until the localized page replaces the frame.
- The header shows `Connect Wallet` immediately for visitors without a stored Privy session;
  `Connecting...` now appears only when a session is being restored or recovery is due.

- Desktop panels retain aligned chart, market-data, order-entry and account
  boundaries during resizing. Mobile order-entry and its adjacent book grow with
  the form, with the page owning vertical scrolling. See
  [layout behavior](docs/desktop-grid-layout.md).
- Desktop and mobile order forms share draft fields and summaries. TWAP puts
  quantity before duration and groups optional trigger and price controls behind
  Advanced Settings. See [order-form parity](docs/order-entry-surface-parity.md).
- Mobile market selection has larger touch targets and bounded market names;
  long Trade and Markets data lists use page-level scrolling where appropriate.
- Headline prices use the current asset context's midpoint, falling back to its
  mark price when the midpoint is absent. The compact book uses the server
  midpoint without that fallback. See [price-source reference](docs/price-source-audit.md).
- Account summaries use consistent mode names and metric scope across desktop
  and mobile, including eligible collateral and server LTV in portfolio leverage.
  Funding forms share exact-amount handling and clearer requested-action
  feedback. See [account overview](docs/account-overview.md),
  [deposits](docs/cctp-deposits.md) and [withdrawals](docs/withdrawals.md).
- The repository, documentation, root package and the API-skill installer now
  use the `gatu` name; the installer bin is `gatu-install-hyperliquid-api-skill`.
  An orphaned `hypeterminal:recent-wallets` browser-storage entry is removed on
  startup.

### Fixed

- The mobile startup placeholder now mirrors the real mobile terminal: the same
  header controls, market bar, trade/book split, order-form frame, book chrome,
  positions tab row and bottom nav, drawn from class constants the real
  components also consume (`mobile-chrome-classes.ts`), so nothing moves when
  the terminal mounts. It highlights Positions and Trade by default and stays
  neutral for state it cannot know (side, market, values); the runtime loading
  placeholder additionally uses the active locale and the saved tab selections.

- The TradingView loader is served under a content-hashed file name
  (`charting_library.<hash>.js`) that the build emits and the shell preloads. The previous
  immutable `?v=<commit>` object could pin a stale library body for a year, because the edge
  cache key ignores the query string; the plain `charting_library.js` revalidates again.
- The Portfolio summary shows a dash for Max Drawdown again instead of a fabricated `0.00%`; the
  metric stays intentionally unavailable until a cash-flow-adjusted series exists.
- A wallet runtime chunk that failed to load after hydration left the static shell on screen
  forever, because the runtime gate's store snapshot did not change on failure; the loader now
  publishes every outcome as a new snapshot so the error boundary receives the failure.
- The order book's replayed first snapshot keeps its original receipt time and ignores frames of
  other coins sharing the same transport, so a replay never counts as newer than it is and cannot
  be poisoned by another market; the subscription confirmation no longer resets that time to the
  present, and the stale flag is computed when the data is committed.
- The CloudFront release keeps every inline-script hash the edge still serves:
  `deploy.mjs functions --origin <origin>` reads the live pages and retains their hashes next to
  the new build's set, so an upload that failed between two releases can no longer leave a served
  page blocked by the enforced Content-Security-Policy. `reupload` rewrites object metadata as an
  in-bucket copy instead of uploading the local body, so it cannot publish an unguarded shell.
- The CSP report receiver keeps only the origin and path of reported URLs (query strings,
  credentials and referral codes are dropped, `/join/<code>` collapses to `/join/*`), accepts at
  most ten reports per request, and meters its per-minute budget by reports instead of requests.
- The leaderboard API waits for a stale refresh inside a Lambda invocation instead of starting a
  background refresh the runtime may freeze, falling back to the stale snapshot when the refresh
  fails; the edge's stale-while-revalidate keeps responses fast.
- The shell preload injector is idempotent (a second run reproduces the same shell), the static
  startup budget closure includes the `preload-trade-terminal-surface` chunk so the shell preloads
  it, and dashboard routes no longer prefetch the desktop trade panels and chart bundles.
- The compact market-context streams are decoded as a complete snapshot followed by changed-field
  deltas that merge into one accumulated view (the first release treated every frame as complete),
  validate every consumed field, decode strictly in order with a bounded backlog, stop decoding once
  unsubscribed, reject a frame that fails before the server confirmation, reset on a transport
  disconnect so every reconnect must deliver a complete snapshot, treat any malformed delta entry as
  a format change that triggers the fallback, and keep that fallback to the plain channels for the
  whole page session; the runtime market-loading frame renders its labels through Lingui.

- The TradingView chart no longer inserts Google Analytics on the 2% of loads the vendored
  library samples: its internal feature flag `14851` is disabled in `CHART_DISABLED_FEATURES`
  (the chart Content-Security-Policy already blocked the loader). See
  [runtime guardrails §4](docs/runtime-guardrails.md).
- Zod's JIT parser is disabled before any schema exists: application and `hl-react` modules
  import Zod through `src/lib/zod.ts` and `packages/hl-react/src/zod.ts`, which switch it off
  first. Building the first object schema no longer probes `new Function`, which the edge
  Content-Security-Policy blocked and reported as an `eval` violation on every page even though
  Zod fell back to its ordinary parser.

- Reduced repeated order-queue render code so deployment builds retain more
  room under the existing trading-page bundle budget, preserving status badges,
  warning priority and individual order feedback. See
  [performance acceptance criteria](docs/terminal-performance-baseline.md#order-queue-rendering-and-deployment-headroom).
- Loading, stale and recovering data retain quiet placeholders. Empty-account
  conclusions require complete, current snapshots, while action availability
  remains independently guarded. See [mobile data presentation](docs/mobile-data-presentation.md).
- Order-book rows remain complete at changing heights; grouped and fast/full
  feeds cannot contaminate one another, and stale or cached rows cannot fill an
  order. Compact books use the incremental feed with the public fast-feed fallback.
  See [layout rules](docs/orderbook-layout.md) and
  [transport remediation](docs/terminal-review-remediation.md).
- Late order results and session changes cannot erase newer drafts. Manually
  cleared limit prices stay empty until an explicit action rearms prefill, and
  slider commits use the actual quantity. See [draft lifecycle](docs/order-draft-lifecycle.md)
  and [slider interactions](docs/slider-interactions.md).
- Email trading uses the exact active embedded owner wallet; ordinary email
  trading no longer requires local Agent registration. Legal acceptance, signer
  readiness, funding and builder-fee approval remain separate gates. See
  [email signing](docs/email-trading-signing.md) and [onboarding](docs/trading-onboarding.md).
- Locale changes update mounted presentations, and document navigation preserves
  application providers. Root stylesheet placement remains stable during hydration.
  See [translation behavior](docs/i18n-presentation.md).
- Browser fixtures use separate dependency caches, and development modules
  revalidate after graph changes. Wallet testing can open the system browser via
  `pnpm dev:browser --port 3006`. See [local development](docs/tutorials/local-development.md).
- Mobile pairing rejects ticket re-registration and protects release switches
  with verified edge gating. Standard deployment and optional strict promotion
  have distinct evidence requirements. (Superseded: the server ticket and that
  EC2 release procedure were later removed; see the client-only pairing
  transfer entries above.)

### Notes

- The price-source entry above supersedes the earlier Unreleased claim that the
  ticker and book midpoint share default `l2Book` data. Grouped ladder prices are
  not the headline-price source; lifting grouping state into the ticker is no
  longer the proposed follow-up.
- SSR starts with the default English catalog and `lang`/`dir`; the browser
  restores the persisted locale. Server-rendered locale parity still requires a
  server-readable locale source.
- Pairing flags remain off when unset. Automated protocol and release checks do
  not establish real-device camera, PWA or wallet approval success; those results
  belong in the [device validation record](docs/mobile-phone-access-device-validation.md).
