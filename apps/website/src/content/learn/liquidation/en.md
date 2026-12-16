---
id: liquidation
locale: en
title: "What liquidation is and when it happens"
description: "How liquidation works on the Hyperliquid protocol: what triggers it, how positions are closed on the order book, the backstop mechanism, and what a trader can lose."
keyPoints:
  - "Liquidation happens when the equity counted for a position falls below the maintenance margin requirement: account value for cross positions, isolated margin for isolated positions."
  - "The protocol first tries to close liquidatable positions with orders sent to the order book. If the positions are closed such that the maintenance margin requirements are met, any remaining collateral stays with the trader."
  - "If account equity falls below a lower fraction of the maintenance margin without successful liquidation through the book, a backstop liquidation transfers positions and margin to the liquidator."
  - "In a backstop liquidation the maintenance margin is not returned, so a trader can lose all the margin behind the liquidated positions."
  - "After a position is opened, its liquidation price may still not be the actual liquidation price due to funding payments or, for cross margin positions, changes in unrealized pnl in other positions."
revision: 1
rules: [R5, R6]
claims: []
answers:
  - group: liquidation.what_is
    anchor: what-is-liquidation
  - group: liquidation.head
    anchor: what-is-liquidation
  - group: underlying:bitcoin/liquidation.what_is
    anchor: when-liquidation-happens
  - group: liquidation.how_it_works
    anchor: how-liquidation-works
  - group: hyperliquid/liquidation.head
    anchor: how-liquidation-works
  - group: hyperliquid/liquidation.how_it_works
    anchor: backstop-liquidation
  - group: liquidation.token_investment
    anchor: after-liquidation
  - group: liquidation.other
    anchor: liquidation-figures
  - group: liquidation.risks_safe
    anchor: reducing-risk
related: []
nativeReviewed: false
---

Liquidation is how the protocol handles positions whose equity is no longer enough to meet the maintenance margin requirement. On Hyperliquid, the protocol first tries to close those positions with orders sent to the order book. If the account equity falls further, below a lower fraction of the maintenance margin, without successful liquidation through the book, a backstop liquidation happens. A trader can lose all the margin behind the liquidated positions.

## What liquidation is {#what-is-liquidation}

According to the [Hyperliquid liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations), a liquidation event occurs when a trader's positions move against them to the point where the account equity falls below the maintenance margin. How the equity is counted depends on the margin mode, and what happens next depends on whether the positions can be closed through the order book; the sections below describe each case.

## When liquidation happens {#when-liquidation-happens}

The trigger depends on the margin mode of the position, as described in the [Hyperliquid margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining):

- Cross positions are liquidated when the account value, including unrealized pnl, is less than the maintenance margin times the total open notional position.
- Isolated positions follow the maintenance margin logic as well, but the only inputs to the computation are the isolated margin and the notional value of the isolated position.

The maintenance margin requirement differs depending on the asset.

Liquidations use the mark price, which combines external exchange prices with the order book state on Hyperliquid. During times of high volatility or on highly leveraged positions, the mark price may be significantly different from the book price.

## How to read a liquidation price {#liquidation-price}

The liquidation price estimates described in the [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) may differ from the actual liquidation price:

- Before a trade is entered, the estimated liquidation price may be inaccurate compared to the position's estimated liquidation price, due to changing liquidity on the book.
- After a position is opened, the estimate has the certainty of the entry price, but may still not be the actual liquidation price due to funding payments or, for cross margin positions, changes in unrealized pnl in other positions.

The documentation also gives an exact formula for the liquidation price and recommends using it for precise monitoring of liquidations.

## Cross margin and isolated margin {#cross-and-isolated}

According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), cross margin is the default margin mode and lets cross margin positions share collateral; which cross positions share collateral depends on the account's abstraction mode, as described in that documentation. Isolated margin constrains an asset's collateral to that asset. Liquidations in an isolated position do not affect other isolated positions or cross positions, and cross liquidations or other isolated liquidations do not affect that isolated position.

Leverage affects the liquidation price differently for cross margin and isolated margin positions:

- For cross margin positions, the actual liquidation price is independent of the leverage set. A cross margin position at lower leverage simply uses more collateral.
- For isolated margin positions, the liquidation price does depend on the leverage set, because the amount of isolated margin allocated depends on the initial margin set.

## How liquidation works on the order book {#how-liquidation-works}

When the account equity drops below the maintenance margin, the protocol first attempts to close the positions with orders sent to the order book, and the positions may be fully or partially closed, as described in the [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations). If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral remains with the trader.

For liquidatable positions above a size threshold set in the documentation, the order sent to the book covers part of the position rather than all of it, unless the user is in the cooldown period described next. After a block in which any position of a user is partially liquidated, a cooldown period follows, during which the liquidation orders for that user cover the entire position.

## When the order book is not enough: backstop liquidation {#backstop-liquidation}

If the account equity falls further, below a lower fraction of the maintenance margin, without successful liquidation through the book, a backstop liquidation happens. In a backstop liquidation, the protocol's liquidator takes over the positions, according to the [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations):

- When a cross position is backstop liquidated, the trader's cross positions and cross margin are all transferred to the liquidator.
- When an isolated position is backstop liquidated, that isolated position and its isolated margin are transferred to the liquidator, and the trader's cross margin and cross positions are untouched.

## What happens after liquidation {#after-liquidation}

What remains with the trader depends on how the liquidation proceeds, and a trader can lose all the margin behind the liquidated positions.

- If the positions are closed on the order book such that the maintenance margin requirements are met, any remaining collateral stays with the trader.
- During a backstop liquidation, the maintenance margin is not returned to the trader.
- When a cross position is backstop liquidated and the trader has no isolated positions, the trader ends up with no account equity left.

These outcomes are described in the [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations).

## About figures on how much was liquidated {#liquidation-figures}

This page does not provide liquidation statistics or historical liquidation figures. It covers only the liquidation mechanism itself, as described in the [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations).

## What to know about reducing liquidation risk {#reducing-risk}

According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), leverage is only checked when a position is opened, and afterwards the trader is responsible for monitoring leverage usage to avoid liquidation. For positions with negative unrealized pnl, the documentation lists partially or fully closing the position, adding margin for isolated positions, and adding USDC to the account for cross positions.

The [liquidation documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) adds that, to avoid losing the maintenance margin, a trader can exit positions before the mark price reaches the liquidation price. The documentation also recommends using the exact formula for precise monitoring of liquidations.
