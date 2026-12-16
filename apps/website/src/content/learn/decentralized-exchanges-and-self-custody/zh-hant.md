---
id: decentralized-exchanges-and-self-custody
locale: zh-Hant
title: 去中心化交易所與自行託管
description: 以 HyperCore 文件為例，說明鏈上訂單簿的運作方式，並交代所引文件對簽署與自行託管的說明範圍。
keyPoints:
  - 根據 Hyperliquid 文件，HyperCore 的每筆委託、取消委託、成交與強制平倉都在鏈上進行。
  - HyperCore 為每個資產維護各自的訂單簿，並依價格優先、時間優先的原則撮合委託。
  - HyperCore 文件指出，其訂單簿的運作方式與中心化交易所類似，但 HyperCore 不依賴鏈下訂單簿。
  - 所引文件未說明帳戶金鑰由誰持有、使用者在哪個步驟簽署，或資產如何保管。
revision: 1
translatedFrom: 1
rules: [R12, R9, R14, R11, R5]
claims: []
answers:
  - group: decentralized exchange.head
    anchor: what-is-a-decentralized-exchange
  - group: decentralized exchange.what_is
    anchor: what-is-a-decentralized-exchange
  - group: decentralized exchange.how_it_works
    anchor: how-an-on-chain-order-book-works
  - group: custody.what_is
    anchor: signing-and-self-custody
  - group: decentralized exchange.versus
    anchor: compared-with-a-centralized-exchange
  - group: decentralized exchange.other
    anchor: faq
related: []
nativeReviewed: false
---

本文以 Hyperliquid 的 HyperCore 為例，說明去中心化交易所。根據 Hyperliquid 文件，HyperCore 在鏈上維護訂單簿，每筆委託、取消委託、成交與強制平倉都在鏈上透明進行。所引文件未涵蓋帳戶金鑰或簽署，因此本文未說明這些事項。

## 什麼是去中心化交易所 {#what-is-a-decentralized-exchange}

Hyperliquid 文件指出，Hyperliquid 是以建立完全在鏈上運作的開放金融系統為願景而打造的區塊鏈（[關於 Hyperliquid](https://hyperliquid.gitbook.io/hyperliquid-docs)）。Hyperliquid 由名為 HyperBFT 的共識演算法保障安全（[HyperCore 概覽](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/overview)）。

HyperCore 是 Hyperliquid 狀態的一部分，涵蓋完全在鏈上運作的永續合約與現貨訂單簿（[關於 Hyperliquid](https://hyperliquid.gitbook.io/hyperliquid-docs/about-hyperliquid)）。在 HyperCore 中，每筆委託、取消委託、成交與強制平倉都在鏈上透明進行。

## 鏈上訂單簿如何運作 {#how-an-on-chain-order-book-works}

HyperCore 的狀態包含每個資產各自的訂單簿（[訂單簿](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)）。送至訂單簿的委託，其價格須為最小價格變動單位的整數倍，數量須為最小數量變動單位的整數倍，才會加入訂單簿。委託依價格優先、時間優先的原則撮合。

對於永續合約資產，訂單簿的操作會參照結算系統，所有部位與保證金檢查均由該系統處理。建立新委託時會檢查保證金，每次撮合時也會再次檢查掛單方的保證金。

根據 [HyperCore 概覽](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/overview)，完全去中心化是核心設計原則之一，交易順序透過 HyperBFT 共識統一。[訂單簿文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book) 也指出，記憶體池與共識邏輯能辨識與 HyperCore 訂單簿互動的交易在操作上的含義。

## 簽署與自行託管 {#signing-and-self-custody}

本文引用的文件說明了 Hyperliquid 區塊鏈及其訂單簿。這些文件未說明帳戶金鑰由誰持有、使用者在哪個步驟以自己持有的金鑰簽署，或資產如何保管。

因此，本文未說明自行託管在此協議中的運作方式，也未說明自行託管涉及的責任，例如金鑰遺失或外洩的後果。這些事項需要引用有涵蓋相關內容的來源。

## 與中心化交易所比較 {#compared-with-a-centralized-exchange}

Hyperliquid 文件指出，HyperCore 訂單簿的運作方式與中心化交易所的訂單簿類似（[訂單簿](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)）。文件也指出，HyperCore 不依賴鏈下訂單簿作為權宜之計（[HyperCore 概覽](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/overview)）。

所引文件未比較 HyperCore 與中心化交易所的簽署或資產保管方式，因此本文未做這項比較。

## 常見問題 {#faq}

**委託與成交會記錄在鏈上嗎？**
根據 Hyperliquid 文件，在 HyperCore 中，每筆委託、取消委託、成交與強制平倉都在鏈上透明進行。

**委託如何撮合？**
根據 [訂單簿文件](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/order-book)，送至 HyperCore 訂單簿的委託會依價格優先、時間優先的原則撮合。

**本文有說明如何持有金鑰或簽署嗎？**
沒有。所引文件未涵蓋金鑰、簽署或資產保管方式。
