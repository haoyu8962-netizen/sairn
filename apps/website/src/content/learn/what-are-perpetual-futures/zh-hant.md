---
id: what-are-perpetual-futures
locale: zh-Hant
title: "什麼是永續合約？"
description: "用淺白的方式說明永續合約，包括資金費用如何讓合約價格貼近標的資產價格、標記價格和預言機價格各有什麼用途、槓桿如何放大獲利與虧損，以及部位何時會被強制平倉。"
keyPoints:
  - "永續合約是追蹤標的資產價格的衍生性商品，沒有到期日。"
  - "資金費用由多頭與空頭互相支付，使合約價格貼近標的資產的現貨價格，協議不就這些款項收取手續費。"
  - "預言機價格用於計算資金費率，標記價格則用於計算保證金、判定強制平倉及計算未實現損益。"
  - "槓桿會放大獲利與虧損。當保證金不足以維持部位時，部位會被強制平倉。"
  - "部分參數因合約而異，詳見各合約規格。"
revision: 1
translatedFrom: 1
rules: [R5, R6, R8, R11, R12, R14]
claims: []
answers:
  - group: "perpetual futures.what_is"
    anchor: what-is-a-perpetual-future
  - group: "perpetual futures.head"
    anchor: what-is-a-perpetual-future
  - group: "perpetual futures.other"
    anchor: margin-and-leverage
  - group: "perpetual futures.how_it_works"
    anchor: funding
  - group: "underlying:bitcoin/perpetual futures.what_is"
    anchor: bitcoin-and-ethereum
  - group: "underlying:bitcoin/perpetual futures.how_it_works"
    anchor: bitcoin-and-ethereum
  - group: "underlying:ethereum/perpetual futures.what_is"
    anchor: bitcoin-and-ethereum
related: []
nativeReviewed: false
---

永續合約是追蹤標的資產價格的衍生性商品，英文常簡稱為 perps。永續合約沒有到期日，透過多頭與空頭之間支付的資金費用，使合約價格貼近標的資產的現貨價格。槓桿會放大獲利與虧損，當保證金不足以維持部位時，部位會被強制平倉。

## 什麼是永續合約 {#what-is-a-perpetual-future}

Hyperliquid 文件將永續合約定義為沒有到期日的衍生性商品。這類合約沒有預定的交割結算日，透過資金費用讓合約價格逐漸靠近標的資產的現貨價格。詳見[合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)。

各合約透過預言機指數追蹤標的資產的現貨價格。

## 多頭與空頭部位 {#long-and-short}

持有多頭部位時，合約價格上漲就會獲利，下跌則會虧損。持有空頭部位時，合約價格下跌就會獲利，上漲則會虧損。

資金費用也在多頭與空頭之間支付，支付方向取決於資金費率。

## 資金費用 {#funding}

永續合約沒有到期日，因此透過資金費用使合約價格貼近標的資產價格。資金費用由多頭或空頭的一方直接支付給另一方，協議不就這些款項收取手續費。詳見 [Hyperliquid 資金費用文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。

資金費率為正時，多頭支付給空頭。資金費率為負時，空頭支付給多頭。資金費率中的溢價反映合約價格與預言機價格的偏差。資金費率依文件所列的公式計算。

計算結果是 8 小時的資金費率。資金費每小時支付，按計算所得資金費率的八分之一結算。

完整公式和溢價的計算方式見[資金費用文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。

## 標記價格與預言機價格 {#mark-and-oracle-prices}

協議以訂單簿資料和外部資料建立多種穩健的價格指標，以降低市場操縱風險。詳見[穩健價格指數](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)。

- **預言機價格。** 預言機價格用於計算資金費率。穩健價格指數文件指出，預言機價格採用各中心化交易場所現貨價格的加權中位數。合約規格指出，對部分合約而言，Hyperliquid 的現貨市場是流動性最高的現貨預言機資料來源。
- **標記價格。** 標記價格大致取下列數值的中位數：以訂單簿中間價與預言機價格之差的移動平均值調整後的預言機價格、訂單簿最佳買價與最佳賣價及最近一筆成交價的中位數，以及外部交易場所永續合約中間價的加權中位數。標記價格用於計算保證金、判定強制平倉及計算未實現損益。

## 保證金與槓桿 {#margin-and-leverage}

開倉需要保證金。所需保證金為部位數量乘以標記價格，再除以槓桿。同樣大小的部位，槓桿越高，所需的保證金就越少。詳見[保證金文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)。

對同樣大小的部位而言，相同幅度的價格變動帶來的損益金額相同。保證金越少，這筆損益占保證金的比重就越大。因此，價格朝有利方向變動時，獲利占保證金的比重會更大，朝不利方向變動時，虧損占保證金的比重也會更大。

槓桿只在開倉時檢查。文件指出，開倉後，交易者須自行監控槓桿使用情況，以避免強制平倉。

## 強制平倉 {#liquidation}

當部位朝不利方向變動，導致帳戶淨值低於維持保證金時，保證金已不足以維持部位，便會觸發強制平倉。強制平倉以標記價格判定，可降低訂單簿單一瞬間價格變動的影響。詳見[強制平倉文件](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。

根據強制平倉文件，多數強制平倉會直接透過訂單簿執行。帳戶淨值低於維持保證金時，協議會先嘗試將平倉委託送至訂單簿，部位可能全部或部分平倉。如果全部或部分平倉後重新符合維持保證金要求，剩餘的擔保品仍歸交易者所有。

如果透過訂單簿平倉未能成功，且帳戶淨值繼續下跌，低於強制平倉文件所列的門檻，就會觸發後備強制平倉。該門檻低於維持保證金。進入後備強制平倉程序時，維持保證金不會退還給交易者。

## 比特幣與以太幣永續合約 {#bitcoin-and-ethereum}

文件列出加密資產永續合約的規格。各合約均為線性永續合約，以對應現貨資產的預言機指數為標的。詳見[合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)。

部分參數因合約而異，資金費用文件指引讀者查閱合約規格。合約規格將 BTC 與 ETH 的資金費用參數和其他所有資產分開列出。各市場的參數請以對應的合約規格為準。

資金費用文件指出，資金費率上限與資金費用的結算間隔不因資產而異。

## 延伸閱讀 {#further-reading}

- 資金費率的計算方式見 Hyperliquid 文件的[資金費用](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)。
- 標記價格與預言機價格見[穩健價格指數](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/robust-price-indices)。
- [保證金](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)與[強制平倉](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)。
- [合約規格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications)。
