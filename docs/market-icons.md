# Market icons

Owner of where a market's icon comes from, which markets share one, which are drawn from this repository, and which icons get a plate. Implemented 2026-12-28; the evidence is in the task records on [the source and the shared icons](work-memory/sessions/2026-12-28-market-icon-sources.md) and on [the spot and local icons](work-memory/sessions/2026-12-28-market-icon-artwork.md).

## Source

Icons are read from the official terminal's host, `https://app.hyperliquid.xyz/coins/<file>.svg` (`TOKEN_ICON_BASE_URL`). For a file it does not have, the host answers with its application page and status 200, so a missing icon shows up as an image `error` event, never as a 404. `AssetDisplay` hands the candidates to the `Avatar` of `@sairn/ui`, which tries them in order and then shows the first two letters of the name.

| Market | File |
| --- | --- |
| Main-dex perp | the coin; a thousand-unit coin drops its `k` (`kPEPE` → `PEPE`) |
| HIP-3 perp | the whole name (`xyz:NVDA`) |
| Spot | `<display name>_spot` ([spot market names](spot-market-names.md), rule 4); `USDC` for USDC |

The official terminal drops a leading `k` from every perp name except `km:*`. This terminal drops it only from a main-dex perp and only before a capital letter, which gives the same result for every market listed on mainnet on 2026-12-28 and keeps dex names that start with `k` whole. A HIP-3 name is never read as a thousand units, not even in the ticker fallback below: testnet's `KNETIQ:kHYPE` marked 0.97 when `HYPE` marked 41.

Candidates, in order: the market's own file, the shared icon below, the local icon below, then the main-dex file of the same ticker. The last one predates this document; it draws delisted HIP-3 coins in history views and served no listed mainnet market on 2026-12-28. It goes by ticker alone, so it would show the wrong logo if a stock such as `xyz:STX` ever lost its own file (`STX` on the main dex is a crypto coin).

## Shared icons

`SHARED_HIP3_ICON_MARKETS` in `apps/terminal/src/config/market-icons.ts` lists the HIP-3 markets that have no file of their own and take the icon of another dex's market on the same underlying (operator decision of 2026-12-28). The market that lends its icon may be delisted, because the source keeps the file; if the file ever goes, the borrower shows letters again. It is a reviewed list, never a rule by ticker: the same ticker can name different assets. The market's own file is always tried first, so an entry stops mattering once the source adds one.

An entry needs the same underlying, shown by the two markets' `perpAnnotation` descriptions, or, where a dex publishes none, by the display name, keywords and mark price together. The contract unit may differ, because the icon names the underlying and not the contract.

Reviewed 2026-12-28:

- `io`: AAPL, AMD, CRCL, DRAM, EWY, GOOGL, INTC, META, MSFT, MU, NVDA, SKHX, SOXL, SOXS and TSLA take the `xyz` icon of the same ticker. `io` describes only SOXL and SOXS; the other 13 rest on equal display names, keywords that fit the same company or fund, and mark prices within 0.12%. The keyword lists mostly overlap only in part, and those of SKHX share no word (`skhynix`, `skhx` against `000660`, `memory`): that pair rests on the display name `SKHYNIX`, on `000660` being SK hynix's exchange code and on marks 0.04% apart.
- `para`: CRWD, SMCI and TTWO take the `xyz` icon of the same ticker; `para:ANTH` takes `xyz:ANT` (both describe one share of Anthropic).
- `xyz`: AVGO takes `para:AVGO`; `xyz:OPENAI` takes `io:OAI` (both display `OPENAI`, marks about 1% apart); COPPER takes the delisted `flx:COPPER` (both describe one pound of copper); XBI takes the delisted `vntl:BIOTECH`, whose description says it tracks the XBI ETF.
- Left out: `para:SMH` tracks a MarketVector index, `xyz:SMH` is the VanEck ETF; `io:NVDL` is a leveraged fund on NVDA, not NVDA; `vntl:ROBOT` tracks the BOTZ ETF, `xyz:BOT` is RoboStrategy; the delisted `xyz:URANIUM` has no description to compare with `xyz:URNM`.

### Spot tokens

Anyone can deploy a spot token under a known name, so a spot token never borrows an icon by name. `SHARED_SPOT_TOKEN_ICONS` lists the token ids that take the main-dex icon of the coin they wrap (operator decision of 2026-12-28, which relaxes the earlier rule that no spot token borrows). An entry needs two things. What the token wraps comes from its full name or from its linked HyperEVM contract, as the [LayerZero metadata](https://metadata.layerzero-api.com/v1/metadata) pegs it to the coin. The mark price of its USDC pair follows that coin. The icon names the coin, and says nothing about the bridge, its reserves or the deployer.

| Token | Token id | Icon | What names the coin | Mark of the USDC pair, 2026-12-28 |
| --- | --- | --- | --- | --- |
| XMR2 | `0x5f0c311fab64ce729122ed14d39c7332` | XMR | full name `XMR - Beluga` | 381.02; XMR perp 380.59 |
| HXMR | `0x700beac50c950503f401d218e52014e7` | XMR | full name `Hyperliquid XMR - Wagyu.xyz` | 382.22 |
| ZXMR | `0x8d791fd4abb0e197e0c4a718fddd64d3` | XMR | full name `Wrapped Monero` | 380.64 |
| XMRN | `0x31df97a61018272e68e73cbb8ddfe9de` | XMR | full name `XMR - noiho.xyz` | 379.68 |
| FXRP | `0x7624bce759ceb7eb1579fb18839d5fa6` | XRP | contract `0xd70659a6396285bf7214d7ea9673184e7c72e07e`, pegged to Flare's FXRP | 0.76309; XRP perp 0.76778 |
| CFX0 | `0x0ca8f537b3278090678f07d4d3b1fd98` | CFX | contract `0x0ceb237e109ee22374a567c6b09f373c73fa4cbb`, pegged to CFX on Conflux | 0.028779; CFX perp 0.028745 |

FXRP and CFX0 also have a USDH pair. Neither traded that day, so their marks (1.3338 and 0.055753) are stale and were not used. A pair knows its token's id; a balance knows only the token's name, and if two tokens ever had one name, the catalog's last one would decide (no duplicate existed on mainnet or testnet on 2026-12-28). Left out: `XMR1` (mark 0.00135) and `FXMR` (32.6) do not follow the price of XMR.

## Local icons

`LOCAL_MARKET_ICONS` maps a HIP-3 market to a file in `apps/terminal/public/coins/`, for markets no other market can lend an icon. It is keyed by the full market name and tried after the source and the shared icon. The files are served from the application's own origin (`/coins/*` is an asset path of the distribution).

**Ticker discs.** As on the official terminal, a fund is a navy disc (`#22344f`) with its ticker in amber (`#ffc233`): `xyz:EWT`, `xyz:KSTR`, `xyz:URNM`, `io:NVDL`, `para:GDX`, `para:IGV`. `para:SMH`, a semiconductor index, is drawn the same way. US Treasury yields (`para:2Y`, `10Y`, `30Y`) and the volatility index `mkts:BVIV`, delisted on 2026-12-28 and now seen in history only, are blue with white text. `xyz:NATGAS` is a drawn flame. A company whose mark this repository may not add gets its ticker in white on slate (`#3f515d`): `xyz:ARM`, `xyz:QCOM`, `xyz:MRNA`, `xyz:BOT`, `xyz:GIGADEV` (GIGA), `xyz:PURRDAT` (PURR), `io:POLY`, `io:KRAK` and `io:KLSH`. The letters are outlines of IBM Plex Sans (OFL), so no font is loaded. A disc holds at most four characters.

**Company marks.** The rule for a mark this repository adds, by the operator's decision of 2026-12-28:

1. Only an official file from the company's own site, with its shape and colours unchanged, on a white disc.
2. Only to identify the market; [the terms](../legal/terms.md) §10 say that showing a mark means no affiliation, sponsorship or endorsement.
3. A company whose published rules require permission gets no mark until it gives permission in writing.

What each company publishes, read on 2026-12-28 (not legal advice). Read the site's own terms of use for every company, not only its press or trademark pages: GigaDevice's rule stands only there, and the first pass missed it.

| Company | Published rule | Icon from this repository |
| --- | --- | --- |
| Bloom Energy | [Terms](https://www.bloomenergy.com/terms-of-use/): site content, logos included, is its property; no rule on use by others | own mark, paths of `be-abbrev-footer-dark.svg` |
| GigaDevice | [Terms](https://www.gigadevice.com/terms-of-use), II and IX: site content, logos included, is not to be displayed without its permission, and showing its marks on the site authorizes no use | disc |
| Anduril | [Name and logo](https://www.anduril.com/privacy-policy) not "without prior written permission" | none, letters; the name does not fit a disc |
| Arm | [Logo](https://www.arm.com/company/policies/trademarks/guidelines-trademarks) not "without written authorization" | disc |
| Qualcomm | [General site terms](https://www.qualcomm.com/site/terms-of-use): trademarks and images not to be used, within the limits of the law; no logo rule in public | disc |
| Moderna | [Trademarks](https://www.modernatx.com/terms-of-use) only with written consent "for each and every instance" | disc |
| RoboStrategy | [Marks](https://robostrategy.co/terms-of-use) only with written permission | disc |
| Kraken | [Custody terms](https://custody.kraken.com/legal): names and logos only with written permission | disc |
| Kalshi | [Developer agreement](https://assets.kalshi.com/Kalshi-Developer-Agreement.pdf): marks only as it authorizes. Its brand kit page was behind a bot check and was not read | disc |
| Polymarket | [Builder code of conduct](https://builders.polymarket.com/code-of-conduct): name and logo only with written approval. Its brand page answered 451 and was not read | disc |
| Hyperliquid Strategies | [Press kit](https://hypestrat.xyz/press-kit): for press and media, at least 20px tall, not boxed in; the smaller icons here cannot meet that | disc |

"No rule on use by others" is not a licence: Bloom Energy keeps all rights, and showing its mark rests on naming the market only. A disc shows the market's ticker as the exchange lists it; some of these rules also cover names, and showing the ticker is this project's judgement, not something they allow. To withdraw a mark, replace its file with a ticker disc, and check that the branch to be pushed does not carry the file in its history: the repository is public.

**Marks from the icon source.** The rule above does not filter the source. The market's own file always comes first, and the source has company marks for many listed stocks, whose rules were not read. On 2026-12-28 it added files for `xyz:ANDURIL`, `xyz:KALSHI`, `xyz:KRAKEN` and `xyz:POLY`, so those markets show the companies' marks, as on the official terminal, while `io:ANDURIL`, `io:KLSH`, `io:KRAK` and `io:POLY` show letters or a disc: lending them the mark would be this repository's own choice. The operator decided on 2026-12-30 to keep showing the source's own marks, those of companies that require permission included.

## Plates

Some files are transparent artwork in one dark or one light colour and vanish on one of the two themes. `MARKET_ICON_PLATES` gives them the background the official terminal gives them, the same in both themes: 26 on white (`bg-market-icon-plate-light`), 16 on its dark base (`bg-market-icon-plate-dark`). The plate belongs to the icon file, so it follows a fallback to another file, and it is drawn once that file has loaded, again each time the icon changes, so neither letters nor a slow download show an empty disc. The official table also colours `FET` and `ZEN`; both files bring their own background, so they are left out.

A scan on 2026-12-28 of the icon files the listed markets use (504, of which 501 could be rasterized) found no other transparent icon that is hard to see on `#0f1a1f`. The two files borrowed from delisted markets, `flx:COPPER` and `vntl:BIOTECH`, joined after that scan (506 files in all) and are opaque discs. On white, the transparent icons outside the table are coloured marks (for example `HYPE`, `LUNC`, `WLFI`) and were left as they are.

## Not covered

- On the evening of 2026-12-28, 19 HIP-3 markets, 152 spot pairs and `PEOPLE` still show letters: 172 markets with 0.04% of the day's volume, 101 of them without a trade. The largest are `io:ANDURIL` and `io:PRL`; no icon was looked for beyond the companies above.
- `Avatar` does not retry after a network error while it stays mounted, and the service worker stores the icon host's cross-origin answers without being able to read them (opaque responses), so an icon added later can stay hidden behind a stored answer until a background refresh succeeds and the icon is requested again.

## Re-sync

1. Download the official `config-*.js` chunk. The icon rules are next to `` `/coins/` ``: the object of backgrounds just before it, and the function that drops the `k`. The spot names have their own procedure in [spot market names](spot-market-names.md).
2. Compare the backgrounds with `MARKET_ICON_PLATES`.
3. Request the file of every market, delisted ones included, and look at the content type, not the status. Review new pairs as above before adding them. Remove a local file and its entries once the source has its own.
4. Run `pnpm --dir apps/terminal exec vitest run src/lib/tests/market-icons.test.tsx` and `pnpm --dir apps/terminal test:browser:market-selector-layout`.
