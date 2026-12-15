<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-14-stale-base-issue-91",
  "date": "2026-12-14",
  "title": "Issue #91 的重复修复：基线过期没有察觉",
  "kind": "task",
  "status": "recorded",
  "topics": ["docs-governance", "pr-review"],
  "summary": "协调会话全程没有重新 fetch，在 PR #90 已修复的缺陷上又建了 Issue #91 并做了一份重复修复；修复只在本地、没有推送，Issue 已补更正评论，复查时机写进 Agent 工作手册第 3 节。",
  "thread": null,
  "baseCommit": "bd77ec515a0b5f5db2486dfd7c7cf95d2219eb1c",
  "commits": [],
  "sources": [
    { "path": "docs/agent-handbook.md" },
    { "path": "docs/work-memory/sessions/2026-12-12-trade-safety-review.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/91" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/91#issuecomment-7665975402" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/90" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/88" }
  ],
  "supersedes": []
}
-->
# Issue #91 的重复修复：基线过期没有察觉

## 背景与范围

当前任务的记录，由当事的协调会话（Claude Code 桌面会话）在事发两天后写成。`thread` 为 null：`memory:capture` 不适配这种会话格式，没有归档快照。

2026-12-12，协调会话负责 PR #88（集成分支 `integrate/ui-audit-2026-12-07` 进 `main`）的收尾。它的 CI 有 7 条阿拉伯语的连接弹窗用例失败。运营方要求安排另一个模型深入研究，属实就建 Issue、修复、验收、提交并关闭 Issue。

本记录只讲流程上的失误和由此加的手册条目。缺陷本身和 `main` 上的修复见[交易界面复审记录](2026-12-12-trade-safety-review.md)。

## 结论与依据

时间线（UTC，取自 `gh`）：

| 时间 | 事件 |
| --- | --- |
| 12-12 11:01:04 | 另一条线开 PR #90（`codex/trade-safety-review` 进集成分支） |
| 12-12 15:18:37 | PR #90 合入集成分支，其中 `194adcc79` 改了条款与建立连接两个弹窗和同一份浏览器规格 |
| 12-12 15:28:45 | 协调会话以 `6a0b118d4` 为基线建 Issue #91 |
| 12-12 15:41:58 | PR #88 合入 `main`（合并提交 `bd77ec515`），远端集成分支随后删除 |
| 12-12 17:58 | 协调会话在本地提交修复，评论并关闭 Issue #91 |
| 12-13 04:32:59 | 协调会话在 Issue #91 发更正评论 |

失误只有一个：协调会话记下 `6a0b118d4` 这个集成分支头之后，没有再 `git fetch`，也没有再查 PR 状态。它在这之后做了四件依赖远端状态的事，每一件之前都该复查：

- 15:20:13 从 `6a0b118d4` 开修复分支。96 秒前集成分支的头已经变成 `91504c50c`。
- 建 Issue #91。当时集成分支上已有这个缺陷的修复。
- 向运营方报告「PR #88 的 CI 仍是红的」。当时 PR #88 已合并，合并前 15 项检查全部通过。
- 请示「并入 PR #88 的分支并推送」。当时那个分支已经不存在。

失误是在执行运营方「并入并推送」的指示、推送前核对远端时发现的，所以没有合并，也没有推送。

后果：

- 一份重复的修复。本地分支 `fix/connection-dialog-error-overflow` 上的两个提交（`06747816e`、`552fd0799`，只在本机，远端查不到）与 `main` 试合并时在 7 个文件上冲突。它没有推送，也不会并入。
- 一个模型的两阶段开发、一轮返工和协调会话的两轮验收，都花在了已经修好的问题上。
- Issue #91 的第一条评论把完成依据写成了本地提交号，后来补了更正评论，完成依据改为 `194adcc79`。

采用的做法：把复查时机和查法写进 [Agent 工作手册](../agent-handbook.md)第 3 节「动手前再查一次远端」，第 1 节第 3 步加一句指向它。手册原先只在「开始一个任务」里要求查当前状态，没有说长会话里什么时候要重查，也没有提到 PR 可以以另一个未合并 PR 的头分支为目标。

没有采用的做法：

- 把本地修复改到 `main` 上再推送。`main` 上的修复已经让受保护的按钮在报错前后不动，再换一种布局做法没有必要。
- 把本地分支里的「在原 Decline 位置触摸」用例移植到 `main`。`main` 的 `connection-dialog-shift.e2e.ts` 对手机条款报错状态的每个控件都断言位置不动，这条用例增加的保护有限，记为后续事项。

## 验证与限制

基线 `bd77ec515`。本次改动只有文档。

- 手册里的三条查法，用这次的事例各跑过一遍（2026-12-14）：
  - `gh pr list --state all --base integrate/ui-audit-2026-12-07` 列出 PR #90，状态 MERGED。
  - `gh pr view 88 --json state,mergedAt,headRefOid` 返回 MERGED 和头 `91504c50c`。
  - `git log --oneline 6a0b118d4..origin/main -- <两个弹窗组件>` 列出 `194adcc79`。
- `main` 上两个弹窗组件的读数（2026-12-13，macOS 无头 Chromium，脚本设置状态并读取几何，组件取自 `bd77ec515`）：
  - 手机条款抽屉 10 个视口与语言组合，各在滚动起点和终点读一次：Confirm in wallet 与 Decline 位移为 0，错误文案可见。
  - 手机建立连接抽屉 5 个组合：主按钮位移为 0。报错后抽屉向上长高 28–64px，关闭按钮随顶边上移。
  - 桌面居中条款弹窗 4 个组合：底部留白 25px。
- 未运行：「在原 Decline 位置触摸不会触发 Confirm」的用例没有在 `main` 的产品上运行；没有在 Linux 字体下对 `main` 另跑，依据是 PR #88 合并前浏览器回归 4 片通过。
- 本地修复分支上的验证结果（三种字体环境下的完整规格、变异、探针）都取自那个分支，不代表 `main`，这里不列。
- 本地证据：协调会话工作树里 Git 忽略的 `.worklog/ui-ux-audit-2026-12-07/decisions.md`，没有推送，换机器后读不到。

## 后续与替代关系

- 本地分支 `fix/connection-dialog-error-overflow` 保留还是删除，等运营方决定。
- 是否把触摸用例（含正对照）和矮桌面窗口用例移植成只改测试的改动，等运营方决定。
- 手册条目靠 agent 自觉执行，没有脚本或钩子强制。
- 本记录不替代任何记录。

## 2026-12-15 补记：本地修复分支已删除

「后续」前两项到此结束。

- 运营方 2026-12-15 决定删除。协调会话删除了本地分支 `fix/connection-dialog-error-overflow`（删除时指向 `552fd0799`）和它所在的工作树。两个提交从未推送，删除后不再能从任何引用到达。
- 触摸用例和矮桌面窗口用例没有移植到 `main`，随分支删除。协调会话请示时的意见是不必移植：前者的理由见上文「没有采用的做法」；后者针对的是本地修复第一轮自己引入的底部间距回退，`main` 上四个桌面组合的底部留白读数是 25px。
- 删除前核对（基线 `198ea3e10`）：`194adcc79` 是 `origin/main` 的祖先；`git ls-remote --heads origin fix/connection-dialog-error-overflow` 为空；工作树里已跟踪的文件没有改动。
- 该工作树里 Git 忽略的 `.worklog/`（18 个目录、2657 个文件，约 422 MB，是审计各批次和这次修复的运行记录）和三份阶段报告，删除前移到了协调会话工作树的 `.worklog/ui-ux-audit-2026-12-07/gpt-lane-worktree-agent-acb1e9b8/`，移动前后文件数一致。它们仍只在本机，没有推送。
- 没有运行任何测试：本次只删除本地分支和工作树，并补这一节。
