# Market icons

Owner of where a market's icon comes from, which markets share one, and which icons get a plate. Implemented 2026-12-28; the evidence is in the [task record](work-memory/sessions/2026-12-28-market-icon-sources.md).

## Source

Icons are read from the official terminal's host, `https://app.hyperliquid.xyz/coins/<file>.svg` (`TOKEN_ICON_BASE_URL`). For a file it does not have, the host answers with its application page and status 200, so a missing icon shows up as an image `error` event, never as a 404. `AssetDisplay` hands the candidates to the `Avatar` of `@sairn/ui`, which tries them in order and then shows the first two letters of the name.

| Market | File |
| --- | --- |
| Main-dex perp | the coin; a thousand-unit coin drops its `k` (`kPEPE` → `PEPE`) |
| HIP-3 perp | the whole name (`xyz:NVDA`) |
| Spot | `<display name>_spot` ([spot market names](spot-market-names.md), rule 4); `USDC` for USDC |

The official terminal drops a leading `k` from every perp name except `km:*`. This terminal drops it only before a capital letter, which gives the same result for every market listed on mainnet on 2026-12-28 and keeps dex names that start with `k` whole.

Candidates, in order: the market's own file, the shared icon below, then the main-dex file of the same ticker. The last one predates this document; it draws delisted HIP-3 coins in history views and served no listed mainnet market on 2026-12-28. It goes by ticker alone, so it would show the wrong logo if a stock such as `xyz:STX` ever lost its own file (`STX` on the main dex is a crypto coin).

## Shared icons

`SHARED_HIP3_ICON_MARKETS` in `apps/terminal/src/config/market-icons.ts` lists the HIP-3 markets that have no file of their own and take the icon of another dex's market on the same underlying (operator decision of 2026-12-28). It is a reviewed list, never a rule by ticker: the same ticker can name different assets. The market's own file is always tried first, so an entry stops mattering once the source adds one.

An entry needs the same underlying, shown by the two markets' `perpAnnotation` descriptions, or, where a dex publishes none, by the display name, keywords and mark price together. The contract unit may differ, because the icon names the underlying and not the contract.

Reviewed 2026-12-28:

- `io`: AAPL, AMD, CRCL, DRAM, EWY, GOOGL, INTC, META, MSFT, MU, NVDA, SKHX, SOXL, SOXS and TSLA take the `xyz` icon of the same ticker. `io` describes only SOXL and SOXS; the other 13 rest on equal display names and keywords and mark prices within 0.12%.
- `para`: CRWD, SMCI and TTWO take the `xyz` icon of the same ticker; `para:ANTH` takes `xyz:ANT` (both describe one share of Anthropic).
- `xyz`: AVGO takes `para:AVGO`; `xyz:OPENAI` takes `io:OAI` (both display `OPENAI`, marks about 1% apart).
- Left out: `para:SMH` tracks a MarketVector index, `xyz:SMH` is the VanEck ETF.
- Spot tokens never borrow a perp icon: anyone can deploy a spot token under a known name.

## Plates

Some files are transparent artwork in one dark or one light colour and vanish on one of the two themes. `MARKET_ICON_PLATES` gives them the background the official terminal gives them, the same in both themes: 26 on white (`bg-market-icon-plate-light`), 16 on its dark base (`bg-market-icon-plate-dark`). The plate belongs to the icon file, so it follows a fallback to another file, and letters never get one. The official table also colours `FET` and `ZEN`; both files bring their own background, so they are left out.

A scan on 2026-12-28 of the icon files the listed markets use (504, of which 501 could be rasterized) found no other transparent icon that is hard to see on `#0f1a1f`. On white, the transparent icons outside the table are coloured marks (for example `HYPE`, `LUNC`, `WLFI`) and were left as they are.

## Not covered

- On 2026-12-28, 56 HIP-3 markets, 160 spot pairs and `PEOPLE` have no usable icon and show letters. Adding company logos by hand is part of the open trademark question in the [website plan](website-plan.md).
- `Avatar` does not retry after a network error while it stays mounted, and the service worker stores whatever the icon host answers, so an icon added later appears one visit late.

## Re-sync

1. Download the official `config-*.js` chunk. The icon rules are next to `` `/coins/` ``: the object of backgrounds just before it, and the function that drops the `k`. The spot names have their own procedure in [spot market names](spot-market-names.md).
2. Compare the backgrounds with `MARKET_ICON_PLATES`.
3. Request the file of every listed market and look at the content type, not the status. Review new pairs as above before adding them.
4. Run `pnpm --dir apps/terminal exec vitest run src/lib/tests/market-icons.test.tsx` and `pnpm --dir apps/terminal test:browser:market-selector-layout`.
