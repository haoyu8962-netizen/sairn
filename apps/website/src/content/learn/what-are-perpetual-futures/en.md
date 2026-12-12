---
id: what-are-perpetual-futures
locale: en
title: "What are perpetual futures?"
description: "A plain-language guide to perpetual futures: how funding keeps the contract near the underlying price, what mark and oracle prices are for, how leverage magnifies gains and losses alike, and when a position is liquidated."
keyPoints:
  - "A perpetual future is a derivative contract that tracks an underlying asset and has no expiration date."
  - "Funding payments pass between longs and shorts to keep the contract price close to the underlying spot price, and the protocol collects no fees on them."
  - "The oracle price is used to compute funding, while the mark price is used for margining, liquidations and unrealized profit and loss."
  - "Leverage magnifies both gains and losses, and a position whose margin is no longer enough to maintain it is liquidated."
  - "Some contract parameters are specific to each contract and are listed in the contract specifications."
revision: 1
rules: [R5, R6, R8, R11, R12, R14]
claims: []
answers:
  - group: "perpetual futures.what_is"
    anchor: what-is-a-perpetual-future
  - group: "perpetual futures.head"
    anchor: what-is-a-perpetual-future
  - group: "perpetual futures.other"
    anchor: margin-and-leverage
  - group: "perpetual futures.how_it_works"
    anchor: funding
  - group: "underlying:bitcoin/perpetual futures.what_is"
    anchor: bitcoin-and-ethereum
  - group: "underlying:bitcoin/perpetual futures.how_it_works"
    anchor: bitcoin-and-ethereum
  - group: "underlying:ethereum/perpetual futures.what_is"
    anchor: bitcoin-and-ethereum
related: []
nativeReviewed: false
---

Perpetual futures, often called perps, are derivative contracts that track the price of an underlying asset and have no expiration date. Instead of expiring, a perpetual contract relies on funding payments between longs and shorts to stay close to the underlying spot price. Leverage magnifies gains and losses alike, and a position whose margin is no longer enough to maintain it is liquidated.

## What a perpetual future is {#what-is-a-perpetual-future}

The Hyperliquid documentation describes its perpetuals as derivatives products without an expiration date ([contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)). Instead of settling on a delivery date, they rely on funding payments to converge to the underlying spot price over time.

Each contract tracks an oracle index of its underlying spot asset rather than the asset itself.

## Longs and shorts {#long-and-short}

A trader holding a long position gains when the contract's price rises and loses when it falls. A trader holding a short position is in the opposite situation: the short position gains when the price falls and loses when it rises.

Longs and shorts are also the sides between which funding passes, as the next section explains.

## Funding payments {#funding}

Because a perpetual contract never expires, it uses funding to stay close to the price of the underlying asset. Funding is paid by either the long side or the short side of the contract to the other side. According to the [Hyperliquid funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), funding is purely peer-to-peer and no fees are collected on the payments, so the protocol takes no cut of funding.

Who pays whom depends on the sign of the funding rate: when the funding rate is positive, longs pay shorts, and when it is negative, shorts pay longs. The premium component of the funding rate reflects the deviation between the contract's price and the oracle price. The funding rate itself is computed by the formula in the documentation.

According to the Hyperliquid documentation, the funding formula gives an 8-hour funding rate. Funding is paid every hour at one eighth of the computed rate, according to the same documentation.

The full formula, including how the premium is computed, is covered in the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding).

## Mark price and oracle price {#mark-and-oracle-prices}

The protocol uses several robust prices, built from order book data and external data, to reduce the risk of market manipulation ([robust price indices](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)).

- **Oracle price.** The oracle price is used to compute funding rates. The robust price indices documentation describes it as a weighted median of spot prices from centralized venues. The contract specifications note that for some contracts the most liquid spot oracle source is Hyperliquid's own spot market.
- **Mark price.** The mark price is, roughly, the median of several inputs: the oracle price adjusted by a moving average of the gap between the order book's mid price and the oracle price; the median of the best bid, best ask and last trade on the order book; and a weighted median of perpetual mid prices from external venues. The mark price is used for margining, liquidations and computing unrealized profit and loss.

## Margin and leverage {#margin-and-leverage}

Opening a position requires margin. According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), the margin required is the position size times the mark price, divided by the leverage. Higher leverage therefore means less margin backs a position of the same size.

Leverage magnifies gains and losses alike: a price move of a given size changes the position's profit or loss by the same amount, but that amount is larger relative to a smaller margin. A move in the trader's favour produces a larger gain relative to the margin, and a move against the trader produces a larger loss relative to the margin.

Leverage is only checked when a position is opened. Afterwards, the documentation says the trader is responsible for monitoring leverage usage to avoid liquidation.

## Liquidation {#liquidation}

A liquidation happens when a trader's positions move against them to the point where the account equity falls below the maintenance margin, that is, when the margin is no longer enough to maintain the position ([liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)). Liquidations use the mark price rather than a single instantaneous order book price.

According to the liquidations documentation, most liquidations are sent directly to the order book. When the account equity drops below the maintenance margin, the protocol first attempts to close the positions through orders sent to the order book, and those orders may close the positions fully or only partially. If the positions are closed entirely or partly so that the maintenance margin requirements are met again, any remaining collateral stays with the trader.

If closing through the order book does not succeed and the account equity falls further, past a threshold below the maintenance margin that the liquidations documentation sets out, a backstop liquidation happens. During a backstop liquidation, the maintenance margin is not returned to the trader.

## Bitcoin and Ethereum perpetuals {#bitcoin-and-ethereum}

The documentation sets out the contract specifications for crypto perpetuals: each is a linear perpetual whose underlying is an oracle index of its spot asset ([contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)).

Some parameters are specific to each contract, and the funding documentation points to the contract specifications for them. The contract specifications list a funding parameter for BTC and ETH separately from all other assets. Check the contract specifications for the parameters of a particular market rather than assuming they match another market's.

The funding documentation states that the funding cap and the funding interval do not depend on the asset.

## Further reading {#further-reading}

- [Funding](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding) in the Hyperliquid documentation, for how the funding rate is calculated.
- [Robust price indices](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices), for the mark price and oracle price.
- [Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) and [Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations).
- [Contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications).
