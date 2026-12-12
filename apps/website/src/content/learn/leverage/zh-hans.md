---
id: leverage
locale: zh-Hans
title: 杠杆与保证金、亏损和强平的关系
description: 了解永续合约中的杠杆如何影响仓位所需的保证金，以及协议的保证金和强平机制。
keyPoints:
  - 杠杆越高，开立相同数量的仓位所需的保证金越少。
  - 仓位数量相同时，杠杆越高，相同金额的盈利或亏损占初始保证金的比例就越大。
  - 杠杆上限因资产而异，协议仅在开仓时检查杠杆。
  - 全仓模式下，抵押品在账户内的全仓仓位之间通用。逐仓模式下，某项资产的抵押品仅用于该资产。
  - 当账户净值低于维持保证金要求时，仓位会被强平。协议会先尝试通过发到订单簿上的平仓单来平仓。
revision: 1
translatedFrom: 1
rules:
  - R5
  - R6
  - R11
  - R12
  - R14
claims: []
answers:
  - group: leverage trading.what_is
    anchor: what-is-leverage
  - group: leverage trading.how_it_works
    anchor: profit-and-loss
  - group: leverage trading.head
    anchor: what-is-leverage
  - group: underlying:bitcoin/leverage trading.head
    anchor: bitcoin-example
  - group: leverage trading.versus
    anchor: cross-and-isolated
  - group: underlying:bitcoin/leverage trading.what_is
    anchor: bitcoin-example
  - group: hyperliquid/leverage trading.head
    anchor: leverage-limits
  - group: hyperliquid/leverage trading.how_it_works
    anchor: initial-and-maintenance-margin
  - group: hyperliquid/leverage trading.other
    anchor: liquidation
related: []
nativeReviewed: false
---

永续合约的杠杆决定交易者要为仓位提供多少保证金。杠杆设得越高，开立相同数量的仓位所需的保证金就越少，相同金额的盈利或亏损占初始保证金的比例也越大。如果账户净值低于维持保证金要求，仓位就会被强平。

## 什么是杠杆 {#what-is-leverage}

在协议中，开仓所需的保证金等于仓位数量乘以标记价格，再除以交易者设定的杠杆（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。因此，名义价值相同的仓位，杠杆越高，所需的保证金越少。减少保证金后，仓位数量和名义价值仍然相同。

## 杠杆与仓位保证金 {#profit-and-loss}

仓位数量固定时，交易者设定的杠杆越高，开仓所需的保证金就越少（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。因此，杠杆越高，该仓位相同金额的盈利或亏损占初始保证金的比例就越大。

强平以标记价格为准。在波动率较高时，或对于杠杆较高的仓位，标记价格可能与订单簿价格有明显差异（[Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。

## 以比特币永续合约为例 {#bitcoin-example}

以比特币永续合约的杠杆多头仓位为例。开仓所需的保证金等于仓位数量乘以标记价格，再除以交易者设定的杠杆（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。提高杠杆会减少所需的保证金，仓位数量保持不变，因此仓位的名义价值相对于保证金更大。该合约的空头仓位也适用这一公式。

## 杠杆上限因市场而异 {#leverage-limits}

根据文档，杠杆上限因资产而异（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。交易者可以在该上限内为仓位设定杠杆，也可以直接提高已有仓位的杠杆，无需平仓。协议仅在开仓时检查杠杆。开仓后，交易者需自行监控杠杆使用情况，以避免强平。

## 初始保证金与维持保证金 {#initial-and-maintenance-margin}

初始保证金是开仓所需的保证金，由该仓位占用（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。文档以资产达到杠杆上限时的初始保证金为基准，设定维持保证金。当计入未实现盈亏的账户净值低于维持保证金比例与未平仓仓位总名义价值的乘积时，全仓仓位会被强平。逐仓仓位遵循同样的判断逻辑，计算时仅计入该仓位的逐仓保证金和名义价值。

## 全仓与逐仓保证金 {#cross-and-isolated}

采用全仓模式时，抵押品在账户内的全仓仓位之间通用，具体适用哪些仓位取决于账户设置（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。采用逐仓模式时，某项资产的抵押品仅用于该资产。该资产的仓位被强平时，不会影响其他逐仓或全仓仓位。

## 强平 {#liquidation}

当账户净值低于维持保证金要求时，仓位会被强平。协议会先尝试通过发到订单簿上的平仓单来平仓（[Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。如果全部或部分平仓后已满足维持保证金要求，剩余抵押品仍归交易者。

如果通过订单簿的强平未能成功，且账户净值进一步跌破文档根据维持保证金设定的更低阈值，就会触发兜底强平。兜底强平时，维持保证金不会退还给交易者。如果全仓仓位被兜底强平，且交易者没有逐仓仓位，账户净值最终会降为零。

## 在协议上使用杠杆前 {#before-using-leverage}

- 确认具体市场的杠杆上限，因为上限因资产而异。
- 选择全仓或逐仓保证金模式，并了解各仓位可以使用哪些抵押品。
- 开仓后留意仓位。协议仅在开仓时检查杠杆，标记价格可能与订单簿价格不同。
- 如果仓位的未实现盈亏为负，可参考文档列出的处理方式，包括部分或全部平仓，以及为逐仓仓位增加保证金（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。

杠杆交易可能导致仓位的保证金全部亏损。采用全仓模式时，亏损还可能波及账户内各全仓仓位可用的抵押品。本页内容不构成任何盈利承诺。
