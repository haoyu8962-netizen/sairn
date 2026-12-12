---
id: liquidation-price
locale: en
title: "How a liquidation price is set: isolated and cross margin"
description: "What a liquidation price is, which inputs move it, and why the same position can have a different liquidation price under isolated and cross margin, explained in words from the protocol documentation."
keyPoints:
  - "A position is liquidated when the account equity falls below the maintenance margin; the liquidation price marks where that happens."
  - "The documented formula combines a price term, the margin available, the position size and the maintenance leverage."
  - "Under isolated margin, only the position's own isolated margin and its notional value count."
  - "Under cross margin, the account value counts, so unrealized pnl in other positions that share the cross margin may change the liquidation price."
  - "This page explains directions in words; it is not a calculator and not trading advice."
revision: 1
rules: [R5, R11, R12, R14]
claims: []
answers:
  - group: liquidation.tool_calculator
    anchor: formula
  - group: underlying:bitcoin/liquidation.head
    anchor: what-it-is
  - group: hyperliquid/liquidation.tool_calculator
    anchor: isolated-vs-cross
  - group: liquidation.how_to_trade
    anchor: what-happens
related: []
nativeReviewed: false
---

A liquidation price is the price at which a position would be liquidated, and liquidations use the mark price. According to the protocol documentation, an isolated position is judged only on its isolated margin and its notional value, while cross positions are judged on the account value, including unrealized pnl, against the maintenance margin times the total open notional position. The documented formula combines a price term, the margin available, the position size and the maintenance leverage, so under cross margin the liquidation price of a position may change with unrealized pnl in other positions that share its cross margin.

## What a liquidation price is {#what-it-is}

The [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) says a liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin. The liquidation price is the price at which that point is reached.

Liquidations use the mark price, which the documentation describes as combining external prices with the state of the order book. The same documentation says that during times of high volatility or on highly leveraged positions, the mark price may be significantly different from the book price.

## Which inputs move the liquidation price {#factors}

The documentation names these inputs:

- **Price term.** The formula starts from `price`. The documentation says the liquidation price shown once a position is opened has the certainty of the entry price, but may still not be the actual liquidation price.
- **Margin available.** This is the margin left after subtracting the maintenance margin required. In the formula, with the other terms held fixed and the margin available positive, more margin available moves the liquidation price further from `price`.
- **Position size.** In the formula, the margin available is divided by the position size. With the margin available positive and held fixed, and the term built from the maintenance leverage held fixed, a larger position moves the liquidation price closer to `price`. The maintenance leverage term can itself change for assets with margin tiers.
- **Maintenance margin requirement.** The maintenance margin required is subtracted when computing the margin available, so a larger requirement leaves less margin available in the formula.
- **Other cross positions and the account value.** For cross margin positions, the margin available starts from the account value, and the documentation says the liquidation price may change because of changes in unrealized pnl in other positions. Which cross positions share margin depends on the account setup.

## The documented formula {#formula}

The [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) gives a precise formula for the liquidation price of a position. In words, its structure is:

- It starts from `price`.
- It moves away from `price` by `margin_available` divided by `position_size`, and divided again by a term built from `l` and `side`.
- `side` sets the direction: it is positive for a long and negative for a short.
- `l` is the reciprocal of `MAINTENANCE_LEVERAGE`. For assets with margin tiers, the documentation says the maintenance leverage depends on the unique margin tier corresponding to the position value at the liquidation price.
- For cross margin, `margin_available` is `account_value` minus `maintenance_margin_required`.
- For isolated margin, `margin_available` is `isolated_margin` minus `maintenance_margin_required`.

The exact formula, with its constants, is on the linked documentation page. The documentation recommends the exact formula for precise monitoring of liquidations.

## Isolated margin {#isolated}

The [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) says isolated margin allows an asset's collateral to be constrained to that asset. Isolated positions are liquidated by the same maintenance margin logic as cross positions, but the only inputs to the computation are the isolated margin and the notional value of the isolated position.

In the formula, the margin available for an isolated position is its isolated margin minus the maintenance margin required. The liquidations documentation says the liquidation price does depend on the leverage set for isolated margin positions, because the amount of isolated margin allocated depends on the initial margin set.

The margining documentation also says isolated positions support adding and removing margin after opening the position, and that isolated positions apply unrealized pnl as additional margin for the open position. It also says some assets are strict isolated, which works like isolated margin except that margin cannot be removed.

## Cross margin {#cross}

The [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) says cross margin is the default margin mode and shares collateral with other cross margin positions. The same documentation describes limits on which cross margin positions share collateral, depending on the account setup; the linked page has the details. Cross positions are liquidated when the account value, including unrealized pnl, is less than the maintenance margin times the total open notional position.

In the formula, the margin available for a cross position is the account value minus the maintenance margin required. The [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) says that for cross margin positions, the liquidation price may change because of funding payments or changes in unrealized pnl in other positions.

The same documentation says the actual liquidation price is independent of the leverage set for cross margin positions; a cross margin position at lower leverage simply uses more collateral.

## Isolated and cross compared {#isolated-vs-cross}

The same position can have different liquidation prices under isolated and cross margin because the formula uses a different margin available:

| | Isolated margin | Cross margin |
|---|---|---|
| Margin available starts from | the position's isolated margin | the account value |
| Leverage set for the position | changes the isolated margin allocated, so it changes the liquidation price | does not change the actual liquidation price |
| Other positions | do not feed into it | unrealized pnl in other positions that share the cross margin may change the liquidation price |

The margining documentation adds that liquidations in an isolated asset do not affect other isolated positions or cross positions, and that cross liquidations or other isolated liquidations do not affect the original isolated position.

## What happens at liquidation {#what-happens}

According to the [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations), when the account equity drops below the maintenance margin, the protocol first tries to close the positions with orders sent to the order book, and the positions may be fully or partially closed. If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral remains with the trader.

If the account equity drops below a fraction of the maintenance margin set in the documentation, and liquidation through the book has not succeeded, the documentation describes a backstop liquidation:

- When a cross position is backstop liquidated, the trader's cross positions and cross margin are all transferred to the liquidator. If the trader has no isolated positions, the trader ends up with zero account equity.
- When an isolated position is backstop liquidated, that isolated position and its isolated margin are transferred to the liquidator, and the trader's cross margin and positions are untouched.

During a backstop liquidation, the maintenance margin is not returned to the trader.

## About this page {#about}

This page explains in words which way each input moves the liquidation price, based on the linked protocol documentation. It is not a calculator and is not trading advice.

## Common questions {#faq}

**Why do liquidation prices from different places not match?**
The liquidations documentation says the estimate shown when entering a trade may be inaccurate because liquidity on the book changes. After a position is opened, the liquidation price shown may still differ from the actual liquidation price because of funding payments, or, for cross margin positions, changes in unrealized pnl in other positions. Liquidations use the mark price, which may differ from the book price. When there is insufficient margin for the trade, the documentation says the estimate assumes the account is topped up to the initial margin requirement.

**How does adding margin or changing the position change the liquidation price?**
In the formula, with the other terms held fixed and the margin available positive, more margin available moves the liquidation price further from `price`. With the margin available positive and held fixed, and the maintenance leverage term held fixed, a larger position size moves it closer. The margining documentation lists partially or fully closing the position and adding margin to an isolated position among possible actions on positions with negative unrealized pnl. For a cross position, the margin available follows the account value.
