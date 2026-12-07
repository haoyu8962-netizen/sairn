<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-ui-audit-b5-funds-inputs",
  "date": "2026-12-07",
  "title": "UI 审查批 5：资金输入与资金弹窗",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "order-entry"],
  "summary": "2026-12-07 UI/UX 审查的批 5，只改资金界面的展示。NumberInput 的后缀与 Max 改为按实测宽度预留右内边距，后缀超过字段一半时移到数值下方（C-R6）；Withdraw 的 Retry 槽常驻、Deposit 地址出错沿用加载态占位、Bridge 确认屏的报价提示按全部六条文案占位（A-R12 的三处）；资金恢复通知正文换行不截断（C-R8）；Bridge 金额输入按 ch 定宽、按长度降字号并固定 LTR（C-R12）；LI.FI 文字改 text-fg-muted、去掉 opacity（D-R8）。充值方式选择的通知、Transfer 首次就绪、逐仓保证金弹窗（A-R9）与 RTL 下 Max 的物理方向（#11）停在待决。",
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

## 验证与限制

见本批最终报告（命令、通过数与变异表）；本记录只列结论：账户动作浏览器套件在 `CI=1`、清空 `.vite-*` 后通过，新增的状态位移检查在回退修复后重现了审查读数（Withdraw 确认 `604.5→619.5`、关闭 `203.5→188.5`；Deposit Done `716.25→626`）。

## 后续与替代关系

1. 运营方决定充值方式选择通知与 Transfer 首次就绪的占位方式、逐仓弹窗的处理（测试口径或顶部对齐）与 RTL 后缀方向。
2. 给资金恢复宿主与 Bridge 确认屏补浏览器夹具，把本批的源码契约换成渲染读数。
3. `locale-dialogs` 夹具接入 Withdraw 后，把后缀不相交检查扩到 ar / ru / fr。

没有被替代的记录。
