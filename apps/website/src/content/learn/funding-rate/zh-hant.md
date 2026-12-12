---
id: funding-rate
locale: zh-Hant
title: "什麼是資金費？如何支付？"
description: "說明 Hyperliquid 永續合約的資金費機制，包括其用途、支付方向、資金費率的計算方式及支付頻率。"
keyPoints:
  - "資金費是多頭與空頭之間定期支付的款項，用於讓永續合約價格貼近標的資產價格。"
  - "資金費率的正負決定支付方向。資金費率為正時，由多頭支付給空頭。資金費率為負時，由空頭支付給多頭。"
  - "資金費完全由交易雙方直接收付，文件指出這些款項不收取手續費。"
  - "Hyperliquid 每小時支付資金費，資金費上限與結算間隔皆不因資產而異。"
revision: 1
translatedFrom: 1
rules: [R12, R11, R8, R5]
claims: []
answers:
  - group: "funding rate.what_is"
    anchor: what-is-funding
  - group: "funding rate.other"
    anchor: common-misconceptions
  - group: "funding rate.head"
    anchor: who-pays-whom
  - group: "underlying:bitcoin/funding rate.what_is"
    anchor: bitcoin-and-other-assets
  - group: "hyperliquid/funding rate.head"
    anchor: how-often-funding-is-paid
  - group: "funding rate.how_it_works"
    anchor: how-the-rate-is-set
  - group: "funding rate.guide_tutorial"
    anchor: reading-the-funding-rate
related: []
nativeReviewed: false
---

資金費是永續合約多頭與空頭之間定期支付的款項，用於讓合約價格貼近標的資產價格。在 Hyperliquid，支付方向由資金費率的正負決定，資金費每小時支付。

## 什麼是資金費 {#what-is-funding}

根據 [Hyperliquid 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，加密資產永續合約透過資金費率機制，讓合約價格維持在接近標的資產價格的水準。

資金費由合約的多頭或空頭定期支付給另一方。

## 為什麼需要資金費 {#why-funding-exists}

文件指出，資金費率的設計目的是避免永續合約價格與標的資產價格出現過大的差距。

資金費率偏高時，可能促使交易者建立反向部位，有助於讓合約價格更接近標的資產的現貨價格。

## 誰支付給誰 {#who-pays-whom}

資金費率的正負決定支付方向。資金費率依照 [Hyperliquid 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)所列的公式計算。

- 資金費率為正時，由多頭支付給空頭。
- 資金費率為負時，由空頭支付給多頭。

資金費由多頭與空頭相互支付。文件指出，資金費完全由交易雙方直接收付，款項不收取手續費。

## 資金費率如何計算 {#how-the-rate-is-set}

根據 [Hyperliquid 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，資金費率依合約價格與標的資產現貨價格之間的差距計算。

資金費率由溢價與利率兩部分組成。溢價反映永續合約價格與標的資產現貨預言機價格之間的差距。文件列出固定的利率項與每小時的資金費上限。

文件指出，各驗證者會針對每項資產，取各中心化交易所現貨價格的加權中位數作為預言機價格。各交易所的權重取決於其流動性。

## 溢價如何採樣 {#premium-sampling}

資金費率的溢價部分會隨永續合約價格與標的資產現貨預言機價格之間的差距變動。

資金費採用每小時的平均溢價。根據 Hyperliquid 文件，溢價每隔 5 秒採樣。以整個小時的樣本計算平均值。

## 資金費多久支付一次 {#how-often-funding-is-paid}

Hyperliquid 的資金費依固定時程支付。

根據 Hyperliquid 文件，公式計算的是 8 小時的資金費率。根據 Hyperliquid 文件，資金費的結算間隔為 1 小時。根據 Hyperliquid 文件，資金費每小時按計算所得資金費率的八分之一支付。

時程詳見 [Hyperliquid 文件的資金費說明](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。

## 資金費金額如何計算 {#how-much-is-paid}

根據 [Hyperliquid 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，每個結算間隔結束時，資金費用的計算式為 `position_size * oracle_price * funding_rate`。

文件指定以現貨預言機價格將部位數量換算為名目價值。標記價格不參與這項換算。

每次資金費結算時，款項會依收付方向計入或扣減合約持有人的餘額。

## 比特幣與其他資產 {#bitcoin-and-other-assets}

根據 [Hyperliquid 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)，資金費上限與結算間隔不因資產而異，因此比特幣永續合約適用的上限與結算間隔和其他永續合約相同。

各合約的溢價會隨該合約價格與其預言機價格之間的差距變動。文件指出，計算價格衝擊採用的名目價值及其他個別合約參數，可查閱合約規格。

針對 HIP-3 永續合約，文件說明了一種對價格差距反應更靈敏的溢價公式，讓部署者可透過資金費用乘數與利率，設定更多樣的資金費收付方式。

## 如何解讀資金費率 {#reading-the-funding-rate}

資金費率的正負可用來判斷支付方向。

1. 資金費率為正，表示多頭支付給空頭。
2. 資金費率為負，表示空頭支付給多頭。

資金費每小時支付，每筆款項均在結算間隔結束時收付。屆時款項會依收付方向計入或扣減合約持有人的餘額。

溢價部分會隨永續合約價格與預言機價格之間的差距波動，因此資金費率可能在兩次結算之間變動。

## 常見誤解 {#common-misconceptions}

- **交易平台不收取資金費。** 文件指出，資金費完全由交易雙方直接收付，款項不收取手續費。
- **多頭與空頭都無法保證收到資金費。** 合約持有人是付款還是收款，取決於依文件所列公式算出的資金費率正負。
- **資金費的計算不採用標記價格。** 文件指出，部位數量以現貨預言機價格換算為名目價值。
