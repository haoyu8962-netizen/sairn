# Circle CCTP Deposits

The terminal is CCTP-only for new USDC deposits. Hyperliquid's runtime
`usdcRouting.depositRoute` remains an execution guard: only an exact, fresh
`cctp` response permits a new deposit. A `bridge` response, failed, missing, or
malformed response blocks submission. The application never falls back to
Bridge2, and a route change after review requires the user to review and submit
again.

## Supported Paths

When the route is `cctp`, a connected external wallet may submit Circle's
`CctpExtension.batchDepositForBurnWithAuth` transaction on Arbitrum. The same
wallet address owns the USDC, signs EIP-3009 `ReceiveWithAuthorization`, pays
the source-chain gas, broadcasts the transaction, and receives the HyperCore
credit. Agent/API-wallet addresses are signing delegates rather than accounts
and are rejected as recipients.

For a Privy email session, the exact embedded EOA that owns the USDC signs the
same EIP-3009 authorization for Circle's `CctpExtensionV2`. The authorization
nonce deterministically binds the owner, amount, validity window, and complete
deposit parameters. The Privy Smart Wallet submits
`batchSponsorDepositForBurn`, and its configured Arbitrum paymaster/bundler
sponsors the source-chain gas. Authentication alone is insufficient: the
embedded EOA must match the selected Hyperliquid owner exactly.

Direct external-wallet deposits on Mainnet are a permanent product capability
and do not have a build-time activation gate. Activation remains independently
fail-closed for the other path/environment combinations:

- `VITE_CCTP_EXTERNAL_DEPOSIT_TESTNET_ENABLED`
- `VITE_CCTP_SPONSORED_DEPOSIT_MAINNET_ENABLED`
- `VITE_CCTP_SPONSORED_DEPOSIT_TESTNET_ENABLED`

These three flags default to disabled. A sponsored flag does not enable the
other environment, and the Testnet external flag does not alter Mainnet. When
enabled, an eligible email session automatically deposits its available native
USDC through the page-level host in either environment. The product decision
and runtime limits are recorded in [ADR 0040](adr/0040-automatic-email-wallet-deposits.md).

Production supports two Mainnet release modes. External is enabled in both. The
sponsored Mainnet build flag selects the mode, and the release upload requires a
matching acknowledgement:

| Release mode | External | Sponsored flag | `deploy.mjs sync --execute` |
|---|---:|---:|---|
| `external-only` | always enabled | empty | no extra option; `--allow-sponsored-mainnet-deposits` is refused |
| `both` | always enabled | `true` | requires `--allow-sponsored-mainnet-deposits` |

The build records the three gated paths in `build-meta.json` under
`cctpDeposits`, resolved by the same `resolveCctpDepositFeatureFlags` the
application uses, so the record describes what was baked into the bundle rather
than what an environment file says at upload time. The
[CloudFront release](../deploy/cloudfront/README.md) reads that record:
`sync --execute` refuses a build whose sponsored Mainnet gate and the operator's
option disagree in either direction, refuses a build that records no gates, and
`verify` fails when the live origin's gates differ from the local build. This
replaces the second acknowledgement (`GATU_CCTP_MAINNET_RELEASE_MODE`) that the
retired EC2 release script enforced; the Testnet gates are recorded and compared
but need no acknowledgement.

The application ignores the retired
`VITE_CCTP_EXTERNAL_DEPOSIT_MAINNET_ENABLED` build switch; an empty or false
legacy value cannot disable Mainnet external deposits. The release gate cannot
prove that a funded end-to-end exercise has been completed: operators should
still review funded testnet evidence and run controlled, small-value Mainnet
deposit and recovery exercises before exposing the sponsored path with
`VITE_CCTP_SPONSORED_DEPOSIT_MAINNET_ENABLED=true`, then rebuild and publish.

Every deposit entry point uses the same fail-closed capability decision before
opening the modal or starting empty-account onboarding. That decision first
classifies the authenticated owner's exact wallet path as either
external-wallet or sponsored embedded-wallet, then requires the applicable
release policy and a completed, unrestricted geo verdict.
The external path additionally requires its exact owner signer to be ready, so
Agent-only and disconnected external sessions remain unavailable. An eligible,
authenticated email session may open the modal before its exact embedded signer
has been created or activated. The root `EmailEmbeddedWalletProvider` owns the
silent creation ([ADR 0033](adr/0033-silent-email-wallet-creation.md)); the modal
waits for it, never starts a creation by itself, offers an explicit Retry after a
failure, and still withholds the funding address until readiness succeeds. Unresolved-geo, restricted-geo,
and disabled controlled-path states must not open a modal that can only fail
later. A release flag for another environment never satisfies this check.

The implementation uses:

- Circle native USDC for the selected Arbitrum environment;
- a fresh Fast Transfer fee quote and allowance before signature and again
  before broadcast;
- source domain `3` and destination domain `19`;
- the official `CctpForwarder` as both `mintRecipient` and
  `destinationCaller`;
- the 56-byte `cctp-forward` hook for the connected HyperCore recipient;
- strict `BatchDepositForBurn` source-receipt validation for direct deposits;
- strict, per-authorization `SponsoredDepositForBurn` validation for sponsored
  deposits. A matching `SponsoredDepositForBurnSkipped` is a definitive
  failure even when the outer transaction itself succeeded.

Circle sets no minimum for a CCTP deposit to HyperCore: its documentation says a
deposit of any size succeeds, the forwarding fee is deducted from the amount, and
the 1 USDC HyperCore activation fee is charged on the account's first outbound
action, not on the deposit. The 5 USDC minimum belongs to the retired Bridge2
route, where a smaller deposit was lost, and the application no longer applies or
displays it (product decision, 2026-10-04). The contract only needs the amount to
exceed the fee; the application requires at least twice the current maximum fee,
the same guard as [CCTP withdrawals](withdrawals.md). `calculateCctpDepositFee`
enforces it for the reviewed amount and again at execution with the fresh quote,
throwing `CctpDepositBelowMinimumError` with the smallest amount at or above the
rejected one that the same quote accepts. Because the fee is rounded up and may
grow with the amount, that value is searched for (each candidate is raised to what
it requires until one passes) rather than read off the rejected amount, so the
amount a user is told to enter is itself accepted. The search is bounded, and the
bound is sufficient only because a Fast Transfer rate above
`CCTP_DEPOSIT_MAX_FEE_BPS` (1,000 bps, 10% of the amount) is rejected as an
unusable quote, both when Circle's response is normalized and when a fee is
calculated: at or below that rate the search provably ends within its limit
(`findCctpDepositMinimumRaw` states the argument). Circle's published Fast
Transfer rates are far below it; the ceiling exists to fail closed on a quote the
application cannot reason about, and a deposit is not offered while it applies.
Running out of search rounds is treated as an unusable quote too, never as proof
that no amount can be deposited.
`reviewCctpDepositFee` turns the failure into a result a surface can show: the
amount field is marked invalid with "Minimum deposit is N USDC", the email form
names the same amount, and a fee that rises between review and click so that the
amount no longer reaches it is reported as a fee change, never as a routing
failure. The form's "Minimum N USDC" note is `getCctpDepositMinimumRaw` of the
current quote, the smallest amount that quote accepts, shown whenever a usable
quote is known, and the email automatic path waits for a balance that meets the rule. The
official terminal still applies 5 USDC to its Arbitrum routes; that is its own
choice, not a CCTP rule. The funding-address notice tells the user to send only
native USDC on Arbitrum and that other assets or networks are not credited; it
does not claim that funds are lost, because the address is the user's own wallet.
The application also rejects
transfers above Circle's 10,000,000 USDC per-burn contract limit. On testnet it
adds a 1,000 USDC per-transfer application cap and requires an existing
Hyperliquid mainnet account; Circle's published 1,000-USDC testnet policy may
also apply beyond a single transfer, which the client cannot independently
enforce.

## Wallet Network

The deposit form never gates on the wallet's current network and shows no
"switch to Arbitrum" screen. The official terminal behaves the same way once a
Privy session is authenticated: its chain-mismatch helper returns false for an
authenticated session, and the Arbitrum USDC deposit handler calls wagmi's
`switchChainAsync` right before `writeContractAsync` when the connected chain is
not Arbitrum (evidence captured from the production bundle on 2026-10-08, see
[the task record](work-memory/sessions/2026-10-08-deposit-on-demand-chain-switch.md)).
Sairn's external-wallet submit path in `lib/hyperliquid/use-deposit.ts` does the
same work in `getDepositProviderForChain`:

1. Read `eth_chainId` from the wallet's EIP-1193 provider and normalise it with
   `parseChainId`. Comparison is numeric: injected wallets answer with a hex
   string, while WalletConnect's provider answers with a number. Comparing the
   raw value with a hex literal made every WalletConnect wallet look like it was
   on the wrong network, including one that was already on Arbitrum. This is
   the confirmed defect; whether it was the cause of the reported phone
   incident depends on that wallet's connector, which was not recorded
   (a wallet's in-app browser injects a provider that answers with a hex string
   and would not have hit it).
2. When the chain differs, mark the execution `networkSwitchPending` (the status
   screen heading becomes "Switching network") and ask for the switch once:
   through Privy's `wallet.switchChain` when Privy's own record disagrees with
   Arbitrum, or directly with `wallet_switchEthereumChain` (plus
   `wallet_addEthereumChain` on an unknown-chain error) when Privy already
   believes the wallet is on Arbitrum, because `switchChain` returns without
   sending anything in that case.
3. Wait for the wallet to report Arbitrum: a `chainChanged` listener plus
   `eth_chainId` polling every `DEPOSIT_CHAIN_SWITCH_POLL_INTERVAL_MS`, with an
   independent `DEPOSIT_CHAIN_SWITCH_SETTLE_MS` deadline timer that ends the
   wait even while a chain query is still pending (late answers and events are
   ignored once it has ended). Wallets commonly resolve the switch request
   before the new chain is observable, so an immediate re-read is not evidence.
   Once a switch request has been accepted, the wait never repeats it because
   the chain has not changed yet; the only extra requests are the
   unknown-chain recovery (`wallet_addEthereumChain` followed by one more
   `wallet_switchEthereumChain`, inside Privy, in the direct path, or in both
   when Privy's own recovery still reports an unknown chain). A wallet
   that never reports Arbitrum before the deadline fails with "Wallet is not
   connected to Arbitrum One", a rejected request with "Arbitrum network switch
   was rejected", and either is reported through the deposit failure
   notification. The deadline bounds only this observation phase: the wallet's
   own answer to the switch request is awaited before it, and a backgrounded
   page may delay the timer.
4. Re-check the chain (numerically) right before the EIP-3009 authorization is
   signed and again right before `writeContract`, after the gas estimate and
   the fresh legal check, so a wallet that moved away in between still fails
   closed.

Device acceptance for this flow has not been recorded yet. It needs a phone with
a real external wallet and a small USDC balance on Arbitrum, and covers three
cases: a wallet already on Arbitrum must see no switch prompt at all and go
straight to the transaction request; a wallet on another network that already
knows Arbitrum must see one switch prompt, then the transaction request, with
the status screen reading "Switching network" in between (a wallet that does
not know Arbitrum goes through the add-network recovery above, so record the
exact prompt order instead); and declining the switch must close the attempt
with the "Arbitrum network switch was rejected" notification and no transaction
request. Record the wallet, its connection path (WalletConnect or
in-app browser) and the outcome in the task record before relying on this flow.

`useDepositWalletProvider` only reports whether the wallet provider answers at
all (the "Wallet connection unavailable" screen); it no longer interprets the
chain. `use-deposit-routing-guard.test.tsx` ("wallet network") pins the numeric
comparison, the two switch paths, the unknown-chain recovery sequence (in
the direct path, and after Privy itself reports an unknown chain, while a
rejection never falls back), the event channel (a `chainChanged` for another
chain keeps the wait going), the deadline (including a query that never answers, and answers
or events that arrive after it), a query that fails during the observation,
listener and timer cleanup, the `networkSwitchPending` lifecycle as the hook
returns it, the rejection and both pre-signing and pre-broadcast re-checks.

## Card Funding Before A Deposit

When the per-network card funding flag is on and the session has an exact owner
([ADR 0034](adr/0034-privy-card-funding.md)), the deposit dialog opens on a choice
between two separate entries, as the official terminal's does: "Transfer USDC"
leads to the paths below (with a back control to the choice), and "Buy USDC with a
card" buys USDC by card or bank transfer through Privy's fiat onramp. With the flag
off, or without an exact owner, the dialog opens directly on the transfer form. The purchase only delivers native USDC on Arbitrum One to
the exact Hyperliquid owner (the embedded EOA of an email session, or the
connected external wallet); it is not a deposit. An active eligible email session
automatically deposits that USDC; an external wallet uses the manual deposit form.
The sponsored or external-wallet gates, the
routing guard and the geo check still decide whether it can reach HyperCore.
An external wallet needs Arbitrum ETH for that second step. The entry closes
the deposit dialog before Privy's window opens, and a provider's `confirmed` or
`submitted` result is reported as a purchase, never as an arrival or a deposit.
On Testnet the purchase runs the provider sandbox, which charges nothing and
delivers nothing, and its notice says so instead of pointing to a deposit.
While the purchase entry is on screen and can start, the dialog loads the
page-level host ahead of the click; if the host cannot be loaded when the
purchase is started, the attempt ends with a fixed notice. What has to be
verified before the flag is turned on is listed in the
[launch checklist](privy-card-funding-launch-checklist.md).

## Sponsored Wallet Boundary

Circle does not operate the `CctpExtensionV2` source-chain relayer. In this
application, the configured Privy Smart Wallet and paymaster/bundler provide
that submitting and gas-sponsoring role. The embedded EOA remains the USDC
owner and authorization signer; the outer Arbitrum transaction sender may be a
Smart Wallet or account-abstraction entry point and must not be treated as the
depositor identity.

Before enabling the sponsored path in a public release, operators should use
funded Arbitrum Sepolia and a controlled, non-public production-candidate
Mainnet run to cover exact-wallet activation, authorization binding, paymaster
submission, the exact success event, matching skipped-event rejection, Circle
attestation, forwarding, refresh recovery, and final HyperCore credit. A
successful unrelated sponsored transaction is not release evidence for CCTP.
The current build flag has no user or wallet allowlist: enabling it in a public
bundle makes the automatic mainnet path available to every eligible
email-wallet user.

Before the UI reveals the exact embedded-wallet funding address, it performs a
read-only readiness check for that exact embedded wallet: Privy must construct
its Smart Wallet client for the selected Arbitrum chain, the client must report
that same target chain, and a paymaster must be configured. The address remains
hidden while the check is pending or after any of those checks fails. The
execution path repeats the exact-owner, chain, paymaster, routing, fee,
allowance, balance, and release checks inside the funds-action boundary before
any signature or broadcast.

This readiness check does not sign, send, or move funds. It also does not prove
that the ZeroDev contract-selector policy is correct, that sponsorship quota or
rate limits have capacity, or that the complete UserOperation-to-HyperCore path
works. Those properties still require dashboard review, monitoring, and a
funded end-to-end release check.

The email form explains in both environments that USDC sent to the displayed
address is automatically deposited into the trading account. There is no second
Deposit action. Asset and
network are fixed route details, not selectable dropdowns; each shows its icon
beside the value, and the same row is used by the withdrawal form. The email form
and the external-wallet form both open with the USDC mark above the title, so the
two kinds of account see the same header. The QR code
carries the USDC mark in its centre and is generated at error-correction level H
so the covered modules stay recoverable; it keeps dark modules on a white field in
both themes. The address sits in one field with its copy control. The layout
follows the official terminal's deposit dialog (fixed header, body that scrolls
without a visible scrollbar, one component for the desktop modal and the phone
sheet). Done closes the form without submitting or cancelling a deposit.

Passive balance, fee, wallet-readiness and route failures render numeric placeholders
or the address skeleton, with neutral retry controls where recovery is available.
Unknown balances never enable Max or submission. Read-only data retries may show
request feedback if they fail, never sign, and discard results from an older modal
context. Submitted-action failures and confirmed restrictions remain visible.

With the network's sponsored flag enabled, the application-wide
`EmbeddedDepositAutoBridge` handles both Mainnet and Testnet. It requires the
exact active email owner, a verified CCTP route, a current eligible balance and
fee, and no unresolved earlier submission. Inside an exclusive browser lock it
refreshes the native-USDC balance and submits that full refreshed amount through
`useDeposit` with `executionScope: "automatic"`. The execution boundary retains
fresh route, geo, legal, exact-owner, fee, allowance, amount-limit, chain and
paymaster checks.

Before calling `deposit()`, the host retries if acquiring the browser lock or
checking an earlier authorization throws, or if the locked balance read fails
or a newer poll supersedes it. For the same network, owner and balance, it waits
30, 60 and 120 seconds, then 240 seconds between attempts. A quote refresh
cannot shorten that wait. A changed eligible balance can start immediately.
If eligibility lapses because the balance drops below the minimum or the legal
status or route changes, the host tries immediately when eligibility returns
and restarts the backoff at 30 seconds.
Each retry requests the lock again and repeats the authorization, balance and
legal checks.

Once `deposit()` is called, only its execution state can trigger a retry, even
if the call throws. A failure with no transaction hash, no unresolved
authorization intent and no unknown outcome uses the same backoff. The next
authorization supersedes one that was signed but never handed to the bundler.
A submission that may have reached the bundler is never repeated automatically.
Manual Mainnet sponsored callers still need exact reviewed
balance and fee values; automatic deposits do not require a synthetic UI review,
but the submitted full balance is treated as the locked value: the execution
boundary re-reads the native-USDC balance inside the funds-action lock before
signing and again before broadcasting, and a balance that no longer equals the
submitted amount aborts the attempt. The host then observes the refreshed
balance and retries with it, so a transfer that lands mid-attempt is deposited
in one authorization instead of a stale smaller one. Because no dialog gate
precedes an automatic attempt, the execution boundary also verifies the exact
owner's fresh legal status before `signTypedData` (manual callers pass that gate
in the dialog), and keeps the pre-broadcast verification. The host's
notification follows the dialog's outcome rules: a submission that returned no
hash, or a submitted one whose failure is not a definitive source failure, is a
persistent `Deposit status unknown` warning with the no-hash or submitted
explanation, never `Automatic USDC deposit failed`.

The host is eligible only while the session's legal status is known and allows
actions (`userAllowed`, `canPerformActions` and `acceptedTerms`, from the same
`useLegalStatus` query the policy dialog uses): before that it reads no balance,
starts no attempt and shows no notice, and it starts by itself once the terms are
accepted. Until 2026-10-12 it attempted first, failed the legal check, reported a
failure and stayed latched until the balance changed. The execution-boundary legal
check also names the account it is about to sign for (`owner: ready.address`); if the
selected owner is a different account the check fails before any request or
signature, for the automatic and the manual paths alike. While a sponsored
authorization intent of an earlier attempt is unresolved the host starts no new
attempt, so a balance change cannot replace the persistent unknown-status warning
with the "previous authorization is still active" failure of an attempt that could
never sign. The host checks again one second after that authorization's
`validBefore`, so the same balance is deposited once it has expired, without waiting
for a balance change or a reload. Once the device clock has passed `validBefore`
the host asks Arbitrum whether the authorization can still execute and, while it
can or while the answer is unavailable, asks again every
`CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS` (30 seconds) instead of every second;
a latched failed attempt, and its unknown status, are released only after that
answer. A re-render never postpones a scheduled check or cancels one in flight,
and an attempt that finds no stored intent sends no request. This also holds for the host's own attempt that
failed without a hash on the current page: until 2026-11-19 only an attempt that
found an earlier authorization scheduled the check, and a page whose own attempt
had failed stayed latched after expiry. A no-hash failure whose intent storage cannot be read when the host first handles
it schedules the same check 30 seconds later (since 2026-12-01; before, only a read
failure at a later check scheduled one, and the attempt stayed latched until a
balance change or a reload). When the check runs, the intent is read
again; one that is still unresolved (another tab signed a newer one) keeps the
attempt latched and moves the check to its expiry. The check belongs to the
network and account that scheduled it: since 2026-11-20 (Gemini final review,
P2-3) a change of either, or a successful deposit, cancels it, and a check that
fires for another network or account changes nothing. Before, a check left from
the previous account or network could clear the current one's latch and restart
its automatic deposit, a second signature whenever the current one's own
authorization record was missing. An attempt that is still waiting for the browser
lock or the balance refresh is dropped if the legal status stops allowing actions
before it submits.

The host stays mounted outside the dialog: closing Done does not cancel its
work, and restoring an eligible email session also processes an existing balance.
It runs only while the application page is running; closing all pages does not
provide server-side forwarding. Submitted transactions continue through the
protocol. Persisted recovery records and unknown-submission intents block a new
authorization until the earlier outcome is resolved; a failed attempt is not
blindly resubmitted. External-wallet and Agent-only sessions do not enter this
automatic email path. Testnet automation remains independently gated and is not
proof of successful Mainnet funding.

The application never stores an EIP-3009 authorization signature in browser
storage.

## Geo Enforcement

Deposit capability requires a resolved, unrestricted server geo verdict. The
deposit execution path does not rely only on that cached UI state: after it has
acquired the per-owner funds lock and before requesting an EIP-3009 signature,
it freshly refetches the verdict. A provider error, timeout, missing client IP,
missing credential, malformed payload, invalid country code, proxy/Tor/
anonymous signal, or restricted jurisdiction fails closed for the funds
action. Browsing remains available.

IPdata responses are parsed through one strict shared schema. Every accepted
response requires a two-letter uppercase country code and the core proxy, Tor,
and anonymous boolean threat fields. When IPdata returns its separate VPN or
iCloud Private Relay signals, either one also blocks the action. Countries with
region-specific restrictions require a valid region code; in particular, a
Canada or Ukraine response without a region is unresolved and cannot permit a
deposit (ADR 0062).

Production deployment preflight validation requires `IPDATA_API_KEY` in the
runtime environment. Its value must be non-empty and unquoted. Operators must
configure and periodically rotate this credential through the deployment
secret store; the real value must never be committed, logged, placed in a
client build variable, or copied into this document.

## Paymaster Production Policy

Resolve the active Arbitrum Smart Wallet Bundler and Paymaster URLs from the
deployed Privy app configuration before checking ZeroDev. A migrated app can
point to a different project than a previously inspected dashboard. A nonempty
Paymaster URL, enabled CCTP build flag, or registered contract ABI does not prove
that sponsorship is available; the active project needs an applicable policy.

The ZeroDev project used by the sponsored mainnet path must not sponsor every
transaction. Before any mainnet candidate, disable `Sponsor all transactions`
and restrict the Arbitrum One Contract Policy to the mainnet `CctpExtensionV2`
proxy `0x3289e443a95B28Bcedacc4B33C689b0C9b84ffAB` and
`batchSponsorDepositForBurn` selector `0x300fb2a3`. Contract policy is defense
in depth for gas sponsorship; it does not limit the amount of USDC covered by
an EIP-3009 authorization and does not replace the exact-owner, amount, fee and
recovery checks above.

The Bundler and Paymaster must use compatible provider routes. ZeroDev supports
an explicit provider query and recommends the same provider for both URLs
([RPC documentation](https://docs.zerodev.app/api-and-toolings/infrastructure/rpcs)).
The [2026-10-10 investigation](work-memory/sessions/2026-10-10-zerodev-deposit-sponsorship-policy.md)
observed gas-only responses without Paymaster data on the default route even
after adding the required contract policy; the same project's explicit
`?provider=PIMLICO` route returned Paymaster data through both standard
`pm_getPaymasterStubData` and `pm_getPaymasterData` preparation calls.
The operator subsequently reported a successful real deposit on the unchanged
production frontend; a read-only UI check confirmed credited account value and
cleared pending records. The task record distinguishes that acceptance from
an independently captured source receipt or production-capacity verification.

The repair goal is to restore the existing Privy Smart Wallet submission path
through dashboard routing, preserving the project, chain, narrow policy and
approved budget. It does not require an SDK fork, a self-funded gas fallback,
or relaxed authorization guards. Apply the same explicit route to both
Arbitrum URLs only after operator approval. Verify the saved public app
configuration and a fresh client's standard Paymaster preparation; then obtain
a user-submitted source confirmation and final HyperCore credit. An unsigned
zero-balance probe exercises the contract's skip path, so it cannot validate
actual USDC burn cost, the chosen gas budget, or successful credit. `AA21`
alone does not identify a billing, quota, or CCTP feature-flag problem.

Project and contract request, per-transaction gas, aggregate gas, and gas-price
limits must be sized from observed production and canary traffic rather than
copied from testnet. Reaching a ZeroDev sponsorship or account limit makes the
UserOperation fail. It must never fall back to an unrelated contract or to a
browser-managed email wallet paying gas. Capacity exhaustion therefore needs
monitoring and alerting with enough headroom for wallet deployment, estimation,
Bundler, and Paymaster request patterns.

The account plan's monthly gas sponsorship limit is independent of a contract
policy's daily gas limit; increasing the latter does not raise the former or
upgrade the subscription. A zero subscription price does not mean sponsored
gas is free. Included request credits and prepaid gas credits are also separate
from the gas limit; included request credits can incur overage charges rather
than acting as a hard transaction-count cap. Record approved budgets and their
verification scope in task records, as in the
[2026-10-11 budget adjustment](work-memory/sessions/2026-10-11-zerodev-budget-adjustment.md).

After those policies and production-sized limits are active, operators should
run the smallest Mainnet E2E in an access-controlled production-candidate
environment using the same commit and the `both` bundle intended for release.
This is release evidence rather than a condition the deployment validator can
verify. If traffic cannot be isolated, add a real
runtime allowlist or equivalent access control first; do not describe the
global build flag as a canary allowlist.

A rejected sponsored submission without a source hash remains an unknown
outcome. The unresolved authorization intent stays fail-closed until recovery
proves the source result or the authorization expires; operators must not
clear it merely because a Paymaster policy appears to have rejected the
request.

## Recovery Semantics

The source hash is stored per environment and owner after broadcast. Sponsored
records additionally store the non-secret authorization nonce and mode, but
never the EIP-3009 signature. Legacy version-one records are read as direct
deposits.

Immediately before a sponsored Smart Wallet submission, and since 2026-11-19
before an external wallet is asked to broadcast
([details](#external-wallet-authorization-intent-and-replaced-transactions)), the
application also persists a minimal unresolved intent containing the environment,
exact owner, amount, authorization nonce, and expiry. If the Bundler or Paymaster call ends
without returning a source hash, reloads remain fail-closed and cannot sign a
second authorization until Arbitrum shows that intent can no longer execute
([details](#external-wallet-authorization-intent-and-replaced-transactions)). Besides that
chain evidence, the intent is removed after the exact source-chain success
described below, or when the wallet refused before broadcasting; no authorization
signature or transaction calldata is persisted. Returning a Bundler hash does
not clear this tombstone: it remains until the exact
`SponsoredDepositForBurn` success receipt proves that EIP-3009 authorization
was consumed. Reverts and skipped entries retain it until expiry so an exposed
authorization cannot later succeed alongside a newly signed deposit.

A confirmed Arbitrum revert or a successful receipt without the exact expected
burn event is terminal and removes the recovery item. Sponsored recovery
matches `owner + amount + authNonce` in the V2 event and does not assume that
the outer transaction `from`, `to`, or calldata directly represents the user.
Receipt timeouts and unknown RPC outcomes retain the record so a reload can
continue checking Circle's messages API.

Because a Privy Bundler may include multiple users in one account-abstraction
transaction, Circle status tracking never aggregates every message returned
for the outer source hash. It selects exactly one raw CCTP V2 message by source
and destination domains, native USDC, mode-specific Extension, amount,
Forwarder fields, and the owner-bound hook. Other users' messages are ignored;
no match remains pending and multiple exact matches fail closed.

A Circle `forwardTxHash` is displayed as a submitted-forwarding state. It is
not described as final HyperCore credit because Circle may return a forward
hash while forwarding is still pending. The application-wide embedded-wallet
tracker remains active when the deposit modal is closed and removes the local
recovery item at this state so a completed automatic deposit cannot block the
next deposit. The modal uses the same query key, so opening it does not create a
second network request for the same recovery record.

`forwardState: "FAILED"` is the one forwarding state the terminal acts on
(2026-12-27). With or without a forward hash it ends tracking as status unknown
(`CctpForwardFailedError`), tells the user that the USDC has not been credited
yet, and removes the recovery record. It is never reported as a deposit failure:
the burn is final and the attested message can still be submitted. This holds
only while tracking runs: once an answer carries a forward hash without
`FAILED`, tracking ends as submitted, and a later failure is not seen. Circle's
[post-mint actions page](https://developers.circle.com/crosschain-transfers/post-mint-actions/how-it-works.md)
documents the value for its post-mint executor route; whether the HyperCore
forwarding route returns it has not been observed. Every other value is read
only for its type.

### Unreadable intent

If the stored intent fails JSON parsing or validation (including missing or
extra fields and unknown versions), the terminal keeps the original value and
treats the authorization as unresolved. Neither the nonce nor `validBefore`
can be trusted. Discarding the intent could allow a second signature while
the first authorization can still execute. This differs deliberately from a
malformed source-hash tracking record, which the reader discards on error.
The intent guards signing even when no source hash exists.

The block applies to the same browser storage, environment and owner. It
covers manual sponsored and external-wallet CCTP deposits and automatic
deposits. It cannot prevent duplicates across devices or browser profiles.
Manual deposits direct the user to support. Storage access failures keep the
existing site-storage message. The automatic host silently rereads local
storage on the [pre-deposit retry schedule](#sponsored-wallet-boundary)
(first retry after 30 seconds), or about every 30 seconds when rechecking a
failed submission without a hash. An unreadable intent triggers no Arbitrum
lookup. Independent balance and fee polling can continue.

Check the device clock before considering removal. If it falls more than five
minutes behind the intent's creation time, even a valid intent temporarily
fails validation. The next read succeeds automatically once the clock is
within that tolerance.

**Operator recovery requires independent evidence** that no authorization
covered by the intent can still execute. For each possible authorization,
verify a matching USDC `AuthorizationUsed(owner, authNonce)` event on the
correct Arbitrum network using an independently established nonce, or prove
that the chain timestamp has reached its expiry. For v1, a verified device
timestamp used to construct the signed authorization plus one hour gives
that expiry. A clock correction can make an hour from discovery too short.
Pending transactions warrant investigation. An empty pending queue, an
unrelated event for the owner or an apparent rejection proves nothing about
expiry or consumption. Without conclusive evidence, preserve the block.
Only after verification may an operator remove the single affected key
`sairn:cctp-sponsored-authorization-intent:v1:<env>:<owner>` (both values
lowercase). The application offers no override or timed cleanup.

Future readers must support every previous intent version. An incompatible
format needs a distinct key, and outstanding intents under older keys must
still guard signing.

### Submission diagnostics and unknown outcomes

Implemented locally on 2026-10-10, not released; the design was recorded before
implementation. Verification and the unresolved live failure are tracked in the
[work-memory investigation](work-memory/sessions/2026-10-10-deposit-unknown-submission-diagnostics.md). A wallet submission
without a source hash is not evidence of an Arbitrum broadcast or Circle processing.
Its notification must say that the wallet returned no transaction hash. An unresolved
signed authorization blocks another deposit until recovery or expiry, with a distinct
message from a deposit that has an actual source-chain tracking record.

Before resetting the dialog, caught submission failures use the existing privacy-filtered
client error reporting channel with kind `deposit_submission`, stage
`before_source_hash` or `source_confirmation`, and an allowlisted reason derived from
at most eight nested causes. Reasons identify error families, not verified chain outcomes:
`paymaster`, `bundler`, `nonce_conflict`, `wallet_rejected`, `network`, `timeout`, or `unknown`.
No wallet address, amount, nonce, signature, calldata, endpoint, or original error message
is included. Existing reporting limits, deduplication and failure isolation apply. Deploy
the shared server validator with the frontend: an older endpoint rejects the new report
kind, without affecting deposit execution.

This avoids a second diagnostic transport or persisting raw SDK errors. Retrying or
clearing an authorization on a Paymaster/Bundler error alone is rejected because an
exposed authorization may still execute. Verification must cover no-hash versus
known-hash copy, retained authorization/retry prevention, reporting before dialog
reset, nested-error classification and server rejection of unrecognized fields/reasons.
These checks cannot establish the cause of a historical response that was not captured,
or prove a real deposit was credited.

Since 2026-10-13 the external-wallet path applies the same rule as the sponsored one: once
`writeContract` has asked the wallet to broadcast, a failure without a source hash is an unknown
outcome (`submissionOutcomeUnknown`) unless the wallet refused before broadcasting, which is a
user rejection or a provider code that precedes any submission (`4001`, `4100`, `4200`,
`-32003`, `-32600`, `-32601`, `-32602`; `deposit-submission-outcome.ts`). Disconnection codes
(`4900`, `4901`) and generic server codes (`-32000`, `-32603`) stay unknown: a wallet can lose its
connection after handing the transaction to a node, and nodes return the generic codes for
"already known" and for timeouts. Requests made while the funds-action lock is held (the regional
check, the Circle fee and Fast Transfer allowance quotes, and the balance re-read of the locked
amount) carry a 15-second deadline (`DEPOSIT_LOCKED_REQUEST_TIMEOUT_MS`), so a hanging provider
releases the lock as a failure before anything is signed. The regional check is a TanStack Query
refetch, which pauses while the browser is offline; since 2026-11-19 the deposit stops waiting
for it at the deadline (`Unable to verify regional availability`) and a late answer signs nothing.

### External-wallet authorization intent and replaced transactions

Implemented locally on 2026-11-19, not released. Until then an external wallet
recorded nothing before it was asked to broadcast: when `writeContract` ended
without a hash (a `4900` disconnect, say), closing the dialog, reloading or a
second tab could sign a new EIP-3009 authorization and broadcast a second
deposit while the first could still execute.

The external-wallet path now writes the same unresolved authorization intent as
the sponsored one (environment, exact owner, amount, authorization nonce and
`validBefore`; never the signature or calldata), under the funds-action lock,
after every pre-broadcast check and immediately before `writeContract`. The
storage key keeps its historical `sponsored-authorization-intent` name; it
covers both modes, and a readable unresolved intent blocks a new deposit of either
mode with the existing "previous deposit authorization is still active" message.
If the intent cannot be written, nothing is broadcast. The intent is removed only
on these facts:

- the wallet refused before broadcasting (the definitive provider codes listed
  below). A provider code decides on its own: a rejection-like message no longer
  overrides `4900`, `-32603` or another code outside that list, and the message
  counts only for an error without any code;
- a successful receipt that carries USDC's `AuthorizationUsed(owner, authNonce)`
  event, in the dialog or in recovery;
- Arbitrum shows that the authorization can no longer execute: at the latest
  block it is already used, or it is unused and that block's timestamp is at or
  after `validBefore`, after which USDC rejects it ("authorization is expired").

Expiry is read from Arbitrum, never from the device clock
(`settleCctpSponsoredAuthorizationIntent`, since 2026-12-01). A device whose clock
runs ahead of the chain used to delete the intent at its own `validBefore`, so a
second authorization could be signed and broadcast while the first, held in a
wallet or the mempool, could still execute on Arbitrum; for an external wallet,
whose amount is not bound to the full balance, both deposits could then succeed.
Now the deposit gate and the automatic host keep the intent until the latest
block answers: before the device clock reaches `validBefore` they block without a
request, and after it they read the latest block and `authorizationState(owner,
authNonce)` at that block's number (the two reads are not bound by block hash, so a
reorganisation between them is not detected; Arbitrum's sequencer makes one
unlikely). A used authorization is released too, since it can
never execute again; which transaction used it is not looked up, as before.
A failed, timed-out or malformed answer keeps the block (an answer carrying a
JSON-RPC `error`, or an `authorizationState` result other than one 32-byte word
equal to 0 or 1, counts as malformed), so an RPC that stays unavailable keeps it
until Arbitrum answers. Every removal runs inside the owner's funds-action lock, where new intents are
written, so none can delete an intent that another tab saved after the removal
read the old one: the deposit gate's removal on chain evidence, and since
2026-12-01 also the removals after a matching receipt in the dialog and in
recovery (`removeCctpSponsoredAuthorizationIntentUnderFundsLock`), which compare
the nonce and remove it inside the lock. Those receipt removals do not wait for
the lock before the deposit result is reported; a lock that cannot be taken
within its wait limit, or is unavailable, keeps the intent, which the deposit gate
then settles from Arbitrum's evidence. The automatic host only inspects the intent
(`inspectCctpSponsoredAuthorizationIntent`) and, once Arbitrum shows it finished,
starts an attempt whose gate removes it.

A revert or a mismatched receipt keeps the intent until it expires, as for the
sponsored path: the authorization is public in the reverted calldata and stays
valid until then. On a reachable RPC the longest block is therefore the
one-hour authorization window (`CCTP_AUTHORIZATION_WINDOW_SECONDS`) plus Arbitrum's
lag behind the device clock; while no RPC answer can be verified the block stays,
however long that takes. The
persistent `Deposit status unknown` warning of the original page still tells the
user to check wallet activity.

A direct tracking record written since this change also stores the authorization
nonce, `validBefore` and `sourceBlock`, the Arbitrum block number read just
before the broadcast. When the tracked hash has no receipt, recovery reads the
latest block and USDC `authorizationState(owner, authNonce)` at that block:

- unused and the block's timestamp is still before `validBefore`: keep waiting;
- unused at a block whose timestamp is at or after `validBefore`: the deposit can
  never execute (a cancelled or dropped transaction), so the record is settled as
  a definitive source failure with the existing `source-receipt-mismatch` text;
- used: `eth_getLogs` for that `AuthorizationUsed` event, starting at
  `sourceBlock`, names the transaction that consumed it. That transaction must
  pass the same receipt and calldata checks as the tracked one (owner as sender,
  official extension, amount, forwarder hook, and now the tracked authorization
  nonce); Circle status is then queried with its hash. Another sender or calldata
  is a definitive mismatch; a used authorization whose log is not visible yet is
  a retryable RPC error and keeps the record.

Since 2026-11-20 (Gemini final review, P2-1 and P3-1) the search is bounded and
done once:

- When the recovery RPC's latest block is still below `sourceBlock` (it lags the
  wallet's RPC, which read `sourceBlock`), recovery keeps waiting and queries
  nothing else; until then a lag of one block made `eth_getLogs` fail on every
  poll.
- `eth_getLogs` runs in steps of `CCTP_AUTHORIZATION_LOG_SCAN_BLOCKS` (2,000)
  blocks, each with the timestamp of its last block, and stops at the first step
  that ends at or after `validBefore`: USDC rejects the authorization in any
  later block and Arbitrum block timestamps never decrease. Before, one request
  spanned every block from `sourceBlock` to the latest one, which grows by about
  345,600 blocks a day on Arbitrum One. Arbitrum's
  [node-provider page](https://docs.arbitrum.io/build-decentralized-apps/reference/node-providers)
  gives the public RPC no range or rate guarantees and no `eth_getLogs` limit;
  commercial providers document caps from 100 to 10,000 blocks. 2,000 stays
  under the common 10,000 cap, and the one-hour window (at most 14,400 blocks at
  Arbitrum One's 250 ms block time) needs at most eight steps within the
  ten-second receipt timeout. No limit of the public endpoint was measured.
- The verified consuming hash is stored beside the record, under
  `sairn:cctp-deposit-authorization-consumer:v1:<env>:<owner>:<sourceHash>`
  with the record's authorization nonce. The record itself is unchanged, because
  a tab still running the previous release deletes a record with an unknown
  field, which would lift the pending-deposit block everywhere. Later polls and
  reloads check that transaction's receipt and calldata again and skip the log
  search; a stored hash whose receipt has disappeared falls back to the search.
  The entry is removed with its record and when its record is gone.
- When the chain shows the authorization expired unused, the unresolved intent
  of that authorization nonce is removed together with the record, so a device
  whose clock is behind Arbitrum does not keep blocking the next deposit until
  its own clock passes `validBefore`. A revert or a mismatched receipt still keeps
  the intent until it expires, as above.

A used authorization whose log no step finds (an RPC that drops logs) is no
longer kept for up to 30 days. `authorizationState` being true already proves
what the pending-deposit block protects against: the authorization cannot
execute again, so a new deposit signs a different nonce and cannot double-spend
it. Only which transaction used it, and how far Circle got, stay unknown. So:

- A search counts as empty only when every `eth_getLogs` and block request of it
  succeeded, it reached a block whose timestamp is at or after `validBefore`, and
  the latest block is at least `CCTP_AUTHORIZATION_CONSUMER_SEARCH_MARGIN_SECONDS`
  (600 seconds of chain time) past `validBefore`, so the consumer's block is at
  least ten minutes old and indexing lag is ruled out
  (`CctpAuthorizationConsumerNotFoundError`). A failed, malformed or timed-out
  request, or an empty search inside the margin, stays the ordinary retryable
  error and counts for nothing.
- An empty search is not retried by the query; the next one comes with the next
  poll, five seconds later. After `CCTP_CONSUMER_NOT_FOUND_POLLS_BEFORE_UNKNOWN`
  (3) empty searches, which a found consumer, a receipt or a pending answer
  resets and a failed request leaves unchanged, the tracker settles the deposit
  as status unknown (`CctpDepositOutcomeUnknownError`): it removes the record
  and that nonce's unresolved intent and stops polling. The count is kept per
  query client in memory, so a reload starts it again.
- The page-level notifier then shows the existing persistent `Deposit status
  unknown` warning ("The Arbitrum transaction was submitted, but its final
  status could not be verified. Check the transaction before retrying.") with
  the explorer link of the original hash, never a failure. Circle forwarding of
  a burn that did happen continues without the tracker.
- Since 2026-11-20 (Gemini final review round 2, P2) a settled outcome (status
  unknown or a definitive source failure) is kept, per query client and per
  environment and owner, in memory until the user has closed it, because the
  record that used to carry it is already gone. While the Deposit dialog is
  open on its deposit tab without a deposit of its own in flight, the dialog
  shows it as a status screen (`Deposit status unknown` with the unknown glyph,
  or `Deposit failed` with the classified failure, both with the original
  hash's explorer link and one `Close` button), and the deposit form is not
  reachable until the user closes that screen. Otherwise the page-level notifier
  presents it as soon as the dialog is closed. Closing either the screen or the
  persistent notification is what settles it; a notification that the notifier
  itself removes because the account or network changed does not, so returning
  to that account shows it again under a new presentation ID, while one the user
  closed is never reopened. An outcome whose notification is still on screen
  also takes the dialog's place when the dialog is opened, so no new deposit can
  start from the dialog before the user has closed the result once; closing it
  there also removes that notification (since 2026-12-27; before, it stayed and
  a language switch raised it again). A later deposit's record or hash never replaces an unsettled outcome, so its warning
  cannot be lost. The kept outcomes live in memory, so a reload before the user
  closes one loses it, as before.

Since 2026-11-20 (Gemini final review, P2-1 follow-up) the longest a recovery
record of an external-wallet deposit with an authorization nonce blocks a new
deposit of that account and network, counted while a page of the application is
open (tracking pauses in a hidden tab; nothing runs with no page open):

| Situation | Longest block | Released by |
| --- | --- | --- |
| Tracked or replacement transaction confirmed, Circle forwarding | until Circle returns `forwardTxHash` | removal at forward-submitted |
| Transaction reverted or calldata does not match | one poll | definitive failure removes the record (the intent stays until Arbitrum passes `validBefore`, about one hour) |
| Recovery RPC behind `sourceBlock` | until the RPC reaches it | the next answer from a current RPC |
| Authorization unused, chain before `validBefore` | until `validBefore` (at most one hour after signing) | expiry on chain settles the record and lifts the intent |
| Authorization used, log not yet visible | until 600 s of chain time past `validBefore` plus three polls (about 70 minutes after signing) | consumer found, or settled as status unknown |
| Authorization used, log never returned (RPC drops logs) | same, about 70 minutes after signing | settled as status unknown |
| Arbitrum RPC failing or timing out on every request | until it answers, at most 30 days | the 30-day age limit (`CCTP_DEPOSIT_TRACKING_MAX_AGE_MS`) prunes the record |
| Circle marks the forward as `FAILED`, with or without a hash | one poll | settled as status unknown on the first such answer |
| Circle never returns a forward hash and never marks the forward as `FAILED` | at most 30 days | the 30-day age limit |

The row for `FAILED` was added on 2026-12-27. The rows for a failing Arbitrum
RPC and for a missing forward hash were not changed by this work: without an
answer from Arbitrum the tracker cannot tell whether the authorization was
used, and a Circle message that never forwards is outside this flow unless
Circle marks it `FAILED`. Records written
before 2026-11-19 without an authorization nonce keep the receipt-only
behaviour.

Mid-search timeouts restart the search at `sourceBlock` on the next poll; the
position reached is not stored. The window is at most eight steps (sixteen
requests in eight round trips) inside the ten-second receipt timeout, so a
restart costs at most one more search, and a search that cannot finish in ten
seconds means an RPC that is failing every other request too (the table's RPC
row). Storing progress would need a second stored shape and rules for when it is
invalid (another RPC, a reorganisation), for a case that only shortens a retry.

The record keeps its original key and hash, so the explorer link still names the
original transaction (Arbiscan shows it as replaced). The dialog's own wait still
follows the original hash and ends in the unknown state after its ten-minute
confirmation limit; the page-level tracker then resolves the replacement. When
the dialog's own tracking query has already verified the replacement as forwarded
for that hash, the dialog shows no unknown notice: it closes without removing the
tracking record, and the page-level tracker announces "Deposit submitted to
Hyperliquid" for it. When the deposit is still unverified as the dialog closes,
its persistent unknown notice and the tracker's later result are one
notification (2026-12-01, following the official terminal, whose deposit keeps one
toast id from pending to confirmed): for an external-wallet deposit whose tracking
record was saved, the dialog presents the notice under an id from
`lib/trade/cctp-deposit-notice-handoff.ts`, keyed by network, owner and source
hash like the tracker's, and `CctpDepositTrackingNotifier` adopts it after the
dialog closes. The notice stays as it is while the deposit is unchanged and is
replaced in place by "Deposit submitted to Hyperliquid", "Deposit failed" or the
tracker's own unknown result; a notice the user dismissed is not shown again for
an unchanged state, and the result then gets a new notification. When the
deposit dialog opens again the adopted notice is hidden, because the dialog shows
the deposit's status itself, and it counts as closed: after the dialog closes it
does not come back as "Forwarding deposit" for the unchanged deposit, and the
result arrives as a new notification. It is withdrawn when the tracking record
disappears without a result on this page (for example after another tab settled
it) and, adopted or not yet, when the account or network changes. A result
updated in place drops the unknown icon and close button the notice carried. Two
edges stay: a dismissal clicked in the frame in which the result replaces the
notice also removes the result (the forwarding-to-success update has the same
race; a failed or unknown result stays unacknowledged and is shown again for that
account, a submitted one is not); and a notice whose tracking record another tab
removes before this page adopted it stays until it is closed. The no-hash
notice, the notice of a deposit whose recovery could not be saved and the
embedded-wallet path keep the dialog's own notice, because the tracker cannot
follow them or another host presents them. Every other close still removes a record the dialog's query
shows as forwarded, or one whose source failed definitively (fixed 2026-12-01;
before, the dialog reported unknown and removed the verified record, so nothing
followed).
Records written before this change, without these fields, keep the earlier
behaviour. Detecting a replacement does not depend on the original transaction's
account nonce, which viem's `onReplaced` needs and which a node may already have
dropped.

A completed CCTP deposit reaches HyperCore as a `send` from the network's
CoreDepositWallet, which Deposits and Withdrawals lists as Deposit from HyperEVM
([History values](trading-toolbar-redesign.md#history-values)).

## Bridge2 Retirement

No new manual or automatic Bridge2 deposit may be signed or submitted. The app
never stored recovery data for Bridge2 deposits, and past ones appear in the
account ledger like any other deposit; the leftover Bridge2 success notification
and configuration were removed on 2026-09-29. Hyperliquid's independent legacy
withdrawal route may still use `withdraw3`; stopping Bridge2 deposits must not
disable or reinterpret that withdrawal operation. If runtime routing later
reports `bridge`, deposits pause rather than reverting to the retired path.

## Official References

- [Circle: Transfer USDC from Arbitrum to HyperCore](https://developers.circle.com/cctp/howtos/transfer-usdc-from-arbitrum-to-hypercore)
- [Circle: Transfer with CctpExtensionV2](https://developers.circle.com/cctp/howtos/transfer-usdc-from-arbitrum-to-hypercore-with-cctp-extension-v2)
- [Circle: CctpExtensionV2 interface](https://developers.circle.com/cctp/references/cctp-extension-v2-contract-interface)
- [Circle: Get messages and attestations](https://developers.circle.com/api-reference/cctp/all/get-messages-v2)
- [EIP-3009: Transfer With Authorization](https://eips.ethereum.org/EIPS/eip-3009)
- [Circle stablecoin-evm `EIP3009.sol`](https://github.com/circlefin/stablecoin-evm/blob/master/contracts/v2/EIP3009.sol)
- [EIP-1193: Provider errors](https://eips.ethereum.org/EIPS/eip-1193#provider-errors)
- [viem: `waitForTransactionReceipt` (`onReplaced`)](https://viem.sh/docs/actions/public/waitForTransactionReceipt)
- [ZeroDev: Gas policies](https://docs.zerodev.app/api-and-toolings/infrastructure/gas-policies)
- [ZeroDev: Sponsoring gas](https://docs.zerodev.app/smart-accounts/sponsor-gas/evm)
- [Hyperliquid: Nonces and API wallets](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/nonces-and-api-wallets)
- [nktkas SDK: `usdcRouting`](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/info/_methods/usdcRouting.ts)
