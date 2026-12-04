<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-04-cloudfront-release-p44",
  "date": "2026-12-04",
  "title": "CloudFront 生产发布 p44",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting"],
  "summary": "运营方批准合并 PR #78（总量与 vaults-page 重定基线）并在 CI 通过后重新预检，随后批准发布。PR #78 四项检查通过，以合并提交合入，main = 767e7ac64。在发布工作树按发布配置构建这个提交，预检通过（总量余 1,932，桌面运行时余 295，vaults-page 余 278），同一份产物用 sairn-edge 身份直接发布为 cloudfront-2026-12-04-p44（三闸门全开）：functions → lambda（版本 2，探活通过）→ sync（1,677 次上传）→ 两次失效 → verify。主网 verify 第一次有一项资源 10 秒无应答，单独取回内容与构建一致，重跑两次均 17/17；测试网 18/18。CSP 覆盖 33 步无违规。标签已推送。",
  "thread": null,
  "baseCommit": "2e8a5fd8a",
  "commits": ["96b38ae33", "767e7ac64"],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-04-p44-precheck-total-vaults-rebaseline.md" },
    { "path": "docs/work-memory/sessions/2026-11-30-cloudfront-release-p43.md" },
    { "path": "docs/terminal-performance-baseline.md" },
    { "path": "docs/agent-handbook.md" },
    { "path": "deploy/cloudfront/README.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/78" },
    { "url": "https://app.sairn.ai/build-meta.json" }
  ],
  "supersedes": []
}
-->
# CloudFront 生产发布 p44

## 背景与范围

同步记录，没有取得任务标识（`thread: null`）。时间是 UTC，2026-12-04。发布前线上是 p43（`13ec6b9d`，`cloudfront-2026-11-30-p43`），两个网络的 `build-meta.json` 都是它。

运营方的决定，按先后：

1. 要求做 p44 发布预检，只预检、不发布；预检不通过后选「按建议重定」，之后把总量改为 +1,000。见[预检记录](2026-12-04-p44-precheck-total-vaults-rebaseline.md)。
2. 对「CI 通过后，是否由我合并 PR #78 并在新提交上重新预检」回复「通过后合并并预检」。
3. 对「是否批准用这份产物执行 p44 发布」回复「批准发布 p44」。

本记录覆盖从合并 PR #78 到 p44 上线验证与打标签。p43 标签之后 `main` 上的 299 个提交随这次发布上线，即 PR #50 到 #78 共 29 个合并。

## 结论与依据

**合并。** PR #78 四项检查通过：两个构建作业 4m08s（配对关）与 4m16s（配对开），两片测试 7m59s 与 8m27s。以合并提交合入，锁定头提交 `96b38ae33`，`main` = `767e7ac640e2a829949e1bccdc676afce3c537ab`。CI 两个构建作业的预算读数（PR 构建身份，无 `.env.local`）：

| 预算 | 配对关 | 配对开 |
| --- | ---: | ---: |
| 总量 | 3,747,407 | 3,750,091 |
| 静态交易启动 | 1,691,895 | 1,692,912 |
| 手机运行时增量 | 124,955 | 124,961 |
| 桌面运行时增量 | 213,929 | 213,868 |
| `vaults-page` | 31,609 | 31,603 |

**预检即发布构建。**

- 环境：发布工作树 `~/我的项目/sairn-release-p44-1204`，原先检出 `2e8a5fd8a`（第一次预检），改为分离检出 `767e7ac64`。两次之间锁文件与 `package.json` 没有变化，所以没有重装依赖。Node 22.15.0。`apps/terminal/.env.local` 只软链、没有读内容。
- 身份：`SAIRN_BUILD_SHA=767e7ac640e2a829949e1bccdc676afce3c537ab`，`SAIRN_RELEASE_ID=cloudfront-2026-12-04-p44`。开关与 p43 相同：`VITE_HYPERLIQUID_TESTNET=`、`VITE_MOBILE_PAIRING_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_MAINNET_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_TESTNET_ENABLED=false`、`VITE_CCTP_EXTERNAL_DEPOSIT_TESTNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_MAINNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_TESTNET_ENABLED=true`。
- 构建结果：`pnpm build`、`build:lambda`、`deploy.mjs check-lambda` 都退出 0。477 个 chunk，无循环静态导入，预算脚本没有报超出。
- 余量按各项上限减读数计算：

| 预算 | 读数 | 上限 | 余量 |
| --- | ---: | ---: | ---: |
| 总量 | 3,750,676 | 3,752,608 | 1,932 |
| 静态交易启动 | 1,693,366 | 1,696,176 | 2,810 |
| 手机运行时增量 | 124,953 | 126,127 | 1,174 |
| 桌面运行时增量 | 213,868 | 214,163 | 295 |
| `trade-terminal-page` | 132,027 | 132,872 | 845 |
| `token-selector-popup` | 16,218 | 16,721 | 503 |
| `api-wallet` | 19,654 | 19,967 | 313 |
| `fundingHistory._address` | 6,191 | 8,320 | 2,129 |
| `tradeHistory._address` | 7,587 | 9,873 | 2,286 |
| `historicalOrders._address` | 7,308 | 9,663 | 2,355 |
| `leaderboard` | 12,985 | 13,583 | 598 |
| `staking` | 24,724 | 25,631 | 907 |
| `vaults-page` | 31,605 | 31,883 | 278 |
| `fundingComparison` | 10,557 | 12,633 | 2,076 |
| `funding-history-panel` | 9,493 | 10,161 | 668 |

- 以上均达到手册的发布门槛：总量 ≥ 1,000，其余 ≥ 200。这份产物就是正式身份的构建，所以直接发布，没有再构建一次。与第一次预检（`2e8a5fd8a`，同一发布号）相比，总量读数低 127 字节，`vaults-page` 高 5 字节。
- `index.mjs` 236,072 字节，`csp-report.mjs` 4,016 字节，`check-lambda` 输出 `Lambda entries are self-contained: index.mjs, csp-report.mjs`。`_shell.html` 里 `gatu.ai` 无匹配，`assets/` 下含 `gatu.ai` 的文件 0 个。

**发布。** 全程用默认的 `sairn-edge` profile；发布前 `sts get-caller-identity` 确认身份是 IAM 用户 `sairn-edge`。

- `functions --execute --origin https://app.sairn.ai`（08:41）：渲染出 4 个当前、1 个上一版内联脚本哈希；请求函数与响应函数都发布到 LIVE。
- `lambda --function-name gatu-terminal-api --origin https://app.sairn.ai --execute`（08:41）：版本 2，代码 49,583 字节，`CodeSha256=bWkQ9yEQMIGv17Y+Gqg4Ce1jQCBmWvALXucUig7J7II=`。探活通过：`/api/health` 返回 204，`/api/geo` 返回真实结论 SG。输出里没有环境变量。
- `sync --bucket sairn-terminal-2026 --allow-sponsored-mainnet-deposits --allow-mobile-pairing --allow-mainnet-card-funding --execute`（08:42–08:45）：`release gates: sponsored-mainnet-deposits=on mobile-pairing=on mainnet-card-funding=on`，1,677 次上传，结尾 `Release markers match the local build byte for byte: _shell.html, build-meta.json`。
- `invalidate`：主网 `ENSQPU35TE25` 的失效 `I8J54B6UWNO6D7QC2ER4ZYX4MC`，测试网 `E25Q52RZGW9P4Q` 的失效 `I79GHOUHD0JIKSLHDR4CT2I70W`，都在 08:45 发起。
- **标签**：`cloudfront-2026-12-04-p44` 打在 `767e7ac64` 并推送，`git ls-remote` 核对指向该提交。这次是轻量标签；p43 的是附注标签。

## 验证与限制

- `verify`（失效发起约 95 秒后开始）：
  - 主网第一次 16 项通过、1 项失败：`shell preloads the startup closure — no answer from /assets/cctp-deposit-DJQb72Uv.js within 10000 ms`。随后用 `curl` 单独取回这个文件：HTTP 200，901,939 字节，1.08 秒，SHA-256 与本地构建相同。重跑两次，均 17/17 通过。p43 的记录里有同类的单项 10 秒无应答；原因这次也没有查明，本机网络经过代理。
  - 测试网一次 18/18 通过。
  - 两网的 `build metadata parity` 都是 `767e7ac6 / cloudfront-2026-12-04-p44 / sponsored-mainnet-deposits=on mobile-pairing=on mainnet-card-funding=on`。
- `node apps/terminal/tests/browser/csp-coverage.mjs https://app.sairn.ai` 退出 0，完整读过输出：33 步的 `violations` 全是 0，`scriptSrcViolations`、`otherViolations`、`consoleErrors` 都是空数组，`functional` 为 7 个桌面面板、3 个手机导航项，没有 report-only 头。两步被跳过：`desktop walletconnect`（没找到 WalletConnect 或二维码文字）与 `mobile chart page`（没找到 Chart 按钮或页签）。这是脚本读取，不是真人查看。
- 发布后 `https://app.sairn.ai/build-meta.json` 的提交与发布号是 `767e7ac6…` 与 `cloudfront-2026-12-04-p44`。
- 没有做的：真机验收、钱包登录与任何资金流程、iOS Safari 与跨版本首次导航的 Service Worker 验收；推送标签触发的 `Production Builds` 结果没有读；没有演练回滚。
- 桌面运行时增量在发布配置下余 295，协议构建配对关余 165（[性能基线](../../terminal-performance-baseline.md)），仍在已记录的波动范围内；`vaults-page` 余 278。下一次发布预检先看这两项。

## 后续与替代关系

- 回滚产物：上一版是 `~/我的项目/sairn-release-p43-1130`（p43）。`~/我的项目/sairn-release-p44-1204` 保留到下一次发布。更早的 `sairn-release-p43`、`sairn-release-p42`、`gatu-release-p41` 是否清理由运营方决定。
- PR #72 的 2 行记录与 PR #77 的 D1、四项确认补记仍没有处理，等运营方说明内容。
- 新账号的 Lambda 保温角色与 Scheduler 是否已建，这次没有核对（[发布手册](../../../deploy/cloudfront/README.md)第 4 步写的是 2026-11-30 尚未建）。
- 本记录不取代任何记录；它接在[预检记录](2026-12-04-p44-precheck-total-vaults-rebaseline.md)之后，那份记录「后续」里的重新预检与发布在这里完成。
