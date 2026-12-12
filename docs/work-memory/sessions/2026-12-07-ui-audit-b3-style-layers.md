<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-ui-audit-b3-style-layers",
  "date": "2026-12-07",
  "title": "UI 审查修复批 3：样式层与令牌",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "docs-governance"],
  "summary": "修三条样式层缺陷：react-grid-layout 样式表改为导入 vendor 层（位于 base 与 components 之间），应用自己的缩放占位与手柄样式生效；亮色禁用交易按钮文字由白色改为 var(--text-weak)，对禁用填充 5.18–5.35:1；无效的 scrollbar-none 换成 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden。加三条契约测试与浏览器验收；未推送、未开 PR。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": ["17a440e07", "021b016da", "9055d1339", "76d7e818d", "109ac00a6", "c18883ffd", "0b47c3b30", "f8b6a5773", "3b6d2452d"],
  "sources": [
    { "path": "apps/terminal/src/styles.css" },
    { "path": "apps/terminal/src/lib/tests/third-party-css-layer-contract.test.ts" },
    { "path": "apps/terminal/src/lib/tests/trading-cta-disabled-contrast-contract.test.ts" },
    { "path": "apps/terminal/src/lib/tests/hidden-horizontal-scrollbar-contract.test.ts" },
    { "path": "apps/terminal/tests/browser/desktop-grid-layout.pw.ts" },
    { "path": "apps/terminal/tests/browser/account-tables-scrollbar.pw.ts" },
    { "path": ".claude/rules/design-tokens.md" },
    { "path": "docs/desktop-grid-layout.md" }
  ],
  "supersedes": []
}
-->
# UI 审查修复批 3：样式层与令牌

## 背景与范围

同步记录，没有任务标识（`thread: null`）。总控会话 2026-12-07 按已获运营方确认的 UI/UX 审查规划派出「批 3 · 样式层与令牌」，在独立工作树、分支 `fix/ui-audit-b3-style-layers`（基线 `35cb02cbd`）上修三条：D-R1（`react-grid-layout` 样式表未分层）、#2 / D-R10（亮色禁用交易按钮文字对比度）、D-R6 中的 `scrollbar-none` 部分。审查报告与复核读数在未入库的 `docs/terminal-ui-ux-audit-2026-12-07.md` 与 `.worklog/ui-ux-audit-2026-12-07/`，本记录只引用其中的读数，不把它们当指令。D-R6 的其余项（progress、summary marker、系统 title 气泡、自动填充、选区）与 `@media (pointer: coarse)` 16px 输入规则不在本批范围，原样未动。

## 结论与依据

- **D-R1**：`styles.css` 首行声明 `@layer theme, base, vendor, components, utilities;`，库样式表以 `layer(vendor)` 导入。依据 CSS Cascade 5：未分层的普通声明高于任何层，所以库的 `background: red`、`opacity: 0.2` 与手柄 `rgba(0,0,0,.4)` 压过了应用 `@layer components` 里的占位与手柄规则。`vendor` 放在 `base` 之后，库规则仍高于预置样式与应用的 `@layer base`（`*` 的边框色、滚动条），定位、过渡、`user-select`、z-index 与手柄几何不变；放在 `components` 之前，应用规则胜出。用 `@tailwindcss/node` 4.1.18 编译核对：产物里库规则落在 `@layer vendor { … }`，层顺序为 `properties, theme, base, vendor, components, utilities`。浏览器夹具里另外直接导入库样式表的五处（同时也加载了应用样式表）删掉了重复导入，否则夹具会回到旧的层叠。
- **#2 / D-R10**：只改亮色 `--trading-panel-on-disabled`：`#ffffff` → `var(--text-weak)`（与 `text-fg-muted` 同一个墨色），没有新字面色值。暗色保持 `var(--icon-neutral)`。候选读数（文字合成到各自填充上）：`--icon-neutral` 4.22–4.34:1 不过线；`--trading-panel-text-muted` 3.78–4.05:1 不过线；`--text-weak` 5.19–5.35:1；`--trading-panel-text-strong` 约 10:1，过深，像可用态。选 `--text-weak`。填充未改。
- **D-R6**：全仓 `git grep scrollbar-none`，终端与 UI 包里只有 `mobile-positions-tab.tsx:169` 一处（官网用 Tailwind 4.3，原生支持，不在范围）。终端构建用 Tailwind 4.1.18，没有 `scrollbar-*` 工具类，所以这个类不产生任何 CSS。换成仓库既有写法 `[scrollbar-width:none] [&::-webkit-scrollbar]:hidden`，不另定义 `@utility`：既有契约与三处同类滚动条已用这一写法，两套并存会让规则不唯一。

## 验证与限制

验证都在本分支工作区（基线 `35cb02cbd` 加本批改动）上于 2026-12-07 运行；数字以最终报告为准，此处记录要点：

- 红灯前置：三条新契约在基线 `styles.css` 与组件上运行，4 条用例失败（禁用文字两条 1.576:1、未分层导入一条、`scrollbar-none` 一条），修复后 21/21 通过。
- 变异：对照变异（亮度公式去掉红色通道）变红；回退未分层导入、把 vendor 放到 components 之后、删掉层顺序声明、回退白色文字、边界值 `--icon-neutral`、禁用卖出填充等于可用填充、回退 `scrollbar-none`、UI 包新增 `md:scrollbar-thin`、模块里 `import "react-grid-layout/css/styles.css"`、合成忽略 alpha、多一条未分层例外导入，全部变红；还原后全绿。
- 浏览器验收（`CI=1`，打包的 Chromium；首轮提交 `17a440e07` 的读数，复审修订见下文「复审修订」）：`desktop-grid-layout.pw.ts` 新增用例经真实 `styles.css` 渲染（`desktop-grid-styles.html`），亮/暗两主题 × 1440/1100/1001px，读缩放中的占位背景、边框与透明度，读手柄与其 `::after` 的几何与颜色、悬停后透明度 0.8；禁用 CTA 用真实 `TradeCtaView` 读四种变体在桌面与手机两种尺寸下的计算色：亮色 5.18–5.33:1，暗色 5.598:1；可用/禁用填充对比亮色买 4.93、卖 4.28、中性 11.36、受限 10.18，暗色买 1.23、卖 1.24、中性 1.21（暗色的禁用与可用区别主要靠文字颜色与填充色相，本批未改暗色）。`account-tables-scrollbar.pw.ts` 在 390/375/320 读手机仓位筛选条的 `scrollbar-width: none`、原生滚动条高度 0、仍可横向滚动。**更正**：首轮的「双主题」不成立，夹具只改根 class，持久化设置 store 随后按缺省设置改回 `dark`，三例「亮色」实际渲染为暗色（复审发现 3）；复审修订后改为经 `global-settings-v2` 初始化主题并先断言根 class。
- 浏览器变异：把库样式改回未分层并把亮色文字改回白色，`desktop-grid-layout.pw.ts` 新增用例 7 条变红（手柄 `opacity` 读到 0、角标读到 `rgba(0, 0, 0, 0.4)`，亮色禁用文字读到 1.483–1.587:1），暗色 CTA 用例保持绿；把 `scrollbar-none` 改回去，`account-tables-scrollbar.pw.ts` 读到 `scrollbar-width: thin` 变红。
- 生产构建（固定身份 `startup-guardrail-baseline`，无 `.env.local`）：配对关 total +3,607 / 10,000，配对开 +6,578 / 10,000，两态均过包体门；产物 CSS 里层的首次出现顺序为 `properties, theme, base, vendor, components, utilities`（lightningcss 去掉了层顺序声明，但块的先后保持同一顺序）。CSS 改动的字节增量没有和基线成对构建，未做归因。
- 限制：桌面缩放与 CTA 悬停／按下用的是 Playwright 协议鼠标（`mouse.move/down/up`、`hover()`），320px 横向滚动用协议滚轮；主题存储、滚动条的溢出探针节点与 `scrollLeft` 是脚本注入；颜色读数来自真实 Chromium 的计算样式，对比度是在色值上合成计算，不是真人拖动、目视或像素测色；只测了 Chromium，没有 WebKit/Firefox；`pointer: coarse`、横屏视口与真机没有跑；Windows 的经典滚动条没有测。

## 后续与替代关系

- 暗色主题禁用与可用填充的对比只有 1.2:1 左右，可读性靠文字颜色区分；是否需要调暗色禁用填充留给运营方决定（本批范围只限亮色）。
- 其他第三方样式表若以后进入终端，按 `design-tokens.md` 的 Third-party stylesheets 一节导入 `vendor` 层；契约会拦截未分层导入与模块内导入。
- D-R6 的其余项与 `pointer: coarse` 输入字号规则仍待运营方决定，见审查规划。

## 复审修订（2026-12-07，gpt-6.2-sol 对抗复审「需小修后通过」）

复审全文在未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b3-gpt-6.2-sol.md`。逐条先复现再改，追加一个新提交（不 amend）：

1. **禁用 CTA 悬停／按下对比度跌破 4.5:1（major，基线已有行为）**：协议 `hover()`／`mouse.down()` 后复现亮色买入 5.331 / 4.257 / 3.435（与复审一致）。`trade-cta-view.tsx` 非 cyan 分支的 `hover:opacity-90 active:opacity-80` 改为 `hover:not-data-disabled:opacity-90 active:not-data-disabled:opacity-80`，可用按钮的反馈不变（浏览器读到可用买入悬停 0.9、按下 0.8）。浏览器用例改为在 `bg-surface` 与 `bg-modal` 两种真实底色、LTR 与 RTL、桌面与手机尺寸、双主题下，按元素链上的有效 opacity 重算静止／悬停／按下三态的最终对比度；修后全部三态亮色 5.176–5.331:1、暗色 5.598:1。契约新增：CTA 源码里的 hover／active `opacity-*` 必须带 `not-data-disabled`。`trade-form-views.test.tsx` 原先要求 `TradeCtaView` 与共享 `Button` 的类完全一致，改为允许这两个类的守卫差异。共享 `@sairn/ui` 填充 `Button` 自身同样在禁用时淡出，不在本批边界内，留给运营方。
2. **层契约漏掉更早的错误层声明**：契约改为计算每个入口样式表（跟随一方导入）第一次确立的层顺序，并要求 `theme, base, vendor, components, utilities`；浏览器用例另从 CSSOM 读首次出现顺序。
3. **手机滚动条亮色用例实际是暗色**：见上文更正。
4. **CTA 浏览器检查只有一种底色、没有独立 opacity**：见第 1 条。
5. **源码契约解析边界窄**：CSS 改用仓库内的小型解析器（`harness/css-source.ts`：去注释、认字符串、列出 at-rule 与样式规则），`@import` 只接受顶层 `@import "<path>"` 加可选 `layer(<name>)`，路径先解析到文件（相对路径进入 `node_modules` 算第三方），`url(...)`、站点绝对路径与无法解析的写法一律失败；扫描范围加入浏览器夹具的样式与模块。模块改用 TypeScript AST：静态导入／再导出、`import()` 与 `require()` 的字符串和模板字面量、`import.meta.glob`、`new URL(..., import.meta.url)`，计算出的引用文本含 `.css` 也失败；注释不再误拒。唯一登记的模块例外是只测几何、不加载应用样式表的 `desktop-grid-layout.fixture.tsx`。主题令牌在同一主题选择器下重复声明（同块或后续块）即失败。滚动条契约改为用 AST 读字符串与模板片段，只接受无变体的 `[scrollbar-width:none]`、`[&::-webkit-scrollbar]:hidden` 与真实 `@utility` 定义；注释里的伪 `@utility` 不算。覆盖不到的：包子路径导出解析到 CSS 而说明符不含 `.css`，以及由非字面值计算出的类名；渲染兜底分别是浏览器的层顺序／占位读数与手机滚动条用例。
6. **旧 sRGB 分段点**：改为 `0.04045`，补 50% 白覆黑每通道 127.5、25% 63.75 与一组彩色中间 alpha 的精确值，以及两个分段点之间（10.2）与之上（10.4）的通道样本。

复审修订的验证、变异与构建读数见本批最终报告；文档（`design-tokens.md`、`style-ui-guide.md`、`AGENTS.md`、`CHANGELOG.md`、`docs/desktop-grid-layout.md`）的 4.5:1 保证已写明适用状态（静止、悬停、按下）与背景（`bg-surface`、`bg-modal`），`AGENTS.md` 的「never override」改为只就普通声明而言。

## 第二轮复审收口（2026-12-07）

第二轮复审（未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b3-round2-gpt-6.2-sol.md`）确认产品行为全部通过，剩余问题都在源码契约的解析边界与浏览器规格的覆盖上。按手册 §7「审不收敛时」收口：让保证落在渲染兜底上，源码契约对读不懂的写法一律失败，不再逐个补写法。本轮只改测试、夹具、测试基础设施与文档。

- **CSS 读取器**（`harness/css-source.ts`，新增 `css-source.test.ts`）：非小写的 at 规则名（`@IMPORT`、`@LAYER`）、at 规则里的转义（`@\69mport`）、文件末尾缺分号的语句、花括号或字符串不闭合，一律抛 `UnreadableCssError`。**更正（第四轮）**：这一版并不校验圆括号与方括号，「括号不闭合一律抛」的说法不成立，第四轮才补上。声明按字符串与括号边界切分，选择器列表按顶层逗号切分，`@theme` 等 at 规则块里的声明也记录下来。
- **层契约**：受管层（`theme/base/vendor/components/utilities`）不得在 `@media`、`@supports`、`@container`、`@scope`、`@starting-style` 里出现；样式路径按构建的解析方式落到实际文件（`@/`、`@sairn/ui/globals.css`、去掉查询串、裸包到安装文件或 `style` 导出），位于 `node_modules` 下即算第三方，解析不到文件即失败；模块扫描加入 `.js/.jsx/.mjs/.cjs/.cts`、`globEager`，并在非测试模块里把「以 `.css` 结尾且解析到第三方文件的字符串」也算作引用。浏览器的 CSSOM 子检查现在会进入当前命中的 `@media`/`@supports` 与 `@container`。
- **令牌契约**：同一主题下，选择器列表中任一项落在根元素上（`:root`/`html` 加 `.light` 或 `:not(.dark)`；`.dark` 可带 `:root`/`html`）或 `@theme` 块，都算一次声明，重复即失败；CSS 字符串里的同名文本不再误报。
- **CTA**：禁用态保证限定为「调用方显式传 `disabled`」。新增 `trade-cta-disabled-marker.test.tsx`，检查四种变体的 `data-disabled` 标记，并要求三个生产调用点都传 `disabled`、其后没有展开属性。契约里的交互态透明度检查改为按类名 token 判断（含任意值与额外变体）。浏览器规格加跑真实 390px 视口，并在读取按钮计算出的 `transition-delay + transition-duration` 之后再量。
- **滚动条**：真实 `@utility scrollbar-…` 块允许使用；直接断言手机仓位筛选条带两个隐藏类；浏览器规格补读 `::-webkit-scrollbar` 的 `display`。
- **文档**：`design-tokens.md` 写明每条源码契约接受的唯一写法、读不懂即失败的范围，以及对应的渲染兜底。

全量 Vitest 本轮未跑：机器上同时有其他批次，按总控安排留到空闲时补。上一次全量（提交 `021b016da` 时）的 45 条失败均为负载型超时，失败的 9 个文件单独重跑后全部通过。

**第三轮提交 `9055d1339` 的执行范围**：跑了受影响的 Vitest 文件（18 个文件 237/237）、`vite-development-cache`、网格与手机滚动条两份浏览器规格、`pnpm check`、`pnpm typecheck`、`memory:check`/`memory:test`、`git diff --check`。**未运行**：双开关生产构建、`perf:startup`、Lambda/CSP（该提交只含测试、测试基础设施与文档，不改产物），以及全量 Vitest（机器上同时有其他批次）。本记录前文的包体与构建读数来自第一、二轮（`17a440e07`、`021b016da`），不是第三轮的执行结果。

## 第三轮复审收口（2026-12-07）

第三轮复审（未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b3-round3-gpt-6.2-sol.md`）没有发现产品回归，剩下的都是测试覆盖与文档表述。本轮只改测试、测试基础设施、夹具与文档。

- **夹具主题**：`desktop-grid-styles.html` 改为经持久化设置 store（`global-settings-v2`）初始化主题，根元素带生产的 `light` / `dark` 类；每个主题格先断言根类与 `body` 的计算背景，再量。
- **动画**：CTA 悬停、按下后，对按钮及其祖先逐个调用 `getAnimations({ subtree: false })`，任何触及 `opacity`、`color`、`background-color` 的动画或过渡都算失败；等它们全部 `finished`（上限 3 秒）后再读数。
- **占位边框**：四边都断言 `solid` 与 `1px`。
- **CSSOM 检查**（`tests/browser/style-guards.ts`）：不依赖采样宽度。遍历全部样式表规则，无论 `@media`、`@supports`、`@container` 条件当前是否命中都进入（`@container` 不判断容器条件）；剥掉伪元素与状态伪类后用 `element.matches` 判断能否作用于真实节点。凡给受保护属性赋值、又既不是节点自身类名、也不在登记表里的规则，一律报出。适用对象：禁用 CTA、网格占位、手机仓位筛选条，以及经真实视图挂载的收藏币条、市场信息条、桌面账户表头。登记表逐条带理由与条件。节点自身类名的无条件规则不在这条检查里，只能靠采样宽度下的计算值拦截；内联样式同理。
- **读取器**：校验圆括号与方括号栈（未闭合、交叉都抛）；值为 `{}` 块的自定义属性明确拒绝；补普通嵌套的正向断言（父、子规则各保留自己的声明）。支持的语法清单写进 `design-tokens.md`。
- **包解析**：子路径的 `exports` 是条件对象或模式、子路径未导出、或包有 `browser` 重映射时，判为「读不懂」直接失败，不再猜测。文档把「按构建方式」改为实际支持的解析子集，并写明 `?raw` 与普通路径字符串会被有意拒绝。
- **调用点**：扫描终端全部生产模块，按每个模块对组件的导入（含别名）找出 `TradeCtaView` 的全部 JSX 用法；未登记的文件失败；`disabled` 为字面 `undefined`、`null`、`false` 时失败；再导出、命名空间导入或把组件当作值传递，都按「读不懂」失败。渲染测试改用非空的外传 `data-disabled`。
- **令牌**：令牌声明在提及 `:root`、`html`、`.light`、`.dark` 但读取器无法归位的选择器下（如 `:is(:root:not(.dark))`）时失败；sRGB 分段点补 `0.04045 × 255` 及其两侧 `±0.0001` 的固定断言。

本轮执行范围与结果见本批第四轮报告。**未运行**：双开关生产构建、`perf:startup`、Lambda/CSP（本轮同样不改产物）。

**第四轮提交 `76d7e818d` 的全量 Vitest**：命令 `pnpm --filter @sairn/terminal test --maxWorkers=4`（沙箱外运行；同时有其他批次在本机跑测试），863 个文件通过、1 个跳过，13968 条用例通过、1 条跳过，无重试、无失败。

## 第四轮复审收口（2026-12-08）

第四轮复审（未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b3-round4-gpt-6.2-sol.md`）指出的仍是测试覆盖与文档边界。本轮只改测试、测试基础设施、夹具与文档。

- **读取器**：不带引号的 `url(...)` 按 CSS 的 url 记号整体读到第一个未转义的 `)`（数据 URL、`[`、`\)` 不再误判）；未闭合或含引号、`(` 的抛错。没有冒号或名字不是属性名的声明抛错。
- **CTA 对比度**：改为从实际承载文字节点的元素读颜色，并乘上它到按钮之间各层的 opacity 与填充（`tests/browser/cta-contrast.ts`）；没有文字的按钮直接失败。
- **真实面板**：新增 `trade-cta-real-panel.pw.ts`（独立配置，端口 4352，独立 Vite 缓存），用下单夹具把账户快照设为加载中，在 1440 / 390px、双主题下量真实 `TradePanel` 与 `MobileTradeView` 的静止态，另有一格在 `prefers-reduced-motion: reduce` 下量；不碰批 2 的下单规格。
- **占位**：断言计算出的 `background-image` 为 `none`。
- **CSSOM 检查**：补读 `CSSNestedDeclarations`（归到父选择器）与 `document.adoptedStyleSheets`；登记项加来源（样式表与层路径）和声明值；「节点自身类名」豁免只限 `utilities` 层，React Grid Layout 自己的占位规则改为按值登记。滚动取样改为样本内唯一的横向滚动元素，并断言恰好一个。新增自检用例注入嵌套声明、分层的 `*` 规则、值相同但未分层的规则与 adopted 样式表，要求逐条报出。
- **文档**：写明检查只读能作用于节点本身的规则（祖先上的遮罩、透明度只靠渲染读数）、`:is()/:where()/:not()` 里的状态伪类与 `@scope` 的根和界限不保证、动画检查看不到伪元素动画、视图过渡和自定义属性动画；调用点扫描看不到 `React.lazy(import())` 与 `packages/`；`browser` 字段只拒绝对象映射；不以 `.css` 结尾的说明符在解析前即跳过。

本轮执行范围与变异结果见本批第五轮报告。**未运行**：全量 Vitest（本轮只改测试与文档，按总控安排不再跑）、双开关生产构建、`perf:startup`、Lambda/CSP（不改产物）。

## 第五轮复审收口（2026-12-08）

第五轮复审（未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b3-round5-gpt-6.2-sol.md`）确认产品修复的直接回退全部被拦下；本轮按总控要求不再加新检查机制，只修列出的问题。改测试、测试基础设施、测试配置、CI 接线与文档，不改产品文件。

- **真实面板入口**：`apps/terminal/package.json` 加 `test:browser:trade-cta`；`.github/workflows/slider-browser.yml` 末尾加一个与其他配置同样分片的步骤；`AGENTS.md` Verification 与 `design-tokens.md` 写上命令。`scripts/ci-workflows.test.mjs` 无需改动，仍全部通过。
- **对比度读取**：按 CSS 的分组合成计算（每个元素的底色与内容先成组，再按自身 opacity 合成到父层）；复审的 0.7 分组像素对照（4.259:1）固化为用例。
- **标签识别**：只算实际绘制的文本（有非零尺寸的盒子且 `visibility: visible`），不算 SVG `<title>`/`<desc>`；没有就失败。字形色取 `-webkit-text-fill-color`，并加入受保护属性；`background-clip: text` 与背景图下的文字直接失败。
- **读取器**：`--:` 改为拒绝；转义属性名、非 ASCII 自定义属性名、含 `/*` 的无引号 URL 写明为有意拒绝的合法写法并各有用例；冒号检查与属性名检查各断言自己的错误信息。
- **文档**：登记表按层和值精确匹配的代价、两条不覆盖项（同层同值的第二张样式表、承载文字的子节点上的延迟淡出）。

`tests/browser` 不在 Biome 的检查范围内，新增的浏览器规格与辅助文件（含 `cta-contrast.ts`）没有被 lint。**未运行**：全量 Vitest、双开关生产构建、`perf:startup`、Lambda/CSP（本轮改了 `package.json` 的脚本与工作流，但不改产物）。

## 第六轮复审收口（2026-12-08）

第六轮复审（未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b3-round6-gpt-6.2-sol.md`）。本轮只改测试、测试辅助、测试配置与文档，不改产品文件，也不扩展样式模型。

- **更正（第五轮记录）**：报告里「把读取函数改回逐层衰减填充后得到 8.456」不是上一版实现的读数。复审原样加载 `109ac00a6` 的读取器得到 4.891393；8.455918 是我做的另一种数值变异（直接拿未衰减的字形灰度 190 对 35）。原句保留。
- **标签墨迹**：`cta-contrast.ts` 加 `ctaLabelInkPixels`（照抄批 2 规格里的取墨迹做法，不导入、不改那份文件），在真实面板五格与网格 CTA 矩阵每个禁用变体的静止态断言墨迹像素大于 0；有效 alpha 为 0 的文本节点不再算标签。
- **承载面背景图**：承载面自己的 `background-image` 也拒绝，有专用报错。
- **读取器**：注释与无引号 URL 在同一遍扫描里判定，函数名必须正好是 `url`，URL 主体跳过转义。
- **关键帧**：带厂商前缀的属性名归一化（`webkitTextFillColor` → `-webkit-text-fill-color`）。
- **自检**：每个拒绝条件各有只触发它自己的样本；CSSOM 自检加字形填充声明；两个新的像素对照样本，期望值来自本提交写测试时对这两个元素截图取到的灰度（141 / 40 与 128 / 64），与复审在它自己的样本上读到的 142 / 41、128 / 64 不是同一组元素。
- **配置**：真实面板配置的测试时限 30 秒（默认）→ 120 秒，导航时限（未设）→ 120 秒，`expect` 5 秒（默认）→ 30 秒；`webServer` 120 秒不变。
- **文档**：`design-tokens.md` 新增「Disabled CTA label reader」列举表；`tw-animate-css` 的允许集合补上 `@custom-variant`。

**未运行**：全量 Vitest、双开关生产构建、`perf:startup`、Lambda/CSP（本轮只改测试、测试配置与文档，不改产物）。

## 第七轮复审收口（2026-12-08）

第七轮复审（未入库的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b3-round7-gpt-6.2-sol.md`）列出五处小改，本轮只改测试辅助、测试与文档：承载面自己的 `background-clip: text` 也拒绝（专用报错）；`display: contents` 的元素不参与分组透明度与底色；非 `rgb()`/`rgba()` 形式的计算色保持失败并写进列举表；`url` 前缀的标识符边界把非 ASCII 码位算作标识符字符；墨迹框按每个文本框与按钮的非空交集合并；真实面板配置的时限说明只写实际数值。**未运行**：全量 Vitest、生产构建、`perf:startup`、Lambda/CSP（不改产物）。

**更正（第八轮复审）**：上一段说「`display: contents` 的元素不参与分组透明度与底色」，实际只在按钮到文字的层链里跳过；选承载面和检查承载面及其上层时不跳过（无盒包装可能被选作承载面，承载面以上的无盒元素透明仍被拒绝），已写进列举表「Not covered」。同一层链里，无盒元素上的 `background-clip: text` 与背景图不触发拒绝，已写进「Refused」并加两条正例。原句保留。

**更正（第九轮复审）**：上一条更正把无盒跳过的范围写成「按钮到文字的层链」，仍然偏窄。跳过发生在 `layersDownTo` 走过的整条层链里：从所选承载面的下一层沿父元素一直到承载文字的元素，所以按钮上方、承载面下方的祖先也在其中，也会被跳过（透明按钮与承载面之间的 `display: contents; opacity: 0` 包装读作 opacity 1）。选承载面以及检查承载面和其上层时不跳过，这一点不变。列举表与函数注释已改为这个范围。原句保留。

**提交 `3b6d2452d` 与本提交的执行范围**：两次都跑了 `pnpm check`、`pnpm typecheck`、`pnpm memory:check`、`pnpm memory:test`、`git diff --check`；`3b6d2452d` 另外跑了改到的 Vitest 文件加本批契约文件（57/57）和 `desktop-grid-layout.pw.ts` 整份（17/17）。**未运行**：真实面板（`test:browser:trade-cta`）、`account-tables-scrollbar.pw.ts`、`node --test scripts/*.test.mjs`、全量 Vitest、双开关生产构建、`perf:startup`、Lambda/CSP。原因：`3b6d2452d` 只改文档、样本和单测，本提交只改注释和文档，两者都不改产物，也不改真实面板、滚动条或 CI 脚本用到的代码，总控对这两轮没有要求这些门禁。
