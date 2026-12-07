<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-b7-order-summary",
  "date": "2026-12-08",
  "title": "UI 审查批 7：订单摘要的价格单位与手机费用行",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "审查条目 #5b 已修：非 USDC 计价市场的桌面摘要与两端共用的 Scale、TWAP 摘要不再把价格写成 $，金额写成两位小数加计价币，USDC 市场逐字不变。#5a（手机六类订单没有费用行）停下未改：现行对照文档表格要求费用行，同一文档 2026-11-04 一节与当时的任务记录写明按官方移除，待运营方决定。费用金额仍是 $（边界外）。几何只有 Chromium 协议输入读数。",
  "thread": null,
  "baseCommit": "208c9fa8fafd24ab5fa39296bf456aa10cd5489f",
  "commits": [],
  "sources": [
    { "path": "docs/order-entry-surface-parity.md" },
    { "path": "docs/trading-toolbar-redesign.md" },
    { "path": "docs/work-memory/sessions/2026-11-04-mobile-order-summary-official.md" },
    { "path": "apps/terminal/src/lib/trade/order-summary-units.ts" },
    { "path": "apps/terminal/src/lib/tests/order-summary-units.test.ts" },
    { "path": "apps/terminal/tests/browser/order-entry-stability.pw.ts" }
  ],
  "supersedes": []
}
-->
# UI 审查批 7：订单摘要的价格单位与手机费用行

## 背景与范围

2026-12-07 终端 UI/UX 审查的条目 #5（复核矩阵 `.worklog/ui-ux-audit-2026-12-07/phase1-matrix.md` 第 171 行，未入库）分两部分：a. 手机市价、限价与四种条件单的摘要没有费用行（Chrome 375px、USDH 市场实测，TWAP 与 Scale 有）；b. 桌面摘要与 Scale 摘要把价格写成 `$`（jsdom 复现，现货 Scale 起始价 `$0.123`）。本批叠在批 2 之上（分支 `fix/ui-audit-b7-order-summary`，起点 `208c9fa8f`），只改展示，文件边界由总控划定：摘要组件、手机摘要段、一个共享的纯函数文件与它们的测试；`trade-panel.tsx` 等批 2 文件、费用与保证金计算、提交路径都不在范围内。同步记录。

## 结论与依据

- **a 是规范内部的冲突，停下。** `docs/order-entry-surface-parity.md` 第 29 行（八类订单表格的市价一行）写摘要包含「费用」，第 30–34 行限价与条件单写「同上」或「普通杠杆订单摘要」。同一文档第 224 行写运营方 2026-11-04 要求「另外移除预估费用行」，第 227 行写官方取证结论「手机摘要只有 Liquidation Price、Order Value、Margin Required，以及市价单的 Slippage 四行；费用行只在桌面显示」，第 242 行写已移除。`docs/work-memory/sessions/2026-11-04-mobile-order-summary-official.md` 第 43、50、67 行同样记载。规划阶段判断 a 是「实现没跟上规范」不成立：手机省略费用行是有记录的决定，与表格冲突，按任务书停在这一项，没有改代码，也没有量 CTA 位移（改了才需要量）。
- **b 是实现没跟上已有做法，但只限非 USDC。** 已有做法：`docs/trading-toolbar-redesign.md` History values 的 Positions 一条（非 USDC 抵押的仓位弹窗价格不带 `$`，金额写成抵押币）与 Closed PNL 一条（「USDC markets keep the dollar format, a market quoted in another token shows that token's display name」），以及 parity 文档第 238–239 行的手机普通订单摘要（金额两位小数加报价币，清算价不带 `$`）。互相矛盾的一处：手机普通订单对 USDC 市场也写 `USDC` 后缀，桌面写 `$`；parity 文档第 249 行把「桌面摘要的空值与单位」列为待运营方决定。所以本批只改非 USDC 计价市场，USDC 市场逐字保持原样，不替运营方决定那一项。

### 改动

- 新文件 `apps/terminal/src/lib/trade/order-summary-units.ts`：`getOrderSummaryQuoteSymbol`（所选市场 `pairName` 的报价部分，与手机 `priceUnitLabel` 同源，未加载时按 USDC）、`formatOrderSummaryPrice`、`formatOrderSummaryAmount`。纯函数，格式化函数由调用方传入（ADR 0036）。
- `order-summary.tsx`（强平价、订单价值、所需保证金）、`scale-order-summary.tsx`（起止价、订单价值、保证金）、`twap-order-summary.tsx`（触发价、最高/最低价）改用这三个函数。桌面面板不在边界内、不能多传一个属性，所以三个组件自己调用 `useSelectedMarketInfo()`（`trade-form-fields.tsx` 已有同样做法）；单独渲染它们的三个测试文件因此加了这个 hook 的 mock。
- 没有改 `mobile-trade-view.tsx`：手机的 Scale 与 TWAP 走同一组件，普通订单行本来就按报价币写。
- 没有新增文案；`pnpm i18n:extract` 后 `.po` 无变化。

## 验证与限制

见本批最终报告（总控会话），这里只记结论：单元与属性测试新增 4 + 4 + 1 例，全量终端 Vitest 一次 13,948 通过、1 失败（`vite-development-cache` 在沙盒内 `listen EPERM`，沙盒外单独重跑 1/1 通过）；订单录入 Playwright 配置整套 174/174（批 2 的 161 例加本批 13 例，端口改到 4431 的临时副本，`CI=1`，清过 `.vite-mobile-trade-all-orders`）；单元变异 16 条全部变红，浏览器变异（桌面订单价值、Scale 起始价改回 `$`）两例变红；滑杆浏览器套件 22/22。

包体（本工作树、无 `.env.local`、未固定构建身份，各一次构建）：配对关闭总量 3,752,979（+4,536，余 5,464），交易启动余 3,860，手机运行时余 1,947，桌面运行时余 622，`trade-terminal-page` 132,125（余 747）；配对开启总量余 2,655，桌面运行时余 608，`trade-terminal-page` 余 766，`api-wallet` 余 316，`vaults-page` 余 283。同一工作树把三个摘要组件换回 `208c9fa8f` 后的配对关闭构建：总量 3,752,806、桌面运行时 213,600、`trade-terminal-page` 132,110，所以本批的增量约为总量 +173、交易启动 +104、`trade-terminal-page` +15，桌面运行时 −59（单次读数，构建身份差异可达数百字节）。都没有低于手册 §8 的报警线。Lambda 构建、`check-lambda`、`test:cloudfront` 125/125、图表产物校验通过。

## 后续与替代关系

- 待运营方决定：手机六类订单是否加费用行（parity 文档第 29 行对第 227 行）。若加，按批 7 任务书先量 320×568、375×667、390×844 × 六类 × en/ar 的下单按钮位置再改。
- 待运营方决定（沿用 2026-11-04 的待决项）：USDC 市场摘要用 `$` 还是 `USDC` 后缀，两端是否统一。
- 后续：费用行金额（`components/trade/components/order-fee-summary-value.tsx` 的 `formatUSD`）对非 USDC 市场仍写 `$`，不在本批边界内。
- 后续：把计价币作为属性从 `trade-panel.tsx` 传入摘要，替换摘要组件里的 `useSelectedMarketInfo()`（需要改批 2 边界内的文件）。
- 本记录不替代此前的记录；2026-11-04 记录里「Scale/TWAP 与桌面摘要的显示仍待决定」一项，本批只处理了其中非 USDC 计价市场的单位。
- 未验证：现货非 USDC 报价只在 jsdom 里测过（浏览器夹具只有 `BTC-USDH` 建设者永续）；真实钱包、真机与 WebKit / Firefox 未测。
