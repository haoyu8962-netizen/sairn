import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import {
	collectChunkGraphStaticClosure,
	collectRuntimeStartupFiles,
	findPublicClientChunkGraphArtifacts,
	findUniqueJavaScriptChunk,
	readClientChunkGraphFile,
	resolveClientChunkGraphCacheFile,
	validateClientChunkGraphAgainstAssets,
} from "./client-chunk-graph.mjs";

export const TRADE_DESKTOP_RUNTIME_MODULE_IDS = [
	"apps/terminal/src/components/trade/chart/chart-panel.tsx",
	"apps/terminal/src/components/trade/orderbook/orderbook-panel.tsx",
	"apps/terminal/src/components/trade/tradebox/trade-panel.tsx",
	"apps/terminal/src/components/trade/tradebox/account-panel.tsx",
	"apps/terminal/src/components/trade/positions/positions-panel.tsx",
	"apps/terminal/src/components/trade/chart/tradingview-chart.tsx",
	"apps/terminal/src/components/trade/footer/footer-bar.tsx",
	"apps/terminal/src/components/trade/positions/positions-tab.tsx",
	"apps/terminal/src/components/trade/positions/funding-tab.tsx",
	"apps/terminal/src/components/trade/positions/history-tab.tsx",
	"apps/terminal/src/components/trade/positions/orders-history-tab.tsx",
];

const budgets = {
	largestChunkRawBytes: 4_050_000,
	largestChunkGzipBytes: 1_200_000,
	// Re-baselined 2026-09-29 for ADR 0024 (translated action errors): +17,895 gzip bytes over the CI build of
	// dev on 2026-09-28 (3,157,661), 12.0 kB of it in the five non-English catalogs, of which a viewer loads
	// one (Node 22.15.0, NODE_ENV=production, pairing off, as in CI).
	// Raised 2026-10-01 by +3,821 for the Sairn logo kit (docs/brand-assets.md): filled-path lockup and mark
	// geometry replace the rectangle GATU logo in the shared header chunk (+2.7 kB in the trade startup closure),
	// plus the page-loading chart loader and the brand.json domain groups. Measured as the local Node 22.15.0
	// build (3,185,839) minus the dev CI build at 99ddc6b4 (3,182,018); the +6,462 dev had already used stays counted.
	// Raised 2026-10-01 by +6,544 for the Sairn status motion (ADR 0029): generated glyph, button-indicator and
	// illustration data (about 2.3 kB), their keyframes in the stylesheet (0.8 kB) and the three components, split
	// so the illustrations load only with their dialogs (desktop runtime startup +769, mobile +151). Measured as the
	// local Node 22.15.0 build (3,193,087) minus the local build of f440fa1b before the change (3,186,543).
	// Raised 2026-10-02 by +83,687 for the Privy React Auth 3.46.0 upgrade (docs/terminal-performance-baseline.md):
	// fixed-metadata Node 22.15.0 builds, pairing off, 3,275,424 after minus 3,191,737 for 682430ba before (both
	// sides read a developer .env.local; CI-equivalent builds read 3,274,893 minus 3,190,861 = +84,032).
	// Raised 2026-10-02 by +11,563 for card funding (ADR 0034): the deposit dialog chunk with the method chooser,
	// the purchase launch and the identity-checked notice card (+4,800), the six catalogs (+2,409), the lazy host
	// (1,705), the funding exports kept in Privy's main chunk (+1,522), the store chunk (750 against the 491-byte
	// chunk it replaces), the router and icon vendor chunks (+870) and renamed imports. CI-equivalent builds of
	// the commits (no .env.local): 3,286,456 for e257426d minus 3,274,893 for the upgrade commit c0e550c7. This
	// replaces the +15,152 measured for 566713d3, when the host imported only useFiatOnramp and Rollup split
	// Privy's funding module into a chunk of its own that 104 other chunks then had to import
	// (docs/terminal-performance-baseline.md).
	// Raised 2026-10-03 by +4,671 for the locale and number-format refresh (footer clock, vault labels, ADR 0036):
	// components take their formatters from useNumberFormat() and read the locale before formatting, which adds
	// React Compiler cache-guard dependencies (trade startup +2,410, desktop runtime startup +829, mobile +142).
	// Measured as the local Node 22.15.0 build of 2d6f4676 (3,195,752) minus the local build of dev 682430ba
	// (3,191,081), both with the fixed metadata of docs/terminal-performance-baseline.md; the +5,160 dev had already
	// used stays counted. With CI metadata the same head measured 3,196,075, 154 bytes over the previous allowance.
	// Raised 2026-10-03 by +417 for the date and list locale contract (docs/i18n-presentation.md): 38 date calls in
	// 18 components and one hook (histories, funding, TWAP, transfers, orders, the PnL card and Earn) pass the active
	// locale, which adds it to their React Compiler cache guards (trade startup +203, desktop runtime startup +114,
	// mobile +11). Measured as the local Node 22.15.0 build of c110dc80 (3,196,169) minus that of 2d6f4676
	// (3,195,752), both with the fixed metadata of docs/terminal-performance-baseline.md; the date branch's own build
	// against 04469b52 had measured +475.
	// Raised 2026-10-03 by +1,392 for ADR 0037 (exact decimal strings through formatDecimalString): the helper in
	// lib/format.ts and the number-format hook in about thirty components (staking +201, vaults +309, trade startup
	// +440, desktop runtime startup +91). Measured as the local Node 22.15.0 build of 1cb73bcf (3,197,561) minus that
	// of c110dc80 (3,196,169), both with the fixed metadata of docs/terminal-performance-baseline.md; the ADR 0037
	// branch's own build against 04469b52 had measured +1,216.
	// Merged with dev a0c05740 on 2026-10-03: the three raises above were measured before dev's Privy upgrade and card
	// funding and are added to its 3,281,171. The fixed-metadata build of the merge 0944584d measured 3,293,592 (+5,941).
	// Re-baselined 2026-10-08 before release p26 to the fixed-metadata Node 22.15.0 build of dev 54235298 (3,296,759,
	// no .env.local, pairing off; docs/terminal-performance-baseline.md). It folds in the +6,684 the shipped p24b main
	// 6da4c15a already used (3,294,335) and the +2,570 of PR #77 (chart price precision, silent email wallet; dev
	// 345a2143 measured 3,296,905); PR #81 (the TradingView loader patch and its tests) changed no client asset
	// (3,296,759, -146 of build noise). The pairing-on build that only pull requests into main run measures about
	// 2,200 more (CI read 3,298,948 for the same head) and had exceeded the previous allowance by 1,297.
	// Raised 2026-10-05 by +340 for the funds dialog rework (docs/terminal-performance-baseline.md): the shell the
	// Deposit / Withdraw / Bridge dialog shares with its chunk fallback (+1,365 as a chunk of its own), the CCTP
	// minimum and its typed error (+195 in the shared deposit chunk, +508 beside the deposit tracker), the notice in
	// the six catalogs (+328) and the sticky form headings, against the removed six-block skeleton fallback (-1,187)
	// and the skeleton chunk merged into the account panel chunk (-329 net). Measured as the fixed-metadata Node 22.15.0
	// build of f9bae822 (3,297,328) minus that of dev 345a2143 (3,296,988); the +9,337 dev had already used stays
	// counted. Merged with dev 508ff73d on 2026-10-08: the +340 is added to its re-baselined 3,296,759.
	// Re-baselined 2026-10-11 before release p30 to the fixed-metadata Node 22.15.0 build of dev ee4aab99 with the
	// extra-agent snapshot guard moved out of api-wallet-state (3,304,479, no .env.local, pairing off;
	// docs/terminal-performance-baseline.md). It folds in the +7,380 that dev had used since p26 across PR #91 (unnamed
	// default Agent), #92 (single-shell deposit dialog, official scrims), #94 (Link mobile device fixes, ADR 0039) and
	// #97 (automatic email deposits, ADR 0040; unknown-submission diagnostics). The pairing-on build that only pull
	// requests into main run had read 3,307,744 in CI (+10,645) and also split api-wallet-state into a second
	// api-wallet-*.js chunk shared with the pairing dialog; both are fixed by this baseline and by that move.
	// Re-baselined 2026-10-13 before release p32 to the fixed-identity Node 22.15.0 build of dev f50e21a8 with
	// VITE_MOBILE_PAIRING_ENABLED=false (3,311,757, no .env.local; docs/terminal-performance-baseline.md). It folds in
	// the +7,278 that dev had used since p30 across PR #101 (version entry), #102 (slider basis), #107 (ADR 0041
	// automatic unified account), #108 and #109 (production audit fixes), each merged under the pairing-off allowance;
	// the pairing-on promotion build of #112 had read 3,314,639 (+10,160) and sits +2,502 over this baseline locally.
	// Raised 2026-10-28 by +38,736 for the Japanese interface language: the lazy ja catalog chunk is 38,653 of it and
	// a viewer loads only the catalog of the active language (trade startup +190 for the language table and the
	// bootstrap error copy, mobile and desktop runtime startup +4 each). Measured as the fixed-identity Node 22.15.0
	// build with VITE_MOBILE_PAIRING_ENABLED=false of the Japanese branch (3,350,633) minus that of dev f7423d70
	// (3,311,897), both without .env.local; the +140 dev had already used stays counted.
	// Raised 2026-10-31 by +15,708 for the P1 and P2 fixes of the 2026-10-30 feature audit, merged into dev as one
	// integration pull request with PR #123-#128: their new and changed messages in the six lazy catalogs (+4,246, a
	// viewer loads one) and in the English catalog, the order expiry clock (ADR 0045), partial-cancel and status
	// feedback, history labels and exports, and the funds and order checks (trade startup +6,577, desktop runtime
	// startup +91, mobile +68). Measured as the fixed-identity Node 22.15.0 build with VITE_MOBILE_PAIRING_ENABLED=false
	// of the integration a5aa0d7f (3,366,564) minus that of dev d99c2bc9 (3,350,856), both without .env.local; the +363
	// dev had already used stays counted (docs/terminal-performance-baseline.md).
	// Re-baselined 2026-11-02 before release p37 to the fixed-identity Node 22.15.0 build of dev ce18a5a5 with
	// VITE_MOBILE_PAIRING_ENABLED=false (3,372,998, no .env.local; docs/terminal-performance-baseline.md). It folds in
	// the +6,797 that dev had used since the raise above, almost all of it the second batch of confirmed audit fixes
	// (PR #132), merged under the pairing-off allowance. The client code is that of release p36: release builds of it
	// (pairing on, production .env.local), with settings that differ only in their build identity, read 3,375,833 to
	// 3,376,302, and the p37 build exceeded the previous allowance by 101.
	// Raised 2026-11-12 by +4,745 for the first wave of fixes from the global defect review, merged as one integration
	// branch: the action start deadline and its click deadlines (ADR 0053), cancel outcomes and per-record tab
	// ownership (ADR 0019 addendum), heartbeat-only liveness and the fast-price decoder (ADR 0050 addendum). Measured
	// as the fixed-identity Node 22.15.0 build with VITE_MOBILE_PAIRING_ENABLED=false of the integration (3,381,009)
	// minus that of dev 810a45db (3,376,264), both without .env.local; the +3,266 dev had already used stays counted.
	// Without the raise the pairing-off build keeps 1,989 bytes and a release build, which reads about 3,000 more,
	// would exceed the allowance (docs/terminal-performance-baseline.md).
	// Raised 2026-11-12 by +3,527 for the second wave of fixes from the same review: the signer check after an owner
	// signature, the entry watchdog and bounded catalog wait, cross-window settings, the transport status and the
	// nonce and Agent record handling. Fixed-identity pairing-off builds: 3,384,536 minus the first wave's 3,381,009
	// (docs/terminal-performance-baseline.md).
	// Raised 2026-11-13 by +6,793 for the third wave: local startup diagnostics and their lazy recorder, favourites
	// merging across windows, the l2 retry after a fallback and the TWAP cancel queue. Fixed-identity pairing-off
	// builds: 3,391,159 minus main cde6f75b's 3,384,366 (docs/terminal-performance-baseline.md).
	// Raised 2026-11-19 by +4,788 for the 2026-11-19 fix integration (23 branches: history backfill on the phone tabs,
	// trading-protection storage, deposit recovery, geo checks, acknowledgement checks, a11y text and others), after
	// the referral code helpers moved out of the referral page module. Fixed-identity pairing-off builds: 3,397,254
	// minus main 79b268ea's 3,392,466 (docs/terminal-performance-baseline.md).
	// Raised 2026-11-20 by +2,478 for the integration's second review round (deposit recovery log scan and settlement,
	// trading-protection fallbacks, favourites merge, history and liquidation fixes): 3,399,732 minus the first
	// round's 3,397,254, same fixed-identity pairing-off builds (docs/terminal-performance-baseline.md).
	// Raised 2026-11-23 by +4,520 for the funds session presentation (PR #17: funds dialogs kept while the wallet
	// session resolves, outcome attribution across a reconnect, per-owner send drafts, the API wallet list states).
	// Fixed-identity Node 22.15.0 pairing-off builds without .env.local: 3,405,263 for fce35f78 minus 3,400,743 for
	// main f0f789bc; pairing on measures +4,477 (docs/terminal-performance-baseline.md).
	// Raised 2026-11-23 by +2,592 for the signer session guard (PR 2, ADR 0058: session generations in hl-react, the
	// guarded deposit provider, the single post-signature wait, the forwarding ledger and the deposit dialog's session
	// attempt). Fixed-identity Node 22.15.0 pairing-on builds without .env.local: 3,410,986 for 2d30f86d minus 3,408,394
	// for main fa82e486; pairing off measures +2,038 (docs/terminal-performance-baseline.md).
	// Raised 2026-11-23 by +1,798 for the UI compliance fixes (PR #15: validators that take an explicit translator,
	// funds-entry presentation, phone history names, trade-history cards), measured again after main ebdc7413 was
	// merged into the branch: pairing on 3,412,154 minus main's 3,410,356 (pairing off measures +1,594: 3,409,015 minus
	// 3,407,421), fixed-identity Node 22.15.0 builds without .env.local. The branch had first been measured against
	// main ba78481a at +1,501 (docs/terminal-performance-baseline.md).
	// Raised 2026-11-27 by +21,320 for the multi-model UI review fixes (PR #21: about 280 files of fixes across the
	// terminal, the shared primitives and seven catalogs). Fixed-identity Node 22.15.0 builds without .env.local:
	// pairing on 3,432,877 for 7d92841d minus main ce3259b6's 3,411,557 (pairing off measures +21,201). The largest
	// parts are the lazy Bridge tab (+2,845) and the six non-English catalogs (+2,794; a viewer loads at most one at
	// startup and another one only when switching language);
	// 264 chunk names changed and the 40 largest changes make up +20,861 (docs/terminal-performance-baseline.md).
	// Raised 2026-11-27 by +276,703 for seven interface languages (ko, zh-TW, vi, tr, ru, pt, id), measured after
	// main 4548175e (PR #21) was merged into the branch: almost all of it is their lazily loaded catalogs (34-48 kB
	// gzip each, a viewer loads only the active one), the rest the locale list, link parsing and font samples in
	// vendor-router. Fixed-identity Node 22.15.0 pairing-on builds without .env.local: 3,709,749 for c363643b minus
	// 3,433,046 for main 4548175e (pairing off measures +275,955: 3,706,213 minus 3,430,258). The branch had first
	// been measured against main ce3259b6 at +273,270 (docs/terminal-performance-baseline.md).
	// Raised 2026-11-28 by +12,740 for the Traditional Chinese spot asset descriptions: almost all of it is their lazily
	// loaded chunk (12,327 gzip, fetched only when a Traditional Chinese viewer opens the asset dialog). Fixed-identity
	// Node 22.15.0 pairing-on builds without .env.local: 3,722,044 for the branch minus 3,709,304 for main 708b43aa
	// (pairing off measures +12,292: 3,718,863 minus 3,706,571), so the room stays at main's 2,958
	// (docs/terminal-performance-baseline.md).
	// Raised 2026-12-02 by +5,681 for the ten quota-batch PRs (#54-#63: offline approval rejection, builder fee
	// coordination, TWAP attribution, order edit gating, service worker quota recovery, search index reuse, vault and
	// leaderboard sorting). Paired fixed-identity Node 22.15.0 pairing-on builds without .env.local: 3,725,252 for main
	// 08e473b2 minus 3,719,571 for main 9a1b4e8e (pairing off measures +5,701: 3,722,832 minus 3,717,131), so the room
	// stays at 9a1b4e8e's 5,431 (docs/terminal-performance-baseline.md).
	// Raised 2026-12-02 by +8,478 for the Hyperliquid protocol audit fixes, measured after merging main bb03ffc2
	// (#54-#65, the TWAP conflict resolution included). Paired fixed-identity Node 22.15.0 pairing-off builds without
	// .env.local: 3,731,020 for 77d81e68 minus 3,722,542 for main bb03ffc2 (pairing on measures +7,968: 3,733,426
	// minus 3,725,458). The larger increment is used, so pairing off keeps main's 8,141 and pairing on has 5,735 (main
	// 5,225). The 13 lazily loaded message catalogs take +1,968 of it (docs/terminal-performance-baseline.md).
	// Raised 2026-12-03 by +4,039 for PR #67 (the mobile top notification stack, the funds-action regrouping, the
	// loading states and the review fixes), approved by the operator after merging main b0bee612 left pairing on 626
	// bytes over. Paired fixed-identity Node 22.15.0 pairing-on builds without .env.local: 3,738,713 for the review-fix
	// tree minus 3,734,674 for main 119d6d79 (pairing off measures +4,206: 3,735,554 minus 3,731,348). The smaller
	// increment is the approved one. With pull-request build metadata the merge d469a79e reads 3,737,259 pairing off and
	// 3,739,787 pairing on, so 5,941 and 3,413 are left; pairing on is the 4,487 of 119d6d79 less the 1,074 the merge
	// added (docs/terminal-performance-baseline.md).
	// Raised 2026-12-04 by +8,408 for the fixes from the 2026-12-03 review of the positions table and its dialogs
	// (docs/work-memory/sessions/2026-12-03-positions-review-fixes.md), approved by the operator after the merge of main
	// 2a2ba243 left the total 4,559 (pairing off) and 7,318 (pairing on) bytes over. Paired fixed-identity Node 22.15.0
	// pairing-on builds without .env.local: 3,750,518 for 66c656a5 minus 3,742,110 for main 2a2ba243, read twice with
	// the same bytes, so pairing on keeps main's 1,090. Pairing-off totals of one tree differed between runs by up to
	// 636 bytes, so that state measured +8,874 and, with caches removed, +8,238; it has 3,849 left. The 13 lazily
	// loaded message catalogs take +2,912 of the raise (docs/terminal-performance-baseline.md).
	// Raised 2026-12-04 by +1,000 before release p44, by the operator's decision: the p44 release precheck of main
	// 2e8a5fd8 read 3,750,803 in the release configuration, 805 bytes under the limit, where the precheck asks for
	// 1,000. No source change is behind it; the raise above kept only main's 1,090 with pairing on. Fixed-identity Node
	// 22.15.0 builds of 2e8a5fd8 without .env.local read 3,747,759 pairing off and 3,750,518 pairing on, so the room
	// becomes 4,849 and 2,090, and 1,805 in the release configuration: a release build that reads 550 higher under
	// another build identity still keeps 1,255 (docs/terminal-performance-baseline.md).
	// Raised 2026-12-05 by +5,835 for the one-row phone position cards, their sort entry and toolbar
	// (docs/mobile-positions-one-row-spec.md), approved by the operator after the pull-request builds read 341 (pairing
	// off) and 3,772 (pairing on) bytes over. Paired fixed-identity Node 22.15.0 pairing-on builds without .env.local:
	// 3,756,523 for the branch merged with main minus 3,750,688 for main 6b9983b5 (pairing off measures +5,582:
	// 3,753,132 minus 3,747,550), so pairing on keeps main's 1,920 and pairing off has 5,311
	// (docs/terminal-performance-baseline.md).
	// Raised 2026-12-10 by +5,739 for the twelve merged 2026-12-07 UI audit batches after merging main 1de393c2e into
	// integrate/ui-audit-2026-12-07 (161fb9c56), by the operator's decision to widen the budget. Node 22.15.0 builds
	// without .env.local: pairing on 3,760,339 for 161fb9c56 minus 3,754,600 for main 1de393c2e (pairing off +4,666:
	// 3,757,163 minus 3,752,497; before the raise pairing on was 1,896 over). The larger increment is used, so pairing
	// on keeps main's 3,843 and pairing off has 7,019 (main 5,946) (docs/terminal-performance-baseline.md).
	// Raised 2026-12-18 by +75,194 for Sairn for Agents stage 1 (ADR 0065), by the operator's decision of 2026-12-17 to
	// widen the budget by the measured increment. Node 22.15.0 builds without .env.local: every flag on 3,838,344 for
	// feat/agents-stage1 minus 3,763,150 for main 42098936b (flags off +73,277: 3,833,523 minus 3,760,246). 40,222 of it
	// is the 14 message catalogs, of which a viewer loads one (about 2.9 kB); 9,435 is the draft host and 6,733 the two
	// /agents pages, loaded only for them. The larger increment is used, so flags on keeps main's 1,032
	// (docs/terminal-performance-baseline.md).
	// Raised 2026-12-18 by +1,500 before release p46, approved by the operator after the release precheck of main
	// cacb6b48e (the merge of PR #117) kept 945 bytes, under the 1,000 a release needs, and a build of the same tree
	// under another identity kept 501. Not the measured increment of a change: no client source changed since the raise
	// above, whose 1,032 was read under one build identity. Fixed-identity Node 22.15.0 builds without .env.local read
	// 3,833,063 (flags off) and 3,838,475 (every flag on). The room becomes 7,813 and 2,401, and 2,445 and 2,001 in the
	// two release-configuration builds: a release build that reads 550 above the higher of them still keeps 1,451
	// (docs/terminal-performance-baseline.md).
	// Raised 2026-12-31 by +2,774 for the trading dialog and phone order form layout fixes (PR #151), approved by the
	// operator after its first pull-request build read 1,761 bytes over with every flag on. Paired fixed-identity Node
	// 22.15.0 builds without .env.local: every flag on 3,842,779 for the branch merged with main minus 3,840,005 for main
	// 464f48420 (flags off +2,751: 3,837,222 minus 3,834,471). The larger increment is used, so flags on keeps main's 871
	// and flags off has 6,428. 871 is under the 1,000 a release precheck needs (docs/terminal-performance-baseline.md).
	totalGzipBaselineBytes: 3_833_650,
	totalGzipAllowedIncreaseBytes: 10_000,
	tradeStartup: {
		requiredRouteIds: ["__root__", "/trade/$symbol"],
		optionalRouteIds: ["/trade"],
		staticClosureChunkPrefixes: ["client-root", "trade-terminal-page", "early-prefetch", "preload-trade-terminal-surface"],
		// Re-baselined 2026-09-16 after ADR 0009 moved the startup placeholders onto shared views (+10,995 gzip bytes over surfaces 1-6).
		// Raised 2026-10-02 by +62,713 for the Privy React Auth 3.46.0 upgrade: its core SDK now imports libphonenumber-js
		// statically and its bundled viem grew (1,624,427 after minus 1,561,714 before; docs/terminal-performance-baseline.md).
		// Raised 2026-11-05 by +196 for the mobile order summary (PR #151), after the p40 release precheck left it 195 bytes
		// under its allowance: the fixed-identity Node 22.15.0 build with VITE_MOBILE_PAIRING_ENABLED=false of dev 8ca35543
		// (1,652,171) minus that of 2230c64e (1,651,975), both without .env.local; pairing on measures +200
		// (docs/terminal-performance-baseline.md).
		// Raised 2026-11-12 by +355 for the WebSocket recovery when the page or the network returns (ADR 0050): the
		// fixed-identity Node 22.15.0 build with VITE_MOBILE_PAIRING_ENABLED=false of that change (1,652,526) minus that
		// of dev 19db63d1 (1,652,171), both without .env.local; pairing on was not measured. The growth is the transport
		// monitor, store and order-book pool code in the shared chunk, and without the raise the release configuration
		// would be left with about 36 bytes (docs/terminal-performance-baseline.md).
		// Raised 2026-11-12 by +3,987 for the first wave of fixes from the global defect review (see the total above):
		// the same pair of builds reads 1,656,513 for the integration and 1,652,526 for dev 810a45db. The growth is code
		// that every session runs: the request scheduler's deadline, the wallet guard and the fast-price decoder in the
		// shared chunk (+2,059), the reconciliation hosts mounted at the root (+1,066), the pending order and TWAP stores
		// (+850) and the English catalog (+471). Before the raise the integration build exceeded the allowance by 2,033
		// (docs/terminal-performance-baseline.md).
		// Raised 2026-11-12 by +2,905 for the second wave (see the total above): 1,659,418 minus 1,656,513. Before
		// the raise the build exceeded the allowance by 951.
		// Raised 2026-11-13 by +3,499 for the third wave (see the total above): 1,662,706 minus main's 1,659,207.
		// Before the raise the build exceeded the allowance by 1,334.
		// Raised 2026-11-19 by +6,029 for the 2026-11-19 fix integration (see the total above): 1,669,606 minus main
		// 79b268ea's 1,663,577. Before the raise the build exceeded the allowance by 4,735; the largest parts are the
		// phone history tabs' backfill hooks (+3,961) and the per-key trading-protection storage (+847).
		// Raised 2026-11-20 by +1,697 for the second review round (see the total above): 1,671,303 minus 1,669,606.
		// Before the raise the build exceeded the allowance by 403; pairing on it measures +1,825 and keeps 138 bytes.
		// Raised 2026-11-20 by +336 for the third review round (deposit outcome kept until the user dismisses it):
		// pairing on 1,672,795 minus 1,672,459 (pairing off measures +196: 1,671,517 minus 1,671,321). The pairing-on
		// increment is used because the pairing-off one would leave pairing on 2 bytes over; pairing on keeps 138 bytes.
		// Raised 2026-11-23 by +1,405 for the funds session presentation (see the total above): pairing off 1,673,007
		// minus main f0f789bc's 1,671,602 (pairing on measures +1,339). The growth is the funds-session hold and the held
		// identities in the global modals host, which load at startup. Before the raise the pairing-off build exceeded
		// the allowance by 74 and the pairing-on build by 1,249; after it pairing on keeps 156 bytes, as main kept 90.
		// Raised 2026-11-23 by +1,753 for the signer session guard (see the total above): pairing on 1,675,936 minus
		// main fa82e486's 1,674,183 (pairing off measures +1,629). The growth is the hl-react session generations in
		// vendor-router (+856 total) and the deposit session guard in the shared useDeposit chunk that the automatic
		// deposit host loads at startup (+792 total). Before the raise pairing off exceeded the allowance by 336 and
		// pairing on by 1,598; after it pairing on keeps 155 bytes, as main fa82e486 keeps 155.
		// Raised 2026-11-23 by +631 for the UI compliance fixes (PR #15, see the total above), measured after main
		// ebdc7413 was merged into the branch: pairing on 1,676,448 minus main's 1,675,817 (pairing off measures +594:
		// 1,675,271 minus 1,674,677). The larger increment is used, so pairing on keeps main's 274 bytes. The branch had
		// first been measured against main ba78481a at +524 (docs/terminal-performance-baseline.md).
		// Raised 2026-11-27 by +8,107 for the multi-model UI review fixes (PR #21, see the total above): pairing on
		// 1,684,429 minus main ce3259b6's 1,676,322 (pairing off measures +7,926). The growth is the TWAP sub-tabs and
		// views and the phone second row in the shared use-account-abstraction-control chunk (+1,847), the TWAP submit
		// guards in trade-terminal-page (+1,753), vendor-tanstack-router (+1,014 net, with the statically imported
		// English catalog), the stylesheet (+644), twap-details (+587) and a new selector-quote chunk (+1,803): the
		// favourites strip now calls getMarketSelectorChange, which moved domain/market/selector-quote.ts, popup-only
		// getMarketSelectorQuote included, out of token-selector-popup into startup. The larger increment is used, so
		// pairing on keeps main's 400 bytes.
		// Raised 2026-11-27 by +1,877 for the seven interface languages (see the total above), measured after main
		// 4548175e was merged: pairing on 1,686,295 minus main's 1,684,418 (pairing off measures +1,641). The growth is
		// the locale list, link-locale parsing, the startup font samples and the language-menu warm-up in vendor-router
		// and the bootstrap failure copy of the new languages. The larger increment is used, so pairing on keeps main's
		// 411 bytes. The branch had first been measured against main ce3259b6 at +1,940.
		// Raised 2026-11-27 by +935 for the search folding of PR #24 (Turkish İ/ı and Latin accents in market and Vault
		// name search), measured after main 7474813c was merged: pairing on 1,687,005 for 36e69cdc minus main's
		// 1,686,070 (pairing off measures +859). The Vault filter now imports lib/search/utils.ts, so that module,
		// fuzzy-match helpers included, moved from the lazy search chunk (-413) into vendor-tanstack-router (+767).
		// The larger increment is used, so pairing on keeps main's room (docs/terminal-performance-baseline.md).
		// Re-baselined 2026-11-29 to the fixed-identity Node 22.15.0 build of main ab46a905 with
		// VITE_MOBILE_PAIRING_ENABLED=false (1,686,176, no .env.local): +8,535 that main had used under the allowance.
		// The room left had become smaller than the spread between builds of unchanged code: CI builds against main
		// 893cc6ff read +9,817 with no client change and +10,020, 20 bytes over, for PR #35's history pacer. Pairing on
		// measures 1,687,331 and sits +1,155 over this baseline; the other baselines are unchanged
		// (docs/terminal-performance-baseline.md).
		// Raised 2026-12-05 by +3,628 for the one-row phone position cards (see the total above): pairing on
		// 1,696,769 minus main 6b9983b5's 1,693,141 (pairing off measures +3,418: 1,695,648 minus 1,692,230). Before the
		// raise pairing on exceeded the allowance by 593; it keeps main's 3,035 and pairing off has 4,156
		// (docs/terminal-performance-baseline.md).
		// Raised 2026-12-16 by +413 for the audit fixes #101-#106: the pairing-on increment after merging main 6f47e8e78
		// (+166: 1,699,705 minus 1,699,539; pairing off +134) plus the spread between builds of that unchanged main under
		// different build identities (247). The increment alone would leave the gate failing at random: before the raise
		// main itself read up to +9,982 and the branch +10,053. Pairing on keeps 512 bytes with the fixed identity and 360
		// in the highest of these readings (docs/terminal-performance-baseline.md).
		// Raised 2026-12-18 by +12,073 for Sairn for Agents stage 1 (see the total above): flags on 1,707,188 minus main
		// 42098936b's 1,695,115 (flags off +10,451: 1,704,441 minus 1,693,990). It is the link capture that clears the
		// address bar before anything renders and the routes' own chunk names (vendor-tanstack-router +5,095), the form
		// source mark, the forced review and the draft slot in the order panels (trade-terminal-page +4,584) and the
		// shared rule chunks; the draft host, the link decoder and the claims are not in it.
		baselineGzipBytes: 1_702_290,
		allowedIncreaseBytes: 10_000,
	},
	tradeRuntimeStartup: {
		entryRouteId: "__root__",
		commonModuleIds: [
			"apps/terminal/src/lib/hyperliquid/markets/market-catalog-info-client.ts",
			"apps/terminal/src/components/funds-action/funds-action-recovery-host.tsx",
			"apps/terminal/src/components/ui/sonner.tsx",
			"apps/terminal/src/components/trade/components/global-modals.tsx",
			"apps/terminal/src/components/trade/chart/token-selector-popup.tsx",
		],
		profiles: [
			{
				name: "mobile",
				moduleIds: [],
				// Raised 2026-11-23 by +519 for the funds session presentation (see the total above): pairing off 120,353
				// minus main f0f789bc's 119,834 (pairing on +507). It passed without the raise with 223 bytes left pairing on;
				// the raise keeps main's room (730).
				// Raised 2026-11-27 by +1,623 for the multi-model UI review fixes (PR #21): pairing on 121,976 minus main
				// ce3259b6's 120,353 (pairing off +1,600). The growth is token-selector-popup (+866), the command search
				// (+496) and the toaster stylesheet (+217); pairing on keeps main's 746 bytes.
				// Raised 2026-12-02 by +1,510 for the protocol audit fixes (see the total above): pairing on 123,264 minus
				// main bb03ffc2's 121,754 (pairing off +1,499). funds-action-recovery-host now imports the new
				// funds-action-ledger chunk (+1,027), which with the Privy funding store (+222), the toaster (+156) and the
				// funds-action reconciliation (+106) makes up the increment; pairing on keeps main's 968 bytes.
				// Raised 2026-12-03 by +1,895 for PR #67 and its review fixes: pairing off 125,152 minus main 119d6d79's
				// 123,257 (pairing on +1,887). The PR head adds +899: the funds-action chunks regrouped (+342), the mobile
				// top-stack styles (+456) and use-held-while-resolving (+437), less the toaster script (-308) and others
				// (-28). The review fixes add +996: the notification lane observer and the Sonner patch (+769 script, +41
				// styles), the funds receipt session hold (+340, -179 moved from use-held-while-resolving) and others (+25).
				// Pairing off keeps main's 975 bytes (docs/terminal-performance-baseline.md).
				baselineGzipBytes: 116_127,
				allowedIncreaseBytes: 10_000,
			},
			{
				name: "desktop",
				moduleIds: TRADE_DESKTOP_RUNTIME_MODULE_IDS,
				// Raised 2026-10-03 by +205: the date and list locale contract passes the locale in the positions panels
				// and their history tabs (+114), and ADR 0037 adds formatDecimalString and the number-format hook to the
				// order form, order book and funds recovery host (+91). Measured with the fixed metadata of
				// docs/terminal-performance-baseline.md as the local Node 22.15.0 builds of 2d6f4676 (201,842), c110dc80
				// (201,956) and 1cb73bcf (202,047). After merging dev a0c05740, the fixed-metadata build of 0944584d measured
				// 202,173, 20 bytes under this allowance, and the CI-metadata build 202,193, exactly at it.
				// Re-baselined 2026-10-03 to dev's 191,988 plus PR #71's measured desktop increment (+1,141, so +936 over
				// the +205 above): CI read 202,249 for fc5e10cd, 56 bytes over the previous allowance. Fixed-metadata Node
				// 22.15.0 builds in clean worktrees read 201,032 for dev a0c05740 and 202,173 for fc5e10cd
				// (docs/terminal-performance-baseline.md, locale and number-format re-baseline).
				// Re-baselined 2026-10-13 before release p32 to the same fixed-identity pairing-off build of dev f50e21a8
				// (202,683): +9,554 accumulated since 2026-10-03 across the card-funding host, ADR 0038-0041 and the
				// production audit fixes, each under the allowance; CI had read 202,646 (pairing off) and 202,589 (on).
				// Raised 2026-12-04 by +1,480 for the positions review fixes (see the total above): pairing off 213,998 for
				// 66c656a5 minus main 2a2ba243's 212,518 (pairing on +1,350: 213,885 minus 212,535). Before the raise the
				// build was 1,315 and 1,202 bytes over. The larger increment is used because main itself had 165 bytes left
				// with pairing off and the smaller one would leave 35; pairing off keeps main's 165 and pairing on has 278
				// (main 148). A second pair with caches removed read +1,457 pairing off (main 212,541, 142 left). The growth
				// is the positions tab (+1,039) and the shared chunks the desktop Positions surface loads.
				// Raised 2026-12-10 by +1,099 for the twelve merged UI audit batches (see the total above): pairing on
				// 214,185 for 161fb9c56 minus main 1de393c2e's 213,086 (pairing off +1,041: 214,259 minus 213,218; before
				// the raise both states were over, by 22 and 96). The larger increment is used, so pairing on keeps main's
				// 1,077 and pairing off has 1,003 (main 945).
				// Raised 2026-12-18 by +827 for Sairn for Agents stage 1 (see the total above): flags on 215,611 minus main
				// 42098936b's 214,784 (flags off +633: 215,404 minus 214,771), so flags on keeps main's 478.
				// Raised 2026-12-27 by +840 for the live order book and the audit follow-ups (PR #138), approved by the
				// operator after the pull-request build read 216,519 (every flag on), 430 over. Paired fixed-identity Node
				// 22.15.0 builds without .env.local: flags off 216,378 for dfed6051d minus main 80292f1ef's 215,538 (every
				// flag on +804: 216,489 minus 215,685). The larger increment is used, so flags off keeps main's 551 and
				// flags on has 440 (main 404). The growth is spread over the desktop startup chunks, the largest part being
				// global-modals (+166) (docs/terminal-performance-baseline.md).
				baselineGzipBytes: 206_929,
				allowedIncreaseBytes: 10_000,
			},
		],
	},
	surfaces: [
		// Raised 2026-11-05 by +96 for the mobile order summary (PR #151), after the p40 release precheck left it 123 bytes
		// under its allowance. Measured as the fixed-identity Node 22.15.0 build with VITE_MOBILE_PAIRING_ENABLED=false
		// of dev 8ca35543 (127,808) minus that of 2230c64e (127,712), both without .env.local; pairing on measures +92
		// (docs/terminal-performance-baseline.md). The raises before it were +66 on 2026-11-03 for the price-decimals fix
		// (PR #143) and +762 on 2026-11-01 for the second batch of audit fixes.
		// Raised 2026-11-13 by +743 for the third wave (the l2 retry and the TWAP cancel queue): 128,558 minus main's
		// 127,815. Before the raise the build exceeded the allowance by 392.
		// Raised 2026-11-15 by +6 before release p42, whose precheck left it 196 bytes under its allowance: the growth
		// since the 2026-11-05 baseline that no raise had counted, 128,557 for main cdf3a8f6 minus 127,808, less the
		// +743 above. The release configuration reads about 150 bytes above this protocol build
		// (docs/terminal-performance-baseline.md).
		// Raised 2026-11-19 by +196 for the 2026-11-19 fix integration (phone order form a11y text, order-book probe
		// gating): 128,819 minus main 79b268ea's 128,623, so the room stays at main's 292.
		// Raised 2026-11-20 by +33 for the second review round: 128,852 minus 128,819, so the room stays at 292.
		// Raised 2026-11-23 by +511 for the UI compliance fixes (PR #15), measured after main ebdc7413 was merged into
		// the branch: pairing off 129,406 minus main's 128,895 (pairing on measures +501: 129,402 minus 128,901), so
		// pairing off keeps main's 249 bytes. The branch had first been measured against main ba78481a at +493.
		// Raised 2026-11-27 by +1,753 for the multi-model UI review fixes (PR #21: the TWAP trigger direction and
		// invalid-price submit guards among them): pairing on 131,145 minus main ce3259b6's 129,392 (pairing off +1,733).
		// Raised 2026-11-27 by +216 for the order book size heading's own message (PR #23): pairing off 131,439 minus
		// main 7474813c's 131,223 (pairing on +211). The order book labels object moved here from the shared fees
		// chunk, which shrank by 195; both chunks are in the static trade closure.
		// Raised 2026-11-28 by +54 for the Traditional Chinese spot asset descriptions (the locale branch that imports
		// their chunk, and one locale read shared by the description query): pairing on 131,499 minus main 708b43aa's
		// 131,445 (pairing off +37: 131,506 minus 131,469). Main already kept less than the 200 bytes the release
		// precheck asks for (155 off, 179 on), so the raise keeps main's room rather than restoring 200.
		// Raised 2026-11-30 by +260 before release p43, by the operator's decision: the p43 release precheck read 131,687
		// (+4,009, 9 over). Paired protocol builds show PR #46 added nothing here (main 21729a45 to 9710733e: pairing
		// off 131,552 to 131,538, on 131,530 to 131,530); the release configuration reads 157 above the protocol build,
		// and main had kept less than that since 2026-11-28. Protocol room becomes 400 (off), release room 251.
		// Raised 2026-12-02 by +413 for the protocol audit fixes (see the total above): +385 measured, pairing off
		// 131,951 minus main bb03ffc2's 131,566 (pairing on +377), plus 28 bytes of room the operator asked for, so the
		// protocol builds keep the 400 (off) and 413 (on) bytes the p43 decision set instead of main's 372 and 377.
		// Raised 2026-12-02 by +521 for the first-order changes (PR #51: draft-only validation while disconnected, the phone
		// side labels and the draft fieldsets): pairing off 132,077 minus main 86daf20b's 131,556 (pairing on +513:
		// 132,070 minus 131,557), so the protocol room above stays where the previous raise left it. First measured on
		// 2026-12-01 against main 9a1b4e8e at +530 (docs/terminal-performance-baseline.md).
		// Raised 2026-12-18 by +4,584 for Sairn for Agents stage 1 (see the total above): flags on 136,647 minus main
		// 42098936b's 132,063 (flags off +3,036: 135,104 minus 132,068), so flags on keeps main's 809.
		// Raised 2027-01-02 by +300 before release p53, by the operator's decision: the p53 release precheck read 137,477
		// (+4,021, 21 over), 581 more than release p52's 136,896, from PR #156 and PR #157. Release room becomes 279
		// (docs/terminal-performance-baseline.md).
		{ name: "trade-terminal-page", baselineGzipBytes: 133_756, allowedIncreaseBytes: 4_000 },
		// Raised 2026-11-27 by +866 for the same fixes (selector busy and retry states, favourites highlight, row
		// accessibility): pairing on 16,275 minus main ce3259b6's 15,409 (pairing off +847).
		{ name: "token-selector-popup", baselineGzipBytes: 15_221, allowedIncreaseBytes: 1_500 },
		{ name: "api-wallet", baselineGzipBytes: 17_967, allowedIncreaseBytes: 2_000 },
		{ name: "fundingHistory._address", baselineGzipBytes: 6_820, allowedIncreaseBytes: 1_500 },
		{ name: "tradeHistory._address", baselineGzipBytes: 8_373, allowedIncreaseBytes: 1_500 },
		{ name: "historicalOrders._address", baselineGzipBytes: 8_163, allowedIncreaseBytes: 1_500 },
		{ name: "leaderboard", baselineGzipBytes: 12_083, allowedIncreaseBytes: 1_500 },
		{ name: "staking", baselineGzipBytes: 23_131, allowedIncreaseBytes: 2_500 },
		// Raised 2026-11-01 by +701 for the silent passive-data states of the Vault pages and the Vault dialog's data Retry
		// (second batch of audit fixes), measured with the same pair of builds: 30,550 minus 29,849
		// (docs/terminal-performance-baseline.md).
		// Raised 2026-11-12 by +104 for the vault dialog's click deadlines (ADR 0053 decision 10), measured with the pair
		// of builds named at the total: 30,638 minus 30,534. Without it the chunk would keep 138 bytes, under the 200 the
		// release precheck asks for.
		// Raised 2026-11-27 by +396 for the multi-model UI review fixes (PR #21): pairing off 30,883 minus main
		// ce3259b6's 30,487 (pairing on +394). Without it the chunk was 3 bytes over its allowance with pairing off and
		// 4 with pairing on.
		// Raised 2026-12-02 by +457 for the protocol audit fixes (see the total above; the vault transfer reconciliation
		// by ledger window and account mode): pairing on 31,283 minus main bb03ffc2's 30,826 (pairing off +454). Without
		// it the chunk was 9 bytes over with pairing off and 7 with pairing on; pairing on keeps main's 450.
		// Raised 2026-12-04 by +150 before release p44, by the operator's decision: the p44 release precheck of main
		// 2e8a5fd8 read 31,600, 133 bytes under the limit, where the precheck asks for 200. The growth since the raise
		// above (about +320) was merged under the allowance and counted by no raise. Fixed-identity builds of 2e8a5fd8
		// without .env.local read 31,610 pairing off and 31,601 pairing on, so the room becomes 273 and 282, and 283 in
		// the release configuration.
		{ name: "vaults-page", baselineGzipBytes: 28_883, allowedIncreaseBytes: 3_000 },
		// Added 2026-09-27 with the Funding Comparison route (Node 22.15.0 build of the SDK feature batch).
		{ name: "fundingComparison", baselineGzipBytes: 11_133, allowedIncreaseBytes: 1_500 },
		{ name: "funding-history-panel", baselineGzipBytes: 8_661, allowedIncreaseBytes: 1_500 },
	],
};

export function collectTradeStartupFiles({
	graph,
	assetFiles,
	routePreloadFiles,
	runtimeEntryFiles,
	semanticEntryFiles,
}) {
	return collectChunkGraphStaticClosure({
		graph,
		assetFiles,
		entryFiles: [...routePreloadFiles, ...runtimeEntryFiles, ...semanticEntryFiles],
	});
}

const LOCAL_ENV_FILE_PATTERN = /^\.env(?:\.[^.]+)?\.local$/;

/**
 * Developer-only Vite env files next to the built application. Vite inlines their `VITE_*` values, so a build that
 * read one measures a few hundred bytes more than CI, which has none (docs/terminal-performance-baseline.md).
 */
export function findLocalEnvFiles(appDirectory) {
	try {
		return readdirSync(appDirectory)
			.filter((file) => LOCAL_ENV_FILE_PATTERN.test(file))
			.sort();
	} catch {
		return [];
	}
}

/** The note printed after the budget lines when a local env file sits next to the measured build. */
export function describeLocalEnvFiles(assetsDirectory) {
	const files = findLocalEnvFiles(resolve(assetsDirectory, "../../.."));
	if (files.length === 0) return null;
	return `Note: ${files.join(", ")} sits next to this build. CI has no local env file, so a build that read it measures a few hundred bytes above CI; take re-baseline measurements in a checkout without it.`;
}

export function getBudgetIncreaseViolation({ label, actualBytes, baselineBytes, allowedIncreaseBytes }) {
	const increase = actualBytes - baselineBytes;
	if (increase <= allowedIncreaseBytes) return undefined;
	return `${label} increased by ${increase} bytes from baseline ${baselineBytes}; allowed increase is ${allowedIncreaseBytes} bytes`;
}

function normalizeManifestAsset(assetPath) {
	const pathname = assetPath.replace(/[?#].*$/, "");
	if (!pathname.startsWith("/assets/")) throw new Error(`expected client asset path under /assets/: ${assetPath}`);
	return pathname.replace(/^\/assets\//, "");
}

function resolveRouteAssets({ startManifest, routeIds, optionalRouteIds, field, violations }) {
	const optionalRoutes = new Set(optionalRouteIds);
	return new Set(
		routeIds.flatMap((routeId) => {
			const route = startManifest.routes?.[routeId];
			if (!route && optionalRoutes.has(routeId)) return [];
			if (!route || !Array.isArray(route[field])) {
				violations.push(`expected TanStack route ${routeId} with ${field} metadata was not found`);
				return [];
			}
			return route[field].map(normalizeManifestAsset);
		}),
	);
}

/** Reads the built client, the chunk graph and the TanStack manifest; no logging, no budget verdict. */
export async function analyzeClientBundle(assetsDirectoryArgument) {
	const assetsDirectory = resolve(assetsDirectoryArgument ?? "apps/terminal/.output/public/assets");
	const publicGraphArtifacts = findPublicClientChunkGraphArtifacts(resolve(assetsDirectory, ".."));
	if (publicGraphArtifacts.length > 0) {
		throw new Error(
			`client chunk graph diagnostics must not be published under public output: ${publicGraphArtifacts.join(", ")}`,
		);
	}

	const assetFiles = readdirSync(assetsDirectory)
		.filter((file) => file.endsWith(".js") || file.endsWith(".css"))
		.sort();
	const terminalDirectory = resolve(assetsDirectory, "../../..");
	const clientChunkGraph = readClientChunkGraphFile(resolveClientChunkGraphCacheFile(terminalDirectory));
	validateClientChunkGraphAgainstAssets(clientChunkGraph, assetFiles);

	const sizes = assetFiles.map((file) => {
		const content = readFileSync(resolve(assetsDirectory, file));
		return { file, raw: content.length, gzip: gzipSync(content).length };
	});
	const sizesByFile = new Map(sizes.map((asset) => [asset.file, asset]));
	const largestChunk = sizes.filter(({ file }) => file.endsWith(".js")).sort((left, right) => right.raw - left.raw)[0];
	if (!largestChunk) throw new Error("No client JavaScript chunks were found.");

	const totalGzip = sizes.reduce((total, asset) => total + asset.gzip, 0);
	const violations = [];
	const serverDirectory = resolve(assetsDirectory, "../../server");
	const startManifestFile = readdirSync(serverDirectory).find(
		(file) => file.startsWith("_tanstack-start-manifest_") && file.endsWith(".mjs"),
	);
	if (!startManifestFile) throw new Error("TanStack Start manifest was not found.");
	const startManifestModule = await import(pathToFileURL(resolve(serverDirectory, startManifestFile)).href);
	if (typeof startManifestModule.tsrStartManifest !== "function") {
		throw new Error("TanStack Start manifest does not export tsrStartManifest().");
	}
	const startManifest = startManifestModule.tsrStartManifest();

	const tradeRoutePreloadFiles = resolveRouteAssets({
		startManifest,
		routeIds: [...budgets.tradeStartup.requiredRouteIds, ...budgets.tradeStartup.optionalRouteIds],
		optionalRouteIds: budgets.tradeStartup.optionalRouteIds,
		field: "preloads",
		violations,
	});
	const runtimeEntryRoute = startManifest.routes?.[budgets.tradeRuntimeStartup.entryRouteId];
	if (!runtimeEntryRoute || !Array.isArray(runtimeEntryRoute.scripts) || runtimeEntryRoute.scripts.length === 0) {
		throw new Error(
			`expected TanStack route ${budgets.tradeRuntimeStartup.entryRouteId} with script metadata was not found`,
		);
	}
	const runtimeEntryFiles = runtimeEntryRoute.scripts.map((script) => {
		const source = script?.attrs?.src;
		if (typeof source !== "string") throw new Error("expected TanStack runtime entry script with a src attribute");
		return normalizeManifestAsset(source);
	});
	const tradeStaticEntryFiles = budgets.tradeStartup.staticClosureChunkPrefixes.map((prefix) =>
		findUniqueJavaScriptChunk(assetFiles, prefix),
	);
	const tradeStartupFiles = collectTradeStartupFiles({
		graph: clientChunkGraph,
		assetFiles,
		routePreloadFiles: tradeRoutePreloadFiles,
		runtimeEntryFiles,
		semanticEntryFiles: tradeStaticEntryFiles,
	});
	const tradeStartupAssets = [...tradeStartupFiles].map((file) => {
		const asset = sizesByFile.get(file);
		if (!asset) violations.push(`expected trade startup asset ${file} was not found`);
		return asset;
	});
	const tradeStartupGzip = tradeStartupAssets.reduce((total, asset) => total + (asset?.gzip ?? 0), 0);

	const runtimeProfileSizes = budgets.tradeRuntimeStartup.profiles.map((profile) => {
		const files = collectRuntimeStartupFiles({
			graph: clientChunkGraph,
			assetFiles,
			startupFiles: tradeStartupFiles,
			entryFiles: runtimeEntryFiles,
			moduleIds: [...budgets.tradeRuntimeStartup.commonModuleIds, ...profile.moduleIds],
		});
		const assets = [...files].map((file) => {
			const asset = sizesByFile.get(file);
			if (!asset) throw new Error(`expected trade runtime startup asset ${file} was not found`);
			return asset;
		});
		return { ...profile, files, gzip: assets.reduce((total, asset) => total + asset.gzip, 0) };
	});

	const surfaceSizes = budgets.surfaces.map((surface) => {
		const assets = sizes.filter(({ file }) => file.startsWith(`${surface.name}-`) && file.endsWith(".js"));
		return { ...surface, assets };
	});

	return {
		assetsDirectory,
		assetFiles,
		sizes,
		sizesByFile,
		largestChunk,
		totalGzip,
		violations,
		tradeRoutePreloadFiles,
		runtimeEntryFiles,
		tradeStaticEntryFiles,
		tradeStartupFiles,
		tradeStartupGzip,
		runtimeProfileSizes,
		surfaceSizes,
	};
}

export async function checkClientBundleBudget(assetsDirectoryArgument) {
	const {
		assetsDirectory,
		largestChunk,
		totalGzip,
		violations,
		tradeRoutePreloadFiles,
		runtimeEntryFiles,
		tradeStaticEntryFiles,
		tradeStartupFiles,
		tradeStartupGzip,
		runtimeProfileSizes,
		surfaceSizes,
	} = await analyzeClientBundle(assetsDirectoryArgument);

	if (largestChunk.raw > budgets.largestChunkRawBytes) {
		violations.push(`${largestChunk.file} raw ${largestChunk.raw} > ${budgets.largestChunkRawBytes} bytes`);
	}
	if (largestChunk.gzip > budgets.largestChunkGzipBytes) {
		violations.push(`${largestChunk.file} gzip ${largestChunk.gzip} > ${budgets.largestChunkGzipBytes} bytes`);
	}
	const totalGzipIncrease = totalGzip - budgets.totalGzipBaselineBytes;
	if (totalGzipIncrease > budgets.totalGzipAllowedIncreaseBytes) {
		violations.push(
			`total client gzip increased by ${totalGzipIncrease} bytes from baseline ${budgets.totalGzipBaselineBytes}; allowed increase is ${budgets.totalGzipAllowedIncreaseBytes} bytes`,
		);
	}
	const tradeStartupGzipIncrease = tradeStartupGzip - budgets.tradeStartup.baselineGzipBytes;
	if (tradeStartupGzipIncrease > budgets.tradeStartup.allowedIncreaseBytes) {
		violations.push(
			`trade startup gzip increased by ${tradeStartupGzipIncrease} bytes from baseline ${budgets.tradeStartup.baselineGzipBytes}; allowed increase is ${budgets.tradeStartup.allowedIncreaseBytes} bytes`,
		);
	}
	for (const profile of runtimeProfileSizes) {
		const violation = getBudgetIncreaseViolation({
			label: `trade ${profile.name} runtime startup gzip`,
			actualBytes: profile.gzip,
			baselineBytes: profile.baselineGzipBytes,
			allowedIncreaseBytes: profile.allowedIncreaseBytes,
		});
		if (violation) violations.push(violation);
	}

	for (const surface of surfaceSizes) {
		if (surface.assets.length === 0) {
			violations.push(`expected client chunk ${surface.name}-*.js was not found`);
			continue;
		}
		if (surface.assets.length > 1) {
			violations.push(`expected one client chunk ${surface.name}-*.js but found ${surface.assets.length}`);
			continue;
		}
		const asset = surface.assets[0];
		if (!asset) continue;
		const increase = asset.gzip - surface.baselineGzipBytes;
		if (increase > surface.allowedIncreaseBytes) {
			violations.push(
				`${asset.file} gzip increased by ${increase} bytes from baseline ${surface.baselineGzipBytes}; allowed increase is ${surface.allowedIncreaseBytes} bytes`,
			);
		}
	}

	console.log(
		`Client bundle budget: ${largestChunk.file} ${largestChunk.raw} raw / ${largestChunk.gzip} gzip; total ${totalGzip} gzip bytes (${totalGzipIncrease >= 0 ? "+" : ""}${totalGzipIncrease} from baseline).`,
	);
	console.log(
		`- trade startup: ${tradeStartupFiles.size} static-closure assets from ${tradeRoutePreloadFiles.size} route preloads, ${runtimeEntryFiles.length} runtime scripts, and ${tradeStaticEntryFiles.length} semantic entries / ${tradeStartupGzip} gzip bytes (${tradeStartupGzipIncrease >= 0 ? "+" : ""}${tradeStartupGzipIncrease} from baseline)`,
	);
	for (const profile of runtimeProfileSizes) {
		const increase = profile.gzip - profile.baselineGzipBytes;
		console.log(
			`- trade ${profile.name} runtime startup: ${profile.files.size} incremental assets / ${profile.gzip} gzip bytes (${increase >= 0 ? "+" : ""}${increase} from baseline); ${tradeStartupFiles.size + profile.files.size} startup assets / ${tradeStartupGzip + profile.gzip} gzip including static startup`,
		);
	}
	for (const surface of surfaceSizes) {
		const asset = surface.assets.length === 1 ? surface.assets[0] : undefined;
		if (asset) console.log(`- ${asset.file}: ${asset.gzip} gzip bytes`);
	}
	const localEnvNote = describeLocalEnvFiles(assetsDirectory);
	if (localEnvNote) console.log(localEnvNote);

	if (violations.length > 0) {
		console.error("Client bundle budget exceeded:");
		for (const violation of violations) console.error(`- ${violation}`);
		process.exitCode = 1;
	}

	return {
		totalGzip,
		tradeStartupGzip,
		tradeStartupFiles,
		runtimeProfileSizes,
		violations,
	};
}

const isMainModule = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMainModule) await checkClientBundleBudget(process.argv[2]);
