<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-ui-audit-b2-order-form-stability",
  "date": "2026-12-07",
  "title": "UI 审查批 2：下单表单稳定与截断",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "修复 C-R1（手机余额从起始侧被裁）、C-R2（桌面余额被持仓挤成省略号）、A-R3（桌面禁用原因让按钮上移 28px）、#12（TP/SL 收益单位与草稿跨 1000/1001px 丢失）、A-R6 的 Swap 撑高余额行与 C-R11 的 TWAP 分钟输入被挤到 15.3px；A-R4（手机校验行把按钮下推 56px）因修法要改边界外文档写明的位置而停下待决，A-R5 手机 TP/SL 提示（+17.8px）与 Scale 西语标签截断已复现未改。几何只有 Chromium 协议输入读数。",
  "thread": null,
  "baseCommit": "35cb02cbd8aaca44ff22d46b3b3552255a29dc3d",
  "commits": ["44651dfea", "5018fbf99", "24075fc1e", "56da251a6", "28cf6c8a6", "e7b7f4d4b", "ef2e4cd5b"],
  "sources": [
    { "path": "docs/order-entry-surface-parity.md" },
    { "path": "docs/layout-integrity.md" },
    { "path": "apps/terminal/tests/browser/order-entry-stability.pw.ts" },
    { "path": "apps/terminal/src/lib/tests/order-entry-stability-contract.test.ts" },
    { "path": "apps/terminal/src/lib/tests/trade-form-tp-sl-remount-property.test.tsx" },
    { "path": "apps/terminal/src/stores/use-order-entry-store.ts" }
  ],
  "supersedes": []
}
-->
# UI 审查批 2：下单表单稳定与截断

## 背景与范围

2026-12-07 终端 UI/UX 审查（未入库的审查报告与 `.worklog/ui-ux-audit-2026-12-07/` 下的复核、规划）把下单表单的问题分成「直接修」五项（C-R1、C-R2、A-R3、A-R4、#12）与「先探针」三项（A-R5、A-R6、C-R11）。本批在独立工作树里做，基线 `35cb02cbd`，分支 `fix/ui-audit-b2-order-form-stability`。文件边界由总控划定：只改下单字段、可用余额、CTA 反馈行、TP/SL 与 TWAP 组件和下单草稿 store，不碰摘要组件、全局样式、`format.ts`、执行守卫、签名和最大数量计算。同步记录。

## 结论与依据

| 条目 | 状态 | 根因 | 改法 |
| --- | --- | --- | --- |
| C-R1 手机余额 | 已修复 | 数值盒 `justify-end` + `truncate`，溢出从起始侧被裁，`scrollWidth === clientWidth` | 行改 `flex-wrap`，数值盒 `ms-auto`、可换行，数值与币种各自 `whitespace-nowrap`，去掉 `truncate` |
| C-R2 桌面余额 | 已修复 | 余额按钮 `min-w-0 truncate`，持仓 `shrink-0` 挤占 | 行与余额组都可换行，持仓 `ms-auto` 换到下一行靠行尾，按钮去掉截断 |
| A-R3 桌面 CTA | 已修复 | 底部动作区贴底，按钮下方的禁用原因出现时把按钮顶上去 28px（实测 545 → 517） | 禁用原因移到按钮上方，与校验、授权错误同在上方，由字段区空余吸收 |
| A-R4 手机 CTA | 停在此项 | 手机嵌入表单高度等于内容高度，按钮紧跟摘要；按钮上方的 `role="alert"` 校验行出现时按钮下移（三行价格步长提示 494 → 550，+56px，320 / 375 / 390px） | 只能把校验行移到按钮下方或预留高度。前者与 `docs/open-interest-cap.md`（边界外）及本文档写明的「手机在动作按钮上方」冲突，后者让默认表单常驻变高，待运营方决定。按钮下方的禁用原因不移动按钮（已有测试钉住） |
| #12 TP/SL 单位 | 已修复 | 单位与收益草稿是组件内 `useState`，断点切换时两棵终端树互换、组件重挂 | 移入 `use-order-entry-store`（`tpReturnUnit` 等），按市场与计价资产的键区分，关 TP/SL、提交后重置、换市场回到默认单位，与改动前一致 |
| A-R5 行情扫过触发价 | 停在此项（已复现） | 手机市价单 TP 101、行情 100 → 102，出现「TP must be above entry」，止损框与下方内容下移 17.8px（375px）；桌面字段夹具与 TWAP 触发提示无位移 | 需要给 TP/SL 错误预留高度或改放到收益标签行，属排版取舍，未改 |
| A-R6 数量错误与 Swap | Swap 已修复；数量错误未改 | Swap 按钮 `min-h-6` 让余额行从 17.5px 变 24px（+6.5px）；数量错误行移动滑杆 24px 是本文档已写明的既有行为 | Swap 的 24px 点击高度改由 `::after` 提供 |
| C-R11 窄栏单位 | TWAP 已修复；Scale 停在此项 | 西语「Minutos」让 320px 分钟输入只剩 15.3px；Scale 四个框内标签在西语 320px 被截断（63/50px 等）；法语 1440px 无发现 | TWAP 时长框可换行、输入至少 32px；Scale 标签需改排法，未改 |

依据与读数来自本批的浏览器探针（`order-entry-stability.pw.ts` 与临时探针，Chromium headless，Playwright 协议输入，脚本切换夹具状态）。官方终端的可用余额行是普通换行（`phase2-official-terminal.md` 第 3 节），与本批的换行方向一致。

## 验证与限制

见本批最终报告与提交说明中的七重质量门读数。几何只在 Chromium 上读取；WebKit、Firefox、真机与物理输入都没有验证。夹具的余额、行情价和存款可用性是脚本注入，绕过了真实的余额与最大数量计算（这些计算本批未改）。阿拉伯语桌面网格在夹具里整体落在视口外（react-grid-layout 在 RTL 下的夹具表现），所以阿拉伯语桌面余额改在 242px 字段列里验证，未在真实网格里读。

## 复审后返工（2026-12-07）

同日 gpt-6.2-sol 对抗复审判定不通过（报告在 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b2-gpt-6.2-sol.md`，未入库），在同一分支追加提交：

- **滑杆手势期间余额行移动（major，本批引入）**：已修。余额行换行后，拖动中余额变化会让滑杆下移（复审读数 15 / 29 / 16.5px）。桌面在 `trade-form-fields` 用包住余额行的 `trade-available-row-hold`、手机在 `mobile-trade-view` 给 `MobileTradeAvailableView` 传 `ref` 与 `style`，在 `onInteractionChange(true/false)` 时量取并冻结高度（隐藏超出部分），与数量错误行同一做法；手势生命周期与取消路径未改。浏览器断言三种场景下按住期间滑杆与数量框坐标不变。
- **默认网格 Scale 的空余（major）**：停在此项。各订单类型的空余表写进专题文档；长余额加持仓时 Scale 只剩 26.25px（1440px，9 位余额；复审 15 位土语 9.75px），一行反馈就会内部滚动。文档删掉了「至少 42.75px」「一到两行不移」的表述。
- **窄栏 Swap 撑高（minor）**：已修。在非 USDC 抵押的建设者市场，没有 Swap 时放一个同宽的隐藏占位。
- **TP/SL 草稿生命周期扩大（minor）**：已修。只保留响应式重挂载的延续；换计价资产（`claimTpSlReturnContext`）、切到不能带 TP/SL 的订单类型、关 TP/SL、只减仓都按改动前丢弃。
- **源码契约读不懂就放过（minor）**：重写为 TypeScript 语法树契约，只接受登记的写法，模块解析到文件后比较；浏览器逐字符检查增加纵轴、内边距盒、不透明度与遮挡，并断言反馈行到按钮的渲染间距。
- 夹具的桌面网格挂上产品的 `desktop-terminal-grid`，阿拉伯语整网格回归恢复；`parity` 文档第 58 行的旧句改到「历史说明」。
- 新增浏览器用例：在断点往返后提交，比较输入框、确认弹窗与提交桩捕获的 TP/SL 价格。

## 第二轮复审后返工（2026-12-07）

第二轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b2-round2-gpt-6.2-sol.md`，未入库）仍不通过，原因是默认网格 Scale 的内部滚动（已停下，由总控提请运营方决定，本轮未动）。其余三条：

- **TP/SL 草稿跨同市场的页面重挂载恢复**：已修。草稿改由交易页面持有：`TradeTerminalContent` 卸载时调用新的 `releaseTpSlReturnDrafts`，所以离开交易路由、目录错误分支替换页面后回来，即使市场相同也回到默认单位；同一次页面挂载内桌面树与手机树之间仍延续。这是 `trade-terminal-page.tsx` 里一行 `useEffect`（超出原文件边界，已单列报告）。`trade-terminal-page-boot.test.tsx` 用真实页面钉住三种情况。
- **源码契约放过未知样式**：未登记的展开属性直接失败；同文件里被调用的组件一并检查；颜色函数只能返回单个 `text-` 颜色；去绘制类（`text-transparent`、`clip-path`、`mask`）进入拒绝表；三条反馈行的内容绑定、Swap 两个分支的条件、占位的布尔 `aria-hidden`、桌面冻结 `style` 都按原文核对。浏览器逐字符检查补上颜色 alpha、`clip-path`、`clip`、`mask`。
- **冻结断言漏掉按下那一帧**：改为比较按下前与按下后首次取样（第三轮更正：断言读的是按下之后 Playwright 的第一次读取，不保证是浏览器的第一帧；内联高度等于按下前量到的高度、`overflow: hidden`），并新增 7 条结束路径矩阵（`pointercancel`、窗口失焦、Esc、窗口尺寸变化、文档隐藏、禁用、跨断点卸载），每条结束后断言内联高度与 `overflow` 已清空。
- 新增手机提交用例：断点往返后比较手机输入框、确认弹窗与提交桩捕获的 TP/SL 价格。

## 第三轮复审后返工（2026-12-07）

第三轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b2-round3-gpt-6.2-sol.md`，未入库）仍不通过。默认网格 Scale 仍待运营方决定，本轮未动；本轮没有改产品文件。

- **同市场工作区卸载再回来保留 TP/SL 草稿**：保留这一行为并写成规则。专题文档的去留表列出六种操作改动前后的去留；「同一次页面挂载内、同一市场，工作区因目录或行情暂时未就绪而卸载再回来时保留」偏离改动前（组件内状态会丢），理由写在表下。页面测试用可区分的四个槽位（止损单位为抵押资产、止盈收益 `100.0`、止损收益 `0.` 且已显示中间态错误）在卸载前后比较。
- **断点测试驱动真实媒体查询**：`trade-terminal-page-boot.test.tsx` 的断点用例改用真实 `useIsMobile` 与可触发的 `matchMedia` 替身，断言旧的桌面树已脱离文档、手机树已挂载，两侧四个槽位都在。
- **取消路径矩阵**：七条路径在手机 375px 与桌面 211px 俄语列各跑一遍（14 条），手势中注入会换行的余额，断言旧控件的 `data-gesture-end` 原因（跨断点实际报 `cancel:window-resize`）、内联高度与 `overflow` 清除、余额行回到换行后的自然高度。拖动用例在按下之后、移动之前加一次取样。
- **逐字符检查**：加上非 `none` 的 `filter` 与 `content-visibility: hidden`；颜色 alpha 能读 `rgb()`、`transparent` 与带 `/ alpha` 的现代颜色函数，读不出的直接失败。两个 0.5 阈值分别判断、不相乘，依据写在 `docs/layout-integrity.md`。没有截图比较。
- **源码契约**：同文件的箭头组件一并检查；颜色函数逐分支读取，每个返回值恰好一个颜色类，读不懂的分支失败；Swap 占位先断言 `disabled` 存在；余额文字槽位拒绝任意值的字号、字体与任意属性（`[-webkit-text-fill-color:…]`）；登记的展开属性核对节点与次数。「读不懂即失败」只限登记的位置；其他文件的包装组件与样式表规则登记为契约不覆盖，由浏览器逐字符检查兜底（见下）。
- **包体余量**：`trade-terminal-page` 的预算余量在第二轮从 814 字节降到 759 字节（一行 `useEffect`）。按 `docs/agent-handbook.md` 的发布预检规则，报警线是总量余量不足 1,000 字节或其他单项不足 200 字节；759 是单项余量，不在报警线内。本记录此前没有写过「低于 1000 的报警线」，无需更正。
- **Chrome 158 下的 `trade-panel-layout.pw.ts:239`**：复审在 Chrome 158 渠道复现了失败，基线上同样失败，与本批无关；本轮没有在 Chrome 渠道重跑，只跑了 Playwright 自带的 Chromium。

变异复核（每次变异后恢复，并核对产品文件与提交前一致）：

| 变异 | 结果 | 拦截位置 |
| --- | --- | --- |
| `disabled-removed`（Swap 占位去掉 `disabled`） | 拦截 | 契约「Swap entry」：`disabled is present` |
| `arrow-wrapper`（同文件箭头组件包 `truncate`） | 拦截 | 契约余额槽位：`truncate` |
| `font0px` / `font0length`（`text-[0px]` / `text-[length:0]`） | 拦截 | 契约余额槽位 |
| `text-fill`（`[-webkit-text-fill-color:transparent]`） | 拦截 | 契约余额槽位 |
| `nested-color-return`（嵌套分支返回 `text-transparent`） | 拦截 | 契约颜色函数：不是恰好一个颜色类 |
| `multi-color-token`（返回 `text-error text-transparent`） | 拦截 | 契约颜色函数：不是恰好一个颜色类；带 `as` 的另一种写法按读不懂失败 |
| `partial-release`（页面卸载只清三个槽位） | 拦截 | 页面测试「page unmounts」「catalog error branch」 |
| `import-wrapper`（其他文件的裁切包装） | 契约不覆盖（已登记） | 浏览器逐字符检查（1440px en 桌面面板，`clipped by span…`，拦截） |
| `css-ellipsis`（样式表给余额按钮加省略号） | 契约不覆盖（已登记） | 浏览器逐字符检查（同上，`clipped by button…`，拦截） |
| `css-filter`（样式表给余额行加 `filter: opacity(0)`） | 契约不覆盖（已登记） | 浏览器逐字符检查（同上，`masked by filter opacity(0)`，拦截） |
| `desktop-cancel`（桌面取消时不释放高度） | 页面与契约不覆盖 | 浏览器取消矩阵桌面六条失败（跨断点那条因旧树卸载、本就不受影响）；本轮发现桌面拖动用例量的是内层行，未释放时照样通过，已补「松手后清除内联高度与 `overflow`、外层盒子变高」，补后拦截 |
| `breakpoint-release`（TP/SL 组件卸载就释放草稿） | 页面测试不覆盖（页面测试不挂真实 TP/SL 组件） | 浏览器「TP/SL return unit … across the 1000/1001px breakpoint」：单位 `$` 变回 `%`，拦截 |

第三轮返工提交（`56da251a6`）的门禁读数：`pnpm check`、`pnpm typecheck` 通过；三组相关 Vitest 46 个文件 864 条通过；全量 `pnpm --filter @sairn/terminal test --maxWorkers=4` 为 13,937 过、1 跳过、1 失败，失败的是 `vite-development-cache.test.ts`，沙箱里绑不了 5173 端口（`listen EPERM`），在沙箱外单独重跑 1/1 通过（第四轮复审在它的工作树里单跑也是 1/1）；订单录入 Playwright 整套 157/157、共享配置 `trade-panel-layout.pw.ts` 8/8、`test:browser:slider` 22/22。生产构建、Lambda、CSP 与包体测量本轮未运行：没有改产品文件，产物与上一轮相同。

## 第四轮复审后返工（2026-12-07）

第四轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b2-round4-gpt-6.2-sol.md`，未入库）判定需小修后通过。本轮只改测试、文档与 `AGENTS.md`，没有改产品文件；Scale 仍待决定。

- **取消用例漏掉「还没松手」**：同树的六条取消路径（禁用那条只断言内联样式已清空：禁用期间夹具显示零余额，换行高度在重新启用后再断言）在发送 `mouse.up()`、恢复资金状态之前，先断言原来那个盒子仍在文档里、内联 `height` 与 `overflow` 已清空、并已撑到换行后的高度。
- **真实工作区的卸载清理**：页面测试在 TP/SL 生命周期用例里挂真实的 `MainWorkspace`（只替换其中的面板、网格与数据依赖），在断点往返和同市场暂离就绪两条路径上断言真实工作区确实卸载过、四个槽位都还在。
- **文档**：`AGENTS.md` 那句改为指向专题文档的去留表；去留表补成完整的一张，加上原本就保留的不卸载路径（同路由同参数导航、语言或主题热切换、legal 状态、钱包会话解析中）与首次加载，「清空」只限表中列出的操作。
- **源码契约**：颜色函数按解析后的导出名核对，返回值必须在登记的颜色类白名单里，每条路径都必须有 `return`；余额槽位里未登记的 JSX 成员元素直接失败。
- **逐字符检查**：只跳过登记的 Swap 占位，`aria-hidden` 的金额照样检查；含金额的行至少要有一个数字真正被检查过。中性滤镜（`filter: opacity(1)`）也会被报，写明是有意的保守拒绝。

变异复核（每次变异后恢复，并核对产品文件与提交前一致）：

| 变异 | 结果 | 拦截位置 |
| --- | --- | --- |
| `workspace-release`（真实 `MainWorkspace` 卸载时释放草稿） | 拦截 | 页面测试两条：断点往返、同市场暂离就绪（`the phone tree sees the drafts` 读到四项 `null`） |
| `named-size-color`（负值返回 `text-sm`） | 拦截 | 契约：不是登记的颜色类 |
| `color-fallthrough`（一条路径没有 `return`） | 拦截 | 契约：有路径没有 `return` |
| `wrong-export-alias`（导出名绑定到另一个函数） | 拦截 | 契约：导出的不是同名函数声明 |
| `member-wrapper`（同文件 `<lane.Wrapper>` 包裁切） | 拦截 | 契约：未登记的 JSX 成员元素 |
| `cancel-until-pointerup`（取消后等下一次 `pointerup` 才解冻，保留单个调用） | 拦截（源码契约 33/33 仍绿，属契约不覆盖） | 浏览器取消矩阵 12 条失败：两端的 pointercancel、失焦、Escape、窗口尺寸、页面隐藏、禁用都在「松手前同一个盒子已解冻」那一步读到 `15px / hidden`（手机）或 `34px / hidden`（桌面）；跨断点两条不受影响（旧树整体卸载） |
| `hidden-mirror`（金额加 `aria-hidden` 并隐藏绘制，样式表规则） | 拦截 | 浏览器阿语 320px 双主题：`is hidden`、`is painted at opacity 0`（`aria-hidden` 不再整棵跳过）。「至少一个数字被检查」是兜底，本轮没有只靠它才能拦下的变异 |

本轮门禁（第四轮返工，提交前在最终代码上运行）：`pnpm check`、`pnpm typecheck` 通过；`order-entry-stability-contract.test.ts` 与 `trade-terminal-page-boot.test.tsx` 33/33；三组相关 Vitest 46 个文件 864 条；`memory:check`、`memory:test` 12/12；订单录入 Playwright 整套 157/157；`test:browser:slider` 22/22。全量 Vitest、生产构建、Lambda、CSP 与包体测量未运行：只改了测试、文档与 `AGENTS.md`，没有改产品文件。

## 第五轮复审后返工（2026-12-07）

第五轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b2-round5-gpt-6.2-sol.md`，未入库）判定需小修后通过。本轮只改测试、夹具与文档，没有改产品文件。

更正（追加，不改原句）：
- 第四轮变异表里 `cancel-until-pointerup` 的「源码契约 33/33」是契约 6 条加页面测试 27 条的合计。
- 第三、四轮门禁里「产物与上一轮相同」没有产物比较支撑（默认构建会把提交 SHA 与时间写进产物）。准确的说法是：产品源码未改，产物门禁（生产构建、Lambda、CSP、包体）未重跑。

本轮改动：
- **取消后的取样时刻**：同树的取消路径不再用 `expect.poll` 等「已解冻」，改为在旧控件报出结束原因后的第二个动画帧单次读取并断言；另加一条取消后一帧就松开指针的用例，松手后第二帧单次读取。
- **禁用路径的几何**：夹具加 `setMaxTradeSize`，新增「保留长余额、只把最大数量置 0」的禁用用例，在松手前断言换行高度。
- **真实路由换市场**：页面测试在真实路由从 BTC 换到 `xyz:CXMT` 前播种四个槽位，断言换过去后全空；回到 BTC 再认领原上下文，仍是默认值。
- **TP/SL 断点往返的浏览器规格**：每次跨断点先等旧树的单位控件脱离文档、目标树的控件出现且不是旧节点，再断言单位与收益。
- **源码契约**：`cn` 与颜色函数按「解析后的文件 + 原始导出名」核对，以别名导入另一个导出会失败。
- **登记**：`digit-decoy` 写进 `docs/layout-integrity.md` 的不覆盖边界。

变异复核（每次变异后恢复，并核对产品文件与提交前一致）：

| 变异 | 结果 | 拦截位置 |
| --- | --- | --- |
| `market-reset-preserve`（`resetFormForMarket` 保留四个槽位与上下文） | 拦截 | 页面测试「route-driven market change」：换到新市场后四槽不空 |
| `market-roundtrip`（换市场时清空，回到原市场时恢复暂存的四槽） | 拦截 | 同一页面测试的第二个断言：回到 BTC 认领原上下文后四槽不空 |
| `wrong-import-alias`（以本地名 `getValueColorClass` 导入 `getMarketCloseValueColorClass`） | 拦截 | 契约：读不懂的 class 表达式 `getValueColorClass(positionSize)` |
| `cancel-timer`（取消后延迟 500ms 解冻，正常松手照常） | 拦截（契约不覆盖） | 浏览器 16 条失败：两端七条同树取消路径都在「结束原因出现后两帧内、松手前」那次单次读取失败，两端的短间隔松手用例在松手后第二帧读到仍被固定；两条跨断点与三条正常拖动不受影响（变异只延迟取消） |
| `disabled-height-cap`（手机余额按钮禁用时限高 15px，样式表规则） | 拦截（契约不覆盖） | 浏览器「disabled-max-zero（手机）」：松手前两帧内的盒高期望大于 20px，读到 15px；切断资金的「disabled」那条拦不住（零余额不换行），这正是新增用例的原因 |
| `breakpoint-release`（真实 TP/SL 组件卸载时释放草稿） | 拦截 | 浏览器 TP/SL 断点往返：先等旧控件脱离、目标树控件出现后再断言，期望 `$`，读到 `%` |

本轮门禁（第五轮返工，提交前在最终代码上运行）：`pnpm check`、`pnpm typecheck` 通过；`order-entry-stability-contract.test.ts` 与 `trade-terminal-page-boot.test.tsx` 合计 34/34（契约 6、页面 28）；三组相关 Vitest 46 个文件 864 条；`memory:check`、`memory:test` 12/12；`git diff --check` 通过；订单录入 Playwright 整套首跑 161/161（本轮新增 4 条：两端各一条「最大数量置 0」的禁用用例与一条短间隔松手用例）；`test:browser:slider` 22/22。全量 Vitest、生产构建、Lambda、CSP 与包体测量未运行：产品源码未改，本轮不要求。

## 第六轮复审后返工（2026-12-07）

第六轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b2-round6-gpt-6.2-sol.md`，未入库）判定需小修后通过。本轮只改测试与文档，没有改产品文件。

更正：第五轮写下的取消后读取时刻（从结束原因出现起算的两帧窗口）比规格实际证明的严。规格实际做的是：触发取消的跨进程调用返回后进入页面，等到结束原因出现（实测此时已写入）再过两个动画帧单次读取；复审从原因写入的那一帧计数，取样落在第 3–5 帧。规格的断言名与注释已同步；第五轮节里的原句保留不改，以本更正为准。

本轮改动：
- **取样时刻（选 (a)，按事实收窄文档）**：专题文档写明上面的取样方式与读数：100ms、500ms 延时全部变红，50ms 本轮 15/16（复审 16/16），三帧延时多数变红，一帧延时测不出。
- **禁用路径的几何**：`disabled-max-zero` 两端在松手前读到的盒高，与同一用例重新启用后量到的自然换行高度相差不超过 0.5px，并对禁用状态的那一行做逐字符检查。
- **换市场的触发源**：页面测试先只换路由（选中行情仍是旧市场）断言四槽已空，再让选中行情追上，回到 BTC 同样分两步。路由与选中行情是注入的，不是真实路由器。
- **同名局部声明**：源码契约在文件里出现与受保护导入同名的声明时失败；调用点符号绑定仍不核对，登记在 `docs/layout-integrity.md`。

变异复核（每次变异后恢复，并核对产品文件与提交前一致）：

| 变异 | 结果 | 拦截位置 |
| --- | --- | --- |
| `route-from-selection`（reset 标识只取选中市场） | 拦截 | 页面测试：只换路由后四槽不空 |
| `market-reset-preserve` | 拦截 | 同上（第一个断言） |
| `market-roundtrip` | 拦截 | 页面测试：只把路由换回 BTC 后四槽不空 |
| `color-shadow`（函数内同名函数返回 `text-transparent`） | 拦截 | 契约：`getValueColorClass is declared again … shadowing its import` |
| `wrong-import-alias` | 拦截 | 契约：读不懂的 class 表达式 |
| `disabled-cap24`（禁用余额限高 24px 并隐藏溢出，样式表规则） | 拦截（契约不覆盖） | 浏览器 `disabled-max-zero` 两端：手机逐字符检查报禁用行字符被裁，桌面盒高 24px 不到期望（大于 39px） |
| `cancel-500` / `cancel-100` / `cancel-50` | 拦截（500、100 各 16 红；50 为 15 红） | 同树七条 × 两端在松手前那次单次读取失败，短间隔松手用例在松手后那次读取失败；`cancel-50` 下桌面短间隔松手一条通过（第六轮复审读到 16 红）；两条跨断点不受影响 |

本轮门禁（第六轮返工，提交前在最终代码上运行）：`pnpm check`、`pnpm typecheck` 通过；`order-entry-stability-contract.test.ts` 与 `trade-terminal-page-boot.test.tsx` 合计 34/34（契约 6、页面 28）；三组相关 Vitest 46 个文件 864 条；`memory:check`、`memory:test` 12/12；`git diff --check` 通过；取消与 `disabled-max-zero` 等 18 条（`--grep "releases the"`、`CI=1 --workers=2`）分 5 轮单独运行，每轮 18/18；订单录入 Playwright 整套 161/161；`test:browser:slider` 22/22。全量 Vitest、生产构建、Lambda、CSP 与包体测量未运行：产品源码未改，本轮不要求。

## 第七轮收口核验后返工（2026-12-07）

第七轮核验（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b2-round7-gpt-6.2-sol.md`，未入库）判定需小修后通过。本轮只改测试与文档，没有改产品文件。

更正（追加）：
- 上一轮（`ef2e4cd5b`）把第五轮节里的取样说明与变异表两行原地改写了，违反追加更正的规则；本轮已把这三行还原为 `e7b7f4d4b` 时的原句。取样时刻以第六轮节的更正为准：规格在跨进程调用触发取消、看到结束原因后，再过两个动画帧单次读取，实测落在原因写入后的第 3–5 帧。
- 第五轮节里写的「真实路由从 BTC 换到 `xyz:CXMT`」不准确：页面测试的路由与选中行情是注入的输入（`useExchangeScope`、`useSelectedMarket` 的替身），不是真实路由器。
- 规格注释把 50ms 延时的读数写成了「全部变红」；实际三次读数里两次 16 红、一次 15 红，注释已改为观测事实。

本轮改动：上一轮在回程前再次播种，遮住了「中途未编辑的往返」。新增页面测试：在 BTC 播种后只换路由到 `xyz:CXMT`（断言四槽空）、选中行情追上（仍空）、不再播种、只把路由换回 BTC（断言默认值）、选中行情追上并认领原上下文（仍是默认值）。原来「回程前再播种」的用例保留。

| 变异 | 结果 | 拦截位置 |
| --- | --- | --- |
| `roundtrip-if-empty`（离开时暂存四槽，回来时仅当两个收益草稿都为空才恢复） | 拦截 | 新用例：只换路由回到 BTC 后四槽不是默认值（原用例仍绿，正是这次补的缺口） |
| `market-roundtrip` / `market-reset-preserve` / `route-from-selection` | 拦截 | 两条换市场页面测试都失败 |

本轮门禁（提交前在最终代码上运行）：`pnpm check`、`pnpm typecheck` 通过；`order-entry-stability-contract.test.ts` 与 `trade-terminal-page-boot.test.tsx` 合计 35/35（契约 6、页面 29）；`memory:check`、`memory:test` 12/12；`git diff --check` 通过；浏览器只跑了取消那组（`--grep "releases the"`）18/18，确认注释改动没有语法问题。三组相关 Vitest、订单录入整套、滑杆、全量 Vitest、生产构建、Lambda、CSP 未运行：本轮只改了一条页面用例、一句规格注释与文档，产品源码未改。

## 后续与替代关系

- A-R4：决定手机校验行的位置（移到按钮下方并同步 `docs/open-interest-cap.md`，或预留一行高度）。
- A-R5：手机 TP/SL 方向错误行的排法。
- C-R11：Scale 框内标签在西语 320px 的截断。
- Scale 在长余额组合下的空余（见专题文档空余表）。
- 先查：`docs/order-entry-surface-parity.md`「下单区稳定」、`apps/terminal/tests/browser/order-entry-stability.pw.ts`。
