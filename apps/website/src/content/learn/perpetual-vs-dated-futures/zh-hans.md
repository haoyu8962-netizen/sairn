---
id: perpetual-vs-dated-futures
locale: zh-Hans
title: "永续合约与交割合约有什么区别？"
description: "永续合约没有到期日，依靠资金费使合约价格逐渐向标的资产的现货价格靠拢。"
keyPoints:
  - "永续合约没有到期日，依靠资金费使合约价格贴近标的资产的现货价格。"
  - "资金费在多头与空头之间支付，支付过程中不收取手续费。"
  - "杠杆会同时放大盈利和亏损。"
  - "账户净值低于维持保证金时，可能触发强平。"
revision: 1
translatedFrom: 1
rules: [R5, R6, R8, R11, R12, R14]
claims: []
answers:
  - group: "perpetual futures.versus"
    anchor: perpetual-contracts
related: []
nativeReviewed: false
---

永续合约没有到期日，依靠资金费使合约价格逐渐向标的资产的现货价格靠拢（[合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)）。

## 永续合约 {#perpetual-contracts}

永续合约是没有到期日的衍生品（[合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)）。合约规格将交割和到期均列为不适用。

永续合约依靠资金费使合约价格逐渐向标的资产的现货价格靠拢。

## 资金费 {#funding}

资金费是一种使永续合约价格贴近标的资产价格的机制（[资金费](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)）。资金费由多头和空头直接相互支付，支付过程中不收取手续费。

资金费率的正负决定哪一方支付。资金费率按文档所列公式计算。

根据协议文档，资金费公式给出 8 小时的资金费率。同一文档说明，资金费每小时支付，按计算所得资金费率的八分之一结算。

## 保证金与杠杆 {#margin-and-leverage}

永续合约仓位需要保证金。开仓所需的保证金等于仓位数量乘以标记价格，再除以为该仓位设定的杠杆（[保证金机制](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。杠杆越高，持有同样的仓位所需的保证金就越少，盈利和亏损相对于已投入的保证金也都会放大。

开仓后，交易者应自行监控杠杆使用情况，以避免强平。

## 强平 {#liquidation}

当行情变动对交易者的仓位不利，导致账户净值低于维持保证金时，就会触发强平（[强平机制](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。系统会先尝试通过发到订单簿上的平仓单平仓。如果全部或部分平仓后达到了维持保证金要求，剩余抵押品仍归交易者所有。

如果账户净值跌破文档规定的阈值，且未能通过订单簿完成强平，就会触发兜底强平。该阈值按维持保证金的一定比例设定。兜底强平时，维持保证金不会退还给交易者。

强平使用标记价格。标记价格综合了外部中心化交易所的价格与订单簿状态。

## 如何选择 {#choosing-between-them}

本文引用的协议文档介绍了比较中的永续合约。永续合约没有到期日，依靠资金费使合约价格逐渐向标的资产的现货价格靠拢（[合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)）。本文对两类合约不作优劣排序。
