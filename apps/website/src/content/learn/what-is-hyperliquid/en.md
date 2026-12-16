---
id: what-is-hyperliquid
locale: en
title: "What is Hyperliquid?"
description: "What Hyperliquid is, how its onchain order books, funding, liquidations, HLP and HYPE delegation work at the protocol level."
keyPoints:
  - "Hyperliquid is a base-layer blockchain whose HyperCore layer runs perpetual futures and spot order books fully onchain."
  - "HyperEVM is a general-purpose smart contract platform secured by the same HyperBFT consensus as HyperCore."
  - "The sign of the funding rate decides whether longs pay shorts or shorts pay longs, and funding is peer-to-peer."
  - "Liquidation is first attempted through orders sent to the order book, with a backstop through HLP."
  - "HLP is a community-owned protocol liquidity provider."
revision: 1
rules: [R5, R8, R11, R12, R14]
claims: []
answers:
  - group: "hyperliquid.what_is"
    anchor: what-is-hyperliquid
  - group: "hyperliquid.how_it_works"
    anchor: hypercore-and-hyperevm
  - group: "hyperliquid.head"
    anchor: what-is-hyperliquid
  - group: "hyperliquid/decentralized exchange.head"
    anchor: is-hyperliquid-a-dex
  - group: "hyperliquid/decentralized exchange.other"
    anchor: faq
  - group: "hyperliquid/perpetual futures.head"
    anchor: perpetual-futures
  - group: "hyperliquid/perpetual futures.other"
    anchor: faq
  - group: "hyperliquid/perpetual futures.how_it_works"
    anchor: funding
  - group: "hyperliquid/perpetual futures.what_is"
    anchor: perpetual-futures
  - group: "hyperliquid/decentralized exchange.what_is"
    anchor: is-hyperliquid-a-dex
related: []
nativeReviewed: false
---

Hyperliquid is a blockchain built with the vision of a fully onchain open financial system. Its HyperCore component runs perpetual futures and spot order books directly onchain, and its HyperEVM component adds a general-purpose smart contract platform that can use that order book liquidity.

## What Hyperliquid is {#what-is-hyperliquid}

According to the [Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/about-hyperliquid), Hyperliquid is a base-layer blockchain built with the vision of a fully onchain open financial system. The chain uses a custom consensus algorithm called HyperBFT, inspired by HotStuff and its successors. Hyperliquid state execution is split into HyperCore and the HyperEVM.

## Is Hyperliquid a decentralized exchange? {#is-hyperliquid-a-dex}

The [Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/about-hyperliquid) describes HyperCore as including fully onchain perpetual futures and spot order books. Every order, cancel, trade and liquidation happens transparently, with finality inherited from HyperBFT.

HyperCore state includes an order book for each asset, and orders are matched in price-time priority ([order book documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)). For perp assets, order book operations reference the clearinghouse, where all positions and margin checks are handled.

If a decentralized exchange is understood as an exchange whose orders, matching and position handling run onchain, the documented design of HyperCore matches that description.

## HyperCore and HyperEVM {#hypercore-and-hyperevm}

HyperCore holds the onchain perpetual futures and spot order books, along with the clearinghouse that handles positions and margin checks.

The HyperEVM brings a general-purpose smart contract platform to the Hyperliquid blockchain. According to the [HyperEVM documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperevm), the HyperEVM is not a separate chain but is secured by the same HyperBFT consensus as HyperCore. That lets the HyperEVM interact directly with parts of HyperCore, such as spot and perp order books, and builders can plug into the onchain order book liquidity of HyperCore via the HyperEVM.

## Perpetual futures on Hyperliquid {#perpetual-futures}

Perpetual futures, or perps, trade on the fully onchain perpetual order books of HyperCore. A perp position is either long or short. According to the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), funding is the mechanism used to keep the price of a perpetual contract close to the price of the underlying asset.

All positions and margin checks for perp assets are handled in the clearinghouse ([order book documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)). Margin checks happen when a new order is opened, and again for the resting side when each order is matched.

The oracle prices referenced by funding are computed by each validator as the weighted median of CEX spot prices for each asset, with weights depending on the liquidity of each CEX.

## Funding: who pays whom {#funding}

Funding is purely peer-to-peer, and according to the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding) no fees are collected on the payments.

Whether longs pay shorts or shorts pay longs is decided by the sign of the funding rate, which is calculated with the formula in the documentation. When the funding rate is positive, longs pay shorts; when the funding rate is negative, shorts pay longs. The premium part of the formula reflects how far the contract's price deviates from the oracle price.

According to the [Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), the funding formula gives an 8-hour funding rate. Funding is paid every hour at one eighth of the computed rate, according to the same documentation.

The documentation also sets out the full funding and premium formulas together with a worked example.

## Margin and liquidation {#liquidation}

A liquidation event occurs when a trader's positions move against the trader to the point where the account equity falls below the maintenance margin ([liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).

The protocol then first tries to close the positions through orders sent to the order book. If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral stays with the trader.

If the account equity falls further, past a lower threshold that the documentation defines relative to the maintenance margin, without a successful liquidation through the order book, a backstop liquidation takes place through the liquidator, a component strategy of HLP. During a backstop liquidation, the maintenance margin is not returned to the trader.

Liquidations use the mark price, which combines external CEX prices with the state of the Hyperliquid order book.

## HLP, the protocol liquidity provider {#hlp}

According to the [protocol documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/vaults/protocol-vaults), Hyperliquidity Provider (HLP) is a protocol component that provides liquidity to Hyperliquid through multiple market making strategies, performs liquidations and accrues a portion of trading fees.

The community can provide liquidity to HLP and share its pnl, and HLP is fully community-owned. For backstop liquidations, which go through the liquidator as a component strategy of HLP, the pnl stream goes entirely to the community through HLP ([liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).

## Delegator staking of HYPE {#hype-staking}

A delegator stakes HYPE within HyperCore. The [HyperCore documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/staking) describes the delegator mechanism.

A delegator may delegate HYPE to any number of validators. Each validator must meet a self-delegation requirement in HYPE to become active.

The documentation states that no automatic slashing is currently implemented.

A delegator is responsible for delegating only to trusted validators, because consensus requires an honest quorum of validators. Validators may vote to jail a peer that does not respond adequately to consensus messages, and a jailed validator produces no rewards for the jailed validator's delegators.

## Frequently asked questions {#faq}

**Does Hyperliquid run its own blockchain?**
Yes. Hyperliquid is a base-layer blockchain with its own HyperBFT consensus, and the HyperEVM is not a separate chain but is secured by the same consensus as HyperCore.

**Who receives a funding payment?**
The sign of the funding rate decides. When the funding rate is positive, the long side pays the short side; when the funding rate is negative, the short side pays the long side. No fees are collected on the payments.

**What happens to remaining collateral when a liquidation goes through the order book?**
If the positions are closed far enough that the maintenance margin requirements are met, any remaining collateral stays with the trader. In a backstop liquidation, the maintenance margin is not returned.

**Can HyperEVM applications use HyperCore order books?**
Builders can plug into the onchain order book liquidity of HyperCore via the HyperEVM, which can interact directly with HyperCore spot and perp order books.
