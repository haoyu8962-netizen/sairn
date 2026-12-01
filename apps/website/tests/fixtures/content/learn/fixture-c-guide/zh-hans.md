---
id: fixture-c-guide
locale: zh-Hans
title: "{{value:brand.name}} 怎样显示交易费用"
description: "夹具文章：终端怎样显示基础吃单费率。"
keyPoints:
  - 基础吃单费率来自费用配置。
  - 成交额每天都在变。
  - 每个小节都有固定的锚点。
revision: 1
translatedFrom: 1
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

## 标记价格怎样使用 {#mark-price}

标记价格决定未实现盈亏。

## 常见问题 {#faq}

### 每个市场的费率都一样吗？

不一样。HIP-3 市场可以调整费用，下单前请看订单摘要。
