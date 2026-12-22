<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-website-wave2-main-sync",
  "date": "2026-12-07",
  "title": "官网第二波代码线同步 main：取回只在隔离克隆里的提交并合入 origin/main",
  "kind": "task",
  "status": "recorded",
  "topics": ["jurisdiction-marketing", "i18n-runtime"],
  "summary": "把官网第二波没进 main 的三段代码（集成分支 cf1590fb2、R14 分支 586838940、此前只存在于仓库外隔离克隆里的 10 个提交，头 7afd964b3）收成一条线，在分支 feat/site-wave2-main-sync 上用 --no-ff 合入 origin/main 的 35cb02cbd（落后的 395 个提交），合并提交 5b6a25b15。冲突两处（CHANGELOG.md、apps/website/README.md），都取两边的全部。合并后官网 test 662、build、test:dist 178 全过；品牌检查里一个终端的源码扫描测试在本机高负载下超时，放宽超时后通过，终端目录与 origin/main 相同。没有改实现代码，没有推送，CI 没有跑过。",
  "thread": null,
  "baseCommit": "7afd964b3",
  "commits": ["5b6a25b15", "35cb02cbd", "cf1590fb2", "586838940"],
  "sources": [
    { "path": "CHANGELOG.md" },
    { "path": "apps/website/README.md" },
    { "path": "apps/website/tests/markets-structure.test.mjs" },
    { "path": "apps/website/scripts/check-terminal-release.mjs" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/blob/35009f49302ef14a6fb427a715ec5a725e6acd8c/apps/website/scripts/content-rules/protocol-use.mjs" },
    { "path": "apps/website/scripts/content-rules/README.md" },
    { "path": "apps/website/src/data/market-structure.json" },
    { "path": "apps/terminal/src/lib/tests/status-motion-surface-contract.test.ts" }
  ],
  "supersedes": []
}
-->
# 官网第二波代码线同步 main：取回只在隔离克隆里的提交并合入 origin/main

## 背景与范围

运营方 2026-12-07 要求把官网第二波做完但没进 `main` 的代码送到可以请他同意推送的状态，原话：「在这里完成此任务：“官网代码线追上 main 并备好 PR”」。这是同步记录，由执行这件事的会话在当天写下。

范围只有合并、核对和记录。没有改实现代码，没有推送，没有开 PR，没有合并进 `main`，没有发布。

开始时，没进 `origin/main` 的官网代码是一条线上的三段：

| 段 | 分支 | 头提交 | 在哪里 |
|---|---|---|---|
| 1 | `feat/site-wave2-integration` | `cf1590fb2`（2026-12-01） | 本仓库本机分支，工作包 B、C、D、F 已合入（见 [集成记录](2026-11-29-website-wave2-integration.md)） |
| 2 | `feat/site-r14-protocol-terms` | `586838940`（2026-12-03） | 本仓库本机分支，在第 1 段之上多 6 个提交 |
| 3 | 无分支名（游离 HEAD） | `7afd964b3`（2026-12-05） | 在第 2 段之上再多 10 个提交，只存在于内容工作区（另一个仓库）下一个不进 Git 的隔离克隆里。按那边的评审日志，这个克隆 2026-12-04 因机器重启丢过一次，是照会话记录重建的 |

三段都没有推送过。第 3 段的头相对 `origin/main`（`35cb02cbd`）领先 118 个提交、落后 395 个，共同祖先是 `6bf37b8cc`。

## 结论与依据

### 取回第 3 段

从隔离克隆只读地 `git fetch` 进本仓库，存成本机分支 `feat/site-smoke-r14-round7`，头是 `7afd964b3`。核对：它包含 `cf1590fb2` 和 `586838940`；取之前和之后，克隆的头提交和工作区状态都没有变。这 10 个提交现在在本仓库有了第二份。

### 合入 origin/main

从 `7afd964b3` 开分支 `feat/site-wave2-main-sync`（工作树 `.claude/worktrees/site-wave2-main-sync`），`git merge --no-ff origin/main`，合并提交 `5b6a25b15`，父提交是 `7afd964b3` 和 `35cb02cbd`。没有用 rebase：任务记录和 ADR 引用分支上的提交号（[git 规则](../../../.claude/rules/git.md)）。

冲突两处，都是两边在同一位置各加了内容，取两边的全部：

- `CHANGELOG.md`：Unreleased 的 Changed 顶部。官网的两条（栏目目录、阅读导航）在前，主干的条目原样在后。
- `apps/website/README.md`：`terminal:check` 一行用主干的新注释（加了 T4 和 ADR 0062），保留本线加的 `publication:plan` 一行。

两边都改过、由 Git 自动合并的还有 `apps/website/tests/markets-structure.test.mjs`（主干加了条款点名地区的断言，本线改了快照相关的断言），靠合并后的测试验证。

主干这 395 个提交里动过官网目录的只有两个：`ad50e5e24`（发布检查加上条款点名的缅甸和乌克兰四个地区，ADR 0062）和 `fa1fd5b5f`（发布指向新的 AWS 账号）。

合并结果相对 `origin/main`（不含本记录）：349 个文件，`apps/website` 340 个、任务记录 8 个、`CHANGELOG.md`。仓库根的 `package.json` 和 `pnpm-lock.yaml` 没有改动。

提交钩子（Biome、文案提取、commitlint）跑完后没有改动任何文件：提交出来的树 `050d167870ecddfbaaf013f674a077027a118b2a` 和提交之前测试过的那一棵相同。

### 市场快照

没有刷新。这条线上的快照取数时间是 2026-12-05T07:11:30Z（第 3 段的 `7afd964b3` 刷新的，同时从 `PRE_IPO_DOCS` 删掉了交易所已不再列出的 `xyz:OURA`），7 天有效，到 2026-12-12 07:11 UTC。`origin/main` 上仍是 2026-11-28 的快照。

### 第 1 段之后的 16 个提交各是什么

这些提交改的是内容检查器的 R14（功能主张）判法、相关测试和快照，本仓库此前没有它们的任务记录。下表的「依据」一栏转述自内容工作区的 R14 评审日志（不在本仓库），本会话没有重新评审这些改动：

| 提交 | 内容 | 依据（来源：内容工作区的评审日志） |
|---|---|---|
| `14f9d7a34`、`d8f1e0742`、`9dcccd0bc`、`8c70354c7` | 描述协议机制的质押和提取不需要登记功能主张；从黑名单改成白名单，句子和整节不能提终端和界面；补针对性测试 | 运营方 2026-12-03 授权改 R14 规则和测试；两轮对抗评审后按他的决定不开第 3 轮，改为补针对性测试 |
| `b52b95253` | 补常用协议词和带修饰词的 deployer's stake | 运营方 2026-12-03 的裁决：R14 保持严格判法，只补常用词 |
| `586838940` | 补中文协议常用词 | 运营方 2026-12-03 批准 |
| `7cfa14882`、`0c037cb31`、`92ef478c7`、`e6835d571`、`d015f29e0`、`382cae46f` | 部署方「选择」预言机等协议对象不算操作指引；检查窗口和角色格不越出小节 | 运营方 2026-12-03 批准收窄「选择」的误伤。评审日志当天记的是两轮对抗评审后仍有放过的产品主张、补丁没有提交；这六个提交是之后做的，判据和「第 7 轮对抗评审」写在 `protocol-use.mjs` 开头的注释里，评审日志没有单独记下最终版的评审结论 |
| `c6932420b` | 读协议参数词，把紧跟数字的天数当数字读 | 评审日志记为开跑前运营方逐项批准的改动之一 |
| `cec328721` | 起子构建或读台账的测试保留 `WEBSITE_PREFLIGHT=1` | 预检构建暴露的问题；评审日志记了对抗评审没有放过产品主张一类的发现，没有写运营方单独批准 |
| `33833e304` | 学习目录卡片的箭头改用中性灰（ADR 0043） | 同上 |
| `7afd964b3` | 刷新市场快照，删掉 `xyz:OURA` 的配置和图标 | 2026-12-05 快照到期 |

## 验证与限制

版本：合并后的树 `050d1678`（即合并提交 `5b6a25b15`），Node 24.15.0，pnpm 10.21.0，2026-12-07，本机实跑。安装用 `pnpm install --frozen-lockfile --prefer-offline`。

| 命令 | 结果 |
|---|---|
| `pnpm --filter @sairn/website test` | 662 过 662，0 失败，0 跳过，约 368 秒 |
| `pnpm --filter @sairn/website build` | 成功，7 页；发布清单 5 个可收录页面、71 个对象 |
| `pnpm --filter @sairn/website test:dist` | 178 过 178，0 失败，0 跳过，约 109 秒 |
| `pnpm test:brand` | `brand:check` 通过，`og:check` 通过；终端的 8 个品牌契约测试文件里 64 条过 63 条，失败的一条见下 |
| `git diff --check`（合并结果） | 无输出 |

`pnpm test:brand` 里失败的是 `apps/terminal/src/lib/tests/status-motion-surface-contract.test.ts` 的「keeps every remaining spinner on the reviewed list with its count」，原因是超过 Vitest 默认的 5 秒：整组里用了约 8.0 秒，单独重跑一次用了约 9.0 秒，仍然超时。这条用例只扫描 `apps/terminal/src`，而本分支的 `apps/terminal` 和 `origin/main` 完全相同（`git diff origin/main HEAD -- apps/terminal` 为空）。当时本机平均负载约 86（别的会话在构建）。加 `--testTimeout=60000` 单独再跑，17 条全过，这一条用了约 4.2 秒。所以它是负载下的超时，不是这次合并带来的；没有在一台空闲的机器上跑出一次不放宽超时的全绿。

内容工作区那边的记录里，`i18n-review-int2.test.mjs` 在隔离克隆里一直失败一条，原因是克隆的路径带空格。在本仓库的工作树里（路径没有空格）它通过，包含在上面的 662 条里。

Claude 桌面应用的命令沙盒里这几套跑不了，上面的结果都来自沙盒外的运行：

- `astro build` 在构建期间要监听一个本机端口（字体服务），沙盒里报 `listen EPERM: operation not permitted 0.0.0.0`。第一次在沙盒里跑时构建因此失败，28 条会起子构建的测试随之失败，与代码无关。
- `og:check` 启动 Chromium 时在沙盒里被拒（`bootstrap_check_in … MachPortRendezvousServer`）。
- 提交钩子在沙盒里起不来（手册第 4 节已有记录）；`pnpm install` 在沙盒里用不了全局存储。

没有做的：

- 没有推送，GitHub 上的工作流没有跑过。
- 这次没有改实现代码，所以没有做 Codex 审查。整个分支此前的评审情况见集成记录和上表。
- `markets:snapshot --check`（要联网对交易所）没有跑，`terminal:check`（发布前提）没有跑。
- 没有在浏览器里看页面。

## 后续与替代关系

- 等运营方逐次同意：推送 `feat/site-wave2-main-sync`、开 PR、合并。推送前再 `git fetch` 一次；主干又有新提交时再同步一次并重跑上面三套。
- 快照 2026-12-12 07:11 UTC 到期。PR 拖过这个时间，要先照发布手册刷新一次。
- 上表里「选择」那六个提交的最终评审结论只在代码注释里，建议合并前由运营方决定要不要对 R14 的改动整体再做一轮对抗评审。
- `feat/site-wave2-integration`、`feat/site-r14-protocol-terms`、`feat/site-smoke-r14-round7` 都已包含在 `feat/site-wave2-main-sync` 里。它们的工作树属于各自的会话，这次没有动，也没有清理。
- 内容工作区那边仍在用隔离克隆跑内容检查，这次没有改它。本分支合并进 `main` 之后，那边可以改用 `main`。
- 下一次该先查：本记录、[集成记录](2026-11-29-website-wave2-integration.md)、`apps/website/scripts/content-rules/README.md` 和 `apps/website/docs/publication-interface.md` 的已知局限。
- 2026-12-22 更正（cloud-session-setup）：`apps/website/scripts/content-rules/protocol-use.mjs` 已在 `4a9d304d6` 删除，来源改为删除前一个提交里该文件的固定链接，`pnpm memory:check` 才不再因找不到文件而失败。正文对它的引用保持原样。
