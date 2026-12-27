# 最近成交面板规范

桌面订单簿与最近成交共用一个全宽、互斥显示的标签面板。面板为当前市场各保持一个订单簿订阅（增量 `l2`，失败时为五档 `l2Book + fast`，见 [ADR 0003](adr/0003-orderbook-transport-isolation.md) 2026-12-27 补记）与一个 `trades` 订阅：成交在订单簿标签下预热（`trades-panel.test.tsx` 的 prewarm 用例），与官方终端相同（官方两个面板常驻、只用 CSS 隐藏，书本订阅在应用级 Provider，切到成交标签不会退订）；不得为模拟上下堆叠布局重复挂载订单簿或成交订阅。（2026-10-31，P2 C12：原句「切换标签时只挂载当前标签的订阅」与 2026-07-22 有意加入的预热及其测试矛盾，按代码与官方行为更正。）

## 几何

- 行显示 `Price / Size / Time`，表头与行共用同一 `trades-grid` 网格定义；正常桌面宽度下列比例为 `1fr / 2fr / 2fr`，行高 24px（`h-6`），与终端的数据密度一致。
- 表头与订单簿列头一样用原有大小写，不再全大写、不加宽字距，与官方终端的成交列头相同（2026-11-28，桌面和手机的成交列头一起改；紧凑模式用同一表头，也一起改，但应用里目前打不开紧凑成交视图）。数量列头复用订单簿的数量列消息 `ORDERBOOK_LABELS.size`（上下文 `Order book column`），放不下的语言用同一组短写，见 [订单簿布局规范](orderbook-layout.md) 与 `docs/i18n-presentation.md`。
- 响应式断点由 `orderbook-panel` 容器查询决定，不读取页面视口：宽度不超过 261px 时数量列头不显示 `(基础资产)` 单位，文字保留（与订单簿列头共用一条规则，2026-11-28）；不超过 239px 时隐藏标签页的可见文字，但保留可访问名称；不超过 199px 时隐藏 `Time`，保留两列 `Price / Size`。中间档位收窄列的最小宽度，定义见 `apps/terminal/src/styles.css` 的 `.trades-grid` 规则。
- 紧凑（移动）视图使用两列网格与更小字号，遵循相同的字符串与精度规则。

## 数据

- WebSocket `px`、`sz` 保持字符串，直到格式化或 Big.js 计算。
- 数量恒为基础资产：表头 `Size (基础资产)`，按 `szDecimals` 显示，不随下单数量或订单簿的单位切换，与官方终端相同（2026-11-01，审查 M9，[ADR 0046](adr/0046-one-size-unit-for-order-entry-and-order-book.md)）。此前跟随订单簿单位显示计价成交额，`getTradeQuoteSize` 已删除。
- 价格精度由所选市场推导，不写死小数位：同时满足 Hyperliquid 的两项约束——至多五位有效数字，且小数位不超过永续 `6 - szDecimals`、现货 `8 - szDecimals`（`szDecimalsToPriceDecimals`）。分组精度同样受这两项约束。
- TradingView 图表遵循同样的两项约束，逐个价格取档（`variable_tick_size`，按舍入到五位有效数字后的数量级）；本面板同样按逐笔成交价独立推导精度（`getTradeRowPriceDecimals`），按 Big.js 半数进位到五位有效数字后的数量级取档并受市场小数位上限封顶（整数例外保留全部整数位），不再以标记价数量级为整列取单一精度，再经 `formatDecimalString` 直接按字符串格式化，不经 JavaScript `number` 损失精度；见 [ADR 0035](adr/0035-chart-price-precision-from-market-rules.md)。
- 成交时间显示为本地 24 小时制 `HH:mm:ss`（`hourCycle: "h23"`）。
- 成交身份使用 `(time, coin, tid)` 三元组（`getTradeKey`），处理后的 UI 数据与订阅累积层使用同一键，避免重复或丢失。

## 验证

修改列定义、断点或精度时，在 1001px、1420px 附近及最窄容器宽度下核对表头与行对齐、`Time` 列隐藏、标签可访问名称保留。列头文字与单位由 `tests/browser/orderbook-layout.pw.ts` 的「order book and trade headings」按 14 种语言核对（`pnpm --dir apps/terminal exec playwright test --config tests/browser/playwright.config.ts tests/browser/orderbook-layout.pw.ts`）。运行：

```bash
pnpm --dir apps/terminal exec vitest run \
  src/lib/tests/trades.test.ts \
  src/lib/tests/trades-panel.test.tsx \
  src/lib/tests/trade-row.test.tsx
```
