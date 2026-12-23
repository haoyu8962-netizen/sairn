---
id: fixture-c-guide
locale: ja
title: "{{value:brand.name}} の手数料の表示"
description: "フィクスチャの記事：基本テイカー手数料率と変動する出来高の表示。"
keyPoints:
  - 基本テイカー手数料率は手数料設定から取ります。
  - 出来高は毎日変わります。
  - 各セクションには固定のアンカーがあります。
revision: 1
translatedFrom: 2
riskSentence: spot
rules: [R8]
claims: []
answers:
  - group: fixture-c.what_is
    anchor: what-the-rate-is
  - group: fixture-c.mark_price
    anchor: mark-price
related: [glossary/fixture-c-term, learn/fixture-c-other, learn/fixture-c-expired]
nativeReviewed: false
---

このフィクスチャのページでは、{{value:brand.name}} が取引手数料をどう表示するかを説明します。メイン DEX の基本テイカー手数料率は {{value:fee.taker.base}} で、上場している無期限先物の一日の出来高は {{value:markets.volume-24h}} でした。

## 手数料率とは {#what-the-rate-is}

手数料率は注文金額に対する割合です。資金調達率はロングとショートの間の別の支払いです。

## マーク価格の使われ方 {#mark-price}

マーク価格は未実現損益を決めます。二回目のマーク価格はリンクしません。取引の前に[リスクの説明][risk]を読んでください。

[risk]: /risk/

## 後の版で追加 {#added-later}

このセクションは英語の後の版で追加されました。

## よくある質問 {#faq}

### どの市場でも手数料率は同じですか？

いいえ。HIP-3 の市場は手数料を調整できるため、注文前に注文の概要を確認してください。
