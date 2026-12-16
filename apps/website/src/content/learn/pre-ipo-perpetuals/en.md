---
id: pre-ipo-perpetuals
locale: en
title: "Pre-IPO perpetuals on HIP-3: oracle, funding and settlement"
description: "How a pre-IPO perpetual deployed under HIP-3 works: what the deployer's market definition and market operation cover, including the oracle, how funding passes between longs and shorts, and how deployer settlement closes positions."
keyPoints:
  - "In a HIP-3 market, the deployer defines the oracle and sets oracle prices."
  - "In a HIP-3 market, the oracle definition and contract specifications are part of the deployer's market definition."
  - "Who pays funding is set by the sign of the funding rate, which is calculated by the formula in the Hyperliquid documentation."
  - "When a HIP-3 deployer settles an asset, all orders are cancelled and positions are settled to the current mark price."
revision: 1
rules:
  - R2
  - R3
claims: []
answers:
  - group: "pre-ipo perps.what_is"
    anchor: what-is
  - group: "pre-ipo perps.head"
    anchor: what-is
  - group: "pre-ipo perps.how_it_works"
    anchor: reference-price
  - group: "pre-ipo shares.what_is"
    anchor: what-is
  - group: "deployer:trade.xyz/pre-ipo shares.head"
    anchor: reference-price
  - group: "underlying:anthropic/pre-ipo perps.head"
    anchor: company-questions
  - group: "underlying:anthropic/pre-ipo shares.price_market_data"
    anchor: quote-units
  - group: "underlying:anthropic/hyperliquid.head"
    anchor: company-questions
  - group: "underlying:anthropic/hyperliquid.price_market_data"
    anchor: quote-units
  - group: "underlying:anthropic/hyperliquid.token_investment"
    anchor: what-is
  - group: "underlying:anthropic/perpetual futures.head"
    anchor: funding
  - group: "underlying:anthropic/perpetual futures.price_market_data"
    anchor: reference-price
  - group: "underlying:anthropic/deployer:trade.xyz.head"
    anchor: reference-price
  - group: "underlying:anthropic/deployer:entropy.head"
    anchor: reference-price
  - group: "underlying:openai/pre-ipo shares.price_market_data"
    anchor: quote-units
  - group: "underlying:openai/hyperliquid.head"
    anchor: company-questions
  - group: "underlying:openai/hyperliquid.price_market_data"
    anchor: quote-units
  - group: "underlying:openai/perpetual futures.head"
    anchor: funding
  - group: "underlying:oura/pre-ipo shares.price_market_data"
    anchor: quote-units
  - group: "underlying:oura/hyperliquid.head"
    anchor: company-questions
  - group: "underlying:oura/perpetual futures.head"
    anchor: settlement
related: []
nativeReviewed: false
---

A pre-IPO perpetual deployed under HIP-3 is a perpetual contract in a HIP-3 market; in a HIP-3 market, the deployer defines the oracle and sets oracle prices. Funding passes between longs and shorts according to the sign of the funding rate. When the deployer of a HIP-3 market settles an asset, all orders are cancelled and positions are settled to the current mark price.

## What a pre-IPO perpetual is {#what-is}

The Hyperliquid protocol supports permissionless builder-deployed perps under HIP-3, a Hyperliquid improvement proposal. A pre-IPO perpetual deployed this way is one of these perpetual contracts. According to the HIP-3 documentation, the deployer of a perp market is responsible for market definition, including the oracle definition and contract specifications.

This contract is not a share and gives no ownership of the company.

## The oracle in HIP-3 markets {#reference-price}

According to the HIP-3 documentation, the deployer of a HIP-3 market is responsible for market operation, including setting oracle prices, leverage limits, and settling the market if needed.

The HIP-3 documentation describes the oracle as completely general at the protocol level. It adds that perps make the most mathematical sense when there is a well-defined underlying asset or data feed which is difficult to manipulate and has underlying economic significance: the underlying should be well-defined, difficult to manipulate, and economically meaningful.

## Market definition in HIP-3 markets {#quote-units}

According to the HIP-3 documentation, the oracle definition and contract specifications of a HIP-3 market are part of the deployer's market definition. The same documentation treats the oracle as completely general at the protocol level.

## How funding works {#funding}

Funding is a periodic payment that one side of a perpetual contract, long or short, pays to the other side. According to the Hyperliquid documentation, funding rates are designed to prevent large price disparities between the perpetual contract and the underlying asset.

The premium component of the funding rate reflects the difference between the contract's price and the oracle price. For HIP-3 perps, the documentation says a more responsive premium formula is used.

Who pays whom is set by the sign of the funding rate, which is calculated by the formula in the documentation. When the funding rate is positive, longs pay shorts; when the funding rate is negative, shorts pay longs.

According to the Hyperliquid documentation, the funding formula gives an 8-hour funding rate. Funding is paid every hour at one eighth of the computed rate, according to the same documentation.

The full formula is in the [Hyperliquid funding documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding).

## How settlement works {#settlement}

According to the HIP-3 documentation, the deployer may settle an asset using the `haltTrading` action. Settling cancels all orders and settles positions to the current mark price. The same action can be used to resume trading, effectively recycling the asset.

## Questions that name a company {#company-questions}

For a pre-IPO perpetual named after a specific company and deployed under HIP-3, the HIP-3 mechanisms described on this page apply: the deployer of its market defines the oracle and sets oracle prices; funding passes between longs and shorts according to the sign of the funding rate; and settlement by the deployer cancels all orders and settles positions to the current mark price.
