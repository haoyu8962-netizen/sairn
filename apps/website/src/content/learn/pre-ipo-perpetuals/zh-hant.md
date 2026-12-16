---
id: pre-ipo-perpetuals
locale: zh-Hant
title: "HIP-3 的 Pre-IPO 永續合約：預言機、資金費與結算"
description: "說明依 HIP-3 部署的 Pre-IPO 永續合約如何運作，包括部署者在市場定義與營運上的職責、預言機、多頭與空頭之間如何收付資金費，以及部署者如何透過結算了結部位。"
keyPoints:
  - "在 HIP-3 市場中，部署者負責定義預言機並設定預言機價格。"
  - "在 HIP-3 市場中，預言機定義與合約規格都屬於部署者定義市場的範圍。"
  - "資金費由哪一方支付，取決於資金費率的正負。資金費率依 Hyperliquid 文件中的公式計算。"
  - "HIP-3 部署者結算某項資產時，所有委託都會取消，部位則按當前標記價格結算。"
revision: 1
translatedFrom: 1
rules:
  - R2
  - R3
claims: []
answers:
  - group: "pre-ipo perps.what_is"
    anchor: what-is
  - group: "pre-ipo perps.head"
    anchor: what-is
  - group: "pre-ipo perps.how_it_works"
    anchor: reference-price
  - group: "pre-ipo shares.what_is"
    anchor: what-is
  - group: "deployer:trade.xyz/pre-ipo shares.head"
    anchor: reference-price
  - group: "underlying:anthropic/pre-ipo perps.head"
    anchor: company-questions
  - group: "underlying:anthropic/pre-ipo shares.price_market_data"
    anchor: quote-units
  - group: "underlying:anthropic/hyperliquid.head"
    anchor: company-questions
  - group: "underlying:anthropic/hyperliquid.price_market_data"
    anchor: quote-units
  - group: "underlying:anthropic/hyperliquid.token_investment"
    anchor: what-is
  - group: "underlying:anthropic/perpetual futures.head"
    anchor: funding
  - group: "underlying:anthropic/perpetual futures.price_market_data"
    anchor: reference-price
  - group: "underlying:anthropic/deployer:trade.xyz.head"
    anchor: reference-price
  - group: "underlying:anthropic/deployer:entropy.head"
    anchor: reference-price
  - group: "underlying:openai/pre-ipo shares.price_market_data"
    anchor: quote-units
  - group: "underlying:openai/hyperliquid.head"
    anchor: company-questions
  - group: "underlying:openai/hyperliquid.price_market_data"
    anchor: quote-units
  - group: "underlying:openai/perpetual futures.head"
    anchor: funding
  - group: "underlying:oura/pre-ipo shares.price_market_data"
    anchor: quote-units
  - group: "underlying:oura/hyperliquid.head"
    anchor: company-questions
  - group: "underlying:oura/perpetual futures.head"
    anchor: settlement
related: []
nativeReviewed: false
---

依 HIP-3 部署的 Pre-IPO 永續合約屬於 HIP-3 市場的永續合約。在 HIP-3 市場中，部署者負責定義預言機並設定預言機價格。多頭與空頭之間的資金費收付方向取決於資金費率的正負。當 HIP-3 市場的部署者結算某項資產時，所有委託都會取消，部位則按當前標記價格結算。

## 什麼是 Pre-IPO 永續合約 {#what-is}

HIP-3 是 Hyperliquid 的一項改進提案。Hyperliquid 協議依此支援 Builder 無須許可即可部署永續合約。以此方式部署的 Pre-IPO 永續合約就是其中一種。根據 HIP-3 文件，永續合約市場的部署者負責定義市場，包括定義預言機及制定合約規格。

本合約並非股份，且不賦予對該公司的所有權。

## HIP-3 市場的預言機 {#reference-price}

根據 HIP-3 文件，HIP-3 市場的部署者負責營運市場，包括設定預言機價格與槓桿上限，以及在必要時結算市場。

HIP-3 文件指出，協議層對預言機的形式完全不設限制。文件也指出，從數學角度來看，永續合約最適合採用定義明確、難以操縱且具有經濟意義的標的資產或資料來源。

## HIP-3 市場的定義 {#quote-units}

根據 HIP-3 文件，HIP-3 市場的預言機定義與合約規格都屬於部署者定義市場的範圍。同一份文件也指出，協議層對預言機的形式完全不設限制。

## 資金費如何運作 {#funding}

資金費是永續合約的多頭或空頭定期向另一方支付的款項。根據 Hyperliquid 文件，資金費率旨在避免永續合約價格與標的資產價格出現過大差距。

資金費率中的溢價反映合約價格與預言機價格的差異。文件指出，HIP-3 永續合約採用反應更靈敏的溢價公式。

支付方向取決於資金費率的正負，資金費率則依文件中的公式計算。資金費率為正時，多頭向空頭支付。資金費率為負時，空頭向多頭支付。

Hyperliquid 文件說明了資金費率的計算與資金費的支付方式。計算結果為 8 小時的資金費率。資金費每小時支付，按資金費率計算結果的八分之一結算。

完整公式見 [Hyperliquid 資金費文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。

## 結算如何運作 {#settlement}

根據 HIP-3 文件，部署者可使用 `haltTrading` 動作結算某項資產。結算會取消所有委託，並按當前標記價格結算部位。部署者也可使用相同動作恢復交易，讓該資產重新投入使用。

## 關於特定公司的問題 {#company-questions}

依 HIP-3 部署、以特定公司命名的 Pre-IPO 永續合約，適用本文所述的 HIP-3 機制。該市場的部署者負責定義預言機並設定預言機價格。多頭與空頭之間的資金費收付方向取決於資金費率的正負。部署者結算時，所有委託都會取消，部位則按當前標記價格結算。
