# ADR 0069：无人值守的云端会话靠哪些护栏交回可信的 PR

- 状态：已实施，经 PR #122 合入 `main`（`4e914d524`，2026-12-22）。同日按运营方要求在 GitHub 上把两项检查设为 `main` 的必选检查（只认 GitHub Actions 的结果，分支须最新，对话须解决，含管理员），并用规则集禁止移动和删除 `cloudfront-*` 标签。云端会话本身还没有实测。
- 关联：[ADR 0054](0054-chart-library-outside-the-repository.md)、[ADR 0055](0055-single-main-branch-and-release-tags.md)、[ADR 0056](0056-no-external-requests-from-automation.md)；`scripts/check.sh`、`scripts/related-tests.mjs`、`.github/workflows/check.yml`、`.claude/settings.json`、`.claude/hooks/on-stop.sh`。

## 背景

运营方要把大任务交给云端会话，离开，再信任交回来的 PR。运营方不逐行读 diff（2026-12-22）。当时的情况：

- `main` 要求走 PR，但没有必选检查。只改文档的 PR #116 一次检查都没跑就合并了；`pnpm memory:check` 从 2026-12-17 起在 `main` 上一直失败，没有人发现。
- 所有工作流都按路径过滤。GitHub 对被跳过的必选检查会一直挂起，所以它们都不能直接设为必选。
- 云端是新克隆，没有私有图表库：终端类型检查有 113 个错误，4 个测试文件失败。

## 决策

1. **两项必选检查，每个 PR 都跑**（`check.yml`）。`Check (scripts/check.sh)` 跑一遍检查脚本，CI 里装了图表库，一步都不跳过。`Other workflows passed` 等同一提交上其他已启动的工作流跑完，有一个失败它就失败。按路径过滤的工作流由此间接成为必选。
2. **一个脚本决定能不能交付**：`scripts/check.sh`。它跑静态检查、脚本与记录检查、共享包测试、终端的全部契约测试，以及离改动最近的终端测试（最多 150 个文件）。缺图表库时跳过两项并列出来。它给自己定 780 秒的总时限，超时算失败。
3. **云端每轮结束时由 Stop hook 跑这个脚本**，失败就把输出交还给会话。它是帮会话早点发现问题，不是闸门：连续失败三次后，或 hook 自己超时，会话照样能停。闸门是第 1 点。
4. **`.claude/settings.json` 的权限规则拦不可逆的事。** 一律禁止（deny）：读 `.env*`、丢弃未提交的改动、强推、推 `main`、删标签、发 npm 包、删 S3 或 AWS 数据，以及改 hook、设置、`check.sh`、`check.yml` 和验收测试。逐次弹窗确认（ask，运营方 2026-12-22 决定）：合并 PR、带 `--execute` 的发布、推标签、删远端分支、`aws`、改 GitHub 设置；本机的发布仍由 agent 在运营方点头后代跑。Bash 规则只比对命令文字，防的是手滑，不防绕过；兜底是分支保护和 GitHub 代理。
5. **云端不拿图表库。** 多仓库会话不加载仓库的 hook 和权限规则；网络密钥不会附加到 GitHub 请求上；环境变量能被虚拟机里的任何进程读到。
6. **任务先有验收测试。** 放在 `apps/terminal/tests/acceptance/*.acceptance.ts(x)`，在任务分支上先于改动提交，任务做完前一直失败。文件名后缀让普通的 Vitest 收不到它们，由 `check.sh` 运行。

## 备选方案

- **合并与发布也用 deny。** deny 没有例外，运营方同意了也跑不了，每次发布的十来条命令都得自己敲。
- **用 `vitest related` 或 `--changed` 选测试。** 在本仓库不可用：它们顺着翻译目录的懒加载走进 `.po` 文件，报解析错误后退出（Vitest 4.0.16，2026-12-22 实测）。所以有了 `related-tests.mjs`。
- **必选检查里跑全量 Vitest。** 约 12 分钟，和 `Terminal Tests` 重复，仍然盖不住浏览器套件和构建。
- **去掉各工作流的路径过滤，逐个设为必选。** 每个只改文档的 PR 都要付约 20 分钟的浏览器回归。
- **要求代码所有者审查。** 只有一位维护者，而且保护对管理员也生效，会挡住自己的 PR。

## 后果与边界

- `Other workflows passed` 分不清「没有触发」和「登记得晚」：它先等 2 分钟，再要求隔 1 分钟的两次查询结果相同。GitHub 比这更晚才登记的工作流会漏掉。
- 推标签的规则按名字认 `cloudfront-*`、`refs/tags/` 和 `--tags`；别的短名（如 `v1.2.3`）不弹窗。仓库没有这类标签，推了也只触发构建，所以没有逐个枚举；标签该由 GitHub 的规则集保护。
- 它按工作流等，不按作业等，所以工作流里增减作业不用改 `check.yml`，但整个工作流要在它自己的 60 分钟上限内结束。2026-12-26 `slider-browser.yml` 增加了作业 `selector-connection-layout`，推算的最长作业从触顶的 35 分钟降到约 25 分钟，第一次实测 23.4 分钟（[任务记录](../work-memory/sessions/2026-12-26-browser-shard-balance.md)）。
- 重跑失败的工作流之后，还要重跑 `Other workflows passed`，它不会自己更新。
- 选测试靠静态的 import 与文件名匹配，看不到运行时拼出来的路径；超过 150 个文件时，较远的留给 CI 的 `Terminal Tests`。
- 从 fork 来的 PR 拿不到图表库令牌，`Check` 会失败。
- PR 自带它那一版检查：改了 `package.json` 的脚本、契约测试或工作流的 PR，绿灯证明不了这些改动本身没问题。这一点靠另一个模型的审查兜底，`REVIEW.md` 列出了要先看的文件。
- `check.sh` 判断的是工作区，不是提交。漏提交的文件要到 CI 才会暴露。
- 这些规则也挡住运营方让 agent 改 `check.sh` 或写下一个任务的验收测试。做法：在主检出里开会话，把文件写进 `.claude/worktrees/<名称>`；带 `/` 的规则只对会话自己的根目录生效。

## 验证

见[任务记录](../work-memory/sessions/2026-12-22-cloud-session-setup.md)。
