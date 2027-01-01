# First-Time Trading Onboarding

This document is the canonical runtime contract for the first-time trading
flow. Keep it aligned with the terminal implementation and its regression
tests whenever wallet connection, legal status, Agent registration, balance
loading, or deposit behavior changes.

## Official References

- [How to start trading](https://hyperliquid.gitbook.io/hyperliquid-docs/onboarding/how-to-start-trading)
- [Exchange endpoint (`approveAgent` and `approveBuilderFee`)](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint)
- [Nonces and API wallets](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/nonces-and-api-wallets)
- [Builder codes](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/builder-codes)
- [Bridge2](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/bridge2)
- [nktkas SDK `usdcRouting`](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/info/_methods/usdcRouting.ts)
- [Circle: Transfer USDC from Arbitrum to HyperCore](https://developers.circle.com/cctp/howtos/transfer-usdc-from-arbitrum-to-hypercore)
- [Circle: Transfer USDC with CctpExtensionV2](https://developers.circle.com/cctp/howtos/transfer-usdc-from-arbitrum-to-hypercore-with-cctp-extension-v2)
- [Circle: CCTP-enabled HyperCore transfers](https://developers.circle.com/cctp/concepts/cctp-on-hypercore)
- [Circle: USDC contract addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses)
- [Privy React setup](https://docs.privy.io/basics/react/setup)
- [Privy connected-wallet lifecycle](https://docs.privy.io/wallets/wallets/get-a-wallet/get-connected-wallet)
- [Privy authentication tokens and session restoration](https://docs.privy.io/authentication/user-authentication/tokens)
- [Privy login callbacks](https://docs.privy.io/authentication/user-authentication/ui-component)
- [Privy embedded-wallet confirmation UI](https://docs.privy.io/recipes/react/manage-wallet-UIs)
- [TanStack Query `useQuery` status contract](https://tanstack.com/query/latest/docs/framework/react/reference/useQuery)
- [TanStack Query focus refetching](https://tanstack.com/query/latest/docs/framework/react/guides/window-focus-refetching)
- [WebKit page cache lifecycle](https://webkit.org/blog/516/webkit-page-cache-ii-the-unload-event/)

Documentation review note (2026-09-22): the Hyperliquid API index reports a
last update of approximately one month ago and was rechecked for this change.
The current public index, onboarding page and Exchange Endpoint page still do
not document `legalCheck` or `acceptTerms2`; those two operations remain a
version-locked SDK/frontend contract in this repository. A 2026-09-23 read of
the official terminal bundle (`app.hyperliquid.xyz`, no account, no signing)
maps a pending `legalCheck` to its `acceptTermsLoading` trader state: the order
button keeps its normal form, funds entries are disabled with static labels,
and no verification banner is rendered.

Hyperliquid's public API documentation does not currently describe
`legalCheck` or `acceptTerms2`. The pinned SDK exposes `legalCheck`, while the
application maintains the typed `acceptTerms2` adapter. Treat both as a
version-locked frontend contract: validate every response strictly, fail
closed on unknown restriction codes or schema changes, and run contract
checks whenever the SDK is upgraded.

## Required Sequence

The terminal must preserve this ordering:

1. **Connect and authenticate the owner wallet.** Privy or the selected wallet
   provider owns the wallet connection and authentication prompts. An email
   session's embedded owner wallet is created silently by the application
   after login, never by Privy's login window; see
   [Email Registration and Direct Signing](#email-registration-and-direct-signing).
2. **Verify legal status.** Query Hyperliquid `legalCheck` for the selected
   owner. Unknown, failed, or restricted responses fail closed and must not
   fall through to trading setup. The dialog is presentation only: every
   `ExchangeClient` write revalidates the exact master owner at the shared SDK
   execution boundary, including Agent-only sessions and direct embedded-wallet
   Agent approval.
3. **Accept required policies.** The blocking legal dialog requires both
   policy acknowledgements. Acceptance signs and submits Hyperliquid's
   `acceptTerms2` request, then re-queries `legalCheck` before continuing.
   Email sessions sign through Privy's exact embedded-wallet address after the
   application policy review, with the duplicate per-call confirmation UI hidden.
   Identity and environment are rechecked
   before signing, after signing, after server confirmation, and before the
   legal cache is updated.
4. **Select the trading signer.** An authenticated email session uses its exact
   active Privy embedded owner wallet directly for L1 trading and user-signed
   actions. It does not create or approve a local Agent for ordinary trading,
   and Agent storage or `extraAgents` availability cannot authorize or block
   that signer. Missing or mismatched embedded wallets fail closed without
   falling back to a connected wallet or stored Agent. External wallets and
   Agent-only sessions retain the Agent flow below.

   **Establish an external-wallet trading connection.** A user must explicitly invoke
   **Enable Trading** before the connection dialog is presented. The connection
   approves Hyperliquid's unnamed default Agent (`approveAgent` without
   `agentName`), as the official terminal's Establish Connection does
   ([ADR 0038](adr/0038-unnamed-default-agent-for-trading-connection.md)); named Agents belong only to the API wallet page and
   Link mobile device, where the account's named-Agent cap applies. Only a
   settled `userRole` answer for the stored key (role `agent` for this exact
   owner, or not) may establish whether the locally stored key is approved;
   the default Agent never appears in `extraAgents`. Loading, refreshing,
   absent, and failed answers remain non-definitive and must not trigger
   `approveAgent`. A connected owner without any local key needs a new
   connection and asks the exchange nothing. This onboarding dialog applies to external-wallet trading.
   Explicit API-wallet management and desktop linking remain separate
   owner-approved operations. An embedded wallet may hide a duplicate Privy
   confirmation only when that entry point already completed its own application
   permission review; other Agent approvals retain confirmation by default. The
   desktop Link mobile device dialog is such an entry point: its approval runs
   only from the reviewed "Approve a mobile trading key" step and its revocation
   only after the explicit "Review revoke" confirmation, so both pass
   `applicationReview: "confirmed"` and the embedded wallet signs silently, as
   the official terminal does with its global `showWalletUIs: false`. The API
   wallet page's authorize and remove actions open in their own review stage
   and sign only after the explicit confirmation click, so they pass the same
   flag; their progress copy tells email users the wallet signs automatically
   instead of asking them to confirm in a wallet.
   **No EVM network switch before trading.** The three signing mechanisms
   ([Hyperliquid signing](hyperliquid-signing.md)) each avoid it in their own
   way: Agent and API-wallet L1 actions sign locally with the fixed
   `chainId: 1337` domain; the Privy embedded owner signs user-signed actions
   with the configured Arbitrum chain id of its environment and never asks the
   wallet to switch; an external wallet's user-signed actions (Agent approval,
   builder fee, transfers, withdrawals) take `signatureChainId` from the
   wallet's current chain, because hl-react configures none and the SDK then
   falls back to the wallet's `getChainId()`. The official terminal does the
   same for its `approveAgent` builder (chain id from wagmi's `useAccount()`,
   Arbitrum only when that is undefined) and its chain-mismatch helper returns
   false for every authenticated Privy session (bundle reading of 2026-10-08,
   see the task record). To make that hold on any network, every external
   signing client comes from `useConnectionWalletClient` (hl-react), which asks
   wagmi for the client of the connection's own chain instead of the config's
   current chain, so a wallet on a chain outside `BRIDGE_CHAINS` still gets a
   client; the exact-owner address checks on that client are unchanged. The
   order button therefore has no network stage: `getOrderActionStage` goes
   from `connect` to `agent` when a signer is still needed, Enable Trading is
   gated by `useWalletSession().hasWalletAccess` (so Agent-only sessions stay
   inert), for an external session additionally by that connection client
   being available (it stays inert, as approval-pending, while wagmi is still
   fetching the client after a chain change), plus the unchanged
   approval-pending, geo and execution guards; while one of these holds the
   desktop shows Enable Trading disabled and the phone keeps the selected
   direction disabled instead, both with the desktop-required reason for an
   Agent-only session ([order-entry parity](order-entry-surface-parity.md)), and
   "Loading wallet..." means the exact embedded owner signer is still being
   established. Only the Arbitrum USDC deposit and the LI.FI bridge need a
   specific network; the deposit switches on demand at submit
   ([CCTP deposits](cctp-deposits.md), Wallet Network).
   `trade-panel-open-interest-cap`, `mobile-trade-size-validation-a11y`
   (a wagmi chain-mismatch error leaves Enable Trading available; Agent-only,
   owner-loading and client-pending sessions keep the order button inert under
   its direction label),
   `use-explicit-agent-approval` (approval on chain 999999),
   `use-terms-acceptance` and `owner-trading-signer` (the default client on
   chain 999999) and `use-connection-wallet-client` pin this.
   Page load and status checks never sign a trading, terms, Agent or builder-fee
   message (the email funding host's automatic deposit is a separate flow,
   [ADR 0040](adr/0040-automatic-email-wallet-deposits.md), and so is the one
   account-mode setting of a funded new account,
   [ADR 0041](adr/0041-automatic-unified-account-for-new-accounts.md)). Agent registration is separate from
   builder-fee approval.
5. **Verify a requested new Agent (external-wallet flow).** Before opening the
   wallet signing request, persist
   the generated key in the selected storage scope as approval-pending and
   therefore unverified. Fetch a fresh `userRole` answer for the exact
   generated public address after approval, confirm it is an Agent of this
   exact owner, and only then clear the pending marker and report success.
6. **Classify account funding.** Wait for both the complete all-DEX perpetual
   snapshot and the spot-state snapshot. Any positive perpetual account value
   or spot balance means funded. Missing or failed snapshots never mean empty.
   A new account is in Hyperliquid's `default` account mode, which the terminal
   does not trade in. While its snapshot is definitively empty it is presented
   as an ordinary empty account (step 7). Once it is funded, has a ready
   signer, accepted terms and no order history, the page-level
   `UnifiedAccountAutoSetup` host sets it to Unified account without a click,
   as the official terminal does: the exact embedded owner signs
   `userSetAbstraction` in an email session, the verified Agent signs
   `agentSetAbstraction` in an external-wallet session, and both re-read the
   mode and the order history inside the funds-action lock and sign nothing
   unless the mode is still `default` and the history is still empty. Order
   entry stays blocked for a `default` account throughout; only the order
   button's stage offers Deposit while the account is empty. An external-wallet account that has deposited but not yet
   established its Agent keeps the manual selection until the Agent exists.
   [ADR 0041](adr/0041-automatic-unified-account-for-new-accounts.md) owns
   the conditions, the retry limit and what each surface shows meanwhile.
7. **Guide an empty account to deposit.** Open the deposit dialog only after
   both snapshots definitively establish that the account is empty. When the
   card funding flag is on for the network and the session has an exact
   owner, the dialog's first screen is the choice between transferring USDC
   and buying it with a card ([ADR 0034](adr/0034-privy-card-funding.md));
   the conditions for opening the dialog do not change. Enabling
   a deposit first requires the shared capability decision to classify the
   authenticated owner's exact wallet path as external-wallet or sponsored
   embedded-wallet. It then requires that exact path's independent environment
   release flag and a completed, unrestricted geo verdict. The external path
   also requires its exact owner signer to be ready. An eligible authenticated
   email session may open the modal before its embedded signer is activated so
   the modal can create or activate that exact wallet, but it must not reveal a
   funding address before readiness succeeds. Any other unavailable capability
   must not open a dead-end deposit dialog. A successful, runtime-validated
   `usdcRouting` response is also required for the active environment. New
   deposits are CCTP-only: an exact, fresh `depositRoute === "cctp"` is
   required. A `bridge` response pauses deposits and must not reactivate
   retired manual or automatic Bridge2 submission. A connected external wallet
   may use Circle's self-submitted `CctpExtension` flow after dynamic fee and
   Fast Transfer allowance checks. An email wallet may sign for
   `CctpExtensionV2`, with the configured Privy Smart Wallet and Arbitrum
   paymaster/bundler sponsoring submission. Before exposing its real funding
   address, the UI read-only preflights the exact embedded wallet's Smart Wallet
   client, target Arbitrum chain, and paymaster. Execution repeats those checks;
   the preflight does not prove paymaster policy, quota, or end-to-end success.
   Loading, failed, or malformed routing or geo data never permits submission.
8. **Approve the builder fee when needed for an action.** Do not add this
   signature to first-time Agent setup. `useTradingAuthorization` requests it
   before the first action that needs the configured builder code. If the
   initial check finds the allowance insufficient, the tab acquires a Web Lock
   named for this attempt's unique ID. It then takes the shared coordination
   lock for the network, lowercase owner and lowercase builder. If local storage
   contains a pending record, the tab probes the attempt lock named by that
   record. A held lock means the earlier approval is still in progress. The
   competing call reports this and asks for no signature. The browser releases
   the attempt lock when the originating page closes or crashes. An available
   attempt lock lets the new caller remove the orphaned record. With no
   pending record, it reads `maxBuilderFee` directly for that owner and builder
   while holding the shared lock.

   A sufficient allowance completes the step without signing. The tab cancels
   any older query for this network, owner and builder and caches the observed
   amount. This read-only success can finish after the signing deadline. Lock
   acquisition and the fresh pre-signing read share the original deadline.
   If the browser delays granting the new attempt's own lock until that
   deadline, Enable reports that the request expired. A timeout waiting for
   another tab to release the shared lock reports an approval in progress.
   For an insufficient allowance, the tab checks its deadline before writing
   its attempt ID under the shared lock. If the write and readback cross the
   deadline, it removes the ID before handing the lock to the next tab.
   After releasing the shared lock it rechecks the owner,
   session, configured rate and deadline immediately before asking the wallet.
   Unavailable coordination or an unsuccessful or malformed allowance read
   fails closed.

   The shared lock is released while the wallet is open. The page holds the
   attempt's lock through SDK settlement and cleanup, even if the approval
   component unmounts or the wallet prompt times out in the UI. A documented
   acknowledgement or a definitive rejection leads directly to cleanup. On an
   ambiguous result the page reads `maxBuilderFee` once for the original
   network, owner and builder. This read has its own ten-second timeout, the
   pinned SDK's default HTTP request timeout. A sufficient allowance confirms
   the approval. A low allowance, a failed read or a timeout preserves the
   original approval error. When the exchange sent an unverified acknowledgement
   and this read cannot confirm approval, Enable reports the request status as
   unconfirmed and asks the user to review the account before retrying.
   To clear its record, the page waits up to 15 seconds
   for the shared lock and checks the attempt ID. It releases the attempt's
   lock even if cleanup fails, so a later explicit call can recover the record
   and check the allowance again. A late SDK result still runs this cleanup
   after a visible wallet timeout. Login, refresh and passive checks only read
   the allowance. Coordination covers participating tabs that share an origin
   and site storage in the same browser.

The legal gate has priority over signer readiness, Agent setup and trading or
funds dialogs. It waits for a visible Privy window to close before it opens:
while `usePrivy().isModalOpen` is true, every state that would open the policy
dialog (`required`, `blocked`, `wallet_required`, `wallet_setup_failed`,
`error`) reports `checking`. `accepted` and `inactive` are unchanged, and so is
`submitting`: an acceptance the user already confirmed keeps its dialog. An
email session without an active owner is also `checking` while its embedded
wallet is missing or being created, and for 10 seconds after the wallet exists
so Privy and wagmi can activate it. That grace counts from the moment the
shared creation hook knows the wallet address, from the creation result or the
Privy user, while it is not the active owner; it keeps running while the signer
is connecting. Only after the grace does a missing owner become
`wallet_required`. A creation that failed or timed out
is `wallet_setup_failed`.
The policy dialog cannot be dismissed, so its `wallet_required`,
`wallet_setup_failed` and `error` states each offer Disconnect next to their
Reconnect or Retry action. Disconnect also works when the page was loaded with the
external login wallet locked, removed or switched to another account
([runtime guardrails](runtime-guardrails.md) §1 owns which owner it closes). While the status is being checked, trading and funds dialogs are
suspended rather than discarded: the global modal store keeps them, and they
return once the status resolves. Order entry shows no passive verification
notice, matching the official terminal, whose equivalent `acceptTermsLoading`
state leaves the order button in place and only disables funds entries; every
Exchange write still revalidates legal status at execution. Preference-only
dialogs, including Settings and the command menu, remain available while legal
status is being checked; they do not grant any trading or signing capability. A
required HIP-3 deployer disclaimer retains priority over ordinary trading
dialogs once legal review and signer setup are complete. On the trade page its
only way out is Leave this market, which returns to the default market; the
position close flows show a cancellable copy first. `docs/hip3-deployer-disclaimer.md`
owns this behavior.

The position-dialog host stays mounted at the page level in every legal state,
outside the legal gate, and so does the Market Close submit host. Together they
own in-flight Close All, Reverse, Limit Close, TP/SL, isolated-margin and Market
Close submissions, and a reconnect (`checking`) or a failed background refetch
(`error`) must not unmount them before those submissions settle. Legal-gate
branch changes discard only idle Market Close sessions (see
`docs/confirmation-surfaces.md`).

## Stay Connected

Email sessions use Privy authentication persistence and do not show the Agent
connection dialog or generate a trading key. Existing locally stored Agents are
not selected by an email session. Explicit API-wallet management and desktop
linking remain separate owner-approved operations with real Agent verification.

`Stay connected in this browser` controls only the storage lifetime of the
generated Agent private key. It does not change the owner wallet or Agent
permissions.

| Choice | Agent key storage | Lifetime |
|---|---|---|
| Unchecked (default) | `sessionStorage` | Current browser tab/session, or until an explicit disconnect |
| Checked | `localStorage` | Across restarts of this browser and origin until an explicit disconnect, reset or revocation |

An explicit disconnect in any tab also ends the session-scoped keys of the
other tabs of this browser for that owner: they stay unusable after the same
wallet logs in again, and that tab's next connection approves a new Agent
(`docs/runtime-guardrails.md` §1). `Stay Connected` keys are shared by every
tab and are removed by the disconnect itself.

The preference is stored under
`hyperliquid.persist_trading_connection`. Agent records remain keyed by
environment and lowercase owner address:
`hyperliquid_agent_{env}_{owner}`. A session record takes precedence over a
persistent record for that identity. Invalid higher-priority data fails closed
instead of falling back to stale data, and reads never cross owners or
environments.

The persistent choice does not synchronize an Agent private key between
origins (including a different host or port), browser profiles, or devices.
The matching owner/master EOA authorizes the Agent but cannot reconstruct its
locally generated private key. Runtime verification must therefore ask
`userRole` for the stored public key and accept only an Agent of the exact
owner; the unnamed default Agent never appears in `extraAgents`.

An account has exactly one unnamed default Agent: every `approveAgent` without
a name replaces the previous default Agent, on whichever site or browser it
was approved. Establishing a connection here therefore invalidates the trading
key of another browser, of the official terminal, and of another tab of this
browser that keeps its own session-scoped key, and theirs invalidates
this one; with `Stay Connected` the tabs share one key ([ADR 0038](adr/0038-unnamed-default-agent-for-trading-connection.md)). Named Agents (`name valid_until <ms>`) are
reserved for the API wallet page and the Link mobile device transfer. An
account supports one unnamed Agent and, at low trading volume, three named
Agents; the exchange rejects a further named approval with
`Too many extra agents for cumulative volume traded. Current limit is N`,
which the terminal translates with the reported limit. Local development,
previews and production share the account's default Agent; there are no
deployment slots. A browser whose stored key the exchange still reports as this
owner's Agent keeps using it, named or not (`userRole` does not distinguish);
only the next new approval requests the unnamed default Agent. When the stored key is no longer the account's Agent, the
connection dialog reports a missing connection (`local_key_not_approved`) and
says that reconnecting creates or replaces the trading key; a browser without
a key reports `no_local_key`.

Both the onboarding dialog and direct trading-action authorization must honor
the same preference. A future entry point must not call Agent registration
with an implicit persistent default.

## Mobile Wallet Lifecycle

External mobile wallets commonly background the browser while the wallet app
is open. Wallet-approval timeouts must pause while the document is hidden and
resume only when it becomes visible. A late wallet result may complete only
while the original owner, registration epoch, and generated Agent still match.
Wallet changes and stale registration epochs fail closed. They remove an
unverified key only before the submission boundary; once submission has
started, shared coordination remains under the old owner/environment scope for
later reconciliation. The private key remains only as long as its selected
storage scope; the default session-scoped key can disappear when its tab is
discarded. That mismatch fails closed and requires a user-authorized, verified
trading-connection reset before a replacement Agent can be created.

Wallet-backed signing waits for both `usePrivy().ready` and
`useWallets().ready`. Linked wallet metadata proves ownership but does not make
an embedded or external wallet available for signing; the exact wallet must
also be present in Privy's connected-wallet directory and active in Wagmi.
While the exact signer is being restored, trading remains disconnected and
must not fall back to a different wallet or a persisted agent-only owner. This
transient state also must not delete the last confirmed owner's Agent. Agent
cleanup belongs to verified explicit logout, confirmed owner replacement, or
an explicit security reset for ordinary keys; an uncertain submitted candidate
remains preserved until it can be reconciled or explicitly removed.

Authentication UI uses `usePrivy().ready` separately from signing readiness.
Once authentication is ready, the logged-in identity menu remains accessible
while the wallet directory initializes; an unauthenticated login entry does
not wait for `useWallets().ready`. This does not make a signer ready.

After 30 seconds of unresolved authentication, or unresolved
wallet-directory initialization for an authenticated user, offer an explicit
**Reload page** action; the authenticated menu uses a neutral wallet
indicator until ready. Readiness or identity changes reset the timer. Wallet
reconnection and secure disconnect remain disabled while the wallet
directory is unresolved. This is an application recovery affordance, not a
Privy SDK retry/deadline or a reproduced Hyperliquid timeout. Only the
user's click reloads the page through normal Privy session restoration;
never automatically reload, log out, remount the provider, or mark readiness
complete. Keep raw errors and warning banners hidden, and preserve every
signing, approval and funding gate. See [mobile presentation
rules](mobile-data-presentation.md).

While the session is being restored, `useWalletSession().isResolving` tells
the surfaces that show a connection conclusion to wait
([runtime guardrails](runtime-guardrails.md) §1 owns the definition). It is
presentation only: trading stays disconnected exactly as described above, and
no signer, approval or funding gate reads it. Its wait ends after 10 seconds
at the latest, on one clock shared by all surfaces, and is independent of the
30-second **Reload page** entry: the two timers do not start, stop or reset
each other. A session that is still unresolved between 10 and 30 seconds
therefore looks as it did before the flag existed: the order button reads
**Connect Wallet**, the dialogs and account tabs show their connect prompt,
and the header keeps its connecting indicator; from 30 seconds the menu also
offers **Reload page**. A browser that holds no stored Privy session never
waits: its visitor sees the connect entries at once, as in the header.

Login intent is recorded only from Privy's public login callback in an
application-owned, `user.id`-bound `sessionStorage` record. Do not read or scan
Privy's private storage keys. A record for another user or an unknown login
method is ignored, and wallet selection still requires the exact address in
Privy's connected-wallet directory.

Legal query data uses a short successful-result TTL. A background refetch
failure may retain the last successful result for read-only presentation, but
it never authorizes a write: the execution guard forces a fresh check after a
failed or paused query. Focus and network reconnect revalidate normally. A
persisted `pageshow` (Safari/iOS BFCache restore) invalidates every in-memory
owner/environment legal query immediately so a wallet event delivered after
resume cannot expose an authorization captured before suspension.
Legal-status queries, pre-submit checks, and terms requests each enforce a
dedicated ten-second deadline without changing the shared HTTP transport;
only network, timeout, 408, 429, and 5xx failures receive bounded retries.

## State Boundaries

- Wallet connection, embedded-owner signer readiness, legal acceptance, Agent approval, local Agent key,
  builder-fee approval, and account funding are separate states.
- Agent/API wallet keys can trade but cannot withdraw. Withdrawals and other
  user-signed actions continue to require the matching owner wallet.
- A legal-status error is not equivalent to unaccepted terms.
- A previous successful legal response is read-only after a refetch failure,
  offline pause, or BFCache invalidation; it must not authorize an Exchange
  write until a new check succeeds.
- A balance-loading or balance-error state is not equivalent to an empty
  account.
- A successful `approveAgent` response is not enough by itself; post-write
  storage and server verification of the newly generated public address are
  required. Verification failure must not report onboarding success. A key
  whose approval write succeeded but cannot yet be confirmed remains stored
  but inert; only a later successful exact-address check may make it usable.
- A `userRole` error (for a Mobile Agent, an `extraAgents` error), absent
  response, or cached miss being refreshed is not proof that an Agent is
  missing and must not initiate Agent approval.
- Agent-status failures preserve their underlying cause and the registration
  phase. A preflight failure states that no signature was requested; a
  post-approval verification failure warns that approval may already have
  completed. Rate limiting, timeout, service availability, and network errors
  remain distinguishable. A locally persisted `approvalPendingAtMs` marker is
  written before the approval request can be signed. At the signed transport
  boundary, `approvalSubmissionStartedAtMs` is written under the same Web Lock
  that revalidates the exact owner, environment, epoch, and public key, and the
  exchange request starts before that lock is released. This binds a lost
  response, timeout, or later verification failure to the exact candidate, so
  closing the dialog, remounting the route, refreshing, or retrying cannot turn
  an uncertain result into another approval. Any failure before that atomic
  boundary removes the candidate without inferring behavior from error names
  or messages. For the owner that is still connected, the session then stays
  open under a new epoch, so owner-signed actions such as Withdraw keep
  working; the cancelled epoch can never submit or commit. A definitive
  rejection after the boundary ends the same way. If the removal
  cannot be verified, the session stays `closing` and signed actions stay
  blocked. Cross-tab coordination is stored in `localStorage` as only the
  candidate public address and timestamps; it never contains the private key.
  The private key remains in the selected Agent storage scope. Another tab may
  resume only when it already holds that exact candidate; otherwise it cannot
  start or resume a registration while the attempt is pending. A session-scoped
  key that tab already had approved stays usable until the attempt's submission
  marker is written. From then on it is blocked, and it is used again only
  after a new `userRole` answer. The exception is a tab that handles no storage
  event before the attempt is verified (for example one the system suspended):
  it never sees the marker, so it can keep signing with the old key, new
  actions included, until its cached `userRole` answer is fetched again (when
  the tab becomes visible and the answer is older than 30 seconds). The
  exchange rejects those actions. Starting a registration in any tab still drops
  that owner's requests that have not started yet, because it opens a new
  epoch; a new click works. A request already waiting for its wallet signature
  is kept until the approval is submitted, the attempt is cancelled or the
  session ends. Lock-protected progress by a tab holding the exact candidate refreshes the shared activity timestamp. A tab without
  that candidate receives an in-progress result throughout the five-minute
  coordination window and cannot reset the active attempt; only after that
  window becomes stale may it request an explicit reset. Approval cancellation
  and timeout signals apply only before the signed transport boundary; after
  the boundary, the in-flight exchange request is allowed to finish and its
  late result is reconciled against the exact candidate. Once the boundary is
  recorded, a later remote miss never proves non-submission and therefore never
  automatically expires or replaces the key. If the exact local candidate is
  no longer available, or repeated exact-key reconciliation remains ambiguous,
  the connection dialog offers an explicit reset. A single uncertain result or
  an `approval_unconfirmed` status alone never enables it; the exact stored key
  must first be retried and remain ambiguous. The dialog requires a second,
  owner-and-environment-bound confirmation that warns an already approved key
  may require another signature. That reset must remove the
  coordinated local record and close the matching owner/environment session
  under the registration lock before a replacement can be created. It then
  opens an empty session for the same owner. The reset
  rechecks recent cross-tab activity under that same lock, closing the race
  between showing and confirming the action. Only an old pending record that
  never reached the boundary may have its marker cleared after the five-minute
  reconciliation window; that cleanup performs a lock-protected compare-and-set
  and succeeds only
  while both the shared and local submission markers are still absent. It
  still fails without signing, and only a later explicit action may replace
  the candidate. Retries recheck the same key and move all pending metadata to
  the selected storage scope without generating a replacement.
- Registration revalidates both owner and environment after every asynchronous
  boundary. If either changes, cleanup is limited to the exact stored key for
  the captured registration epoch. Unreadable or invalid storage fails closed
  before any approval request. Final preflight and retry checks read the latest
  cross-tab storage value instead of relying on an earlier React render
  snapshot. The direct owner-wallet approval lease is also bound to that exact
  pending public key before signing, after signing, and atomically when the
  transport request starts, preventing an older tab from replacing a newer
  Agent registration. Registration supplies no generic `useExchange` fallback:
  a host approval provider that enforces the wallet-signing contract is
  required, and the registration mutation explicitly disables automatic retry.
- A confirmed owner or environment change removes an unsubmitted candidate but
  preserves a candidate whose submission boundary was already recorded under
  its old owner/environment scope. The new identity cannot use that key, while
  returning to the old identity can reconcile the exact candidate. Automatic
  session lifecycle cleanup follows the same rule; explicit disconnect remains
  the user-authorized path that removes the scoped key.
- Keep that verification state separate from action-level loading UI. An
  initial Agent query may block the action, but background revalidation must
  not repeatedly disable the explicit Enable Trading entry; registration
  still refetches the definitive status before requesting a signature. Both
  order surfaces apply this through one formula: only the first Agent or
  builder-fee check (`isSignerLoading` / `isBuilderFeeLoading`, which follow
  the query's initial `isLoading`) blocks Enable Trading, while a background
  refresh, a paused query or a failed check leaves it as the recovery entry.
  `use-agent-status-cache` samples each of those query states per render,
  and `deposit-order-cta` and `mobile-trade-size-validation-a11y` pin the
  two buttons.
- Establish Connection, Enable Trading, API wallet authorization and Link mobile device read the
  network state at confirmation. If TanStack Query or the browser reports offline, the
  action shows its existing preflight failure immediately. After reconnecting, the user must
  confirm again to start the approval. The API wallet page
  prepares its candidate separately when the user clicks Generate.
- An explicit authorization (`useTradingAuthorization.authorize()`, reached
  from Enable Trading or from a confirm button that shows `Enable`) starts one
  15-second deadline when it is entered and hands it to the Agent registration
  and the builder-fee approval. Each checks that same deadline before it asks
  for a signature; the Agent registration checks it once before it generates
  the key and again immediately before `approveAgent`, and a candidate saved in
  between but never submitted is removed through the existing registration
  cleanup. Time spent in an external wallet's prompt is not counted: when one
  authorization needs both the Agent and the builder fee, the builder-fee step
  counts from the moment the Agent registration returned, not from the click.
  If the Agent returns offline and the fee still needs approval, Enable immediately shows
  “Failed to enable trading”. Once online, the user clicks Enable again for the remaining fee.
  Read-only verification can finish on reconnect. If it then discovers a fee approval is
  needed, the same offline start still blocks that signature.
  Called on their own, both flows capture the deadline and network state at invocation.
  A direct `useBuilderFeeApproval().approve()` call made offline fails before reading the fee.
  The vault dialog passes the deadline and offline state of its original Deposit or Withdraw
  click to Agent registration. Its legal, region and signer checks can resume on reconnect. If those checks
  then require a new Agent, registration rejects the offline click before touching its key.
  The vault can be opened with a signer the checks already verified.
  The API wallet page and Link mobile device pass their deadlines
  to the approval implementation through `AgentApprovalOptions.deadline`.
  `use-explicit-agent-approval` checks it before it creates the signer and binds
  it to the approval client (`createExchangeClient`'s fifth argument), so the
  wallet guard checks it again when the SDK reaches `signTypedData`, after the
  SDK's own nonce-lock wait (ADR 0053 decision 10).
- A confirm button that shows `Enable` and was not given
  `requireReadyConfirmation` authorizes first and then runs its action
  (`useTradingGuard.runExplicitAction`), but only while the approval finished
  within 15 seconds of the click; a later approval leaves the action to a new
  click, without an error. Buttons given `requireReadyConfirmation` (market,
  limit and close-all closes, reverse, Earn) only authorize and never run the
  action ([ADR 0053](adr/0053-exchange-action-start-deadline.md)).
- Trading-page load, refresh, and route remount must not automatically present
  the connection dialog. An explicit Enable Trading request owns the modal
  session. Once requested, the dialog remains mounted while Agent verification
  moves through missing, loading, or error states; it closes when the user
  cancels, wallet access is lost, or the Agent becomes ready.
- Builder-fee approval must not be coupled back into `useAgentRegistration`.
- `usdcRouting` is the sole source of truth for deposit and withdrawal routes.
  Route cache and requests remain isolated by environment, and the route must
  be fetched again immediately before a signature or submission.
- A route change between review and submission aborts the action and requires
  renewed review. A routing error never falls back to another protocol.
- The manual and automatic Bridge2 paths are retired for deposits. Past
  deposits stay visible in the account ledger and the independent `withdraw3`
  withdrawal route is unaffected, but a `bridge` route never permits a Bridge2
  signature or submission.
- External CCTP deposits use route-specific Circle native USDC, EIP-3009,
  current fees and allowance, the official forwarder hook, strict receipt
  validation, and source-hash recovery. Sponsored email deposits additionally
  use `CctpExtensionV2`, a deterministic deposit-bound `authNonce`, and the
  Privy Smart Wallet/paymaster submission path. Recovery validates the exact
  V2 event by owner, amount, and nonce; it does not infer the owner from the
  account-abstraction outer transaction.
- Every deposit surface uses the shared exact-wallet capability decision.
  Wallet path, environment-specific release flag, and resolved geo verdict are
  independent gates; a state that fails any gate is unavailable and must not
  open the deposit modal from onboarding, desktop, mobile, portfolio, or empty
  balance views. External paths also require the exact owner signer to be
  ready. Eligible authenticated email paths may enter the modal before signer
  activation only because that modal creates or activates the exact embedded
  wallet and continues to hide its funding address until readiness succeeds.
- Sponsored-email funding addresses remain hidden until the exact embedded
  wallet can construct a Smart Wallet client for the target Arbitrum chain and
  exposes a configured paymaster. This read-only check does not establish
  ZeroDev selector policy, quota capacity, or funded end-to-end correctness.
- After acquiring the per-owner funds-action lock and before requesting a
  deposit signature, refetch geo and fail closed on provider failure, timeout,
  invalid or incomplete IPdata data, proxy signals, or a restricted verdict.
  IPdata parsing is strict; region-scoped countries (Canada and Ukraine) do
  not pass without a valid region.
- A new CCTP source transaction revalidates the selected Hyperliquid owner's
  legal status after its authorization signature and immediately before the
  exact source wallet submits the transaction. LI.FI creation and uncommitted
  retries do the same before every transaction request. Once a source swap or
  cross-chain transaction is committed, recovery and status tracking must
  remain available even if a later legal-status request is unavailable; this
  does not authorize a new write.
- LI.FI gasless, relayer, Permit, and other message-signing execution paths are
  intentionally unsupported. New routes, dynamically updated routes, and
  uncommitted retries fail closed if they require typed-data signing, and every
  SDK execution disables message signing. A sanitized route with an already
  committed source transaction may still resume read-only receipt and
  destination tracking without a new legal gate or signing request.
- Account-mode changes and mode-dependent funds actions acquire one Web Lock
  scoped by Hyperliquid environment and owner. The lock is held until the SDK
  request settles. Lock acquisition times out after ten seconds; an acquired
  action is never aborted by that waiting timeout.

## Implementation Map

| Responsibility | Primary implementation |
|---|---|
| Privy/Wagmi wallet readiness | `apps/terminal/src/hooks/wallet/use-wallet-session.ts` |
| Wallet/agent-only identity bridge | `apps/terminal/src/providers/root.tsx`, `packages/hl-react/src/provider.tsx` |
| Legal API contract | `packages/hl-react/src/legal.ts` |
| Legal query and acceptance hooks | `packages/hl-react/src/signing/use-legal-status.ts`, `use-terms-acceptance.ts` |
| Final legal execution guard | `packages/hl-react/src/internal/exchange/legal-execution.ts`, `hooks/useExchange.ts` |
| Legal UI state | `apps/terminal/src/hooks/trade/use-legal-gate.ts` |
| Blocking policy dialog | `apps/terminal/src/components/trade/components/legal-acceptance-modal.tsx` |
| Privy login intent | `apps/terminal/src/lib/wallet/privy-login-method.ts`, `providers/privy-login-method-observer.tsx` |
| Silent email wallet creation | `apps/terminal/src/providers/email-embedded-wallet-provider.tsx`, `hooks/wallet/use-email-embedded-wallet.ts` |
| Email terms signer | `apps/terminal/src/hooks/wallet/use-explicit-terms-acceptance.ts`, `lib/wallet/privy-legal-signer.ts` |
| Agent storage and preference | `packages/hl-react/src/signing/agent-storage.ts` |
| Agent registration | `packages/hl-react/src/signing/use-agent-registration.ts` |
| Builder-fee approval | `packages/hl-react/src/signing/use-builder-fee-approval.ts` |
| Action authorization | `packages/hl-react/src/signing/use-trading-authorization.ts` |
| Funding-state derivation | `apps/terminal/src/domain/trade/onboarding.ts` |
| Deposit capability derivation | `apps/terminal/src/domain/trade/deposit-availability.ts`, `apps/terminal/src/hooks/trade/use-deposit-availability.ts` |
| Geo parsing and fail-closed query | `apps/terminal/src/lib/geo/ipdata-geo.ts`, `get-geo.ts`, `apps/terminal/src/hooks/use-geo-restriction.ts` |
| USDC routing validation | `apps/terminal/src/domain/trade/usdc-routing.ts` |
| USDC routing query and pre-submit guard | `apps/terminal/src/hooks/trade/use-usdc-routing.ts` |
| Fresh funds-write legal guard | `apps/terminal/src/hooks/trade/use-fresh-legal-action-guard.ts` |
| Runtime flow orchestration | `apps/terminal/src/components/trade/components/trading-onboarding-gate.tsx` |
| Manual deposit and withdrawal surface | `apps/terminal/src/components/trade/tradebox/deposit-modal.tsx` |
| Circle CCTP construction and recovery | `apps/terminal/src/lib/trade/cctp-deposit.ts`, `cctp-deposit-tracking.ts` |
| LI.FI per-transaction guard and committed-route recovery | `apps/terminal/src/lib/lifi/use-bridge.ts`, `bridge-execution-persistence.ts` |
| Cross-tab funds serialization | `packages/hl-react/src/internal/exchange/funds-action-lock.ts` |
| Automatic embedded-wallet deposit | `apps/terminal/src/components/trade/tradebox/embedded-deposit-auto-bridge.tsx` |
| Automatic Unified account for a new account | `apps/terminal/src/components/trade/components/unified-account-auto-setup.tsx`, `domain/trade/account-mode-setup.ts`, `lib/trade/account-mode-setup-attempts.ts`, `stores/use-account-mode-setup-store.ts`, `hooks/trade/use-account-mode-setup.ts` |
| Modal precedence | `apps/terminal/src/components/trade/components/global-modals.tsx` |

## Regression Checklist

At minimum, changes to this flow must cover:

- legal status: inactive, checking, required, submitting, blocked,
  wallet-required, wallet-setup-failed, error, and accepted;
- a new account in the protocol `default` mode (ADR 0041): one owner-signed
  `userSetAbstraction` for an email session and one Agent-signed
  `agentSetAbstraction` for an external wallet once every condition holds, no
  request while any condition is missing (a positive balance from a missing,
  failed, loading or stale snapshot included), no signature when the mode read
  inside the funds lock is no longer `default` or the order history read there
  is not empty, order entry blocked in every state of the mode while the
  order button offers Deposit to an empty new account, three attempts five seconds
  apart, none after a terminal rejection, a single request under StrictMode
  and across a remount, an earlier account's result kept out of the next
  account's state, and the presentation of `awaiting-funds`, `pending` and
  `manual` in order entry, both balances tabs, the funds reasons, the trading
  panel's account-mode value and the Account type dialog
  (`account-mode-setup`, `account-mode-setup-attempts`,
  `unified-account-auto-setup`, `order-entry-account-mode-setup`,
  `deposit-order-cta`, `trade-panel-open-interest-cap`,
  `mobile-trade-size-validation-a11y`,
  `deposit-empty-balances-entry`, `funds-action-balances`,
  `account-mode-modal`, `trade-header-mobile-actions`,
  `account-abstraction-control`, `use-exchange-portfolio-margin-policy`);
- an email session waiting silently (`checking`) while its embedded wallet is
  missing or being created and during the 10-second activation grace, a
  failed or timed-out creation offering Retry and Disconnect without automatic
  retries, a single SDK request in flight (a retry re-attaches to it, a new
  login waits for the previous session's request), a wallet that arrives after
  the timeout being adopted, one shared creation for every consumer, and no
  creation for external-wallet sessions or for a user who already has an
  embedded wallet;
- the provider as the only automatic creator: the deposit dialog and the
  automatic deposit bridge never start a creation by themselves;
- an email session without a wallet logging out: without an owner cleanup when
  nothing is stored, after closing a stored agent-only owner that the login was
  hiding, and not at all when that cleanup fails; every other unverifiable
  owner still fails closed;
- the activation grace counting from the moment the wallet exists, including
  while the signer is still connecting;
- Reconnect wallet retrying the shared creation for an email session that has
  no wallet yet;
- every policy dialog state that is not being submitted held as `checking`
  while the Privy window is visible, with accepted, inactive and submitting
  states unchanged;
- while legal status is `checking`, preference dialogs remain available while
  trading and funds dialogs stay suppressed and return once it resolves;
- the page-level position-dialog host keeps the same instance through every
  legal state (`position-dialog-session-ownership`,
  `global-modals-hip3-disclaimer`);
- initial legal failure, background refetch failure with retained read-only
  data, offline action rejection, focus/reconnect refresh, BFCache invalidation,
  schema drift, bounded retry, and exact-owner Exchange write enforcement;
- email and external login intent, cross-user session isolation, exact embedded
  wallet selection, and silent Privy terms signing after explicit application confirmation;
- both policy checkboxes and the non-dismissible blocking dialog;
- an existing approved Agent without a redundant signature;
- an unnamed approval (no `agentName`) and new Agent verification using the
  newly generated address through a fresh `userRole` answer for the exact
  owner, with an answer about another key or another owner rejected;
- a withdrawal after a rejected Enable Trading prompt without a remount
  (`rejected-enable-keeps-funds-actions`);
- a second tab's registration leaving the first tab's session-scoped key usable
  until its approval is submitted, dropping only requests that had not started,
  and the first tab asking `userRole` again afterwards
  (`agent-session-key-disconnect-cross-tab`, `agent-storage-scope`,
  `use-agent-status-cache`);
- the named-Agent cap rejection translated with its reported limit;
- Agent status errors, unknown results, and cached misses during refresh;
- page load, refresh, and route remount never automatically presenting Agent
  approval, with an explicitly requested dialog remaining mounted through
  missing, loading, and error states until cancellation or readiness;
- independent authentication/menu and wallet-signing readiness; the 30-second
  explicit reload entry, readiness/identity timer resets, and no automatic
  reload, logout, provider remount, signing or funding side effects;
- session-only and persistent Agent storage;
- temporary signer loss and restoration, confirmed wallet changes, explicit
  logout, duplicate registration, timeout, and background/foreground transitions;
- funded, empty, loading, and failed account snapshots;
- a post-connection deposit intent remaining bound to the exact owner and
  environment while funding and geo checks resolve, and being discarded after
  either identity changes;
- external and embedded wallet-path classification, each environment release
  flag, disconnected and Agent-only external sessions, authenticated email
  sessions awaiting exact embedded-wallet activation, restricted geo, and
  unresolved geo across every desktop, mobile, portfolio, and onboarding
  deposit entry;
- `usdcRouting` loading, error, malformed, `cctp`, and `bridge` responses in
  both mainnet and testnet query scopes;
- a route change immediately before deposit or withdrawal aborting without a
  signature or submission and requiring renewed review;
- manual and automatic Bridge2 paths remaining blocked for new deposits in
  every routing state, with no CCTP-to-Bridge2 fallback, while independent
  `withdraw3` withdrawals remain available;
- external CCTP fee/allowance changes, testnet mainnet-state and 1,000-USDC
  gates, receipt mismatch, and recovery after refresh;
- sponsored CCTP exact-wallet activation, deterministic nonce binding,
  environment gates, address-hiding Smart Wallet/chain/paymaster readiness,
  paymaster failure, success/skipped event discrimination, account-abstraction
  outer transaction shape, and refresh recovery;
- a fresh geo refetch occurring inside the funds lock before signature, with
  IPdata timeout, provider error, malformed response, proxy signals, and Canada
  or Ukraine without a region all failing closed;
- same-owner funds actions serializing across tabs until the first SDK promise
  settles, with unavailable Web Locks and bounded acquisition waits failing
  closed;
- builder-fee approval remaining separate from Agent registration, simultaneous
  explicit approvals in two tabs, independent owner/network/builder scopes,
  the second tab's query cache, lock and read deadlines with a throttled timer,
  a wallet that outlives the UI, recovery after the originating page closes,
  and allowance verification after an unknown result;
- desktop and mobile modal presentation.

Production deployment preflight validation also requires a non-empty, unquoted
`IPDATA_API_KEY`. Configure and rotate it in the runtime secret store; never
commit, log, or expose its value through a `VITE_` client variable.

## Email Registration and Direct Signing

Follow [Email trading design](email-trading-signing.md). Login and registration
share Privy's email OTP flow. Privy's login window never creates a wallet
(`createOnLogin: "off"`); once an email session is authenticated and its user
has no embedded Ethereum wallet, `EmailEmbeddedWalletProvider` creates one with
Privy's `createWallet()`, once per session and shared by every consumer
([ADR 0033](adr/0033-silent-email-wallet-creation.md)). That call opens no
Privy screen while the wallet proxy is ready and the Privy application does not
require user-owned recovery on creation; the ADR lists the application
settings this depends on. A failed or timed-out creation is never retried
automatically: the user retries from the policy dialog, from a Reconnect wallet
entry or from the deposit dialog, or disconnects. A session without a wallet
has no trading owner of its own, so Disconnect logs it out without an owner
cleanup; if the browser still stores an agent-only owner that the login was
hiding, that owner is closed first. A failed cleanup, or another agent-only
owner found after it, keeps the session logged in, so logging out cannot hand
the device back to an Agent. These entries need
Privy's wallet directory to be ready; while it is unresolved the existing
30-second Reload page recovery is the only entry, as before.
External-wallet sessions never get a wallet. Authentication alone never
establishes a signer. Wait for the exact wallet directory entry and active
account, then verify legal status before allowing actions. Do not add a second
registration form, create wallets for external-wallet users, or imitate the
official site's signing prewarm. Page load and session restoration never sign
for trading; the signatures they may trigger are the automatic email-wallet
deposit authorization of [ADR 0040](adr/0040-automatic-email-wallet-deposits.md),
which moves USDC that already belongs to the exact owner into its own account,
and the one account-mode setting of a funded new account of
[ADR 0041](adr/0041-automatic-unified-account-for-new-accounts.md), which
moves no funds.

Accepted exception (user decision, 2026-10-04): Privy's `SmartWalletsProvider`
signs a SIWE message without UI and links a smart wallet the first time an
embedded wallet appears for a user without one. Privy documents this as its
automatic smart-wallet creation (`SmartWalletsProvider` near the root, smart
wallets created once a user has an embedded wallet). It predates ADR 0033,
moves no funds and is not a terms, Agent, builder-fee or trading signature;
sponsored deposits depend on it. It is the only signature allowed during login
or session restoration; no other signature may be added to those paths.

A fresh successful email login creates an in-memory, user-bound onboarding
intent. Once its exact owner and environment resolve, legal and funding checks
may consume that intent once to guide a confirmed empty account to an eligible
deposit surface. The intent does not survive refresh, logout, a different user,
owner, or environment. Failed or incomplete legal, funding, geo, or routing
checks never imply acceptance or an empty account. Passive failures stay quiet;
manual Deposit remains available under the same capability checks.

Direct signing retains the shared write scheduler, fresh legal enforcement,
identity invalidation, account-mode policy, funds locks, and uncertain-outcome
handling. The embedded owner must be revalidated before and after asynchronous
signing and before submission. Ordinary L1 writes and explicitly requested
builder-fee approval use the same owner wallet; builder approval remains tied
to the first action needing the configured builder, never login, registration
or Link mobile device ([ADR 0039](adr/0039-link-mobile-device-builder-fee-and-session-priority.md)).


## Mobile Agent QR client-only transfer (payload v5)

Optional Link mobile device moves the desktop-approved Agent key to the phone without any server state ([ADR 0015](adr/0015-link-device-alignment.md) D7 option B and D8; [simplification plan](link-mobile-device-simplification-plan.md)). The desktop dialog has one instruction, one warning and one action: the exact owner approves a `Mobile QR valid_until <ms>` Agent (30 days; the official terminal's Link Mobile Device uses the same `Mobile QR` name, so linking here or there replaces one shared named slot, [ADR 0039](adr/0039-link-mobile-device-builder-fee-and-session-priority.md)) with a single explicit click (the dialog never signs a builder fee: while the owner has not activated trading, i.e. the builder fee is definitively unapproved, the action stays disabled with one explanation to deposit and place a first order on desktop, which an email owner signs silently; a fresh `maxBuilderFee` check runs before the Agent is signed and an unknown answer signs nothing, [ADR 0039](adr/0039-link-mobile-device-builder-fee-and-session-priority.md)), holds for 2 seconds to reveal (the button counts down), and the QR closes after 60 seconds, on window blur or when the page is hidden. The QR is a same-origin `/mobile-agent-sync` link whose fragment carries the plain JSON payload (version 5: network, owner, Agent key, Agent expiry, creation time and a 2-minute expiry). The fragment never leaves the browser, and encrypting it with a key carried in the same link would not protect against anyone holding the link, so the payload is not encrypted; there is no server ticket, draft storage, duplicate check or desktop `extraAgents` polling.

The phone parses the fragment before its first paint and removes it from the address bar. It refuses a payload for another network, an expired payload, one created ahead of the phone beyond the 60-second clock skew, and any older envelope version (answered with a refresh-both-devices message on the import page and in the in-app scanner). It imports only on an explicit tap: one exact `extraAgents` verification of address, name base and `validUntil`, then registration-epoch capture, persistence in the local storage scope, owner activation and verification, with the existing epoch-aware rollback on failure. A reload after the scrub asks for a new scan; an unreachable verification reports itself and imports nothing; an unapproved key keeps the loaded link for a retry.

The imported owner then takes precedence over any wallet session on that browser, as on the official terminal ([ADR 0039](adr/0039-link-mobile-device-builder-fee-and-session-priority.md)): a Privy session that already exists or logs in later is masked (no owner signer, wallet intent `unavailable`, no user-signed client) and cannot hide or delete the key; Disconnect removes only the imported key and hands the device back to the wallet session. Importing over an external-wallet session replaces that owner, so its local Agent is closed as on any owner change. An approval the phone cannot sign (Agent or builder fee) leaves the order and confirmation buttons disabled with one desktop-required reason. When a status check removes an expired or replaced key, a persistent notification asks for a new scan. An iOS browser import shows that the key stays in that browser and that the Home Screen app should scan from its own Connect drawer.

These limits bind honest clients only: anyone who obtains the complete QR or URL (a screenshot, a photo, or a system-camera scan that leaves the URL in browser history or history sync) holds the Agent private key until the Agent expires (30 days) or the owner replaces it by approving again or removes it from the API wallet page. The in-app scanner opens the link itself and is the recommended path. Reveal, import, verification and refresh never sign or approve a builder fee. Explicit Mobile Agent approval still requires the exact master on desktop; the importing phone does not connect the master or enter a pairing code. Ordinary email trading continues to use the exact active Privy embedded owner without generating an Agent.

The transfer works on the static CloudFront + S3 host; `/mobile-agent-sync-ticket` no longer exists (the viewer-request function and the Lambda handler answer 404). The single build flag `VITE_MOBILE_PAIRING_ENABLED` defaults off and must stay off in production until the [physical-device checklist](mobile-phone-access-device-validation.md) has been run and recorded.
