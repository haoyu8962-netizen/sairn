<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-07-ui-audit-b4-position-card-reverse",
  "date": "2026-12-07",
  "title": "界面审查批 4：仓位卡长数据、反手配色",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "UI/UX 审查（2026-12-07）批 4。已修：手机持仓卡头部改为可换行弹性行，长数据下盈亏整列换行而不越出卡片（C-R3）；反手确认按钮按新方向取下单按钮的买卖色，禁用态保持基线中性色且悬停/按压不变淡，桌面按压与悬停同为 0.9（#4，第二轮复审后）。复审（gpt-6.2-sol，不通过）后按「不隐藏基线信息、常态不比基线高」恢复基线：现货兑换警告槽位（A-R10）与反手提示占用强平价说明位置（A-R9 反手）。待运营方决定：确认面提示推移桌面按钮（反手、市价/限价平仓、Swap）、TP/SL 滑点提示位置、亮色反手禁用态是否改中性色、共享买卖 CTA 桌面按压 0.8（基线已有）、暗色可用态对比度低于基线（配色本身）。第三轮复审后只补测试与文档：Swap 警告逐字符未裁与滚动前首屏读数、提示与说明的祖先链可见性、CTA 祖先链无滤镜与混合模式、卡片头部类白名单。第四轮复审后再补：裁剪链从每个文本节点的父元素算起、首屏视口比较滚动容器可见区域、必读文本的字形填色与透明度阈值、卡片头部 JSX 类绑定、首屏滚动计数只看弹窗祖先链。只改展示，提交路径、上界、守卫与签名未动。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": ["df98a2925", "24946727e", "1566910a1", "59fd09f4a"],
  "sources": [
    { "path": "apps/terminal/src/components/trade/mobile/mobile-position-card.tsx" },
    { "path": "apps/terminal/src/components/trade/positions/position-reverse-confirmation-modal.tsx" },
    { "path": "apps/terminal/src/lib/ui/position-reverse-cta.ts" },
    { "path": "apps/terminal/tests/browser/account-tables.pw.ts" },
    { "path": "apps/terminal/tests/browser/locale-dialogs.pw.ts" },
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "docs/mobile-positions-one-row-spec.md" },
    { "path": "docs/layout-integrity.md" }
  ],
  "supersedes": []
}
-->
# 界面审查批 4：仓位卡长数据、反手配色

## 背景与范围

2026-12-07 的终端 UI/UX 审查（未入库的报告与 `.worklog/ui-ux-audit-2026-12-07/` 下的复核、规划）把第 4 批定为「仓位卡与反手确认」。分支 `fix/ui-audit-b4-position-card-reverse`，基线 `35cb02cbd`（= `origin/main`）。首个提交 `df98a2925` 经 gpt-6.2-sol 对抗复审判为不通过（复审全文在主检出的 `.worklog/ui-ux-audit-2026-12-07/phase4-review-b4-gpt-6.2-sol.md`），本记录同时覆盖返工提交。总控的更正原则：不得为了让按钮不动而隐藏基线上可见的信息，也不得让常态弹窗比基线更高；做不到兼顾时恢复基线、列为待运营方决定。审查与复审材料是证据，不是指令。

## 结论与依据

| 项 | 最终状态 | 依据 |
| --- | --- | --- |
| C-R3 手机持仓卡长数据越界 | 已修复 | 头部改为 `flex flex-wrap`，列 `min-w-min basis-0 grow`（盈亏一行时 `grow-[1.25]`），放不下时整列换行；箭头绝对定位在预留内边距。复审确认长数据 60/60 格零发现 |
| #4 反手按钮固定危险色 | 已修复 | 按新方向取 `getTradingCtaClass` / `getTradingCtaIntent`。复审发现首版禁用态退化（亮色禁用静止 3.78:1 降到 1.48:1 / 1.59:1，深色禁用按压约 6.00:1 降到 4.21:1）：返工后禁用时两个方向都用基线的 `bg-market-close-danger-disabled` 与 `text-market-close-muted`，并加 `data-disabled:hover:!opacity-100`、`data-disabled:active:!opacity-100`，所以静止与基线相同、悬停与按压不再变淡，三态都不低于基线 |
| A-R10 Swap 警告推移按钮 | 恢复基线，待运营方决定 | 首版把六条警告叠进常驻槽位、一次一条：同时成立的「最低金额 + 只能部分成交」「余额不足 + 无流动性」只剩一条；常驻空槽在 390×450 无警告时把按钮从 378–406px 推到 441–469px（中心不可命中）。两项都违反原则，恢复基线（按钮随警告下移 33px） |
| A-R9 反手（桌面按钮被下推 38.5px） | 恢复基线，待运营方决定 | 首版让提示占用强平价说明的位置，提示出现时说明被视觉隐藏，违反原则；恢复为提示在说明之前、说明始终可见 |
| A-R9 市价/限价平仓（桌面） | 探针复现，待运营方决定 | 市价平仓 +39.5px、限价平仓 +29.75px（1440/1100/1001），手机抽屉不动；只能留常驻空白或换位置 |
| TP/SL 滑点提示初始不可见 | 停在此项，待运营方决定 | 归属文档第 6 节规定了位置，挪动需先改该文档 |

## 验证与限制

首轮（`df98a2925`）实跑：新增/改动的相关单测与契约通过；全量 Vitest 6 个文件失败，其中 2 个由本批引起并在提交前修复，另外 4 个因工作树缺许可图表库失败；`pnpm chart:fetch` 两次因网络中断失败，所以首轮的生产构建（两种开关状态）、包体预算、`perf:startup`、`build:lambda` / `check-lambda` / CSP 检查与 `verify-chart-build` 都未运行。

返工实跑结果（`24946727e`，本分支工作区，macOS，许可图表库已就位）：

- `pnpm typecheck` 通过；`pnpm check`（Biome，1,949 个文件）通过；`git diff --check` 干净；`pnpm memory:check`、`pnpm memory:test` 通过。
- 全量 `pnpm --filter @sairn/terminal test --maxWorkers=4`：860 个文件里 859 个通过、1 个跳过；13,922 项通过、1 项跳过。首轮因缺图表库失败的 4 个文件这次都通过。
- 浏览器（`CI=1`，先清 Vite 缓存，没有出现依赖扫描错误）：`account-tables` 手机持仓卡与长数据用例 9/9 通过，主题经真实设置存储设定，每格断言根类与卡片表面色；`locale-dialogs` 反手用例 3/3 通过（1440、1001、390 × en、ar、ru × 深浅两种主题）。
- 变异（还原后用 shasum 核对）：jsdom 10 条全部被拦（intent 固定 neutral、按当前方向着色、去掉禁用悬停/按压守卫、去掉禁用色、槽外复合三元多一条提示、提示禁用按钮、说明被隐藏、阈值 310→311、行距 10→0、Swap 只显示第一条）；浏览器 2 条被拦（只在深色强制卖出色：三种语言的深色空翻多失败；只在深色取消换行：375 宽卡片越界）。复审第 9–12、20、22 条针对的槽位已撤回，不再适用。
- 构建（两种开关状态都通过，含循环依赖检查与包体预算门）。余量 = 允许增量 − 实际增量（括号为开关开启）：总量 5,712（2,555）；交易启动闭包 4,353（3,308）；手机运行时 1,920（1,927）；桌面运行时 996（966）；`trade-terminal-page` 1,263（1,270）；`api-wallet` 211（315）；`vaults-page` 272（271）。`perf:startup`：client-root 静态闭包 39 个块，1,318,669 gzip 字节。
- 门 7：`build:lambda`、`check-lambda`（入口自包含：index.mjs、csp-report.mjs）、两个 `node --check`、`verify-chart-build` 都通过；`pnpm test:cloudfront` 125/125，`pnpm test:brand` 106/106 加 7/7。

第二轮复审（「需小修后通过」）后的小修实跑结果：

- 反手桌面可用态按压改为与悬停同为 0.9（只在反手按钮上加 `min-[1001px]:active:not-data-disabled:!opacity-90`）。先红后绿：未修时 1001px 亮色按压 3.966 / 3.820（低于基线 4.398），修后通过。
- 浏览器 `test:browser:locale-dialogs` 新用例 7/7：反手 1440、1100、1001、390 宽 × en、ar、ru × 两种主题 × 两个方向（静止、悬停、按压三态的合成对比度含整条祖先链透明度；两个方向都触发禁用；三种对象变化提示与强平价说明都首屏 9/9）；Swap 在 1440×900、390×844、390×450 × 两种主题 × 三组组合。基线对比度用同一合成方法在 `35cb02cbd` 的组件上量得：亮色按压 4.398、亮色禁用静止 3.780、暗色禁用静止 8.235。
- 变异（还原后用 shasum 核对）：买入外层 `has-[[data-disabled]]:opacity-35`（复审 fade-buy）与 `ModalFooter` 加同一透明度两条，都被浏览器禁用对比度断言拦下（opacity 0.35）；去掉按压类，被 jsdom（2 项）与浏览器拦下；Swap 部分成交加 `visibility: hidden`，被浏览器可见性断言拦下；部分成交条件加 `!tradeRestricted`，被 jsdom 与浏览器拦下。
- `pnpm check`（1,949 个文件）、`pnpm typecheck`、`pnpm memory:check` 通过，`pnpm i18n:extract` 不改 `.po`。全量 Vitest 860 个文件里 859 个通过、1 个跳过（13,922 项）。两种开关状态的生产构建通过。余量（关 / 开）：总量 5,755 / 3,312；交易启动 4,359 / 3,437；手机运行时 1,931 / 1,950；桌面运行时 1,015 / 1,055；`trade-terminal-page` 1,264 / 1,274；`api-wallet` 213 / 315；`vaults-page` 270 / 274。`perf:startup` 39 个块 1,318,618 gzip 字节。`build:lambda`、`check-lambda`、两个 `node --check`、`verify-chart-build` 通过；`test:cloudfront` 125/125；`test:brand` 106/106 加 7/7；`account-tables` 手机持仓卡与长数据用例 9/9。

第三轮复审后只补测试、夹具与文档（产品文件与 `1566910a1` 相同，`spot-swap-modal.tsx` 与 `origin/main` 相同）：

- Swap 警告：先在不滚动的状态下读每条警告的可见性、尺寸、逐字符 Range 是否被行数截断 / 省略号 / 溢出祖先裁掉，以及首屏九点命中与页面已有滚动数（须为 0），再逐条滚动读可达性。
- 反手：九点命中前先断言提示与强平价说明 `visibility` 为 visible、祖先链透明度乘积为 1；确认按钮及其祖先 `filter` 为 none、`mix-blend-mode` 为 normal（不看 `backdrop-filter`，不做截图比较）。jsdom 说明断言加「无 `opacity-0` / `invisible` / `hidden` / `sr-only` 类」；祖先行内隐藏检查只在「地区受限 + 部分成交」一组上跑。
- 卡片头部与盈亏列的类改为精确白名单，另禁止 `flex-nowrap` / `flex-wrap-reverse`。
- 变异（均立即还原并用 shasum / `git diff` 核对）：`swap-clamp`（警告加 `line-clamp-1`）被浏览器「逐字符未裁」拦下；`note-opacity`（说明加 `opacity-0`）被 jsdom 与浏览器「notice and note painted」拦下；`cta-filter`、`cta-blend`（按钮加 `grayscale` / `mix-blend-multiply`）被浏览器「no filter or blend」拦下；`swap-edge`（夹具样式把对话框压到 360px 高并滚动）被浏览器「first screen, unscrolled」拦下（读数 0/9）。首次在 `ModalPopup` 上加 `max-h-[360px]` 的变异没有落到 `role=dialog` 元素上，未起作用，已换成上面的写法。
- 已知抽样边界（登记，不修）：桌面按压只在 1001、1100、1440px 取样，只在 1020–1050px 生效的规则测不到（复审在 1024px 读到 3.807）；≤1000px 触摸视口的按压没有设门槛。复审指出的 `dark:[flex-wrap:nowrap]!` 绕过已由精确白名单拦下，不再是边界。
- 门禁（提交 `59fd09f4a`，产品文件与 `1566910a1` 无差异）：`pnpm check`（1,949 个文件）、`pnpm typecheck`、`pnpm memory:check`、`git diff --check` 通过；Vitest 反手确认、Swap、卡片头部契约加「Confirmation surfaces」整组共 86 个文件 2,735 项通过；`CI=1 test:browser:locale-dialogs`（反手与 Swap）7/7；`test:browser:account-tables` 手机持仓卡与长数据 9/9；提交时 lefthook（biome、lingui-extract、commitlint）通过。未重跑：全量 Vitest、两种开关的生产构建、Lambda/CSP、`test:cloudfront`、`test:brand`，原因是产品文件无差异，`1566910a1` 已跑过且通过。

第四轮复审（「需小修后通过」）后再补测试、夹具与文档（产品文件仍与 `1566910a1` 相同）：

- Swap 逐字符裁切改为从每个文本节点自己的父元素向上追踪，按轴判断：链上的行数截断与省略号、警告之内元素在裁切轴上的内容溢出、字符矩形越出按该轴裁切（`hidden` / `clip`）的祖先。滚动祖先（`auto` / `scroll`）的可见区域单独比较（`outsideScroller`），只在要求首屏的 1440×900 与 390×844 断言为空；390×450 不比，因为基线弹窗在那里本来要滚动。正常数据下这项没有误报（见下方门禁）。
- 必读文本的填色：Swap 每条警告、反手提示与强平价说明，逐个文本节点读计算 `color` 与 `-webkit-text-fill-color` 的 alpha（取较低者）和从父元素起的透明度乘积，两者各自不低于 0.5（批 2 的口径；终端最淡的文字色 alpha 为 0.6–0.78）。jsdom 说明断言扩到说明的子元素，拒绝的类加 `text-transparent`，内联样式加 `color`。
- 卡片契约钉住唯一的 `MobileDisclosureHeader` 只绑定 `className={MOBILE_POSITION_HEADER_GRID_CLASS}`（无 `cn()`、无展开），两个常量各只出现两次。
- 首屏前的滚动计数改为只看警告的祖先链（弹窗的滚动链与文档），不再把页面上无关背景容器的预滚动算进去。
- 混合模式的文档极性改正为「`mix-blend-mode` 都是 `normal`」，并注明提示透明度乘积取三位小数。
- 变异（均立即还原，shasum 与 `git diff` 核对无残留）：`swap-inner-ellipsis`（部分成交文本包进 180px 单行省略 `span`）被「rendered」拦下（`content 315 in 180 on x of span`、`ellipsis on span`、`text outside span on x`），首屏视口另由「first screen, unscrolled」拦下（文字越出滚动容器 24.3px）；`swap-transparent`（部分成交 `[color:transparent]!`）被「text painted」拦下（`fill 0`）；`note-color`（说明 `[color:transparent]!`）在 390px 被「note text painted」与「notice and note text painted」拦下（30 条）；说明加 `text-transparent` 被 jsdom 说明类断言拦下（1 红 16 绿）；`card-indirect`（头部 `cn(MOBILE_POSITION_HEADER_GRID_CLASS, "[flex-wrap:nowrap]!")`）被源码契约拦下（1 红 2 绿），375×812 长数据浏览器用例也红（「pnl overlaps arrow」「the arrow's centre does not reach its disclosure」）。复审量到的滚动边缘情形用夹具样式把对话框限高 457px 复现，被「first screen, unscrolled」拦下（文字越出滚动容器底边 3px）。
- 门禁（本提交，产品文件与 `59fd09f4a` 无差异，`spot-swap-modal.tsx` 与 `origin/main` 无差异）：`pnpm check`（1,949 个文件）、`pnpm typecheck`、`pnpm memory:check`、`git diff --check` 通过；Vitest 反手确认、Swap、卡片头部契约加「Confirmation surfaces」整组共 86 个文件 2,735 项通过；`CI=1 test:browser:locale-dialogs`（反手与 Swap）7/7；`test:browser:account-tables` 手机持仓卡与长数据 9/9。未重跑：全量 Vitest、两种开关的生产构建、Lambda/CSP、`test:cloudfront`、`test:brand`，原因同上（产品文件无差异，`1566910a1` 已跑过且通过）。
- 观察（登记，不修）：机器负载高时，`locale-dialogs` 与 `account-tables` 两套浏览器规格的夹具就绪等待（等 `SMALL2000` 出现，默认 5 秒）会超时，复审在 `--repeat-each=3` 下 6 条红都卡在这里，放宽等待后通过；就绪等待对机器负载敏感。

更正（第五轮复审后追加，上面两句原文保留）：

- 上一条「放宽等待后通过」不准确。第四轮复审有两次运行：原始用例 `--repeat-each=3` 为 1 通过、6 失败、2 中断、12 未启动，六条失败都在等 `SMALL2000` 的 5 秒；改为 120 秒导航等待的副本复跑为 5/7，1440 与 1100 两个宽度的反手用例仍在夹具就绪前超时，1100px 没有取得整项结果。我这边另有一次单独的门禁运行 7/7，与复审的两次是不同的运行。
- 第 71 行与第 81 行的「86 个文件 2,735 项」用的文件清单不是「Confirmation surfaces」整组本身：我从 `AGENTS.md` 截取清单时用了 `grep -A90`，截取越过了整组末尾，多带进「Slider gestures」组的 9 个文件（`leverage-dialog-risk-warning`、`leverage-editor`、`leverage-slider`、`trade-size-slider-a11y`、`trade-size-slider`、`position-close-slider-effective-aria`、`trade-size-error-a11y`、`trade-size-slider-deferred-commit-race`、`trade-size-slider-pointer-lifecycle`），去重后 85 个，加卡片头部契约为 86 个。按整组去重是 76 个文件，加卡片契约 77 个，与复审的数字一致。本轮起改用下方「第五轮」里写明的确切命令。

第五轮复审（「需小修后通过」）后再补测试与文档（产品文件仍与 `1566910a1` 相同）：

- 三类必读文字（Swap 每条警告、反手提示、强平价说明）改走 `locale-dialogs.pw.ts` 里同一个文字级读取 `installTextReader`（经 `page.addInitScript` 装入页面）：从每个文本节点自己的父元素向上逐层检查 `visibility`、`filter`、`clip-path`（后两者非 `none` 即失败，是有意的保守代价）、行数截断与省略号、按轴的溢出裁切，以及字形填色。原来反手提示与说明的外盒链检查（`noticeChain` / `noteChain`）由它取代；确认按钮自己的链检查不变。
- 裁切边界：`hidden` / `clip` 与 `auto` / `scroll` 统一按 padding box（`clientLeft/Top` 加 `clientWidth/Height`）判界；`overflow-clip-margin` 不支持，出现非 `0px` 值即失败。
- 填色口径：只读计算出的 `-webkit-text-fill-color`（未设置时等于 `color`），乘以从父元素起的透明度乘积，这一个数不低于 0.5。
- jsdom 说明断言的内联样式按属性名逐条判断（`visibility`、`display`、`opacity`、`color`、`-webkit-text-fill-color`、`filter`、`clip-path`），不再用 `/color/` 匹配整串。
- 卡片契约改用 TypeScript 语法树（沿用 `dialog-dismiss-control-contract` 的 `ts.createSourceFile` 写法），见 `docs/confirmation-surfaces.md`。
- `docs/confirmation-surfaces.md` 的反手配色一节加了「提示文字可见检查」列举表（覆盖项、作用文字、采样、不覆盖）。
- 变异（每条单独跑，跑完立即还原，shasum 与 `git diff` 核对无残留）。浏览器 Swap 用 390×844，反手用 390px：Swap 警告子元素 `visibility: hidden` → 「rendered」红（`visibility hidden on span`）；Swap 警告子元素 `filter: opacity(0)` → 「rendered」红；反手提示子元素 `visibility: hidden` → 「notice and note text」红；说明子元素 `filter: opacity(0)` 与 `clip-path: inset(100%)` → 「note text」「notice and note text」红；说明 `max-h-[8px] overflow-hidden` → 红（`content 54 in 20`、`text 40px outside the padding box`）；部分成交警告容器加 12px 底边框、限高与 `overflow-y: clip`，以及 `max-height: 44px; border-bottom-width: 4px; overflow: hidden` → 两者都是「rendered」红（`text 2px outside the padding box of div on y`）；填色 0.502 × 透明度 0.5 → 「glyph fill × opacity」红；子元素 `color: transparent` 加不透明 `-webkit-text-fill-color: white` → 绿（1 passed）。卡片契约：头部箭头回调之后加展开属性 → 红；常量拼接 `" [flex-wrap:nowrap]!"` → 红（不是单个字符串字面量）；把 `MobileDisclosureHeader` 的导入换到别的文件 → 红（解析到的文件不对）；把 `onToggle={handleToggleDetails}` 换成同义内联箭头函数 → 绿（4/4）。jsdom：说明内联 `backgroundColor` → 绿（17/17）；说明内联 `color: transparent` → 红（对照）。
- 一次作废的运行：第一次绿跑与上面的卡片和 jsdom 变异同时进行，夹具开发服务器热更新到了被改的源文件（`card-module` 的导入错误、说明的内联 `color: transparent`），所以那次 5 通过 2 失败的结果不算新断言的误报；之后不再并行改源文件，下面的三轮是干净的运行。
- 门禁（本提交，产品文件与 `1566910a1` 无差异，`spot-swap-modal.tsx` 与 `origin/main` 无差异）：`pnpm check`（1,949 个文件）、`pnpm typecheck`、`pnpm memory:check`、`pnpm memory:test`（12/12）、`git diff --check` 通过。Vitest 命令（在 `apps/terminal` 下）：`awk '/^# Confirmation surfaces/{f=1;next} f&&/^# /{exit} f' ../../AGENTS.md | grep -oE "(src|tests)/[^ ]+\.test\.tsx?" | sort -u` 得到 76 个文件，再加 `src/lib/tests/mobile-position-card-header-contract.test.ts` 交给 `pnpm exec vitest run`，77 个文件 2,606 项通过（反手确认与 Swap 两个文件在整组里）。`CI=1 pnpm exec playwright test --config tests/browser/locale-dialogs.playwright.config.ts --grep "reverse confirmation|Spot Swap" --repeat-each=3 --workers 1`：21/21（反手 12/12、Swap 9/9），这一轮没有夹具超时。`CI=1 pnpm exec playwright test --config tests/browser/account-tables.playwright.config.ts --grep "phone position card|long-data" --workers 1`：9/9。未运行：全量 Vitest、两种开关的生产构建、Lambda/CSP、`test:cloudfront`、`test:brand`，原因是产品文件无差异，`1566910a1` 已跑过且通过。

第六轮收口核验（「需小修后通过」）后的小修（只改 `locale-dialogs.pw.ts`、`docs/confirmation-surfaces.md` 与本记录，产品文件仍与 `1566910a1` 相同）：

- 回归更正：第五轮提交 `2f89610f4` 用 `installTextReader` 取代 `noticeChain` / `noteChain` 时漏掉了 `mix-blend-mode`，说明加 `mix-blend-mode: darken` 与白色填色时全部放行（`4658eaa87` 会报 `blend darken`）。本轮在文字级读取的逐层检查里补回「`mix-blend-mode` 非 `normal` 即失败」，三类文字都生效。
- 透明度下限改用未舍入的乘积比较，三位小数只用于报错信息（此前 `opacity: .4998` 会被读成 0.5 而通过）。
- 列举表补写实际范围：行数截断、省略号与溢出几何只读到 `body` 之前，`body` 与 `html` 不查；内容溢出用 1px 容差，字符 Range 用 0.5px；非零 `overflow-clip-margin` 只在读到的 `hidden` / `clip` 轴上报错；新口径是一个门槛，提示或说明只加 `opacity: .9` 会通过（旧外盒检查要求满透明度）。
- 对照（逐条单独跑、跑完还原，`git diff` 核对无残留；反手 390px、Swap 390×844）：说明加 `mix-blend-mode: darken`（连同透明底、白色填色）→ 红（`blend darken on the text`）；提示加同一声明 → 红（`blend darken on span`）；Swap 警告加同一声明 → 红；不透明填色加 `opacity: .4998` → 红（glyph fill × opacity）；`opacity: .5` → 绿（1 passed）；禁用 CTA 加 `mix-blend-mode: multiply` → 仍红（`no filter or blend on the button or an ancestor`）。
- 门禁（本提交，产品文件无差异）：`pnpm check`（1,949 个文件）、`pnpm typecheck`（0 个错误）、`pnpm memory:check`、`pnpm memory:test`（12/12）、`git diff --check` 通过；`pnpm exec vitest run` 反手确认、Swap、卡片头部契约三个文件 46/46；`CI=1 pnpm exec playwright test --config tests/browser/locale-dialogs.playwright.config.ts --grep "reverse confirmation|Spot Swap" --repeat-each=3 --workers 1` 21/21（干净代码，与变异不并行，无夹具超时）。未运行：「Confirmation surfaces」整组、`account-tables`、全量 Vitest、生产构建、Lambda/CSP，本轮不要求，且只改了浏览器规格与文档。

- 亚像素差异（复审 nit）：375px 常规数据抽样，持仓卡元素较基线最多差约 0.02px（Size 行内起点 108.22→108.23、盈亏 201.45→201.47、箭头 315.98→316），命中分布不变。浏览器检查对常规数据的位置比较容差明确为：同行判定 2px，回报率起点对齐 1px，矩形越界与重叠 0.5px（`account-tables.pw.ts` 的 `phonePnlProblems`），均远大于该差异。
- 浏览器读数只有 macOS 本机 Chrome，输入是 Playwright 协议事件与脚本改数据；没有真机、WebKit、Firefox，也没有点击确认按钮。
- 持仓卡长数据退回两行时盈亏列起点比常规两行排法靠前 10px；一行排法里分享按钮 44px 命中区可以碰到箭头的行内起点一侧（规格允许它盖住展开按钮）。

## 后续与替代关系

- 运营方决定：确认面提示出现时桌面按钮下移（反手 38.5px、市价平仓 39.5px、限价平仓 29.75px、Swap 33px）是否要稳定，以及代价（常驻空白或换位置）；TP/SL 滑点提示是否挪到确认按钮上方（需同步修改 `docs/position-tpsl-slippage-warning.md`）。
- 逐仓保证金弹窗的同类按钮下推（桌面 +27px）归批 5。
- 运营方决定：反手禁用态在亮色主题两个方向都沿用基线的浅红禁用填充（`bg-market-close-danger-disabled`，`rgb(239, 195, 191)`，文字 `rgb(89, 100, 116)`，3.780:1），「转为多」也是浅红；是否改成中性禁用色（需复核三态对比度都不低于基线）。
- 运营方决定（基线已有问题，不在本批修）：共享买卖 CTA（`lib/ui/trading-cta.ts` 加 `@sairn/ui` `Button`，含下单确认按钮）在桌面按压时整个按钮为 0.8 透明度、并叠加悬停的 `/90` 填充，亮色约 3.8:1（第二轮复审读数：买 3.807、卖 3.953；同一合成方法下基线反手为 4.398）。反手按钮已单独恢复为按压与悬停同为 0.9。
- 记录：暗色桌面可用态的悬停与按压对比度低于基线（约 6.6:1 对基线 7.290:1），来自按新方向着色后的半透明填充本身（静止也从 8.743 降到约 7.7），不是透明度问题；如需更高对比度，属配色设计决定。
