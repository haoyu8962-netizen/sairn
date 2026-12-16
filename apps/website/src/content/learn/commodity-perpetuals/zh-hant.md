---
id: commodity-perpetuals
locale: zh-Hant
title: "商品永續合約的預言機、資金費與強制平倉"
description: "說明由建構者部署的永續合約市場如何定義預言機，以及資金費、槓桿與強制平倉如何影響部位。"
keyPoints:
  - "依照 HIP-3，永續合約市場的部署方負責定義市場，包括預言機的定義和合約規格。"
  - "在 HIP-3 下，由建構者部署的永續合約市場，其預言機由該市場的部署方定義，預言機價格也由該部署方設定。"
  - "資金費在多頭與空頭之間支付，使合約價格貼近標的資產價格，這些款項不收取手續費。"
  - "槓桿決定開倉所需的保證金，強制平倉取決於維持保證金規則，而逐倉部位的計算方式有所不同。"
revision: 1
translatedFrom: 1
rules: [R4, R5, R6, R8, R10, R11, R12, R14]
claims: []
answers:
  - group: "underlying:gold/gold futures crypto.head"
    anchor: what-is
  - group: "underlying:gold/gold futures crypto.what_is"
    anchor: what-is
  - group: "underlying:crude oil/oil futures crypto.head"
    anchor: what-is
  - group: "underlying:brent/oil futures crypto.head"
    anchor: what-is
  - group: "underlying:crude oil/crypto derivatives.other"
    anchor: leverage
  - group: "underlying:gold/crypto derivatives.head"
    anchor: cash-settled
  - group: "hyperliquid/commodity and fx perps.head"
    anchor: deployer-markets
related: []
nativeReviewed: false
---

本指南說明追蹤標的資產或資料來源的永續合約如何定義、如何收付資金費，以及何時會觸發強制平倉。在 HIP-3 下，由建構者部署的永續合約市場，其預言機由該市場的部署方定義，預言機價格也由該部署方設定。

## 什麼是商品永續合約 {#what-is}

永續合約市場的部署方負責定義市場，包括預言機的定義和合約規格。依據為 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。

同一份文件也指出，從數學角度來看，永續合約最適合用於定義明確、難以操縱且具有實質經濟意義的標的資產或資料來源。

## 擔保品與結算 {#cash-settled}

任何計價資產都能作為永續合約 DEX 的擔保品。依據為 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。

資金費會計入或自合約持有人的餘額扣除。依據為 [資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。HIP-3 文件指出，若部署方結算某項資產，所有委託都會取消，部位則依當時的標記價格結算。

## 部署方推出的市場 {#deployer-markets}

Hyperliquid 協議依照 HIP-3 支援建構者無須許可即可部署永續合約。市場的部署方負責營運市場，包括設定預言機價格和槓桿限制，並在必要時結算市場。依據為 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)。

HIP-3 市場沿用 HyperCore 架構，包括保證金機制和訂單簿。

## 價格從哪裡來 {#price-source}

HIP-3 文件指出，預言機的定義和預言機價格的設定都由市場的部署方負責。

強制平倉採用標記價格，該價格綜合外部中心化交易所的價格與協議的訂單簿狀態。依據為 [強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。部署方結算某項資產時，部位會依當時的標記價格結算。

## 資金費 {#funding}

資金費使合約價格貼近標的資產價格。合約的多頭或空頭一方會向另一方支付資金費，款項完全由交易雙方直接收付，且不收取手續費。依據為 [資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。由哪一方支付取決於資金費率的正負。資金費率依該文件中的公式計算，其中 HIP-3 永續合約採用反應更靈敏的溢價公式。

## 保證金與槓桿 {#leverage}

開倉所需的保證金是部位數量乘以標記價格，再除以設定的槓桿。依據為 [保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。因此，在部位數量和標記價格相同的情況下，槓桿設定越高，開倉所需的保證金就越少。

槓桿只在開倉時檢查。開倉後，部位持有人須自行監控槓桿使用情況，以免因虧損而觸發強制平倉。

## 強制平倉 {#liquidation}

當行情朝不利於交易者部位的方向變動，導致帳戶淨值低於維持保證金時，就會觸發強制平倉。依據為 [強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。保證金文件指出，逐倉部位適用相同的維持保證金規則，計算時只納入該部位的逐倉保證金與名目價值。

大多數強制平倉的委託會直接送至訂單簿。如果全部或部分平倉後已符合維持保證金要求，剩餘的擔保品仍由交易者保有。

## 延伸閱讀 {#further-reading}

- [HIP-3：由建構者部署的永續合約](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)
- [資金費](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)
- [保證金](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)
- [強制平倉](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)
