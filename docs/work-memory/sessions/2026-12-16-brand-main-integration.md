<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-16-brand-main-integration",
  "date": "2026-12-16",
  "title": "品牌动效与 Share Studio 分支同步主线并准备 PR",
  "kind": "task",
  "status": "verified",
  "topics": ["brand-identity", "pr-review"],
  "summary": "在品牌分支 346594349 上合入 origin/main 3dc6109e7。保留两侧变更日志，核实品牌代码、资源和测试未被主线覆盖。官网与终端的 CI 使用不同的 Node 版本。",
  "thread": { "id": "0ae611ea-f999-4813-8e19-3b442efedbd9", "title": "品牌动效分支搁置原因与缺陷" },
  "baseCommit": "3465943496e6595d0b14e0fc68577de9abd7377a",
  "commits": ["3dc6109e729f1ad49b6e112672d5d0c27c89fa5a"],
  "sources": [
    { "path": "CHANGELOG.md" },
    { "path": "docs/brand-assets.md" },
    { "path": "docs/adr/0029-brand-status-motion.md" },
    { "path": "docs/work-memory/sessions/2026-12-15-share-studio-draft-recovery.md" },
    { "path": ".github/workflows/website-build.yml" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/94" }
  ],
  "supersedes": []
}
-->
# 品牌动效与 Share Studio 分支同步主线并准备 PR

## 背景与范围

品牌分支的五个提交已推至同名远端，包含 X 横幅、动效库与 Share Studio 修复、数据与交易状态插图以及 #94 旧草稿保护。运营方授权解决冲突后更新该分支并创建指向 `main` 的 PR。同步前品牌分支独有 5 个提交，主线独有 250 个提交。

## 结论与依据

将 `origin/main` 合入品牌工作树，保留原提交历史。只有 `CHANGELOG.md` 的 Changed 和 Fixed 两处同位置插入冲突。逐行核对两侧原文都按原顺序保留，相对主线只新增 8 行。原分支改动的 96 个文件中，94 个与合入前逐字节一致，另一个是自动合并的 `package.json`，核对其相对主线只在 `test` 和 `test:brand` 加入品牌工具测试。本次另加本记录。

## 验证与限制

- 2026-12-16，验证对象为上述两次提交合成的工作树。Node 22.15.0、pnpm 10.21.0 下，冻结锁文件安装、Biome 纳入检查的 2 个改动文件、`pnpm typecheck`、`node --test scripts/*.test.mjs`（104 项）通过。动效导出检查复现 163 + 24 份文件，品牌界面 Chromium 明暗主题回归 2 项通过。
- `pnpm --filter @sairn/terminal test --maxWorkers=4` 通过 14,272 项。仅 `websocket-soak` 按默认配置跳过，未启用 30 分钟长稳测试。
- 首轮 `pnpm test:brand` 使用终端 CI 的 Node 22.15.0，官网内容检查器的子进程无法直接读取 TypeScript 模块，出现 6 项失败后中止。换用官网工作流指定的 Node 22.23.4 后完整重跑通过，含终端 65 项、官网 662 项、跨应用与工具 22 项。未改官网代码。
- `pnpm exec biome check --staged --no-errors-on-unmatched` 检查了同步时暂存的 138 个文件。`pnpm memory:check` 和 `pnpm memory:test`（12 项）通过。
- 与同步前品牌分支比较时，`git diff --cached --check` 报告主线带入的三个官网文件有空白问题。这些文件与 `origin/main` 逐字节一致，保留原貌。以 PR 目标 `origin/main` 为基线的差异检查通过。

## 后续与替代关系

本记录只覆盖分支集成与本地检查。远端检查、评审、合并及发布状态以 GitHub 和发布标签为准。未进行真机验收。
