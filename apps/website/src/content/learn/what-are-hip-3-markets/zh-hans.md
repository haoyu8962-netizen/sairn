---
id: what-are-hip-3-markets
locale: zh-Hans
title: "什么是 HIP-3 市场，由谁部署并负责？"
description: "介绍 Hyperliquid 的 HIP-3 市场、部署方如何部署和运营永续 DEX、部署方须遵守哪些协议规则，以及各市场由谁负责。"
keyPoints:
  - "HIP-3 市场是由构建者在 Hyperliquid 部署和运营的永续合约市场。"
  - "每个永续 DEX 都有独立的保证金机制、订单簿和部署者设置，由部署方设定预言机价格和杠杆限制。"
  - "根据协议规则，部署方必须质押 HYPE。验证者可以投票决定是否罚没。"
  - "作为部署方，trade[XYZ] 负责自己的市场，Hyperliquid 协议提供共享的交易基础设施。"
revision: 1
translatedFrom: 1
rules:
  - R1
claims: []
answers:
  - group: hip-3.what_is
    anchor: what-traders-need-to-know
  - group: hip-3.head
    anchor: who-is-responsible
  - group: hip-3.how_it_works
    anchor: what-a-deployer-sets
  - group: hip-3.other
    anchor: deployer-requirements-auctions-and-slashing
  - group: hip-3/perpetual futures.head
    anchor: what-traders-need-to-know
  - group: hip-3/perpetual futures.other
    anchor: what-a-deployer-sets
  - group: hip-3/oracle price.head
    anchor: what-a-deployer-sets
  - group: hip-3.news
    anchor: deployer-requirements-auctions-and-slashing
  - group: deployer:trade.xyz.head
    anchor: trade-xyz-as-a-deployer
  - group: deployer:trade.xyz.what_is
    anchor: trade-xyz-as-a-deployer
  - group: deployer:trade.xyz.other
    anchor: trade-xyz-as-a-deployer
  - group: deployer:trade.xyz.versus
    anchor: trade-xyz-as-a-deployer
related: []
nativeReviewed: false
---

HIP-3 是一项 Hyperliquid 改进提案，允许构建者在 Hyperliquid 自行部署永续合约市场，无须由协议决定是否上架。每个 HIP-3 市场都属于一个由部署方运营的永续 DEX。部署方定义并运营自己的市场，Hyperliquid 协议提供共享的 HyperCore 交易基础设施。

## 交易者需要了解什么 {#what-traders-need-to-know}

根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，每个永续 DEX 都有独立的保证金机制、订单簿和部署者设置。

各市场的预言机价格和杠杆限制由该市场的部署方设定，因此不同市场、不同部署方的设置可能有所不同。

部署方可以暂停某个资产的交易。根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，暂停交易时，所有委托都会被取消，仓位按当时的标记价格结算。部署方之后可以恢复该资产的交易。

## 谁负责 HIP-3 市场 {#who-is-responsible}

根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，永续合约市场的部署方负责定义和运营该市场。市场定义包括预言机定义和合约规格，市场运营包括设定预言机价格和杠杆限制，以及在需要时对市场进行结算。

{{value:brand.name}} 不审核、选择或背书任何 HIP-3 市场。每个 HIP-3 市场都会显示部署方的全称。

有关市场设计或运营的问题，由该市场的部署方负责解答。

## 部署方设定哪些内容 {#what-a-deployer-sets}

部署方为自己的每个市场选择预言机。[HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)指出，定义清晰、难以操纵且具有重要经济意义的标的资产或数据源最适合用于永续合约。

任何计价资产都可以用作永续 DEX 的抵押品。部署方为各市场设定杠杆限制。

根据 [Hyperliquid 手续费页面](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees)，部署方可以通过额外的手续费分成机制，为自己的市场设定不同的 Hyperliquid 手续费，并保留其中一部分。

## 部署方要求、拍卖与罚没 {#deployer-requirements-auctions-and-slashing}

部署方须先质押 HYPE，才能部署永续 DEX。根据 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，主网的数额为 500,000 HYPE。文档预计，随着基础设施逐渐成熟，该要求会逐步降低。

部署方质押要求在部署方的 DEX 部署后仍须维持一段最短期限。根据 HIP-3 文档，这一期限至少为 183 天。

即使部署方已发起解押，部署方已质押的 HYPE 在部署方的解押等待期内仍可能被罚没。根据 HIP-3 文档，这段等待期为 7 天。

根据 HIP-3 文档，任何永续 DEX 部署的前 3 个资产均无须参加拍卖。后续资产须通过所有永续 DEX 共用的荷兰式拍卖机制。

验证者通过投票决定罚没数额。HIP-3 文档给出了一般指引。异常输入若导致无效状态转换或网络长时间停机，罚没比例最高为 100%；异常输入若导致网络短暂停机，罚没比例最高为 50%；无效输入若导致网络质量下降或出现性能问题，罚没比例最高为 20%。罚没依据技术后果判定，不区分行为源于恶意还是操作不当。罚没的 HYPE 会被销毁，不会分发给受影响的用户。

## trade[XYZ] 作为部署方 {#trade-xyz-as-a-deployer}

trade[XYZ] 是 HIP-3 市场的部署方。根据其[文档](https://docs.trade.xyz/)，trade[XYZ] 通过 HIP-3 部署永续合约市场，涵盖股票指数、大宗商品和货币。

作为部署方，trade[XYZ] 负责定义和运营自己的市场，包括预言机定义、合约规格、预言机价格、杠杆限制，以及这些市场需要进行的结算。

Hyperliquid 协议负责提供共享基础设施。HIP-3 市场沿用 HyperCore 的技术体系，包括其保证金机制和订单簿。如果市场运营出现异常，Hyperliquid 验证者可以投票决定是否对部署方执行罚没。

trade[XYZ] 的文档还指出，其界面不持有用户资产，也不运营 HyperCore。
