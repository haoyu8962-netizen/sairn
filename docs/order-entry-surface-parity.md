# 下单面板：桌面与移动端对照

参考页面：[Hyperliquid HYPE](https://app.hyperliquid.xyz/trade/HYPE)。2026-09-11 实测桌面 1440×1000、移动端 375×666 与 320px 窄屏；本项目同时验证 1001px 紧凑桌面边界。比较范围是界面、字段交互与草稿状态，没有连接新钱包、签名或提交真实交易。

## 发现与处理

| 功能块 | Hyperliquid 实测 | 本项目修改前 | 本次处理 |
| --- | --- | --- | --- |
| 止盈止损输入框 | 双端约 33px；价格与收益左右配对 | 桌面 33px、手机 44px，单位控件扩展区域可能遮挡输入 | 双端统一 33px；价格、收益都有常驻标签；每行独立单位菜单 |
| 普通输入 | 双端约 33px | 桌面 36px、手机 32px | 保留现有普通输入密度；手机输入文字保留 16px，避免依赖缩放 |
| TWAP 字段顺序 | 数量、比例、时间、随机/只减仓、高级设置 | 双端已调整主要顺序，但摘要仍分叉 | 复用同一时间表单和摘要；选项同组，窄容器换行 |
| TWAP 高级设置 | 默认收起；展开触发价与最高/最低价 | 已有开关和有效值过滤 | 保留草稿；关闭后校验、摘要、确认及提交不使用隐藏价格 |
| TWAP 时间输入 | 天、时、分 | 时、分，可输入至 168 小时 | 保留现有时/分模型及 5 分钟至 7 天限制 |
| TWAP 摘要 | 桌面运行时间、约每笔数量、费用；手机运行时间、约每笔数量 | 手机额外显示订单价值、保证金；与桌面内容不同 | 双端统一运行时间、约每笔数量、启用的价格条件、费用；2026-10-31 起按官方算法估算每笔数量，不再显示固定的「每 30 秒」（见下文 P2 一节） |
| Scale 顺序 | 数量在价格区间前；数量/偏斜参数相邻 | 桌面和手机顺序、参数排列不同 | 双端数量在前；起止价格之后，订单数/数量偏斜同一行 |
| Scale 摘要 | 价格、价值、保证金、费用；参数不重复 | 手机重复订单数、偏斜 | 共用紧凑摘要，参数保留在输入区和确认信息 |
| TIF / 只减仓 / TP/SL | 按订单能力显示，TIF 位于选项区 | 桌面 TIF 另列 chips，手机 TIF 窄屏隐藏标签 | 共用下拉菜单；只减仓/TIF 一行，TP/SL 在下一行 |
| 条件单触发价 | 触发价不附带 Mid；限价有 Mid | 手机触发价额外附带 Mid | 移除触发价的 Mid，保留限价和 Scale 起止价的 Mid |
| 条件单摘要 | 显示适用的交易估算 | 手机部分条件单缺少清算价行 | 普通杠杆条件单与桌面保留相同清算价行；现有算法不提供条件单估算时显示占位符 |
| 手机空余高度 | 表单内容紧凑，较长表单随页面延伸 | justify-between 把剩余高度分摊到功能块之间 | 固定字段间距；剩余空间留在摘要前；表单和盘口一起增高 |
| 跨断点草稿 | 检查内容应连贯 | 手机数量/只减仓在本地状态，单位独立初始化 | 数量、单位、只减仓统一使用共享草稿，避免重挂载丢失或单位错配 |

## 八类订单的最终布局

两端共有：订单类型、适用的保证金/杠杆/账户控制、买卖方向、可用余额。手机把订单类型与保证金/杠杆放在紧凑首行，桌面保留分层工具栏。订单名称在两端都不截断（2026-12-01 起；此前较长名称可截断）：菜单、可访问名称和标题保留完整名称，止盈两种在手机触发器与桌面高级页签上用带 `Compact order type` 上下文的短名。

| 订单 | 主字段（从上到下） | 选项 | 摘要 |
| --- | --- | --- | --- |
| 市场 | 数量、比例 | 只减仓、TP/SL | 清算价、价值、保证金、滑点、费用；按市场能力显示 |
| 限价 | 限价及 Mid、数量、比例 | 只减仓/TIF、TP/SL | 同上 |
| 止损市价 | 触发价、数量、比例 | 只减仓 | 普通杠杆订单摘要（清算价保留占位符） |
| 止损限价 | 触发价、限价及 Mid、数量、比例 | 只减仓 | 普通杠杆订单摘要（清算价保留占位符） |
| 止盈市价 | 触发价、数量、比例 | 只减仓 | 普通杠杆订单摘要（清算价保留占位符） |
| 止盈限价 | 触发价、限价及 Mid、数量、比例 | 只减仓 | 普通杠杆订单摘要（清算价保留占位符） |
| TWAP | 数量、比例、小时/分钟、随机化与只减仓、高级设置 | 高级设置展开触发价、最高价（多）/最低价（空） | 时长、约每笔数量、有效价格条件、费用 |
| 分段订单 | 数量、比例、起始价、结束价、订单数/数量偏斜 | 起止价 Mid、只减仓/TIF | 起止价、价值、保证金、费用 |

现货按原有能力隐藏保证金、杠杆、只减仓、清算价等不适用功能，不为了视觉一致添加不可执行选项。允许的 TIF 集合、定价精度、订单数量限制与执行协议不变。

## 交互细节

- 未连接钱包或已连接且可用余额 ≤ 0 时，桌面和手机均可手填数量、限价、触发价以及 Scale、TWAP 的价格与数量，查看订单价值和费用估算。会话解析中或下单可用性受阻时锁定这些输入。百分比控件要求有可用的最大数量；只减仓与 TP/SL 开关未连接时仍禁用；杠杆与保证金模式入口保持原有行为，不随这条规则改变。未连接时仅提示草稿字段错误，强平价、所需保证金显示占位，主按钮提供连接钱包；连接后保留草稿并按账户重新校验，确认空账户时主按钮按原规则提供存款。只有满足原有执行条件才能下单。

- 移动首行高 35px，采用 `minmax(0, 1fr) auto auto`（2026-12-01 起；此前订单类型与保证金均分 `minmax(0, 1fr) minmax(0, 1fr) auto`）：保证金与杠杆按内容占宽，订单类型取剩余宽度。字号 12px，文字与 9×6px 箭头间距 12px（390px 以下 4px）。订单类型名称不截断：放不下一行时在 35px 行内折成两行（`leading-tight`，两行 30px），止盈市价 / 止盈限价在触发器上用带 `Compact order type` 上下文的短名（英文 `TP Market` / `TP Limit`，西、葡、俄、印尼、印地语同样用 `TP`，其余语言与全名相同），菜单项、标题（`title`）与其余界面仍是全名。320、375、390px 下 14 种语言、全仓与逐仓都完整显示且不超过两行，由 `order-type-locales.pw.ts` 断言（本地套件，`docs/layout-integrity.md`）；CI 的 `mobile-trade-all-orders.pw.ts` 在英文与中文下断言同样的不截断与不超过两行。
- 桌面头部（2026-12-01 起）：保证金、杠杆、账户三张卡片和市价 / 限价 / 高级三个页签都是 `repeat(3, minmax(min-content, 1fr))`：内容放得下时三栏等宽，某一栏的文字更宽时这一栏按内容取宽，另外两栏均分剩余宽度（此前是 `grid-cols-3` 三等分，1440 宽高级页签只有 69px 文字空间）。卡片标签与值改用 `self-stretch` 撑满，不再用百分比宽度，否则最小内容宽度被算成 0。容器 12.4375rem 及以下仍是三等分加截断，与该断点已有的短标签一起作为最窄时的兜底。当前页签的下划线由页签自己画（`::after`，覆盖底边 1px 分隔线），不再是按序号平移的三分之一宽滑块，切换页签时不再滑动；从右到左布局不需要换算方向。高级页签上的止盈市价 / 止盈限价用 `Compact order type` 短名（与手机触发器相同），页签的 `title` 与可访问名称（`Advanced order types: …`）是全名，菜单项是全名。1440 与 1100px 下 14 种语言、六种高级类型逐个选中，头部和菜单都零发现，头部高度不变（140px），由 `order-type-locales.pw.ts` 断言（本地套件，读数见 `docs/layout-integrity.md`）。
- 永续方向按钮在桌面使用「买入 / 做多」「卖出 / 做空」的完整译文。手机只在简体中文、繁体中文和韩语使用完整译文，其余十一种语言（含日语）沿用各自的 `Long`、`Short` 短译文。手机下单列在 320px 下很窄，建设者市场、Scale 等状态更挤，只有 CJK 短文字能稳定放下完整文字。六条 320px 失败用例及证据见[第三轮任务记录](work-memory/sessions/2026-12-01-order-entry-draft-preview.md#第三轮手机方向文字与连接面板2026-12-01)。现货两端均显示「买入」「卖出」。
- 首行到多空外框间距 2px，多空外框高 33px，内部按钮高 31px，点击范围不向相邻行扩展。可用余额距外框 8px，展示行高 15px，独立的 24px 点击区上下各扩展 4.5px，不侵入相邻控件。首行顶部至余额行底部总高 93px，与 375px 窗口下的 Hyperliquid 实测一致；桌面密度和行为保持原样。
- TP 与 SL 独立选择收益百分比或抵押资产金额；默认 USDC 沿用 `$` 显示，其他抵押资产显示其符号。选中当前单位不重复转换；切换一行不更改另一行单位，也不重设触发价格。
- 价格和收益标签在填写后仍保留；错误关联对应输入。单位菜单区域位于框内，不用越界热区覆盖相邻输入。
- TP/SL 两端均按 40% / 60% 分配价格列和收益列，为收益数值与单位留出空间；收益输入至少保留 32px。320px 下完整显示 USDH，过长资产名称在触发器中截断，菜单保留完整名称。
- 订单数范围 2–100（2026-11-19 起，与官方 `Xq=100` 一致；此前为 2–20）、偏斜范围 0.01–100 常驻显示；保留键盘增减及边界校验。
- 移动 TWAP 的随机化、只减仓、高级设置固定为一个纵向组，各行最小高度 24px，方框 16px、文字间距 8px，常规单行文案下整组高 72px。控制点击区限定为 24×24px，不覆盖相邻选项；中英文保持相同顺序和对齐，长文案允许行高自然增长。时间输入与选项组间距 8px；桌面保留原有前两项横向布局和独立高级设置。该点击尺寸采用 [WCAG 2.2 AA 最小目标尺寸](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)，不照搬参考页面约 20.5px 的中心间距。
- TWAP 高级开关关闭时只保留原始草稿；实际有效值为空。重新展开恢复输入，切换多空同步最高/最低价标签。
- 桌面 CTA 在摘要前，手机 CTA 在摘要后；这是空间与导航差异，不要求两端所有像素位置相同。桌面固定网格，手机单一页面滚动；输入法打开或小屏允许页面滚动到动作按钮。
- 动作按钮的状态两端一致（2026-10-01）：提交订单期间名称保持 `Place … Order` / 方向标签，只禁用、不显示任何指示，订单状态由订单队列的通知给出（桌面在右下角，手机自 2026-12-03 起在页头下方，2026-12-05 起改为盖在页头上，见[全局操作通知规范](trading-notifications.md)）；启用交易的钱包签名阶段两端都在按钮左侧显示品牌按钮加载 `ButtonLoading`。手机此前在这两个阶段都显示旋转图标。规则归属[确认面契约](confirmation-surfaces.md)第 6 条。
- 启用交易的等待阶段（2026-12-03）：两端用同一个公式 `isApprovalLoading`（签名器就绪时看 builder fee 的首次检查，否则看签名器的首次加载），只有首次检查进行中才禁止启用交易；后台复查、离线暂停和检查失败都保留可点击的「Enable Trading」作为恢复入口，签名前由授权流程重新取权威状态（[交易引导](trading-onboarding.md)）。展示上有一处有意差异：首次检查进行中、会话不能签名（Agent-only、外部钱包的连接 client 未就绪）或地区受限时，桌面显示禁用的「Enable Trading」，手机保留所选方向并禁用；Agent-only 会话两端都显示需到桌面完成授权的原因。`deposit-order-cta.test.tsx` 用同一组输入比对两端。
- 市场单滑点：桌面分别显示估算值与上限，手机合并为一行，仍可打开滑点设置。
- 数量校验提示与滑杆手势：桌面的提示行位于数量框与滑杆之间，出现或消失会让滑杆行上下移动 24px。滑杆手势期间这一行的有无与高度冻结在手势开始时的状态：开始时没有的，拖动中不出现，松手后按当前校验结果显示；开始时已有的，保留这一行并固定为按下时量到的高度（多行提示清空后不缩回一行，更长的提示在手势期间被裁切），内容随当前校验更新，没有错误时留空占位，松手后再移除或恢复自然高度。红框与 `aria-invalid` / `aria-describedby` 只跟随实际显示的内容。提交按钮的可用性与执行前校验不受影响，仍按真实校验结果判断。手机端的提示位于动作按钮上方，出现与消失不移动滑杆和按钮（实测两者位置不变），保持实时显示。更正（2026-12-07，UI 审查批 2）：这一行在按钮上方，滑杆确实不动，但手机嵌入表单的高度由内容决定、按钮跟在内容后面，所以这一行出现时动作按钮会下移；真实夹具里三行的价格步长提示让按钮从 494 移到 550（+56px，320 / 375 / 390px 相同，Chromium 协议输入），见下文「下单区稳定」。
- 切语言保留协议值；切订单类型保留兼容草稿，并遵循原有能力约束：切到条件单关闭附带 TP/SL，切到 Scale 时不支持的 IOC 恢复为 GTC。桌面/手机断点重挂载保留数量及单位，以及 TP/SL 两行的收益单位和正在输入的收益（2026-12-07 起，见「下单区稳定」）。市场变化或有效的成功回执通过既有共享重置机制清空草稿，旧请求回执不能清除新草稿。

## 验收边界

真实组件回归覆盖：八类订单、英文/中文、移动窄屏、宽/紧凑桌面、TP/SL 展开、单位独立切换与输入命中、TWAP 高级设置与方向、Scale 参数范围、布局边界、连接/余额/数据可用性及草稿生命周期。测试只使用可控的钱包和数据替身，提交入口仅捕获意图。未执行真实链上交易；桌面浏览器触控模拟不等于真机系统键盘验证。

本次浏览器验收共 25 项通过：

| 验收组 | 尺寸与内容 | 结果 |
| --- | --- | --- |
| 真实移动下单表单 | 320×568、375×666、393×852；8 类订单、中英文、明暗 TP/SL、TIF、TWAP、Scale、不可用状态、断点草稿 | 12 项通过 |
| 真实桌面表单 | 1001×900、1238×900、1545×900、2016×1358；8 类订单、填写后的 TP/SL、TWAP 提示、缩小网格后的可达性 | 6 项通过 |
| 移动高度与触控边界 | 320px、393px、768px；表单随内容增长、盘口与账户边界、单一页面滚动、TWAP 选项与提示 | 7 项通过 |

USDH 特例使用 builder 市场元数据：320px 下收益输入区由 19.25px 增至实测 36px，两个单位菜单均完整显示 USDH，切换单位及输入收益后价格联动正常。共有 139 项组件、状态与缓存隔离测试，以及 14 项构建配置测试通过。

`pnpm --filter @sairn/terminal typecheck`、相关 TS/TSX 的 Biome 检查及 `pnpm --filter @sairn/terminal build` 均通过。生产构建包含 388 个无静态循环的客户端分包；交易页面为 122,718 gzip 字节，低于现有 123,207 字节上限。总包体积、静态启动依赖及双端增量启动依赖也通过原有预算，未修改预算阈值。共享摘要保留静态导入，未增加表单的异步挂载边界。

构建后另外使用 `vite preview` 验证 1440×1000 与 375×666 的实际页面：TWAP 高级展开、Scale、两端共享摘要均成功加载，表单内部溢出为 0，浏览器错误日志为空。此项使用未连接账户，仅验证生产加载与布局。

复现浏览器验收：

```bash
pnpm --dir apps/terminal exec playwright test \
  --config tests/browser/mobile-trade-all-orders.playwright.config.ts
pnpm --dir apps/terminal exec playwright test \
  tests/browser/trade-panel-all-orders.pw.ts tests/browser/mobile-trade-height.pw.ts \
  --config tests/browser/playwright.config.ts
```

## 只减仓数量与可用性（2026-09-21）

桌面和移动端从 `getReduceOnlyCapacity` / `useOrderEntryData` 共用持仓容量：成功且未过期的精确账户/网络订阅、coin/dex 匹配的原始 signed size，按 szDecimals 向下量化；多仓只能卖、空仓只能买，无仓位、错方向、不可判定快照分开。Max 与百分比以此容量为分母，开仓余额/杠杆不参与。余额行仍展示账户余额；数值为零不能锁死只减仓开关、有效减仓输入或把只减仓主按钮变成充值。

余额展示和桌面 Swap 仅使用 `isBalanceAvailabilityBlocked`；`isAvailabilityBlocked` 仍组合余额流与只减仓持仓门槛，供数量控件和交易动作使用。健康余额不能因为持仓快照缺失、错误或陈旧而变成零，数据恢复也不重置草稿。余额 Max 的 title 随模式切换：普通为“使用全部可用余额”，只减仓为“使用最大可减仓数量”，语言切换在同一个按钮实例上生效；按钮的可访问名称是显示的余额本身，两端都不再用 `aria-label` 覆盖（2026-11-19 更正，见 [只减仓修复计划](reduce-only-repair-plan.md) 第 3 项）。

开关与方向改变保留手输数量，超额不裁剪；提交仍保留签名、账户模式、地区和数据可用性守卫。不可判定状态只显示原占位并阻止动作；已知无仓、错方向和超额使用订阅语言的字段反馈。只减仓保证金为 `—`，费用、价值、滑点仍展示；强平价模型不扩展（2026-11-19 起已扩展到部分减仓与反向，见文末「部分减仓、反向与 Scale 订单数」一节）。

普通手机订单保证金保留原有价格口径：共享 Hook 的 `conversionPrice`（限价类的有效限价，其余为标记价）进入 Big.js 域计算，触发价不改变该估算。Scale 订单例外：双端都按实际拆档的订单价值估算保证金（见下文 2026-10-30 一节）。只减仓返回不适用；TWAP 摘要继续不展示保证金行。此修复不改变桌面其他订单类型的现有估算模型或交易所保证金规则。

入口执行守卫对市价、限价、四类条件单、TWAP 和 Scale 的主单复核最新持仓，Scale 合计检查；`normalTpsl` 子单不重复占用当前仓位。减仓主单不比较普通开仓容量，但仍要求原可用性上下文成功且新鲜；普通主单继续检查原方向容量。`r=true` 保持协议保护，不代表保证成交。TWAP 时间/最低价值规则继续生效，不新增小额平仓豁免。

设计、备选与验收范围见[修复方案](reduce-only-repair-plan.md)。

持仓来源先核对快照 owner、dex/coin 唯一身份、结构与原始数量字符串；错账户或畸形帧保留错误门槛，不归一化为已确认空仓。只减仓执行时再按本地 receipt time 验证快照新鲜度。

## 未平仓量上限限制（2026-09-27）

双端共用同一条规则与同一份数据：`useOrderEntryData` 从现有 `webData3` 快照派生 `isOpenInterestCapped`，两端把它传给 `perpInput` 的必填字段 `openInterestCapped`（共用 `limitOrderOpenInterestCapValidator`），并写入 `EntryOrderExecutionState.openInterestCapped`（共用 `assertEntryOrderExecutionAllowed` 复核）。两个字段都是必填，任何一端漏传都会在类型检查时失败。

只有当前、成功、同账户的快照列出该永续或 HIP-3 市场时，限价、止损限价、止盈限价（只减仓与所有 TIF 都不豁免）才显示限制说明并禁用提交；市价、止损市价、止盈市价、TWAP、分段与现货不受影响；未知快照与改动前完全相同。提示位置沿用各端已有的校验行：桌面在底部动作区 CTA 之上的错误行，手机在动作按钮上方的 `role="alert"` 行。CTA 名称保持 `Place … Order` / 方向标签，由 `canSubmit` 禁用。提示只取决于订单类型与快照，不影响数量控件的 `aria-invalid`，也不在滑杆手势中移动滑杆。切换市场重新判定，不重置草稿与订单类型。

真实组件回归：`tests/trade-panel-open-interest-cap.test.tsx`（桌面）与 `tests/mobile-trade-size-validation-a11y.test.tsx`（移动）覆盖上限时的说明、禁用与未提交，市价单保持可用，未上限保持原状，执行守卫读取最新快照，以及语言热切换时同一节点更新。约 130 字符的说明在 1001px 与 320px 下可能折成三行，尚未用浏览器布局套件核对。设计与取舍见 [OI 上限说明](open-interest-cap.md) 与 [ADR 0023](adr/0023-open-interest-cap-advisory-check.md)。

## 价格最小变动单位与 Scale 换算价（2026-10-30）

依据[全功能审查](work-memory/sessions/2026-10-30-full-feature-audit.md) A8、A1 与官方前端包（`preSubmitValidation` 的 `price.must.be.divisible.explanation`、Scale 的加权均价 `Gq`）。

- **限价与触发价不在最小变动单位上时拦截。** 限价类订单（限价、止损限价、止盈限价、现货限价）的价格，以及条件单的触发价，不符合 Hyperliquid 的价格规则（最多 5 位有效数字、小数位不超过永续 `6 - szDecimals` / 现货 `8 - szDecimals`，整数不限）时，校验器 `limit-price-tick` / `trigger-price-tick` 报 `Price must be a multiple of the tick size, with at most 5 significant figures. E.g., …` 并禁用提交，不再提交时静默四舍五入。示例价按数字格式设置显示：限价买单向下、卖单向上取（不越过用户设的边界），触发价向下取（与官方相同）。双端共用 `perpInput` / `spotInput` 的必填字段 `limitPriceInput`、`triggerPriceInput`、`formatDecimalString`；桌面在底部错误行显示并标红对应输入框，手机在动作按钮上方的 `role="alert"` 行显示。
- **提交时限价只向用户边界一侧取整。** 校验之外的兜底：`buildStandardOrder` 与条件限价单的限价用 `formatLimitPriceForOrder`（买单向下、卖单向上）；确认弹窗的「价格」行与下单通知用同一取整，显示值与签名值一致。触发价、附带 TP/SL、持仓弹窗（限价平仓、TP/SL）的取整方式本次没有改。
- **Scale 的换算价是各档按数量加权的均价。** `getOrderEntryLimitPx` 对 Scale 返回 `getScaleAveragePrice`：各档按最小变动单位取整后的价格，以数量偏斜的精确权重加权平均（与总数量无关），区间、订单数或偏斜不完整时回落标记价。订单价值按实际拆档计算：总数量按手数拆到各档后逐档价格乘数量再求和（`getOrderEntryValueForSize` → `getScaleOrderNotional`），与发送的订单一致。手续费、最小名义价值与现货余额校验由这个订单价值得出；双端保证金也按它除以杠杆（`getOrderMetrics` 的 `scaleOrderValue`），不再用均价或区间中点乘数量。手数较粗时，按均价从 USD 换算出的数量拆档后可能超过输入金额（例如 `szDecimals` 为 0、100 到 20 两档、输入 $180：数量 3 拆成 100×2 与 20×1，共 $220）。这时按整手往下调数量，直到各档合计不超过输入金额（`capSizeToQuoteAmount`；上例调为 2，拆成 100×1 与 20×1，共 $120），与其他订单类型「USD 换算向下取整、总额不超过输入」一致，也与官方结果相同（官方每档各自向下取整，上例同样是 $120，但官方发出的总数量可能小于界面显示的数量；本终端显示的数量就是发出的数量）。数量框里的 USD 金额都这样封顶，包括 USD 模式下百分比滑条写进去的金额：滑条写入的就是一个 USD 金额，与手输一视同仁，官方在同一例子里同样只下 2 手；拖动时滑块不动，松手后回到实际数量对应的位置。按基础币输入的数量、只减仓滑条选出的数量不调整。搜索从按均价换算出的数量开始向下找，不向上加手（否则从基础币切到 USD 时自动填入的金额可能被换算成更多手数），每个候选用 `getOrderEntryQuoteCostForSize` 的精确十进制成本逐一核对（成本不一定随数量单调）；某个候选拆不出交易所接受的各档（数量太小不够偏斜、某档低于最低金额等）时跳过它继续往下找；没有任何候选算得出价值（区间、订单数或偏斜不完整）时保持原数量，由区间与数量校验器说明原因。至少有一个候选算得出、但 200 手内没有一个不超过输入金额时，`capSizeToQuoteAmount` 返回 `null`，`deriveOrderEntry` 置 `exceedsQuoteAmount`，校验器 `scale-quote-budget`（`SCL_009`）报 `Order value exceeds the amount entered` 并禁用提交（2026-12-01 起；此前保持原数量，可能发出超额拆档，见 [A 路交叉复核](work-memory/sessions/2026-12-01-hyperliquid-a-cross-review.md) A-01：整手现货 100→75、两档、偏斜 4、输入 240 时，原先发出 1×100 + 2×75 = 250）。换算所用的输入金额作为 `quoteAmountLimit` 随下单草稿冻结，`useOrderSubmit` 在签名前以实际各档 `Σ(p × s)` 再核对一次，超过即不发送（`exceedsQuoteAmount`），跳过确认弹窗时同样生效。均价作为 `useOrderEntryData` 的 `limitPx`，进入 USD 数量换算、现货买入最大数量与百分比基数；区间、订单数和偏斜完整时，订单价值、费用与保证金改用上面的实际拆档价值。修改前按标记价换算：买入 80→60、标记价 100 时输入 $1000，各档名义合计约 $700；修改后约 $999.6（数量按 `szDecimals` 向下取整）。

- **Scale 起止价同样校验（2026-12-01，A 路交叉复核 A-02）。** Scale 的起止价按原始十进制字符串检查，不在最小变动单位上时 `scale-start-price-tick`（`INP_010`）/ `scale-end-price-tick`（`INP_011`）报同一句提示并禁用提交，示例朝另一端取整，保证落在用户设的区间内；领域构造器 `createScaleOrderLevelPlan` 对非法端点返回 `off-tick-price`，提交路径不签名。端点合法时，各档价格在中间按最小变动单位取整后必然落在闭区间内（构造器另做区间检查兜底），确认弹窗的起止价与首末两档签名价一致；此前 `99 → 100.006` 会签出 `100.01`，卖单下限 `100.004999999999999` 确认显示 `100.01`、实签 `100`。

- **TWAP 的价格条件同样校验（2026-10-30 按官方实践处理待定事项时补上）。** 高级设置打开时，TWAP 的触发价与最高/最低价也走同一规则：`twap-trigger-price-tick`（`INP_008`）的示例向下取，`twap-stop-price-tick`（`INP_009`）的示例朝下单方向更保守的一侧取（买单的最高价向下、卖单的最低价向上）；永续与现货都检查，桌面把对应输入框标红，手机在动作按钮上方显示。高级设置关闭时这两个字段照旧不参与校验。附带 TP/SL 与持仓弹窗（限价平仓、TP/SL）的价格框在失焦时改写为合法价格并显示，提交的就是框里的值，与官方「价格框按价格量级限制可输小数位」的效果相同，不改。持仓 TP/SL 的两个执行限价框（限价执行时的止盈限价、止损限价）不在此列：失焦不改写，提交时曾按四舍五入改写成更差的价格（`szDecimals=2` 时多仓止损卖限价 `100.004` 签成 `100`）。2026-12-01 起（A 路交叉复核 A-03）弹窗对这两个框做同一 tick 校验并给出示例（平多卖出向上、平空买入向下），`buildPositionTpSlUpdatePlan` 在生成撤单计划前拒绝非法执行限价，合法值按原数值写入 `p`。

回归：`scale-order-commitment.test.ts` 与 `scale-order-submission-bounds.test.tsx`（Scale 金额上限与起止价，含提交路径零签名）、`position-tpsl-modal.test.tsx` 与 `order-intent.test.ts`（持仓 TP/SL 执行限价 tick），`order-validation.test.ts`（拦截、示例取整方向、整数与现货小数位、数字格式、TWAP 价格条件、Scale 起止价）、`order-intent.test.ts`（提交时的取整方向）、`scale-conversion-price.test.ts`（加权均价、USD 换算、按档价值与两档偏斜）、`order-metrics.test.ts`（Scale 保证金取按档价值）、`trade-form-fields-order-entry-data.test.tsx`（输入框标红，含 TWAP 价格条件）、`tests/trade-panel-open-interest-cap.test.tsx`（桌面拦截、Scale 换算价与保证金接线）、`tests/mobile-trade-size-validation-a11y.test.tsx`（手机拦截、Scale 换算价与保证金接线）。未做：浏览器布局套件核对错误行在 320px 的换行，真实下单验收。

## 最大数量、条件单、TWAP 与参照价（2026-10-31，P2 下单校验）

依据[全功能审查](work-memory/sessions/2026-10-30-full-feature-audit.md) A2、A3、A4、A5、A11、A12，对照 2026-10-31 下载的官方前端包 `config-BhZylSmU.js` 与官方文档 [Order types](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/order-types)。

- **限价单的最大数量按挂单价占用的保证金折算（A2）。** 官方 `zle(markPx, userLimitPx, side)`：买单限价低于标记价、卖单限价高于标记价时，最大数量乘以「标记价 ÷ 限价」，否则不变（`d8` 的 `maxTradeSz: d*h`）。本终端写成同一口径：一笔永续委托按 `getRestingMarginPrice` 占用保证金（被动一侧按自身价格，越过标记价的按标记价），与交易所给的「`maxTradeSzs` × 标记价」比较。单笔限价单的结果与官方完全相同；止损限价、止盈限价也用限价。Scale 逐档累加各档的保证金（`getOrderEntryMarginNotionalForSize` → `getScaleOrderMarginNotional`）。最大数量按整手搜索（`getPerpEntryMaxSize`：手数先加倍、再二分，每个候选都用实际拆档核对预算），因为 Scale 按手拆档后，保证金不是按均价的一条直线。这一点有意不同于官方：官方给 Scale 传的是表单「限价」字段，而 Scale 表单不显示这个字段。表单的「超过最大数量」由 `exceedsPerpEntryMaxSize` 判定；该方向容量缺失或为 0 时任何正数量都算超出（与官方 `size > maxTradeSz` 一致，只减仓与触发单另有豁免）。入口执行守卫按发出的各档价格与新鲜的标记价做同样的比较。标记价不新鲜时退回改动前的做法，按数量与原始最大数量比较：对低于标记价的买单这更严格；对高于标记价的卖单则不比交易所自己的保证金检查更严，交易所仍会拒绝放不下的订单。限价单按原有设计不要求实时标记价（`entry-order-execution-guard.test.ts` 钉住），所以这里不失败关闭。现货不变（买入仍按报价余额 ÷ 限价或执行价）。
- **止损、止盈触发单不受最大数量与可用余额限制（A3）。** 官方下单按钮只对非只减仓、非触发单（`!xJ(P)`，`xJ` 即止损/止盈四类）和非移动止损检查最大仓位，并且只在账户完全没有资金时（`needToDeposit`：主账户价值、金库权益为 0，无子账户与划转记录，现货为空）要求存款。本终端：永续的止损/止盈订单不检查最大数量（表单 `exceeds-max-size` 与守卫都豁免）；账户有资金（当前、成功的全部 DEX 永续快照里任一 DEX 有权益，或现货快照里有任何余额，`hasAccountFunds`；快照未到、过期或出错都不算有资金）时也不要求该方向有可用余额，按钮不再变成「存款」，数量输入不被禁用（`entryOrderRequiresAvailableBalance` 由 `useOrderEntryData` 统一给出）。完全没有资金的账户仍显示存款。交易所会在触发时检查保证金，不足则拒绝触发后的订单。
- **TWAP 设了触发价时，最高/最低价只和触发价比较（A4）。** 官方 `UJ`：参照价有触发价时取触发价，否则取标记价；买单最高价须高于参照价，卖单最低价须低于参照价。本终端表单（`twap-stop-direction` 在有触发价时让位给 `twap-stop-beyond-trigger`）与守卫（`assertTwapDetailsStillValid`）都改为同样的规则。文档原文：Max/Min Price 在标记价到达时终止 TWAP，Trigger Price 在标记价到达时启动。
- **TWAP 摘要显示约每笔数量，不再写「每 30 秒」（A5）。** 官方文档：子单间隔由订单大小与运行时间决定，最短 30 秒。官方摘要（`BJ`/`MJ`）显示运行时间与约每笔数量：子单数为「运行秒数 ÷ 30 取整 + 1」，每笔 = max(总数量 ÷ 子单数, $10 ÷ 中间价)，且不超过总数量。本终端 `getTwapSuborderSize` 按同一公式计算，参照价取中间价（没有时用标记价），按 `szDecimals` 显示并加「~」。进行中 TWAP 表格的「频率」列仍是固定文案，属于 P3 的 B14，留待表格整理时处理。
- **市价单附带的止盈止损按同一参照价核对（A11）。** 官方提交前用 `g6(..., yJ(P) ? 限价 : 中间价)` 核对附带 TP/SL 的方向；本终端表单与下单构建都用中间价（没有时用标记价），守卫原先却按标记价核对，中间价与标记价之间的 TP/SL 会被守卫拒绝。守卫改为对市价主单使用 `executionReferencePx`（表单同一来源）。单独的止损/止盈触发单仍按标记价核对方向：交易所按标记价触发，按标记价核对能避免一挂上就触发；官方与文档用中间价，这是有意保留的差异。
- **现货市价买单按发送价核对报价余额（A12）。** 市价买单以「参照价 ×（1 + 滑点上限）」发出，交易所按这个价格锁定报价币，入口守卫也按它核对。表单原先按「数量 × 标记价」核对，手输数量能过表单、却在守卫处被拒。现在表单用同一预算（`spotBuyQuoteCost`）：发送价由下单构建共用的 `getFrontendMarketOrderPrice` 算出（买单向下取整），预算就是发送价 × 数量；只因滑点不够时提示 `Insufficient {quoteToken} balance at max slippage`。官方不在表单里检查这一项，交给交易所拒绝；本终端已有守卫，表单与之对齐。

回归：`order-entry.test.ts`（被动买单最大数量、保证金判定、现货市价买入预算）、`order-size.test.ts`（保证金价格、最大数量、Scale 逐手下调）、`scale-conversion-price.test.ts`（限价与 Scale 的保证金）、`order-validation.test.ts`（TWAP 参照价、触发单豁免、余额豁免、现货滑点提示）、`reduce-only.test.ts`（存款阶段、豁免条件、`hasAccountFunds`）、`entry-order-execution-guard.test.ts`（守卫的保证金口径、触发单豁免、TP/SL 参照价、TWAP 参照价）、`twap-details.test.ts` 与 `twap-order-summary.test.tsx`（约每笔数量）、`tests/trade-panel-open-interest-cap.test.tsx` 与 `tests/mobile-trade-size-validation-a11y.test.tsx`（双端保证金接线）。未做：真实下单、真机。

## 点击订单簿价格（2026-11-01，审查 C7）

依据[全功能审查](work-memory/sessions/2026-10-30-full-feature-audit.md) C7：此前点击订单簿任一档位，桌面与手机的下单表单都无条件切成限价单，Stop Market、Take Profit Limit、Scale、TWAP 的设置随之丢失。现在按官方终端（2026-10-31 生产包 `gf`／`dw`，并在官方页面只读实测）处理，桌面订单簿、手机紧凑簿与分栏簿三处点击走同一条路径：桌面与手机下单表单都调用 `useBookPriceSelection`（`hooks/trade/use-book-price-selection.ts`），类型映射是 `getOrderTypeForBookPrice`（`lib/trade/order-types.ts`）。一次点击只应用一次：读到选价就清除，无论订单类型是否因此改变，别的市场的点击直接丢弃，所以之后切换订单类型不会重放旧点击。

| 点击前 | 点击后 | 价格 |
| --- | --- | --- |
| Market | Limit | 限价设为点击价 |
| Limit、Stop Limit、Take Profit Limit | 类型不变 | 限价设为点击价，触发价不动 |
| Stop Market | Stop Limit | 限价设为点击价，触发价不动 |
| Take Profit Market、Scale、TWAP | 类型不变 | 不改任何字段 |

- 官方在 Take Profit Market、Scale、TWAP 下也把点击价写进共享的限价状态，之后切到限价类才显示出来。本终端不写：限价预填只填空值，写入会在用户看不见的表单里留下价格，`setLimitPriceFromUser` 还会清掉只减仓的数量来源（`sizeSource`）。点击当时的可见结果与官方相同。
- 限价的预填身份用切换后的类型（`<市场>|stopLimit` 等），与表单自身的预填身份一致。
- 官方「点击数量或累计格同时填数量」（默认开）与分栏簿行不可点击，本次未做，需另行决定。

回归：`src/lib/tests/book-price-selection.test.tsx` 用真实的下单与订单簿两个 store 核对八类订单的结果、点击只应用一次（之后切类型、改价或重新渲染都不重放）、被忽略的类型与别的市场的点击都会被清除；`tests/trade-panel-open-interest-cap.test.tsx`（桌面）与 `tests/mobile-trade-size-validation-a11y.test.tsx`（手机）核对两端都接上了这条路径与预填身份。变异（一律切限价、Stop Market 切 Limit、给 TWAP/Scale 写价、预填身份写死 `limit`、不清除点击、只在本市场或可处理的类型时才清除、任一端不调用）都会失败。

## 在订单簿里选数量单位（2026-11-01，审查 M9）

依据[第二组审查记录](work-memory/sessions/2026-11-01-audit-group2.md) M9 与 [ADR 0046](adr/0046-one-size-unit-for-order-entry-and-order-book.md)：官方只有一个单位状态，订单簿里的单位下拉就是下单数量的单位。本终端同样只保留下单草稿的 `sizeMode`，删除了设置里的「Order book in quote asset」开关。

- 桌面订单簿控制行与手机分栏簿芯片行的单位下拉，选项依次为计价币、基础币。选择后写一次请求（`requestSizeMode`），桌面 `TradePanel` 与手机 `MobileTradeView` 用 `useBookSizeModeRequest` 消费：先按对象身份领取请求（`takeSizeModeRequest`，所以 StrictMode 重复执行效果或请求早于表单挂载时也只处理一次），别的市场的请求丢弃，单位相同不处理，否则调用表单自己的 `toggleSizeDenomination`。已填数量的换算、只减仓的数量来源与表单单位切换完全相同。
- 手机下单表单在「行情」页签显示分栏簿时仍挂载（只是不可见），所以分栏簿里选的单位立即作用到下单数量。
- 与官方的差异：表单既有换算优先用标记价（`getConversionPrice`），官方有限价时用限价。这是表单原有行为，本次未改。

回归：`src/lib/tests/book-size-mode-request.test.tsx` 用真实的下单与订单簿两个 store 核对：只换算一次、之后改单位或重新渲染不重放、请求早于表单挂载时在 StrictMode 下也只换算一次、单位相同不换算、别的市场的请求丢弃；`tests/trade-panel-open-interest-cap.test.tsx`（桌面）与 `tests/mobile-trade-size-validation-a11y.test.tsx`（手机）核对两端都接上了这条路径；`orderbook-panel-safety.test.tsx` 与 `mobile-orderbook-subscription.test.tsx` 核对两处单位下拉写出的请求。

## 程序填入的数量保留全部小数位（2026-11-02）

运营方反馈：手机下单面板拖动数量滑杆时，数量在 0.8 与 0.84 之间跳动，右对齐的数字随位数伸缩，看起来不稳。原因是 `domain/trade/order/size.ts` 的 `formatSizeValue` 先按 `szDecimals` 截断，再删掉末尾的零。

官方做法：2026-11-02 在官方终端核对，读了页面自己加载的代码，并用运营方已登录的账户实测，没有下单，也没有启用交易。
- 数量框是通用数字输入 `_p`。外部写入的值经 `gp` 显示，没有开 `trimTrailingZeros` 时走 `ele(e, nDecimals)`，也就是 `e.toFixed(nDecimals)` 再换成当地的小数分隔符。下单表单传入的 `nDecimals` 在名义金额模式下是 2，否则是 `szDecimals`；滑杆按 `F3(百分比 × 最大数量 / 100, nDecimals, "floor")` 取值。
- 在 HYPE（`szDecimals` 2）上依次输入百分比 69、60、43，数量框显示 0.80、0.70、0.50；拖动滑杆时同样固定两位小数。用户手动输入的文字保持原样。
- 本终端的 TP/SL 弹窗本来就按 `toFixed(szDecimals)` 填写数量。

本终端改为：
- 以下几种情况由程序写入数量框时，保留全部数量小数位：滑杆、百分比框、手机上点「可用」金额填满、计价单位切换、只减仓选择。基础币按 `szDecimals` 位，计价币仍是 2 位；截断后为零时仍显示 `0`。
- 手动输入不受影响。发给交易所的数量仍是规范的去零字符串：普通单、触发单和 TWAP 经 `formatSizeForOrder`，Scale 各档经 `formatDecimalFloor`；只减仓的 `baseSize`（执行来源）也仍是去零形式。对这些新补零的草稿，交易所收到的字符串没有变化。
- 数量框本来就用 `tabular-nums`。对非零、整数位数相同的数量，补零后滑动时数字宽度不再变化。但有三种情况宽度仍会变：截断后为零的 `0` 进入第一个最小数量单位时（比如 `0` 到 `0.01`）；计价币模式在零值时显示 `0.00`；整数部分进位时，这一点与官方相同。
- 小数点设为逗号时，数量框仍显示点，例如 `0.80`。这是 [数字格式设置](number-format-setting.md) 对输入框的现行规则；官方会按当地的分隔符显示。

回归：
- `src/lib/tests/order-size.test.ts`：68% 与 72% 得 0.80 与 0.84；5 位小数的市场得 0.00120；`formatSizeForOrder` 仍得去零形式；从计价币切回基础币得 1000.00。
- `src/lib/tests/reduce-only.test.ts`：只减仓选择显示 0.60，`baseSize` 为 0.6。
- 浏览器：夹具里 BTC 的 `szDecimals` 为 3。`tests/browser/reduce-only.pw.ts` 要求 100% 只减仓显示 `7.150`；`tests/browser/mobile-trade-all-orders.pw.ts` 要求在只减仓状态下从 USDC 切回 BTC 时显示 `1.000`。

`formatSizeValue` 随后改名为导出的 `formatSizeForInput`，修改订单的起始数量也用它（见下一节）。

## 价格框的程序填值与 TP/SL 换算价（2026-11-02，同一任务的审查补充）

运营方要求审查其他地方有没有同类问题，并一次修完（[数字格式规则 12](number-format-setting.md)）：

- **价格框的程序填值**：补到官方的价格位数（`formatPriceForInput`，5 位有效数字，上限 `6/8 − szDecimals`）。官方「修改订单」弹窗的价格框用的是 `nDecimals = L3(价格, szDecimals, 品种)`。覆盖以下入口：
  - 桌面与手机下单面板的 Mid、Scale 起止价的 Mid，以及切到限价时的预填；
  - 点订单簿价格：`useBookPriceSelection` 现在接收市场的 asset id 与 `szDecimals`；
  - 限价平仓的 Mid。
- **TP/SL 换算价**：由百分比或盈亏金额换算的 TP/SL 价格，在下单表单与 TP/SL 弹窗中共用 `lib/trade/tpsl.ts`。
  - 原先按 `6 − szDecimals` 位四舍五入。例如 HYPE 显示 90.4029，比 5 位有效数字多一位，直到提交时才被 `formatPriceForOrder` 改成 90.403。
  - 现在换算时就四舍五入到 5 位有效数字，显示 90.403，与提交时一致，框里显示的就是订单将要带上的价格。切换成盈亏金额时也按这个价格计算：持仓 TP/SL 弹窗原先按未取整的 28243.17 算出 107.61，订单实际带上 28243，现在显示 107.66。
  - 换算价只取整一次，所以个别订单价与原先差一个最小价位：80 × 1.0726811 = 85.814488，原先先取 85.8145、提交时再取成 85.815，现在直接是 85.814（`tpsl.test.ts`）。
  - 官方这里向下取整（`P3(..., "floor")`），会显示 90.402。本终端沿用四舍五入：向下取整时，多头止盈价离开仓价不到一个最小价位就会被取成开仓价而被判为无效输入，四舍五入把这个范围缩小到半个价位。两者最多差一个最小价位（[数字格式](number-format-setting.md)「与官方终端的差异」）。
- **修改订单的起始值**（桌面行内编辑、手机弹窗）：数量保留 `szDecimals` 位，价格补到官方位数（`formatOpenOrderEditValue`）。修改计划按数值比较（`numericValuesEqual`），对账用 `decimalsEqual`，补零不会被当成改动。
- **已有 TP/SL 的预填**（持仓 TP/SL 弹窗的触发价与限价）：原先按 `6 − szDecimals` 位预填（HYPE 85.81 显示 85.8100），现在经 `formatPriceForInput`（85.810）。更新计划按数值比较，原样确认不算改动。
- **限价平仓失焦**：原先失焦时写回 `formatPriceForOrder` 的去零形式，会把 Mid 补的零去掉；现在只有取整改变了数值时才写回，并按官方位数补零，合法的输入保持原样。提交 hook 收到框里的值，`buildOrderPlan` 再规范成去零的订单价。
- **下单摘要与手机市价**：下单摘要的预估强平价和手机下单页的市价随 `formatPrice` 改用官方位数，拖动滑杆、行情在同一数量级内跳动时不再跳位数。
- **Max 填值**（兑换、Earn、金库、质押）：至少 2 位小数，按输入允许的位数向下取整，不截掉更多的精确位数（`formatDecimalFloor` 的 `minDecimals`）。输入只允许 0 或 1 位小数时按允许的位数，结果为零时仍是 `0`。金库在控制器里补零，`availableAmount` 仍是去零的校验值；Earn 提交前仍经 `toEarnProtocolAmount` 去零。

回归测试（2026-11-02）：

- `src/lib/tests/format.test.ts`：85.81 显示 `$85.810`，BTC 88140.123 显示 `$88,140`，447.934 显示 447.93；显式 `decimals` 与 `trimZeros: true` 保持去零形式；强平价 150000.5 显示 `$150,001`。
- `src/lib/tests/numbers.test.ts`：`getPriceDisplayDecimals` 的各数量级，`formatDecimalFloor` 补零（12.5 → 12.50）且不截掉 12.345678、只允许 0 位小数时保持整数；`formatPriceAtDisplayDecimals` 按取整后的价格定位数（99.9996 → 100.00）。
- `src/lib/tests/orders.test.ts`：`formatPriceForInput` 得 85.810、77560、现货 0.001235 与 170.00，`formatPriceForOrder` 对 170.00 仍得 170。
- 价格框填值：`price-input`、`mobile-trade-price-field`、`trade-form-scale-mid`、`trade-form-compact-fields`（Mid 得 55.950、102.50、1,234.6）；`tests/trade-panel-open-interest-cap.test.tsx` 与 `tests/mobile-trade-size-validation-a11y.test.tsx`（点 98.5 的订单簿价格得 98.500）。
- TP/SL：`tpsl.test.ts`（105 得 105.00、95 得 95.000，只取整一次得 85.814，跨过 100 得 100.00）、`tp-sl-section.test.tsx`、`position-tpsl-modal.test.tsx`（盈亏 107.66，已有 TP 预填 295.50 且原样确认不算改动）、`trade-form-tp-sl.test.tsx`。
- 限价平仓：`position-limit-close-modal.test.tsx`（Mid 的 100.50 失焦后不变）、`order-intent.test.ts`（100.50 下单为 100.5）。
- 订单簿点价：`book-price-selection.test.tsx`（98.5 写成 98.500 且只写一次，之后元数据变化不重放；元数据到达前的点击保持原文）。
- 修改订单：`open-order-modification.test.ts`（起始值 2.000、100.00 不算改动）、`mobile-order-modification.test.tsx`（170.00）、`desktop-orders-cancel-all.test.tsx`。
- Max：`earn-domain`、`earn-action-modal`（5,029.40 USDC，提交 5029.4）、`swap.test.ts`、`use-vault-action-controller.test.tsx`（10.10）、`staking-domain.test.ts`。
- 其他显示：`document-title.test.tsx`（61.120）、`command-menu.test.tsx`、`order-summary.test.tsx`、`mobile-orders-card.test.tsx`。
- 历史表格保留协议小数位（2026-11-03 起，见[数字格式规则 12](number-format-setting.md)）：`historical-order-price.test.tsx`（95001.5 显示为 `$95,001.5`）、`collateral-amount.test.ts`、`desktop-twap-tab.test.tsx` 与 `mobile-twap-card.test.tsx`（TWAP 均价显示 6 位或 5 位协议小数，成交价 374.5 不补零）。

## 手机下单摘要与滑点编辑（2026-11-04）

运营方在手机下单面板选中摘要块，提出六项：超额时继续显示清算价；空值颜色统一，再决定是否改用 `N/A`；预估滑点无值时的显示；统一清算价和金额的单位；去掉默认状态下 2.5% 的红色；滑点改用专用编辑面板。另外移除预估费用行。拿不准的做法按官方 [HYPE](https://app.hyperliquid.xyz/trade/HYPE) 的同一功能块处理。

**官方取证。** 2026-11-04 在 375×812 打开官方页面，未连接钱包，没有提交订单；同时读了生产包 `config-AY7r1vqO.js` 的下单摘要。结论如下：
- 手机摘要只有 Liquidation Price、Order Value、Margin Required，以及市价单的 Slippage 四行；费用行只在桌面显示。
- Order Value 与 Margin Required 写成两位小数加结算币（`84.20 USDC`），没有值时显示 `N/A`，白色、常规字重。
- 清算价是不带单位的价格（`R3`）：无法计算时为 `N/A`，没有账户数据时留空。
- 滑点整行是一条强调色链接 `Est: 0% / Max: 8.00%`：数量为 0 时预估为 `0%`，盘口缺失或深度不够时为 `N/A`。
- 点开滑点是独立的「Adjust Max Slippage」面板，有说明文字、两位小数的输入框和 Confirm；输入小于 0.01 时 Confirm 不可用。
- 全仓清算价（`c6`）先把账户的实时价值（权益减其他仓位的维持保证金）与新仓位的初始保证金 `名义价值 / min(杠杆, 档位最大杠杆)` 取大，再按档位求解。因此超过可下最大数量的草稿，甚至空账户，都有清算价。

**本终端的做法：**
- **全仓清算价。** 估算采用同一补足规则（`withInitialMarginTopUp`），去掉「超过最大数量就不估算」的限制，桌面与手机共用。补足适用于新仓位和同向加仓，扣除手续费后权益为负时也一样补足。空账户按 0 处理后再补足：标准账户价值为 0，或统一账户没有该结算币余额。数据就绪、快照新鲜等其余守卫不变；只减仓与反向订单仍不估算（2026-11-19 起改为估算，见文末一节）。所选杠杆高于新仓位名义价值所在档位的最高杠杆时（2026-11-19 起），全仓按官方 `q6` 的 `名义价值 / min(杠杆, 该档最高杠杆)` 补足后照常估算，不再显示 `N/A`；逐仓仍不估算。手续费仍从权益中扣除，补足后它不再影响结果。
- **手机普通订单的摘要**（市价、限价与条件单）：
  - 空值统一显示 `N/A`，颜色与数值相同；
  - Order Value 与 Margin Req. 写成两位小数加该市场的报价币（如 `84.20 USDC`），与可用余额行一致，HIP-3 市场显示其结算币；
  - 清算价不带 `$`，与持仓卡片一致；
  - 预估滑点在数量为 0 时显示 `0%`，有数量但无法估算时显示 `N/A`；
  - 最大滑点改用强调色；
  - 移除预估费用行。去掉这一行后，滑点成了摘要的最后一行，滑点按钮 44px 的触控区（伪元素）从行底向上展开，不再向下伸出内容区。若向下伸出，会撑高下单区的滚动高度，`mobile-trade-all-orders.pw.ts` 会报嵌套滚动（`nested scroll`）。
- **滑点编辑面板。** 桌面与手机点滑点，都打开新的「Adjust Max Slippage」面板（`max-slippage-modal.tsx`），不再打开整个设置弹窗。面板经 `LazyDialogHost` 懒加载，用户操作下单面板时预热。

**与官方的差异：**
- 最大滑点仍限制在 0.1%–5%，默认 2.5%（官方是 0–100%，默认 8%）。面板上显示允许范围。
- 本终端的市价平仓、全部平仓与反向也使用这个设置（官方平仓固定用 8%），所以面板说明按本终端的行为写。市价 TP/SL 与官方相同，为 10%。
- 数值保持原来的半粗字重。未连接钱包时清算价也显示 `N/A`（官方留空），让各行空值一致。
- Scale 与 TWAP 的摘要没有改，仍用 `$` 金额并保留费用行；桌面摘要的空值与单位也没有改。是否一并对齐，待运营方决定。

## 钱包会话解析中的下单按钮（2026-11-17）

已登录的钱包会话只是在重连或初始化时，`useWalletSession()` 给不出地址，下单按钮原先两端都显示「Connect Wallet」。现在 `getOrderActionStage` 多一个输入 `isSessionResolving`，为真时两端都落到已有的「余额加载中」阶段：保留动作名称（桌面「Place Buy Order」、手机「Buy」）并禁用，点击什么也不做。它排在全部阶段之前，所以解析中不会出现「Connect Wallet」「Enable Trading」或「Deposit」。

- 只改展示。`canExecuteOrder`、`handleApprove` 里对 `isConnected` 与地址的检查没有动；解析中这两个值本来就是假和空。
- 标志的定义、10 秒上限与「从未登录的浏览器不等待」见 [运行时约束](runtime-guardrails.md) §1；确认未连接时仍是可点击的「Connect Wallet」。
- 两端在同一个函数里取阶段，不各自判断。`deposit-order-cta.test.tsx` 用同一组输入比对两端的结果；`tests/trade-panel-session-resolving.test.tsx` 与 `tests/mobile-trade-session-resolving.test.tsx` 用真实的面板与真实的 `useWalletSession` 逐个会话阶段验证。
- 没有验证真实钱包与真机上的表现。

## 只减仓与附带 TP/SL 互斥、全仓跨档清算价（2026-11-19）

依据 [r10 下单计算审计的核对记录](work-memory/sessions/2026-11-19-order-math-audit-fixes.md)，两处按官方终端的做法改：

- **只减仓与附带 TP/SL 互斥。** 官方前端包（2026-09-21 本地取证 `official-config.js`）里，勾选 Reduce Only 会先把 `hyperliquid.tpsl_checked` 置为假，勾选 Take Profit / Stop Loss 会先把 `hyperliquid.reduce_only_checked` 置为假。此前本终端两项可以同时勾选：多仓 +2 时只减仓卖 1 并附带 TP，构建器发出买入方向的只减仓子单，父单成交后剩下的多仓无法被它减掉。现在共享草稿的 `setReduceOnly(true)` 关闭 TP/SL（并清掉 TP/SL 金额错误标记），`setTpSlEnabled(true)` 关闭只减仓，桌面与手机共用。剩余仓位的保护用持仓 TP/SL。不新增文案，表单、构建器与执行守卫没有另加拒绝路径：草稿里两者不会同时为真。回归：`order-entry-store.test.tsx`。
- **全仓跨档清算价。** 见上节「全仓清算价」的 2026-11-19 补充。回归：`prospective-liquidation.test.ts`（10 @ 100、20 倍、权益 70、档位 0→20x 与 800→10x，得 92.6316；名义在档内时仍按所选杠杆；逐仓仍为 `entry-leverage-exceeds-tier`）。

未做：浏览器与真机核对，真实下单。

## 部分减仓、反向与 Scale 订单数（2026-11-19）

运营方决定待定事项照官方终端执行。依据是 2026-11-19 的官方前端取证（第 3、4 项；静态读压缩代码，未在界面上触发），以及 2026-09-21 本地保存的官方包里同一组函数（`a8`、`nse`、`Zoe`、`q6`）。记录见 [r10 下单计算审计的核对记录](work-memory/sessions/2026-11-19-order-math-audit-fixes.md)。

- **部分减仓、反向与只减仓单的清算价。** 成交后的仓位 = 现有带符号仓位 + 带符号下单量；只减仓单的下单量截到 `min(|仓位|, 下单量)`，同方向（或无仓位）的只减仓单下单量为 0（官方 `nse`），所以只减仓永远不会翻转仓位。成交后仓位为 0 时清算价为空，摘要显示占位（手机 `N/A`）。全仓权益与其他仓位的维持保证金口径不变（现有仓位按执行价重估后，权益不因平仓而变化）；逐仓按平掉的比例释放保证金，剩余或反向新开的部分按所选杠杆加初始保证金（官方 `Zoe`；协议文档 Margining 页「Margin is proportionally removed as the position is closed」）。两端共用 `getProjectedPosition`，调用处不变。2026-11-20 起全仓权益只扣除会成交那部分数量的手续费（调用方传入的整笔草稿手续费 × 截量后的下单量 ÷ 草稿数量）：同方向只减仓单下单量为 0，不再扣手续费，清算价与不下单时相同。
- **没有照搬的部分。** 官方在逐仓也套用「补足到初始保证金」，并在逐仓杠杆超过档位时照常估算；取证把逐仓细节的把握标为「中」，这两点不改，逐仓仍按所选杠杆计初始保证金、杠杆超档仍为 `entry-leverage-exceeds-tier`。官方用订单簿模拟成交价作名义价值、用「标记价或更有利的限价」作参照价；本终端沿用 2026-11-04 起的单一参照价，未改。官方 N/A 时附带的说明文字是新文案，没有加。
- **Scale 订单数上限 100。** `SCALE_LEVELS_MAX` 从 20 改为 100，表单范围提示与校验文案用同一常量，不新增文案。协议文档的限速页只规定批量请求的权重为 `1 + floor(batch_length / 40)`，没有批量长度上限。在 Node 中实测（szDecimals 4、预热后）：100 档时 Max 搜索约 13 ms（20 档约 3 ms），金额模式封顶的最坏情况（走满 200 步）约 107 ms（20 档约 22 ms）；未在浏览器中测量。
- **Scale 每档数量各自向下取整：没有改。** 官方每档各自按 `szDecimals` 向下取整，发出的总数量可能小于数量框。本终端按最大余数分配，发出的总数量等于确认框显示的数量，这是确认面契约（`AGENTS.md`：确认框里的数量来自将要提交的同一个值）与 `reduce-only-submission.test.tsx`（只减仓 Scale 发出的数量等于显示的承诺）钉住的行为；试改后该测试、`order-slider-sdk-contract.test.tsx` 的 12 个 Scale 用例与双端面板的 Scale 保证金用例失败。改不改需要运营方决定。附带一点：每档向下取整会让保证金随总数量单调不减，能顺带修好上一节记下的 Scale Max 二分搜索低估（三档 20/70/120、偏斜 0.04、容量 19 时取整后得 59，与逐个枚举一致）。
- **最小名义额只查首末档：没有改。** 协议对每一笔订单都要求不少于 $10（Error responses 页：批量下单按单返回 `Order must have minimum value of $10.`）。精确值下各档名义额的最小值总在首档或末档，只在取整时中间档才可能更小；只查首末档会让这种情况下的中间一档被交易所拒绝。本终端继续逐档检查。
- **滑杆与 Max 换算的数量：没有差异。** 基础币模式按 `szDecimals` 向下取整（`formatSizeForInput`），金额模式换算也向下取整（`getSizeStringFromInput`），Max 为整手（`getMaxSize`、`getPerpEntryMaxSize`），与官方 `F3(…, 'floor')` 一致。

回归：`prospective-liquidation.test.ts`（全仓部分减仓 91.1392、反向 103.7037、只减仓截量与同方向只减仓、只减仓只按会成交的数量扣手续费、恰好平仓为空、逐仓按比例释放与反向）；`orders.test.ts`（100 档可用、101 档为 `invalid-levels`）。

未做：浏览器与真机核对，真实下单，生产构建与包体测量。

## 下单区稳定（2026-12-07，UI 审查批 2）

来源：2026-12-07 终端 UI/UX 审查的 C-R1、C-R2、A-R3、A-R4、#12，以及先探针的 A-R5、A-R6、C-R11。规则：

- **可用余额永不裁数字。** 手机与桌面的可用余额行都允许换行：放不下时先让持仓（桌面）或数值（手机）换到下一行并靠行尾对齐，数值与币种各自不折断；数值、币种所在的盒子不用 `truncate`、省略号或隐藏溢出。此前手机数值盒是 `justify-end` 加 `truncate`，溢出从起始侧被裁，320px 土耳其语 USDH 下 `123,456,789.12` 的 `123,` 整段被裁而 `scrollWidth === clientWidth`；桌面数值按钮被持仓挤到 33px 宽并以省略号结尾。普通余额不换行，手机首行到余额行的 93px 不变。
- **桌面动作按钮不因反馈行移动。** 桌面底部动作区贴底，所以全部反馈行（校验错误、启用交易失败、按钮禁用原因）都放在按钮上方，由字段区的空余高度吸收。默认几何下八种订单的空余高度至少 42.75px（Scale，1440px），一到两行反馈不移动按钮；空余用完后（输入法、极端缩放）按钮仍可能下移，这时面板内部滚动。此前禁用原因在按钮下方，出现时按钮上移 28px（1001px 实测 545 → 517）。
- **手机动作按钮（A-R4）未改。** 手机嵌入表单的高度等于内容高度，按钮紧跟摘要，按钮下方的禁用原因不移动按钮（320 / 375 / 390px 实测），但按钮上方的校验行（`role="alert"`）会把按钮和下方持仓推下去（见上一节的更正）。要让按钮不动，只能把这一行移到按钮下方或给它预留高度；前者改变 [未平仓量上限](open-interest-cap.md) 等文档写明的「手机在动作按钮上方」的位置，后者让默认表单常驻变高。待运营方决定。
- **TP/SL 收益单位进共享草稿。** 收益单位（`%` 或抵押资产）与正在输入的收益、它的中间态错误是否已显示，都存进下单草稿（`use-order-entry-store` 的 `tpReturnUnit` / `slReturnUnit` / `tpReturnDraft` / `slReturnDraft`），跨 1000/1001px 重挂载保留，草稿重挂后重新同步 `tpReturnInvalid`，所以无效收益在重挂后仍禁止提交。按市场与计价资产区分（与原来的组件 `key` 相同），换市场、提交成功后的重置、关掉 TP/SL（含勾选只减仓、切到条件单）都回到默认单位，与改动前一致。提交仍只读 `tpPrice` / `slPrice`。
- **桌面 Swap 入口不撑高余额行。** Swap 链接的 24px 点击高度改由 `::after` 提供，按钮本身不再 `min-h-6`；此前它出现时余额行从 17.5px 变成 24px，下方内容下移 6.5px。
- **TWAP 时长两个输入不被挤扁。** 两个时长框可以换行，每个输入至少 32px；西班牙语「Minutos」在 320px 下原来把分钟输入挤到 15.3px。英文在 320 / 375 / 390px 仍在同一行。
- **探针结论（只读）。** A-R5：手机市价单 TP 101、行情从 100 到 102 时出现「TP must be above entry」，止损框和下方内容下移 17.8px（375px）；桌面字段夹具与 TWAP 触发提示（手机用两条叠放的提示，桌面在该夹具里没有提示行）没有位移。A-R6：数量错误行让滑杆移动 24px 是上文写明的既有行为，未改；Swap 已修。C-R11：除 TWAP 外，Scale 在西班牙语 320px 下的四个框内标签被截断（「Precio inicial」63/50px 等），法语 1440px 的 TWAP、Scale、TP/SL 没有发现。A-R5 的手机 TP/SL 与 Scale 标签需要预留高度或改排法，待决定。

回归：`order-entry-stability-contract.test.ts`（源码契约：余额行无裁切类、桌面反馈行在按钮前、TP/SL 不用组件状态、Swap 与 TWAP 的类）、`trade-form-tp-sl.test.tsx` 与 `trade-form-tp-sl-remount-property.test.tsx`（重挂载与固定种子的随机序列）、浏览器 `order-entry-stability.pw.ts`（订单录入配置；逐字符检查余额，按钮在原因与错误出现前后的 top，TP/SL 跨断点，Swap 行高，TWAP 时长宽度）。几何只在 Chromium 上由 Playwright 协议输入读取，未在 WebKit、Firefox 或真机上验证。
