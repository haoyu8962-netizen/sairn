<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-05-mobile-receipt-over-header",
  "date": "2026-12-05",
  "title": "手机顶部回执改为盖在页头上，拆除通知通道",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "按运营方 2026-12-05 的决定，手机顶部回执从页头顶边（安全区之下）开始、浮在页头之上，页面不再让位；删除 2026-12-03 的通知通道（NotificationLaneView、--top-notification-lane、按压冻结与 data-notification-lane-pending）、仪表盘画布为通道加的滚动锚定关闭，以及只为页头下方偏移服务的 observeMobileHeader。顶部栈上内边距改为 4px，390px 下单行回执 y=4、高 50，落在 57px 页头内（Chromium 脚本读数）。代价：被盖住的页头按钮点不到，高回执盖住行情栏或横幅，按压期间到达的回执可能接走松开。未提交；真机、WebKit、Firefox 未测。",
  "thread": null,
  "baseCommit": "5a33a62ff",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/ui/sonner.tsx" },
    { "path": "apps/terminal/src/components/ui/sonner.css" },
    { "path": "apps/terminal/tests/browser/notifications.pw.ts" },
    { "path": "apps/terminal/tests/browser/notifications.fixture.tsx" },
    { "path": "apps/terminal/tests/browser/position-close-all.pw.ts" },
    { "path": "docs/trading-notifications.md" },
    { "path": "docs/adr/0019-global-trading-notifications.md" },
    { "path": "docs/work-memory/sessions/2026-12-03-pr67-review-fixes.md" }
  ],
  "supersedes": []
}
-->
# 手机顶部回执改为盖在页头上，拆除通知通道

## 背景与范围

2026-12-03 为落实「顶部回执不得盖住页头下方的可交互区」，手机页头下方加了一条随顶部栈高度伸缩的通知通道（[PR #67 评审修复记录](2026-12-03-pr67-review-fixes.md)）。运营方 2026-12-05 在真机上看到回执出现和消失时页面被上下挤动，改为「盖在页头上」：回执浮在页头那一行上面，页面不动；并已被告知、接受代价（见下）。本记录是该任务的同步记录，工作树分支 `fix/mobile-receipt-over-header`，基线 `origin/main` `5a33a62ff`。没有可核对的任务 ID，`thread` 为 null。实现子代理按任务要求未暂存、未提交；编排会话其后提交为 `d465cfb6c`。

## 结论与依据

- 位置：`sonner.tsx` 的 `MOBILE_ORDER_TOP_OFFSET` 改为 `env(safe-area-inset-top)`，即页头顶边；交易页（`fixed inset-0` 框架，页头在最上）与仪表盘页（页头 `sticky top-0`）的页头行都从这里开始，不需要度量。桌面 `DESKTOP_ORDER_TOP_OFFSET` 与底部栈不变。
- 单行回执高 50px，页头 57px（56px 内容行加 1px 下边框）。原 8px 栈内边距让回执底边落在 58px，超出页头 1px；顶部栈的上内边距改为 4px（其余三边仍 8px），回执占 4–54px，上下各留 4px 与 3px（含边框）。这是让单行回执落在页头内、改动最少的做法：不改回执内容与字号，不用负偏移；没有追求精确垂直居中（居中需要 3.5px 的非整数偏移）。4px 仍容得下回执 2px 的焦点环。
- 层级：Toaster 沿用 `z-toast`（1200）；页头 `z-40`，离线横幅与地区横幅没有自己的层级，都在交易框架（`position: fixed`，层叠上下文）里，所以回执画在它们之上；模态与抽屉的层级与回执的相对关系未改（只改了偏移和内边距）。
- 删除：`NotificationLaneView`、`observe-notification-lane.ts`、`--top-notification-lane`、`data-notification-lane-pending` 及其 CSS、`mobile-terminal.tsx` 与 `dashboard-chrome.tsx` 里的占位、两个浏览器夹具里的占位；`dashboard-chrome.tsx` 的手机分支恢复为通道之前的 `<MobileHeader />`（页头自身 `sticky top-0 z-40`）。`observe-mobile-header.ts`（`--mobile-header-bottom`，2026-12-03 `e52f12298` 为页头下方偏移加入）唯一的读者是旧偏移，一并删除；交易页的 `data-mobile-header-region` 包裹保留，只作结构与测试钩子。
- 滚动锚定：`git log -S'[@media(max-width:1000px)]:[overflow-anchor:none]'` 只有 `b1585b5e5`（2026-12-03，PR #67 评审修复，同一提交加入通道），仪表盘画布的这一类恢复到加之前；`git log -S'overflow-anchor:none' -- mobile-terminal-frame-view.tsx` 只有 `518f25da6`（2026-09-16），交易页 `pageSurface` 的关闭早于通道，未动。
- 保留：顶部栈不折叠、按文档流排布、超高栈内滚动（`sonner.css`），两组并存的高度分配，Sonner 补丁，回执内容、时长、路由与任务语义，通知正文按需 `overscroll-contain`。

代价（运营方已接受）：回执显示期间被盖住的页头按钮点不到；多行或批量回执高于页头（二十条拒绝的回执高 314px），盖住页头下方的横幅、行情栏或页面内容；指针按住期间到达的回执若盖住按压点，松开以及点按的点击可能落到回执上。

## 验证与限制

读数（Chromium，Playwright 脚本读数，390×844，`notifications.fixture.tsx` 的仪表盘与交易页两种框架，英文与中文相同）：页头 `y=0`、高 57；内容行高 56；单行回执（单仓市价平仓）`x=35 y=4`、宽 320、高 50；二十条拒绝的回执 `y=4`、高 314；页头下方的标题在回执出现前后都在 `y=81`。夹具页头是 `MobileHeaderView` 加空控件，行高由 `h-14` 决定，与真实页头相同，但真实页头的按钮与地址芯片没有渲染。

实际运行的命令与结果见交付报告；本记录写入时：相关 vitest 文件通过，`pnpm --filter @sairn/terminal typecheck` 通过，改动文件 `biome check` 通过，`notifications` 与 `position-close-all` 两个 Playwright 套件在本工作树上运行（结果以报告为准）。全量 `pnpm --filter @sairn/terminal test` 与 `locale-dialogs` 由运营方运行，本任务没跑。

浏览器用例的改动：`notifications.pw.ts` 删除通道几何、按住期间（鼠标与触摸）回执到达仍点到原控件、滚动后被推开三类用例，新增两种框架下的「单行回执落在页头内、是该点最上层、页头下方内容出现前后与关闭后位置不变」与「滚动后的内容在高回执下位置不变」；视口用例的手机分支改为断言回执从页头范围内开始、标题位置不变；`expectContainedFeedback` 的上边距在手机宽度下由 15 改为 4（回执现在从页头顶边、即测试里的视口顶边下 4px 开始）。`position-close-all.fixture.tsx` 在手机宽度渲染一行 `MobileHeaderView`，与真实页面一样让回执盖在页头上；三处在等待回执显示时点夹具按钮的用例（「keeps the real controller…」点 `Switch tab`，「fails closed if … while preflight is pending」点七个状态按钮，语言热切换用例点 `Release`）先关闭等待回执再真实点击，没有改成按键。这些用例因此不再覆盖「等待回执可见时跨断点」这条路径，也不证明回执显示时真实控件可点（Codex 审查指出，未补）。

只测了 Chromium 与脚本注入的输入。真机（含刘海安全区）、WebKit、Firefox 未测；按住期间回执到达时松开落到哪里，本次没有浏览器用例，只在文档中写为代价。

### 编排会话的复验（2026-12-06）

在未提交的工作区上（基线 `5a33a62ff`），macOS：全量 `pnpm --filter @sairn/terminal test --maxWorkers=4` 858 个文件、13910 通过、1 跳过；`notifications` 套件 30 通过；`position-close-all` 套件 81 通过；`typecheck` 通过。浏览器结果为 Chromium、Playwright 协议输入。交易页夹具 390px 的截图里单行回执盖在页头行上、页头下方内容不动。没有跑 `locale-dialogs`；三个变异由实现子代理执行，编排会话没有复跑；没有经过 Codex 审查。

### Codex 只读审查与修复（2026-12-06）

对提交 `d465cfb6c` 做了一次 Codex 只读轻量审查（静态，未运行测试），8/10。

- Major，已修：390px 下手机侧边导航抽屉打开时，回执（约 `x=64–326`）盖住抽屉标题行右端的 `Close navigation`。`mobile-nav-drawer.tsx` 的 `DrawerContent` 加 `data-mobile-nav-drawer`，`sonner.css` 在该抽屉打开期间把顶部栈的 `top` 设为 `calc(env(safe-area-inset-top) + 3rem)`，即抽屉标题行下方（改动前回执在页头下方，同样盖住抽屉的第一个导航项而不盖关闭按钮）。`notifications.pw.ts` 新增两种框架下的用例（夹具用带同一标记的左侧 `Drawer`，不是真实 `MobileNavDrawer`）；`toaster-config.test.tsx` 读源码固定真实抽屉的标记、标题行高度与 CSS 规则。变异：把该规则改为不匹配，新增的两条浏览器用例失败；已用 `cp` 还原。
- Minor，记为已知变化：两个栈并存时底部栈的最大高度也随顶部偏移变大（上文「底部栈不变」指锚点不变）；已写入 `docs/trading-notifications.md`，没有加矮屏双栈撑满的用例。
- Minor，未补：`position-close-all` 三处先关回执再点击，见上。
- Codex 列出的可能存活变异（静态判断）：顶部内边距 4px→5px、桌面遗留顶部回执偏移 12px→13px、CSS 里再加一次安全区；均未执行、未补用例。

修复后在工作区上：`notifications` 套件 32 通过（Chromium，协议输入）；`toaster-config`、`mobile-nav-drawer`、`mobile-nav-drawer-navigation` 三个 vitest 文件通过；`typecheck` 通过；全量 `pnpm --filter @sairn/terminal test --maxWorkers=4` 858 个文件、13911 通过、1 跳过。`position-close-all` 与 `locale-dialogs` 修复后没有重跑。

## 后续与替代关系

本记录取代 [2026-12-03 PR #67 评审修复记录](2026-12-03-pr67-review-fixes.md) 中「顶部回执通知带」的部分（通道、按压冻结、等待标记、仪表盘滚动锚定）；该记录其余部分（手机 Enable Trading、Sonner 补丁、资金回执等）仍有效，因此不整体替代。当前行为以 `docs/trading-notifications.md` 与 ADR 0019「2026-12-05 修订」为准。后续：真机上确认刘海机型的页头与回执对齐，以及单行回执在 320px 宽度下是否折成两行而超出页头（本次只测 390px）。
