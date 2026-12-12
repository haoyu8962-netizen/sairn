---
id: cross-vs-isolated-margin
locale: en
title: "Cross margin vs isolated margin"
description: "What cross margin and isolated margin mean on Hyperliquid, how initial and maintenance margin work, what happens when margin runs short, and the risks of each mode."
keyPoints:
  - "Under cross margin, a position shares collateral with other cross margin positions, within conditions the documentation sets out; under isolated margin, an asset's collateral is constrained to that asset."
  - "A liquidation in an isolated position does not affect other isolated positions or cross positions."
  - "Initial margin is the margin required to open a position; maintenance margin is the level that decides when positions are liquidated."
  - "Each mode carries its own risks."
revision: 1
rules: [R5, R6, R11, R12, R14]
claims: []
answers:
  - group: margin.what_is
    anchor: what-is-margin
  - group: margin.other
    anchor: faq
  - group: margin.versus
    anchor: cross-vs-isolated
  - group: margin.head
    anchor: cross-vs-isolated
  - group: margin.how_to_trade
    anchor: choosing-margin-mode
  - group: margin.how_it_works
    anchor: initial-and-maintenance-margin
  - group: hyperliquid/margin.other
    anchor: hip-3-markets
  - group: hyperliquid/margin.head
    anchor: choosing-margin-mode
  - group: hyperliquid/margin.requirements
    anchor: initial-and-maintenance-margin
  - group: margin.risks_safe
    anchor: risks-of-each-mode
related: []
nativeReviewed: false
---

On Hyperliquid, cross margin shares collateral with other cross margin positions, while isolated margin constrains an asset's collateral to that asset. The modes differ in how far a liquidation can reach: a liquidation in an isolated position does not affect other isolated positions or cross positions.

## What margin is {#what-is-margin}

Margin is the collateral that backs a position. On Hyperliquid, a position needs margin to be opened: the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) gives the margin required to open a position as the position size times the mark price, divided by the leverage set for the position.

When a position is opened, a margin mode is selected. The mode decides whether the position draws on collateral shared with other cross margin positions or on collateral constrained to that asset alone.

## Cross margin {#cross-margin}

Under cross margin, collateral is shared with other cross margin positions. The [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) describes this as allowing for maximal capital efficiency. Which cross margin positions share margin depends on conditions set out in the margining documentation, including the account abstraction mode.

For cross margin positions, the initial margin is used by the position and cannot be taken out. Unrealized pnl on cross margin positions automatically becomes available as initial margin for new positions.

## Isolated margin {#isolated-margin}

Under isolated margin, an asset's collateral is constrained to that asset. Isolated positions support adding and removing margin after the position is opened, and unrealized pnl on an isolated position is applied as additional margin for that open position.

Some assets are strict isolated. According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), strict isolated works the same as isolated margin, with the additional constraint that margin cannot be removed; margin is removed proportionally as the position is closed.

## Cross vs isolated: where a loss can reach {#cross-vs-isolated}

The main difference is the reach of a liquidation:

- **Isolated margin:** liquidations in an isolated asset do not affect other isolated positions or cross positions. Likewise, cross liquidations or other isolated liquidations do not affect the original isolated position ([margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)).
- **Cross margin:** cross positions share collateral, and they are liquidated when the account value, including unrealized pnl, is less than the maintenance margin requirement for the total open notional position.

In a backstop liquidation, the difference is direct. When a cross position is backstop liquidated, the trader's cross positions and cross margin are all transferred to the liquidator. When an isolated position is backstop liquidated, that isolated position and its isolated margin are transferred to the liquidator, and the user's cross margin and positions are untouched ([liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).

## Initial margin and maintenance margin {#initial-and-maintenance-margin}

**Initial margin** is the margin required to open a position. Leverage is only checked when a position is opened. After that, the user is responsible for monitoring leverage usage to avoid liquidation ([margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)).

Taking unrealized pnl out of an isolated position or the cross account is allowed only if the remaining margin meets a minimum share of the total notional value of all open positions and also meets the initial margin requirement.

**Maintenance margin** is the level that decides when positions are liquidated:

- Cross positions are liquidated when the account value, including unrealized pnl, is less than the maintenance margin times the total open notional position.
- Isolated positions are liquidated by the same maintenance margin logic, but the only inputs are the isolated margin and the notional value of the isolated position.

## When margin runs short: liquidation {#when-margin-runs-short}

When margin is no longer enough to maintain positions, they are liquidated. According to the [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations), when account equity drops below the maintenance margin, the positions are first sent to the order book to be closed, and they may be fully or partially closed. For some larger positions, only part of the position is sent to the order book at first; the liquidations documentation sets out when this applies. If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral stays with the trader.

If closing through the order book does not succeed, a backstop liquidation may follow, under the conditions set out in the [liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations). During a backstop liquidation, the maintenance margin is not returned to the user.

Liquidations use the mark price, which combines external centralized exchange prices with the state of the Hyperliquid order book.

## Risks of each mode {#risks-of-each-mode}

Each mode carries its own risks.

**Cross margin**

- Cross positions are liquidated based on the account value, including unrealized pnl, against the maintenance margin for the total open notional position.
- The liquidation price shown for a cross margin position may not be the actual liquidation price, due to funding payments or changes in unrealized pnl in other positions ([liquidations documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)).
- In a backstop liquidation of a cross position, all cross positions and cross margin are transferred to the liquidator. If the trader has no isolated positions, the trader is left with no account equity.

**Isolated margin**

- Only the isolated margin and the notional value of the isolated position count toward its liquidation.
- The liquidation price of an isolated position depends on the leverage set, because the amount of isolated margin allocated depends on the initial margin set.
- On strict isolated assets, margin cannot be removed from the position.

**Both modes**

- Leverage is only checked when a position is opened; afterwards, the user is responsible for monitoring leverage usage to avoid liquidation.
- During a backstop liquidation, the maintenance margin is not returned. The liquidations documentation notes that traders can exit positions before the mark price reaches the liquidation price to avoid losing it.
- During times of high volatility or on highly leveraged positions, the mark price may be significantly different from the order book price.
- For positions with negative unrealized pnl, the actions listed in the margining documentation include partially or fully closing the position and, for isolated positions, adding margin.

## Choosing a margin mode on Hyperliquid {#choosing-margin-mode}

On Hyperliquid, a margin mode is selected when a position is opened. According to the [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining), cross margin is the default, and isolated margin is also supported. Some assets are strict isolated, which works like isolated margin except that margin cannot be removed.

## Builder-deployed markets {#hip-3-markets}

HIP-3, a Hyperliquid improvement proposal, covers builder-deployed perpetual markets. According to the [HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals), each perp dex features independent margining, order books and deployer settings.

The [margining documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining) describes a margin mode for HIP-3 dexes that allows isolated margin with margin removal enabled.

## FAQ {#faq}

**Does a liquidation in an isolated position affect other positions?**
No. Liquidations in an isolated asset do not affect other isolated positions or cross positions.

**Can margin be added to a position after it is opened?**
Isolated positions support adding and removing margin after opening. On strict isolated assets, margin cannot be removed; it is removed proportionally as the position is closed.

**What happens to leftover collateral after a liquidation through the order book?**
If the positions are entirely or partially closed such that the maintenance margin requirements are met, any remaining collateral stays with the trader.

**Which price is used for liquidations?**
The mark price, which combines external centralized exchange prices with the state of the Hyperliquid order book.
