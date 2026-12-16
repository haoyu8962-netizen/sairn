---
id: stock-perpetuals
locale: zh-Hant
title: "股票永續合約：誰部署 HIP-3 市場，以及資金費用、槓桿與強制平倉如何運作"
description: "說明股票永續合約如何運作，包括合約與公司的關係、誰部署 HIP-3 市場、預言機價格的來源，以及資金費用、槓桿與強制平倉的運作方式。"
keyPoints:
  - "Hyperliquid 協議依據 HIP-3，支援建構者無須許可即可部署永續合約。"
  - "在 HIP-3 市場中，部署方定義預言機，並負責設定預言機價格。"
  - "資金費用使合約價格貼近標的資產的價格，多頭與空頭之間互相支付資金費用，收付時不收取手續費。"
  - "槓桿會放大獲利與虧損。帳戶淨值低於維持保證金時，部位會被強制平倉。"
revision: 1
translatedFrom: 1
rules: [R1, R2, R4, R5, R6, R8, R10, R11, R12, R14]
claims: []
answers:
  - group: "hyperliquid/stock perpetuals.head"
    anchor: what-is-a-stock-perpetual
  - group: "stock perpetuals.other"
    anchor: who-deploys
  - group: "stock perpetuals.what_is"
    anchor: what-is-a-stock-perpetual
  - group: "stock perpetuals.head"
    anchor: what-is-a-stock-perpetual
  - group: "hyperliquid/stock perpetuals.what_is"
    anchor: what-is-a-stock-perpetual
  - group: "hyperliquid/stock perpetuals.other"
    anchor: who-deploys
related: []
nativeReviewed: false
---

本文說明 HIP-3 市場中的永續合約，包括誰部署這些市場、預言機價格從何而來，以及資金費用、槓桿與強制平倉如何運作。

## 什麼是股票永續合約 {#what-is-a-stock-perpetual}

根據 Hyperliquid 的改進提案 HIP-3，協議支援[建構者無須許可即可部署永續合約](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，並由永續合約市場的部署方負責定義該市場。

## 合約與股份 {#not-a-share}

此合約不是股份，也不賦予任何對該公司的所有權。在 HIP-3 DEX 中，[任何計價資產都可用作該 DEX 的擔保品](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。如果 HIP-3 部署方對某項資產進行結算，[相關部位會按當時的標記價格結算](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。

## 誰部署 HIP-3 市場 {#who-deploys}

根據 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，永續合約市場的部署方負責下列事項。

1. 定義市場，包括定義預言機與制定合約規格。
2. 營運市場，包括設定預言機價格及槓桿上限，並在必要時結算市場。

{{value:brand.name}} 不審核、不選擇，也不為任何 HIP-3 市場背書。

每個 HIP-3 市場都會顯示部署方的全名。

## 預言機價格從何而來 {#reference-price}

在 HIP-3 市場中，部署方定義預言機，並負責[設定預言機價格](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。

## 資金費用 {#funding}

[資金費用](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)使合約價格貼近標的資產的價格。多頭與空頭之間互相支付資金費用，收付時不收取手續費。由哪一方支付取決於資金費率的正負，資金費率依資金費用文件中的公式計算。

## 槓桿 {#leverage}

在 HIP-3 市場中，設定槓桿上限是部署方的市場營運職責之一。根據[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，開倉所需的保證金等於部位數量乘以標記價格，再除以槓桿。槓桿會放大獲利與虧損。部位數量相同時，使用的保證金越少，同樣的價格變動所造成的獲利或虧損，占保證金的比例就越高。開倉後，交易者須自行留意槓桿的使用情況，以免部位被強制平倉。

## 強制平倉 {#liquidation}

當價格朝不利於交易者部位的方向變動，導致帳戶淨值低於維持保證金時，部位會被[強制平倉](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。協議會先將平倉委託送到訂單簿，嘗試平倉。若部位全部或部分平倉後已符合維持保證金要求，剩餘的擔保品仍歸交易者所有。
