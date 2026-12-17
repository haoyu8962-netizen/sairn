<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-16-hip3-disclaimer-layout",
  "date": "2026-12-16",
  "title": "HIP-3 免责声明页脚留白与链接辨识（#100）",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "pr-review"],
  "summary": "修复 HIP-3 免责声明长译文贴边、确认按钮单独缩小和正文链接只靠颜色区分。仅修改此组件的样式，未修改确认和交易逻辑。",
  "thread": {
    "id": "0ae611ea-f999-4813-8e19-3b442efedbd9",
    "title": "品牌动效分支搁置原因与缺陷"
  },
  "baseCommit": "4664b589705efd745ab3102791fc90010f7d81c4",
  "commits": ["e36143b05", "da31df6f8"],
  "sources": [
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/100" },
    { "path": "apps/terminal/src/components/trade/components/hip3-deployer-disclaimer.tsx" },
    { "path": "apps/terminal/src/lib/tests/hip3-deployer-disclaimer.test.tsx" },
    { "path": "apps/terminal/tests/browser/position-close-all.fixture.tsx" },
    { "path": "apps/terminal/tests/browser/position-close-all.pw.ts" },
    { "path": "docs/hip3-deployer-disclaimer.md" },
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "CHANGELOG.md" }
  ],
  "supersedes": []
}
-->
# HIP-3 免责声明页脚留白与链接辨识（#100）

## 背景与范围

运营方标注了 NVDA 交易页的免责声明，要求确认视觉问题并修复。基线 `4664b5897`。用真实弹窗、模拟账户和本地语言包复现。320px 英文退出文案占两行，文字范围到 40px 按钮边缘最少只有 1px，未观察到裁字。确认按钮单独覆盖了字号和字重，两个链接都取消了下划线。正文 12/16px 和标题 16/24px 符合命名字号，保留既有排版。

## 结论与依据

用同一夹具在 Chrome 对比 14 种语言、10 个视口。按内容分配宽度会使确认按钮窄至约 85px。等宽双列配合每侧 8px 内边距，390px 时退出文案从三种语言换行降到零种。选择等宽双列，用较长文案决定行高。按钮沿用公共 md 排版，保留填充和描边的区分。给链接加常驻下划线，不改主题色。没有增加运行时测量、监听或依赖。

## 验证与限制

- 在未修改业务组件时运行新增的 Playwright 用例，英文 320px 按预期失败（留白 1px、确认 12/16px 字重 400、链接无下划线）。首次运行设置首例失败即停止，其余三例未运行。
- 修复后 17 个相关 Vitest 文件共 220 项通过。第一次跨主题补测直接切换根节点的类，应用会还原主题，故不以该次截图作为浅色验证。夹具改用应用主题设置并校验实际主题。
- `pnpm --dir apps/terminal exec playwright test --config tests/browser/position-close-all.playwright.config.ts --grep "keeps HIP-3"` 在 Chrome 通过 4 项。用同一夹具补测 Chrome 159 与 WebKit 26.4，各 14 种语言 × 10 个视口（宽度 320、360、375、390、430、667、1000、1001、1096、1440px）× 深浅主题，共 560 组。两侧按钮等宽等高，单行 40px、双行 58px。Range 量得上下最小留白分别为 10px 和 9.9px。两个引擎各补测 6 组交易页和 3 组平仓交互。聚焦可见，勾选前后按钮盒不动，两种 Esc 行为各自保留。上述均为本地 Playwright 夹具和脚本输入，不代表真机操作。
- 仓库 Biome 只扫描两项 `src` 改动。把未纳入的两个浏览器文件分别用相同设置对照基线，两版都在原有用例有一处格式差异及 27 条警告，未改无关行。
- Chromium 147 用 `findLayoutIntegrityIssues` 逐元素补扫 14 种语言 × 5 个宽度（320、390、1000、1001、1440px），70 组均无截断和裁切。临时副本中复用 320px 英文用例，单独替换本地夹具收到的组件样式。未改的对照通过，改回固定高度、缩小确认按钮文字、去掉下划线、取消等高、去掉列距均在对应断言失败。
- 基线加本次改动，Node 22.15.0 和 pnpm 10.21.0。`CI=1 pnpm --dir apps/terminal exec playwright test --config tests/browser/position-close-all.playwright.config.ts` 在本地 Chromium 通过 85 项。`pnpm --filter @sairn/terminal test --maxWorkers=4` 通过 14,272 项，按默认配置跳过 `websocket-soak.test.ts` 的 1 项长测。`pnpm typecheck`、最终版 `pnpm --filter @sairn/terminal typecheck`、`pnpm exec biome check`（上述范围）、`pnpm memory:check`、`pnpm memory:test` 和 `git diff --check` 均通过。

- Claude Opus 5.5（xhigh）第一轮独立验收通过，无阻断项。验收方报告已独立复现基线问题，复跑 4 项新增浏览器用例、85 项平仓浏览器用例（含前述 4 项）和 422 项相关单测，另测两种出口、无文档链接和更窄的视口。阿拉伯文 320×568 的 WebKit 探针在抽屉滑入期间曾测得越界，等动画结束后两次复测通过。夹具现在按初始语言设置 `html.lang`，会影响中日韩字体回退，完整平仓套件已覆盖这一变化。

## 后续与替代关系

本次只涉及声明的呈现。未修改接受记录、版本、翻译、勾选及出口逻辑，也未操作真实账户。保留短屏整窗滚动。四个常驻布局用例聚焦交易页长出口文案，无文档分支的下划线有单测覆盖，勾选后的几何稳定性由本次补测验证。验收后只补充文档和本记录，未改代码或测试，未进行第二轮验收。

### 2026-12-17 合入前补记

Issue #100 在 2026-12-16 按本地验收结果关闭，当时修复只在本地分支，没有推送，也没有进入 `main`。2026-12-17 整理未提交的分支时发现这一点，运营方同意推送并开 PR，合并另行批准。

`da31df6f8` 把 `origin/main` 的 `35009f493` 并入本分支。基线之后的 30 个提交没有改过这个组件、它的单测、夹具、浏览器用例和归属文档，唯一的冲突在 `CHANGELOG.md`，两边条目都保留。产品代码与 `e36143b05` 相同。

推送前在与 `da31df6f8` 内容相同的试合并树上复跑：`pnpm --filter @sairn/terminal test --maxWorkers=4` 通过 14,362 项、跳过 1 项，平仓浏览器套件（`CI=1`，本机 Chromium）通过 85 项，终端类型检查与 `pnpm memory:check` 通过。没有重做 WebKit、14 种语言 × 10 个视口的补测，也没有真机或真实账户操作。
