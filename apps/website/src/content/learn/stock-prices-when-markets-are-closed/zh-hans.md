---
id: stock-prices-when-markets-are-closed
locale: zh-Hans
title: 谁为参考股票价格的永续合约定价，文档如何说明股市休市
description: 了解谁为构建者部署的、参考股票价格的永续合约定义预言机，HIP-3 文档对股市休市说明了什么、哪些问题未作说明，以及标记价格、保证金和强平如何运作。
keyPoints:
  - 构建者部署的永续合约市场由该市场的部署者定义预言机，并由部署者负责设定预言机价格。
  - HIP-3 文档未说明标的股票市场休市期间为该市场定价的具体方法。
  - 保证金计算和强平均使用标记价格。账户净值低于维持保证金时会触发强平，仓位随后可能全部或部分平仓。
  - 此合约不是股份，也不赋予对该公司的任何所有权。
revision: 1
rules: [R4, R2, R5, R10, R11, R12, R14]
claims: []
answers:
  - group: 24/7 stock trading.head
    anchor: prices-while-the-stock-market-is-closed
  - group: 24/7 stock trading.other
    anchor: mark-price-margin-and-liquidation
  - group: hyperliquid/24/7 stock trading.other
    anchor: who-sets-the-price
related: []
translatedFrom: 1
nativeReviewed: false
---

在构建者部署的市场中，参考股票价格的永续合约使用该市场部署者定义的预言机。设定预言机价格是部署者运营该市场的一部分。HIP-3 文档未说明标的股票市场休市期间为这类市场定价的具体方法。保证金计算和强平均使用标记价格。

## 合约跟踪什么 {#what-the-contract-tracks}

在构建者部署的市场中，参考股票价格的永续合约使用由该市场部署者定义的预言机。此合约不是股份，也不赋予对该公司的任何所有权。部署者负责定义市场，包括定义预言机和制定合约规格（[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)）。

仓位以部署者的去中心化交易所所用的抵押资产作为担保。任何计价资产均可用作去中心化交易所的抵押资产（[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)）。部署者结算某项资产时，相关仓位按当时的标记价格结算（[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)）。

## 谁负责定价 {#who-sets-the-price}

根据 Hyperliquid 改进提案 HIP-3，Hyperliquid 协议允许构建者无需许可即可部署永续合约（[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)）。永续合约市场的部署者承担以下职责。

1. 定义市场，包括定义预言机和制定合约规格。
2. 运营市场，包括设定预言机价格和杠杆上限，以及在需要时结算市场。

HIP-3 市场沿用 HyperCore 技术栈，包括其保证金机制和订单簿（[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)）。

在协议层面，预言机的定义完全开放。HIP-3 文档指出，从数学角度看，永续合约最适合采用定义明确、难以操纵且具有经济意义的标的资产或数据源（[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)）。该文档还指出，部署者在推出市场前应仔细考虑边缘情况，因为部署者须为其 DEX 上推出的所有市场承担被罚没的风险。

## 文档如何说明股市休市 {#prices-while-the-stock-market-is-closed}

设定预言机价格属于部署者的市场运营职责，定义预言机则属于部署者的市场定义职责（[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)）。HIP-3 文档未说明标的股票市场休市期间为该市场定价的具体方法。

## 标记价格、保证金和强平 {#mark-price-margin-and-liquidation}

标记价格用于计算保证金和未实现盈亏，也用于强平（[稳健的价格指数](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)）。强平采用标记价格（[强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。

开仓所需的保证金等于仓位数量乘以标记价格，再除以杠杆（[保证金机制](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。

市场走势对交易者的仓位不利，导致账户净值低于维持保证金时，就会触发强平（[强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。一般情况下，系统会先按仓位的全部数量将平仓单发到订单簿，仓位可能全部或部分平仓。若待强平的仓位数量超过强平文档规定的阈值，系统起初只将部分仓位对应的平仓单发到订单簿。部分强平后会进入冷却期，期间发到订单簿的该交易者的强平单将涵盖整个仓位（[强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。如果仓位在全部或部分平仓后达到维持保证金要求，剩余抵押品仍归交易者所有。

## 需要留意的风险 {#risks-while-the-stock-market-is-closed}

1. HIP-3 文档未说明标的股票市场休市期间如何确定该市场的预言机价格。如果市场走势对交易者的仓位不利，导致账户净值低于维持保证金，就会触发强平，仓位可能全部或部分平仓（[强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。
2. 市场波动剧烈时，或对于高杠杆仓位，标记价格可能与订单簿价格存在显著差异（[强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。
3. 部署者可通过 `haltTrading` 操作结算某项资产。该操作会取消所有委托，并按当时的标记价格结算仓位。部署者也可通过该操作恢复交易（[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)）。
