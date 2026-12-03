<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-desktop-order-header-truncation",
  "date": "2026-12-01",
  "title": "桌面下单头部多语言截断：页签与控制卡片按内容取宽、止盈短名",
  "kind": "task",
  "status": "verified",
  "topics": ["i18n-runtime"],
  "summary": "桌面下单头部的三张控制卡片和市价 / 限价 / 高级三个页签由三等分改为 repeat(3, minmax(min-content, 1fr))：放得下时仍等宽，放不下的一栏按内容取宽；卡片标签与值改用 self-stretch。高级页签上的止盈两种改用手机已有的 Compact order type 短名，fr、vi、ar 补上带 TP 的短名；下划线改由当前页签自己画，不再滑动。order-type-locales.pw.ts 的两份待处理清单删除，1440 / 1100、14 种语言直接断言零发现，头部高度不变。读数为 macOS Chrome 脚本读取，新短名未做母语审校。",
  "thread": null,
  "baseCommit": "05cbdb87",
  "commits": ["bbff1be5"],
  "sources": [
    { "path": "apps/terminal/src/components/trade/tradebox/trade-header.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/trade-header-view.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/order-type-tab-view.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/trade-control-button-view.tsx" },
    { "path": "apps/terminal/src/styles.css" },
    { "path": "apps/terminal/tests/browser/order-type-locales.pw.ts" },
    { "path": "docs/layout-integrity.md" },
    { "path": "docs/order-entry-surface-parity.md" },
    { "path": "docs/i18n-presentation.md" }
  ],
  "supersedes": []
}
-->
# 桌面下单头部多语言截断：页签与控制卡片按内容取宽、止盈短名

## 背景与范围

同步记录，未取得任务标识。由编排会话派发，接续 [多语言遗留截断记录](2026-12-01-locale-truncation-followups.md) 的「后续」：桌面下单头部的高级订单页签放不下长订单类型（英文即截断），以及 1440 宽 es 杠杆卡片标签与 vi 手动账户模式值被截，登记在 `order-type-locales.pw.ts` 的 `DESKTOP_EN_PENDING` / `DESKTOP_LOCALE_ONLY_PENDING`。工作树 `modest-ramanujan-f3f8cd`，分支 `claude/modest-ramanujan-f3f8cd`；该套件所在的 `e6bd9e97` 当时只在 `claude/confident-dubinsky-ed291c` 上，本分支先快进到它的 `05cbdb87` 再开始。

## 结论与依据

改动前先测量、提出方案，经负责人批准（推荐方案，下划线不再滑动）后实现。读数与改法细节写在 [布局完整性探针](../../layout-integrity.md)「下拉框、手机订单类型、弹窗与菜单（2026-12-01）」的「桌面下单头部」一段，这里只记决定。

1. **基线**：1440 宽头部 266px，三等分页签 81px，高级页签文字空间 69px（下拉触发器自带 `px-1.5`）；1100 宽 310px、95px、83px。俄语 `Тейк-профит` 一个词就比 69px 宽，所以只靠折两行不够，折行还会让头部变高，可能破坏「八种订单类型不出现内部滚动」的约束，没有采用。
2. **列宽**：卡片和页签改为 `repeat(3, minmax(min-content, 1fr))`。只放开页签列宽时，1440 宽 vi、es、pt、fr、ru、ar 的止盈两种仍放不下（空间 104–135px）。卡片的规则一开始不起作用，原因是标签用 `w-full`：百分比宽度让最小内容宽度算成 0；改为 `self-stretch` 后生效。容器 12.4375rem 及以下回到三等分加截断，作为最窄时的兜底。
3. **短名**：高级页签上的止盈两种用手机触发器已有的 `Compact order type` 短名，`title` 与可访问名称保留全名。fr、vi、ar 的短名原来等于全名，改为 `TP Market` / `TP Limit`、`TP thị trường` / `TP giới hạn`、`TP بسعر السوق` / `TP محدد`，用的是各自目录在 `TP Price` 里已经写的 `TP`。手机触发器随之变短。
4. **下划线**：三栏不再严格等宽，三分之一宽、按序号平移的滑块对不上位置。改为当前页签自己的 `::after`（覆盖底边 1px 分隔线），切换时不滑动，从右到左布局不需要换算方向。负责人在「不滑动」与「测量定位保留滑动（首帧无下划线）」之间选了前者。

## 验证与限制

2026-12-01，工作树基于 `05cbdb87` 的未提交改动，macOS 上 Chrome（Playwright `channel: "chrome"`），浏览器套件在沙盒外运行（沙盒禁止绑定本地端口）：

- 改动后用夹具脚本读两个宽度、14 种语言、六种高级类型：头部内没有被截的文字，头部高度都是 140px（与改前相同）。截图核对了 en、es、vi、ar（从右到左）1440 宽的页签、下划线和卡片。
- `pnpm --dir apps/terminal test:browser:order-type-locales`：完整运行 5 项中 4 项通过（14.6 分钟），两项桌面用例（删掉清单、直接断言零发现，并断言高级页签 `title` 等于菜单全名）与手机 375、390 通过；手机 320 是第一项，带冷启动的 Vite 依赖预构建，超过 300 秒用例时限失败。单独重跑 `-g 320px` 通过（2.3 分钟）。手机代码本次只变了 fr、vi、ar 的短名（更短）。
- 订单录入配置（CI 同款，`mobile-trade-all-orders.playwright.config.ts`）：47 项全部通过（3.9 分钟）。
- Vitest：`trade-header-desktop-accessibility`（改为断言下划线在当前页签、止盈短名与全名标题）、`trade-header-mobile-actions`（网格不再用 `grid-cols-3`）、`compact-order-type-catalogs`（fr、vi、ar 新短名）、`trade-form-views`、`i18n-hot-switch` 共 49 项通过；桌面布局、订单录入、目录与翻译契约、RTL、设计令牌棘轮、弹窗表面、页面启动、账户模式等 19 个文件 570 项通过。
- `pnpm --filter @sairn/terminal typecheck`：113 条报错都来自未拉取的授权图表库（ADR 0054），改动文件无报错。Biome 检查了改动的 `src/**` 文件。`pnpm memory:test` 12 项通过；`pnpm memory:check` 仍因另一条记录引用的 `apps/terminal/public/charting_library/charting_library.js` 不存在而失败（未拉取图表库，与上一条记录相同）。`git diff --check` 通过。

限制：

- 读数都是 macOS 上 Chrome 的脚本读取；中、日、韩、印地、阿拉伯文由系统回退字体绘制，Linux、Windows 与真机未测。
- fr、vi、ar 的新短名未做母语审校。
- 容器 12.4375rem 及以下（用户把交易面板拖到很窄）仍截断，套件没有读这个宽度；卡片和页签在 12.4375rem 到约 220px 之间理论上可能因最小内容宽度之和超出而溢出头部，默认几何不会出现，没有实测。
- 选中较长的高级类型时，三栏宽度会随之变化（例如 es 止损市价时 64 / 64 / 115），页签位置会轻微移动。

## 后续与替代关系

- 无新增后续。不替代任何记录；关闭 [多语言遗留截断记录](2026-12-01-locale-truncation-followups.md)「后续」里的桌面下单头部一项。
