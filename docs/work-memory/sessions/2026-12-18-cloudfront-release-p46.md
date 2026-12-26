<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-18-cloudfront-release-p46",
  "date": "2026-12-18",
  "title": "CloudFront 生产发布 p46（打开 AI 交易入口）",
  "kind": "task",
  "status": "verified",
  "topics": ["static-hosting"],
  "summary": "运营方批准发布 p46 并打开 AI 交易入口开关。重定总量基线的 PR #119 合入后，main 8be6c09e5 用正式身份预检通过（总量余 1,844，最小的 vaults-page 余 256），这份产物用 sairn-edge 身份直接发布为 cloudfront-2026-12-18-p46：functions → lambda（版本 4，探活通过）→ sync（1,689 次上传，闸门行 ai-trading=on ai-auto-trading=off）→ 两次失效 → verify（主网 17/17、测试网 18/18，均一次通过）。CSP 覆盖 33 步无违规；线上 /agents 与 /agents/order 另做了一次脚本读取，无违规。附注标签已推送。第一阶段打开开关之前的验收没有做完，运营方知情后单独批准这一次开着入口发布，发布规则不变；没有真机验收，没有钱包登录与任何资金流程。",
  "thread": null,
  "baseCommit": "8be6c09e5",
  "commits": [],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-18-p46-precheck-total-rebaseline.md" },
    { "path": "docs/work-memory/sessions/2026-12-07-cloudfront-release-p45.md" },
    { "path": "docs/work-memory/sessions/2026-12-18-remote-mcp-first-launch.md" },
    { "path": "docs/adr/0065-agents-entry-and-confirm-link.md" },
    { "path": "docs/agent-handbook.md" },
    { "path": "deploy/cloudfront/README.md" },
    { "url": "https://app.sairn.ai/build-meta.json" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/119" }
  ],
  "supersedes": []
}
-->
# CloudFront 生产发布 p46（打开 AI 交易入口）

## 背景与范围

运营方 2026-12-18 批准合并 PR #117（Sairn for Agents 第一阶段）、发布终端并打开入口开关；预检没过之后批准重定基线，并在 PR #119 等 CI 时回复「继续，CI 通过后合并并发布 p46」。合并 PR #117、第一次预检和重定基线见[预检与重定记录](2026-12-18-p46-precheck-total-rebaseline.md)；本记录覆盖 PR #119 的合并、第二次预检和 p46 发布。

这次发布与往次有一处不同：构建带 `VITE_AGENTS_ENABLED=true`，上传带 `--allow-ai-trading`，线上第一次出现「AI 交易」入口（[ADR 0065](../../adr/0065-agents-entry-and-confirm-link.md)）。`VITE_AGENTS_AUTO_ENABLED` 不在批准范围内，保持 `false`。

开入口之前，Agent 向运营方说明过第一阶段计划自己列的开闸前提还没有做：协议测试、三个 AI 客户端接入、真实钱包走通一遍。运营方知情后决定开着入口发布。这是运营方的决定，不代表那些前提已经满足。

除第一阶段之外，p45（`577d2ad3e`）之后合入 `main` 的其它改动也随这次上线：`git log --merges --first-parent 577d2ad3e..8be6c09e5` 列出 23 个合并提交，其中 #117 和 #119 属于本次任务，其余 21 个是这次任务之前已经合入的 PR。本记录没有逐个核对那些 PR 各自的验证。

## 结论与依据

**合并 PR #119。** 来源任务报告：合并前用 PR 读取工具查到头是 `b969f474d`，4 项检查通过、0 项待定、0 项失败，没有评论和未解决的讨论，没有开自动合并；工具输出没有另存。用合并提交合入，`origin/main` = `8be6c09e58ae3faf41e4148695e56fd8ccd88073`，这一点可以从 Git 历史核对。当时开着的另一个 PR 是 #118，没有合并，不在这次发布里。

**预检（也是发布构建）。** 发布工作树 `~/我的项目/sairn-release-p46-1218` 分离检出 `8be6c09e5`，`apps/terminal/.env.local` 只软链到主检出、没有读内容。Node 22.15.0、pnpm 10.21.0。依赖和图表库是合并 PR #117 之前装的，之后没有重装：`8be6c09e5` 相对当时的提交只改了预算脚本和两份文档，`pnpm-lock.yaml`、根目录与终端的 `package.json` 没有变化（`git diff --quiet` 核对）。身份 `SAIRN_BUILD_SHA=8be6c09e58ae3faf41e4148695e56fd8ccd88073`、`SAIRN_RELEASE_ID=cloudfront-2026-12-18-p46`，没有固定构建时间。开关与 p45 相同，另加两个：`VITE_HYPERLIQUID_TESTNET=`、`VITE_MOBILE_PAIRING_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_MAINNET_ENABLED=true`、`VITE_CCTP_SPONSORED_DEPOSIT_TESTNET_ENABLED=false`、`VITE_CCTP_EXTERNAL_DEPOSIT_TESTNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_MAINNET_ENABLED=true`、`VITE_PRIVY_FIAT_FUNDING_TESTNET_ENABLED=true`、`VITE_AGENTS_ENABLED=true`、`VITE_AGENTS_AUTO_ENABLED=false`。

`pnpm build`、`pnpm --filter @sairn/terminal build:lambda`、`node deploy/cloudfront/deploy.mjs check-lambda` 都退出 0。489 个 chunk，无循环静态导入。余量按各项上限（基线加允许增量）减读数计算，读数来自构建后对同一份产物重跑 `check-client-bundle-budget.mjs` 的输出（退出 0）：

| 预算 | 读数 | 上限 | 余量 | 门槛 | 结论 |
| --- | ---: | ---: | ---: | ---: | --- |
| 总量 | 3,839,032 | 3,840,876 | 1,844 | 1,000 | 通过 |
| 静态交易启动 | 1,707,798 | 1,712,290 | 4,492 | 200 | 通过 |
| 手机运行时增量 | 125,298 | 126,127 | 829 | 200 | 通过 |
| 桌面运行时增量 | 215,629 | 216,089 | 460 | 200 | 通过 |
| `trade-terminal-page` | 136,793 | 137,456 | 663 | 200 | 通过 |
| `token-selector-popup` | 16,397 | 16,721 | 324 | 200 | 通过 |
| `api-wallet` | 19,207 | 19,967 | 760 | 200 | 通过 |
| `fundingHistory._address` | 6,189 | 8,320 | 2,131 | 200 | 通过 |
| `tradeHistory._address` | 7,587 | 9,873 | 2,286 | 200 | 通过 |
| `historicalOrders._address` | 7,306 | 9,663 | 2,357 | 200 | 通过 |
| `leaderboard` | 12,980 | 13,583 | 603 | 200 | 通过 |
| `staking` | 24,673 | 25,631 | 958 | 200 | 通过 |
| `vaults-page` | 31,627 | 31,883 | 256 | 200 | 通过 |
| `fundingComparison` | 10,553 | 12,633 | 2,080 | 200 | 通过 |
| `funding-history-panel` | 9,528 | 10,161 | 633 | 200 | 通过 |

总量读数 3,839,032 比重定基线时见过的两次发布配置读数（3,838,431 与 3,838,875）都高，比较高的一次高 157 字节：同一份客户端源码，只是构建身份和时间不同。这在重定时预留的 550 字节之内。

其它检查：`build-meta.json` 的提交与发布号是上面的值，`agents` 为 `{enabled: true, autoEnabled: false}`，`mobileSync.enabled`、`cctpDeposits.mainnetSponsoredWallet`、`cctpDeposits.testnetExternalWallet`、`privyFiatFunding.mainnet`、`privyFiatFunding.testnet` 为 true，`cctpDeposits.testnetSponsoredWallet` 为 false；`_shell.html` 里 `gatu.ai` 无匹配，`assets/` 下含 `gatu.ai` 的文件 0 个；产物里没有 `.map` 文件；`dist-lambda` 里是 `index.mjs`（236,052 字节）与 `csp-report.mjs`（4,016 字节），`check-lambda` 输出 `Lambda entries are self-contained: index.mjs, csp-report.mjs`；构建后 `git status --short` 为空。旧域名、`.map` 和 `dist-lambda` 文件大小这三项，预检时读的终端输出没有留存，属于来源任务报告；发布之后在没有动过的发布工作树上重跑了一遍并存了输出，结果相同（那时 `dist-lambda` 里多了 `lambda` 步骤打出的 `index.zip`，49,567 字节）。

预检用的就是要发布的提交和正式身份，所以按手册第 8 节直接发布这份产物，没有再构建。

**发布前核对。** `git fetch origin --tags`：`origin/main` 仍是 `8be6c09e5`，没有 `cloudfront-2026-12-18*` 标签（来源任务报告：当时的输出没有留存，事后誊写在任务观察记录里）。`aws sts get-caller-identity --profile sairn-edge` 的身份是 IAM 用户 `sairn-edge`。线上两个域名的 `build-meta.json` 当时都是 `cloudfront-2026-12-07-p45` / `577d2ad3e`，没有 `agents` 字段。

**发布。** 全程用默认的 `sairn-edge` profile，在发布工作树里运行，时间为 UTC，每条命令都退出 0。

- `functions --execute --origin https://app.sairn.ai`（12:33:58–12:34:20）：渲染出 4 个当前、2 个上一版内联脚本哈希；请求函数 `gatu-terminal-request` 与响应函数 `gatu-terminal-response` 都发布到 LIVE（`LastModifiedTime` 12:34:12 与 12:34:20）。正式执行前先不带 `--execute` 跑过一次，只打印了将要执行的四条命令。
- `lambda --function-name gatu-terminal-api --origin https://app.sairn.ai --execute`（12:34:37–12:34:49）：版本 4，代码 49,567 字节，`CodeSha256=bUk0/vi3WbdOAGPW43447jA1HJvDFtMRiuXqHT6feJA=`。探活通过：`/api/health` 返回 204，`/api/geo` 返回真实结论 SG。输出共 6 行，没有环境变量。
- `sync --bucket sairn-terminal-2026 --allow-sponsored-mainnet-deposits --allow-mobile-pairing --allow-mainnet-card-funding --allow-ai-trading --execute`（12:35:13–12:37:46）：`release gates: sponsored-mainnet-deposits=on mobile-pairing=on mainnet-card-funding=on ai-trading=on ai-auto-trading=off`，1,689 次上传，结尾 `Release markers match the local build byte for byte: _shell.html, build-meta.json`。
- `invalidate`：主网 `ENSQPU35TE25` 的失效 `I2UTWB6N3MZESGI27WVCGS3NXX`（12:38:02 创建），测试网 `E25Q52RZGW9P4Q` 的失效 `IDF3CSQN8KH88XZ9J796IHP7I9`（12:38:04 创建）。
- **标签**：附注标签 `cloudfront-2026-12-18-p46` 打在 `8be6c09e5` 并推送；`git ls-remote` 核对它解引用到 `8be6c09e58ae3faf41e4148695e56fd8ccd88073`。推送之后第一次读远端失败（连 github.com 时的一次 SSL 连接错误），重试成功；这次失败和重试只记在誊写的任务观察记录里，原始输出没有留存。本地可以用 `git rev-list -n 1 cloudfront-2026-12-18-p46` 核对标签指向。

## 验证与限制

- `verify`（12:39:56 开始，主网失效创建约 114 秒后）：主网 17/17、测试网 18/18，都是一次通过、退出 0。两网的 `build metadata parity` 都是 `8be6c09e / cloudfront-2026-12-18-p46 / sponsored-mainnet-deposits=on mobile-pairing=on mainnet-card-funding=on ai-trading=on ai-auto-trading=off`。
- `node apps/terminal/tests/browser/csp-coverage.mjs https://app.sairn.ai` 退出 0，完整读过输出：33 步的 `violations` 全是 0，`scriptSrcViolations`、`otherViolations`、`consoleErrors` 都是空数组，`functional` 为 7 个桌面面板、3 个手机导航项，没有 report-only 头。两步被跳过，与 p45 相同：`desktop walletconnect` 与 `mobile chart page`。这是脚本读取，不是真人查看。这个脚本不访问 `/agents`。
- **新入口的线上读取**（临时脚本，Chromium 无头，没有进仓库；这是脚本读取，不是真人查看，也没有连接钱包）：在 1440 与 390 宽度各打开 `https://app.sairn.ai/agents` 和 `/agents/order`（不带草稿片段），四次都是 200、没有 CSP 违规事件、没有控制台错误；`/agents` 显示标题「AI Trading」和四个小节标题，页面文字里有远程地址的主机名；`/agents/order` 显示标题「Order link」。桌面交易页点开 More 菜单能看到「AI Trading」，点它到 `/agents`；手机打开左上角导航抽屉，有一个指向 `/agents` 的可见链接「AI Trading」。没有读的：带真实草稿片段的确认链接、从链接填表、强制确认、其它语言、测试网域名上的这两个页面、WebKit 与 Firefox。
- 发布后 `https://app.sairn.ai/build-meta.json` 与 `https://testnet.sairn.ai/build-meta.json` 的提交与发布号都是 `8be6c09e…` 与 `cloudfront-2026-12-18-p46`，`agents` 是 `{enabled: true, autoEnabled: false}`。`https://mcp.sairn.ai/healthz` 返回 200。
- **没有做的**：第一阶段计划列的开闸前提（协议测试、三个 AI 客户端接入、真实钱包走通一遍）；真机验收；钱包登录与任何资金流程；AI 客户端连正式地址起草、再在线上确认的整条链路；iOS Safari 与跨版本首次导航的 Service Worker 验收；没有演练回滚。远程地址一侧没有做的项目见[首次上线记录](2026-12-18-remote-mcp-first-launch.md)（压测等）。
- 推送标签触发的 `Production Builds`：发布之后用 `gh run list` 读到这次运行在 `8be6c09e5` 上完成且成功（输出存进了下面的证据目录）。它证明的是这个提交在 CI 身份下能构建并通过预算，不是线上验收。
- 随这次上线的其它 21 个 PR 没有在这次任务里另做验收，各自的验证见它们的记录。
- 证据：预算输出、各步骤的输出（脱敏，`sync` 只留开头、闸门行、上传行数与结尾）、发布后重跑的产物检查、标签触发的 CI 运行结果、两个线上读取脚本及其结果、本地 `build-meta.json` 和一份事后誊写的任务观察记录，放在主检出的 `.worklog/2026-12-18/2026-12-18-cloudfront-release-p46/`（Git 忽略，只在本机，仅作查找线索）。下面这些只有那份誊写记录、没有原始输出，属于来源任务报告：合并前 PR #119 的状态、各步骤起止时间、`sts` 身份、Lambda 更新后的配置读数、`sync` 的上传次数、发布前后线上 `build-meta.json` 与远程地址健康检查的读数、标签的远端核对及其一次失败重试、发布前 `origin/main` 与标签的核对。
- **随本记录提交的文档改动**（两份决策记录的状态行、决策索引、发布手册的闸门表、工作手册第 8 节关于两个开关的一段、更新日志里第一阶段那一条）在记录分支的工作区（Node 22.15.0）跑过：`pnpm test:cloudfront` 182 项通过；`node --test scripts/*.test.mjs` 106 项通过；`pnpm memory:test` 12 项通过；`git diff --check` 无输出。`node scripts/work-memory.mjs --check` 在这个工作区不通过：一份旧记录引用的 `apps/website/scripts/content-rules/protocol-use.mjs` 已被删除（`main` 上同样失败，本次没有修），另一份记录引用的图表库文件在这个没有装图表库的工作区里不存在。两个路径各临时放一个空文件再跑，输出 `Work-memory records verified.`，随后删掉了空文件；这只说明除这两处之外的记录（含本记录）通过校验。没有跑终端单测与浏览器套件：改动只有文档。
- **验收。** 本记录和随它提交的文档改动在提交前由 GPT Astra 6.3 做只读对抗性验收，三轮。第一轮不通过：1 项 must（几项检查结果没有标明证据来源）、2 项 should（欠着的验收写得比计划窄；下一次发布怎么处理入口开关与工作手册冲突）。第二轮不通过：2 项 should（发布前标签核对的证据归属；发布手册里自动交易一行的「同上」有歧义）。五项都认可并修改，没有分歧。第三轮通过，另有 1 项 note（自动交易一行「没有任何代码读取它」说得过宽），也已改。验收没有联网，没有重跑构建、发布、浏览器脚本和测试；它的结论只覆盖这次文档改动，不代表阶段 1 已满足打开开关之前的验收。
- `thread: null`：没有取得本会话的任务标识。`commits` 为空：记录写在提交之前。
- 余量偏小的几项，下一次发布预检先看：`vaults-page` 余 256、`token-selector-popup` 余 324、桌面运行时增量余 460。

## 后续与替代关系

- 回滚用的上一版产物是 `~/我的项目/sairn-release-p45-1207`（p45）。它的 `build-meta.json` 没有 `agents` 字段，按关闭处理，所以回滚到它时不带 `--allow-ai-trading`；回滚之后线上不再有「AI 交易」入口；远程地址不受终端回滚影响，要不要停用另行决定。
- 入口开关不在「三个闸门默认全开」的决定里，长期规则没有变（[工作手册](../../agent-handbook.md)第 8 节）：验收通过、运营方明确决定打开之前，发布时两个开关都显式写成空值。p46 是运营方单独批准的一次例外，只覆盖这一次。下一次发布时如果验收还没做完，按规则入口会关上、线上的入口随之消失；要继续开放，需要运营方再次明确批准。自动执行开关始终写成空值。这一点已同步写进工作手册和[发布手册](../../../deploy/cloudfront/README.md)的闸门表。
- 开闸验收仍然欠着，标准以第一阶段计划为准，不以上面向运营方说明时的三句概括为准。计划（在仓库外的开发文档里，[ADR 0065](../../adr/0065-agents-entry-and-confirm-link.md) 是它在仓库里的决策记录）要求：前置的协议测试；「阶段 1 打开开关之前」的八条验收全部满足；至少三个 AI 客户端各自从添加地址到成交走通。八条里已知没有完成的有两条：对部署后的地址发带测试账户的请求后，函数日志、CDN 日志和防火墙日志里都搜不到这个地址（只查了函数日志，另外两种日志没有开启）；用大量请求打远程地址时 `/api/geo` 照常响应（压测没有做）。这两条和远程地址一侧其它没做的项目见[首次上线记录](2026-12-18-remote-mcp-first-launch.md)。其余六条这次没有逐条对照核对，不能据本记录认为已经满足。三个客户端目前一个都没有走通到成交。另外还欠真机验收。
- 做完之前，线上的入口是在这些都没有验证的情况下开放的。
- PR #118 没有合入，不在 p46 里。
- 本记录不取代任何记录。
