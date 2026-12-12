---
id: pre-ipo-perpetuals
locale: zh-Hans
title: "HIP-3 的 Pre-IPO 永续合约如何处理预言机定价、资金费与结算"
description: "介绍通过 HIP-3 部署的 Pre-IPO 永续合约如何运作，包括部署方定义和运营市场的职责、预言机的作用、多头与空头之间如何收付资金费，以及部署方如何通过结算平仓。"
keyPoints:
  - "在 HIP-3 市场中，部署方定义预言机并设定预言机价格。"
  - "在 HIP-3 市场中，预言机的定义和合约规格都由部署方在定义市场时确定。"
  - "资金费由哪一方支付取决于资金费率的正负，资金费率按 Hyperliquid 文档中的公式计算。"
  - "HIP-3 部署方结算某项资产时，所有委托都会取消，仓位按当前标记价格结算。"
revision: 1
translatedFrom: 1
rules:
  - R2
  - R3
claims: []
answers:
  - group: "pre-ipo perps.what_is"
    anchor: what-is
  - group: "pre-ipo perps.head"
    anchor: what-is
  - group: "pre-ipo perps.how_it_works"
    anchor: reference-price
  - group: "pre-ipo shares.what_is"
    anchor: what-is
  - group: "deployer:trade.xyz/pre-ipo shares.head"
    anchor: reference-price
  - group: "underlying:anthropic/pre-ipo perps.head"
    anchor: company-questions
  - group: "underlying:anthropic/pre-ipo shares.price_market_data"
    anchor: quote-units
  - group: "underlying:anthropic/hyperliquid.head"
    anchor: company-questions
  - group: "underlying:anthropic/hyperliquid.price_market_data"
    anchor: quote-units
  - group: "underlying:anthropic/hyperliquid.token_investment"
    anchor: what-is
  - group: "underlying:anthropic/perpetual futures.head"
    anchor: funding
  - group: "underlying:anthropic/perpetual futures.price_market_data"
    anchor: reference-price
  - group: "underlying:anthropic/deployer:trade.xyz.head"
    anchor: reference-price
  - group: "underlying:anthropic/deployer:entropy.head"
    anchor: reference-price
  - group: "underlying:openai/pre-ipo shares.price_market_data"
    anchor: quote-units
  - group: "underlying:openai/hyperliquid.head"
    anchor: company-questions
  - group: "underlying:openai/hyperliquid.price_market_data"
    anchor: quote-units
  - group: "underlying:openai/perpetual futures.head"
    anchor: funding
  - group: "underlying:oura/pre-ipo shares.price_market_data"
    anchor: quote-units
  - group: "underlying:oura/hyperliquid.head"
    anchor: company-questions
  - group: "underlying:oura/perpetual futures.head"
    anchor: settlement
related: []
nativeReviewed: false
---

通过 HIP-3 部署的 Pre-IPO 永续合约是 HIP-3 市场中的一种永续合约。在 HIP-3 市场中，部署方定义预言机并设定预言机价格。资金费在多头与空头之间收付，支付方向取决于资金费率的正负。HIP-3 市场的部署方结算某项资产时，所有委托都会取消，仓位按当前标记价格结算。

## 什么是 Pre-IPO 永续合约 {#what-is}

HIP-3 是一项 Hyperliquid 改进提案，Hyperliquid 协议据此支持构建者无需许可即可部署永续合约。以这种方式部署的 Pre-IPO 永续合约就属于这类永续合约。根据 HIP-3 文档，永续合约市场的部署方负责定义市场，包括定义预言机和制定合约规格。

该合约不是股份，也不赋予对该公司的任何所有权。

## HIP-3 市场的预言机 {#reference-price}

根据 HIP-3 文档，HIP-3 市场的部署方负责运营市场，包括设定预言机价格和杠杆上限，并在需要时结算市场。

HIP-3 文档指出，协议层对预言机的定义完全开放。文档还指出，从数学上看，最适合永续合约的是定义明确、难以操纵且具有实际经济意义的标的资产或数据源。

## HIP-3 市场如何定义 {#quote-units}

根据 HIP-3 文档，HIP-3 市场的预言机定义和合约规格都由部署方在定义市场时确定。同一份文档指出，协议层对预言机的定义完全开放。

## 资金费如何运作 {#funding}

资金费是永续合约的多头或空头定期向另一方支付的款项。根据 Hyperliquid 文档，资金费率旨在防止永续合约与标的资产之间出现过大的价格差异。

资金费率中的溢价部分反映合约价格与预言机价格之差。文档指出，HIP-3 永续合约采用响应更灵敏的溢价公式。

资金费率按文档中的公式计算，其正负决定支付方向。资金费率为正时，多头向空头支付。资金费率为负时，空头向多头支付。

根据 Hyperliquid 文档，资金费公式算出的是 8 小时的资金费率。资金费每小时按计算结果的八分之一支付。

完整公式见 [Hyperliquid 资金费文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。

## 结算如何运作 {#settlement}

根据 HIP-3 文档，部署方可使用 `haltTrading` 操作结算某项资产。结算会取消所有委托，并按当前标记价格结算仓位。同一操作也可用于恢复交易，从而让该资产得以循环利用。

## 涉及特定公司的问题 {#company-questions}

如果 Pre-IPO 永续合约以某家公司命名并通过 HIP-3 部署，本页介绍的 HIP-3 机制同样适用。该市场的部署方定义预言机并设定预言机价格。资金费在多头与空头之间收付，支付方向取决于资金费率的正负。部署方结算时，所有委托都会取消，仓位按当前标记价格结算。
