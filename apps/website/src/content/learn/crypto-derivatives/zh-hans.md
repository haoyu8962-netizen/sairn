---
id: crypto-derivatives
locale: zh-Hans
title: "加密衍生品入门指南"
description: "了解什么是加密衍生品、永续合约的保证金、杠杆、资金费、手续费和强平机制，以及交易前需要了解的风险。"
keyPoints:
  - "永续合约是没有到期日的衍生品。"
  - "永续合约通过多头和空头之间的资金费收付，使合约价格贴近标的资产的现货价格。"
  - "杠杆只在开仓时检查，账户净值低于维持保证金时会触发强平。"
  - "比特币永续合约的标的是基于比特币现货的预言机指数。"
revision: 1
translatedFrom: 1
rules: [R5, R12]
claims: []
answers:
  - group: "crypto derivatives.what_is"
    anchor: "what-are-crypto-derivatives"
  - group: "crypto derivatives.head"
    anchor: "what-are-crypto-derivatives"
  - group: "crypto derivatives.versus"
    anchor: "perpetuals-futures-and-options"
  - group: "crypto derivatives.risks_safe"
    anchor: "risks-before-trading"
  - group: "crypto derivatives.how_it_works"
    anchor: "how-a-perpetual-contract-works"
  - group: "underlying:bitcoin/crypto derivatives.head"
    anchor: "bitcoin-contracts"
  - group: "underlying:bitcoin/crypto derivatives.other"
    anchor: "bitcoin-contracts"
related: []
nativeReviewed: false
---

永续合约是没有到期日的衍生品。开仓需要保证金，合约价格通过资金费收付贴近标的资产的现货价格。账户净值低于维持保证金时会触发强平。

## 什么是加密衍生品 {#what-are-crypto-derivatives}

根据[合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)，永续合约是没有到期日的衍生品，依靠资金费收付使合约价格逐步趋近标的资产的现货价格。

## 永续合约如何运作 {#how-a-perpetual-contract-works}

根据[合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)，这里的永续合约采用线性结构。每份合约对应一个单位的标的现货资产，合约的标的是基于该现货资产的预言机指数。

开仓需要保证金。根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，开仓所需的保证金等于仓位数量乘以标记价格，再除以杠杆。

开仓时需要选择保证金模式，默认模式为全仓。采用逐仓保证金时，某项资产的抵押品仅用于该资产的仓位。该资产的仓位被强平时，不会影响其他逐仓仓位或全仓仓位。

根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，强平时，协议会先向订单簿发送平仓单，尝试平掉仓位。

## 杠杆 {#leverage}

杠杆决定仓位规模相对于开仓所需保证金的大小。[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)指出，协议只在开仓时检查杠杆。开仓后，交易者需要自行监控杠杆使用情况，以免触发强平。

## 资金费 {#funding}

资金费使合约价格贴近标的资产的价格。根据[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，资金费完全由多头和空头直接收付，收付时不收取手续费。多头向空头支付还是空头向多头支付，取决于资金费率的正负。资金费率按文档中的公式计算。资金费每小时支付。

## 挂单方与吃单方手续费 {#maker-and-taker-fees}

根据[手续费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees)，交易手续费按交易者在滚动窗口内的成交量计算，每天在 UTC 日终核定。永续合约交易和现货交易分别采用各自的手续费标准，每个档位都列明吃单方和挂单方各自的手续费率。文档还说明，挂单方返佣逐笔发放，每笔成交的返佣直接发到交易钱包。

[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)指出，强平不收取清算手续费。

## 强平 {#liquidation}

根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，当仓位遭遇不利的价格变动，导致账户净值低于维持保证金时，就会触发强平。

协议会先向订单簿发送平仓单，尝试平掉仓位。如果全部或部分平仓后达到维持保证金要求，剩余抵押品仍归交易者所有。

如果通过订单簿平仓未能成功，且账户净值进一步跌破更低的门槛，就会触发后备强平。后备强平时，维持保证金不会退还给交易者。

## 永续合约、期货与期权 {#perpetuals-futures-and-options}

- **永续合约**是一种没有到期日的衍生品，依靠资金费收付使合约价格趋近标的资产的现货价格。([合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications))

本指南介绍永续合约，不涉及交割合约或期权的规则。

## 比特币合约 {#bitcoin-contracts}

比特币永续合约的标的是基于比特币现货的预言机指数。([合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)) 合约规格指出，各合约特有的细节不多，并分别列出了 BTC 和 ETH 用于计算资金费的冲击名义价值。[资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)指出，资金费率上限和资金费的结算间隔都不因资产而异。

## 交易前需要了解的风险 {#risks-before-trading}

- 杠杆只在开仓时检查。开仓后，交易者需要自行监控杠杆使用情况，以免触发强平。([保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining))
- 账户净值低于维持保证金时会触发强平。后备强平时，维持保证金不会退还给交易者。([强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations))
- 全仓仓位触发后备强平时，交易者的所有全仓仓位及全部全仓保证金都会转给强平执行方。([强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations))
- 强平使用标记价格。标记价格综合外部交易所的价格和订单簿状态。市场波动较大或仓位杠杆较高时，标记价格可能与订单簿价格相差很大。([强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations))
- 开仓后，仓位的强平价格仍可能与实际触发强平的价格不同。资金费收付可能造成这种差异。对于全仓仓位，其他仓位的未实现盈亏变化也可能造成这种差异。([强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations))
- 资金费每小时支付，并在资金费结算时计入合约持有者的余额或从余额中扣除。仓位支付还是收取资金费，取决于资金费率的正负。([资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding))
