<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-p45-release-precheck",
  "date": "2026-12-07",
  "title": "p45 发布预检",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "运营方要求做 p45 发布预检。在发布工作树 ~/我的项目/sairn-release-p45-1207 按发布配置和正式身份（cloudfront-2026-12-07-p45，三闸门全开）构建 main 577d2ad3e（PR #83 的合并提交）。pnpm build、build:lambda、check-lambda 都退出 0，全部预算达到手册门槛：总量余 3,177，桌面运行时余 1,026，最小的两项是 vaults-page 余 276、api-wallet 余 314。没有做任何 AWS 操作，没有打标签；发布等运营方单独批准，批准后可直接发布这份产物。",
  "thread": null,
  "baseCommit": "577d2ad3e",
  "commits": [],
  "sources": [
    { "path": "docs/agent-handbook.md" },
    { "path": "deploy/cloudfront/README.md" },
    { "path": "scripts/check-client-bundle-budget.mjs" },
    { "path": "docs/work-memory/sessions/2026-12-04-cloudfront-release-p44.md" }
  ],
  "supersedes": []
}
-->
# p45 发布预检

## 背景与范围

同步记录，没有取得任务标识（`thread: null`）。运营方 2026-12-07 要求「做 p45 发布预检」。本记录只覆盖预检：没有部署、上传、失效或打标签，发布等运营方单独批准。

## 结论与依据

**基线核对。** 沙盒外 `git fetch origin --tags`：`origin/main` = `577d2ad3ead1b7bf70be0016a4036d629c7c9b66`（PR #83 的合并提交），最新发布标签 `cloudfront-2026-12-04-p44`（`767e7ac64`）。`gh pr list --state open` 返回为空。p44 标签之后 `main` 上有 20 个提交，即 PR #79 到 #83 共 5 个合并：p44 发布记录、TradingView 暗色弹窗表面、PNL 分享弹窗边框与长价格、手机持仓单行卡片与排序（含总量与交易启动预算上调）、手机回执浮在页头上。

**预检构建。** 新建发布工作树 `~/我的项目/sairn-release-p45-1207`，分离检出 `577d2ad3e`；`apps/terminal/.env.local` 只软链到主检出，没有读内容。Node 22.15.0、pnpm 10.21.0，`pnpm install --frozen-lockfile --prefer-offline`，`pnpm chart:fetch`（1163 个文件）。身份 `SAIRN_BUILD_SHA=577d2ad3ead1b7bf70be0016a4036d629c7c9b66`、`SAIRN_RELEASE_ID=cloudfront-2026-12-07-p45`，没有固定构建时间。开关与 p44 相同：`VITE_HYPERLIQUID_TESTNET=`、`VITE_MOBILE_PAIRING_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_MAINNET_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_TESTNET_ENABLED=false`、`VITE_CCTP_EXTERNAL_DEPOSIT_TESTNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_MAINNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_TESTNET_ENABLED=true`。

`pnpm build`、`pnpm --filter @sairn/terminal build:lambda`、`node deploy/cloudfront/deploy.mjs check-lambda` 都退出 0。477 个 chunk，无循环静态导入，预算脚本退出 0。余量按各项上限（基线加允许增量）减读数计算，读数来自构建后对同一份产物重跑 `check-client-bundle-budget.mjs` 的输出：

| 预算 | 读数 | 上限 | 余量 | 门槛 |
| --- | ---: | ---: | ---: | ---: |
| 总量 | 3,755,266 | 3,758,443 | 3,177 | 1,000 |
| 静态交易启动 | 1,696,773 | 1,699,804 | 3,031 | 200 |
| 手机运行时增量 | 124,183 | 126,127 | 1,944 | 200 |
| 桌面运行时增量 | 213,137 | 214,163 | 1,026 | 200 |
| `trade-terminal-page` | 132,019 | 132,872 | 853 | 200 |
| `token-selector-popup` | 16,217 | 16,721 | 504 | 200 |
| `api-wallet` | 19,653 | 19,967 | 314 | 200 |
| `fundingHistory._address` | 6,192 | 8,320 | 2,128 | 200 |
| `tradeHistory._address` | 7,587 | 9,873 | 2,286 | 200 |
| `historicalOrders._address` | 7,309 | 9,663 | 2,354 | 200 |
| `leaderboard` | 12,983 | 13,583 | 600 | 200 |
| `staking` | 24,720 | 25,631 | 911 | 200 |
| `vaults-page` | 31,607 | 31,883 | 276 | 200 |
| `fundingComparison` | 10,555 | 12,633 | 2,078 | 200 |
| `funding-history-panel` | 9,498 | 10,161 | 663 | 200 |

全部达到手册第 8 节的门槛（总量 ≥ 1,000，其余 ≥ 200）。最大 chunk 1,414,290 raw / 411,441 gzip。

其它检查：`build-meta.json` 的提交是 `577d2ad3…`、发布号 `cloudfront-2026-12-07-p45`，`mobileSync.enabled`、`cctpDeposits.mainnetSponsoredWallet`、`privyFiatFunding.mainnet` 都是 `true`（测试网赞助充值 `false`）；`_shell.html` 里 `gatu.ai` 无匹配，`assets/` 下含 `gatu.ai` 的文件 0 个；产物里没有 `.map`；`dist-lambda` 只有 `index.mjs`（236,072 字节）与 `csp-report.mjs`（4,016 字节），`check-lambda` 输出 `Lambda entries are self-contained: index.mjs, csp-report.mjs`；构建后发布工作树 `git status` 为空。

这份产物用的就是要发布的提交和正式构建身份，按手册第 8 节，批准后直接发布它，不必再构建。

## 验证与限制

- 只构建了一次；没有另跑协议构建（无 `.env.local`、固定身份）。PR #83 的 `Production Builds` 两种配对状态在合并前通过，读数没有抄录。
- 预检没有重跑单测与浏览器套件：`577d2ad3e` 是 PR #83 的合并提交，该 PR 的 10 项检查在合并前通过（对 PR 的合并引用跑的）。
- `vaults-page` 余 276、`api-wallet` 余 314，离门槛分别只多 76 与 114；单个 chunk 随构建身份浮动多少没有测量。
- p44 以来的改动都没有真机验收：手机回执浮在页头上（PR #83）没有在真机、WebKit、Firefox 与 320px 宽度上测过；PR #82 的几项决定仍未经运营方确认。
- 没有做任何 AWS 操作（包括 `sts get-caller-identity`），没有打标签，没有发布。

## 后续与替代关系

- 发布等运营方单独批准；顺序见手册第 8 节（`functions` → `lambda` → `sync` → 两次 `invalidate` → 两网 `verify` → CSP 覆盖 → 打标签）。发布前 `main` 若有新合并，要在新提交上重新预检。
- 回滚产物：`~/我的项目/sairn-release-p44-1204`（p44）保留。更早的发布工作树是否清理由运营方决定。
- 本记录不取代任何记录。
