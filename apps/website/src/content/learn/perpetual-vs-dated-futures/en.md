---
id: perpetual-vs-dated-futures
locale: en
title: "Perpetual contracts vs dated futures: what is the difference?"
description: "A perpetual contract has no expiration date and relies on funding payments to converge to the underlying spot price over time."
keyPoints:
  - "A perpetual contract has no expiration date and relies on funding payments to stay close to the underlying spot price."
  - "Funding is paid between longs and shorts, and no fees are collected on the payments."
  - "Leverage magnifies both gains and losses."
  - "Falling below the maintenance margin can lead to liquidation."
revision: 1
rules: [R5, R6, R8, R11, R12, R14]
claims: []
answers:
  - group: "perpetual futures.versus"
    anchor: perpetual-contracts
related: []
nativeReviewed: false
---

A perpetual contract has no expiration date and instead relies on funding payments to converge to the underlying spot price over time ([contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)).

## Perpetual contracts {#perpetual-contracts}

Perpetual contracts are derivatives without an expiration date ([contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)). The contract specifications list delivery and expiration as not applicable.

Instead, perpetual contracts rely on funding payments to converge to the underlying spot price over time.

## Funding {#funding}

Funding is the mechanism used to keep the price of a perpetual contract close to the underlying asset's price ([funding](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)). Funding is paid between longs and shorts; it is purely peer-to-peer, and no fees are collected on the payments.

Which side pays is set by the sign of the funding rate, and the rate is calculated with the formula in the documentation.

According to the Hyperliquid documentation, the funding formula gives an 8-hour funding rate. Funding is paid every hour at one eighth of the computed rate, according to the same documentation.

## Margin and leverage {#margin-and-leverage}

A perpetual position is backed by margin. The margin required to open a position is the position size times the mark price, divided by the leverage set for the position ([margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)). Higher leverage lets less margin back the same position, which magnifies both gains and losses relative to the margin posted.

After a position is opened, the trader is responsible for monitoring leverage usage to avoid liquidation.

## Liquidation {#liquidation}

A liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)). The positions are first attempted to be closed through orders sent to the order book. If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral remains with the trader.

If the account equity drops below a threshold that the documentation sets as a fraction of the maintenance margin, without successful liquidation through the order book, a backstop liquidation happens. During a backstop liquidation, the maintenance margin is not returned to the trader.

Liquidations use the mark price, which combines external CEX prices with the order book state.

## Choosing between them {#choosing-between-them}

The protocol documentation used for this page describes the perpetual side of the comparison: a perpetual contract has no expiration date and relies on funding payments to converge to the underlying spot price over time ([contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)). Neither type is ranked above the other on this page.
