<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-04-tradingview-dialog-canvas-surface",
  "date": "2026-12-04",
  "title": "TradingView 图表的表面在深色主题下改用画布背景色",
  "kind": "task",
  "status": "recorded",
  "topics": ["brand-identity"],
  "summary": "运营方在本地开发服务器上分四次提出：Indicators 弹窗与背景色一致，其它 TradingView 弹窗也是，图表类型下拉菜单也要变，提示气泡、输入框、工具栏三样都改。结果是深色主题下图表的顶部与左侧工具栏、弹窗、下拉菜单、提示气泡和输入框都取画布色 #0f1a1f，浅色主题不变；弹窗、菜单、提示气泡各有一圈 1px 的 --tv-border 描边，这条描边是代理加的。按钮、树与列表项、指标提示、滚动条和中性容器填充仍是抬升色 #1d1e26。之后运营方要求用 Codex 对抗审查第三轮的提交，评分 6.5/10，成立的发现已修（提示气泡变体、事件标记包装层的描边、任务记录、提交标题、测试改为解析样式表）；手机搜索框外壳一项在 375 宽触摸模拟下没有复现，没有改。取舍记在 ADR 0063。",
  "thread": null,
  "baseCommit": "d526f3077",
  "commits": ["6e0b8f8a4", "415ff4e03", "68ace55b2"],
  "sources": [
    { "path": "apps/terminal/public/tradingview-theme-dark.css" },
    { "path": "apps/terminal/public/tradingview-theme-light.css" },
    { "path": "apps/terminal/src/lib/tests/chart-theme-colors.test.ts" },
    { "path": "docs/runtime-guardrails.md" },
    { "path": "docs/adr/0063-tradingview-dark-surfaces-on-canvas.md" },
    { "path": ".claude/rules/design-tokens.md" },
    { "path": ".claude/rules/style-ui-guide.md" }
  ],
  "supersedes": []
}
-->
# TradingView 图表的表面在深色主题下改用画布背景色

## 背景与范围

同步记录，没有取得任务标识（`thread: null`）。2026-12-04，运营方在 `http://localhost:3005` 的开发服务器上选中图表 Indicators 弹窗的关闭按钮问「这个是什么弹窗」，得知它是 TradingView 图表库在 iframe 里自己渲染的弹窗之后，说「『Indicators（指标）』弹窗的颜色应该跟背景色 匹配为一致」，随后补充「其他 TradingView 触发的弹窗也是」。

范围：最终是图表在深色主题下的工具栏、弹窗、菜单、提示气泡和输入框的底色（分四轮扩大，见下）。第一轮只含图表库打开的弹窗，不含图表的菜单（第二轮纳入，见下），不含提示、输入框、工具栏，不含浅色主题，不含应用自己的弹窗。

## 结论与依据

下面五条是第一轮（提交 `6e0b8f8a4`）当时的状态；之后三轮的改动与最终状态写在「验证与限制」里按轮次排列的条目中，以第四轮为准。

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

- **第四轮（同日，Codex 对抗审查之后）**：运营方说「调用codex 来对抗review 82a18ca30 这个提交 检查是否有不规范以及其他遗漏的事情」。按手册第 7 节跑了一轮只读审查（`gpt-6.2-sol`、`low`，审 `82a18ca30`，前两个提交作上下文）：6.5/10，4 项 major、4 项 minor。我把逐条核对的结果报给运营方，运营方回复「全部修复」。
  - major「提示气泡的 `theme-white`、`theme-round-shadow`、`theme-chart` 变体走 `--themed-color-bg-primary`，深色回退 `#1e222d`；`theme-white` 外层已有边框，新描边落在内层」：库样式里核对属实。深色块新增 `--themed-color-bg-primary: var(--tv-dialog-bg)`（库里读它的还有日历和另外几个弹窗内的容器，没有逐个打开），新增规则让 `theme-white` 的内层不再画边框。哪些入口会用到这些变体没有查到。
  - major「手机搜索框的圆角外壳仍是抬升色且无边框」：库样式里确有 `.container-qm7Rg5MB.mobile-qm7Rg5MB` 这条规则，它是 `--themed-color-container-fill-primary-neutral-extra-light` 在库里唯一的使用处。但在后台标签页用 375×812、触摸模拟（iframe 的 `html` 带 `feature-touch feature-mobiletouch`）打开 Indicators 弹窗，搜索框的容器没有 `mobile-` 类，是透明底加上下分隔线。这条没有复现，没有改：外壳被库设成无边框，改成画布色会让它没有边缘。我先加过一条给它描边的规则，因为验证不了又删掉了。
  - major「任务记录的标题、摘要停在第一轮，`commits` 为空」：属实，已改。
  - major「提交标题 85 个字符，超过 72」：属实。运营方同意后把 `82a18ca30` 的标题改短（`git commit --amend`，分支未推送），新提交号 `68ace55b2`，内容不变。本记录里其它地方出现的 `82a18ca30` 指的是改写前的同一份内容。
  - minor「三个描边选择器在一条规则里，`:has()` 不被支持时一起失效；`menuWrap-` 还命中事件标记卡片的透明包装层」：属实。弹窗的规则拆成单独一条；菜单选择器加 `:not([class*="menuWrap-xBKhVqal"])`（库把菜单类与这个类合并在同一个元素上，没有不带哈希的区分办法）。上文第一轮里「`:has()` 不支持时只是没有描边」现在只适用于弹窗。
  - minor「输入框边框约 1.22:1，只读颜色控件仍是 `#2a2e39`」：`--themed-color-input-border` 改用应用输入框的描边配比（`#ffffff99` 40% 混 `#ffffff1f`），`--themed-color-input-readonly-bg` 改为画布色。对比度数字是 Codex 算的，我没有复算。实测「图表设置」弹窗里带边框的控件用的是 `rgb(80, 83, 94)`，不是这个变量；这个变量画在哪些控件上没有找到。
  - minor「`scroll-bg` 不是滚动轨道；保留抬升色的十项应按用途列」：§4 改成按变量列，并写明其中一项是触摸搜索框外壳。各项具体画在哪里仍没有逐个确认。
  - minor「测试只做整文件子串匹配」：`chart-theme-colors` 改为解析两份样式表（去掉注释，按规则拆分，变量取同一主题块里最后一次声明并解析 `var()`）。九个变异逐个执行，每个都让至少一条专门的用例失败：追加一条把 `--tv-dialog-bg` 指回抬升色；`--tv-border` 改成透明；工具栏规则追加抬升色覆盖；只在浅色在前的文件里把深色 `--tv-bg` 指回抬升色；只在深色在前的文件里改浅色 `--themed-color-input-bg`；描边规则追加 `border-style: none`；删掉提示气泡的描边选择器；删掉浅色块的 `--themed-color-bg-primary`；把输入框边框改回原值。执行后都已还原。
  - 审查建议补 ADR：已写 [ADR 0063](../../adr/0063-tradingview-dark-surfaces-on-canvas.md)。
  - **我自己引入又修掉的问题**：新增的 `--themed-color-bg-primary` 与 `--themed-color-input-readonly-bg` 最初只写在深色块里。深色在前的那份文件里深色块同时是 `:root`，浅色块没有这两个变量，浅色主题会沿用深色取值。已给浅色块补上 `#ffffff` 与 `#f0f3fa`（库的浅色回退值），并加了一条用例：深色块设置的每个变量浅色块都要设置（`--tv-app-bg`、`--tv-dialog-bg` 除外）。
  - 浏览器（内置浏览器，开发服务器 3005，后台标签页，脚本读取计算样式，不是真人查看；悬停与点击是脚本派发的）：
    - 1440×900 深色：顶部、左侧工具栏 `rgb(15, 26, 31)`；悬停顶部按钮出现的提示气泡正文 `rgb(15, 26, 31)`、`1px solid` 描边、外层无边框、箭头同色。给这个气泡依次加上 `theme-white`、`theme-round-shadow`、`theme-chart` 类再读：正文都是 `rgb(15, 26, 31)`；`theme-white` 正文无边框、外层 `1px solid`；另两个正文 `1px solid`、外层无边框。这三个变体是手动加类读的层叠结果，不是库自己渲染出来的实例。
    - 时间周期菜单 `menuWrap-Kq3ruQo8`：`rgb(15, 26, 31)`、`1px solid`。Indicators 弹窗的搜索容器上边线 `1px solid`、底色透明。
    - 把 iframe 的 `theme-dark` 临时换成 `theme-light` 读变量：`--themed-color-bg-primary` `#ffffff`、`--themed-color-input-readonly-bg` `#f0f3fa`、`--themed-color-common-tooltip-bg` `#ffffff`，随后换回。没有在浅色下截图。
    - 375×812 触摸模拟深色：Indicators 弹窗根 `rgb(15, 26, 31)`、`1px solid`，截图上搜索框是透明底。
  - 没有覆盖：事件标记卡片没有出现过，`:not()` 排除的效果没有在渲染里看到；带快捷键的提示气泡、右键菜单、日历、颜色选择器没有打开；WebKit 与 Firefox；生产构建；真机；对比度。Codex 的发现里没有逐项复核的，上面各条已分别写明。

## 后续与替代关系

- 描边是否保留、用什么颜色，等运营方看过后确认。
- 图表升级后复查 `data-dialog-name` 是否仍在弹窗根的直接子元素上。
- 图表库升级后还要复查 `menuWrap-xBKhVqal` 这个哈希类名（第四轮）。
- 手机触摸搜索框的圆角外壳在哪个入口出现，没有找到；找到后再决定它的底色与边缘。
- 本记录不取代任何记录；它让 `docs/runtime-guardrails.md` §4 里「抬升层不得压平成画布色」对工具栏、弹窗、菜单、提示气泡和输入框不再适用，仍用抬升色的填充列在 §4 与 [ADR 0063](../../adr/0063-tradingview-dark-surfaces-on-canvas.md)。
