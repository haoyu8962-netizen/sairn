<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-ui-audit-b3-style-layers",
  "date": "2026-12-07",
  "title": "UI 审查修复批 3：样式层与令牌",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "docs-governance"],
  "summary": "修三条样式层缺陷：react-grid-layout 样式表改为导入 vendor 层（位于 base 与 components 之间），应用自己的缩放占位与手柄样式生效；亮色禁用交易按钮文字由白色改为 var(--text-weak)，对禁用填充 5.18–5.35:1；无效的 scrollbar-none 换成 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden。加三条契约测试与浏览器验收；未推送、未开 PR。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/styles.css" },
    { "path": "apps/terminal/src/lib/tests/third-party-css-layer-contract.test.ts" },
    { "path": "apps/terminal/src/lib/tests/trading-cta-disabled-contrast-contract.test.ts" },
    { "path": "apps/terminal/src/lib/tests/hidden-horizontal-scrollbar-contract.test.ts" },
    { "path": "apps/terminal/tests/browser/desktop-grid-layout.pw.ts" },
    { "path": "apps/terminal/tests/browser/account-tables-scrollbar.pw.ts" },
    { "path": ".claude/rules/design-tokens.md" },
    { "path": "docs/desktop-grid-layout.md" }
  ],
  "supersedes": []
}
-->
# UI 审查修复批 3：样式层与令牌

## 背景与范围

同步记录，没有任务标识（`thread: null`）。总控会话 2026-12-07 按已获运营方确认的 UI/UX 审查规划派出「批 3 · 样式层与令牌」，在独立工作树、分支 `fix/ui-audit-b3-style-layers`（基线 `35cb02cbd`）上修三条：D-R1（`react-grid-layout` 样式表未分层）、#2 / D-R10（亮色禁用交易按钮文字对比度）、D-R6 中的 `scrollbar-none` 部分。审查报告与复核读数在未入库的 `docs/terminal-ui-ux-audit-2026-12-07.md` 与 `.worklog/ui-ux-audit-2026-12-07/`，本记录只引用其中的读数，不把它们当指令。D-R6 的其余项（progress、summary marker、系统 title 气泡、自动填充、选区）与 `@media (pointer: coarse)` 16px 输入规则不在本批范围，原样未动。

## 结论与依据

- **D-R1**：`styles.css` 首行声明 `@layer theme, base, vendor, components, utilities;`，库样式表以 `layer(vendor)` 导入。依据 CSS Cascade 5：未分层的普通声明高于任何层，所以库的 `background: red`、`opacity: 0.2` 与手柄 `rgba(0,0,0,.4)` 压过了应用 `@layer components` 里的占位与手柄规则。`vendor` 放在 `base` 之后，库规则仍高于预置样式与应用的 `@layer base`（`*` 的边框色、滚动条），定位、过渡、`user-select`、z-index 与手柄几何不变；放在 `components` 之前，应用规则胜出。用 `@tailwindcss/node` 4.1.18 编译核对：产物里库规则落在 `@layer vendor { … }`，层顺序为 `properties, theme, base, vendor, components, utilities`。浏览器夹具里另外直接导入库样式表的五处（同时也加载了应用样式表）删掉了重复导入，否则夹具会回到旧的层叠。
- **#2 / D-R10**：只改亮色 `--trading-panel-on-disabled`：`#ffffff` → `var(--text-weak)`（与 `text-fg-muted` 同一个墨色），没有新字面色值。暗色保持 `var(--icon-neutral)`。候选读数（文字合成到各自填充上）：`--icon-neutral` 4.22–4.34:1 不过线；`--trading-panel-text-muted` 3.78–4.05:1 不过线；`--text-weak` 5.19–5.35:1；`--trading-panel-text-strong` 约 10:1，过深，像可用态。选 `--text-weak`。填充未改。
- **D-R6**：全仓 `git grep scrollbar-none`，终端与 UI 包里只有 `mobile-positions-tab.tsx:169` 一处（官网用 Tailwind 4.3，原生支持，不在范围）。终端构建用 Tailwind 4.1.18，没有 `scrollbar-*` 工具类，所以这个类不产生任何 CSS。换成仓库既有写法 `[scrollbar-width:none] [&::-webkit-scrollbar]:hidden`，不另定义 `@utility`：既有契约与三处同类滚动条已用这一写法，两套并存会让规则不唯一。

## 验证与限制

验证都在本分支工作区（基线 `35cb02cbd` 加本批改动）上于 2026-12-07 运行；数字以最终报告为准，此处记录要点：

- 红灯前置：三条新契约在基线 `styles.css` 与组件上运行，4 条用例失败（禁用文字两条 1.576:1、未分层导入一条、`scrollbar-none` 一条），修复后 21/21 通过。
- 变异：对照变异（亮度公式去掉红色通道）变红；回退未分层导入、把 vendor 放到 components 之后、删掉层顺序声明、回退白色文字、边界值 `--icon-neutral`、禁用卖出填充等于可用填充、回退 `scrollbar-none`、UI 包新增 `md:scrollbar-thin`、模块里 `import "react-grid-layout/css/styles.css"`、合成忽略 alpha、多一条未分层例外导入，全部变红；还原后全绿。
- 浏览器验收（Playwright 协议输入，`CI=1`，打包的 Chromium）：`desktop-grid-layout.pw.ts` 新增用例经真实 `styles.css` 渲染（`desktop-grid-styles.html`），亮/暗两主题 × 1440/1100/1001px，读缩放中的占位背景、边框与透明度，读手柄与其 `::after` 的几何与颜色、悬停后透明度 0.8；禁用 CTA 用真实 `TradeCtaView` 读四种变体在桌面与手机两种尺寸下的计算色：亮色 5.18–5.33:1，暗色 5.598:1；可用/禁用填充对比亮色买 4.93、卖 4.28、中性 11.36、受限 10.18，暗色买 1.23、卖 1.24、中性 1.21（暗色的禁用与可用区别主要靠文字颜色与填充色相，本批未改暗色）。`account-tables-scrollbar.pw.ts` 在 390/375/320 × 双主题读手机仓位筛选条的 `scrollbar-width: none`、原生滚动条高度 0、仍可横向滚动。
- 浏览器变异：把库样式改回未分层并把亮色文字改回白色，`desktop-grid-layout.pw.ts` 新增用例 7 条变红（手柄 `opacity` 读到 0、角标读到 `rgba(0, 0, 0, 0.4)`，亮色禁用文字读到 1.483–1.587:1），暗色 CTA 用例保持绿；把 `scrollbar-none` 改回去，`account-tables-scrollbar.pw.ts` 读到 `scrollbar-width: thin` 变红。
- 生产构建（固定身份 `startup-guardrail-baseline`，无 `.env.local`）：配对关 total +3,607 / 10,000，配对开 +6,578 / 10,000，两态均过包体门；产物 CSS 里层的首次出现顺序为 `properties, theme, base, vendor, components, utilities`（lightningcss 去掉了层顺序声明，但块的先后保持同一顺序）。CSS 改动的字节增量没有和基线成对构建，未做归因。
- 限制：读数来自脚本注入的指针事件与计算样式，不是真人拖动或目视；只测了 Chromium，没有 WebKit/Firefox；`pointer: coarse`、横屏视口与真机没有跑；Windows 的经典滚动条没有测。

## 后续与替代关系

- 暗色主题禁用与可用填充的对比只有 1.2:1 左右，可读性靠文字颜色区分；是否需要调暗色禁用填充留给运营方决定（本批范围只限亮色）。
- 其他第三方样式表若以后进入终端，按 `design-tokens.md` 的 Third-party stylesheets 一节导入 `vendor` 层；契约会拦截未分层导入与模块内导入。
- D-R6 的其余项与 `pointer: coarse` 输入字号规则仍待运营方决定，见审查规划。
