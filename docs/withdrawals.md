# HyperCore USDC withdrawals

The terminal supports the CCTP and legacy withdrawal protocols, but they are
not user-selectable alternatives. Hyperliquid's SDK `usdcRouting` response is
the sole source of truth: `cctp` selects the CCTP action and `bridge` selects
the legacy action.

The route is queried when the withdrawal surface opens and refetched
immediately before signing. Loading, failed, malformed, or unknown responses
fail closed. If the fresh route differs from the route the user reviewed, the
request is aborted and must be reviewed again; the terminal never changes
routes or falls back after an error without renewed user intent.

The shared desktop/mobile form keeps passive route discovery quiet: preserve
the form and draft, disable submission, and expose loading through `aria-busy`
rather than a warning banner or a Processing action label. A failed passive
lookup may retain a neutral Retry entry. Failures encountered during an actual
submission preflight and route changes still require visible feedback; do not
infer whether the user submitted from the query status alone. Follow
[mobile data presentation](mobile-data-presentation.md).

## Sending and withdrawing

Send transfers tokens between accounts on Hyperliquid (HyperCore). Its dialog names
the network and directs users wanting Arbitrum USDC to Withdraw. It does not bridge
to Arbitrum; `signatureChainId` identifies the signing domain, not the destination
network. Withdraw keeps its route-selected Arbitrum behavior described below.
Send refuses HyperCore system addresses (`0x2222…` and `0x2000…` plus a token index),
which move tokens to HyperEVM, in the form and at the execution boundary; the rule,
the official terminal's behavior and the deliberate deviation are in
[Runtime guardrails §2](runtime-guardrails.md#2-funding-paths) (Send rules, 2026-12-01).

In Deposits and Withdrawals a CCTP withdrawal, which HyperCore records as a `send` to
USDC's spot system address, is listed as Withdrawal with HyperEVM as its destination;
the rules are in [History values](trading-toolbar-redesign.md#history-values).

## Account funding entries and amount units

Desktop account actions open the existing shared surfaces; opening Deposit,
Perps / Spot, or Withdraw must not sign or submit a transaction. Moving these
controls does not change the protocol or account identity.

| Entry | Execution | Amount and source |
| --- | --- | --- |
| Deposit | EIP-3009 authorization and Circle CCTP contracts; see [CCTP deposits](cctp-deposits.md) | Convert native USDC with `parseUnits(amount, 6)` only for the on-chain amount; require the exact owner wallet |
| Perps / Spot | User-signed `usdClassTransfer({ amount, toPerp })` | Decimal USDC string; `true` means Spot to Perps, `false` means Perps to Spot |
| Withdraw | Route-selected user-signed `withdraw3` or `sendToEvmWithData` | Decimal USDC string; destination is the verified owner for the external-wallet flow, or the validated explicit recipient in the email flow |

Separate-account withdrawals use `clearinghouseState.withdrawable`; shared
unified/portfolio-margin withdrawals use available Spot USDC (`total - hold`).
Shared modes hide Perps / Spot entries while the execution guard continues to
reject internal transfers. User-signed funds actions continue
to revalidate identity, legal status, account mode, region and current balances
at the execution boundary and never use an Agent key as the owner signer.

The UI's two-decimal `USDC_TRANSFER_DECIMALS` limit is a product policy, not an
SDK precision constraint. Max must floor the original decimal string with
Big.js helpers before assigning the form value; never round through a
JavaScript number first. Presentation formatting must not feed back into the
submitted amount.

The shared form displays one visible heading and static Asset / Network details;
fixed protocol values are not disabled dropdowns. Minimum amount is visible
before entry. The CCTP minimum is twice the forwarding fee, rounded up to the
two-decimal amount the field accepts, so a sub-cent fee never shows a minimum
that cannot be typed (a 0.200001 fee shows 0.41, not 0.400002), and Max is
labelled with the exact floored amount it fills, not a value rounded through a
JavaScript number (2026-11-19). The destination label remains visible with the value: external
wallets show the exact owner address read-only, while email sessions retain the
explicit editable recipient. Fees come from the selected route, not from the
reference application's Across bridge. Estimated arrival is confirmation-dependent;
neither the form nor the success screen promises a fixed five-minute arrival.
Passive prerequisite failures keep values quiet, preserve drafts and disable submission.
A data retry never signs; an earlier retry cannot overwrite a newly opened context.

## CCTP route

The CCTP route uses the user-signed Hyperliquid SDK method `sendToEvmWithData` with this protocol contract:

| Field | Value |
| --- | --- |
| `token` | `USDC` |
| `amount` | User-entered decimal string |
| `sourceDex` | `spot` for unified/portfolio-margin balances; `""` for separate perp balances |
| `destinationRecipient` | Validated EVM address |
| `addressEncoding` | `hex` |
| `destinationChainId` | `3`, the Arbitrum CCTP domain |
| `gasLimit` | `200000` |
| `data` | `0x`, enabling automatic forwarding |

`destinationChainId` is a CCTP domain, not the Arbitrum EVM chain ID `42161`. The installed SDK schema accepts any unsigned integer, so the application test suite locks this value to `3`.

The automatic-forwarding fee is read from `CoreDepositWallet.calculateCrossChainWithdrawalFee(true, 3)` on HyperEVM when the withdrawal form opens and again immediately before submission. Contract addresses and RPC endpoints are environment-specific and come from Circle's published HyperCore deployment list. The UI fails closed if the current fee cannot be read.

The click-time read is the fee the submission uses; it is deliberately not compared with the fee the form displayed, and the fee is not read again at the SDK signing boundary (product decision, 2026-09-29, a recorded exception to [confirmation surfaces](confirmation-surfaces.md) invariant 3). The fee is a per-destination value that the `CoreDepositWallet` owner configures; it read 0.2 USDC to Arbitrum on 2026-09-29 at HyperEVM block 47189162, matching Circle's Forwarding Service fee table. The signed `sendToEvmWithData` action has no fee field: after HyperCore initiates the withdrawal, `CoreDepositWallet.coreReceiveWithData` computes the fee when it executes on HyperEVM, so no client-side comparison can bind the fee actually deducted. The click-time read still stops the request before signing, keeping the form and its draft, when the fee cannot be read (`withdrawal-fee-unavailable`) or the amount no longer meets the minimum at that fee (`withdrawal-conditions-changed`). The form then shows the current fee.

Accepted risk: nothing checks the fee again after the click-time read, neither while the terminal waits for the cross-tab funds lock nor while the wallet asks for the signature. If the owner raises the fee in that window, the success notification overstates the amount received, and a fee at or above the withdrawal amount makes the HyperEVM execution revert (Circle's guide states the revert but not what then happens to the funds). Because the minimum is twice the fee, the fee would have to at least double within that window. The signing-boundary re-read this replaced caught a change made while waiting for the lock, but not one made during wallet signing. The notification still states the amount without hedging ("You'll receive", not "about"): it is exactly the amount the submitted fee produces, and only that rare mid-signing fee increase makes it wrong, so every notification is not worded as an estimate to cover it.

The contract only requires the gross amount to exceed the forwarding fee. To match the official terminal's current UX guard, this application requires a gross amount of at least twice the live fee. The recipient amount is the gross amount minus the forwarding fee.

## Account activation

For the CCTP route, the terminal derives HyperCore's canonical USDC system
address from the latest `spotMeta` token index and calls:

```ts
preTransferCheck({ user: usdcSystemAddress, source: ownerWalletAddress })
```

The metadata lookup and pre-transfer check both fail closed. They are repeated
before submission, and the pre-transfer check runs once more at the SDK signing
boundary while the account's cross-tab funds lock is held. A sanction result or
activation fee change aborts the request so the user can review the current state.
The route fee is not compared again; see the accepted risk above.

The response fields are handled independently:

- `isSanctioned` blocks the action.
- `fee` is the one-time HyperCore account activation fee. It is charged by Hyperliquid on the first outbound action and is separate from the route fee.
- `userExists` and `userHasSentTx` are informational; the protocol-provided `fee` remains the source of truth for balance validation.

The maximum withdrawable gross amount is therefore `withdrawable - activationFee`. A request is rejected locally when `amount + activationFee > withdrawable`.

The legacy route does not use this CCTP account-activation check and treats the
activation fee as zero.

## Legacy route

When `usdcRouting.withdrawalRoute` is `bridge`, the terminal uses the SDK's
user-signed `withdraw3` method. Its current fee and minimum are 1 USDC. Legacy
is not exposed as a manual fallback: using it when Hyperliquid reports `cctp`
would change the signed action and fee outside the protocol-selected route.

## Request and completion semantics

Both SDK methods return an acknowledgement that Hyperliquid accepted the action; they do not return an Arbitrum transaction hash and do not prove destination-chain completion. Only the documented acknowledgement `{"status":"ok","response":{"type":"default"}}` counts as accepted: the pinned SDK resolves any other JSON answer, `{}` included, so `useExchange` reports such an answer as an unknown outcome (`Withdrawal status unknown`), as for a timeout (2026-11-19). The success screen therefore says `Withdrawal submitted`, not `Withdrawal completed`. Its notification keeps to the facts the user still needs: the title `Withdrawal submitted` and one sentence with the amount the destination account will receive once Arbitrum confirms, computed from the withdrawal amount and the route fee used for the submission. The route fee is not listed separately because the form showed it before the user confirmed. The amount is an estimate at the fee read when the user pressed Withdraw (see [CCTP route](#cctp-route)): it differs from the form's estimate if the fee changed after the form displayed it, and it does not reflect a change after that read. A one-time account activation fee is added as a second line only when it was actually charged.

HTTP timeouts, status 408, and 5xx responses are ambiguous: the request may already have been accepted. The UI instructs the user to check balances and transfer history and does not offer an immediate retry. Deterministic rejections, including HTTP 429, may return to the form for a fresh attempt.

The application does not depend on Hyperliquid's private frontend transfer-status service. End-to-end CCTP completion tracking requires a project-owned indexer that correlates the HyperCore action, HyperEVM burn, Circle attestation, and Arbitrum mint.

## Primary references

- [Circle: Withdraw USDC from HyperCore to EVM chains](https://developers.circle.com/cctp/howtos/withdraw-usdc-from-hypercore-to-evm)
- [Circle: CCTP-enabled HyperCore transfers](https://developers.circle.com/cctp/concepts/cctp-on-hypercore)
- [Circle: HyperCore contract addresses](https://developers.circle.com/cctp/references/hypercore-contract-addresses)
- [Circle: Forwarding Service fees](https://developers.circle.com/cctp/concepts/forwarding-service#fees-and-execution)
- [Circle: `CoreDepositWallet.sol` (`calculateCrossChainWithdrawalFee`, `coreReceiveWithData`)](https://github.com/circlefin/hyperevm-circle-contracts/blob/2e2c774904c5dd4c05bec6502679bda4821a18d0/src/CoreDepositWallet.sol)
- [Hyperliquid exchange endpoint](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint)
- [nktkas SDK: `usdcRouting`](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/info/_methods/usdcRouting.ts)
- [nktkas SDK: preTransferCheck](https://nktkas.gitbook.io/hyperliquid/api-reference/info-methods/pretransfercheck)
- [nktkas SDK: signing](https://nktkas.gitbook.io/hyperliquid/utilities/signing)
