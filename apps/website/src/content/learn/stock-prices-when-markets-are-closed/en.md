---
id: stock-prices-when-markets-are-closed
locale: en
title: Who sets the price of a stock-referenced perpetual, and what the documentation says about stock market closures
description: Who defines the oracle of a builder-deployed perpetual that references a stock, what the HIP-3 documentation does and does not say about stock market closures, and how mark price, margin and liquidation work.
keyPoints:
  - The deployer of a builder-deployed perpetual market defines its oracle and is responsible for setting its oracle prices.
  - The HIP-3 documentation does not describe a specific method for pricing a market while its underlying stock market is closed.
  - Margining and liquidation use the mark price, and a liquidation event occurs when account equity falls below the maintenance margin; positions may then be fully or partially closed.
  - This contract is not a share and gives no ownership of the company.
revision: 1
rules: [R4, R2, R5, R10, R11, R12, R14]
claims: []
answers:
  - group: 24/7 stock trading.head
    anchor: prices-while-the-stock-market-is-closed
  - group: 24/7 stock trading.other
    anchor: mark-price-margin-and-liquidation
  - group: hyperliquid/24/7 stock trading.other
    anchor: who-sets-the-price
related: []
nativeReviewed: false
---

A stock-referenced perpetual on a builder-deployed market uses an oracle that the market's deployer defines, and setting its oracle prices is part of the deployer's market operation. The HIP-3 documentation does not describe a specific method for pricing such a market while its underlying stock market is closed. Margining and liquidations use the mark price.

## What the contract tracks {#what-the-contract-tracks}

A stock-referenced perpetual on a builder-deployed market is a perp contract whose oracle is defined by the market's deployer. This contract is not a share and gives no ownership of the company. The deployer is responsible for the market definition, including the oracle definition and contract specifications ([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)).

Positions are held against the collateral asset of the deployer's dex, and any quote asset can be used as the collateral asset for a dex ([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)). When the deployer settles an asset, positions are settled to the current mark price ([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)).

## Who sets the price {#who-sets-the-price}

The Hyperliquid protocol supports permissionless builder-deployed perps under HIP-3, a Hyperliquid improvement proposal ([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)). The deployer of a perp market is responsible for:

1. Market definition, including the oracle definition and contract specifications.
2. Market operation, including setting oracle prices, leverage limits, and settling the market if needed.

HIP-3 markets inherit the HyperCore stack, including its margining and order books ([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)).

The oracle is completely general at the protocol level. The HIP-3 documentation says perps make the most mathematical sense when there is a well-defined underlying asset or data feed which is difficult to manipulate and has underlying economic significance ([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)). The same documentation says deployers should consider edge cases carefully before listing markets, as they are subject to slashing for all listed markets on their DEX.

## What the documentation says about stock market closures {#prices-while-the-stock-market-is-closed}

Setting oracle prices is part of the deployer's market operation, and the oracle definition belongs to the deployer's market definition ([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)). The HIP-3 documentation does not describe a specific method for pricing a market while its underlying stock market is closed.

## Mark price, margin and liquidation {#mark-price-margin-and-liquidation}

Mark price is used for margining and liquidations, and for computing unrealized pnl ([robust price indices](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)). Liquidations use the mark price ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).

The margin required to open a position is the position size times the mark price, divided by the leverage ([margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)).

A liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)). In the general case, the positions are then first sent to the order book as orders for the full size of the position, and may be fully or partially closed. For liquidatable positions above a size threshold set in the liquidations documentation, only part of the position is first sent to the order book; after a partial liquidation, a cooldown period follows during which the liquidation orders sent to the order book for that user are for the entire position ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)). If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral remains with the trader.

## Risks to keep in mind {#risks-while-the-stock-market-is-closed}

1. The HIP-3 documentation does not describe how a market's oracle is priced while its underlying stock market is closed. If positions move against a trader to the point where the account equity falls below the maintenance margin, a liquidation event occurs, and the positions may be fully or partially closed ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).
2. During times of high volatility or on highly leveraged positions, mark price may be significantly different from book price ([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).
3. The deployer may settle an asset using the haltTrading action, which cancels all orders and settles positions to the current mark price; the same action can be used to resume trading ([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)).
