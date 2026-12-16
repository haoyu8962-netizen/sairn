---
id: crypto-derivatives
locale: zh-Hant
title: "加密資產衍生性商品入門指南"
description: "認識加密資產衍生性商品，了解永續合約的保證金、槓桿、資金費用、交易手續費與強制平倉機制，以及交易前應了解的風險。"
keyPoints:
  - "永續合約是沒有到期日的衍生性商品。"
  - "永續合約透過多頭與空頭之間的資金費用收付，使合約價格貼近標的資產的現貨價格。"
  - "槓桿只在開倉時檢查，帳戶淨值低於維持保證金時會觸發強制平倉。"
  - "比特幣永續合約以比特幣現貨的預言機指數為標的。"
revision: 1
translatedFrom: 1
rules: [R5, R12]
claims: []
answers:
  - group: "crypto derivatives.what_is"
    anchor: "what-are-crypto-derivatives"
  - group: "crypto derivatives.head"
    anchor: "what-are-crypto-derivatives"
  - group: "crypto derivatives.versus"
    anchor: "perpetuals-futures-and-options"
  - group: "crypto derivatives.risks_safe"
    anchor: "risks-before-trading"
  - group: "crypto derivatives.how_it_works"
    anchor: "how-a-perpetual-contract-works"
  - group: "underlying:bitcoin/crypto derivatives.head"
    anchor: "bitcoin-contracts"
  - group: "underlying:bitcoin/crypto derivatives.other"
    anchor: "bitcoin-contracts"
related: []
nativeReviewed: false
---

永續合約是沒有到期日的衍生性商品。開倉需要保證金，合約價格透過資金費用收付貼近標的資產的現貨價格。帳戶淨值低於維持保證金時，部位會被強制平倉。

## 什麼是加密資產衍生性商品 {#what-are-crypto-derivatives}

根據[合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)，永續合約是沒有到期日的衍生性商品，透過資金費用收付，使合約價格逐步向標的資產的現貨價格收斂。

## 永續合約如何運作 {#how-a-perpetual-contract-works}

根據[合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)，永續合約採線性設計。每份合約對應一單位的標的現貨資產，並以該現貨資產的預言機指數為標的。

開倉需要保證金。根據[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，開倉所需的保證金為部位數量乘以標記價格，再除以槓桿。

開倉時會選取保證金模式，預設為全倉。採用逐倉保證金時，某項資產的擔保品僅用於該資產，而該資產的部位被強制平倉時，不會影響其他逐倉部位或全倉部位。

[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)指出，強制平倉時會先嘗試透過送往訂單簿的平倉委託來平倉。

## 槓桿 {#leverage}

槓桿決定部位相對於開倉所需保證金的大小。根據[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，槓桿只在開倉時檢查。開倉後，交易者須自行監控槓桿使用情況，以避免強制平倉。

## 資金費用 {#funding}

資金費用使合約價格貼近標的資產價格。根據[資金費用文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，資金費用完全由多頭與空頭直接收付，過程中不收取手續費。由多頭支付給空頭，或由空頭支付給多頭，取決於資金費率的正負。資金費率依文件中的公式計算。資金費每小時支付。

## 掛單方與吃單方的手續費 {#maker-and-taker-fees}

根據[手續費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees)，交易手續費依交易者在滾動期間內的交易量計算，並在每天結束時按世界協調時間（UTC）核定。永續合約交易與現貨交易各有手續費表，每個級距都列出吃單方與掛單方各自適用的手續費率。文件也說明掛單方回饋會隨每筆成交直接發放到交易錢包。

根據[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，強制平倉不收取清算手續費。

## 強制平倉 {#liquidation}

根據[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，當行情朝不利於交易者部位的方向變動，致使帳戶淨值低於維持保證金時，就會觸發強制平倉。

協議會先嘗試透過送往訂單簿的平倉委託來平倉。若全部或部分平倉後符合維持保證金要求，剩餘的擔保品仍歸交易者所有。

若透過訂單簿平倉未能成功，且帳戶淨值進一步跌破較低的門檻，就會進行後備清算。進行後備清算時，維持保證金不會退還給交易者。

## 永續合約、期貨與選擇權 {#perpetuals-futures-and-options}

- **永續合約**是沒有到期日的衍生性商品，透過資金費用收付使合約價格向標的資產的現貨價格收斂（[合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)）。

本指南說明永續合約，範圍不涵蓋到期交割合約或選擇權的規則。

## 比特幣合約 {#bitcoin-contracts}

比特幣永續合約以比特幣現貨的預言機指數為標的（[合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)）。合約規格指出，各合約特有的細節不多，並分別列出 BTC 和 ETH 用於計算資金費率的衝擊名目價值。[資金費用文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)指出，資金費率上限與資金費的結算間隔不因資產而異。

## 交易前應了解的風險 {#risks-before-trading}

- 槓桿只在開倉時檢查。開倉後，交易者須自行監控槓桿使用情況，以避免強制平倉（[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。
- 帳戶淨值低於維持保證金時會觸發強制平倉。進行後備清算時，維持保證金不會退還給交易者（[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。
- 全倉部位觸發後備清算時，交易者的全倉部位與全倉保證金會全數轉給清算方（[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。
- 強制平倉採用標記價格，該價格結合外部交易所的價格與訂單簿狀況。波動率高時，或部位採用高槓桿時，標記價格可能與訂單簿價格相差甚遠（[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。
- 開倉後，部位的強平價格仍可能與實際觸發強制平倉的價格不同。資金費用的收付可能造成這項差異。若為全倉部位，其他部位的未實現損益變動也可能造成差異（[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。
- 資金費每小時支付，並在結算時從合約持有者的餘額扣除或計入餘額。部位須支付或可收取資金費用，取決於資金費率的正負（[資金費用文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)）。
