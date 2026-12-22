---
id: fixture-c-guide
locale: en
title: How {{value:brand.name}} shows trading fees
description: "A fixture article: how the terminal shows the base taker rate, with a volatile volume figure."
keyPoints:
  - The base taker rate comes from the fee configuration.
  - Volume figures change every day.
  - Every section has a stable anchor.
revision: 2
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

This fixture page explains how {{value:brand.name}} shows trading fees. The base taker rate on the main dex is {{value:fee.taker.base}}, and the day's volume across listed perpetuals was {{value:markets.volume-24h}}.

## What the rate is {#what-the-rate-is}

The rate is a share of the order value. It is charged when an order takes liquidity. The funding rate is a different payment between longs and shorts.

## How the mark price is used {#mark-price}

The mark price decides unrealized profit and loss. A second mention of the mark price stays plain text. Read [the risk disclosure][risk] before you trade.

[risk]: /risk/

```text
mark price in code is not linked
```

## Added in a later revision {#added-later}

This section was added in the second English revision, so older translations do not have it yet.

## Questions {#faq}

### Is the rate the same on every market?

No. HIP-3 markets can scale their fees, so read the order summary before you submit.
