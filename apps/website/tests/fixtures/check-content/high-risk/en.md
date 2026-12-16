---
id: fixture-how-fees-are-charged
locale: en
title: How are trading fees charged on a perpetual?
description: Fees are charged on each fill and depend on the market. A draft whose only high-risk signal is a critical fact in its fact table.
keyPoints:
  - Each fill pays a fee to the protocol.
  - Deployers can set different Hyperliquid fees for their markets.
  - The fee schedule changes, so the page reads it from the data.
revision: 1
rules: [R1]
claims: []
answers:
  - group: perpetual.fees
    anchor: how-fees-are-charged
related: []
nativeReviewed: false
---

Trading fees on a perpetual are charged on each fill, and the rate depends on the market and the account's volume tier. HIP-3 deployers can set different Hyperliquid fees for their markets.

## How fees are charged {#how-fees-are-charged}

The protocol charges the fee when an order fills. A maker fill and a taker fill pay different rates.

## Where the rates come from {#where-the-rates-come-from}

The page shows the current rates from the market data, so nothing here is written by hand.
