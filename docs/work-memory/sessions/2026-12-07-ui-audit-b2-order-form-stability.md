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
  "commits": ["44651dfea", "5018fbf99"],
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
- **冻结断言漏掉按下那一帧**：改为比较按下前与按下后第一帧（内联高度等于按下前量到的高度、`overflow: hidden`），并新增 7 条结束路径矩阵（`pointercancel`、窗口失焦、Esc、窗口尺寸变化、文档隐藏、禁用、跨断点卸载），每条结束后断言内联高度与 `overflow` 已清空。
- 新增手机提交用例：断点往返后比较手机输入框、确认弹窗与提交桩捕获的 TP/SL 价格。

## 后续与替代关系

- A-R4：决定手机校验行的位置（移到按钮下方并同步 `docs/open-interest-cap.md`，或预留一行高度）。
- A-R5：手机 TP/SL 方向错误行的排法。
- C-R11：Scale 框内标签在西语 320px 的截断。
- Scale 在长余额组合下的空余（见专题文档空余表）。
- 先查：`docs/order-entry-surface-parity.md`「下单区稳定」、`apps/terminal/tests/browser/order-entry-stability.pw.ts`。
