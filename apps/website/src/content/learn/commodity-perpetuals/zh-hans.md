---
id: commodity-perpetuals
locale: zh-Hans
title: "商品永续合约的预言机、资金费和强平"
description: "了解构建者部署的永续合约市场如何定义预言机，以及资金费、杠杆和强平如何影响仓位。"
keyPoints:
  - "在 HIP-3 机制下，永续合约市场的部署方负责定义市场，包括定义预言机和制定合约规格。"
  - "对于通过 HIP-3 由构建者部署的永续合约市场，部署方负责定义预言机并设定预言机价格。"
  - "资金费在多头与空头之间支付，使合约价格贴近标的资产价格。资金费收付不收取手续费。"
  - "杠杆决定开仓所需的保证金。强平取决于维持保证金规则，逐仓仓位的计算方式有所不同。"
revision: 1
translatedFrom: 1
rules: [R4, R5, R6, R8, R10, R11, R12, R14]
claims: []
answers:
  - group: "underlying:gold/gold futures crypto.head"
    anchor: what-is
  - group: "underlying:gold/gold futures crypto.what_is"
    anchor: what-is
  - group: "underlying:crude oil/oil futures crypto.head"
    anchor: what-is
  - group: "underlying:brent/oil futures crypto.head"
    anchor: what-is
  - group: "underlying:crude oil/crypto derivatives.other"
    anchor: leverage
  - group: "underlying:gold/crypto derivatives.head"
    anchor: cash-settled
  - group: "hyperliquid/commodity and fx perps.head"
    anchor: deployer-markets
related: []
nativeReviewed: false
---

本文介绍追踪标的资产或数据源的永续合约如何定义，以及这类合约的资金费和强平机制。对于通过 HIP-3 由构建者部署的永续合约市场，部署方负责定义预言机并设定预言机价格。

## 什么是商品永续合约 {#what-is}

根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，永续合约市场的部署方负责定义市场，包括定义预言机和制定合约规格。

该文档还指出，从数学上看，永续合约最适合追踪定义明确、难以操纵且具有实际经济意义的标的资产或数据源。

## 抵押品与结算 {#cash-settled}

根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，任何计价资产都可以用作永续 DEX 的抵押品。

根据[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，合约持有者收到的资金费计入余额，支付的资金费从余额中扣除。根据 HIP-3 文档，如果部署方结算某项资产，所有委托都会取消，仓位按当时的标记价格结算。

## 由部署方推出的市场 {#deployer-markets}

Hyperliquid 协议通过 HIP-3 支持构建者无需许可即可部署永续合约。根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，部署方负责运营市场，包括设定预言机价格和杠杆限制，并在必要时结算市场。

HIP-3 市场沿用 HyperCore 的技术栈，包括其保证金机制和订单簿。

## 价格从哪里来 {#price-source}

根据 HIP-3 文档，市场的部署方负责定义预言机并设定预言机价格。

根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，强平以标记价格为依据。标记价格综合了外部中心化交易所的价格和协议的订单簿状态。部署方结算某项资产时，仓位按当时的标记价格结算。

## 资金费 {#funding}

资金费机制使合约价格贴近标的资产价格。根据[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，资金费由多头或空头直接向另一方支付，收付过程中不收取手续费。资金费率的正负决定由哪一方支付。资金费率按文档中的公式计算，其中 HIP-3 永续合约采用反应更灵敏的溢价公式。

## 保证金与杠杆 {#leverage}

根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，开仓所需的保证金等于仓位数量乘以标记价格，再除以设定的杠杆。在仓位数量和标记价格相同的情况下，设定的杠杆越高，开仓所需的保证金就越少。

杠杆只在开仓时检查。开仓后，持仓者需要自行监控杠杆使用情况，以免亏损触发强平。

## 强平 {#liquidation}

根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，当价格朝不利于交易者持仓的方向变动，导致账户净值低于维持保证金时，就会触发强平。根据保证金文档，逐仓仓位遵循相同的维持保证金逻辑，计算时只考虑该仓位的逐仓保证金和名义价值。

大多数强平通过直接向订单簿发送平仓单来执行。如果仓位全部或部分平仓后满足维持保证金要求，剩余抵押品仍归交易者所有。

## 延伸阅读 {#further-reading}

- [HIP-3 构建者部署的永续合约](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)
- [资金费](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)
- [保证金](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)
- [强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)
