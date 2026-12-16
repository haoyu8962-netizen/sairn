---
id: leverage
locale: zh-Hant
title: 槓桿與保證金、虧損及強制平倉的關係
description: 說明永續合約的槓桿如何影響部位所需的保證金，以及協議如何處理保證金與強制平倉。
keyPoints:
  - 在部位數量相同的情況下，槓桿越高，開倉所需的保證金越少。
  - 部位數量與損益金額相同時，槓桿越高，該筆損益占起始保證金的比例就越大。
  - 槓桿上限因資產而異，協議只在開倉時檢查槓桿。
  - 全倉模式下，擔保品可在帳戶內各全倉部位之間通用。逐倉保證金模式下，擔保品僅用於對應的資產。
  - 當帳戶淨值低於維持保證金要求時，部位會被強制平倉。協議會先將平倉委託送至訂單簿。
revision: 1
translatedFrom: 1
rules:
  - R5
  - R6
  - R11
  - R12
  - R14
claims: []
answers:
  - group: leverage trading.what_is
    anchor: what-is-leverage
  - group: leverage trading.how_it_works
    anchor: profit-and-loss
  - group: leverage trading.head
    anchor: what-is-leverage
  - group: underlying:bitcoin/leverage trading.head
    anchor: bitcoin-example
  - group: leverage trading.versus
    anchor: cross-and-isolated
  - group: underlying:bitcoin/leverage trading.what_is
    anchor: bitcoin-example
  - group: hyperliquid/leverage trading.head
    anchor: leverage-limits
  - group: hyperliquid/leverage trading.how_it_works
    anchor: initial-and-maintenance-margin
  - group: hyperliquid/leverage trading.other
    anchor: liquidation
related: []
nativeReviewed: false
---

永續合約的槓桿決定交易者須為部位準備多少保證金。部位數量相同時，設定的槓桿越高，開倉所需的保證金越少，同樣金額的獲利或虧損占起始保證金的比例也越大。當帳戶淨值低於維持保證金要求時，部位會被強制平倉。

## 什麼是槓桿 {#what-is-leverage}

依協議規則，開倉所需的保證金等於部位數量乘以標記價格，再除以交易者設定的槓桿（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。因此，名目價值相同的部位，槓桿越高，所需的保證金越少。即使所需保證金減少，部位數量與價值仍維持原來的水準。

## 槓桿與部位所需的保證金 {#profit-and-loss}

部位數量相同時，交易者設定的槓桿越高，開倉所需的保證金越少（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。因此，設定較高的槓桿時，同樣金額的獲利或虧損占起始保證金的比例就越大。

強制平倉以標記價格為準。在波動率較高的時段，或部位採用較高槓桿時，標記價格可能與訂單簿上的價格有明顯差距（[Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。

## 以比特幣永續合約為例 {#bitcoin-example}

以使用槓桿的比特幣永續合約多頭部位為例。開倉所需的保證金等於部位數量乘以標記價格，再除以交易者設定的槓桿（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。提高槓桿會降低所需的保證金，部位數量則維持不變，因此部位的名目價值相對於保證金會更大。這項公式也適用於該永續合約的空頭部位。

## 槓桿上限因市場而異 {#leverage-limits}

文件指出，各資產有各自的槓桿上限（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。交易者可在該上限內設定部位的槓桿，也可直接提高既有部位的槓桿，無須先平倉。協議只在開倉時檢查槓桿。開倉後，交易者須自行留意槓桿使用情況，以避免強制平倉。

## 起始保證金與維持保證金 {#initial-and-maintenance-margin}

起始保證金是開倉時所需的保證金，會用於該部位（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。文件以資產達到槓桿上限時所需的起始保證金為基準，訂定維持保證金要求。對全倉部位而言，當計入未實現損益的帳戶淨值低於以所有未平倉部位的總名目價值乘上維持保證金比例所得的金額時，便會觸發強制平倉。逐倉部位採用相同的判定方式，計算時只納入該部位的逐倉保證金與名目價值。

## 全倉與逐倉保證金 {#cross-and-isolated}

全倉模式下，擔保品可在帳戶內各全倉部位之間通用，適用的部位取決於帳戶設定（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。採用逐倉保證金時，資產的擔保品僅用於該資產。該資產的部位若被強制平倉，其他逐倉或全倉部位不受影響。

## 強制平倉 {#liquidation}

當帳戶淨值低於維持保證金要求時，部位會被強制平倉。協議會先將平倉委託送至訂單簿，嘗試平倉（[Liquidations](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations)）。若部位全部或部分平倉後已符合維持保證金要求，剩餘擔保品仍歸交易者所有。

若透過訂單簿進行的強制平倉未能成功，且帳戶淨值進一步跌破文件依維持保證金訂定的較低門檻，就會啟動後備強制平倉。後備強制平倉時，維持保證金不會退回給交易者。若全倉部位進入後備強制平倉，且交易者沒有逐倉部位，帳戶淨值將歸零。

## 在協議上使用槓桿前 {#before-using-leverage}

- 確認該市場的槓桿上限，因為上限因資產而異。
- 選擇全倉或逐倉保證金，並確認各部位可動用哪些擔保品。
- 開倉後持續留意部位。協議只在開倉時檢查槓桿，標記價格也可能與訂單簿上的價格不同。
- 若部位的未實現損益為負，文件列出的可採取措施包括部分或全部平倉，以及為逐倉部位增加保證金（[Margining](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)）。

槓桿交易可能使部位的保證金全數虧損。採用全倉模式時，虧損可能波及可在各全倉部位之間通用的擔保品。本文內容不構成任何獲利承諾。
