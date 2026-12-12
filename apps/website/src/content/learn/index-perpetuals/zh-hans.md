---
id: index-perpetuals
locale: zh-Hans
title: 指数永续合约、预言机与构建者部署的市场
description: 介绍 Hyperliquid 文档如何说明价格指数作为永续合约预言机数据源的适用性、构建者部署的市场中部署方的职责，以及资金费、初始保证金和强平的运作机制。
keyPoints:
  - HIP-3 文档指出，多数价格指数不适合作为永续合约的预言机数据源。
  - 在构建者部署的市场中，部署方负责定义市场，包括定义预言机和制定合约规格，并负责设定预言机价格。
  - 资金费使合约价格接近标的资产价格。合约的一方向另一方支付资金费，支付过程不收取手续费。
  - 当仓位走势对交易者不利，导致账户净值低于维持保证金时，就会触发强平。
revision: 1
translatedFrom: 1
rules: [R3, R4, R5, R6, R8, R10, R11, R12, R14]
claims: []
answers:
  - group: hyperliquid/index futures.head
    anchor: what-is-an-index-perpetual
related: []
nativeReviewed: false
---

本文介绍 Hyperliquid 文档中关于永续合约市场和价格指数的说明。对于 Hyperliquid 上由构建者部署的永续合约市场，部署方负责定义预言机并设定预言机价格。

## 永续合约与价格指数 {#what-is-an-index-perpetual}

根据 [Hyperliquid 资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，资金费是使永续合约价格接近标的资产价格的机制。

关于使用指数作为市场的价格来源，[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)指出，多数价格指数不适合作为永续合约的预言机数据源。

## 部署方的职责 {#deployer-responsibilities}

Hyperliquid 协议支持由构建者部署的永续合约（HIP-3）。根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，永续合约市场的部署方负责定义市场，包括定义预言机和制定合约规格。

## 预言机价格 {#oracle-prices}

根据 HIP-3 文档，部署方还负责市场运营，包括设定预言机价格和杠杆上限，以及在必要时对市场进行结算。

该文档指出，协议层的预言机设计完全通用。从数学角度看，当永续合约对应的标的资产或数据馈送定义明确、难以操纵且具有经济意义时，合约机制最为合理。文档还指出，部署方在推出市场前应仔细考虑边界情况。

## 结算 {#settlement}

根据 HIP-3 文档，去中心化交易所可使用任何计价资产作为抵押品。

部署方可以对某个资产进行结算。[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)指出，这会取消所有委托，并按当前标记价格结算仓位。

## 资金费 {#funding}

资金费是使合约价格接近标的资产价格的机制。资金费由多头或空头中的一方支付给另一方。[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)说明，资金费完全以点对点方式支付，支付过程不收取手续费。资金费率的正负决定哪一方支付，资金费率按该文档中的公式计算。

## 杠杆 {#leverage}

杠杆使仓位价值可以超过为该仓位缴纳的保证金。根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，开仓所需的保证金等于仓位数量乘以标记价格，再除以杠杆。

## 强平 {#liquidation}

当保证金不足以维持仓位时，仓位会被强平。根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，当仓位走势对交易者不利，导致账户净值低于维持保证金时，就会触发强平。

该文档还指出，大多数强平委托会直接发到订单簿。如果平仓后满足维持保证金要求，剩余的抵押品仍归交易者。强平文档也说明了通过订单簿未能平仓时的后续处理步骤。

## 延伸阅读 {#further-reading}

1. [HIP-3 构建者部署的永续合约](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)
2. [资金费](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)
3. [保证金](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)
4. [强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)
