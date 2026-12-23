---
id: fixture-c-guide
locale: de
title: Wie {{value:brand.name}} Handelsgebühren anzeigt
description: "Ein Fixture-Artikel: wie das Terminal den Basis-Taker-Satz und ein schwankendes Volumen anzeigt."
keyPoints:
  - Der Basis-Taker-Satz stammt aus der Gebührenkonfiguration.
  - Volumenzahlen ändern sich täglich.
  - Jeder Abschnitt hat einen festen Anker.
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

Diese Fixture-Seite erklärt, wie {{value:brand.name}} Handelsgebühren anzeigt. Der Basis-Taker-Satz auf der Haupt-DEX beträgt {{value:fee.taker.base}}, und das Tagesvolumen der gelisteten Perpetuals lag bei {{value:markets.volume-24h}}.

## Was der Satz ist {#what-the-rate-is}

Der Satz ist ein Anteil am Orderwert.

## Wie der Markpreis verwendet wird {#mark-price}

Der Markpreis bestimmt den nicht realisierten Gewinn und Verlust. Lesen Sie vor dem Handel [die Risikohinweise][risk].

[risk]: /risk/

## In einer späteren Revision ergänzt {#added-later}

Dieser Abschnitt kam mit der zweiten englischen Revision hinzu.

## Fragen {#faq}

### Ist der Satz auf jedem Markt gleich?

Nein. HIP-3-Märkte können ihre Gebühren skalieren; prüfen Sie die Orderübersicht vor dem Absenden.
