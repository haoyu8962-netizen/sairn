---
id: stock-perpetuals
locale: zh-Hans
title: "股票永续合约的 HIP-3 市场由谁部署，资金费、杠杆和强平如何运作"
description: "了解股票永续合约与公司的关系、谁部署 HIP-3 市场、预言机价格从哪里来，以及资金费、杠杆和强平如何运作。"
keyPoints:
  - "Hyperliquid 协议通过 HIP-3 支持构建者无需许可即可部署永续合约。"
  - "在 HIP-3 市场中，部署方定义预言机，并负责设定预言机价格。"
  - "资金费使合约价格贴近标的资产价格，多头和空头之间相互支付资金费，收付时不收取手续费。"
  - "杠杆会放大收益和亏损。当账户净值低于维持保证金时，仓位会被强平。"
revision: 1
translatedFrom: 1
rules: [R1, R2, R4, R5, R6, R8, R10, R11, R12, R14]
claims: []
answers:
  - group: "hyperliquid/stock perpetuals.head"
    anchor: what-is-a-stock-perpetual
  - group: "stock perpetuals.other"
    anchor: who-deploys
  - group: "stock perpetuals.what_is"
    anchor: what-is-a-stock-perpetual
  - group: "stock perpetuals.head"
    anchor: what-is-a-stock-perpetual
  - group: "hyperliquid/stock perpetuals.what_is"
    anchor: what-is-a-stock-perpetual
  - group: "hyperliquid/stock perpetuals.other"
    anchor: who-deploys
related: []
nativeReviewed: false
---

本文介绍 HIP-3 市场中的永续合约，包括由谁部署、预言机价格从哪里来，以及资金费、杠杆和强平如何运作。

## 什么是股票永续合约 {#what-is-a-stock-perpetual}

HIP-3 是一项 Hyperliquid 改进提案。根据这项提案，协议支持[构建者无需许可即可部署永续合约](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，永续合约市场的部署方负责定义该市场。

## 合约与股份的关系 {#not-a-share}

本合约并非股份，也不赋予对该公司的任何所有权。HIP-3 的去中心化交易所[可以使用任何计价资产作为抵押品](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。如果 HIP-3 部署方对某项资产进行结算，[相关仓位按当时的标记价格结算](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。

## 谁部署 HIP-3 市场 {#who-deploys}

根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，永续合约市场的部署方承担以下职责。

1. 定义市场，包括定义预言机和制定合约规格。
2. 运营市场，包括设定预言机价格和杠杆上限，以及在需要时结算市场。

{{value:brand.name}} 不审核、选择或背书任何 HIP-3 市场。

每个 HIP-3 市场都会显示部署方的全称。

## 预言机价格从哪里来 {#reference-price}

在 HIP-3 市场中，部署方定义预言机，并负责[设定预言机价格](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。

## 资金费 {#funding}

[资金费](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)使合约价格贴近标的资产价格。资金费在多头与空头之间支付，收付时不收取手续费。由哪一方支付取决于资金费率的正负，资金费率按资金费文档中的公式计算。

## 杠杆 {#leverage}

在 HIP-3 市场中，设定杠杆上限是部署方运营市场的职责之一。根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，开仓所需的保证金等于仓位数量乘以标记价格，再除以杠杆。杠杆会放大收益和亏损。在仓位数量和价格变动幅度相同的情况下，保证金越少，收益或亏损相对于保证金的比例就越大。开仓后，交易者有责任监控杠杆使用情况，以避免强平。

## 强平 {#liquidation}

当价格朝不利于交易者仓位的方向变动，导致账户净值低于维持保证金时，仓位会被[强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。协议首先尝试将平仓单发到订单簿。如果全部或部分平仓后达到维持保证金要求，剩余抵押品仍归交易者所有。
