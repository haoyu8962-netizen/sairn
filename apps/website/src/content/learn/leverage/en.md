---
id: leverage
locale: en
title: How leverage relates to margin, losses and liquidation
description: What leverage means on a perpetual contract, how it changes the margin behind a position, and how margin and liquidation work on the protocol.
keyPoints:
  - Higher leverage lowers the margin required to open a position of the same size.
  - For a position of the same size, a given profit or loss is a larger share of the initial margin when higher leverage is set.
  - Leverage limits depend on the asset, and leverage is only checked when a position is opened.
  - Cross margin lets cross margin positions share collateral, while isolated margin keeps an asset's collateral to that asset.
  - When the account equity falls below the maintenance margin, positions are liquidated, first through orders sent to the order book.
revision: 1
rules:
  - R5
  - R6
  - R11
  - R12
  - R14
claims: []
answers:
  - group: leverage trading.what_is
    anchor: what-is-leverage
  - group: leverage trading.how_it_works
    anchor: profit-and-loss
  - group: leverage trading.head
    anchor: what-is-leverage
  - group: underlying:bitcoin/leverage trading.head
    anchor: bitcoin-example
  - group: leverage trading.versus
    anchor: cross-and-isolated
  - group: underlying:bitcoin/leverage trading.what_is
    anchor: bitcoin-example
  - group: hyperliquid/leverage trading.head
    anchor: leverage-limits
  - group: hyperliquid/leverage trading.how_it_works
    anchor: initial-and-maintenance-margin
  - group: hyperliquid/leverage trading.other
    anchor: liquidation
related: []
nativeReviewed: false
---

Leverage on a perpetual contract sets how much margin a trader puts up for a position: the higher the leverage the trader sets, the less margin is required to open a position of the same size. A given profit or loss on that position is then a larger share of the initial margin. If the account equity falls below the maintenance margin, positions are liquidated.

## What leverage is {#what-is-leverage}

On the protocol, the margin required to open a position is the position size times the mark price, divided by the leverage the trader sets ([Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)). Higher leverage therefore means less margin for a position of the same notional value. The position itself does not get smaller: its size and value are the same as they would be with more margin behind it.

## Leverage and the margin behind a position {#profit-and-loss}

For a position of a given size, the margin required to open it falls as the leverage the trader sets rises ([Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)). A given profit or loss on that position is therefore a larger share of the initial margin when higher leverage is set.

Liquidations use the mark price, and during times of high volatility or on highly leveraged positions the mark price may be significantly different from the book price ([Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).

## A bitcoin perpetual as an example {#bitcoin-example}

Take a leveraged long position on a bitcoin perpetual. The margin required to open it is the position size times the mark price, divided by the leverage the trader sets ([Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)). Setting higher leverage lowers that margin, but the size of the position stays the same, so the position is large relative to the margin behind it. A short position on this perpetual follows that formula too.

## Leverage limits depend on the market {#leverage-limits}

Each asset has its own leverage limit; the documentation says the limit depends on the asset ([Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)). A trader sets leverage for a position up to that limit, and the leverage of an existing position can be increased without closing it. Leverage is only checked when a position is opened. After that, the trader is responsible for monitoring leverage usage to avoid liquidation.

## Initial margin and maintenance margin {#initial-and-maintenance-margin}

Initial margin is the margin needed to open a position, and it is used by that position ([Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)). The documentation sets maintenance margin in relation to the initial margin at the asset's leverage limit. Cross positions are liquidated when the account value, including unrealized profit and loss, is less than the maintenance margin times the total open notional position. Isolated positions follow the same logic, but the only inputs are the isolated margin and the notional value of that isolated position.

## Cross margin and isolated margin {#cross-and-isolated}

With cross margin, collateral is shared between cross margin positions; which cross positions share it depends on the account's setup ([Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)). With isolated margin, an asset's collateral is kept to that asset, and a liquidation there does not affect other isolated or cross positions.

## Liquidation {#liquidation}

When the account equity falls below the maintenance margin, the positions are liquidated. The protocol first tries to close them through orders sent to the order book ([Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)). If the positions are entirely or partially closed such that the maintenance margin requirement is met, any remaining collateral stays with the trader.

If the account equity falls further, below a lower threshold that the documentation sets in relation to the maintenance margin, without successful liquidation through the order book, a backstop liquidation takes place. During a backstop liquidation, the maintenance margin is not returned to the trader. When a cross position is backstop liquidated and the trader has no isolated positions, the trader ends up with zero account equity.

## Before using leverage on the protocol {#before-using-leverage}

- Confirm the leverage limit for the specific market, since it depends on the asset.
- Decide between cross margin and isolated margin, and understand which collateral each position can draw on.
- Watch the position after opening it: leverage is only checked at opening, and the mark price can differ from the book price.
- For a position with negative unrealized profit and loss, the documentation lists partially or fully closing the position and adding margin to an isolated position among the possible actions ([Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)).

Leveraged trading can lose the whole margin of a position, and with cross margin the losses can reach the collateral shared between the trader's cross margin positions. Nothing on this page is a promise of any profit.
