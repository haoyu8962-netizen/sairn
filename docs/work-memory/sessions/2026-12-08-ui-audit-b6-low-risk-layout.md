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
