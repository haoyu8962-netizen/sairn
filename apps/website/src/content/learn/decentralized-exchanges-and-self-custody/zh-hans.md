---
id: decentralized-exchanges-and-self-custody
locale: zh-Hans
title: 去中心化交易所与自托管
description: 以 HyperCore 文档为例，说明链上订单簿如何运作，以及所引文档就签名和自托管说明了什么、未说明什么。
keyPoints:
  - 根据 Hyperliquid 文档，HyperCore 的委托、撤单、成交和强平均在链上进行。
  - HyperCore 为每种资产维护一个订单簿，并按价格优先、时间优先的顺序撮合委托。
  - HyperCore 文档指出，其订单簿的运作方式与中心化交易所的订单簿相似，且无需依赖链下订单簿。
  - 所引文档未说明账户密钥由谁持有、用户在哪个步骤签名，以及资产如何保管。
revision: 1
translatedFrom: 1
rules: [R12, R9, R14, R11, R5]
claims: []
answers:
  - group: decentralized exchange.head
    anchor: what-is-a-decentralized-exchange
  - group: decentralized exchange.what_is
    anchor: what-is-a-decentralized-exchange
  - group: decentralized exchange.how_it_works
    anchor: how-an-on-chain-order-book-works
  - group: custody.what_is
    anchor: signing-and-self-custody
  - group: decentralized exchange.versus
    anchor: compared-with-a-centralized-exchange
  - group: decentralized exchange.other
    anchor: faq
related: []
nativeReviewed: false
---

本文以 Hyperliquid 的 HyperCore 为例，介绍去中心化交易所。根据 Hyperliquid 文档，HyperCore 在链上维护订单簿，每笔委托、撤单、成交和强平都在链上透明地进行。所引文档未涉及账户密钥或签名，因此本文也不介绍这些内容。

## 什么是去中心化交易所 {#what-is-a-decentralized-exchange}

Hyperliquid 文档将 Hyperliquid 描述为一条以构建完全在链上运行的开放金融系统为愿景而创建的区块链（[关于 Hyperliquid](https://hyperliquid.gitbook.io/hyperliquid-docs)）。Hyperliquid 通过名为 HyperBFT 的共识算法保障安全（[HyperCore 概览](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/overview)）。

HyperCore 是 Hyperliquid 状态的一部分，包含完全在链上运行的永续合约订单簿和现货订单簿（[关于 Hyperliquid](https://hyperliquid.gitbook.io/hyperliquid-docs/about-hyperliquid)）。在 HyperCore 中，每笔委托、撤单、成交和强平都在链上透明地进行。

## 链上订单簿如何运作 {#how-an-on-chain-order-book-works}

HyperCore 的状态为每种资产包含一个订单簿（[订单簿](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)）。委托发送至订单簿后，只有价格是最小价格变动单位的整数倍、数量是最小数量变动单位的整数倍，才会被纳入订单簿。委托按价格优先、时间优先的顺序撮合。

对于永续合约资产，订单簿上的操作会引用清算模块，由该模块处理所有仓位和保证金检查。新委托提交时会进行保证金检查。每次撮合时，还会再次检查挂单方的保证金。

HyperCore 的一项核心设计原则是完全去中心化，由 HyperBFT 共识确定全网一致的交易顺序（[HyperCore 概览](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/overview)）。内存池和共识逻辑还能识别与 HyperCore 订单簿交互的交易所执行的操作（[订单簿文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)）。

## 签名与自托管 {#signing-and-self-custody}

本文引用的文档介绍了 Hyperliquid 区块链及其订单簿。文档未说明账户密钥由谁持有、用户在哪个步骤使用自己持有的密钥签名，以及资产如何保管。

因此，本文不解释自托管在该协议中如何运作，也不说明自托管涉及哪些责任，例如密钥丢失或泄露会带来什么后果。这些问题需要查阅专门说明相关内容的资料。

## 与中心化交易所的比较 {#compared-with-a-centralized-exchange}

Hyperliquid 文档指出，HyperCore 订单簿的运作方式与中心化交易所的订单簿相似（[订单簿](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)）。HyperCore 无需依赖链下订单簿（[HyperCore 概览](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/overview)）。

所引文档未比较 HyperCore 与中心化交易所在签名或资产保管方面的做法，因此本文也不作这方面的比较。

## 常见问题 {#faq}

**委托和成交会记录在链上吗？**
根据 Hyperliquid 文档，HyperCore 的每笔委托、撤单、成交和强平都在链上透明地进行。

**委托如何撮合？**
发送至 HyperCore 订单簿的委托按价格优先、时间优先的顺序撮合（[订单簿文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)）。

**本文会介绍如何保管密钥或签名吗？**
不会。所引文档未涉及密钥、签名或资产保管方式。
