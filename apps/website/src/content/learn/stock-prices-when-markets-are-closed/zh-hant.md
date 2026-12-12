---
id: stock-prices-when-markets-are-closed
locale: zh-Hant
title: 參考股票價格的永續合約由誰定價？文件如何說明股市休市？
description: 說明由部署方部署、參考股票價格的永續合約由誰定義預言機、HIP-3 文件對股市休市有哪些說明、哪些未說明，以及標記價格、保證金與強制平倉的運作方式。
keyPoints:
  - 永續合約市場的部署方負責定義該市場的預言機，並設定預言機價格。
  - HIP-3 文件未說明標的股票市場休市期間的具體定價方法。
  - 保證金計算與強制平倉均採用標記價格。當帳戶淨值低於維持保證金時，便會觸發強制平倉，部位可能全部或部分平倉。
  - 此合約不是股份，也不賦予該公司的所有權。
revision: 1
translatedFrom: 1
rules: [R4, R2, R5, R10, R11, R12, R14]
claims: []
answers:
  - group: 24/7 stock trading.head
    anchor: prices-while-the-stock-market-is-closed
  - group: 24/7 stock trading.other
    anchor: mark-price-margin-and-liquidation
  - group: hyperliquid/24/7 stock trading.other
    anchor: who-sets-the-price
related: []
nativeReviewed: false
---

由部署方部署、參考股票價格的永續合約，採用該市場部署方定義的預言機。設定預言機價格也是部署方營運市場的職責。HIP-3 文件未說明標的股票市場休市期間的具體定價方法。保證金計算與強制平倉均採用標記價格。

## 合約追蹤的標的 {#what-the-contract-tracks}

在部署方部署的市場中，參考股票價格的永續合約採用由該市場部署方定義的預言機。此合約不是股份，也不賦予該公司的所有權。部署方負責定義市場，包括定義預言機和制定合約規格。([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals))

部位以部署方 DEX 的擔保品資產作為擔保，任何計價資產都可用作 DEX 的擔保品資產。([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)) 部署方結算某項資產時，部位會依當時的標記價格結算。([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals))

## 誰設定價格 {#who-sets-the-price}

Hyperliquid 協議依據改進提案 HIP-3，支援部署方無需許可即可部署永續合約。([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)) 永續合約市場的部署方負責以下事項。

1. 定義市場，包括定義預言機和制定合約規格。
2. 營運市場，包括設定預言機價格和槓桿上限，並在必要時結算市場。

HIP-3 市場沿用 HyperCore 的技術架構，包括保證金機制與訂單簿。([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals))

在協議層，預言機的設計不受限制。HIP-3 文件指出，從數學角度來看，當標的資產或資料來源定義明確、不易操縱，且本身具有經濟意義時，永續合約最為合理。([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)) 同一份文件也指出，部署方應在掛牌前仔細考量特殊情況，因為其 DEX 上所有已掛牌的市場都可能使部署方受到罰沒。

## 文件對股市休市的說明 {#prices-while-the-stock-market-is-closed}

設定預言機價格是部署方營運市場的職責，定義預言機則是部署方定義市場的一部分。([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)) HIP-3 文件未說明標的股票市場休市期間的具體定價方法。

## 標記價格、保證金與強制平倉 {#mark-price-margin-and-liquidation}

標記價格用於計算保證金與未實現損益，也用於強制平倉。([robust price indices](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)) 強制平倉採用標記價格。([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations))

開倉所需的保證金為部位數量乘以標記價格，再除以槓桿。([margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining))

當價格朝不利於交易者部位的方向變動，導致帳戶淨值低於維持保證金時，便會觸發強制平倉。([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)) 一般情況下，系統會先將涵蓋整個部位的平倉委託送至訂單簿，部位可能全部或部分平倉。若可被強制平倉的部位數量超過強制平倉文件所定的門檻，系統一開始只會將部分部位的平倉委託送至訂單簿。部分強制平倉後會進入冷卻期，在此期間，送至訂單簿的該交易者強制平倉委託會涵蓋整個部位。([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)) 如果部位全部或部分平倉後符合維持保證金要求，剩餘的擔保品仍歸交易者所有。

## 需要留意的風險 {#risks-while-the-stock-market-is-closed}

1. HIP-3 文件未說明標的股票市場休市期間如何設定市場的預言機價格。如果價格朝不利於交易者部位的方向變動，導致帳戶淨值低於維持保證金，便會觸發強制平倉，部位可能全部或部分平倉。([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations))
2. 波動率偏高時，或部位採用高槓桿時，標記價格可能與訂單簿上的價格有顯著差異。([liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations))
3. 部署方可使用 `haltTrading` 動作結算資產。該動作會取消所有委託，並依當時的標記價格結算部位。同一動作也可用於恢復交易。([HIP-3 documentation](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals))
