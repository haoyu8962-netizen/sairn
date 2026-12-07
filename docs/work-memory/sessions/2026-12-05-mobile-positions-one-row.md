<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-05-mobile-positions-one-row",
  "date": "2026-12-05",
  "title": "手机持仓卡片一行式头部、工具栏与排序",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "i18n-runtime"],
  "summary": "按 docs/mobile-positions-one-row-spec.md 实现：持仓卡片头部按卡片自身宽度（容器查询，阈值 --container-position-card-one-row: 310px）在一行三列与两行之间切换，375/390 宽交易页与资产组合页一行、320 宽两行；Size 拆成数字与小一号的单位；分享按钮改为 14px 图标加 44px 伪元素命中区；五处手机卡片的箭头改为向下；持仓工具栏的展开/收起改为图标按钮、Close all 改为危险色描边小按钮；新增排序（Default、PNL、ROE、Position value、Market，两个方向）。阈值来自 macOS Chrome 脚本读数，Linux 字体、WebKit、Firefox、真机都没有测。实现提交 1458a1695；Codex 只读审查后的修复在其后一个提交。",
  "thread": null,
  "baseCommit": "9329590e4",
  "commits": ["1458a1695", "d0893ac7b"],
  "sources": [
    { "path": "docs/mobile-positions-one-row-spec.md" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-card.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-sort.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-actions.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-disclosure-header.tsx" },
    { "path": "apps/terminal/src/domain/trade/position-toolbar.ts" },
    { "path": "apps/terminal/src/styles.css" },
    { "path": "apps/terminal/tests/browser/account-tables.pw.ts" },
    { "path": "docs/layout-integrity.md" },
    { "path": "docs/mobile-data-presentation.md" },
    { "path": ".claude/rules/style-ui-guide.md" }
  ],
  "supersedes": []
}
-->
# 手机持仓卡片一行式头部、工具栏与排序

## 背景与范围

同步记录，没有取得任务标识（`thread: null`）。需求只来自 `docs/mobile-positions-one-row-spec.md`（2026-12-05 修订版：卡片太窄时退回两行）。由编排会话派给实现子代理，在 worktree 分支 `feat/mobile-positions-one-row` 上实施，基线 `9329590e4`。前一个子代理留下的两处未提交草稿（卡片的始终一行网格、夹具的 `?surface=portfolio`）沿用并改写。范围：手机持仓卡片头部、五处手机卡片的展开箭头、持仓工具栏、排序；不含桌面持仓表与卡片展开后的内容。没有提交、推送或开 PR。

## 结论与依据

- **切换方式。** 卡片是 `@container/position-card`；头部类名默认是两行排法（`grid-cols-[minmax(min-content,1fr)_minmax(min-content,1fr)_16px]`，盈亏跨两列、箭头跨两行），`@position-card-one-row/position-card:` 前缀下改成四列一行。阈值写在 `apps/terminal/src/styles.css` 的 `@theme` 里，`--container-position-card-one-row: 310px`，是全仓库唯一的一处（`mobile-position-card-header-contract.test.ts` 钉住）。没有用仓库里 orderbook 那种 `styles.css` 里的 `@container` 规则，因为那样网格位置会分散到两份文件；Tailwind 的具名容器尺寸既是具名常量又让类名留在组件里。
- **阈值的依据。** 脚本把每张卡强制成一行，读表头的 `min-content` 宽：14 种语言里最大 306.0px（ja 的 ETH 卡；其余 305.7px，SMALL2000 卡），各语言、两个页面相同（内容与页面无关）。卡片宽（边框内）：交易页 320 / 375 / 390 宽为 290 / 345 / 360，资产组合页 258 / 313 / 328。可用区间是 (290, 313]，取 310：比需要多 4px，比资产组合页 375 宽少 3px。
- **列宽。** 每列下限是 `min-content`，所以列不会窄于最长的不可折断段；盈亏列 1.25fr。这正是规格第 2 节要防的旧缺陷（盈亏列太窄、数字中间换行）的反面。
- **两行排法的行距从 4px 改为 10px。** 分享按钮改成 14px 图标后，第二行变矮，命中区（44px 伪元素）向上伸进第一行，在 320 宽盖住 SMALL2000 等卡的市场名按钮 2.5px（`account-tables` 报「share hit area covers the market name button」）。10px 与原来 44px 盒子里文字的视觉位置相当，命中区与市场名按钮之间留出 3.5px。这是规格没有写的决定。
- **箭头。** 向下的 chevron（`M3.5 5.5 8 10l4.5-4.5`），展开时 `rotate-180`，去掉 `rtl:rotate-180`；五处卡片共用一个组件，一起变。
- **工具栏。** 展开/收起是 `aria-label` 命名的图标按钮（Phosphor `ArrowsOutLineVertical` / `ArrowsInLineVertical`），Close all 是 27px 高、`rounded-12`（6px）的危险色描边按钮。筛选 chip 是 7px 圆角，没有具名等价物，规格 C4 不许新增任意圆角，所以用了最接近的 6px。危险色登记为 `destructive-action`（`mobile-data-presentation-registry.ts`），它是规格 §3.3 要求的静态样式，不是被动数据提示。
- **排序。** 比较写在 `domain/trade/position-toolbar.ts` 的 `sortPositions`：`Big.cmp`、市场名转小写后按码位比较、缺值两个方向都排最后、相等保持原顺序、`Default` 原样返回同一个数组。状态放进 `useMobilePositionFilterState`，与筛选同一个身份重置。入口复用筛选 chip 的 `Dropdown`（两个单选组，`Default` 时顺序组禁用），非默认排序用 chip 打开菜单时的样子（`border-market-close-control text-market-close-fg`）作为可见的选中状态。无障碍名称每种组合各写一整句（9 条），没有用占位符拼片段，译者看到的是完整句子。

## 验证与限制

以下都是 2026-12-05 在本 worktree 未提交的工作区上实际运行的结果（基线 `9329590e4` 加本任务的改动），macOS。

- `pnpm --dir apps/terminal exec vitest run`，AGENTS.md Verification 的 Mobile data presentation、Desktop trading layout and order entry、Confirmation surfaces、Runtime translation contract 四组，加规格 §6 列出的现有用例、新增的 `position-sort`、`mobile-positions-sort`、`mobile-position-card-header-contract` 与若干相邻契约，共 160 个文件：4621 通过、0 失败。第一次跑有 2 个失败（`mobile-data-presentation-contract` 要求登记 Close all 的危险色；`mobile-positions-tab-fixes` M2 的选择器 `button[aria-label^="Expand "]` 也选中了新的 `Expand all` 图标按钮），登记并把选择器限定到 `[data-account-card]` 后通过。
- 全量 `pnpm --filter @sairn/terminal test --maxWorkers=4`、`test:browser:locale-dialogs` 与 `position-close-all` 套件：本任务没有跑，交给编排会话。两个浏览器套件的源码按头部与工具栏的变化改过（见下），改后的结果未知。
- `pnpm --filter @sairn/terminal typecheck`：通过。改动的 TS/TSX 文件 `pnpm exec biome check`：通过。`pnpm i18n:extract`：新增 16 条消息在 13 种语言都有译文；Lingui 统计里 ar/es/fr/hi 各 35、zh 3 条 Missing 是本任务之前就有的（新增前为 51 / 19），本任务没有动。
- `pnpm --dir apps/terminal test:browser:account-tables`（Chromium，本机 Chrome，Playwright 协议输入）：全套 16 个测试通过，7.7 分钟。之后 Size 单位改为普通行内空格（让辅助技术读到真实的空格），只重跑了 `-g "card header"` 的 4 个测试，通过。
- `pnpm memory:check`、`pnpm memory:test`（12 通过）、`git diff --check`：通过。
- 阈值读数来自临时脚本（不入库），macOS Chrome；见「结论与依据」与 `docs/layout-integrity.md`。

变异（逐个改、跑、用 `cp` 还原）：

| 变异 | 失败的用例 |
| --- | --- |
| 阈值降到 250px（320 宽也排成一行） | account-tables「card header at 320px」：每张卡「header on one row, expected two rows」 |
| 阈值升到 350px（375 宽交易页排成两行） | account-tables「card header at 375px」与「threshold」：「header on two rows, expected one row」 |
| 盈亏列 `minmax(0,1.25fr)` | `mobile-position-card-header-contract`、`positions-table-visual-contract`；浏览器 340 宽阈值检查「pnl overlaps arrow」 |
| 金额或回报率去掉 `whitespace-nowrap` | `mobile-position-isolated-margin-entry`；浏览器 375 宽（金额）「share icon covers text」 |
| 分享按钮改回 44px 实体盒 | `mobile-position-isolated-margin-entry`；浏览器 390 宽「share hit area auto×auto」 |
| 箭头改回向右 | `mobile-disclosure-header`、`mobile-g1b-card-fixes` |
| 排序比较改用 `Number` | `position-sort`「compares large and negative decimal strings exactly」 |
| 缺值不排最后 | `position-sort`「puts missing or unparsable values last」 |
| 身份变化不重置排序 | `mobile-positions-sort`「resets the order to Default」 |
| Close all 按筛选后的集合判断 | `mobile-positions-sort`「leaves Close all on every unfiltered position」 |

浏览器套件的修改：`account-tables.pw.ts` 改写手机盈亏检查（先断言排法，两个页面、三个宽度，另加 340 宽阈值检查；新增 Size 与市场各段不折断、三列与箭头不重叠、分享命中区不盖市场名按钮）；`openView` 与 `locale-dialogs.pw.ts` 的 `expandCards` 改为点击卡片按钮左上角的内边距，因为分享按钮的命中区可以盖住卡片按钮的中央（规格 §3.1 允许），Playwright 默认点中心会被它拦下（320 宽实测）；`position-close-all.pw.ts` 把展开/收起的 `toHaveText` 改为 `toHaveAccessibleName`，把「两个按钮不重叠」加严为「间距不小于 12px」，筛选不重叠的检查从两个 chip 扩到排序入口在内的整条。

没有做到、没有测到：真机、WebKit、Firefox、Linux 字体；阿拉伯文只有脚本读数，没有人工看过；排序菜单只在 jsdom 里点过；触控命中区只读了 `::after` 的计算尺寸，没有用触摸输入验证；筛选条在 `overflow-y-hidden` 里，排序入口（与原有 chip 一样）的 44px 命中区纵向会被裁到条高，这是原有限制，没有改。

### 编排会话的复验与 Codex 审查（2026-12-05）

在工作区（随后提交为 `1458a1695`）上由编排会话运行，macOS：全量 `pnpm --filter @sairn/terminal test --maxWorkers=4` 860 个文件、13916 通过、1 跳过；`test:browser:locale-dialogs` 2 通过（10.5 分钟）；`position-close-all` 套件 81 通过；`test:browser:account-tables` 16 通过；`typecheck`、改动文件的 `biome check`、`pnpm memory:check` 通过。上表的变异由实现子代理执行，编排会话没有复跑。

Codex（`gpt-6.2-sol`，只读，low）审查 `0a235de8b..1458a1695`，评分 7.5：确认排序没有改变 Close all 的对象与禁用条件、筛选结果、数量和展开状态的键；它没有运行任何测试。发现与处理：

- 排序入口没有按压反馈，44px 命中区在滚动条的行内起点一侧被裁掉约 5px：入口加 `TOUCH_PRESS_FADE_CLASS`，滚动容器加 `-ms-2 ps-2`（位置不变，裁剪边向外移 8px）。纵向仍被 `overflow-y-hidden` 裁到条高，与原有 chip 相同，未改。
- 排序菜单的行约 24px 高、没有按压反馈：**未改**。规格 §3.4 要求用筛选 chip 的同一种下拉，Direction 与 Margin 的菜单行同样如此；要改应三个菜单一起改，留作后续。
- 测试缺口：补了分享按钮与市场名按钮各自的按压反馈断言、Size 的 `title` 值、ROE 与仓位价值缺值排最后的用例；两条名称超出断言范围的用例改了名称（没有断言 Positions 页签数量，也没有读确认窗里的持仓集合）。
- `sortPositions` 的比较器改为泛型的 `sortByValue`，去掉两处 `as Big`。
- 规格状态行与「12 种语言」的说法已更正。

修复后在工作区上运行：上述相关的 10 个 vitest 文件 228 通过；`typecheck` 通过；`position-close-all` 81 通过；`test:browser:account-tables` 16 通过。修复后没有重跑全量 vitest 与 `locale-dialogs`。排序后焦点留在入口、分享命中区的真实点按仍没有测试。

### 体积预算（2026-12-05）

PR #82 在 `d0893ac7b` 上的 CI：9 项通过，两项 `Build terminal` 因体积预算失败（总体积配对关超 341、配对开超 3,772 字节；交易页静态启动配对开超 387）。运营方 2026-12-05 批准「上调预算基线」。按 `docs/terminal-performance-baseline.md` 的配对构建做法，在两个临时工作树里构建 `main` `6b9983b52` 与「本分支合并 main」（本地合并提交，未推送），固定身份、无 `.env.local`、配对关与开各一次：总体积 +5,582 / +5,835，静态启动 +3,418 / +3,628。两条基线各按配对开的增量上调（总体积到 3,748,443，静态启动到 1,689,804），读数表与限制写在该文档 2026-12-05 一节。上调后用预算脚本复核配对开的分支产物：通过（总体积 +8,080、启动 +6,965）；`scripts/check-client-bundle-budget.test.mjs` 通过。只跑了一轮，没有清缓存重跑，没有 Linux 读数；桌面运行时增量配对开只剩 205 字节（`main` 236）。本分支与 `main` 无冲突，没有把 `main` 合进分支。

## 后续与替代关系

- 手机筛选与排序菜单的行高不足 44px、没有按压反馈（Direction、Margin、排序三个菜单相同），等决定后一起改。

- Linux 字体下的最小内容宽没有量；CI 上首跑 `account-tables` 时要看 340 宽阈值检查与资产组合页 375 宽一行检查是否通过（`docs/layout-integrity.md`）。
- Close all 的 6px 圆角与筛选 chip 的 7px 不一致，等设计决定。
- 两行排法的行距 10px 是代理为满足 C2 加的，运营方没有确认。
- 本记录没有被替代的记录。
