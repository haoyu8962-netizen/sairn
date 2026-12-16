---
id: what-is-a-perp-dex
locale: zh-Hans
title: "什么是永续 DEX？"
description: "用通俗语言介绍永续 DEX 的交易标的、保证金、强平和资金费机制，以及它与现货去中心化交易所的区别。"
keyPoints:
  - "永续 DEX 是交易永续合约的场所。资金费机制使合约价格贴近标的资产的价格。"
  - "开仓需要保证金。账户净值低于维持保证金时会触发强平。"
  - "多头和空头之间支付资金费，使合约价格贴近参考价。资金费率的正负决定由哪一方支付。"
revision: 1
translatedFrom: 1
rules: [R5, R6, R8, R9, R11, R12, R14]
claims: []
answers:
  - group: "perp dex.what_is"
    anchor: what-is-a-perp-dex
  - group: "perp dex.head"
    anchor: what-is-a-perp-dex
  - group: "perp dex/decentralized exchange.versus"
    anchor: perp-dex-vs-dex
  - group: "perp dex.how_it_works"
    anchor: how-it-works
related:
  - learn/funding-rates
nativeReviewed: false
---

永续 DEX 是交易永续合约的场所。交易这类合约涉及保证金、强平和资金费。

## 什么是永续 DEX {#what-is-a-perp-dex}

永续 DEX 是交易永续合约的场所。

资金费机制使永续合约的价格贴近标的资产的价格，详见[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。

## 永续 DEX 与现货去中心化交易所的区别 {#perp-dex-vs-dex}

永续 DEX 以永续合约为主要交易标的。这类合约有以下特点。

1. 资金费机制使永续合约的价格贴近标的资产的价格（[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)）。
2. 开仓需要保证金（[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。当价格朝不利于交易者仓位的方向变动，导致账户净值低于维持保证金时，就会触发强平（[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。
3. 每到资金费结算时，资金费会计入合约持有者的余额或从中扣除（[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)）。

## 保证金与杠杆 {#margin-and-leverage}

开仓需要保证金。根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，开仓所需的保证金等于仓位数量乘以标记价格，再除以杠杆。杠杆限制因资产而异。

开仓时需选定保证金模式。采用逐仓保证金时，某项资产的抵押品仅用于该资产的仓位。

协议只在开仓时检查杠杆。保证金文档指出，开仓后，用户须自行监控杠杆使用情况，以避免因亏损触发强平。

## 强平 {#liquidation}

根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，当价格朝不利于交易者仓位的方向变动，导致账户净值低于维持保证金时，就会触发强平。

触发强平后，协议先尝试通过发到订单簿上的平仓单关闭仓位。如果全部或部分平仓后已满足维持保证金要求，剩余抵押品仍归交易者所有。

如果通过订单簿强平未能成功，且账户净值跌破强平文档规定的更低阈值，就会触发兜底强平。发生兜底强平时，维持保证金不会退还给用户。

强平以标记价格为依据。标记价格综合了外部交易所的价格和订单簿状态。波动率较高时，或涉及高杠杆仓位时，标记价格可能与订单簿价格相差较大。

## 资金费 {#funding}

资金费机制用于使永续合约的价格贴近标的资产的价格（[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)）。多头和空头中的一方向另一方支付资金费。资金费完全由双方直接结算，文档说明结算时不收取手续费。

资金费率按文档中的公式计算，其正负决定由哪一方支付。资金费率为正时，多头向空头支付。资金费率为负时，空头向多头支付。

根据 [Hyperliquid 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，按公式计算的是 8 小时的资金费率。根据同一文档，资金费每小时支付，按计算结果的八分之一结算。

## 永续 DEX 上的交易如何运作 {#how-it-works}

开仓所需的保证金见保证金一节，强平机制见强平一节。

对于未实现盈亏为负的仓位，[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)列出的处理方式包括部分平仓或全部平仓。

## 延伸阅读 {#further-reading}

本文主要参考 Hyperliquid 文档中的[资金费](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)、[保证金](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)和[强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)章节。
