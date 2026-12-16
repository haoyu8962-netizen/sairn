---
id: tokenized-stocks-vs-stock-perpetuals
locale: zh-Hant
title: "股票代幣與股票永續合約的差異"
description: "Hyperliquid 文件如何說明永續合約、建構者部署的市場（HIP-3），以及這些市場涉及哪些風險。"
keyPoints:
  - "本文引用的 Hyperliquid 文件涵蓋永續合約，未說明股票代幣。"
  - "在 HIP-3 永續合約 DEX 中，任何計價資產都可用作擔保品。"
  - "資金費用由多頭或空頭支付給另一方，用於使合約價格貼近標的資產價格，收付時不收取手續費。"
  - "一般強制平倉文件指出，帳戶淨值低於維持保證金時，就會觸發強制平倉。"
  - "在建構者部署的市場中，部署方負責定義預言機並設定預言機價格。"
revision: 1
translatedFrom: 1
rules: [R2, R4, R5, R6, R8, R11, R12, R14]
claims: []
answers:
  - group: tokenized stocks.what_is
    anchor: what-is-a-tokenized-stock
  - group: tokenized stocks.head
    anchor: what-is-a-stock-perpetual
  - group: tokenized stocks.versus
    anchor: what-is-a-stock-perpetual
  - group: hyperliquid/tokenized stocks.head
    anchor: which-kind-on-hyperliquid
  - group: tokenized stocks.how_it_works
    anchor: how-stock-perpetuals-work
  - group: hyperliquid/tokenized stocks.other
    anchor: which-kind-on-hyperliquid
  - group: tokenized stocks.risks_safe
    anchor: risks
related: []
nativeReviewed: false
---

本文整理 Hyperliquid 文件對永續合約、建構者部署的市場（HIP-3）及相關風險的說明。引用的文件涵蓋保證金、資金費用與強制平倉。

## 什麼是股票代幣 {#what-is-a-tokenized-stock}

本文引用的 Hyperliquid 文件未說明股票代幣，因此本文不說明持有股票代幣可享有哪些權利。

## 什麼是股票永續合約 {#what-is-a-stock-perpetual}

本文引用的 Hyperliquid 文件未定義股票永續合約。根據 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，預言機在協議層採用完全通用的設計。從數學角度來看，永續合約最適合以定義明確、不易操縱且具有實質經濟意義的標的資產或資料來源為基礎。在 HIP-3 永續合約 DEX 中，[任何計價資產都可用作該 DEX 的擔保品](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。這份合約不是股份，也不賦予對該公司的所有權。

## 建構者部署的永續合約如何運作 {#how-stock-perpetuals-work}

在建構者部署的市場中，部署方負責[定義市場，包括定義預言機及制定合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。部署方也負責市場運作，包括設定預言機價格與槓桿上限，並在有需要時結算市場。

根據[文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，部署方使用 haltTrading 動作結算某項資產時，相關部位會依當時的標記價格結算。

## 資金費用 {#funding}

Hyperliquid 文件將[資金費用](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)描述為使合約價格貼近標的資產價格的機制。資金費用由合約的一方支付給另一方。多頭付給空頭或空頭付給多頭，取決於資金費率的正負，資金費率則依文件中的公式計算。資金費用由雙方直接收付，過程中不收取手續費。文件指出，HIP-3 永續合約採用反應更靈敏的溢價公式。

## 保證金與槓桿 {#margin-and-leverage}

根據[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，起始保證金等於部位數量乘以標記價格，再除以設定的槓桿。依此公式，部位數量和標記價格固定時，槓桿設定越高，開倉所需的保證金就越少。在建構者部署的市場中，槓桿上限由部署方設定。

文件指出，開倉後，使用者須自行監控槓桿使用情況，以免部位被強制平倉。

## 強制平倉 {#liquidation}

一般[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)指出，帳戶淨值低於維持保證金時，就會觸發強制平倉。

依文件所述，機制會先將平倉委託送至訂單簿，嘗試平掉全部或部分部位。若全部或部分平倉後已符合維持保證金要求，剩餘的擔保品仍歸交易者所有。

透過訂單簿進行強制平倉可能失敗。同一份文件指出，若透過訂單簿強制平倉失敗，且帳戶淨值低於文件所定的門檻，就會啟動後備強制平倉。該門檻按維持保證金的一定比例計算。進行後備強制平倉時，維持保證金不會退還給使用者。

## 需要了解的風險 {#risks}

1. **參考價來源。** 在建構者部署的市場中，部署方負責定義預言機並設定預言機價格。
2. **槓桿。** 在建構者部署的市場中，槓桿上限由部署方設定。保證金文件指出，開倉後，使用者須自行監控槓桿使用情況，以免部位被強制平倉。
3. **強制平倉。** 一般[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)指出，帳戶淨值低於維持保證金時，就會觸發強制平倉。同一份文件也指出，在波動率偏高時，或對於槓桿較高的部位，標記價格可能與訂單簿價格有明顯差異。

## Hyperliquid 上由建構者部署的永續合約 {#which-kind-on-hyperliquid}

依據 HIP-3，[Hyperliquid 協議支援建構者無須許可即可部署永續合約](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。HIP-3 沿用 HyperCore 的技術架構，包括保證金機制與訂單簿。
