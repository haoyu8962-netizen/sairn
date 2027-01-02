# Runtime Guardrails

This document records the runtime boundaries that must not be broken when
changing the terminal. It exists because several bugs came from treating core
runtime state as ordinary React UI state.

When a change touches any section below, update the matching tests or this
document in the same PR.

## 1. Wallet, Agent, And Session State

### Boundary

These runtime states are separate:

| State | Meaning | Source |
|---|---|---|
| Privy authentication | A user identity session exists | Privy |
| Active signing wallet | The exact owner wallet is available and selected for signing | Privy + wagmi |
| Legal access | Hyperliquid terms are accepted and the owner may perform actions | Hyperliquid `legalCheck` / `acceptTerms2` |
| Hyperliquid agent approval | Hyperliquid has approved an agent address for the owner | Hyperliquid `approveAgent`; verified with `userRole` for the unnamed default Agent key, `extraAgents` for a named Mobile Agent ([ADR 0038](adr/0038-unnamed-default-agent-for-trading-connection.md)) |
| Local agent key | Browser-local private key used for trading signatures | `sessionStorage` or `localStorage` key `hyperliquid_agent_{env}_{owner}` |
| Builder-fee approval | Owner has approved the configured builder fee | Hyperliquid builder-fee status / `approveBuilderFee` |
| Funding classification | Complete perp and spot snapshots establish funded or empty | all-DEX clearinghouse state + spot state |

Do not collapse these states into one boolean.

### Rules

- Connecting a wallet must not imply a fresh agent approval if a valid local
  approved agent already exists for the same owner.
- Legal checks fail closed. A failed or unknown status must not expose Agent
  setup or ordinary global dialogs.
- The legal re-check before a signed action (`verifyLegalActionAllowed`) sends
  one request without retries and fails as `status_unavailable` after 10
  seconds; never give it a retry policy that TanStack can pause while the page
  is unfocused. An action whose wallet signer has not been called 15 seconds
  after it entered the request scheduler fails before signing, except cancels;
  the check runs before the SDK call, after the server-clock sync and in the
  wallet wrapper of every `ExchangeClient`
  ([ADR 0053](adr/0053-exchange-action-start-deadline.md)). Passive legal status
  queries keep their retries.
- Mutations never pause offline: `useExchange` fixes `networkMode: "always"`
  and the application `QueryClient` makes it the mutation default, so nothing is
  replayed without a new confirmation when the network returns.
- A request rejected before it started (deadline or identity change) aborts its
  start gate: the wait for the Agent registration session lock ends, a running
  pre-execution guard stops waiting, and the funds-action lock is released at
  once; an already aborted signal skips the guard and the legal re-check.
- The deadline ends where the wallet signer is called. Steps after it (the owner
  signer's `verifyOwner()`, the embedded wallet's signing round trip, the
  post-signature identity check, an external wallet's prompt) are not limited:
  an L1 action is still bounded by `expiresAfter` when Transaction Delay
  Protection is on and the server-time sample is reliable, a user-signed action
  is not. The builder-fee and Agent approval flows use the deadline of the
  explicit authorization that started them, or of the click that started them
  (API wallet page, Link mobile device, the vault dialog), and check it before
  they ask for a signature; the Agent flow checks again right before
  `approveAgent`.
- A workflow that waits before it calls `useExchange` or an approval
  implementation (a query `refetch`, an HTTP snapshot, a Web Lock, a host that
  mounts later) calls `startExchangeActionDeadline()` in its confirming handler
  before any `await` and checks it right before each submission. A path that
  queues its request from an asset-lock callback checks inside that callback:
  the `ifAvailable` request does not queue, but its callback still runs later. A late action
  is not submitted and reports the workflow's existing not-sent feedback; TP/SL
  checks before its cancel only: once the old orders are cancelled the
  replacement is still queued, and a refusal reports that the old TP/SL was
  cancelled and the new one was not placed. The click deadline is not carried into the
  scheduler, which counts its own 15 seconds from enqueue. ADR 0053 decision 10
  lists the entries and the ones that need no check.
- Preserve the onboarding order documented in `docs/trading-onboarding.md`.
- Agent registration and builder-fee approval are separate. First-time setup
  approves only the Agent; builder-fee approval is deferred until an action
  requires it.
- `Stay Connected` is off by default. Session-only Agent records use
  `sessionStorage`; persistent Agent records use `localStorage`. Both paths are
  keyed by environment and exact owner identity.
- Do not classify an account as empty until both complete all-DEX perpetual
  and spot snapshots have loaded successfully.
- An explicit wallet disconnect closes the owner's Agent registration session,
  removes that owner's local Agent key (`hyperliquid_agent_{env}_{owner}`) and
  clears the matching active agent-only owner (`hyperliquid_active_agent_owner`)
  before logging out of Privy (`use-wallet-session.ts`,
  `closeAgentRegistrationSessionAndRemove`). If the key cannot be removed, the
  disconnect fails and does not log out. The owner is the active one, or the one
  this page last verified. A page loaded while the external login wallet is
  locked, has lost its permission or is on another account never verified one;
  it then takes the exact address the login is bound to
  (`getExternalWalletIntentAddress`: the address recorded for this login while it
  is still linked, or the only linked external address when none is recorded),
  never the first linked or the connected wallet. An identity without such an
  address is refused and nothing is removed (2027-01-01,
  `disconnect-after-reload.test.tsx`). Another tab's `sessionStorage` cannot
  be reached from here, so session-scoped keys carry a generation
  (2026-12-03, deep-audit L3a-01): the owner's current one is in `localStorage`
  (`hyperliquid_agent_session_generation_{env}_{owner}`, created by the first
  session-scoped write and never absent afterwards) and each tab stores the
  generation of its key under the same name in `sessionStorage`, written
  before the key so a failure leaves the previous record as it was: the
  first generation is written to the tab before `localStorage` and the tab's
  value is put back when the shared write fails, and only a valid key of an
  earlier generation is removed ahead of the write, never a removal tombstone
  or invalid data. The
  verified shutdown advances the generation under the owner's lock before it
  removes anything; if that write fails, nothing is removed and the
  disconnect fails like a failed removal. A valid session-scoped record of an
  earlier generation is treated as absent (the tab falls back to a shared
  `Stay Connected` key, if any), so a key left in another tab never becomes
  usable again after the owner logs in again, even when `localStorage` alone
  is cleared; a removal tombstone or other invalid data keeps its precedence
  and still fails closed. Removal evicts the signer of every stored key of
  the slot, retired ones included. This covers every caller of
  `closeAgentRegistrationSessionAndRemove` (disconnect, owner change, reset),
  not the automatic stale-record cleanup or a cancelled registration. A key
  that a version without generations wrote stays readable until the first
  disconnect after the upgrade or the first session-scoped key this version
  writes for the owner in any tab, whichever comes first, and comes back if `localStorage` alone is
  cleared after that disconnect, because its tab never stored a generation. The next connection generates and
  approves a new Agent, which follows Hyperliquid's advice never to reuse API
  wallet addresses; a same-name approval deregisters the previous one. Ordinary
  email trading keeps no local Agent, so this affects external-wallet and
  Agent-only sessions. The registration session record ends `closed` on a
  disconnect, an owner or network change and a rolled-back phone import; it
  stays open under a new epoch, without a key, after a definitively rejected
  approval, a failure or timeout before the approval was submitted, an
  automatic stale-key cleanup of an open session and an explicit reset, so the
  connected owner can still sign (2026-12-27). A key removal that cannot be
  verified during a cancelled registration, the automatic cleanup or an owner or
  network change leaves it `closing`, which blocks every signed action; a failed
  removal on Disconnect or an explicit reset is reported and puts the session
  back to `active` (`restoreOnFailure`). While one tab
  registers a new key, a session-scoped key another tab already had approved
  stays usable until that approval is submitted, then is blocked and needs a
  new `userRole` answer before it is used again; starting a registration in any
  tab still drops that owner's requests that have not started, and a new click
  works (`docs/trading-onboarding.md`). (Decided 2026-10-04: the code is
  authoritative; this section used to say the opposite.) In an Agent-only session Disconnect
  removes the imported key and owner but does not log out of Privy; an
  env-matching Agent-only owner takes precedence over a wallet session and
  masks its Privy identity ([ADR 0039](adr/0039-link-mobile-device-builder-fee-and-session-priority.md)).
- Apart from explicit disconnect, delete a local Agent key only for explicit
  reset, revocation or rotation, never during transient signer restoration
  (`docs/trading-onboarding.md`).
- An env-matching agent-only owner (imported mobile access) wins over a
  connected wallet session; a wallet session applies only when no such owner is
  active ([ADR 0039](adr/0039-link-mobile-device-builder-fee-and-session-priority.md)).
  Agent-only is only for imported mobile access or explicitly active
  local-agent sessions.
- L1 trading actions (`order`, `cancel`, `updateLeverage`, etc.) must use the
  trading client backed by the local agent.
- User-signed actions (`approveAgent`, `withdraw3`, `usdSend`, `spotSend`,
  `usdClassTransfer`, etc.) must use the connected owner wallet.
- Account-mode changes and mode-dependent funds actions share an exclusive
  Web Lock scoped by environment and owner. The lock is acquired before the
  registration-session lock and remains held until the SDK request settles.
  A ten-second limit applies only while waiting to acquire it; never time out
  or replay an action that has already started.
- Mobile wallet approval timeouts pause while the document is hidden. Late
  approvals must revalidate the owner and registration epoch before storage.

### Privy Authentication And Connection UI

- A Privy-authenticated session is not proof that the expected signing wallet
  is active. Email and reconnect flows must select the exact wallet associated
  with the current user and fail closed when that wallet is unavailable.
- Before Privy reports ready, the header shows `Connect Wallet` unless this
  browser holds a Privy session (`lib/wallet/privy-session-hint.ts` checks the
  SDK's local-storage token keys) or auth-initialization recovery is due; only
  those cases show `Connecting...`. The connect button may open `WalletModal`
  before readiness because the modal itself waits for `ready` to launch Privy.
- `WalletModal` owns the primary interactive Connect surface. Surfaces outside
  `MOBILE_QR_SURFACE_MEDIA_QUERY` launch Privy directly; matching surfaces use
  the application drawer first and must close it before launching Privy.
  Existing reconnect and funding controls may call the shared reconnect hook
  directly.
- When an external-wallet session has to connect its wallet again,
  `useReconnectWallet` passes Privy a `description` that names the expected
  address in its checksummed short form. The address comes from
  `getExternalWalletIntentAddress`, which leaves embedded wallets out, never
  straight from `user.wallet`, which can be one. A session whose expected
  address cannot be determined fails closed: no Privy window opens, and the
  user is told that the connection failed. This is a hint only. Privy shows it on the first wallet list and not
  on later screens, it neither selects nor restricts a wallet, and the
  exact-owner check stays the guard. The text is translated when the user
  presses Reconnect. Privy 3 ignores `suggestedAddress`. This was read from the
  installed 3.46.0 code, not seen in a real Privy window; read it again on every
  Privy upgrade.
- Privy owns the managed external-wallet directory. Do not add a second
  Reown/AppKit chooser or reimplement the catalog in application components.
- Card funding ([ADR 0034](adr/0034-privy-card-funding.md)) calls Privy's
  `useFiatOnramp` with an explicit destination that
  `resolvePrivyFiatFundingDestination` derives from the exact Hyperliquid owner
  and Privy's connected-wallet list; never call a Privy funding hook without
  that destination, because Privy then defaults to the first embedded wallet.
  The deposit dialog closes before Privy's window opens, the page-level
  `PrivyFiatFundingHost` owns the request, and both networks stay behind
  their own fail-closed flags. The deposit dialog's chunk loads that host
  (`launchPrivyFiatFunding`, and a warm-up while the purchase entry is on
  screen); `PrivyFiatFundingHostGate` only renders it once loaded, so the
  application's purchase host, its notice card and the import's chunk list
  stay out of runtime startup. Privy's own funding module is part of Privy's
  main chunk, which the static trade startup already loads with or without
  the flag; Privy loads the purchase screen itself when the window opens. Right
  before it opens Privy the host resolves the destination again from the
  current session and refuses when it is no longer the wallet the purchase
  was requested for. The purchase entry is released when `fund()` settles or
  when Privy's window, once seen open for that attempt, has closed: `fund()`
  itself waits for its first quote request, and a window that Privy closes
  without ending the flow (a logout) never settles it. A result that arrives
  later is still reported. `patches/@privy-io__react-auth@3.46.0.patch` also
  gives the result promise inside `fund()` a rejection handler when it is
  created, so that closing the window before the first quotes return does
  not raise an unhandled rejection; `privy-fiat-funding.test.ts` runs the
  installed hook and fails without that hunk, and must be re-derived on
  every Privy upgrade. Each result is stored with the owner and network
  that started it. A notice is
  a custom Sonner card that checks its presentation, the current owner and
  the current network every time it renders and translates in place, so it
  never shows to another identity, not even when Sonner inserts it after it
  was withdrawn, and a removal it asked for itself is never taken for the
  owner closing the notice. Stripe's embedded onramp is the only provider that
  runs inside the page; its documented script, frame and connect origins are
  the only card-funding entries in the CSP, and `permissions-policy` keeps
  `payment=()` and `camera=(self)` until a separate decision.
- `PRIVY_WALLET_LIST` is the single source for recommended-wallet ordering.
  Keep named wallets ahead of detected/fallback entries and use
  `wallet_connect` for Privy's long-tail catalog; do not substitute
  `wallet_connect_qr` or label an unrelated catalog identifier as SafePal.
- Login methods remain `wallet` and `email`; Passkey login is intentionally
  disabled. Privy's login window never creates a wallet (`createOnLogin:
  "off"`): after login, `EmailEmbeddedWalletProvider` creates the embedded
  Ethereum wallet of an email session that has none, once per session through
  Privy's `createWallet()`
  ([ADR 0033](adr/0033-silent-email-wallet-creation.md)). That call shows no
  Privy screen only while the wallet proxy is ready and the Privy application
  keeps user-owned recovery on creation off. External-wallet sessions never
  get one, and Privy's embedded wallet UI remains hidden.
- Dark/light Privy configuration changes appearance, accent color and the
  login-window logo only. The logo is the brand lockup for that theme, a
  same-origin file (`/brand/lockup-on-dark.svg`, `/brand/lockup-on-light.svg`)
  that `pnpm brand:sync` copies from `brand/svg`; it overrides the dashboard
  `logo_url`, so the dashboard logo is never the source of truth. Wallet ordering and authentication behavior stay identical across themes,
  and the authentication provider is never remounted merely to change theme.
  Preserve `PwaInstallProvider > PrivyProvider > EmailEmbeddedWalletProvider >`
  `SmartWalletsProvider > PersistQueryClientProvider > @privy-io/wagmi WagmiProvider`, keep
  Ethereum-only wallet selection, and customize radius through Privy's
  supported public CSS variables rather than generated DOM classes.
- `ClientRootProvider` passes `PRIVY_CONFIG_BY_THEME[theme]` from the live
  theme store, following Privy's documented system-theme recipe, so the login
  window follows a theme toggle without a reload
  ([ADR 0026](adr/0026-privy-follows-theme-after-upgrade.md)). Re-rendering
  `PrivyProvider` is safe only while `useWallets()` keeps the same array
  across theme-only provider renders: `@privy-io/wagmi` answers every new array with
  `reconnect()` on the `setActiveWalletForWagmi` path, and `useWalletSession`
  drops the address while wagmi reports `reconnecting`. `@privy-io/react-auth`
  3.46.0 preserves the array for unchanged nonempty embedded-wallet lists;
  `patches/@privy-io__react-auth@3.46.0.patch` does the same for an empty
  embedded list (external-wallet and logged-out sessions). Before upgrading
  Privy, run `privy-theme-switch-wallet-stability.test.tsx` against the new
  version and drop that hunk only when the test passes without it. The same
  file carries a second, unrelated hunk for card funding (`fund()`'s result
  promise, below), so remove hunks, not the file.
- A wallet session that is still resolving is not a disconnected one.
  `useWalletSession().isResolving` is true while the session can still become
  a wallet session: Privy is not ready in a browser that holds a stored Privy
  session (`hasPersistedPrivySession()`, the rule the header menu uses for
  its connecting indicator); or Privy is ready, the user is authenticated and
  the wallet directory is not ready, or wagmi reports `connecting` or
  `reconnecting` (which `@privy-io/wagmi` starts whenever `wallets` or `user`
  changes, for example when Privy refreshes the user object after a smart
  wallet links, [ADR 0033](adr/0033-silent-email-wallet-creation.md)), or the
  expected wallet is in the directory and wagmi has no account yet. It is
  false for an established wallet session, for an Agent-only session whatever
  Privy is doing behind it, for a visitor who is not signed in (at once in a
  browser without a stored session, otherwise as soon as Privy is ready), for
  an authenticated session whose expected wallet is not in the directory
  (missing, ambiguous or unavailable), and for a wagmi account that differs
  from the expected wallet (an account switched in the wallet is a change,
  not a wait).
  - The wait is bounded. One module-level clock
    (`lib/wallet/session-resolving-clock.ts`) serves every caller of the hook:
    it starts when the session becomes unsettled and expires
    `WALLET_SESSION_RESOLVING_MAX_MS` (10 seconds) later, whatever kept the
    session unsettled, so a Privy that never becomes ready, a wagmi reconnect
    that never returns and a wallet that never activates are all presented as
    not connected from then on, on every surface at the same moment. The wait
    closes only after the session has stayed settled for 2 seconds: the
    adapter marks a wallet connected for an instant before each reconnect, and
    that instant must not give a failing wallet a new 10 seconds. The cap is
    independent of the 30-second Reload entry of the header menu
    ([trading onboarding](trading-onboarding.md)).
  - The flag is presentation only. `isConnected`, `hasWalletAccess`,
    `address`, the Hyperliquid client key, signer readiness and every
    execution guard are exactly what they were, so nothing becomes available
    while it holds; a surface reads it only to avoid saying "connect your
    wallet" or "trading data changed" too early, and keeps its actions
    disabled from the availability booleans
    ([mobile data presentation](mobile-data-presentation.md), 钱包会话解析中).
  - An email session whose embedded wallet is still being created has no
    wallet in the directory and is not covered by the flag; the legal gate
    keeps its own `deriveEmailOwnerSetup` for that.
- The nonempty embedded-wallet path (ordinary email trading) has no behavioral
  test: no test can log in a real embedded owner. The same test file only
  checks that the SDK's field comparison (address, chain, connector type and
  connection time) is still present in both builds. An upgrade that fails that
  check needs a manual theme toggle with a logged-in email account before it
  ships. The comparison also fails when `connectedAt` falls back to
  `Date.now()` because the connection history could not be stored, so such a
  session still reconnects on every theme toggle.

### Email Wallet Identity And Export

Email sessions retain their email label at desktop, compact and mobile widths;
truncate the label instead of substituting the wallet address. Copy Address still
copies the account address. Accounts without email retain their ENS/address labels.

The account menu and Settings expose Export email wallet independently of Across,
funding, account mode and trading approval. The shared export hook requires a ready,
authenticated email session with embedded intent and an unambiguous exact owner
matching the current Privy user. Agent-only/external/ambiguous sessions cannot export.
Only explicit clicks call Privy's `exportWallet({ address: owner })`; never omit the
address or read, return, log or store the private key. Settings closes before opening
Privy. Privy owns verification/MFA and the isolated export interface. Closing that
interface is not proof that a key was copied or funds recovered. Duplicate clicks
are blocked and late failures after an identity change or unmount remain silent.

Use the same Sairn origin in a system browser if the export interface cannot open.
An independent recovery entry is preferred over moving unverified Across funding
features into this runtime. Verify owner mismatch, logout, stale completion,
repeated clicks, settings dismissal and English/Chinese reactivity with mocks;
inspect entry visibility at 375, 1100 and 1440 pixels without exposing a real key.

### Provider Lifetime During Navigation

- Every application route, the Docs, Support, Terms, Privacy, Risk and
  Cookies pages included, renders inside the same client runtime gate.
  There is no document/app provider boundary to switch on the pathname
  ([ADR 0020](adr/0020-legal-pages-in-app-shell.md)); do not reintroduce a
  route surface that skips the wallet runtime without a new decision.
- Keep the current route's providers mounted throughout a pending or
  cancelled navigation, and preserve provider identity between routes:
  moving between trading, dashboard and legal pages must not remount the
  wallet or market runtime.
- The market title synchronizer writes only over its own last applied
  title or the trade page's default title, for every write: the first one,
  a new price, a stale or recovered stream, and the restore on unmount. A
  title another route's head has installed stays as it is, even when a
  price arrives before the trade page unmounts.
- The tab title shows a price only while the trade header would: the
  selected market's context must match the market, be active and be within
  the live-mark limit. When the stream is stale, failed, offline or has not
  delivered yet, on the first load or for a newly selected market, the
  title is the pair alone ("HYPE/USDC · Sairn"), and a buffered frame that
  arrives while the browser reports offline does not bring the price back. A spot pair keeps its name
  as listed ("PUMP-26/USDC"). `document-title-freshness.test.tsx` covers it.
- Cover delayed navigation from trading and dashboard routes to every legal
  page, the reverse direction, cancellation and browser history with a real
  router. Mocking only a pathname cannot verify provider/Outlet alignment.

### Important Files

- `apps/terminal/src/config/privy.ts`
- `apps/terminal/src/routes/__root.tsx`
- `apps/terminal/src/providers/client-runtime.tsx`
- `apps/terminal/src/providers/root.tsx`
- `apps/terminal/src/components/trade/components/wallet-modal.tsx`
- `apps/terminal/src/lib/wallet/privy-wagmi.ts`
- `packages/hl-react/src/signing/agent-storage.ts`
- `packages/hl-react/src/signing/agent-registration-session.ts`
- `packages/hl-react/src/legal.ts`
- `packages/hl-react/src/signing/use-agent-registration.ts`
- `packages/hl-react/src/signing/use-builder-fee-approval.ts`
- `packages/hl-react/src/signing/use-trading-authorization.ts`
- `packages/hl-react/src/signing/agent-session.ts`
- `packages/hl-react/src/signing/use-agent-wallet.ts`
- `packages/hl-react/src/hooks/useClients.ts`
- `packages/hl-react/src/registries/exchange.ts`
- `apps/terminal/src/domain/trade/onboarding.ts`
- `apps/terminal/src/components/trade/components/trading-onboarding-gate.tsx`
- `apps/terminal/src/hooks/wallet/use-wallet-session.ts`
- `docs/trading-onboarding.md`

### Regression Coverage

- `apps/terminal/src/lib/tests/root-route-transition.test.tsx`
- `apps/terminal/src/lib/tests/root-provider-runtime.test.tsx`
- `apps/terminal/src/lib/tests/root-provider-split.test.ts`
- `apps/terminal/src/lib/tests/document-title.test.tsx`
- `apps/terminal/src/lib/tests/privy-config.test.ts`
- `apps/terminal/src/lib/tests/wallet-modal.test.tsx`
- `apps/terminal/src/lib/tests/privy-wagmi.test.ts`
- `apps/terminal/src/lib/tests/wallet-session.test.tsx`
- `apps/terminal/src/lib/tests/wallet-session-resolving.test.tsx`
- `apps/terminal/src/lib/tests/session-resolving-clock.test.ts`
- `apps/terminal/src/lib/tests/desktop-account-tabs-session-resolving.test.tsx`
- `apps/terminal/tests/trade-panel-session-resolving.test.tsx`
- `apps/terminal/tests/mobile-trade-session-resolving.test.tsx`
- `apps/terminal/src/lib/tests/mobile-agent-lifecycle.test.ts`
- `apps/terminal/src/lib/tests/l1-agent-signing.test.ts`
- `apps/terminal/src/lib/tests/legal-gate.test.ts`
- `apps/terminal/src/lib/tests/trading-onboarding-domain.test.ts`
- `apps/terminal/src/lib/tests/trading-onboarding-gate.test.tsx`
- `apps/terminal/src/lib/tests/trading-authorization.test.tsx`
- `apps/terminal/src/lib/tests/agent-storage-scope.test.ts`

## 2. Funding Paths

### Boundary

External wallet, Privy embedded EOA, and Privy Smart Wallet are different
funding paths. Do not hide those differences behind one generic "deposit"
implementation.

### Rules

- External wallet deposits use Arbitrum native USDC and require the wallet to
  have ETH for gas unless the path is explicitly sponsored.
- Send (`sendAsset` / `spotSend`) uses the same funds-action availability as
  withdrawals (owner wallet session, supported account mode, current balances,
  region) on the balances table and in the dialog, and re-checks the region in
  each pre-execution guard. Before submitting, the dialog asks `preTransferCheck`
  about the destination, as the official terminal does: a sanctioned destination
  is refused; an activation fee, or a destination that has never sent a
  transaction on Hyperliquid, opens a review step in the same dialog with the fee
  and a loss warning, and its static `Send` / `Send with Fee` control stays
  disabled until the user acknowledges that this is not a withdrawal to another
  chain; a failed or malformed answer (including one without `userExists`)
  sends nothing. The draft is locked while the check runs, and an answer that
  arrives after the account, network or draft changed is dropped. The SDK
  pre-execution guard asks `preTransferCheck` again inside the funds lock, right
  before signing, and sends nothing when the destination became sanctioned, the
  activation fee differs from the one the user saw, or a loss warning the user
  was not shown is now due (2026-11-19; the official terminal checks only at
  the click). The zero address is not a valid destination. The review belongs
  to the account it was checked for: an account change discards it and its
  acknowledgement, and confirming re-checks that identity. Max does not reserve the activation fee, as on the
  official terminal (its Max is the withdrawable balance floored to 2 decimals,
  or to the token's decimals for spot). Max, the available label and the
  over-balance check read the exact balance string, the same one the execution
  guard compares with Big.js; a JavaScript number rounds a large balance (such
  as `999999999.99999999`) up, so a Max taken from it could exceed the balance
  and be refused on every retry (2026-10-31, P2 D8).
- Send refuses every HyperCore system address as its destination (2026-12-01):
  `0x2222…2222` for HYPE, and `0x2000…` followed by a token index (the first 24
  hex digits are `2` and 23 zeros). The match ignores letter case and needs a
  complete 40-digit address (`domain/trade/hypercore-system-address.ts`, which the
  account ledger uses to label the same addresses). The destination field says
  why and Send stays disabled from the Perps, Spot and unified Trading accounts,
  so `preTransferCheck` is not asked; the SDK execution guard of both `sendAsset`
  and `spotSend` refuses such a destination again, and the Send is reported as
  not sent. Withdrawals keep `isFundsDestinationAddress`, which does not refuse
  these addresses, because their destination is on another chain.
  Official terminal (bundle `config-_mD74-kR.js`, read 2026-12-01): `U8(address)`
  is `address === "0x2222…2222" || address.startsWith("0x200000000000000000000000")`
  on the typed text, without lower-casing; `G8(index)` gives `0x2222…2222` for
  HYPE and `0x2000…0000 + index` otherwise; Send is disabled while
  `U8(destination) && (token === null || destination !== G8(token))`, where
  `token` is the selected spot token's index and `null` for the Perps account. So
  it refuses every system address from Perps and, from Spot, every one except the
  selected token's own; its recent-recipient list leaves system addresses out.
  Moves between HyperCore and HyperEVM have a separate EVM Transfer dialog there,
  with a HYPE gas-fee notice, amounts truncated to the EVM decimals, a contract
  warning for linked tokens other than HYPE, PURR and USDC, and a list of
  excluded tokens. Deliberate deviation: this terminal also refuses the
  selected token's own system address, because it has no HyperEVM transfer
  dialog to carry those protections, its Send copy promises a transfer to another
  Hyperliquid account, and Hyperliquid's HyperEVM guide says assets other than
  HYPE sent to `0x2222…` are lost; it also compares in lower case, so a checksum
  form cannot pass. A Send to the user's own address stays allowed, as on the
  official terminal, and the zero address stays refused.
- Email-wallet withdrawals name their Arbitrum destination. Refuse the wallet's
  own address (the automatic email-wallet deposit would put it straight back),
  the native USDC token contracts of both networks and the zero address
  (`isFundsDestinationAddress`), in the form and again at submission.
- Spot Swap and position Reverse trade, so they follow the trading region gate
  (`useGeoRestriction().actionsBlocked`) like order entry: the balances table
  hides Swap, the swap dialog disables its control and names the restriction, the
  position rows disable Reverse, and the reverse submission re-checks the region
  inside its asset lock. Both also refuse in their SDK execution guard when the
  live region check has turned restricted or unverified since the click, so a
  request waiting for a lock or the legal check cannot be signed after the
  region changed. Closing actions keep their current availability.
- Exits stay open under this terminal's own region check: when only
  `useGeoRestriction()` reports a restricted or unverified region, closing a
  position (market, limit, Close All), TP/SL, cancelling and isolated-margin
  changes remain available; opening trades, Swap, Reverse and funds actions are
  blocked. The exchange's own verdict still blocks everything: `legalCheck`
  `restrictions: "a"` makes `canPerformActions` false, and every signed action
  fails closed on it. The official terminal goes further and hides its close and
  cancel columns and the order form while its IP check is blocked or still
  loading (bundle of 2026-10-30); that is not copied here, because a wrong or
  failed lookup of the terminal's own check would then leave positions that
  cannot be closed, and exchanges that withdraw from a region usually keep a
  close-only mode.
- Agent grants and open-order edits follow the same split (2026-11-19). A
  named Agent (an API wallet, or the linked phone's `Mobile QR`) can trade from
  elsewhere, so `useExplicitAgentApproval` refuses it while this terminal's
  region verdict is restricted or unverified: before the legal check, again
  before the wallet prompt, after the signature and while the send waits for
  its lock. It reads the shared geo query, so a refresh that failed counts as
  unverified; while that query is in its error state the page asks again by
  itself, after 5 seconds and then at doubled intervals up to 60 (the interval
  counts every failure since the page opened, and one recheck sends up to two
  requests), only while it is visible, and stops at the first answer (`use-geo-restriction.ts`,
  2026-12-27). Removing a named Agent (zero address) and the unnamed
  trading-connection Agent keep the exit rule above; the order panel already
  refuses to start the latter while trading is blocked. An order edit is
  classified by the order it places, as the exchange classifies a `modify`
  ([Hyperliquid order book](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)):
  a reduce-only replacement is an exit and stays available, any other
  replacement (spot orders included) is an opening trade, and both order
  editors refuse it in their `batchModify` execution guard, before queueing and
  at the SDK boundary. Hyperliquid's own reduce-only mode for HIP-3 venues draws
  the same line (`setReduceOnly`: reduce-only orders, modifying orders into
  reduce-only orders, and cancels;
  [HIP-3 deployer actions](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/hip-3-deployer-actions)).
- Privy embedded EOA can sign, but it still needs gas for EVM transactions.
- Smart Wallet sponsorship is a Privy/paymaster concern and must be configured
  per chain. UI must not claim sponsorship is available unless the chain is
  configured and the transaction path uses the smart wallet client.
- Bridge2 is retired for deposits: never request a Bridge2 signature or
  submission. The app never stored recovery data for Bridge2 deposits; past ones
  appear in the account ledger like any other deposit.
- Hyperliquid SDK `usdcRouting` is the sole runtime source for deposit and
  withdrawal protocol selection. Validate the response as unknown data and
  accept only exact `bridge` or `cctp` values for both fields.
- Routing queries and cache keys must remain isolated by environment. Loading,
  failed, missing, and malformed responses fail closed and must not reuse a
  route observed on another environment.
- Refetch and validate `usdcRouting` immediately before requesting a signature
  or submitting a transaction. If the route changed after the user reviewed
  the action, abort and require renewed review; never silently switch protocol
  or fall back after an error.
- Both manual and automatic Bridge2 execution paths fail closed. A runtime
  `depositRoute === "bridge"` response pauses new deposits; it is not permission
  to re-enable the retired path and must never become a fallback after a CCTP
  error.
- An external wallet may use the self-submitted Circle `CctpExtension` flow
  only for a fresh `depositRoute === "cctp"`: use the route-specific native
  USDC contract, current fee and Fast Transfer allowance, EIP-3009
  `ReceiveWithAuthorization`, destination domain `19`, the official forwarder
  for both recipient fields, exact hook data, and strict source-receipt event
  validation. Reject Agent/API-wallet recipient addresses.
- Keep direct external-wallet CCTP permanently enabled on Mainnet. Testnet
  external CCTP remains independently gated until funded end-to-end evidence
  is reviewed. A route value is always an execution guard; it does not enable
  a controlled Testnet or sponsored release path.
- Embedded/email CCTP uses the exact embedded EOA for the EIP-3009 signature and
  `CctpExtensionV2` for the burn. The configured Privy Smart Wallet plus
  Arbitrum paymaster/bundler submits and sponsors the transaction. Gate this
  path independently per environment, require funded testnet and small-value
  mainnet evidence, and never infer readiness from Privy authentication or an
  unrelated sponsored transaction.
- Mainnet and Testnet email sessions share the automatic full-balance flow,
  independently controlled by each environment's sponsored flag
  ([ADR 0040](adr/0040-automatic-email-wallet-deposits.md)).
  The root host checks the exact active embedded owner, route, balance, fee and
  recovery state, then refreshes the balance inside an exclusive browser lock
  before calling the automatic execution scope. The modal explains automatic
  funding and has no second Deposit action; Done only closes it.
- Automatic execution preserves the funds-action lock and fresh route, geo,
  legal, exact-owner, fee, allowance, chain and paymaster checks. Existing
  pending or unknown submissions must prevent a new authorization. Mainnet
  manual sponsored callers still require exact reviewed balance and fee values
  and fail on drift; automatic callers do not require a manual review, but the
  execution boundary treats the submitted full balance as the locked value:
  it re-reads the native-USDC balance inside the funds-action lock before
  signing and again before broadcasting, and any difference aborts (the host
  then retries with the refreshed balance). Automatic callers also verify the
  owner's fresh legal status before signing, because no dialog gate ran. The
  host reports a no-hash submission or an unconfirmed submitted one as a
  persistent unknown status, not as a failure. The host is eligible only while
  the legal status is known and allows actions, the legal check at the
  execution boundary is bound to the account that signs, and no automatic
  attempt starts while an earlier sponsored authorization is unresolved.
  Session restoration may process an existing eligible balance. This requires
  the application page to be running and does not promise offline initiation.
- ZeroDev mainnet sponsorship must use a narrow Arbitrum One contract policy
  for the official `CctpExtensionV2` proxy
  `0x3289e443a95B28Bcedacc4B33C689b0C9b84ffAB` and
  `batchSponsorDepositForBurn` selector `0x300fb2a3`; do not use `Sponsor all
  transactions`.
  Request, per-transaction gas, aggregate gas, and gas-price limits constrain
  sponsored infrastructure spend, not USDC value. Size them from measured
  production traffic with monitored headroom instead of copying testnet
  limits. Limit exhaustion must fail the UserOperation without falling back to
  another contract or to user-paid gas.
- The sponsored mainnet build flag is global and has no wallet or user
  allowlist. After ZeroDev is narrowed and production capacity limits are set,
  complete a small-value mainnet E2E in a controlled, non-public
  production-candidate environment using the release commit and bundle. If
  traffic cannot be isolated, add a real runtime allowlist or equivalent access
  control before calling the run a canary. A public `both` bundle makes the
  automatic path available to every eligible email-wallet user.
- The V2 authorization nonce must bind owner, amount, validity window, and full
  deposit data. Verify the receipt per `owner + amount + authNonce`; a matching
  `SponsoredDepositForBurnSkipped` is a definitive failure even if the outer
  transaction succeeded. Do not validate the embedded owner from an
  account-abstraction outer transaction's sender or target.
- Persist the source transaction hash for CCTP recovery. Sponsored records also
  persist mode and `authNonce`, never the authorization signature. A confirmed
  source revert, invalid burn event, or matching skipped event is terminal and
  must remove that recovery item; an RPC timeout or unknown receipt must
  preserve it. A Circle `forwardTxHash` proves forwarding was submitted, not
  that HyperCore credit is complete.
- A Privy Bundler may include multiple users in one outer transaction. Match
  Circle's raw V2 message to the tracked environment, native USDC, direct or
  sponsored Extension, amount, Forwarder, and owner hook before accepting its
  forwarding hash. Ignore unrelated messages; zero or multiple exact matches
  must remain fail closed.
- Keep embedded-wallet recovery tracking mounted outside the deposit modal.
  Remove the local source record when Circle returns a `forwardTxHash` so a
  completed automatic deposit cannot block the next balance arrival; reuse the
  same TanStack Query key when the modal is open to avoid duplicate polling.
- Before a sponsored Smart Wallet broadcast, persist a minimal authorization
  intent (`env`, exact owner, amount, `authNonce`, expiry) without its signature
  or calldata. If the Bundler outcome is unknown and no source hash is returned,
  block another signature across modal close and reload until the authorization
  expires. Returning a Bundler hash is insufficient: remove the intent only
  after the exact sponsored success event proves the EIP-3009 authorization
  was consumed. Source reverts and skipped entries retain the tombstone until
  expiry.
- Map `withdrawalRoute === "cctp"` to `sendToEvmWithData` and `bridge` to
  `withdraw3`. The user does not independently override the protocol-selected
  withdrawal route.
- Deposit UI must distinguish:
  - transaction not submitted,
  - submitted but not confirmed,
  - confirmed on Arbitrum,
  - credited on Hyperliquid,
  - timed out or failed.
- Withdrawal amounts shown to users must account for Hyperliquid withdrawal
  fees when showing net received values.

### Important Files

- `apps/terminal/src/lib/hyperliquid/use-deposit.ts`
- `apps/terminal/src/domain/trade/usdc-routing.ts`
- `apps/terminal/src/hooks/trade/use-usdc-routing.ts`
- `apps/terminal/src/config/cctp-deposit.ts`
- `apps/terminal/src/lib/trade/cctp-deposit.ts`
- `apps/terminal/src/lib/trade/cctp-deposit-tracking.ts`
- `apps/terminal/src/components/trade/tradebox/deposit-modal.tsx`
- `apps/terminal/src/components/trade/tradebox/embedded-deposit-auto-bridge.tsx`
- `apps/terminal/src/components/trade/positions/send-modal.tsx`
- `apps/terminal/src/domain/trade/hypercore-system-address.ts`
- `docs/hyperliquid-signing.md`
- `docs/withdrawals.md`

### Regression Coverage

- Route normalization rejects missing, malformed, and unknown values.
- Mainnet and testnet routing state cannot cross-contaminate each other.
- Manual and automatic Bridge2 deposits remain blocked for every routing state.
  External and sponsored CCTP may execute only after a fresh `cctp` result and
  their independent environment gate. A fresh `bridge` result pauses deposits
  instead of enabling Bridge2.
- CCTP tests cover fee/allowance changes, official addresses and domains,
  testnet recipient eligibility, Agent-address rejection, amount caps, direct
  and sponsored receipt mismatch, matching skipped events, AA outer-transaction
  independence, version-one recovery migration, refresh recovery, and terminal
  source failure cleanup.
- Sponsored tests exercise both environments' automatic full-balance flow:
  disabled flags, invalid identity, route/fee/balance failures, exclusive locks,
  StrictMode replay, persisted recovery and unknown outcomes. The real Mainnet
  auto host is tested with the real deposit hook and simulated external clients,
  without a modal or click; a remount must not duplicate the pending deposit.
  Email modal/form tests require no second Deposit action. Manual execution
  review checks and external-wallet submission regressions remain covered.
- Withdrawals use only the protocol-selected route. A pre-submit route change
  aborts before signing and requires the user to review the updated fees and
  action.
- Send refuses HyperCore system addresses: `funds-destination-rules.test.ts`
  holds the address table (HYPE, `0x2000…` with token indexes, checksum and
  upper-case forms, near misses), and `funds-action-balances.test.tsx` renders
  the real Send dialog from the Perps, Spot and unified Trading accounts (field
  error, disabled Send, no `preTransferCheck`, no SDK call) and drives both
  pre-execution guards and the SDK execution guard with a destination that
  became a system address after the form check.

## 3. Market, Symbol, And Perp Dex Mapping

### Boundary

Human display symbols, Hyperliquid API coin identifiers, TradingView symbols,
spot `@index` symbols, and builder-deployed perp dex symbols are not
interchangeable.

### Rules

- The selected market is the source of truth. Do not parse business semantics
  from display text.
- Spot markets must use spot metadata to map `@index` to display base/quote and
  to the Hyperliquid candle/API coin.
- Builder-deployed perp markets must preserve their dex namespace for API calls
  when required, but icon/display fallbacks may use a stripped base symbol.
- Current-dex account fields must come from `clearinghouseState` for that dex:
  - main perp: omit `dex`,
  - builder-deployed perp: include `dex: currentDexName`.
- Do not show default perp account balances on a builder-deployed perp market.
- `withdrawable` is the source for available/withdrawable perp funds. Do not
  substitute spot `USDC.total`, `accountValue`, or `totalRawUsd`.

### Important Files

- `apps/terminal/src/lib/markets/*`
- `apps/terminal/src/components/trade/chart/datafeed.ts`
- `apps/terminal/src/components/trade/chart/tradingview-chart.tsx`
- `apps/terminal/src/hooks/account/*`
- `docs/architecture/market-system.md`

## 4. TradingView Lifecycle

### Boundary

TradingView is infrastructure, not a disposable React view. Recreating it on
ordinary UI changes causes blank charts, stale symbols, iframe failures, and
mobile regressions.

### Rules

- Initialize the widget only when the chart container genuinely mounts.
- Symbol changes should use TradingView's symbol change API where possible, not
  React unmount/remount.
- Theme changes must use `widget.changeTheme(...)`; do not include theme in the
  widget initialization effect dependency list.
- Locale changes must not force a route reload. If TradingView cannot hot-swap
  a locale, isolate the smallest possible chart-only refresh and keep app state
  stable.
- Mobile tab switches must not destroy the chart widget unless the whole market
  surface is leaving.
- The desktop chart panel hosts a `Chart | Funding` view strip
  (`ChartPanel showFundingTab`, enabled only by the main workspace). Showing
  Funding keeps the widget mounted: `TradingViewChart` receives `active={false}`
  and its layer is hidden with `invisible opacity-0 pointer-events-none` plus
  `aria-hidden`. Never hide that layer with `display:none`, never wrap it in the
  `@sairn/ui` `TabsContent` (its `[&[hidden]]:!hidden` rule removes the chart), and
  never remount the widget for a view change. The strip has a fixed height for
  every market kind so the widget height does not change on spot/perp switches.
  `docs/market-funding-history.md` owns the view.
- Chart datafeed callbacks must not capture stale symbols. Use stable refs or
  request-scoped guards for async responses.
- The datafeed declares `has_weekly_and_monthly: false`, as the official
  terminal does, so the library requests daily bars for 1W and 1M charts and
  builds those bars itself. `chart-datafeed.test.ts` covers history and realtime;
  `node apps/terminal/tests/browser/chart-resolution-probe.mjs <origin>` checks
  the real library against a running server.
- No `getBars` call is dropped or answered with an empty result because of the
  market and interval on screen. An indicator that reads daily data asks for `1D`
  on a 1 hour chart, and the library keeps the series of an interval the user has
  just left, so such an answer leaves a missing indicator, a gap or a blank chart
  that is still there when the user returns. The history target (the market and
  interval on screen) decides only what may change the chart's rate-limit notice,
  its error and its retry state, which request waits inline for the rate limit,
  which parked requests are sent now and whether a reloaded series resets the
  chart. The target is compared with the resolution the library asks for
  (`getDatafeedRequestResolution`: `1D` for daily, weekly and monthly charts),
  never with the chart's own resolution: with `1W` or `1M` a failure on those
  charts would never be retried or shown (the same mismatch dropped their
  requests in the 2026-10-30 audit, C1). One answer is treated differently: an
  older-history request whose series the library has emptied since gets no bars and
  never "no data", which would mark the empty series as complete. The library then
  loads the series afresh; it sends no second request for a series before the first
  one is answered.
- The library can replace its newest bar and append newer ones, nothing else:
  [TradingView](https://www.tradingview.com/charting-library-docs/v28/connecting_data/datafeed-api/required-methods/)
  says "You cannot update a historical bar using this method. Otherwise, you get
  the putToCacheNewBar: time violation issue." A bar appended too early therefore
  freezes the one before it at whatever prices it had. The rules live in
  `apps/terminal/src/lib/chart/candle-series.ts`, one series per symbol and
  resolution the library loads ([ADR 0087](adr/0087-chart-series-repair-in-place.md)):
  - A candle stream opens a new bar only after one of its frames has confirmed
    the newest bar the library has. Loaded history confirms nothing. When the
    first frame is already a later bar it waits: one `candleSnapshot` that starts
    at the library's newest bar brings that bar's final prices and every bar after
    it, and then the waiting frame follows. The snapshot ends at a fixed time far
    ahead (`NEWEST_CANDLE_END_MS`), never at one computed from the device clock: a
    device a few seconds slow would cut off the candle that has just opened, and
    nothing would bring it back while the market stays quiet.
  - A reconnect takes the confirmations back (`handleConnectionLoss`): every
    candle stream subscribes again, including one that waits out the store's
    five-second release, and every series the library is subscribed to is repaired
    with one such snapshot. The chart is not reset: loaded history, the visible
    range, indicators and drawings stay. A repair never joins a request that is
    already under way, and an interruption voids the one under way: an answer
    from before the interruption says nothing about what was missed during it. A
    repair ends when a frame confirms the library's newest bar or its snapshot
    reaches the newest bar any frame has shown; when the snapshot has an older
    reading of that bar, the chart takes the one the frame gave. An indicator that
    throws while it takes a bar does not stop the repair; the error goes to
    `reportError`, so the console and the client error report still have it.
  - A subscription that starts more than five seconds after the newest part of its
    history was requested is repaired the same way, which covers an interval left
    while it was loading and a slow answer. The look back for older candles, sent
    when that part has no trades, does not count: it says nothing about the newest
    ones. A chart that joins another chart's request takes the time that request was
    sent, not the time it joined: a daily chart built again for a new language asks
    for the same range and would take candles from before for current ones. Ranges
    are computed in whole seconds, so that a clock that moves on by a millisecond
    while the range is prepared does not send the same request twice.
  - A market without any candle has no bar a frame could confirm, so its first frame
    waits too: one snapshot from the beginning brings every candle since the first
    trade in order, and the library appends them to its empty series. A reconnect
    and a subscription more than five seconds after the history was requested ask
    once the same way, and a market that is still empty is left alone. The rule
    compares only the times candles carry, never the device clock: a device a few
    seconds fast would otherwise take the candle after the first one for the first.
  - A failed snapshot is asked for again every five seconds. One that ends before
    the waiting frame is asked for again after one, two, four and then every five
    seconds, so a server that stays behind never costs one request a second. Until
    it succeeds the newest candle stands still without a notice.
  - When the snapshot has more than 500 bars or does not begin with the library's
    newest bar, the series is reloaded in full through
    `onResetCacheNeededCallback`, and the chart's data is reset when the series
    belongs to the market on screen, whatever its interval. A reload ends one minute
    after the device's present, so a device behind the exchange may not reach what
    it is reloaded for, and the bars are then added in place whatever their number.
    A snapshot that joins the newest bar is reloaded only when the reload reaches
    its last bar: otherwise it would stop at the same bar again and again. One that
    leaves a gap, because more bars were missed than the exchange returns, is
    reloaded when the reload reaches its first bar: adding it in place would keep
    the gap. A first load never asks beyond the library's range, because TradingView
    wants bars in `[from, to)` only.
  - A reload runs only while requests are allowed: the page visible and online, the
    chart panel shown and the rate-limit gate open. Until then the series remembers
    that it is due and takes no frame. The library empties a series at once when it
    is told to reload, so a reload whose reset and request cannot follow would leave
    old candles standing when the user goes to another market and back meanwhile.
  - A request starts where the library's range starts, also when that is more than
    5,000 bar times before its end. The exchange keeps the newest 5,000 candles of an
    interval and has none for a time without trades, so a quiet market has candles
    further back. Cut to 5,000 bar times, the answer would leave a hole that the
    library takes for loaded.
  - The datafeed remembers, per symbol and resolution, the newest bar that the
    exchange has shown in any frame or repair: the whole bar, not only its time,
    because a snapshot can be older than a frame. It outlives a reload and a visit
    to another market. Of two readings of one bar the one with the larger volume is
    the newer. Once a frame has taken volume back, an answer asked for before that
    frame no longer counts for that bar; later bars in it still do. A load that ends
    before the remembered bar, or has an older reading of it, is
    repaired as soon as the library subscribes, without waiting for a trade. A
    repair that an earlier visit asked for may answer after that; if it shows
    something newer, the open series is repaired once more. A repair asks again only
    while the bar is missing. When its snapshot merely has an older reading, the
    remembered bar goes on the chart and nothing more is asked.
  - An answer that comes after a frame has confirmed the series is not asked for
    again. What it has beyond the chart is added, unless it leaves a gap or the
    stream took volume back meanwhile. A snapshot can be a moment ahead of the
    stream, in a busy market every time, and asking again would then repeat with
    every trade until the exchange limits the requests.
  - A first load always asks the exchange. An empty answer is remembered only for
    the ranges before it, and a first load that finds candles forgets it: a market
    may have had its first trade since, and the library's range follows the device
    clock, which cannot tell up to which candle the market was empty.
  - Until a frame confirms the newest bar, a bar with its time and a smaller
    volume is ignored as older. This relies on the volume of a candle never
    falling, which the exchange does not document: a bar whose volume was
    corrected down keeps the old values until the frame after the confirmation, or,
    when it closed before a frame confirmed it, until the series loads again. After
    the confirmation every frame replaces the bar and the remembered one.
- Once the chart is ready, a `getBars` call whose candles do not arrive is left
  unanswered, never passed to `onError`: the library keeps that error with the
  series and hands it to later subscribers without asking again until it drops or
  resets the series. The datafeed parks the request and sends it again. A first
  load then ends at the present, not at the moment of the first attempt, which can
  be hours old:
  - 2, 5 and 10 seconds after a failure of the chart's own request
    (`history-recovery.ts`), and every five seconds for any other request of the
    market on screen: an indicator's daily candles, or the older history of an
    interval just left. While an indicator waits for data the library sends at most
    one more request for older history of the chart's own and then none, so scrolling
    left would soon load nothing. The five seconds belong to one failure: when
    another event sends the request first, the old timer does nothing.
  - Also when the page returns to the foreground or the network returns, when
    the rate-limit gate opens, when the chart panel is shown again, when the market
    or interval changes, and on Retry.
  - Each of these, except the five-second retry, which sends only its own request,
    sends all parked requests of the market on screen. One of another market waits
    until that market is shown again.
  - After the third retry fails, `giveUpHistory` ends the older-history requests
    of the market on screen with "no data", so live bars continue, and the error
    with Retry appears only when that market's own first load is missing and
    nothing is drawn, also when it is the full reload of a chart that had bars.
    Retry sends the parked requests again in the same widget, so indicators and
    drawings stay, and cancels an automatic retry that still waits for its time: that
    one would find nothing to send again and reset or rebuild the chart. A parked
    request of another market neither hides that error nor is ended by it.
  - Before the chart is ready a failed request is answered with "no data" instead,
    and the series is reloaded once as soon as the library uses it and requests are
    allowed; that reload is parked like any other when it fails. The library is ready
    only after its first load is answered. Until then it neither hands over its
    indicators and drawings nor takes another market, so a chart built
    again for a new language or number format would lose unsaved work when its market
    fails to load. For the same reason a request is answered with "no data" at once
    when the user picks another market before the chart is ready, also after picking
    the first one again: waiting for it would keep the new market blank for up to the
    12 seconds of its timeout.
    Only a chart whose first load gets no answer at all within 15 seconds is rebuilt,
    once.
  - A parked first load of a market that is left stays until that market is shown
    again or the chart closes, at most one per market and interval. The library
    sends no signal when it drops a series it never subscribed to, and it may still
    be waiting for the answer.
  - Limits: live bars stand still while an older-history request is being retried,
    because the chart waits for the older bars and shows both together; once it is
    given up, scrolling left loads nothing more until the series is dropped
    (about ten seconds after leaving it) or the page reloads. A first load that
    brings fewer candles than the library asked for, as always on 1 minute, is drawn
    only after the older-history request that follows it: while that one fails, the
    chart is empty, for about 20 seconds, and then shows what it has. A series left during
    such a request is dropped only after it is shown and left again, and costs one
    snapshot per reconnect until then.
    A trade between the snapshot and the start of the stream, when they are less
    than five seconds apart, appears with the market's next trade, also the first
    trade of a market. That first trade is shown after one round trip, not at once.
    A first load ends where the library says, one minute after the device's present,
    so on a device more than a minute slow the newest candles that this chart was
    never told about wait for the next trade too, which brings all of them. So do
    trades of an interruption when the snapshot that repairs it lags behind the
    exchange and no frame brought them. Trades that the candle stream itself leaves
    out of a closing bar stay missing until the series loads again (ADR 0087).
- These two rules rely on library behavior that TradingView does not document;
  ADR 0087 lists it for 28.3.0. After every library upgrade, or a change to
  `candle-series.ts`, `datafeed.ts` or the recovery in `tradingview-chart.tsx`, run
  `node apps/terminal/tests/browser/chart-history-probe.mjs [chromium|webkit]`.
  It starts its own server, needs the installed library and a Playwright browser,
  reaches nothing beyond loopback, exits non-zero on a failure and is not in CI.
- The library draws no shape while its main series has no candle, so a line that
  could not be drawn is tried again after longer and longer waits. Every history
  answer for the market on screen ends those waits (`forgetFailedCreations`), and so
  does giving up its older history: position, liquidation and order lines come back
  with the candles, not up to half a minute later. The first answer alone is not
  enough, because on 1 minute the library draws nothing before the second.
- Overlay line text comes from translated labels and the number formatters
  (`use-tradingview-overlay-lines.ts`); the position size goes through
  `formatDecimalString`, never `Big#toString`.
- The widget iframe must remain interactive on mobile. Do not apply
  `pointer-events: none` to the loaded TradingView iframe.
- CSP changes must keep the main document strict while allowing the
  charting-library same-origin iframe mode.
- The chart library is not tracked in this repository. `pnpm chart:fetch`
  installs it from the private `gatu-chart-library` repository into the
  ignored `apps/terminal/public/charting_library/` and checks every file
  against `deploy/manifests/tradingview-charting-library.json`
  (`docs/adr/0054-chart-library-outside-the-repository.md`). Never commit it.
  Every directory below the library root on a manifest path must be a real
  directory and each manifest file a regular file.
- The vendored loader (`charting_library.js` and its esm/cjs/standalone
  copies) carries one local patch in `_create`: the `innerWindowLoad`
  listener is registered after `document.open()` and before
  `document.write(...)` through `_listenInnerWindowLoad`; the blob-iframe
  branch, which writes nothing, and the missing-`contentWindow` warning branch
  call the same helper where the upstream code registered it, so those paths
  keep their behaviour (the warning branch still throws on the null window).
  The upstream order (listener after `document.close()`) loses the event on WebKit whenever every inner bundle is
  already in the page's memory cache, which is the second widget of a page on
  production (immutable bundles, ADR 0006): the inner document dispatches the
  event synchronously during the write, `onChartReady` never fires and the
  chart ends in "Something went wrong" after the ready watchdog. The listener
  cannot move before `document.open()`, which removes every listener on the
  inner window. `chart-library-loader-handshake-contract` pins the source
  order in all four copies and `chart-library-loader-handshake` runs the real
  loader against a stub iframe whose write dispatches the event synchronously
  (with the upstream order as a negative control); both are in the CI
  TradingView step through its `chart-*` glob. Re-apply the patch and
  regenerate `deploy/manifests/tradingview-charting-library.json` on every
  library upgrade; `chart-rebuild-webkit-probe.mjs` with
  `serve-immutable-build.mjs` reproduces the failure on a local build.
- The vendored library samples 2% of chart loads to insert a Google Analytics
  loader from inside the iframe, gated by its internal feature flag `14851`.
  Keep `"14851"` in `CHART_DISABLED_FEATURES` and never add
  `www.google-analytics.com` to any policy; the chart CSP blocks the loader
  as a second line. Re-check after every library upgrade with
  `node apps/terminal/tests/browser/chart-analytics-probe.mjs <origin>`, which
  forces `Math.random` to `0` in every frame so the sampled branch would run.
- TradingView theme CSS runs inside the iframe, so application CSS variables
  do not inherit into it. Define its semantic background variables inside
  `apps/terminal/public/tradingview-theme-{dark,light}.css`: the canvas uses
  the terminal dark background `#0F1A1F`. Since 2026-12-04, by the operator's
  decision, the chart's own chrome and floating layers take that canvas color
  in the dark theme instead of the raised `#1D1E26`: the top and left
  toolbars (`--tv-bg`, separated from the canvas by their `--tv-border`
  lines), and, through `--tv-dialog-bg`, the dialogs the library opens
  (every element that wraps a `data-dialog-name` node), its drop-down menus
  (`menuWrap-`), its tooltips and its inputs. The library reads several
  variables for these surfaces, so the dark block sets each of them to
  `--tv-dialog-bg`: the popup and dialog backgrounds, `--themed-color-bg-primary`
  (the `theme-white`, `theme-round-shadow` and `theme-chart` tooltip variants
  and the calendar), the two tooltip backgrounds and the input, disabled-input,
  read-only-input and rename-input backgrounds. The library draws no backdrop
  behind a dialog, a menu or a tooltip, so a 1px `--tv-border` outline is
  their edge; do not remove it. Each floating surface gets one outline: the
  dialog rule stands alone because it needs `:has()` (a browser without it
  loses only that outline, never a background), the menu rule skips the
  transparent wrapper the library reuses for event-marker cards
  (`menuWrap-xBKhVqal`, a hashed class to re-check when the library is
  upgraded), and a `theme-white` tooltip keeps the border the library puts
  on its outer holder instead of a second one on its body. Inputs keep their
  own border; `--themed-color-input-border` uses the application's input
  stroke mix because the 60% divider tint is too faint on a field that has
  the dialog's own colour. This differs on purpose from the application's
  own menus and tooltips, which stay on the raised `bg-overlay`
  ([ADR 0063](adr/0063-tradingview-dark-surfaces-on-canvas.md)).
  `--tv-raised-bg` (`#1D1E26`) stays on the variables that decision did not
  name: the button, tree, content-item and indicators-hint backgrounds, the
  library's scrollbar colour (`--themed-color-scroll-bg`) and the five
  neutral container fills, one of which
  (`--themed-color-container-fill-primary-neutral-extra-light`) is the
  borderless pill of the library's touch search field. Every variable the
  dark block sets must also be set in the light block: in the dark-first
  file the dark block is also `:root`, so a variable the light block lacks
  keeps its dark value in the light theme. The light theme already drew all
  of these on the canvas white and is unchanged. `chart-theme-colors` parses
  both stylesheets: the two theme blocks must be identical across the files,
  the listed variables must resolve to the canvas colour in the dark block
  and not in the light one, the raised colour may remain only on the listed
  variables, the page and toolbar rules may set no other background, and the
  outline rules are compared whole. It reads the stylesheets, not a rendered
  chart.
  The interface accent in both stylesheets is neutral
  (ADR 0060): text, icons, borders and selection tints use the `--action`
  value of each theme (`#edeef2` dark, `#15171e` light); the solid fills the
  library draws on (`--themed-color-brand*`, checked and pressed
  checkbox/radio, active switch, `container-fill-primary-accent-bold`, drawer
  pressed item) use the `--action` rest, hover and pressed values, and every
  foreground drawn on them (check mark, radio centre, calendar accent date,
  active list-row title, line-width bar, drawer item text, primary button
  text) uses `--on-action`, like the terminal's own primary button; the
  library's newer button, text-button and selection variables
  (`--themed-color-btn-brand-*`, `text-btn-*`, toolbar toggles, selected rows)
  follow the same split. `--themed-color-button-text-color` is shared with the
  library's red and green buttons, so it keeps its earlier value at the root
  and takes `--on-action` only on the primary and ghost button selectors; the
  pressed switch track stays a darker neutral because the library draws a
  white thumb on it. ADR 0060 lists the variables left to the library.
  `tradingview-theme-accent-contract` pins each role once per theme block and
  the 4.5:1 contrast, and fails when the library CSS gains a variable that
  falls back to its blue and is neither set nor on the reviewed list in
  ADR 0060. `--chart-accent` still feeds the custom-theme palette and is not
  this accent.
- A neutral accent cannot mark a selection by itself. The library shows three
  selected states by text colour alone: the header radios (intervals and
  starred chart types), the active tool in the drawing toolbar and the active
  tool in the starred drawing-tools bar. Both stylesheets therefore paint the
  library's own hover plate of these controls with
  `--tv-color-toolbar-toggle-button-background-active` (15% of `--action`, the
  fill its magnet and lock toggles already use) and its `-hover` value under
  the pointer. The fill adds no width or weight, so choosing an interval moves
  no button. The rules select roles, `i-active` and unhashed class prefixes,
  never a hashed class. `chart-theme-colors` pins the rules, and
  `tradingview-theme-accent-contract` compares the composited fills and fails
  when the set of library selectors that read the active text colour changes.
  It does not see a new control that reuses one of the listed selectors or
  takes that colour through another variable. Neither test renders a chart:
  after every library upgrade, or a change to these rules, also run
  `node apps/terminal/tests/browser/chart-selected-state-probe.mjs <origin>`
  against a running server. It reads one screenshot pixel of each control's
  plate, in Chromium only. A selector that matches nothing passes every
  stylesheet test, which is how the earlier `[data-ht-active="true"]` rule
  stayed unnoticed (issue #145).
- Keep the single theme-aware TradingView stylesheet used by runtime theme
  switching; changing CSS URLs on theme changes would require rebuilding the
  iframe.
- A rebuilt iframe paints the library's own light `body` background
  (`#e0e3eb`) as soon as the library stylesheet loads, some tens of
  milliseconds before `custom_css_url` applies the terminal theme. The
  `data-chart-initializing` mask must therefore be fully opaque at the commit
  that starts a rebuild: it never transitions in (only out), because a fade-in
  leaves the light body visible on the dark terminal during a locale rebuild.
  `tradingview-chart.test.tsx` pins the mask class at removal time.
- `numeric_formatting` (decimal sign and grouping separator) can only be given
  when the widget is created, so the chart follows the number-format setting
  through the same state-preserving rebuild as a locale change
  (`requestStatePreservingRebuild(widget, "numeric-format")`), never through a
  reload. The vendored library's `widget.save` calls back synchronously, so a
  second creation-option change in the same commit is collapsed by the
  not-ready branch rather than merged into a pending save;
  `docs/number-format-setting.md` owns the rule.
- Chart price precision is a function of the market, never of the digits a
  price string happens to have. `getChartSymbolInfo` derives `pricescale` and
  `variable_tick_size` from `szDecimals` and the market kind under
  Hyperliquid's tick rules (`apps/terminal/src/lib/chart/price-format.ts`).
  `variable_tick_size` gives every value the decimals of its rounding to five
  significant figures, so a price crossing a power of ten never rebuilds the
  widget. `pricescale` is the band of the reference price: it does not format
  values in the default price format, but it sets the smallest price-axis step
  and the drawing price step, and TradingView caches it per symbol for the
  widget's lifetime. `docs/adr/0035-chart-price-precision-from-market-rules.md`
  owns the band limits and the tradeoffs. The limits rely on the vendored library
  giving a price equal to a band limit that band's tick, which unit tests can
  only mirror: re-check after every library upgrade with
  `node apps/terminal/tests/browser/chart-price-format-probe.mjs <origin>`.
- Candle history goes through `apps/terminal/src/lib/chart/candle-gate.ts`, the
  only gate for `candleSnapshot`. It is keyed per network, shares identical
  in-flight requests, and backs off only on HTTP 429 (`Retry-After`, otherwise
  10 to 60 seconds, never under one second), with a single probe request while
  the gate is half open. Keep the three invariants of the 2026-08-20
  rate-limit fix: a consumer never aborts the shared HTTP request (a sent
  request counts against the limit anyway); closing and reopening the gate go
  through the episode guard, so a late response from an earlier rate-limit
  episode cannot reopen or re-escalate a newer one; failures other than 429
  never enter the cooldown. The gate itself retries nothing: history retries
  after 2, 5 and 10 seconds and on lifecycle and gate events, and the snapshot
  that repairs a live series every five seconds (both described above). None of
  them sends a request while the page is hidden or offline, the chart panel is
  not shown or the gate is closed, and a request that waited inline for the gate
  is parked when the wait ends in one of those states. Not built:
  a cooldown shared across tabs, scheduling for all info requests, and a
  backend proxy. `candle-gate.test.ts` and `chart-datafeed.test.ts` pin the
  behavior.
- Fonts are scoped to a document, so the `@font-face` rules in the application
  stylesheet do not reach the chart iframe. `CHART_CUSTOM_FONT_FAMILY` and the
  theme stylesheets use a system font stack and must not name an application
  webfont: a family the iframe cannot resolve silently falls through to the
  rest of the stack. Using a webfont in the chart requires declaring its
  `@font-face` inside both theme stylesheets with a stable URL;
  `chart-font-family-contract` pins this.

### Important Files

- `apps/terminal/src/components/trade/chart/tradingview-chart.tsx`
- `apps/terminal/src/components/trade/chart/chart-panel.tsx`
- `apps/terminal/src/components/trade/chart/datafeed.ts`
- `apps/terminal/src/lib/chart/price-format.ts`
- `apps/terminal/src/lib/chart/candle-gate.ts`
- `apps/terminal/src/lib/chart/candle-series.ts`
- `apps/terminal/src/lib/chart/history-recovery.ts`
- `apps/terminal/src/config/chart.ts`
- `apps/terminal/src/config/security-headers.ts`
- `apps/terminal/vite.config.ts`

## 5. Mobile Runtime Layout

### Boundary

Mobile Markets, Trade, and Account views are view states inside the terminal,
not separate app sessions.

### Rules

- Keep shared mobile shell elements stable: top market selector, bottom nav,
  chart shell, and WebSocket-backed data stores should not churn on tab switches.
- The Account view releases its subscriptions while it is hidden (`Activity`),
  and the store drops a stream's data with its last consumer. A stream that only
  this view reads is therefore empty on every return until its next frame. What
  the account summary waits for must come from a stream the page keeps open, or
  from one that answers a subscription with a snapshot: `allMids` does neither
  (first frame up to about 12 seconds later, measured 2026-12-25), which reset
  the whole summary to placeholders for about ten seconds on each return
  ([issue 128](https://github.com/haoyu8962-netizen/sairn/issues/128)). Token
  prices therefore come from `fastAssetCtxs`. Known exception: when the page
  cannot use that stream (no `deflate-raw`, or the stream locked) they come from
  `allMids`, held by the consuming view alone, and the wait on return remains.
  `spot-token-usd-price-retention.test.tsx` pins the normal path with the real
  store, `Activity`, account summary and balance rows; the account snapshots in
  it are fixtures.
- Prefer same-route view state over full route replacement for Markets/Trade
  tabs.
- Do not use hidden mounted views if they continue expensive subscriptions or
  effects. If a view is mounted for continuity, guard its effects by active
  state.
- The Markets view shows a fourth Funding tab for perpetual and HIP-3 markets
  only. While it is shown, `MobileChartView` and `MobileBookView` stay mounted
  with `active={false}`: the book layer is visible and active only for Order
  Book or Trades, and the funding query runs only while its own tab is shown.
  Disabling a TanStack query does not abort a request already in flight, so
  hiding the funding view cancels its current key when no other active observer
  uses it: the fetch signal aborts, pagination and page retries stop, and the
  previous cache is kept. The funding view mounts on first selection and then
  stays mounted; a switch to a spot market falls back to Chart.
- React `Activity` in `hidden` mode unmounts effects, which destroys the
  TradingView widget. The Markets view may start hidden to defer its first
  render, but once it has been shown it stays `visible` and hides through the
  existing wrapper classes, so the chart survives Markets/Trade/Account
  switches (see `use-has-been-active.ts`). The official terminal keeps one
  chart iframe across its Chart/Order Book/Trades tabs the same way.
- Scroll behavior must be owned by one clear container. Avoid nested vertical
  overflow chains that fight each other.
- Orderbook and chart transitions should retain the previous valid frame until
  the next symbol snapshot arrives. Avoid blank skeleton flashes for normal
  symbol switches.

### Important Files

- `apps/terminal/src/components/trade/mobile/mobile-terminal.tsx`
- `apps/terminal/src/components/trade/mobile/mobile-trade-view.tsx`
- `apps/terminal/src/components/trade/mobile/mobile-chart-view.tsx`
- `apps/terminal/src/components/trade/mobile/mobile-trade-layout.tsx`
- `apps/terminal/src/components/trade/mobile/mobile-account-view.tsx`
- `apps/terminal/src/components/trade/orderbook/*`

## 6. WebSocket And Account Data

Mobile presentation must follow [Mobile data presentation](mobile-data-presentation.md): subscription readiness and first-snapshot readiness are separate, passive loading/recovery stays quiet, and display placeholders never relax action guards.

### Boundary

Market data and account data are separate subscription domains sharing the same
transport. Adding account subscriptions must not disturb market subscriptions.

### Rules

- Reuse the shared WebSocket connection. Do not open a separate socket for
  account data without an explicit architecture decision.
- On symbol/dex/address changes, unsubscribe the exact old subscription before
  subscribing to the new one.
- Components that use the same subscription share one store entry, and the first
  one's subscriber serves it until the last one leaves, also after that
  component moved to another symbol. Every later subscribe of the entry (page
  return, retry, stale recovery) therefore uses the parameters and the
  accumulation buffer captured with its key, never the component's latest
  render (`useSub`, `useSubscription`; `use-sub.test.tsx`).
- Do not clear visible orderbook/chart state until a first snapshot for the new
  symbol has arrived, unless the UI explicitly marks a transition state.
- Account realtime state should use account-level subscriptions where available
  and keep REST `/info` only as initial snapshot / reconnect fallback.
- All subscription handlers must route strictly by channel/type to avoid account
  payloads entering market stores or vice versa.
- Subscription staleness is measured on the local monotonic clock
  ([ADR 0022](adr/0022-subscription-staleness-monotonic-clock.md)). Every frame
  carries two receipt times (`FrameReceipt` in
  `internal/websocket/frame-receipt.ts`): the wall-clock `receivedAt`, which the
  store exposes as `lastMessageAt`, and a `performance.now()` receipt, which it
  exposes as `monotonicLastMessageAt`. The watchdog, the commit of a value
  buffered while the page was hidden, the foreground-resume expiry, the socket
  inactivity check (`transport-monitor.ts`) and the five-second wait of the
  incremental `l2` gate (`subscriptions/l2-subscription-gate.ts`) all use
  `getReceiptAgeMs`, the larger of the monotonic and the wall-clock age.
  Setting the system clock back therefore cannot keep a silent stream fresh,
  while a forward jump, or a device sleep that `performance.now()` may not
  count, still ages the data as it did before. A negative wall-clock age on its
  own is not stale: otherwise setting the clock back would mark every periodic
  stream that has not received a frame since then stale on the next check, and
  several at once reconnect the shared socket. Thresholds, keys and recovery
  paths are unchanged.
- A transport that hands over a frame it received earlier (the order-book pool
  replay) passes both receipt times through `markFrameReceivedAt`, and throttled
  delivery (`createThrottledUpdater`) measures the time since its last delivery
  with the same `getReceiptAgeMs`, so setting the clock back neither holds a
  throttled stream back nor makes a late frame look new, and a forward jump or a
  sleep still releases the next frame at once.
- `lastMessageAt` stays wall-clock for display and for consumers that compare it
  with `Date.now()`. Those consumers must treat a negative age as not fresh, as
  the execution guards in `domain/trade/market-price.ts`,
  `domain/trade/funds-execution-guard.ts`, `domain/trade/order/reduce-only.ts`
  and `domain/trade/order/liquidation.ts` do. Never compare `lastMessageAt` with
  `performance.now()`.
- To decide whether a frame arrived after a local event, compare
  `monotonicLastMessageAt` with a `performance.now()` reading taken at that
  event in the same document, and nothing else. Order and TWAP reconciliation
  record `monotonicRequestStartedAt`, `monotonicConfirmationStartedAt` and
  `monotonicUnconfirmedAt` next to the wall-clock fields and order snapshots
  with `wasReceivedAfter` (`stores/use-pending-trading-action-store.ts`). Do not
  take the larger of the two clocks for ordering: a snapshot received before a
  request would still count as newer after the clock was set back. Durations,
  such as the 15-second trading-action confirmation timeout, use the larger of
  the two ages. Never persist a monotonic reading or pass it to another tab.
- Timestamps written to storage or shared between tabs (pending order and TWAP
  submissions with their `nextCheckAt` backoff, and order-asset reservations)
  stay wall-clock, because `performance.now()` restarts in every document. After
  the clock is set back, their confirmation windows and reservations extend
  until a WebSocket result arrives or the wall clock catches up; they never
  confirm early ([ADR 0022](adr/0022-subscription-staleness-monotonic-clock.md)).
- An order-asset reservation record (`sairn-order-asset-reservations-v1:*`,
  `lib/trade/order-asset-lock.ts`) that is not JSON or does not match this
  version's schema fails that check closed (`coordination-unavailable`) and is
  removed, so the next check recovers without clearing site data. A record whose
  `version` is higher than this build's is kept as written: this build fails
  closed on that asset and neither clears nor overwrites it, and it does not
  apply that record's expiry, so the asset stays unavailable in this build until
  a build that understands the record removes it or the site data is cleared.
  No build writes such a record today; one that changes the format must rename
  the key or migrate (2026-11-29 deep audit, item P2-06).
- Recovery starts when the page returns to the foreground or the network
  returns, not on the next timer ([ADR 0050](adr/0050-websocket-recovery-on-resume.md)).
  A phone suspends a hidden page, so timers stop and a connection can be closed,
  dead without a close event, or sleeping out a backoff; while the data is stale
  the page shows placeholders, so every second of recovery is a second without
  data. Four rules, each with its own owner:
  - `transport-monitor.ts` (the shared socket): a socket that is not open has its
    backoff skipped; an open socket that has been silent for the inactivity
    threshold is replaced at once; any other open socket is sent a heartbeat and
    replaced only if no heartbeat answer (`{"channel":"pong"}`) arrives within
    `resumeProbeTimeoutMs`. Other frames do not count as the answer: a phone
    that was suspended can deliver frames the kernel buffered before the
    connection died, and they arrive before or right after the visibility
    event. A socket that answers is never replaced because the page became
    visible: a desktop tab switch must not subscribe every stream again and
    request the chart's latest candles again.
    `probeLiveness` is the one implementation of the heartbeat, shared with the
    order-book pool; it parses only frames of at most forty characters and
    requires `channel === "pong"`, so market data is never parsed and an error
    frame that mentions pong does not count; the SDK keep-alive's own answers do.
  - `store.ts`: a subscription waiting out its retry backoff or its cooldown
    retries at once, and its failure count starts over, as it does when a
    cooldown ends: a retry that fails backs off from the first delay instead of
    opening a new cooldown. The waits still apply between attempts while the
    page stays visible. A store that attaches while the page is hidden records
    that state, so it flushes its buffer when the page first becomes visible.
  - `l2-book-transport-pool.ts`: a pooled order-book transport that has received
    no `l2Book` frame for its stream's staleness threshold is closed, and its
    consumers subscribe again on a new connection inside the pool's connection
    budget. An `l2Book` frame for any coin on the connection counts; heartbeat
    answers and subscription confirmations do not. Every other open transport
    (`readyState === 1`) is sent a heartbeat through its SDK socket and closed
    when no answer arrives within `resumeProbeTimeoutMs`, even while it keeps
    receiving book frames, because buffered frames can make a dead connection
    look fresh at that moment. A connection still opening is not probed: rews
    would buffer the heartbeat, and the timer would measure the handshake. Each
    transport keeps the cancel function of its probe; hiding the page, going
    offline, removing the transport or starting a newer probe cancels it, so a
    return before the old probe ran out gets a full answer time.
  - `patches/@nktkas__rews@4.1.0.patch`: `reconnect()` and `close()` do not wait
    for the old socket's `close` event, which Chromium fires for a half-open
    connection only after sixty seconds. Never add a path that waits for a
    browser `close` event before opening a replacement.
  `apps/terminal/tests/browser/websocket-half-open-probe.mjs` measures both in
  real engines. Re-run it, and `websocket-half-open-reconnect.test.ts`, when
  `@nktkas/rews` or the SDK changes: the patch is pinned to rews 4.1.0, and pnpm
  refuses to install when it no longer applies.
- While the page stays visible and online, the shared socket is checked every
  `checkIntervalMs`: one that has received no frame for `quietProbeThresholdMs`
  (15 seconds, the silence after which the official terminal reconnects) is
  sent one heartbeat and replaced only when no answer follows within
  `quietProbeTimeoutMs` (5 seconds, wider than the 2.5-second resume probe
  because nobody is waiting on a placeholder yet); a second probe is not sent
  while one is pending. The worst case from the last frame to a reconnect is
  15 + 5 + 5 seconds. The 45-second `inactivityThresholdMs` remains
  a backstop that replaces the socket without asking. A quiet page with only
  low-frequency user streams therefore sends a heartbeat about every fifteen to
  twenty seconds, in addition to the SDK keep-alive every thirty.
- `visibility.ts` takes the page's state from `document.hidden` on `resume`:
  Chromium can unfreeze a page that is still in the background, and marking it
  visible then would swallow the real return, so no resume recovery would run.
- Compressed channels (`pac`, `sac`, `fastAssetCtxs`) decode through
  `subscriptions/compact-asset-ctxs.ts`, which `CompactSubscriptionClient` uses
  in place of the SDK decoder for `fastAssetCtxs`: the SDK chains every frame on
  one promise, so one frame that failed to decode, or a listener that threw,
  left the stream silent while it still looked subscribed. A failing frame now
  ends the subscription through `onError`. Locking on the first failure is a
  conservative choice, not a proof that a retry could never help: a decode
  failure is usually deterministic, but one stray listener exception or backlog
  overflow locks the channel as well;
  the store also clears its retry count whenever a subscription is confirmed,
  so retries would loop at the shortest delay. The first failure of
  `fastAssetCtxs` on a transport (decoding, the listener or the backlog)
  therefore locks the channel on that transport: later subscriptions on it are
  rejected without reaching the server, the store backs off normally and nothing
  clears the lock. Transports are cached per network and an SDK reconnect keeps
  the same object, so only a reload starts clean. Known limit: with several
  `fastAssetCtxs` subscriptions on one transport, those still alive are re-sent
  by the SDK's subscription manager on reconnect without passing the lock; the
  terminal shares one store subscription, so it does not happen there. The
  locking failure and every later rejection are a
  `FastAssetCtxsLockedError` (exported from `@sairn/hl-react`; the store keeps
  the original error object). `useFastMarketPrices`, the one hook that
  subscribes to `fastAssetCtxs`, stops for the life of the hook only on that
  error, and reports it once per page as `market_ctxs_fast_fallback`. It has two
  consumers, `useMarketsInfo` (the whole page) and `useSpotTokenUsdPriceState`
  (token prices of the account summaries and balances); both go through it so
  that the shared store entry always gets the same threshold and no throttling. Any other error (a refused or
  timed-out request, a lost connection) is transient: the store retries with
  its own backoff, fast prices return when it recovers, and rows show
  placeholders meanwhile instead of switching to context prices. A browser without
  `DecompressionStream("deflate-raw")` subscribes to none of the three. Without
  fast prices, `useMarketsInfo` prices each row from its own context (`pac` /
  `sac` or `allDexsAssetCtxs` / `spotAssetCtxs`, with the receipt time of the
  channel that supplied it), and those four subscriptions then use
  `LIVE_MARK_MAX_STALE_MS` (10 seconds) as their staleness threshold. The
  watchdog checks every five seconds, so a context is marked stale 10 to 15
  seconds after its receipt and is then no longer `success`. The interval of
  the context channels is not guaranteed by the exchange; observed frames
  every three to four seconds, throttled to five, keep the receipt age under
  about nine seconds, and whether a phone sees false staleness is not
  verified. `pac` / `sac` give way to the plain channels for the rest of the
  page session on a frame that does not decode, on any answer of the server
  that is not a confirmation and on the store's reconnect cooldown, but not on
  a request that was lost with its connection or never answered: the store
  subscribes again (`isCompactMarketCtxsFailure`, 2026-12-27, ADR 0008). Switching from fast prices to this path at runtime changes the
  threshold, which is a dependency of `useSub`'s effect: each context
  subscription is released and subscribed again once, its snapshot is
  dropped, and row prices show placeholders until the new snapshot arrives.
  That one-time gap is accepted; the store does not update thresholds in
  place. A browser without decompression uses the ten-second threshold from
  the start and never switches. One execution guard reads these row prices: an
  open-order modification validates its trigger price against the row's mark
  (`getMarketBinding` in the desktop and mobile order tabs), which on this
  path comes from the context channel and stays under the ten-second
  `isLiveMarkPriceReady` limit. The selected market's order form takes its
  price from `activeAssetCtx` / `activeSpotAssetCtx`, and the close paths check
  a ten-second monotonic receipt age (`isLiveExecutionPriceReceiptFresh`).
- Hyperliquid limits each IP address to 10 WebSocket connections and 30 new
  connections a minute. One terminal tab holds at most five: the shared socket
  and four pooled order-book transports, so two tabs reach the limit. Since
  2026-12-01 (C-06) one rolling budget of 24 new connections a minute per page,
  across both networks (`internal/websocket/connection-open-budget.ts`), counts
  every pooled order-book connection and every open of the shared socket: its
  first open, the SDK's automatic retries and explicit `reconnect()` calls all
  wait in the URL factory that `@nktkas/rews` awaits before it constructs a
  socket. A recovery with room in the budget still starts at once and never
  waits for the old socket's `close`; without room the shared socket waits for
  the next free slot (repeated recovery requests meanwhile become one open) and
  gets it before a new pooled connection, which fails fast as before. The budget
  bounds this page only, not other tabs on the same IP. Every displayed order
  book reads the incremental `l2` feed on the shared socket, so a page opens a
  pooled connection only while a book is on its five-level fallback, and no
  route warms one (ADR 0003, 2026-12-27). The official terminal tells the user to
  close other tabs when the server refuses a connection with a reason starting
  `Cannot open more than`; this terminal does not recognise that reason yet,
  and a notice for it is a new category of passive data notice that
  `docs/mobile-data-presentation.md` would have to admit first.

### Important Files

- `packages/hl-react/src/internal/websocket/*`
- `packages/hl-react/src/store.ts`
- `packages/hl-react/src/subscriptions/l2-book-transport-pool.ts`
- `patches/@nktkas__rews@4.1.0.patch`
- `packages/hl-react/src/registries/subscription.ts`
- `apps/terminal/src/hooks/account/*`
- `apps/terminal/src/components/trade/orderbook/*`

## 7. I18n, Theme, And UI Tokens

### Rules

- Language switching must be client-side hot switching. Do not reload the route
  just to change locale.
- Store locale preference in localStorage and update Lingui/i18n state in place.
- Numbers follow the number-format setting, dates follow the interface
  language with Latin digits, and components never call `toLocale*` or
  construct `Intl.*` formatters directly; `docs/number-format-setting.md` owns
  these rules and `locale-format-contract` pins the last one together with the
  decimal-input normalization rule.
- Use semantic design tokens and Tailwind utilities. Do not hard-code hex colors
  in app components.
- Tooltip/popover layers must render above terminal panels and clamp to the
  viewport on mobile.
- `aria-label`, button labels, and empty states must use i18n strings.

### Important Files

- `apps/terminal/src/i18n/*`
- `apps/terminal/src/components/settings/*`
- `packages/ui/*`
- `.claude/rules/design-tokens.md`
- `.claude/rules/ui-library.md`

## 8. Mobile Connection And PWA Installation

### Boundary

Terminal layout, wallet-connection presentation, and PWA installation are
three independent decisions. A device can require the mobile connection
surface without using the mobile terminal layout, and a mobile device may not
have an install capability.

### Rules

- `MOBILE_MEDIA_QUERY` controls the terminal layout at `1000px` and below.
  `MOBILE_QR_SURFACE_MEDIA_QUERY` additionally covers coarse pointers and
  standalone display mode; do not use it to switch the terminal layout.
- The Link Desktop scanner is optional and fail closed. Render it only when
  `MOBILE_PAIRING_FEATURES.enabled` is true, and accept only a same-origin
  `/mobile-agent-sync` link whose fragment parses as the terminal's payload.
  The scanner selects a back camera after `start()` (never before, which
  would open an unconstrained stream), excludes ultra-wide and telephoto
  labels, and then opens the scanned link itself; there is no draft storage.
- The desktop Link mobile device entry is one surface: the header QR icon,
  rendered when `hasWalletAccess && MOBILE_PAIRING_FEATURES.enabled` and kept
  visible at compact widths. The icon warms the dialog chunk on pointer enter
  and focus (`header/mobile-agent-sync-modal-loader.ts`) and opens the modal
  through the global modal store (`useMobileSyncModalOpen` /
  `useMobileSyncModalActions` in `stores/use-global-modal-store.ts`) only after
  that chunk has resolved, so the click never shows a loading shell; the lazy
  host, error boundary and retry stay in `UserMenu`, which no longer lists a
  menu item, and its fallback for this dialog is titled Link mobile device
  rather than Connecting. There is no compact
  menu entry and no revoke panel: approving again replaces the Mobile Agent,
  and the API wallet page removes it.
- The dialog has one sentence of instruction, one warning and one action. The
  approval button is the only signing action (`applicationReview:
  "confirmed"`, so an embedded wallet signs without a second prompt); success
  is the exchange's `status: "ok"`, with no `extraAgents` polling on desktop.
  Reveal keeps a 2 s hold that counts down on the button; the QR then closes after
  `MOBILE_SYNC_QR_VISIBLE_MS` (60 s), on window blur, page hide or a hidden
  document. A phone in an Agent-only session shows Deposit / Withdraw /
  Transfer disabled with the `agent-only-session` reason instead of hiding
  them ([ADR 0015](adr/0015-link-device-alignment.md) D8).
- Pairing is a client-only transfer with no server route (ADR 0015 D7 and
  D8): the payload is plain JSON in the fragment of `/mobile-agent-sync`
  (`lib/mobile-sync/sync-core.ts`, version 5), bound to one network, one owner
  and a 2-minute window. The phone parses it before its first paint, removes
  it from the address bar with `history.replaceState`, verifies the approval
  once through `extraAgents` and imports only on an explicit tap; a reload
  after the scrub asks for a new scan. The retired `/mobile-agent-sync-ticket`
  path answers 404 everywhere and must not be reintroduced. By the
  operator decision of 2026-10-11 (all three release gates open by default)
  production builds from release p30 onward set the single
  `VITE_MOBILE_PAIRING_ENABLED` build flag on; the live `build-meta.json` and
  the release records say what is shipped, and the checklist in
  `docs/mobile-phone-access-device-validation.md` is still to be run and
  recorded against a published build.
- The service worker never answers a pairing navigation, and the edge
  functions give that page `no-store` and `no-referrer`. Both predate the
  plain-fragment payload and are harmless, so they stay until the next edge
  release reviews them.
- The mobile Email and WalletConnect entries launch Privy with explicit login
  methods; wallet selection remains Ethereum-only. An authenticated user takes
  the explicit reconnect path instead of starting a new login flow. In the phone
  chooser, show Email, OR, then WalletConnect for login, or Reconnect wallet
  for an authenticated session. Link Desktop Wallet follows these choices
  when enabled, before any available PWA offer.
- The PWA entry is capability-driven. Show it only for a captured browser
  install prompt or supported iOS instructions, and hide it when installed or
  unsupported.
- A captured `beforeinstallprompt` event is single-use. Clear it before
  prompting and after installation. Do not intercept the native install flow
  on wide desktop surfaces.
- The PWA manifest `theme_color` and `background_color` stay on the terminal
  dark canvas (`#0F1A1F`): a manifest holds one value and cannot follow the
  in-app theme setting. The browser `<meta name="theme-color">` follows the
  applied theme instead: `#0F1A1F` (dark `--bg-base`) or `#FFFFFF` (light
  `--bg-base`, the header surface), from `brand.json` `pwa.themeColor` and
  `pwa.lightThemeColor` through `lib/theme-color.ts`. The theme is chosen in
  Settings, not by the OS, so a `media` attribute cannot express it. Three
  writers share that module: the head bootstrap script sets the class and the
  meta from one read before first paint; `applyThemeClass` sets both on every
  theme change and every `<html>` class mutation, syncing the meta before its
  early return; and the root route's `head()` derives the content from the
  `<html>` theme class. TanStack runs `head()` again in the browser before
  hydration, and React 19 claims an existing `<meta>` only when its `content`
  matches, so a `head()` value that differs from the bootstrap's would append
  a second, stale tag. `pwa-manifest.test.ts` pins both literals against each
  theme's `--bg-base`; `theme-bootstrap.test.ts` and
  `theme-document-sync.test.tsx` cover the bootstrap, the hydration value and
  the store. The logo kit's icon background `#0A3038` only fills the icons
  themselves.
- Install icons come from `brand/web` through `pnpm brand:sync`
  ([brand assets](brand-assets.md)): `favicon.ico` carries the kit's 16, 32
  and 48 px frames and is declared as such in the manifest and the head;
  `icon-maskable-192.png` and `icon.svg` are derived from the kit geometry by
  `pnpm brand:derive-icons`. The manifest keeps `"id": "/"`, relative icon
  paths and no `lang`, because the interface language changes at runtime.
- Installation support does not imply offline navigation support. Do not
  advertise the terminal as offline-capable unless the service worker gains a
  tested application-shell/navigation strategy.
- The service worker's shell write path is v10's: every navigation that
  receives a cacheable shell stores it, with no read or wait before the write;
  the one addition is that a write refused for quota empties the rebuildable
  asset cache and retries once, unless another shell was stored meanwhile
  ([ADR 0052](adr/0052-service-worker-startup-asset-cache.md)). Other write
  failures are swallowed as in v10. Same-origin immutable `/assets/` files are
  answered cache-first from the versioned asset cache: the cache lookup is
  bounded (past the limit the request goes to the network and nothing is
  written), and reload-type requests go to the network first. Only clean 200s
  of the expected content type whose `Cache-Control` declares `immutable` and
  neither `no-store` nor `no-cache` are stored; dropping `immutable` at the
  origin stops new writes, while stored entries keep answering until the cache
  version changes. After each shell write, a serial, idempotent sync
  reconciles the asset cache with the shell actually cached and a manifest
  kept inside the asset cache itself, so the manifest disappears whenever the
  asset cache does. The sync keeps the new and the recorded assets, fetches
  the missing ones under a time limit that aborts only its requests (it still
  waits for its Cache API operations), and moves the manifest only when it
  finished. Provided the network works, nothing times out, the worker is not
  stopped and storage accepts writes, the latest shell's assets are then all
  cached; otherwise the next navigation continues the sync. The worker also
  keeps the six lazy locale catalogs the shell lists in `sairn-locale-catalogs`,
  so a non-English cold start after a release reads its catalog from the
  device. It does not precache the whole build, does not intercept the
  TradingView files (their content-hashed fonts included), and
  keeps the navigation bypass list, the `?lang=` network-first rule and the
  cacheable-shell checks. A font or asset response is cloned before it is
  handed to the page, never afterwards. Cache names, limits, the shell-scanner
  limits and the release-switch probe live in the ADR.
- A market route of one or two path segments under `/trade` (`/trade/<symbol>`
  or `/trade/<base>/<quote>`, a trailing slash ignored) is a navigation even
  when its last segment ends in a dot and a short alphanumeric run, such as
  `/trade/xyz:BRK.B` or `/trade/BTC/USD.C`. The CloudFront viewer-request
  function, the local static-page classifier and the service worker check that
  shape before the file-extension rule, which is unchanged for every other
  path; they match path segments, not a market character set, because
  Hyperliquid does not document the characters a coin or spot token name may
  use. Changing the rule needs no service-worker cache-version bump: the
  byte-different `sw.js` installs on the next navigation (2026-11-19,
  `3d326e55`; `docs/work-memory/sessions/2026-11-19-dotted-market-route.md`).

### Important Files

- `apps/terminal/src/hooks/use-mobile.ts`
- `apps/terminal/src/config/mobile-pairing.ts`
- `apps/terminal/src/config/privy.ts`
- `apps/terminal/src/components/trade/components/wallet-modal.tsx`
- `apps/terminal/src/components/trade/components/mobile-agent-qr-scanner.tsx`
- `apps/terminal/src/components/trade/components/mobile-agent-sync-modal.tsx`
- `apps/terminal/src/components/trade/header/top-nav.tsx`
- `apps/terminal/src/components/trade/header/desktop-utilities-menu.tsx`
- `apps/terminal/src/components/trade/header/user-menu.tsx`
- `apps/terminal/src/stores/use-global-modal-store.ts`
- `apps/terminal/src/routes/mobile-agent-sync.tsx`
- `apps/terminal/src/lib/mobile-sync/sync-core.ts`
- `apps/terminal/src/lib/mobile-sync/qr-classification.ts`
- `apps/terminal/src/edge/lambda-handler.ts`
- `apps/terminal/src/providers/pwa-install.tsx`
- `apps/terminal/src/config/seo.ts`
- `apps/terminal/public/manifest.json`
- `apps/terminal/public/sw.js`

### Regression Coverage

- `apps/terminal/src/lib/tests/desktop-grid-layout.test.ts`
- `apps/terminal/src/lib/tests/wallet-modal.test.tsx`
- `apps/terminal/src/lib/tests/pwa-install.test.tsx`
- `apps/terminal/src/lib/tests/pwa-manifest.test.ts`
- `apps/terminal/src/lib/tests/privy-config.test.ts`
- `apps/terminal/src/lib/tests/top-nav.test.tsx`
- `apps/terminal/src/lib/tests/user-menu.test.tsx`
- `apps/terminal/src/lib/tests/mobile-agent-sync-modal.test.tsx`
- `apps/terminal/src/lib/tests/mobile-agent-qr-scanner.test.tsx`
- `apps/terminal/src/lib/tests/mobile-agent-sync-route.test.tsx`
- `apps/terminal/src/lib/tests/mobile-sync-core.test.ts`
- `apps/terminal/src/lib/tests/qr-classification.test.ts`
- `apps/terminal/src/lib/tests/mobile-pairing-feature-gate.test.ts`
- `apps/terminal/src/lib/tests/sw-navigation-cache.test.ts`
- `apps/terminal/src/lib/tests/sw-asset-cache.test.ts`
- `apps/terminal/src/lib/tests/chart-asset-cache-policy.test.ts`
- `apps/terminal/tests/browser/sw-release-switch-probe.mjs` (real engines,
  run from a normal shell; not part of CI)

## 9. Development And Browser Test Caches

### Boundary

The application dev server and the browser-fixture server have independent
dependency graphs and must not write to the same Vite optimizer cache. A
different HTML root or port does not isolate the cache: Vite resolves its
default beneath the nearest package directory.

Wallet initialization also depends on the browser allowing Privy's external
iframe. For local wallet validation, use a standalone browser with
`pnpm dev:browser --port 3006`, or open the existing server there. A local
embedded preview can block that iframe independently of Vite. Classify
`ERR_BLOCKED_BY_CLIENT` separately from optimizer HTTP 504 responses; do not
change signing readiness, proxy the wallet iframe, or patch the browser's
security policy to hide the failure. See
[wallet initialization troubleshooting](wallet-initialization-debugging.md).

### Rules

- Keep the application cache at its default `node_modules/.vite` and give
  `tests/browser/vite.config.ts` an explicit `node_modules/.vite-browser`
  cache under the terminal package. The paths must be distinct and neither
  may contain the other.
- Development responses use `Cache-Control: no-cache`, including optimized
  dependency modules. Browsers may retain response bodies and use ETags, but
  must revalidate them instead of reusing Vite's year-long immutable responses
  after the dependency graph changes. This is a dev-server setting only;
  production `/assets/**` responses remain immutable.
- Keep `server.strictPort` enabled. Do not start multiple application dev
  servers in the same checkout, even on different ports: they still share the
  optimizer cache. Use a separate checkout for another application instance.
- Ordinary startup uses `pnpm dev --port 3006`. Do not force re-optimization
  on every startup or delete the optimizer cache while a server is running.
  When migrating an existing browser from immutable caching, temporarily
  disable the HTTP cache in DevTools, reload and let all lazy modules finish
  loading, then restore normal caching and verify an ordinary reload. A hard
  reload alone may leave asynchronously imported modules using old responses.
- Do not work around an `Outdated Optimize Dep` response by changing wallet
  login methods, remounting authentication providers, patching SDK internals,
  or adding a second wallet chooser.
- If another server has already replaced the application cache, restart the
  development server to regenerate it, then reload the affected browser page.
  Do not clear wallet storage or credentials as part of cache recovery.
- Verify cache isolation using resolved Vite configurations. With the dev
  server still running, execute browser-fixture tests and then open a lazy
  application surface such as Privy login. Check actual dialog content and
  successful module responses, not merely an open backdrop or a mocked login
  callback. Repeat this check for desktop and mobile connection entry points.

The [Vite cacheDir option](https://vite.dev/config/shared-options#cachedir)
controls optimizer storage. Privy's screen loader can hide a failed dynamic
import, so a blank login overlay also requires checking its module requests.

The dedicated header-recovery fixture uses the separate sibling cache
`node_modules/.vite-user-menu-recovery` and runs with
`pnpm --dir apps/terminal test:browser:user-menu-recovery`. Its Vite configuration
scans only `user-menu-recovery.html`; the shared browser optimizer excludes that
entry, and the default Playwright suite excludes its dedicated test file so each
fixture runs with its own wallet mocks and server configuration. Its mock module
must cover every module the header imports that needs a provider or the real
`wagmi` package (`use-wallet-session`, `use-email-wallet-export`, `privy-wagmi`):
Vite's dependency scanner follows bare imports through the fixture graph and
applies `resolve.alias` to them, so one un-stubbed import of `@privy-io/wagmi`
makes the pre-bundle fail and the fixture render nothing. The fixture also seeds
the SDK session token key before rendering, because the header only shows
`Connecting...` for a returning session (see the connection UI rules above).
`UserMenu` reads no pairing flag, so the fixture's Vite configuration pins
`VITE_MOBILE_PAIRING_ENABLED` to `"true"` through `define` and the test checks
that premise before asserting that the recovered account menu lists no Link
mobile device item (§8); the shell environment cannot change that premise. At
desktop width the test opens the single dialog `UserMenu` hosts the way the
header QR icon does (warm the chunk, ignoring a failed preload, then open the
modal store); the icon's own visibility rule belongs to `top-nav.test.tsx`,
because the fixture renders no `TopNav`.

The real mobile order-entry fixture uses `node_modules/.vite-mobile-trade-all-orders`
and scans only `mobile-trade-all-orders.html`. Run it with
`pnpm --dir apps/terminal exec playwright test --config tests/browser/mobile-trade-all-orders.playwright.config.ts`.
The shared optimizer and default browser suite exclude this fixture's entry and
test file. Its cache must remain a sibling of the application and other fixture caches.

The desktop/mobile account funding fixture uses `node_modules/.vite-account-actions`
and scans only `account-actions.html`. Run it with
`pnpm --dir apps/terminal exec playwright test --config tests/browser/account-actions.playwright.config.ts`.
The shared optimizer and default browser suite exclude this fixture's entry and
test file. Validate dedicated fixtures from a cold fixture cache as well as a warm
cache: incomplete mock exports can break dependency scanning even when a warm
development run appears to pass. Never clear the application cache for this check.

The mobile/desktop close-all fixture uses the sibling cache
`node_modules/.vite-position-close-all` and scans only `position-close-all.html`.
Run it with
`pnpm --dir apps/terminal exec playwright test --config tests/browser/position-close-all.playwright.config.ts`.
The shared optimizer and default suite exclude this entry and test file. It uses
the real entry hook, dialog host, controller, submit hook and execution guards;
wallet readiness and exchange/data transport use synthetic fixtures. It exercises
responsive layout, filtered-account scope and pending submissions across list
unmounts and the 1000/1001px boundary without signing or sending real orders.

The notification fixture uses the sibling cache `node_modules/.vite-notifications`
and scans only `notifications.html`. Run it with
`pnpm --dir apps/terminal exec playwright test --config tests/browser/notifications.playwright.config.ts`.
The shared optimizer and default suite exclude this entry and test file. It mounts
the real Sonner, queue and lazy gate under root StrictMode; its buttons update
synthetic tasks without signing or sending exchange requests. The dedicated suite
checks repeated mounts, same-card result updates, late results and shared stack
geometry, and is included in every CI browser shard.

The connected header fixture uses the sibling cache `node_modules/.vite-top-nav-connected`
and serves its page from memory (`/top-nav-connected.html`), so the shared optimizer's
`**/*.html` scan never reaches its TopNav graph. Run it with
`pnpm --dir apps/terminal test:browser:top-nav-connected`; `TOP_NAV_CONNECTED_MATRIX=full`
measures every locale, session, deposit and pairing state, and `TOP_NAV_CONNECTED_OUT`
chooses where its JSONL measurements go. It mounts the real `TopNav`, `UserMenu`, deposit
availability, catalogs and stylesheet; the wallet session, geo verdict, pairing flag and
modals are stubs, and nothing signs. The shared config excludes `top-nav-connected.pw.ts`;
the regression matrix runs in every CI browser shard. Besides the Latin locales it measures the
seven languages added in p43 (`ko`, `zh-TW`, `vi`, `tr`, `ru`, `pt`, `id`) in the widest connected
state (long e-mail, Deposit available, Link mobile device on) at 1380, 1379, 1151, 1150 and 1001px,
after loading the font subsets each catalog draws (`fontTextForLocale`). Every scenario also runs
the layout-integrity probe (`docs/layout-integrity.md`) on the header: no text may be cut off or
clipped except the account chip's identifier, whose ellipsis is by design and which each connected
scenario must find exactly once.

The phone history cards fixture uses the sibling cache `node_modules/.vite-mobile-history-cards`
and port 4191; the shared config excludes its page and test file. It mounts the real phone trade,
order and funding history tabs with stub data hooks, and runs the layout-integrity probe
(`docs/layout-integrity.md`) with `pnpm --dir apps/terminal test:browser:mobile-history-cards`. It is
not yet part of the CI browser shards.

The account tables fixture uses the sibling cache `node_modules/.vite-account-tables` and port 4192;
the shared config excludes its page and test file. It mounts the real desktop account panel
(`PositionsPanel`) inside the real desktop grid at 1440 and 1100px, and the real phone account view
(`MobilePositionsView`) with every card expanded at 390px. Positions, open orders, TWAP (current,
history, fills), trade, funding and order history read fixed local data: the market catalog comes from
the real `createMarkets` over synthetic metadata, and the data hooks, wallet session and geo verdict
are stubs. Coin icon URLs are answered inside the browser with a local SVG and any other non-loopback
request fails the test. The browser clock is pinned to the data's instant (`account-tables-clock.ts`,
time zone UTC), and the test asserts that each language renders its own catalog, that every table row or
phone card the data implies is present and expanded, and that every webfont subset the measured text uses
has loaded. Run it with `pnpm --dir apps/terminal test:browser:account-tables`; it compares every interface
language with English by element (`docs/layout-integrity.md`, which also records its run times). It is not
part of the CI browser shards: CI runs it in its own three-shard workflow, `account-tables-browser.yml`, on
Linux, and readings that only Linux gives are listed apart (`docs/layout-integrity.md`, Linux readings).

The brand surface fixture uses the sibling cache `node_modules/.vite-brand-surfaces` and also
serves its page from memory (`/brand-surfaces.html`). Run it with
`pnpm --dir apps/terminal test:browser:brand-surfaces`; `BRAND_SURFACES_ENGINES=webkit,firefox`
adds WebKit and Firefox locally (`BRAND_SURFACES_FIREFOX` must point at an installed Firefox
executable; nothing is downloaded), and `BRAND_SURFACES_OUT` keeps its screenshots. It renders the
real logo, chart loader, status glyphs, motions, button indicator and Sonner icons in both themes
and compares computed fills with the terminal tokens and the running animations with reduced
motion on and off. The shared config excludes `brand-surfaces.pw.ts`; CI runs it in Chromium in
every browser shard.

The chart history probe uses the sibling cache `node_modules/.vite-chart-history`, starts its own
server on a free loopback port and serves its page from memory, so the shared optimizer's
`**/*.html` scan never reaches it. It mounts the real `TradingViewChart` and charting library over an
exchange that lives in the page; §4 says when to run it.

Shared desktop/mobile order summaries are emitted as separate implicit chunks
after the client runtime entry. The trade route imports them statically inside its
existing dynamic page boundary, and TanStack Start retains one client entry.
Rollup shares their transitive dependencies through the existing chunk graph.
Test this actual runtime-to-route topology when checking the chunk plugin.
Do not group application summaries with recursive `manualChunks`
assignments: they can absorb application state and vendor dependencies. See
[Rollup's manual-chunk dependency behavior](https://rollupjs.org/configuration-options/#output-manualchunks).
Validate the complete static chunk graph and startup-closure budgets after changing
these boundaries; a small named chunk alone does not prove safe startup behavior.
Do not introduce a lazy/Suspense boundary solely to shrink a measured form's bundle.

## 10. Trading Slider Sessions

Follow [slider-interactions.md](slider-interactions.md) for the shared quantity and
leverage interaction contract. A pointer session separates local visual position,
business previews throttled to one per 15ms, and the final synchronous commit. Every terminal
path clears pending work on cancellation, invalidation, and unmount. Preserve exact
business snapshots only in their original eligible identity. End callbacks run even
when a thumb was pressed without moving, so submission locks cannot remain stuck.
Dispose pointer work in layout cleanup before replacement forms run. Unmounted
quantity hooks must not restore or commit into the shared order-entry store; a
keyed market change must preserve the new form's reset and subsequent edits.

Quantity/close/TP-SL gestures must lock confirmation synchronously from pointer
start through end; leverage gestures edit drafts and never invoke an API directly.
The lock is a ref checked first in the submit path, not a disabled state: it must not
grey or otherwise restyle the submit control (`docs/slider-interactions.md`).
A value source that is only temporarily unreadable pauses an active gesture (`paused`):
nothing is published or committed until it recovers, and the gesture is not thrown
away. Reasons that end the editing context (`disabled`, identity, range or direction
changes) still cancel it at once. `lostpointercapture` never cancels: embedded
webviews report it a few milliseconds before `pointerup` with a real mouse, and the
release that follows must still commit. The control keeps the reason the last gesture
ended in `data-gesture-end`. Adding a cancellation path, and verifying any change to
the gesture lifecycle, follow [ADR 0018](adr/0018-slider-gestures-end-on-release.md):
injected pointer events do not prove operating-system event order, so such a change
is verified with physical input and a reported jump is diagnosed from the page first.
Slippage persistence requires explicit confirmation. These controls never replace
wallet, legal, funding, freshness, market identity, or SDK-boundary validation.
Market orders round protective prices inward to valid ticks, and the final
execution guard compares against the exact Big.js slippage bound. Rounding the
guard's bound outward would silently permit a price beyond the user's tolerance.

## 11. Desktop Top Navigation

[ADR 0013](adr/0013-desktop-navigation-collapse.md) owns these rules.

### Rules

- `config/desktop-nav.ts` is the single source of the desktop entries: `placement` is `primary`
  (always top level), `lower` (collapsible) or `more` (menu only); an entry has a router `path`,
  an external `href`, or `soon: true` for a disabled placeholder. The `more` entries live there
  too, in this order: Funding Comparison (`/fundingComparison`, see
  [funding comparison](funding-comparison.md)), Statistics and API Wallet; collapsed entries appear
  before them. The mobile drawer's More section lists the same three entries in the same order,
  followed by the drawer-only Docs and Support entries ([ADR 0020](adr/0020-legal-pages-in-app-shell.md)); the
  drawer matches its current entry on the lower-cased path, so `/fundingComparison` is compared as
  `/fundingcomparison`. `desktop-nav-layout`, `top-nav` and `mobile-nav-drawer` pin both lists.
  As in the official drawer, neither drawer group shows a visible heading: a full-width divider
  starts the More section, whose `nav` keeps the accessible name `More` (`mobile-nav-drawer` pins
  this). The drawer's hidden `Navigation` title stays as the dialog's accessible name.
  `lib/navigation/desktop-nav.ts` derives the top-level list and the More menu with
  `resolveDesktopNavLayout` and the current entry with `isDesktopNavItemActive`; `TopNav` only
  renders that result and mounts one More dropdown.
- Mobile drawer route links preload their destination on an ordinary primary click, close the
  drawer, then navigate only from `onOpenChangeComplete(false)`. Preloading runs concurrently
  and must not gate navigation; never substitute a fixed animation timeout. Keep native modified
  clicks, new-tab links and external destinations intact, including Trade's search parameters.
  Reopening, explicit cancellation, another navigation or unmount invalidates the queued target;
  one close completion can consume it only once. This keeps the route-owned drawer mounted through
  its exit without moving the shared header/provider hierarchy. A persistent route-independent
  drawer is a larger alternative, not required for this behavior. Verify actual Router links,
  duplicate/cancelled completions and a browser transition at the reported 946 × 891 viewport;
  mocked Drawer tests alone cannot prove exit animation continuity.
- Breakpoints are named in `config/layout.ts`: `DESKTOP_NAV_COMPACT_MAX_PX` (1379; 1181 until
  the connected header was measured, ADR 0013 addendum 2026-10-01) and
  `DESKTOP_NAV_NARROW_MAX_PX` (1150; 1100 until Earn became a top-level link, ADR 0021 D8). The `nav-compact` Tailwind variant in `styles.css` must equal
  the compact constant (`desktop-nav-layout` pins it); never write a literal `max-[…px]` for it.
- A deposit button unavailable for a confirmed reason (region restricted, an Agent-only session, or
  the deposit path disabled for the wallet or network) shows only its icon, centred, at every desktop
  width, with the unavailable label as its accessible name and the reason as its title. While the
  region check or the wallet session is still being resolved it keeps its `Deposit` label, disabled,
  with no visible reason, like an available one (operator decision 2026-11-20, following
  `docs/mobile-data-presentation.md`; `isFundsActionRestricted`). An available one keeps its
  `Deposit` label above the compact width. The
  unavailable labels are 39–80px longer than `Deposit`, and a visible label that differs from the
  accessible name would fail WCAG 2.5.3.
- Above the compact width every connected combination must keep 16px between the navigation and
  the wallet controls; `tests/browser/top-nav-connected.pw.ts` measures it. Re-run the full matrix
  before adding a locale, lengthening a header label, adding a header control or widening the
  account chip.
- Collapse rule: at or below the compact width a Soon placeholder (none today; Earn links to `/earn`
  since ADR 0021) leaves the top level and appears disabled in More; the lower entries move into More when the account chip is visible at the compact
  width or for every state at the narrow width. "Account chip visible" means `authenticated ||
  isConnected` from `useWalletSession`, the same condition under which `UserMenu` renders an
  identity instead of the Connect CTA, so Agent-only sessions collapse like wallet sessions;
  `hasWalletAccess` stays reserved for deposit and signing guards. Hidden links and More items
  always come from the same layout result. Headers with a visible account chip also shrink the
  logo, deposit button, address and utilities at the compact width through `nav-compact:*` classes,
  independently of market loading; while the market loads only the Settings entry of the utilities
  menu is disabled so theme and language stay reachable.
- The utilities menu trigger is named `Display and language` (`DESKTOP_NAV_LABELS.utilities`), never
  `More`, so it stays distinguishable from the navigation More button for assistive technology.
- `UserMenu` decides its first frame from `useState(() => hasPersistedPrivySession())`, not from a
  mount effect: visitors without a stored Privy session see `Connect Wallet` on the first rendered
  frame, and the compact label keeps the ENS name for accounts without email. Dashboard routes
  (including the `/join/$code` referral invitation, after its code check) await
  `bootDashboardRoute()` in `beforeLoad`, within `TRADE_ROUTE_REVEAL_BUDGET_MS`, so the
  account menu, the global modal host (and its Ctrl/⌘K listener) and the desktop footer are
  resolved before reveal. Dashboard pages render `DashboardHeader`, `FooterBar` and `GlobalModals`
  only from `components/dashboard/dashboard-chrome.tsx`, whose `preloadDashboardChrome()` preloads
  those exact lazy instances; a page-local `createLazyComponent` wrapper would not be preloaded.
  The footer is skipped when the mobile layout matches at the start of the preload and added
  if the viewport has become desktop once the account menu and the modal host have resolved.
  The header lives in the same module so the dynamically imported chrome chunk shares the pages'
  header closure; without it Rollup regroups the shared header chunks and the trade desktop
  runtime startup exceeded its bundle budget.
- The `/join/$code` invitation accepts only the codes the referral submit path can apply (1 to 20
  ASCII letters and digits) and upper-cases the code it reads from the link, as the official terminal
  does (`toUpperCase()` on the route parameter, production bundle of 2026-11-19) and as
  `normalizeReferralCode` does before `setReferrer`. The route compares the router's decoded parameter
  with the browser path decoded once, both upper-cased (`resolveReferralJoinRouteCode`), so a
  lower-case link opens the invitation and shows the upper-case code.
- Evidence for the narrow width (2026-09-17, local production build, disconnected, 1001px viewport,
  gap between the navigation and the wallet controls after removing Earn): en 78px, zh 189px,
  hi 185px, es 53px, fr 2px, ar 109px. French leaves no margin, so every state collapses at
  1100px. Re-run that measurement before adding a locale or lengthening a label.
- Evidence after Earn became a top-level link (2026-09-27, local dev server, disconnected, `/earn`):
  at 1101px without collapsing the gap is en 124px, zh 237px, hi 243px, es 50px, fr 6px, ar 146px,
  so the narrow width moved to 1150px; at 1151px fr keeps 56px and es 100px, at 1001px (collapsed)
  fr keeps 226px. The connected header was not measured.
- Evidence after the Sairn logo moved to the logo kit's 24px minimum (2026-10-01, local dev server,
  disconnected, `/earn`; each width loaded fresh, because the in-app browser's viewport emulation
  does not deliver media-query change events to an open page): the desktop lockup is 90.5px wide
  (81.4px before). en 1182px 154px, 1151px 165px, 1150px (collapsed) 467px, 1001px 318px;
  fr 1182px 29px, 1151px 47px (56px before), 1001px 217px; es 1182px 76px, 1151px 91px (100px
  before). zh, hi and ar were not re-measured. The connected header is still unmeasured: at 1182px
  French leaves 29px for any extra width of the deposit button and account chip over
  `Connecter le portefeuille` (183px).
- Evidence for the connected header before the fix (2026-10-01, fixture
  `tests/browser/top-nav-connected.*` mounting the real `TopNav` and `UserMenu` with a stubbed
  wallet session, local Vite dev server, Chrome 154 on macOS, each width loaded fresh; its
  disconnected calibration reproduced the figures above within 0.5px). With an external wallet
  (`0x8a3f...1d3e`), `Deposit` available and pairing off, the gap at 1182px was en 55px, zh 180px,
  hi 199px, es −36px, fr −34px, ar 104px: in Spanish and French the deposit button covered More,
  and a hit test at the centre of More landed on the deposit button. A long ENS name or e-mail
  (capped at 11rem) added 65–92px, `Deposit unavailable` 39–80px and the Link mobile device icon
  44px; Settings was pushed out of the viewport in 27 of 72 combinations at 1182px. Above the
  compact width the gap changes by exactly one pixel per viewport pixel. WebKit 26.4 and
  Firefox 140 agreed within 0.2px.
- Evidence after the fix (2026-10-01, same fixture and browser). A first full matrix with the
  compact width at 1369px (804 measurements: six locales, address/ENS/e-mail, deposit
  available/unavailable, pairing on/off, ten widths, plus English and French in the light theme)
  showed the widest connected case (es, e-mail, `Deposit`, pairing on) keeping 16.3px at 1370px,
  so the compact width moved to 1379px for 10px of headroom. The full matrix was then re-run at
  1379px with the icon-only button centred (all 75 tests passed, 804 measurements, none
  overlapping, wrapping or off screen): the widest connected case keeps 26.3px at 1380px (es) and
  28px (fr); at the compact width and below every connected case keeps at least 294px (fr,
  1001px); the icon-only deposit button is centred in all 660 icon-only measurements. The
  disconnected header gains the compact language trigger from 1379px down: fr keeps 78px at
  1182px (29px before) and 47px at 1151px (unchanged), es 122px and 91px. Windows fonts, real
  devices and a real-wallet session were not measured.

### Important Files

- `apps/terminal/src/config/desktop-nav.ts`
- `apps/terminal/src/config/layout.ts`
- `apps/terminal/src/lib/navigation/desktop-nav.ts`
- `apps/terminal/src/components/trade/header/top-nav.tsx`
- `apps/terminal/src/lib/tests/desktop-nav-layout.test.ts`
- `apps/terminal/tests/browser/top-nav-connected.pw.ts`
- `apps/terminal/src/components/trade/mobile/mobile-nav-drawer.tsx`
- `apps/terminal/src/lib/tests/mobile-nav-drawer.test.tsx`
- `apps/terminal/src/lib/tests/mobile-nav-drawer-navigation.test.tsx`
- `apps/terminal/src/lib/navigation/boot-dashboard-route.ts`
- `apps/terminal/src/components/dashboard/dashboard-chrome.tsx`
- `apps/terminal/src/lib/tests/preload-trade-terminal-surface.test.ts`

## 12. Trading Protection Preferences

[ADR 0057](adr/0057-trading-protection-storage.md) owns this section.

- Order confirmation, market-order max slippage and transaction delay protection each have their own `localStorage` key, written only by an explicit change of that protection. They are read from those keys, never from `global-settings-v2` once the one-time migration baseline exists.
- An open window takes the stricter of its own value and the stored value on every storage event, back/forward-cache restore and ordinary settings write; only an explicit action in the window loosens a protection. A cold start uses the stored value.
- `global-settings-v2` stays at version 4. Every write of it by this release carries, for the three fields, the stricter of the record's previous value and this release's value, so an older tab or a rolled-back release never reads a looser value than either.
- A `global-settings-v2` record with a higher version is never migrated, cleared or overwritten.
- A refused storage write never changes what a cold start reads: a refused baseline write falls back to the record's values in memory, a refused projection write is skipped, and storage that throws on reading yields the strictest protections, never the defaults. A refused write of any setting keeps it in this window's memory without throwing to the caller.
- Removals count as storage events: another window's `removeItem` or `clear()` on `localStorage` makes an open window take the stricter of its value and what storage now answers, so a deletion can only tighten it.

## Required Review Checklist

Before merging any change that touches the areas above:

1. Identify which guardrail section applies.
2. Confirm whether the change affects wallet session, agent storage, market
   symbol mapping, TradingView lifecycle, WebSocket subscriptions, or funding.
3. Add or update a targeted test when the behavior is stateful.
4. Verify the mobile path separately from desktop.
5. Run focused `biome check` on changed files.
6. Run the smallest relevant Vitest test(s).
7. For terminal-facing changes, run `pnpm --filter @sairn/terminal build`.
8. Keep generated or unrelated files out of the commit.

## Known Anti-Patterns

- Deleting a local Agent key during transient signer restoration instead of on explicit disconnect, reset, revocation or rotation.
- Falling back from trading actions to wallet signatures.
- Passing display symbols directly to Hyperliquid candle/orderbook APIs.
- Recreating TradingView because of theme, locale, tab, or small layout changes.
- Treating builder-deployed perp dex state as default perp state.
- Showing spot USDC totals as perp withdrawable funds.
- Clearing mobile orderbook/chart to an empty skeleton during ordinary symbol
  switches.
- Hiding mobile UI state behind full route reloads.
- Waiting for a timer, a backoff or a dead socket's `close` event before
  recovering market data after the page or the network returns.
- Replacing a socket that answered its heartbeat in time because the tab
  became visible, or treating frames other than the heartbeat answer as proof
  that a socket is alive.
- Treating Privy authentication as proof that the expected signing wallet is
  active.
- Rendering the application wallet drawer underneath a Privy modal.
- Adding a second managed wallet catalog or mixing Agent QR import with Privy's
  external-wallet directory.
- Re-enabling Passkey login without explicit enrollment, recovery, and support
  behavior.
- Using the mobile connection-surface media query as the terminal layout
  breakpoint.
- Suppressing the browser-owned PWA install flow on wide desktop surfaces.
