# ADR 0087：图表序列就地补齐，不再整张重载

状态：已接受并实施（2027-01-01），未合入、未发布。0079–0086 已被本机其他未合入的分支使用，本记录使用 0087。

关联：[运行约束 §4](../runtime-guardrails.md#4-tradingview-lifecycle)（规则的归属文档）；[ADR 0050](0050-websocket-recovery-on-resume.md)（何时重连）；[ADR 0054](0054-chart-library-outside-the-repository.md)（图表库不在仓库里）。

## 背景

2027-01-01 的深度评审在真实图表库 28.3.0 上复现了同一类问题：图表显示错误或缺失的价格，或者丢掉用户已经画好的东西。

1. K 线在首次加载、重连或切换期间收盘时，收盘价停在加载时的半成品上。例如应为 61000 / 61500 / 60400 / 60450，图上是 61000 / 61010 / 60990 / 61005，直到下一次整张重载才改正。
2. 加载途中切走市场或周期，原请求被当作过期、回答空数组。用户回来时缺几个小时，或整张空白。
3. 读日线的指标（52 周高低点）在 1 小时图上什么也不画，因为它的 `1D` 请求与图表自己的周期不同，被丢弃。
4. 首次加载失败后，图表库记住这条错误，用户回来时仍是空白。
5. 重连触发整张重载，已加载的更早历史丢失（探针里重连后只剩 183 根）。更早的历史反复失败时图表反复重载，已加载的部分同样丢失，之后不再更新。

### 官方依据

TradingView [Datafeed API：必需方法](https://www.tradingview.com/charting-library-docs/v28/connecting_data/datafeed-api/required-methods/)：

- “You cannot update a historical bar using this method. Otherwise, you get the putToCacheNewBar: time violation issue.” 时间与最新一根相同的 K 线则会替换它：“the library replaces the most recent bar with the new one”。所以实时推送只能改最新一根，再往后追加；先追加了新的一根，上一根就再也改不了。
- “Your response should always include all the existing data for the requested range.” 没有更早数据时：“set noData to true to prevent further requests.” 所以不能用空数组回答一个只是过期了的请求。
- “You should send five-minute updates to the five-minute subscriber and continue to send one-day updates to the one-day subscriber until the library unsubscribes from the 1D resolution.”；“You should handle subscribeBars and unsubscribeBars calls for different resolutions and symbols as independent events.” 所以图表自己的周期不能决定别的序列有没有数据。

Hyperliquid [WebSocket 文档](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket#connecting)：“Missed data during the reconnect will be present in the snapshot ack on reconnect. Users can also manually query any missed data using the corresponding info request.”

官方没有说明：订阅 `candle` 时是否立即推送当前这一根、一根 K 线何时算最终值、`candleSnapshot` 可能比推送晚多少。本方案不假设其中任何一条。

## 目标与约束

- 每一根收盘的 K 线最终显示交易所的最终值，无论它在加载、切换还是断线期间收盘。
- 重连、失败与重试不丢已加载的历史、可见范围、指标和画线。
- 不增加新的提示类别，不增加请求方式（仍只用 `candleSnapshot`，仍经过 `candle-gate.ts`）。
- 一条规则覆盖全部情形，不为每个缺陷各加一段特例。

## 决策

1. **先确认，再追加。** 新模块 `lib/chart/candle-series.ts` 为图表库加载的每个“市场 + 周期”保存一个序列。推送流要先有一帧落在图表库最新的那根上，才能打开新的一根。否则这一帧先等着，用一次从最新那根开始的 `candleSnapshot` 补上它的最终值和之后的每一根，再放行。加载到的历史不算确认，因为它可能早于第一帧。
2. **重连就地补齐。** `handleConnectionLoss` 让 store 里的每条 K 线流重新订阅，包括已经没有监听者、正在等 5 秒释放的流，并撤回全部确认；每个正在订阅的序列各发一次快照。漏掉等待释放的流，用户在 5 秒内回来时会收到断线前的最后一帧，它会被误当作确认。
3. **补不上才整张重载。** 快照超过 500 根，或第一根不是图表库的最新一根时，才走 `onResetCacheNeededCallback` 加 `resetData`。上限取 500：带三个指标时最长任务约 71 毫秒，取 1,000 时约 133 毫秒（本机 Chromium，单次读数）。
4. **请求都如实回答。** `getBars` 与 `subscribeBars` 不再因为当前显示的市场或周期而丢弃请求。历史目标只决定谁能改变图表的提示、错误与重试状态。
5. **失败的请求先搁置，不报错。** 数据源不调用 `onError`，也不回答，之后原样重发：图表自己的请求失败后 2、5、10 秒，页面回到前台、恢复联网、限流解除、切换市场或周期，以及用户点 Retry。
6. **彻底失败时分开处理。** 第三次重试仍失败时，当前市场更早的历史按“没有更多数据”结束，图表继续更新；只有当前市场的首次加载缺失、图上什么也没有时，才显示带 Retry 的错误。图表就绪之后，其他市场搁置的请求不参与这个判断。Retry 在原来的 widget 里重发请求，不重建。

## 依赖的图表库行为

下列行为读自 28.3.0 的打包代码并在真实运行中看到，TradingView 没有写进文档，升级后可能改变：

- `getBars` 没有超时，可以一直不回答。
- `onError` 的错误按序列保存，之后的订阅者直接得到它，不再请求，直到序列被清除或重置。
- 离开一个序列约 10 秒后图表库才清除它，所以快速返回时用的是原来的缓存。
- 一个序列有历史请求未完成时，不处理它的实时推送。
- 空数组加 `noData: false` 会让左边界越过一段空缓存，下次只请求更早的部分。

每次升级图表库后运行 `node apps/terminal/tests/browser/chart-history-probe.mjs`，步骤见[运行约束 §4](../runtime-guardrails.md#4-tradingview-lifecycle)。

## 备选方案与代价

| 方案 | 取舍 |
| --- | --- |
| 重新订阅时重放最近两根 | 首次加载途中收盘的那根仍是错的；断线更久时也不够。未采用 |
| 像官方终端一样整张重置 | 静态读取其前端包（`app.hyperliquid.xyz/assets/index-CZ8fjhUZ.js`）：重连时重订全部流并调用 `resetData`；历史失败回答 `noData: true`，5 秒后重载。已加载的历史会丢，收盘时刻的竞争仍在，空回答会造成背景第 2 条的缺口。未采用 |
| 失败后重建 widget | 未保存的指标和画线会丢；反复失败时反复重建。未采用 |
| 延长流的释放时间 | 只缩小出错的时间窗，并多占订阅。未采用 |
| 从内存里重放更多根 | 断线期间没收到的 K 线，内存里也没有。未采用 |
| 为每个指标单独设重试定时器 | 收益小，多发请求。未采用 |

代价：每次重连，每个正在显示的序列多一次 `candleSnapshot`（请求权重约 21），取代原来的整张重载；有日线指标时多一条日线请求和一条推送流。快照落后于推送时按 1、2、4、5 秒的间隔再问，之后每 5 秒一次：每秒一次在替身上达到过每分钟 52 次请求，接近每个 IP 每分钟 1,200 的权重上限。

## 后果与边界

- 重连后最新一根约晚一次往返才更新。
- `/info` 不通而推送正常时，最新一根停住，每 5 秒重试一次，没有提示。
- 更早的历史失败并重试期间，实时 K 线停住（2、5、10 秒加上请求时间）。放弃之后向左滚动不再加载，直到离开该序列约 10 秒或刷新页面。
- 页面刚打开、图表尚未就绪时，如果只有第一个市场一直失败而用户已切到另一个市场，最多再等 15 秒的就绪检查。
- 首次加载持续失败时，已就绪的图表约 17 秒后显示 Retry，刚打开页面时约 30 秒。
- 错过超过 500 根时仍是整张重载。
- 指标的日线请求失败后没有自己的定时器，要等页面回到前台、联网、限流解除或切换。
- 规则依赖同一根 K 线的成交量只增不减：同一时间、成交量更小的一帧按旧数据忽略。官方没有保证这一点。
- 限流未解除时回到有缓存的市场，限流提示仍盖住图表，与之前相同。

## 验证

- `apps/terminal/tests/browser/chart-history-probe.mjs`：真实图表库 28.3.0、真实 `TradingViewChart`，交易所是页面里的替身，时钟由探针推进。十个场景：首次加载途中收盘；重连期间收盘；在另一市场停留几秒时断线；图表库已清除序列而推送流还在时重连；加载途中离开周期、三小时后回来；日线指标；首次加载失败后回来；Retry 保留指标与画线；更早的历史彻底失败；首次加载彻底失败而另一市场有搁置的旧请求。Chromium 147 与 WebKit 26.4（Playwright 1.59.1，无界面）各十项通过；改动前的代码（`e15b8eb8e`）在两种引擎上十项全部失败。
- 反证：在临时副本里分别去掉“先确认”、只让有监听者的流失效、Retry 改回重建、放弃所有市场的请求、更早历史失败时显示错误，共五处，各由对应的场景发现。
- 单测：`candle-series.test.ts`、`chart-datafeed.test.ts`、`chart-store.test.ts`、`tradingview-chart.test.tsx`、`tradingview-chart-recovery-scope.test.tsx`。
- 未做：Firefox、真机、真实断网、真实交易所数据。完整测试与生产构建（包体预算）的结果以任务记录为准。
