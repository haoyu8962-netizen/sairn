---
id: what-is-a-perp-dex
locale: en
title: "What is a perp DEX?"
description: "A plain-language introduction to perp DEXs: what they trade, how margin, liquidation and funding work, and how they differ from a spot decentralized exchange."
keyPoints:
  - "A perp DEX is a venue for trading perpetual contracts, whose price is kept close to the underlying asset's price by a funding mechanism."
  - "Opening a position requires margin, and a liquidation event occurs when the account equity falls below the maintenance margin."
  - "Funding is paid between longs and shorts to keep the contract price close to the reference price, and the sign of the funding rate decides which side pays."
revision: 1
rules: [R5, R6, R8, R9, R11, R12, R14]
claims: []
answers:
  - group: "perp dex.what_is"
    anchor: what-is-a-perp-dex
  - group: "perp dex.head"
    anchor: what-is-a-perp-dex
  - group: "perp dex/decentralized exchange.versus"
    anchor: perp-dex-vs-dex
  - group: "perp dex.how_it_works"
    anchor: how-it-works
related:
  - learn/funding-rates
nativeReviewed: false
---

A perp DEX is a trading venue for perpetual contracts. Trading these contracts involves margin, liquidation and funding payments.

## What a perp DEX is {#what-is-a-perp-dex}

A perp DEX is a venue for trading perpetual contracts.

The price of a perpetual contract is kept close to the price of the underlying asset by a funding mechanism, described in the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding).

## Perp DEX versus a spot decentralized exchange {#perp-dex-vs-dex}

A perp DEX is built around perpetual contracts, which have these features:

1. Funding keeps a perpetual contract's price close to the underlying asset's price ([funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)).
2. Opening a position requires margin ([margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)), and a liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin ([liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).
3. Funding is added to or subtracted from the balance of contract holders at each funding interval ([funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)).

## Margin and leverage {#margin-and-leverage}

Opening a position requires margin. According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), the margin required to open a position is the position size times the mark price, divided by the leverage. The highest leverage a user can set depends on the asset.

When a position is opened, a margin mode is selected. Isolated margin keeps an asset's collateral constrained to that asset.

Leverage is only checked when a position is opened. After that, the margining documentation says the user is responsible for monitoring leverage usage to avoid liquidation.

## Liquidation {#liquidation}

According to the [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations), a liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin.

When that happens, the protocol first attempts to close the positions through orders sent to the order book. If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral stays with the trader.

If liquidation through the order book does not succeed and the account equity drops below a lower threshold defined in the liquidations documentation, a backstop liquidation happens. During a backstop liquidation, the maintenance margin is not returned to the user.

Liquidations use the mark price, which combines external exchange prices with the order book state. During times of high volatility or on highly leveraged positions, the mark price may be significantly different from the order book price.

## Funding payments {#funding}

Funding is a mechanism used to keep the price of a perpetual contract close to the price of the underlying asset ([funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)). Payments are made by one side of the contract, long or short, to the other side. Funding is purely peer-to-peer, and the documentation states that no fees are collected on the payments.

Which side pays is determined by the sign of the funding rate, and the rate is computed with the formula in the documentation. When the funding rate is positive, longs pay shorts. When the funding rate is negative, shorts pay longs.

According to the [Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), the funding formula gives an 8-hour funding rate. Funding is paid every hour at one eighth of the computed rate, according to the same documentation.

## How trading on a perp DEX works {#how-it-works}

Margin requirements for opening a position are described in the margin section, and liquidation is described in the liquidation section.

The [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) lists partially or fully closing a position among the possible actions for positions with negative unrealized PnL.

## Further reading {#further-reading}

The primary sources for this page are the [funding](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), [margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) and [liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) pages of the Hyperliquid documentation.
