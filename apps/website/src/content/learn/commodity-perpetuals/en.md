---
id: commodity-perpetuals
locale: en
title: "Commodity perpetuals: oracles, funding and liquidation"
description: "How builder-deployed perpetual markets define their oracles, and what funding, leverage and liquidation mean for a position."
keyPoints:
  - "Under HIP-3, the deployer of a perp market is responsible for the market definition, including the oracle definition and contract specifications."
  - "For a builder-deployed perp market under HIP-3, the market's deployer defines its oracle and sets its oracle prices."
  - "Funding moves between longs and shorts to keep the contract price close to the underlying asset's price, and no fees are collected on the payments."
  - "Leverage determines the margin required to open a position, and liquidation depends on maintenance margin rules that work differently for isolated positions."
revision: 1
rules: [R4, R5, R6, R8, R10, R11, R12, R14]
claims: []
answers:
  - group: "underlying:gold/gold futures crypto.head"
    anchor: what-is
  - group: "underlying:gold/gold futures crypto.what_is"
    anchor: what-is
  - group: "underlying:crude oil/oil futures crypto.head"
    anchor: what-is
  - group: "underlying:brent/oil futures crypto.head"
    anchor: what-is
  - group: "underlying:crude oil/crypto derivatives.other"
    anchor: leverage
  - group: "underlying:gold/crypto derivatives.head"
    anchor: cash-settled
  - group: "hyperliquid/commodity and fx perps.head"
    anchor: deployer-markets
related: []
nativeReviewed: false
---

This guide explains how perpetual contracts that track an underlying asset or data feed are defined, funded and liquidated. For a builder-deployed perp market under HIP-3, the market's deployer defines its oracle and sets its oracle prices.

## What a commodity perpetual is {#what-is}

The deployer of a perp market is responsible for the market definition, including the oracle definition and the contract specifications, according to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals).

The same documentation says perps make the most mathematical sense when there is a well-defined underlying asset or data feed which is difficult to manipulate and has underlying economic significance.

## Collateral and settlement {#cash-settled}

Any quote asset can be used as the collateral asset for a perp dex, according to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals).

Funding is added to or subtracted from the balance of contract holders, according to the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding). If a deployer settles an asset, all orders are cancelled and positions are settled to the current mark price, according to the HIP-3 documentation.

## Markets launched by deployers {#deployer-markets}

The Hyperliquid protocol supports permissionless builder-deployed perps under HIP-3. A market's deployer is responsible for market operation, including setting oracle prices, leverage limits, and settling the market if needed, according to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals).

HIP-3 markets inherit the HyperCore stack, including its margining and order books.

## Where the price comes from {#price-source}

The HIP-3 documentation places both the oracle definition and the setting of oracle prices with the market's deployer.

Liquidations use the mark price, which combines external CEX prices with the protocol's order book state, according to the [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations). When a deployer settles an asset, positions are settled to the current mark price.

## Funding {#funding}

Funding is a mechanism that keeps the contract price close to the underlying asset's price. It is paid by either the long side or the short side of the contract to the opposite side; funding is purely peer-to-peer and no fees are collected on the payments, according to the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding). Which side pays is set by whether the funding rate is positive or negative, and the rate is calculated with the formula in that documentation, which uses a more responsive premium formula for HIP-3 perps.

## Margin and leverage {#leverage}

According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), the margin required to open a position is the position size times the mark price, divided by the leverage set. A higher leverage setting therefore means less margin is required to open a position of the same size at the same mark price.

Leverage is only checked when a position is opened. After that, the holder of the position is responsible for monitoring the leverage usage to avoid liquidation.

## Liquidation {#liquidation}

According to the [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations), a liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin. For an isolated position, the margining documentation says the same maintenance margin logic applies, but the only inputs to the computation are the isolated margin and the notional value of that isolated position.

The majority of liquidations are sent directly to the order book. If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral stays with the trader.

## Further reading {#further-reading}

- [HIP-3: Builder-deployed perpetuals](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)
- [Funding](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)
- [Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)
- [Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)
