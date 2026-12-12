<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-b15-account-panel-tables",
  "date": "2026-12-08",
  "title": "UI 审查修复批 15：账户面板与账户表",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "account-funding"],
  "summary": "处理 2026-12-07 UI 审查的 A-R16、A-R17、C-R10。当前委托工具栏勾选后 Type / Direction 横移 167.4px：委托数、N selected、Cancel selected 改为 order-first，排到行首一侧，DOM 与 Tab 顺序不变；最窄账户表（md 左列最小，约 496px）下英、俄、西、法勾选后整组溢出 3.3–100.3px，停在此项交运营方。手机 Portfolio Transfers 的 Export CSV 在加载与有记录之间跳 176px：标题行在每个已连接状态都放在顶部。当前委托方向列 60px 截断 Close Short：改为 72px（从操作列 88→76 匀出）并允许换行，表格总宽不变。手机账户页 Deposit / Withdraw 在真实骨架里随 Perps↔Spot 与 Bridge 行出现消失移动 52px，两种改法都会改变某种常态位置，停在此项交运营方，代码未改。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": [],
  "sources": [
    { "path": "docs/layout-integrity.md" },
    { "path": ".claude/rules/style-ui-guide.md" },
    { "path": "apps/terminal/tests/browser/account-control-stability.e2e.ts" }
  ],
  "supersedes": []
}
-->
# UI 审查修复批 15：账户面板与账户表

## 背景与范围

同步记录，没有取得任务标识（`thread: null`）。总控把 2026-12-07 UI 审查的三条（A-R16 手机账户资金按钮、A-R17 账户页签控件位移、C-R10 当前委托方向列）交给本批，分支 `fix/ui-audit-b15-account-panel-tables`，基线 `35cb02cbd`。只改展示层：控件的有无、启用条件、点击处理、文案、可访问名称、撤单 / 导出 / 资金逻辑都不变。审查报告与复核规划在主检出的 `.worklog/` 下（未入库），这里只记结论与读数。

## 结论与依据

- A-R17 当前委托工具栏：已修复（最窄账户表除外，停在此项）。读数与做法见 `docs/layout-integrity.md`「账户面板与账户页签的控件位置」。
- A-R17 手机 Transfers 的 Export CSV：已修复。桌面 Transfers 本来不动，加断言钉住。
- C-R10 当前委托方向列：已修复。第一版（100px，从触发条件列出）被 `test:browser:account-tables` 拦下：西班牙文触发条件格第二行越列 21–23px，改为 72px 从操作列出并允许换行。
- A-R16 手机账户页资金按钮：真实骨架里复现（390×844、375×667 每步 ±52px，320×568 19px，横屏不动），两种改法都会改变某种常态位置，代码未改，停在此项。

## 待运营方决定

1. 手机账户页资金按钮：保持现状、把 Perps↔Spot 与 Bridge 两行移到资金按钮上方（窄屏与横屏开始移动、手动模式常态下移 52px）、或去掉 `mt-auto`（390 与 375 宽常态上移约 300px）。读数见 `docs/layout-integrity.md`。
2. 最窄账户表下当前委托工具栏勾选后溢出（英 3.3、俄 80.5、西 100.3、法 56.9px，俄西法时 Cancel selected 落在 Type 原位置、Cancel all 末尾被裁 7–12 字）：是否压缩间距、改两行或缩短文案。
3. 方向列较长的翻译折成两行是否可以接受（改为两行而不是加宽，是因为没有别的列有足够余量）。

## 后续与替代关系（本批未检查或未改）

- TWAP 当前表反馈行出现时 Terminate 下移 24 / 28px、TWAP 历史降级后 Retry 出现与表顶下移 34px、独立委托历史页分页按钮随条数移动：文件不在本批边界，复核读数见审查补测。
- 手机当前委托页签勾选或展开时第二行控件是否移动：本批没有探针读数（时间所限，未运行）。
- 别的账户表（委托历史、成交历史、TWAP）的方向列宽度与裁切：本批没有读数（未运行）；`account-tables.pw.ts` 的 `history spilled cell-spill «Direction» ×1` 仍在登记中。
- 当前委托数量 / 原始数量列在九位数样本下被截（带省略号与提示），改前改后相同，与审查补测「完整」的记录不一致，原因未查。
- 最窄账户表下勾选后页签条被挤到 0 宽（基线同样如此）。
- 修改锁定（`isModifyLocked`）时工具栏禁用态没有在浏览器里触发。
- Linux 上工具栏溢出名单与手写基线没有读数，只断言「只按溢出量移动」。

## 验证与限制

读数都是 macOS 本机 Chrome / Playwright Chromium（`CI=1`），协议输入与脚本注入，没有真机。

- `account-control-stability.e2e.ts`：改前 26 失败 / 3 通过（3 个通过的是桌面 Transfers，基线本来不动）；改后 29/29 通过。
- 回退与变异（每条还原后与备份逐字节比对一致）：去掉全部 `order-first`、只把 Cancel selected 放回、只在 1001–1420px 回退、只在 RTL 回退、只在浅色回退、只在阿语回退，对应宽度 / 方向 / 主题 / 语言的工具栏用例都变红、其余保持绿；Export CSV 放回底部，六个手机用例全红；方向列改回 60px、改回 `truncate`、操作列再收 4px、只在日语不换行，方向列用例都变红。
- `test:browser:account-tables`：第一次 14 通过 2 失败（英文匿名截断 6→2、西文触发条件越列），改列宽方案后再跑，英文仍是 6→2，只更新 `EN_PENDING` 两行；另一次 1100px 持仓用例在页面加载时超时（`html` 的 `dir` 未设置），单独重跑 4/4 通过。
- 单元：`mobile-account-transfers-layout`、`desktop-orders-cancel-all` 新增用例在改前失败、改后通过；`orders-table-visual-contract` 的网格字符串与 `loading-placeholder-contract` 的计数随改动更新（旧值不再成立，新值由同一断言和浏览器规格保证）。
- 全量终端 Vitest：13,911 通过、3 失败，其中 `orders-table-visual-contract` 为本批改动所致、已更新；`mobile-agent-sync-modal` 单独重跑通过（负载）；`vite-development-cache` 沙盒内 `listen EPERM`，沙盒外单独重跑通过。
- 构建：两种配对开关都通过包体预算，余量见最终报告；`build:lambda`、`check-lambda`、`node --check`、`test:cloudfront`（125/125）、`verify-chart-build` 通过。

## 第二轮补充（复审前，追加）

总控核对 `3ee4b3dd5` 后要求补齐首轮报告里写了「没有运行 / 没有查」的项。产品文件没有再改，构建与 Lambda 沿用 `3ee4b3dd5` 的读数；本轮只改了规格、夹具与文档。

1. 干净的全量 Vitest：在 `3ee4b3dd5` 的代码上、沙盒外、`--maxWorkers=4`：858 个文件通过、1 个跳过；13,914 个用例通过、1 个跳过、0 失败。
2. 工具栏不变量：委托数 1 / 9 / 99 / 999（夹具 `?orderCount=N`）× 未勾选 / 勾选一行 / 全选（1 条时只有两种）× 14 种语言 × 1440 / 1100 / 1001 / 最窄，共 16 个用例。前三个宽度溢出全为 0、位置不随勾选变化；最窄布局下溢出量逐格登记在 `NARROWEST_OVERFLOW`（读数表在 `docs/layout-integrity.md`）。在 `35cb02cbd` 的产品文件上同一用例的溢出量逐格相同，位置断言全部失败。
3. 三个未跑的套件（`CI=1`）：`locale-dialogs` 2/2 通过；`mobile-trade-all-orders` 82/82 通过；`portfolio-overview` 3 通过 1 失败，失败项是 320px 中文 Portfolio 指标卡标题「手续费（吃单 / 挂单）」越出卡片内容盒 2.3px（8 处），把两份产品文件换回 `35cb02cbd` 后同一失败原样出现（8 处、同样读数），与本批改动无关，登记为后续事项。注意：`locale-dialogs` 的第一次运行与基线回退时间重叠，作废后在恢复的代码上重跑，上面是重跑结果。
4. 修改锁定：夹具交易所改为永不返回（只记 `exchange`）。改 BTC 价格并确认后两个筛选器 `data-disabled`、Cancel all 禁用，位置不变；锁定时行复选框可勾选，勾选后 Type / Direction / Cancel all 不动，Cancel selected 禁用。基线上勾选后 Type / Direction 横移（用例失败）。读的代码：`isModifyLocked = modifyPhase !== "idle" || hasActiveModification`，本批没有改它和两个 `disabled={isModifyLocked}`。
5. 折行与行高：ja / es / pt / fr / ru 方向文字两行，其余一行；所有行 60px，表体高 = 行数 × 60，总高与纵向滚动范围不变（四个宽度相同）。变异（行改 `min-h-[60px]`、方向行高 34px）后行高断言变红。
6. 焦点顺序：规格新增 DOM（读屏）顺序与视觉顺序断言，原有 Tab 顺序断言保留。基线上视觉顺序断言失败；把 Cancel selected 的 JSX 挪到筛选器前（改 DOM 顺序）的变异下用例失败。另一种做法（改 DOM 顺序而不用 `order`）用脚本在 4 个组合下读：位置与现做法逐个相同，Tab 顺序变为 Cancel selected → Type → Direction → Cancel all。列入待运营方。
7. 九位数数量：数量格 100px、截断 span 80 / 105；原始数量 84 / 104；英文与阿语相同，基线相同。与 12-07 补测「完整」的差异原因无法核对（补测脚本未入库），登记为基线读数。
8. 手机 Transfers 导出按钮的 `disabled`：

   | 状态 | 基线按钮位置 | 基线 `disabled` | 现在 | 现在 `disabled` |
   | --- | --- | --- | --- | --- |
   | 未连接 | 不渲染 | — | 不渲染 | — |
   | 加载中 | 底部页脚 | `isExporting` | 顶部标题行 | `isExporting` |
   | 出错 | 底部页脚 | `isExporting` | 顶部标题行 | `isExporting` |
   | 刷新中 / 未确认为空 | 底部页脚 | `isExporting` | 顶部标题行 | `isExporting` |
   | 确认为空 | 底部页脚 | `isExporting` | 顶部标题行 | `isExporting` |
   | 有记录 | 顶部标题行 | `isExporting` | 顶部标题行 | `isExporting` |

   `onClick`（`exportCsv()`）与 `aria-label` 在每种状态下也与基线相同；启用条件没有变化。
9. 改了期望值的已有测试：
   - `orders-table-visual-contract.test.ts`：网格轨道从 `…70px_60px_…_76px_88px` 改为 `…70px_72px_…_76px_76px`，因为它逐字钉住网格字符串，方向列与操作列的宽度变了旧串必然失败；新串仍由同一断言钉住，另由浏览器规格量实际宽度。
   - `loading-placeholder-contract.test.ts`：`mobile-account-transfers-tab.tsx` 的 `animate-pulse` 计数 2 → 1，因为两个导出按钮合并成一个，图标只出现一次；登记理由「导出进行中的按钮图标，不是占位」仍然准确。
   - 14 个 `.po` 各少一行：消息 `Export CSV` 的来源引用里，`src/components/trade/mobile/mobile-account-transfers-tab.tsx` 原来出现两次（页脚与标题行各一次），合并后只剩一次。
- 门禁：`account-control-stability`（`CI=1 --fully-parallel --workers=2`）两轮各 46/46 通过，用时 624 s 与 645 s；`test:browser:account-tables` 16/16 通过（504 s）；`pnpm check`、`pnpm typecheck`、`git diff --check`、`memory:check`、`memory:test` 通过。

## 第三轮（首轮复审不通过之后，追加）

复审（gpt-6.2-sol）提出 A1–A3、B1、B2、C。本轮产品改动只有两处：`orders-tab.tsx` 的列宽回到基线（方向 60、操作 88，方向文字仍可换行），`mobile-account-transfers-tab.tsx` 的记录数只在列表被展示时显示。工具栏的 `order-first` 保留。

- A1：停在此项。临时探针（未入库）在 1440 / 1100 / 1001 / 最窄 × en / es / ru / ar × 1 / 99 / 999 条 × 勾选一行 / 全选（80 个状态）比较四种做法，读数表在 `docs/layout-integrity.md`（第三轮）。基线 80 / 80 个状态有控件的点被别的控件占据；现状 69 / 80（占据者是 Cancel selected 或被滚动的相邻页签）；页签条宽度固定的做法 0 / 80，但 Cancel selected 在 80 个状态里都只露出一部分（被裁）；把批量操作放进表头行的模拟读数无效（叠放顺序），按布局推断只能盖住列标题或下推表体。没有一种同时满足全部约束，交运营方选择。规格现在按节点身份逐点比对每个表头控件（含每个账户页签），Type、Direction、Cancel all 在放得下时不得失去任何点；现状的占据逐条登记在 `HEADER_TAKEOVERS_PENDING`（41 个键，macOS）。
- A2：已修复（回到基线列宽）。规格新增表体逐字符命中检查与撤单按钮检查；基线上已有的 TP/SL 末尾字符压在 ja / id / es / pt / fr / ru 较宽的撤单按钮下（`BASELINE_CELL_HITS`），在基线代码上跑同一用例读数相同。
- A3：已修复。新增 `mobile-account-transfers-ledger-error.test.tsx`（真实 `useAccountLedger`），改前读到 `Deposits & Withdrawals1`，改后无计数。
- B1：已补。工具栏用例加 1200 / 1420 / 1421；锁定时行复选框必须可勾选；夹具导出永不结束，断言按钮禁用且第二次按下不触发。
- B2：补了字形 `-webkit-text-fill-color` 与最窄溢出登记的不可达键；`min-h-[60px]` 单独变异与注释类名计数未补，列入后续。
- C：样式指南按每个表面的实际采样条件重写；`CHANGELOG.md` 改为「选择计数与 Cancel selected 出现在委托数之后、筛选器之前」，补空提示下移约 44px；`docs/layout-integrity.md` 删去「tr 折两行」的错误说法，第三轮写明 60px 下的折行语言。
- CI 分片：选择不变量分两半注册（文件开头与末尾），两片各得两个 999 条用例。

被删改的断言与去向：

| 断言 | 改前 | 改后 | 现在由谁保证 |
| --- | --- | --- | --- |
| `orders-table-visual-contract` 网格字符串 | 72 / 76px 版本 | 恢复为 `35cb02cbd` 的原串 | 同一断言 |
| `desktop-orders-cancel-all` 列宽用例 | 期望 72 / 76px | 期望 60 / 88px 与方向格不含 `truncate` | 同一用例 |
| 规格方向列宽 | 72 | 60 | 同一断言 |
| 规格修改锁定的复选框 | 可勾选时才继续 | 必须可勾选 | 同一用例，硬断言 |
| 规格主题 | 表面计算色非空 | 等于 `bg-surface` 的深 / 浅色值 | `applyTheme` |
- 第三轮门禁（产品改动后，沙盒外）：全量 Vitest 13,915 通过、1 跳过、0 失败（321 s）；`account-control-stability`（`CI=1 --fully-parallel --workers=2`）两轮各 49 / 49，用时 952 s 与 740 s（与 Vitest 和构建串行，机器同时有其他批次）；分片清单 25 / 24 个用例，各含两个 999 条用例；`account-tables` 16 / 16、`locale-dialogs` 2 / 2、`mobile-trade-all-orders` 82 / 82；两种配对开关构建通过预算（总量余量 6,367 / 3,651，桌面运行时 985 / 1,037，`trade-terminal-page` 1,003 / 1,013，`api-wallet` 211 / 316，`vaults-page` 269 / 274）；`perf:startup` 39 块 / 1,318,595 gzip；`build:lambda`、`check-lambda`、`node --check`、`test:cloudfront`、`verify-chart-build` 通过。回退总检：恢复旧工具栏、操作列再收到 76、只在 1200 宽回退、锁定时禁用行复选框、导出进行中仍启用、记录数条件改回，各自对应的用例都变红；把 `orders-tab.tsx` 整个换回 `35cb02cbd` 后，方向列用例只报方向格被截，`BASELINE_CELL_HITS` 与基线相同。
