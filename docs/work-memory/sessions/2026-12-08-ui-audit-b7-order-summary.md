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

## 第三轮：第二轮复审之后（2026-12-08，追加）

第二轮复审（gpt-6.2-sol，未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b7-round2-gpt-6.2-sol.md`）指出 `183719d80` 的新测试本身留了四条缺口、文档有三处写宽或写错。本轮只改测试与文档，产品文件和 `summary-row-view.tsx` 都没动；A1 仍等运营方决定。上文不改写，以下是更正和补充。

### 对上文的更正

- 第二轮一节第 69 行一带说「复审报告的阿语截断在同样输入下没有复现……原因未查明」，这个说法不对：两边用的是两套输入。本批的样本（数量 9、起止价 130,000 / 160,000）在 320px 读到阿语价值、保证金标签 `44/44`、`63/63`；首轮复审的样本（数量 9、起止价 12,345,678 / 24,680,123，价值 `166 616 104,50 USDH`）读到 `42/44`、`49/63`。两组读数都成立，差别来自金额大小。窄屏矩阵只用前一组输入，所以阿语的大额截断没有被用例覆盖，记为后续。
- 第二轮一节第 81 行写阿语「断言每行 DOM 精确文本」，第二轮的实现其实只比较前四个值（`values.slice(0, 4)`），不含费用行。本轮改成断言行数与五行的标签和金额，见下文。
- 第二轮门禁一节第 95 行写「产物与首轮读数对应的 `3dab7db64` 相同」，这个说法不对：构建 SHA 取自 `git rev-parse HEAD`，提交不同，构建身份就不同，而且那一轮没有重建。应读作：无产品文件改动，沿用首轮验证结论，本轮未重建。本轮同样如此。

### 本轮改动（`order-entry-stability.pw.ts` 与 parity 文档）

1. 恢复首轮的阿语 375px 用例（起止价 95 / 105，查除费用行外不出现 `$`、整个摘要字符未被裁切），逐字与 `3dab7db64` 相同。保留第二轮的 95.5 / 105.25 用例，改成断言行数（5）和每行的标签与金额（费用行在内）。
2. 窄屏矩阵重写：
   - 每个组合开一个新页面，只注入一次数字格式设置；用渲染出来的 Scale 价值（如 `1 305 000,00 USDH`）或 TWAP 费率的小数符号确认格式生效。
   - 行按结构读取（摘要的唯一子元素下每行一个元素，各含标签和金额）并计数（Scale 5 行、TWAP 3 行），不按类名筛选。
   - 每一行的金额都逐字符检查，登记行也一样。
   - 登记表 `PENDING_LABEL_CUTS` 按「宽度 × 语言 × 订单类型 × 标签」列出，每个键在三种数字格式里逐格消耗：每格必须仍被截断，且可见宽度不低于登记的下限（本机 `clientWidth` 减 4px）。
   - 两处离边界不足 1.5px 的边界行（`BORDERLINE_LABELS`：320px 阿语 Scale 费用标签、俄语 TWAP 费用标签，本机 56/56，各余 0.97 / 0.80px）不断言截或不截，只断言可见宽度下限 52px。离边界也近的两个登记项照写读数：320px 俄语 TWAP `Размер субордера` 差 2.78px，390px 俄语费用标签差 2.92px。字体变宽只会让它们截得更多。
   - 读数都来自本机 macOS 无头 Chromium（阿语字形来自系统的 Geeza Pro），Linux 没有实测。
3. USDC 单行用例改为断言 5 行、每行行高 20px（手写），且标签与金额在同一文字行上。
4. 批 2 用例「Swap entry appears」的两次读数之前，各加一处等待：先加载四种字重的 IBM Plex Sans Variable，再等 `document.fonts.ready`，最后用 `document.fonts.check` 确认。这是批 2 那段代码里唯一的改动，断言、期望值和采样都没动。
5. 规格的四类注释、parity 文档的采样说明和 A1 一段都按上面的实际断言重写了，并写明两套阿语输入。

### 变异重放（每条注入后先看过 `git diff --stat`，还原后核对文件哈希）

- 复审点名的各条：
  - `arabic-legacy-dollar`：红，恢复的旧用例等不到 `USDH`。
  - `arabic-legacy-clip`：红，旧用例的 `clippedCharacters` 报 `masked by clip-path`。
  - `arabic-extra-dollar-row`：红，旧用例读到 `Extra1 $`；95.5 / 105.25 用例的行数断言也红，4 条失败。
  - `pending-hidden-value`：红，`value of "Order Value" … painted at opacity 0`。
  - `pending-only-ellipsis`：红，`"Order Value" keeps 12px, less than 51px`。
  - `pending-one-format-fixed`：红，`375px ru de-DE scale light: registered cut "Стоимость ордера" is whole`。
  - `hidden-unregistered-row`：红，`"سعر البداية" is cut` 加逐字符 `clipped by … overflow-hidden`。
  - `usdc-all-rows-two-lines`：红，`Expected 20, Received 44`。
  - `narrow-format-inert`：红，期望 `1.305.000,00 USDH`，读到 `1,305,000.00 USDH`。
- `font-metrics-01`：绿，两处边界行不再误报。另加的 `borderline-heavy-cut`（把 320px 俄语 TWAP 费用标签压到 12px）：红，`keeps 12px, less than 52px`，所以把边界行截掉一大截不会漏掉。边界行漏掉的只有 4px 以内的轻微截断，这是有意的容差。
- 首轮与第二轮的抽查：
  - jsdom 拦下：16、18、20、22、27、28、29；
  - 浏览器拦下：19（期望 `… USDH`，读到 `$100.00`）、23、26；
  - 套用 S1：红，`registered cut "Order Value" is whole`。
- Swap 用例的字体时序：在仓库外的临时规格里，第一次导航后等 2 秒，第二次导航把 `.woff2` 延迟 1.4 秒并关闭缓存。没有字体等待的两例（明暗）失败：17.5 / 149.5 对 33.5 / 165.5，与复审读数相同；加了等待的两例通过。连跑五轮的读数见门禁。

### 未运行

- 全量 Vitest、两种配对的生产构建、`perf:startup`、Lambda / CSP、`pnpm audit`：本轮没有产品文件改动，沿用首轮验证结论，本轮未重建。

### 后续

- 阿语大额截断（复审样本 12,345,678 / 24,680,123 × 9，读到 `42/44`、`49/63`）没有用例覆盖，随 A1 的决定一起处理。
- 登记表与边界行要在 Linux（CI 的 Ubuntu 24.04）上量一次；在那之前，CI 上登记项如果「不再被截」就会误红，要按 Linux 读数更新。

### 第三轮的门禁读数

- `pnpm check`、`pnpm typecheck`、`git diff --check` 通过。改到的四个 Vitest 文件（`order-summary`、`twap-order-summary`、`order-summary-units`、`twap-i18n`）35/35，本轮没有改它们。
- 订单录入 Playwright 整套（`CI=1`，端口 4431 的临时配置副本，清过 `.vite-mobile-trade-all-orders`，`--workers=3`）首跑 181/181。
- 窄屏矩阵、三条阿语用例和 USDC 单行用例在 `--workers=2` 下连跑三轮，每轮 8/8。
- 批 2 的 Swap 用例（224px、长余额、英文，明暗两例）`--repeat-each=5`，10/10。
- 临时规格：带字体等待的一组在字体延迟 1.4 秒时 `--repeat-each=5`，10/10；不带等待的一组首跑两例都失败（见上文）。
- 滑杆套件 22/22。`memory:check`、`memory:test` 见提交前的运行。
- 边界说明：浏览器读数都来自本机 macOS 无头 Chromium，输入是 Playwright 协议输入。

## 第四轮：终验之后（2026-12-08，追加）

终验（gpt-6.2-sol，未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b7-round3-gpt-6.2-sol.md`）指出，`07dd53892` 给边界行和登记行开的豁免让标签跳过了逐字符绘制检查，「4px」的说法也写宽了。本轮只改 `order-entry-stability.pw.ts` 里本批的那一段和本记录；产品文件没动，批 2 的那段仍只有上一轮那 6 行字体等待。

### 对上文的更正

- 第三轮一节说「把边界行截掉一大截不会漏掉……只会漏掉 4px 以内的轻微截断」，规格注释说更深的裁切会失败，两处都写宽了。登记表与边界行的下限约束的是**标签盒宽**（`clientWidth`），容差是「标签盒宽比本机读数最多窄 4px」，不是可见范围。遮罩、透明、遮挡由逐字符检查负责，而在 `07dd53892` 里，边界行和登记行的标签恰好跳过了逐字符检查：给 `Комиссии` 加 `clip-path: inset(0 26px 0 0)` 时，盒宽仍是 56/56，用例照样通过。

### 改动

- 新增 `labelPaintIssues`：对登记行和边界行的标签运行 `clippedCharacters`，只放过越过标签自身行内末端的那些字符上的两类发现，即「被该标签自身裁切」和「中心被遮挡」，也就是省略号截断本身。其余发现照常报告，覆盖每个字符：遮罩（`clip-path`、`mask-image`）、`opacity`、文字色 alpha、`visibility`、被祖先裁切、纵向裁切、起始侧裁切、超出视口。
- 规格注释改成按实际行为描述：下限只约束标签盒宽，盒内画出了什么由逐字符检查负责。

### 被删除、改写或被新分支绕过的断言（`git diff 183719d80..HEAD -- order-entry-stability.pw.ts`，行号以本轮提交为准）

| 原断言（`183719d80`） | 原来保证什么 | 现在由谁保证（行号） | 豁免的行与范围 |
| --- | --- | --- | --- |
| 阿语 95.5 / 105.25：`values.slice(0, 4)` 与 `ARABIC_SCALE_ROWS` 精确相等 | 前四行金额的 DOM 文本 | 第 1061 行断言行数为 5，第 1062 行断言五行的标签与金额（费用行在内），第 1065 行断言整个摘要字符未被裁切 | 无 |
| 首轮阿语 95 / 105 用例（`183719d80` 已删） | 除费用行外不出现 `$`，整个摘要字符未被裁切 | 已原样恢复：第 987、988 行 | 费用行不查 `$`（费用金额仍是美元，是有意的） |
| `readSummaryRows` 按 `span.truncate` 取行 | 每行的标签、金额、是否截断、行高 | `readStructuredRows`（第 995 行）按结构取行；第 1213 行断言行数与每行有两个子元素 | 无 |
| 矩阵在同一页面累积 `addInitScript` | 三种数字格式 | 每个组合一个新页面，只调一次 `setNumberFormat`（第 1206 行）；第 1214 行（Scale 价值精确文本）和第 1215 行（TWAP 费率小数符号）确认格式生效 | 无 |
| TWAP 用 `toMatch(/\d/u)` 等待渲染 | 摘要已渲染 | 改为等 `%` 出现；第 1213 行断言 3 行，第 1215 行断言费率数字 | 无 |
| 登记行：`!labelWhole` 时 `seenPending.add` 后 `continue`，跳过标签与金额的全部检查 | 登记项至少在某个格式里仍被截断 | 第 1228 行逐格断言仍被截断；第 1247 行断言每格恰好出现一次；第 1224 行断言标签盒宽下限；第 1220 行检查金额逐字符；第 1230 行用 `labelPaintIssues` 检查标签逐字符（本轮补） | 只豁免标签末端越界字符上的「被自身裁切 / 被遮挡」，以及「盒宽比本机读数窄 4px 以内」 |
| `seenPending`（集合）与 `PENDING_LABEL_CUTS[width]` 相等 | 每个登记标签在该宽度至少截断一次 | 第 1198 行与第 1247 行改为按「宽度 × 语言 × 订单 × 标签 × 格式」逐格消耗 | 无 |
| 未登记行：`!labelWhole` 报 `is cut` | 标签完整 | 第 1234 行（同义，改用结构读数） | 边界行（`BORDERLINE_LABELS`）不断言截或不截，只断言盒宽下限 52px（第 1224 行），并走第 1230 行的逐字符检查 |
| 未登记行：`clippedCharacters(按文本定位的行)` | 整行逐字符可见 | 第 1235 行（`clippedCharacters(rowLocator)`，按结构定位），第 1220 行另查金额 | 登记行和边界行不走第 1235 行，改走第 1220 行（金额）加第 1230 行（标签） |
| USDC 单行：各行行高等于首行 | 没有哪一行换行 | 第 1258 行断言 5 行；第 1260 行断言每行行高为手写的 20px；第 1261 行断言标签与金额在同一文字行 | 无 |
| `test.setTimeout(240_000)`、在矩阵用例的页面上 `setViewportSize` | 超时预算、视口 | 改为 300,000，视口在每个组合的新页面上设置 | 无 |

表中每一行都填得出「现在由谁保证」，不需要再加回断言。

### 变异重放

见本轮门禁一节。

### 后续（读数追加）

- A1 仍等运营方决定。
- 阿语大额样本（12,345,678 / 24,680,123 × 9）没有用例覆盖。
- 阿语加 fr-FR 的数字绘制顺序颠倒、批 2 的俄语标签截断，都是基线问题。
- Linux 实测：终验用 CDP 读到，俄语标签用的是随应用加载的 IBM Plex Sans，阿语字形来自系统字体；320px 阿语保证金标签只余 +2.08px。登记表、边界行和「完整」断言都需要在 CI（Ubuntu 24.04）上实测后再定。

### 第四轮的门禁与变异读数

- `pnpm check`、`pnpm typecheck`、`git diff --check` 通过；`memory:check`、`memory:test` 在提交前运行。
- 订单录入 Playwright 整套（`CI=1`，端口 4431 的临时配置副本，清过 `.vite-mobile-trade-all-orders`，`--workers=3`）首跑 181/181。窄屏矩阵、三条阿语用例和 USDC 单行用例在 `--workers=2` 下连跑三轮，每轮 8/8。
- 变异（每条注入后先看过 `git diff --stat`，还原后核对了文件哈希）：
  - `borderline-label-mask`：红，`label "Комиссии": К (#0 …) is masked by clip-path inset(0px 26px 0px 0px)`。
  - 登记标签加 26px 遮罩：红，`label "Order Value": O (#0 …) is masked by clip-path`。
  - 登记标签盒宽压到 50px：红，`keeps 50px, less than 51px`。压到 52px：绿，在容差内。
  - 边界行金额 `opacity: 0.2`：红，`painted at opacity 0.2`。登记行金额 10px 遮罩：红，`masked by clip-path inset(0px 10px 0px 0px)`。
  - `font-metrics-01`：绿，不误红。`borderline-heavy-cut`、`pending-only-ellipsis`：红。
  - 抽查：`arabic-legacy-dollar`、`arabic-legacy-clip`、`arabic-extra-dollar-row`、`pending-hidden-value`、`pending-one-format-fixed`、`hidden-unregistered-row`、`usdc-all-rows-two-lines`、`narrow-format-inert`、套用 S1、19、23、26 都仍是红。
- 未运行：全量 Vitest、生产构建、Lambda / CSP、`pnpm audit`。本轮没有产品文件改动，沿用首轮验证结论，本轮未重建。
- 边界说明：浏览器读数都来自本机 macOS 无头 Chromium，输入是 Playwright 协议输入。

- 补记：parity 文档「窄屏矩阵」一条（第 341 行）原来仍是 `07dd53892` 的写法，说的是「可见宽度」「只断言可见宽度下限 52px」，与 `6cf9cc01f` 的规格不符。已在紧随 `6cf9cc01f` 的文档提交里同步更正为：标签盒宽下限，加上登记行与边界行标签的逐字符绘制检查。该提交只改文档与本记录。

## 第五轮：第四轮终验之后（2026-12-08，追加）

第四轮终验（gpt-6.2-sol，未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b7-round4-gpt-6.2-sol.md`）指出三处问题：

- `labelPaintIssues` 的豁免放过了「标签自己不再截断」时的遮挡（major）；
- 两处文档写得比实现宽（minor）；
- 本记录一处计数写错（nit）。

本轮只改了两处：`order-entry-stability.pw.ts` 里本批那一段，以及 parity 文档第 341 行。产品文件、批 2 那段（包括 `clippedCharacters`）、登记表的键与下限都没动。

### 改动

- `labelPaintIssues` 的豁免加了前提：标签自身确实在做末端省略。三个条件缺一不可：
  - 计算样式的 `overflow-x` 是 `hidden` 或 `clip`；
  - `text-overflow` 是 `ellipsis`；
  - `scrollWidth > clientWidth`。

  条件不满足时，任何发现都不豁免。理由已按事实写进函数注释：用省略号截断时，越过末端的字符（包括只越过一部分的）被省略号顶掉、不会绘制。终验用 CSS Highlight 加 PNG 差分在干净代码上量过，320px `Order Value` 被豁免的 #9–10 落在实际未绘制的 #7–10 之内。反过来，`overflow: visible` 或 `text-overflow: clip` 时，越界或跨边的字符会画出全部或一部分，遮住它们就是真实缺陷。
- 规格注释、parity 文档第 341 行都改成按实际能力描述，见下一节「更正」。
- 本轮没有删改已有断言：只在 `labelPaintIssues` 里加了一个前提（豁免变窄），并改写了注释。

### 更正

- 第四轮一节说「其余发现照常报告，覆盖每个字符：遮罩……被祖先裁切、纵向裁切、起始侧裁切」，表里第 6、9 项的「豁免」一栏也是这个意思。这些写法比实现宽，原文不改，在这里更正：
  - 盒内的字符（没有越过标签行内末端的）：`clippedCharacters` 的全部发现都报告。
  - 越界的字符：仅当标签自身在做末端省略（上面三个条件）时，放过两类发现：一是「被该标签裁切」，按标签类名识别，不分裁切轴，所以标签自身造成的纵向裁切也会被放过；二是「中心被遮挡」。这些字符本来就被省略号顶掉、没有画出来。其余发现（遮罩、透明度、文字色 alpha、可见性等）仍报告。
  - 标签不在做末端省略时，不豁免任何发现。
  - 不保证两点：一是按类名识别「该标签」，同类名的祖先 `span` 的裁切会被当成标签自己的（真实 DOM 里行容器是 `div`，没有这样的祖先）；二是 `clippedCharacters` 只报告第一个裁切祖先。
- 第三轮门禁一节（第 204 行）写「窄屏矩阵、三条阿语用例和 USDC 单行用例……每轮 8/8」，阿语用例的条数写错了，原文不改。定向命令列出的 8 条是：三条窄屏矩阵、四条阿语用例（95 / 105 一条，95.5 / 105.25 三条）、一条 USDC 单行。第四轮门禁一节同样按这个口径理解。

### 豁免读数（干净代码，改后）

- 27 个登记格：豁免共 117 条，与终验读数一致，各格的序号也一致。320px 每种格式各一组：
  - `Order Value` #9–10；
  - `Стоимость ордера` 13 条；
  - `Треб. маржа` #10；
  - `Ориент. комиссия` 13 条；
  - `Размер субордера` #15。

  375px：`Стоимость ордера` 4 条、`Ориент. комиссия` 3 条。390px：两者各 1 条。
- 边界行六格：0 条。

### 第五轮变异表（每条注入后都先看过 `git diff --stat`，`-g` 用到的模式先用 `--list` 确认收集到了：320px 矩阵 1 条、375px 矩阵 1 条、矩阵 3 条、阿语 4 条、阿语精确 3 条、USDC 1 条、组合 8 条；还原后都核对了文件哈希）

| 变异 | 改前（`bd0e902f9`） | 改后 | 拦下的断言 |
| --- | --- | --- | --- |
| `edge-overlay`：320px 俄语 TWAP `Комиссии`，`max-width:54px; overflow:visible`，盖住末字 #7（越界 1.89px，`hit:true`，三种格式） | 绿 | 红 | `label "Комиссии": и (#7 …) covered by div` |
| 同一构造，阿语边界行 `الرسوم المقدرة` 末字 #13 | — | 红 | `ة (#13 …) covered by div` |
| 同一构造，登记行 `Order Value` 末字 #10 | — | 红 | `e (#10 …) covered by div` |
| 保持 `overflow:hidden`，`text-overflow:clip`，盖住跨边字符 #9 | — | 红 | 越界字符不再豁免，报告标签自身裁切与遮挡 |
| 保持省略，只盖住已被省略号顶掉的 #10 | — | 绿（有意：该字符本来就没画出来） | — |
| 同类名祖先 `span`（盒宽 40px）裁切，标签自身 `overflow:visible` | — | 红 | `keeps 40px, less than 52px`，以及 `с (#5 …) clipped by span…` |
| `borderline-label-mask`、登记标签 26px 遮罩、`borderline-heavy-cut`、`pending-only-ellipsis`、`pending-hidden-value`、`pending-one-format-fixed`、`hidden-unregistered-row`、`arabic-legacy-dollar`、`arabic-legacy-clip`、`arabic-extra-dollar-row`、`usdc-all-rows-two-lines`、`narrow-format-inert`、19、23、26 | — | 全部红 | 同前几轮 |
| 套用 S1 | — | 红 | 375 / 390px 报 `registered cut "Стоимость ордера" is whole`；320px 那条用例首先因加载超时（`toBeVisible`）失败 |
| `font-metrics-01` | — | 绿 | 不误红 |
| 登记标签盒宽压到 52px / 51px / 50px | — | 绿 / 绿 / 红 | 50px 报 `keeps 50px, less than 51px` |

复审「关闭自身 overflow 后盖末字」的三格，就是上表第一行在三种数字格式下的三个组合（同一条 320px 用例覆盖）。

### 第五轮门禁

- `pnpm check`、`pnpm typecheck`、`git diff --check`、`memory:check`、`memory:test` 在提交前运行，见下一句；本轮通过。
- 订单录入 Playwright 整套：
  - 首跑（`CI=1`，`--workers=3`）：176/181。失败的 5 条是批 2 与其他已有用例（`desktop-order-entry-layout` 的选项间距、手机方向标签、桌面预填恢复、320px 长余额、300px Swap），都卡在夹具加载时 5 秒内等不到 `Theme` 按钮，当时机器负载为 14–23。
  - 这 5 条单独重跑：5/5。
  - 整套第二次（`--workers=2`）：181/181。
- 窄屏矩阵、阿语、USDC 单行用例在 `--workers=2` 下连跑三轮，每轮共 8 条：三条矩阵、四条阿语、一条 USDC。
  - 第一轮 7/8：USDC 单行用例同样因 `Theme` 按钮加载超时失败。
  - 第二、三轮 8/8。
- 未运行：全量 Vitest、生产构建、Lambda / CSP、`pnpm audit`。本轮没有产品文件改动，沿用首轮验证结论，本轮未重建。

## 第六轮：第五轮终验之后（2026-12-08，追加）

第五轮终验（gpt-6.2-sol，未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b7-round5-gpt-6.2-sol.md`）只指出两处文字问题，本轮只改注释与文档：规格里只动注释行，产品文件不动。

### 更正

- 第五轮一节第 229–234、242 行把三个条件（`overflow-x` 为 `hidden` 或 `clip`、`text-overflow: ellipsis`、`scrollWidth > clientWidth`）写成了「标签自身在做末端省略」的判定，并写「`text-overflow: clip` 时越界或跨边的字符会画出全部或一部分」。两处都写宽了，原文不改，在这里更正：
  - 三个条件是本检查采用的保守过滤前提，比浏览器实际画出省略号的条件窄。终验实测到两类会画省略号、前提却为假的情形：一是标签只超出 0.3px 时读数仍是 56/56，末端已画成省略号（俄语费用标签，78 个像素变化，末端 #6–7 不画）；二是 `overflow: auto` / `scroll`，以及 `overflow-x: visible; overflow-y: hidden`（计算值为 `auto` / `hidden`）。这些情形下不豁免，检查偏严；当前产品的标签不用这些样式。
  - `text-overflow: clip` 时，仍有部分落在盒内的字形会画出可见部分（英文跨边的 #9 有 18 个着色像素），完全越界的字形不画（#10 是 0 个像素）。
- 第五轮一节第 245 行说「第三轮门禁一节（第 204 行）」，归属写错了。第三轮的标题在第 149 行，原句在第 153 行；第四轮的标题在第 201 行，同样的写法在第 204 行。前面说的「8 条 = 三条矩阵、四条阿语、一条 USDC」那条更正，同时适用于第三轮第 153 行和第四轮第 204 行。

### 门禁

- `pnpm check`、`git diff --check`、`pnpm memory:check` 已运行。
- 其余门禁未运行，因为本轮只改注释与文档。

## 第七轮：运营方决定「照官方改」之后（2026-12-08，追加）

运营方 2026-12-08 对 A1 的决定是「照官方改」：摘要行不再用省略号截断标签，放不下就折行、行变高。官方读数见总控只读实测 `.worklog/ui-ux-audit-2026-12-07/phase2c-official-four-decisions.md`。任务书给了一个停止条件：如果行情跳动让金额在一行与两行之间来回跳，导致下单按钮上下跳，就停在这一项，交回读数与可选做法。

### 试做与停下

- 试做：普通、Scale、TWAP 三种订单摘要的标签去掉 `truncate`，改为 `min-w-0 break-words`，可以在词间折行；金额保持 `whitespace-nowrap`，作为不换行的整块。改动在 `summary-row-view.tsx` 与 `mobile-trade-summary-view.tsx` 两处，没有提交，量完已还原。
- 第一组探针：市价单与 TWAP，数量 1 / 3 / 7，标记价在 9,999.99↔10,000 等三个边界之间切换，972 个组合，0 次跳动。这组样本有缺陷：数量为 3 和 7 时金额并没有跨过位数边界，所以这组结论不成立，不能作为「不会跳」的证据。
- 第二组探针：数量 1，标记价在 10^k − 0.01 与 10^k 之间切换（k = 3…10），320 / 375 / 390px × en / ru / ar × 三种数字格式 × USDH / USDC × 市价单 / TWAP，共 864 个组合。在 35 个组合里，价值行在一行与两行之间来回跳，下单按钮随之上下跳 16px：
  - 320px 俄语市价单：标记价 999.99 ↔ 1,000（价值 `999.99 USDH` ↔ `1,000.00 USDH`），三种格式、两种市场都跳，按钮 top 497 → 513 → 497。价值 1,000 左右的订单很常见。
  - 320px 俄语市价单：999,999,999.99 ↔ 1,000,000,000，价值行 36 ↔ 52px，按钮 529 → 545。
  - 320px 英文市价单：99,999,999.99 ↔ 100,000,000，按钮 481 → 497。
  - 320px 阿语市价单：9,999,999,999.99 ↔ 10,000,000,000。
  - 375px 俄语：9,999,999.99 ↔ 10,000,000，以及 99,999,999.99 ↔ 100,000,000。
  - 390px 俄语：999,999,999.99 ↔ 1,000,000,000。
  - TWAP 没有读到跳动，但只测了这组输入。
- 结论：按任务书停在这一项，没有提交产品改动，登记表也没有清零。原因是市价单的价值、保证金随标记价变化，只要金额跨过位数边界、而这个边界又正好落在折行阈值上，按钮就会随行情跳。Scale 的金额不随标记价变化，S1 的读数里没有这种跳动。

### 可选做法（交运营方决定）

1. 预留固定行数：能折行的金额行在窄屏上始终占两行高度。这样不会跳，但所有组合（包括 USDC、放得下的情形）的摘要都变高，按钮固定下移。
2. 只让不随行情变化的行折行：Scale 的价值、保证金（即 S1）。市价单、限价单与 TWAP 维持截断。这只是部分「照官方」。
3. 迟滞：折行后在输入不变期间保持折行，只在数量、价格或订单类型改变时重新判定。需要状态，实现与验证成本较高。
4. 缩短标签译文（例如俄语「Стоимость ордера」）：减少需要折行的组合，但不能根除。
5. 接受跳动（官方的行也是 `flex-wrap: nowrap`、文字 `white-space: normal`，大概率同样会跳，但官方的长金额折法没有读到）。

### 门禁

- 本轮只追加本记录；探针用的临时改动已还原，`git status` 干净。
- `pnpm memory:check` 与 `git diff --check` 已运行。
- 其余门禁未运行，因为本轮没有产品或测试改动。
