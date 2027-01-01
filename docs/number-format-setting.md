# 数字格式设置与日期、排序的 locale 规则

本文是数字格式设置的归属文档：它拥有选项、存储、哪些面跟随它、哪些面跟随界面语言，以及对应的回归入口。背景与未完成项见[对齐规划](number-format-and-chart-translation-plan.md)。

## 规则

1. **数字跟随数字格式设置，不跟随语言。** 价格、数量、百分比、金额、紧凑单位（`K/M`）和文档标题里的价格都经 `lib/format.ts`：用 `en-US` 的 `Intl.NumberFormat.formatToParts` 分解，再按设置替换 `group` 与 `decimal` 两类 part（`numberSeparatorsByFormatLocale`）。数字永远是拉丁数字，只有分隔符变化。
2. **日期与时间跟随界面语言，数字系统固定拉丁。** `formatTime`、`formatDateTime`、`formatDateTimeShort` 用 `languageToIntlLocale[i18n.locale]` 选格式，并强制 `numberingSystem: "latn"`，所以阿拉伯语界面的 `٧:٠٥` 变为 `7:05`，与同一行的价格数字一致。显式传 `locale` 时接受界面语言代码（`zh`）或 Intl locale（`zh-CN`），前者按映射表解析。24 小时制等既有约定不变（`recent-trades.md`：`HH:mm:ss`、`hourCycle: "h23"`）。组件与 Hook 调用这三个函数和 `formatList` 时一律传 `locale`，effect、事件回调与 CSV 导出列也一样：渲染期用先无条件读出的 `const locale = i18n.locale;`，effect、内联事件回调与 CSV 行构建函数（`buildRows`）也可以在执行时读 `i18n.locale`。导出要等请求完成才生成行，这时读当前语言，才与同时用 `t` 翻译的列名一致。不传时函数读全局语言，React Compiler 按其余参数缓存结果，语言切换后可能保留旧语言。规则见[运行时多语言](i18n-presentation.md)，`date-locale-reactivity-contract` 检查。
3. **组件与业务代码不得直接调用 `toLocale*` 或构造任何 `Intl.*` 格式化器。** 一律经 `lib/format.ts`（数字、日期、列表 `formatList`）；`locale-format-contract.test.ts` 扫描 `apps/terminal/src`（测试目录除外）中的 `.toLocale*(` 与 `Intl.<Name>(` 调用并在出现时失败。同一测试按 JSX 元素检查规则 6 的小数输入。
4. **图表跟随数字格式。** `ChartPanel` 用 `useNumberFormatLocale()` 读设置传给 `TradingViewChart`，widget 创建时收到 `numeric_formatting: { decimal_sign, grouping_separator }`。该选项只能在构造时给，所以设置变化走与语言变化相同的「保存状态 → 重建 iframe」路径（`requestStatePreservingRebuild(widget, "numeric-format")`），`appliedNumberFormatRef` 与创建时的值比较，值未变不重建。库的 `widget.save` 在 v28.3 里同步回调，所以同一次 commit 里语言与数字格式先后变化时，第二个变化落在「widget 未就绪」分支并重新开始初始化，最终只创建一个带两个新值的 widget；若某个宿主让 `save` 异步回调，未回调期间的第二个变化并入同一次保存，变回原值则取消（两种路径都有测试）。
5. **用户可见名称的排序** 用 `localeCompare(other, undefined, { sensitivity: "base" })`（报价币种分类、Swap 代币列表、API 钱包名称）；id、hash、地址的排序仍是无参 `localeCompare`，它们只需要稳定顺序。
6. **输入框接受设置的小数点，值仍是协议串。** 当设置的小数点是 `,`（`de-DE`、`fr-FR`）时，输入框里打出的 `,` 在到达任何校验或状态之前被改写成 `.`；默认格式下 `,` 保持原样并被既有校验拒绝，避免把 `1,000` 读成一。输入框显示的仍是 `.` 形式的协议串（`1.5`），只有表格与标签按设置显示 `1,5`。两层接入：`NumberInput` 在 keydown 放行设置的小数键并在 `handleChange` 里用 `normalizeDecimalInputEvent` 改写 DOM 值（覆盖桌面下单表单尺寸/价格/触发价/TP/SL、移动端尺寸与价格、划转、发送、提现、充值、Swap、Scale、TWAP、逐仓保证金）；不经 `NumberInput` 的裸输入（`PriceInputWithPercent` 三个输入、Across 金额、移动端改单的触发价、限价和数量、内联改单、质押金额、金库金额）在 `onChange` 里同样调用 `normalizeDecimalInputEvent`，先改写 DOM 再读值，这样 React 的受控还原不会把光标推到末尾。新增小数输入必须在自己的输入处理函数里调用规则 6 的 helper。
   - `locale-format-contract` 用 TypeScript 解析终端源码中的 JSX。字面量、可能为 `decimal` 的条件或转发的 `inputMode`，以及同文件可识别的 props 展开，都按元素检查。同文件的 `const` 先看初始化器，带 `ComponentProps<"input">` 注解的对象也能读取；JSX 属性和对象展开都按书写顺序取最后覆盖的值。`const mode = "numeric" as const` 只启用数字键盘，不要求小数归一化。遇到条件展开（`?:`、`&&`、`||`、`??`）时，每种可能结果分别应用后续属性，再检查该结果中的输入模式和处理器。类型回退也逐个检查联合类型成员。判断输入模式时跳过 `null`、`undefined` 和 `void`，其余成员仍照常检查。展开表达式有可用的类型注解时采用该类型；若只得到 `any` 或 `unknown`，再读取同文件初始化器的类型。解构已取出的属性（如 `onChange`）在剩余对象经常量别名展开时仍视为已排除。任一小数分支缺少归一化，就报告一次该元素。优先查 `onChange`，省略时查 `onInput`。内联函数、同一作用域可见的函数声明、`const` 箭头函数和 React 的 `useCallback` 回调均检查各自函数体里的 helper 调用。处理器可经同文件的多级 `const` 别名、括号、`as` 或 `satisfies` 传递；展开对象中的 `onChange(e) { … }` 也检查方法体。未解析的处理函数报出文件和元素行号。唯一登记的例外是 `TradeInputFrameView` 的后备布局占位框，产品调用处传入实际输入元素。
   - `NumberInput`、`PriceInput`、`MobileTradePriceField` 按导入来源识别。契约检查 `NumberInput` 内部的 `BaseInput`，调用方可以直接读规范化的事件。`decimal-input-normalization.test.tsx` 用逗号输入验证这条透传链和手机改单的三个回调。静态检查只确认处理函数体内有调用；它不能证明每条分支都在校验前使用返回值，也不追踪对象初始化后的属性写入、多个独立展开之间的条件相关性或跨文件的不透明 props 展开。
7. **资金费率历史图跟随数字格式，时间跟随语言。** 桌面图表区与手机行情区的 Funding 视图（[资金费率历史](market-funding-history.md)）：坐标轴刻度、提示框与读屏摘要里的百分比经 `formatPercent`，按设置替换分隔符（德式格式下 `+0,0100%`）；提示框与横轴的时间经 `formatDateTime` 跟随界面语言并固定拉丁数字，D 区间按 UTC 日期显示。标签 helper（`lib/chart/funding-history-chart-labels.ts`）从调用方接收 `i18n.locale` 与 `useNumberFormat()` 返回的格式化函数（规则 9），日期用传入的语言，百分比用传入的函数，React Compiler 因此在任一设置变化时重算。
8. **页脚时钟跟随界面语言，按整分钟走时。** 桌面页脚（`FooterBar`，交易页与各仪表盘页共用）用 `formatTime` 的默认 `timeStyle: "short"` 显示本地时间，跟随界面语言并固定拉丁数字（英语 `2:31 PM`、中文 `14:31`、阿拉伯语 `2:31 م`）。时间来自 `useMinuteClock()`（`hooks/ui/use-minute-clock.ts`，`useSyncExternalStore`）：快照是按墙钟取整的当前分钟，同一分钟内是同一个数；计时器排到墙钟的下一个整分钟，触发后按当时的墙钟重新排，所以计时器提前触发或系统时间回拨都不会让走时错位；页面隐藏（`visibilityState === "hidden"`）时不保留计时器，`visibilitychange` 时立即让订阅方重读当前分钟并重新排定；没有订阅方时不留计时器与监听。`FooterBar` 先无条件读出 `const locale = i18n.locale` 再传给 `formatTime`，语言切换才会让 React Compiler 重算（见[运行时多语言](i18n-presentation.md)）；`FooterBarView` 仍是纯 props 视图，预渲染回退仍是 `clock={null}`（[ADR 0010](adr/0010-blank-until-ready-startup.md)）。已知限制：页面一直可见时若系统休眠后唤醒或系统时间被调整，显示要等到下一次计时器得以执行才校正。计时器只请求延迟，正常调度下不超过一分钟，主线程阻塞或浏览器节流时会更晚；页面打开期间若电脑的时区改变，`lib/format.ts` 缓存的格式化器仍用创建时的时区，页脚要刷新页面才换到新时区（既有行为，所有经 `lib/format.ts` 的日期与时间都一样）。
9. **渲染期的数字格式化只用 `useNumberFormat()` 返回的函数**（[ADR 0036](adr/0036-render-time-number-formatters.md)）。
   - 组件与 Hook 写 `const { formatNumber, formatUSD } = useNumberFormat();`，调用处与模块级函数同名同参。不引用 `lib/format.ts` 的模块级数字格式化函数、`getNumberFormatters()` 或修订号读取函数，事件回调与 effect 也一样。
   - 每次设置变化，`useNumberFormat()` 返回一个新对象和新的函数身份，React Compiler 缓存的格式化结果因此重算。只裸调用订阅、让组件重渲染并不够：编译器按参数缓存 `formatNumber(x)`，重渲染仍返回旧字符串（2026-10-02 取证）。函数被调用时仍读当前设置。
   - 渲染期调用的展示 helper 接收 `NumberFormatters` 参数（如 `buildOrderConfirmationRows(draft, numberFormat, translate)`、`formatAccountLedgerAmount(row, numberFormat)`），不导入模块级函数。单元测试等渲染之外的调用方传 `getNumberFormatters()`。
   - 在别处创建、由组件渲染的回调，由渲染它的组件把格式化函数传进去（`EarnOutcomeToastContent` 的 `render(translate, numberFormat)`）。用到格式化函数的 effect 把它列入依赖（标签页标题）。
   - `number-format-reactivity-contract` 用源码级规则检查：组件与 Hook 里不引用模块级格式化函数、经它们格式化的模块级 helper（函数、类、变量与解构默认值）或读取函数（跟随具名、默认、命名空间导入与各种再导出，穿透括号与类型断言）；`useNumberFormat()` 的结果必须被用到（按绑定判断，只出现在 `void`、单独的表达式语句或逗号左侧不算）；模块顶层不在导入时调用格式化函数，也不把它交给一次调用（只保存函数引用不算，但引用它的组件仍会被拦下）。组件与 Hook 的识别与语言契约、日期契约共用 `src/lib/tests/harness/react-source.ts`，跨模块解析与日期契约共用 `src/lib/tests/harness/module-graph.ts`，覆盖 React Compiler 1.0.0 infer 模式的推断规则（名称、`memo`/`forwardRef` 回调、`"use memo"` 指令），另含匿名默认导出与路由组件选项。在别处创建、经 props 或元素传入的闭包，类组件、其他包装函数，TypeScript `namespace` 声明、组件内部的 `useNumberFormat` 别名，动态 `import()`、`require()`、整体传递或经 `export * as` 再导出的命名空间、按非字面量键访问、被重新赋值的变量，以及导入时由其他函数调用的回调，契约看不到（[ADR 0036](adr/0036-render-time-number-formatters.md)「后果与边界」）。
10. **精确小数串只经 `formatDecimalString` 换分隔符**（[ADR 0037](adr/0037-exact-decimal-display-separators.md)）。
   - 已经按调用方规则取整或截断好的纯小数串用 `useNumberFormat()` 返回的 `formatDecimalString(value, { trimTrailingZeros? })` 显示，包括 Big.js 的 `toFixed` 结果、协议价格与数量、viem `formatUnits` 的结果。它按设置插入分组符、替换小数点，数字一位不改，所以超过双精度的值与调用方的舍入方向（如按 `Big.roundDown` 截断的可用余额）都保留；整数部分多余的前导 0 会去掉，免得 `0005` 分组后读成 `0,005`；不是纯小数串时返回占位符。用户输入的金额（金库确认、充值进行中）先经 `toPlainDecimal` 规范成提交时的写法再显示。本来就是 JS 数字的（滑点及其范围、规模偏斜、耗时）用 `formatNumber`。
   - 不把 `toFixed`、`toPrecision` 的结果直接拼进文本，也不手写分组正则：它们固定输出 `.` 小数点，没有分组或只有 `,` 分组。展示 helper 接收 `NumberFormatters`（规则 9）；协议串在显示处格式化，原始值继续用于输入框、计算与提交，输入框的值仍是 `.` 协议串（规则 6）。Lingui 消息里的占位名保持原变量名、只换成格式化后的值，消息 ID 与译文不变。
   - 持有量与可用余额只向下取到显示位数，不四舍五入：9.993 显示 `9` 或 `9.99`，不显示 `10`，否则照着显示值下单会被拒。代币余额经 `formatBalanceAmount`（`lib/trade/balance-format.ts`，位数由调用方给出，未知值是占位符；负余额即欠款，按绝对值向上取，不少报）；Earn 的已存入与可取出数量用同一个函数，已借数量经 `formatDebtAmount` 向上取，不少报；钱包余额经 `formatTokenBalance`（`lib/bridge/format.ts`），原子数量按小数位移位换算，不做除法。从账户数据到这一步都用十进制串，不先转成 JS 数字：200000001 中锁定 0.00000001 时，转成数字会变回 200,000,001（下单表单用 `displayAvailableBalance`，数字 `availableBalance` 只供判断）。Earn 的 Max 标签显示点击后填入的同一个数（`formatDecimalString`）。余额折算的美元估值、预计到账数量、Earn 的资金池总量与累计利息、推荐奖励不是照着填写的数量，仍四舍五入。`spot-balance-rounding`、`earn-action-modal` 与 `earn-view` 固定这条规则。
   - 使用方：
     - 下单面板、手机下单页、余额表与卡片、兑换弹窗和代币选择列表的代币余额，Earn 的已存入、可取出与已借数量；
     - 质押、金库、跨链（到账、发送、钱包余额）；
     - 手机行情条与手机下单页的涨跌、下单与规模摘要的费率、TP/SL 风险收益比；
     - 下单通知与子订单的数量、划转与发送的可用余额、下单面板持仓数量、提现最低额；
     - 订单簿分组标签、TWAP 触发价提示与 Mid 按钮读屏名、平仓滑杆读屏文字；
     - 资金恢复通知与质押操作参考的金额、充值表单的余额与手续费、充值进行中的金额、金库确认页的金额；
     - 设置弹窗的滑点范围。
   - 原子数量（wei）、原子小数位、金库操作参考串这类技术标识照原样显示，便于逐位核对与复制。
   - `decimal-display-contract` 用源码级规则检查：每个 `.toFixed(`、`.toPrecision(` 要么写在 `formatDecimalString(...)` 第一个参数的表达式里（外层写成 `n.formatDecimalString`、加括号或用字面量键都算），要么所在文件已登记用途与精确次数，新增、次数变化或登记过期都失败；`lib/format.ts` 以外不得手写千分位正则。它识别直接调用、加括号或断言的调用、字面量键（`v["toFixed"](2)`）以及经 `.call`、`.apply` 的调用；先保存起来或传给别处的方法（别名、`.bind` 出的副本）跟不到。已登记 helper 返回的协议串在别处显示时契约也跟不到，由登记的用途写明显示处如何格式化。

11. **从右到左的界面里，带符号数值的正负号留在数字前面。** 正负号没有自己的书写方向，阿拉伯语的一行以它开头时，双向算法会把它排到数字后面（2026-10-30 审查 F2 实测手机行情条为 `18.50%+ / 14.531+`）。CLDR 对阿拉伯语配拉丁数字的做法是在带符号数值前加从左到右标记 U+200E（`Intl.NumberFormat("ar-u-nu-latn", { signDisplay: "always" })` 输出 `\u200E+1.5`），本终端照做：界面语言从右到左（`isRtlLocale`，目前只有 `ar`）时，`useNumberFormat()` 返回另一套函数，结果以 `+`、`-` 或 `−` 开头且后面有数字时前面加 U+200E；没有数字的占位符 `-` 不加。这套函数有新的身份，语言切换时组件经 `useSyncExternalStore` 订阅 Lingui 的 `change` 事件重新渲染，所以调用处不传 `locale`（`date-locale-reactivity-contract` 把 `useNumberFormat` 登记为自行订阅的读取者）。从左到右的语言拿到的仍是原来那一套，输出与身份都不变。`getNumberFormatters()` 不分方向、从不加标记，给组件与 Hook 之外的代码用；组件与 Hook 的事件回调和 effect 按规则 9 用 hook 返回的那一套，在从右到左界面里同样带标记。CSV 的数值列是交易所原样的字符串，不经过数字格式化函数，所以不带标记。helper 自己拼出的带符号数值（如 `+` 加 `formatDecimalString` 的结果、`-$12.50`）交给同一套里的 `markLeadingSign`；手机行情条、手机下单页的涨跌、下单面板持仓数量与金库的金额、比例都这样做。

   - 桌面持仓表的每个格式化数值（数量、价值、开仓价、标记价、盈亏金额与回报率、强平价、TP 与 SL、保证金、资金费）各自包在 `<bdi dir="ltr">` 里，与手机持仓卡片的盈亏一样（`docs/layout-integrity.md`）：从右到左的界面里，以空格分组的数字和带单位的数量不会被双向算法拆开重排；单位词、`(Isolated)` 一类标签和括号留在隔离区外。上下叠放的数值列（TP/SL、盈亏、保证金）在两种方向下都贴右侧（从右到左时用 `rtl:items-start`），与这些列表头的 `text-right` 一致。`rtl-financial-ui-contract.test.ts` 钉住每个数值恰好一个隔离元素。
   - 逐仓保证金弹窗的保证金与强平价、仓位 TP/SL 弹窗的数量、价格与未实现盈亏同样各自隔离；TP/SL 的预估盈亏金额（仓位弹窗经 `PriceInputWithPercent`，下单面板的带框一行）与两个 Risk/Reward 金额也包在 `<bdi dir="ltr">` 里（2026-12-04）：非 USDC 市场的金额带单位（如 `0.00 USDT`），不带符号时没有 U+200E，隔离后仍保持成一段。`rtl-financial-ui-contract.test.ts`「isolates the TP/SL estimated PnL and risk/reward amounts」。
12. **市场价格按官方的位数显示并保留末尾的零，程序填入的数值也补齐位数**（2026-11-02，[任务记录](work-memory/sessions/2026-11-02-size-field-fixed-decimals.md)）。官方用 `R3`（`z3(价格, L3(价格, szDecimals, 品种))`）显示价格：小数位是 5 位有效数字，上限为 `6 − szDecimals`（现货 `8 − szDecimals`），最少与最多小数位相同。
   - `formatPrice` 带 `szDecimals`、不带 `decimals` 时就是这样的市场价格：小数位由 `getPriceDisplayDecimals`（`lib/trade/numbers.ts`）给出，85.81 显示为 85.810，BTC 显示为整数，均价超过 5 位有效数字时四舍五入到 5 位。显式 `decimals`（目录里没有的市场）和紧凑写法保持原来去零的形式。仓位、委托（含追踪止损的激活价与触发价）、进行中的 TWAP、TP/SL、平仓与下单确认弹窗、下单摘要的预估强平价与 Scale/TWAP 摘要、手机下单页的市价、市场搜索、标签页标题和仓位盈亏分享卡（预览与保存的图片，2026-12-03 起；此前按 `6 − szDecimals` 位补零，与仓位行的位数不一致）里的价格都走它，所以实时价格在同一数量级内跳动时宽度不变。跨过 10 的整数次幂时位数会变：官方的 `L3` 按取整前的价格定位数，99.9996 显示 100.000，100 显示 100.00，本终端照做。成交通知的均价按有效数字显示（`order-notification-copy.ts`，不传 `szDecimals`），不在此列。
   - 历史表格也不在此列。成交历史、委托历史、TWAP 历史及其成交，都按 AGENTS.md 的历史表格规则（[History values](trading-toolbar-redesign.md)）显示市场的全部协议小数位，并去掉末尾的零：`getMarketPriceFormatOptions` 给出显式 `decimals`。原因是成交均价可能超过 5 位有效数字，取整后就无法和交易所的记录逐位核对；例如 BTC 的均价 88140.5 要显示为 88,140.5，而不是 88,141。#143 一度把历史表格也改成了行情规则，晋升 PR #146 的 Codex 审查（P1）指出与契约冲突，2026-11-03 改回。
   - 程序写入价格框的值经 `formatPriceForInput`（`domain/trade/orders.ts`）补到同样的位数：Mid、点订单簿价格、修改订单的起始价格、限价平仓的 Mid。由百分比或盈亏金额换算出的 TP/SL 价格在换算时就四舍五入到这一位数（`lib/trade/tpsl.ts`，与提交时 `formatPriceForOrder` 的取整相同），所以框里显示的就是订单将要带上的价格，切换成盈亏金额时也按这个价格计算。换算价只取整一次：原先先按 `6 − szDecimals` 位、提交时再按 5 位有效数字取整，两次取整个别时候差一个最小价位（80 × 1.0726811 = 85.814488，原先下单 85.815，现在 85.814）。填入框里的值按取整后的价格定位数，所以 99.9999 填成 100.00。官方这里向下取整，见下文「与官方终端的差异」。提交仍然发送 `formatPriceForOrder`、`formatLimitPriceForOrder` 的规范去零形式。
   - 程序写入数量框的值保留 `szDecimals` 位（[下单面板](order-entry-surface-parity.md)），修改订单的起始数量也一样。
   - Max 填入的金额（兑换、Earn、金库、质押）经 `formatDecimalFloor(值, 输入允许的位数, FILLED_AMOUNT_MIN_DECIMALS)`：按输入允许的位数向下取整，至少显示 2 位小数，超出部分的精确位数不截掉（12.5 → 12.50，12.345678 不变）。输入只允许 0 或 1 位小数的代币按允许的位数显示，结果为零时仍是 `0`。划转、发送、提款原本就按各自输入的位数补零。
   - 桌面持仓行在目录里还没有该市场（`markets.getMarket` 没有结果，拿不到 `szDecimals`）时，不再用猜出的小数位（2026-12-03）：数量直接显示交易所的原样字符串，经 `formatDecimalString` 只换分隔符（`-0.00012` 显示 `0.00012`，原先按 4 位显示 `0.0001`）；开仓价、标记价、强平价与 TP/SL 价格用 `getMarketPriceFormatOptions(undefined)` 的显式 `decimals`（`HL_PRICE_MAX_DECIMALS`，8 位，去掉末尾的零）。这时强平价走 `formatPrice` 而不是 `formatLiquidationPrice`，所以 1,000,000 以上也显示全部位数、不用紧凑写法。分享盈亏按钮在拿到元数据前停用。`desktop-position-row-semantics.test.tsx` 覆盖这一回退。手机持仓卡片用同一回退（同日，`getMarketPriceFormatOptions(undefined)`；此前与桌面原先一样按猜出的 `szDecimals` 4 定位数），交易所的强平价 2866.26936529 在两边都显示 2,866.26936529，数量同样只换分隔符；`mobile-position-card-presentation.test.tsx` 覆盖。
   - 本来就与官方一致、没有改动的：订单簿、成交列表、行情头部与手机行情条的价格（`getTradePriceDecimals`，规则相同），表格里的数量（`formatToken(…, { decimals: szDecimals })`），以及美元金额（`formatUSD`，固定 2 位）。
13. **英文源消息不写以逗号分组的数字，限额与门槛由占位符在显示时填入**（2026-11-28，[任务记录](work-memory/sessions/2026-11-28-static-number-placeholders.md)）。
   - **范围**：Circle CCTP 单笔存款上限（`config/cctp-deposit.ts`，主网 10,000,000、测试网 1,000 USDC）、推荐码的累计成交量门槛（`config/referral.ts`，10,000 美元）和排行榜的排除规则（`LEADERBOARD_ACCOUNT_VALUE_THRESHOLD`、`LEADERBOARD_ALL_TIME_VOLUME_THRESHOLD`）。
   - **怎么填**：这些数字都写成占位符，显示时由 `useNumberFormat()` 的 `formatDecimalString` 填入，不带小数；`$` 和单位词留在各语言的译文里。
   - **出错时**：两种 Circle 存款上限和推荐码门槛保存为带金额的分类失败 `AmountLimitActionFailure`；排行榜的规则只在页面上显示，不会出错（[ADR 0024](adr/0024-translate-action-errors-at-render.md)）。`formatActionFailure`、`describeActionFailure`、`describeActionError`、`formatTransferError`、`formatExchangeActionError` 都必须传入数字格式化函数，所以已保存的失败在设置改变后重新渲染时，会换成新的分隔符。一次性弹出的提示仍在弹出时格式化，已显示的不变（[ADR 0036](adr/0036-render-time-number-formatters.md)）。
   - **从右到左的界面**：`fr-FR` 原先用普通空格分组，`10 000 000` 会被双向算法拆成几段并从右往左排列（推荐码门槛 `10 000` 在浏览器里实测排成 `000 10`）；2026-12-07 起分组符改为不换行空格 U+00A0，数字本身不再被拆开（规则 14）。句子里的数字仍可能从周围的阿拉伯文取走货币符号或单位，所以 `useNumberFormat()` 的 `isolateNumber` 继续给含空白（包括 U+00A0）的数字包上 U+2066…U+2069；从左到右的语言、逗号或点分组的数字，以及 `getNumberFormatters()` 的结果都原样输出。
   - **契约**：`catalog-literal-number-contract` 在任何英文源消息写入以逗号分组的数字时失败，带小数的（`10,000.00`）也算。
14. **分组符与小数点都不能把一个数字拆成几段**（2026-12-07，[任务记录](work-memory/sessions/2026-12-07-ui-audit-b1-number-bidi.md)）。
   - **现象**：阿拉伯语界面配 `1 234,56` 格式时，盘口、成交、余额、委托、提现表单等没有自带隔离的数值显示成 `000 10`、`789,12 456 123`（UI/UX 审查 2026-12-07 第 3 条；Chromium 按字符 Range 横坐标排序实测）。
   - **根因**：`numberSeparatorsByFormatLocale["fr-FR"].group` 是普通空格 U+0020，双向类别为 WS。按 UAX #9，WS 结束一段数字，从右到左的段落把前后两段数字按从右到左的顺序摆放。逗号、句点、U+00A0、U+202F 的类别是 CS，规则 W4 把两个数字之间的单个 CS 并入数字，所以 `en-US`、`de-DE` 没有这个问题。
   - **规则**：`numberSeparatorsByFormatLocale` 的每个分组符和小数点都必须是 CS 类、且应用字体有字形的字符：目前只允许 `,`、`.` 与 U+00A0。`fr-FR` 用 U+00A0；`numberFormatLocales` 里的选项名 `1 234,56` 用同一个字符，让菜单示例与实际格式的码位一致（语言菜单的数字格式选项本来就有 `direction: ltr` 与 `unicode-bidi: isolate`，见 `language-switcher.tsx`，所以两种写法在菜单里都按逻辑顺序显示，这不是改动的理由）。不选 U+202F（CLDR 法语的分组符）：IBM Plex Sans 各个子集都没有它的字形，会落到后备字体，宽度只有其他分隔符的一半（Chromium 16px 实测 1.9px 对 3.8px）。U+00A0 与 U+0020 的字形进宽相同（236/1000 em），不换行时列宽与对齐不变；但 U+00A0 不允许在数字内部换行（UAX #14），一个数字的最小内容宽度变成整个数字，容器窄到放不下时原来在分组处折成两行的金额现在保持一行（审查读数：真实 `WithdrawForm` 的 Spot 提示在注入的 150px 压力宽度下，15 位金额由两行 `124/124` 变成一行 `137/124`；常规 280px 下由两行变一行，没有新增裁切）。本规则没有新增方向控制符：输出仍是可见字符；既有的方向标记不变，规则 11 的前导 U+200E 与规则 13 `isolateNumber` 的 U+2066/U+2069 仍在。
   - **不受影响**：输入框的值、提交给交易所的串和 CSV 数值列都是 `.` 协议串，不经过分组（规则 6、规则 10、历史表格导出规则）；`normalizeDecimalInput` 只改写小数点 `,`，与分组符无关，规则 6 的输入方式不变。图表的 `grouping_separator` 从同一个表读取，随之变成 U+00A0（画布绘制，没有双向排版）。
   - **仍未处理（另一个根因，未改）**：数字前面紧挨阿拉伯文时，规则 W2 把数字当作阿拉伯数字（AN），W5 不再把前面的 `$` 并入数字，`$95,000` 在句子里显示为 `95,000$`，三种格式都一样；带单位的数量（`10,000 USDC`）在从右到左的行里单位排在左侧，也与分隔符无关。没有前导方向标记的带符号数值（`-10,000`）由规则 11 处理。这些位置见任务记录的后续事项。
   - **契约**（2026-12-07 第三、四个提交收口，按「审不收敛时」的做法把保证落在真实浏览器读数上；以下只写测试实际覆盖的范围）：
     - **字体由浏览器读数保证，范围以实测为准**：`tests/browser/number-bidi.pw.ts` 在 Chromium 里经 DevTools 协议 `CSS.getPlatformFontsForNode` 读出每个受测节点（数字样本与真实 `TradeRow` 单元格）实际用来绘制的字体，要求恰好一项、家族名为 `IBM Plex Sans`、且是网页字体（`isCustomFont: true`）；同一行里量出 U+00A0 与 U+0020 的进宽，要求差小于 0.05px（Range 的坐标按 1/64px 取整）。不保证：同名且进宽相同的替换字体（家族名分不清同名文件，进宽也一样时两条读数都看不出）；源码侧的转义检查只覆盖终端主样式表 `apps/terminal/src/styles.css`，不覆盖它导入的样式表（`packages/ui/src/globals.css` 等）；进宽断言依赖两个空格在同一行。
     - **源码契约只接受一种 `@font-face` 写法**：`number-format-bidi.test.tsx` 先去掉注释；at 规则名里出现 CSS 转义（如 `@f\6f nt-face`）即失败；只认样式表顶层、全小写的 `@font-face` 块，`@media`、`@supports`、`@layer` 等任何块里出现 `@font-face`，或大小写不同的写法，一律失败。每块必须恰好是六个描述符且取值固定（`font-family: "IBM Plex Sans Variable"`、`font-style: normal`、`font-display: block`、`font-weight: 100 700`、一个解析到字体包内真实文件的 woff2 源、大写十六进制的 `unicode-range`，区间满足 0 ≤ 起 ≤ 止 ≤ 10FFFF），六个子集文件一个不多一个不少；每个分隔符、数字与 `$%+-` 恰好由一个声明覆盖，且该文件的 cmap（`harness/woff2-cmap.ts`，有自己的测试 `woff2-cmap.test.ts`：已知字形 ID 与损坏样本）有字形；U+202F 被声明覆盖但没有字形。这条契约只说明样式表写法与字体文件一致，浏览器是否真的用上由上一条保证。
     - **格式化结果**：属性测试对三种格式 × 两种界面方向 × 确定性随机与边界样本检查数字段只含数字与单个允许的分隔符、与 `en-US` 及独立 `Intl` 结果逐字对应（`formatNumber` 两位小数、`formatUSD` 非紧凑、`formatPercent` 默认、`formatToken` 四位带单位、`formatQuoteAmount` 两位、`formatPrice` 两位）、`formatDecimalString` 分组位置与全部数字、输入规范化往返、阿拉伯语下的精确前缀、`isolateNumber`、旧设置映射与视口无关。逐分支固定预期只覆盖列举的出口与选项：`formatUSD`（阈值两侧、正负、紧凑、数字精度、`signDisplay`）、`formatLiquidationPrice`（紧凑与非紧凑、正负、`style: "decimal"`）、`formatPrice`（默认市场精度、负数、极小值、紧凑、`trimZeros`、显式 `decimals`）、`formatSlippageBps`（五种）、`formatToken`（紧凑带单位）、`formatNumber`（紧凑及阈值以下）、`formatPercent`（`signDisplay: "never"`、数字精度、紧凑选项）、`formatDecimalString`（`trimTrailingZeros`）、`formatQuoteAmount`（带选项对象，紧凑阈值两侧、正负，三种格式的期望逐一手写，法式分组写成 U+00A0），以及第五、六个提交补上的生产选项组合：`formatUSD` 的 `compact` + `0–1` 位（Earn 手机统计）、`currencyDisplay: "narrowSymbol"`、`0` 位小数；`formatToken` 的 `maximumFractionDigits`（低于默认最少五位时照现状显示五位）、账本 `LEDGER_FORMAT_OPTIONS` 的 `0–8` 位（第七个提交起经真实的 `formatAccountLedgerAmount` / `formatAccountLedgerFee`：金额八位 `+1,234.56789123 USDC`、费用末位进位 `1,234.56789124 USDC`，改的是真实选项本身也会失败）、推荐奖励只给 `maximumFractionDigits: 8`（八位与舍入）、`signDisplay`；`formatQuoteAmount` 的固定两位、`signDisplay`、`0` 位小数；`formatPercent` 的四位（`signDisplay: "auto"` 正数不带加号、补零、舍入，其中 `0.00001256` → `+0.0013%` 末位必须进位，截断会失败）；越过最大紧凑单位仍带分组部件的紧凑记法（`1e16`：`formatNumber` `10,000T`、`formatUSD` `$10,000T`、`formatToken` `10,000.00T ETH`、`formatQuoteAmount` `10,000.00T USDH`，三种格式逐一手写，法式分组 U+00A0）；`formatNumber` 的固定位数与 `signDisplay`。逐分支表里每种格式的分隔符由测试自己写出（法式分组 U+00A0），不读生产表。只保证这些列出的出口与选项组合；其他组合不在本规则的保证内，按生产调用点采样的对照与已知缺口见任务记录。
     - **浏览器的顺序与文本**：每个样本与成交单元格先比对期望文本（`en-US` 原文逐字换成该格式的分隔符），再按字符 Range 的横坐标断言可视顺序；带单位的样本（紧凑报价金额 `1 234,56 USDH`）只比较数字段，单位位置不在保证内。带分组部件的紧凑样本（`formatNumber(1e16, { compact: true })`，法式 `10 000T`，中间为 U+00A0）另断言单独和句中两处的码位序列与数字段可视顺序，单独时整段可视顺序等于逻辑顺序；这个样本的码位读的是元素完整的原始 `textContent`，不过滤方向控制符，期望值手写。每个数字样本都必须恰好是一个文本节点（多出一个节点即失败）；但除这个紧凑样本外，其它样本的文本与码位比对读的是那个文本节点过滤掉方向控制符（U+200E、U+2066/U+2069 等）之后的文本，多出或缺少方向控制符不由这一条发现（规则 11、13 的标记由 jsdom 的格式化测试钉住）。句子样本（英文界面 `Limit … per day`，阿拉伯语界面 `الحد … دولار`）断言整句文本，可视顺序只比较数字段的首末数字之间，不覆盖 `$` 与单位在句中的位置（另一个已登记的根因）。普通空格对照样本证明测量看得到拆开。浏览器矩阵是采样，不是对全部宽度与主题的保证：1440 深色、320 浅色、375 浅色、390 深色四个视口各跑三种格式 × 英语与阿拉伯语，另加 320 深色的法式阿拉伯语一例（320 深色只采样了阿拉伯语 + 法式这一格）；每例先断言根元素主题类与背景色。
     - **320px 的唯一裁切**：读出成交行全部被截断或裁切的元素（不设例外）；320px 下必须恰好一条，且是全宽行的价格格（相对成交行根节点的子序号路径 `0.0.0`）：`95,123.45`（按格式换分隔符）被截断，框 53px，内容宽度大于 53px 且不超过 59px（2026-12-07 为 57px）；消失、变宽、换了框、换到别的格子或多出任何一条都失败；其他宽度下必须没有。
     - **CI**：按 `scripts/ci-workflows.test.mjs` 现有的逐行读取方式，`tests/browser/number-bidi.pw.ts` 的完整路径恰好出现在 `slider-browser.yml` `terminal-browser` job 的一个步骤里，job 与该步骤都没有（未加引号的）`if` / `continue-on-error`，命令里没有 `--grep`、`-g`、`--grep-invert`、`--list`、`--pass-with-no-tests`、`--only-changed`、`--last-failed`。不保证：矩阵（如 `exclude` 掉某一片）或 `--project` 选择没有把它排除、共享 Playwright 配置的 `testIgnore` 没有匹配它、命令没有被 shell 短路（如 `true ||` 前缀）、写成带引号的 `"if"` 键也会被读漏；也不证明分片实际收集到的用例数。整片或整个项目被跳过是所有浏览器规格共有的 CI 问题，通用防线（校验各分片实际收集的用例并集）另行跟踪。

## 选项与存储

| 代码 | 显示 | 分组 | 小数点 |
|---|---|---|---|
| `en-US`（默认） | `1,234.56` | `,` | `.` |
| `de-DE` | `1.234,56` | `.` | `,` |
| `fr-FR` | `1 234,56` | 不换行空格 U+00A0（规则 14） | `,` |

- 存在全局设置 `global-settings-v2` 的 `numberFormatLocale` 字段（`use-global-settings-store.ts`），经与 `createValidatedStorage` 相同的 schema 校验（版本高于 4 的记录不校验、不清理，见 ADR 0057）；旧的"跟随语言"取值（`auto`、`zh-CN`、`es-ES` 等）由 `normalizeNumberFormatLocale` 迁移。
- 变化时 store 订阅调用 `notifyNumberFormatChange()`（`lib/number-format-reactivity.ts`），`useNumberFormat()` 的快照随之换成新对象（规则 9）。
- 入口是页头语言菜单（`language-switcher.tsx`）的「数字格式」列表；`Reset` 先恢复语言再恢复数字格式。
- 不跟随 `navigator.language`，不进 URL，不 reload（`runtime-guardrails.md` §7）。

## 与官方终端的差异

官方（2026-09-24 取证）把数字格式存为 `hyperliquid.locale`、模块顶层读一次、改动整页 `window.location.reload()`，图表只传 `decimal_sign`，时间戳、图表坐标轴和排序用浏览器默认 locale。Sairn 保留热切换，图表同时传小数点与分组符，日期跟随语言并固定拉丁数字。

官方的 `L3` 用 `Math.log(x) / Math.log(10)` 求数量级，在价格恰好为 1000、10000 这类整十次幂时浮点误差会让它多显示一位小数；本终端用 `Math.log10`，不复刻这个误差（规则 12，2026-11-02 读官方代码确认）。

规则 12 另有两处不照搬官方（2026-11-02 读官方代码确认）：

- 官方由百分比或盈亏金额换算 TP/SL 价格时向下取整（`P3(..., "floor")`）。本终端沿用原来的四舍五入，与提交时 `formatPriceForOrder` 的取整一致：向下取整时，多头止盈价离开仓价不到一个最小价位就会被取成开仓价，表单把它当成无效输入；四舍五入把这个范围缩小到半个价位。两者最多差一个最小价位。
- 官方标签页标题用 `R3(中间价, 0, 品种)`，`szDecimals` 按 0 计算小数位上限；本终端用市场自己的 `szDecimals`。只有 `6 − szDecimals` 的上限起作用时两者才不同。

官方页脚（2026-10-02 取证，1440×900）只有 `Online` 状态与 Docs / Support / Terms / Privacy Policy，没有时钟；本地时间显示在 TradingView 底部工具栏（如 `15:23:55 (UTC+8)`）。Sairn 的图表固定 UTC 并关闭了底部工具栏与时区菜单（`config/chart.ts`），页脚是唯一显示本地时间的地方，因此保留页脚时钟（规则 8）。

## 未完成

- 输入框显示不本地化（规划 A-2b 未采用）：`,` 被接受但显示为 `.`；德语/法语键盘的小数键可用，但输入框与表格的写法不同。
- 图表库内译文的定点修补机制（规划 B）等 zh/ar 审计结果。
- 已知仍不跟随设置的数字显示。这不是完整清单：ADR 0037 的逐处分类只覆盖 `toFixed`/`toPrecision`。
  - 图表仓位线里的仓位数量：`lib/chart/tradingview-overlays.ts` 用 `size.abs().toString()` 原样显示，没有分组，固定 `.` 小数点；同一行的盈亏与 ROE 已跟随设置。
  - Swap 弹窗在拿到报价之前，接收数量显示固定的 `"0.00"`（`spot-swap-modal.tsx`）。
  - Lingui `<Plural>` 里 `#` 显示的数量，例如委托与成交历史的条数、委托页签的条数和「全部平仓」弹窗里的仓位数。它们由 Lingui 按界面语言格式化，跟随语言而不是数字格式设置。

  ADR 0037 逐处核实并纳入修复范围的其余手写格式数字，已按规则 10 改经 `formatDecimalString`（[ADR 0037](adr/0037-exact-decimal-display-separators.md)）。
- 资金类提示（划转、发送、提现、金库）在弹出时把金额格式化成字符串，已显示的提示不随设置变化，与这些提示在弹出时按当前语言生成文案一致。

## 回归入口

```bash
pnpm --dir apps/terminal exec vitest run \
  src/lib/tests/format.test.ts \
  src/lib/tests/number-format-settings.test.ts \
  src/lib/tests/number-format-reactivity-contract.test.ts \
  src/lib/tests/date-locale-reactivity-contract.test.ts \
  src/lib/tests/number-format-direction.test.tsx \
  src/lib/tests/number-format-bidi.test.tsx \
  src/lib/tests/woff2-cmap.test.ts \
  src/lib/tests/amount-limit-failure.test.tsx \
  src/lib/tests/catalog-literal-number-contract.test.ts \
  src/lib/tests/locale-format-contract.test.ts \
  src/lib/tests/decimal-input-normalization.test.tsx \
  src/lib/tests/tradingview-chart.test.tsx \
  src/lib/tests/funding-history-panel.test.tsx \
  src/lib/tests/trades.test.ts \
  src/lib/tests/global-settings-store.test.ts \
  src/lib/tests/footer-bar.test.tsx \
  src/lib/tests/portfolio-performance-chart.test.tsx \
  src/lib/tests/referral-summary-cards.test.tsx \
  src/lib/tests/account-panel.test.tsx \
  src/lib/tests/tp-sl-section.test.tsx \
  src/lib/tests/account-ledger-number-format.test.tsx \
  src/lib/tests/order-confirmation-modal.test.tsx \
  src/lib/tests/use-tradingview-overlay-lines.test.tsx \
  src/lib/tests/earn-view.test.tsx \
  src/lib/tests/orderbook-row-tooltip.test.tsx \
  src/lib/tests/trade-row.test.tsx \
  src/lib/tests/decimal-display-contract.test.ts \
  src/lib/tests/order-summary.test.tsx \
  src/lib/tests/mobile-market-bar.test.tsx \
  src/lib/tests/vaults-view.test.tsx \
  src/lib/tests/vault-action-modal.test.tsx \
  src/lib/tests/bridge-amount-number-format.test.tsx \
  src/lib/tests/order-toast-number-format.test.tsx \
  src/lib/tests/funds-action-balances.test.tsx \
  src/lib/tests/funds-action-recovery-host.test.tsx \
  src/lib/tests/deposit-amount-input.test.tsx \
  src/lib/tests/deposit-form-routing.test.tsx \
  src/lib/tests/deposit-modal-withdrawal-routing-guard.test.tsx \
  src/lib/tests/orderbook-panel-safety.test.tsx \
  src/lib/tests/mobile-orderbook-mode.test.tsx \
  src/lib/tests/trade-form-twap.test.tsx \
  src/lib/tests/trade-form-scale-mid.test.tsx \
  src/lib/tests/mobile-trade-price-field.test.tsx \
  src/lib/tests/trade-form-fields-order-entry-data.test.tsx \
  src/lib/tests/order-confirmation-rows.test.ts \
  src/components/staking/__tests__/staking-view.test.tsx \
  src/components/staking/__tests__/staking-action-modal.test.tsx \
  tests/position-close-slider-effective-aria.test.tsx \
  tests/mobile-trade-size-validation-a11y.test.tsx
```

浏览器验收（规则 14）：`pnpm --dir apps/terminal exec playwright test tests/browser/number-bidi.pw.ts --config tests/browser/playwright.config.ts`。

手动核对（真实浏览器）：把数字格式切到 `1.234,56` 与 `1 234,56`，图表价格轴、图例紧凑值、十字线标签与订单簿、标题分隔符一致；连续切语言与 Reset 后图表最终值正确且重建期间无闪白；阿拉伯语界面下最近成交时间与价格都是拉丁数字。
