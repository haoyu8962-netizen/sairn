<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-18-p46-precheck-total-rebaseline",
  "date": "2026-12-18",
  "title": "p46 发布预检与总量重定基线",
  "kind": "task",
  "status": "recorded",
  "topics": ["static-hosting"],
  "summary": "运营方批准合并 PR #117、打开 AI 交易入口开关发布终端。合并后的 main cacb6b48e 按发布配置（三闸门全开，VITE_AGENTS_ENABLED=true，自动执行开关关）预检：构建、Lambda 构建和全部预算通过，但总量只余 945（门槛 1,000），同一棵树换一个构建身份的另一次构建只余 501，按手册第 8 节算不通过。运营方批准按复现规则重定基线，没有指定数值；总量基线 +1,500 是 Agent 提的数。同一提交的协议构建（无 .env.local，固定身份，三个开关全关、全开各一次）读数已记入性能基线文档。没有做任何 AWS 操作，没有打标签；p46 要在带这次改动的提交上重新预检和构建。",
  "thread": null,
  "baseCommit": "cacb6b48e",
  "commits": [],
  "sources": [
    { "path": "docs/terminal-performance-baseline.md" },
    { "path": "scripts/check-client-bundle-budget.mjs" },
    { "path": "docs/agent-handbook.md" },
    { "path": "deploy/cloudfront/README.md" },
    { "path": "docs/adr/0065-agents-entry-and-confirm-link.md" },
    { "path": "docs/work-memory/sessions/2026-12-04-p44-precheck-total-vaults-rebaseline.md" },
    { "path": "docs/work-memory/sessions/2026-12-07-p45-release-precheck.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/117" }
  ],
  "supersedes": []
}
-->
# p46 发布预检与总量重定基线

## 背景与范围

运营方 2026-12-18 先后批准了三件事：合并 PR #117（Sairn for Agents 第一阶段）；发布终端并打开入口开关（`VITE_AGENTS_ENABLED=true`，发布时带 `--allow-ai-trading`）；预检没达到门槛之后，按[性能基线](../../terminal-performance-baseline.md)的复现规则重定基线。批准重定时没有指定数值。

开入口开关这一点，Agent 事先向运营方说明过：第一阶段计划自己列的开闸前提（协议测试、三个 AI 客户端接入、真实钱包走通一遍）还没有做。运营方在知道这一点之后确认开着开关发布。这是运营方的决定，不代表那些前提已经满足。

本记录覆盖 PR #117 的合并、预检和这次重定基线，不含发布。自动执行开关（`VITE_AGENTS_AUTO_ENABLED`）不在批准范围内，预检里是关的。

## 结论与依据

**合并。** PR #117 的头是 `0bedc872c`，用合并提交合入，`origin/main` = `cacb6b48e259348d10e5999262f2ac50888522c6`；`git diff 0bedc872c cacb6b48e` 为空，两个提交是同一棵树。这两点可以从 Git 历史核对。合并前 PR 的状态是来源任务报告：合并前一刻用 PR 读取工具查到 15 项检查通过、0 项待定、0 项失败，没有评审意见、评论和未解决的讨论，没有开自动合并；工具输出没有另存文件，可在 PR 页面核对。

**预检构建。** 发布工作树 `~/我的项目/sairn-release-p46-1218` 分离检出 `cacb6b48e`，`apps/terminal/.env.local` 只软链到主检出、没有读内容。Node 22.15.0、pnpm 10.21.0。依赖安装（`pnpm install --frozen-lockfile --prefer-offline`）和图表库（`pnpm chart:fetch`，输出为 1163 个文件）是合并之前在这个工作树检出 `0bedc872c` 时做的，检出 `cacb6b48e` 之后没有重装（同一棵树）；这两条命令的输出没有另存，属于来源任务报告。身份 `SAIRN_BUILD_SHA=cacb6b48e259348d10e5999262f2ac50888522c6`、`SAIRN_RELEASE_ID=precheck-cacb6b48e`，没有固定构建时间；发布号没有用正式的 `cloudfront-2026-12-18-p46`，因为要发布的是带这次改动的提交，不是这一个。开关与 p45 的记录相同，另加两个：`VITE_HYPERLIQUID_TESTNET=`、`VITE_MOBILE_PAIRING_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_MAINNET_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_TESTNET_ENABLED=false`、`VITE_CCTP_EXTERNAL_DEPOSIT_TESTNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_MAINNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_TESTNET_ENABLED=true`、`VITE_AGENTS_ENABLED=true`、`VITE_AGENTS_AUTO_ENABLED=false`。

`pnpm build`、`pnpm --filter @sairn/terminal build:lambda`、`node deploy/cloudfront/deploy.mjs check-lambda` 都退出 0。489 个 chunk，无循环静态导入，预算脚本没有报超出。余量按各项上限（基线加允许增量）减读数计算，读数来自构建后对同一份产物重跑 `check-client-bundle-budget.mjs` 的输出：

| 预算 | 读数 | 上限 | 余量 | 门槛 | 结论 |
| --- | ---: | ---: | ---: | ---: | --- |
| 总量 | 3,838,431 | 3,839,376 | 945 | 1,000 | 不通过，差 55 |
| 静态交易启动 | 1,707,699 | 1,712,290 | 4,591 | 200 | 通过 |
| 手机运行时增量 | 125,279 | 126,127 | 848 | 200 | 通过 |
| 桌面运行时增量 | 215,520 | 216,089 | 569 | 200 | 通过 |
| `trade-terminal-page` | 136,780 | 137,456 | 676 | 200 | 通过 |
| `token-selector-popup` | 16,393 | 16,721 | 328 | 200 | 通过 |
| `api-wallet` | 19,208 | 19,967 | 759 | 200 | 通过 |
| `fundingHistory._address` | 6,188 | 8,320 | 2,132 | 200 | 通过 |
| `tradeHistory._address` | 7,585 | 9,873 | 2,288 | 200 | 通过 |
| `historicalOrders._address` | 7,303 | 9,663 | 2,360 | 200 | 通过 |
| `leaderboard` | 12,981 | 13,583 | 602 | 200 | 通过 |
| `staking` | 24,675 | 25,631 | 956 | 200 | 通过 |
| `vaults-page` | 31,627 | 31,883 | 256 | 200 | 通过 |
| `fundingComparison` | 10,552 | 12,633 | 2,081 | 200 | 通过 |
| `funding-history-panel` | 9,525 | 10,161 | 636 | 200 | 通过 |
| 最大 chunk（raw / gzip） | 1,414,290 / 411,449 | 4,050,000 / 1,200,000 | | | 通过 |

其它检查（除 `build-meta.json` 之外，都是当时的命令输出，没有另存，属于来源任务报告）：`_shell.html` 里 `gatu.ai` 无匹配，`assets/` 下含 `gatu.ai` 的文件 0 个；产物里没有 `.map` 文件；`dist-lambda` 只有 `index.mjs`（236,052 字节）与 `csp-report.mjs`（4,016 字节），`check-lambda` 输出 `Lambda entries are self-contained: index.mjs, csp-report.mjs`；`build-meta.json` 的提交、发布号与各闸门都是预期值：`mobileSync.enabled`、`cctpDeposits.mainnetSponsoredWallet`、`cctpDeposits.testnetExternalWallet`、`privyFiatFunding.mainnet`、`privyFiatFunding.testnet`、`agents.enabled` 为 true，`cctpDeposits.testnetSponsoredWallet` 与 `agents.autoEnabled` 为 false；构建后 `git status --short` 为空。

**同一棵树的另一次构建。** 合并之前，在同一个工作树里用同样的配置试构建过 PR 的头 `0bedc872c`，身份是 `SAIRN_BUILD_SHA=0bedc872c…`（完整提交号）、`SAIRN_RELEASE_ID=trial-p46`。总量读数 3,838,875，余 501；其它各项都在门槛以上，最小的是 `vaults-page` 余 255、`token-selector-popup` 余 325、桌面运行时增量余 493。两次构建只有构建身份和构建时间不同，总量相差 444 字节。Agent 当时向运营方报的是这个 501。

**差值从哪来。** 不是第一阶段上调之后又合入了什么。那次上调的依据是 `c52c1c009` 的构建（身份 `SAIRN_RELEASE_ID=local-1`、提交号是它自己），三个开关全开时余 1,032。从 `c52c1c009` 到 `cacb6b48e`，`apps/` 下没有文件变化，`packages/` 下只有 `packages/sairn-agent`（AI 一侧的服务及其测试）变了；`apps/terminal/src` 里没有文件导入它，终端和它依赖的工作区包（`@sairn/hl-core`、`@sairn/hl-react`、`@sairn/ui`）的清单里也没有它。这一条是从差异、包清单和导入搜索读出来的，没有比对两份产物。所以那 1,032 只是一种构建身份下的余量，上面没有留出手册说的 470–550 字节身份浮动。

**协议构建。** 工作树 `.claude/worktrees/p46-total-rebaseline`（分支 `build/p46-total-rebaseline`，起点 `origin/main` `cacb6b48e`）：`pnpm install --frozen-lockfile --prefer-offline`、`pnpm chart:fetch`（输出为 1163 个文件；这两条命令的输出没有另存，属于来源任务报告）。构建脚本在第一次构建前写下的环境文件记着 Node 22.15.0、pnpm 10.21.0、提交 `cacb6b48e…`、`git status --short` 0 行、`apps/terminal/.env.local` 0 个。命令是复现规则的固定身份加三个开关：

```bash
SAIRN_BUILD_SHA=e4e09966b175679ac7e13ea192246ce27fae15b5 \
  SAIRN_RELEASE_ID=startup-guardrail-baseline SAIRN_BUILD_TIME=2026-08-27T00:00:00.000Z \
  NODE_ENV=production \
  VITE_MOBILE_PAIRING_ENABLED=false VITE_AGENTS_ENABLED=false VITE_AGENTS_AUTO_ENABLED=false \
  pnpm --filter @sairn/terminal build
```

再把三个开关都改成 `true` 跑一次，对应 `Production Builds` 的两种状态。两次都退出 0，每次构建后重跑了循环检查、预算检查和 `perf:startup`。

| 指标 | 开关全关 | 开关全开 | 上调前上限 | 上调前余量（关 / 开） |
| --- | ---: | ---: | ---: | ---: |
| 总量 | 3,833,063 | 3,838,475 | 3,839,376 | 6,313 / 901 |
| 静态交易启动（108 个文件） | 1,704,303 | 1,707,314 | 1,712,290 | 7,987 / 4,976 |
| 手机运行时增量（17 个文件） | 125,284 | 125,291 | 126,127 | 843 / 836 |
| 桌面运行时增量（34 个文件） | 215,360 | 215,594 | 216,089 | 729 / 495 |
| `trade-terminal-page` | 135,111 | 136,655 | 137,456 | 2,345 / 801 |
| `vaults-page` | 31,624 | 31,629 | 31,883 | 259 / 254 |
| chunk 数（循环检查） | 488 | 489 | | |
| `client-root` 静态闭包（39 个 chunk） | 1,323,095 | 1,324,294 | 不设门槛 | |

路由预加载（6 个文件，不设门槛）：开关全开的协议产物 543,750，预检产物 543,708；开关全关的产物已被第二次构建覆盖，没有读。资产总数：开关全关 488 个 JavaScript 加 2 个 CSS，共 490；开关全开 489 加 2，共 491；预检产物也是 491。完整的对照表在性能基线文档的「Total re-baseline before release p46 (2026-12-18)」一节。

**重定基线。** 总量基线 +1,500，由 3,829,376 改为 3,830,876，上限变成 3,840,876；允许增量 10,000 不变，其它预算都没有动。上调后的余量：协议构建开关全关 7,813、全开 2,401，预检 2,445，合并前那次试构建 2,001。

+1,500 不是某个改动的实测增量，是 Agent 提的数：两次发布配置读数里较高的是 3,838,875，手册说同一份代码换构建身份总量可差约 470–550 字节；取 500 的整数倍里最小的一个，使读数再高 550 字节时仍留得住 1,000。+1,500 时留 1,451，+1,000 时只留 951。

## 验证与限制

- 改后用新基线对开关全开的协议产物重跑 `check-client-bundle-budget.mjs`，退出 0（总量 3,838,475，比新基线高 7,599）。开关全关的产物已被第二次构建覆盖，没有用新基线重跑；它的余量是按读数算的。
- 每种状态只构建了一次。性能基线文档里 2026-12-10 的 UI 审计合入一节记录过同一棵树第二对构建的总量比第一对高 101 和 572 字节，结论是单次读数可差约 600 字节，比手册的 550 略大；按 600 算，+1,500 之后较高读数仍留 1,401。
- 协议读数与第一阶段一节里同一份客户端源码的读数不同（那边开关全关 3,833,523、全开 3,838,344，这次低 460、高 131）。两组命令差在构建身份，以及第一阶段那次像 CI 一样设了 `NITRO_PRESET=node-server` 而复现规则没有设；各占多少没有测量。
- 没有用 CI 身份复测，以这个 PR 自己的 `Production Builds` 读数为准。没有在发布配置上跑 `perf:startup`，没有浏览器计时，没有在 Linux 上跑。
- 在改动的工作区（Node 22.15.0）运行：`node --test scripts/*.test.mjs` 106 项通过、0 项失败；其中 `node --test scripts/check-client-bundle-budget.test.mjs` 单独跑 19 项通过；`pnpm memory:test` 12 项通过；`git diff --check` 无输出。这些是对提交前的工作区跑的。
- **`memory:check` 没有通过。** `node scripts/work-memory.mjs --check` 报 `ENOENT`：已有记录 `2026-12-07-website-wave2-main-sync.md` 引用的 `apps/website/scripts/content-rules/protocol-use.mjs` 已被删除。起点 `cacb6b48e` 上同样失败，与本次改动无关，本次没有修。在那个路径临时放一个空文件再跑，输出 `Work-memory records verified.`，随后删掉了空文件。这只说明除那一处旧引用之外的记录（含本记录）通过校验；仓库当前状态下这条检查是失败的，CI 不跑它。
- **验收。** 提交前由 GPT Astra 6.3 做只读对抗性验收，两轮。第一轮不通过：1 项 must（没有记下 `memory:check` 的失败）、1 项 should（合并前 PR 状态、安装与图表库文件数等超出留存的证据）、1 项 note（开关全关的资产总数没有写全）；预算数字、余量、差值和 +1,500 的理由核对一致，其它预算不需要上调。三项都认可并修改，没有分歧。第二轮通过，没有新发现。验收没有重新构建，没有跑全套测试和浏览器套件；它的结论只覆盖这次重定和配套文档，不代表 p46 预检通过，也不代表开入口开关的前提已经满足。
- 没有跑终端单测与浏览器套件：改动只有预算脚本里的一个数、注释和文档。
- **证据来源。** 四组预算输出、协议构建的环境文件、两份 `build-meta.json`、资产计数、`perf:startup` 输出、路由预加载与改后重跑的输出、两个构建脚本，以及一份事后誊写的任务观察记录，脱敏后放在主检出的 `.worklog/2026-12-18/2026-12-18-p46-precheck-total-rebaseline/`（Git 忽略，只在本机，仅作查找线索）。正文里标了「来源任务报告」的内容没有原始输出文件，只有那份誊写记录。预检和试构建的完整构建日志没有保留进去。
- 其它预算没有动。发布配置下最小的三项是 `vaults-page`（256 与 255）、`token-selector-popup`（328 与 325）和桌面运行时增量（569 与 493）；单个 chunk 随构建身份浮动多少，除这四次构建之外没有测量。
- `thread: null`：没有取得本会话的任务标识。`commits` 为空：记录写在提交之前，提交号见 PR。
- 没有做任何终端的 AWS 操作，没有打标签，没有发布。

## 后续与替代关系

- 这次改动合入 `main` 之后，p46 要在新的 `main` 提交上用正式身份重新预检：`~/我的项目/sairn-release-p46-1218` 里的产物是 `cacb6b48e` 的构建，身份与要发布的提交不符，不能直接发布。
- 发布已由运营方批准（入口开关开，自动执行开关关）；预检再不通过就停下来报告，不发布。
- 第一阶段计划列的开闸前提（协议测试、三个 AI 客户端、真实钱包走通）仍然没有做，发布不改变这一点。
- 本记录不取代任何记录。
