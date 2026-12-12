---
id: funding-rate
locale: en
title: "What is funding and how is it paid?"
description: "How funding works for perpetual contracts on Hyperliquid: why it exists, who pays whom, how the funding rate is set and how often payments are made."
keyPoints:
  - "Funding is a periodic payment between longs and shorts that is used to keep a perpetual contract's price close to the underlying asset's price."
  - "The sign of the funding rate decides who pays: a positive funding rate means longs pay shorts, and a negative funding rate means shorts pay longs."
  - "Funding is purely peer-to-peer, and the documentation says no fees are collected on the payments."
  - "On Hyperliquid, funding is paid every hour, and the funding cap and funding interval do not depend on the asset."
revision: 1
rules: [R12, R11, R8, R5]
claims: []
answers:
  - group: "funding rate.what_is"
    anchor: what-is-funding
  - group: "funding rate.other"
    anchor: common-misconceptions
  - group: "funding rate.head"
    anchor: who-pays-whom
  - group: "underlying:bitcoin/funding rate.what_is"
    anchor: bitcoin-and-other-assets
  - group: "hyperliquid/funding rate.head"
    anchor: how-often-funding-is-paid
  - group: "funding rate.how_it_works"
    anchor: how-the-rate-is-set
  - group: "funding rate.guide_tutorial"
    anchor: reading-the-funding-rate
related: []
nativeReviewed: false
---

Funding is a periodic payment between the long side and the short side of a perpetual contract, used to keep the contract's price close to the underlying asset's price. On Hyperliquid, which side pays is set by the sign of the funding rate, and funding is paid every hour.

## What funding is {#what-is-funding}

According to the [Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), funding rates for crypto perpetual contracts are a mechanism used to ensure the price of the contract stays close to the underlying asset's price.

The funding rate is a periodic payment made by either the long side or the short side of the contract to the other side.

## Why funding exists {#why-funding-exists}

The documentation says funding rates are designed to prevent large price disparities between the perpetual contract and the underlying asset.

When the funding rate is high, it can incentivize traders to take the opposite position, which helps bring the contract's price closer to the spot price of the underlying asset.

## Who pays whom {#who-pays-whom}

Which side pays is set by the sign of the funding rate, and the funding rate is calculated with the formula in the [Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding):

- When the funding rate is positive, longs pay shorts.
- When the funding rate is negative, shorts pay longs.

Funding is a payment between longs and shorts. The documentation says funding is purely peer-to-peer and no fees are collected on the payments.

## How the funding rate is set {#how-the-rate-is-set}

According to the [Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), the funding rate is calculated based on the difference between the contract's price and the spot price of the underlying asset.

The funding rate has a premium component and an interest rate component. The premium component reflects the difference between the perpetual contract's price and the underlying spot oracle price. The documentation gives a fixed interest rate term and an hourly cap on funding.

The documentation says the oracle prices are computed by each validator as the weighted median of spot prices from centralized exchanges for each asset, with weights depending on the liquidity of each exchange.

## How the premium is sampled {#premium-sampling}

The premium component of funding moves with the difference between the perpetual contract's price and the underlying spot oracle price.

Funding uses an hourly average of the premium. According to the Hyperliquid documentation, the premium is sampled every 5 seconds. The samples are averaged across the hour.

## How often funding is paid {#how-often-funding-is-paid}

Funding on Hyperliquid follows a fixed schedule.

According to the Hyperliquid documentation, the funding formula gives an 8-hour funding rate. According to the Hyperliquid documentation, the funding interval is 1 hour. According to the Hyperliquid documentation, funding is paid every hour at one eighth of the computed rate.

The schedule is described on the [funding page of the Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding).

## How much is paid {#how-much-is-paid}

According to the [Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), the funding payment at the end of the interval is `position_size * oracle_price * funding_rate`.

The documentation specifies that the spot oracle price, not the mark price, is used to convert the position size to notional value.

The funding payment is added to or subtracted from the balance of contract holders at the funding interval.

## Bitcoin and other assets {#bitcoin-and-other-assets}

According to the [Hyperliquid documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding), the funding cap and funding interval do not depend on the asset, so they are the same for a Bitcoin perpetual as for other perpetual contracts.

Each contract's premium follows the difference between that contract's price and its oracle price. The documentation points to the contract specifications for the impact notional used and other contract-specific parameters.

For HIP-3 perps, the documentation describes a more responsive premium formula, which allows deployers to express a larger range of funding behaviors using the funding rate multiplier and interest rate.

## Reading a funding rate {#reading-the-funding-rate}

The sign of a funding rate tells which side pays:

1. A positive funding rate means longs pay shorts.
2. A negative funding rate means shorts pay longs.

Funding is paid every hour, and each payment is made at the end of the funding interval. The payment is added to or subtracted from the balance of contract holders at that point.

The premium component fluctuates with the difference between the perpetual contract's price and the oracle price, so the funding rate can change between funding intervals.

## Common misconceptions {#common-misconceptions}

- **Funding is not collected by the venue.** The documentation describes funding as purely peer-to-peer, with no fees collected on the payments.
- **Funding is not a promised payment to either side.** Whether a holder pays or receives depends on the sign of the funding rate, which follows the documented formula.
- **Funding is not based on the mark price.** The documentation says the spot oracle price is used to convert the position size to notional value.
