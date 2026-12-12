---
id: index-perpetuals
locale: en
title: Index perpetuals, oracles and builder-deployed markets
description: What the Hyperliquid documentation says about price indices as perp oracle sources, the deployer's role in builder-deployed markets, and how funding, initial margin and liquidation work.
keyPoints:
  - The HIP-3 documentation says that most price indices are not amenable as perp oracle sources.
  - In builder-deployed markets, the deployer is responsible for market definition, including the oracle definition and contract specifications, and for setting oracle prices.
  - Funding keeps the contract price close to the underlying asset's price; one side of the contract pays the other, and no fees are collected on the payments.
  - A liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin.
revision: 1
rules: [R3, R4, R5, R6, R8, R10, R11, R12, R14]
claims: []
answers:
  - group: hyperliquid/index futures.head
    anchor: what-is-an-index-perpetual
related: []
nativeReviewed: false
---

This page looks at perpetual markets and price indices as the Hyperliquid documentation describes them. In builder-deployed markets on Hyperliquid, the deployer of a perp market is responsible for the oracle definition and for setting oracle prices.

## Perpetual contracts and price indices {#what-is-an-index-perpetual}

According to the [Hyperliquid funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), funding is the mechanism used to keep the price of a perpetual contract close to the price of the underlying asset.

On using an index as the price source for a market, the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals) says that most price indices are not amenable as perp oracle sources.

## Deployer responsibilities {#deployer-responsibilities}

The Hyperliquid protocol supports builder-deployed perpetuals (HIP-3). According to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals), the deployer of a perp market is responsible for market definition, including the oracle definition and contract specifications.

## Oracle prices {#oracle-prices}

According to the HIP-3 documentation, the deployer is also responsible for market operation, including setting oracle prices, leverage limits, and settling the market if needed.

The same documentation notes that the oracle is completely general at the protocol level, but that perps make the most mathematical sense when there is a well-defined underlying asset or data feed which is difficult to manipulate and has underlying economic significance. It adds that deployers should consider edge cases carefully before listing markets.

## Settlement {#settlement}

According to the HIP-3 documentation, any quote asset can be used as the collateral asset for a dex.

The deployer may settle an asset. The [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals) says this cancels all orders and settles positions to the current mark price.

## Funding {#funding}

Funding is the mechanism used to keep the contract price close to the underlying asset's price. It is paid by one side of the contract, long or short, to the other side; the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding) describes it as purely peer-to-peer, with no fees collected on the payments. Which side pays is set by the sign of the funding rate, and the rate is computed with the formula in that documentation.

## Leverage {#leverage}

Leverage lets a position be larger than the margin posted for it. According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), the margin required to open a position is the position size times the mark price, divided by the leverage.

## Liquidation {#liquidation}

When there is not enough margin to maintain a position, the position is liquidated. According to the [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations), a liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin.

The same documentation says that the majority of liquidations are sent directly to the order book. If the positions are closed such that the maintenance margin requirements are met, any remaining collateral remains with the trader. The liquidation documentation describes further steps for cases where closing through the order book does not succeed.

## Further reading {#further-reading}

1. [HIP-3 builder-deployed perpetuals](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)
2. [Funding](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)
3. [Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)
4. [Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)
