# Market icons

Owner of where a market's icon comes from, which markets share one, which are drawn from this repository, and which icons get a plate. Implemented 2026-12-28 to 2026-12-31; the evidence is in the task records on [the source and the shared icons](work-memory/sessions/2026-12-28-market-icon-sources.md), [the spot and local icons](work-memory/sessions/2026-12-28-market-icon-artwork.md), [the generated discs](work-memory/sessions/2026-12-30-market-ticker-disc.md) and [the remaining companies](work-memory/sessions/2026-12-31-remaining-company-icons.md).

## Source

Icons are read from the official terminal's host, `https://app.hyperliquid.xyz/coins/<file>.svg` (`TOKEN_ICON_BASE_URL`). For a file it does not have, the host answers with its application page and status 200, so a missing icon shows up as an image `error` event, never as a 404. `AssetDisplay` hands the candidates to the `Avatar` of `@sairn/ui`, which tries them in order; when none loads, the terminal draws a [ticker disc](#generated-discs).

| Market | File |
| --- | --- |
| Main-dex perp | the coin; a thousand-unit coin drops its `k` (`kPEPE` → `PEPE`) |
| HIP-3 perp | the whole name (`xyz:NVDA`) |
| Spot | `<display name>_spot` ([spot market names](spot-market-names.md), rule 4); `USDC` for USDC |

The official terminal drops a leading `k` from every perp name except `km:*`. This terminal drops it only from a main-dex perp and only before a capital letter, which gives the same result for every market listed on mainnet on 2026-12-28 and keeps dex names that start with `k` whole. A HIP-3 name is never read as a thousand units, not even in the ticker fallback below: testnet's `KNETIQ:kHYPE` marked 0.97 when `HYPE` marked 41.

Candidates, in order: the market's own file, the shared icon below, the local icon below, then the main-dex file of the same ticker. The last one predates this document; it draws delisted HIP-3 coins in history views and served no listed mainnet market on 2026-12-28. It goes by ticker alone, so it would show the wrong logo if a stock such as `xyz:STX` ever lost its own file (`STX` on the main dex is a crypto coin).

## Shared icons

`SHARED_HIP3_ICON_MARKETS` in `apps/terminal/src/config/market-icons.ts` lists the HIP-3 markets that have no file of their own and take the icon of another dex's market on the same underlying (operator decision of 2026-12-28) or of the spot token a perp tracks. The market that lends its icon may be delisted, because the source keeps the file; if the file ever goes, the borrower gets a ticker disc instead. It is a reviewed list, never a rule by ticker: the same ticker can name different assets. The market's own file is always tried first, so an entry stops mattering once the source adds one.

An entry needs the same underlying, shown by the two markets' `perpAnnotation` descriptions, or, where a dex publishes none, by the display name, keywords and mark price together. The contract unit may differ, because the icon names the underlying and not the contract.

Reviewed 2026-12-28:

- `io`: AAPL, AMD, CRCL, DRAM, EWY, GOOGL, INTC, META, MSFT, MU, NVDA, SKHX, SOXL, SOXS and TSLA take the `xyz` icon of the same ticker. `io` describes only SOXL and SOXS; the other 13 rest on equal display names, keywords that fit the same company or fund, and mark prices within 0.12%. The keyword lists mostly overlap only in part, and those of SKHX share no word (`skhynix`, `skhx` against `000660`, `memory`): that pair rests on the display name `SKHYNIX`, on `000660` being SK hynix's exchange code and on marks 0.04% apart.
- `io` again, 2026-12-30: ANDURIL, KLSH, KRAK and POLY take `xyz:ANDURIL`, `xyz:KALSHI`, `xyz:KRAKEN` and `xyz:POLY`, which the source added on 2026-12-28. Both sides are pre-IPO markets with the same display name (KLSH displays `KALSHI`, KRAK `KRAKEN`) or the keyword `polymarket`, and marks within 0.2% at the time of reading, except Kraken's, 5% apart; `io` publishes no description. `io:U` takes `xyz:U` (Unity Software) and `io:TCNT` takes `xyz:TENCENT`: keyword `unity` on both sides of the first, display name `TENCENT` on both sides of the second with keyword `hk700`, marks within 0.1%.
- `para`: CRWD, SMCI and TTWO take the `xyz` icon of the same ticker; `para:ANTH` takes `xyz:ANT` (both describe one share of Anthropic). On 2026-12-30 also MELI, which takes `xyz:MELI` (both describe one share of MercadoLibre), and two perps on tokens that take the source's spot file: DRV takes `DRV_spot` and TREAD `TREAD_spot`. The spot tokens' linked contracts are pegged by LayerZero to Derive and tread.fi on Ethereum, `para` describes the same tokens, and the marks are within 0.6%.
- `xyz`: AVGO takes `para:AVGO`; `xyz:OPENAI` takes `io:OAI` (both display `OPENAI`, marks about 1% apart); COPPER takes the delisted `flx:COPPER` (both describe one pound of copper); XBI takes the delisted `vntl:BIOTECH`, whose description says it tracks the XBI ETF.
- Left out: `para:SMH` tracks a MarketVector index, `xyz:SMH` is the VanEck ETF; `io:NVDL` is a leveraged fund on NVDA, not NVDA; `vntl:ROBOT` tracks the BOTZ ETF, `xyz:BOT` is RoboStrategy; the delisted `xyz:URANIUM` has no description to compare with `xyz:URNM`.

### Spot tokens

Anyone can deploy a spot token under a known name, so a spot token never borrows an icon by name. `SHARED_SPOT_TOKEN_ICONS` lists the token ids that take the icon file of the coin or company they wrap (operator decisions of 2026-12-28 and 2026-12-30). An entry needs two things:

1. What the token wraps comes from its full name or from its linked HyperEVM contract: the contract's own name, or the coin the [LayerZero metadata](https://metadata.layerzero-api.com/v1/metadata) pegs it to.
2. Either the mark price of its USDC pair follows that asset, or, for a token that hardly trades, the deployer is an issuer known from other tokens that do or that the source has icons for (`tokenDetails` gives the deployer).

The icon names the asset, and says nothing about the bridge, its reserves or the deployer.

| Token | Token id | Icon | What names the coin | Mark of the USDC pair, 2026-12-28 |
| --- | --- | --- | --- | --- |
| XMR2 | `0x5f0c311fab64ce729122ed14d39c7332` | XMR | full name `XMR - Beluga` | 381.02; XMR perp 380.59 |
| HXMR | `0x700beac50c950503f401d218e52014e7` | XMR | full name `Hyperliquid XMR - Wagyu.xyz` | 382.22 |
| ZXMR | `0x8d791fd4abb0e197e0c4a718fddd64d3` | XMR | full name `Wrapped Monero` | 380.64 |
| XMRN | `0x31df97a61018272e68e73cbb8ddfe9de` | XMR | full name `XMR - noiho.xyz` | 379.68 |
| FXRP | `0x7624bce759ceb7eb1579fb18839d5fa6` | XRP | contract `0xd70659a6396285bf7214d7ea9673184e7c72e07e`, pegged to Flare's FXRP | 0.76309; XRP perp 0.76778 |
| CFX0 | `0x0ca8f537b3278090678f07d4d3b1fd98` | CFX | contract `0x0ceb237e109ee22374a567c6b09f373c73fa4cbb`, pegged to CFX on Conflux | 0.028779; CFX perp 0.028745 |

Issuers, 2026-12-30 (deployers from `tokenDetails`; full token ids are in the code):

| Issuer | Deployer | Tokens → icon | Evidence |
| --- | --- | --- | --- |
| dStock | `0x9a93d97627…` | CRCL, GOOGL, AAPL, HOOD, AMZN, META, MSFT, ORCL, MU, SPCX → the `xyz` file of the same ticker; AVGO → `para:AVGO`; BNB1 → `BNB` | one deployer and one contract owner; the linked contracts are named `Apple (dStock)` and so on. On the days they traded, their daily closes stayed near the asset's perp (median gap under 1.5% for nine of the twelve; AVGO 3.0%, SPCX 3.3%, ORCL 8.5%). They trade rarely, so today's mark can be far off (AVGO 223 and 400). The issuer documents itself at [docs.dstock.com](https://docs.dstock.com) |
| xStock | `0xe2810af447…` | SNDKX, SPCXX, TSLAX, AAPLX, CRCLX → the `xyz` file of the company | full names `Wrapped Tesla xStock` and so on; the source has files for six other tokens of this deployer (NVDAX, SPYX, QQQX, SKHYX, MUX, ANTX), and the issuer's public API lists all five. None has traded |
| Unit | `0xf036a52614…` | UWLD → `WLD`, UMEGA → `MEGA`, USPYX → `SPYX_spot`; UMOG → a local file | full names `Unit Worldcoin` and so on; the deployer is the one [Unit's docs](https://docs.hyperunit.xyz) name. The three have not traded, and Unit's asset list does not have the four yet |

Left out: SLV, SPY, QQQ and GLD of dStock are funds, and the source has only the metal, the index or another issuer's wrapper. TAO1, TRX1, ZEC1 and TSLA name Wagyu.xyz in their full names, but share the deployer of `XMR1`, whose price broke from XMR on 2026-11-20 (507 the day before, 0.70 that day).

FXRP and CFX0 also have a USDH pair. Neither traded that day, so their marks (1.3338 and 0.055753) are stale and were not used. A pair knows its token's id; a balance knows only the token's name, and if two tokens ever had one name, the catalog's last one would decide (no duplicate existed on mainnet or testnet on 2026-12-28). Left out: `XMR1` (mark 0.00135) and `FXMR` (32.6) do not follow the price of XMR.

## Local icons

`LOCAL_MARKET_ICONS` maps a market to a file in `apps/terminal/public/coins/`, for markets no other market can lend an icon. It is keyed by the full market name, or by the token id for a spot token, and tried after the source and the shared icon. The files are served from the application's own origin (`/coins/*` is an asset path of the distribution).

**Ticker discs.** As on the official terminal, a fund is a navy disc (`#22344f`) with its ticker in amber (`#ffc233`): `xyz:EWT`, `xyz:KSTR`, `xyz:URNM`, `io:NVDL`, `io:UVXY`, `para:GDX`, `para:IGV`. `para:SMH`, a semiconductor index, is drawn the same way. US Treasury yields (`para:2Y`, `10Y`, `30Y`) and the volatility index `mkts:BVIV`, delisted on 2026-12-28 and now seen in history only, are blue with white text. `xyz:NATGAS` is a drawn flame. The letters are outlines of IBM Plex Sans (OFL), so no font is loaded. A disc holds at most four characters.

**Company marks.** The rule for a mark this repository adds, by the operator's decisions of 2026-12-28 and 2026-12-31:

1. Only the current official mark, from a file the company's site serves or shows (Qualcomm's is hosted by its cookie-notice provider), with its shape and colours unchanged, on a white disc or on the background the company gives it. What the disc cuts off is background; only Lockheed Martin's long line runs out of the disc, as in the company's own touch icon.
2. Only to identify the market; [the terms](../legal/terms.md) §10 say that showing a mark means no affiliation, sponsorship or endorsement.
3. A rule that requires permission no longer keeps a mark out. Until 2026-12-31 it did, and those companies had a ticker disc. The operator, told which companies require it and that one may ask for its mark to be withdrawn, decided to add them all. No company has given permission.
4. A company that asks for its mark to be withdrawn gets a disc at once: delete the file and its entry, and the generated disc takes over. The file stays in the history of this public repository.

What each company publishes, read on 2026-12-28, and from Smartbird down on 2026-12-31 (not legal advice). The table stays so that a request can be answered quickly.

| Company | Published rule | Icon from this repository |
| --- | --- | --- |
| Bloom Energy | [Terms](https://www.bloomenergy.com/terms-of-use/): site content, logos included, is its property; no rule on use by others | own mark, paths of `be-abbrev-footer-dark.svg` |
| GigaDevice | [Terms](https://www.gigadevice.com/terms-of-use), II and IX: site content, logos included, is not to be displayed without its permission, and showing its marks on the site authorizes no use | the site's icon |
| Anduril | [Name and logo](https://www.anduril.com/privacy-policy) not "without prior written permission" | none; `io` takes the source's |
| Arm | [Logo](https://www.arm.com/company/policies/trademarks/guidelines-trademarks) not "without written authorization" | the site's icon |
| Qualcomm | [General site terms](https://www.qualcomm.com/site/terms-of-use): trademarks and images not to be used, within the limits of the law; no logo rule in public | the Q of the logo in the site's cookie notice, the shape of the site's icon |
| Moderna | [Trademarks](https://www.modernatx.com/terms-of-use) only with written consent "for each and every instance" | the site's touch icon |
| RoboStrategy | [Marks](https://robostrategy.co/terms-of-use) only with written permission | the site's icon |
| Kraken | [Custody terms](https://custody.kraken.com/legal): names and logos only with written permission | none; `io` takes the source's |
| Kalshi | [Developer agreement](https://assets.kalshi.com/Kalshi-Developer-Agreement.pdf): marks only as it authorizes. Its brand kit page was behind a bot check and was not read | none; `io` takes the source's |
| Polymarket | [Builder code of conduct](https://builders.polymarket.com/code-of-conduct): name and logo only with written approval. Its brand page answered 451 and was not read | none; `io` takes the source's |
| Hyperliquid Strategies | [Press kit](https://hypestrat.xyz/press-kit): for press and media, at least 20px tall, not boxed in — the terminal draws some icons smaller | the site's icon, on its page colour `#060a0e` |
| Smartbird (formerly Allbirds) | None found, read 2026-12-31: [its site](https://www.smartbird.ai/) has a news page but no terms or brand page, only "All Rights Reserved". Its [investor site](https://ir.smartbird.ai/) has no terms or brand link; its 10-Q of 2026-11-13 says the Smartbird design logo is the company's property and sets no rule on use by others | the site's icon, on its page colour `#121212` |
| IonQ | [Terms](https://ionq.com/terms) 8.7: marks not "without our prior written consent" | the site's touch icon |
| Cipher Digital | [Terms](https://cipherdigital.com/terms-of-use/) 3 and 4: no use of its marks "for any purpose" without prior written permission | the site's icon, on its dark `#0d0e10` |
| eBay | [Intellectual property policy](https://www.ebay.com.sg/help/policies/member-behavior-policies/ebays-intellectual-property-policy?id=4261): the logo only with "an express written trademark license"; its [guidelines](https://brandpermission.ebay.com/guidelines) allow the name in plain text | the logo of its press room |
| Xiaomi | [User agreement](https://www.mi.com/global/about/agreement/): logos not displayed or used "without written consent" | the site's app icon |
| SHEIN | [Terms](https://us.shein.com/Terms-and-Conditions-a-399.html) 6.2: marks only with express written permission; [group terms](https://www.sheingroup.com/terms-conditions) 5.3: content not displayed without prior written consent | the group site's icon |
| SoFi | [Terms](https://www.sofi.com/terms-of-use/), items 3 and 20, archive copy of 2026-12-23: nothing from the site, logos included, republished without its consent. The logo download of its press page carries no licence | the site's icon |
| Lockheed Martin | [Disclaimer](https://www.lockheedmartin.com/en-us/contact/disclaimer.html) 8: the logo not "in any way" without prior written permission | the star of the site's logo |
| AppLovin | [Terms](https://legal.applovin.com/terms/) 7, archive copy of 2026-12-04: trademarks "accessible through the Platform or the Services" not shown in public without prior written consent; the terms count `www.applovin.com` as part of the Platform. Its [brand page](https://www.applovin.com/en/brand), on that host, offers the logo for download with drawing rules and does not say who may use it. Whether the terms reach that download is open, so it is counted with those that require permission | the site's icon |
| Accenture | [Terms](https://www.accenture.com/en/support/terms-of-use): site content, graphic images included, not copied or republished without prior written consent; no logo rule in public | the \> of the site's footer logo |
| Boeing | [Brand page](https://www.boeing.com/company/brand): the logo "may only be used with written permission" and not copied for websites | the symbol of the site's logo, white on the blue of its icon (`#0039a6`) |

"No rule on use by others" is not a licence: Bloom Energy and Smartbird keep all rights, and showing any of these marks rests on naming the market only.

**Marks from the icon source.** These come from Hyperliquid's host, not from this repository. The market's own file always comes first, and the source has company marks for many listed stocks, whose rules were not read. On 2026-12-28 it added files for `xyz:ANDURIL`, `xyz:KALSHI`, `xyz:KRAKEN` and `xyz:POLY`, so those markets show the companies' marks, as on the official terminal. The operator decided on 2026-12-30 to keep showing the source's own marks, those of companies that require permission included, and asked the same day for real icons instead of drawn ones, so the four `io` markets on the same companies now take them too.

**Project icons.** Crypto projects' own icons, added on 2026-12-30 and 2026-12-31 under the same rule, except that FLR, UMOG and `PEOPLE` take the drawing of web3icons. The project behind a token is found by the token's id or linked contract, never by its symbol: the [CoinGecko list](https://api.coingecko.com/api/v3/coins/list?include_platform=true) and LayerZero name both. That matters: `io:PRL` displays `PEARL` and marks 1.43; CoinGecko's `PRL` is Perle at 0.058, and the project is Pearl (`pearl-2` there, 1.42, and its site uses both tickers). Those listings are used for identity only; no image is copied from them, because CoinGecko's API terms discourage storing its data and DEX Screener's do not say. Each file is 112px WebP or SVG, under 5 KB, opaque over the whole disc so that it needs no plate (a browser test decodes every file and checks this).

| Market | Identity | File from | Published rule, read 2026-12-30 |
| --- | --- | --- | --- |
| ANON | token id, HeyAnon | the site's icon | [brand kit](https://heyanon.ai/brand): clear space, its own colours, no outline or effects; terms say nothing on it |
| BRIDGE | token id, HyBridge | the green mark of the brand kit, on white | [brand assets](https://www.hybridge.xyz/brand-assets) offer the mark by itself: keep clear space, contrast, shape and colours. The older brand book in the same download wants mark and name together; neither asks for permission |
| HWAVE | token id, Hyperwave | HWAVE token icon of the brand kit | [brand kit](https://docs.hyperwavefi.xyz/references/brand-kit): "in any context where Hyperwave appears". Its [terms](https://hyperwavefi.xyz/terms) 7 grant no licence; the kit's invitation is why it is used |
| KITE | token id, Kite | the site's icon | [brand kit](https://gokite.ai/brandkit) offers the logo for download; its usage examples are pictures. [Terms](https://gokite.ai/terms) 4 reserve all rights in the service |
| KITTEN | contract, Kittenswap | the site's logo | none found on the site or in the docs |
| HYBR | contract, Hybra | the site's logo | none; [brand assets](https://hybra-foundation.gitbook.io/hybra-foundation/brand-assets) show the logo without conditions |
| USDUC | contract, Unstable Coin | the icon of usduc.money | none found; the site links a brand kit |
| LSK | token id, Lisk | the site's mark, white on its `#09090b` | [terms](https://lisk.com/legal/terms/): marks are Lisk's property; no rule on use by others |
| `io:PRL` | Pearl, by price, keywords and site | the site's icon | [terms](https://pearlresearch.ai/legal/terms) cover its service; no rule on the logo |
| FLR | token id, LayerZero: native FLR | web3icons, the shape of the site's icon | [terms](https://flare.network/privacy-policy) 17: names and image marks not "without our prior written consent" |
| NBT | token id, LayerZero: NanoByte on BNB Chain | the [site's](https://www.nanobyte.finance/) icon, 32px; the drawing in web3icons is an older logo | [terms](https://www.nanobyte.finance/term-of-use/) 2: not "without our prior written approval" |
| DIAM | token id, full name DIAMANTE; CoinGecko lists its contract as DIAM | the [site's](https://www.diamante.io/) icon | [terms](https://diamante.io/terms-of-use) 9 require permission |
| `para:VAR` | Variational, named in the market's description | the icon of its [app](https://omni.variational.io/) | [terms](https://docs.variational.io/legal/terms-of-use) 6 require permission |
| UMOG | Unit, Mog Coin | [web3icons](https://github.com/0xa3k5/web3icons) | none found |
| `PEOPLE` | ConstitutionDAO, price 0.00426 | web3icons, cropped to its round picture | none found |

web3icons is MIT-licensed; its notice is `public/coins/web3icons-LICENSE.txt` and stays with the files. The licence covers its drawings, not the projects' marks.

Derive ([terms](https://derive.xyz/terms-of-use) 9.5) and tread.fi (its [policy](https://foul-wavelength-9af.notion.site/tread-fi-Brand-Media-Kit-10360eedf44c801f962ace6163ddf06b)) require permission too; their markets show the source's own spot files.

## Generated discs

A market whose candidates all fail gets a disc drawn in the page (`MarketTickerDisc`, 2026-12-30): white on slate (`market-icon-disc`), in the page's own font. It costs no further request and no entry, so a new market has an icon from its first day, and a file the source adds later replaces it. A ticker of up to four characters is drawn whole; a longer one shows its first two, because `AAPLX` cut to `AAPL` would name another asset. Wide characters (W, M and anything but letters, digits and hyphens) are drawn smaller, so the text stays inside the disc. The text is the ticker, never a quote or a dex; the accessible name is the market's name, as for an image. It is the last resort: a real icon, borrowed or local, always comes first. A local file is therefore needed only for a real icon, a drawing, or a fund or rate colour.

When every candidate of an `Avatar` has failed, it listens for the browser's `online` event and then tries them again from the first. Only a failed icon listens.

## Plates

Some files are transparent artwork in one dark or one light colour and vanish on one of the two themes. `MARKET_ICON_PLATES` gives them the background the official terminal gives them, the same in both themes: 26 on white (`bg-market-icon-plate-light`), 16 on its dark base (`bg-market-icon-plate-dark`). The plate belongs to the icon file, so it follows a fallback to another file, and it is drawn once that file has loaded, again each time the icon changes, so neither the disc nor a slow download show an empty disc. The official table also colours `FET` and `ZEN`; both files bring their own background, so they are left out.

A scan on 2026-12-28 of the icon files the listed markets use (504, of which 501 could be rasterized) found no other transparent icon that is hard to see on `#0f1a1f`. The two files borrowed from delisted markets, `flx:COPPER` and `vntl:BIOTECH`, joined after that scan (506 files in all) and are opaque discs. On white, the transparent icons outside the table are coloured marks (for example `HYPE`, `LUNC`, `WLFI`) and were left as they are.

## Not covered

- On 2026-12-31, 120 of 760 listed markets have neither a source nor a local icon and show a generated disc, all of them spot pairs. Every listed perp, HIP-3 included, has an icon.
- Spot tokens with an image only on CoinGecko or DEX Screener (for example COOK, RIVER, XAUM, RZR) were left out: their sites could not be read or have no icon, and they trade less than $300 a day together.
- A failure the browser does not report as offline (the icon host alone is down) is retried only when the icon mounts again.
- The icon host sends no CORS header, so neither the page nor the service worker can tell a stored missing-file answer from an icon. The worker answers from its store and refreshes it in the background: an icon the source adds can appear one view late. Left as it is: asking the network first would slow every icon down to correct a rare case once.

## Re-sync

1. Download the official `config-*.js` chunk. The icon rules are next to `` `/coins/` ``: the object of backgrounds just before it, and the function that drops the `k`. The spot names have their own procedure in [spot market names](spot-market-names.md).
2. Compare the backgrounds with `MARKET_ICON_PLATES`.
3. Request the file of every market, delisted ones included, and look at the content type, not the status. Review new pairs as above before adding them. Look up a missing spot token by its id in the CoinGecko list first. Remove a local file and its entries once the source has its own.
4. Run `pnpm --dir apps/terminal exec vitest run src/lib/tests/market-icons.test.tsx` and `pnpm --dir apps/terminal test:browser:market-selector-layout`.
