---
id: crypto-derivatives
locale: en
title: "Crypto derivatives: a beginner's guide"
description: "What crypto derivatives are, how a perpetual contract works with margin, leverage, funding, fees and liquidation, and which risks to understand before trading."
keyPoints:
  - "A perpetual contract is a derivative without an expiration date."
  - "A perpetual contract relies on funding payments between longs and shorts to stay close to the underlying spot price."
  - "Leverage is only checked when a position is opened, and a liquidation happens when the account equity falls below the maintenance margin."
  - "For a bitcoin perpetual, the underlying is an oracle index of the bitcoin spot asset."
revision: 1
rules: [R5, R12]
claims: []
answers:
  - group: "crypto derivatives.what_is"
    anchor: "what-are-crypto-derivatives"
  - group: "crypto derivatives.head"
    anchor: "what-are-crypto-derivatives"
  - group: "crypto derivatives.versus"
    anchor: "perpetuals-futures-and-options"
  - group: "crypto derivatives.risks_safe"
    anchor: "risks-before-trading"
  - group: "crypto derivatives.how_it_works"
    anchor: "how-a-perpetual-contract-works"
  - group: "underlying:bitcoin/crypto derivatives.head"
    anchor: "bitcoin-contracts"
  - group: "underlying:bitcoin/crypto derivatives.other"
    anchor: "bitcoin-contracts"
related: []
nativeReviewed: false
---

This guide explains how a perpetual contract works: a derivative with no expiration date that requires margin to open a position, relies on funding payments to stay close to the underlying spot price, and is liquidated when the account equity falls below the maintenance margin.

## What are crypto derivatives {#what-are-crypto-derivatives}

According to the [contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications), perpetuals are derivatives without an expiration date that rely on funding payments to converge to the underlying spot price over time.

## How a perpetual contract works {#how-a-perpetual-contract-works}

According to the [contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications), a perpetual contract is a linear perpetual. Each contract is a unit of the underlying spot asset, and its underlying is an oracle index of that spot asset.

Opening a position requires margin. The [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) gives the margin required to open a position as the position size times the mark price divided by the leverage.

When a position is opened, a margin mode is selected. Cross margin is the default mode. Isolated margin keeps an asset's collateral constrained to that asset, and liquidations in that asset do not affect other isolated positions or cross positions.

The [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) describes liquidations as first trying to close positions through orders sent to the order book.

## Leverage {#leverage}

Leverage sets how large a position is relative to the margin required to open it. The [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) says leverage is only checked when a position is opened; after that, the trader is responsible for monitoring leverage usage to avoid liquidation.

## Funding {#funding}

Funding keeps the contract price close to the underlying asset's price. According to the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), funding is paid between longs and shorts, it is purely peer-to-peer, and no fees are collected on the payments. Whether longs pay shorts or shorts pay longs depends on whether the funding rate is positive or negative, and the rate is calculated with the formula in that documentation. Funding is paid every hour.

## Maker and taker fees {#maker-and-taker-fees}

According to the [fee documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees), fees are based on a trader's rolling trading volume and are assessed at the end of each day in UTC. Perpetual and spot trading have separate fee schedules, and each fee tier lists a taker rate and a maker rate. The documentation also describes maker rebates, which are paid out continuously on each trade directly to the trading wallet.

The [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) says there is no clearance fee on liquidations.

## Liquidation {#liquidation}

According to the [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations), a liquidation happens when a trader's positions move against them until the account equity falls below the maintenance margin.

The protocol then first attempts to close the positions through orders sent to the order book. If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral stays with the trader.

If closing through the order book does not succeed and the account equity falls further, below a lower threshold, a backstop liquidation takes place. During a backstop liquidation, the maintenance margin is not returned to the trader.

## Perpetuals, futures and options {#perpetuals-futures-and-options}

- **Perpetual contract:** a derivative without an expiration date that relies on funding payments to converge to the underlying spot price ([contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)).

This guide describes perpetual contracts and does not cover the rules of dated futures or options.

## Bitcoin contracts {#bitcoin-contracts}

For a bitcoin perpetual, the underlying is an oracle index of the bitcoin spot asset ([contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)). The contract specifications say there are few contract-specific details, and they list a separate funding impact notional for BTC and ETH. The [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding) says the funding cap and funding interval do not depend on the asset.

## Risks to understand before trading {#risks-before-trading}

- Leverage is only checked when a position is opened; after that, monitoring leverage usage to avoid liquidation is the trader's responsibility ([margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)).
- A liquidation happens when the account equity falls below the maintenance margin. During a backstop liquidation, the maintenance margin is not returned to the trader ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).
- When a cross position is backstop liquidated, the trader's cross positions and cross margin are all transferred to the liquidator ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).
- Liquidations use the mark price, which combines external exchange prices with the order book state. During times of high volatility or on highly leveraged positions, the mark price may be significantly different from the book price ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).
- Once a position is opened, its liquidation price may still not be the actual liquidation price, because of funding payments or, for cross margin positions, changes in unrealized pnl in other positions ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).
- Funding is paid every hour and is added to or subtracted from the balance of contract holders at the funding interval. Whether a position pays or receives funding depends on whether the funding rate is positive or negative ([funding](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)).
