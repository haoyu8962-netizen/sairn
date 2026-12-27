# 手机持仓列表：一行式卡片头部、工具栏与排序（规格）

状态：已实施（提交 `1458a1695` 及其后的审查修复；2026-12-04 起草，2026-12-05 按第 1 节末尾的实测修订并实施；分支 `feat/mobile-positions-one-row`，基于 `main` `0a235de8b`）。一行排法的阈值是 `--container-position-card-one-row: 310px`（卡片边框内的宽度，`apps/terminal/src/styles.css`）。验证结果、实施中的决定与没有测到的部分见任务记录 [`docs/work-memory/sessions/2026-12-05-mobile-positions-one-row.md`](work-memory/sessions/2026-12-05-mobile-positions-one-row.md)。

范围：手机布局（`MOBILE_MEDIA_QUERY`，1000px 及以下）的持仓列表，即交易页账户区的 Positions 页签，以及复用同一组卡片的资产组合页。不含桌面持仓表，不含持仓卡片展开后的详情与底部操作，不含其它账户页签的列表内容。

## 1. 来由

运营方 2026-12-04 把我们的手机持仓列表与官方终端并排对比（两边都约 800px 宽），要求按对比结论修改，并在布局 demo（`.worklog/mobile-positions-layout-demo.html`，未入库）与随后的提问里逐项选定了方案。下表每一行都是运营方的选择，不是代理的建议：

| 项 | 运营方的选择 | 原话或选项 |
| --- | --- | --- |
| 卡片头部 | 一行三列：Market、Size、PNL | 「卡片头部『C 始终一行』」 |
| 列内放不下时 | 列内折行，数字不折断、不截断，卡片可以变高 | 「列内折行」 |
| 卡片太窄、一行放不下时 | 退回两行（盈亏在第二行，即改动前的排法） | 2026-12-05「窄屏退回两行」 |
| 分享图标 | 紧跟在 PNL 数值后面 | 「分享图标『跟在 PNL 后』」 |
| 展开箭头 | 向下 | 「展开箭头『向下』」 |
| 工具栏 | 展开/收起改成图标按钮，Close all 单独靠右 | 「工具栏『C 展开改图标、平仓单独靠右』」 |
| 排序 | 图标入口；排序项为盈亏金额、回报率、仓位价值、市场名 | 「排序『图标入口』」；多选了四项 |
| Size 的单位 | 变淡并小一号 | 「变淡并小一号」 |
| 市场图标 | 不加 | 「不加」 |

代理当时建议的是「宽时一行、窄时两行」和「单位只变淡」，运营方起初没有采用。

**2026-12-05 修订。** 实现子代理按原 C3 停下并报告：一行三列在 320px 下放不下。它的读数（Chromium，英文，临时脚本，未复测；每列不可折断的最小宽度加 16px 箭头，不含列间距）：资产组合页 320px 的头部内容宽 230px，而 SMALL2000 要 253.7px、FARTCOIN 要 253.2px、ETH 要 245.3px；交易页 320px 内容宽 262px，加上两个 8px 列间距后 SMALL2000 与 FARTCOIN 溢出；375 与 390px 在两个页面都放得下，最少余 31.3px。运营方据此选了「窄屏退回两行」。

## 2. 必须先知道的历史

盈亏现在占第二行，是 2026-12 专门修出来的（`docs/layout-integrity.md`「手机持仓卡片的盈亏原来挤在表头第三栏」一段）：盈亏放在第三栏时，数值区在 390px 下只有 64.7px、320px 下只有 37.1px，而单个金额要 69.9–91.6px，所以每个非零盈亏都从数字中间换行。这次回到一行三列，不能把那个缺陷带回来。第 4 节的约束 C1–C3 就是为此写的。

## 3. 设计

### 3.1 卡片头部（`mobile-position-card.tsx`）

- 头部有两种排法，按**卡片自身的宽度**切换（容器查询，不按视口，也不按页面）：
  - **一行**：卡片够宽时，Market、Size、PNL 三列加最右的展开箭头在同一行。
  - **两行**：卡片不够宽时，Market 与 Size 在第一行，PNL 跨两列在第二行，箭头跨两行垂直居中，即改动前的排法。
- 切换的阈值是一个卡片宽度，写成一个具名常量，只此一处。它由实测决定：夹具里每一张卡、每一种界面语言，在阈值及以上的任何宽度都满足 C1 和 C2。结果必须是：375 与 390px 下交易页和资产组合页都是一行，320px 下两个页面都是两行。
- 两种排法用同一份 DOM，只改各列在可换行弹性行里的基准与增长（2026-12-07 起，见 C12；原先是网格位置）；不渲染两份内容，不用 JavaScript 量宽度。折叠态与展开态的排法相同。
- 下面各列的写法两种排法通用。
- **Market 列**：左侧多空色条保留；市场名、DEX 标签、`Long 4x` / `Short 4x` 三段各自不折断，放不下时整段换到下一行。不加币种图标。
- **Size 列**：数字与单位分成两段。数字保持现在的样式；单位用更小一号的字号（`text-3xs`）和次要文字色，字重降一档。两段各自不折断，放不下时单位换到数字下一行。数字与单位仍在同一个从左到右的隔离段内（`bdi dir="ltr"`），辅助技术读到的仍是完整的 `5.66 HYPE`。
- **PNL 列**：金额与回报率（带括号）各自不折断；放得下时在同一行，放不下时回报率换到金额下一行，与金额行内起点对齐。分享按钮紧跟在数值块后面，垂直居中。
- **列宽**：PNL 列不得窄于它最长的不可折断片段加分享图标；Market 与 Size 两列分剩下的宽度并允许折行。具体写法（2026-12-07 起为 `flex-wrap` 弹性行，见 C12）由实现决定，以第 4 节的约束和第 6 节的浏览器检查为准。
- **分享按钮**：可见图标大小不变；命中区域仍不小于 44×44px，用伪元素扩出来，不再用一个 44px 的实体盒子占列宽。命中区域可以盖在整卡展开按钮上面，但不得盖住同一张卡的市场名按钮。保留 `data-position-pnl-share`、禁用态与原因描述。
- 保留 `data-position-pnl`、`data-position-roe`、`data-account-card`、整卡展开按钮与市场名按钮的现有行为和无障碍名称。

### 3.2 展开箭头（`mobile-disclosure-header.tsx`）

- 折叠时箭头向下，展开时向上（旋转 180°）。不再用「向右、展开后转 90°」。
- 这个组件被五处使用：持仓、当前委托、成交历史、委托历史、资金费的手机卡片。**五处一起改**，保持一致；这是代理按一致性做的决定，运营方只在持仓上选了向下。
- 向下的箭头不随书写方向翻转，去掉折叠态的 RTL 镜像。动画时长、缓动与 `motion-reduce` 不变。

### 3.3 工具栏（`mobile-position-actions.tsx`、`mobile-positions-tab.tsx`）

第二行的外框不变（`h-9`、底部分隔线、`px-3.5`，见 `.claude/rules/style-ui-guide.md` 的 Account tab second row）。从行内起点到结束依次是：排序入口、Direction、Margin（这三个在可横向滚动的条里），然后是靠行内结束侧的展开/收起图标按钮与 Close all。

- **展开/收起**：改成只有图标的按钮。无障碍名称仍是 `Expand all` / `Collapse all`（按是否全部展开切换），用 `aria-label`；`aria-pressed` 不用。保留 `data-testid="toggle-position-details"`、空列表时禁用、44px 命中区域。图标用 `@phosphor-icons/react`，展开与收起各一个。
- **Close all**：文字仍是静态的 `Close all`（`docs/confirmation-surfaces.md`：列表按钮的名称不随状态变化）。外观改成描边的小按钮，高度与筛选 chip 相同，危险色文字与描边，与展开/收起图标按钮之间留出不小于 12px 的间距。保留 `data-testid="mobile-close-all-positions"`、禁用条件、`aria-describedby` 的原因描述、44px 命中区域。行为一点不改：它仍然针对该账户全部未筛选的持仓（`docs/trading-toolbar-redesign.md`），筛选和排序都不影响它。
  - **2026-12-25 修订（运营方决定）**：手机账户区的按钮不再画描边。Close all 改为无边框的危险色文字，与 Orders 的 Cancel all 相同；筛选 chip 与排序入口改为浅底（`bg-fill-weak`），打开菜单或非默认排序时为 `bg-fill-press`。高度、间距、命中区域与行为不变。规则见 `.claude/rules/style-ui-guide.md` 的 Account tab second row。
- 其它页签用的 `mobile-bulk-disclosure-actions.tsx`（文字的 Expand all / Collapse all）不改：那里没有相邻的交易操作。

### 3.4 排序

- **入口**：筛选条最前面的图标按钮，样式与 Direction、Margin 的 chip 一致，只有图标。无障碍名称说明当前排序，例如 `Sort positions: Default`、`Sort positions: PNL, high to low`。非默认排序时入口要有可见的选中状态（与筛选 chip 选中时的做法一致）。
- **菜单**：用筛选 chip 现在用的同一种下拉（`@sairn/ui` 的 `Dropdown`，表内筛选一档，见 `.claude/rules/style-ui-guide.md` 的 Menu popups）。两组单选：
  - 排序项：`Default`、`PNL`、`ROE`、`Position value`、`Market`。
  - 顺序：`High to low`、`Low to high`。选 `Default` 时这一组禁用。选中 `Market` 时两个顺序的文案是 `A to Z`、`Z to A`。
- **默认**：`Default`，即现在的顺序（数据来源的顺序），一个字节都不变。选中一个新的排序项时，顺序取该项的初始值：`PNL`、`ROE`、`Position value` 为从高到低，`Market` 为 A 到 Z。
- **比较**：写在 `apps/terminal/src/domain/trade/position-toolbar.ts`，不写在组件里。
  - `PNL` 用 `unrealizedPnl`，`ROE` 用 `returnOnEquity`，`Position value` 用 `positionValue`，都是协议给的十进制字符串，用 `Big.cmp` 比较，不转成 `number`。
  - `Market` 用卡片上显示的市场名（与卡片同一个来源），不区分大小写，按码位比较；不构造 `Intl.Collator`（`AGENTS.md` 的 Number and date formatting contract）。
  - 排序稳定：相等时保持数据来源的顺序。取不到值或解析失败的持仓排在最后，两个方向都是。
  - HIP-3 持仓的盈亏与仓位价值以各自的抵押品计价。不同抵押品之间**按数值直接比较，不做换算**；这是已知的限制，写进文档。
- **状态**：和方向、保证金筛选放在一起（`use-mobile-position-filters.ts`，由 `useMobilePositionsDisclosureStates` 按「网络:地址」持有）。生命周期与筛选相同：切换页签、在行情页与交易页之间切换都保留；换地址、换网络或断开连接时在子组件渲染前重置为 `Default`。不持久化到存储。
- **作用范围**：只改变卡片的渲染顺序。不影响筛选结果、Positions 页签上的数量、展开状态（按持仓的键保存，不按位置）、Close all 的对象、焦点（排序后焦点留在排序入口上）。未连接、等待首快照、错误、过期时入口与其它筛选一样禁用。
- 桌面持仓表不加排序，不在本次范围内。

## 4. 约束

**C1 数字不折断、不截断。** 在交易页与资产组合页，320、375、390px 三个宽度、每一种界面语言下：金额、回报率、Size 的数字、Size 的单位、市场名、DEX 标签、方向与杠杆，每一段都完整显示，不从中间换行，不出现省略号，不被任何祖先裁掉。

**C2 不重叠。** 三列的内容互不重叠，也不与展开箭头重叠；分享按钮的可见图标不压在任何文字上。分享按钮的命中区域不盖住同一张卡的市场名按钮。

**C3 用最长的数据验收。** 以 `account-tables` 夹具里最长的数据为准（ETH：`+$1,371,742.43` 与 `(+1,894.7%)`；市场名最宽的 SMALL2000 与 FARTCOIN）。一行排法只在阈值以上出现；两行排法里金额与回报率必须在同一行（改动前已有的保证，不能丢）。如果找不到一个阈值同时让 375px 的两个页面在每种语言下都是一行且满足 C1、C2，**停下来报告**读数、语言和卡在哪一列，不要缩小字号，不要改成截断，不要自行把 375px 也改成两行。

**C4 字号。** 不新增小于 `text-3xs`（10px）的文字，不新增 `text-[Npx]`、`rounded-[Npx]` 这类任意值；改到的文件里顺手去掉的任意值要同步下调 `design-token-ratchet.test.ts` 的基线。

**C5 触控。** 每个可点的控件命中区域不小于 44×44px，并有按压反馈（`TOUCH_PRESS_CLASS` 或 `TOUCH_PRESS_FADE_CLASS`，`.claude/rules/style-ui-guide.md` 的 Touch feedback）。

**C6 被动数据展示。** 不新增任何加载、过期、不可用、原始错误的文字、警告图标或状态色（`docs/mobile-data-presentation.md`）。新加的排序入口和图标按钮在该文档登记的那些状态下只是禁用。新的播报、警告色或状态措辞一律不加；如果实现中觉得需要，停下来报告。

**C7 不改行为。** 不改任何签名、下单、平仓、筛选、会话、数据新鲜度的判断；不改 `usePositionDialogActions`、Close all 的提交路径、分享弹窗。钱包会话解析中（`useWalletSession().isResolving`）时工具栏的现有表现不变。

**C8 翻译。** 所有新文案用 Lingui 写在渲染路径上（`docs/i18n-presentation.md`），英文源文案里不写带千分位的数字。每一种界面语言的目录（实施时为英文源目录加 13 种译文）都要补齐译文，`catalog-completeness-contract` 必须通过。无障碍名称里的当前排序不拼接已翻译的片段：每种排序项与顺序的组合是一条完整的消息（实现时由占位符改为整句，译者能按语序翻译）。

**C9 RTL。** 用逻辑属性（`ps-*`、`pe-*`、`ms-*`、`text-start`）；数值段保持各自的从左到右隔离。回报率换行后与金额在行内起点对齐，两种书写方向都是。

**C10 代码约定。** 组件里不写计算与注释，不嵌套三元，不手写 `useMemo` / `useCallback`，数字与日期只从 `useNumberFormat()` 取（`.claude/rules/code-style.md`、`AGENTS.md`）。

**C12 长数据不越界（2026-12-07 修订）。** 阈值只按卡片宽度决定排法，而 C3 的夹具数据不是最长的数据：九位数的数量与盈亏（`123,456,789.5`、`-123,456,789.12 USDT0`）加最宽的市场名时，一行三列的最小内容宽超过 375 与 390px 的卡片，盈亏、分享按钮和展开箭头被挤出卡外（2026-12-07 审查实测：`scrollWidth=449`，两个图标的中心命中为空）。修订后头部是可换行的弹性行（`flex-wrap`），每列从零基准分配宽度且不窄于自己的最小内容宽（`min-w-min basis-0 grow`，盈亏列一行排法时 `grow-[1.25]`），所以一行放不下时盈亏整列换到下一行（数量列也可能再换一行），这就是第 1 节「一行放不下时退回两行」按内容生效；阈值以下仍强制两行（盈亏 `basis-full`）。展开箭头脱离流式布局，绝对定位在卡片行内结束侧、垂直居中，占用预留的行内结束内边距（两行 `pe-10`，一行 `pe-9.5`，等于原来 16px 箭头列加间距），不会被挤出也不会挤压最后一列。C1、C2 不变：各段仍不折断，长数据下换行的是整列，不是数字。夹具数据在 320、375、390 与 340 宽下的排法与改动前相同。代价：长数据退回两行时盈亏列没有 `ps-2.5`，比两行排法的盈亏起点靠前 10px。浏览器检查见 `account-tables.pw.ts` 的长数据用例（`?positions=long`）。

**C13 紧凑卡片（2026-12-25 修订，运营方决定）。** 覆盖 §3.1 与上面各条里与之不同的地方：
- **不显示列标题。** `Market`、`Size`、`PNL (ROE %)` 只留给读屏软件（`sr-only`）。每列固定两行：市场名 / DEX 标签与方向杠杆；数量 / 单位（`text-3xs`，见 C4；`text-2xs` 会让最长数据在 340px 宽时折行）；盈亏金额 / 回报率。回报率不再带括号，`title` 仍是带括号的完整写法。一行三列的卡片高 56px（改前 72–75px，宽屏 56 或 74px）；某一行放不下时仍整段换行，卡片变高。
- **阈值以下仍是两行排法**，盈亏在第二行，金额与回报率同一行；行距改为 14px，让分享按钮的命中区不碰到市场名按钮。320px 下卡片高 87px（改前 97–115px）。
- **分享按钮的 44×44px 命中区不再以图标为中心**，而是向金额一侧伸展，在箭头前结束。改前在 375–430px 宽时它盖住箭头 16px 里的 7px，点箭头可能打开分享。
- **卡片没有外框**，整张卡（收起与展开）用同一个浅底 `bg-fill-weak`；所有手机账户卡片一致（`mobile-account-card.ts`）。
- **展开内容**：阈值及以上时开仓价、标记价、强平价三项一行，其余四项每行两项，不再有单独一行的 Funding；阈值以下仍是每行两项。顺序、文案与操作不变，操作行上下留白减小，按钮命中区仍为 44px。390px 宽时展开高度从 328px 降到 245px。
- 代价：列的含义要靠内容辨认（单位、正负号、颜色与百分号）。

**C11 不动的东西。** 桌面持仓表、持仓卡片展开后的内容、其它页签的工具栏、`@sairn/ui` 的基础组件、任何 `docs/adr/` 里已有的决定。

## 5. 要同步的文档与契约

- `docs/layout-integrity.md`：改写「手机持仓卡片的盈亏」一段，说明又回到一行三列、这次靠什么保证数字不折断，以及新的实测数值区宽度（交易页与资产组合页，320 / 375 / 390）。
- `docs/mobile-data-presentation.md`：「手机仓位工具栏只有方向筛选、保证金筛选与展开/收起」一条加上排序及其状态的生命周期；「移动持仓工具栏保留独立的『全部平仓』入口与单一展开/收起切换」一条写明展开/收起现在是图标按钮、名称不变。
- `.claude/rules/style-ui-guide.md`：Account tab second row 写明持仓工具栏的排序入口、图标按钮与 Close all 的外观；Touch feedback 里关于折叠卡片头部的描述如受影响一并更新。
- `apps/terminal/tests/browser/account-tables.pw.ts` 的手机盈亏检查：先断言每个宽度用的是哪种排法（320px 两行，375 与 390px 一行，交易页与资产组合页都查）；两行排法保留「金额与回报率在同一行」，一行排法的规则是「各自不折断；回报率与金额同一行，或紧接在金额下一行并与它在行内起点对齐」，其余条件（在卡片与裁剪祖先之内、各在自己的从左到右隔离段、每张卡各有一个标记、ETH 卡显示最长的一对）保留。分享按钮一条改为「可见图标不压在数值上」。新增 Size 两段与市场三段不折断的检查。
- `CHANGELOG.md` 的 Unreleased。
- 任务记录：`docs/work-memory/sessions/` 新建一份，按 `docs/work-memory/README.md`。
- 本规格的状态行。

## 6. 验收

单元与契约（`pnpm --dir apps/terminal exec vitest run`）：

- 新增：排序比较的用例（四个排序项、两个方向、相等时稳定、缺值排最后、`Default` 原样返回、大数与负数用字符串比较不丢精度）；排序状态随身份变化重置；排序后展开状态跟着持仓走；Close all 的对象与禁用条件不受排序影响；排序入口与图标按钮的无障碍名称、禁用态、44px 命中区域。
- 要改的现有用例，改之前先读懂它在保护什么，不能只为了变绿而删断言：`mobile-disclosure-header.test.tsx`、`mobile-g1b-card-fixes.test.tsx`（箭头方向与 RTL）、`mobile-position-filter-row.test.tsx`（工具栏外框的类名字符串必须仍然成立）、`mobile-position-card-presentation.test.tsx`、`mobile-positions-tab-fixes.test.tsx`、`mobile-positions-readiness.test.tsx`、`mobile-disclosure-set.test.tsx`、`account-tab-subrow-contract.test.ts`、`touch-press-feedback-contract.test.ts`、`mobile-data-presentation-contract.test.ts` 及其 registry、`design-token-ratchet.test.ts`、`catalog-completeness-contract.test.ts`。
- `AGENTS.md` 的 Verification 里这几组全部通过：Mobile data presentation、Desktop trading layout and order entry、Confirmation surfaces、Runtime translation contract；另跑全量 `pnpm --filter @sairn/terminal test --maxWorkers=4`。
- `pnpm --filter @sairn/terminal typecheck`、改动文件的 `biome check`、`pnpm i18n:extract` 后目录无未翻译项。

浏览器（真实组件的夹具，Chromium，脚本输入；结果如实标注输入方式）：

- `pnpm --dir apps/terminal test:browser:account-tables`：按第 5 节改后的规则，在 320、375、390px、每种语言下通过。
- `pnpm --dir apps/terminal test:browser:locale-dialogs`：它在英文下按按钮下标找持仓卡片上的控件再用于其它语言，头部结构变了之后必须仍然通过。
- `tests/browser/position-close-all.pw.ts` 所在的套件通过。
- 资产组合页的卡片比交易页窄一层 `px-4`，现有套件只渲染交易页的账户视图：夹具加资产组合页的视图，三个宽度都进套件。

变异（逐个执行并还原，每个都必须让至少一条用例失败）：把阈值调低到 320px 的卡片也排成一行；把阈值调高到 375px 的卡片排成两行；PNL 列允许收缩到内容以下；去掉金额或回报率的不折断；分享按钮改回 44px 实体盒子；箭头改回向右；排序比较改用 `Number`；缺值不排最后；身份变化不重置排序；Close all 的对象改为筛选后的集合。

没有做到的、没有测到的（真机、WebKit、Firefox、RTL 下的人工查看）写进任务记录的「验证与限制」，不写成做过。

## 7. 不做的事

不提交之外的任何对外动作：不推送、不开 PR、不发布。不读取或打印 `.env*`。不为了通过检查去改契约测试里与本次无关的断言。
