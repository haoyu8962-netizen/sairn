---
id: mark-price-and-oracle-price
locale: zh-Hans
title: 标记价格与预言机价格
description: 了解永续合约的预言机价格和标记价格各自是什么、有何用途，以及它们为何可能彼此不同，也可能不同于订单簿价格。
keyPoints:
  - 预言机价格是验证者根据外部交易所的现货价格计算的加权中位数，用于计算资金费。
  - 标记价格取多项价格的中位数，其中包括基于预言机价格的估算值、Hyperliquid 最优买价、最优卖价和最新成交价三者的中位数，以及外部永续合约中间价的加权中位数。
  - 标记价格用于计算保证金、强平和计算未实现盈亏。
  - 在 HIP-3 市场，部署方定义预言机并设定预言机价格。
revision: 1
translatedFrom: 1
rules:
  - R4
claims: []
answers:
  - group: oracle price.what_is
    anchor: what-is-oracle-price
  - group: oracle price.head
    anchor: what-is-oracle-price
  - group: hyperliquid/oracle price.head
    anchor: what-is-oracle-price
  - group: oracle price.other
    anchor: oracle-price-uses
  - group: mark price.what_is
    anchor: what-is-mark-price
  - group: mark price.head
    anchor: what-is-mark-price
  - group: hyperliquid/mark price.head
    anchor: what-is-mark-price
  - group: mark price.price_market_data
    anchor: what-is-mark-price
  - group: hyperliquid/mark price.other
    anchor: mark-price-uses
  - group: mark price.versus
    anchor: mark-oracle-last-trade
  - group: oracle price.risks_safe
    anchor: oracle-price-risks
related: []
nativeReviewed: false
---

预言机价格由验证者根据外部中心化交易所的现货价格计算。Hyperliquid 文档说明，预言机价格用于计算资金费率。标记价格取多项价格的中位数，其中包括基于预言机价格的估算值、Hyperliquid 最优买价、最优卖价和最新成交价三者的中位数，以及外部永续合约中间价的加权中位数。标记价格用于计算保证金、强平和计算未实现盈亏。在 HIP-3 市场，部署方定义预言机并设定预言机价格。

## 什么是预言机价格 {#what-is-oracle-price}

根据 [Hyperliquid 的稳健价格指数文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)，协议根据订单簿与外部数据得出多种稳健价格，以尽量降低市场操纵风险。预言机价格就是其中一种。

[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)说明，每个验证者都按资产计算预言机价格，取各中心化交易所现货价格的加权中位数，权重取决于各交易所的流动性。稳健价格指数文档指出，这个加权中位数完全独立于 Hyperliquid 自身的市场数据，因此具有稳健性。

验证者定期发布新的预言机价格。

## 预言机价格有什么用途 {#oracle-price-uses}

根据 [Hyperliquid 的稳健价格指数文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)，预言机价格用于计算资金费率。资金费是多头与空头之间定期收付的款项。[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)说明，资金费率旨在防止永续合约与标的资产之间出现过大的价格差异。资金费中的溢价部分随永续合约价格与标的资产现货预言机价格之差而变动。多头向空头支付还是空头向多头支付，取决于资金费率的正负。资金费率按资金费文档中的公式计算。

根据 Hyperliquid 文档，溢价每隔 5 秒采样。

根据资金费文档，在结算间隔结束时，资金费等于仓位数量乘以预言机价格，再乘以资金费率。文档指出，将仓位数量换算为名义价值时，使用的是现货预言机价格，不是标记价格。

## 标记价格如何计算 {#what-is-mark-price}

[稳健价格指数文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)将标记价格定义为一组价格的中位数。通常使用以下输入项。

- 预言机价格加上 Hyperliquid 中间价与预言机价格之差的指数移动平均值。
- Hyperliquid 最优买价、最优卖价和最新成交价三者的中位数。
- 多家外部中心化交易所的永续合约中间价的加权中位数。

如果其中一项缺失而其余各项均存在，文档规定，要把 Hyperliquid 最优买价、最优卖价和最新成交价三者中位数的指数移动平均值也纳入计算。

文档将标记价格描述为对永续合约公允价格的无偏、稳健估计。验证者每次发布新的预言机价格时，标记价格也随之更新。

## 标记价格有什么用途 {#mark-price-uses}

根据[稳健价格指数文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)，标记价格用于计算保证金、强平和计算未实现盈亏。

- **计算保证金。** 根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，开仓所需的保证金等于仓位数量乘以标记价格，再除以该仓位设定的杠杆。
- **强平。** 根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，强平使用综合了外部中心化交易所价格与 Hyperliquid 订单簿状态的标记价格。这种做法比仅使用某一时点的订单簿价格更稳健。
- **计算未实现盈亏。** 未实现盈亏根据标记价格计算。
- **结算 HIP-3 资产。** 根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，部署方对某项资产进行结算时，相关仓位按当时的标记价格结算。

## 标记价格、预言机价格、最新成交价和订单簿价格 {#mark-oracle-last-trade}

| 价格 | 文档中的定义 | 用途 |
| --- | --- | --- |
| 预言机价格 | 由验证者计算的外部中心化交易所现货价格的加权中位数 | 计算资金费率，并在计算资金费时将仓位数量换算为名义价值 |
| 标记价格 | 多项价格的中位数，其中包括基于预言机价格的估算值、Hyperliquid 最优买价、最优卖价和最新成交价三者的中位数，以及外部永续合约中间价的加权中位数。其中一项缺失时，另纳入一项移动平均值 | 计算保证金、强平和计算未实现盈亏 |
| 最新成交价 | Hyperliquid 最近一笔成交的价格 | 与最优买价和最优卖价一起取中位数，所得中位数用于计算标记价格 |
| 订单簿价格 | Hyperliquid 订单簿上的价格 | 订单簿价格不是标记价格的一项独立输入。强平文档将它与标记价格作了对比 |

文档将预言机价格和标记价格都列为稳健价格指数。最新成交价不单独用于计算标记价格。它与最优买价和最优卖价一起取中位数，所得中位数计入标记价格。纳入额外输入项时，这个中位数的移动平均值也计入标记价格。

## 这些价格为什么可能不同 {#why-prices-differ}

预言机价格完全独立于 Hyperliquid 的市场数据。标记价格还会纳入 Hyperliquid 自身的市场数据，例如最优买价、最优卖价和最新成交价三者的中位数，以及外部永续合约中间价的加权中位数。

[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)指出，在波动率较高时，或涉及高杠杆仓位时，标记价格可能与订单簿价格相差很大。

文档将资金费描述为使合约价格向标的资产价格靠拢的机制。[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)指出，资金费率较高时，可能促使交易者建立反向仓位，有助于让合约价格更接近标的资产的现货价格。

## 部署方市场的价格与休市时定价 {#deployer-market-prices}

根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，永续合约市场的部署方负责定义和运营 HIP-3 市场。市场定义包括定义预言机和制定合约规格。市场运营包括设定预言机价格，以及在必要时结算市场。

本文引用的文档没有说明标的市场休市期间是否另有价格来源。文档明确指出，在 HIP-3 市场，设定预言机价格是部署方运营市场的一项职责。

## 预言机价格有哪些风险需要留意 {#oracle-price-risks}

- **稳健性设计。** 文档指出，协议采用基于订单簿和外部数据的稳健价格，以尽量降低市场操纵风险。预言机价格具有稳健性，因为它独立于 Hyperliquid 的市场数据。
- **HIP-3 市场的预言机选择。** HIP-3 文档指出，协议层对预言机的形式不作限制。从数学上看，永续合约最适合参考定义明确、难以操纵且具有实际经济意义的标的资产或数据源。文档还指出，多数价格指数不适合作为永续合约的预言机价格来源。
- **部署方的责任。** HIP-3 文档指出，部署方在上线市场前应仔细考虑边缘情形，因为其 DEX 上线的所有市场都可能使部署方面临罚没。
- **标记价格与订单簿价格。** 在波动率较高时，或涉及高杠杆仓位时，标记价格可能与订单簿价格相差很大。强平文档建议使用确切公式来准确监测强平。
- **资金费使用预言机价格。** 计算资金费时，将仓位数量换算为名义价值所用的是现货预言机价格，不是标记价格。

## 强平简介 {#liquidation}

根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，当行情朝不利于交易者仓位的方向变动，导致账户净值低于维持保证金时，就会触发强平。文档说明，强平时会先将平仓单发到订单簿，相关仓位可能全部或部分平仓。如果平仓后已满足维持保证金要求，剩余的抵押品仍归交易者所有。

同一文档指出，强平以标记价格为依据，单一时点的订单簿价格不作为强平依据。
