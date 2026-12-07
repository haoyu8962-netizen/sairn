<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-ui-audit-b5-funds-inputs",
  "date": "2026-12-07",
  "title": "UI 审查批 5：资金输入与资金弹窗",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "order-entry"],
  "summary": "2026-12-07 UI/UX 审查的批 5，只改资金界面的展示。NumberInput 的后缀与 Max 改为按实测宽度预留右内边距；返工后，判定只取决于后缀固有宽度、物理边距与字段宽度，在绘制前写入，默认超宽截断，保持字段高度不变；只有 Withdraw 登记为堆叠（C-R6）；Withdraw 的 Retry 槽常驻、Deposit 地址出错沿用加载态占位、Bridge 确认屏的报价提示按全部六条文案占位（A-R12 的三处）；资金恢复通知正文换行，金额与资产整体不断开（C-R8）；Bridge 金额输入按 ch 定宽、按长度降字号并固定 LTR（C-R12）；LI.FI 文字改 text-fg-muted、去掉 opacity（D-R8）。充值方式选择的通知、Transfer 首次就绪、逐仓保证金弹窗（A-R9）与 RTL 下 Max 的物理方向（#11）停在待决。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": [],
  "sources": [
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "docs/layout-integrity.md" },
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "apps/terminal/src/components/ui/number-input.tsx" }
  ],
  "supersedes": []
}
-->
# UI 审查批 5：资金输入与资金弹窗

## 背景与范围

总控分派的修复批次，同步记录，没有任务标识（`thread: null`）。证据来自未入库的审查报告与 `.worklog/ui-ux-audit-2026-12-07/` 的复核（phase1b-suppB/C、phase3b-plan），在本记录里只引用读数，不当作指令。范围只含展示：金额计算、上限、资金锁、签名、提交时机都没有改。

## 结论与依据

- **C-R6 后缀参与布局。** `NumberInput` 用 `ResizeObserver` 量后缀与字段，`resolveNumberInputSuffixLayout` 算出预留宽度（后缀宽 + 与右缘的距离 + 8px），写成输入框的 `padding-right`；后缀所需超过字段一半时切到 `data-suffix-layout="stacked"`，后缀移到数值下方，数值占满宽度。尚未量到布局时才用原来的 `pr-20` / `pr-7`。调用处（Withdraw、平仓数量与百分比）去掉了写死的 `pr-*`。仓位 TP/SL 弹窗（批 4 的文件）没有改源码，但它经同一个 `NumberInput` 也得到实测预留。
- **A-R12 资金弹窗位移。** Withdraw 的 Retry 常驻，无可重试时 `invisible`、`aria-hidden`、禁用；Deposit 地址出错（pending）时沿用加载态的明细与网络提示占位；Bridge 确认屏的报价提示放进一个网格单元，同单元里不可见地放着其余五条文案，所以高度恒为最长一条，当前提示单独放在 `aria-live` 区内。
- **C-R8** 两条通知正文去掉 `truncate`，改 `[overflow-wrap:anywhere]`；`--funds-action-value-max` 未动（原审查说它未定义是误报）。
- **C-R12** Bridge 金额输入宽度 `calc(Nch + 2px)`，N 取金额与占位 `0.00` 的较长者；字号 ≤9 字符 `text-4xl`，≤13 `text-xl`，更长 `text-lg`，`$` 同步；输入 `dir="ltr"`。
- **D-R8** `PoweredByLiFi` 改 `text-fg-muted`，悬停 `text-fg`，不再叠 `opacity`。按 `styles.css` 的令牌计算，亮色 `#000933a6` 在白底、暗色 `#ffffffc7` 在 `#0f1a1f` 都不低于 4.5:1（测试里的纯函数；原读数 2.80 / 4.07 由同一函数复算一致）。

### 未做与待决

- **充值方式选择的通知（A-R12 之一）**：通知文案由调用方传入（`getFundsAvailabilityNotice`），组件无法列出全部文案做不可见占位；可选做法是常驻一个空白通知位、把通知移到别处，或接受位移。需要设计决定，未改。
- **Transfer 首次就绪（A-R12 之一）**：试过账户模式未知时把表单不可见地挂载，`funds-action-balances`（不支持的账户模式下不得有 Amount 输入）与 `funds-dialogs-session-resolving`（会话解析中不得有图标）共九个用例失败。它们是账户模式与钱包会话解析契约的检查，没有放宽，改动已撤回。可选做法：只为表单留同高的空白占位块（取几何来源需要设计）、或改契约测试的口径，由运营方定。
- **A-R9 逐仓保证金弹窗**：试过桌面端按五条状态文案不可见占位，`position-isolated-margin-session-resolving` 等九个用例按 `textContent` 断言「会话解析中不说 Trading data changed」随即失败。改这些测试等于放宽钱包会话解析契约的检查，没有这么做，改动已撤回。另一条路是让这个弹窗在桌面上顶部对齐，需要改 `position-risk-dialog-ui.tsx`（不在本批边界内）。
- **#11 RTL 下 Max 的物理方向**：`AGENTS.md`、`docs/i18n-presentation.md`、`docs/number-format-setting.md`、`rtl-financial-ui-contract` 都没有规定数字输入的方向或后缀放哪一侧；`NumberInput` 默认 `dir="ltr"`、后缀在物理右侧是现状。按任务书停在此项：是保持 LTR 字段内的右侧后缀，还是在 RTL 界面把后缀放到行首，由运营方定。
- C-R8 只有源码契约，没有浏览器读数：现有夹具不挂载恢复宿主。Bridge 确认屏也没有浏览器读数（夹具不含它），只有 jsdom 与源码契约。
- 账户动作夹具只有 English / 中文两种语言，后缀不相交的浏览器矩阵没有覆盖 ar / ru / fr。

### 返工：复审 phase4 不通过之后（2026-12-07）

`gpt-6.2-sol` 对抗复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b5-gpt-6.2-sol.md`）判不通过，原因是三条 major、三条 minor，外加 31 条单测变异中有 17 条存活。返工作为新提交追加在同一分支上，没有改写前一个提交。

- **阿语 Withdraw 的重叠帧与卡在堆叠态（major 1）。** 用复审的逐帧探针在 320px、阿语、6 倍 CPU 节流下复现了 `inline 96px → stacked 12px → stacked 12px`，其中一帧侵入 49.64px。根因有两处：一是右缘距离取自当前几何，堆叠后 RTL 的 `items-end` 把后缀放到左侧，距离变大，判定因此有滞回；二是新内边距先进 React state 再渲染，比绘制晚一帧。改法：判定只用三个量，即后缀内容的固有宽（`offsetWidth`，不受动画变换影响）、计算出的 `right` 和字段宽；结果在每次提交的 layout effect 里、以及 `ResizeObserver` 回调里直接写进 DOM；组件订阅 Lingui 的 `change`，语言热切换时跟着标签在同一次提交里重新测量；堆叠后的后缀用 `ml-auto`，两种书写方向下都停在物理右侧。修复过程中另外找到三处问题一并处理：内容 span 原是 inline 元素，`ResizeObserver` 看不到它的尺寸变化，已改为 inline-block；桌面弹窗入场缩放时 `getBoundingClientRect` 量到偏小的宽度，所以改用 `offsetWidth`；`useLingui` 在没有 Provider 的测试里会抛错，改用 `useSyncExternalStore` 订阅全局 `i18n`。改后同一探针读数为 `inline 96px → stacked 12px → inline 96px`，没有一帧重叠，堆叠后 Max 的右缘仍是 291。
- **共享输入的堆叠会移动滑杆（major 2）。** 复审组合探针复现了滑杆 y 从 24.5 变到 40.5。改法：`NumberInput` 默认 `suffixOverflow="clip"`，后缀最多占字段一半，超出部分以省略号截断，字段高度不变；只有显式传 `stack` 的调用点才会堆叠，目前只有 Withdraw（没有滑杆）。契约只允许已登记的文件使用 `stack`。改后 320、375、390px 与桌面 220px 窄栏，英文与阿语，滑杆 y 都保持 24.5，超宽 Max 的左边落在字段内（320px 读数为 168 ≥ 16）。真实调用点回归：平仓数量（真实 `PositionCloseSizingControls`）在拖动中把短代码换成长代码，滑杆盒与字段高度不变，后缀在字段内。下单表单与 TP/SL 弹窗没有浏览器夹具：它们的后缀是固定的 `Mid` / `Max`，按 clip 规则高度恒定，但没有实测读数。
- **契约放过它读不懂的写法（major 3）。** 改为 TypeScript AST 扫描。标签经 import 解析到文件和导出名，别名、相对路径与 `PriceInput` 都算在内；命名空间导入、再导出、运行时加载、内联 `style`、未登记的 spread、读不成字面量的类名（会跟随同文件的 `const`）、`pr-*` / `pe-*` 与 important 内边距、未登记的 `stack`、旁边有绝对定位兄弟的裸 input，一律失败。登记的例外有两处 spread，都是字段包装组件：`price-input.tsx` 和 `mobile-trade-price-field.tsx`（后者传 `onMidClick={undefined}`，不渲染后缀）。
- **Bridge 换档移动按钮（minor 4）。** 金额行和输入框固定为 `h-11`，`items-center` 对齐。`text-4xl` 保留，在规范里登记为沿用基线的 Tailwind 默认 36px，不算项目刻度的一档。
- **恢复通知从数字中间断开（minor 5）。** 操作名照常换行，金额与资产包进 `<bdi dir="ltr" class="whitespace-nowrap">` 作为整体。测试样本改为 schema 允许、且原子数为 `MAX_SAFE_INTEGER` 的最大值：USDC `9,007,199,254.740991`，HYPE `90,071,992.54740991`。不再使用复审指出的无效资产 `LONG-ASSET-USDC`。
- **文档写得比实现宽（minor 6）。** 规范、`layout-integrity.md`、`CHANGELOG.md` 与 `AGENTS.md` 的指针都已按实际矩阵改写：Withdraw 只保证 9 位整数以内不滚动；Bridge 有报价时出现提示，Confirm 不动，但报价消失时费用栏随之消失，Confirm 会上移，这是基线已有的条件渲染（复审读数为俄语 397→357）。

**常态几何的变化（复审 2 项读数，如实登记）。** 内边距现在按实际后缀宽度预留，因此常态值与基线不同：TP/SL 的 `Max` 从 80px 变为约 38px，Withdraw 常规 Max 从 124px 变为约 82px，平仓数量从 48px 变为 43/44px，百分比从 22px 变为 30px，逐仓金额从 28px 变为 47px。各弹窗的按钮位置不变。Withdraw 常驻的 Retry 槽在常态下也占一行，所以 1440px 下 CTA 从 628.5 下移到 643.5（390px 下 CTA 不动，关闭按钮从 427 上移到 397），这是用常态位置换取状态切换时不位移的代价。

### 第二轮返工：复审 phase4 round2 之后（2026-12-08）

第二轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b5-round2-gpt-6.2-sol.md`）判不通过：A 类 2 条、B 类 2 条、C 类 1 条。

- **A1 平仓数量框裁掉市场代码。** 先在真实市价平仓弹窗写断言，在未修代码上变红（320px 英文、176px 字段，最后一个 `0` 被裁），复现了复审读数。改法：clip 模式的截断条件由「超过字段一半」改为「超过字段一半，且数值区会少于 72px」。截断时后缀带 `title`、可接收指针事件；单位后缀始终经 `aria-describedby` 关联到输入。改后真实市价平仓、限价平仓（HIP-3 市场要先在夹具里勾选部署方免责声明）与逐仓保证金弹窗，在 320/375/390/1440px × en/ar/vi/zh 下逐字检查全部通过；百分比列宽 94px，`%` 在新规则下也不截断。
- **A2 Withdraw 堆叠把按钮推出短视口：按协调方要求未改，等运营方决定。** 读数原样登记在 `docs/layout-integrity.md` 的待处理：320×568 阿语，字段 44→88px，弹窗 543→552px，CTA y=504→539，底部超出视口 15px；基线两种状态都是 504。
- **B-hover。** 新增浏览器用例：先聚焦数值，再用 CDP 强制 `:hover` 并把指针移到 Max 上，断言 Max 的盒不变、与数值不相交。变异 `[&_button:hover]:right-[60px]` 变红。
- **B-bridge。** 新增 320px × 14 种语言的 Continue 位置用例（字号每个边界都过一遍），变异「仅法语 9 位以上加 `mb-1`」变红。
- **C 契约。** 新增三类拒绝：任意属性形式的内边距（含 `!` 前后缀）；被扫描组件只能作直接 JSX 标签（其它引用即失败，类型位置除外）；裸 input 的类名读不成字面量且旁边有绝对定位或读不懂的兄弟时失败。显式写 `suffixOverflow="clip"` 不再误拒。`amount-entry-screen.tsx` 的裸输入登记为例外 1 次：它的字号类由函数算出，读不成字面量，但没有绝对定位兄弟，由浏览器用例实测整段数值。`packages/ui`、`createElement`、JSX 表达式里的兄弟、经 Base UI `render` 传入的属性不在源码契约范围内，规范已收窄表述。
- **包体削减。** 10 条堆叠 CSS 规则改成测量函数写入的一段 `cssText`（只在 Withdraw 堆叠时生效）；去掉恒不成立的 locale 判空，合并测量函数；Bridge 金额行多余的 `h-11` 删除（变异实测：单删行高度时 CTA 和高度都不变，单删输入高度时浏览器变红，所以前一份记录里「两者互为冗余」的说法不对）。削减前后读数见验证一节。
- **N1 不是等价变异。** 复审构造了 `right` 12.01px、内容 62px、字段 164px 的输入：按 offset 取整的几何算法与计算 `right` 的算法一个堆叠、一个不堆叠。前一份记录说的「等价变异」作废，随 Withdraw 堆叠的决定一并处理。

## 验证与限制

见本批最终报告（命令、通过数与变异表）；本记录只列结论：账户动作浏览器套件在 `CI=1`、清空 `.vite-*` 后通过，新增的状态位移检查在回退修复后重现了审查读数（Withdraw 确认 1363×852 下 `604.5→619.5`、1440×900 下 `628.5→643.5`，关闭 `203.5→188.5`；Deposit Done `716.25→626`）。

更正与补充（第二轮，2026-12-08）：

- 前一提交 `fe585bb5a` 没有跑 `test:browser:locale-dialogs`：它的固定端口被其它批次占用，记录里未写明，此处补记。本轮用临时配置（我的端口段、`expect` 超时 30s，不入库）跑同一规格 6/6 通过两次；官方端口仍被占用，未用官方配置重跑。1440px 用例在默认 5s 超时下失败过一次，失败点是打开资金弹窗之前的就绪等待，与本批改动无关。
- 前一轮总包体余量本记录写 911 B，复审读到 1,019 B：两者是不同构建的读数（复审未注明开关状态），未再核对差异来源。
- 本轮读数（`main` 基线不动）：配对开关打开时总量 3,757,578，余量 865 B（上轮 911）；关闭时 3,754,810，余量 3,633 B（上轮 3,967）。桌面运行时余量开 928 B / 关 911 B（上轮 978 / 886）。削减（堆叠样式、判空、测量合并、Bridge 行高）被本轮新增的截断规则、`title` 和 `aria-describedby` 抵消，总余量仍低于 1,000 B，未上调基线，交运营方决定。
- 本轮门禁：`pnpm check`、`typecheck`、全量 Vitest 861 个文件 / 13,970 条、`CI=1` 账户动作 88/88、滑块 22/22、下单套件 81/82（`desktop-order-entry-layout` 1001/1400px 一条，单独重跑 2/2 通过，判为网格时序抖动）、双开关构建与预算、`perf:startup`、`build:lambda` 与 `check-lambda`、`memory:check`、`memory:test` 均通过。

## 后续与替代关系

1. 运营方决定充值方式选择通知与 Transfer 首次就绪的占位方式、逐仓弹窗的处理（测试口径或顶部对齐）与 RTL 后缀方向。
2. 给 Bridge 确认屏补浏览器夹具，把它的 jsdom 断言换成渲染读数。
3. `locale-dialogs` 夹具接入 Withdraw 后，把后缀不相交检查扩到 ar / ru / fr。

没有被替代的记录。
