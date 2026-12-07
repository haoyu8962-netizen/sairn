<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-04-p44-precheck-total-vaults-rebaseline",
  "date": "2026-12-04",
  "title": "p44 发布预检与总量、vaults-page 重定基线",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "运营方要求做 p44 发布预检，只预检、不发布。在发布工作树按发布配置构建 main 2e8a5fd8a（三闸门全开），构建与全部预算通过，但总量余 805（门槛 1,000，差 195）、vaults-page 余 133（门槛 200，差 67），按手册第 8 节算不通过。运营方选「按建议重定」（总量基线 +500、vaults-page 基线 +150）；推送前的 Codex 只读审查指出 +500 抵不住构建身份带来的约 550 字节浮动，再问之后运营方把总量改为 +1,000。同一提交的协议构建（无 .env.local，固定身份，配对关、开各一次）读数已记入性能基线文档。没有做任何 AWS 操作，没有打标签；p44 要在带这次改动的提交上重新预检和构建。",
  "thread": null,
  "baseCommit": "2e8a5fd8a",
  "commits": ["6fe6a5abf"],
  "sources": [
    { "path": "docs/terminal-performance-baseline.md" },
    { "path": "scripts/check-client-bundle-budget.mjs" },
    { "path": "docs/agent-handbook.md" },
    { "path": "deploy/cloudfront/README.md" },
    { "path": "docs/work-memory/sessions/2026-11-30-p43-precheck-trade-page-rebaseline.md" },
    { "path": "docs/work-memory/sessions/2026-12-03-positions-review-fixes.md" }
  ],
  "supersedes": []
}
-->
# p44 发布预检与总量、vaults-page 重定基线

## 背景与范围

运营方 2026-12-04 要求按[工作手册](../../agent-handbook.md)第 8 节和[发布手册](../../../deploy/cloudfront/README.md)做 p44 发布预检，并写明只做预检：不部署、不上传、不失效、不打标签，结果汇报后等单独批准。预检没达到门槛之后，运营方选了「按建议重定」。本记录覆盖预检和这次重定基线，不含发布。

运营方原先提到可以顺带的两件事（PR #72 的 2 行记录、PR #77 的 D1 与四项确认补记），问过之后运营方两项都选「这次先不带」，本次没有改动相关记录。

## 结论与依据

**基线核对。** 沙盒外 `git fetch origin`：`origin/main` = `2e8a5fd8aeab9fa0327b4d78bbaf46bf2173b814`（PR #77 的合并提交），最新发布标签 `cloudfront-2026-11-30-p43`。`gh pr list --state open` 返回为空。

**预检构建。** 发布工作树 `~/我的项目/sairn-release-p44-1204` 分离检出 `2e8a5fd8a`，`apps/terminal/.env.local` 只软链到主检出、没有读内容。Node 22.15.0、pnpm 10.21.0，`pnpm install --frozen-lockfile --prefer-offline`，`pnpm chart:fetch`（1163 个文件）。身份 `SAIRN_BUILD_SHA=2e8a5fd8aeab9fa0327b4d78bbaf46bf2173b814`、`SAIRN_RELEASE_ID=cloudfront-2026-12-04-p44`，没有固定构建时间。开关与 p40–p43 的记录相同：`VITE_HYPERLIQUID_TESTNET=`、`VITE_MOBILE_PAIRING_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_MAINNET_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_TESTNET_ENABLED=false`、`VITE_CCTP_EXTERNAL_DEPOSIT_TESTNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_MAINNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_TESTNET_ENABLED=true`。

`pnpm build`、`build:lambda`、`deploy.mjs check-lambda` 都退出 0。477 个 chunk，无循环静态导入，预算脚本没有报超出。余量按各项上限（基线加允许增量）减读数计算：

| 预算 | 读数 | 上限 | 余量 | 门槛 | 结论 |
| --- | ---: | ---: | ---: | ---: | --- |
| 总量 | 3,750,803 | 3,751,608 | 805 | 1,000 | 不通过，差 195 |
| 静态交易启动 | 1,693,420 | 1,696,176 | 2,756 | 200 | 通过 |
| 手机运行时增量 | 124,951 | 126,127 | 1,176 | 200 | 通过 |
| 桌面运行时增量 | 213,835 | 214,163 | 328 | 200 | 通过 |
| `trade-terminal-page` | 132,018 | 132,872 | 854 | 200 | 通过 |
| `token-selector-popup` | 16,217 | 16,721 | 504 | 200 | 通过 |
| `api-wallet` | 19,651 | 19,967 | 316 | 200 | 通过 |
| `fundingHistory._address` | 6,194 | 8,320 | 2,126 | 200 | 通过 |
| `tradeHistory._address` | 7,590 | 9,873 | 2,283 | 200 | 通过 |
| `historicalOrders._address` | 7,310 | 9,663 | 2,353 | 200 | 通过 |
| `leaderboard` | 12,985 | 13,583 | 598 | 200 | 通过 |
| `staking` | 24,723 | 25,631 | 908 | 200 | 通过 |
| `vaults-page` | 31,600 | 31,733 | 133 | 200 | 不通过，差 67 |
| `fundingComparison` | 10,555 | 12,633 | 2,078 | 200 | 通过 |
| `funding-history-panel` | 9,485 | 10,161 | 676 | 200 | 通过 |
| 最大 chunk（raw / gzip） | 1,414,290 / 411,428 | 4,050,000 / 1,200,000 | | | 通过 |

其它检查：`_shell.html` 里 `gatu.ai` 无匹配，`assets/` 下含 `gatu.ai` 的文件 0 个；`dist-lambda` 只有 `index.mjs`（236,072 字节）与 `csp-report.mjs`（4,016 字节），`check-lambda` 输出 `Lambda entries are self-contained: index.mjs, csp-report.mjs`；`build-meta.json` 的提交、发布号与三个闸门（`mobileSync.enabled`、`cctpDeposits.mainnetSponsoredWallet`、`privyFiatFunding.mainnet`）都是预期值。

**重定基线。** 我向运营方报了两项差值，建议总量基线 +500、`vaults-page` 基线 +150，另一条路是先削减体积；运营方回复「按建议重定」，提交 `6fe6a5abf` 按这两个数改。推送前的 Codex 只读审查（见下）指出：+500 之后发布配置余 1,305，而手册第 8 节记录同一份代码换构建身份后总量可差约 470–550 字节，合入后在新提交上重新预检可能再次低于 1,000。我把这一点连同「改为 +1,000」和「保持 +500」两个选项问了运营方，运营方选「改为 +1,000（推荐）」。两个数都是我提的整数，不是某个改动的测量增量：

- 总量 `totalGzipBaselineBytes` 3,741,608 → 3,742,608（+1,000）。
- `vaults-page` `baselineGzipBytes` 28,733 → 28,883（+150）。

同一提交的协议构建（本会话的工作树，无 `.env.local`，构建前 `git status` 为空，复现规则的固定身份，配对关、开各构建一次，都退出 0）与改后的余量：

| 预算 | 配对关 | 配对开 | 发布配置 | 改后余量（关 / 开 / 发布） |
| --- | ---: | ---: | ---: | --- |
| 总量 | 3,747,759 | 3,750,518 | 3,750,803 | 4,849 / 2,090 / 1,805 |
| `vaults-page` | 31,610 | 31,601 | 31,600 | 273 / 282 / 283 |

完整读数表与来由在[性能基线](../../terminal-performance-baseline.md)的「Total and `vaults-page` re-baseline before release p44」一节。

## 验证与限制

- 改后用新基线对配对开的协议产物重跑 `check-client-bundle-budget.mjs`，退出 0。配对关的产物已被第二次构建覆盖，没有用新基线重跑；它的余量是按读数算的。
- 在本工作树（Node 22.15.0）运行：`node --test scripts/check-client-bundle-budget.test.mjs` 19 项通过；`pnpm memory:check` 输出 `Work-memory records verified.`；`pnpm memory:test` 12 项通过；`git diff --check` 无输出。这些是对 `6fe6a5abf` 的工作区跑的；审查之后的修改提交前又跑了一遍，结果相同（见该提交之后的 PR 描述）。`biome check` 对 `scripts/check-client-bundle-budget.mjs` 报「No files were processed」：这个文件不在 Biome 的检查范围内。没有跑终端单测与浏览器套件：改动只有预算脚本里的两个数、注释和文档。
- **Codex 只读审查**（手册第 7 节，`gpt-6.2-sol`、`low`，一轮，审 `6fe6a5abf`）：8.0/10，1 项 major、4 项 minor、1 项 nit，预算数字与跨文档算术逐项验算一致。处理：major（重定基线缺少规则要求的记录）成立，基线文档补了完整构建命令、图清单、路由预加载字节（配对关的产物已被覆盖，写「not read」）与静态加运行时合计；minor「没有 CI 身份复测」成立，没有补测，写进了未做项，以 PR 的 `Production Builds` 读数为准；minor「`vaults-page` 暂缓的出处指错、与持仓修复一节的桌面运行时结论冲突」成立，已改出处并写明发布预检按发布配置判定；minor「四项检查没有出处」成立，即上一条；minor「最小整数缺少依据」成立，引出上面总量改为 +1,000 的决定，措辞同时改掉；nit「上一节」指代错误成立，已改。修改之后没有再审。
- 每种状态只构建了一次。性能基线文档里紧接在本次一节下面的持仓修复重定一节，记录过同一棵树配对关的总量两次读数最多差 636 字节。
- `thread: null`：没有取得本会话的任务标识。
- `vaults-page` 自 2026-12-02 上调以来约 320 字节的增长来自哪些 PR，没有测量。
- 桌面运行时增量没有动：协议构建配对关余 165、配对开余 278，发布配置余 328。配对关的读数在已记录的波动范围内，PR 构建仍可能在没有源码改动时在这一项失败。
- `vaults-page` 发布配置余 283，只比门槛多 83；单个 chunk 随构建身份浮动多少没有测量。
- 没有做任何 AWS 操作，没有打标签，没有发布。

## 后续与替代关系

- 这次改动合入 `main` 之后，p44 要在新的 `main` 提交上重新预检：`~/我的项目/sairn-release-p44-1204` 里的产物是 `2e8a5fd8a` 的构建，身份与要发布的提交不符，不能直接发布。
- 发布本身等运营方单独批准。
- PR #72 的 2 行记录与 PR #77 的 D1、四项确认补记没有处理，等运营方另行说明内容。
- 本记录不取代任何记录。
