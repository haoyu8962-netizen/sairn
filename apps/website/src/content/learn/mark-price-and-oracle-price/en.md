---
id: mark-price-and-oracle-price
locale: en
title: Mark price and oracle price
description: What the oracle price and the mark price are on a perpetual contract, what each one is used for, and why they can differ from each other and from the order book.
keyPoints:
  - The oracle price is a weighted median of external exchange spot prices computed by validators, and it is used to compute funding.
  - The mark price is a median of several prices, including an oracle-based estimate, a median of Hyperliquid's best bid, best ask and last trade, and a weighted median of external perpetual mid prices.
  - The mark price is used for margining, liquidations and unrealized pnl.
  - On HIP-3 markets the deployer defines the oracle and sets oracle prices.
revision: 1
rules:
  - R4
claims: []
answers:
  - group: oracle price.what_is
    anchor: what-is-oracle-price
  - group: oracle price.head
    anchor: what-is-oracle-price
  - group: hyperliquid/oracle price.head
    anchor: what-is-oracle-price
  - group: oracle price.other
    anchor: oracle-price-uses
  - group: mark price.what_is
    anchor: what-is-mark-price
  - group: mark price.head
    anchor: what-is-mark-price
  - group: hyperliquid/mark price.head
    anchor: what-is-mark-price
  - group: mark price.price_market_data
    anchor: what-is-mark-price
  - group: hyperliquid/mark price.other
    anchor: mark-price-uses
  - group: mark price.versus
    anchor: mark-oracle-last-trade
  - group: oracle price.risks_safe
    anchor: oracle-price-risks
related: []
nativeReviewed: false
---

The oracle price is a price that validators compute from external centralized exchange spot prices, and the Hyperliquid documentation says it is used to compute funding rates. The mark price is a median of several prices, including an oracle-based estimate, a median of Hyperliquid's best bid, best ask and last trade, and a weighted median of external perpetual mid prices, and it is used for margining, liquidations and unrealized pnl. On HIP-3 markets, the deployer defines the oracle and sets the oracle prices.

## What the oracle price is {#what-is-oracle-price}

According to the [Hyperliquid documentation on robust price indices](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices), the protocol uses several robust prices based on order book and external data to minimize the risk of market manipulation. The oracle price is among them.

The [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding) says the oracle prices are computed by each validator as the weighted median of centralized exchange spot prices for each asset, with weights depending on the liquidity of each exchange. The robust price indices page describes this weighted median as robust because it does not depend on Hyperliquid's own market data at all.

Validators publish new oracle prices periodically.

## What the oracle price is used for {#oracle-price-uses}

According to the [Hyperliquid documentation on robust price indices](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices), the oracle price is used to compute funding rates. Funding is a periodic payment exchanged between longs and shorts, and the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding) says funding rates are designed to prevent large price disparities between the perpetual contract and the underlying asset. The premium component of funding fluctuates with the difference between the perpetual contract's price and the underlying spot oracle price. Whether longs pay shorts or shorts pay longs is set by the sign of the funding rate, which is computed with the formula in the funding documentation.

The premium is sampled every 5 seconds, according to the Hyperliquid documentation.

For the payment itself, the funding documentation gives position size multiplied by oracle price multiplied by funding rate at the end of the interval. It notes that the spot oracle price, not the mark price, is used to convert position size into notional value.

## What the mark price is made of {#what-is-mark-price}

The [robust price indices documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices) defines the mark price as the median of a list of prices. The usual inputs are:

- The oracle price plus an exponential moving average of the difference between Hyperliquid's mid price and the oracle price.
- The median of the best bid, the best ask and the last trade on Hyperliquid.
- A weighted median of perpetual mid prices from several external centralized exchanges.

If one of these inputs does not exist while the others do, the documentation adds a further input to the median: an exponential moving average of the median of the best bid, the best ask and the last trade on Hyperliquid.

The documentation describes the mark price as an unbiased and robust estimate of the fair perpetual price. The mark price is updated whenever validators publish new oracle prices, so the mark price and the oracle price update together.

## What the mark price is used for {#mark-price-uses}

According to the [robust price indices documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices), the mark price is used for margining, liquidations and computing unrealized pnl.

- **Margining:** the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) gives the margin required to open a position as position size multiplied by mark price, divided by the leverage set for the position.
- **Liquidations:** the [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) says liquidations use the mark price, which combines external centralized exchange prices with Hyperliquid's book state, and that this makes liquidations more robust than using a single instantaneous book price.
- **Unrealized pnl:** unrealized pnl is computed from the mark price.
- **Settlement of HIP-3 assets:** the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals) says that when a deployer settles an asset, positions are settled to the current mark price.

## Mark price, oracle price, last trade and book price {#mark-oracle-last-trade}

| Price | What it is, per the documentation | What it is used for |
| --- | --- | --- |
| Oracle price | Weighted median of external centralized exchange spot prices, computed by validators | Computing funding rates and converting position size to notional value for the funding payment |
| Mark price | Median of several prices, including an oracle-based estimate, the median of Hyperliquid's best bid, best ask and last trade, and a weighted median of external perpetual mid prices, with a further moving-average input when one of those is missing | Margining, liquidations, unrealized pnl |
| Last trade | The most recent trade on Hyperliquid | A value inside the median of best bid, best ask and last trade that feeds the mark price |
| Book price | The price on Hyperliquid's order book | Not a single mark price input; the liquidation documentation contrasts it with the mark price |

The oracle price and the mark price are both listed in the documentation as robust price indices. The last trade is not used on its own: it enters the mark price through the median of best bid, best ask and last trade, and, when the further input is added, through a moving average of that same median.

## Why the prices can differ {#why-prices-differ}

The oracle price does not depend on Hyperliquid's market data at all, while the mark price also takes in Hyperliquid's own market data, such as the median of Hyperliquid's best bid, best ask and last trade, as well as a weighted median of external perpetual mid prices.

The [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) says that during times of high volatility or on highly leveraged positions, the mark price may be significantly different from the book price.

Funding is the mechanism the documentation describes for pulling the contract back toward the underlying: the [funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding) says that when the funding rate is high, it can incentivize traders to take the opposite position and help bring the contract's price closer to the spot price of the underlying asset.

## Prices on deployer markets and during market closures {#deployer-market-prices}

On HIP-3 markets, the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals) makes the deployer of a perp market responsible for market definition, including the oracle definition and contract specifications, and for market operation, including setting oracle prices and settling the market if needed.

The documentation cited on this page does not describe a separate price source for periods when the underlying market is closed. What it does say is that on a HIP-3 market, setting the oracle prices is part of the deployer's market operation.

## Oracle price risks to keep in mind {#oracle-price-risks}

- **Robustness by design:** the documentation says the protocol uses robust prices based on order book and external data to minimize the risk of market manipulation, and that the oracle price is robust because it does not depend on Hyperliquid's market data.
- **Choice of oracle on HIP-3 markets:** the HIP-3 documentation says the oracle is completely general at the protocol level, and that perps make the most mathematical sense when there is a well-defined underlying asset or data feed which is difficult to manipulate and has underlying economic significance. It also says most price indices are not amenable as perp oracle sources.
- **Deployer accountability:** the HIP-3 documentation says deployers should consider edge cases carefully before listing markets, as they are subject to slashing for all listed markets on their DEX.
- **Mark price versus book price:** the mark price may be significantly different from the book price during times of high volatility or on highly leveraged positions, and the liquidation documentation recommends using the exact formula for precise monitoring of liquidations.
- **Funding uses the oracle price:** the funding payment converts position size into notional value with the spot oracle price, not the mark price.

## Liquidation in brief {#liquidation}

According to the [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations), a liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin. The documentation describes liquidations being sent first to the order book as orders sent to the order book, and the positions may be fully or partially closed. If they are closed far enough that the maintenance margin requirements are met, any remaining collateral stays with the trader.

The same documentation says liquidations use the mark price, not a single instantaneous book price.
