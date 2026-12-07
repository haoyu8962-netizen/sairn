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

## 第二轮：首轮复审之后（2026-12-08，追加）

首轮复审（gpt-6.2-sol，未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b7-round1-gpt-6.2-sol.md`）结论为需小修：A1 一条、B1 七条、B2 两条、C 两条。本节只追加，不改写上文。

### 首轮未写的未运行项（补记）

- `pnpm audit`：首轮未运行。理由是本批没有改依赖或补丁；本轮同样未运行。
- `apps/terminal/tests/browser/csp-coverage.mjs`：两轮都未运行。理由是本批没有新增 HTML、内联脚本或外部请求。Lambda 构建、`check-lambda`、两个入口 `node --check`、`test:cloudfront` 在首轮已运行（见上文）；CSP 相关的 Vitest 契约在全量 Vitest 里。

### A1：手机 Scale 长金额把标签挤成省略号（停下，待运营方决定）

- 复现（本工作树探针，Chromium、Playwright 协议输入，USDH 永续，数量 9，起止价 130,000 / 160,000，标记价 145,000，余额 1,000,000）：英文 320px 三种数字格式的价值标签 `55/64`–`56/64`（`clientWidth/scrollWidth`）；俄语 320px 的价值、保证金，375 / 390px 的价值被截。复审报告的阿语截断在同样输入下没有复现，三种数字格式下阿语每行都完整，原因未查明。
- 批 2 已有、与本批无关的截断（USDC 市场同样出现）：俄语 Scale 的预估费用标签（三个宽度），320px 俄语 TWAP 每笔数量标签、俄语 Scale 价值标签。TWAP 没有本批引入的截断。
- 红灯：新增浏览器用例「keeps every phone scale and TWAP summary label and amount whole」在修复前于 320 / 375 / 390px 全部失败（320px 共 59 行差异，例如 `320px en en-US scale light: "Order Value" is cut`）。
- 量过的修法 S1：`SummaryRow` 加可选的 `wrapValue`，行改为 `flex-wrap gap-x-2`、金额 `ms-auto`，只给 Scale 的价值与保证金行。放得下时版式不变（108 个组合里 93 个与修复前逐项相同，包括所有放得下的 USDC 组合）；放不下时金额换到下一行，行高 20 → 36px，按钮下移 16px（一行）或 32px（两行）。逐字输入结束价 `160000` 时按钮 top 依次为 644、620、620、620、620、636（644 是批 2 已有的校验提示行），只在最后一位换行一次；标记价在 144,999 到 1,000,001 之间跳动 7 次，按钮不动（Scale 金额不随标记价变）。
- 停下的原因：375×667 俄语时，S1 让按钮底边从 658 移到 674，超出 667 的视口，按钮从首屏内完整可见变成部分在首屏外；320×568 时按钮在修前修后都在首屏外（658 / 674 / 705）。按任务书这一项不提交产品改动。
- 其他方案（未实现、未量）：缩短标签文案（改译文，属运营方决定）；把 Scale 金额改回 `$`（撤回 #5b）；小屏缩小字号。
- S1 补丁（相对 `3dab7db64`）保留在这里，运营方决定采用时可直接应用：`summary-row-view.tsx` 增加 `wrapValue?: boolean`，根元素类名在 `wrapValue` 时用 `flex-wrap gap-x-2`、否则 `gap-2`，金额 span 在 `wrapValue` 时加 `ms-auto`；`scale-order-summary.tsx` 的 `Order Value` 与 `Margin Req.` 两个 `SummaryRow` 传 `wrapValue`。
- 用例现状：所有截断登记在 `PENDING_LABEL_CUTS`（按宽度、语言、订单、标签），修好或出现新截断都会失败。

### B1、B2、C1、C2

- B1 七条都补了 jsdom 精确断言：USDH 永续六类普通订单逐行；USDH 现货市价与限价的价值；三种数字格式切换后的完整金额（`150 000,00 USDH` 等）；USDH 与 USDC 永续 TWAP 的触发价、最高价、卖出最低价；大于一千的非 USDC 价格逐字核对分组；USDC 现货 Scale 的完整金额。
- B2 两条：阿语 × 三种数字格式的手机 Scale 断言每行 DOM 精确文本（`95,500`、`105,25`、`100,38 USDH`、`10,04 USDH` 等）。
- C1：`order-summary-units.test.ts` 去掉 mock 的 `ar`，只测三种设置；阿语方向与三种设置的交叉放在浏览器用例里。parity 文档的采样说明已改成事实。
- C2：`AGENTS.md` 的指针写明适用的行与两个例外；浏览器规格的注释按实际断言分成精确文本、只校验外形、只查币种和逐字符可见四类。

### 已知的基线问题

- 阿语加 fr-FR 时空格分组的数字在从右到左的行里绘制顺序颠倒（DOM `12 345` 画成 `345 12`），批 2 上同样存在，属于数字双向隔离（批 1 的范围）。新加的阿语断言只钉 DOM 文本与字符未裁切，不钉绘制顺序。

### 第二轮的门禁读数

- 本轮没有产品代码改动（相对 `3dab7db64` 只改了测试、`AGENTS.md`、parity 文档和本记录）。`pnpm check`、`pnpm typecheck`、`git diff --check`、`memory:check` 通过。
- 全量终端 Vitest：13,954 通过，1 失败（`vite-development-cache`，沙盒内 `listen EPERM`）；沙盒外单独重跑 1/1 通过。
- 订单录入 Playwright 整套（`CI=1`，端口 4431 的临时配置副本，清过 `.vite-mobile-trade-all-orders`）：首跑 179/180。失败的是批 2 用例「keeps the desktop available row height when the Swap entry appears (224px column, long balance, en, light)」，读到行高 17.5（期望 33.5），当时全量 Vitest 正同时在跑；单独重跑该用例所在组 6/6 通过。滑杆套件 22/22。
- 变异：B1 七条（16、18、20、22、27、28、29）各被新增的 jsdom 断言拦下；B2 两条（23、26）被阿语精确文本用例拦下；A1 用例对四条变异变红（套用 S1 使登记的截断消失、Scale 金额改回 `$`、只在阿语加宽金额、只在 320px 加宽金额）。每条还原后都核对了文件哈希。
- 未运行：两种配对的生产构建、`perf:startup`、Lambda / CSP 门。原因是本轮没有产品代码改动，产物与首轮读数对应的 `3dab7db64` 相同。`pnpm audit` 未运行，原因同上一段。
