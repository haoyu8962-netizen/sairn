---
id: perpetual-vs-dated-futures
locale: zh-Hant
title: "永續合約與到期交割合約有何不同？"
description: "永續合約沒有到期日，而是透過資金費的收付，讓合約價格逐步趨近標的資產的現貨價格。"
keyPoints:
  - "永續合約沒有到期日，透過資金費的收付讓合約價格維持在接近標的資產現貨價格的水準。"
  - "資金費由多頭與空頭彼此支付，這類支付不收取任何費用。"
  - "槓桿會放大獲利與虧損。"
  - "淨值低於維持保證金時，可能觸發強制平倉。"
revision: 1
rules: [R5, R6, R8, R11, R12, R14]
claims: []
answers:
  - group: "perpetual futures.versus"
    anchor: perpetual-contracts
related: []
translatedFrom: 1
nativeReviewed: false
---

永續合約沒有到期日，而是透過資金費的收付，讓合約價格逐步趨近標的資產的現貨價格（[合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)）。

## 永續合約 {#perpetual-contracts}

永續合約是沒有到期日的衍生性商品（[合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)）。合約規格將交割與到期均列為不適用。

永續合約透過資金費的收付，讓合約價格逐步趨近標的資產的現貨價格。

## 資金費 {#funding}

資金費是讓永續合約價格維持在接近標的資產價格的機制（[資金費](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)）。資金費完全由多頭與空頭直接彼此支付，這類支付不收取任何費用。

資金費率的正負決定由哪一方支付，資金費率則依文件所列的公式計算。

根據 Hyperliquid 文件，資金費公式給出 8 小時的資金費率。根據同一份文件，資金費每小時按計算所得資金費率的八分之一支付。

## 保證金與槓桿 {#margin-and-leverage}

永續合約部位以保證金作為擔保。開倉所需的保證金為部位數量乘以標記價格，再除以該部位設定的槓桿（[保證金機制](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。槓桿越高，維持同樣部位所需的保證金就越少，因此相對於投入的保證金，獲利與虧損都會放大。

開倉後，交易者須自行監控槓桿使用情形，以避免強制平倉。

## 強制平倉 {#liquidation}

當交易者的部位因價格朝不利方向變動，導致帳戶淨值低於維持保證金時，就會觸發強制平倉（[強制平倉](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。系統會先將平倉委託送至訂單簿，嘗試平倉。若全部或部分部位平倉後已符合維持保證金要求，剩餘的擔保品仍歸交易者所有。

若未能透過訂單簿完成強制平倉，且帳戶淨值降至門檻以下，就會觸發後備強制平倉。文件將該門檻訂為維持保證金的一定比例。進行後備強制平倉時，維持保證金不會退還給交易者。

強制平倉採用標記價格，該價格綜合外部中心化交易所的價格與訂單簿狀態。

## 如何在兩者之間選擇 {#choosing-between-them}

本文引用的協議文件說明了比較中的永續合約。永續合約沒有到期日，透過資金費的收付讓合約價格逐步趨近標的資產的現貨價格（[合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)）。本文不對這兩類合約作優劣排序。
