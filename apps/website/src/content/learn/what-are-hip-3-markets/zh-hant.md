---
id: what-are-hip-3-markets
locale: zh-Hant
title: "什麼是 HIP-3 市場？由誰部署及負責？"
description: "說明 Hyperliquid 的 HIP-3 市場、部署方如何開設及營運永續合約 DEX、部署方須遵守的協議規則，以及各市場由誰負責。"
keyPoints:
  - "HIP-3 市場是由建構者在 Hyperliquid 部署及營運的永續合約市場。"
  - "各永續合約 DEX 的保證金機制、訂單簿及部署方設定各自獨立，由各部署方設定預言機價格與槓桿上限。"
  - "依照協議規則，部署方需要質押 HYPE。驗證者可投票決定是否罰沒。"
  - "trade[XYZ] 是部署方，負責自有市場。Hyperliquid 協議提供共用的交易基礎設施。"
revision: 1
translatedFrom: 1
rules:
  - R1
claims: []
answers:
  - group: hip-3.what_is
    anchor: what-traders-need-to-know
  - group: hip-3.head
    anchor: who-is-responsible
  - group: hip-3.how_it_works
    anchor: what-a-deployer-sets
  - group: hip-3.other
    anchor: deployer-requirements-auctions-and-slashing
  - group: hip-3/perpetual futures.head
    anchor: what-traders-need-to-know
  - group: hip-3/perpetual futures.other
    anchor: what-a-deployer-sets
  - group: hip-3/oracle price.head
    anchor: what-a-deployer-sets
  - group: hip-3.news
    anchor: deployer-requirements-auctions-and-slashing
  - group: deployer:trade.xyz.head
    anchor: trade-xyz-as-a-deployer
  - group: deployer:trade.xyz.what_is
    anchor: trade-xyz-as-a-deployer
  - group: deployer:trade.xyz.other
    anchor: trade-xyz-as-a-deployer
  - group: deployer:trade.xyz.versus
    anchor: trade-xyz-as-a-deployer
related: []
nativeReviewed: false
---

HIP-3 是 Hyperliquid 的改進提案，讓建構者無須經過協議的上架決策，就能在 Hyperliquid 部署自己的永續合約市場。每個 HIP-3 市場都屬於由部署方營運的永續合約 DEX。部署方定義並營運所屬市場，Hyperliquid 協議則提供共用的 HyperCore 交易基礎設施。

## 交易者需要知道什麼 {#what-traders-need-to-know}

根據 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，各永續合約 DEX 的保證金機制、訂單簿及部署方設定各自獨立。

各市場的預言機價格與槓桿上限由其部署方設定，因此可能因市場或部署方而異。

部署方可以暫停某項資產的交易。根據 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，暫停交易時會取消所有委託，並以當時的標記價格結算部位。部署方之後可以恢復同一資產的交易。

## 誰負責 HIP-3 市場 {#who-is-responsible}

根據 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，永續合約市場的部署方負責定義市場，包括定義預言機與制定合約規格，也負責營運市場，包括設定預言機價格與槓桿上限，以及在必要時結算市場。

{{value:brand.name}} 不審核、不選擇，也不背書任何 HIP-3 市場。每個 HIP-3 市場都會顯示部署方的全名。

關於市場如何設計或營運的問題，由該市場的部署方負責解答。

## 部署方設定哪些項目 {#what-a-deployer-sets}

部署方為各自營運的市場選擇預言機。[HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)指出，當標的資產或資料來源有明確定義、難以操縱且具有經濟意義時，最適合採用永續合約。

任何計價資產都可以用作永續合約 DEX 的擔保品。各市場的槓桿上限由部署方設定。

根據 [Hyperliquid 手續費頁面](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees)，部署方可透過額外的手續費分成，為自有市場設定不同的 Hyperliquid 手續費，並保留其中一部分。

## 部署方要求、拍賣與罰沒 {#deployer-requirements-auctions-and-slashing}

部署方需要先質押 HYPE 才能部署永續合約 DEX。根據 [HIP-3 文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-3-builder-deployed-perpetuals)，主網的數額為 500,000 HYPE。文件預期，隨著基礎設施日益成熟，該數額會逐步降低。

部署方質押要求在部署方的 DEX 部署後仍須維持一段最短期限。根據 HIP-3 文件，這一期限至少為 183 天。

即使部署方已開始解押，部署方質押的 HYPE 在解押等待期內仍可能被罰沒。根據 HIP-3 文件，這段等待期為 7 天。

根據 HIP-3 文件，任何永續合約 DEX 部署的前 3 個資產都無須參與拍賣。後續資產須參與所有永續合約 DEX 共用的荷蘭式拍賣。

罰沒比例由驗證者投票決定。HIP-3 文件給出的一般準則是，異常輸入若造成無效的狀態轉移或網路長時間中斷，最高可被罰沒 100%，若造成網路短暫中斷，最高可被罰沒 50%，無效輸入若造成網路品質下降或效能問題，最高可被罰沒 20%。罰沒依技術結果判定，惡意行為與能力不足所致的行為適用相同標準。被罰沒的 HYPE 會銷毀，不會分配給受影響的使用者。

## trade[XYZ] 作為部署方 {#trade-xyz-as-a-deployer}

trade[XYZ] 是 HIP-3 市場的部署方。根據其[文件](https://docs.trade.xyz/)，trade[XYZ] 透過 HIP-3 部署股票指數、商品及貨幣等永續合約市場。

作為部署方，trade[XYZ] 負責定義與營運自有市場，包括定義預言機、制定合約規格、設定預言機價格與槓桿上限，以及處理這些市場的結算。

Hyperliquid 協議負責共用的基礎設施。HIP-3 市場沿用 HyperCore 技術架構，包括其保證金機制與訂單簿。市場營運出現異常時，Hyperliquid 驗證者可投票決定是否對部署方執行罰沒。

trade[XYZ] 的文件也指出，其介面不保管使用者資產，也不營運 HyperCore。
