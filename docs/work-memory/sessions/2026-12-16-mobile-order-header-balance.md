<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-16-mobile-order-header-balance",
  "date": "2026-12-16",
  "title": "移动永续下单首行均分保证金两侧的剩余空间（#107）",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "pr-review"],
  "summary": "在按钮保留原有最小内边距的基础上，按 1∶2∶1 分配额外宽度，把保证金放在两侧间隔之间。空间不足时只允许订单类型收缩换行。",
  "thread": { "id": "0ae611ea-f999-4813-8e19-3b442efedbd9", "title": "品牌动效分支搁置原因与缺陷" },
  "baseCommit": "0eb46d71bcda3e820dc5207b37a784f1ad742310",
  "commits": ["9c68c57b8908c1de2bb38760ab0360ebddc3f643"],
  "sources": [
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/107" },
    { "path": "docs/work-memory/sessions/2026-12-16-hype-mobile-order-layout.md" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-trade-header-view.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/trade-header.tsx" },
    { "path": "apps/terminal/src/lib/tests/trade-header-mobile-actions.test.tsx" },
    { "path": "apps/terminal/tests/browser/mobile-trade-all-orders.pw.ts" },
    { "path": "docs/order-entry-surface-parity.md" },
    { "path": "docs/layout-integrity.md" },
    { "path": "CHANGELOG.md" }
  ],
  "supersedes": []
}
-->

# 移动永续下单首行均分保证金两侧的剩余空间（#107）

## 背景与范围

[#97](2026-12-16-mobile-order-header-spacing.md) 恢复了最小留白，但屏幕变宽时只有订单类型与保证金之间的间隔会增长。运营方在 NVDA 的 `Cross / 4x` 下指出这一点。[HYPE 对照](2026-12-16-hype-mobile-order-layout.md)记录了完整页面的实测与排版样例。本次从该调研提交 `0eb46d71b` 开始，产品基线为 `4664b5897`。

## 结论与依据

移动杠杆市场首行用 Flex 布局。三项按内容取宽后，把额外空间按 1∶2∶1 分给订单类型、保证金和杠杆。首尾靠外，中间居中，使每段间隔从两边各得到一份。所有空白都在按钮内。只有订单类型外包层可收缩，长译文仍可使用原来的两行空间。现货单列、桌面布局、订单簿宽度和交易逻辑保持不变。没有新增运行时测量、监听器或依赖。

## 验证与限制

### 第一轮回归验证

基线 `0eb46d71b`，Node 22.15.0，pnpm 10.21.0。第一轮六个已跟踪文件的 `git diff --binary HEAD` SHA-256 为 `066a36500aea3bac12025bd5b35da7b287a46ea5537af49791e3f0e9156109bc`，不含本记录。

- 在产品代码未改时，新浏览器用例于 569px 的英文 Market / Cross / 10x 夹具失败。两段留白各自超过最小值的部分相差 154.27px，要求小于 1px。夹具分栏与实际页面的边线有差别，读数与此前 HYPE 实测值略有不同。
- 首次修复后的首行浏览器回归在本地 Chromium 通过 9 项。三个相关单测文件通过 270 项，禁用交易按钮对比度套件通过 5 项。
- 另在本地 Playwright 夹具中修改模拟市场与杠杆数据，未替换组件代码。Chromium 147 检查 104 组，含英文和阿拉伯文、320 至 1000px 的十档宽度、1x / 4x / 10x / 40x、加载及恢复。示例中 569px 英文 10x 的两段间距为 89.13 / 89.14px，模拟建设者市场 4x 时为 92.72 / 92.75px。另测现货 15 组，单按钮保持满宽。
- WebKit 26.4、Firefox 140.0.2 各补测 44 组建设者市场和账户状态。三个引擎共 192 组杠杆布局，两段间距扣除各自下限后相差至多 0.034px。逐项检查边界与命中，未发现点击空隙。在 320、390、569px 两种阅读方向下，各引擎模拟点按箭头、箭头后留白及保证金与杠杆分界两侧各 3px 处，共 24 次，合计 72 次均打开预期面板。未在真机或真实账户上操作。
- 临时探针首次启用减少动态效果时，在切到 390px 的当帧仍读到订单类型的旧间距，等两个绘制帧再测时已稳定。Playwright 默认的 Firefox 版本未安装，复用本机已有的 140.0.2 复测。临时脚本、截图和脱敏结果保存在本工作树被忽略的 `.worklog/mobile-order-header-107/`。
- `pnpm --filter @sairn/terminal test --maxWorkers=3` 通过 880 个文件的 14,272 项。默认未启用的 `websocket-soak.test.ts` 跳过 1 项。
- `pnpm --dir apps/terminal test:browser:order-type-locales` 通过 5 项。手机端覆盖 320、375、390px，14 种语言、全仓及逐仓、八种订单共 672 组，订单类型菜单和首行均未检出截断或超过两行。桌面端在 1100、1440px 逐一检查 14 种语言的订单类型和菜单。
- `CI=1 pnpm --dir apps/terminal exec playwright test --config tests/browser/mobile-trade-all-orders.playwright.config.ts` 首轮与多语言套件和单测并行，忽略了两套浏览器测试共用 Vite 缓存的限制，182 项通过，2 项触及原本的 30 秒超时。桌面触控间距用例在加载测试页时超时，393px 的八种手机订单表单在执行中超时。此前的 9 项首行测试包含后一项并已通过。其他套件结束后以同一命令从头复跑，送审版 184 项全部通过，用时 11.9 分钟。未放宽限制或跳过用例。
- 在 Chromium 的英文和阿拉伯文下，另取 320、390、569px 的 4x 夹具比较默认状态和键盘聚焦状态。第一次探针将无焦点时的轮廓宽度假定为 0，实际为 3px 且样式为 `none`。改为按 `:focus-visible` 和实际绘制判断，未聚焦时没有分隔线，聚焦时轮廓宽 2px。
- 初次首行回归后只整理了测试里两段余量的等价减法。已通过 `pnpm typecheck`，整理后再次通过 `pnpm --filter @sairn/terminal typecheck`。pnpm 提示未涉及的官网包要求更高版本 Node。本次没有运行官网构建。

### 独立验收与触摸复核

- Claude Opus 5.5（xhigh）第一轮结论为 BLOCK。审查方报告 Chromium 6,720 组和 WebKit 448 组布局通过，窄屏换行和分栏与原布局一致。唯一阻断是违反组件注释规则的 JSX 说明。已按 `agent.md` 和 `.claude/rules/code-style.md` 删除，布局原理留在参考文档，并同步 `docs/layout-integrity.md`。删除后单独运行 `pnpm --dir apps/terminal exec vitest run src/lib/tests/trade-header-mobile-actions.test.tsx` 通过 10 项。TypeScript 5.7.2 在关闭源映射并移除注释时对该组件的转译结果逐字节相同。
- 审查方另报告距分界 1px 的触摸偶尔打开相邻面板。我在 Chrome 159 的触摸上下文及三倍像素密度手机模拟下，分别对照旧网格和第一轮布局。每版每种上下文测英文、阿拉伯语，320、390、569、1000px，两条分界各向两侧偏移 1、2、3px，共 96 次。临时脚本未等抽屉完成过渡时超时一次，补足等待后复测。两套上下文中，原网格各有 6 次 1px 偏差，第一轮各有 4 次 1px 偏差及 1 次 2px 偏差。分界两侧 3px 均打开预期面板。
- 2px 偏差只在阿拉伯语 320px 的全仓市价单出现。点在保证金按钮靠订单类型一侧的 2px 处，`elementFromPoint` 指向保证金按钮，`pointerdown` 却落在订单类型的 SVG 箭头上，随后打开订单菜单。Chromium 147 也复现。只改 `touch-action: manipulation` 无效。临时让该箭头忽略指针后，2px 和 3px 处全部正确。新增的 320px 触摸用例在修改箭头前失败，快照显示阿拉伯语订单菜单，组件测试也能检出遗漏。

### 第二轮送审版

基线仍为 `0eb46d71b`，七个已跟踪文件的差异 SHA-256 为 `b3792f60ac314c496f41b6cf0722e8b03a0ecfd2185ecf6f3e914409063c4b11`，不含本记录。只在移动杠杆市场的订单类型箭头上加 `pointer-events-none`，把点击留给按钮。没有改变现货、保证金和杠杆箭头的命中方式，也未添加坐标取整或重新分发事件的逻辑。

- 拆开共用缓存的两个套件后，修改箭头之前单独重跑多语言套件通过 5 项。修改箭头后 `pnpm typecheck`、首行组件单测 10 项和 `pnpm exec biome check` 的三个源码目录文件通过。浏览器脚本不在默认 Biome 范围内，临时比对基线与送审版时两者只有相同的三处原有格式提示。
- 以 `CI=1` 运行同一下单套件，筛选留白、焦点、320px 触摸和 RTL 断点四个用例，`--repeat-each=2` 通过 8 项。三个浏览器引擎的 192 组杠杆、15 组现货布局与上一轮一致，72 次点按复测通过。
- 在最终组件上用 Chrome 159 三倍像素密度手机模拟复测。箭头中心 24/24、两条分界两侧 2px 和 3px 各 32/32 次打开预期面板。距分界 1px 仍有 3/32 次落在相邻按钮，原网格是 6/32。所有 120 次实际触摸的结果都与将输入坐标四舍五入到整数 CSS 像素后的 DOM 命中一致。此结论仅适用于上述样本，不能保证每个触摸设备在亚像素边界的行为。

- 在第二轮送审版上，三个相关 Vitest 文件复跑通过 270 项。`pnpm --dir apps/terminal test:browser:trade-cta` 通过 5 项。下单套件增至 185 项，184 项一次通过。390px 的 Scale / TWAP 摘要用例达到原定的 300 秒上限，跟踪中连续两条调用记录相隔约 406 秒，未能确认停顿原因。保留跟踪后同一命令加 `--last-failed` 单独重跑通过，用时 49.5 秒。下单套件退出后单独重跑 `pnpm --dir apps/terminal test:browser:order-type-locales`，5 项通过。全量终端单测的 14,272 项结果仅对应第一轮版。

### 最终对抗验收与边界

Claude Opus 5.5（xhigh）第二轮结论为 PASS，无剩余阻断项。验收前后七个文件的哈希一致。审查方在 macOS 上用 Chrome 159、Chromium 147 临时恢复订单箭头的指针事件，复现了阿拉伯语 320px 的 2px 误触。还原修复后打开正确面板，箭头中心的鼠标与触摸点击、Enter 与空格键操作均正常。临时撤回修复或把它扩到现货，单测都会失败。

- 审查方用行内样式模拟旧网格，在 Chrome 159 上对照 9 种语言、6 个宽度、8 种订单、全仓及逐仓，共 41,472 次模拟触摸。距分界 2px 或 3px 时，默认触摸半径下最终版误触 0/6,912，原网格 74/6,912。半径设为 16px 时，最终版仍有 196/6,912 次点在杠杆一侧却打开保证金面板，原网格为 1,861/6,912。残留问题集中在窄屏保证金箭头附近。
- 距分界 1px 的结果随文字宽度和分界的小数位置变化。审查方的大样本中，默认半径下最终版误触 728/3,456，原网格为 576/3,456，和前述小样本的变化方向不同。审查方按 1/64px 扫描时，两版在从左到右布局下都能提前约 0.98px 切换命中目标。不能据此声称所有边界触摸都得到改善，也不能把模拟结果当成真机发生率。
- 浏览器用例的复现依赖系统阿拉伯文字体和实测字宽，未在 Linux CI 或真机上验证。组件测试另行限定订单箭头的作用范围。审查方曾短时与下单套件共用 4183 端口，后来改用独立服务。现有证据不足以归因那次超时。
- 本地验收和提交不代表已推送、合入主线或发布。

## 后续与替代关系

第二轮验收通过后的本地修复提交为 `9c68c57b8`。验收期间 `origin/main` 前进至 `dc3a094dc`，在本次修改的条目前插入了市场选择器的更新说明。`git merge-tree` 预检只在 `CHANGELOG.md` 检出冲突。后续文档提交保留原条目首行，把均分留白的说明放在下一行。用 `git merge-file -p` 预检后，两条说明都完整保留。该调整没有修改产品代码或测试。

本任务处理 #107 的空间分配和相邻控件的触摸归属。#97 的最小间距、焦点框和点击边界要求继续生效。
