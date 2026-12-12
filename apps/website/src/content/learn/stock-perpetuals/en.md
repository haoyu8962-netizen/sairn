---
id: stock-perpetuals
locale: en
title: "Stock perpetuals: who deploys HIP-3 markets and how funding, leverage and liquidation apply"
description: "How stock perpetuals work: the contract and the company, who deploys HIP-3 markets, where oracle prices come from, and how funding, leverage and liquidation apply."
keyPoints:
  - "The Hyperliquid protocol supports permissionless builder-deployed perps under HIP-3."
  - "In a HIP-3 market, the deployer defines the oracle and is responsible for setting oracle prices."
  - "Funding keeps the contract price close to the underlying price, and longs and shorts pay each other with no fees collected on the payments."
  - "Leverage magnifies both gains and losses, and positions are liquidated when account equity falls below the maintenance margin."
revision: 1
rules: [R1, R2, R4, R5, R6, R8, R10, R11, R12, R14]
claims: []
answers:
  - group: "hyperliquid/stock perpetuals.head"
    anchor: what-is-a-stock-perpetual
  - group: "stock perpetuals.other"
    anchor: who-deploys
  - group: "stock perpetuals.what_is"
    anchor: what-is-a-stock-perpetual
  - group: "stock perpetuals.head"
    anchor: what-is-a-stock-perpetual
  - group: "hyperliquid/stock perpetuals.what_is"
    anchor: what-is-a-stock-perpetual
  - group: "hyperliquid/stock perpetuals.other"
    anchor: who-deploys
related: []
nativeReviewed: false
---

This article covers perpetual contracts in HIP-3 markets: who deploys them, where oracle prices come from, and how funding, leverage and liquidation apply.

## What a stock perpetual is {#what-is-a-stock-perpetual}

Under HIP-3, a Hyperliquid improvement proposal, the protocol supports [permissionless builder-deployed perps](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals), and the deployer of a perp market is responsible for its market definition.

## The contract is not a share {#not-a-share}

This contract is not a share and gives no ownership of the company. On a HIP-3 dex, [any quote asset can be used as the collateral asset for a dex](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals). If a HIP-3 deployer settles an asset, [positions are settled to the current mark price](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals).

## Who deploys HIP-3 markets {#who-deploys}

According to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals), the deployer of a perp market is responsible for:

1. Market definition, including the oracle definition and contract specifications.
2. Market operation, including setting oracle prices, leverage limits, and settling the market if needed.

{{value:brand.name}} does not review, select or endorse any HIP-3 market.

Every HIP-3 market shows the deployer's full name.

## Where oracle prices come from {#reference-price}

In a HIP-3 market, the deployer defines the oracle and is responsible for [setting oracle prices](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals).

## Funding {#funding}

[Funding](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding) keeps the contract price close to the underlying asset's price. Longs and shorts pay each other, and no fees are collected on the payments. Which side pays is set by whether the funding rate is positive or negative, and the rate follows the formula in the funding documentation.

## Leverage {#leverage}

In a HIP-3 market, the deployer is responsible for setting leverage limits as part of market operation. According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), the margin required to open a position is the position size times the mark price, divided by the leverage. Leverage magnifies both gains and losses: with less margin behind the same position size, a given price move is a larger gain or a larger loss relative to that margin. After a position is opened, the trader is responsible for monitoring the leverage usage to avoid liquidation.

## Liquidation {#liquidation}

When a trader's positions move against them to the point where the account equity falls below the maintenance margin, the positions are liquidated ([Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)). The protocol first attempts to close them with orders sent to the order book. If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral remains with the trader.
