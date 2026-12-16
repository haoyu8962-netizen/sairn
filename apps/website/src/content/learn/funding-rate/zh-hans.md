---
id: funding-rate
locale: zh-Hans
title: "什么是资金费？资金费如何支付？"
description: "了解 Hyperliquid 永续合约的资金费机制，包括资金费的用途、收付方向、资金费率的计算方式和支付频率。"
keyPoints:
  - "资金费是多头与空头之间定期收付的款项，用于使永续合约价格接近标的资产价格。"
  - "资金费率的正负决定支付方向。资金费率为正时，多头向空头支付。资金费率为负时，空头向多头支付。"
  - "资金费完全由交易双方直接收付。文档说明，资金费收付不收取手续费。"
  - "在 Hyperliquid，资金费每小时支付，资金费上限和结算间隔均与资产无关。"
revision: 1
translatedFrom: 1
rules: [R12, R11, R8, R5]
claims: []
answers:
  - group: "funding rate.what_is"
    anchor: what-is-funding
  - group: "funding rate.other"
    anchor: common-misconceptions
  - group: "funding rate.head"
    anchor: who-pays-whom
  - group: "underlying:bitcoin/funding rate.what_is"
    anchor: bitcoin-and-other-assets
  - group: "hyperliquid/funding rate.head"
    anchor: how-often-funding-is-paid
  - group: "funding rate.how_it_works"
    anchor: how-the-rate-is-set
  - group: "funding rate.guide_tutorial"
    anchor: reading-the-funding-rate
related: []
nativeReviewed: false
---

资金费是永续合约多头与空头之间定期收付的款项，用于使合约价格接近标的资产价格。在 Hyperliquid，资金费每小时支付，由资金费率的正负决定哪一方支付。

## 什么是资金费 {#what-is-funding}

根据 [Hyperliquid 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，加密资产永续合约采用资金费率机制，使合约价格保持在标的资产价格附近。

合约的多头或空头按资金费率定期向另一方支付资金费。

## 为什么需要资金费 {#why-funding-exists}

文档说明，资金费率旨在防止永续合约价格与标的资产价格出现过大偏差。

资金费率较高时，可能促使交易者建立反向仓位，从而使合约价格更接近标的资产的现货价格。

## 谁向谁支付资金费 {#who-pays-whom}

资金费率的正负决定哪一方支付。资金费率按 [Hyperliquid 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)中的公式计算。

- 资金费率为正时，多头向空头支付。
- 资金费率为负时，空头向多头支付。

资金费在多头和空头之间收付。文档说明，资金费完全由双方直接收付，期间不收取手续费。

## 资金费率如何计算 {#how-the-rate-is-set}

根据 [Hyperliquid 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，资金费率根据合约价格与标的资产现货价格之差计算。

资金费率由溢价和利率两部分组成。溢价反映永续合约价格与标的资产现货预言机价格之间的差异。文档规定了固定的利率项和每小时的资金费上限。

文档说明，每个验证者会按资产计算预言机价格，取各中心化交易所现货价格的加权中位数，权重取决于各交易所的流动性。

## 溢价如何采样 {#premium-sampling}

资金费中的溢价部分随永续合约价格与标的资产现货预言机价格之差变化。

资金费采用溢价的小时平均值。根据 Hyperliquid 文档，溢价每隔 5 秒采样。对该小时内的采样值取平均值。

## 资金费多久支付一次 {#how-often-funding-is-paid}

Hyperliquid 的资金费按固定时间表支付。

根据 Hyperliquid 文档，资金费公式计算的是 8 小时的资金费率。根据 Hyperliquid 文档，资金费的结算间隔为 1 小时。根据 Hyperliquid 文档，资金费每小时按计算所得资金费率的八分之一支付。

具体时间安排见 [Hyperliquid 文档的资金费说明](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。

## 资金费金额如何计算 {#how-much-is-paid}

根据 [Hyperliquid 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，每个结算间隔结束时，资金费按 `position_size * oracle_price * funding_rate` 计算。

文档规定，仓位数量按现货预言机价格换算为名义价值。标记价格不参与这项换算。

结算时，资金费计入或扣减合约持有者的余额。

## 比特币和其他资产 {#bitcoin-and-other-assets}

根据 [Hyperliquid 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，资金费上限和结算间隔均与资产无关，因此比特币永续合约与其他永续合约采用相同的上限和间隔。

每份合约的溢价随该合约的价格与其预言机价格之差变化。文档指出，计算所用的冲击名义价值及其他特定参数见各合约规格。

对于 HIP-3 永续合约，文档介绍了一种响应更灵敏的溢价公式，使部署方能通过资金费系数和利率设定更多样的资金费表现。

## 如何解读资金费率 {#reading-the-funding-rate}

资金费率的正负表明哪一方支付资金费。

1. 资金费率为正，多头向空头支付。
2. 资金费率为负，空头向多头支付。

资金费每小时支付，在每个结算间隔结束时计入或扣减合约持有者的余额。

溢价随永续合约价格与预言机价格之差波动，因此资金费率可能在两次结算之间发生变化。

## 常见误解 {#common-misconceptions}

- **交易场所不收取资金费。** 文档说明，资金费完全由交易双方直接收付，期间不收取手续费。
- **资金费不保证任何一方收到款项。** 持有者是支付还是收取资金费，取决于按文档公式计算所得的资金费率是正还是负。
- **标记价格不参与资金费计算。** 文档说明，仓位数量按现货预言机价格换算为名义价值。
