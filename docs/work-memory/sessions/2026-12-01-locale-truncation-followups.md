<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-locale-truncation-followups",
  "date": "2026-12-01",
  "title": "多语言遗留截断：Portfolio 下拉框、手机订单类型、弹窗与菜单扫描",
  "kind": "task",
  "status": "verified",
  "topics": ["i18n-runtime"],
  "summary": "Portfolio 概览三个下拉框改为按内容取宽或换行（新增 Select 的 valueClassName），汇总金额不换行，阿拉伯语收益曲线日期不再越界；手机下单首行改为订单类型取剩余宽度、可折两行，止盈两种在触发器上用带上下文的短名，14 种语言 320/375/390、全仓逐仓都完整显示。新增 Portfolio、弹窗与菜单（12 个对话框和筛选菜单，1440/390）与订单类型多语言（手机三宽、桌面头部两宽）三个本地浏览器套件，先英文、其余语言逐元素对照；弹窗与菜单零发现，桌面下单头部的高级订单页签与两处卡片标签登记为待处理。读数为 macOS Chrome 的脚本读取，未做真机与母语审校。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": ["e6bd9e97"],
  "sources": [
    { "path": "apps/terminal/src/components/portfolio/portfolio-overview.tsx" },
    { "path": "apps/terminal/src/components/portfolio/portfolio-performance-chart.tsx" },
    { "path": "packages/ui/src/select.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-trade-header-view.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/trade-header.tsx" },
    { "path": "apps/terminal/src/config/trade.ts" },
    { "path": "apps/terminal/tests/browser/portfolio-overview.pw.ts" },
    { "path": "apps/terminal/tests/browser/order-type-locales.pw.ts" },
    { "path": "apps/terminal/tests/browser/locale-dialogs.pw.ts" },
    { "path": "docs/layout-integrity.md" },
    { "path": "docs/i18n-presentation.md" },
    { "path": "docs/order-entry-surface-parity.md" }
  ],
  "supersedes": []
}
-->
# 多语言遗留截断：Portfolio 下拉框、手机订单类型、弹窗与菜单扫描

## 背景与范围

同步记录，未取得任务标识。由编排会话派发，处理 [七种新语言记录](2026-11-26-terminal-seven-new-languages.md)「验证与限制」「后续」里留下的三项：Portfolio 下拉框在法、俄、葡下截断（已知例子 pt `Perpétuos` 58/56）；手机订单类型标签在英文下就截断；截断扫描只覆盖默认页面状态，要扩展到弹窗、下拉菜单和有数据时的状态。工作树 `confident-dubinsky-ed291c`，分支 `claude/confident-dubinsky-ed291c`，基于 `main` `9a1b4e8e`。终端只用 IBM Plex Sans（ADR 0060），旧读数按当前字体重测。

## 结论与依据

读数和改法的细节写在 [布局完整性探针](../../layout-integrity.md)「下拉框、手机订单类型、弹窗与菜单（2026-12-01）」，这里只记决定。

1. **Portfolio 下拉框**：问题在 `portfolio-overview.tsx` 的三个 `Select`（费率市场 `w-20`、周期 `w-22`、账户范围 `flex-1`）。改布局不改译文：前两个按内容取宽并保留原宽为最小值，账户范围让值换行（`@sairn/ui` `Select` 新增 `valueClassName`，默认仍是 `truncate`，其他调用不变）。新夹具顺带发现两处同页问题并修掉：俄语 1100 宽汇总金额在数字中间断行（金额改不换行）；阿拉伯语收益曲线横轴日期越出 svg（svg 内按物理方向锚定，文字保留自身双向排序）。按当前字体，pt `Perpétuos` 已不截断，fr、ja、ru 的同一下拉框仍截断（已修）。
2. **手机订单类型**：首行从两栏均分改为订单类型取剩余宽度、保证金与杠杆按内容取宽，标签可在 35px 行内折两行。仍放不下的只有止盈两种（es、pt、ru 在 320 宽；逐仓时还有 en、id、hi），按 `docs/i18n-presentation.md` 已有的「窄位置的短名走独立消息上下文」规则，新增 `Compact order type` 上下文的 `TP Market` / `TP Limit`，只用在触发器上；菜单、标题和其他界面保持全名。俄语短名 `TP-маркет` / `TP-лимит` 与已有的 `Стоп-маркет` 同构。`docs/order-entry-surface-parity.md` 原来写着「长名称截断」，已改为新契约。
3. **扫描扩展**：新增两个本地夹具与一个本地套件。弹窗夹具复用账户表格的数据模拟（模块里 `export *` 真实的 `@/lib/hyperliquid` 与被替换的钩子模块，再显式导出模拟，显式导出优先），挂真实对话框；为此另外模拟了 `useTradingGuard`、`useSpotTokens`、`useAccountAbstractionPreExecutionGuard`，并把 `useMarketsInfo` 的直接路径也指向模拟。结果：12 个对话框和账户页签筛选菜单在 1440 与 390 宽、14 种语言下零发现。订单类型的多语言用例放进独立套件 `order-type-locales.pw.ts`：读数依赖本机字体，而订单录入套件在 CI（Linux、25 分钟分片上限）上跑，CI 里只保留英文与中文的同类断言。
4. **登记（未修）**：桌面下单头部的高级订单页签是三等分页签之一（1440 宽 69px），英文 `Stop Market`、`Take Profit Market`、`Take Profit Limit` 就截断，其他语言在别的类型上截断；1440 宽 es 杠杆卡片标签与 vi 手动账户模式值也截断。改法要先定页签条设计，所以登记在 `DESKTOP_EN_PENDING` / `DESKTOP_LOCALE_ONLY_PENDING`。完整名称保留在菜单、可访问名称和标题中。

## 验证与限制

2026-12-01，工作树基于 `9a1b4e8e` 的未提交改动，macOS 上 Chrome（Playwright `channel: "chrome"`），浏览器套件在沙盒外运行：

- `pnpm --dir apps/terminal test:browser:portfolio-overview`：3 项通过（3.5 分钟）。改动前读数与还原四处改动后的变异运行都报出截断与金额换行（1100 宽变异运行失败，含 104 条金额换行）。
- `pnpm --dir apps/terminal test:browser:order-type-locales`：5 项通过（7.4 分钟；手机 320 / 375 / 390 三项零发现，桌面 1440 / 1100 两项与登记清单一致）。把手机标签改回 `truncate` 的变异运行在 390 宽报出 vi、es、pt、fr、ar 等截断。
- `pnpm --dir apps/terminal test:browser:locale-dialogs`：2 项通过（10.4 分钟）。把 `ModalTitle` 临时限宽截断的变异运行按语言报出被截标题，已还原。
- 订单录入配置（CI 同款，`mobile-trade-all-orders.playwright.config.ts`）：拆分前的一次完整运行 52 项中 50 项通过，2 项是 30 秒单测超时（`page.goto` 与 393px 循环），当时多语言长用例在同一进程里；拆分后重跑 47 项全部通过。
- `layout-integrity.pw.ts` 探针自测 4 项通过。
- Vitest：`compact-order-type-catalogs.test.ts` 15 项；与本次改动相关的 32 个文件（Portfolio、RTL、设计令牌棘轮、交易头部、目录与翻译契约、订单录入等）1,055 项通过。期间 `design-token-ratchet` 的字号用例超时一次（5.5 秒），单独重跑通过；`trade-header-mobile-actions` 的网格断言随新布局更新。
- `pnpm --filter @sairn/terminal typecheck`：只剩图表相关报错（本工作树没有拉取授权图表库，`charting_library` 类型缺失，ADR 0054），改动文件无报错。`packages/ui` 的 `tsc --noEmit` 通过。Biome 检查了它覆盖的 `src/**` 改动文件（浏览器测试目录不在 Biome 范围内）。`pnpm i18n:extract` 后各目录缺失数与改动前相同（ar、es、fr、hi 35，zh 3，其余 0）。
- `pnpm memory:test` 12 项通过；`pnpm memory:check` 在本工作树因另一条记录引用的 `apps/terminal/public/charting_library/charting_library.js` 不存在而失败（同样是未拉取图表库），本记录的格式检查通过。`git diff --check` 通过。

限制：

- 读数都是 macOS 上 Chrome 的脚本读取，中、日、韩、印地、阿拉伯文由系统回退字体绘制；Linux、Windows 与真机（iOS Safari、Android Chrome）未测。
- 新增短名（各语言的 `TP …`）未做母语审校。
- 弹窗夹具没有覆盖 Close All（已有 `position-close-all` 夹具）、订单确认、撤单与改单对话框、存款方式选择以外的存款流程状态；资金表单用的是 `funds-forms.fixture.tsx` 的默认状态。
- 弹窗扫描只读每个对话框打开时的初始状态，没有填写输入或切换对话框内的页签。
- 桌面下单头部的登记项需要设计决定，见后续。

## 后续与替代关系

- 桌面下单头部：高级订单页签放不下长订单类型（英文即截断），以及 es 杠杆卡片标签、vi 手动账户模式值；需要先定页签条与控制卡片的设计（等宽三栏、短名或换行），再清空 `order-type-locales.pw.ts` 的待处理清单。
- 不替代任何记录；接续 [七种新语言记录](2026-11-26-terminal-seven-new-languages.md) 与 [账户表格列宽记录](2026-11-28-account-tables-locale-overflow.md) 留下的后续。
