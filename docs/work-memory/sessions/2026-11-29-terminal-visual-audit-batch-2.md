<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-terminal-visual-audit-batch-2",
  "date": "2026-11-29",
  "title": "交易终端视觉审计第二批：图表强调色、仪表盘画布与统一字体",
  "kind": "task",
  "status": "recorded",
  "topics": ["brand-identity", "i18n-runtime", "docs-governance"],
  "summary": "运营方在选型对比页回复「第二批：1-A、2-A、3-A」。TradingView 界面强调色改为中性色（文字用 --action；深色主题里会画白字的实心填充用 #797f83），--chart-accent 不变；深色仪表盘画布 #04251f 改为网格底色 #1b2429；终端只保留 IBM Plex Sans，font-market-close 改为 font-sans 的别名，删掉 Inter 的字体面、预加载和依赖。单元测试 824 个文件中 823 个通过、1 个跳过（其中 3 个是单独重跑后通过的），typecheck 与 lint 通过；本机 macOS 跑完 CI 的全部浏览器回归和账户表格，结果变化只有两处原登记截断消失，已删掉这两项登记。真机、Safari/Firefox 没有验证；经 PR #46 并入 main（合并提交 278261c9），未发布。随后 Codex gpt-6.2-sol 三路只读对抗审查各给 6.5 分；成立的发现已修正（第二轮对修复提交的复审又发现中性灰方案在浅色日历、链接等处对比不足，最终改为按终端主按钮成对设置：填充用 --action 状态色、填充上的前景用 --on-action，并补齐图表库较新按钮组件的变量）：ADR 0028 改按迁移表换算并恢复正文原哈希、字体契约恢复精确 unicode-range 检查，并新增两份契约测试。",
  "thread": null,
  "baseCommit": "3dc21782",
  "commits": [],
  "sources": [
    { "path": "docs/adr/0060-terminal-visual-batch-2.md" },
    { "path": "docs/adr/0028-brand-accent-colors.md" },
    { "path": "docs/adr/0059-language-aware-startup-fonts.md" },
    { "path": "docs/runtime-guardrails.md" },
    { "path": ".claude/rules/design-tokens.md" },
    { "path": "docs/orderbook-layout.md" }
  ],
  "supersedes": []
}
-->
# 交易终端视觉审计第二批：图表强调色、仪表盘画布与统一字体

## 背景与范围

同步记录，2026-11-29，没有任务标识。接在[第一批](2026-11-29-terminal-visual-audit-batch-1.md)之后，同一工作树、同一分支，基于第一批的提交 `3dc21782`。

运营方先要一个能直接看颜色的对比页：已发布的私有 Artifact，三道题，每题左边现状、右边方案，下面是色表和对比度。看完后回复「第二批：1-A、2-A、3-A」。字体选了风险最高的 A（第一批时运营方明确禁止改字体；这次是运营方自己的选择）。决定、取舍和备选方案见 [ADR 0060](../../adr/0060-terminal-visual-batch-2.md)。

## 结论与依据

- **图表强调色**：两份 TradingView 样式表里，文字、图标和边框角色的颜色改为 `#edeef2` / `#15171e`，半透明选中底的底色也随之换成这两个值，各 16 处。查了图表库的 CSS（`public/charting_library/bundles/*.css`）：`--themed-color-brand` 同时用作背景（主按钮、列表选中行、滑块）和文字色（链接）；主按钮文字用 `--themed-color-button-text-color`（默认 `#fff`），红绿按钮也共用它；列表选中行用继承来的文字色。所以深色主题里会画白字的 9 个实心填充角色改用 `#797f83`（深色画布与 `--action` 的混合色）。白字压在它上面和它作为文字压在 `#1d1e26` 上都约 4.1:1；改前白字压在 `#b2bcf1` 上只有 1.85:1。`--chart-accent` 没有改，因为 Portfolio / Vault 业绩图和 TradingView 自定义调色板也在用它。
- **仪表盘画布**：只改 `.dark` 的 `--bg-dashboard-canvas`，同步更新了 `portfolio-surface-contract`。
- **字体**：
  - `--font-sans` 改为 Plex；`:root:lang(zh)` 和 `:root:lang(zh-TW)` 覆盖 `--font-sans`，保留原来 `font-market-close` 的中文回退字体；`--font-market-close: var(--font-sans)`。
  - 删掉 7 个 Inter 字体面、`__root.tsx` 里的 Inter 预加载，`STARTUP_FONT_SPECS` 只剩 Plex。
  - 用 `pnpm remove` 删依赖时，pnpm 顺带重新解析了 yaml、rolldown 等无关包，所以撤掉了它的锁文件改动，改为手动只删 `@fontsource-variable/inter` 的三段；随后 `pnpm install --frozen-lockfile` 通过。
  - 契约测试 `startup-font-display-contract` 改成只认一种字体，并新增检查：`--font-sans` 以 Plex 开头、`font-market-close` 是它的别名、只预加载一个字体文件、样式表里不再出现 Inter。
- **浏览器回归读出的变化**：只有两处，都是原来登记的截断消失了：
  - 越南语订单簿数量列 `(USDC)`，在 261.5、262、263 px 不再截断；
  - 英文持仓表「Position Value」，在 1440 / 1100 px 不再溢出单元格。
  - 两项登记已删除：`orderbook-layout.pw.ts` 的 `CUT_UNIT_EXCEPTIONS`、`account-tables.pw.ts` 的 `EN_PENDING`。`docs/orderbook-layout.md` 加了更正说明。越南语那项是运营方 2026-11-28 决定登记的例外，现在不再需要。

## 验证与限制

都是本工作树、本机 macOS 上的结果，时间是提交前：

- 单元测试：`pnpm --filter @sairn/terminal test` 共 824 个文件，820 个通过，1 个跳过，3 个失败。其中 `chart-build-assets` 和 `i18n-reactivity-contract` 是 5 秒超时（当时浏览器测试在同时跑），`vite-development-cache` 是沙箱不让监听端口（`listen EPERM`）。这 3 个文件在沙箱外单独重跑，277 项全部通过。字体、画布和图表相关的契约测试也单独跑过，全部通过。
- `pnpm --filter @sairn/terminal typecheck` 退出码 0；`pnpm lint` 检查了 1887 个文件，没有问题；`pnpm brand:check` 通过；`brand-cross-app` 7 项通过。
- 浏览器回归在沙箱外跑，因为沙箱会拦截 Chromium。各套件都是 CI 里的那一套：
  - 布局：101 项通过、1 项失败，就是上面越南语那项过期登记；删掉登记后 `orderbook-layout.pw.ts` 单独重跑 20 项通过。
  - 下单 47、资金 36、手机全部平仓 81、通知 19、品牌界面 2、已连接头部 13，全部通过。
  - `test:browser:account-tables`：第一次桌面两项卡在持仓「Loading」。为了对照，用带唯一标签的 stash 把改动临时移开，在改前代码上跑：那次越过了这一步，但后面因为 Inter 依赖已经删掉而失败，所以这个对照不完整。之后在当前代码上重跑，已越过这一步，读出的只有「Position Value」那项差异；删掉登记后 6 项全部通过。第一次卡住的原因没有查实，推测是依赖改动后 Vite 重新优化依赖造成的一次性现象。
- 应用内浏览器（开发服务器，复制了主检出的 `.env.local`，没有读内容）：
  - 第一次打开时 Service Worker 还给出了第一批访问时缓存的旧壳，所以仍预加载 Inter；页面刷新后只预加载 Plex。
  - 交易页 174 个可见文本元素全部是 IBM Plex Sans；图表选中的「1h」是 `rgb(237, 238, 242)`，`--themed-color-brand` 是 `#797f83`。
  - Portfolio 画布是 `rgb(27, 36, 41)`，卡片是 `rgb(15, 26, 31)`；把 `lang` 临时改成 zh、zh-TW、ja，回退字体栈分别符合预期。
- 没有做的：Linux CI 的浏览器读数（下一次 CI 才有）、真机、Safari / Firefox、TradingView 设置对话框里勾选框、开关和主按钮的人工走查，以及手机端图表。

## 后续与替代关系

- 推送和开 PR 等运营方批准。订单簿布局在 CI 的浏览器回归里，下一次 CI 的 Linux Chromium 会读到越南语列头；账户表格套件不在任何 CI 工作流里（`.github/workflows/` 没有调用 `test:browser:account-tables`），持仓表在 Linux 上的读数要有人单独跑这个套件才能拿到。如果 Linux 上仍然截断，需要恢复越南语例外，并加上 `platforms: ["linux"]`。
- TradingView 自定义调色板（`--chart-accent`）还是蓝紫色，要不要改成中性色或品牌色，需要和业绩图线色一起决定。
- `font-market-close` 现在只是别名，可以安排一次批量改名为 `font-sans`；这会碰到很多文件，要按设计 Token 文档的建议逐文件做。
- 第一批遗留的二维码扫描框遮罩令牌仍待设计决定。

## 对抗审查（2026-11-29，Codex gpt-6.2-sol，三路，`low`）

按 `docs/agent-handbook.md` §7 跑了三路只读审查（行为证伪、规范与记录、遗漏与变异），审查范围是 `9d99f568..cd6536cb` 的四个提交，三路各 6.5 / 10。提示词和报告在会话的临时目录里，没有进仓库。逐条核对后的处理如下：

- **成立，已修（P1）：浅色图表的实心填充 `#15171e` 让主按钮文字和勾选标记 `#000626`（1.11:1）、列表选中行标题 `#15171e`（1:1）不可读。** 三路都报了这一项。核对图表库 CSS 后确认：前景并非写死白字，而是各有变量（`button-text-color` 红绿按钮也共用、`checkbox-icon`、`item-active-text`）。修法：浅色的 9 个填充角色也改用 `#797f83`，并补设原来回退为库蓝色的 `drawer-item-active-bg` / `-text`。改后浅色主按钮 4.91:1、选中行 4.41:1，代价是链接文字（同一变量）从 5.08:1 降到 4.06:1。ADR 0060、`runtime-guardrails` §4、CHANGELOG 同步。新增 `tradingview-theme-accent-contract.test.ts`，钉住四段的角色取值和前景对比下限。选中行在深色主题实测 3.499:1，下限按实测设为 3.45。
- **成立，已修（P1）：ADR 0028 的两项哈希对应错误。** 见[第一批记录](2026-11-29-terminal-visual-audit-batch-1.md)的更正。
- **成立，已修（P1）：本记录摘要把 1 个跳过的测试文件算成通过。** 已改为「823 个通过、1 个跳过」。
- **成立，已修（P1/P2）：字体契约丢了逐项比对 `unicode-range` 的保护。** 现在拿 Plex 六个子集的文件和范围，与依赖包 `@fontsource-variable/ibm-plex-sans/wght.css` 逐项比较；另外钉住 `:root:lang(zh)`、`:root:lang(zh-TW)` 两条规则及其先后顺序。
- **成立，已修（P2）：第一批的改动没有测试钉住。** 新增 `terminal-token-cleanup-contract.test.ts`：横幅用 `text-on-restricted`、`min-h-12.5`，白字对 `#aa112f` ≥4.5:1；头部没有带字面颜色的阴影；两份样式表不再出现 `grey-solid`。
- **成立，已修（P2）：文档与现状不符。** 改了这几处：
  - CHANGELOG 里越南语列头截断（标明当时是在 Inter 下测的，Plex 下 macOS 放得下，Linux 未测），字体条目的措辞收窄为「界面文字、一个拉丁预加载」；
  - `layout-integrity.md` 第 45 行；
  - `api-wallet-redesign-notes.md` 第 122 行；
  - `brand-assets.md` 第 98 行，限定为只说设计稿；
  - `design-tokens.md`：`font-market-close` 的说明，以及颜色清单只适用于共享令牌、应用专用令牌放终端 `@theme` 的说明；
  - ADR 0060 里不实的「库写死白字」说法，以及引用 `brand-assets.md` 作为图表旧色依据的地方。
- **成立，已记（P2）：账户表格的 Linux 验证并不在 CI 里。** 已改写「后续」。
- **成立，已记（P2）：记录里缺记忆检查结果。** 两份记录都已补上。ADR 0060 没有和实现放在同一个提交里，这一点照实记录，提交历史不改写。
- **成立，未改（P3）：两个提交标题 74 字符，超过 72 字符的限制。** 原因见第一批记录。
- **已核对，不另改：** 图表库 `.common-tooltip__button` 的蓝底白字直接写在库样式里、没有变量，ADR 0060 已注明不在范围内。审查确认成立的部分：中文字体层叠、启动字体链路、Service Worker、画布的影响范围、PnL 分享卡、锁文件，以及横幅改为白字令牌。

修复后的验证（本机，提交前）：
- 三份新增或扩充的契约测试共 28 项全部通过。
- 变异检查：手动改回以下各项，每次相应的测试都失败，即都被捕获。改动包括：深浅主题的填充色、`--tv-accent`、`:root:lang(zh)`、Plex latin 范围里删掉 `U+2215`、横幅改用 `text-fg-inverse`、横幅改回任意高度、恢复头部阴影、加回 `grey-solid`、深色画布改回旧值。唯一没有被捕获的是「浅色勾选标记改成白色」：白色压在 `#797f83` 上仍有 4.06:1，契约按可读性判断而不是钉死取值，所以这是预期结果。
- 全量单测在沙箱外单独运行，避开端口限制和并发负载：`pnpm --filter @sairn/terminal test` 共 826 个文件，825 个通过、1 个跳过，12746 项通过。`typecheck` 退出码 0；`pnpm lint` 检查 1889 个文件无问题；`memory:check` 通过；`memory:test` 12 项通过。
- 浏览器回归没有重跑。这一轮只改了 iframe 里的 TradingView 样式表、测试和文档，CI 的浏览器套件和账户表格套件都不渲染 TradingView。图表对话框里按钮、勾选框和选中行的实际渲染，没有在浏览器里人工检查。

## 对抗审查第二轮与改版（2026-11-29）

- 修复提交 `0cfdbf4a` 的窄范围复审（同一模型，`low`）给 6.5 分。主要发现成立：`--themed-color-brand` 同时用作填充和文字，中性灰 `#797f83` 无论取哪个值，总有一边不可读。具体是浅色主题的日历强调日期（库回退白字）和链接文字都只有 4.06:1；勾选框按下态 `--themed-color-checkbox-active` 没有设置，回退为库蓝色；契约测试既能被文件末尾追加的覆盖绕过，也没有覆盖更多前景配对。
- 改版：放弃折中灰，按终端主按钮的做法成对设置。
  - 填充用 `--action` 的常态、悬停、按下三色，填充上的前景用 `--on-action`；
  - 原来没有设置的 `checkbox-active`、`calendar-accent-color`、`active-bar` 补上；
  - `--themed-color-item-active-text` 只用在填充上的选中行，改为 `--on-action`；工具栏的激活图标读 `--tv-color-item-active-text`，仍是 `--action`。
  - 当时记的是「所有填充上的前景和作为文字的强调色都在 13:1 以上」，第三轮审查指出这句写过头了：令牌配对的最低值是 12.13:1，红绿按钮、开关和单选框也是反例。更正见下一节。
- 浏览器实测（应用内浏览器，开发服务器）时发现：图表设置对话框的 Ok / Cancel 仍是库的蓝色。三路审查和契约测试都没有发现这一项，因为它们读的是图表库较新的按钮变量 `--themed-color-btn-brand-*`。于是：
  - 扫描了库的全部 CSS，找出所有回退为库蓝色的变量，按「填充 / 前景 / 文字与边框 / 选中底」四类设置；
  - 保留 6 个（`after-market-close`、`post-market`、`replay-mode`、`replay-mode-hover`、`tooltip-wizard-bg`、`unitconversion-active`），理由写进 ADR 0060；
  - 契约测试加了覆盖检查：库 CSS 里新出现的蓝色回退变量，没有设置也不在保留清单里，测试就失败。
  - 改后实测：深色主题 Ok 为 `rgb(237, 238, 242)` 底、`rgb(8, 9, 13)` 字，Cancel 是 `rgb(237, 238, 242)` 描边；已勾选框的底和勾也是这两个颜色。浅色主题 Ok 为 `rgb(21, 23, 30)` 底、白字，已勾选框是墨色底、白勾。
  - 截图保存在会话临时目录，没有进仓库。
  - 仍然是蓝色的：对话框关闭按钮的键盘焦点框（库里写死 `#2962ff`，没有变量）。
- 契约测试的加固：
  - 图表：每个角色在每段只声明一次、全文件只出现两次，样式表里也不能再出现旧的蓝紫色和 `#797f83`。
  - 字体：每个字体面只有一个 `src` 和一个 `unicode-range`；`:lang(` 只出现 2 次、`--font-sans` 只声明 3 次；依赖包的位置改用模块解析来找。
  - 第一批：只检查 `role="alert"` 元素自己的 class，先去掉注释再检查；`--color-on-restricted` 只能声明一次；头部不允许任何形式的手写阴影。
  - 变异检查：审查列出的 10 种绕过写法逐一试过，每种都让测试失败，全部被捕获。
- 改版后的验证（本机，提交前）：全量单测 826 个文件中 825 个通过、1 个跳过，12751 项通过；`typecheck` 退出码 0；`pnpm lint` 检查 1889 个文件无问题；`memory:check` 通过，`memory:test` 12 项通过。浏览器回归没有重跑：这一轮只改了 iframe 样式表、测试和文档。

## 对抗审查第三轮（2026-11-29）

- 对 `df73fe7c` 的窄范围复审（同一模型，`low`）给 6 分。逐条核对图表库 CSS 后，下列发现成立并已修：
  - **P1 红绿按钮。** 共用的 `--themed-color-button-text-color` 被改成 `#08090d` 后，深色主题的红绿按钮约 2.9–3.1:1。根上改回原值（深色 `#ffffff`，浅色 `#000626`，约 5.6–6.9:1），只在主按钮和幽灵按钮的选择器上设 `--on-action`。
  - **P1 开关按下态。** 按下时的轨道 `container-fill-primary-accent-bold` 上是库写死回退的白色滑块，用 `#edeef2` 时只有 1.16:1。改为深色 `#696e73`（5.15:1）、浅色 `#32363d`（12.13:1）。
  - **P1 深色单选框。** 圆心回退色与外环接近，1.28:1。圆心 `radio-checked-bg` 改为 `--on-action`。
  - **P1 覆盖扫描漏项。** 补上 `--tv-spinner-color`（改为中性的 `--tv-muted-fg`）和 `#90bff9` / `#143a87` 系的选中悬停底与高亮文字。扫描改为任何前缀、大小写和三位写法都规范化，并要求四段都有声明。改后又抓到 `popup-element-toolbox-text-active-hover`，一并设置。
  - **P1 记录写过头。** 「13:1 以上」改成令牌配对的实际最低值，并注明这是令牌配对、不是逐个控件实测。
  - **P2 价格单位选中项保留理由不对。** 它的文字有变量 `unitconversion-active-text`，所以底色和文字成对设置，不再保留蓝色。
  - **P2 契约测试的误报与漏报。** 修了这几处：`:lang(` 只统计设置 `--font-sans` 的规则；`onlyDeclaration` 接受没有分号的最后一条声明；横幅不再依赖属性顺序；TSX 只去掉块注释，不再去掉 `//` 行。
  - **P2 ADR 的验证状态。** 改为分开写：已取色的常态，以及没有复核的交互状态。
- 记下、没有修：库里几个变量本身身兼两种角色（`icon-selected-hover`、`highlight-search`），改前就存在；嵌套回退的扫描只检查最内层变量。两项都写进了 ADR 0060。
- 变异检查（本机）：手动做以下改动，每种都让测试失败：
  - 把根上的按钮文字改成 `--on-action`；
  - 删掉作用域按钮规则；
  - 开关按下态改回 `#edeef2`；
  - 删掉单选框圆心；
  - 删掉某一段的加载转圈声明；
  - 在文件末尾追加没有分号的 `.dark { --color-on-restricted: #aa112f }`。
- 收敛情况：三轮审查分数分别为 6.5、6.5、6，每轮都在图表库的 CSS 里找到新的组合。这次改动之后没有再在浏览器里复核，也没有再送审；要不要跑第四轮，交给运营方决定。
- 第三轮修复后的验证（本机，提交前）：
  - 全量单测 826 个文件中 824 个通过、1 个跳过、1 个失败。失败的是 `mobile-agent-sync-modal.test.tsx`，29 项全部超时或找不到元素（5 秒超时）；这个文件和它测的组件自 `9d99f568` 起都没改过，单独重跑 29 项全部通过，与手册记的负载下偶发超时一致。
  - `typecheck` 退出码 0；`pnpm lint` 检查 1889 个文件无问题；`memory:check` 通过，`memory:test` 12 项通过。
- 第三轮修复的浏览器复核（运营方要求「浏览器看一眼」，本机开发服务器 3015，深色主题）：
  - 做法：在图表 iframe 里临时插入带库类名的元素，读完计算样式就移除，没有点击图表里的控件。
  - 结果：主按钮 `#edeef2` 底、`#08090d` 字；红、绿按钮是库原色 `#b22833`、`#056656` 配白字；加载转圈 `rgba(255, 255, 255, 0.78)`；开关滑块白色，按下态轨道变量为 `#696e73`。
  - 没有取到：单选框（它的样式块要等用到它的组件打开才加载，当时没有加载）、开关真实的按下态、浅色主题。复核时运营方也在同一个预览里操作，所以没有再切主题，也没有逐个打开对话框。
- 运营方 2026-11-29 决定对抗审查到第三轮为止，不跑第四轮。
- PR #46 的第一次 CI（head `e800d348`）：只有 `Terminal browser regressions (1/2)` 失败，失败项是 `orderbook-layout.pw.ts` 的阿拉伯语列头。原登记为「只在 Linux 截断」的 `book 2 USDC` 在 261.5、262、263 px 上都没有再截断，期望 3 项、实际 0 项。越南语在 Linux 上通过，印证了之前删除越南语登记是对的。这里的原因推测是：Plex 下拉丁单位 `(USDC)` 变窄了。处理是删除阿拉伯语登记，`CUT_UNIT_EXCEPTIONS` 现在为空；`orderbook-layout.md`、CHANGELOG、ADR 0060 已同步。其余检查全部通过：两片单测、静态检查、两份生产构建、官网构建、浏览器回归第 2 片。

## 收尾（2026-11-29 补记）

- **推送与合并**：运营方批准后推送分支，开了 [PR #46](https://github.com/haoyu8962-netizen/sairn/pull/46)，并为它开启了 Auto-fix。
  - 第一次 CI（head `e800d348`）只有浏览器回归第 1 片失败，原因是阿拉伯语列头那条登记已经过期，处理见上文。
  - 修复提交 `4e742f6c` 推送后，CI 八项全部通过。合并前读过 PR 的评论区，没有审查意见，也没有机器人评论。
  - 运营方回复「合并」后，用普通合并提交（`--merge --match-head-commit 4e742f6c`）并入 `main`，合并提交是 `278261c9`，父提交为 `21729a45` 和 `4e742f6c`。`gh pr merge` 当时报了 TLS 握手超时，随后查询确认 PR 状态为 `MERGED`，`origin/main` 指向 `278261c9`。
- **状态**：两批改动、三轮审查后的修正和本记录都在 `main` 上。没有发布：线上仍是 `cloudfront-2026-11-15-p42`，改动要随下一次 `cloudfront-*` 发布才上线。
- **仍待验证**：
  - 账户表格套件 `test:browser:account-tables` 不在 CI 里，持仓表「Position Value」在 Linux 上的读数还没有；
  - 真机、Safari / Firefox；
  - 图表的单选框、浅色主题下第三轮修复的效果，以及悬停、按下、禁用、焦点等交互状态。
- **后续可做**：
  - TradingView 自定义调色板（`--chart-accent`）是否改色；
  - `font-market-close` 改名为 `font-sans`；
  - 二维码扫描框遮罩的令牌；
  - 图表库里几个身兼两种角色的变量。
