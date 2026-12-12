---
id: tokenized-stocks-vs-stock-perpetuals
locale: zh-Hans
title: "代币化股票与股票永续合约的区别"
description: "了解 Hyperliquid 文档如何说明永续合约、由构建者部署的市场（HIP-3）及其相关风险。"
keyPoints:
  - "本文引用的 Hyperliquid 文档介绍永续合约，未涉及代币化股票。"
  - "在 HIP-3 永续 DEX 中，任何计价资产都可用作抵押品。"
  - "资金费用于使合约价格贴近标的资产价格，由多头与空头相互支付，支付时不收取手续费。"
  - "通用强平文档指出，当账户净值低于维持保证金时，就会发生强平。"
  - "在由构建者部署的市场中，部署方定义预言机并设置预言机价格。"
revision: 1
translatedFrom: 1
rules: [R2, R4, R5, R6, R8, R11, R12, R14]
claims: []
answers:
  - group: tokenized stocks.what_is
    anchor: what-is-a-tokenized-stock
  - group: tokenized stocks.head
    anchor: what-is-a-stock-perpetual
  - group: tokenized stocks.versus
    anchor: what-is-a-stock-perpetual
  - group: hyperliquid/tokenized stocks.head
    anchor: which-kind-on-hyperliquid
  - group: tokenized stocks.how_it_works
    anchor: how-stock-perpetuals-work
  - group: hyperliquid/tokenized stocks.other
    anchor: which-kind-on-hyperliquid
  - group: tokenized stocks.risks_safe
    anchor: risks
related: []
nativeReviewed: false
---

本文概述 Hyperliquid 文档对永续合约、由构建者部署的市场（HIP-3）及其相关风险的说明。所引用的文档涵盖保证金、资金费和强平。

## 什么是代币化股票 {#what-is-a-tokenized-stock}

本文引用的 Hyperliquid 文档未介绍代币化股票，因此本文不说明代币化股票持有人享有哪些权利。

## 什么是股票永续合约 {#what-is-a-stock-perpetual}

本文引用的 Hyperliquid 文档未定义股票永续合约。根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，预言机在协议层完全通用。从数学角度看，永续合约最适合采用定义明确、难以操纵且具有实际经济意义的标的资产或数据源。在 HIP-3 永续 DEX 中，[任何计价资产都可用作该 DEX 的抵押品](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。该合约不是股份，也不赋予对该公司的所有权。

## 由构建者部署的永续合约如何运作 {#how-stock-perpetuals-work}

在由构建者部署的市场中，部署方负责[定义市场，包括定义预言机和制定合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。部署方还负责运营市场，包括设置预言机价格和杠杆上限，并在必要时结算市场。

根据[文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，部署方使用 haltTrading 操作结算某项资产时，相关仓位按当时的标记价格结算。

## 资金费 {#funding}

Hyperliquid 文档将[资金费](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)描述为使合约价格贴近标的资产价格的机制。资金费由合约的一方支付给另一方。多头向空头支付还是空头向多头支付，取决于资金费率的正负。资金费率按文档中的公式计算。资金费完全以点对点方式支付，支付时不收取手续费。文档指出，HIP-3 永续合约采用响应更快的溢价公式。

## 保证金与杠杆 {#margin-and-leverage}

根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，开仓所需的保证金等于仓位数量乘以标记价格，再除以设定的杠杆。按此公式，仓位数量和标记价格给定时，杠杆设得越高，开仓所需的保证金越少。在由构建者部署的市场中，部署方设置杠杆上限。

文档指出，开仓后，用户有责任监控杠杆使用情况，以避免强平。

## 强平 {#liquidation}

通用[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)指出，当账户净值低于维持保证金时，就会发生强平。

按照该文档的说明，强平时会先尝试通过发到订单簿上的平仓单将仓位全部或部分平仓。如果全部或部分平仓后已满足维持保证金要求，剩余的抵押品仍归交易者所有。

通过订单簿进行强平有可能失败。同一文档指出，如果通过订单簿进行强平失败，且账户净值降至文档按维持保证金的一定比例设定的阈值以下，就会触发后备强平。后备强平期间，维持保证金不会返还给用户。

## 需要了解的风险 {#risks}

1. **参考价来源**。在由构建者部署的市场中，部署方定义预言机并设置预言机价格。
2. **杠杆**。在由构建者部署的市场中，部署方设置杠杆上限。保证金文档指出，开仓后，用户有责任监控杠杆使用情况，以避免强平。
3. **强平**。通用[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)指出，当账户净值低于维持保证金时，就会发生强平。同一文档指出，在波动率较高时或对高杠杆仓位而言，标记价格可能与订单簿价格相差很大。

## Hyperliquid 上由构建者部署的永续合约 {#which-kind-on-hyperliquid}

根据 HIP-3，[Hyperliquid 协议支持构建者无需许可即可部署永续合约](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。HIP-3 沿用 HyperCore 技术栈，包括其保证金机制和订单簿。
