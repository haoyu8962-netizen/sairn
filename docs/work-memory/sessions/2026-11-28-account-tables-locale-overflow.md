<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-28-account-tables-locale-overflow",
  "date": "2026-11-28",
  "title": "账户表格新语言溢出：按实测加宽列、手机盈亏单行、去掉 TWAP 的 Pause",
  "kind": "task",
  "status": "verified",
  "topics": ["i18n-runtime"],
  "summary": "按 14 种语言的实测加宽桌面持仓操作列（184 → 232）与委托历史的时间、价格、状态、更新时间列（最小宽度 62rem → 1160px，1440 宽仍不横向滚动），手机持仓卡片的盈亏移到表头第二行、两段各自不换行；夹具补长盈亏、高回报率、8 位小数价格与部分成交样本，新增 320/375/390 的盈亏单行断言和所测列 ≥ 8px 余量断言。官方终端没有 TWAP 的 Pause，运营方决定去掉：静态数字 PR #30 合入后并入新 main，桌面与手机都只剩 Terminate。经运营方授权推送并开 PR haoyu8962-netizen/sairn#32；main 又合入 #31、#33、#34 后 PR 与 main 冲突（只在 CHANGELOG），再用合并提交并入。读数为 macOS Chrome 的脚本读取。",
  "thread": null,
  "baseCommit": "708b43aa",
  "commits": ["79608822", "c39c9fdb", "30e2354b", "6da02429", "33aaa394", "4d2c74d5", "1da1c3e1", "7073fd7c", "a978c97e", "fd8fdf4d", "32543026"],
  "sources": [
    { "path": "apps/terminal/src/components/trade/positions/position-table-styles.ts" },
    { "path": "apps/terminal/src/components/trade/positions/orders-history-tab.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-card.tsx" },
    { "path": "apps/terminal/src/components/trade/positions/twap-tab.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-twap-tab.tsx" },
    { "path": "docs/trading-toolbar-redesign.md" },
    { "path": "apps/terminal/tests/browser/account-tables.pw.ts" },
    { "path": "apps/terminal/tests/browser/account-tables.browser.tsx" },
    { "path": "docs/layout-integrity.md" },
    { "path": "docs/work-memory/sessions/2026-11-27-account-tables-layout-integrity.md" }
  ],
  "supersedes": []
}
-->
# 账户表格新语言溢出：按实测加宽列、手机盈亏单行、去掉 TWAP 的 Pause

## 背景与范围

同步记录，未取得任务标识。编排会话（交易终端多语言国际化编排）派发：[账户表格检查记录](2026-11-27-account-tables-layout-integrity.md)留下的桌面持仓操作列、TWAP 操作列、委托历史时间 / 价格 / 状态 / 类型列，以及手机持仓卡片盈亏在数字中间换行。修复方案由编排会话起草、经 Gemini 4 Neon 复评，运营方同意开工。另一个会话在做「静态数字改占位符」（会改全部 14 个 `.po`），所以本任务先不碰 `.po`。

分支 `claude/account-tables-locale-overflow`，基于 `main` `708b43aa`。

## 结论与依据

### 第 0 步：官方终端取证（2026-11-28，只读）

用运营方的 Chrome（已登录）读 `app.hyperliquid.xyz/trade` 的表格结构与打包代码，没有点交易控件，没有记录账户数值：

- 持仓表 `table-layout: auto`，操作列 11%（表宽 1555 时 173px），列可被内容撑宽、表格横向滚动；行内是 link 风格的 Limit / Market / Reverse。
- TWAP 当前表只有 `terminate` 列（12%，右侧固定）；打包代码里没有任何地方引用 `pause` 消息，官方没有禁用的 Pause。
- 委托历史 `table-layout: auto`，时间 10%、触发条件 10%、其余多为 8%，状态与订单 ID 不设宽度；中文时间是 24 小时制带秒、不换行；市价单价格列只写「Market」，不显示保护价；没有「更新时间」列。

### 第 0 步：读数

夹具补了长样本：ETH 40x 多单（`+$1,371,742.43`、`+1,894.7%`），以及 `PURR/USDC`（`@188`，szDecimals 0）市价委托，保护价 `0.00012345`（现货 8 位小数）。`PURR/USDC` 的市场按钮与已有的 `HYPE/USDC` 同宽（107px），不给资产列带来新结果。读数为「单元格内文字、按钮与行内盒（如状态徽标，含它自身的内边距）的外接宽度 + 单元格左右内边距」，14 种语言取最大，见 [布局完整性探针](../../layout-integrity.md)「账户表格的列宽依据」。要点：

- 持仓操作列：vi 220.6 / 184，fr 200.4，tr 196.2，ru 188.4，pt 186.9。
- TWAP 操作列（Pause + Terminate）：vi 175.1 / 150，tr 163.9，en 154（按钮边框伸进列间距，文字未出格）。
- 委托历史：时间 zh-TW 153.9 / 144；价格 es 173.1 / 136；状态 fr 149.8 / 112（es 145.9、ja 142）；更新时间 zh-TW 153.9 / 160；类型 es 239，1100 宽时类型列只有 204。
- 手机盈亏：数值区 320 / 375 / 390 宽为 37.1 / 58.8 / 64.7px，单个金额 69.9–91.6px，14 种语言下所有非零盈亏都从数字中间断开。
- CJK：macOS 上 zh、ja 用 PingFang SC / TC，ko 用 Apple SD Gothic Neo（CDP `CSS.getPlatformFontsForNode`）；换 Hiragino Sans GB 读数不变，ko 换 AppleGothic 最多 +13px。

### 运营方决定（2026-11-28）

- TWAP：去掉禁用的 Pause（桌面与手机），与官方一致。要删 3 条消息、改 14 个 `.po` 并改写 `docs/trading-toolbar-redesign.md` 里「保留禁用的 Pause」的设计决定，所以等静态数字 PR 合入后从新 `main` 再做。
- 委托历史状态列：实测 fr 最宽，修 fr 的同时覆盖 es、ja；运营方未反对按 160px 做（后来补部分成交样本，按实测改为 166，见「Gemini 4 Neon 终审」）。

### 改动

- 持仓操作列 184 → 232（vi + 11.4），`POSITION_TABLE_MIN_WIDTH` 1332 → 1380。表在 1440（面板 1165）与 1100 宽本来就横向滚动，只是多滚 48px，其余列宽不变。
- 委托历史：时间 162、价格 182、状态 166、更新时间 162（初版是 164 / 184 / 160 / 164，Gemini 第 1 轮补出部分成交样本后在同一合计内重分），固定列合计 788 → 908；`min-w` 62rem → 1160px。1440 宽面板 1165 ≥ 1160，不横向滚动（余 5px），类型列 257；1100 宽类型列 252（es 239）。
- 手机持仓卡片：表头网格 `[1fr 1fr 16px]` 两行，第一行市场、数量，箭头跨两行；第二行盈亏（`col-span-2`，与市场文字对齐的 `ps-2.5`），分享按钮 44px 在行尾。金额与 `(回报率)` 各一段 `whitespace-nowrap` 的 `<bdi dir="ltr">`，回报率写成一个文本节点。改后实测数值区 178 / 233 / 248px，最长一对 164.9px。

## 验证与限制

本机 macOS，Google Chrome（Playwright `channel: "chrome"`），Node 22 / 24，基线 `708b43aa` 加本任务改动（第一次提交前的工作区）。

- 账户表格套件 `pnpm --dir apps/terminal test:browser:account-tables`：第一轮 4 通过、2 失败（1440 与 1100 的待处理清单与实测不符；1440 那一轮在 tr 处因我中途编辑夹具文件触发热更新而读不到表格）。按结果更新清单后第二轮 6/6 通过（5.3 分钟）。清单变化：zh-TW、ja、pt、fr、tr 的条目全部清空；vi 只剩 TWAP 操作列 ×2（Pause 待去掉）；es 只剩当前委托表的 1 条截断和强平价表头（都不在本次范围）；英文 `Position Value` ×4 → ×5，是新增 ETH 样本的仓位价值「4,267,629.28 USDC」，与另外四条同类，属既有限制。390 宽在新样本下仍是零发现。
- 改后重量（同一脚本，14 种语言）：委托历史在 1440 宽所有语言下表宽等于面板宽 1165，不横向滚动；各列最宽读数与新宽的余量为时间 10.1、价格 10.9、状态 10.2、更新时间 10.1、类型 18（1100 宽 13）；持仓操作列 11.4。
- 单测：触及组件与契约的 18 个文件 693 项通过（`desktop-grid-layout`、`positions-table-visual-contract`、`desktop-orders-history-direction`、`mobile-data-presentation-contract`、`mobile-account-view`、`desktop-twap-tab`、`mobile-twap-card`、`design-token-ratchet`、`rtl-financial-ui-contract` 等）；`pnpm --filter @sairn/terminal typecheck` 0 个错误（工作树里有从主检出复制、Git 忽略的 `public/charting_library/`）；Biome 检查改动的源码文件通过；`pnpm memory:check` 通过、`pnpm memory:test` 12/12。
- 全量 `pnpm --filter @sairn/terminal test`（沙盒外）：820 个文件中 818 个通过、1 个跳过，`chart-build-assets` 的清单核对在 5 秒内超时（手册第 6 节列出的负载下偶发项），单独重跑 17/17 通过；共 12,616 项通过、1 项跳过。
- 盈亏单行断言（`account-tables.pw.ts`，320 / 375 / 390 × 14 种语言）：改前三个宽度全部失败（en 390 宽「-$12,345.68」两行等）；改后 3/3 通过（1.9 分钟）。变异：把表头恢复成原来的四栏、保留不换行，390 宽报「overlaps the share button」，已还原。
- 截图核对（本地脚本另起夹具服务器）：en 320、ar 320 的手机持仓卡片，盈亏一行，RTL 下金额在右、回报率在左，各自为 LTR。

### Codex 审查（`gpt-6.2-sol`，low，只读）

第 1 轮审 `79608822`：8/10，无 P1，三项 P2 都成立并已修。

1. 手机断言只查每段一行，没查两段同一行：现在要求金额与回报率的行盒在同一行，并要求夹具里最长的一对（`1,371,742.43` / `1,894.7`）确实渲染出来。
2. 委托历史的 `min-w-[72.5rem]` 随根字号缩放、列宽却是像素：改为 `min-w-[1160px]`。桌面对照测试新增两条断言：所测各列在 14 种语言下都比最宽内容至少宽 8px；1440 宽的委托历史滚动视口不横向滚动。另外断言 `0.00012345` 样本已渲染。
3. 按标记总数计卡片，可能跳过漏标的卡片：改为逐张卡片要求金额、回报率、分享按钮各恰好一个。

P3 中采纳的：文字的纵向边界、分享按钮至少 44×44px、每段是一个 `bdi[dir="ltr"]`，以及文档里价格列的写法（市价单是两行，最宽的是保护价那一行）。行高容差的写法没改，因为它与任务给定的判定一致。

修复后验证：账户表格套件 6/6 通过（4.7 分钟）。做了两组变异，都已还原：
- 状态列改 150px 且最小宽度改 1200px：1440 用例在 14 种语言下都报「scrolls sideways (1200 > 1165)」，es、fr 报状态列余量 4.1 / 0.3px。
- 给数值容器加 `max-w-[110px]`：390 用例在每种语言下都报 5 张卡片「amount and return on different lines」。

第 2 轮窄范围复审 `c39c9fdb`：8.5/10，无 P1，上一轮三项 P2 判为已修；新的一项 P2 成立：余量探针量的是当前排版的外接宽度，若某格被改成可换行，折行后的宽度反而显得余量充足。修法：探针先按现状量一次行数，再临时给表格加 `white-space: nowrap` 量不换行所需宽度，余量按后者算，现状行数多于不换行行数的格子直接报「wraps」。P3 采纳：手机各段改为按文本节点矩形、2px 容差分行，并检查卡片内所有裁切祖先（`overflow` 非 visible）的边界；`0.00012345` 绑定到 `PURR/USDC` 那一行的价格格；ETH 卡片必须显示完整的「+$1,371,742.43」与「(+1,894.7%)」；每段的直接子级 `bdi` 恰好一个且为 `dir="ltr"`。

修复后账户表格套件 6/6 通过（4.7 分钟）。变异（已还原）：委托历史最小宽度改 1100px 并让类型格可换行，1100 用例报 5 格「wraps」及类型列余量 -47.0 ~ 1.3px；给盈亏数值容器加 `max-h-[10px] overflow-hidden` 并在金额旁多放一个空 `bdi`，320 用例报「cut off by div」与「not exactly one left-to-right isolate」。

第 3 轮窄范围复审 `30e2354b`：8.5/10，第 2 轮各条判为已修；新的 P2 是构造出来的写法：在类型格里用 `<br>` 显式断行，不换行测量也保留两行，比较不出变化。按手册「审不收敛时改用偏严的规则」处理：每个所测列写明设计行数（价格列 2 行：执行方式与保护价或触发价；其余 1 行），现状行数超过它就报「wraps」。桌面探针的行数按文本盒的竖直中心聚类，因为价格列第一行里 10px 标签与 13px 数值同一基线、顶部不同，按顶部 2px 分行会误报（改前那一轮套件在价格列报了这类误报，已据此修正）。P3 采纳：手机裁切检查从每个文本节点的父元素向上找所有 `overflow` 非 visible 的祖先（含标记元素与 `bdi` 本身），按内边距盒比较；保护价改为在 `PURR/USDC` 行的价格格里精确匹配一个 `bdi`。

修复后账户表格套件 6/6 通过（5.0 分钟）。变异（已还原）：类型格包一层 `inline-block max-w-[180px]` 并在标签后加 `<br />x`，1440 用例报类型格「wraps」；把金额的 `bdi` 改成 `inline-block max-w-[40px] overflow-hidden`，320 用例报「cut off by bdi」。

第 4 轮窄范围复审 `6da02429`：9.2/10，无 P1、P2。两项 P3 记为已知局限、未改：手机裁切检查把同一段所有文本盒与所有裁切祖先两轴比较，单轴裁切且只包住部分文字时可能误报（是误报方向，不会漏检）；保护价的精确匹配挡不住同格里 `opacity: 0` 的旧值。

### Gemini 4 Neon 终审（`gemini-4-neon-xhigh`，只读）

第 1 轮审 `708b43aa..6da02429`：9.0/10，不满足「大于 9」。成立并已修的：

1. 夹具没有部分成交（`filled` 且仍有剩余数量）的委托，状态列的探针又只把 `button`、`a`、`svg`、`img` 当盒子，漏掉无原因的状态徽标 `span` 的 16px 内边距。补一条 `HYPE` 部分成交样本（委托历史 18 → 19 行），探针改为把 `display: inline-*` 的元素也算作盒子。重量：pt「Parcialmente executada」156.2、es「Ejecutado parcialmente」153.5，超过原状态列 160 的 8px 余量。状态列加宽会让最小宽度超过 1440 宽的面板，所以在固定列合计 908 内重分：时间与更新时间 164 → 162（zh-TW 153.9，余 8.1）、价格 184 → 182（es 173.1，余 8.9）、状态 160 → 166（pt 156.2，余 9.8）；最小宽度与类型列不变。变异：状态列改回 160，1440 用例报 pt 余 3.8、es 余 6.5，已还原。
2. `docs/layout-integrity.md` 对手机断言的描述还是「半个行高」，已按现行实现改写（2px 分行、裁切祖先、页面不横滚）。
3. 最终树的验证未记录：见下方「最终树验证」。
4. 建议采纳：ETH 仓位价值笔误改为 `4,267,629.28 USDC`；注明资产组合页（多 `px-4`）320 宽时数值区约 146px（推算，未实测），最长一对会在两段之间换行；探针的临时样式改为 `try … finally` 移除；手机用例另断言 `html[dir]`。

### 最终树验证（Gemini 第 1 轮修复后，提交前的工作区）

- `pnpm test:browser:account-tables` 6/6 通过（4.7 分钟），委托历史 19 行。
- 全量 `pnpm --filter @sairn/terminal test`（沙盒外）：820 个文件中 819 个通过、1 个跳过，12,617 项通过、1 项跳过，没有失败。
- `pnpm --filter @sairn/terminal typecheck` 0 个错误；Biome 检查改动的 5 个源码与单测文件通过（`tests/browser` 不在 Biome 的检查范围）；`pnpm memory:check` 通过、`pnpm memory:test` 12/12；`git diff --check` 无输出。

### 终审结论

- Codex 第 5 轮窄范围复审 `33aaa394`：9.3/10，无 P1、P2。
- Gemini 4 Neon 第 2 轮（`708b43aa..33aaa394`）：9.5/10，没有必修、应修项，上一轮各条判为已修。
- 两边共同的建议随后采纳：部分成交样本给一个独有的原始数量 `2,469.12`，桌面用例要求该行状态与 `BTC/USDC`（全部成交）不同，英文下精确为「Partially filled」；探针跳过 `visibility: hidden` 的盒；文档与注释写明行内盒（状态徽标）计入宽度。套件 6/6（4.9 分钟）；变异：把样本改回全部成交（`sz: "0.0"`），1440 用例报「not "Filled"」失败，已还原。
- Codex 第 6 轮窄范围复审 `4d2c74d5`：9.5/10，无 P1、P2；P3「非英文下状态格为空也能通过」已采纳，所有语言下要求部分成交状态格有非空白文字。改后 1440 与 1100 两个桌面用例 2/2 通过（2.0 分钟）；手机用例与这条改动无关，未重跑。

### 去掉 TWAP 的 Pause（合入新 main 之后）

静态数字 PR haoyu8962-netizen/sairn#30 于 2026-11-28 合入 `main`（`af9131a7`）。本分支用合并提交 `7073fd7c` 并入（不变基、不压缩），只有 `CHANGELOG.md` 冲突，两边条目都保留；依赖与锁文件没有变化。

- 桌面 `twap-tab.tsx` 去掉禁用的 Pause 与它的提示，操作列只剩 Terminate，`@sairn/ui` 的 `Button`、`Tooltip` 导入随之删除；手机 `mobile-twap-tab.tsx` 去掉两列按钮组里的 Pause，Terminate 占满一行（`w-full`，高度仍是 `min-h-11`）。
- 三条消息（`Pause`、`Pause unavailable: …`、`Hyperliquid does not support pausing active TWAP orders.`）在 14 个目录里由 `pnpm i18n:extract` 转为 `#~` 废弃条目（仓库保留废弃条目的做法，es 原有 375 条）；没有新增或改动其他消息。
- `desktop-twap-tab.test.tsx`、`mobile-twap-card.test.tsx` 改为断言只有 Terminate、页面上没有 Pause；`mobile-data-presentation-registry.ts` 删掉三条文案及其两个分类说明；`docs/trading-toolbar-redesign.md` 的动作表改写这条设计决定。
- 账户表格测试：vi 的 TWAP 操作列从 `LOCALE_ONLY_PENDING` 删掉；TWAP 当前表的操作列加入所测列（一行、余量 ≥ 8px）。去掉 Pause 后最宽的是 en「Terminate」84.4（ru 83.8、vi 82.4），列宽 150 不变。

验证：两份 TWAP 单测与目录、呈现契约 9 个文件 574 项通过；变异：把两个组件恢复成带 Pause 的版本，两份单测各有一项失败，已还原。账户表格套件 6/6 通过（4.7 分钟）。

全量 `pnpm --filter @sairn/terminal test`（沙盒外，合入新 main 后共 821 个文件）：818 个通过、1 个跳过、2 个失败。`design-token-ratchet` 失败是本改动的直接结果：删掉桌面 Pause 按钮少了一处 `rounded-[7px]`，按 `.claude/rules/design-tokens.md` 在同一改动里把 `ARBITRARY_RADIUS_BASELINE` 从 199 降到 198。`mobile-agent-sync-modal` 的 29 项都是 5 秒超时（手册第 6 节列出的负载下偶发项）。两者单独重跑 34/34 通过。`pnpm --filter @sairn/terminal typecheck` 0 个错误；Biome 检查改动的 6 个源码与单测文件通过（两个组件、两份 TWAP 单测、呈现注册表，以及后补的 `design-token-ratchet.test.ts`）；`pnpm i18n:compile` 通过；`pnpm memory:check` 通过、`pnpm memory:test` 12/12；`git diff --check` 无输出。

复审：Codex 第 7 轮（`4d2c74d5..1da1c3e1` 与 `7073fd7c..a978c97e`）9.5/10，无 P1、P2，核对了合并提交两边的内容都在、三条消息只是转为废弃；Gemini 4 Neon 第 3 轮 9.1/10，没有必修项。成立并已修的：Gemini 的应修项，`docs/trading-toolbar-redesign.md` 的「Production decisions」和「Internationalization」两处还写着保留禁用的 Pause，与已改的动作表矛盾，已改写；记录里 Biome 的文件数 5 改为 6；测试注释改为「layout measurements」。Codex 的 P3（手机 Terminate 是否真的占满一行只靠 `w-full` 类名）：390 对照用例新增检查，每张 TWAP 卡片的直接子级只有一个按钮，且宽度等于卡片内容宽度。变异：去掉 `w-full` 不会变红，因为卡片是纵向 flex、按钮本来就会拉满，不算回归；把按钮放回两列网格，14 种语言都报「0 action buttons, expected Terminate alone」，已还原。

改后账户表格套件 6/6 通过（5.1 分钟），`pnpm memory:check` 通过，`git diff --check` 无输出。这几处只动了测试、文档与记录，没有再送审。

### 推送、PR 与第二次合并 main

- 2026-11-28 经运营方授权，把分支头 `fd8fdf4d` 推送到 `https://github.com/haoyu8962-netizen/sairn.git`（本工作树的 `origin` 仍指向旧仓库，没有改），开 PR haoyu8962-netizen/sairn#32 进 `main`。没有开 auto-merge，也没有开 Auto-fix。
- 2026-11-29 00:59（CST）查询：`fd8fdf4d` 上 7 项检查全部成功（静态检查、两个终端单测分片、两个浏览器回归分片、配对开关关与开两次生产构建）。这时 main 已到 `d3349c94`，多了 #31（官网行情快照）、#33（订单簿与成交列标题单位）和 #34（#33 的记录），PR 显示 `CONFLICTING`，冲突只在 `CHANGELOG.md`。
- 运营方决定在补记录的同一次推送里并入新 main：合并提交 `32543026`（不变基、不压缩）。`CHANGELOG.md` 两处冲突（Changed 与 Fixed 各一处）两边条目都保留；14 个 `.po` 自动合并；依赖与锁文件没有变化。合并后的树上 `pnpm i18n:extract` 没有改动任何目录，三条 Pause 消息仍是废弃条目。本分支相对新 main 仍不改 `apps/terminal/src/config/**`。
- 合并后的树（`32543026`）上的验证：`pnpm i18n:compile` 通过；`pnpm --filter @sairn/terminal typecheck` 0 个错误；提交时 lefthook 的 Biome（5 个文件）、目录提取和提交信息检查通过；账户表格套件 6/6 通过（5.2 分钟）。全量 `pnpm --filter @sairn/terminal test`（沙盒外，821 个文件）：814 个通过、1 个跳过、6 个失败，共 35 项失败。失败的是 `mobile-agent-sync-modal`（29 项）、`global-modals-hip3-disclaimer`（3 项）、`chart-build-assets`、`chart-store`、`dashboard-chrome`、`positions-panel-preload`（各 1 项），报的是超时和等不到的元素，都不在本分支改动的范围内；这 6 个文件单独重跑 110/110 通过，按负载下的偶发处理，没有改代码。`pnpm memory:check` 通过、`pnpm memory:test` 12/12，`git diff --check` 无输出。只合并了 main、补了记录，没有再送审。

## 后续与替代关系

- 本任务的四处溢出与 TWAP 的 Pause 都已处理，没有剩余的本任务待办。
- 资产组合页复用手机持仓卡片，320 宽时数值区按推算约 146px（未实测），最长一对会在金额与回报率之间换行，段内不断开；若要求在那里也一行，需要另行决定。
- 不在本任务范围、读数里看到的既有限制：持仓表的市场、数量、仓位价值、资金费列（英文同样，`EN_PENDING`），es / fr 强平价表头，委托历史资产列 `HYPE/USDC` 伸进内边距（文字未出格）。
