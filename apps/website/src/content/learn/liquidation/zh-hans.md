---
id: liquidation
locale: zh-Hans
title: "什么是强平，什么时候会触发"
description: "了解 Hyperliquid 协议的强平机制，包括触发条件、如何通过订单簿平仓、兜底强平机制，以及交易者可能遭受的损失。"
keyPoints:
  - "当用于判断仓位是否满足维持保证金要求的净值低于该要求时，就会触发强平。全仓仓位按账户价值计算，逐仓仓位按逐仓保证金计算。"
  - "协议先将平仓单发到订单簿，尝试平掉达到强平条件的仓位。如果平仓后满足维持保证金要求，剩余抵押品仍归交易者所有。"
  - "如果通过订单簿强平未能成功，而账户净值进一步降至维持保证金的某个较低比例以下，就会触发兜底强平，把仓位和保证金转给强平方。"
  - "兜底强平不会退还维持保证金，因此交易者可能损失被强平仓位对应的全部保证金。"
  - "开仓后，资金费仍可能使预估强平价格与实际强平价格不同。对全仓仓位而言，其他仓位的未实现盈亏变化也可能造成这种差异。"
revision: 1
translatedFrom: 1
rules: [R5, R6]
claims: []
answers:
  - group: liquidation.what_is
    anchor: what-is-liquidation
  - group: liquidation.head
    anchor: what-is-liquidation
  - group: underlying:bitcoin/liquidation.what_is
    anchor: when-liquidation-happens
  - group: liquidation.how_it_works
    anchor: how-liquidation-works
  - group: hyperliquid/liquidation.head
    anchor: how-liquidation-works
  - group: hyperliquid/liquidation.how_it_works
    anchor: backstop-liquidation
  - group: liquidation.token_investment
    anchor: after-liquidation
  - group: liquidation.other
    anchor: liquidation-figures
  - group: liquidation.risks_safe
    anchor: reducing-risk
related: []
nativeReviewed: false
---

强平是协议处理净值已不足以满足维持保证金要求的仓位的机制。Hyperliquid 协议会先将平仓单发到订单簿，尝试平掉这些仓位。如果通过订单簿强平未能成功，而账户净值进一步降至维持保证金的某个较低比例以下，就会触发兜底强平。交易者可能损失被强平仓位对应的全部保证金。

## 什么是强平 {#what-is-liquidation}

根据 [Hyperliquid 强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，当价格朝不利于交易者仓位的方向变动，导致账户净值低于维持保证金时，就会触发强平。净值的计算口径取决于保证金模式，后续如何处理则取决于能否通过订单簿平仓。下文分别说明这些情况。

## 什么时候会触发强平 {#when-liquidation-happens}

根据 [Hyperliquid 保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，强平的触发条件取决于仓位的保证金模式。

- 对于全仓仓位，当包含未实现盈亏在内的账户价值低于维持保证金比例与未平仓仓位总名义价值的乘积时，就会触发强平。
- 逐仓仓位也按维持保证金要求判断是否触发强平，计算时只考虑该仓位的逐仓保证金和名义价值。

维持保证金要求因资产而异。

强平以标记价格为准。标记价格综合了外部交易所的价格与 Hyperliquid 的订单簿状态。在波动剧烈时，或涉及高杠杆仓位时，标记价格可能与订单簿上的价格相差较大。

## 如何理解强平价格 {#liquidation-price}

[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)所述的预估强平价格可能与实际强平价格不同。

- 成交前，订单簿的流动性会变化，因此此时的预估强平价格可能与成交后按实际仓位计算的预估值不同。
- 开仓后，预估值以已确定的持仓均价为基础，但仍可能因资金费而与实际强平价格不同。对全仓仓位而言，其他仓位的未实现盈亏变化也可能造成这种差异。

文档还给出了计算强平价格的精确公式，并建议用该公式精确监控强平情况。

## 全仓与逐仓保证金 {#cross-and-isolated}

根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，全仓是默认的保证金模式。全仓保证金可在账户内的全仓仓位之间通用，具体适用于哪些仓位取决于文档所述的账户抽象模式。逐仓模式下，某项资产的抵押品仅用于该资产。某个逐仓仓位被强平时，其他逐仓仓位和全仓仓位不受影响。全仓强平或其他逐仓仓位的强平也不会影响该逐仓仓位。

杠杆对全仓仓位和逐仓仓位强平价格的影响不同。

- 对于全仓仓位，实际强平价格与所设杠杆无关。设定较低的杠杆会占用更多抵押品。
- 对于逐仓仓位，强平价格取决于所设杠杆，因为分配给仓位的逐仓保证金数额取决于设定的初始保证金。

## 如何通过订单簿强平 {#how-liquidation-works}

根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，当账户净值低于维持保证金时，协议会先将平仓单发到订单簿，尝试全部或部分平掉仓位。如果全部或部分平仓后满足维持保证金要求，剩余抵押品仍归交易者所有。

对于达到强平条件且仓位数量超过文档所定阈值的仓位，发到订单簿的平仓单只覆盖部分仓位，冷却期内除外。如果交易者的任何仓位在某个区块内被部分强平，该区块结束后就会进入冷却期。在此期间，针对该交易者的强平单覆盖相应仓位的全部数量。

## 订单簿未能完成强平时的兜底机制 {#backstop-liquidation}

如果通过订单簿强平未能成功，而账户净值进一步降至维持保证金的某个较低比例以下，就会触发兜底强平。根据[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，兜底强平时，由协议的强平方接管仓位。

- 全仓仓位触发兜底强平时，交易者的全部全仓仓位和全仓保证金都会转给强平方。
- 逐仓仓位触发兜底强平时，该仓位及其逐仓保证金会转给强平方，交易者的全仓仓位和全仓保证金不受影响。

## 强平后会怎样 {#after-liquidation}

交易者最终还剩多少抵押品，取决于强平如何进行。交易者可能损失被强平仓位对应的全部保证金。

- 如果通过订单簿平仓后满足维持保证金要求，剩余抵押品仍归交易者所有。
- 兜底强平时，维持保证金不会退还给交易者。
- 如果全仓仓位触发兜底强平，而交易者没有逐仓仓位，账户净值最终会归零。

这些结果见[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。

## 关于强平规模的数据 {#liquidation-figures}

本文仅介绍[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)所述的强平机制，不提供强平统计或历史强平数据。

## 如何降低强平风险 {#reducing-risk}

根据[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，协议仅在开仓时检查杠杆。开仓后，交易者需自行监控杠杆使用情况，以避免强平。对于未实现盈亏为负的仓位，文档列举的做法包括部分或全部平仓、为逐仓仓位增加保证金，以及在持有全仓仓位时向账户补充 USDC。

[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)还指出，为避免损失维持保证金，交易者可以在标记价格达到强平价格前平仓。文档也建议使用精确公式来精确监控强平情况。
