<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-08-ui-audit-b6-low-risk-layout",
  "date": "2026-12-08",
  "title": "UI 审查批 6：低风险布局合批",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "pr-review"],
  "summary": "2026-12-07 UI 审查批 6 的七条展示层小修：trade-panel-layout 滚轮落点改取可见交集中心（只是测试修复）；手机地区限制横幅改小字号、全文保留（英文 320px 284→144px，最高的俄文 192px）；离线横幅两种状态同为 65px，工作区只移动两次；PNL 分享弹窗不再受 max-h 限制、按钮文字可换行，导出图的 ROE/PNL 先缩字号再省略；Portfolio 图表提示进入绘图区层叠上下文并在失焦时关闭；手机页头 Settings 热区收回到自身 44px 盒；Pagination 补 type=button、页码热区左右各收窄到 4px。排行榜与资金费率对比两页自搭的翻页按钮热区仍重叠，超出文件边界未改。浏览器读数只有本机 macOS 无头 Chromium 与 Chrome 通道，没有 WebKit、Firefox 与真机。",
  "thread": null,
  "baseCommit": "35cb02cbd",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/tests/browser/low-risk-layout.pw.ts" },
    { "path": "apps/terminal/tests/browser/low-risk-layout.fixture.tsx" },
    { "path": "apps/terminal/tests/browser/low-risk-layout.browser.tsx" },
    { "path": "apps/terminal/tests/browser/trade-panel-layout.pw.ts" },
    { "path": "apps/terminal/src/components/trade/geo/geo-restriction-banner.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/offline-banner.tsx" },
    { "path": "apps/terminal/src/components/trade/positions/position-pnl-share-modal.tsx" },
    { "path": "apps/terminal/src/lib/trade/position-pnl-share.ts" },
    { "path": "apps/terminal/src/components/portfolio/portfolio-performance-chart.tsx" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-header-view.tsx" },
    { "path": "packages/ui/src/pagination.tsx" },
    { "path": "docs/layout-integrity.md" },
    { "path": ".claude/rules/style-ui-guide.md" }
  ],
  "supersedes": []
}
-->
# UI 审查批 6：低风险布局合批

## 背景与范围

2026-12-07 的终端 UI/UX 审查（未入库，复核与规划在 p44 工作树的 Git 忽略目录 `.worklog/ui-ux-audit-2026-12-07/`，`phase3-plan.md`「批 6」与 `phase3b-plan.md` 第 3 节）把七条只涉及展示层、互相独立的小问题合成一批。本记录是该批的同步记录：分支 `fix/ui-audit-b6-low-risk-layout`，基线 `origin/main` `35cb02cbd`，由修复子代理在独立工作树里完成、只做本地提交。没有可核对的任务 ID，`thread` 为 null。交易、资金、签名、地区判定、离线判定与恢复定时的逻辑都不在范围内，挂载点（`mobile-terminal.tsx`、`desktop-terminal-surface.tsx`）未动。

## 结论与依据

- BL-2（测试缺陷）：`trade-panel-layout.pw.ts` 的 `wheelOver` 取元素未裁切盒的中心。表单字段高出下单面板主体时，这个点（1238×720 下为 1060,634）在 Chrome 通道里滚不动主体，Chromium 却能；本机探针的 `elementFromPoint` 在两个通道都落在字段内，所以原因不是命中目标，审查报告里「落到 marketData」的说法本机没有复现。改为取元素与所有裁切祖先、视口的可见交集中心，交集为空即失败，并断言该点命中该元素。产品代码不变。
- A-R1：横幅在手机上改为 12/16px、上下 8px、图标 16px，桌面仍是 16px 字。法律文案一个字不少、不折叠、不截断，颜色令牌不变，下推保留。320px 下没能压到一行左右：英文 8 行 144px，最高的俄文 11 行 192px。再压只能缩到 11px 以下或减内边距，没做，留给运营方定。
- A-R2：两种状态的文字行都给 `min-h-11`（离线状态 44px 的 Retry / Dismiss 目标本来就撑出这一行），恢复提示由 37px 变为 65px，与离线横幅同高；`aria-live` 与恢复提示时长不变。代价是恢复提示比以前高 28px。组件在联网的那次渲染里先返回 null、再由副作用打开恢复提示（原有逻辑，本批未改）：jsdom 里能看到这次不含横幅的提交，浏览器 `requestAnimationFrame` 逐帧记录 6 次都没画出这一帧，但这不是不可能被画出的证明。
- E-R2 + C-R7：`ModalPopup` 的 `max-h-[calc(100dvh-3rem)]` 与本弹窗的 `!overflow-visible` 叠在一起，内容超出弹窗盒却不滚动。加 `!max-h-none`，弹窗随内容长高，由原语外层 `overflow-y-auto` 的容器整体滚动，分享卡不被裁。三个按钮去掉 `whitespace-nowrap`、加 `py-1 text-center`。`!border-0 !bg-transparent !shadow-none` 与唯一的 `ModalPopup` 保持。导出图：金额先缩字号（最小 12px）放进 308px，仍放不下才省略；方向徽章 65px 上限只在注入文字下触发，没改。
- P29：绘图区加 `isolate`，提示 `z-[var(--z-tooltip)]` 改 `z-1`；新增 `onBlur` 只清除键盘来源的选中点（指针来源由原有的 `pointerleave` 清除）。`buildChart` 外的 `useMemo` 未动；用 Babel + `babel-plugin-react-compiler` 1.0.0 编译本文件，`PortfolioPerformanceChart` 的缓存槽基线 120、改后 125（未下降；这套配置下基线读数与文档记载的 118 不同，只作同配置前后对比）。
- E-R3：页头 Settings 的 `HeaderIconButtonView` 默认 `before:-inset-2`（为 32px 按钮补到 48px），对 44px 的 Settings 多出 8px，320px 下盖到 Language；Settings 改 `before:inset-0`。`Pagination` 页码按钮热区改为上下 8px、左右 4px。排行榜与资金费率对比两页的翻页是视图自己用 `ButtonIcon size="sm"` 搭的（审查的 480px² 样本即此），修它要改 `button-icons.tsx` 或这两个视图，超出本批边界，停在此项。
- #15：`Pagination` 的五个 `<button>` 全部补 `type="button"`。

## 验证与限制

2026-12-08 在本工作树上实跑（本机 macOS，同时有别的批次在跑测试与构建）：

- 新浏览器规格 `low-risk-layout.pw.ts`：改前 27 失败 / 17 通过（667×375 的 PNL 用例与 375 / 390px 页头本来就通过）；改后 `CI=1` 无头 Chromium 47/47（后来加了 1440px 的 PNL 用例），Chrome 通道 47/47。清空依赖缓存后第一次跑出 `Failed to run dependency scan` 与 30 条 `No matching export`：手机页头的懒加载部分（导航抽屉的充值、兑换入口）从被替身的模块里取了替身没有的名字。改为夹具自己的替身 `low-risk-layout.browser.tsx`（转出 connected-header 的替身，补上这些名字；纯函数从真实模块按相对路径转出），并让依赖预构建跳过 `@privy-io/wagmi`，之后清缓存再跑为零条、47/47。CI 用的命令加 `--shard=1/2`、`2/2` 与 `--list` 各收集到用例。
- `trade-panel-layout.pw.ts`：Chromium 8/8、Chrome 通道 8/8；把落点换回未裁切中心后 Chrome 通道两次都失败（`Expected: > 0 / Received: 0`），Chromium 不失败。
- 全量终端 Vitest（`--maxWorkers=4`）：858 个文件通过、2 个失败，其中 `vite-development-cache` 在沙盒里不能监听端口，沙盒外单跑通过；`mobile-offline-banner` 的新用例断言了「同一个元素」，与组件现有行为不符，改为只断言两种状态同为 44px 行后通过（见上）。在最终代码上（`a8054b2d3` 加共用配置一行）后台重跑全量：861 个文件：859 通过、1 跳过、1 失败，失败的是 `vite-development-cache`（沙盒 `listen EPERM`），用例 13,917 通过、1 失败、1 跳过；该文件沙盒外单跑 1/1 通过。这次没有出现负载型超时。
- 每处产品改动都做了回退变异，对应浏览器或单元用例都变红（表在最终报告）。
- 其它套件：`top-nav-connected` 21/21；`locale-dialogs` 首跑 1440px 在夹具就绪等待（5 秒）超时、390px 通过，把 `expect` 超时放宽到 20 秒后 1440px 重跑通过（只改了临时配置，没有改规格文件）。
- `portfolio-overview` 3/4：失败的是 `portfolio-overview.pw.ts` 的 320px 用例。中文下第二张指标卡的标题「手续费（吃单 / 挂单）」占 176.0–294.3px，超出卡片内容框 176.0–292.0px（2.3px），8 种选择组合都报。这段文字来自 `apps/terminal/src/components/portfolio/portfolio-overview.tsx:69` 的 `Fees (Taker / Maker)` 和 `apps/terminal/src/locales/zh/messages.po` 的译文，两个文件本批都没改。`git diff --stat 35cb02cbd..HEAD -- apps/terminal/src/components/portfolio/` 只列出 `portfolio-performance-chart.tsx`（14 行增、2 行删）。核对方法：先把本批与这个夹具有关的两处改动（`portfolio-performance-chart.tsx` 和 `packages/ui/src/pagination.tsx`）复制到暂存目录，用 `git checkout HEAD -- <两个文件>` 退回基线（当时 HEAD 即基线 `35cb02cbd`，本批尚未提交），`CI=1` 只跑 320px 用例，同样的 8 条读数照样失败；随后把两个文件复制回来，用 `git diff --stat` 核对已还原。这是基线已有的问题，本批不修。
- 输入路径：Playwright 协议输入、上下文断网开关、jsdom 假 Canvas。证明不了真机触摸、iOS Safari 的滚动与安全区、VoiceOver、真实 PNG 像素。

## 后续与替代关系

- 排行榜与资金费率对比的翻页热区重叠（10 × 48px）：留给拥有这两个视图的批次，或由运营方决定是否改 `ButtonIcon` 原语。
- 地区横幅在 320px 仍有 144–192px：是否接受、或改用 11px / 更小内边距，待运营方定。
- 共用 `tests/browser/playwright.config.ts` 的 `testIgnore` 已按编排授权补上 `low-risk-layout.pw.ts` 一行（该文件批 2、批 3 也各改一行，合并时需手工合）：共用配置 `--list` 由 253 个用例 / 17 个文件变为 206 / 16，减少的正是本规格的 47 个，其它规格的数目不变。
- `test:browser:portfolio-overview` 的 320px 用例在本机失败（中文手续费卡片标题超出内容框 2.3px），基线同样失败，由编排单列给运营方。
- 首轮复审登记、本批不修：变异 36（删掉新增的 CI 步骤，`scripts/ci-workflows.test.mjs` 仍 23/23）留到合并集成时由编排统一给工作流加结构断言；变异 37（给图表提示写内联圆角 `2px`）不在本批的圆角契约范围内。

## 补记：首轮复审后的门禁与代价（2026-12-08）

追加记录，以上段落不改写。

- 首轮提交前已实跑、之前没有写进本记录的门禁（`620096517` 时的工作区）：`pnpm check` 通过（1949 个文件）；`pnpm typecheck` 通过（先跑 `pnpm chart:fetch`，tsc 5.7.2）；`pnpm i18n:extract` 没有改动任何 `.po`；`git diff --check` 无输出；`pnpm test:brand` 106/106 与 7/7；`node --test scripts/*.test.mjs` 95/95（沙盒外）；`pnpm memory:check`、`pnpm memory:test` 通过。
- 生产构建（各构建一次，本工作树、无 `.env.local`，读数来自 `check-client-bundle-budget.mjs` 的输出）：`VITE_MOBILE_PAIRING_ENABLED=false` 总量 3,752,352 gzip（上限 3,758,443，余 6,091），启动闭包余 4,262，手机运行时余 1,937，桌面运行时余 993，`trade-terminal-page` 余 964，`api-wallet` 余 208，`vaults-page` 余 271；`=true` 总量 3,755,183（余 3,260），启动闭包余 3,260，手机余 1,935，桌面余 1,037，`trade-terminal-page` 余 973，`api-wallet` 余 313，`vaults-page` 余 274。两种开关都通过循环依赖检查、包体预算、预加载注入与内联脚本哈希。没有和基线构建对比。`perf:startup`：client-root 静态闭包 39 个 chunk / 1,318,636 gzip。
- Lambda 与 CSP：`pnpm --filter @sairn/terminal build:lambda`、`node deploy/cloudfront/deploy.mjs check-lambda`、`node --check` 两个入口、`pnpm test:cloudfront` 125/125、`node deploy/verify-chart-build.mjs …` 退出 0。
- 未运行：`pnpm audit`（本批没有改依赖或补丁）；WebKit、Firefox 与真机。首轮复审这一轮只改测试与文档，没有重跑全量 Vitest、生产构建与 Lambda。
- 已知代价（首轮复审量到的常态变化）：恢复联网提示比以前高 28px（37 → 65px）；1440×900 俄语分享弹窗的按钮文字换成两行，弹窗高 341 → 348px、按钮高 40 → 47px，仍完全在视口内。
- 首轮复审后补的测试（只改测试与文档，产品文件相对 `f64076fb8` 无差异）：导出图在等宽字宽模型下断言预期最长的 ROE 与 PnL 整串画出、带分组符与 ` USDC` 的 44 字符金额在两行都以 12px 整串画出、超长输入停在 12px 并以省略号结尾，12px 能画下的真实长度记在 `docs/layout-integrity.md`；BL-2 的落点改用裁切祖先的内边框盒（去掉边框与滚动条）并接受亚像素交集，在同一规格里用合成内容测带 20px 边框与 0.5px 两种情况；新规格增加页码热区的精确外扩（首页、中间、末页、单页）、地区横幅在双主题 1440 / 390 / 375 / 320px 下的字号、行高、上下内边距、图标尺寸、填色与对比度、桌面英文 64px、祖先 `clip-path` / `filter` 与横向裁切、浅色主题的分享弹窗矮屏用例与桌面三个按钮的身份、图表提示的不透明度与「悬停 → Tab → 仍在 → 指针移出 → 消失」序列；圆角契约里图表提示那一条改为与类名顺序无关的匹配。规格由 47 个用例变为 67 个。

## 补记：第二轮复审后的收尾（2026-12-08）

追加记录，以上段落不改写。

- 覆盖回退：`d894771f2` 把地区横幅样式用例的 320×568 换成了 320×900，复审的变异 46（只在 `max-height: 600px` 下把横幅正文改黑）因此漏过。现在恢复 320×568，并保留 320×900 与 1440 / 390 / 375px：英、阿、俄 × 双主题 × 五个视口。本地重放变异 46，两个 320×568 用例失败（`ru text colour`、`ru contrast` 等），其余 11 个通过。抽查变异 08（11 个失败）、35（8 个失败）、41（5 个失败）仍然变红。第一次重放时，shell 双引号里的 perl 表达式把 `@media` 当成数组展开，写进去的是 `[(max-height:600px)]`，变异实际没有生效、规格全绿；转义成 `\@media` 后重放才得到上面的结果。
- 用例数：规格 69 个（上一段写的 67 个随之更正为 69）；CI 两个分片列出 35 与 34 个，包脚本列出 69 个，共用配置列出 207 个。
- 文字更正：ROE 样本 `+99,999,999.9%` 在 50 倍杠杆下对应价格涨约 2 万倍，不是 200 万倍（`docs/layout-integrity.md` 与 `position-pnl-share.test.ts` 的注释同步改）。样式指南的热区一句改为只写实际的取值与拒绝条件（四个 inset 相对边框盒，非有限 inset 或 `transform` 不是 `none` 时失败，显式宽高与独立 `translate` 不读也不拒绝），横幅一句改为只写实际比较的范围（横幅盒、横向 0 到 `innerWidth`、`overflow` 不是 `visible` 的祖先盒）。`docs/layout-integrity.md` 把首次提交时的采样表与当前规格的覆盖分开写。
- 本轮门禁：`pnpm check` 通过；`pnpm typecheck` 通过；差异空白检查无输出；`position-pnl-share.test.ts` 与 `terminal-token-cleanup-contract.test.ts` 28/28；`low-risk-layout` 清缓存后 `CI=1` Chromium 69/69，Chrome 通道见最终报告；`node --test scripts/*.test.mjs` 95/95；`pnpm memory:check`、`pnpm memory:test` 通过。
- 未运行：全量 Vitest、生产构建、Lambda/CSP、`pnpm audit`。这一轮没有改产品文件和依赖，只改测试与文档。

## 补记：终验后的文字更正（2026-12-08）

追加记录，以上段落不改写。

- 终验指出 `docs/layout-integrity.md`「横幅逐字符检查的取值方式」一段比规格写得强：原文说父元素的 `color` 与 `-webkit-text-fill-color`「不透明」，规格实际只判断计算值是否以 `, 0)` 结尾，即只拦完全透明。复审在浅色俄语 320×568 注入 `rgba(255, 255, 255, 0.5)`，读数与干净代码相同（`hidden: 0`），透明度为 0 的对照为 `hidden: 340`。该段已改成与规格逐项一致：三处比较各有 0.5px 容差，祖先链的条件逐项列出，并写明半透明文字颜色拦不住。只改了这一段文字，测试、规格与产品文件都没有改。
- 后续事项：半透明的文字填色目前拦不住。以后如果要强制文字不透明，应分别解析 `color` 与 `-webkit-text-fill-color` 的 alpha，并用半透明、不透明两条对照把断言钉住。
- 本次门禁：已跑差异空白检查、`pnpm memory:check`、`pnpm memory:test`。未运行：浏览器规格、Vitest、`pnpm check`、`pnpm typecheck`、构建、Lambda/CSP、`pnpm audit`，原因是本次只改了文档文字。
