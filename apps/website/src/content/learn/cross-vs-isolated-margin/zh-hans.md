---
id: cross-vs-isolated-margin
locale: zh-Hans
title: "全仓与逐仓保证金的区别"
description: "了解 Hyperliquid 上的全仓与逐仓保证金、初始保证金和维持保证金的作用、保证金不足时会发生什么，以及各模式的风险。"
keyPoints:
  - "在全仓模式下，保证金在符合文档所列条件的全仓仓位之间通用。在逐仓保证金模式下，某项资产的抵押品仅用于该资产。"
  - "逐仓仓位被强平时，其他逐仓仓位和全仓仓位不受影响。"
  - "初始保证金是开仓所需的保证金，维持保证金决定仓位何时触发强平。"
  - "两种保证金模式各有风险。"
revision: 1
translatedFrom: 1
rules: [R5, R6, R11, R12, R14]
claims: []
answers:
  - group: margin.what_is
    anchor: what-is-margin
  - group: margin.other
    anchor: faq
  - group: margin.versus
    anchor: cross-vs-isolated
  - group: margin.head
    anchor: cross-vs-isolated
  - group: margin.how_to_trade
    anchor: choosing-margin-mode
  - group: margin.how_it_works
    anchor: initial-and-maintenance-margin
  - group: hyperliquid/margin.other
    anchor: hip-3-markets
  - group: hyperliquid/margin.head
    anchor: choosing-margin-mode
  - group: hyperliquid/margin.requirements
    anchor: initial-and-maintenance-margin
  - group: margin.risks_safe
    anchor: risks-of-each-mode
related: []
nativeReviewed: false
---

在 Hyperliquid 上，全仓模式下的保证金可在符合条件的全仓仓位之间通用，逐仓保证金模式下某项资产的抵押品仅用于该资产。两种模式的强平影响范围不同。逐仓仓位被强平时，其他逐仓仓位和全仓仓位不受影响。

## 什么是保证金 {#what-is-margin}

保证金是为仓位提供担保的抵押品。在 Hyperliquid 上，开仓需要保证金，所需金额等于仓位数量乘以标记价格，再除以该仓位设定的杠杆。参见[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。

开仓时需选择保证金模式。该模式决定仓位使用的保证金是在符合条件的全仓仓位之间通用，还是仅用于该资产。

## 全仓 {#cross-margin}

全仓模式下，保证金可在符合条件的全仓仓位之间通用，从而最大限度地提高资金利用率。哪些全仓仓位之间可以通用保证金，取决于账户抽象模式等条件。参见[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。

全仓仓位占用的初始保证金不能移出。全仓仓位的未实现盈亏会自动计入新仓位可用的初始保证金。

## 逐仓保证金 {#isolated-margin}

在逐仓保证金模式下，某项资产的抵押品仅用于该资产。逐仓仓位开立后，可以增加或移出保证金。该仓位的未实现盈亏计入其额外保证金。

部分资产采用严格逐仓模式。该模式沿用逐仓保证金机制，但不能从仓位中移出保证金。平仓时，保证金按平仓比例移出。参见[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。

## 全仓与逐仓的亏损影响范围 {#cross-vs-isolated}

两种模式的主要区别在于强平的影响范围。

- **逐仓保证金**。某项逐仓资产被强平时，其他逐仓仓位和全仓仓位不受影响。同样，全仓强平或其他逐仓仓位的强平也不影响原有逐仓仓位。参见[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。
- **全仓**。保证金可在符合条件的全仓仓位之间通用。当计入未实现盈亏的账户净值低于未平仓仓位名义价值总额对应的维持保证金要求时，全仓仓位会被强平。

全仓仓位触发兜底强平时，交易者的所有全仓仓位和全仓保证金都会转给强平接管方。逐仓仓位触发兜底强平时，转给强平接管方的只有该逐仓仓位及其逐仓保证金，交易者的全仓保证金和全仓仓位不受影响。参见[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。

## 初始保证金与维持保证金 {#initial-and-maintenance-margin}

**初始保证金**是开仓所需的保证金。杠杆仅在开仓时核验。开仓后，交易者需自行监控杠杆使用情况，以免因强平遭受亏损。参见[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。

只有当剩余保证金既达到所有未平仓仓位名义价值总额所要求的最低比例，又满足初始保证金要求时，才可以从逐仓仓位或全仓账户中移出未实现盈亏。

**维持保证金**决定仓位何时触发强平。

- 当计入未实现盈亏的账户净值低于维持保证金比例乘以未平仓仓位的名义价值总额时，全仓仓位会被强平。
- 逐仓仓位采用相同的维持保证金判定逻辑，计算时仅考虑该仓位的逐仓保证金和名义价值。

## 保证金不足时的强平 {#when-margin-runs-short}

保证金不足以维持仓位时，仓位会被强平。当账户净值低于维持保证金时，系统先将平仓单发到订单簿，仓位可能全部或部分平仓。部分较大的仓位起初只会将一部分发到订单簿，适用条件见文档。如果全部或部分平仓后已满足维持保证金要求，剩余抵押品仍归交易者所有。参见[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。

如果未能通过订单簿平仓，在满足相应条件时可能触发兜底强平。兜底强平时，维持保证金不会退还给交易者。参见[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。

强平采用标记价格。标记价格综合了外部中心化交易所的价格和 Hyperliquid 订单簿的状态。

## 各模式的风险 {#risks-of-each-mode}

两种保证金模式各有风险。

**全仓**

- 全仓仓位是否触发强平，取决于计入未实现盈亏的账户净值是否低于未平仓仓位名义价值总额对应的维持保证金要求。
- 资金费或其他仓位未实现盈亏的变化，可能使全仓仓位显示的强平价格与实际强平价格不同。参见[强平文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。
- 全仓仓位触发兜底强平时，所有全仓仓位和全仓保证金都会转给强平接管方。若交易者没有逐仓仓位，账户净值会归零。

**逐仓保证金**

- 判定逐仓仓位是否强平时，仅考虑该仓位的逐仓保证金和名义价值。
- 逐仓仓位分配到的保证金金额取决于设定的初始保证金，因此设定的杠杆会影响该仓位的强平价格。
- 对于采用严格逐仓模式的资产，不能从仓位中移出保证金。

**两种模式均适用**

- 杠杆仅在开仓时核验。开仓后，交易者需自行监控杠杆使用情况，以免因强平遭受亏损。
- 兜底强平时，维持保证金不会退还。强平文档指出，交易者可以在标记价格达到强平价格前平仓，以免损失这部分保证金。
- 在波动率较高时，或对于杠杆较高的仓位，标记价格可能与订单簿价格相差很大。
- 对于未实现盈亏为负的仓位，保证金文档列出的处理方式包括部分或全部平仓。逐仓仓位还可以增加保证金。

## 在 Hyperliquid 上选择保证金模式 {#choosing-margin-mode}

在 Hyperliquid 上，开仓时需选择保证金模式。默认模式为全仓，也支持逐仓保证金。部分资产采用严格逐仓模式，沿用逐仓保证金机制，但不能从仓位中移出保证金。参见[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。

## 由 Builder 部署的市场 {#hip-3-markets}

HIP-3 是一项 Hyperliquid 改进提案，涉及由 Builder 部署的永续合约市场。每个永续 DEX 都有独立的保证金机制、订单簿和部署方设置。参见 [HIP-3 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。

HIP-3 去中心化交易所有一种逐仓保证金模式，允许从仓位中移出保证金。参见[保证金文档](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。

## 常见问题 {#faq}

**逐仓仓位被强平会影响其他仓位吗？**
不会。某项逐仓资产被强平时，其他逐仓仓位和全仓仓位不受影响。

**开仓后还能增加保证金吗？**
逐仓仓位开立后，可以增加或移出保证金。对于采用严格逐仓模式的资产，不能从仓位中移出保证金。平仓时，保证金按平仓比例移出。

**通过订单簿强平后，剩余抵押品如何处理？**
如果全部或部分平仓后已满足维持保证金要求，剩余抵押品仍归交易者所有。

**强平采用什么价格？**
采用标记价格。标记价格综合了外部中心化交易所的价格和 Hyperliquid 订单簿的状态。
