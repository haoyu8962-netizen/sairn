---
id: liquidation
locale: zh-Hant
title: "什麼是強制平倉？何時會觸發？"
description: "說明 Hyperliquid 協議的強制平倉機制，包括觸發條件、如何透過訂單簿平倉、兜底機制，以及交易者可能承受的損失。"
keyPoints:
  - "計入部位的淨值低於維持保證金要求時，就會觸發強制平倉。全倉部位以帳戶價值計算，逐倉部位則以逐倉保證金計算。"
  - "協議會先將平倉委託送至訂單簿，嘗試平掉符合強制平倉條件的部位。如果平倉後已符合維持保證金要求，剩餘的擔保品仍由交易者保留。"
  - "若透過訂單簿強制平倉未能成功，而帳戶淨值進一步跌破以維持保證金的一個較低比例計算的門檻，就會觸發兜底強制平倉，將部位與保證金移交給清算方。"
  - "兜底強制平倉時，維持保證金不會退還，交易者可能損失遭強制平倉部位的全部保證金。"
  - "開倉後，資金費用仍可能使預估強平價格與實際強平價格不同。對全倉部位而言，其他部位的未實現損益變動也可能造成差異。"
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

當計入部位的淨值不足以達到維持保證金要求時，協議會以強制平倉處理這些部位。Hyperliquid 協議會先將平倉委託送至訂單簿，嘗試平掉這些部位。若透過訂單簿強制平倉未能成功，而帳戶淨值進一步跌破以維持保證金的一個較低比例計算的門檻，就會觸發兜底強制平倉。交易者可能損失遭強制平倉部位的全部保證金。

## 什麼是強制平倉 {#what-is-liquidation}

根據 [Hyperliquid 強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，當市場走勢對交易者持有的部位不利，導致帳戶淨值低於維持保證金時，就會觸發強制平倉。淨值的計算方式取決於保證金模式，後續處理則取決於能否透過訂單簿平倉。

## 何時會觸發強制平倉 {#when-liquidation-happens}

觸發條件取決於部位的保證金模式，詳見 [Hyperliquid 保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。

- 全倉部位以包含未實現損益的帳戶價值計算。當帳戶價值低於未平倉部位的總名目價值乘以維持保證金比例所得的金額時，就會觸發強制平倉。
- 逐倉部位也依維持保證金要求判定是否觸發強制平倉，計算時只納入逐倉保證金與該逐倉部位的名目價值。

維持保證金要求因資產而異。

強制平倉採用標記價格。該價格綜合外部交易所的價格與 Hyperliquid 訂單簿的狀況。市場波動劇烈或部位使用較高槓桿時，標記價格可能與訂單簿上的價格有明顯差異。

## 如何判讀強平價格 {#liquidation-price}

[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) 所述的預估強平價格，可能與實際強平價格不同。

- 交易成交前，訂單簿的流動性會變動，因此此時的預估強平價格可能與成交後該部位的預估強平價格有落差。
- 開倉後，開倉價格已確定，但資金費用仍可能使預估強平價格與實際強平價格不同。對全倉部位而言，其他部位的未實現損益變動也可能造成差異。

文件也列出強平價格的精確公式，並建議使用該公式精確監控強制平倉。

## 全倉與逐倉保證金 {#cross-and-isolated}

根據[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，全倉是預設的保證金模式，保證金可在帳戶內的全倉部位之間通用。適用的全倉部位取決於文件所述的帳戶抽象模式。逐倉保證金則將某項資產的擔保品限於該資產使用。逐倉部位遭強制平倉時，其他逐倉部位與全倉部位均不受影響。全倉部位或其他逐倉部位遭強制平倉時，該逐倉部位也不受影響。

槓桿設定對全倉與逐倉部位的強平價格有不同的影響。

- 全倉部位的實際強平價格與槓桿設定無關。設定較低的槓桿時，該全倉部位會使用較多擔保品。
- 逐倉部位的強平價格取決於槓桿設定，因為分配給該部位的逐倉保證金金額取決於設定的起始保證金。

## 強制平倉如何透過訂單簿執行 {#how-liquidation-works}

根據[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，當帳戶淨值低於維持保證金時，協議會先將平倉委託送至訂單簿，嘗試將部位全部或部分平倉。如果全部或部分平倉後已符合維持保證金要求，剩餘的擔保品仍由交易者保留。

符合強制平倉條件的部位若超過文件所定的部位數量門檻，且交易者當時未處於冷卻期，送至訂單簿的平倉委託只涵蓋部分部位。交易者的任一部位在某個區塊中遭部分強制平倉後，就會進入冷卻期。冷卻期間，該交易者的強制平倉委託會涵蓋整個待平倉部位。

## 訂單簿未能完成平倉時的兜底強制平倉 {#backstop-liquidation}

若透過訂單簿強制平倉未能成功，而帳戶淨值進一步跌破以維持保證金的一個較低比例計算的門檻，就會觸發兜底強制平倉。根據[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，此時會由協議的清算方接手部位。

- 全倉部位觸發兜底強制平倉時，交易者的所有全倉部位及全倉保證金都會移交給清算方。
- 逐倉部位觸發兜底強制平倉時，該逐倉部位及其逐倉保證金會移交給清算方，交易者的全倉保證金與全倉部位均不受影響。

## 強制平倉後會怎樣 {#after-liquidation}

交易者能保留多少擔保品，取決於強制平倉的執行方式。交易者可能損失遭強制平倉部位的全部保證金。

- 如果透過訂單簿平倉後已符合維持保證金要求，剩餘的擔保品仍由交易者保留。
- 兜底強制平倉時，維持保證金不會退還給交易者。
- 若全倉部位觸發兜底強制平倉，且交易者沒有逐倉部位，帳戶淨值就會歸零。

這些結果詳見[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。

## 關於強制平倉規模的數據 {#liquidation-figures}

本文僅說明[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)所述的機制，未列強制平倉統計或歷史數據。

## 如何降低強制平倉風險 {#reducing-risk}

根據[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，協議只在開倉時檢查槓桿。開倉後，交易者須自行監控槓桿使用情況，以避免強制平倉。若部位的未實現損益為負，文件列出的做法包括部分或全部平倉、為逐倉部位增加保證金，以及在持有全倉部位時增加帳戶內的 USDC。

[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)也指出，交易者可在標記價格觸及強平價格前平倉，以免損失維持保證金。文件也建議使用精確公式監控強制平倉。
