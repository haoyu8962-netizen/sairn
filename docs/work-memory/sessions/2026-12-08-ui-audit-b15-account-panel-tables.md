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
