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

- **A1 平仓数量框裁掉市场代码。** 先在真实市价平仓弹窗写断言，在未修代码上变红（320px 英文、176px 字段，最后一个 `0` 被裁），复现了复审读数。改法：clip 模式的截断条件由「超过字段一半」改为「超过字段一半，且数值区会少于 72px」。截断时后缀带 `title`、可接收指针事件；单位后缀始终经 `aria-describedby` 关联到输入。改后真实市价平仓、限价平仓（HIP-3 市场要先在夹具里勾选部署方免责声明）与逐仓保证金弹窗，在 320/375/390/1440px × en/ar/vi/zh 下逐字检查全部通过；百分比列宽 94px，`%` 在新规则下也不截断。更正（第三轮）：这一轮的规格没有固定浏览器时钟，限价平仓的 `Mid` 过不了 10 秒新鲜度门限、不渲染，所以它只读到 `SMALL2000` 与 `%`；「`Mid` 也在同一用例里断言完整」不成立，第三轮固定时钟后才真正覆盖。
- **A2 Withdraw 堆叠把按钮推出短视口：按协调方要求未改，等运营方决定。** 读数登记在 `docs/layout-integrity.md` 的待处理（第三轮用写明口径的探针重测，见下）。
- **B-hover。** 新增浏览器用例：先聚焦数值，再用 CDP 强制 `:hover` 并把指针移到 Max 上，断言 Max 的盒不变、与数值不相交。变异 `[&_button:hover]:right-[60px]` 变红。
- **B-bridge。** 新增 320px × 14 种语言的 Continue 位置用例（字号每个边界都过一遍），变异「仅法语 9 位以上加 `mb-1`」变红。
- **C 契约。** 新增三类拒绝：任意属性形式的内边距（含 `!` 前后缀）；被扫描组件只能作直接 JSX 标签（其它引用即失败，类型位置除外）；裸 input 的类名读不成字面量且旁边有绝对定位或读不懂的兄弟时失败。显式写 `suffixOverflow="clip"` 不再误拒。`amount-entry-screen.tsx` 的裸输入登记为例外 1 次：它的字号类由函数算出，读不成字面量，但没有绝对定位兄弟，由浏览器用例实测整段数值。`packages/ui`、`createElement`、JSX 表达式里的兄弟、经 Base UI `render` 传入的属性不在源码契约范围内，规范已收窄表述。
- **包体削减。** 10 条堆叠 CSS 规则改成测量函数写入的一段 `cssText`（只在 Withdraw 堆叠时生效）；去掉恒不成立的 locale 判空，合并测量函数；Bridge 金额行多余的 `h-11` 删除（变异实测：单删行高度时 CTA 和高度都不变，单删输入高度时浏览器变红，所以前一份记录里「两者互为冗余」的说法不对）。削减前后读数见验证一节。
- **N1 不是等价变异。** 复审构造了 `right` 12.01px、内容 62px、字段 164px 的输入：按 offset 取整的几何算法与计算 `right` 的算法一个堆叠、一个不堆叠。前一份记录说的「等价变异」作废，随 Withdraw 堆叠的决定一并处理。

## 验证与限制

见本批最终报告（命令、通过数与变异表）；本记录只列结论：账户动作浏览器套件在 `CI=1`、清空 `.vite-*` 后通过，新增的状态位移检查在回退修复后重现了审查读数（Withdraw 确认 1363×852 下 `604.5→619.5`、1440×900 下 `628.5→643.5`，关闭 `203.5→188.5`；Deposit Done `716.25→626`）。

更正与补充（第二轮，2026-12-08）：

- 前一提交 `fe585bb5a` 没有跑 `test:browser:locale-dialogs`：它的固定端口被其它批次占用，记录里未写明，此处补记。本轮用临时配置（我的端口段、`expect` 超时 30s，不入库）跑同一规格 6/6 通过两次；官方端口仍被占用，未用官方配置重跑。1440px 用例在默认 5s 超时下失败过一次，失败点是打开资金弹窗之前的就绪等待，与本批改动无关。
- 前一轮总包体余量本记录写 911 B，复审读到 1,019 B：两者是不同构建的读数，未再核对差异来源。
- 本轮读数（`main` 基线不动）：配对开关打开时总量 3,757,578，余量 865 B（上轮 911）；关闭时 3,754,810，余量 3,633 B（上轮 3,967）。桌面运行时余量开 928 B / 关 911 B（上轮 978 / 886）。削减（堆叠样式、判空、测量合并、Bridge 行高）被本轮新增的截断规则、`title` 和 `aria-describedby` 抵消；基线未上调。
- 本轮门禁：`pnpm check`、`typecheck`、全量 Vitest 861 个文件 / 13,970 条、`CI=1` 账户动作 88/88、滑块 22/22、下单套件 81/82（`desktop-order-entry-layout` 1001/1400px 一条，单独重跑 2/2 通过，判为网格时序抖动）、双开关构建与预算、`perf:startup`、`build:lambda` 与 `check-lambda`、`memory:check`、`memory:test` 均通过。

### 第三轮返工：复审 phase4 round3 之后（2026-12-08）

第三轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b5-round3-gpt-6.2-sol.md`）判「需小修后通过」：A 类 1 条、B 类 3 条、C 类 2 条。Withdraw 的堆叠逻辑仍未改。

- **A 截断单位挡住点击聚焦。** 截断时后缀为了让 `title` 可达而接收指针事件，复审依次点短单位、截断单位、恢复短单位，聚焦结果 `true / false / true`。改法：单位后缀（不含 Max/Mid 按钮）在 `mousedown` 时阻止默认并聚焦输入框，后缀本身不成为可聚焦控件，`title` 与 `aria-describedby` 保留。新增浏览器用例（真实平仓数量组件，320px，英文与阿语）三次点击都要聚焦，去掉转发的变异下读到 `[true, false, true]` 变红；jsdom 单测同时断言截断与否都能聚焦、Max 按钮不转发。触控设备上截断全文没有可见途径（`title` 只在桌面悬停出现，读屏经 `aria-describedby`），作为已知限制写进指南。
- **B1 `Mid` 没被真正测到。** `locale-dialogs.pw.ts` 的平仓规格固定夹具时钟（`account-tables-clock`），先断言每个弹窗应出现的后缀（市价平仓 `SMALL2000`、`%`；限价平仓再加当前语言的 `Mid`；逐仓保证金金额页 `USDC`、目标杠杆页 `×`），再逐字比较，最后把价格改成 `1`、失焦后点 `Mid`，要求价格被换成数值。失焦这一步是必要的：直接清空再点 `Mid`，失焦显示的错误文字会把按钮推走，点击落空。`B-mid`（删掉限价平仓的 `onMidClick`）在「限价平仓后缀」断言处变红。复审写的逐仓「抵押品与 `×`」不在同一页：`×` 属于目标杠杆页，规格切到该页再读。
- **B1 Max 的聚焦位移。** Withdraw 悬停用例改为在聚焦前、聚焦后、悬停中、移出后四个时刻比较 Max 的盒与它和数值的间隙。`B-focus`（外层加 `focus-within:[&_button]:right-4`）在 320 与 1363px 都变红，320px 读到 Max 左缘 228.89→224.89、间隙 11.89→7.89。
- **Withdraw 读数。** 用临时探针（未入库）按 `docs/layout-integrity.md` 写明的口径重测：本批短 Max 时字段 44、弹窗 543、CTA 504–548、九点 9/9；大额 Max 堆叠时字段 88、弹窗 552、CTA 539–583、超出视口 15px、九点 6/9；每种状态单独打开与在已打开的弹窗里切换读数相同。批次基线（临时检出 `35cb02cbd` 的产品文件后测，测后恢复并核对 `git status`）两种状态都是字段 44、弹窗 513、CTA 504–548、9/9。第二轮读数与此一致；第三轮复审的 504→519、523→552 口径不同，保留为历史读数。
- **C Bridge 例外吞掉绝对定位回退。** 裸输入的发现改为带原因与节点：输入侧「已知内边距 / 读不懂」，兄弟侧「已知绝对定位 / 读不懂」，节点取父元素第一个 `data-*` 属性（否则输入的 `aria-label`）。Bridge 只登记「输入读不懂、兄弟读不懂 @ data-bridge-slot=usd-amount」。`M29`（输入加 `pr-8`、`$` 加 `absolute right-0`）与只给 `$` 加 `max-[1000px]:absolute` 都在源码侧变红。顺带补上：任意变体前缀下的 `absolute`、内联 `style` 的 `position`、任意一边的 important 内边距（`!pl-20`）、`.js` 结尾的导入说明符（变异：平仓数量改 `number-input.js` 并加内联 `paddingRight`，变红）。仍不覆盖：按名字而不是按绑定匹配组件（同名局部变量会误判），以及前几轮已写明的范围。
- **B2 Bridge 多语矩阵。** 14 种语言的 Continue 位置矩阵从 320px 扩到 320 与 375px（多约 30 秒）；`B-tr375`（土耳其语、≥375px、超过 9 个字符时行加 4px）在 375px 变红，读到 `426 -> 430`。390px 仍只有英阿，写进 `docs/layout-integrity.md`。
- **后缀单测的存活变异。** `R6`（堆叠改左对齐）与 `R7`（取消任意断行）只影响 Withdraw 堆叠，随运营方决定处理。`R8`（去掉语言订阅）在后缀单测里全绿，由 `account-actions.pw.ts` 的「Withdraw Max 逐帧往返与语言切换」用例兜底：本轮用 `R8` 重跑，320、390、1363px 三条全红，失败点是逐帧无交叠断言（阿语大额 Max 在切换语言后仍按旧宽度排布，标签与数值交叠）。
- **包体读数并列。** 开启配对时总量余量：第二轮作者 911 B、第二轮复审 1,019 B、第三轮作者（`45984b8`）865 B、第三轮复审（同一提交）1,520 B。同一提交在不同工作树里单次构建的总量读数相差可达 600 多字节，是否低于 1,000 B 的报警线以发布时的构建为准。本轮提交前读数（单次构建，基线未动）：开启配对总量 3,757,731（余量 712 B），关闭 3,754,972（余量 3,471 B）；桌面运行时余量开 968 B / 关 908 B，启动静态闭包余量开 2,018 B，手机运行时余量开 1,866 B。
- **第三轮门禁。** `pnpm check`（1951 个文件）与 `pnpm typecheck` 通过；三组 Vitest（确认面、滑杆、移动数据展示）130 个文件 / 3,605 条通过；全量 `--maxWorkers=4` 862 个文件里 1 条失败：`vite-development-cache.test.ts` 要监听本机端口，在沙箱里被拒，沙箱外单独重跑 1/1 通过，其余 13,975 条通过。`CI=1` 账户动作 91/91、滑杆 22/22、locale-dialogs 全规格 6/6（我端口段的临时配置，默认 expect 超时）、下单相关浏览器规格（`desktop-order-entry-layout`、`trade-panel-layout`、`reduce-only`、`trade-panel-all-orders`、`mobile-trade-height`）22/22 与 `desktop-grid-layout` 3/3。双开关生产构建（预渲染要起本机预览服务，在沙箱外跑）、预算、`build:lambda` 与 `check-lambda` 通过。上一轮「下单整套 82 条」的具体规格清单没有留在记录里，本轮跑的是上面列出的规格，二者不可直接比较。

### 第四轮返工：复审 phase4 round4 之后（2026-12-08）

第四轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b5-round4-gpt-6.2-sol.md`）判「需小修后通过」：A 类 3 条都出在上一轮的聚焦转发上，B 类 3 条，C 类 2 条。Withdraw 的排法仍未改。以下是更正与读数，上一节的原句保留。

- **原则。** 被截断的单位按下去的结果与未截断的单位完全一样。未截断的单位不接收指针事件，按下落到输入框上，由浏览器决定是否聚焦；截断的单位为 `title` 接收指针事件，所以它的 JSX `onMouseDown` 手工做同一件事：输入框未禁用就阻止默认并聚焦，禁用则什么都不做。上一轮写的「单位后缀在 `mousedown` 时聚焦输入框」漏了禁用，也漏了重新挂载。
- **A1 重新挂载后监听丢失。** 上一轮把原生监听挂在依赖只有 `kind` 的 layout effect 里；同一实例切换 `label` 时单位节点被替换，监听留在旧节点上（复审读到 `[true, false, false]`）。改为单位节点上的 JSX `onMouseDown`，effect 删除。`span` 上的交互处理器会触发 Biome `noStaticElementInteractions`，按仓库既有写法加了带理由的单行 `biome-ignore`。jsdom 与浏览器各补一条「同一字段重新挂载后仍聚焦」。另见：测量用的 `ResizeObserver` effect 同样依赖 `[kind, overflow]`，重新挂载后观察的是旧节点；每次提交都会重新测量，所以只影响挂载后的尺寸变化。本轮按范围没有改，留作后续。
- **A2 只读输入。** 新夹具 `surface=suffix&part=unit-focus`（320px）对同一单位在可编辑、只读、禁用三种输入上，分别量未截断与截断两列。实测未截断列为 `[true, true, false]`，截断列逐格相同；值都保持 `0.1234`。
- **A3 弹窗退场。** 在夹具里用真实 `AdaptiveModal` 居中弹窗（1363px），点关闭后用 CDP 把动画放慢到 0.02 倍，在 `data-ending-style` 期间分别按输入框本身、未截断单位、截断单位。实测三者都聚焦弹窗里的输入、值不变（`{"input":true,"unclipped unit":true,"clipped unit":true}`）。原生行为如此，所以截断单位保持一致，没有排除退场中的弹窗；断言写成三者相等，指南写明。转发只调 `focus()`，不调 `onChange`，也不会经过任何提交路径。
- **B1 Max 自身的键盘焦点。** Withdraw 的位置用例加第五个时刻：Tab 把焦点落到 Max 本身之后，比较盒与间隙。变异（Max 的 `:focus-visible` 右移 4px）在 320 与 1363px 都变红。
- **C Bridge 例外仍吞掉已知定位。** 兄弟元素的定位先汇总已知证据（类名里任意变体下的 `absolute`、`fixed`、`[position:absolute|fixed]`，内联 `style` 的 `position`），已知证据优先于旁边读不懂的类、样式或 spread。三个反例（已知 `absolute` 伴随读不懂的 `style`、`[position:absolute]`、`fixed right-0`）加为源码用例，并在真实 Bridge 源码上各自变红。
- **B2 只漏触摸。** 浏览器新增带触摸的上下文（`hasTouch`、`isMobile`），对单位 `tap` 往返（短 → 截断 → 短）。按 `sourceCapabilities.firesTouchEvents` 跳过触摸的变异在这条用例上变红（鼠标矩阵仍绿）。
- **B2 Mid 写错数字。** `Mid` 的断言改成夹具报价 `2234.56` 经该市场格式化后的确切值 `2234.6`。把写入固定成 `2` 的变异在 320px 读到 `"2"` 并变红。
- **变异汇总。** 去掉转发：jsdom 3 红，浏览器矩阵、重新挂载、触摸、退场 4 红。处理器挂回 effect 且依赖只有 `kind`：jsdom 与浏览器的重新挂载用例各红。处理器不判断禁用：jsdom 禁用格变红；浏览器上禁用输入本来就无法获得焦点，这一格只能由 jsdom 的 `defaultPrevented` 断言拦下。只转发鼠标：触摸用例变红。转发也绑到 Max/Mid：jsdom 的 Max 断言变红。Mid 写常量 `2`、Max `:focus-visible` 位移、三种币符定位：如上，各自变红。每条变异跑完都从备份还原并核对。
- **数据范围。** 规格采样的真实数据（`SMALL2000`、`%`、`Mid`、`USDC`、`×`）都没有截断；截断的例子用的是合成长单位。触控设备上截断全文没有可见途径，这条已知限制不变。
- **第四轮门禁。** `pnpm check`（1951 个文件）与 `pnpm typecheck` 通过。全量 Vitest `--maxWorkers=4`：13,980 条通过，1 条失败（`vite-development-cache.test.ts` 要监听本机端口，沙箱禁止），沙箱外单独重跑 1/1 通过。`CI=1` 账户动作首跑 94/95：退场用例在两个 worker 并发下 120 秒超时，原因是退场结束、弹窗卸载后，按元素等待的读取一直等不到节点；改为在按下后用一次 `page.evaluate` 原子读取、动画放慢到 0.005 倍后，单独连跑 3 次通过，去掉转发时仍变红，整套重跑 95/95。`locale-dialogs`（我端口段的临时配置，默认等待）首跑 6/6。滑杆 22/22。双开关生产构建与预算、`build:lambda`、`check-lambda` 通过。包体（单次构建，基线未动）：开启配对总量 3,757,517（余量 926 B），关闭 3,754,635（余量 3,808 B）；桌面运行时余量开 979 / 关 931 B，启动静态闭包余量开 2,100 B，手机运行时余量开 1,879 B。

### 第五轮返工：复审 phase4 round5 之后（2026-12-08）

第五轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b5-round5-gpt-6.2-sol.md`）判「需小修后通过」：A 类 2 条、B1 类 1 条、C 类 1 条。以下是更正与读数，前几节原句保留。

- **更正。** 第四轮写的「被截断的单位按下去的结果与未截断的单位完全一样」写宽了。实际成立的只有：主键按下与点按之后输入框的聚焦结果相同。文字选择和右键菜单由实际命中的元素决定——复审读到从单位中心拖选或双击时，未截断单位的选择区间是 `[0,6]`，截断单位是 `[6,6]`；`contextmenu` 分别落在 `INPUT` 与 `SPAN`。指南已按此收窄。
- **A1 手机抽屉退场。** 抽屉退场时弹层计算样式为 `pointer-events: none`，截断单位的内联 `pointer-events: auto` 让它重新可命中（复审 `[false, false, true]`）。做法：截断时把内联值改为 `pointer-events: inherit`，单位沿用所在位置的有效指针状态；祖先禁用指针时，这次按下和未截断单位一样落到背后。没有采用在处理器里读计算样式的做法。抽屉退场三格实测 `[false, false, false]`，三次按下都没有落在字段上。
- **A2 `fieldset disabled`。** 判断由 `input.disabled` 改为 `input.matches(":disabled")`，禁用时直接返回、不取消默认行为。浏览器用例先聚焦另一个按钮再按单位：初次挂载与同字段重新挂载后，两种单位之后的焦点都落在同一个元素上；jsdom 断言 `prevented: false`。
- **B1 退场断言没验证按到目标。** 按下前用 `elementFromPoint` 记录命中节点是否在字段内，并记录退场标记。居中弹窗三格要求命中字段且聚焦为 `true`，抽屉三格要求命中不在字段内且聚焦为 `false`。
- **六行三列实测表**（输入本身 / 未截断单位 / 截断单位，是否聚焦）：可编辑 `[true, true, true]`，只读 `[true, true, true]`，禁用 `[false, false, false]`，继承禁用 `[false, false, false]`，居中退场 `[true, true, true]`，抽屉退场 `[false, false, false]`。
- **测试修正。** 抽屉用例第一次超时：抽屉还在滑入时就把动画放慢，关闭按钮停在视口外。打开后先等全部动画结束再放慢。焦点位置描述改用「标签名 + `aria-label`」，避免拿 `BODY` 的整页文字做比较。
- **第五轮门禁。** `pnpm check`、`pnpm typecheck` 通过。全量 Vitest `--maxWorkers=4`：13,981 条通过，1 条失败（`vite-development-cache.test.ts` 在沙箱里不能监听端口），沙箱外单独重跑 1/1 通过。`CI=1` 账户动作首跑 95/95，`locale-dialogs` 首跑 6/6，滑杆 22/22，均用我端口段的临时配置。双开关生产构建与预算、`build:lambda`、`check-lambda` 通过。包体（单次构建，基线未动）：开启配对总量 3,757,621（余量 822 B），关闭 3,754,785（余量 3,658 B）；桌面运行时余量开 956 B / 关 955 B。复审独立读到开启配对余量 1,459 B。
- **后续（只登记）。** 以下几条目前拦不住或未定口径：
  - 只在浅色主题关闭转发的变异拦不住（处理器与主题无关，属构造性）；
  - 只转发主键的变异拦不住（中键、右键的聚焦口径没有定）；
  - Bridge 币符用计算字面键 `["position"]` 写内联定位，能借用「读不懂」的例外；
  - 调用方取消输入自己的 `onMouseDown` 时，截断单位仍可直接聚焦；
  - 同一字段切换有无 `label` 后，`ResizeObserver` 丢失观察目标（只在合成场景复现，资金流程未找到路径）。

### 第六轮收尾：复审 phase4 round6 之后（2026-12-08，只改测试）

第六轮复审（`.worklog/ui-ux-audit-2026-12-07/phase4-review-b5-round6-gpt-6.2-sol.md`）确认产品代码没有问题，第五轮的四条都已关闭；剩下两条是 `f4c808183` 的规格自己的缺口。本轮只改了 `account-actions.pw.ts`。

- **抽屉退场是负断言。** 原规格先存下 `ending` 再按下；字段不存在、被遮盖或被移走时，也会得到「不在字段内、未聚焦」，于是照样通过。改法：在真实 `pointerdown` 的捕获阶段取证，记录按下那一刻：
  - 弹窗与字段是否仍挂载；
  - 弹窗是否带 `data-ending-style`；
  - 按下坐标是否落在那一刻 `getBoundingClientRect()` 给出的字段几何之内；
  - 命中节点、它是否在弹窗或字段内；
  - 输入值。

  居中弹窗要求命中字段内的节点，抽屉要求命中弹窗之外的页面底层 `DIV.min-h-svh.bg-canvas.text-fg`（夹具自己的页面画布）。两者都要求按下时弹窗和字段仍挂载、带退场标记、坐标在字段内。
- **退场期间输入值。** 两类退场都在按下前、按下当时（捕获阶段）、按下后三处比较值等于 `0.1234`。
- **抽屉多采两个样本（只加不换）。** 在原有默认样本之外，加浅色 320px 与深色 390px 两个抽屉退场样本，三个样本都是 `[false, false, false]`。
- **变异前置与重放**（复审 `mutations.py` 的同名编辑；`r6-unmount-drawer` 的锚点按新规格改到同一个按下调用之前）：
  - 未改规格上，`r6-unmount-drawer`、`r6-cover-drawer`、`r6-drawer-miss`、`r6-exit-value` 各 1 passed，缺口属实。
  - 改后四条都红：卸载停在「value after」；遮盖与移位停在「evidence at the press」；退场改值停在居中弹窗的「value before」。
  - 抽查 `r6-auto`、`r6-disabled`、`new-exit-all-miss`、`10-forward` 仍红。
  - 顺带的 `r6-theme-auto`、`r6-width-auto` 分别在新增的「drawer exit light 320」「drawer exit dark 390」样本处变红。
- **第六轮门禁。** `pnpm check`、`pnpm typecheck`、`git diff --check`、`memory:check`、`memory:test` 通过。`CI=1` 账户动作整套首跑 95/95；四条聚焦用例（含退场表）在 `--workers=2` 下连跑三轮，各 4/4。
- **本轮未运行**：全量 Vitest、生产构建与预算、`build:lambda` / `check-lambda`、`pnpm audit`。本轮不含产品改动，按协调方要求不跑。

## 后续与替代关系

1. 运营方决定充值方式选择通知与 Transfer 首次就绪的占位方式、逐仓弹窗的处理（测试口径或顶部对齐）与 RTL 后缀方向。
2. 给 Bridge 确认屏补浏览器夹具，把它的 jsdom 断言换成渲染读数。
3. `locale-dialogs` 夹具接入 Withdraw 后，把后缀不相交检查扩到 ar / ru / fr。

没有被替代的记录。
