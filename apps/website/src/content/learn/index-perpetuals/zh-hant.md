---
id: index-perpetuals
locale: zh-Hant
title: 指數永續合約、預言機與建構者部署的市場
description: 說明 Hyperliquid 文件如何看待以價格指數作為永續合約的預言機來源、部署者在建構者部署的市場中扮演的角色，以及資金費、起始保證金和強制平倉的運作方式。
keyPoints:
  - HIP-3 文件指出，多數價格指數不適合作為永續合約的預言機來源。
  - 在建構者部署的市場中，部署者負責定義市場，包括定義預言機和制定合約規格，也負責設定預言機價格。
  - 資金費使合約價格貼近標的資產的價格。資金費由合約的一方支付給另一方，收付時不收取手續費。
  - 當行情朝不利於交易者部位的方向變動，導致帳戶淨值低於維持保證金時，就會觸發強制平倉。
revision: 1
translatedFrom: 1
rules: [R3, R4, R5, R6, R8, R10, R11, R12, R14]
claims: []
answers:
  - group: hyperliquid/index futures.head
    anchor: what-is-an-index-perpetual
related: []
nativeReviewed: false
---

本文依據 Hyperliquid 文件說明永續合約市場與價格指數。在 Hyperliquid 上由建構者部署的永續合約市場中，部署者負責定義預言機並設定預言機價格。

## 永續合約與價格指數 {#what-is-an-index-perpetual}

根據 [Hyperliquid 資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，資金費是讓永續合約價格貼近標的資產價格的機制。

關於以指數作為市場的價格來源，[HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)指出，多數價格指數不適合作為永續合約的預言機來源。

## 部署者的職責 {#deployer-responsibilities}

Hyperliquid 協議支援由建構者部署的永續合約（HIP-3）。根據 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，永續合約市場的部署者負責定義市場，包括定義預言機和制定合約規格。

## 預言機價格 {#oracle-prices}

根據 HIP-3 文件，部署者也負責營運市場，包括設定預言機價格與槓桿上限，並在必要時對市場進行結算。

同一份文件指出，協議層的預言機採用完全通用的設計。從數學角度來看，當永續合約有定義明確、難以操縱且具有實質經濟意義的標的資產或資料來源時，最有意義。文件也指出，部署者應在上架市場前審慎考量各種邊界情況。

## 結算 {#settlement}

根據 HIP-3 文件，任何計價資產都可用作去中心化交易所的擔保品。

部署者可以對資產進行結算。[HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)指出，這會取消所有委託，並按當時的標記價格結算部位。

## 資金費 {#funding}

資金費是讓合約價格貼近標的資產價格的機制。資金費由多頭或空頭其中一方支付給另一方。[資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)指出，這筆款項完全以點對點方式支付，收付時不收取手續費。支付方向取決於資金費率的正負，資金費率則依該文件中的公式計算。

## 槓桿 {#leverage}

槓桿可讓部位的名目價值高於為該部位投入的保證金。根據[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，開倉所需的起始保證金為部位數量乘以標記價格，再除以槓桿。

## 強制平倉 {#liquidation}

保證金不足以維持部位時，該部位會被強制平倉。根據[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，當行情朝不利於交易者部位的方向變動，導致帳戶淨值低於維持保證金時，就會觸發強制平倉。

同一份文件指出，多數強制平倉的委託會直接送至訂單簿。若平倉後符合維持保證金要求，剩餘的擔保品仍歸交易者所有。該文件也說明了無法透過訂單簿完成平倉時的後續處理步驟。

## 延伸閱讀 {#further-reading}

1. [HIP-3：由建構者部署的永續合約](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)
2. [資金費](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)
3. [保證金](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)
4. [強制平倉](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)
