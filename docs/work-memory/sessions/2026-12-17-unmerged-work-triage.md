<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-17-unmerged-work-triage",
  "date": "2026-12-17",
  "title": "整理未提 PR 的分支与工作树：两项入库、已合并项清理、三项待决",
  "kind": "task",
  "status": "recorded",
  "topics": ["work-memory", "docs-governance", "pr-review"],
  "summary": "以 main@35009f493 为基线盘点本地分支、工作树和未提交文件。HIP-3 免责声明修复补开 PR #115，七份留在共享检出的文档和品牌审查记录随文档 PR 入库并补上状态更正。已进 main 或被取代的工作树和本地分支逐项复核后删除，一条研究分支先归档再删。网站发布自动化两条分支和一份未公开材料仍待运营方决定。",
  "thread": null,
  "baseCommit": "35009f493",
  "commits": ["e36143b05", "da31df6f8", "e9e328378"],
  "sources": [
    { "path": "docs/agent-handbook.md" },
    { "path": "docs/terminal-ui-ux-audit-2026-12-07.md" },
    { "path": "docs/work-memory/sessions/2026-12-07-terminal-ui-ux-audit.md" },
    { "path": "docs/work-memory/sessions/2026-12-07-weekly-memory-review.md" },
    { "path": "docs/work-memory/sessions/2026-12-15-brand-branch-review.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/115" }
  ],
  "supersedes": []
}
-->
# 整理未提 PR 的分支与工作树：两项入库、已合并项清理、三项待决

## 背景与范围

运营方要求查看还没有提 PR 的工作，分出要合并的和要清理的，看过清单后要求按建议执行。授权范围是推送并开两个 PR、按清单清理本地分支和工作树，不含合并。没有改动产品代码、依赖、云端或 GitHub 设置。

## 结论与依据

**入库。**

- `fix/hip3-disclaimer-layout`：Issue #100 在 2026-12-16 按本地验收关闭，但修复没有推送，`main` 仍是旧样式。合入最新 `main` 后开 PR #115。
- 文档 PR（含本记录）：2026-12-07 的 UI/UX 审查报告与记录、同日周整理和三份旧记录的补记，一直以未提交状态留在共享 `main` 检出里；品牌分支审查记录只在本地分支上。原文未改，过时的状态用带日期的补记更正。

**清理。** 每项在删除前重新核对：工作区无改动，提交是 `origin/main` 的祖先，没有 `.worklog/`，本地环境文件与主检出相同（只比较，不读取内容），没有进程把它当工作目录，没有开放 PR。结果见下节。

- 不是祖先但仍删除的有五处：两条 `release/20261209T*` 分支（文章和市场页内容文件与 PR #89 合入的树逐一相同；其中一条另有 12-09 的市场快照提交，两个数据文件与 PR #89 不同，`main` 上有更晚的快照）、一个只用于本地合并验证的游离工作树、`claude/signer-session-guard-presplit`（提交由标签 `archive/adr-0058-presplit` 保留）和一条被仓库外文档取代的研究分支。
- 研究分支的提交由本地归档标签保留，未提交的补丁和取代它的外部文档都在本机归档目录留了副本。
- 归档标签只在本机，不推送。

**保留。**

- 带 `.worklog/` 本地证据的工作树、有进程在用的工作树、仍在开发的功能分支和 p44、p45 两个发布工作树（p44 是线上 p45 的回退产物）。
- 2026-11-29 深度审计的未脱敏原稿只留在本地分支，不能推送或合并，公开版已在仓库里。

## 验证与限制

- **清理结果**：移除 37 个工作树，删除 86 个本地分支（其中 52 个原本没有工作树）。移除后 `git worktree list` 不再列出它们，目录也不存在。远端分支没有改动。同一时段磁盘已用空间从 775 GB 降到 748 GB；别的项目同时在读写，这个差值不是精确的释放量。
- **PR #115**：合并最新 `main` 后本机全量终端 Vitest 通过 14,362 项、跳过 1 项，平仓浏览器套件通过 85 项，类型检查通过。首轮 CI 有两个作业没通过：一个是下面提到的偶发超时，重跑通过；另一个是浏览器回归第 4/4 片跑满 35 分钟上限被取消，没有用例失败，逐步骤与此前三次运行相比都慢约 1.4 倍，按运行机慢处理并重跑。写本记录时这次重跑还没有结束，结果以 PR 为准。
- **文档**：在 Node 22.15.0 下 `pnpm memory:check` 通过，`pnpm memory:test` 12 项通过，改动文件里的站内相对链接全部有效，`git diff --check` 无输出。补记经过一轮独立核查，按结果改正了四处。品牌缺陷的复核只读取或运行仓库里的离线工具，没有打开浏览器。
- 没有运行网站测试，没有真机验收，没有合并任何 PR。

## 后续与替代关系

- 待运营方决定：网站发布自动化（`feat/site-a-authorization`、`feat/site-e-release-design`）继续做还是归档；一份未公开材料能否放进公开仓库；PR #115 与文档 PR 的合并。
- 共享 `main` 检出里七份文档的未提交原件，等文档 PR 合并后再清，避免更新 `main` 时冲突。
- `mobile-agent-sync-modal.test.tsx` 的「reveals the QR after a two-second hold…」在 PR #115 的首轮 CI 又偶发失败一次，重跑通过。此前已有四份记录提到同一现象，测试仍未改。
