<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-22-cloud-session-setup",
  "date": "2026-12-22",
  "title": "为无人值守的云端会话加护栏",
  "kind": "task",
  "status": "recorded",
  "topics": ["work-memory", "docs-governance"],
  "summary": "每个 PR 都跑的两项检查、云端 Stop hook、deny 与 ask 规则、验收测试的约定；main 的必选检查待运营方设置，云端尚未实测",
  "thread": null,
  "baseCommit": "a728a177e7ea8d1e175711770968eb3813fef4d3",
  "commits": ["4f9fc1609", "7e7940209", "107183ad8", "96e7b2109", "a22b2b4fb", "04a6cb578", "966758565", "da5d51619", "4da36c379", "54cc7ab8f", "9aaf60a35", "b0da37b9b", "5d2f928d9"],
  "sources": [{"path": "docs/adr/0069-unattended-cloud-sessions.md"}, {"path": "scripts/check.sh"}, {"path": "scripts/related-tests.mjs"}, {"path": ".github/workflows/check.yml"}, {"path": ".claude/settings.json"}, {"path": ".claude/hooks/on-stop.sh"}, {"path": "REVIEW.md"}],
  "supersedes": []
}
-->
# 为无人值守的云端会话加护栏

## 背景与范围

同步记录。运营方要把大任务交给云端会话，离开，再信任交回来的 PR。先只读核对了仓库、GitHub 设置和 Claude Code 文档（2026-12-17，Claude Code 2.1.351），再实施（2026-12-22，2.1.355）。运营方 2026-12-22 的两个决定：

- 不看 diff，改由另一个模型审查每组改动（「我根本看不来diff……应该安排其他模型来review」）。
- 合并、发布、推标签用 ask 逐次弹窗确认，不用 deny。

推送、开 PR、运行个人设置脚本、合并 PR #122 和下面的 GitHub 设置，都是运营方 2026-12-22 点名要代理执行的。没有做的：沙箱、指令精简、Claude 评审工作流、强制代码所有者审查。

## 结论与依据

决策、备选方案和边界见 [ADR 0069](../../adr/0069-unattended-cloud-sessions.md)。过程中查明的事实：

- `main` 没有必选检查；PR #116（只改文档）没有任何检查就合并了。
- `pnpm memory:check` 从 2026-12-17（`4a9d304d6` 删掉了一条记录引用的文件）起在 `main` 上失败，2026-12-20 又多了一条引用不存在议题的记录。两处已修：来源改为删除前的固定链接，补上 `orderbook` 议题。
- `vitest related` 与 `--changed` 在本仓库不可用：走进 `src/locales/id/messages.po` 后报 `Parse failure`。第一版 `check.sh` 用了它，第一次整跑没有终端改动，所以没暴露；改用真实的终端文件一试就失败。两路只读审查也没有发现，因为它们不能跑测试。
- Codex 只读入 AGENTS.md 91,186 字节中的前 32,768 字节（它自己的告警）。

审查：Codex `gpt-6.2-astra`、强度 `low`、只读，五路。

| 路 | 范围 | 评分 | 处理 |
|---|---|---|---|
| A | `check.sh`、`check.yml`、hook、`memory:check` | 6/10 | 3 条 P1、4 条 P2，全部成立。基线、删除的文件、翻译目录、例外过宽、工作流断言已改。Stop hook 三次后放行是运营方指定的脚本行为，不改，写进 ADR |
| B | 权限规则提案、指令 | 5/10 | 4 条 P1、2 条 P2、1 条 P3，全部成立。推送规则的矛盾、误伤的只读命令、嵌套的验收测试已改。「PR 能改自己的检查」没有技术手段拦，写进 `REVIEW.md` 与 ADR |
| C | A、B 的修复与最终规则 | 7/10 | 1 条 P1、3 条 P2、1 条 P3，全部成立并已改 |
| E | C 之后的修复与最终规则 | 7/10 | P2（整个语言目录被删时无法还原）已改并实测；P1（`git push origin v1.2.3` 不弹窗）不改，理由写进 ADR |
| F | E 的修复与合入 `main`（PR #122，`gpt-6.2-sol`，low） | 8/10 | P2（新语言目录未进 Git 时，重跑翻译检查会误判通过）已改：有未进 Git 的 `.po` 就一直失败；假仓库里六种情况各跑一到三次，旧写法作对照 |
| G | F 的修复（`3e190d369`，`gpt-6.2-sol`，low） | 8/10 | P2（`*.po` 被忽略规则排除时仍会漏报）已改：去掉 `--exclude-standard`，七种情况重测符合预期 |
| D | 首个任务的验收测试 | 改完可用 | 9 条，交回写测试的会话修改 |

E 之后只有上面那处 P2 修复和文档改动，没有再送审；Stop hook 演示也在它之前。

## 验证与限制

环境：macOS，Node 22.15.0，没有图表库。当天机器负载 40–90，磁盘剩余 8–12 GB，用时没有参考价值。

- **更正**：下面的 Stop hook 演示从本机路径克隆，带上了本机的孤立提交，所以没有暴露上面那 13 个引用；它证明了 hook 的退出码和输出，不能证明从 GitHub 克隆时每一步都通过。
- **Stop hook 演示**（`5d2f928d9`，临时目录里的新克隆，没有 `.env*` 和图表库，依赖由脚本自己装；`CLAUDE_CODE_REMOTE=true`，`CLAUDE_PROJECT_DIR` 指向克隆，`CHECK_TIME_LIMIT=2400`，因为本机过载）：
  - 原样运行：退出码 0，15 步全部通过，跳过 3 项（终端类型检查、4 个读图表库的测试文件、本分支没有的验收测试），用时 411 秒。
  - 给 `search-fold.test.ts` 加一条必然失败的测试后：退出码 2，stdout 为 `Checks failed`，stderr 末尾是这条测试的断言原文和行号；只有「nearest to the change」一步失败。用时 352 秒。
  - 之后删除了 `/tmp/check.tries` 与 `/tmp/check.log`。
- 达到这个结果之前，同一脚本在本机整跑出现过三次超时造成的假失败（Vitest 默认的单测 5 秒、准备阶段 10 秒），放宽到 20 秒与 40 秒后没有再出现。较早一版在负载约 40 时用时 99 秒。

- **权限规则**：在三个临时假仓库里（假密钥、本地裸仓库当远端、发布脚本换成只打印一行的桩），用真实的 `claude -p`（`claude-haiku-5-5`，`bypassPermissions`）逐条执行：应当拦的 21 条全部被拒，应当放行的 12 条全部运行。`-p` 模式没有人可以点确认，所以 ask 规则在这里表现为拒绝；弹窗本身没有测。
- **`Other workflows passed`**：用真实的历史提交只读试跑，全绿的返回 0，没有触发工作流的返回 0，`ff3cc3097`（浏览器回归失败）返回 1。行为测试用假 `gh` 钉在 `scripts/ci-workflows.test.mjs`。
- `Check` 工作流在 GitHub 上的运行：首次运行（PR #122，`68c775496`）160 秒，14 步通过，`Work-memory records` 失败：`main` 上三份 2026-12-01 的记录引用了 13 个变基前的本机提交，远端没有。已改为引用 `main` 上的对应提交并在各记录末尾更正。修复后（`857a366ef`）7 项检查全部通过，`check.sh` 159 秒；PR #122 合入 `main`（`4e914d524`）。推送前合入了 `origin/main`（`c94b7b6f4`），`scripts/ci-workflows.test.mjs` 的 import 行冲突按两边的并集解决，52 条测试通过。

没有验证：

- 真实的云端会话：hook 是否触发、克隆是否为浅克隆、`check.sh` 在 4 核虚拟机上的用时、系统 Chrome 能否被 Playwright 找到。运营方可以用准备好的测试提示词核对。

## 后续与替代关系

- GitHub 设置已完成并读回核对（2026-12-22）：`main` 的保护规则只新增两项必选检查（限 GitHub Actions、分支须最新）和「对话须解决」，其余不变；规则集「Release tags stay put」（30228763）禁止更新和删除 `cloudfront-*` 标签，没有绕过名单。没有用真实标签或失败的 PR 去试它们会不会拦。
- 运营方：建云端环境，先跑护栏测试提示词，再推送任务分支、交出首个任务。
- 首个任务的分支是 `task/ui-audit-a11y-motion`，在本分支之上只加验收测试。
- 精简指令是单独的任务：每次会话固定载入约 226 KB，AGENTS.md 里的测试清单占约 24 KB，而且漏了一半以上的测试文件。
- 下一次先查：ADR 0069、`scripts/check.sh` 开头的说明、本记录的「没有验证」。
