---
id: decentralized-exchanges-and-self-custody
locale: en
title: Decentralized exchanges and self-custody
description: How an on-chain order book works, using the HyperCore documentation as the example, and what the cited documentation does and does not say about signing and self-custody.
keyPoints:
  - In HyperCore, orders, cancels, trades and liquidations happen on chain, according to the Hyperliquid documentation.
  - HyperCore keeps an order book for each asset and matches orders in price-time priority.
  - The HyperCore documentation says its order book works similarly to that of centralized exchanges but does not rely on off-chain order books.
  - The documentation cited here does not describe who holds account keys, which step a user signs, or how assets are held.
revision: 1
rules: [R12, R9, R14, R11, R5]
claims: []
answers:
  - group: decentralized exchange.head
    anchor: what-is-a-decentralized-exchange
  - group: decentralized exchange.what_is
    anchor: what-is-a-decentralized-exchange
  - group: decentralized exchange.how_it_works
    anchor: how-an-on-chain-order-book-works
  - group: custody.what_is
    anchor: signing-and-self-custody
  - group: decentralized exchange.versus
    anchor: compared-with-a-centralized-exchange
  - group: decentralized exchange.other
    anchor: faq
related: []
nativeReviewed: false
---

This page explains a decentralized exchange using Hyperliquid's HyperCore as the example. According to the Hyperliquid documentation, HyperCore keeps its order books on chain, and every order, cancel, trade and liquidation happens transparently on the chain. The documentation cited here does not cover account keys or signing, so this page does not describe them.

## What is a decentralized exchange {#what-is-a-decentralized-exchange}

The Hyperliquid documentation describes Hyperliquid as a blockchain built with the vision of a fully onchain open financial system ([About Hyperliquid](https://hyperliquid.gitbook.io/hyperliquid-docs)). Hyperliquid is secured by a consensus algorithm called HyperBFT ([HyperCore overview](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/overview)).

HyperCore is the part of the Hyperliquid state that includes fully onchain perpetual futures and spot order books ([About Hyperliquid](https://hyperliquid.gitbook.io/hyperliquid-docs/about-hyperliquid)). In HyperCore, every order, cancel, trade and liquidation happens transparently on the chain.

## How an on-chain order book works {#how-an-on-chain-order-book-works}

HyperCore state includes an order book for each asset ([Order book](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)). An order sent to the order book is added where its price is an integer multiple of the tick size and its size is an integer multiple of the lot size. Orders are matched in price-time priority.

For perp assets, operations on the order book take a reference to the clearinghouse, where all positions and margin checks are handled. Margin checks happen when a new order is opened, and again for the resting side when each order is matched.

According to the [HyperCore overview](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/overview), a core design principle is full decentralization, with a single consistent order of transactions reached through HyperBFT consensus. The [order book documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book) adds that the mempool and consensus logic are semantically aware of transactions that interact with HyperCore order books.

## Signing and self-custody {#signing-and-self-custody}

The documentation pages cited for this article describe the Hyperliquid blockchain and its order books. They do not describe who holds the keys for an account, which step a user signs with a key the user holds, or how assets are held.

Because of that, this article does not explain how self-custody works on this protocol or what responsibilities come with it, such as the consequences of a lost or exposed key. Those points need a source that covers them.

## Compared with a centralized exchange {#compared-with-a-centralized-exchange}

The Hyperliquid documentation says the HyperCore order book works similarly to that of centralized exchanges ([Order book](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)). It also says HyperCore does not rely on the crutch of off-chain order books ([HyperCore overview](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/overview)).

The cited documentation does not compare how signing or asset holding works on HyperCore with how it works on a centralized exchange, so this article does not make that comparison.

## FAQ {#faq}

**Are orders and trades recorded on chain?**
In HyperCore, according to the Hyperliquid documentation, every order, cancel, trade and liquidation happens transparently on the chain.

**How are orders matched?**
Orders sent to the HyperCore order book are matched in price-time priority, according to the [order book documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book).

**Does this article explain how to hold keys or sign?**
No. The documentation cited here does not cover keys, signing or how assets are held.
