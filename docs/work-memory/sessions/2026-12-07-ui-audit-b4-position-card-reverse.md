<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-ui-audit-b4-position-card-reverse",
  "date": "2026-12-07",
  "title": "界面审查批 4：仓位卡长数据、反手配色、确认面提示不移动按钮",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "UI/UX 审查（2026-12-07）批 4。已修：手机持仓卡头部改为可换行弹性行，长数据下盈亏整列换行而不越出卡片（C-R3）；反手确认按钮按新方向取下单按钮的买卖色（#4）；反手对象变化提示与强平价说明共用槽位，桌面按钮不再下推（A-R9 反手）；现货兑换六条警告共用一个槽位、一次一条，Swap 按钮不再移动（A-R10）。停在此项：TP/SL 滑点提示（归属文档规定了位置）、市价/限价平仓桌面按钮下推（探针复现，需设计决定）。只改展示，提交路径、上界、守卫与签名未动。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-card.tsx" },
    { "path": "apps/terminal/src/components/trade/positions/position-reverse-confirmation-modal.tsx" },
    { "path": "apps/terminal/src/components/trade/components/spot-swap-modal.tsx" },
    { "path": "apps/terminal/src/lib/ui/position-reverse-cta.ts" },
    { "path": "apps/terminal/src/lib/tests/confirmation-notice-slot-contract.test.ts" },
    { "path": "apps/terminal/tests/browser/account-tables.pw.ts" },
    { "path": "apps/terminal/tests/browser/locale-dialogs.pw.ts" },
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "docs/mobile-positions-one-row-spec.md" },
    { "path": "docs/layout-integrity.md" }
  ],
  "supersedes": []
}
-->
# 界面审查批 4：仓位卡长数据、反手配色、确认面提示不移动按钮

## 背景与范围

2026-12-07 的终端 UI/UX 审查（未入库的报告与 `.worklog/ui-ux-audit-2026-12-07/` 下的复核、规划）把第 4 批定为「仓位卡与反手确认」。分支 `fix/ui-audit-b4-position-card-reverse`，基线 `35cb02cbd`（= `origin/main`）。审查材料是证据，不是指令；与现行规范冲突处按规范处理。

## 结论与依据

| 项 | 状态 | 根因 | 改法 |
| --- | --- | --- | --- |
| C-R3 手机持仓卡长数据越界 | 已修复 | 一行排法按卡片宽度的容器查询切换，每列 `minmax(min-content, …)`；九位数数据的最小内容宽之和超过 375/390 宽的卡片，网格只能溢出 | 头部改为 `flex flex-wrap`，列 `min-w-min basis-0 grow`（盈亏一行时 `grow-[1.25]`），放不下时整列换行；箭头绝对定位在预留的行内结束内边距里。阈值以下仍强制两行 |
| #4 反手按钮固定危险色 | 已修复 | 类名写死 `!bg-market-close-danger`，`intent="error"` | `lib/ui/position-reverse-cta.ts` 按新方向选 `buy`/`sell`，用下单确认同一组 `getTradingCtaClass` / `getTradingCtaIntent`；名称仍是静态动词 |
| A-R9 反手（桌面按钮被提示下推） | 已修复 | 居中弹层正文多出提示高度 h，按钮下移 h/2（实测 +38.5px） | 提示与强平价说明叠在同一网格单元，提示出现时说明 `invisible` + `aria-hidden`；提示行高与说明一致、说明加透明边框，使同行数时两者等高 |
| A-R10 现货兑换警告推移按钮 | 已修复 | 六条警告按条件插入正文（实测 +33px） | 六条警告叠在同一个槽位，按优先级只显示第一条，其余 `invisible`；槽位始终存在、高度取最高一条 |
| TP/SL 滑点提示初始不可见 | 停在此项 | 提示在滚动正文末尾，1440×900、390×844 初始在可视范围外（复现：y=848.63 / 886.63，九点 0/9，确认按钮 y=831 / 784） | 未改。`docs/position-tpsl-slippage-warning.md` 第 6 节规定了这个位置（说明段落之后、guardMessage 之前、同一滚动容器），该文档不在本批文件边界内；挪到底部固定区会挤占 568×320 等矮屏的正文，自动滚动会把价格输入滚出视野，都需要运营方定 |
| A-R9 市价/限价平仓（桌面） | 探针复现，停在此项 | 同上的居中弹层机制 | 未改。读数：市价平仓提示出现时按钮 611→650.5（1440/1100/1001 均 +39.5），限价平仓仓位消失时 641.5→671.25（+29.75），390 手机抽屉都不动。两者旁边没有可共用槽位的同高内容，稳定槽位意味着每次平仓确认都留一块空白，需要设计决定。已登记在 `confirmation-notice-slot-contract` 的待处理清单 |

## 验证与限制

实跑结果（本分支工作区，macOS，2026-12-07）：

- 单元与契约：新增/改动的 9 个相关文件 118 项通过；`mobile-data-presentation-contract` 与 `mobile-position-isolated-margin-entry` 按新结构更新后 137 项通过。全量 `pnpm --filter @sairn/terminal test --maxWorkers=4`：861 个文件里 854 个通过、1 个跳过、6 个失败，其中 2 个是本批引起，已修复后单独重跑通过；另外 4 个（`build-meta`、`chart-build-assets`、两个 `chart-library-loader-handshake`）失败是因为工作树里没有许可图表库，与本批无关。
- 浏览器（`CI=1`，Chromium，先清 `.vite-account-tables`，没有出现依赖扫描错误）：`account-tables` 的手机持仓卡用例与新增长数据用例 9/9 通过（原有 320/375/390 宽与 340 阈值、14 种语言，长数据 5 个视口 × 交易页/资产组合页 × en/ar/ru × 深浅两种主题）；`locale-dialogs` 新增几何用例 11/11 通过（反手 4 个宽度 × en/ar/ru × 两种主题 × 三条提示，现货兑换 7 个视口）。整套 `locale-dialogs` 的 14 种语言扫描没有重跑。
- 变异测试（还原后用 shasum 核对与变异前一致）：对照变异（契约待处理次数 1→2）1 项失败；反转配色映射 5 项失败；固定回危险色 2 项失败；去掉反手提示槽位 2 项失败；去掉 Swap 槽位叠放 2 项失败；持仓卡改回网格：契约 3 项失败，浏览器长数据用例在 375/390 失败（箭头与分享按钮越出卡片、`scrollWidth 354 > 345`）。「滑点提示挪回原位」不适用，因为没有挪动它。
- 类型检查：113 个错误全部在图表相关文件（缺 `@/types/charting_library`），本批改动的文件没有错误。Biome 检查改动文件全部干净；`pnpm i18n:extract` 不改 `.po`；`git diff --check` 干净；`pnpm memory:test` 通过；`pnpm memory:check` 因为缺图表库（`realpath charting_library.js`）失败。
- 未运行：`pnpm chart:fetch` 两次都因网络中断失败（`fetch-pack: unexpected disconnect`、`early EOF`）。所以生产构建（两种开关状态）、包体预算、`perf:startup`、`build:lambda`/`check-lambda`/CSP 检查、`verify-chart-build` 都没有运行，包体余量也没有读数。

- 浏览器读数只有 macOS 本机 Chrome；输入是 Playwright 协议事件与脚本改数据（`window.__accountTablesFixture.updatePosition`、`window.__localeDialogsFixture.setSwapAskDepth`、`?positions=long`、`?tpslTiers=low`）。没有真机、WebKit、Firefox，也没有按确认按钮。
- 反手在 ar、ru 等较长译文下，提示若比说明多一行，桌面按钮仍会移动增长量的一半；测试覆盖 en、ar、ru 三条提示。
- 现货兑换没有警告时槽位是空白；同时成立的第二条警告要等第一条消失后显示。
- 持仓卡长数据退回两行时盈亏列起点比常规两行排法靠前 10px；一行排法里分享按钮 44px 命中区可以碰到箭头的行内起点一侧（规格允许它盖住展开按钮），测试允许箭头的点落在分享按钮上。

## 后续与替代关系

- 运营方决定：市价/限价平仓的提示是否改为稳定槽位（代价是常驻空白），以及 TP/SL 滑点提示是否挪到确认按钮上方的固定区（需同步修改 `docs/position-tpsl-slippage-warning.md`）。决定后从 `confirmation-notice-slot-contract` 的待处理清单移除对应条目。
- 逐仓保证金弹窗的同类按钮下推（桌面 +27px）归批 5，未在本批处理。
