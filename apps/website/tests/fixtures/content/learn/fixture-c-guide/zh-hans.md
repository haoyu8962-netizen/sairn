---
id: fixture-c-guide
locale: zh-Hans
title: "{{value:brand.name}} 怎样显示交易费用？一张表看懂"
description: "夹具文章：终端怎样显示基础吃单费率。"
keyPoints:
  - 基础吃单费率来自**费用配置**。
  - 成交额每天都在变。
  - 每个小节都有固定的锚点。
revision: 1
translatedFrom: 1
riskSentence: spot
rules: [R8]
claims: []
answers:
  - group: fixture-c.what_is
    anchor: what-the-rate-is
  - group: fixture-c.mark_price
    anchor: mark-price
related: [glossary/fixture-c-term, learn/fixture-c-other, learn/fixture-c-expired]
nativeReviewed: false
---

这一页夹具说明 {{value:brand.name}} 怎样显示交易费用。主 DEX 的基础吃单费率是 {{value:fee.taker.base}}。

## 费率是什么 {#what-the-rate-is}

费率是订单金额的一个比例。各档交易费率见 [Hyperliquid 官方费率表](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees)（英文）。资金费率是多空之间的另一种支付。

| 费用名称 | 由谁收取并在什么时候结算 | 怎样计算以及会不会随市场变化 | 在下单界面的哪个位置可以看到 |
|---|---|---|---|
| 吃单手续费 | 订单立即成交时由交易所按成交金额收取并当场结算 | 按成交金额乘以当前档位的吃单费率计算，档位随过去十四天的成交额变化 | 订单摘要里的预估手续费一行，提交之前会再显示一次 |
| 资金费 | 多空双方之间互相支付，每个整点结算一次，不归交易所所有 | 按持仓价值乘以当期资金费率计算，费率随永续价格和现货价格的差距变化 | 持仓列表的资金费一栏和市场信息里的预测资金费率 |

![订单摘要里预估手续费所在的位置](/learn-images/fixture-c-fee-breakdown.png)

*图：订单摘要里预估手续费的位置，提交订单之前和之后各显示一次。*

## 标记价格是什么？它和成交价为什么不一样？ {#mark-price}

标记价格决定未实现盈亏。

### 哪些地区不能用 {{value:brand.name}}

条款列出的受限地区不能使用这个界面，下单前请先阅读条款。

## 常见问题 {#faq}

### 每个市场的费率都一样吗？

不一样。HIP-3 市场可以调整费用，下单前请看订单摘要。

*本文只作测试夹具。*
