---
id: cross-vs-isolated-margin
locale: zh-Hant
title: "全倉與逐倉保證金的差異"
description: "說明 Hyperliquid 的全倉與逐倉保證金、起始保證金與維持保證金的運作方式、保證金不足時的處理方式，以及各模式的風險。"
keyPoints:
  - "在全倉模式下，保證金依文件所列條件在帳戶內各全倉部位之間通用。在逐倉模式下，某項資產的擔保品僅用於該資產。"
  - "逐倉部位遭強制平倉時，不會影響其他逐倉部位或全倉部位。"
  - "起始保證金是開倉所需的保證金，維持保證金則是判定何時強制平倉的門檻。"
  - "兩種模式各有風險。"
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

在 Hyperliquid，全倉模式的擔保品可在帳戶內各全倉部位之間通用，逐倉模式則將某項資產的擔保品限定用於該資產。兩種模式的強制平倉影響範圍不同。逐倉部位遭強制平倉時，不會影響其他逐倉部位或全倉部位。

## 什麼是保證金 {#what-is-margin}

保證金是用來支應部位的擔保品。在 Hyperliquid，開倉需要保證金。依照[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，開倉所需的保證金是部位數量乘以標記價格，再除以該部位設定的槓桿。

開倉時會選取保證金模式。全倉部位可使用在帳戶內各全倉部位之間通用的擔保品，逐倉部位則只能使用限定於該資產的擔保品。

## 全倉 {#cross-margin}

在全倉模式下，擔保品在帳戶內各全倉部位之間通用。[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)指出，這種方式可讓資金使用效率最大化。哪些全倉部位之間的保證金可以通用，取決於文件所列條件，包括帳戶抽象模式。

全倉部位會占用起始保證金，因此不能將這部分保證金移出。全倉部位的未實現損益會自動計入可供新部位使用的起始保證金。

## 逐倉保證金 {#isolated-margin}

在逐倉模式下，某項資產的擔保品僅用於該資產。逐倉部位開倉後可以增加或移除保證金，該部位的未實現損益也會計入該未平倉部位的額外保證金。

部分資產採用嚴格逐倉。依照[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，嚴格逐倉沿用逐倉保證金的運作方式，但不能主動移除保證金。保證金會隨部位平倉按比例移除。

## 全倉與逐倉的虧損影響範圍 {#cross-vs-isolated}

主要差異在於強制平倉會影響哪些部位。

- **逐倉保證金**。某項逐倉資產的部位遭強制平倉時，不會影響其他逐倉部位或全倉部位。同樣地，全倉部位或其他逐倉部位遭強制平倉，也不會影響原本的逐倉部位（[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。
- **全倉**。擔保品在帳戶內各全倉部位之間通用。當含未實現損益的帳戶價值低於未平倉部位總名目價值所對應的維持保證金要求時，全倉部位就會被強制平倉。

差異也反映在後備強制平倉的移轉範圍。全倉部位進入後備強制平倉時，交易者的全倉部位與全倉保證金都會移轉給清算方。逐倉部位進入後備強制平倉時，該逐倉部位及其逐倉保證金會移轉給清算方，交易者的全倉保證金與全倉部位不受影響（[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。

## 起始保證金與維持保證金 {#initial-and-maintenance-margin}

**起始保證金**是開倉所需的保證金。系統只在開倉時檢查槓桿。開倉後，交易者須自行留意槓桿使用情況，以免遭強制平倉（[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。

只有在剩餘保證金達到所有未平倉部位總名目價值所要求的最低比例，且同時符合起始保證金要求時，才能把未實現損益從逐倉部位或全倉帳戶移出。

**維持保證金**是判定部位何時會被強制平倉的門檻。

- 當含未實現損益的帳戶價值低於維持保證金比例乘以未平倉部位總名目價值所得的金額時，全倉部位就會被強制平倉。
- 逐倉部位採用相同的維持保證金判定方式，但只計入該部位的逐倉保證金與名目價值。

## 保證金不足時的強制平倉 {#when-margin-runs-short}

保證金不足以維持部位時，部位會被強制平倉。依照[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，當帳戶淨值低於維持保證金時，會先將平倉委託送入訂單簿，部位可能全部或部分平倉。部分較大的部位起初只會將一部分送入訂單簿平倉，適用條件列於強制平倉文件。若部位全部或部分平倉後已符合維持保證金要求，剩餘的擔保品仍歸交易者所有。

若透過訂單簿平倉未能成功，符合[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)所列條件時，可能進入後備強制平倉。後備強制平倉時，維持保證金不會退還給交易者。

強制平倉採用標記價格。該價格綜合外部中心化交易所的價格與 Hyperliquid 訂單簿的狀況。

## 各種保證金模式的風險 {#risks-of-each-mode}

兩種模式各有風險。

**全倉**

- 全倉部位是否會被強制平倉，取決於含未實現損益的帳戶價值是否低於未平倉部位總名目價值所對應的維持保證金。
- 資金費用或其他部位的未實現損益變動，都可能使全倉部位顯示的強平價格與實際強平價格不同（[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。
- 全倉部位進入後備強制平倉時，所有全倉部位與全倉保證金都會移轉給清算方。若交易者沒有逐倉部位，帳戶淨值會歸零。

**逐倉保證金**

- 判定逐倉部位是否會被強制平倉時，只計入該部位的逐倉保證金與名目價值。
- 逐倉部位的強平價格取決於設定的槓桿，因為分配給該部位的逐倉保證金金額取決於設定的起始保證金。
- 採用嚴格逐倉的資產，不能主動移除部位的保證金。

**兩種模式皆適用**

- 系統只在開倉時檢查槓桿。開倉後，交易者須自行留意槓桿使用情況，以免遭強制平倉。
- 後備強制平倉時，維持保證金不會退還。強制平倉文件指出，交易者可以在標記價格到達強平價格前平倉，以免損失這部分保證金。
- 波動率偏高時，或部位使用較高槓桿時，標記價格可能與訂單簿價格相差甚多。
- 若部位的未實現損益為負，保證金文件列出的處理方式包括部分或全部平倉。逐倉部位也可增加保證金。

## 在 Hyperliquid 選取保證金模式 {#choosing-margin-mode}

在 Hyperliquid，開倉時會選取保證金模式。依照[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，預設為全倉，也支援逐倉保證金。部分資產採用嚴格逐倉，運作方式與逐倉保證金相同，但不能主動移除保證金。

## 由建構者部署的市場 {#hip-3-markets}

HIP-3 是 Hyperliquid 的改進提案，涵蓋由建構者部署的永續合約市場。依照 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，各永續合約 DEX 都有獨立的保證金機制、訂單簿與部署者設定。

[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)說明，HIP-3 DEX 有一種保證金模式，允許使用逐倉保證金，並可移除保證金。

## 常見問題 {#faq}

**逐倉部位遭強制平倉時，會影響其他部位嗎？**  
不會。某項逐倉資產的部位遭強制平倉時，不會影響其他逐倉部位或全倉部位。

**開倉後可以增加部位的保證金嗎？**  
逐倉部位開倉後可以增加或移除保證金。採用嚴格逐倉的資產不能主動移除保證金，保證金會隨部位平倉按比例移除。

**透過訂單簿強制平倉後，剩餘的擔保品會如何處理？**  
若部位全部或部分平倉後已符合維持保證金要求，剩餘的擔保品仍歸交易者所有。

**強制平倉採用哪種價格？**  
採用標記價格。該價格綜合外部中心化交易所的價格與 Hyperliquid 訂單簿的狀況。
