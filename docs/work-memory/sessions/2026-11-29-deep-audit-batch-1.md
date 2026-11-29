<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-deep-audit-batch-1",
  "date": "2026-11-29",
  "title": "深度审计 Batch 1：七项纯代码修复",
  "kind": "task",
  "status": "recorded",
  "topics": ["hyperliquid-api", "account-funding", "static-hosting", "pr-review"],
  "summary": "深度审计第 4 节 Batch 1 的七项修复各成一个提交、一个分支，基线 main 893cc6ff，经 PR #35 到 #41 全部并入 main（0b95360f）；期间交易页静态启动的包体基线重定了一次（PR #43）。历史翻页与导出共用每分钟 720 权重的节流器，恢复宿主只在 Review 打开时轮询，错误上报按 IPv4 或 IPv6 /64 限额，资产占位坏记录自愈，活跃 TWAP 的提示更正，CI 补跑一份 Node 测试，删掉桶文件的死转出并更正 ADR 0007。限流与并发规则只采信官方文档；没有真实限流、真机或 AWS 侧核实。",
  "thread": null,
  "baseCommit": "893cc6ff",
  "commits": [],
  "sources": [
    { "path": "docs/trading-toolbar-redesign.md" },
    { "path": "docs/twap-regression-tests.md" },
    { "path": "docs/runtime-guardrails.md" },
    { "path": "docs/adr/0007-csp-report-only-hardening.md" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits" },
    { "url": "https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html" }
  ],
  "supersedes": []
}
-->
# 深度审计 Batch 1：七项纯代码修复

## 背景与范围

同步记录，2026-11-29，没有任务标识。

- **来源**：`DEEP_AUDIT_REPORT.md` 第 4 节的 Batch 1 清单。这份报告在本地分支 `claude/deep-audit-2026-11-29` 的仓库根目录，写这条记录时没有推送，也没有并入 `main`。代码和文档里出现的「2026-11-29 深度审计条目 P1-01 / P2-xx」指的就是它；报告并入之前，以本记录为准。
- **运营方的要求**：每项修复一个独立提交，在各自的工作树里做，基于 `origin/main` `893cc6ff`；先补复现测试再修；外部平台规则只采信官方文档，每个问题最多检索两次；全部完成后由只读子代理对抗复核；不推送、不开 PR、不改 `main`，汇总表确认后再操作。
- **分工**：前六项的第一版提交由同一天较早的一次会话（Claude Opus 5.5）完成，第七项当时停在未提交状态。本次会话（Claude Fable 5.2）没有重做，逐项读了 diff，独立复跑红绿、类型检查和测试，补完第七项，并按复核结论修改了其中四个提交（见下）。
- **范围之外**：Batch 2 及以后的条目；任何 AWS、Cloudflare、Privy、GitHub 设置；官网的 `feat/site-*` 分支。

## 结论与依据

### 七项修复

提交号是写记录时的本地提交，推送前如再修改会变；合并后以 Git 历史为准。

| 条目 | 分支 | 本地提交 | 改动 |
| --- | --- | --- | --- |
| P1-01 | `claude/batch1-funding-history-pacing` | `f55cc922` | 新增 `lib/trade/history-walk-pacer.ts`：每个网络、每个标签页一个节流器，资金费历史窗口、资金费导出、成交导出、TWAP 成交导出和充提记录导出共用每分钟 720 权重；没有 `Retry-After` 的 429 等 60 秒。TWAP 导出原来的专用节流器并入 |
| P2-01 | `claude/batch1-recovery-history-on-review` | `faf52114` | `FundsActionRecoveryHost` 的两条历史查询只在 Review 弹层打开、且标记带基线时启用 |
| P2-03 | `claude/batch1-error-report-client-key` | `13a92506` | 错误上报的单客户端限额键改用 `toClientIpKey(...).key`：IPv4 整个地址，IPv6 取 /64，IPv4 映射地址按 IPv4 计 |
| P2-06 | `claude/batch1-order-asset-lock-self-heal` | `819db69c` | 资产占位记录不是 JSON 或不合本版本格式时，本次按不可用处理并删除该键；`version` 高于本版本的记录原样保留 |
| P2-04 | `claude/batch1-active-twap-feedback` | `41c377a6` | 市价平仓和反手遇到同一市场有运行中的 TWAP 时，原因从 `blocked-market` 改为 `active-twap` |
| P2-08 | `claude/batch1-ci-node-tests` | `8cde5987` | `terminal-tests` 补跑 `deploy/resolve-client-asset.test.mjs`；两个工作流的 `paths` 补上 `scripts/fetch-chart-library.mjs`；`scripts/ci-workflows.test.mjs` 新增两条用例钉住这两点 |
| P2-15（环 a）与 P2-02（文档） | `claude/batch1-barrel-cycle-and-adr0007` | `428efd6c` | 删掉 `lib/hyperliquid/index.ts` 对 `useDeposit` 的转出，新增 `module-import-cycle-contract.test.ts`；ADR 0007 追加一条更正 |

七个分支两两合并没有冲突（`git merge-tree`）。

### 外部规则的依据

- **Hyperliquid 限流**（[Rate limits and user limits](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits)，2026-11-29 读取）：每个 IP 的 REST 请求共享每分钟 1,200 权重，交易所动作也计入；没有另外列出的 Info 请求权重是 20；`userFunding`、`userFillsByTime`、`userTwapSliceFillsByTime` 等接口每返回 20 条另加权重。`userNonFundingLedgerUpdates` 不在按条数加权的名单里，所以充提记录导出每页按 20 计。文档没有写不满 20 条怎么计、页大小、`Retry-After`，代码里这几处仍是保守取值或观察值。
- **AWS Lambda 并发**（[Lambda concurrency](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)，同日读取）：账户并发上限按区域计，没有预留并发的函数共用剩余的未预留并发池，用完时被限流。ADR 0007 的更正引用了原文。页面没有提 WAF，ADR 里关于 WAF 的那一句已标明是推断。

### 与报告不同或需要知道的地方

- **P1-01 的充提记录导出**：报告建议「顺带接入」，第一版提交把它留在外面，理由是名单里没有这个接口。本次按文档写明的基础权重 20 接入，没有猜按条数的权重。
- **P1-01 的预算不是硬上限**：节流器的检查不是预占，每多一条同时运行的翻页，窗口最多多超出它的一页。这是 TWAP 导出原有的已记录限制，共用之后可能同时运行的翻页变多。节流也只在一个标签页内有效，多个标签页或同一出口 IP 的多台设备仍会叠加。
- **P2-06 保留了报告的设计**：`version` 更高的记录本版本不删、不写，也不按它的过期时间清理。复核子代理指出，这样的记录会让该账户在该资产上一直不可用，而修复前它会被删掉。没有改，理由是删掉或按未知格式解析过期时间都可能放行本应被占位挡住的下单；目前没有任何版本写这种记录，以后改格式应当换键名或迁移。这个取舍已写进 `docs/runtime-guardrails.md`，需要运营方知情。
- **P2-15 的环契约只扫终端源码**：报告的完整设计还包括 `packages/hl-react`、`packages/ui` 和「包不得导入应用」的断言，以及环 (b)（`MarketsInfoProvider` 与 `useMarketsInfo`）。这些属于 Batch 2；环 (b) 在测试里登记为已知。
- **P2-02 只更正了文档**：没有执行任何 AWS 操作，也没有在 AWS 上核实当前的并发配置。
- **P2-04 没有改文案**：`active-twap` 的原因和文案原来就有，Close All 已在使用。

### 独立复核

只读子代理（Claude Opus 5.5）读了全部 diff 和报告对应章节，没有运行测试。没有阻断项。采纳并修改的：

- P1-01：`docs/twap-regression-tests.md` 里「最多超出一页」只对两条翻页成立，改为按同时运行的条数；同一文档的范围说明和耗时说明补了更正；`history-walk-pacer.ts` 的注释不再把充提记录导出说成按条数加权；CHANGELOG 不再写「交易照常」，改为说明只在一个标签页内节流。
- P2-01：补一条断言，弹层关闭后查询回到禁用。
- P2-06：补三条版本号边界用例（小数、字符串、更低的版本都按坏记录删除），文档写明较新版本记录的后果。
- P2-02：ADR 里关于 WAF 的一句标为推断，并补上账户并发按区域计的原文。

没有采纳的见「后续」。

## 验证与限制

全部在本机 macOS、Node 24.15.0 上运行，日期 2026-11-29。

**先红后绿**（把修复还原或做变异，对应用例必须失败；恢复后通过）：

| 条目 | 还原或变异 | 红 | 绿 |
| --- | --- | --- | --- |
| P1-01 | 去掉 `pacer.acquire`；资金费导出改回直接请求；429 回退改回 10 秒；充提记录导出改回直接请求 | 9 条、1 条、3 条、1 条失败 | 5 个文件 76 条通过，补漏后另 5 个文件 45 条通过 |
| P2-01 | 宿主文件还原到父提交；去掉「弹层打开」条件 | 3 条、2 条失败 | 18 条通过 |
| P2-03 | `server.ts` 还原到父提交 | 2 条失败 | 10 条通过 |
| P2-04 | 两个 hook 还原到父提交 | 3 条失败 | 81 条通过 |
| P2-06 | `order-asset-lock.ts` 还原到父提交；把任何其他版本都当作较新版本 | 2 条、3 条失败 | 11 条通过 |
| P2-08 | 两个工作流文件还原到父提交 | 新增的 2 条失败 | `node --test` 3 个文件 59 条通过 |
| P2-15 | 恢复 `index.ts` 的转出 | 环契约 1 条失败 | 2 条通过 |

P2-06 的第三条用例（版本 1、内容不合法的记录被删除）在修复前就通过，它钉住的是原有行为。P2-04 的反手用例原来写成 `await expect(act(...)).rejects.toThrow(...)`：还原修复时断言失败只被 Vitest 报成未处理的拒绝，运行以非零退出，但这条用例本身显示通过。本次把它改成先捕获再断言，还原后按用例名失败。仓库里其他同样写法的用例没有动。

**逐分支**：六个终端分支的 `pnpm --filter @sairn/terminal typecheck` 都是 0 个错误（P1-01 在补漏后重跑过；P2-04 在改测试后重跑过；P2-01、P2-06 后来只改了测试和文档，改后的内容由下面组合树的类型检查覆盖）。Biome 对各分支改动的 TypeScript 文件无问题；`scripts/` 不在 Biome 的检查范围内，P2-08 的测试文件没有经过 Biome。

**全量终端 Vitest**（`pnpm --filter @sairn/terminal test`）：

- 沙箱内第一轮，六个终端分支各跑一次：每个分支都只有 `vite-development-cache.test.ts` 一条失败，报 `listen EPERM: operation not permitted 127.0.0.1:5173`，是命令沙箱不允许监听本地端口；P1-01 那一次另有 `mobile-agent-sync-modal.test.tsx` 一条等待超时，同一用例在其余五个分支和之后的重跑里都通过，没有再查原因。
- 沙箱外重跑：P1-01 `f55cc922` 822 个文件 12,712 条通过、1 条跳过；P2-06 `819db69c` 821 个文件 12,707 条通过、1 条跳过；P2-01、P2-03、P2-04、P2-15 只重跑了被沙箱挡住的那一个文件，各 1 条通过。P2-01 `faf52114`、P2-03、P2-04 的其余用例以沙箱内那一轮为准（分别 12,703、12,702、12,700 条通过；P2-04 那一轮跑的是改测试之前的 `af39677f`）；P2-15 沙箱内那一轮跑的是 `a3536669`，之后只改了 ADR 的文字。

**组合树**：七个分支依次用 `git merge-tree` 合并得到树 `eedd5f7f`，放在一个没有分支的游离工作树里，只用于本地验证，不推送。在它上面：`pnpm typecheck`（hl-react、ui、terminal）0 个错误；Biome 检查 25 个改动的 TypeScript 文件无问题；`node --test scripts/ci-workflows.test.mjs deploy/resolve-client-asset.test.mjs scripts/fetch-chart-library.test.mjs` 59 条通过；全量终端 Vitest 823 个文件 12,725 条通过、1 条跳过；`git diff --check` 干净。这次运行之后 P2-04 的反手用例又改了一处（见上），组合树随之变为 `71919bae`，区别只有那一个测试文件；它没有在组合树上重跑，只在 P2-04 的分支上跑了两个测试文件（81 条通过）和类型检查。

**本记录**：`pnpm memory:check` 通过，`pnpm memory:test` 12 条通过；记录所在分支 `claude/batch1-work-memory-record` 只有这一个文件。

**没有验证的**：

- 没有对真实的 Hyperliquid 接口做限流测试，节流只在假时钟和假定时器下验证；实际每页权重、429 是否带 `Retry-After` 没有观察。
- 资产占位的用例是 jsdom 加模拟的 Web Locks，不能证明真实多标签页下的行为。
- 没有浏览器、真机或钱包验收，没有生产构建，没有运行浏览器回归套件。
- 没有访问 AWS：ADR 0007 的更正依据仓库里的发布手册和 2026-09-14 的记录，不是当前配置。
- CI 没有跑过：分支没有推送。

### 推送、CI 与合并之后（2026-11-29 补记）

上面各段写于推送之前，保留原样；这里记之后发生的事。

- **推送与 PR**：运营方确认汇总表后，八个分支推送并各开一个 PR：#35（P1-01）、#36（P2-01）、#37（P2-03）、#38（P2-06）、#39（P2-04）、#40（P2-08）、#41（P2-15 与 P2-02）、#42（本记录）。提交号与上表一致。
- **CI**：#36 到 #41 的检查全部通过（#40 只触发 4 项，其余各 7 项）。#42 只改文档，没有工作流被触发。#35 有一项失败：开启配对的生产构建里，交易页静态启动读 1,687,661，比基线 1,677,641 多 10,020，超出 10,000 的允许增量 20 字节；关闭配对的构建和其余检查通过。
- **原因**：`main` `893cc6ff` 自己只剩约 183 字节（#40 没有改客户端代码，读 +9,817）。同一天七个 PR 的读数在 +9,595 到 +10,020 之间，只改服务端处理函数的 #37 读 +9,687，比 #40 低 130。余量已经小于同样代码两次构建之间的差。这是从 CI 读数作出的归因，没有逐文件比较。
- **合并**：运营方同意先合并全绿的 PR、再单独重定基线、最后让 #35 重跑。#41、#36、#37、#38、#39、#40、#42 依次用合并提交并入，`main` 到 `ab46a905`。#35 没有合并。
- **重定基线**（分支 `claude/bundle-budget-rebaseline-2026-11-29`）：在 `main` `ab46a905` 的独立工作树里，用 Node 22.15.0、pnpm 10.21.0、没有 `.env.local`、`NITRO_PRESET=node-server` 和复现规程的固定构建身份，开启配对和关闭配对各构建一次。读数和表格在 [启动性能基线](../../terminal-performance-baseline.md) 的 2026-11-29 一节。交易页静态启动的基线从 1,677,641 改为关闭配对的实测值 1,686,176，允许增量仍是 10,000。改完后用同样的输入把两种状态各重建一次，整条构建链跑到结束：关闭配对读 +0，开启配对读 +1,155（余 8,845），其余读数与改之前逐项相同。`node --test scripts/check-client-bundle-budget.test.mjs scripts/ci-workflows.test.mjs` 41 条通过。
- **只改了一项**：动手前曾向运营方说四项（总量、静态启动、手机和桌面运行时增量）一起重定。#41 合并后总量降了约 4,000，余量回到 5,106（开启配对）；手机运行时增量余 1,113，桌面余 3,261。按「不能只为让 CI 变绿而改数字」的规则，这三项没有动。
- **仍然偏紧、没有处理的**：`trade-terminal-page` 只剩 141（关闭配对）和 148（开启配对）字节，低于发布预检要求的 200；`vaults-page` 剩 363。
- **没有验证的**：#35 的增量没有用固定身份实测，只有 CI 读数（比 #40 多 203）；没有浏览器测量。

### 收尾（2026-11-29 补记）

- **#43**：两种配对状态的生产构建和终端测试两个分片共四项检查通过后，运营方同意合并，`main` 到 `79cb4c80`。
- **#35**：把 `main` 普通合并进分支（合并提交 `c74f0bf1`，没有强推），本地类型检查 0 个错误，节流相关的 7 个测试文件 83 条通过。CI 七项全部通过，其中开启配对的生产构建读交易页静态启动 1,687,386，比新基线多 1,210（余 8,790），客户端总量比基线多 4,754。运营方同意后合并，`main` 到 `0b95360f`。这个 PR 因此有两个提交：修复提交 `f55cc922` 和上面的合并提交。
- **状态**：七项修复、本记录和重定基线都在 `main` 上，没有未合并的 PR。没有发布：线上仍是 `cloudfront-2026-11-15-p42`。
- **P2-06 的取舍**：随 #38 并入。汇总表和 PR 正文里各说明过一次，没有收到改动要求；这不等于运营方明确认可。

## 后续与替代关系

- 七个分支和本记录的分支都在本地，等运营方确认汇总表后再决定推送和开 PR；每个分支一个 PR 还是合成一个，由运营方定。
- 复核提出但没有做的小项：账本导出里的一次 `subAccounts` 请求不经过节流器；错误上报没有为「解析不了的地址各自计数」加用例；`scripts/ci-workflows.test.mjs` 读 `paths` 的正则也会读到 `push.tags` 下的条目，带通配符的输入不检查；`module-import-cycle-contract.test.ts` 没有加入 AGENTS.md 的分组清单（CI 会跑全部 Vitest 文件）。
- Batch 2 接着做：环 (b) 与包级的环契约、P2-02 的 AWS 侧处置（需要运营方逐项批准）。下次先读报告第 4 节和本记录。
- 2026-11-29 补记：上面第一条已经过时，推送、合并和重定基线的经过见「推送、CI 与合并之后」。重定基线的 PR 合并后，把 `main` 合进 #35 的分支让 CI 重跑，通过后由运营方决定合并。`trade-terminal-page` 的余量要在下次发布预检前处理。
- 2026-11-29 收尾补记：上一条里「让 #35 重跑、由运营方决定合并」已经完成，见「收尾」。仍然留着的是 `trade-terminal-page` 与 `vaults-page` 的包体余量、复核提出但没有做的小项，以及 Batch 2。
- 没有被本记录替代的旧记录。
