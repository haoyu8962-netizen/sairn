<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-23-worktree-cleanup",
  "date": "2026-12-23",
  "title": "清理已合并的工作树：移除 27 个，本地证据搬到主检出",
  "kind": "task",
  "status": "recorded",
  "topics": ["work-memory", "docs-governance"],
  "summary": "2026-12-22 以 origin/main@c94b7b6f4 为基线盘点 49 个工作树，运营方逐组同意后移除 27 个已完全合并且无人使用的，删除 18 个已合并的本地分支。12 个工作树里的 .worklog 本地证据搬到主检出的 .worklog/from-worktrees/<工作树名>/，旧记录引用的工作树内路径要到那里找。整盘剩余空间前后相差 19.7 GB，期间有其他会话写盘，不是精确释放量。22 个工作树保留。",
  "thread": null,
  "baseCommit": "c94b7b6f4",
  "commits": [],
  "sources": [
    { "path": "docs/agent-handbook.md" },
    { "path": "docs/work-memory/README.md" },
    { "path": "docs/work-memory/sessions/2026-12-17-unmerged-work-triage.md" }
  ],
  "supersedes": []
}
-->
# 清理已合并的工作树：移除 27 个，本地证据搬到主检出

## 背景与范围

运营方在 2026-12-22 要求检查项目里无效的文件和工作树并清除，正在使用的不动。清理当天执行，本记录在 2026-12-23 应运营方要求补写，属于同一个 Claude Code 桌面会话的同步记录；没有 Codex 任务标识，`thread` 记为 null。

范围只有本机的 Git 工作树、本地分支和工作树里被 Git 忽略的文件。没有改动产品代码、远端分支、PR、云端或 GitHub 设置，没有推送。

## 结论与依据

**盘点。** `git fetch origin --prune` 后以 `origin/main@c94b7b6f4` 为基线。`git worktree list` 登记 49 个工作树，`git worktree prune -n` 无可修剪条目，stash 栈为空，`gh pr list --state open` 返回空。逐个工作树按 [Agent 工作手册](../../agent-handbook.md) 第 4 节的清单核对：`git status --porcelain`、`git rev-list --count origin/main..HEAD`、是否有 `.worklog/`、`apps/terminal/.env.local` 与主检出 `cmp`（只比较，不读内容）、`lsof -d cwd` 是否有进程以它为工作目录、桌面应用里是否还有会话挂在上面。

**分组与同意。** 27 个工作树的提交全部是 `origin/main` 的祖先，没有进程、会话或开放 PR 在用。按手册「其他会话名下的工作树要运营方逐个同意」，把它们分成三组列出名称，运营方四个选项全选：

- A 组 12 个，核对项全部通过：`agents-1-1-hl-core`、`agents-1-2a-forced-confirm`、`agents-1-2b-form-fill`、`agents-1-3-ai-tools`、`agents-1-4-agents-page`、`agents-1-5-remote-mcp`、`agents-auto-research`、`agents-stage1`、`p46-total-rebaseline`、`sairn-ai-access-issue-26cf69`、`sync-code-start-dev-a21b01`、`sync-code-start-dev-bf85d3`。
- B 组 12 个，已合并但带 `.worklog/`：`agent-a3a7c65047920fac7`、`agent-a4da161d442360bf4`、`agent-a5f0cc48ad5ce0518`、`agent-ad958fea16b4c3937`、`audit-execution-mode-guidelines-691da3`、`deposit-empty-account-review`、`hip3-disclaimer-layout`、`hype-mobile-order-layout`、`mobile-order-header-spacing`、`p44-release-precheck-af9d01`、`trading-terminal-design-audit-914b62`，以及仓库外的 `sairn-inspect-p47-book`。
- C 组 3 个旧发布工作树：`sairn-release-p44-1204`、`sairn-release-p45-1207`、`sairn-release-p46-1218`。手册规定发布工作树保留到下一次发布，它们已被 p47、p48 取代。
- 顺带删除所选工作树对应的、已合并的本地分支，以及两个没有工作树的已合并分支。

**本地证据的新位置。** 手册要求清理前工作树里没有 `.worklog/`。B 组先把证据搬到主检出再移除，没有删除任何证据：

| 原位置（工作树内） | 新位置（主检出内） |
| --- | --- |
| `.worklog/` | `.worklog/from-worktrees/<工作树名>/worklog/` |
| `apps/.worklog/`（仅 `agent-ad958fea16b4c3937`） | `.worklog/from-worktrees/agent-ad958fea16b4c3937/apps-worklog/` |
| `.gpt-lane-review.md`、`.gpt-lane.marker`（`agent-a3a7c65047920fac7`、`agent-ad958fea16b4c3937` 的未跟踪文件） | `.worklog/from-worktrees/<工作树名>/` |

搬完后该目录有 12 个子目录，合计 1.3 GB，`git check-ignore` 确认仍被忽略。以前的记录如果引用某个工作树里的 `.worklog/` 路径，现在到这里找。

**移除方式。** 用一个脚本逐个处理，每个工作树在移除前重新核对未合并提交数为 0、除 `.build/` 和上面两个 `.gpt-lane` 文件外没有改动、没有进程占用、没有锁；任何一项不过就跳过。`.build/` 是手册记载的提交钩子残留，直接删除。移除用不带 `--force` 的 `git worktree remove`，让 Git 自己的检查继续生效。脚本写主检出和 `.git/worktrees`，所以在命令沙盒外运行。

**分支。** 删除 18 个本地分支，每个先用 `git merge-base --is-ancestor <分支> origin/main` 确认，再用 `git branch -d`：

`feat/agents-1-1-hl-core`、`feat/agents-1-2a-forced-confirm`、`feat/agents-1-2b-form-fill`、`feat/agents-1-3-ai-tools`、`feat/agents-1-4-agents-page`、`feat/agents-1-5-remote-mcp`、`feat/agents-stage1`、`build/p46-total-rebaseline`、`fix/ui-audit-b12-orderbook-narrow`、`integrate/ui-audit-2026-12-07`、`fix/audit-2026-12-16-findings`、`feat/deposit-and-new-account-ui`、`fix/hip3-disclaimer-layout`、`fix/mobile-order-header-balance`、`fix/mobile-order-header-spacing`、`codex/inspect-p47-book`、`docs/deposit-empty-account-review`、`feat/website-content-rules`。

桌面应用会话的 `claude/*` 分支保留（`claude/sairn-ai-access-issue-26cf69`、两条 `claude/sync-code-start-dev-*`、`claude/mobile-first-order-ux`），因为应用恢复会话时会重新检出它。已合并的 `t3/cf53ac7e` 属于 T3 工具，也没有删。

**保留的 22 个工作树及原因。**

- 主检出和本会话的工作树。
- 有会话挂着：`amazing-cori-9007c2`（进程在运行）、`vigilant-mendel-d1176e`（会话自 12-18 起空闲，未归档）。
- 当天还有提交：T3 的 `t3-cf53ac7e-f62275328199b25f`、`sairn-content-rules`、`sairn-learn-trial-1222`、`sairn-market-snapshot-1222`、`agents-testnet-probe`、`cloud-session-setup`。
- 有未提交改动：`agents-shared-concurrency`（9 个已跟踪文件）。
- 有提交不在 `origin/main`，`git cherry` 也没有等价补丁：`sairn-p48-record`、`agents-stage0-probe`、`p46-release-record`、`p47-release-record`、`tv-unload-review`（各 1 个提交）、`sairn-x-ads-video-f2d4d3`（4 个）、`site-a-authorization`（2 个）、`site-e-release-design`（10 个）。
- 发布回滚产物：`sairn-release-p47-1219`、`sairn-release-p48-1220`、`sairn-release-remote-mcp`。

## 验证与限制

- **结果**：脚本日志为 `removed=27 skipped_or_failed=0`。之后 `git worktree list` 登记 22 个，被移除的目录都不存在，`git worktree prune -n` 无输出，主检出 `git status --short` 仍只有清理前就在的未跟踪目录 `designs/launch-videos/`。
- **磁盘**：`df` 读数（按 1024 进制）清理前剩余 33.3 GB，脚本结束时 53.0 GB，相差 19.7 GB。这是整盘读数，期间其他会话也在写盘：移除到第 22 个时读到 56.7 GB，收尾核对时是 51.1 GB。所以 19.7 GB 是净变化，不是精确释放量。各工作树用 `du` 单独量是 2.3–4.3 GB，但依赖是硬链接，相加会高估。
- **「无人使用」的判断依据**是 `lsof -d cwd`、桌面应用的会话列表和开放 PR 列表。在别的目录启动、只通过绝对路径读写某个工作树的进程，这三项都看不到；没有发现这种情况的迹象，但不能排除。
- **没有核对的**：被移除工作树里除 `.worklog/`、`.env.local` 以外的被忽略文件只按路径看过一遍（依赖、构建产物、编译后的语言包、图表库副本、`.astro/`、`.pnpm-store/`），没有逐个比较内容，已随工作树删除。搬过去的证据只核对了目录数和文件数，没有逐文件校验。
- **本记录的基线**：写记录时 `origin/main` 已到 `4e914d524`。本分支没有快进，因为那次更新包含 `.claude/hooks/` 和 `.claude/settings.json`，命令沙盒不允许写这两处，`git merge --ff-only` 中途中止；留下的两个半更新文件核对后已还原。记录本身只新增这一个文件。
- **记录校验**（Node 24.15.0）：在本分支基线 `c94b7b6f4` 上 `pnpm memory:check` 失败，原因都在旧记录里，与本记录无关：`2026-12-07-website-wave2-main-sync` 引用了已被删除的 `apps/website/scripts/content-rules/protocol-use.mjs`，`2026-12-20-p47-orderbook-webkit` 用了 `topics.json` 里没有的议题 `orderbook`；`4e914d524` 上这两处已修好。因此改在临时克隆里检出 `4e914d524`、放入本记录后运行：`node scripts/work-memory.mjs --check` 通过，`node --test scripts/work-memory.test.mjs` 13 项通过。本分支上 `pnpm memory:test` 12 项通过，`git diff --check` 无输出。
- 校验还要求记录引用的源文件存在。一份 10 月的记录引用了 `apps/terminal/public/charting_library/charting_library.js`，没有运行过 `pnpm chart:fetch` 的工作树里没有它；校验时临时放入主检出的副本，跑完即删。
- 没有运行任何产品测试，本次没有改产品代码。

## 后续与替代关系

- 本记录接续 [2026-12-17 的清理记录](2026-12-17-unmerged-work-triage.md)，不替代它。那次保留的带 `.worklog/` 的工作树和 p44、p45 发布工作树，这次在证据搬走、p47 和 p48 发布之后移除。
- 仍待运营方决定：`feat/site-a-authorization` 与 `feat/site-e-release-design` 继续做还是归档（12-17 记录已列）；六个只差一到四个提交没进 `main` 的工作树（三份发布记录、`tv-unload-review`、`agents-stage0-probe`、`sairn-x-ads-video-f2d4d3`）是开 PR 还是放弃。
- `agents-shared-concurrency` 的 9 个未提交文件属于别的会话，没有动，需要原任务提交或放弃。
- 没有处理的残留：`sairn-learn-trial-1222` 和 `sairn-p48-record` 里的 `.build/`（工作树在用），以及主检出里的 `.pnpm-store/`。其余带 `.pnpm-store/` 的五个工作树已随这次清理移除。
- 仓库外四个不是工作树的目录没动：`gatu-ARCHIVED-2026-11-29`（4.5 GB）、`gatu-archive-keep-20261202`（1.2 GB）、`sairn-rb-logs`（54 MB）、`sairn-archive-2026-12-17`（6.8 MB）。
- 下次清理先读手册第 4 节的清单；带 `.worklog/` 的工作树照这次的做法先搬证据再移除。
