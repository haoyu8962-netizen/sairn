<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-16-portfolio-chart-review-fixes",
  "date": "2026-12-16",
  "title": "Portfolio 业绩图审查与修复",
  "kind": "task",
  "status": "verified",
  "topics": ["account-funding"],
  "summary": "大额刻度被取整、账户价值提示多出加号、短历史缺日期标签、提示框折行并遮挡曲线、窄屏金额换行压缩图表。修复并补单测与 14 种语言的浏览器检查；随后按运营方决定让 PNL 曲线按盈亏着色并减弱零线。",
  "thread": null,
  "baseCommit": "6f47e8e786ffa6fde885f54718b8bcee99bf1fbc",
  "commits": ["696db7b95"],
  "sources": [
    { "path": "apps/terminal/src/components/portfolio/portfolio-performance-chart.tsx" },
    { "path": "apps/terminal/src/lib/tests/portfolio-performance-chart.test.tsx" },
    { "path": "apps/terminal/tests/browser/low-risk-layout.pw.ts" },
    { "path": "docs/portfolio-statistics.md" },
    { "path": "docs/layout-integrity.md" },
    { "path": "CHANGELOG.md" }
  ],
  "supersedes": []
}
-->
# Portfolio 业绩图审查与修复

## 背景与范围

运营方在 Portfolio 页标注 PNL 图，要求审查功能、界面、颜色和 CSS，随后要求修复不涉及配色决定的问题。会话标题未核对，`thread` 记为 null。

## 结论与依据

- 刻度：`formatUSD` 的紧凑写法沿用了步长在原单位下的小数位（0 位），250 万和 750 万被写成 `$3M`、`$8M`。改为按紧凑单位取小数位。
- 提示：账户价值沿用了 PNL 的带符号格式，原单测也固定了 `+$7.00`，一并更正。
- 日期轴：原来删除相邻重复标签，短历史会丢掉末端标签，且对齐方式按序号判断，文字会偏离刻度。改为换用更细的格式，对齐方式按坐标判断。
- 提示框：原为固定 176 × 32px、跟随指针，14 种语言里 11 种折行。改为跟随所选的点、两行、宽度由内容决定。
- 窄屏：390px 下 5 种语言、320px 下多数语言的金额换行，绘图区由 179px 变为 155px。640px 以下金额固定占一行，卡片相应加高。
- `$0.00`：手机的格式化零是 `docs/mobile-data-presentation.md` 的规定，保留；只在桌面的加载与出错状态隐藏。
- 另去掉对读屏无效的 SVG `<title>`、与最低网格线重合的横轴线；标签点击高度在手机上为 44px，下划线与账户标签一致；桌面卡片随网格行拉伸。

## 验证与限制

基线加本次改动，除另注明外 Node 22.13.0（低于仓库要求的 22.15.0，pnpm 有警告）、pnpm 10.21.0，macOS，Chrome 通道。

- 更新后的图表单测在旧组件上 17 项失败、17 项通过；在新组件上全部通过。
- `pnpm typecheck` 通过；改动的源码与单测通过 Biome（`tests/browser` 在 Biome 忽略范围内）。
- `test:browser:low-risk-layout` 75 项通过。首次运行时新增用例失败：全局减弱动态效果规则给每个元素 0.01ms 过渡，按键后立即读数会读到上一帧的位置，改为等两帧再读；480px 下有语言仍换行，单行布局的起点因此从 480px 改为 640px。
- 终端全量单测首次在 Node 22.13.0、负载 50～90 下有 46 项失败，其中 `.zst` 校验项要求 Node 22.15 以上。换 Node 24.15.0（`--maxWorkers=4`）重跑，882 个文件、14,287 项中 14,280 项通过、0 项断言失败，`positions-panel-preload` 因 30 秒钩子超时未运行。随后在高负载下单独重跑，`mobile-agent-sync-modal` 与 `chart-build-assets` 又因 5 秒时限失败；把时限放宽到 120 秒（预加载钩子用临时副本放宽到 280 秒）后，这三个文件与两个图表单测文件共 96 项全部通过。仓库里的时限没有改。
- `playwright test --config tests/browser/portfolio-overview.playwright.config.ts` 4 项通过（1440 / 1100 / 390 / 320px × 14 种语言）。
- 未在真机或真实账户上验收；WebKit 与 Firefox 未测。

## 后续与替代关系

- 配色（同日运营方决定「曲线按盈亏显示红绿，零线减弱」，在首个提交 `696db7b95` 之后补做）：PNL 与 Perps PNL 整条线按最新值取 `--market-up` / `--market-down`，恰为零时用 `--chart-accent`；账户价值不是盈亏，保持 `--chart-accent`。零线为 `--stroke-strong` 的一半不透明度，按令牌计算对卡片底色的对比度由深色 6.98、浅色 3.06 降为 2.70、1.66（普通网格线为 1.19、1.12）。
- 左侧汇总卡片的 PNL 在数据出错时仍显示 `$0.00`，本次未改。
