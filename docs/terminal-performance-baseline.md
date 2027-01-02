# Terminal performance baseline

This document defines the reproducible startup-byte gates for the trading terminal. The gates complement browser traces and functional tests; they do not treat compressed bytes as a substitute for LCP, INP, CLS, or correctness.

## Metric ownership

- Evaluate field Core Web Vitals at the 75th percentile, split by mobile and desktop: LCP <= 2.5 s, INP <= 200 ms, and CLS <= 0.1.
- Lighthouse navigation supplies repeatable lab LCP, CLS, and TBT. TBT is a diagnostic proxy, not INP.
- Measure INP with a Chrome DevTools interaction trace or a repeatable user flow that records Event Timing for the actual control.
- Accept a performance change only when the production build improves the target metric without regressing the relevant functional contracts.

## Reproduction protocol

1. Start from a clean checkout with the CI toolchain: Node 22.15.0 and pnpm 10.21.0.
2. Install with `pnpm install --frozen-lockfile`.
3. Hold the build metadata constant when comparing byte measurements:

   ```bash
   SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 \
   SAIRN_RELEASE_ID=startup-guardrail-baseline \
   SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z \
   NODE_ENV=production \
   pnpm --filter @sairn/terminal build
   ```

4. Run `pnpm --filter @sairn/terminal perf:startup` to write the exact `client-root` JavaScript closure report to `scripts/measure/out/client-root-deps.json`.
5. For browser measurements, serve the Nitro build on loopback and use a fresh anonymous session at `/trade/HYPE`. Keep Chrome, viewport, CPU, and network settings fixed, record five mobile and five desktop runs, and compare the median and worst result.

External Hyperliquid and TradingView traffic makes a single Lighthouse run unsuitable as a byte-exact CI gate. CI therefore blocks deterministic bundle regressions and relevant contract-test failures. Browser results remain required evidence for changes that claim a user-visible performance improvement.

## Startup models

The production build enforces three complementary models:

- Route preloads are the de-duplicated TanStack preload metadata for `__root__`, `/trade/$symbol`, and the optional `/trade` route. This direct-file list is retained as a diagnostic, but it is not a complete startup model.
- Static trade startup is one transitive Rollup closure seeded by those route preloads, the root runtime scripts, and the uniquely named `client-root` and `trade-terminal-page` chunks. JavaScript, Vite-imported CSS (including `?url` stylesheet assets), and their static edges are included; `import()` edges are deliberately excluded.
- Runtime startup adds the static closures reached by the root runtime entry and manually reviewed first-render or idle-preload source modules. Mobile and desktop are measured separately, and files already counted by static startup are removed from the runtime increment.

The client-only Vite hook records graph schema v3 at `apps/terminal/node_modules/.cache/sairn/client-chunk-graph.json`. It combines Rollup imports with Vite's imported CSS and asset metadata, and uses repository-relative module identifiers so runtime profiles follow source-module identity rather than unstable chunk hashes. It is diagnostic build metadata, not a deployable artifact.

The checker fails closed when:

- the graph is missing or has an unsupported schema;
- its exact JS/CSS inventory differs from the emitted client assets;
- a graph edge, semantic module root, chunk prefix, route manifest, or runtime entry is missing or ambiguous; or
- the graph, including gzip, Brotli, or zstd variants, appears anywhere under Nitro's public output.

Run the production build before `perf:budget` or `perf:startup`; neither command accepts an unrelated or partial graph as a valid measurement.

## Calibrated clean-build measurements

The following values were measured on 2026-08-27 from base commit `e4e09966b175679ac7e13ea192246ce27fae15b5` with the fixed inputs above. The graph contained 369 JavaScript chunks and one CSS asset.

| Metric | Clean-build gzip bytes | Enforced baseline or ceiling | Allowed increase |
| --- | ---: | ---: | ---: |
| Largest JS chunk (`pwa-install`) | 585,456 gzip / 2,030,019 raw | 1,200,000 gzip / 4,050,000 raw ceiling | none |
| All client JS + CSS | 3,153,748 | 3,154,707 | 10,000 |
| Route preloads only (diagnostic) | 541,351 | not independently gated | n/a |
| Static trade startup | 1,570,221 | 1,570,221 | 10,000 |
| Mobile runtime increment | 110,580 | 110,580 | 10,000 |
| Mobile static + runtime | 1,680,801 | derived | n/a |
| Desktop runtime increment | 191,988 | 191,988 | 10,000 |
| Desktop static + runtime | 1,762,209 | derived | n/a |
| `client-root` JS static closure | 1,213,294 (17 chunks) | diagnostic report | n/a |

The previous route-preload-only model saw about 541 KB while the actual static trade closure is about 1.57 MB. The larger number is intentional: every route preload and runtime script is a graph entry rather than a direct-file union, so a transitive JavaScript or CSS dependency cannot bypass the startup gate.

Existing total-client, largest-chunk, and named-surface limits remain in force. This change adds startup coverage without loosening those limits.

## Runtime profiles

Both profiles include source roots that are expected on a fresh anonymous trade load: market catalog bootstrap, funds-action recovery, toasts, global modals, and token-selector idle preload. The desktop profile additionally includes the chart, order book, trade/account panels, positions panels/default tab, TradingView integration, footer, and the Funding/History/Order History chunks that `PositionsPanel` deterministically idle-preloads.

These profiles cover the default mobile Trade surface and desktop Positions surface. Counting a deterministically prefetched history chunk does not claim that its tab was rendered. The profiles do not claim coverage for a persisted non-default locale, a persisted non-default desktop tab, or a mobile Markets view. When first-render mounts or idle-preload behavior changes, update the reviewed semantic roots, targeted tests, baseline, and browser evidence in the same pull request.

## Review and re-baseline rules

- A decrease does not require lowering a baseline immediately; preserve headroom for small build-metadata and compression variance.
- An increase beyond the configured tolerance requires either removing the regression or documenting and reviewing an intentional re-baseline. Do not update a number only to make CI green.
- Re-baseline only from a clean build using the pinned CI Node and pnpm versions and fixed build metadata. Record the commit, exact command, graph inventory, route-only diagnostic, static startup, both runtime increments, and combined totals.
- Keep runtime source roots semantic and narrow. Do not replace them with generated chunk names.
- Preserve wallet signing, onboarding, provider ordering, responsive layout, and subscription ownership contracts while optimizing startup.

## Translation catalog maintenance

Lingui 5.7.0 retains obsolete messages after ordinary extraction, and its catalog compiler includes those retained messages in the generated locale modules. Removing a rendered notice from source therefore does not necessarily remove its translations from the production bundle. This is catalog data maintenance; it must not change locale loading, mounted views, signing clients, or subscription ownership.

After removing or restoring translated source text, run a complete extraction from the current terminal source before cleaning catalogs:

```bash
pnpm --dir apps/terminal exec lingui extract --clean
pnpm --dir apps/terminal i18n:compile
```

The official [Lingui extraction documentation](https://lingui.dev/ref/cli#extract) defines `--clean` as removing obsolete messages while extraction merges existing translations. Do not delete `#~` entries manually before extraction: a message restored in source must first recover its existing translations. The pinned [Lingui 5.7.0 catalog implementation](https://github.com/lingui/js-lingui/blob/v5.7.0/packages/cli/src/api/catalog/getTranslationsForCatalog.ts) explains why retained obsolete entries affect compiled output.

Validate every locale after cleaning: currently extracted IDs must be present, existing translations for retained and restored IDs must be unchanged, dynamic message descriptors must still be extracted, and compilation and locale-switch tests must pass. Only the complete production build determines budget acceptance; a standalone catalog gzip comparison is diagnostic and does not justify changing a baseline.

The 2026-09-09 diagnostic with Node 22.15.0 first compared the existing catalogs with an in-memory obsolete-only cleanup. The subsequent complete extraction preserved all 1,919 previously active source IDs and restored `Failed to load trades.` with its existing six translations, producing 1,920 active IDs per locale. Every retained translation was unchanged, including 81 descriptors from navigation, account-ledger, trade configuration, and order-confirmation helpers. No obsolete entries remained, and compilation succeeded. Minified standalone locale modules decreased by 58,436 gzip bytes in total (en 8,211; zh 9,697; hi 10,841; es 9,591; fr 9,612; ar 10,484). Catalog, reactive-presentation, locale-switch, and TWAP-label regression suites passed 79 tests across six files.

The subsequent complete `pnpm build`, with the fixed build identity and Node 22.15.0 used by this baseline, passed all budget and circular-import checks after the audit fixes. Client gzip total was 3,106,750 bytes: 47,957 below the existing 3,154,707-byte baseline and 57,957 below its 10,000-byte allowance. This is 59,174 bytes below the pre-fix 3,165,924-byte build. Trade static startup was 1,551,380 bytes; incremental mobile startup was 110,612 bytes; incremental desktop startup was 197,591 bytes. The complete build verified 378 client chunks. No baseline, allowance, startup threshold, or validation script was changed.

## Order queue rendering and deployment headroom

The September 12 deployment reported a `trade-terminal-page` chunk of 123,218
gzip bytes against the unchanged 123,207-byte ceiling. The preceding PR passed
its build matrix, so that result alone does not establish deployment headroom.

The bounded correction counts order queue statuses in one pass and shares the
header badge rendering. All six badges retain their count, order, translated
label and color. The outer ring keeps its priority: pending, then any warning
(confirming, unconfirmed, partial or canceled), then failed, then success.
Individual order items, removal timers, reconciliation and subscriptions retain
their existing ownership and behavior. This changes no system boundary.

Increasing the allowance or moving code into a different chunk solely to pass
the named budget would not establish a real reduction. A trial sharing margin
form JSX actually increased compressed size and was discarded; source line
count is not a substitute for measuring the complete production output.

Acceptance requires complete before/after production builds with fixed metadata
and both pairing flags enabled, budget-validator tests, typecheck, queue status
and dismissal tests, and translation reactivity tests. Exact outcomes belong in
the [deployment budget follow-up](work-memory/sessions/2026-09-12-deploy-bundle-margin.md);
local builds do not prove server deployment.

The fixed-input comparison reduced the trading page from 123,153 to 122,980
gzip bytes, leaving 227 bytes under the existing limit. The complete build passed
all budgets and checked 388 chunks for static cycles; the work record includes
both startup profiles and the verification scope.


## Startup path re-baseline of `trade-terminal-page` (2026-09-14)

The `claude/spa-mode` branch keeps the first real terminal render off React's
Suspense fallback throttle: the client runtime gate reads the loaded wallet
runtime through `useSyncExternalStore`, and the trade entry routes resolve every
lazy piece of the first render from `beforeLoad` (`lib/trade/trade-route-boot.ts`)
while the market catalog loads. The preload chain and its mobile-viewport check
live in the `trade-terminal-page` chunk, which reached 123,242 gzip bytes: 4,035
above the 119,207-byte baseline and 35 above the 4,000-byte allowance, of which
the realistic prerendered frame had already used 3,744 bytes. The baseline for
that named surface moved to 123,242 bytes; the allowance is unchanged, and no
other number or validation script changed.

## Trade route reveal waits for the first-render lazies (2026-09-17)

Measuring a warm third load of `app.gatu.ai/trade/HYPE` with a React commit hook showed the
`/trade` match suspended from 147 ms (fallback commit) until 447 ms although `router.load()` had
finished by about 221 ms: the retry render entered `TradeTerminalPage` while the panel, footer,
navigation and modal lazies were still resolving, so React applied its 300 ms fallback throttle.
[ADR 0012](adr/0012-trade-route-reveal-after-surface-preload.md) makes `bootTradeRoute` return a
promise that the route's `beforeLoad` awaits: the reveal now happens once every first-render lazy
has resolved (or after `TRADE_ROUTE_REVEAL_BUDGET_MS`), so the retry render commits without
suspending. Chunk boundaries, preload lists and budgets are unchanged; the measured before/after
timelines live in the [task record](work-memory/sessions/2026-09-17-trade-route-reveal.md).

Evidence: clean worktree build `SAIRN_RELEASE_ID=cloudfront-2026-09-14-p14 pnpm
build` with Node 22.13.0 and pnpm 10.21.0 (not the pinned CI Node 22.15.0;
compression variance stays inside the allowance), released as p14 with build
metadata commit `5b61a3c3` plus the then-uncommitted startup-path change. The
chunk-cycle check verified 390 client chunks with no circular static imports; no
separate route-only diagnostic was run. Client gzip total 3,065,681 bytes
(89,026 below baseline; largest chunk `index-Bs6QSD5q` 434,352). Static trade
startup: 74 assets from 6 route preloads, 1 runtime script and 3 semantic
entries, 1,558,084 bytes (12,137 below baseline). Mobile runtime increment: 11
assets / 111,624 bytes (+1,044), 85 startup assets / 1,669,708 bytes in total.
Desktop runtime increment: 25 assets / 196,958 bytes (+4,970), 99 startup assets
/ 1,755,042 bytes in total. Every other named surface stayed within its limit.
The measured boot effect is recorded in the task record (checkpoint 25) and
[ADR 0005](adr/0005-spa-static-shell.md) decision 14.
### Correction after the 2026-09-14 adversarial review

The paragraph above did not meet the re-baseline rules of this document: the
build ran on Node 22.13.0 instead of the pinned 22.15.0, the build identity was
not the final commit, and no route-only diagnostic was recorded. The baseline
value was kept, and the measurement was redone under the rules:

- Toolchain: Node 22.15.0 (nvm), pnpm 10.21.0. Command from the worktree root:
  `SAIRN_RELEASE_ID=cloudfront-2026-09-14-p18 pnpm build`, run on the working
  tree that became the review-fix commit recorded in the task record
  (checkpoint 28); the build metadata commit is that commit's parent
  `1c734761`. The same toolchain produced p17 one build earlier; p18 adds the
  snapshot-plus-delta accumulator for the compact market channels.
- Graph inventory: 391 client chunks, no circular static imports. Route-only
  diagnostic: the static trade startup closure is seeded by 6 route preloads,
  1 runtime script and 3 semantic entries (the budget script's startup line).
- `trade-terminal-page`: 123,761 gzip bytes against the 123,242-byte baseline
  (+519, allowance 4,000). The chunk grew because the runtime market-loading
  workspace now renders its frame labels through Lingui, while the preload
  chain moved out of the chunk into `preload-trade-terminal-surface.ts`.
- Client gzip total 3,070,454 bytes (84,253 below baseline). Static trade
  startup 74 assets / 1,561,249 bytes (8,972 below baseline). Mobile runtime
  increment 11 assets / 111,639 bytes (+1,059), 85 startup assets / 1,672,888
  bytes in total. Desktop runtime increment 25 assets / 196,984 bytes (+4,996),
  99 startup assets / 1,758,233 bytes in total. Every other named surface stayed
  within its limit.

### Second correction after the 2026-09-15 review

The 2026-09-14 correction still fell short of the rules: the build identity was
a parent commit plus uncommitted fixes, the build time was not fixed, and the
"route-only diagnostic" reported seed counts rather than bytes. The baseline
value stays at 123,242 bytes; this record is the compliant measurement.

- Commit `0f08462a` (`claude/spa-mode`, clean source tree; the only uncommitted
  file was this task's work record). Toolchain: Node 22.15.0 (nvm), pnpm
  10.21.0. Command from the worktree root:
  `SAIRN_RELEASE_ID=cloudfront-2026-09-15-p19 SAIRN_BUILD_TIME=2026-09-15T00:00:00.000Z pnpm build`,
  released as p19; `build-meta.json` names that commit, release and time.
- Graph inventory: 391 client chunks, no circular static imports, 392 graph
  assets (the content-hashed TradingView loader copy and `build-meta.json` are
  emitted outside `assets/` and are not chunks).
- Route-only diagnostic (`analyzeClientBundle().tradeRoutePreloadFiles` with
  `sizesByFile`): the 6 route preload files total 518,908 gzip bytes; the
  runtime entry script `index-Bv802odA.js` is 2,057 bytes; the 4 semantic
  entries (`client-root`, `trade-terminal-page`, `early-prefetch`,
  `preload-trade-terminal-surface`) total 135,051 bytes.
- `trade-terminal-page`: 123,804 gzip bytes against the 123,242-byte baseline
  (+562, allowance 4,000).
- Static trade startup: 75 assets / 1,562,860 bytes (7,361 below baseline; one
  asset more than p18 because the preload chain chunk is now a semantic root).
  Mobile runtime increment 11 assets / 111,640 bytes (+1,060), 86 startup assets
  / 1,674,500 bytes in total. Desktop runtime increment 25 assets / 196,992
  bytes (+5,004), 100 startup assets / 1,759,852 bytes in total.
- Client gzip total 3,070,775 bytes (83,932 below baseline; largest chunk
  `index-Bs6QSD5q-BqDTMEGU.js` 434,360). Every other named surface stayed
  within its limit; the budget script reported no violations.

## Order-form dialogs leave `trade-terminal-page` (2026-09-18)

On `claude/surface-tokens-touch-feedback` the named surface reached 128,778 gzip bytes (pairing flags off; 128,807 with
them on), 5,536 above the 123,242-byte baseline and over the 4,000-byte allowance; `origin/main` (`3a80b360`) measured
127,085 in an isolated worktree. The growth was not a new feature: removing the early return from `MobileAccountView`
made it compilable by React Compiler (about 3.7 kB of memoization in the minified chunk), and the mobile order-book
header gained its chip row. The baseline is unchanged; the regression was removed instead.

- The margin-mode, leverage and account-mode dialogs of the order form load on first open
  (`components/trade/tradebox/lazy-trade-settings-modals.ts`, mounted through `components/ui/lazy-dialog-host.tsx`).
  They are warmed on intent, when the pointer enters the order form or a press or focus lands inside it, not at idle.
  A deterministic idle download would still be startup weight under the runtime-profile rule above, and counting the
  idle-warmed variant honestly put the desktop increment near 211.6 kB against its 201,988-byte limit with a larger
  combined total. No semantic root changed, because nothing new is fetched on a load without interaction.
- The Market Close submit host (`components/trade/components/position-market-close-submit-host-loader.ts`) follows the
  same rule: it is warmed when a pointer, press or focus reaches a positions surface, when a Market Close session
  opens, or when its confirmation dialog mounts, never when the page mounts. Since 2026-12-27 it is exported by the
  confirmation dialog's module and shares its chunk, which the idle preload of the global dialogs already downloads. Its first version loaded unconditionally after `GlobalModals` mounted, which was a
  deterministic download that the runtime profile did not count (about 4.3 kB gzip, reported by the 2026-09-24 review).
- These dialogs, and since 2026-12-27 the global dialogs and the position dialog host
  (`components/trade/components/lazy-global-modals.ts`), use `createRetryableLazyComponent`, never
  `createLazyComponent`: the latter answers a missing chunk with
  `window.location.reload()` on the next render, which would discard an unsent order draft. A failed import shows an
  error shell with Try again and an explicit Reload page; a failed warm-up is forgotten.
- Measurement (local, Node 22.15.0, pnpm 10.21.0, pairing flags off, working tree on top of `35146f69`, so this is a
  diagnostic record and not a re-baseline): `trade-terminal-page` 126,255 (-2,523); static trade startup 1,567,919
  (-4,108); mobile increment 112,456 and combined 1,680,375 (-4,115); desktop increment 199,118 (-1,624) and combined
  1,767,037 (-5,732); total client gzip 3,092,895 (+8,426, the cost of four more chunks; 61,812 below its baseline);
  401 chunks, no static cycles. Every budget passed.
- Browser evidence (production build through `scripts/serve-spa-static.mjs`, Playwright with a visible document): no
  dialog chunk is requested during 6 s (desktop) or 5 s (390 px) without interaction; the first pointer contact with the
  order form fetches them; the dialogs then open in 6-22 ms on desktop with their enter transition, and 123 ms after
  touch-down on the phone layout with the drawer slide and no loading shell. With the chunk removed from disk the click
  shows the loading shell, then the error shell, in the same document and with no repeated requests. Chromium does not
  refetch a module whose load failed in the same document, so Try again cannot recover a missing chunk there; Reload page
  is the recovery and stays the user's decision. Latency was local; a slow mobile network can show the loading shell on
  the first open.

## Privy React Auth 3.46.0 upgrade re-baseline (2026-10-02)

Upgrading `@privy-io/react-auth` from 3.32.2 to 3.46.0 (and `@privy-io/wagmi` to 4.0.17, whose code is unchanged) raised
the total client and the static trade startup beyond their 10,000-byte allowances. This is an intentional re-baseline
for a dependency upgrade the product owner requested; see [the upgrade plan](privy-upgrade-and-funding-plan.md) and the
correction section of [ADR 0026](adr/0026-privy-follows-theme-after-upgrade.md).

- Removed first: the `vendor-base-ui` manual chunk matched every `@base-ui` path, so Privy's own Base UI 1.8 copy, which
  only its lazily loaded fiat onramp screen uses, was pulled into trade startup next to the application's 1.3 copy. The
  manual chunk now takes only the application's copy (`isApplicationBaseUiModule` in `apps/terminal/vite.config.ts`), and
  Privy's copy stays in the lazy `FiatOnrampScreen` chunk. That removed about 40 kB of the startup increase.
- What remains is upstream: `@privy-io/js-sdk-core` 0.77.0 imports `libphonenumber-js/min` and its mobile example
  numbers statically (0.67.4 did not; before, the library only loaded with the lazy phone-login form), and the viem copy
  Privy bundles grew from 2.52.0 to 2.56.0. In raw rendered bytes of the startup closure: libphonenumber-js +351,428,
  viem +114,373, ox +33,846, `@privy-io/js-sdk-core` +29,229, `@privy-io/react-auth` +15,712. Privy's own main chunk
  shrank (435,007 → 409,991 gzip). Removing the remaining increase would mean patching Privy's import graph; it was not
  done.
- The application's viem 2.42.1 (about 1.39 MB raw in startup) and Privy's 2.56.0 (about 0.80 MB raw) are separate
  copies both before and after this change. Moving the application to Privy's viem version would remove one copy and
  more than offset this increase; it touches every signing path and was deliberately left out of this upgrade.
- Measurement: Node 22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile`, pairing off, the same build identity for
  both sides (`SAIRN_BUILD_SHA=682430baffdc50cf62538795866ca5c70b9d16e0 SAIRN_RELEASE_ID=privy-346-rebaseline
  SAIRN_BUILD_TIME=2026-10-02T00:00:00.000Z NODE_ENV=production NITRO_PRESET=node-server VITE_MOBILE_PAIRING_ENABLED=false
  pnpm --filter @sairn/terminal build`), before = `origin/dev` at `682430ba` in an isolated worktree, after = the upgrade
  working tree.

| Metric | Before (`682430ba`) | After | Change |
| --- | ---: | ---: | ---: |
| Client assets (graph inventory) | 437 | 442 | +5 |
| All client JS + CSS | 3,191,737 | 3,275,424 | +83,687 |
| Route preloads only (diagnostic) | 515,950 | 515,884 | -66 |
| Static trade startup | 1,561,714 (102 assets) | 1,624,427 (101 assets) | +62,713 |
| Mobile runtime increment / combined | 117,460 / 1,679,174 | 117,413 / 1,741,840 | -47 / +62,666 |
| Desktop runtime increment / combined | 201,046 / 1,762,760 | 200,718 / 1,825,145 | -328 / +62,385 |
| `client-root` JS static closure | 1,203,943 (34 chunks) | 1,266,781 (33 chunks) | +62,838 |
| Largest JS chunk (Privy main) | 435,007 gzip / 1,538,745 raw | 409,991 gzip / 1,410,784 raw | -25,016 gzip |

The total-client baseline moved from 3,185,921 to 3,269,608 and the static trade startup baseline from 1,581,216 to
1,643,929 (each by the measured change); allowances, runtime profiles, named surfaces and the validation scripts are
unchanged. No static import cycle was reported. This is a byte measurement, not a browser timing; LCP and INP on the
heavier startup were not measured.

Correction (2026-10-02): both sides of this measurement read the developer `apps/terminal/.env.local` (the Privy app ID
and three CCTP flags, which every whole-object `import.meta.env` literal then carries). CI builds without that file, so
both sides were measured again in isolated worktrees without it, with the same build identity, Node and pnpm versions:

| Metric | Before (`682430ba`) | After (`c0e550c7`) | Change |
| --- | ---: | ---: | ---: |
| All client JS + CSS | 3,190,861 | 3,274,893 | +84,032 |
| Static trade startup | 1,561,189 (102 assets) | 1,624,100 (101 assets) | +62,911 |
| Mobile runtime increment | 117,427 | 117,422 | -5 |
| Desktop runtime increment | 201,008 | 200,714 | -294 |

The changes agree with the table above within the build-to-build variation of a few hundred bytes (345 more in total,
198 more in static startup), so the baselines keep the smaller raises measured there. Take re-baseline measurements in
a checkout without local env files; `scripts/check-client-bundle-budget.mjs` now prints a note when one sits next to the
build it measures.

## Card funding total-client re-baseline (2026-10-02)

Card funding ([ADR 0034](adr/0034-privy-card-funding.md)) first mounted its onramp host statically in `AppToaster`, which
put the desktop runtime increment at 202,247 bytes (over the 201,988-byte limit) and the total client 14,438 bytes over
its baseline. The host now loads lazily on the first purchase request (`PrivyFiatFundingHostGate`), which removed the
runtime overage. A later build of the method-chooser version left the desktop increment only 196 bytes under its limit;
the gate then stopped importing the notification copy for its single "could not open" message (the copy stays in the
lazy host chunk), which returned about 420 bytes to both runtime increments.

The remaining total growth was re-baselined, measured with the same fixed build identity, Node 22.15.0, pnpm 10.21.0 and
pairing off as the section above, but in isolated worktrees without `.env.local` so both sides match CI: before = the
upgrade commit `c0e550c7`, after = the card funding working tree with the method chooser and the review fixes.

| Metric | Before (`c0e550c7`) | After | Change |
| --- | ---: | ---: | ---: |
| All client JS + CSS | 3,274,893 | 3,286,669 | +11,776 |
| Static trade startup | 1,624,100 (101 assets) | 1,626,692 (102 assets) | +2,592 |
| Mobile runtime increment | 117,422 | 117,794 | +372 |
| Desktop runtime increment | 200,714 | 201,375 | +661 |

Per-asset gzip comparison: using `useFiatOnramp` makes Rollup split Privy's funding module out of its main chunk (76,156
new against 74,776 removed, +1,380 net; both chunks sit in the static trade startup closure); the six locale catalogs grow
by 2,024; the deposit dialog grows by 1,922 for the method chooser; the lazy host chunk is 1,346 and the domain module
chunk 676; the store joins the small shared chunk that held the deposit explorer link (601 against 492, which also renames
that chunk); the toaster gains the gate (+236); the router vendor chunk grows by 505 because Vite's preload dependency
lists name the new chunks; the shared icon chunk grows by 402; and 239 other chunks change by less than 60 bytes each
(+3,001 in total, mostly renamed imports). The desktop runtime +661 is the store chunk (+109), the gate (+236) and about
30 bytes in each of eleven desktop chunks that import the renamed shared chunk; the static startup +2,592 is the
funding-module split, the preload lists, the icon chunk and the stylesheet.

Only the total-client baseline moved: 3,269,608 + 11,776 = 3,281,384. This replaces the +9,725 raise of the first
version (an entry card inside the deposit form), which had been measured with `.env.local` on both sides. The desktop
runtime increment then sat 613 bytes under its 10,000-byte allowance (201,375 against 201,988). Builds of the same
source differ by a few hundred bytes (renamed chunk imports), and a build that reads the developer `.env.local` is
larger: 3,287,147 total and 1,627,062 static startup for the same after tree, while its runtime increments differ by
1 to 2 bytes.

The purchase-host warm-up added later the same day keeps the dynamic import in the gate and only adds a flag to the
shared store, because a separate loader module moved the import's chunk list into the small shared chunk and cost about
420 bytes in both runtime increments. A CI-equivalent build with the warm-up reads 3,287,254 total, 1,626,872 static
startup, 117,887 mobile and 201,548 desktop: +93 mobile and +173 desktop against the table, with no baseline change.
After the review fixes (the gate compares the attempt's owner and network with the current identity before it reports a
load failure) the same kind of build reads 3,286,913 total, 1,626,723 static startup, 117,968 mobile and 201,590
desktop. The desktop runtime increment then sat 398 bytes under its allowance.

The second and third review rounds (2026-10-02) changed where this code lives. The standard Sonner notices became an
identity-checked notice card; the host's dynamic import, with its "could not open" notice, moved from the gate to the
side that starts the purchase (the deposit dialog's chunk), so the gate only renders the loaded host and the shared
store no longer carries a warm-up flag; and the store now keeps the purchase results and the claim that an attempt was
started, so a host that mounts again neither repeats the purchase nor loses a result. The earlier objection to a loader
module does not apply to this arrangement: that module was shared by the gate, which pulled the import's chunk list
into runtime startup, while the import now has no importer in runtime startup. CI-equivalent builds from isolated
checkouts of the three commits:

| Metric | Round one (`eec28ce2`) | Round two (`9f41ae9d`) | Round three (`566713d3`) |
| --- | ---: | ---: | ---: |
| All client JS + CSS | 3,286,913 | 3,289,266 | 3,290,045 |
| Static trade startup | 1,626,723 | 1,626,847 | 1,626,771 |
| Mobile runtime increment | 117,968 | 117,667 | 117,769 |
| Desktop runtime increment | 201,590 | 201,301 | 201,405 |

Per-asset gzip comparison, round one to round two: the deposit dialog chunk grows by 2,332 (the notice card, its
publisher and presentation, the launch function and the card funding domain module); that domain module's own 669-byte
chunk disappears; the toaster chunk shrinks by 257 because the gate lost its import, identity check and message; the six
catalogs grow by 225 for the sandbox notice; the lazy host chunk grows by 165; and the router vendor chunk grows for the
preload lists. Round two to round three: the deposit dialog chunk grows by 541 (the destination hook, the front-toast
hook and the timing in the notice publisher), the store chunk by 105 (results and the started claim, in both runtime
increments), and 251 other chunks change by less than 60 bytes each (+133 in total).

Builds of the working tree just before each of the last two commits read 3,289,035 and 3,289,465, a few hundred bytes
under the builds of the commits themselves, although the sources are identical; the per-asset difference is spread over
the chunks that import a renamed chunk. Treat totals as reproducible to within about 600 bytes, and take re-baseline
measurements from checkouts of commits.

After round three the total-client baseline followed the feature's measured size against the upgrade commit:
3,290,045 - 3,274,893 = 15,152, so it was 3,269,608 + 15,152 = 3,284,760, replacing the 3,281,384 above, and the
desktop runtime increment sat 583 bytes under its allowance (201,405 against 201,988).

The fourth review round (commit `e257426d`) made the host read Privy's window state (`useModalStatus`) next to
`useFiatOnramp`, so that the purchase entry is released when the window closes. That changed the chunk graph: the lazy
host now imports Privy's main chunk directly, and Rollup no longer splits Privy's funding module into a chunk of its
own. CI-equivalent builds from isolated checkouts (the upgrade commit was built again and read the same as before):

| Metric | Upgrade (`c0e550c7`) | Round three (`566713d3`) | Round four (`e257426d`) |
| --- | ---: | ---: | ---: |
| All client JS + CSS | 3,274,893 | 3,290,045 | 3,286,456 |
| Static trade startup | 1,624,100 (101 assets) | 1,626,771 (102 assets) | 1,626,601 (101 assets) |
| Mobile runtime increment | 117,422 | 117,769 | 117,722 |
| Desktop runtime increment | 200,714 | 201,405 | 201,037 |

Round three to round four, per asset: Privy's main chunk grows by 76,285 and the 76,156-byte funding chunk disappears
(+129 net); the six catalogs grow by 160 and the lazy host chunk by 89 for the new notices and the window check; 254
other chunks shrink by 3,967 in total, of which the 104 that imported the separate funding chunk no longer do. The
whole feature against the upgrade, per asset (measured against `26a999aa`, the upgrade branch tip with the same client
source, which reads 3,275,004; its 111-byte difference from `c0e550c7` is spread over 229 chunks, none by 60 bytes): the
deposit dialog chunk +4,800, the six catalogs +2,409, the lazy host chunk 1,705, Privy's main chunk +1,522 (the funding
exports the host uses are no longer dropped), the store chunk 750 against the 491-byte shared chunk it replaces, the
router vendor chunk +468, the icon vendor chunk +402, and 232 other chunks -113 in total.

The total-client baseline therefore becomes 3,269,608 + (3,286,456 - 3,274,893 = 11,563) = 3,281,171, replacing
3,284,760. The other baselines are unchanged. The desktop runtime increment now sits 951 bytes under its allowance
(201,037 against 201,988), so the next first-render addition on desktop still needs its own reduction or review.

The fifth review round (commit `108dfe7f`) added one line to the Sonner patch, one statement to the Privy patch and a
small function to the card funding store. Its CI-equivalent build reads 3,286,622 in total (+166), 1,626,753 for the
static trade startup (+152), 117,766 for the mobile and 201,067 for the desktop runtime increment (+44 and +30); 261
chunks change, none by 60 bytes. The baselines stay where they are: the total sits 5,451 bytes above its baseline
against an allowance of 10,000, and the desktop runtime increment 921 bytes under its allowance.

The sixth round (commit `4af147fd`) changed one classification function in the deposit dialog chunk. Its build reads
3,286,638 in total (+16), 1,626,663 static trade startup, 117,769 mobile and 201,070 desktop, with the desktop runtime
increment 918 bytes under its allowance. Later commits on the branch change tests and documents only.

## Trade-page re-baseline before release p53 (2027-01-02)

The release precheck for p53 built `main` `7be07f0fc` in the release worktree `sairn-release-p53-0102` with the release
settings: pairing and both agents flags on, the production `.env.local`, Node 22.15.0, pnpm 10.21.0 and the release
identity `cloudfront-2027-01-02-p53`. It stopped at the budget check: `trade-terminal-page` read 137,477, +4,021 over its
133,456 baseline against the 4,000-byte allowance, 21 bytes over. The precheck also asks for 200 bytes of room
(`docs/agent-handbook.md` §8), so 221 bytes were missing.

The kept output of release p52 (`ff486296c`, the same settings) reads 136,896 for this chunk, so PR #156 and PR #157
added 581 together. The increase was not split between the two, and the code was not searched for bytes to cut. The
operator chose on 2027-01-02 to raise this one limit by 300 bytes before p53 rather than cut code.

The protocol column is one build of the same source with only this limit changed: no `apps/terminal/.env.local`,
`NITRO_PRESET=node-server`, the command and fixed identity of the reproduction protocol, all three flags on. The
flags-off state was not built locally.

| Metric | p53 precheck | Protocol, flags on | Limit | Precheck room |
| --- | ---: | ---: | ---: | ---: |
| Client chunks (cycle check) | 489 | 489 | | |
| All client JS + CSS | 3,741,161 | 3,741,065 | 3,843,650 | 102,489 |
| Static trade startup (109 assets) | 1,707,581 | 1,707,153 | 1,712,290 | 4,709 |
| Mobile runtime increment (17 assets) | 125,851 | 125,864 | 126,127 | 276 |
| Desktop runtime increment (34 assets) | 216,660 | 216,709 | 216,929 | 269 |
| `trade-terminal-page` | 137,477 | 137,349 | 137,456 before, 137,756 after | −21 before, 279 after |
| `token-selector-popup` | 16,416 | 16,417 | 16,721 | 305 |
| `vaults-page` | 31,530 | 31,526 | 31,883 | 353 |

Change: the `trade-terminal-page` baseline is raised by +300, from 133,456 to 133,756; the allowance stays 4,000. No
other budget changes. The release configuration reads 128 above the protocol build here (157 before p43).

These are byte measurements, not browser timings. The +300 is room for the release, not a measured code change, so a
later change that grows the page needs its own paired measurement. Both runtime increments are close to the 200 bytes a
precheck needs; the next change that adds startup code has to cut first.

## Total re-baseline for the trading dialog and phone order form layout fixes (2026-12-31)

PR #151 repairs the layout of the trading dialogs and the phone order form (issues #146, #147 and #148;
`docs/work-memory/sessions/2026-12-31-mobile-tpsl-layout.md` and `2026-12-31-dialog-layout-followups.md`). Its first
`Production Builds` run with every flag on failed one budget: the total read 11,761 above its baseline against an
allowance of 10,000. The same job read 9,396 for PR #150, so most of the allowance was already used. The operator
approved the raise on 2026-12-31, by the measured increment below and without extra room for the next release.

Builds: `main` at `464f48420`, and the branch with that `main` merged in. The branch checkout was a local trial merge
whose tree differs from the pushed merge `fdc223029` only in the task record. Node 22.15.0, pnpm 10.21.0,
`pnpm install --frozen-lockfile`, the installed chart library, no `apps/terminal/.env.local`, `NITRO_PRESET=node-server`
and the fixed identity of the reproduction protocol. "Off" has `VITE_MOBILE_PAIRING_ENABLED`, `VITE_AGENTS_ENABLED` and
`VITE_AGENTS_AUTO_ENABLED` false and "on" has all three true, as the two states of `Production Builds`. Each state was
built once; the two checkouts were built at the same time.

| Metric | `main` off / on | Branch off / on | Increment off / on | Limit |
| --- | ---: | ---: | ---: | ---: |
| Client chunks (cycle check) | 487 / 488 | 487 / 488 | 0 / 0 | |
| All client JS + CSS | 3,834,471 / 3,840,005 | 3,837,222 / 3,842,779 | +2,751 / +2,774 | 3,840,876 before, 3,843,650 after |
| Static trade startup (108 assets) | 1,706,114 / 1,708,923 | 1,707,722 / 1,710,537 | +1,608 / +1,614 | 1,712,290 |
| Mobile runtime increment (17 assets) | 125,644 / 125,634 | 125,685 / 125,677 | +41 / +43 | 126,127 |
| Desktop runtime increment (34 assets) | 216,343 / 216,563 | 216,447 / 216,579 | +104 / +16 | 216,929 |
| `trade-terminal-page` | 134,831 / 136,356 | 135,261 / 136,758 | +430 / +402 | 137,456 |

Change: the total baseline is raised by +2,774, from 3,830,876 to 3,833,650; the allowance stays 10,000. The larger
increment is used, so the flags-on state keeps the 871 bytes `main` has and the flags-off state has 6,428 (`main`
6,405). No other budget changes: each of them passes in both states. A release precheck needs 1,000 bytes of room for
the total (`docs/agent-handbook.md` §8), which `main` did not have before this change either, so the next release
probably needs its own decision.

Where the +2,774 of the flags-on state goes, by chunk name without its hash: `position-dialog-host` +800 (the TP/SL,
Market Close and Limit Close forms), `styles.css` +644, `size-percent-input` +471 (the shared order form fields),
`trade-terminal-page` +402 and `max-slippage-modal` +195. The message catalogs do not change. The code was read for
parts that could go without losing a fix, and none was found.

These are byte measurements, not browser timings. Not run: `perf:startup` and a build with the release configuration.

## Desktop runtime re-baseline for the live order book and the audit follow-ups (2026-12-27)

PR #138 moves every order book to the live `l2` feed and fixes the 2026-12-27 audit findings
(`docs/work-memory/sessions/2026-12-27-orderbook-live-l2.md` and `2026-12-27-audit-followups.md`). Its first
`Production Builds` run with every flag on failed one budget: the desktop runtime increment read 216,519 against a
limit of 216,089, 430 bytes over. The same job read 215,775 for PR #126 two days earlier. The operator approved the
raise on 2026-12-27; the amount is the measured increment below.

Builds: `fix/audit-followups` at `dfed6051d` and `main` at `80292f1ef` (a detached checkout), both with a clean
`git status` recorded before the first build. Node 22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile`, the
installed chart library, no `apps/terminal/.env.local`, and the command and fixed identity of the reproduction
protocol. "Off" has `VITE_MOBILE_PAIRING_ENABLED`, `VITE_AGENTS_ENABLED` and `VITE_AGENTS_AUTO_ENABLED` false and "on"
has all three true, as the two states of `Production Builds`. Each state was built once; the two checkouts were built
at the same time.

| Metric | `main` off / on | Branch off / on | Increment off / on | Limit |
| --- | ---: | ---: | ---: | ---: |
| Client chunks (cycle check) | 488 / 489 | 487 / 488 | -1 / -1 | |
| All client JS + CSS | 3,826,331 / 3,832,043 | 3,831,022 / 3,836,199 | +4,691 / +4,156 | 3,840,876 |
| Route preloads only (6 files, diagnostic) | not read / 539,381 | not read / 539,499 | not read / +118 | not gated |
| Static trade startup (108 assets) | 1,700,771 / 1,703,679 | 1,702,715 / 1,705,522 | +1,944 / +1,843 | 1,712,290 |
| Mobile runtime increment (17 assets) | 125,322 / 125,323 | 125,631 / 125,617 | +309 / +294 | 126,127 |
| Desktop runtime increment (34 assets) | 215,538 / 215,685 | 216,378 / 216,489 | +840 / +804 | 216,089 before, 216,929 after |
| Mobile static + runtime | 1,826,093 / 1,829,002 | 1,828,346 / 1,831,139 | +2,253 / +2,137 | |
| Desktop static + runtime | 1,916,309 / 1,919,364 | 1,919,093 / 1,922,011 | +2,784 / +2,647 | |
| `client-root` static closure (`perf:startup`) | not read / 1,320,218 (39 chunks) | not read / 1,321,520 (40 chunks) | not read / +1,302 | not gated |
| `trade-terminal-page` | 134,832 / 136,348 | 134,832 / 136,350 | 0 / +2 | 137,456 |

Change: the desktop runtime baseline is raised by +840, from 206,089 to 206,929; the allowance stays 10,000. The larger
increment is used, so the flags-off state keeps the 551 bytes `main` has and the flags-on state has 440 (`main` 404).
The pull-request build above has 410. A release precheck needs 200 (`docs/agent-handbook.md` §8). No other budget
changes: each of them passes in both states.

Where the +804 of the flags-on state goes, by chunk name without its hash: `global-modals` +166 (the error boundary that
lets a dialog whose chunk fails to load be closed or retried), `positions-panel` +135, `orderbook-panel` +122,
`app-toaster` +81, the four account tabs that load at startup and `trade-panel` between +41 and +49 each, and small
differences in the rest. Part of it is not new code: removing the order-book warm-up module changed how the bundler
splits shared modules, so several startup chunks carry one more import. Merging those small modules again through
`manualChunks` was not done, because it would fix chunk boundaries by hand to save a few hundred bytes.

These are byte measurements, not browser timings. Not run: the flags-off route preloads and `perf:startup`, and a
build with the release configuration.

## Total re-baseline before release p46 (2026-12-18)

The p46 release precheck built `main` `cacb6b48e` (the merge of PR #117) in the release worktree
`sairn-release-p46-1218` with the release configuration: Node 22.15.0, pnpm 10.21.0, `apps/terminal/.env.local`
linked, `SAIRN_BUILD_SHA` the full commit, no fixed build time, pairing on, the three release gates open,
`VITE_AGENTS_ENABLED=true` and `VITE_AGENTS_AUTO_ENABLED=false`. Its `SAIRN_RELEASE_ID` was `precheck-cacb6b48e`, not
the release's own, because the commit to release is the one that carries this change. `pnpm build`, `build:lambda`
and `deploy.mjs check-lambda` exited 0 and every budget passed, but the total kept less than the release precheck
asks for (`docs/agent-handbook.md` §8: 1,000 bytes for the total, 200 for every other budget):

- the total: 3,838,431 against a limit of 3,839,376, 945 bytes left.

An earlier build of the same tree in the same worktree and configuration kept less. It built `0bedc872c`, the head of
PR #117 (`git diff 0bedc872c cacb6b48e` is empty), with `SAIRN_BUILD_SHA` that commit and `SAIRN_RELEASE_ID=trial-p46`,
and read 3,838,875: 501 bytes left. The two builds differ only in their build identity and build time, by 444 bytes.

The shortfall does not come from a change merged since the stage 1 raise in the section below. That raise kept 1,032
bytes with every flag on, read from a build of `c52c1c009` whose identity was `SAIRN_RELEASE_ID=local-1` and its own
commit. The commits from there to `cacb6b48e` change no file under `apps/` and, under `packages/`, only
`packages/sairn-agent` (the AI-side server and its tests), which no file under `apps/terminal/src` imports and which
neither the terminal nor the workspace packages it depends on (`@sairn/hl-core`, `@sairn/hl-react`, `@sairn/ui`) list
as a dependency; that was read from the diff, the package manifests and a search of the imports, not from a
comparison of the two outputs. The 1,032 was therefore the room under one identity, and the handbook's 470–550 bytes
of identity variation were not left on top of it.

Protocol builds of `cacb6b48e`, one after the other in the worktree `.claude/worktrees/p46-total-rebaseline`: Node
22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile --prefer-offline`, the installed chart library, no
`apps/terminal/.env.local`, a clean `git status` recorded before the first build, and the fixed identity of the
reproduction protocol:

```bash
SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 \
  SAIRN_RELEASE_ID=startup-guardrail-baseline SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z \
  NODE_ENV=production \
  VITE_MOBILE_PAIRING_ENABLED=false VITE_AGENTS_ENABLED=false VITE_AGENTS_AUTO_ENABLED=false \
  pnpm --filter @sairn/terminal build
```

and the same with the three flags `true`, the two states of `Production Builds`. Both exited 0. After each build the
cycle check and the budget check were run again on its output, and those second runs are the readings below; the
route preloads were read afterwards with `analyzeClientBundle()` (`tradeRoutePreloadFiles` with `sizesByFile`) from
the outputs that still existed, and the flags-off output had been overwritten by the flags-on build. `perf:startup`
ran after each protocol build. The flags-off output holds 488 JavaScript and 2 CSS files (490 assets), the flags-on
output 489 and 2 (491), and the precheck output 491 assets. The release column is the precheck build above. Each
state was built once.

| Metric | Flags off | Flags on | Release configuration | Limit before |
|---|---:|---:|---:|---:|
| Client chunks (cycle check) | 488 | 489 | 489 | |
| All client JS + CSS | 3,833,063 | 3,838,475 | 3,838,431 | 3,839,376 |
| Route preloads only (6 files, diagnostic) | not read | 543,750 | 543,708 | not gated |
| Static trade startup (108 assets) | 1,704,303 | 1,707,314 | 1,707,699 | 1,712,290 |
| Mobile runtime increment (17 assets) | 125,284 | 125,291 | 125,279 | 126,127 |
| Desktop runtime increment (34 assets) | 215,360 | 215,594 | 215,520 | 216,089 |
| Mobile static + runtime | 1,829,587 | 1,832,605 | 1,832,978 | |
| Desktop static + runtime | 1,919,663 | 1,922,908 | 1,923,219 | |
| `client-root` static closure (39 chunks, `perf:startup`) | 1,323,095 | 1,324,294 | not run | not gated |
| `trade-terminal-page` | 135,111 | 136,655 | 136,780 | 137,456 |
| `vaults-page` | 31,624 | 31,629 | 31,627 | 31,883 |

These protocol readings are not the ones in the section below for the same client source (3,833,523 with the flags
off and 3,838,344 with them on): they are 460 bytes lower and 131 higher. The two sets of commands differ in the build
identity and in `NITRO_PRESET=node-server`, which the stage 1 builds set as CI does and the reproduction protocol does
not; how much each accounts for was not measured.

Change to the baseline, approved by the operator on 2026-12-18. The agent reported the 501 bytes and asked to
re-baseline by the reproduction rules; the operator approved that without naming an amount, and the amount is the
agent's proposal.

- The total is raised by +1,500 to 3,830,876. The room becomes 7,813 with the flags off, 2,401 with them on, 2,445
  in the release precheck and 2,001 in the earlier release-configuration build.

The allowance is unchanged. Like the raise before p44 and unlike the one below, this is not the measured increment
of a change. It is the smallest multiple of 500 with which a release build that reads 550 bytes above the higher of
the two release-configuration readings (the upper end of the 470–550 bytes by which `docs/agent-handbook.md` §8
says the total of a release build can differ with another build identity) still keeps the 1,000 bytes: 1,451 with
+1,500, against 951 with +1,000.

Not changed: every other budget keeps the 200 bytes in both release-configuration builds. The smallest are
`vaults-page` (256 in the precheck, 255 in the earlier build), `token-selector-popup` (328 and 325) and the desktop
runtime increment (569 and 493); in the protocol builds `vaults-page` keeps 259 and 254 and the desktop runtime
increment 729 and 495. How much a single chunk moves with the build identity was not measured beyond these four
builds.

After the change the budget check was run again on the flags-on protocol output and exited 0 with the readings
above. Not run: a build with the CI identity (the pull request's own `Production Builds` runs are that reading),
`perf:startup` on the release configuration, the flags-off route preloads, browser timings and anything on Linux.
The release build of p46 is a new build of the commit that carries this change, not the precheck's artifact.

## Sairn for Agents stage 1 re-baseline (2026-12-18)

Stage 1 of Sairn for Agents ([ADR 0065](adr/0065-agents-entry-and-confirm-link.md)) adds the `/agents` and
`/agents/order` pages, the form fill from an order link, the forced order review and 14 languages of messages, all
behind build flags that are off by default. The operator decided on 2026-12-17 to widen the budget by the measured
increment for the page and the form fill. The first build of the integration branch also failed a structural check, two
chunks named `api-wallet-*`, because `/agents` reused a copy button from the API wallet directory; the button moved to
`components/ui/copy-value-button.tsx` and the check was not changed.

Builds: `feat/agents-stage1` at `c52c1c009` and `main` at `42098936b` (a detached checkout), Node 22.15.0, no
`apps/terminal/.env.local`, `NODE_ENV=production`, `NITRO_PRESET=node-server`, `SAIRN_RELEASE_ID=local-1` and
`SAIRN_BUILD_SHA` set to the built commit. "Off" has `VITE_MOBILE_PAIRING_ENABLED`, `VITE_AGENTS_ENABLED` and
`VITE_AGENTS_AUTO_ENABLED` false and "on" has all three true, as the two states of `Production Builds`.

| Allowance | Limit before | `main` off / on | Branch off / on | Increment off / on | Limit after | Room after off / on |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Total client gzip | 3,764,182 | 3,760,246 / 3,763,150 | 3,833,523 / 3,838,344 | +73,277 / +75,194 | 3,839,376 | 5,853 / 1,032 |
| Static trade startup | 1,700,217 | 1,693,990 / 1,695,115 | 1,704,441 / 1,707,188 | +10,451 / +12,073 | 1,712,290 | 7,849 / 5,102 |
| Desktop runtime startup | 215,262 | 214,771 / 214,784 | 215,404 / 215,611 | +633 / +827 | 216,089 | 685 / 478 |
| `trade-terminal-page` | 132,872 | 132,068 / 132,063 | 135,104 / 136,647 | +3,036 / +4,584 | 137,456 | 2,352 / 809 |

Each raise takes the larger increment, so the flags-on state keeps the room `main` has. The mobile runtime increment
did not change (125,293 / 125,282 against 125,275 / 125,271).

Where the total goes, flags on, by chunk name without its hash: the 14 message catalogs +40,222 (a viewer loads one,
about 2.9 kB), the draft host +9,435, `vendor-tanstack-router` +5,095 (the capture of an order link and the names of
the new chunks), `trade-terminal-page` +4,584, the two pages +6,733, the link codec and its hash +3,469,
`orders` +2,744 and smaller chunks for the rest; `twap-details` shrinks by 2,343 because the rounding rules moved to
the shared package. The static trade closure does not contain the draft host, the link decoder, the hash library or
the ID claims: a build's chunk graph lists which modules it gained, and ADR 0065 decision 7 names them. With the flags
off the startup still grows by 10,451 bytes (0.6%), because the flag is read at run time from one object and the
small modules stay in the chunk; that cost is accepted here and not hidden behind the flag. These are byte
measurements, not browser timings.

## Static trade startup re-baseline for the audit fixes (2026-12-16)

The six fixes for issues #101–#106 add little code, but with pairing on static trade startup was already close to its
allowance on `main`: builds of unchanged code that differ only in build identity fell on either side of the limit once
the fixes were added. No other budget failed.

Two rounds of paired builds, run one after the other on the same machine (macOS) in two detached checkouts, with Node
22.15.0, pnpm 10.21.0 and no `apps/terminal/.env.local`; the chart library was copied from an installed checkout.
"Fixed" is the fixed identity of the reproduction protocol; "CI format" uses a different commit, release and time in
the format of a pull-request build each time. Round 1 is `main` `dc3a094dc` against the branch `4b78a3958`; round 2 is
`main` `6f47e8e78` against the branch `8d9d13e8e`, after PRs #109 and #110. Every value is static trade startup
(106 assets) as the increase over the old baseline 1,689,804, against an allowance of 10,000:

| Build | Round 1 `main` | Round 1 branch | Round 2 `main` | Round 2 branch |
|---|---:|---:|---:|---:|
| Pairing off, fixed | +8,938 | +9,023 | +8,904 | +9,038 |
| Pairing on, fixed | +9,745 | +9,975 | +9,735 | +9,901 |
| Pairing on, CI format 1 | +9,930 | +9,914 | +9,943 | **+10,053, over** |
| Pairing on, CI format 2 | +9,930 | +9,985 | +9,863 | +9,872 |
| Pairing on, CI format 3 | +9,772 | **+10,074, over** | +9,982 | **+10,028, over** |
| Pairing on, CI format 4 | +9,676 | +9,847 | not run | not run |
| Pairing on, CI format 5 | +9,776 | +9,914 | not run | not run |
| Spread, pairing on | 254 | 227 | 247 | 181 |

Earlier builds of the fixes against `main` `4664b5897` read up to +10,096, also over
(`docs/work-memory/sessions/2026-12-16-readonly-audit-and-fixes.md`).

In round 2 the branch's fixed pairing-on build passed the budget check and then exited 1: the prerender step timed out
connecting to the server it starts on the same machine (`ETIMEDOUT`) while the machine was heavily loaded, so no
`_shell.html` was written. The budget check reads the client assets, which were complete.

Change to the baseline, approved by the operator on 2026-12-16 (the operator approved a small raise; the number is the
agent's): static trade startup is raised by 413 bytes, to 1,690,217. That is the round 2 pairing-on increment, +166,
plus the 247-byte spread of the unchanged `main`. Raising by the increment alone would have kept `main`'s room, which
is smaller than the spread, so the gate would still have failed at random; the 2026-11-29 section records the same
situation. The allowance and every other baseline, the total included, are unchanged.

Room left with pairing on: 512 bytes with the fixed identity, 360 in the highest round 2 reading and 317 in the
highest reading above (+10,096). That is little: a change that adds a few hundred bytes to startup will need
to make room first. The raise does not make startup smaller.

After the raise the branch was built again in full with the fixed identity; both builds exited 0, the prerender step
included: pairing on 1,699,705 (+9,488 over the new baseline), pairing off 1,698,799 (+8,582), 43 bytes below the
round 2 reading of the same tree and identity.

Limits:

- macOS builds only. CI builds on Linux with its own metadata were not measured for this branch.
- The spread comes from three to five identities per tree, so a larger one is possible.
- Which chunks the 166 bytes are in was not measured. Not run: `perf:startup` and a build with the release
  configuration.
- The logs are in the session scratch directory, not in the repository.

After merging `main` `0205e8b99` (2026-12-17; PR #111, next section, moves the PNL share dialog out of startup) the
merged tree `58c00d98c` reads, with the same setup and every build exiting 0:

| State | Identity | Static startup | Over the raised baseline | Over the previous 1,689,804 | Total over baseline |
|---|---|---:|---:|---:|---:|
| Pairing on | fixed | 1,694,930 | +4,713 | +5,126 | +9,291 |
| Pairing on | CI format | 1,694,759 | +4,542 | +4,955 | +9,021 |
| Pairing off | fixed | 1,693,983 | +3,766 | +4,179 | +6,389 |

The reason for the 413-byte raise therefore no longer holds: the previous baseline would leave at least 4,874 bytes. The
operator was shown these readings and decided on 2026-12-17 to keep the raise. The total is now the tighter figure, 709 bytes left in
the highest of these readings, and the desktop runtime increment has 447 to 535.

## PNL share dialog leaves static trade startup, no baseline change (2026-12-16)

Static trade startup had 238 to 279 bytes left with pairing on: the last four CI builds before this change (runs
48990619920, 49710068632, 49740363866 and 49775408219) read +9,721 to +9,762 over 1,689,804. The PNL share dialog
(`position-pnl-share-modal.tsx` and `lib/trade/position-pnl-share.ts`) opens only from a click, so it now loads on
demand through `position-pnl-share-host.tsx`, as `transfer-modal` already did: `createRetryableLazyComponent` inside
`LazyDialogHost`, warmed when the pointer, a press or focus reaches an enabled share button. No baseline or allowance
changed.

Builds in this table: macOS, Node 22.15.0, pnpm 10.21.0, clean clones without `.env.local`, `NODE_ENV=production`,
`NITRO_PRESET=node-server`, caches removed before each build, full `pnpm build` with exit code 0. "Fixed" and "CI" are
the build identities of the reproduction protocol and of `production-build.yml`. `dc3a094dc` was built with a
`writeBundle` hook that only wrote a module dump to a scratch file; `d51956bd1` was built unmodified.

| Commit and state | Identity | Static startup | Over baseline | Mobile | Desktop | Total over baseline |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `dc3a094dc` on | fixed | 1,699,549 | +9,745 | 125,271 | 214,729 | +7,618 |
| `dc3a094dc` on, again | fixed | 1,699,729 | +9,925 | 125,264 | 214,724 | +7,944 |
| `dc3a094dc` on | CI | 1,699,520 | +9,716 | 125,258 | 214,713 | +7,383 |
| `dc3a094dc` off | fixed | 1,698,742 | +8,938 | 125,279 | 214,786 | +5,099 |
| `dc3a094dc` off, again | fixed | 1,698,552 | +8,748 | 125,271 | 214,793 | +4,623 |
| `dc3a094dc` pairing variable unset (not a CI state) | fixed | 1,699,650 | +9,846 | 125,295 | 214,906 | +8,195 |
| `d51956bd1` on | CI | 1,694,578 | +4,774 | 125,247 | 214,664 | +7,988 |
| `d51956bd1` on, again | fixed | 1,694,728 | +4,924 | 125,279 | 214,747 | +8,432 |
| `d51956bd1` off | CI | 1,693,697 | +3,893 | 125,251 | 214,764 | +5,421 |

`d51956bd1` also contains PR #109 (phone order header spacing). The room is 5,076 to 5,226 bytes with pairing on and
6,107 off.
In a same-identity pair on `dc3a094dc` the change alone read -4,870 static startup, -9 mobile, +8 desktop and +597
total; the total is the price of one more chunk plus build variance.

The other comparisons in this section (the same-identity pair, the growth steps and the Vault trial) use the same
setup, pairing on and the fixed identity, but ran in a sandbox that forbids listening on a port: the client output was
complete and was read with the checker's own `analyzeClientBundle`, while the build then stopped at prerendering.

**Why identical input varies.** Two builds of one tree held the same 1,770 modules in `vendor-tanstack-router`, but
1,387 of them were at another position, so the chunk compressed 145 bytes differently at almost the same raw size (5
bytes). That chunk explains most of the 180 and 190 bytes between repeats of static startup, and the total moved by
326 and 476. Treat less than about 500 bytes of static startup room as a build that can fail by chance.

**Where the growth came from.** Pairing-on builds with the fixed identity, so the steps add up:

| Commit | Static startup | Step |
| --- | ---: | ---: |
| `ab46a905` (baseline reset of 2026-11-29) | 1,687,195 | |
| `5a33a62ff` (PR #82) | 1,696,616 | +9,421 |
| `dc3a094dc` (PR #108) | 1,699,729 | +3,113 |

The baseline rose by 3,628 in the first step; the rest used up the allowance. First step, by chunk: the phone account
tabs (+4,985, mostly the one-row position cards with their sort entry), the shared vendor chunk (+3,064: English
messages, the builder-fee approval lock, Agent storage), TWAP evidence (+2,107), the history pacer (+1,887), less the
transfer dialog (-3,355). Second step: the measured `NumberInput` suffix (+1,267), the stylesheet (+600), the book
chrome (+555), bootstrap-error and other shared code (+375) and the TP/SL return draft (+330). These are first-render
features; no single accidental import explains the growth.

**Found, not changed.** `routes/vaults.$vaultAddress.tsx` imports `isVaultAddress` from `components/vaults/domain/vaults.ts`
for its `head()`, which keeps that whole module in static startup. A trial that moved the function to its own file read
-3,845 static startup, but `vaults-page` became 34,750 (2,867 over its limit) and the desktop runtime increment
215,487 (225 over), because the code moves there. It needs the operator's approval to re-baseline both, so it is kept
as the next reserve.

What stays tight: the desktop runtime increment has 498 to 598 bytes left, `vaults-page` about 270, and the total 1,568
to 2,012 with pairing on. Not measured: a Linux or CI build of this change, `perf:startup`, and startup time in a browser.

## UI audit integration re-baseline after merging main `1de393c2e` (2026-12-10)

`main` moved from `35cb02cbd` to `1de393c2e` (128 commits, website, deploy and work-memory changes only; no file under
`apps/terminal`, `packages` or `scripts/check-client-bundle-budget.mjs` changed) and was merged into
`integrate/ui-audit-2026-12-07` (`161fb9c56`). The raise of the next section was reverted to `main`'s allowances first
and the merged tree measured against them: the total read +11,896 pairing on (1,896 over) and the desktop runtime
startup +10,096 pairing off (96 over) and +10,022 pairing on (22 over). Only those two allowances were raised again,
by the larger of the two pairing-state increments over `main` `1de393c2e`, so each keeps the room `main` has.

Builds in one worktree, one after the other: `161fb9c56` and `main` `1de393c2e` (a detached checkout), Node 22.15.0,
no `apps/terminal/.env.local`, `NODE_ENV=production`, `NITRO_PRESET=node-server`, `SAIRN_RELEASE_ID=ci-local-integration`
and `SAIRN_BUILD_SHA` set to the built commit. A second pairing-off build of `161fb9c56` read the total 3,756,863
and the desktop runtime 214,169 (-300 and -90 against the first).

| Allowance | Limit before | `main` off / on | Merged off / on | Increment off / on | Limit after | Room after off / on |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Total client gzip | 3,758,443 | 3,752,497 / 3,754,600 | 3,757,163 / 3,760,339 | +4,666 / +5,739 | 3,764,182 | 7,019 / 3,843 |
| Desktop runtime startup | 214,163 | 213,218 / 213,086 | 214,259 / 214,185 | +1,041 / +1,099 | 215,262 | 1,003 / 1,077 |

Nothing else was over and nothing else changed. The closest remaining allowances on the merged tree: `api-wallet`
211 / 314 bytes left, `vaults-page` 273 / 269, `token-selector-popup` 474 / 476, `trade-terminal-page` 869 / 880,
static trade startup 1,909 / 899.

A second pair of builds after the raise passed both states: total 3,757,682 / 3,760,127 (6,500 / 4,055 left), desktop
runtime 214,261 / 214,179 (1,001 / 1,083 left).

## UI audit integration total and desktop-runtime re-baseline (2026-12-10, superseded)

Superseded by the section above: this raise was measured against `main` `35cb02cbd` and was reverted when `main`
`1de393c2e` was merged; its readings stay as the record of that measurement.

The twelve UI audit batches of 2026-12-07 (1-7, 12, 13, 14, 15 and 19), merged on the local branch
`integrate/ui-audit-2026-12-07` (`c30f30931`), went over two allowances: the total read +11,574 pairing on (1,574
over) and the desktop runtime startup +10,028 pairing off (28 over). The operator decided to widen the budget; only
the two allowances that were exceeded were raised, by the larger of the two pairing-state increments over `main`, so
each keeps the room `main` had.

Builds in one worktree, one after the other: `c30f30931` and `main` `35cb02cbd` (a detached checkout of the same
worktree), Node 22.15.0, no `apps/terminal/.env.local`, `NODE_ENV=production`, `NITRO_PRESET=node-server`,
`SAIRN_RELEASE_ID=ci-local-integration` and `SAIRN_BUILD_SHA` set to the built commit. Each state was built once.

| Allowance | Limit before | `main` off / on | Merged off / on | Increment off / on | Limit after | Room after off / on |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Total client gzip | 3,758,443 | 3,752,375 / 3,754,929 | 3,757,497 / 3,760,017 | +5,122 / +5,088 | 3,763,565 | 6,068 / 3,548 |
| Desktop runtime startup | 214,163 | 213,188 / 213,095 | 214,191 / 214,158 | +1,003 / +1,063 | 215,226 | 1,035 / 1,068 |

Nothing else was over and nothing else changed. The closest remaining allowances after the merge: static trade
startup 1,657 / 985 bytes left (pairing on is under the precheck's 1,000), `api-wallet` 210 / 314,
`vaults-page` 270 / 271, `token-selector-popup` 474 / 476, `trade-terminal-page` 872 / 878. The record of the
integration is `docs/work-memory/sessions/2026-12-08-ui-audit-integration.md`.

A second pair of builds of the same tree after the raise passed both states and read the total 3,757,598 / 3,760,589
(+101 / +572 against the first reading) and the desktop runtime 214,265 / 214,223 (+74 / +65), so a single reading
varies by up to about 600 bytes; static trade startup read 885 bytes left with pairing on.

## Phone position cards total and static trade startup re-baseline (2026-12-05)

The one-row phone position cards, their sort entry and the toolbar changes (`docs/mobile-positions-one-row-spec.md`,
PR #82) were over two allowances in the pull-request builds of `d0893ac7b` (run 47478038286, Linux, pull-request build
metadata, built before PR #81 was merged): the total read +10,341 pairing off (341 over) and +13,772 pairing on (3,772
over), and static trade startup +10,387 pairing on (387 over). The other budgets passed.

Paired builds, run one after the other on the same machine in two detached worktrees inside the repository's
`.claude/worktrees`: `main` `6b9983b52` (the merge of PR #81) and the branch `d0893ac7b` merged with it (a local merge
commit, `c14ff5df1`, automatic and never pushed). Both with Node 22.15.0, pnpm 10.21.0,
`pnpm install --frozen-lockfile --prefer-offline`, no `apps/terminal/.env.local` and the fixed identity of the
reproduction protocol (the command of the 2026-12-04 section below), pairing off then pairing on. The chart library
was copied from the task worktree's installed `apps/terminal/public/charting_library` instead of fetched. The two
`main` builds exited 0; the two branch builds stopped at the budget check. Every reading is the budget check's own
output.

| Metric | `main` off | branch off | Change | `main` on | branch on | Change |
|---|---:|---:|---:|---:|---:|---:|
| Client chunks (cycle check) | 476 | 476 | 0 | 477 | 477 | 0 |
| All client JS + CSS | 3,747,550 | 3,753,132 | +5,582 | 3,750,688 | 3,756,523 | +5,835 |
| Static trade startup (106 assets) | 1,692,230 | 1,695,648 | +3,418 | 1,693,141 | 1,696,769 | +3,628 |
| Mobile runtime increment (17 assets) | 124,965 | 124,958 | −7 | 124,955 | 124,975 | +20 |
| Desktop runtime increment (34 assets) | 213,925 | 213,942 | +17 | 213,927 | 213,958 | +31 |
| `trade-terminal-page` | 131,898 | 131,886 | −12 | 131,889 | 131,887 | −2 |

Change to the baselines, approved by the operator on 2026-12-05 (the operator approved raising the baseline for this
growth; the two numbers are the agent's, taken from this single run):

- The total is raised by its pairing-on increment, +5,835, to 3,748,443. Pairing on keeps `main`'s 1,920 bytes and
  pairing off has 5,311 by the table (`main` 5,058).
- Static trade startup is raised by its pairing-on increment, +3,628, to 1,689,804. Pairing on keeps `main`'s 3,035
  and pairing off has 4,156 (`main` 3,946).

Both allowances are unchanged. This is an intentional re-baseline for behaviour the pull request adds; which chunks
the bytes are in was not measured. The change adds a sort component, three icons, the card and toolbar markup, and 16
messages in each of the 14 catalogs.

What stays tight, as on `main`: the desktop runtime increment reads +9,795 with pairing on, 205 bytes left (`main`
236), just above the 200 the release precheck asks of budgets other than the total.

Limits:

- One run; `.output`, `.nitro` and the Vite caches were not removed, though both worktrees were new. Earlier sections
  record that pairing-off totals of one tree can differ by several hundred bytes between runs.
- Local readings are macOS builds with the fixed identity; CI builds on Linux with pull-request metadata. Not run:
  `perf:startup` and a build with the release configuration.
- The logs are in the session scratch directory, not in the repository.

## Total and `vaults-page` re-baseline before release p44 (2026-12-04)

The p44 release precheck built `main` `2e8a5fd8a` (the merge of PR #77) in the release worktree
`sairn-release-p44-1204` with the release configuration: Node 22.15.0, pnpm 10.21.0, `apps/terminal/.env.local`
linked, `SAIRN_BUILD_SHA` the full commit, `SAIRN_RELEASE_ID=cloudfront-2026-12-04-p44`, no fixed build time, pairing
on and the three release gates open. `pnpm build` and `build:lambda` exited 0 and every budget passed, but two
readings kept less than the release precheck asks for (`docs/agent-handbook.md` §8: 1,000 bytes for the total, 200
for every other budget):

- the total: 3,750,803 against a limit of 3,751,608, 805 bytes left;
- `vaults-page`: 31,600 against a limit of 31,733, 133 bytes left.

Neither comes from a change that is still under review. The total was raised earlier the same day by the
pairing-on increment of the positions fixes, which kept `main`'s 1,090 bytes with pairing on (the section below);
`vaults-page` was left to the release precheck by the operator's decision of 2026-12-03 recorded in the PR #67
section further down. Its room was 448 (pairing off) and
450 (pairing on) after the raise of 2026-12-02, so about 320 bytes of growth were merged since under the allowance
and counted by no raise; which pull requests added them was not measured.

Protocol builds of the same commit, one after the other in the worktree `.claude/worktrees/p44-release-precheck-af9d01`:
Node 22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile --prefer-offline`, the installed chart library, no
`apps/terminal/.env.local` (only `.env.example`), a clean `git status` recorded before the first build, and the fixed
identity of the reproduction protocol:

```bash
env SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 \
  SAIRN_RELEASE_ID=startup-guardrail-baseline SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z \
  NODE_ENV=production VITE_MOBILE_PAIRING_ENABLED=false \
  pnpm --filter @sairn/terminal build
```

and the same with `VITE_MOBILE_PAIRING_ENABLED=true`. Both exited 0. Every reading is the budget check's own output,
except the route preloads, read afterwards with `analyzeClientBundle()` (`tradeRoutePreloadFiles` with `sizesByFile`)
from the outputs that still existed; the pairing-off output had been overwritten by the pairing-on build. The chunk
counts come from the cycle check; the pairing-on output holds 477 JavaScript and 2 CSS files. The release column is
the precheck build above. Each state was built once.

| Metric | Pairing off | Pairing on | Release configuration | Limit before |
|---|---:|---:|---:|---:|
| Client chunks (cycle check) | 476 | 477 | 477 | |
| All client JS + CSS | 3,747,759 | 3,750,518 | 3,750,803 | 3,751,608 |
| Route preloads only (6 files, diagnostic) | not read | 537,250 | 537,224 | not gated |
| Static trade startup (106 assets) | 1,691,980 | 1,692,939 | 1,693,420 | 1,696,176 |
| Mobile runtime increment (17 assets) | 124,969 | 124,965 | 124,951 | 126,127 |
| Desktop runtime increment (34 assets) | 213,998 | 213,885 | 213,835 | 214,163 |
| Mobile static + runtime | 1,816,949 | 1,817,904 | 1,818,371 | |
| Desktop static + runtime | 1,905,978 | 1,906,824 | 1,907,255 | |
| `trade-terminal-page` | 131,900 | 131,881 | 132,018 | 132,872 |
| `vaults-page` | 31,610 | 31,601 | 31,600 | 31,733 |

Change to the baselines, by the operator's decision of 2026-12-04. The agent reported the two shortfalls (195 and
67 bytes) and proposed +500 and +150 against reducing the growth first; the operator chose the proposal. A
read-only review then pointed out that +500 leaves 1,305 in the release configuration, which a build identity that
reads 550 bytes higher would bring back under 1,000; asked again, the operator chose +1,000 for the total.

- The total is raised by +1,000 to 3,742,608. The room becomes 4,849 pairing off, 2,090 pairing on and 1,805 in the
  release configuration.
- `vaults-page` is raised by +150 to 28,883. The room becomes 273 pairing off, 282 pairing on and 283 in the release
  configuration.

Both allowances are unchanged. Unlike the raises above, these two are not measured increments of a change. They are
round numbers proposed by the agent: the total's leaves the release reading 805 bytes above the precheck threshold,
more than the 470–550 bytes by which `docs/agent-handbook.md` §8 says the total of a release build can differ with
another build identity; `vaults-page` gets 83 bytes above its threshold, and how much a single chunk moves with the
build identity was not measured.

Not changed: the desktop runtime increment keeps 165 bytes with pairing off and 278 with pairing on in the protocol
builds and 328 in the release configuration. The section below says that a release from that tree needs a
desktop-runtime re-baseline or a cut first; it concluded that from the pairing-off protocol reading. The release
precheck judges the release configuration, where this build meets the 200 bytes, so the desktop runtime is not what
stopped p44. The pairing-off reading stays inside the run-to-run variation recorded in that section, so a
pull-request build can still fail on it without a source change.

After the change the budget check was run again on the pairing-on protocol output and exited 0 with the readings
above. Not run: a build with the CI identity (the handbook asks for one when the local room is under about 1 kB,
which `vaults-page` and the desktop runtime are; the pull request's own `Production Builds` runs are that reading),
`perf:startup`, the pairing-off route preloads and anything on Linux. The release build of p44 is a new build of the
commit that carries this change, not the precheck's artifact.

## Positions review fixes total and desktop-runtime re-baseline (2026-12-04)

The fixes from the 2026-12-03 review of the positions table and its dialogs
(`docs/work-memory/sessions/2026-12-03-positions-review-fixes.md`) were built after merging `origin/main` `2a2ba2433`
(PR #74 and PR #75) into the branch, merge commit `66c656a54`. Against the previous baselines two readings were over
their allowances, in both pairing states: the total, +14,559 (4,559 over) pairing off and +17,318 (7,318 over) pairing
on, and the desktop runtime increment, +11,315 (1,315 over) and +11,202 (1,202 over).

Paired builds, run one after the other on the same machine in two detached worktrees inside the repository's
`.claude/worktrees`: `main` `2a2ba2433` and the branch `66c656a54`. Both with Node 22.15.0, pnpm 10.21.0,
`pnpm install --frozen-lockfile --prefer-offline`, the installed chart library, no `apps/terminal/.env.local`, a clean
`git status` and the fixed identity of the reproduction protocol, pairing off then pairing on:

```bash
env SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 \
  SAIRN_RELEASE_ID=startup-guardrail-baseline SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z \
  NODE_ENV=production VITE_MOBILE_PAIRING_ENABLED=false \
  pnpm --filter @sairn/terminal build
```

and the same with `VITE_MOBILE_PAIRING_ENABLED=true`. The two `main` builds exited 0; the two branch builds stopped at
the budget check, after the Vite build, the prerender and the cycle check. Every reading is the budget check's own
output; the chunk counts come from the cycle check and equal the number of JavaScript files in each output.

| Metric | `main` off | branch off | Change | `main` on | branch on | Change |
|---|---:|---:|---:|---:|---:|---:|
| Client chunks (cycle check) | 474 | 476 | +2 | 475 | 477 | +2 |
| All client JS + CSS | 3,738,885 | 3,747,759 | +8,874 | 3,742,110 | 3,750,518 | +8,408 |
| Static trade startup (103 → 106 assets) | 1,690,189 | 1,691,980 | +1,791 | 1,691,264 | 1,692,939 | +1,675 |
| Mobile runtime increment (19 → 17 assets) | 125,206 | 124,969 | −237 | 125,211 | 124,965 | −246 |
| Desktop runtime increment (35 → 34 assets) | 212,518 | 213,998 | +1,480 | 212,535 | 213,885 | +1,350 |
| Mobile static + runtime | 1,815,395 | 1,816,949 | +1,554 | 1,816,475 | 1,817,904 | +1,429 |
| Desktop static + runtime | 1,902,707 | 1,905,978 | +3,271 | 1,903,799 | 1,906,824 | +3,025 |
| `trade-terminal-page` | 131,842 | 131,900 | +58 | 131,842 | 131,881 | +39 |

Where the total is, from the per-file readings with the content hashes removed (Node `gzipSync`, pairing on; 292 file
names changed size, and pairing off differs by at most 14 bytes on each chunk listed). Which fix a chunk's bytes
belong to was not measured; the descriptions name what the branch changed in that chunk's sources:

- The 13 lazily loaded message catalogs, +2,912 together, for the new and reworded messages of the dialogs. A viewer
  loads only the active one.
- `position-dialog-host` +1,718: the position dialogs (TP/SL, isolated margin, Limit Close, Reverse, Close All and
  the PnL share card) and their session handling.
- `positions-tab` +1,029: the desktop positions table.
- `use-hip3-disclaimer-store` +419, `use-account-abstraction-control` +344, `styles.css` +303, two new shared chunks
  (`collateral-amount` 296 and `position-market-name` 190), `vendor-tanstack-router` +276, `global-modals` +209,
  `position-market-close-modal` +186, `hip3-deployer-disclaimer` +138.
- `vendor-base-ui` −808 (no dependency changed: the lockfile and the package manifests are identical on both sides),
  `funding-position` −130 and `positions-panel-table-styles` −114.
- The other 277 file names +1,440 together, none above 110 bytes.

Change to the baselines, approved by the operator on 2026-12-04 (the operator approved raising the baselines for
this growth; the two numbers below are the agent's, taken from the first run):

- The total is raised by its pairing-on increment, +8,408, to 3,741,608. Pairing on keeps `main`'s 1,090 bytes and
  pairing off has 3,849 by the table (`main` 4,315).
- The desktop runtime increment is raised by the table's pairing-off increment, +1,480, to 204,163. `main` itself had
  165 bytes left with pairing off and 148 with pairing on; the pairing-on increment (+1,350) would have left 35 with
  pairing off, inside the 100 bytes in which `docs/agent-handbook.md` says a local reading cannot predict CI. By the
  table pairing off keeps `main`'s 165 and pairing on has 278.

Both allowances are unchanged. This is an intentional re-baseline for behaviour the pull request adds under review;
removing the regression instead would have meant withdrawing fixes.

Pairing-off readings are not reproducible to the byte. The branch was built again with the new baselines in place
(commit `97f67ed29`, same inputs), first as part of the validation run and then, together with `main`, after removing
`.output`, `.nitro`, the Vite caches and the chunk-graph cache before each build. All of these builds exited 0.
Pairing on read the same bytes every time, on both sides. Pairing off did not:

| Pairing off | First run (table) | Validation build | Caches removed |
|---|---:|---:|---:|
| `main` total | 3,738,885 | — | 3,739,521 |
| Branch total | 3,747,759 | 3,747,629 | 3,747,759 |
| `main` static trade startup | 1,690,189 | — | 1,690,293 |
| Branch static trade startup | 1,691,980 | 1,692,026 | 1,691,980 |
| `main` desktop runtime increment | 212,518 | — | 212,541 |
| Branch desktop runtime increment | 213,998 | 213,946 | 213,998 |

With the caches removed the pairing-off increments are +8,238 (total), +1,687 (static trade startup) and +1,457
(desktop runtime increment) instead of the table's +8,874, +1,791 and +1,480, and `main` has 142 bytes of desktop
runtime room instead of 165; the branch has 165 or 217 after the raise, depending on the run. Why two pairing-off
builds of one tree differ was not investigated; the index chunk's content hash differs between them. The baselines
were not changed again after these readings.

Not re-baselined, because they stay under their allowances: static trade startup reads +5,804 (off) and +6,763 (on)
over 1,686,176, and the mobile runtime increment +8,842 and +8,838 over 116,127, less than on `main`. The budget check
reported no surface over its allowance.

What stays tight after this change, as it was on `main`: the desktop runtime increment has 165 bytes with pairing off,
under the 200 the release precheck in `docs/agent-handbook.md` asks of budgets other than the total, and the total has
1,090 with pairing on, just above the 1,000 it asks of the total. A release from a tree with this change needs a
desktop-runtime re-baseline or a cut first.

Limits:

- This is a byte measurement, not a browser timing; a later change still needs its own paired measurement.
- `.output`, `.nitro` and the Vite caches were not removed before the builds of the first table, and `NITRO_PRESET`
  was not set in any build; the worktrees had been built before. Each output's JavaScript file count equals its
  cycle-check count, so no stale chunk was counted. The per-file attribution above reads the first run's pairing-on
  outputs, which the later builds reproduced.
- Not run: `perf:startup`, the route-only diagnostic, a build with the CI identity and anything on Linux. Local
  readings are macOS builds; CI builds on Linux, and no CI run of this tree exists yet.
- The fixed identity is a label, not each tree's commit. The commits that follow `66c656a54` on the branch change
  only the two baselines, this document and the task record.
- The scripts, logs and per-file readings are in the session scratch directory of the task, not in the repository.

## Static trade startup raise for the phone tab-switch fix, made and withdrawn (2026-12-04)

The fix for deep audit item N-01 (`docs/work-memory/sessions/2026-12-03-mobile-order-tab-switch-guard.md`) adds one
feedback message and moves the phone order form's unmount guard to a layout effect. Paired builds of `main` `3660f232`
and the branch head `2a8551ce` (Node 22.15.0, pnpm 10.21.0, no `apps/terminal/.env.local`, the fixed identity of the
reproduction protocol, caches removed before each build, one build at a time):

| Metric | `main` off | branch off | Δ | `main` on | branch on | Δ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All client JS + CSS | 3,734,089 | 3,734,928 | +839 | 3,736,942 | 3,737,955 | +1,013 |
| Static trade startup (108 assets) | 1,695,050 | 1,695,215 | +165 | 1,695,969 | 1,696,165 | +196 |
| Mobile runtime increment (16 assets) | 123,309 | 123,313 | +4 | 123,302 | 123,313 | +11 |
| Desktop runtime increment (32 assets) | 211,582 | 211,640 | +58 | 211,529 | 211,596 | +67 |
| `trade-terminal-page` | 132,486 | 132,494 | +8 | 132,493 | 132,498 | +5 |

Every check passed, but with pairing on the branch had 11 bytes of static trade startup left (`main` 207), so the
operator approved a raise on 2026-12-03 and commit `5867f32b` raised that baseline by +365 to 1,686,541. An earlier
report that `main` itself was 17 bytes over came from builds without `VITE_MOBILE_PAIRING_ENABLED` set (+10,017, 109
assets), a state CI does not build; it was wrong.

PR #67 then merged into `main` (`b5122609`) and regrouped the startup chunks. With it merged, the branch (`77db59ad`,
same inputs) reads:

| Metric | pairing off | pairing on |
| --- | ---: | ---: |
| All client JS + CSS | 3,739,049 | 3,741,278 |
| Static trade startup (103 assets) | 1,689,975 | 1,690,763 |
| Mobile runtime increment (19 assets) | 125,219 | 125,194 |
| Desktop runtime increment (35 assets) | 212,596 | 212,443 |
| `trade-terminal-page` | 131,849 | 131,832 |

Static trade startup is +3,799 and +4,587 over the unchanged 1,686,176, so the raise was no longer needed and the
baseline is back at 1,686,176; no baseline is changed by this pull request. What is tight after #67 is the desktop
runtime increment: +9,913 pairing off (87 left) and +9,760 pairing on against 202,683. `main` `b5122609` itself was
not built here, so this branch's part of that is known only from the earlier pairs (+58 and +67). Not measured: a
build with the CI identity, `perf:startup`, anything on Linux, and anything in a browser.

## PR #67 review fixes mobile-runtime re-baseline (2026-12-03)

The review fixes for PR #67 (`docs/work-memory/sessions/2026-12-03-pr67-review-fixes.md`) were built on top of the PR
head `604a2f39c` (commits `e52f12298` and `604a2f39c` over `main` `119d6d792`; `origin/main` not merged). Against the
previous baselines one reading was over its allowance, in both pairing states: the mobile runtime increment, +10,920
(920 over) pairing off and +10,924 (924 over) pairing on. The PR head alone read +9,924 and +9,928.

Paired protocol builds, run one after the other on the same machine: `main` `119d6d792` and the PR head `604a2f39c` in
two clean detached worktrees outside the repository, and the review-fix worktree (the PR head plus the uncommitted
fixes). All three with Node 22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile --prefer-offline`, the chart
library copied from the main checkout's installed copy and checked with `node scripts/fetch-chart-library.mjs --check`,
no `apps/terminal/.env.local` and the same fixed identity, pairing off then pairing on; the two detached worktrees were
new, and `.output`, `.nitro` and the Vite caches were removed from the review-fix worktree before each of its builds:

```bash
env SAIRN_BUILD_SHA=604a2f39cec8e3e425a785ca4929ef11d123c75a \
  SAIRN_RELEASE_ID=pr67-review-fixes-rebaseline SAIRN_BUILD_TIME=2026-12-03T00:00:00.000Z \
  NODE_ENV=production NITRO_PRESET=node-server VITE_MOBILE_PAIRING_ENABLED=false \
  pnpm --filter @sairn/terminal build
pnpm --filter @sairn/terminal perf:startup
```

and the same with `VITE_MOBILE_PAIRING_ENABLED=true`. The `119d6d792` and `604a2f39c` builds exited 0. The review-fix
worktree was built again whenever the fixes changed the bundle: the first build against the previous baselines stopped at
the budget check (+10,787 and +10,788 at that state). The final code was rebuilt with the new baseline below in place
and exited 0; the table reads that build, and the over-allowance readings above are its increments against the previous
baseline. The chunk counts come from the cycle check, the `client-root` closure from `perf:startup`, and every other
reading from `analyzeClientBundle`, the function the budget check uses, run on each build's output. The route preloads
and surfaces were read from the pairing-on outputs only. The scripts, logs and per-file readings are in the session
scratch directory of the task, not in the repository.

| Metric | `119d6d792` off | `604a2f39c` off | fixes off | Change | `119d6d792` on | fixes on | Change |
|---|---:|---:|---:|---:|---:|---:|---:|
| Client chunks (cycle check) | 468 | 472 | 473 | +5 | 469 | 474 | +5 |
| All client JS + CSS | 3,731,348 | 3,733,381 | 3,735,554 | +4,206 | 3,734,674 | 3,738,713 | +4,039 |
| Route preloads only (6 files, diagnostic) | — | — | — | — | 537,271 | 537,282 | +11 |
| Static trade startup (107 → 102 assets) | 1,694,325 | 1,688,830 | 1,689,255 | −5,070 | 1,695,369 | 1,690,257 | −5,112 |
| Mobile runtime increment (16 → 19 assets) | 123,257 | 124,156 | 125,152 | +1,895 | 123,269 | 125,156 | +1,887 |
| Desktop runtime increment (32 → 35 assets) | 211,365 | 211,282 | 212,318 | +953 | 211,427 | 212,301 | +874 |
| Mobile static + runtime | 1,817,582 | 1,812,986 | 1,814,407 | −3,175 | 1,818,638 | 1,815,413 | −3,225 |
| Desktop static + runtime | 1,905,690 | 1,900,112 | 1,901,573 | −4,117 | 1,906,796 | 1,902,558 | −4,238 |
| `client-root` JS static closure (`perf:startup`) | 1,315,960 (37) | 1,316,327 (38) | 1,316,444 (38) | +484 | 1,316,877 (37) | 1,317,331 (38) | +454 |

Where the mobile increment is, from the per-file readings with the content hashes removed (pairing off; pairing on
differs by at most 5 bytes per chunk). About half of it is the PR head's own commits, half the review fixes:

- The PR head over `main`, +899:
  - The funds-action chunks were regrouped: `funds-action-reconciliation` (3,082) and `funds-action-ledger` (1,025)
    became `funds-action-marker` (2,154), `status-glyph.gen` (1,647) and `pending-action-modal` (648), net +342.
  - The toaster stylesheet +456 for the mobile top stack, and `use-held-while-resolving` +437 for the loading states.
  - The toaster script −308, and the other chunks −28 together.
- The review fixes over the PR head, +996:
  - The toaster script +769 for the notification lane observer and the Sonner patch, and its stylesheet +41 for the
    lane and the pending-press rule.
  - The funds receipt session hold: `use-funds-session-hold` +340 (new), while `use-held-while-resolving` loses 179 that
    moved into it.
  - The other chunks +25 together.

The desktop increment carries the same chunks (+1,901) and loses 948 bytes net elsewhere: `positions-tab`,
`history-tab`, `orders-history-tab`, `funding-tab`, `account-panel`, `orderbook-panel`, `tradingview-chart` and
`trade-panel` are 103 to 143 bytes smaller than on `main` (−990, mostly from the PR head's loading changes),
`positions-panel` is 36 bytes larger and the rest moved by +6 together.

Change to the baselines: the mobile runtime increment is raised by the larger of its two increments, +1,895, to
116,127; pairing off keeps main's 975 bytes and pairing on has 971 (main 963). The allowance is unchanged. This is an
intentional re-baseline for behaviour this pull request adds under review: commits A and B (the mobile top stack, the
funds-action regrouping and the loading states) and the review fixes (the operator's 2026-12-03 decision that top
receipts push the page instead of covering it, and the funds receipt session hold). The operator approved this
re-baseline on 2026-12-03; removing the regression instead would have meant cutting about 920 bytes from these chunks.

Not re-baselined, because they stay under their allowances:

- The total reads +6,393 (off) and +9,552 (on) over 3,729,161, so 448 bytes are left pairing on (main 4,487). That is
  under the 1,000 bytes the release precheck in `docs/agent-handbook.md` asks for, so a release from a tree with this
  change needs a total re-baseline or a cut first.
- The desktop runtime increment reads +9,635 and +9,618 over 202,683, so 365 bytes are left pairing off (main 1,318).
  That is above the 200 bytes the release precheck asks of budgets other than the total, but under the 1 kB at which
  `docs/agent-handbook.md` asks for a second reading with CI-style metadata.
- Static trade startup reads +3,079 and +4,081 over 1,686,176. Of the surfaces (pairing on), `trade-terminal-page`
  reads 131,814, 646 bytes below `main`; the others moved by −113 (`funding-history-panel`) to +77 (`staking`) bytes,
  and the budget check reported none of them over.

Limits:

- This is a byte measurement, not a browser timing; a later change still needs its own paired measurement.
- All three sides use one fixed identity that names the PR head; that is a label, not each tree's commit.
- The review-fix side is an uncommitted worktree measured before its commit; the commit that carries this change was
  not rebuilt with CI metadata, and no CI run of it exists yet. Local readings are macOS builds; CI builds on Linux.

### After merging `origin/main` `b0bee6123` (2026-12-03): total re-baseline

The branch was then merged with `origin/main` `b0bee6123` (27 commits after `119d6d792`), merge commit `d469a79e4`,
and built again in both pairing states with the pull-request job's environment (`SAIRN_BUILD_SHA` set to the merge
commit, `SAIRN_RELEASE_ID=ci-47022011235-1`, `NODE_ENV=production`, `NITRO_PRESET=node-server`, Node 22.15.0, no
fixed build time). Against the total baseline of that moment, 3,729,161, pairing off exited 0 and pairing on failed
the budget check on the total alone:

| Reading (gzip bytes) | Budget limit | Branch before the merge, off | Merged, off | Room, off | Branch before the merge, on | Merged, on | Room, on |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Total | 3,739,161 | 3,735,554 | 3,737,259 | 1,902 | 3,738,713 | 3,739,787 | **−626** |
| Static trade startup | 1,696,176 | 1,689,255 | 1,689,703 | 6,473 | 1,690,257 | 1,690,592 | 5,584 |
| Mobile runtime increment | 126,127 | 125,152 | 125,207 | 920 | 125,156 | 125,200 | 927 |
| Desktop runtime increment | 212,683 | 212,318 | 212,538 | 145 | 212,301 | 212,502 | 181 |

- Pairing on, the total reads +10,626 over 3,729,161 against an allowance of 10,000. The branch alone added +4,039
  over `119d6d792` (3,734,674); the merge added another +1,074 pairing on and +1,705 pairing off. `origin/main`
  `b0bee6123` was not built on its own, so its share is that difference, not a direct reading.
- The desktop runtime increment keeps 145 (off) and 181 (on) bytes, under the 200 the release precheck asks for.
- Of the surfaces (pairing on), `vaults-page` reads 31,602 and keeps 131 bytes of its allowance, 245 more than
  before the merge; `trade-terminal-page` reads 131,835 and the others moved by at most 22 bytes.
- The branch-before-merge columns use the fixed identity of the section above and the merged columns the
  pull-request identity, so the differences carry a few bytes of identity noise.

Change to the baselines: on 2026-12-03 the operator approved raising the total by +4,039 to 3,733,200
(`docs/work-memory/sessions/2026-12-03-pr67-review-fixes.md`). +4,039 is the branch's own pairing-on increment over
`119d6d792` in the table of the section above (pairing off measures +4,206). The allowance is unchanged, so the limit
is 3,743,200: the merged readings above keep 5,941 bytes pairing off and 3,413 pairing on, and pairing on is the 4,487
that `119d6d792` had less the 1,074 the merge added.

Confirmation builds with the new baseline in place, in the same environment, from `b1c87e4ce` (the merge plus one
commit that changes documents only) with the baseline change in the working tree. Both pairing states exited 0:

| Reading (gzip bytes) | Budget limit | Off | Room, off | On | Room, on |
| --- | ---: | ---: | ---: | ---: | ---: |
| Total | 3,743,200 | 3,737,445 | 5,755 | 3,740,078 | 3,122 |
| Static trade startup | 1,696,176 | 1,689,789 | 6,387 | 1,690,674 | 5,502 |
| Mobile runtime increment | 126,127 | 125,228 | 899 | 125,228 | 899 |
| Desktop runtime increment | 212,683 | 212,630 | 53 | 212,545 | 138 |

These builds and the merged builds above compile the same source; only the build identity differs: the commit hash
and, because the pull-request job fixes no build time, the time of the build, both compiled into the client
(`apps/terminal/vite.config.ts`). The readings still moved: the total by +186 (off) and +291 (on), static startup by
+86 and +82, the mobile runtime by +21 and +28 and the desktop runtime by +92 and +43. Of the 35 desktop runtime files
only 6 kept their file name between the two builds, and 21 (off) and 27 (on) changed size, by at most 21 bytes each:
a changed identity renames the chunk that holds it and, through the import paths, most chunks that reach it. This is
one pair of builds per pairing state, not a distribution, but it shows that a room of about 100 bytes on a runtime
budget, or about 300 on the total, is inside the difference between two builds of the same source.

Not re-baselined, by the operator's decision of the same day, and left to the release precheck:

- The desktop runtime increment: 53 and 138 bytes left in the confirmation builds, 145 and 181 in the merged builds.
  That is under the 200 bytes the precheck asks for and inside the variation above, so a pull-request build of this
  tree can fail on it without any source change.
- `vaults-page`: 31,596 pairing on in the confirmation build, 137 bytes under its limit of 31,733.

`origin/main` moved to `3660f232a` (PR #73, the API wallet approval fixes) while this was being checked, and was not
merged into the branch. Because a pull-request build checks out the merge result, the branch was merged with it in a
throwaway worktree (`git merge --no-commit`, never committed or pushed) and built the same way with the new baseline.
Both pairing states exited 0:

| Reading (gzip bytes) | Budget limit | Off | Room, off | On | Room, on |
| --- | ---: | ---: | ---: | ---: | ---: |
| Total | 3,743,200 | 3,738,523 | 4,677 | 3,741,141 | 2,059 |
| Static trade startup | 1,696,176 | 1,689,923 | 6,253 | 1,690,759 | 5,417 |
| Mobile runtime increment | 126,127 | 125,222 | 905 | 125,212 | 915 |
| Desktop runtime increment | 212,683 | 212,590 | 93 | 212,452 | 231 |

Pairing on, `api-wallet` reads 19,651 there, 316 bytes under its limit of 19,967 (18,600 before the trial merge), and
`vaults-page` 31,600. These are local macOS builds with the identity of `b1c87e4ce`, not CI readings: the
pull-request job compiles in the pushed head's hash, its own run number and its own build time.

## Protocol audit fixes re-baseline after merging main (2026-12-02)

The L3 gate before pushing the Hyperliquid protocol audit fixes stopped at the budget check
(`docs/work-memory/sessions/2026-12-02-l3-final-gate.md`). Local `main` was then merged with `origin/main` `bb03ffc2`
(PR #54 to #65, the quota batch re-baseline below included) in merge commit `619d07c9`, together with the TWAP conflict
resolution and its review follow-ups (`docs/work-memory/sessions/2026-12-02-origin-main-twap-merge.md`). Built from that
tree against the previous baselines, four readings were over their allowances:

- pairing off: total +10,337 (337 over), mobile runtime increment +10,531 (531 over), `trade-terminal-page` +4,013
  (13 over) and `vaults-page` +3,009 (9 over);
- pairing on: total +12,743 (2,743 over), mobile runtime increment +10,542 (542 over) and `vaults-page` +3,007 (7 over);
  `trade-terminal-page` read +4,000, at its allowance.

Paired protocol builds, run one after the other on the same machine in two clean detached worktrees outside the
repository: `main` `bb03ffc2` (`origin/main`; its client tree is the one of `08e473b2`, since no file under `apps/`,
`packages/`, `patches/`, `package.json` or `pnpm-lock.yaml` differs) and `77d81e68` (local `main`: the audit fixes,
the merge and its TWAP follow-ups). Both with Node 22.15.0, pnpm 10.21.0,
`pnpm install --frozen-lockfile --prefer-offline --ignore-scripts` (no dependency build script is allowed in this
workspace, so the flag only skips the root `prepare` hook), the chart library copied from the main checkout's installed
copy and checked with `node scripts/fetch-chart-library.mjs --check` (1,163 files match the manifest), no
`apps/terminal/.env.local` (only the tracked `.env.example`) and the same fixed identity, pairing off then pairing on,
with `.output`, `.nitro`, the Vite caches, the chunk-graph cache and `scripts/measure/out` removed before each build:

```bash
env SAIRN_BUILD_SHA=77d81e6834e9697d55538b45a40cccbaac37c66f \
  SAIRN_RELEASE_ID=p43-audit-fixes-rebaseline SAIRN_BUILD_TIME=2026-12-02T00:00:00.000Z \
  NODE_ENV=production NITRO_PRESET=node-server VITE_MOBILE_PAIRING_ENABLED=false \
  pnpm --filter @sairn/terminal build
pnpm --filter @sairn/terminal perf:startup
```

and the same with `VITE_MOBILE_PAIRING_ENABLED=true`. The `bb03ffc2` builds exited 0; the `77d81e68` builds stopped at
the budget check against the previous baselines, after the Vite build, the prerender and the cycle check. The chunk
counts come from that cycle check, the `client-root` closure from `perf:startup`, and every other reading from
`analyzeClientBundle`, the function the budget check uses, run on each build's output. The scripts, logs, analysis
output and a copy of each client asset directory are in the Git-ignored `.worklog/2026-12-02/l3-budget-rebaseline-bb03ffc2/`
of the main checkout.

| Metric | `bb03ffc2` off | `77d81e68` off | Change | `bb03ffc2` on | `77d81e68` on | Change |
|---|---:|---:|---:|---:|---:|---:|
| Client chunks (cycle check) | 466 | 468 | +2 | 467 | 469 | +2 |
| All client JS + CSS | 3,722,542 | 3,731,020 | +8,478 | 3,725,458 | 3,733,426 | +7,968 |
| Route preloads only (6 files, diagnostic) | 535,988 | 536,354 | +366 | 536,907 | 537,241 | +334 |
| Static trade startup (107 assets) | 1,690,485 | 1,693,781 | +3,296 | 1,691,492 | 1,694,776 | +3,284 |
| Mobile runtime increment (15 → 16 assets) | 121,754 | 123,253 | +1,499 | 121,754 | 123,264 | +1,510 |
| Desktop runtime increment (31 → 32 assets) | 209,604 | 211,254 | +1,650 | 209,578 | 211,180 | +1,602 |
| Mobile static + runtime | 1,812,239 | 1,817,034 | +4,795 | 1,813,246 | 1,818,040 | +4,794 |
| Desktop static + runtime | 1,900,089 | 1,905,035 | +4,946 | 1,901,070 | 1,905,956 | +4,886 |
| `client-root` JS static closure (37 chunks, `perf:startup`) | 1,314,074 | 1,315,933 | +1,859 | 1,314,997 | 1,316,844 | +1,847 |
| `trade-terminal-page` | 131,566 | 131,951 | +385 | 131,561 | 131,938 | +377 |
| `vaults-page` | 30,831 | 31,285 | +454 | 30,826 | 31,283 | +457 |
| `funding-history-panel` | 9,454 | 9,535 | +81 | 9,460 | 9,531 | +71 |

Every other surface moved by at most 22 bytes.

Where the growth is, from the pairing-off asset copies compared chunk by chunk with the content hashes removed and
gzipped with Node's `gzipSync` like the budget check (net +8,478: +10,369 and −1,891 across 270 changed names; pairing
on gives the same picture within 34 bytes per chunk):

- The message catalogs that load lazily, +1,968 across their 13 files (every interface language except English), for
  the new and changed messages of the fixes. A viewer loads one at startup and another only when switching language.
  The English catalog is bundled into `vendor-tanstack-router`, so its share is counted there.
- History pacing: the new `history-walk-pacer` chunk (+1,887) takes the place of `history-pagination` (−1,328), net
  +559 (`61428b31`, `d46e8b1f`).
- The new `funds-action-ledger` chunk (+1,025; `7e0b6611`, `d46e8b1f`). `funds-action-recovery-host.tsx`, a common
  module of both runtime profiles, imports it, so both profiles gain an asset; with the shared chunks named after the
  Privy funding store (+219), the toaster (+160) and the funds-action reconciliation (+106) it makes up the mobile
  increment (pairing on: 1,027, 222, 156 and 106 against +1,510).
- `client-root` (+573), the `use-account-abstraction-control` shared chunk (+569), `use-cctp-deposit` (+491),
  `vaults-page` (+454, the vault transfer reconciliation fixes), `trade-terminal-page` (+385), `vendor-tanstack-router`
  with the English catalog and `hl-react` (+366) and `use-history-csv-export` (−348).

Chunks are named after an entry module and hold others, so this attributes chunks, and the commits that changed their
sources, not individual functions. The quota batch section below gave its catalog growth as "in all 14 languages"; the
lazily loaded catalogs are 13 files, and that sentence now says so.

Change to the baselines, by the operator's decision of 2026-12-02 to re-baseline rather than cut bytes before the push.
Each is raised by the larger of its two increments, so that pairing state keeps the room `bb03ffc2` had and the other
keeps at least as much; the allowances are unchanged:

- The total is raised by +8,478 to 3,729,161. Pairing off keeps main's 8,141 bytes; pairing on has 5,735 (main 5,225).
- The mobile runtime increment is raised by +1,510 to 114,232. Pairing on keeps main's 968; pairing off has 979 (main
  968).
- `vaults-page` is raised by +457 to 28,733. Pairing on keeps main's 450; pairing off has 448 (main 445).
- `trade-terminal-page` is raised by +413 to 128,351: the measured +385, plus 28 bytes of room the operator asked for
  so that the protocol builds keep the 400 (off) and 413 (on) bytes the p43 decision below set, instead of main's 372
  and 377. The release configuration read 157 above the pairing-on protocol build before p43; if that holds, a release
  build keeps about 256, above the 200 the release precheck asks for.

Not re-baselined, because they stay under their allowances: static trade startup reads +7,605 (off) and +8,600 (on) over
1,686,176, so 1,400 bytes are left pairing on; the desktop runtime increment reads +8,571 and +8,497 over 202,683, so
1,429 are left pairing off.

The CI-equivalent builds of the commit that carries this change (CI metadata, pairing off and on, from the Lambda
bundles to the chart asset check) are recorded in `docs/work-memory/sessions/2026-12-02-origin-main-twap-merge.md`.

Limits:

- This is a byte measurement, not a browser timing. The raises are measured increments of these commits, except the
  28 bytes of `trade-terminal-page` room; a later change still needs its own paired measurement.
- Both protocol sides use one fixed identity that names the head commit; that is a label, not the base tree's commit.
- The release-room estimate for `trade-terminal-page` reuses the 157-byte gap measured before p43; no release
  configuration was built for this change.
- Local readings are macOS builds and CI builds on Linux with the same Node, pnpm and lockfile. No CI run of this change
  exists yet.

## Quota batch total re-baseline (2026-12-02)

Ten pull requests, [#54](https://github.com/haoyu8962-netizen/sairn/pull/54) to
[#63](https://github.com/haoyu8962-netizen/sairn/pull/63), each passed CI on its own branch. Built together, the
pairing-on client total read +10,272 over the 3,715,002 baseline against the 10,000-byte allowance, 272 bytes over; every
other reading passed. The operator chose on 2026-12-02 to merge them and re-baseline afterwards.

Paired protocol builds, run one after the other in two clean detached worktrees on the same machine: `main` `9a1b4e8e`
(before the ten merges) and `main` `08e473b2` (after them). Both with Node 22.15.0, pnpm 10.21.0,
`pnpm install --frozen-lockfile --prefer-offline`, the chart library copied from a local checkout, no
`apps/terminal/.env.local`, `NODE_ENV=production`, `NITRO_PRESET=node-server` and the same fixed identity
(`SAIRN_BUILD_SHA=08e473b20959394ea706b981df95952df6b2a119`, `SAIRN_RELEASE_ID=quota-batch-rebaseline`,
`SAIRN_BUILD_TIME=2026-12-02T00:00:00.000Z`), pairing off then pairing on, each followed by `perf:startup`. All steps
exited 0 except the pairing-on build of `08e473b2`, which stopped at the budget check as expected.

| Metric | `9a1b4e8e` off | `08e473b2` off | Change | `9a1b4e8e` on | `08e473b2` on | Change |
|---|---:|---:|---:|---:|---:|---:|
| Client chunks | 466 | 466 | 0 | 467 | 467 | 0 |
| All client JS + CSS | 3,717,131 | 3,722,832 | +5,701 | 3,719,571 | 3,725,252 | +5,681 |
| Static trade startup (107 assets) | 1,686,187 | 1,690,595 | +4,408 | 1,687,250 | 1,691,445 | +4,195 |
| Mobile runtime increment | 121,607 | 121,766 | +159 | 121,606 | 121,749 | +143 |
| Desktop runtime increment | 209,521 | 209,656 | +135 | 209,411 | 209,583 | +172 |
| `trade-terminal-page` | 131,559 | 131,566 | +7 | 131,531 | 131,550 | +19 |
| `token-selector-popup` | 16,246 | 16,222 | −24 | 16,244 | 16,216 | −28 |
| `vaults-page` | 30,913 | 30,832 | −81 | 30,911 | 30,827 | −84 |

A chunk-by-chunk comparison of the pairing-on asset directories (gzip level 9, so approximate) puts the increase in the
market search code moving into the new `market-selector` chunk (+2,264 against −2,086 in `search`), the TWAP
attribution and lock-wait logic in `use-pending-twap-store` (+2,104), the signing changes bundled into
`vendor-tanstack-router` (+1,681: offline click capture, builder fee coordination), the lazily loaded catalogs
(+1,157 across their 13 files: two builder fee messages; the English catalog is bundled into
`vendor-tanstack-router`) and `client-root` (+357).

Change to the baselines:

- The client total is raised by the measured pairing-on increase, +5,681, to 3,720,683; its allowance stays 10,000.
  `08e473b2` then has 5,431 bytes left with pairing on (the room `9a1b4e8e` had) and 7,851 with pairing off.
- The other baselines are unchanged: every other reading passed, `trade-terminal-page` keeps 372 (off) and 388 (on)
  bytes, above the 200 the release precheck asks for, and the mobile runtime increment keeps 956 (off) and 973 (on).

Limits:

- This is a byte measurement, not a browser timing.
- Both sides use one fixed identity that names the head commit; that is a label, not the base tree's commit. A release
  is built from the merge commit that carries this change, whose identity differs.

## Trade-page re-baseline for the first-order changes (2026-12-01)

[PR #51](https://github.com/haoyu8962-netizen/sairn/pull/51) (order-form drafts while disconnected, phone perp side
labels, the phone connect sheet order) failed both production builds in CI: `trade-terminal-page` read 132,065
(pairing off) and 132,062 (pairing on), +4,127 and +4,124 over the 127,938 baseline against the 4,000-byte allowance.
Every other budget passed.

Paired protocol builds, run one after the other in two clean detached worktrees on the same machine: `main` `9a1b4e8e`
and the PR head `b5ca0638`. Both with Node 22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile --prefer-offline`,
the chart library installed with `scripts/fetch-chart-library.mjs --from` a local copy, no `apps/terminal/.env.local`,
`NODE_ENV=production`, `NITRO_PRESET=node-server` and the same fixed identity
(`SAIRN_BUILD_SHA=b5ca0638ac8a16db66f44e4b7afdf9130a67f557`, `SAIRN_RELEASE_ID=pr51-first-order-rebaseline`,
`SAIRN_BUILD_TIME=2026-12-01T00:00:00.000Z`), pairing off then pairing on, each followed by `perf:startup`. Installs,
chart copies and the four `perf:startup` runs exited 0; the base builds exited 0 and the head builds stopped at this
budget only. The script and every log are in the Git-ignored `.worklog/2026-12-01/pr51-trade-page-rebaseline/` of the
branch worktree.

| Metric | `9a1b4e8e` off | `b5ca0638` off | Change | `9a1b4e8e` on | `b5ca0638` on | Change |
|---|---:|---:|---:|---:|---:|---:|
| Client chunks | 466 | 466 | 0 | 467 | 467 | 0 |
| All client JS + CSS | 3,716,968 | 3,717,504 | +536 | 3,719,848 | 3,720,910 | +1,062 |
| Static trade startup (107 assets) | 1,686,237 | 1,686,628 | +391 | 1,687,264 | 1,687,863 | +599 |
| Mobile runtime increment | 121,600 | 121,589 | −11 | 121,602 | 121,615 | +13 |
| Desktop runtime increment | 209,467 | 209,616 | +149 | 209,424 | 209,633 | +209 |
| `trade-terminal-page` | 131,542 | 132,072 | +530 | 131,527 | 132,049 | +522 |

The growth is the intended code: the draft-only validation path that runs while disconnected, the layout-aware perp
side labels with their phone message context, and the draft `fieldset` wrappers on both order forms. It cannot be
removed without removing the behaviour, so this is an intentional re-baseline rather than a regression.

Change to the baselines:

- `trade-terminal-page` is raised by +530 to 128,468; its allowance stays 4,000. Against the new baseline the protocol
  builds of `b5ca0638` have 396 (off) and 419 (on) bytes left, the same room `main` had before (396 off, 411 on).
- The other baselines are unchanged.

Limits:

- This is a byte measurement, not a browser timing.
- Both sides use one fixed identity that names the head commit; that is a label, not the base tree's commit. The CI
  build of the merge commit and a release precheck use other identities and settings (the p43 precheck read 157 above
  the protocol build).

Update (2026-12-02): `main` raised the same baseline by +413 to 128,351 for the protocol audit fixes before this pull
request merged. The paired builds of `main` `86daf20b` and the merged head `9d2a0653` (2026-12-02, logged in
`.worklog/2026-12-02/pr51-total-rebaseline/`) measure this pull request's own part again at +521 (off, 131,556 to
132,077) and +513 (on, 131,557 to 132,070), so the merge stacks +521 on `main`'s value: 128,872. The 2026-12-02
total-client re-baseline that this branch briefly carried was dropped when `main` re-baselined the total itself.

## Trade-page re-baseline before release p43 (2026-11-30)

The release precheck for p43 built `main` `9710733e` in the release worktree `sairn-release-p43-1130` with the release
settings: pairing on, the production `.env.local`, Node 22.15.0, pnpm 10.21.0 and release identity
`cloudfront-2026-11-30-p43`. The build stopped at the budget check, with 467 client chunks and no circular static
imports:

- `trade-terminal-page` read 131,687, +4,009 over its 127,678 baseline against the 4,000-byte allowance, 9 bytes over.

The other readings passed: total 3,719,890 (+4,888, 5,112 left), static trade startup 1,687,617 (+1,441), mobile
runtime increment 121,589 (+8,867, 1,133 left), desktop runtime increment 209,401 (+6,718), `token-selector-popup`
16,242 (479 left), `vaults-page` 30,910 (366 left). The Lambda package built.

Paired protocol builds, run one after the other in two clean detached worktrees on the same machine: `main` `21729a45`
(before [PR #46](https://github.com/haoyu8962-netizen/sairn/pull/46), the second visual batch of ADR 0060) and `main`
`9710733e` (after it and the record-only PR #47). Both with Node 22.15.0, pnpm 10.21.0,
`pnpm install --frozen-lockfile --prefer-offline`, the chart library installed with `scripts/fetch-chart-library.mjs
--from` a local copy, no `apps/terminal/.env.local`, `NODE_ENV=production`, `NITRO_PRESET=node-server` and the same
fixed identity (`SAIRN_BUILD_SHA=9710733ef1fac3f0d9b6063330a7d12d8966b9f0`,
`SAIRN_RELEASE_ID=visual-batch-2-rebaseline`, `SAIRN_BUILD_TIME=2026-11-30T00:00:00.000Z`), pairing off then pairing
on, each followed by `perf:startup`. All eight steps exited 0. The script, every log and a copy of each client asset
directory are in the Git-ignored `.worklog/2026-11-30/p43-trade-page-rebaseline/` of the branch worktree.

| Metric | `21729a45` off | `9710733e` off | Change | `21729a45` on | `9710733e` on | Change |
|---|---:|---:|---:|---:|---:|---:|
| Client chunks | 466 | 466 | 0 | 467 | 467 | 0 |
| All client JS + CSS | 3,716,913 | 3,716,657 | −256 | 3,719,895 | 3,719,811 | −84 |
| Static trade startup (107 assets) | 1,686,372 | 1,686,113 | −259 | 1,687,397 | 1,687,243 | −154 |
| Mobile runtime increment | 121,598 | 121,595 | −3 | 121,604 | 121,603 | −1 |
| Desktop runtime increment | 209,556 | 209,439 | −117 | 209,436 | 209,451 | +15 |
| `trade-terminal-page` | 131,552 | 131,538 | −14 | 131,530 | 131,530 | 0 |

PR #46 therefore did not grow `trade-terminal-page`; it shrank the total and the static startup (the Inter faces left
the stylesheet). The release precheck reads 157 bytes above the pairing-on protocol build of the same commit
(131,687 against 131,530), close to the 156 measured before p42 and the 139 before p40. Since the 2026-11-28 raise
`main` had kept less room than that (155 off, 179 on then; 140 off, 148 on now), so any release build of `main` was
going to stop here, whatever the next change was. The p42 section below names raising the allowance for this gap as an
operator decision; on 2026-11-30 the operator chose to re-baseline before p43 rather than cut bytes.

Change to the baselines:

- `trade-terminal-page` is raised by +260 to 127,938; its allowance stays 4,000. Against the new baseline the protocol
  builds of `9710733e` have 400 (off) and 408 (on) bytes left, and the p43 precheck build 251, above the 200 bytes the
  release precheck asks for with room for the build-identity spread of about 130 bytes recorded in the 2026-11-29
  section below.
- The other baselines are unchanged.

Limits:

- This is a byte measurement, not a browser timing, and the +260 is room, not a measured code change: a later change
  that grows the page still needs its own paired measurement.
- The 251 bytes are a reading of one precheck build of `9710733e`. The release itself is built from the merge commit
  that carries this change, whose identity differs.
- Both protocol sides use one fixed identity that names the head commit; that is a label, not the base tree's
  commit.

## Static trade startup re-baseline after the deep audit batch (2026-11-29)

[PR #35](https://github.com/haoyu8962-netizen/sairn/pull/35) (one pacer for the funding history window and the
history exports, deep audit item P1-01) failed its pairing-on production build: static trade startup read 1,687,661,
+10,020 over the 1,677,641 baseline against the 10,000-byte allowance, 20 bytes over. Its pairing-off build and every
other budget passed. The same workflow built six other pull requests against the same `main` `893cc6ff` that day
(CI metadata, pairing on, no `.env.local`):

| Pull request | Client change | Static trade startup over 1,677,641 |
| --- | --- | ---: |
| #40 | none (workflow files and a script test) | +9,817 |
| #37 | none found (a server-side handler) | +9,687 |
| #38 | order asset reservation parsing | +9,818 |
| #39 | one feedback reason in two hooks | +9,867 |
| #36 | two query options in the recovery host | +9,874 |
| #41 | one barrel re-export removed | +9,595 |
| #35 | the shared history pacer | +10,020 |

`main` itself had 183 bytes left, and two builds without a client change differ by 130. As before release p37 (below),
the room had become smaller than the spread between builds of unchanged code, so a pull request could fail on its
build identity alone. That is an attribution from seven CI readings, not a controlled experiment: no per-asset
comparison of these builds was made, and whether #37 leaves every client chunk unchanged was not checked.

Measured after #36 to #42 were merged, in an isolated worktree of `main` `ab46a905` without `.env.local`, with Node
22.15.0, pnpm 10.21.0 (`CI=true pnpm install --frozen-lockfile --prefer-offline`), the chart library copied from a
local copy, `NITRO_PRESET=node-server` and the fixed identity of the reproduction protocol
(`SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 SAIRN_RELEASE_ID=startup-guardrail-baseline
SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z NODE_ENV=production pnpm --filter @sairn/terminal build`), once per pairing
state, pairing on first, with `.output`, `.nitro` and the Vite and graph caches removed before each build. Both builds
ran the whole chain to the end against the previous baselines. `perf:startup` ran on the pairing-off build.

| Metric | pairing off (`VITE_MOBILE_PAIRING_ENABLED=false`) | pairing on (`=true`) |
| --- | ---: | ---: |
| Client chunks (cycle check) | 466 | 467 |
| All client JS + CSS | 3,716,734 | 3,719,896 |
| Route preloads only (6 files, diagnostic) | 534,218 | not read |
| Static trade startup (107 assets) | 1,686,176 | 1,687,331 |
| Mobile runtime increment (15 assets) | 121,603 | 121,609 |
| Desktop runtime increment (31 assets) | 209,398 | 209,422 |
| Mobile static + runtime (122 assets) | 1,807,779 | 1,808,940 |
| Desktop static + runtime (138 assets) | 1,895,574 | 1,896,753 |
| `client-root` JS static closure | 1,309,812 (37 chunks) | not read |
| `trade-terminal-page` | 131,537 | 131,530 |
| `vaults-page` | 30,913 | 30,913 |

The static trade startup baseline becomes the pairing-off build, 1,686,176 (+8,535), as the total did before releases
p32 and p37. That folds in what `main` had used under the allowance; the amount was not attributed to individual pull
requests. The pairing-on build sits +1,155 over the new baseline, so 8,845 bytes are left in that state. The allowance
stays 10,000.

The other baselines are unchanged, and only the metric that failed is re-baselined:

- The client total reads +1,732 pairing off and +4,894 pairing on (5,106 left). It had read +8,814 in #40's CI build;
  #41's CI build of the same `main` read 4,081 less, after the barrel stopped re-exporting `useDeposit`.
- The mobile runtime increment reads +8,881 and +8,887 (1,113 left) and the desktop runtime increment +6,715 and
  +6,739 (3,261 left).
- `trade-terminal-page` reads 131,537 and 131,530 against 127,678 plus 4,000: 141 and 148 bytes left, less than the
  release precheck's 200. `vaults-page` has 363 left. Growth on either needs a reduction or its own documented
  re-baseline; neither was changed here.

Not measured: PR #35's increment with a fixed identity (only the CI readings above, +203 over #40's build), the
pairing-on route preloads and `client-root` closure, and anything in a browser. After the change both pairing states
were built again with the same inputs and the new baseline; the readings are in the task record
(`docs/work-memory/sessions/2026-11-29-deep-audit-batch-1.md`).

## Traditional Chinese spot descriptions re-baseline (2026-11-28)

The Traditional Chinese interface now shows the project's reviewed spot asset descriptions
(`docs/spot-asset-information.md#traditional-chinese`). They are a new lazy chunk,
`spot-asset-descriptions-zh-tw`, which the asset information dialog fetches only for a Traditional Chinese viewer and
which no other locale downloads. `spot-asset-info.ts` gained a locale branch that imports that chunk, and the dialog
reads the locale once for the query key and the query function.

Paired builds, each run on its own, in two clean detached worktrees on the same machine: `main` `708b43aa2` and the
branch working tree applied on top of it (the task's diff and new files; every file under `apps/` is the same as in the commit, and afterwards only the baselines in `scripts/check-client-bundle-budget.mjs`, this document and the task record changed), both with
Node 22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile --prefer-offline`, the chart library installed from a local
copy with `scripts/fetch-chart-library.mjs --from`, no `apps/terminal/.env.local`, `NODE_ENV=production`,
`NITRO_PRESET=node-server` and the same fixed identity (`SAIRN_BUILD_SHA=708b43aa2bc8786ace6c9cf5a45d5373de1ae38d`,
`SAIRN_RELEASE_ID=zh-tw-spot-descriptions-rebaseline`, `SAIRN_BUILD_TIME=2026-11-28T00:00:00.000Z`), pairing off then
pairing on, followed by `perf:startup`. In both worktrees the installed `node_modules/.pnpm/lock.yaml` differs from
`pnpm-lock.yaml` by the same three lines (an optional `picomatch` peer of `fdir`). The build script, worktree states,
environment-file checks, build, budget and startup logs, the readings and a copy of each client asset directory are in
the Git-ignored `.worklog/2026-11-28/zh-tw-spot-asset-descriptions/bundle/` of the branch worktree.

| Metric | `main` off | Branch off | Change | `main` on | Branch on | Change |
|---|---:|---:|---:|---:|---:|---:|
| Client assets | 465 | 466 | +1 | 466 | 467 | +1 |
| All client JS + CSS | 3,706,571 | 3,718,863 | +12,292 | 3,709,304 | 3,722,044 | +12,740 |
| Route preloads only (6) | 534,075 | 534,081 | +6 | 535,065 | 535,075 | +10 |
| Static trade startup (105 assets) | 1,685,795 | 1,685,893 | +98 | 1,686,868 | 1,686,986 | +118 |
| Mobile runtime increment | 121,535 | 121,553 | +18 | 121,548 | 121,556 | +8 |
| Desktop runtime increment | 209,322 | 209,350 | +28 | 209,271 | 209,350 | +79 |
| `trade-terminal-page` | 131,469 | 131,506 | +37 | 131,445 | 131,499 | +54 |
| `spot-asset-descriptions-zh-tw` (new, lazy) | — | 12,327 | +12,327 | — | 12,327 | +12,327 |
| `spot-asset-descriptions.generated` | 20,649 | 20,649 | 0 | 20,649 | 20,649 | 0 |

The static closure and both runtime profiles keep their asset counts (105, 15, 31); the new chunk is reached only
through a dynamic import from `trade-terminal-page` (`client-chunk-graph.json`). Most other chunks moved by a few
bytes in either direction because a new chunk changes the hashed file names other chunks import, and that noise is
of the same size as the code change itself: two branch builds of the same code that differ only in two characters of
two descriptions measured +12,533 and +12,740 for the total and +47 and +54 for `trade-terminal-page` with pairing
on. The numbers above are from the final state. Two earlier branch builds are kept and not used here:
`bundle/superseded-ternary/` (with `await (isTraditional ? import(a) : import(b))`, which kept every export of both
description modules and added 136 bytes to `spot-asset-descriptions.generated`; importing each module in its own
branch with a destructuring `await import()` removed that) and `bundle/superseded-pre-wording/` (before the two
wording changes).

New baselines, each the current baseline plus the larger of the two increments, so the room stays at `main`'s:
the client total 3,702,262 → 3,715,002 (+12,740, room 2,958 with pairing on), `trade-terminal-page`
127,624 → 127,678 (+54, room 179 on and 172 off; `main` already kept less than the release precheck's 200: 179 on,
155 off). Static startup (room 655 with pairing on, 1,748 off), the mobile runtime increment (room 1,166 on, 1,169
off), the desktop runtime increment (room 3,333 in both states) and the other surfaces stay within their allowances
and keep their baselines. The final branch builds ran the whole `pnpm --filter @sairn/terminal build` chain to the
end in both pairing states (chunk-cycle check, budget, shell preloads, inline script hashes) against baselines 207
and 7 bytes lower than these.

## Order book size heading `trade-terminal-page` re-baseline (2026-11-27)

PR #23 (`claude/quizzical-darwin-c01302`) gives the desktop order book's size column heading its own message
(`Size` with the context `Order book column`, `docs/orderbook-layout.md`). Before that change
`TRADE_PANEL_LABELS.size` referenced `ORDERBOOK_LABELS.size`; now each label module defines its own descriptor. The
PR's first CI run (head `c719ee0c9`, before PR #21 and PR #22 reached `main`) exceeded the `trade-terminal-page`
allowance by 80 (pairing off) and 89 (pairing on) bytes over the baseline of that time, 125,655. After `main`
`7474813c3` (PR #22, the seven interface languages and their second re-baseline) was merged into the branch, local
builds exceed it by 31 and 38 bytes; every other surface passes.

Paired builds, each run on its own, in two clean detached worktrees on the same machine: `main` `7474813c3` and the
branch head `f81a5568a` (the merge commit), both with Node 22.15.0, pnpm 10.21.0,
`pnpm install --frozen-lockfile --prefer-offline`, the chart library installed from a local copy with
`scripts/fetch-chart-library.mjs --from`, no `apps/terminal/.env.local`, `NITRO_PRESET=node-server` and the same fixed
identity (`SAIRN_BUILD_SHA=f81a5568a6213c3926d54d93bbd33eb347e7b5d0`, `SAIRN_RELEASE_ID=orderbook-size-rebaseline`,
`SAIRN_BUILD_TIME=2026-11-27T00:00:00.000Z`). The build script, worktree state, environment-file check, versions,
every build log and a copy of each client asset directory were saved in the Git-ignored
`.worklog/2026-11-27/orderbook-size-rebaseline/` of the branch worktree.

| Metric | `main` off | Branch off | Change | `main` on | Branch on | Change |
|---|---:|---:|---:|---:|---:|---:|
| All client JS + CSS | 3,706,147 | 3,706,434 | +287 | 3,708,952 | 3,708,967 | +15 |
| Static trade startup | 1,685,001 | 1,685,089 | +88 | 1,686,020 | 1,686,123 | +103 |
| Mobile runtime increment | 121,960 | 121,966 | +6 | 121,968 | 121,959 | -9 |
| Desktop runtime increment | 209,713 | 209,719 | +6 | 209,705 | 209,677 | -28 |
| `trade-terminal-page` | 131,223 | 131,439 | +216 | 131,235 | 131,446 | +211 |

The client output (478 assets with pairing off, 479 with pairing on), the static closure and both runtime profiles
keep their asset counts (105, 15, 31), and every other route surface moved by 5 bytes or less. By chunk, compared with
Node's `gzipSync` with content hashes removed from file names and imports: `trade-terminal-page` +220 / +228 and
`fees` -195 / -193, the 13 non-English catalog chunks +18 together (one entry each), `vendor-tanstack-router` +62 with
pairing on only; no other chunk moved by 20 bytes, and all chunks together moved by +60 / +112. The two
`trade-terminal-page` and `fees` numbers are one object moving: `ORDERBOOK_LABELS` (17 message descriptors, 375 raw
bytes) used to sit in the shared `fees` chunk because `TRADE_PANEL_LABELS`, which lives there, referenced it; with
that reference gone, its remaining users are the phone book view (`mobile-book-view.tsx`, bundled in
`trade-terminal-page`) and the desktop order book (the `orderbook-panel` chunk, which already imports from
`trade-terminal-page`), so Rollup placed it in `trade-terminal-page`. Both `trade-terminal-page` and `fees` are in the
static trade closure, so the bytes a viewer downloads at startup do not change by more than the build variance. The differences between the checker's totals (+287 / +15) and the chunk sum come from the
content-hash file names that the checker's measurement includes.

Change to the baselines, allowance unchanged: `trade-terminal-page` raised by the larger increment, +216, from 127,408
to 127,624, so the room left stays at what `main` `7474813c3` has (185 bytes with pairing off, 173 with pairing on).
The total, static startup, both runtime increments and the other surfaces are unchanged; against them the branch's
pairing-on output reads total +6,705 (3,295 left), static startup +9,417 (583 left), mobile runtime +9,237 (763 left)
and desktop runtime +6,994 (3,006 left). Limits: the release configuration (production `.env.local`, pairing on) was not built,
and CI-identity builds can differ from these by a few dozen bytes.

## Search folding static-startup re-baseline (2026-11-27)

PR #24 (`claude/compassionate-dewdney-663750`) handles three pending items of the seven-languages review: market
trigger prices shown as the market order type, search matching that folds case and Latin accents (Turkish İ/ı
included) in the market search index and the Vault name filter, and the source digits of six Spanish and French
messages. Its CI build of `8f409af0`, before `main` moved, exceeded the static-startup allowance with pairing on by 38
bytes. After `main` `7474813c` (PR #22) was merged into the branch, the static startup was measured again.

Paired builds, each run on its own, in two clean detached worktrees on the same machine: `main` `7474813c3` and the
branch head `36e69cdc3` (the merge commit), both with Node 22.15.0, pnpm 10.21.0,
`pnpm install --frozen-lockfile --prefer-offline`, the chart library installed from the local copy, no
`apps/terminal/.env.local`, `NITRO_PRESET=node-server` and the same fixed identity
(`SAIRN_BUILD_SHA=36e69cdc31632aa90bf66cac463141ecc761853f`, `SAIRN_RELEASE_ID=pr24-search-fold-rebaseline`,
`SAIRN_BUILD_TIME=2026-11-27T00:00:00.000Z`). On both sides the installed `node_modules/.pnpm/lock.yaml` differs from
`pnpm-lock.yaml` by the same few lines of `fdir`/`picomatch` peer metadata. The state file, the build script, every
build log and a copy of each build's assets are in the Git-ignored `.worklog/2026-11-27/pr24-rebaseline/` of the
branch worktree.

| Metric | `main` off | Branch off | Change | `main` on | Branch on | Change |
|---|---:|---:|---:|---:|---:|---:|
| All client JS + CSS | 3,705,676 | 3,706,399 | +723 | 3,708,897 | 3,709,931 | +1,034 |
| Static trade startup | 1,684,910 | 1,685,769 | +859 | 1,686,070 | 1,687,005 | +935 |
| Mobile runtime increment | 121,949 | 121,545 | -404 | 121,961 | 121,566 | -395 |
| Desktop runtime increment | 209,719 | 209,381 | -338 | 209,739 | 209,377 | -362 |
| `trade-terminal-page` | 131,246 | 131,245 | -1 | 131,241 | 131,238 | -3 |
| `vaults-page` | 30,877 | 30,871 | -6 | 30,882 | 30,889 | +7 |

The static closure and both runtime profiles keep their asset counts (105, 15, 31). By chunk, compared with Node's
`gzipSync` with content hashes removed: `vendor-tanstack-router` +767 with pairing on (+669 off) and the lazy `search`
chunk -413 (-414 off); no other chunk changed by 20 bytes or more, and the remaining +680 with pairing on is spread
over 274 chunks, none by more than 11 bytes. The Vault filter
(`components/vaults/domain/vaults.ts`) now imports `foldSearchText` from `lib/search/utils.ts`. Application modules
have no manual chunk rule, and once that module was shared by the search chunk and the Vault pages, Rollup placed it in
the startup chunk `vendor-tanstack-router`: the whole module, with `normalize`, `tokenize`, the character masks and
`levenshtein`, not only the fold. The `search` chunk belongs to both runtime profiles, which is why they shrank.

Change to the baselines, allowances unchanged: static trade startup raised by the larger increment, +935, from
1,676,706 to 1,677,641. The total (branch pairing on +7,669 against 3,702,262), both runtime increments and every
named surface stay as they are.

Against the new baseline the branch's pairing-on output reads static startup +9,364 (636 left), the same as `main`
`7474813c3` reads against its own baseline with this identity. For comparison, CI's pairing-on build of #22's head
`739f20ca` (the tree `main` `7474813c` merged) read static startup 1,686,224, 154 bytes above the local `main` build
here, and total 3,709,358 (+461), so CI should read the branch at about +9,518. Not done: moving `foldSearchText` into a
module of its own, which would probably keep the fuzzy-match helpers in the lazy chunk; it was neither built nor
measured. The release configuration (production `.env.local`, pairing on) was not built.

## Multi-model UI review fixes re-baseline (2026-11-27)

PR #21 (`claude/multi-agent-ui-review-phase-1`, head `7d92841d`) carries the fixes of a multi-model UI and UX
review: about 280 files across the terminal, the shared `@sairn/ui` primitives, the website and the seven
catalogs. The task record is `docs/work-memory/sessions/2026-11-27-multi-agent-ui-review-phase-1.md`. Its CI builds
failed the total, static-startup, mobile-runtime, `trade-terminal-page`, `token-selector-popup` and `vaults-page`
budgets in both pairing states. The local verification of the branch had not run the terminal build, so the failure
first showed in CI. The operator approved a re-baseline on 2026-11-27 instead of cutting the fixes.

Paired builds in two worktrees on the same machine: `main` `ce3259b6` and the PR head `7d92841d`. Each had no
tracked changes when it built; the logs do not list untracked files. Both used
Node 22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile --prefer-offline`, no `apps/terminal/.env.local` (only
the tracked `.env.example`), `NITRO_PRESET=node-server` and one fixed identity:
`SAIRN_BUILD_SHA=7d92841da1efedf35ec36135672e0b3bc107c424`, `SAIRN_RELEASE_ID=ui-review-rebaseline`,
`SAIRN_BUILD_TIME=2026-11-27T00:00:00.000Z`. Each worktree built pairing off, then pairing on; the two worktrees
built at the same time. The build script, worktree state, environment-file check, versions, every build log and the
readings were saved when the builds ran, in the Git-ignored `.worklog/2026-11-27/ui-review-rebaseline/`.

| Metric | `main` off | PR off | Change | `main` on | PR on | Change |
|---|---:|---:|---:|---:|---:|---:|
| All client JS + CSS | 3,408,580 | 3,429,781 | +21,201 | 3,411,557 | 3,432,877 | +21,320 |
| Static trade startup | 1,675,257 | 1,683,183 | +7,926 | 1,676,322 | 1,684,429 | +8,107 |
| Route preloads only (diagnostic) | 531,014 | 531,882 | +868 | 531,982 | 532,996 | +1,014 |
| Mobile runtime increment | 120,366 | 121,966 | +1,600 | 120,353 | 121,976 | +1,623 |
| Desktop runtime increment | 207,512 | 209,742 | +2,230 | 207,446 | 209,755 | +2,309 |
| `trade-terminal-page` | 129,404 | 131,137 | +1,733 | 129,392 | 131,145 | +1,753 |
| `token-selector-popup` | 15,424 | 16,271 | +847 | 15,409 | 16,275 | +866 |
| `vaults-page` | 30,487 | 30,883 | +396 | 30,490 | 30,884 | +394 |
| Mobile static + runtime | 1,795,623 | 1,805,149 | +9,526 | 1,796,675 | 1,806,405 | +9,730 |
| Desktop static + runtime | 1,882,769 | 1,892,925 | +10,156 | 1,883,768 | 1,894,184 | +10,416 |

Asset counts:

- The client output grows by two assets: 456 to 458 with pairing off, 457 to 459 with pairing on.
- The static closure grows by two assets, 103 to 105.
- The runtime profiles keep 15 (mobile) and 31 (desktop).

By chunk, compared with Node's `gzipSync` on the pairing-on outputs with content hashes removed (264 of 439 chunk
names changed; the 40 largest changes account for +20,861 of the +21,320):

- **Static startup.**
  - The TWAP sub-tab implementation, the account tabs' TWAP views and the phone second row are in the shared
    `use-account-abstraction-control` chunk (+1,847).
  - The TWAP trigger-direction and invalid-price submit guards are in `trade-terminal-page` (+1,753).
  - `vendor-tanstack-router` changed by +1,014 net. It holds the statically imported English catalog, which carries
    this batch's new messages.
  - The stylesheet adds +644 and `twap-details` +587. `use-lingering-value` became `use-hip3-disclaimer-store`
    with the same four modules (net +4).
  - The new `selector-quote` chunk (+1,803) is described in the next paragraph.
- **Mobile runtime.** `token-selector-popup` +866, the command search +496 (it now holds the selector's catalog
  display state) and the toaster stylesheet +217. The other chunks add +44.
- **Outside both profiles.**
  - The lazy Bridge tab adds +2,845.
  - The six non-English catalogs add +2,794 together. A viewer loads at most one at startup, and another one only
    when switching language.
  - Earn, the leaderboard and the referrals page add a few hundred bytes each.

No third-party module was added to the static, mobile-runtime or desktop-runtime sets.

One application module moved into static startup. `domain/market/selector-quote.ts` sat in `token-selector-popup`
on `main`. It now loads with the first screen because the favourites strip calls `getMarketSelectorChange` from it.
Its new `selector-quote` chunk therefore also carries `getMarketSelectorQuote`, which only the selector rows use.
Part of the chunk's 1,803 bytes (`orderbook.ts`, `trades.ts`) was already in the static closure on `main`. Splitting
`getMarketSelectorChange` into its own module would keep the popup-only formatting out of startup; this change does
not do that.

Changes to the baselines, with allowances unchanged. Each is raised by the larger of its two measured increments, so
the room left equals `main`'s in the pairing state that measured that increment. The other state keeps the
difference between the two increments on top.

| Budget | Raise | New baseline | Room after (off / on) | `main`'s room (off / on) |
|---|---:|---:|---:|---:|
| All client JS + CSS | +21,320 | 3,425,559 | 5,778 / 2,682 | 5,659 / 2,682 |
| Static trade startup | +8,107 | 1,674,829 | 1,646 / 400 | 1,465 / 400 |
| Mobile runtime increment | +1,623 | 112,722 | 756 / 746 | 733 / 746 |
| `trade-terminal-page` | +1,753 | 127,408 | 271 / 263 | 251 / 263 |
| `token-selector-popup` | +866 | 15,221 | 450 / 446 | 431 / 446 |
| `vaults-page` | +396 | 28,276 | 393 / 392 | 393 / 390 |

Notes on the raises:

- Before its raise, `vaults-page` was over its old limit of 30,880 by 3 bytes with pairing off and 4 with pairing
  on.
- Unchanged: the desktop runtime increment, which keeps 2,941 bytes off and 2,928 on, and the other surfaces, which
  each keep at least 707.

Verification of the new baselines:

- The checker, run with them on the PR's pairing-on output, passes: total +7,318, static startup +9,600, mobile
  runtime +9,254.
- The pairing-off output was not kept. From the logged readings it would keep 5,778 for the total, 1,646 for static
  startup and 756 for the mobile runtime.

Limits:

- **Release precheck.** It asks for 1,000 bytes of total room and 200 for every other budget.
  - In these protocol builds, the total keeps 2,682 with pairing on, and the lowest other room is
    `trade-terminal-page` with 263 pairing on.
  - Static startup with pairing on keeps 400 bytes in this protocol build. Past release builds of identical code
    have read up to about 150 bytes more than protocol builds (agent handbook §8), but that is history, not a
    measurement of this release configuration. The release precheck has to measure it before relying on this
    room.
- **Release configuration.** The production `.env.local` with pairing on was not built.
- **CI comparison.** The failing CI run of `03c1b526` read 131,155 for `trade-terminal-page` with pairing off and
  131,148 with pairing on. With pairing on, its total and mobile runtime are 224 and 182 bytes below this protocol's
  readings for `7d92841d`. The two are different commits, so these figures do not isolate the effect of the build
  identity.

## Seven interface languages total and static-startup re-baseline (2026-11-27)

Branch `claude/terminal-i18n-orchestration-587e12` adds seven interface languages (Korean, Traditional Chinese,
Vietnamese, Turkish, Russian, Brazilian Portuguese, Indonesian) plus the language-aware startup font wait of ADR 0059.
It was measured twice: first against `main` `ce3259b6`, then, after `main` `4548175e` (PR #21, the multi-model UI
review fixes and their own re-baseline) was merged into the branch, against that `main`. The second measurement sets
the baselines; the first is kept below as history.

### Second measurement, against `main` `4548175e`

After the merge the branch exceeded the total allowance by 920 bytes with pairing on (+10,920 over the first raise);
every other surface passed. Paired builds, each run on its own, in two clean detached worktrees on the same machine:
`main` `4548175ea` and the branch head `c363643b1` (the merge commit), both with Node 22.15.0, pnpm 10.21.0,
`pnpm install --frozen-lockfile --prefer-offline`, the chart library installed from the local copy, no
`apps/terminal/.env.local`, `NITRO_PRESET=node-server` and the same fixed identity
(`SAIRN_BUILD_SHA=c363643b10910bba5d85364843a2c25df4fa4ff8`, `SAIRN_RELEASE_ID=i18n-languages-rebaseline-2`,
`SAIRN_BUILD_TIME=2026-11-27T00:00:00.000Z`). The worktree state, environment-file check, versions, the build script
and every build log were saved in the Git-ignored `.worklog/2026-11-27/i18n-languages-rebaseline-2/` of the branch
worktree.

| Metric | `main` off | Branch off | Change | `main` on | Branch on | Change |
|---|---:|---:|---:|---:|---:|---:|
| All client JS + CSS | 3,430,258 | 3,706,213 | +275,955 | 3,433,046 | 3,709,749 | +276,703 |
| Static trade startup | 1,683,374 | 1,685,015 | +1,641 | 1,684,418 | 1,686,295 | +1,877 |
| Mobile runtime increment | 121,966 | 121,959 | -7 | 121,965 | 121,971 | +6 |
| Desktop runtime increment | 209,754 | 209,703 | -51 | 209,749 | 209,782 | +33 |
| `trade-terminal-page` | 131,148 | 131,236 | +88 | 131,149 | 131,236 | +87 |
| `api-wallet` | 18,668 | 18,667 | -1 | 18,550 | 18,553 | +3 |

The static closure and both runtime profiles keep their asset counts (105, 15, 31). By chunk, compared with Node's
`gzipSync` on the pairing-on outputs with content hashes removed: the locale catalog chunks `messages-*` +274,483 (the
seven new catalogs, 34-48 kB gzip each; a viewer downloads only the active one) and `vendor-tanstack-router` +1,403
(the locale list, `?lang=` parsing, the startup font samples and the language-menu warm-up); no other chunk moved by
200 bytes or more. The catalogs grew by 3,130 more than in the first measurement, which matches the 25 messages PR #21
added being translated in the seven new catalogs.

Change to the baselines, allowances unchanged, each by the larger of the two measured increments over `main`
`4548175e`'s baselines, so the room left stays at what that `main` has:

- all client JS + CSS: `main`'s 3,425,559 raised by +276,703 to 3,702,262 (the branch had first raised it to 3,698,829);
- static trade startup: `main`'s 1,674,829 raised by +1,877 to 1,676,706 (first raise: 1,676,769);
- the mobile and desktop runtime increments, `trade-terminal-page` (127,408), `api-wallet` and the other surfaces are
  unchanged.

Against the new baselines, with the checker run again on the branch's pairing-on output, the branch reads total +7,487
(2,513 left) and static startup +9,589 (411 left), the same as `main` `4548175e` reads against its own baselines, and
mobile runtime +9,249 (751 left). Limits: the release configuration (production `.env.local`, pairing on) was not
built, CI-identity builds can differ from these by a few dozen bytes, and the total grows by about 39 kB gzip with each
further interface language.

### First measurement, against `main` `ce3259b6` (superseded)

On top of `main` `ce3259b6` the branch's builds exceeded the total allowance by 267,450 (pairing off) and 270,157
(pairing on) bytes and the static-startup allowance with pairing on. Paired builds as above, with `main` `ce3259b68`
and the branch head `020469061` and the identity `SAIRN_BUILD_SHA=020469061278845e627c760e02cdb3999648efcd`,
`SAIRN_RELEASE_ID=i18n-languages-rebaseline`; logs in `.worklog/2026-11-27/i18n-languages-rebaseline/`.

| Metric | `main` off | Branch off | Change | `main` on | Branch on | Change |
|---|---:|---:|---:|---:|---:|---:|
| All client JS + CSS | 3,408,540 | 3,681,689 | +273,149 | 3,411,126 | 3,684,396 | +273,270 |
| Static trade startup | 1,675,195 | 1,677,135 | +1,940 | 1,676,286 | 1,678,054 | +1,768 |
| Mobile runtime increment | 120,365 | 120,363 | -2 | 120,348 | 120,353 | +5 |
| Desktop runtime increment | 207,485 | 207,490 | +5 | 207,383 | 207,454 | +71 |
| `trade-terminal-page` | 129,404 | 129,505 | +101 | 129,401 | 129,501 | +100 |
| `api-wallet` | 18,631 | 18,632 | +1 | 18,515 | 18,517 | +2 |

The static closure and both runtime profiles kept their asset counts (103, 15, 31). By chunk, compared with Node's
`gzipSync` on the pairing-on outputs with content hashes removed: the locale catalog chunks `messages-*` +271,353 (13
non-English catalogs instead of 6; English is bundled) and `vendor-router` +1,469; every other chunk moved by less than
300 bytes. That measurement raised the total by +273,270 to 3,677,509 and static startup by +1,940 to 1,668,662 over
`ce3259b6`'s baselines; PR #21 then raised `main`'s own baselines, and the merge combined both raises, which the second
measurement replaces.

## Signer session guard total and static-startup re-baseline (2026-11-23)

PR 2 (`claude/signer-session-guard`, head `2d30f86d`, `main` `fa82e486` merged in) checks the wallet session before
signing and sending (ADR 0058): session generations and their retirement reasons in hl-react, a guarded EIP-1193
provider for every request a deposit makes, one wait after the deposit permit, the forwarding ledger and the deposit
dialog's per-click session attempt. Its builds exceeded the static-startup budget in both pairing states and the total
budget with pairing on.

Paired builds, each run on its own, in two clean worktrees on the same machine: `main` `fa82e486` in a fresh worktree
and the PR head in its own worktree, both with Node 22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile
--prefer-offline`, no `apps/terminal/.env.local`, `NITRO_PRESET=node-server` and the same fixed identity
(`SAIRN_BUILD_SHA=2d30f86de1ff292e3eae7d9d10c2aa325df80454`, `SAIRN_RELEASE_ID=signer-session-rebaseline`,
`SAIRN_BUILD_TIME=2026-11-23T00:00:00.000Z`). The worktree state, environment-file check, versions, the build script
and every build log were saved when the builds ran, in the Git-ignored `.worklog/2026-11-23/signer-session-rebaseline/`.

| Metric | `main` off | PR off | Change | `main` on | PR on | Change |
|---|---:|---:|---:|---:|---:|---:|
| All client JS + CSS | 3,405,604 | 3,407,642 | +2,038 | 3,408,394 | 3,410,986 | +2,592 |
| Static trade startup | 1,673,045 | 1,674,674 | +1,629 | 1,674,183 | 1,675,936 | +1,753 |
| Mobile runtime increment | 120,357 | 120,354 | -3 | 120,343 | 120,357 | +14 |
| Desktop runtime increment | 207,193 | 207,180 | -13 | 207,080 | 207,158 | +78 |
| `trade-terminal-page` | 128,901 | 128,905 | +4 | 128,884 | 128,902 | +18 |
| `api-wallet` | 18,742 | 18,744 | +2 | 18,619 | 18,620 | +1 |

The static closure and both runtime profiles keep their asset counts (103, 15, 31). By chunk, compared with Node's
`gzipSync` on the pairing-on outputs with content hashes removed: `vendor-router` +856 (the hl-react session
generations, the request scheduler and the session provider, which load at startup), the shared chunk that holds
`useDeposit` (`use-cctp-deposit-fee`) +792 (the deposit session guard, the guarded provider and the forwarding ledger;
the automatic email-wallet deposit host loads it at startup) and the lazy `deposit-modal` chunk +652 (the per-click
session attempt); every other chunk moved by less than 40 bytes.

Change to the baselines, allowances unchanged, each by the larger of the two measured increments so the room left
stays at what `main` has:

- all client JS + CSS raised by +2,592 to 3,402,441 (before the raise pairing on exceeded the allowance by 1,137);
- static trade startup raised by +1,753 to 1,666,091 (before the raise pairing off exceeded it by 336 and pairing on
  by 1,598); pairing on now keeps 155 bytes, as `main` `fa82e486` keeps 155;
- the mobile and desktop runtime increments, `trade-terminal-page`, `api-wallet` and the other surfaces are
  unchanged.

Against the new baselines, with the checker run again on the same pairing-on output, the PR reads total +8,545
(1,455 left), static startup +9,845 (155 left) and mobile runtime +9,258 (742 left); the pairing-off build reads
total +5,201 (4,799 left), static startup +8,583 (1,417 left) and mobile runtime +9,255 (745 left), from the logged
numbers (its output was not kept, and the checker is not part of the build). Limits: static trade startup with pairing
on keeps 155 bytes, under the release precheck's 200, as on `main` after PR #17, so a release preflight is likely to
stop on this surface; that needs a real cut or an operator decision on the allowance. The release configuration
(production `.env.local`, pairing on) was not built, and CI-identity builds can differ from these by a few dozen bytes.

## Funds session presentation total, static-startup and mobile-runtime re-baseline (2026-11-23)

PR #17 (`claude/funds-session-and-api-wallet-quiet`, head `fce35f78`) keeps funds dialogs and their outcomes across a
resolving wallet session, keeps send retry drafts per owner and gives the API wallet list its passive states. Its CI
builds failed the total and static-startup budgets: `main` itself had already used most of both allowances (static
trade startup was 90 bytes from the limit with pairing on).

Paired builds, each run on its own, in two clean worktrees on the same machine: `main` `f0f789bc` in a fresh worktree
and the PR head in its own worktree, both with Node 22.15.0, pnpm 10.21.0, `pnpm install --frozen-lockfile
--prefer-offline`, no `apps/terminal/.env.local`, `NITRO_PRESET=node-server` and the same fixed identity
(`SAIRN_BUILD_SHA=fce35f78ab56455f504f9557e4b6f515d585b90d`, `SAIRN_RELEASE_ID=funds-session-rebaseline`,
`SAIRN_BUILD_TIME=2026-11-23T00:00:00.000Z`). The worktree state, environment-file check, versions and every build log
were saved when the builds ran, in the Git-ignored `.worklog/2026-11-23/funds-session-rebaseline/`.

| Metric | `main` off | PR off | Change | `main` on | PR on | Change |
|---|---:|---:|---:|---:|---:|---:|
| All client JS + CSS | 3,400,743 | 3,405,263 | +4,520 | 3,403,996 | 3,408,473 | +4,477 |
| Static trade startup | 1,671,602 | 1,673,007 | +1,405 | 1,672,843 | 1,674,182 | +1,339 |
| Mobile runtime increment | 119,834 | 120,353 | +519 | 119,850 | 120,357 | +507 |
| Desktop runtime increment | 205,946 | 207,146 | +1,200 | 205,909 | 207,183 | +1,274 |
| `trade-terminal-page` | 128,845 | 128,895 | +50 | 128,846 | 128,902 | +56 |
| `api-wallet` | 18,431 | 18,745 | +314 | 18,313 | 18,619 | +306 |

The static closure gained two assets (101 to 103) and the desktop runtime one (30 to 31): the funds-session hold, the
held identities and live session tokens of the funds dialogs, which the global modals host loads at startup. The
other surfaces moved by less than 40 bytes.

Change to the baselines, allowances unchanged, each by the larger of the two measured increments so the room left
stays at what `main` had:

- all client JS + CSS raised by +4,520 to 3,399,849 (before the raise pairing on exceeded the allowance by 3,144);
- static trade startup raised by +1,405 to 1,664,338 (before the raise pairing off exceeded it by 74 and pairing on by
  1,249); pairing on now keeps 156 bytes, as `main` kept 90;
- mobile runtime increment raised by +519 to 111,099 (it passed without the raise with 223 bytes left pairing on; the
  raise keeps `main`'s 730);
- the desktop runtime increment, `trade-terminal-page`, `api-wallet` and the other surfaces are unchanged (each keeps
  more than 240 bytes).

Against the new baselines the pairing-on PR build reads total +8,624 (1,376 left), static startup +9,844 (156 left)
and mobile runtime +9,258 (742 left). Limits: static trade startup with pairing on keeps 156 bytes, under the release
precheck's 200, so a release preflight is likely to stop on this surface; that needs a real cut or an operator
decision on the allowance. The release configuration (production `.env.local`, pairing on) was not built. CI-identity
builds of the PR read 21 bytes less static startup pairing on than this protocol build. A confirming pairing-off
build of the PR after the change, same identity, read the same bytes and passed every budget: total +5,414
(4,586 left), static startup +8,669 (1,331 left), mobile runtime +9,254 (746 left).

## UI compliance fixes re-baseline (2026-11-20)

PR #15 (`claude/ui-compliance-fixes` `500e9b1f`: order-form validators that take an explicit translator, funds-entry
presentation on the account panel, positions toolbar, top bar and Portfolio, phone history market names, trade-history
phone cards, the trades panel's per-market first-snapshot state and three contract tests) exceeded the
`trade-terminal-page` allowance in both configurations and static trade startup with pairing on. Measured with the
fixed identity of the reproduction protocol, Node 22.15.0, pnpm 10.21.0, no `.env.local` and no `NITRO_PRESET`; the
base is `main` `ba78481a` (built in a worktree whose only change was the website snapshot), the head is the PR branch;
451 client chunks pairing off and 452 on. The two worktrees were built at the same time, one configuration at a time.

| Surface | Pairing off main | Pairing off PR | Pairing on main | Pairing on PR |
|---|---:|---:|---:|---:|
| Static trade startup | 1,671,597 | 1,672,121 (+524) | 1,672,816 | 1,673,266 (+450) |
| Total client gzip | 3,400,413 | 3,401,914 (+1,501) | 3,404,273 | 3,404,897 (+624) |
| `trade-terminal-page` | 128,849 | 129,334 (+485) | 128,861 | 129,354 (+493) |

Each baseline was raised by the larger of its two increments: static startup +524 (to 1,663,457), total +1,501 (to
3,396,830), `trade-terminal-page` +493 (to 125,637). After the raise pairing on keeps 191 bytes of static startup
(main itself keeps 117 there) and 283 of `trade-terminal-page`; pairing off keeps 1,336 and 303. Per chunk, pairing
off: `trade-terminal-page` +485, `portfolio` +154, `positions-panel` +153, `account-panel` +150,
`use-account-abstraction-control` +113, the English catalog +91, the stylesheet −144. The CI builds of the PR read
4,209 and 10,356 for the two exceeded surfaces with pairing on, within about 25 bytes of these local readings. The
release configuration was not built; static startup with pairing on stays under the 200-byte margin the release
preflight asks for, as it already did on `main`.

### Measured again after merging `main` (2026-11-23)

By the time PR #15 was ready to merge, `main` had raised the same baselines for PR #17 and PR #18, so the increments
above, measured against `ba78481a`, no longer applied. `main` `ebdc7413` was merged into the branch and the pair was
built again: base a clean detached worktree of `ebdc7413`, head the branch with the merge resolved but not yet
committed; Node 22.15.0, pnpm 10.21.0, no `.env.local`, `NITRO_PRESET=node-server`, one fixed build identity for all
four builds, each build run on its own. Logs and state files are in the Git-ignored
`.worklog/2026-11-23/pr15-merge-rebaseline/`.

| Surface | Pairing off main | Pairing off PR | Pairing on main | Pairing on PR |
|---|---:|---:|---:|---:|
| Static trade startup | 1,674,677 | 1,675,271 (+594) | 1,675,817 | 1,676,448 (+631) |
| Total client gzip | 3,407,421 | 3,409,015 (+1,594) | 3,410,356 | 3,412,154 (+1,798) |
| `trade-terminal-page` | 128,895 | 129,406 (+511) | 128,901 | 129,402 (+501) |
| Mobile runtime startup | 120,346 | 120,355 (+9) | 120,342 | 120,365 (+23) |
| Desktop runtime startup | 207,121 | 207,485 (+364) | 207,132 | 207,494 (+362) |

The three baselines PR #15 had raised were set to `main`'s values plus the larger increment, replacing the earlier
raises: static startup 1,666,091 + 631 = 1,666,722, total 3,402,441 + 1,798 = 3,404,239, `trade-terminal-page`
125,144 + 511 = 125,655. In its tighter configuration each of the three keeps the room `main` itself has: 274 bytes
of static startup and 2,085 of the total with pairing on, 249 of `trade-terminal-page` with pairing off. In the other
configuration they keep 37, 204 and 10 bytes more than `main` does there. The runtime increments are within
their allowances and were not raised; mobile runtime keeps 734 bytes with pairing on, against `main`'s 757. Every
other named surface differs from `main` by at most 60 bytes. The release configuration was not built.

## Fix integration third review round re-baseline (2026-11-20)

The third review round (deposit dialog terminal states, the tracking notifier keeping an outcome until the user
dismisses it, storage clean-up and the `aliases` temporary file) grew static trade startup again. Measured on the
same machine and configuration as the two sections below, each build run on its own:

| Surface | Pairing off before | Pairing off after | Pairing on before | Pairing on after |
|---|---:|---:|---:|---:|
| Static trade startup | 1,671,321 | 1,671,517 (+196) | 1,672,459 | 1,672,795 (+336) |
| Total client gzip | 3,399,755 | 3,400,404 (+649) | 3,403,213 | 3,403,964 (+751) |
| `trade-terminal-page` | 128,858 | 128,841 | 128,856 | 128,844 |

Only the static-startup baseline was raised, by the pairing-on increment (+336, to 1,662,933): the pairing-off
increment (+196) would have left the pairing-on build 2 bytes over the allowance. After the raise pairing on keeps
138 bytes and pairing off 1,416. The growth is the notifier and the tracking hook, which are page-level and load at
startup; nothing new was pulled in by a static import. The release configuration was not built; with 138 bytes left a
release preflight is likely to stop on this surface, which needs either a real cut of at least 162 bytes or an
operator decision on the allowance.

## Fix integration second review round re-baseline (2026-11-20)

The second review round of the same integration (uncommitted on `codex/integration` `e6790a3f`: deposit recovery
that scans the authorization logs for a replacing transaction, keeps its consumer hash under a side key and settles
an unfindable consumer as status unknown; trading-protection fallbacks when storage refuses a write; favourites
merging; phone history tabs, position card, liquidation, CSV and `useExchange` fixes) exceeded the static-startup
allowance again.

Same setup as the section below (fixed identity, Node 22.15.0, pnpm 10.21.0, no `.env.local`,
`NITRO_PRESET=node-server`), each build alone. The base is the first round's integration reading recorded below; the
head is the working tree after the second round, 451 client chunks pairing off and 452 on. A copy of the head tree
built in the `main` worktree read the same bytes in both configurations, so the two worktrees measure alike.

| Metric | First round | Second round | Change | Room left after this change |
| --- | ---: | ---: | ---: | ---: |
| All client JS + CSS | 3,397,254 | 3,399,732 | +2,478 | 5,597 |
| Static trade startup | 1,669,606 | 1,671,303 | +1,697 | 1,294 |
| Mobile runtime increment | 119,581 | 119,675 | +94 | 905 |
| Desktop runtime increment | 205,375 | 205,696 | +321 | 6,987 |
| `trade-terminal-page` | 128,819 | 128,852 | +33 | 292 |
| `vaults-page` | 30,497 | 30,499 | +2 | 381 |
| `token-selector-popup` | 15,343 | 15,366 | +23 | 489 |

The other surfaces moved by 1 to 26 bytes.

Static-startup growth by chunk:

- `cctp-deposit-tracking` +733: the deposit recovery's authorization-log scan, consumer side key and unknown-outcome
  settlement in `lib/trade/cctp-deposit-tracking.ts`. That chunk also holds the Privy, viem and Solana code the
  wallet runtime loads at startup.
- `use-cctp-deposit-tracking` +262: the hook's not-found poll count and settlement.
- `validated-storage` +321, a new chunk: the market store stopped using `createValidatedStorage`, so the module
  left the entry chunk and became a chunk of its own for the order-entry, HIP-3 disclaimer and diagnostics stores.
- `vendor-tanstack-router` +157: favourites merging in the market store and the `useExchange` change.
- About 220 more spread over chunks that each moved by less than 100.

One cut was tried and not kept. The network half of recovery (receipt and log reads, the Circle query, about 540
lines) was moved into a module that `cctp-deposit-tracking.ts` loads on first use, with the storage, the errors and the
pending-deposit block left in startup. The behaviour held: the deposit, settings and store tests passed (43 files),
and an added test showed that a failed load keeps the record and the block. Static startup fell by 625 pairing off
(527 on). But the total grew by 5,397 (5,655 on), `trade-terminal-page` by 100 and the desktop runtime increment by
696. The cause is that the lazy module shares its dependencies with startup chunks: `cctp-deposit.ts`, the CCTP
configuration, the action errors and viem's ABI helpers. Rollup gave each of those its own chunk (seven more client
chunks), and code gzipped alone compresses worse than inside the large chunk. The change was reverted. Trading
startup bytes for more total and more desktop and trade-page bytes was not a saving.

Change to the baselines, allowances unchanged:

- all client JS + CSS raised by +2,478 to 3,395,329;
- static trade startup raised by +1,697 to 1,662,597 (before the raise the build exceeded the allowance by 403);
- `trade-terminal-page` raised by +33 to 125,144 (it passed without the raise, with 63 bytes left);
- the runtime increments and the other surfaces are unchanged.

Pairing on, same trees:

| Metric | First round | Second round | Change | Room left after this change |
| --- | ---: | ---: | ---: | ---: |
| All client JS + CSS | 3,400,644 | 3,403,213 | +2,569 | 2,116 |
| Static trade startup | 1,670,634 | 1,672,459 | +1,825 | **138** |
| Mobile runtime increment | 119,602 | 119,696 | +94 | 884 |
| Desktop runtime increment | 205,488 | 205,735 | +247 | 6,948 |
| `trade-terminal-page` | 128,821 | 128,856 | +35 | 288 |

Limits:

- With pairing on, static trade startup has 138 bytes left, and `trade-terminal-page` has 292 pairing off and 288 on.
  Both are under the 300 the coordinator asked for, and static startup is under the release precheck's 200. Raising a
  baseline only by measured growth keeps the room the trees had before, which was already 266 pairing on. Reaching
  300 needs a real cut of at least 162 bytes from pairing-on static startup, or an operator decision on the
  allowance or on measuring in the release configuration.
- The release configuration (production `.env.local`, pairing on) was not built.
- The confirming pairing-off build after the change, with the same source, passed every budget. It read 23 more in
  total (3,399,755), 18 more in static startup (1,671,321, 1,276 left) and 6 more in `trade-terminal-page`
  (128,858, 286 left). The pairing-on build, checked against the new baselines, passed as in the table.

## Fix integration total, static-startup and trade-page re-baseline (2026-11-19)

The 2026-11-19 fix integration (branch `codex/integration`: `main` `79b268ea` plus 23 fix branches) failed the
budget check of its first build: the total read 13,793 and static trade startup 16,997 over their baselines. Most of
that was not the integration: `main` itself reads 4,403 and 8,706 over them in the protocol configuration below.

Both trees were built on the same machine on 2026-11-19, `main` in a new worktree of the `haoyu8962-netizen/sairn`
clone and the integration in its own worktree, each alone, without `.env.local`, with Node 22.15.0 and pnpm 10.21.0
(`pnpm install --frozen-lockfile`), the fixed identity of the reproduction protocol, `NITRO_PRESET=node-server` and
`VITE_MOBILE_PAIRING_ENABLED=false`. `main` has 452 client chunks and reads the same bytes as the merged tree
`e18663b1` recorded in the next section. The integration column is its working tree after the change below, built
with the new baselines: 450 client chunks, no circular static imports, every budget passed.

| Metric | `main` `79b268ea` | Integration | Change | Room left after this change |
| --- | ---: | ---: | ---: | ---: |
| All client JS + CSS | 3,392,466 | 3,397,254 | +4,788 | 5,597 |
| Static trade startup | 1,663,577 | 1,669,606 | +6,029 | 1,294 |
| Mobile runtime increment | 119,724 | 119,581 | −143 | 999 |
| Desktop runtime increment | 204,803 | 205,375 | +572 | 7,308 |
| `trade-terminal-page` | 128,623 | 128,819 | +196 | 292 |
| `token-selector-popup` | 15,377 | 15,343 | −34 | 512 |
| `api-wallet` | 18,413 | 18,427 | +14 | 1,540 |
| `fundingHistory._address` | 6,944 | 6,132 | −812 | 2,188 |
| `tradeHistory._address` | 7,469 | 7,490 | +21 | 2,383 |
| `historicalOrders._address` | 8,235 | 7,253 | −982 | 2,410 |
| `leaderboard` | 12,060 | 12,072 | +12 | 1,511 |
| `staking` | 24,456 | 24,491 | +35 | 1,140 |
| `vaults-page` | 30,634 | 30,497 | −137 | 383 |
| `fundingComparison` | 10,525 | 10,523 | −2 | 2,110 |
| `funding-history-panel` | 9,381 | 9,341 | −40 | 820 |

Where the static-startup growth comes from (chunk by chunk, same pair of builds):

- The phone account tabs, which static startup already holds, gained the history backfill (`f3326295`):
  `useFundingHistory` and `useOrderHistory` moved from their history route chunks into startup chunks
  (`funding-position` +1,378, `historical-order-price` +1,003, `use-history-csv-export` +669 with
  `order-history-page`), and `use-account-abstraction-control` grew by 911 with the filter presentation, the
  geo-checked modify path (`bb6f46bd`), the TWAP cancel (`bb3744a4`) and the exact history values (`f13de42f`).
  The two history route chunks shrink by about 810 and 980 for the same reason.
- `format` +847: the per-key trading-protection storage read by the global settings store (`81b5f285`).
- `funds-action-feedback` +526 and `funds-execution-guard` −313: the funds-availability module moved between them and
  gained the fresh geo check (`96e709b8`); `use-geo-restriction` +240 is the shared region verdict (`bb6f46bd`).
- `vendor-tanstack-router` +270: the acknowledgement check and request changes in `hl-react` (`96e709b8`, `bb3744a4`,
  `3877b286`), the favourites lock in the market store (`0945c1c0`), the liquidation estimate (`046cef11`,
  `06a29016`) and the English catalog.
- `trade-terminal-page` +196: the phone order form's accessible text (`90a7135a`) and the order-book probe gating
  (`7909ee3a`), less the unused UI text removed by `f7813076`.
- The deposit recovery (`dc9f01fc`, `96e709b8`) regroups startup chunks (`deposit-execution-state`,
  `use-cctp-deposit-tracking`, `action-error`, `exchange-error-text` and `cctp` became `cctp-deposit-tracking`), with
  a net change of under 100 bytes; `use-cctp-deposit-fee` grows by 140.

One regression was removed instead of counted. The referral join route lives in the application entry chunk, and the
uppercase-code fix (`6936980b`) imported the two code helpers from `lib/trade/referral.ts`, which pulled the referral
page's response schemas into static startup (`vendor-tanstack-router` +1,359 in an unpinned first build). The helpers
now live in `lib/trade/referral-code.ts`, which `referral.ts` re-exports; the chunk's growth fell to +270, about
1,000 bytes less, with the same behaviour.

Change to the baselines, allowances unchanged:

- all client JS + CSS raised by +4,788 to 3,392,851;
- static trade startup raised by +6,029 to 1,660,900 (before the raise the build exceeded the allowance by 4,735);
- `trade-terminal-page` raised by +196 to 125,111, which keeps `main`'s room of 292. The surface passed without the
  raise with 96 bytes left, which the release configuration (about 150 above the protocol build) would not.
- The runtime increments and the other surfaces are unchanged.

Pairing on, same setup otherwise (`main` 453 chunks, integration 451; the integration passed every budget):

| Metric | `main` `79b268ea` | Integration | Change | Room left after this change |
| --- | ---: | ---: | ---: | ---: |
| All client JS + CSS | 3,395,725 | 3,400,644 | +4,919 | 2,207 |
| Static trade startup | 1,664,725 | 1,670,634 | +5,909 | 266 |
| Mobile runtime increment | 119,736 | 119,602 | −134 | 978 |
| Desktop runtime increment | 204,780 | 205,488 | +708 | 7,195 |
| `trade-terminal-page` | 128,615 | 128,821 | +206 | 290 |
| `vaults-page` | 30,634 | 30,504 | −130 | 376 |

Limits:

- With pairing on, static trade startup has 266 bytes left; `main` had 146 before this change. The release
  configuration (production `.env.local`, pairing on) was not built, so the next release precheck may find it, and
  `trade-terminal-page` as before, under the 200-byte rule.
- The pairing-on `main` build ran in parallel with an integration build and was not repeated alone. The integration's
  pairing-on reading was repeated alone byte for byte. Its pairing-off build in the parallel run read 583 more in total
  and 119 more in static startup than the solo build above, with the same source; no chunk differed by 100 bytes.
- The backfill hooks reach static startup because the phone account tabs are imported statically; loading those
  tabs lazily would remove them but changes the phone account view's loading path and was not done here.

## Wallet session resolving presentation, no baseline change (2026-11-17)

The presentation-only change that tells a resolving wallet session from a disconnected one (branch
`fix/wallet-session-resolving`, [runtime guardrails](runtime-guardrails.md) §1) adds one flag and a shared clock to
`useWalletSession()` and reads the flag in the Send, Transfer, isolated margin and TP/SL dialogs, the ten desktop
account tabs, the order button of both surfaces and the phone account view. No baseline or allowance was changed.

Both trees were built on the same machine on 2026-11-17, each in its own worktree of the
`haoyu8962-netizen/sairn` clone without `.env.local`, with Node 22.15.0 and pnpm 10.21.0
(`pnpm install --frozen-lockfile --prefer-offline`), the fixed identity of the reproduction protocol,
`NITRO_PRESET=node-server` and `VITE_MOBILE_PAIRING_ENABLED=false`; 452 client chunks each. The base is
`6c45e83a`; the head is the branch's working tree after its last code change.

| Metric | `6c45e83a` | Change | Head | Room left |
| --- | ---: | ---: | ---: | ---: |
| All client JS + CSS | 3,391,705 | +533 | 3,392,238 | 5,825 |
| Static trade startup | 1,662,902 | +521 | 1,663,423 | 1,448 |
| Mobile runtime increment | 119,743 | +6 | 119,749 | 831 |
| Desktop runtime increment | 204,705 | +151 | 204,856 | 7,827 |
| `trade-terminal-page` | 128,565 | +82 | 128,647 | 268 |
| `token-selector-popup` | 15,384 | −5 | 15,379 | 476 |
| `api-wallet` | 18,414 | −4 | 18,410 | 1,557 |
| `fundingHistory._address` | 6,844 | −2 | 6,842 | 1,478 |
| `tradeHistory._address` | 7,372 | +1 | 7,373 | 2,500 |
| `historicalOrders._address` | 8,138 | −1 | 8,137 | 1,526 |
| `leaderboard` | 12,060 | −2 | 12,058 | 1,525 |
| `staking` | 24,455 | −1 | 24,454 | 1,177 |
| `vaults-page` | 30,636 | −2 | 30,634 | 246 |
| `fundingComparison` | 10,526 | −5 | 10,521 | 2,112 |
| `funding-history-panel` | 9,389 | −7 | 9,382 | 779 |

- The largest chunk (`index-BRVzclkp`, the vendor entry) is 1,414,783 bytes raw in both builds and 411,536 gzip in
  the base against 411,550 in the head.
- By chunk, measured with gzip level 9 on the emitted files: the chunk that holds `useWalletSession`
  (`use-global-modal-store`) grows by 455 for the flag and the clock; `position-dialog-host` by 148 for the held
  TP/SL form and the isolated-margin notice; `positions-panel-table-styles`, which holds the desktop tabs'
  placeholder, by 116 for the shared connect placeholder; `trade-terminal-page` by 78 for the phone order button
  and the phone account view; `send-modal`, `trade-panel` and `transfer-modal` by 31, 28 and 22. `mobile-header`
  shrinks by 69 because the stored-session hint moved out of it into the chunk of the hook.
- The static-startup and total growth is that of the hook's chunk plus the placeholder chunk. The desktop runtime
  increment grows with `trade-panel` and the desktop account tabs.
- A first version, which changed only the phone order button, read `trade-terminal-page` at 128,639; moving the
  check into the stage function shared with the desktop panel reads 128,647.
- `trade-terminal-page` has 268 bytes left in this configuration. The release configuration read it 156 bytes
  above the protocol build before p42, so the next release precheck is expected to find it under the 200-byte rule
  and to need a re-baseline first. The base alone would leave about 194 by the same estimate.
- The table above compares the branch with its own base and does not include the branch
  `fix/mobile-presentation-pending-notices`, which merged first; the table below is the tree that ships.
- Pairing on and the release configuration were not built.

After `main` `00d369f3` (the merge of `fix/mobile-presentation-pending-notices`) was merged into the branch
(`e18663b1`), both trees were built again the same way on the same day: `main` `00d369f3` in the comparison worktree
and the merged tree in the branch's worktree; 452 client chunks each, every budget and the circular-import check
passed.

| Metric | `main` `00d369f3` | Change | Merged `e18663b1` | Room left |
| --- | ---: | ---: | ---: | ---: |
| All client JS + CSS | 3,391,367 | +1,099 | 3,392,466 | 5,597 |
| Static trade startup | 1,663,018 | +559 | 1,663,577 | 1,294 |
| Mobile runtime increment | 119,737 | −13 | 119,724 | 856 |
| Desktop runtime increment | 204,641 | +162 | 204,803 | 7,880 |
| `trade-terminal-page` | 128,542 | +81 | 128,623 | 292 |
| `token-selector-popup` | 15,383 | −6 | 15,377 | 478 |
| `api-wallet` | 18,416 | −3 | 18,413 | 1,554 |
| `fundingHistory._address` | 6,938 | +6 | 6,944 | 1,376 |
| `tradeHistory._address` | 7,465 | +4 | 7,469 | 2,404 |
| `historicalOrders._address` | 8,233 | +2 | 8,235 | 1,428 |
| `leaderboard` | 12,059 | +1 | 12,060 | 1,523 |
| `staking` | 24,455 | +1 | 24,456 | 1,175 |
| `vaults-page` | 30,636 | −2 | 30,634 | 246 |
| `fundingComparison` | 10,522 | +3 | 10,525 | 2,108 |
| `funding-history-panel` | 9,387 | −6 | 9,381 | 780 |

- The largest chunk reads 411,542 gzip on `main` and 411,526 on the merged tree, 1,414,783 raw in both.
- The total grows by about twice what the branch added to its own base (+533). As the section below notes for
  the other branch, renamed chunk imports change how unrelated chunks compress, so the aggregates of two builds
  differ by more than the code does; the per-surface lines are the stable part.
- `trade-terminal-page` has 292 bytes left in this configuration, about 136 by the release estimate above, so the
  expectation for the next release precheck is unchanged.

## Mobile presentation fixes, no baseline change (2026-11-17)

The presentation-only fixes of [the mobile data presentation policy](mobile-data-presentation.md) (branch
`fix/mobile-presentation-pending-notices`) touch the phone order tabs, the two phone TWAP lists and their hooks,
the split order book, the three history pages and the two close dialogs. No baseline or allowance was changed.

Both trees were built on the same machine on 2026-11-17, each in its own worktree of the
`haoyu8962-netizen/sairn` clone without `.env.local`, with Node 22.15.0 and pnpm 10.21.0
(`pnpm install --frozen-lockfile --prefer-offline`), the fixed identity of the reproduction protocol,
`NITRO_PRESET=node-server` and `VITE_MOBILE_PAIRING_ENABLED=false`; 452 client chunks each. The base is
`6c45e83a`, whose tree equals `main` `75b18fc0`; the head is the branch's working tree after its last code change
(the third build of the branch, after the review changes to the TWAP hooks and the phone order tab).

| Metric | `6c45e83a` | Fixes | Change | Room left |
| --- | ---: | ---: | ---: | ---: |
| All client JS + CSS | 3,391,705 | 3,391,450 | −255 | 6,613 |
| Static trade startup | 1,662,902 | 1,662,999 | +97 | 1,872 |
| Mobile runtime increment | 119,743 | 119,732 | −11 | 848 |
| Desktop runtime increment | 204,705 | 204,641 | −64 | 8,042 |
| `trade-terminal-page` | 128,565 | 128,532 | −33 | 383 |
| `token-selector-popup` | 15,384 | 15,379 | −5 | 476 |
| `api-wallet` | 18,414 | 18,415 | +1 | 1,552 |
| `fundingHistory._address` | 6,844 | 6,943 | +99 | 1,377 |
| `tradeHistory._address` | 7,372 | 7,468 | +96 | 2,405 |
| `historicalOrders._address` | 8,138 | 8,234 | +96 | 1,429 |
| `leaderboard` | 12,060 | 12,059 | −1 | 1,524 |
| `staking` | 24,455 | 24,454 | −1 | 1,177 |
| `vaults-page` | 30,636 | 30,632 | −4 | 248 |
| `fundingComparison` | 10,526 | 10,521 | −5 | 2,112 |
| `funding-history-panel` | 9,389 | 9,381 | −8 | 780 |

- The only changed module in `trade-terminal-page` is `mobile-book-view.tsx`. A first version of that fix, which
  gave the empty-side component a second branch, read 128,623 (+58); the version that was kept reuses the existing
  row ladder and drops an unused `compact` parameter.
- The phone order tabs, the TWAP hooks and the modify-plan helper live in the `use-account-abstraction-control`
  chunk, which is part of static trade startup. Each history page grows by about 100 bytes in its own route chunk.
- The aggregates move by more than the code does. The second build of the branch read 3,391,729 in total,
  1,663,076 for static trade startup and 128,545 for `trade-terminal-page`; the third build, which only adds code
  to the `use-account-abstraction-control` chunk, reads 279, 77 and 13 bytes lower. Renamed chunk imports change
  how the other chunks compress, so differences of this size between two builds are not a measure of the change.
  The same holds for the few bytes in surfaces this branch does not touch.
- The base reads higher than the protocol build of `cdf3a8f6` recorded in the next section (3,390,984 in total,
  128,557 for `trade-terminal-page`), although the client code is the same. The cause was not investigated; the
  comparison above uses builds of the same day and machine.
- Pairing on and the release configuration were not built. The release configuration read `trade-terminal-page`
  156 bytes above the protocol build before p42.

## Trade-page re-baseline before release p42 (2026-11-15)

The release precheck for p42 built `main` `cdf3a8f6` in the release worktree `sairn-release-p42` with the release
settings: pairing on, the production `.env.local`, Node 22.15.0 and release identity `cloudfront-2026-11-15-p42`. The
build passed, with 453 client chunks and no circular static imports. One budget was under the precheck rule's
200 bytes ([agent handbook](agent-handbook.md), section 8):

- `trade-terminal-page` read 128,713, 196 bytes under its allowance.

The other readings were:

- total 3,394,329 (3,734 left);
- static trade startup 1,664,201 (670 left);
- mobile runtime increment 119,741 (839 left);
- desktop runtime increment 204,654 (8,029 left);
- `vaults-page` 30,637 (243 left);
- `token-selector-popup` 15,378 (477 left).

Protocol build of the same commit, in a new worktree of the `haoyu8962-netizen/sairn` clone without `.env.local`,
Node 22.15.0 and pnpm 10.21.0 (`CI=true pnpm install --frozen-lockfile --prefer-offline`), with the fixed identity of
the reproduction protocol, `NITRO_PRESET=node-server` and `VITE_MOBILE_PAIRING_ENABLED=false`; 452 client chunks:

| Metric | `cdf3a8f6` pairing off | Room left before this change |
| --- | ---: | ---: |
| All client JS + CSS | 3,390,984 | 7,079 |
| Static trade startup | 1,662,720 | 2,151 |
| Mobile runtime increment | 119,740 | 840 |
| Desktop runtime increment | 204,591 | 8,092 |
| `trade-terminal-page` | 128,557 | 352 |
| `vaults-page` | 30,633 | 247 |

No base tree was built for this section. The comparison uses readings recorded in the sections below:

- The 2026-11-05 section set the `trade-terminal-page` baseline against a protocol reading of 127,808, which left 358.
- Since then the protocol readings recorded below moved by +2, −22 and +25 without a raise, the clean-clone build of
  `main` `cde6f75b` read 127,815, and the third wave was raised by its +743.
- This build reads 128,557, so the surface grew by 749 since that baseline and 743 of it was counted. The remaining 6
  bytes are why the room fell from 358 to 352.

Change to the baselines:

- `trade-terminal-page` is raised by that uncounted growth, +6, to 124,915; its allowance is unchanged. Against the new
  baseline the protocol build has 358 bytes left and the p42 precheck build 202.
- The other baselines are unchanged.

Limits:

- The release configuration reads `trade-terminal-page` 156 bytes above the protocol build here (128,713 against
  128,557); it read 139 above before p40 (127,947 against 127,808). A baseline that leaves the protocol build about
  350 bytes therefore leaves a release build about 200, the precheck threshold, and the p38, p40 and p42 prechecks
  each stopped on this surface (169, 123 and 196 left). This change does not alter that; raising the allowance or
  measuring the surface in the release configuration is an operator decision that has not been made.
- The 202 bytes are a reading of one precheck build. The release build of the same commit differs from it only in its
  build time.

## Third-wave fixes total, static-startup and trade-page re-baseline (2026-11-13)

The third wave (branch `fix/third-wave` of `haoyu8962-netizen/sairn`, on `main` `cde6f75b`) adds the local
startup diagnostics (the milestone recorder in the entry chunk, a lazily loaded recorder and buffer), favourites
merging across windows in the market store, the retry of the incremental `l2` feed after a fallback and the
queued TWAP termination.

Same setup as the sections below (fixed identity, Node 22.15.0, pairing off, no `.env.local`). The base is a
build of `main` in a clean clone, the head is this branch's working tree after its last code change.

| Metric | `main` | Third wave | Change |
| --- | ---: | ---: | ---: |
| All client JS + CSS | 3,384,366 | 3,391,159 | +6,793 |
| Static trade startup | 1,659,207 | 1,662,706 | +3,499 |
| Mobile runtime increment | 119,726 | 119,745 | +19 |
| Desktop runtime increment | 204,621 | 204,663 | +42 |
| `trade-terminal-page` | 127,815 | 128,558 | +743 |

Per-chunk comparison of an earlier build of the same branch (before the review fixes) against `main`, chunks
that moved by more than 150 bytes: `vendor-tanstack-router` +2,072 (the application entry lives there),
`diagnostics-recorder` +1,680 and `diagnostics-buffer` +820 (new, loaded after the reveal),
`trade-terminal-page` +745, `global-settings-modal` +517, `use-account-abstraction-control` +293.

Before the change the build exceeded the static-startup allowance by 1,334 and the `trade-terminal-page`
allowance by 392. Baselines raised by the measured growth, allowances unchanged: all client JS + CSS to 3,388,063,
static trade startup to 1,654,871, `trade-terminal-page` to 124,909. Room left in the pairing-off protocol build
stays what it was on `main`: 6,904 for the total, 2,165 for static trade startup and 351 for
`trade-terminal-page`; 835 for the mobile runtime increment, which was not raised.

## Second-wave defect fixes total and static-startup re-baseline (2026-11-12)

The second wave of fixes from the same review (branch `claude/second-wave-fixes`, on top of the first-wave
integration) adds code that every session runs: the signer-address check after an owner signature (viem's
`recoverTypedDataAddress`), the entry watchdog script and the bounded locale-catalog wait, cross-window settings
merging, the store's transport status and sibling-key snapshot reuse, and the nonce and Agent record handling.

Same setup as the next section (fixed identity, Node 22.15.0, pairing off, no `.env.local`); the base is the first
wave's head build recorded there, the head is this branch's working tree after its last code change.

| Metric | First wave | Second wave | Change |
| --- | ---: | ---: | ---: |
| Client chunks | 449 | 450 | +1 |
| All client JS + CSS | 3,381,009 | 3,384,536 | +3,527 |
| Static trade startup | 1,656,513 | 1,659,418 | +2,905 |
| Mobile runtime increment | 119,724 | 119,734 | +10 |
| Desktop runtime increment | 204,451 | 204,621 | +170 |
| `trade-terminal-page` | 127,788 | 127,813 | +25 |
| `api-wallet` | 18,394 | 18,413 | +19 |
| `staking` | 24,456 | 24,455 | −1 |
| `vaults-page` | 30,638 | 30,636 | −2 |

Before the change the build exceeded the static-startup allowance by 951. Baselines raised by the measured growth,
allowances unchanged: all client JS + CSS to 3,381,270, static trade startup to 1,651,372. A per-chunk comparison was
not made for this step. Room left in the pairing-off protocol build is the same as after the first wave: 6,734 for the
total and 1,954 for static trade startup; 846 for the mobile runtime increment.

## First-wave defect fixes total, static-startup and vault-page re-baseline (2026-11-12)

The first wave of fixes from the [global defect review](work-memory/sessions/2026-11-12-global-defect-review.md) was
merged as one integration branch ([task record](work-memory/sessions/2026-11-12-first-wave-fix-integration.md)). Most
of what it adds runs in every session, so it sits in static trade startup:

- the request scheduler's start deadline, the wallet guard, the one-shot legal re-check and the click deadlines of the
  application workflows ([ADR 0053](adr/0053-exchange-action-start-deadline.md));
- cancel outcomes verified through `orderStatus` and `userTwapHistory`, and per-record tab ownership of pending
  orders and TWAPs ([ADR 0019](adr/0019-global-trading-notifications.md) addendum);
- heartbeat-only liveness, the quiet probe and the terminal's own `fastAssetCtxs` decoder
  ([ADR 0050](adr/0050-websocket-recovery-on-resume.md) addendum);
- new and changed messages in the English catalog.

The service worker ([ADR 0052](adr/0052-service-worker-startup-asset-cache.md)) and the release script
([ADR 0051](adr/0051-release-script-rollback-and-lambda-probe.md)) are not part of the client bundle.

Measurement setup:

- Base: `dev` `810a45db`, exported with `git archive` into a scratch directory outside the repository and installed
  there (`CI=true pnpm install --frozen-lockfile --prefer-offline`; only the `lefthook install` step of `prepare`
  failed, because the directory is not a Git checkout). Its readings equal the head column of the next section byte
  for byte.
- Head: the integration branch's working tree after the last code change of the task, built in the task worktree.
- Both without `.env.local`, with Node 22.15.0 and pnpm 10.21.0, `NITRO_PRESET=node-server`,
  `VITE_MOBILE_PAIRING_ENABLED=false` and the fixed identity of the reproduction protocol.
- Pairing on was not measured.
- The budget lines of both builds and the per-chunk comparison are kept in the Git-ignored
  `.worklog/2026-11-12/first-wave-fix-integration/`.

| Metric | `810a45db` | Integration | Change |
| --- | ---: | ---: | ---: |
| Client chunks (no circular static imports) | 450 | 449 | −1 |
| All client JS + CSS | 3,376,264 | 3,381,009 | +4,745 |
| Static trade startup (103 and 102 assets) | 1,652,526 | 1,656,513 | +3,987 |
| Mobile runtime increment (15 assets) | 119,772 | 119,724 | −48 |
| Desktop runtime increment (30 assets) | 204,602 | 204,451 | −151 |
| `trade-terminal-page` | 127,810 | 127,788 | −22 |
| `token-selector-popup` | 15,373 | 15,363 | −10 |
| `api-wallet` | 18,294 | 18,394 | +100 |
| `fundingHistory._address` | 6,848 | 6,846 | −2 |
| `tradeHistory._address` | 7,379 | 7,376 | −3 |
| `historicalOrders._address` | 8,148 | 8,141 | −7 |
| `leaderboard` | 12,082 | 12,059 | −23 |
| `staking` | 24,378 | 24,456 | +78 |
| `vaults-page` | 30,534 | 30,638 | +104 |
| `fundingComparison` | 10,524 | 10,523 | −1 |
| `funding-history-panel` | 9,364 | 9,367 | +3 |

Grouped by chunk name without its content hash (gzip level 9 of each file, so the figures differ slightly from the
budget script's), 27 of 440 names change by 20 bytes or more. One shared chunk is named after a different module
(`use-mobile` 227,132 becomes `deposit-execution-state` 226,813, −319 together) and `layout` (271) is folded into
another chunk. The growth is in `vendor-tanstack-router` +2,059, the chunk that holds `hl-react`; `client-root`
+1,066, which mounts the order and TWAP reconciliation hosts; `use-pending-order-store` +740 and
`use-pending-twap-store` +110; `messages` (the English catalog) +471; then `order-reconciliation-feedback` +113,
`vaults-page` +109, `position-dialog-host` +103, `api-wallet` +99, `index` +99, `staking` +82 and smaller ones. The
other 254 changed names move by less than 20 bytes each, +1 together.

Before the change, the head build failed the budget: static trade startup read +12,033 against the previous baseline
of 1,644,480, 2,033 over its allowance.

Change to the baselines, each by the measured growth, allowances unchanged:

- all client JS + CSS: +4,745, to 3,377,743;
- static trade startup: +3,987, to 1,648,467;
- `vaults-page`: +104, to 27,880.

Why the total and `vaults-page` too, although only static trade startup failed: the pairing-off protocol build would
keep 1,989 bytes of total allowance, while release builds of one code state have read about 2,800 to 3,300 more than
the protocol build (pairing on, production `.env.local`; see the p37 section), so the next release precheck would
fail; and `vaults-page` would keep 138 bytes, under the 200 the precheck rule requires
([agent handbook](agent-handbook.md), section 8).

Room left against the new baselines, from the readings above, not measured in the release configuration:

- pairing-off protocol build: 6,734 for the total, 1,954 for static trade startup, 856 for the mobile runtime
  increment, 8,232 for the desktop runtime increment, 378 for `trade-terminal-page`, 242 for `vaults-page`,
  1,175 for `staking`, 1,573 for `api-wallet`;
- the mobile runtime increment was already at +9,192 of 10,000 on `dev` and is not changed by this work; it has the
  least room of the unchanged budgets.

After the re-baseline, the remaining steps of the build chain were run on the same output (chunk cycles, budget,
`inject-shell-preloads`, `collect-inline-script-hashes`) and passed; the shell lists 117 shared startup assets, 15
desktop-only assets and 6 lazy locale catalogs. `perf:startup` read 37 chunks and 1,293,030 gzip bytes for the
`client-root` static closure.

## WebSocket recovery static-startup re-baseline (2026-11-12)

[ADR 0050](adr/0050-websocket-recovery-on-resume.md) makes market data recover as soon as the page returns to the
foreground or the network returns ([task record](work-memory/sessions/2026-11-12-ios-resume-websocket-recovery.md)).
The code it adds runs in every session, so it sits in static trade startup:

- `packages/hl-react/src/internal/websocket/transport-monitor.ts`: the check on return and the heartbeat probe;
- `packages/hl-react/src/store.ts`: the immediate retry of waiting subscriptions;
- `packages/hl-react/src/subscriptions/l2-book-transport-pool.ts`: closing silent order-book transports;
- `@nktkas/rews` 4.1.0 with `patches/@nktkas__rews@4.1.0.patch`, which changes one method.

Measurement setup:

- Base: `dev` `19db63d1`, built in its own worktree. Its client code is that of `8ca35543`, since #154 and #156
  changed the budget script, records and tooling only, and its readings equal the `8ca35543` pairing-off column of the
  next section byte for byte.
- Head: the ADR 0050 change on top of `19db63d1`, built in the task worktree after the last code change.
- Both without `.env.local`, with Node 22.15.0 and pnpm 10.21.0, `pnpm install --frozen-lockfile --prefer-offline`,
  `VITE_MOBILE_PAIRING_ENABLED=false` and the fixed identity of the reproduction protocol. On both sides the installed
  `node_modules/.pnpm/lock.yaml` lacks the four `fdir@6.5.0(picomatch@4.0.7)` lines, as in the next section.
- The head worktree's `node_modules/.pnpm` also holds unlinked directories left by a `pnpm patch-commit` whose
  lockfile changes were reverted ([agent handbook](agent-handbook.md), section 6); the frozen install links only what
  `pnpm-lock.yaml` names.
- Pairing on was not measured: the change touches no pairing code.
- The budget lines of both builds and the per-chunk comparison are kept in the Git-ignored
  `.worklog/2026-11-12/ios-resume-websocket-recovery/`.

| Metric | `19db63d1` | ADR 0050 change | Change |
| --- | ---: | ---: | ---: |
| Client chunks (no circular static imports) | 450 | 450 | 0 |
| All client JS + CSS | 3,375,962 | 3,376,264 | +302 |
| Static trade startup (103 assets) | 1,652,171 | 1,652,526 | +355 |
| Mobile runtime increment (15 assets) | 119,765 | 119,772 | +7 |
| Desktop runtime increment (30 assets) | 204,578 | 204,602 | +24 |
| `trade-terminal-page` | 127,808 | 127,810 | +2 |

Grouped by chunk name without its content hash, one of 440 names changes by 20 bytes or more:
`vendor-tanstack-router` +342, the chunk that holds the four modules above according to the head build's
`client-chunk-graph.json`. The other 225 changed names move by less than 20 bytes each, −40 together.

An earlier head build, taken before a one-line review fix, read +272 for static trade startup and +57 for the total.
The two head builds differ by one assignment, so most of the 83 bytes between them is build variance. The release
records report about 150 bytes for static trade startup between builds that differ only in identity.

Change to the baseline: static trade startup is raised by the measured growth, +355, to 1,644,480. Its allowance and
every other baseline are unchanged.

Why now and not at the next release precheck: the p40 release build read 1,653,734 for static trade startup, 391 under
its allowance. With +355 that configuration would have about 36 bytes left, below the 200 the precheck rule requires
([agent handbook](agent-handbook.md), section 8), so the next precheck would fail without this raise.

Room left against the new baseline, estimated from the readings above, not measured in the release configuration:

- this change's pairing-off protocol build: 1,954 for static trade startup, 358 for `trade-terminal-page`;
- the release configuration: about 391 for static trade startup, as after the p40 re-baseline.

## Mobile order summary trade-page and startup re-baseline before release p40 (2026-11-05)

[PR #151](https://github.com/zora4523-bot/gatu-app/pull/151) (merged into `dev` as `8ca35543`) aligns the order summary
with the official terminal ([order-entry parity](order-entry-surface-parity.md),
[task record](work-memory/sessions/2026-11-04-mobile-order-summary-official.md)):

- the cross liquidation estimate tops the account value up to the order's initial margin;
- the mobile summary shows `N/A`, amounts in the collateral and no fee row;
- a lazy Adjust Max Slippage panel replaces the Settings dialog for slippage.

Its pairing-off CI build (head `265d7d33`, run 41855435932) passed every budget, with `trade-terminal-page` at 127,805
(265 left) and static trade startup at 1,652,279 (1,650 left).

The release precheck for p40 built `dev` `8ca35543` in the release worktree `gatu-release-p40` with the release
settings: pairing on, the production `.env.local`, Node 22.15.0 and release identity `cloudfront-2026-11-05-p40`. The
build passed, with 451 client chunks and no circular static imports. Two budgets were under the precheck rule's
200 bytes ([agent handbook](agent-handbook.md), section 8):

- `trade-terminal-page` read 127,947, 123 bytes under its allowance;
- static trade startup read 1,653,734, 195 bytes under its allowance.

The other readings were:

- total 3,379,162 (3,836 left);
- mobile runtime increment 119,766 (814 left);
- desktop runtime increment 204,565 (8,118 left);
- `vaults-page` 30,534 (242 left);
- `token-selector-popup` 15,373 (482 left);
- `funding-history-panel` 9,364 (797 left).

Measurement setup:

- Each tree was built in its own worktree without `.env.local`, with Node 22.15.0 and pnpm 10.21.0
  (`CI=true pnpm install --frozen-lockfile --prefer-offline`). On both sides the installed `node_modules/.pnpm/lock.yaml`
  lacks the four lines of `pnpm-lock.yaml` that hold the `fdir@6.5.0(picomatch@4.0.7)` snapshot; the frozen install
  succeeded.
- Each tree was built twice, pairing off first, with the command of the next section.
- The base is `dev` `2230c64e`, whose client code is that of release p39.
- No dependency changed: `pnpm-lock.yaml` and every `package.json` are identical on both sides.
- Before each build, the head, tracked changes, env files, installed lock and toolchain were recorded. After it, the
  budget lines and a measurement that includes the route preloads' own bytes, read with `analyzeClientBundle()` before
  the next build replaced the output. Both are kept in the Git-ignored `.worklog/2026-11-05/p40-rebaseline/`.

| Metric | `2230c64e` off | `8ca35543` off | Change | `2230c64e` on | `8ca35543` on | Change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Client chunks (no circular static imports) | 449 | 450 | +1 | 450 | 451 | +1 |
| All client JS + CSS | 3,373,575 | 3,375,962 | +2,387 | 3,376,638 | 3,378,996 | +2,358 |
| Route preloads only (6 files, diagnostic) | 522,927 | 523,048 | +121 | 523,950 | 524,053 | +103 |
| Static trade startup (103 assets) | 1,651,975 | 1,652,171 | +196 | 1,653,089 | 1,653,289 | +200 |
| Mobile runtime increment (15 assets) | 119,767 | 119,765 | −2 | 119,782 | 119,762 | −20 |
| Desktop runtime increment (30 assets) | 204,614 | 204,578 | −36 | 204,636 | 204,563 | −73 |
| Mobile static + runtime (118 assets) | 1,771,742 | 1,771,936 | +194 | 1,772,871 | 1,773,051 | +180 |
| Desktop static + runtime (133 assets) | 1,856,589 | 1,856,749 | +160 | 1,857,725 | 1,857,852 | +127 |
| `trade-terminal-page` | 127,712 | 127,808 | +96 | 127,710 | 127,802 | +92 |
| `vaults-page` | 30,534 | 30,532 | −2 | 30,533 | 30,534 | +1 |

No earlier protocol measurement has the client code of `2230c64e`. After the `51e99321` measurement of the next
section, #147 and #149 changed `lib/trade/market-price-format.ts` and four TWAP history components. No tree was built
twice with the same settings, so these measurements give no independent bound on build noise. What they show is that
the growth is consistent across the two pairings:

- Every chunk that moved by 20 bytes or more holds a module #151 changed, or is the stylesheet that its new classes
  changed.
- Both pairings show the same five such chunks.
- Between the pairings, the static trade startup and `trade-terminal-page` changes differ by 4 bytes, and the runtime
  increments by up to 37. Each of these differences mixes the effect of the pairing switch with build variance.

The per-asset comparison uses the pairing-off builds, grouped by chunk name without its content hash. Of 440 names,
287 change:

- `max-slippage-modal` +1,915 is new: the lazy panel, outside every startup model.
- `messages` +557 is the six non-English catalog chunks together (`ar`, `es`, `fr`, `hi`, `ja`, `zh`). Each holds the
  three new strings.
- `vendor-tanstack-router` +118 holds two modules that #151 changed:
  - `domain/trade/order/liquidation.ts`, the initial-margin top-up;
  - the English catalog `locales/en/messages.po`.

  These measurements do not split the 118 bytes between the two.
- `trade-terminal-page` +96 holds `lazy-trade-settings-modals.ts`, `mobile-trade-view.tsx` and
  `mobile-trade-summary-view.tsx`.
- `styles.css` +20: the new utility classes.
- The other 282 names change by less than 20 bytes each, −319 together. Among them:
  - `trade-panel` +3 holds `tradebox/trade-panel.tsx`, the desktop panel;
  - `fees` −11 holds no module #151 changed.

Those three static-startup assets are the main positive contributors, not the whole change:

- with pairing off they add +234 (96 + 118 + 20), and the other startup assets, `fees` among them, net −38, for +196;
- with pairing on they add +210 (92 + 98 + 20), and the others net −10, for +200.

The module graph shows where the changed modules sit. By itself it does not attribute bytes to them.

Unlike in the next section, the module-to-chunk placement was read from the `client-chunk-graph.json` of both trees,
not inferred from chunk names. The graph read is the one the pairing-on builds left in place. The pairing-off graphs
were not kept. Their placement is taken to be the same, because both pairings show the same five chunks growing.

Changes to the baselines:

- `trade-terminal-page` is raised by the pairing-off growth, +96, to 124,166, as the 2026-11-03 and 2026-11-01 raises
  were.
- Static trade startup is raised by its pairing-off growth, +196, to 1,644,125.
- Both allowances are unchanged, and so are the other baselines.

Room left against the new baselines (`trade-terminal-page`, then static trade startup):

- the release precheck build: 219 and 391 (the raised budget, run on that artifact, passes);
- #151's pairing-off CI build: 361 and 1,846;
- the protocol builds of `8ca35543`: 358 and 1,954 with pairing off, 364 and 836 with pairing on.

Room left in the release configuration, smallest first:

- `trade-terminal-page` 219;
- `vaults-page` 242;
- static trade startup 391;
- `token-selector-popup` 482;
- `funding-history-panel` 797;
- mobile runtime increment 814.

## Price-decimals route-surface re-baseline before release p38 (2026-11-03)

[PR #143](https://github.com/zora4523-bot/gatu-app/pull/143) (merged into `dev` as `1cf68b39`) keeps the official
terminal's decimals in sizes and prices: market prices keep their trailing zeros, and values the terminal writes into
price, size and Max fields keep their decimals ([number format rule 12](number-format-setting.md),
[task record](work-memory/sessions/2026-11-02-size-field-fixed-decimals.md)). Its pairing-off CI build passed every
budget, with `trade-terminal-page` at 127,718 (286 left).

The release precheck for p38 built `dev` `51e99321` in the release worktree with the release settings. Its client code is
that of `1cf68b39`, because [PR #144](https://github.com/zora4523-bot/gatu-app/pull/144) changed records only. The
settings were pairing on, the production `.env.local`, Node 22.15.0 and release identity `cloudfront-2026-11-03-p38`.

- Every budget passed, but `trade-terminal-page` read 127,835, 169 bytes under its allowance. The precheck rule requires
  200 ([agent handbook](agent-handbook.md), section 8).
- The other readings were:
  - total 3,376,546 (6,452 left);
  - static trade startup 1,653,489 (440 left);
  - mobile runtime increment 119,778 (802 left);
  - `vaults-page` 30,537 (239 left).

Measurement setup:

- Each tree was built in its own worktree without `.env.local`, with Node 22.15.0 and pnpm 10.21.0
  (`CI=true pnpm install --frozen-lockfile --prefer-offline`).
- Each tree was built twice, pairing off first, with this command:

  ```bash
  SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 SAIRN_RELEASE_ID=startup-guardrail-baseline \
  SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z NODE_ENV=production NITRO_PRESET=node-server \
  VITE_MOBILE_PAIRING_ENABLED=false pnpm --filter @sairn/terminal build
  ```

  The second build used `VITE_MOBILE_PAIRING_ENABLED=true`.
- The base is `dev` `991796cd`, whose client code is that of release p37. Since `ce18a5a5`, measured in the next section,
  `dev` changed only the budget script and records.
- No dependency changed: `pnpm-lock.yaml` and every `package.json` are identical on both sides.

| Metric | `991796cd` off | `51e99321` off | Change | `991796cd` on | `51e99321` on | Change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Client chunks (no circular static imports) | 449 | 449 | 0 | 450 | 450 | 0 |
| All client JS + CSS | 3,372,896 | 3,373,122 | +226 | 3,375,529 | 3,376,196 | +667 |
| Route preloads only (6 files, diagnostic) | not read | not read | | not read | not read | |
| Static trade startup (103 assets) | 1,651,653 | 1,651,966 | +313 | 1,652,590 | 1,653,003 | +413 |
| Mobile runtime increment (15 assets) | 119,789 | 119,767 | −22 | 119,773 | 119,763 | −10 |
| Desktop runtime increment (30 assets) | 204,612 | 204,571 | −41 | 204,546 | 204,554 | +8 |
| Mobile static + runtime (118 assets) | 1,771,442 | 1,771,733 | +291 | 1,772,363 | 1,772,766 | +403 |
| Desktop static + runtime (133 assets) | 1,856,265 | 1,856,537 | +272 | 1,857,136 | 1,857,557 | +421 |
| `trade-terminal-page` | 127,645 | 127,711 | +66 | 127,634 | 127,712 | +78 |
| `vaults-page` | 30,525 | 30,531 | +6 | 30,524 | 30,533 | +9 |

The route preloads row does not meet the reproduction protocol, which asks for their own byte count when a baseline is
re-set (`docs/agent-handbook.md`, section 6). The budget reports archived at build time
(`.worklog/2026-11-03/p38-trade-page-rebaseline/*-budget.txt`) give only that the static trade closure comes from 6 route
preloads, and the builds were not kept, so the bytes cannot be re-read now (corrected 2026-11-04 after a Codex review).

The same client code, measured the day before as `ce18a5a5` with the same protocol, gives the noise between builds. The
base differs from it by:

- total −102 (pairing off) and −395 (pairing on);
- static trade startup +96 and −190;
- runtime increments and named route surfaces by 12 bytes or less, `trade-terminal-page` by 0 and −6.

The +66 and +78 of `trade-terminal-page` are therefore growth. The 12 bytes between them are small, but these
measurements do not separate build noise from the effect of the pairing switch: the 12-byte bound comes from the other
readings, and `trade-terminal-page` itself moved by 0 and −6 between the two days. +66 follows the pairing-off
convention of the 2026-11-01 raise (wording corrected 2026-11-04 after a Codex review).

The per-asset comparison uses the pairing-off builds, grouped by chunk name without its content hash. Of 439 names, 245
change:

- `vendor-tanstack-router` +126 holds the shared number helpers of `lib/trade/numbers.ts`, which Rollup bundles beside
  the router. Only the branch build has `Math.log10` in that chunk.
- `use-account-abstraction-control` +85, the phone account tabs.
- `trade-terminal-page` +66.
- `staking` +55 and `earn` +28, whose Max now pads.
- `twap-details` +48 and `format` +39.
- `position-dialog-host` +21, the TP/SL and Limit Close dialogs.
- `order-submission-feedback` −25.
- The other 236 names change by less than 20 bytes each, −217 together. Five of them are chunks of surfaces #143 changed:
  `size-percent-input` +16 (the price field's Mid), `orders-tab` +11, `spot-swap-feedback` +11, `vaults-page` +6 and
  `trade-panel` +2. The rest are renamed imports and their compression.

These are chunk-level readings. No source map was produced, and the module graph every build writes
(`client-chunk-graph.json`, with each chunk's modules) was neither read nor kept for these builds, so which module of #143
sits in which chunk is inferred from the chunk names and the code they contain, not measured per module (corrected
2026-11-04: the earlier wording said no module manifest was produced).

Changes to the baselines:

- `trade-terminal-page` is raised by the pairing-off growth, +66, to 124,070, as the 2026-11-01 raise was; its allowance
  is unchanged.
- Against the new baseline:
  - the release precheck build has 235 bytes left;
  - the PR's pairing-off CI build has 352;
  - the two protocol builds of `51e99321` have 359 (pairing off) and 358 (pairing on).
- The other baselines are unchanged.
- Room left in the release configuration, smallest first:
  - `trade-terminal-page` 235;
  - `vaults-page` 239;
  - static trade startup 440;
  - `token-selector-popup` 482;
  - `funding-history-panel` 799;
  - mobile runtime increment 802.

## Total-client re-baseline before release p37 (2026-11-02)

The release build of p37 failed the total-client budget: 3,376,302 gzip bytes, +10,101 over the 3,366,201 baseline
against the 10,000-byte allowance; every other budget passed. It was built from `main` `17766a53`
([PR #139](https://github.com/zora4523-bot/gatu-app/pull/139)), whose tree is that of `dev` `ce18a5a5`. Its client code
is that of release p36 (`047b4bb3`): since then `dev` merged only CI tooling
([PR #130](https://github.com/zora4523-bot/gatu-app/pull/130)), documents and
[PR #134](https://github.com/zora4523-bot/gatu-app/pull/134), whose one runtime change, `public/sw.js`, is copied as is
and is not part of `.output/public/assets`. No dependency changed: `pnpm-lock.yaml` and every `package.json` are
identical to `047b4bb3`. Release builds of this code (pairing on, the production `.env.local`, Node 22.15.0), whose
settings differ only in their build identity, read:

| Build | Commit | All client JS + CSS | Over 3,366,201 |
| --- | --- | ---: | ---: |
| p36 precheck | `26c06d02` | 3,376,114 | +9,913 |
| p36 release | `047b4bb3` | 3,375,833 | +9,632 |
| p37 precheck | `ce18a5a5` | 3,375,877 | +9,676 |
| p37 release | `17766a53` | 3,376,302 | +10,101 |

The CI build of the promotion (pairing on, CI metadata, no `.env.local`) read 3,375,959 (+9,758). The 469-byte spread
is consistent with the build-identity noise that the funds dialog section below describes: the commit hash, release ID
and build time are compiled into the client, so they change the content hash of every chunk that holds them or imports
one that does, and the renamed imports compress differently. That is an attribution, not a controlled experiment: no
per-asset comparison of these four builds was made. Either way, the room left had become smaller than the spread
between builds of unchanged code, so a release build could fail without any change to the code.

Measured in an isolated worktree of `ce18a5a5` without `.env.local`, with Node 22.15.0, pnpm 10.21.0
(`CI=true pnpm install --frozen-lockfile --prefer-offline`), `NITRO_PRESET=node-server` and the fixed identity of the
reproduction protocol (`SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5
SAIRN_RELEASE_ID=startup-guardrail-baseline SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z NODE_ENV=production pnpm --filter
@sairn/terminal build`), once per pairing state, pairing on first:

| Metric | pairing off (`VITE_MOBILE_PAIRING_ENABLED=false`) | pairing on (`=true`) |
| --- | ---: | ---: |
| All client JS + CSS | 3,372,998 (451 assets, 449 chunks) | 3,375,924 (450 chunks) |
| Route preloads only (6 files, diagnostic) | 522,716 | not read |
| Static trade startup (103 assets) | 1,651,557 | 1,652,780 |
| Mobile runtime increment (15 assets) | 119,786 | 119,776 |
| Desktop runtime increment (30 assets) | 204,624 | 204,556 |
| Mobile static + runtime (118 assets) | 1,771,343 | 1,772,556 |
| Desktop static + runtime (133 assets) | 1,856,181 | 1,857,336 |
| `trade-terminal-page` | 127,645 | 127,640 |
| `vaults-page` | 30,522 | 30,521 |

The total-client baseline becomes the pairing-off build, 3,372,998 (+6,797), as it did before release p32. That folds
in what `dev` merged under the pairing-off allowance since the 2026-10-31 raise: the +363 already counted then,
[PR #131](https://github.com/zora4523-bot/gatu-app/pull/131) (its head `d8a2acf5` read 3,366,511, 53 below the
integration measured on 2026-10-31) and the second audit batch,
[PR #132](https://github.com/zora4523-bot/gatu-app/pull/132) (+6,252 measured for `a9973c83` in the next section; the
remaining +235 over `a9973c83` covers its later commits and build noise together and was not measured apart). The pairing-on build sits +2,926 over the new baseline and the four release
builds +2,835 to +3,304, so promotion and release builds fit again with about 6,700 bytes to spare.

The other baselines are unchanged and this tree passes them. Pairing off, it reads static trade startup +7,628 (2,372
left), mobile runtime increment +9,206 (794 left), desktop runtime increment +1,941 (8,059 left), `trade-terminal-page`
127,645 (359 left) and `vaults-page` 30,522 (254 left). Release builds sit closer: pairing on and the production
`.env.local` add about 1,600 to the static trade startup, which the p37 release build read at +9,210 (790 left), and its
mobile runtime increment read +9,199 (801 left). Growth on either path has to be measured in the release
configuration; growth beyond that room needs a reduction or a documented re-baseline before a release build can pass.

## Second audit batch route-surface re-baseline (2026-11-01)

The second batch of confirmed audit fixes (`claude/audit-group2`, stacked on the branch of
[PR #131](https://github.com/zora4523-bot/gatu-app/pull/131) at `d8a2acf5`) carries the unpriced-balance and
order-book click fixes and the eight decisions taken after the 2026-10-30 feature audit: one size unit and full
numbers in the order book ([ADR 0046](adr/0046-one-size-unit-for-order-entry-and-order-book.md)), no local market
statistics snapshot ([ADR 0047](adr/0047-no-local-market-stats-snapshot.md)), the market selector priced from the
live mid, the official spot display names and addresses
([ADR 0048](adr/0048-official-spot-display-names-and-addresses.md)), silent passive data on Staking, Referrals and
Vaults, and the phone fills filter backfill ([task record](work-memory/sessions/2026-11-01-audit-group2.md)). Its
production build failed only two named route surfaces, `trade-terminal-page` and `vaults-page`; PR #131 itself passed
its pairing-off CI build.

Both trees were built one after another in their own worktree without `.env.local`, with Node 22.15.0, pnpm 10.21.0,
`NITRO_PRESET=node-server`, `VITE_MOBILE_PAIRING_ENABLED=false` and the fixed identity of the reproduction protocol
(`SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 SAIRN_RELEASE_ID=startup-guardrail-baseline
SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z NODE_ENV=production pnpm --filter @sairn/terminal build`). The branch side is
`a9973c83` (fix(vaults): retry kept data inside the dialog and gate search results), the code measured when the
baselines were raised.

| Metric | PR #131 `d8a2acf5` | branch `a9973c83` | Change |
| --- | ---: | ---: | ---: |
| All client JS + CSS | 3,366,511 (449 assets) | 3,372,763 (451 assets) | +6,252 |
| Route preloads only (6 files, diagnostic) | 522,195 | 522,726 | +531 |
| Static trade startup (103 assets) | 1,648,090 | 1,651,527 | +3,437 |
| Mobile runtime increment (15 assets) | 118,352 | 119,780 | +1,428 |
| Desktop runtime increment (30 assets) | 202,775 | 204,609 | +1,834 |
| Mobile static + runtime (118 assets) | 1,766,442 | 1,771,307 | +4,865 |
| Desktop static + runtime (133 assets) | 1,850,865 | 1,856,136 | +5,271 |
| `trade-terminal-page` | 126,884 | 127,646 | +762 |
| `vaults-page` | 29,849 | 30,550 | +701 |

Per-asset comparison, grouped by chunk name without its content hash (270 assets change):

- `trade-terminal-page` +762: the order-book unit request and the shared book-price click
  (`use-book-size-mode-request`, `use-book-price-selection`), compact-book size fitting, the phone split book's unit
  menu and the spot address redirect.
- `vaults-page` +701, `referrals-page` +606 and `staking` −201, with two new shared chunks
  `use-data-received-since-mount` (+246) and `passive-query-state` (+186): the silent passive-data states and the Vault
  dialog's data Retry.
- `token-selector-popup` +1,428: the selector priced from the live mid (`selector-quote`) and its row changes.
- `fill-direction` +1,364 and `tradeHistory._address` −908: the phone fills tab now imports the `userFills` snapshot
  hook, so Rollup moves `use-trade-history` and `trade-history` out of the history page into a chunk both share (+456
  together); `use-account-abstraction-control` +766 gains the fills filter presentation and the changed phone tabs.
- `vendor-tanstack-router` +530: the official display-name table (`config/spot-token-display-names.ts`) and the
  English messages compiled beside the router; `orderbook-panel` +447: the desktop control row and its unit menu;
  `global-settings-modal` −107: the removed order-book unit setting.
- The other 257 assets change by less than 100 bytes each, +432 together, mostly the six lazy catalogs and renamed
  imports.
- No dependency changed: `pnpm-lock.yaml` and every `package.json` are identical to `d8a2acf5`.

The `trade-terminal-page` baseline is raised by the measured +762 to 124,004 and the `vaults-page` baseline by +701 to
27,776; their allowances are unchanged, so both keep the room PR #131 left them (358 and 226 bytes). The total-client,
static-startup and runtime baselines are unchanged; against them the branch reads +6,562 (3,438 left), +7,598 (2,402
left), mobile +9,200 (800 left) and desktop +1,926 (8,074 left). The mobile runtime increment is now the closest to its
allowance, and its next growth needs its own measured re-baseline.

A later commit on the branch, `9839c340` (fix(vaults): offer the dialog retry when a detail refresh fails), changes
production code in `vaults-page` again, so the table describes `a9973c83` only. The CI-metadata builds that followed
(`SAIRN_BUILD_SHA` set to the commit, `SAIRN_RELEASE_ID=ci-99999999999-1`, otherwise the same settings) passed every
budget: `1c5c2b1f` before that commit and `da80d4b2` after it, the latter with `trade-terminal-page` at 127,640 (364
left), `vaults-page` at 30,521 (255 left), the total at +6,756 (3,244 left), the static trade startup at +7,604 (2,396
left) and the mobile runtime increment at +9,206 (794 left).

## Audit fixes total-client re-baseline (2026-10-31)

The P1 and P2 fixes of the 2026-10-30 feature audit go to `dev` as one integration pull request
(`claude/p2-integration`): the six P1 branches of [PR #123](https://github.com/zora4523-bot/gatu-app/pull/123) to
[#128](https://github.com/zora4523-bot/gatu-app/pull/128), the close-all fixture fix that #124 does not carry yet, and
five P2 branches. Each P1 pull request passed its own pairing-off CI build, +874 to +3,096 gzip bytes over the
3,350,598 that `dev` `d99c2bc9` read with CI metadata (+10,225 together), so merged one by one the later ones would
have run out of the shared allowance. The CI-metadata build of the integration read 3,366,306 (+15,813 over the
baseline) and failed only the total-client budget.

The three trees were built one after another in their own worktree without `.env.local`, with Node 22.15.0, pnpm
10.21.0, the fixed identity of the reproduction protocol, `NITRO_PRESET=node-server` and
`VITE_MOBILE_PAIRING_ENABLED=false`. The middle column is the P1 integration `329f241d` (`dev`, the six P1 branches and
the fixture fix) that the P2 branches start from:

| Metric | dev `d99c2bc9` | P1 integration `329f241d` | integration `a5aa0d7f` | Change |
| --- | ---: | ---: | ---: | ---: |
| All client JS + CSS | 3,350,856 (443 chunks) | 3,359,216 (443 chunks) | 3,366,564 (447 chunks) | +15,708 |
| Static trade startup | 1,640,991 (101 assets) | 1,643,452 (101 assets) | 1,647,568 (103 assets) | +6,577 |
| Mobile runtime increment | 118,317 | 118,326 | 118,385 | +68 |
| Desktop runtime increment | 202,665 | 201,716 | 202,756 | +91 |

The P1 half adds +8,360 (static trade startup +2,461, mobile runtime +9, desktop runtime −949); its six CI builds
had added up to +10,225 against the CI build of `dev`. The P2 half adds +7,348 (static trade startup +4,116, mobile
runtime +59, desktop runtime +1,040).

Per-asset comparison of `dev` and the integration, grouped by chunk name without its content hash:

- The six lazy catalogs grow by 4,246 for the new and changed messages; a viewer loads one of them.
- The English catalog is compiled into `vendor-tanstack-router` together with the other modules Rollup groups beside
  the router (228 application and `hl-react` modules, the exchange client among them). That chunk grows by 1,541: the
  English messages, the changed exchange modules it holds and the one module it gains, the exchange server clock of
  the L1 action expiry ([ADR 0045](adr/0045-l1-action-expiry.md)).
- The other chunks add +9,921: 44 chunks that change by 100 bytes or more carry +8,627, and 230 smaller changes,
  mostly renamed imports, +1,294. Rollup regroups shared modules when their importers change, so some chunks
  disappear or shrink while a neighbour grows by a similar amount: `use-funds-action-availability` (−1,685) and
  `funds-execution-guard` (+1,488),
  `action-error` (−1,067) and the new `exchange-error-text` (+1,288), `trading-toolbar-metrics` (−914) and the new
  `open-orders` (+900), `funding-history` with `account-history` (−796) and the new `funding-position` (+811). The
  fixes themselves show in the chunks of the order submission feedback (+1,246), Send (+1,006), the history CSV export
  (+843), the trade page (+761), the account ledger (+746), the vault page (+646) and the order list (+466).
- No dependency changed: `pnpm-lock.yaml` and every `package.json` are identical to `dev`.

The total-client baseline is raised by the measured +15,708 to 3,366,201; the +363 that `dev` had already used stays
counted, so the integration reads +363 against the new baseline (its CI-metadata build +105). The startup baselines
are unchanged: the static trade startup is 3,639 over its baseline (6,361 left), the desktop runtime increment 73 over
(9,927 left) and the mobile one 7,805 over (2,195 left). Two route surfaces are now close to their allowances, and the
next growth there needs its own measured re-baseline: `trade-terminal-page` at 126,853 (389 bytes left, +761 here)
and `vaults-page` at 29,849 (226 left, +646 here, all from the vault fixes of #125).

## Japanese catalog total-client re-baseline (2026-10-28)

Adding Japanese as a seventh interface language (`claude/japanese-locale`, base `f7423d70`) adds one lazy catalog
chunk, and the production build failed only the total-client budget. Both sides were built in their own worktree
without `.env.local`, with Node 22.15.0, pnpm 10.21.0 and the fixed identity of the reproduction protocol plus
`VITE_MOBILE_PAIRING_ENABLED=false`:

| Metric | dev `f7423d70` | Japanese branch | Change |
| --- | ---: | ---: | ---: |
| All client JS + CSS | 3,311,897 (442 chunks) | 3,350,633 (443 chunks) | +38,736 |
| Static trade startup | 1,640,608 | 1,640,798 | +190 |
| Mobile runtime increment | 118,318 | 118,322 | +4 |
| Desktop runtime increment | 202,664 | 202,668 | +4 |

The new `messages-*.js` chunk for `ja` is 38,653 gzip bytes (148,235 raw), in the range of the other non-English
catalogs (33,249 to 45,941), and a viewer downloads only the catalog of the active language. The startup increase is
the language table entry and the Japanese bootstrap error copy. The total-client baseline is raised by the measured
+38,736 to 3,350,493; the +140 that dev had already used stays counted, so the branch reads +140 against the new
baseline. The startup baselines are unchanged.

## Total-client and desktop runtime re-baseline before release p32 (2026-10-13)

Promoting `dev` to `main` for release p32 ([PR #112](https://github.com/zora4523-bot/gatu-app/pull/112), head
`f50e21a8` after [PR #109](https://github.com/zora4523-bot/gatu-app/pull/109)) failed the pairing-on production build
that only pull requests into `main` run: CI read 3,314,639 gzip bytes with CI metadata, 10,160 over the 3,304,479
baseline against a 10,000-byte allowance, while the pairing-off build of the same head read 3,311,212 (+6,733) and
passed. No chunk split or other artefact was involved: the growth is the sum of what `dev` merged since p30 under
the pairing-off allowance ([PR #101](https://github.com/zora4523-bot/gatu-app/pull/101) version entry,
[#102](https://github.com/zora4523-bot/gatu-app/pull/102) slider basis freeze,
[#107](https://github.com/zora4523-bot/gatu-app/pull/107) ADR 0041 automatic unified account,
[#108](https://github.com/zora4523-bot/gatu-app/pull/108) and #109 production audit fixes), plus the ~2.5–3.4 KB the
pairing dialog adds with the flag on.

Measured in the release worktree `gatu-release-p32` (no `.env.local`, Node 22.15.0, pnpm 10.21.0) with the fixed
identity `SAIRN_BUILD_SHA=f50e21a83245a00a372dde8ca405d847089273d9 SAIRN_RELEASE_ID=p32-rebaseline
SAIRN_BUILD_TIME=2026-10-13T00:00:00.000Z NODE_ENV=production NITRO_PRESET=node-server VITE_HYPERLIQUID_TESTNET=`:

| Metric | pairing off (`VITE_MOBILE_PAIRING_ENABLED=false`) | pairing on (`=true`) |
| --- | ---: | ---: |
| All client JS + CSS | 3,311,757 (442 chunks) | 3,314,259 (443 chunks) |
| Static trade startup | 1,640,513 (101 assets) | 1,641,561 (101 assets) |
| Mobile runtime increment | 118,314 | 118,311 |
| Desktop runtime increment | 202,683 | 202,623 |
| `api-wallet` chunk | 18,282 | 18,165 |

The total-client baseline becomes the pairing-off build, 3,311,757 (+7,278 over the p30 baseline); the pairing-on
build sits +2,502 over it, so the promotion build fits again. CI's own readings of the same head were 545 (pairing
off) and 380 (pairing on) below the local fixed-identity figures.

The desktop runtime increment is re-baselined at the same time to 202,683 (+9,554 over the 193,129 of 2026-10-03,
483 bytes under the allowance in CI), as the p30 note required for the next desktop growth; it accumulated across
the card-funding host, ADR 0038–0041 and the audit fixes, each merged under the allowance. The mobile runtime
increment (118,314, +7,734 over 110,580) is not re-baselined; it has 2,266 bytes of headroom.

A measurement pitfall recorded for the next time: leaving `VITE_MOBILE_PAIRING_ENABLED` unset is not a pairing-off
build. `mobile-pairing-flags.ts` tests `=== "true"`, and with the variable unset Vite keeps the lookup as a runtime
expression instead of folding it to `false`, so the pairing modules stay in the graph as a lazy `mobile-pairing-*.js`
chunk: such a build read 3,315,616 with 444 chunks, larger than both real states. Pass `false` explicitly, as the CI
matrix does.

## Total-client re-baseline and pairing-chunk fix before release p30 (2026-10-11)

Promoting `dev` to `main` for release p30 failed the pairing-on production build that only pull requests into `main`
run, twice: at `a310ade1` (after [PR #94](https://github.com/zora4523-bot/gatu-app/pull/94), Link mobile device
fixes) and at `ee4aab99` (after [PR #97](https://github.com/zora4523-bot/gatu-app/pull/97), automatic email
deposits). The second run read 3,307,744 gzip bytes with CI metadata, 10,645 over the 3,297,099 baseline against a
10,000-byte allowance, and `expected one client chunk api-wallet-*.js but found 2`. The pairing-off builds of the same
heads stayed under the allowance (CI read 3,304,745, +7,646, for `525f38c0`).

The second chunk is a sharing artefact, not a regression: `mobile-agent-sync-modal.tsx` (ADR 0039, pairing builds
only) imports `isApiWalletExtraAgentSnapshot` from `components/api-wallet/api-wallet-state.ts`, so with pairing on
Rollup hoists that module into a chunk shared with the API wallet route and names it after the module, which the
`api-wallet-*.js` surface glob then counts twice. The guard and the `ExtraAgent` type now live in
`lib/hyperliquid/extra-agent-snapshot.ts` (re-exported by `api-wallet-state.ts` for its existing importers); the
shared chunk is `extra-agent-snapshot-*.js` and the API wallet route is one chunk again (18,255 gzip with pairing on).

Measured in one isolated worktree (`.claude/worktrees/budget-fix`, no `.env.local`, Node 22.15.0, pnpm 10.21.0)
with the fixed identity `SAIRN_BUILD_SHA=ee4aab996ad57712063405351005ce0bf620da65 SAIRN_RELEASE_ID=p30-rebaseline
SAIRN_BUILD_TIME=2026-10-11T00:00:00.000Z NODE_ENV=production NITRO_PRESET=node-server`, both with the chunk move:

| Metric | pairing off | pairing on |
| --- | ---: | ---: |
| All client JS + CSS | 3,304,479 | 3,307,606 |
| Static trade startup | 1,635,287 (100 assets) | 1,636,516 (100 assets) |
| Mobile runtime increment | 118,415 | 118,419 |
| Desktop runtime increment | 202,442 | 202,406 |
| `api-wallet` chunk | 18,365 | 18,255 |

The total-client baseline becomes the pairing-off build, 3,304,479: +7,380 over the previous baseline, which is what
`dev` had used since p26 across PR #91 (unnamed default Agent), #92 (single-shell deposit dialog and official
scrims), #94 and #97, each merged with a pairing-off CI build under the allowance. The pairing-on build sits +3,127
over the new baseline, so the promotion build fits again; the pairing-off build in the sandbox stopped at the
prerender step (the sandbox refuses to bind the preview port) and its figures come from running the budget script on
its finished client assets, which the prerender does not change; the pairing-on build ran to completion.

Not re-baselined: the desktop runtime increment is 9,313 over its 193,129 baseline (687 under the allowance; 9,277
with pairing on) and the mobile runtime increment 7,835 over 110,580. Both grew by under 100 bytes since p26; the
next desktop runtime growth still needs its own measured re-baseline rather than a larger allowance.

## Total-client re-baseline before release p26 (2026-10-08)

Promoting `dev` to `main` for release p26 failed the pairing-on production build that only pull requests into `main`
run: the total client measured 3,298,948 gzip bytes with CI metadata, 11,297 over the 3,287,651 baseline against a
10,000-byte allowance, while the pairing-off builds of the same head read 3,297,05x in CI and stayed 55 bytes under
the limit only when no developer `.env.local` was read. Nothing in the head is a regression to remove: the growth is
the shipped p24b tree plus [PR #77](https://github.com/zora4523-bot/gatu-app/pull/77) (chart price precision from
market rules, ADR 0035, and silent email wallet creation, ADR 0033), both merged with pairing-off CI builds under
the allowance; the loader patch of [PR #81](https://github.com/zora4523-bot/gatu-app/pull/81) touches only
`public/charting_library/`, which the budget does not count.

Measured in one isolated worktree (`gatu-release-p26`, no `.env.local`, Node 22.15.0, pnpm 10.21.0, pairing off) with
the fixed identity `SAIRN_BUILD_SHA=54235298e5db2dc32eadfa7f824b8660a54c06f0 SAIRN_RELEASE_ID=p26-rebaseline
SAIRN_BUILD_TIME=2026-10-08T00:00:00.000Z NODE_ENV=production NITRO_PRESET=node-server` for all three commits:

| Metric | p24b main `6da4c15a` | dev after #77 `345a2143` | dev after #81 `54235298` |
| --- | ---: | ---: | ---: |
| All client JS + CSS | 3,294,335 | 3,296,905 | 3,296,759 |
| Static trade startup | 1,630,085 (101 assets) | 1,631,938 (101 assets) | 1,631,834 (101 assets) |
| Mobile runtime increment | 118,027 | 118,315 | 118,319 |
| Desktop runtime increment | 202,265 | 202,745 | 202,722 |

The total-client baseline becomes the dev head itself, 3,296,759: +6,684 that p24b had already used against the
previous baseline and +2,570 for PR #77 (the price-format module and its callers, the email embedded wallet provider
and the registration sequence; the static startup +1,853, the desktop runtime +480, the mobile runtime +288 all stay
under their allowances). PR #81 reads -146, build noise of the kind the card funding section describes. With this
baseline the pairing-on CI build of the same head sits about 2,200 over (3,298,948 with CI metadata), a release build
that reads the developer `.env.local` about 950 over (3,297,706), and the pairing-off CI build about 300 over.

Not re-baselined: the desktop runtime increment is 9,593 over its 193,129 baseline (407 bytes under the allowance;
the pairing-on CI build read 9,596) and the mobile runtime increment 7,739 over 110,580. Both already stood at 9,136
and 7,447 at p24b, so the next desktop runtime growth needs its own measured re-baseline rather than a larger
allowance; nothing in this release changes those increments by more than the figures above.

## Locale and number-format desktop runtime re-baseline (2026-10-03)

PR #71 makes the desktop footer clock keep time and rendered numbers and dates follow the number-format setting and the
interface language: components take their number formatters from `useNumberFormat()`
([ADR 0036](adr/0036-render-time-number-formatters.md)), pass exact decimal strings through `formatDecimalString`
([ADR 0037](adr/0037-exact-decimal-display-separators.md)) and pass the active locale to every date and list formatter
([i18n presentation](i18n-presentation.md)). React Compiler adds those formatters and the locale to the cache guards of
each affected component, so the cost is spread over many compiled components, including the positions panels, history
tabs, order form and order book in the desktop runtime profile. Before merging the current `dev`, the PR had raised the
total-client baseline by its measured increments (+4,671, +417 and +1,392) and the desktop runtime baseline by +205; the
comments in `scripts/check-client-bundle-budget.mjs` and the
[integration record](work-memory/sessions/2026-10-02-integrate-locale-number-format.md) describe those raises.

After `dev` gained the Privy 3.46.0 upgrade and card funding (`a0c05740`), the CI build of the merged PR head
`fc5e10cd` (Production Builds run 37098384469, pairing off) read a desktop runtime increment of 202,249 bytes, 56 over
its 202,193-byte limit. A local build of the same code with CI-style metadata had read 202,193, exactly at the limit;
for the previous head the local reading had been 37 bytes above CI, so local readings within about 100 bytes of a limit
do not predict CI.

Per asset, the desktop runtime growth below is spread over 23 of its 29 assets and no asset was added or removed: the
footer bar, whose clock now ticks every minute and pauses while hidden (+348), the toaster (+134), the token selector
(+111), the positions, funding, history and order history tabs (+100, +80, +59, +47), the trade panel (+91), the order
book (+76), the account panel (+39), the chart (+29) and 12 assets by 5 bytes or less. That is the intended cost of
these changes rather than an accidental import, so it was re-baselined instead of removed.

Measurement: Node 22.15.0, pnpm 10.21.0, an isolated worktree per side with `pnpm install --frozen-lockfile
--prefer-offline` and no `.env.local`, pairing off and the fixed build identity of the reproduction protocol
(`SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 SAIRN_RELEASE_ID=startup-guardrail-baseline
SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z NODE_ENV=production NITRO_PRESET=node-server VITE_MOBILE_PAIRING_ENABLED=false
pnpm --filter @sairn/terminal build`, then `perf:startup`); before = `origin/dev` at `a0c05740`, after = `fc5e10cd`.

| Metric | Before (`a0c05740`) | After (`fc5e10cd`) | Change |
| --- | ---: | ---: | ---: |
| Client assets (graph inventory) | 443 | 443 | 0 |
| All client JS + CSS | 3,286,211 | 3,293,592 | +7,381 |
| Route preloads only (diagnostic) | 516,785 | 516,777 | -8 |
| Static trade startup | 1,626,618 (101 assets) | 1,629,887 (101 assets) | +3,269 |
| Mobile runtime increment / combined | 117,763 / 1,744,381 | 118,017 / 1,747,904 | +254 / +3,523 |
| Desktop runtime increment / combined | 201,032 / 1,827,650 | 202,173 / 1,832,060 | +1,141 / +4,410 |
| Largest JS chunk (Privy main) | 411,540 gzip / 1,414,905 raw | 411,532 gzip / 1,414,905 raw | -8 gzip |

The desktop runtime increment baseline becomes dev's 191,988 plus the measured change, 193,129, replacing 192,193 (which
already contained +205 of the same change). As for the total client, the allowance dev had already used stays counted, so
the PR head now sits where dev sat: 956 bytes under the allowance in the fixed-metadata build and 880 bytes under it for
the CI reading of 202,249. The other baselines are unchanged: CI read 3,294,239 in total (+6,588 against an allowance of
10,000), 1,629,984 for the static trade startup (below its baseline) and 118,021 for the mobile runtime increment
(+7,441). Both builds passed the circular-import check and `perf:startup`, and the graph inventory is unchanged at 443
assets (441 JavaScript, 2 CSS). This is a byte measurement, not a browser timing.

## Funds dialog total-client re-baseline (2026-10-05)

The funds dialog rework (shared `FundsModalShell` for the Deposit / Withdraw / Bridge dialog and its chunk fallback, the
CCTP minimum with its typed error, the address-and-network notice, the sticky form headings and the back button
renderer; [task records](work-memory/sessions/2026-10-05-funds-dialog-status-screens.md)) left the total client within
its allowance in every local build, but too close to predict CI. Seven CI-style builds of `dev` and of branch commits,
each with its own commit hash and release label and otherwise identical settings, read between 3,297,060 and 3,297,604
against the 3,297,651 limit, and two commits with nearly identical code differed by 522 bytes. Those builds cannot
attribute a change; the paired fixed-metadata builds below can.

Measurement: Node 22.15.0, pnpm 10.21.0, an isolated worktree per side with `pnpm install --frozen-lockfile
--prefer-offline` and no `.env.local`, pairing off and the fixed build identity of the reproduction protocol
(`SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 SAIRN_RELEASE_ID=startup-guardrail-baseline
SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z NODE_ENV=production NITRO_PRESET=node-server VITE_MOBILE_PAIRING_ENABLED=false
pnpm --filter @sairn/terminal build`, then `perf:startup`); before = `origin/dev` at `345a2143`, after = `f9bae822`.

| Metric | Before (`345a2143`) | After (`f9bae822`) | Change |
| --- | ---: | ---: | ---: |
| Client assets (graph inventory) | 443 | 443 | 0 |
| All client JS + CSS | 3,296,988 | 3,297,328 | +340 |
| Route preloads only (diagnostic) | 516,962 | 516,856 | -106 |
| Static trade startup | 1,632,044 (101 assets) | 1,632,656 (101 assets) | +612 |
| Mobile runtime increment / combined | 118,328 / 1,750,372 | 118,515 / 1,751,171 | +187 / +799 |
| Desktop runtime increment / combined | 202,740 / 1,834,784 | 202,445 / 1,835,101 | -295 / +317 |
| `client-root` static closure (`perf:startup`) | 1,270,395 (33 chunks) | 1,271,088 (33 chunks) | +693 |
| Largest JS chunk (Privy main) | 411,575 gzip / 1,415,014 raw | 411,600 gzip / 1,415,014 raw | +25 gzip |

Per asset, with content hashes stripped from the names: the shared deposit chunk is renamed from `use-deposit` to
`use-cctp-deposit-fee` and grows by 195 (the minimum search and the fee review); `funds-modal-shell` is a new 1,365-byte
chunk in both runtime profiles (the mobile one counts 15 assets instead of 14); `use-cctp-deposit-tracking` grows by
508; the six catalogs grow by 328 for the notice; `global-modals` shrinks by 1,187 because the six-block skeleton
fallback is gone; the 3,554-byte `skeleton` chunk disappears from the desktop runtime profile and `account-panel` grows
by 3,225;
`api-wallet`, the funding tab, the vaults page, the stylesheet and the referrals page shrink by 97 to 227 each; and 406
other assets change by 9 bytes or less (+184 in total), mostly for renamed imports. Two assets were added and two
removed. That is the cost of the rework rather than an accidental import, so it was re-baselined instead of removed.

The total-client baseline becomes 3,287,651 + 340 = 3,287,991. The allowance `dev` had already used stays counted: the
fixed-metadata build of the head reads +9,337 against the new baseline, where `dev` read +9,337 against the old one,
663 bytes under the allowance. The other baselines are unchanged: the static trade startup stays below its baseline,
the mobile runtime increment reads +7,935 of its 10,000 and the desktop runtime increment +9,316, which is 295 bytes
better than `dev`. Both builds passed the circular-import check and `perf:startup`. This is a byte measurement, not a
browser timing, and it does not make the remaining headroom larger than `dev`'s: a later change that grows the client
still needs its own measurement.

## Desktop open orders: price updates no longer render every row (2026-12-27)

Every market price update rendered all rows of the desktop open orders tab. `OrderRow` is now wrapped in `memo` and gets
its handlers from one stable object that calls the latest closures (`components/trade/positions/orders-tab.tsx`).

Script measurement with the real components, production React and React Compiler in desktop Chrome on one Mac, 1440px,
data hooks mocked, limit orders, median of 12 price updates after 3 warm-up updates:

| Orders | Before | After | Before, 4x CPU slowdown | After, 4x CPU slowdown |
| ---: | ---: | ---: | ---: | ---: |
| 10 | 3.6 ms | 1.2 ms | not measured | not measured |
| 100 | 15.8 ms | 2.2 ms | 66 ms | 7.6 ms |
| 300 | 43.7 ms | 7.0 ms | 201.5 ms | 14.0 ms |
| 1,000 | 153.8 ms | 11.4 ms | 682.4 ms | 32.2 ms |

Limits: the exchange resends the full open orders list every few seconds (6 to 12 messages in 25 seconds on 8 public
accounts), and each message still renders every row; the change removes only the renders between those messages. Rows of
trigger orders still render on each update, because they show the distance to the mark price. The phone tab is unchanged
(1,000 orders: 13.1 ms). Safari, Firefox and a real phone were not measured. No startup budget changes for it.

## Functional acceptance gates

Every terminal optimization must preserve all of the following:

- Privy remains the sole managed authentication and wallet directory, with the established Privy -> Query -> Wagmi provider order and ready-state semantics.
- A user-signed client is created only for the exact active owner wallet. Booting, missing, or mismatched wallet state fails closed and is never treated as disconnected or empty.
- Markets, Trade, and Account switching does not recreate the TradingView widget, duplicate WebSocket subscriptions, or discard order-form, chart, disclosure, and scroll state.
- Hidden retained views are not keyboard-focusable or exposed as active content to assistive technology.
- Recent Trades retains one subscription, the complete in-memory buffer, stable `(time, coin, tid)` identity, decimal strings, local time formatting, and external explorer links.
- Mobile and desktop continue to switch at the inclusive 1000 px breakpoint, including 320, 360, 412, 1000, and 1001 px checks.

Run the targeted performance-validator tests, terminal typecheck, and a clean production build for every performance pull request. Wallet/runtime changes additionally require the relevant signing, onboarding, and provider suites.

## Field measurement activation gate

The terminal does not currently send field Web Vitals telemetry. Enabling it is a separate product, privacy, and operational change, not part of a rendering or bundle-budget pull request. It requires qualified legal/privacy review and must preserve the repository's prohibition on product-analytics SDKs.

Any future proposal must be first-party and aggregate-only: start only after sensitive mobile approval fragments have been scrubbed and hydration succeeds; avoid persistent identifiers; send only the metric name, value/rating, release, coarse device/layout class, and an allowlisted route family to a same-origin endpoint. Never send raw URLs, queries or fragments, market symbols, DOM text/selectors, wallet/account data, referrers, user agents, or client identifiers. Independently review schema validation, request-size limits, sampling, retention, and rate limiting before activation.

## Current no-go changes

Do not combine these architectural changes with a local byte-budget fix:

- switching the client-only trade route to data-only or full SSR without a shared server loader, caching, and Hyperliquid rate-limit design;
- deferring hydration while the route has no server-rendered terminal and primary navigation/account controls must remain immediately interactive;
- conditionally mounting or delaying Privy/Wagmi providers in a way that changes identity or wallet-ready lifecycle;
- destroying retained inactive mobile trees and their widget/subscription ownership; or
- treating TradingView visibility before ready as an official readiness API without explicit ready, error, timeout, and recovery evidence.
