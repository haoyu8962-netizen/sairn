---
id: what-are-perpetual-futures
locale: zh-Hans
title: "什么是永续合约？"
description: "用通俗语言解释永续合约，包括资金费如何让合约价格贴近标的资产价格、标记价格和预言机价格各有什么用途、杠杆如何放大盈利和亏损，以及仓位何时会被强平。"
keyPoints:
  - "永续合约是一种跟踪标的资产价格、没有到期日的衍生品合约。"
  - "多头和空头之间收付资金费，使合约价格贴近标的资产的现货价格。协议对这类收付不收取手续费。"
  - "预言机价格用于计算资金费率，标记价格用于计算保证金和未实现盈亏，以及判定强平。"
  - "杠杆会放大盈利和亏损。保证金不足以维持仓位时，仓位会被强平。"
  - "部分参数因合约而异，具体数值列在合约规格中。"
revision: 1
translatedFrom: 1
rules: [R5, R6, R8, R11, R12, R14]
claims: []
answers:
  - group: "perpetual futures.what_is"
    anchor: what-is-a-perpetual-future
  - group: "perpetual futures.head"
    anchor: what-is-a-perpetual-future
  - group: "perpetual futures.other"
    anchor: margin-and-leverage
  - group: "perpetual futures.how_it_works"
    anchor: funding
  - group: "underlying:bitcoin/perpetual futures.what_is"
    anchor: bitcoin-and-ethereum
  - group: "underlying:bitcoin/perpetual futures.how_it_works"
    anchor: bitcoin-and-ethereum
  - group: "underlying:ethereum/perpetual futures.what_is"
    anchor: bitcoin-and-ethereum
related: []
nativeReviewed: false
---

永续合约常被称为 perps，是一种跟踪标的资产价格、没有到期日的衍生品合约。由于没有到期日，永续合约依靠多头和空头之间收付的资金费，使合约价格贴近标的资产的现货价格。杠杆会放大盈利和亏损。保证金不足以维持仓位时，仓位会被强平。

## 什么是永续合约 {#what-is-a-perpetual-future}

Hyperliquid 的[合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)将其永续合约描述为没有到期日的衍生品。永续合约没有预定的交割结算日，依靠资金费使合约价格逐渐向标的资产的现货价格靠拢。

每份合约通过跟踪标的现货资产的预言机指数来反映该资产的价格。

## 多头与空头仓位 {#long-and-short}

持有多头仓位时，合约价格上涨会带来盈利，下跌会带来亏损。持有空头仓位时，合约价格下跌会带来盈利，上涨会带来亏损。

资金费也由多头和空头相互支付，具体机制见下一节。

## 资金费 {#funding}

永续合约没有到期日，因此依靠资金费使合约价格贴近标的资产价格。资金费由多头或空头中的一方向另一方支付。根据 Hyperliquid 的[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，资金费完全由双方直接收付，协议不收取手续费，也不从中抽成。

支付方向取决于资金费率的正负。资金费率为正时，多头向空头支付；为负时，空头向多头支付。资金费率中的溢价部分反映合约价格与预言机价格的偏差。资金费率按文档中的公式计算。

根据 Hyperliquid 文档，公式计算得出的是 8 小时的资金费率。根据同一份文档，资金费每小时支付，按计算结果的八分之一结算。

完整公式和溢价的计算方法见[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。

## 标记价格与预言机价格 {#mark-and-oracle-prices}

为降低市场操纵风险，协议结合订单簿数据和外部数据计算多种稳健价格。计算方法见[稳健价格指数](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)。

- **预言机价格。** 预言机价格用于计算资金费率。《稳健价格指数》将其描述为各中心化交易场所现货价格的加权中位数。合约规格指出，对某些合约而言，Hyperliquid 自身的现货市场是流动性最高的现货预言机价格来源。
- **标记价格。** 标记价格大致取以下各项的中位数：（一）按订单簿中间价与预言机价格之差的移动平均值调整后的预言机价格；（二）订单簿最优买价、最优卖价和最近成交价的中位数；（三）外部交易场所永续合约中间价的加权中位数。标记价格用于计算保证金和未实现盈亏，以及判定强平。

## 保证金与杠杆 {#margin-and-leverage}

开仓需要保证金。根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，所需保证金等于仓位数量乘以标记价格，再除以杠杆。仓位数量相同时，杠杆越高，所需保证金越少。

杠杆会放大盈利和亏损。价格变动幅度相同时，仓位盈亏的变动金额相同。保证金越少，这笔变动金额占保证金的比例就越大。价格朝有利方向变动时，盈利相对于保证金更大；朝不利方向变动时，亏损相对于保证金也更大。

协议只在开仓时检查杠杆。根据文档，开仓后由交易者自行监控杠杆使用情况，以避免强平。

## 强平 {#liquidation}

当价格走势对交易者的仓位不利，导致账户净值低于维持保证金时，保证金就不足以维持仓位，此时会触发强平。触发条件见[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。强平依据标记价格判定。订单簿在某一瞬间的单一价格无法决定是否触发强平。

根据强平文档，大多数强平通过直接向订单簿发送平仓单处理。当账户净值低于维持保证金时，协议会先尝试通过发到订单簿的平仓单关闭仓位。这些平仓单可能全部或部分平掉仓位。如果全部或部分平仓后重新满足维持保证金要求，剩余的抵押品仍归交易者所有。

如果通过订单簿平仓未能奏效，且账户净值进一步跌破强平文档规定的阈值，就会触发后备强平。该阈值低于维持保证金。发生后备强平时，维持保证金不会退还给交易者。

## 比特币和以太坊永续合约 {#bitcoin-and-ethereum}

[合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)列出了加密资产永续合约的规格。每份合约都是线性永续合约，以对应现货资产的预言机指数为标的。

部分参数因合约而异，资金费文档指向合约规格供读者查阅。合约规格将 BTC 和 ETH 的一项资金费参数与其他所有资产的对应参数分开列出。要确认某个市场的参数，请查阅该市场对应的合约规格。

资金费文档指出，资金费上限和资金费结算间隔均与资产无关。

## 延伸阅读 {#further-reading}

- Hyperliquid 的[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，介绍资金费率的计算方法。
- [稳健价格指数](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)，介绍标记价格和预言机价格。
- [保证金](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)和[强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。
- [合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)。
