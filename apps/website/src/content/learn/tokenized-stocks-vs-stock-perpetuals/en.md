---
id: tokenized-stocks-vs-stock-perpetuals
locale: en
title: "Tokenized stocks vs stock perpetuals"
description: "What the Hyperliquid documentation says about perpetual contracts and builder-deployed (HIP-3) markets, and which risks come with them."
keyPoints:
  - "The Hyperliquid documentation cited here covers perpetual contracts, not tokenized stocks."
  - "On a HIP-3 perp dex, any quote asset can be used as the collateral asset."
  - "Funding is used to keep the contract price close to the underlying asset's price and passes between longs and shorts, with no fees collected on the payments."
  - "The general liquidations documentation describes a liquidation as occurring when account equity falls below the maintenance margin."
  - "On a builder-deployed market, the deployer defines the oracle and sets the oracle prices."
revision: 1
rules: [R2, R4, R5, R6, R8, R11, R12, R14]
claims: []
answers:
  - group: tokenized stocks.what_is
    anchor: what-is-a-tokenized-stock
  - group: tokenized stocks.head
    anchor: what-is-a-stock-perpetual
  - group: tokenized stocks.versus
    anchor: what-is-a-stock-perpetual
  - group: hyperliquid/tokenized stocks.head
    anchor: which-kind-on-hyperliquid
  - group: tokenized stocks.how_it_works
    anchor: how-stock-perpetuals-work
  - group: hyperliquid/tokenized stocks.other
    anchor: which-kind-on-hyperliquid
  - group: tokenized stocks.risks_safe
    anchor: risks
related: []
nativeReviewed: false
---

This article summarizes what the Hyperliquid documentation says about perpetual contracts and builder-deployed (HIP-3) markets, and which risks it describes. The cited documentation covers margin, funding and liquidation.

## What a tokenized stock is {#what-is-a-tokenized-stock}

The Hyperliquid documentation cited in this article does not describe tokenized stocks. This article therefore does not explain what a tokenized stock entitles its holder to.

## What a stock perpetual is {#what-is-a-stock-perpetual}

The Hyperliquid documentation cited in this article does not define a stock perpetual. According to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals), the oracle is completely general at the protocol level, and perps make the most mathematical sense when there is a well-defined underlying asset or data feed that is difficult to manipulate and has underlying economic significance. On a HIP-3 perp dex, [any quote asset can be used as the collateral asset for a dex](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals). This contract is not a share and gives no ownership of the company.

## How a builder-deployed perpetual works {#how-stock-perpetuals-work}

On a builder-deployed market, the deployer is responsible for [market definition, including the oracle definition and contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals). The deployer is also responsible for market operation, including setting oracle prices, leverage limits, and settling the market if needed.

When a deployer settles an asset using the haltTrading action, the [documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals) says positions are settled to the current mark price.

## Funding {#funding}

The Hyperliquid documentation describes [funding](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding) as a mechanism used to keep the contract's price close to the underlying asset's price. Funding is paid by one side of the contract to the other side: whether longs pay shorts or shorts pay longs is determined by the sign of the funding rate, which is calculated with the formula in the documentation. Funding is purely peer-to-peer, and no fees are collected on the payments. For HIP-3 perps, the documentation says a more responsive premium formula is used.

## Margin and leverage {#margin-and-leverage}

According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), the margin required to open a position is the position size times the mark price divided by the leverage set. Under this formula, for a given position size and mark price, a higher leverage setting means a lower margin required to open the position. On a builder-deployed market, the deployer sets the leverage limits.

After a position is opened, the documentation says the user is responsible for monitoring leverage usage to avoid liquidation.

## Liquidation {#liquidation}

The general [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) describes a liquidation as occurring when the account equity falls below the maintenance margin.

In that description, the positions are first attempted to be closed by orders sent to the order book, and they may be fully or partially closed. If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral remains with the trader.

Liquidation through the order book may not succeed. The same documentation says that if liquidation through the order book is not successful and the account equity drops below a threshold that the documentation defines as a fraction of the maintenance margin, a backstop liquidation happens, and that during backstop liquidation, the maintenance margin is not returned to the user.

## Risks to understand {#risks}

1. **Reference price source.** On a builder-deployed market, the deployer defines the oracle and sets the oracle prices.
2. **Leverage.** On a builder-deployed market, the deployer sets the leverage limits. After a position is opened, the margining documentation says the user is responsible for monitoring leverage usage to avoid liquidation.
3. **Liquidation.** The general [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) describes a liquidation as occurring when the account equity falls below the maintenance margin. The same documentation notes that during times of high volatility or on highly leveraged positions, the mark price may be significantly different from the order book price.

## Builder-deployed perpetuals on Hyperliquid {#which-kind-on-hyperliquid}

Under HIP-3, [the Hyperliquid protocol supports permissionless builder-deployed perps](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals). HIP-3 inherits the HyperCore stack, including its margining and order books.
