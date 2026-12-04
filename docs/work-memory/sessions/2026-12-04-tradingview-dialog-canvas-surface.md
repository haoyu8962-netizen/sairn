<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-04-tradingview-dialog-canvas-surface",
  "date": "2026-12-04",
  "title": "TradingView 弹窗在深色主题下改用画布背景色",
  "kind": "task",
  "status": "recorded",
  "topics": ["brand-identity"],
  "summary": "运营方在本地开发服务器里看到图表的 Indicators 弹窗用的是抬升色 #1d1e26，要求它与背景色一致，随后补充「其他 TradingView 触发的弹窗也是」。两份主题样式表的深色块新增 --tv-dialog-bg（等于画布色 #0f1a1f），弹窗背景与属性弹窗页签背景改用它；图表库不给弹窗画遮罩，所以代理给包住 data-dialog-name 节点的弹窗根加了 1px 的 --tv-border 描边作为边缘，这条描边不是运营方点名的。菜单、提示、输入框与工具栏仍是抬升色，浅色主题不变。chart-theme-colors 新增一条用例，变异后变红。",
  "thread": null,
  "baseCommit": "d526f3077",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/public/tradingview-theme-dark.css" },
    { "path": "apps/terminal/public/tradingview-theme-light.css" },
    { "path": "apps/terminal/src/lib/tests/chart-theme-colors.test.ts" },
    { "path": "docs/runtime-guardrails.md" },
    { "path": ".claude/rules/design-tokens.md" },
    { "path": ".claude/rules/style-ui-guide.md" }
  ],
  "supersedes": []
}
-->
# TradingView 弹窗在深色主题下改用画布背景色

## 背景与范围

同步记录，没有取得任务标识（`thread: null`）。2026-12-04，运营方在 `http://localhost:3005` 的开发服务器上选中图表 Indicators 弹窗的关闭按钮问「这个是什么弹窗」，得知它是 TradingView 图表库在 iframe 里自己渲染的弹窗之后，说「『Indicators（指标）』弹窗的颜色应该跟背景色 匹配为一致」，随后补充「其他 TradingView 触发的弹窗也是」。

范围：图表库打开的弹窗在深色主题下的底色。第一轮不含图表的菜单（第二轮纳入，见下），不含提示、输入框、工具栏，不含浅色主题，不含应用自己的弹窗。

## 结论与依据

- **改动前**：深色主题下 `--themed-color-dialog-background` 与 `--themed-color-properties-dialog-tab-bg` 都是 `var(--tv-raised-bg)`（`#1d1e26`），画布是 `#0f1a1f`。`docs/runtime-guardrails.md` §4 当时写的是抬升层「never flattened into the canvas color」，弹窗也算在内。
- **改动**：两份样式表（`tradingview-theme-dark.css` 与 `tradingview-theme-light.css` 各含深、浅两个主题块）的深色块新增 `--tv-dialog-bg: var(--tv-app-bg)`，上面两个变量改用它。`--tv-color-popup-background`、`--themed-color-popup-background` 等菜单与提示的变量没有动。
- **描边（代理的决定，运营方没有点名）**：图表库不在弹窗后面画遮罩（页面里没有找到任何全屏的有底色的固定层），弹窗根原本只有 `0 2px 4px rgba(0,0,0,0.4)` 的阴影、没有边框。底色与画布相同之后边缘几乎看不出来，所以加了 `html.theme-dark div:has(> [data-dialog-name]) { border: 1px solid var(--tv-border) !important; }`。依据是应用自己的规则：`bg-modal` 等于页面色时，边框与遮罩就是弹窗的边缘（`.claude/rules/style-ui-guide.md` 的 Dialog chrome）。选择器用 `data-dialog-name` 的父元素，是因为 `[class*="dialog-"]` 会同时匹配弹窗内部的元素。
- **浅色主题**：弹窗与画布原本都是 `#ffffff`，已经一致，没有改，也没有加描边。
- **规则文档**：`docs/runtime-guardrails.md` §4 把弹窗写成抬升层规则的例外并说明描边不可去掉；`AGENTS.md` 的对应一句补了「canvas-colored bordered dialogs」；`CHANGELOG.md` 的 Unreleased › Changed 加了一条。

## 验证与限制

- `pnpm --dir apps/terminal exec vitest run` 跑 `chart-theme-colors`、`chart-build-assets`、`tradingview-theme-accent-contract`、`chart-font-family-contract`、`chart-asset-cache-policy`、`tradingview-chart`、`modal-surface-contract`：7 个文件 164 项通过。
- 变异：把深色样式表里的 `--themed-color-dialog-background` 改回 `var(--tv-raised-bg)`，`chart-theme-colors` 的新用例失败（1 失败、3 通过），随后还原。
- `biome check` 对改动的测试文件无问题（两份 CSS 不在它的检查范围内）；`git diff --check` 无输出。
- 浏览器（Claude 桌面应用内置浏览器，开发服务器 3005，面板宽 1024，脚本读取计算样式并截图，不是真人查看；点击是脚本派发的）：
  - 深色：Indicators 与 Chart settings 两个弹窗根的背景都是 `rgb(15, 26, 31)`，与 iframe 的 `body` 相同，边框 `1px solid`（白色约 7% 不透明度）；Time Interval 下拉菜单仍是 `rgb(29, 30, 38)`。
  - 浅色：Indicators 弹窗 `rgb(255, 255, 255)`，无边框，与画布相同。
  - 控制台无错误。
- 没有覆盖：图表库的其它弹窗（品种搜索、对比、指标参数设置、绘图工具属性、保存或加载布局等）没有逐个打开，它们靠同一个变量和同一个选择器；手机宽度下的图表弹窗；WebKit 与 Firefox；生产构建；弹窗内部输入框（仍是抬升色）在新底色上的对比度没有测量。
- `:has()` 需要较新的浏览器；不支持时只是没有描边，底色不受影响。
- **第二轮（同日，提交 `6e0b8f8a4` 之后）**：运营方选中图表类型下拉菜单的「Bars」一项说「这个弹窗的背景色还是没变 请你i检查下」。原因是上一轮只改了带 `data-dialog-name` 的弹窗，下拉菜单按「无遮罩的浮层用抬升色」有意留成了 `#1d1e26`。按运营方的要求，`--tv-color-popup-background`、`--themed-color-popup-background`、`--themed-color-primary-popup` 也改用 `--tv-dialog-bg`，描边的选择器加上 `[class*="menuWrap-"]`。上文「菜单……没有动」「Time Interval 下拉菜单仍是 `rgb(29, 30, 38)`」描述的是第一轮的状态。这与应用自己的菜单（`bg-overlay`）不同，是有意的。
  - 浏览器（同样是脚本读取与截图）：图表类型菜单的外框与 11 个菜单项都是 `rgb(15, 26, 31)`，边框 `1px solid`，选中项是 `rgba(237, 238, 242, 0.15)`，分隔线不变。没有逐个打开其它菜单（周期、右键菜单、图例菜单等）；提示气泡与输入框仍是抬升色。
  - 测试：同一组 7 个文件 164 项通过；把深色样式表的 `--themed-color-popup-background` 改回 `var(--tv-raised-bg)` 后新用例失败，随后还原。
- **第三轮（同日，提交 `415ff4e03` 之后）**：运营方问提示气泡、输入框和工具栏为什么不一起改。我答：没改是因为把范围卡在了「弹窗」上；按应用自己的做法，工具栏（终端深色要求页面、面板、图表一整片连续背景）和输入框（弹窗内输入框用弹窗同色加边框）改成背景色是一致的，提示气泡按应用做法应保持抬升色，要改的话更一致的方向是换成 `#212d33`。运营方选「三样都改」。
  - 改动：工具栏规则（`.layout__area--top`、`.layout__area--left`、`.chart-controls-bar`）的背景从 `--tv-raised-bg` 改为 `--tv-bg`；`--themed-color-input-bg`、`--themed-color-input-disabled-bg`、`--themed-color-rename-input-background`、`--themed-color-common-tooltip-bg`、`--themed-color-tooltip-background` 改用 `--tv-dialog-bg`；搜索输入框规则的回退值改为 `--tv-bg`；描边选择器加上 `[class*="common-tooltip__body-"]`。提示气泡的描边是我加的：同色之后它没有任何边缘。
  - 仍是 `--tv-raised-bg` 的：`tree-bg`、`content-item-bg`、`indicators-hint-background`、`button-bg`、`scroll-bg` 与五个 `container-fill-*-neutral*`。这些不在运营方点名的三样里，没有动，也没有逐个确认它们各自画在哪里。
  - 浏览器（脚本读取与截图；第一次读数时运营方正好把应用切到了浅色，我临时把 iframe 的 `theme-light` 类换成 `theme-dark` 读了一次，随后运营方切回深色，下面是深色下重新加载后的读数）：顶部与左侧工具栏 `rgb(15, 26, 31)`，各自的 1px 分隔线还在；悬停「图表设置」按钮出现的提示气泡 `rgb(15, 26, 31)`、`1px solid` 描边；图表设置弹窗里的下拉框在截图上是背景色加边框。上文第一、二轮里「提示气泡与输入框仍是抬升色」描述的是当时的状态。
  - 测试：同一组 7 个文件 164 项通过；把深色样式表的工具栏背景改回 `var(--tv-raised-bg)` 后 `chart-theme-colors` 失败，随后还原。
  - 没有覆盖：新底色上输入框边框与占位文字的对比度没有测量；`.chart-controls-bar` 在当前布局里不存在，没有读到；浅色主题这一轮只看了一眼截图，没有读数（规则对浅色的取值与之前相同，都是 `#ffffff`）。

## 后续与替代关系

- 描边是否保留、用什么颜色，等运营方看过后确认。
- 图表升级后复查 `data-dialog-name` 是否仍在弹窗根的直接子元素上。
- 本记录不取代任何记录；它让 `docs/runtime-guardrails.md` §4 里「抬升层不得压平成画布色」对弹窗不再适用，其余抬升层照旧。
