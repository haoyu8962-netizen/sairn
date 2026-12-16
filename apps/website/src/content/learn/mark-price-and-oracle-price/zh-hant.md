---
id: mark-price-and-oracle-price
locale: zh-Hant
title: 標記價格與預言機價格
description: 說明永續合約的預言機價格與標記價格各是什麼、各有什麼用途，以及為何兩者可能彼此不同，也可能與訂單簿價格不同。
keyPoints:
  - 預言機價格是驗證者根據外部交易所的現貨價格算出的加權中位數，用於計算資金費率。
  - 標記價格是多項價格的中位數，輸入值包括依預言機價格推算的估計值、Hyperliquid 最高買價、最低賣價與最近成交價的中位數，以及外部永續合約中間價的加權中位數。
  - 標記價格用於計算保證金、執行強制平倉及計算未實現損益。
  - 在 HIP-3 市場，部署方定義預言機並設定預言機價格。
revision: 1
translatedFrom: 1
rules:
  - R4
claims: []
answers:
  - group: oracle price.what_is
    anchor: what-is-oracle-price
  - group: oracle price.head
    anchor: what-is-oracle-price
  - group: hyperliquid/oracle price.head
    anchor: what-is-oracle-price
  - group: oracle price.other
    anchor: oracle-price-uses
  - group: mark price.what_is
    anchor: what-is-mark-price
  - group: mark price.head
    anchor: what-is-mark-price
  - group: hyperliquid/mark price.head
    anchor: what-is-mark-price
  - group: mark price.price_market_data
    anchor: what-is-mark-price
  - group: hyperliquid/mark price.other
    anchor: mark-price-uses
  - group: mark price.versus
    anchor: mark-oracle-last-trade
  - group: oracle price.risks_safe
    anchor: oracle-price-risks
related: []
nativeReviewed: false
---

預言機價格由驗證者根據外部中心化交易所的現貨價格計算。Hyperliquid 文件指出，預言機價格用於計算資金費率。標記價格是多項價格的中位數，輸入值包括依預言機價格推算的估計值、Hyperliquid 最高買價、最低賣價與最近成交價的中位數，以及外部永續合約中間價的加權中位數。標記價格用於計算保證金、執行強制平倉及計算未實現損益。在 HIP-3 市場，部署方定義預言機並設定預言機價格。

## 什麼是預言機價格 {#what-is-oracle-price}

根據 [Hyperliquid 的穩健價格指數文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)，協議採用多項根據訂單簿與外部資料計算的穩健價格，以盡量降低市場操縱的風險。預言機價格就是其中之一。

[資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)指出，每位驗證者會針對各資產計算中心化交易所現貨價格的加權中位數，作為預言機價格。各交易所的權重取決於其流動性。穩健價格指數文件指出，這個加權中位數之所以穩健，是因為計算完全不依賴 Hyperliquid 自身的市場資料。

驗證者會定期發布新的預言機價格。

## 預言機價格的用途 {#oracle-price-uses}

根據 [Hyperliquid 的穩健價格指數文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)，預言機價格用於計算資金費率。資金費由多頭和空頭定期相互支付。[資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)指出，資金費率的設計是為了防止永續合約與標的資產之間出現過大的價差。資金費中的溢價部分會隨永續合約價格與標的資產的現貨預言機價格之差而變動。資金費率依資金費文件中的公式計算，其正負決定由多頭支付給空頭，或由空頭支付給多頭。

Hyperliquid 文件說明了溢價的採樣方式。溢價每隔 5 秒採樣。

資金費文件列出實際支付金額的算法。結算間隔結束時，以部位數量乘以預言機價格，再乘以資金費率。文件指出，將部位數量換算為名目價值時，採用現貨預言機價格。標記價格不參與這項換算。

## 標記價格的組成 {#what-is-mark-price}

[穩健價格指數文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)將標記價格定義為一組價格的中位數。通常採用下列輸入值。

- 預言機價格加上 Hyperliquid 中間價與預言機價格之差的指數移動平均值。
- Hyperliquid 最高買價、最低賣價與最近成交價的中位數。
- 多家外部中心化交易所的永續合約中間價的加權中位數。

若其中一項輸入值缺失，其餘輸入值仍可取得，文件會在計算中位數時納入另一項輸入值，也就是 Hyperliquid 最高買價、最低賣價與最近成交價的中位數的指數移動平均值。

文件將標記價格描述為對永續合約公允價格的無偏且穩健的估計。每當驗證者發布新的預言機價格，標記價格也會更新，因此兩者會同步更新。

## 標記價格的用途 {#mark-price-uses}

根據[穩健價格指數文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)，標記價格用於計算保證金、執行強制平倉及計算未實現損益。

- **保證金計算**。根據[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)，開倉所需的保證金為部位數量乘以標記價格，再除以該部位設定的槓桿。
- **強制平倉**。[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)指出，強制平倉採用結合外部中心化交易所價格與 Hyperliquid 訂單簿狀態的標記價格。這比採用單一瞬時訂單簿價格更穩健。
- **未實現損益**。未實現損益以標記價格計算。
- **HIP-3 資產結算**。[HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)指出，部署方結算某項資產時，部位會按當時的標記價格結算。

## 標記價格、預言機價格、最近成交價與訂單簿價格 {#mark-oracle-last-trade}

| 價格 | 文件中的定義 | 用途 |
| --- | --- | --- |
| 預言機價格 | 由驗證者計算的外部中心化交易所現貨價格的加權中位數 | 計算資金費率，以及在計算資金費時將部位數量換算為名目價值 |
| 標記價格 | 多項價格的中位數，輸入值包括依預言機價格推算的估計值、Hyperliquid 最高買價、最低賣價與最近成交價的中位數，以及外部永續合約中間價的加權中位數。若其中一項缺失，會再納入一項移動平均值 | 計算保證金、執行強制平倉及計算未實現損益 |
| 最近成交價 | Hyperliquid 上最近一筆成交的價格 | 與最高買價和最低賣價一起取中位數，再將該中位數納入標記價格的計算 |
| 訂單簿價格 | Hyperliquid 訂單簿上的價格 | 單一訂單簿價格不會直接作為標記價格的輸入值。強制平倉文件比較了訂單簿價格與標記價格 |

文件將預言機價格和標記價格都列為穩健價格指數。最近成交價會與最高買價、最低賣價一起取中位數，再納入標記價格的計算。需要額外的輸入值時，也會納入同一中位數的移動平均值。

## 價格為什麼會不同 {#why-prices-differ}

預言機價格的計算完全不依賴 Hyperliquid 的市場資料。標記價格會納入 Hyperliquid 自身的市場資料，例如最高買價、最低賣價與最近成交價的中位數，也會納入外部永續合約中間價的加權中位數。

[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)指出，市場波動率偏高或部位採用高槓桿時，標記價格可能與訂單簿價格有顯著差異。

文件指出，資金費可使合約價格向標的資產價格靠攏。[資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)指出，資金費率偏高時，可能促使交易者建立反向部位，進而使合約價格更接近標的資產的現貨價格。

## 部署方市場的價格與休市期間的定價 {#deployer-market-prices}

根據 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，在 HIP-3 市場，永續合約市場的部署方負責定義市場，包括定義預言機及制定合約規格。部署方也負責市場的運作，包括設定預言機價格，以及在必要時結算市場。

本文引用的文件未說明標的市場休市時是否另有價格來源。文件指出，在 HIP-3 市場，設定預言機價格是部署方的市場營運職責之一。

## 預言機價格的相關風險 {#oracle-price-risks}

- **穩健性設計**。文件指出，協議採用根據訂單簿及外部資料計算的穩健價格，以盡量降低市場操縱的風險。預言機價格之所以穩健，是因為它不依賴 Hyperliquid 的市場資料。
- **HIP-3 市場的預言機選擇**。HIP-3 文件指出，協議層對預言機的設計沒有特定限制。當標的資產或資料來源有明確定義、難以操縱且具有實質經濟意義時，永續合約在數學上最為合理。文件也指出，多數價格指數並不適合作為永續合約預言機的資料來源。
- **部署方的責任**。HIP-3 文件指出，部署方應在上架市場前仔細考量特殊情況，因為部署方可能因其 DEX 上任何已上架的市場而被罰沒。
- **標記價格與訂單簿價格的差異**。市場波動率偏高或部位採用高槓桿時，標記價格可能與訂單簿價格有顯著差異。強制平倉文件建議使用精確公式來準確監控強制平倉。
- **資金費採用預言機價格**。計算資金費時，採用現貨預言機價格將部位數量換算為名目價值。標記價格不參與這項換算。

## 強制平倉簡介 {#liquidation}

根據[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)，當市場走勢對交易者的部位不利，導致帳戶淨值低於維持保證金時，就會觸發強制平倉。文件指出，強制平倉會先將平倉委託送至訂單簿，部位可能全部或部分平倉。若平倉後已符合維持保證金要求，剩餘的擔保品仍歸交易者所有。

同一份文件指出，強制平倉採用標記價格，不使用單一瞬時訂單簿價格。
