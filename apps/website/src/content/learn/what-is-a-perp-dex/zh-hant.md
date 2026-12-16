---
id: what-is-a-perp-dex
locale: zh-Hant
title: "什麼是永續合約 DEX？"
description: "用淺白的方式介紹永續合約 DEX 的交易標的、保證金、強制平倉與資金費機制，以及它與現貨去中心化交易所的差異。"
keyPoints:
  - "永續合約 DEX 是交易永續合約的場所，透過資金費機制讓合約價格貼近標的資產價格。"
  - "開倉需要保證金，帳戶淨值低於維持保證金時會觸發強制平倉。"
  - "多頭與空頭之間收付資金費，讓合約價格貼近參考價。資金費率的正負決定由哪一方支付。"
revision: 1
translatedFrom: 1
rules: [R5, R6, R8, R9, R11, R12, R14]
claims: []
answers:
  - group: "perp dex.what_is"
    anchor: what-is-a-perp-dex
  - group: "perp dex.head"
    anchor: what-is-a-perp-dex
  - group: "perp dex/decentralized exchange.versus"
    anchor: perp-dex-vs-dex
  - group: "perp dex.how_it_works"
    anchor: how-it-works
related:
  - learn/funding-rates
nativeReviewed: false
---

永續合約 DEX 是交易永續合約的場所。交易這類合約涉及保證金、強制平倉與資金費用。

## 什麼是永續合約 DEX？ {#what-is-a-perp-dex}

永續合約 DEX 是交易永續合約的場所。

資金費機制讓永續合約的價格貼近標的資產價格。詳見[資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。

## 永續合約 DEX 與現貨去中心化交易所的差異 {#perp-dex-vs-dex}

永續合約 DEX 以永續合約交易為主。這類合約有以下特點。

1. 資金費讓永續合約的價格貼近標的資產價格（[資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)）。
2. 開倉需要保證金（[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。當行情對交易者的部位不利，導致帳戶淨值低於維持保證金時，就會觸發強制平倉（[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。
3. 每次結算資金費時，合約持有人的餘額會加上收到的資金費，或扣除應付的資金費（[資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)）。

## 保證金與槓桿 {#margin-and-leverage}

開倉需要保證金。依據[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，開倉所需的保證金為部位數量乘以標記價格，再除以槓桿。槓桿可設定的最高值取決於資產。

開倉時會選定保證金模式。採用逐倉保證金時，某項資產的擔保品僅用於該資產。

槓桿只在開倉時檢查。保證金文件指出，開倉後，交易者有責任監控槓桿使用情形，以免虧損觸發強制平倉。

## 強制平倉 {#liquidation}

依據[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，當行情對交易者的部位不利，導致帳戶淨值低於維持保證金時，就會觸發強制平倉。

此時，協議會先嘗試將平倉委託送至訂單簿。若部位全部或部分平倉後，已符合維持保證金要求，剩餘的擔保品仍由交易者保有。

若未能透過訂單簿完成強制平倉，且帳戶淨值低於強制平倉文件所定義的較低門檻，就會觸發後備強制平倉。進行後備強制平倉時，維持保證金不會退還給交易者。

強制平倉採用標記價格。標記價格綜合外部交易所的價格與訂單簿狀況。波動率偏高時，或部位的槓桿偏高時，標記價格可能與訂單簿價格有明顯差距。

## 資金費用 {#funding}

資金費機制用來讓永續合約的價格貼近標的資產價格（[資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)）。資金費由合約的多頭或空頭一方支付給另一方。資金費完全採點對點支付，文件指出，這些款項不收取手續費。

由哪一方支付取決於資金費率的正負，資金費率則依文件中的公式計算。資金費率為正時，多頭支付給空頭。資金費率為負時，空頭支付給多頭。

依據 [Hyperliquid 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，資金費公式給出 8 小時的資金費率。同一份文件指出，資金費每小時支付，按計算所得的資金費率的八分之一結算。

## 永續合約 DEX 的交易機制 {#how-it-works}

開倉所需的保證金見保證金一節，強制平倉機制見強制平倉一節。

對於未實現損益為負的部位，[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)列出的可行做法包括部分或全部平倉。

## 延伸閱讀 {#further-reading}

本文主要參考 Hyperliquid 文件中的[資金費](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)、[保證金](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)與[強制平倉](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)頁面。
