<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-trade-panel-wheel-chaining",
  "date": "2026-12-03",
  "title": "桌面下单面板上方滚轮无法滚动页面",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry"],
  "summary": "下单面板的滚动容器带 overscroll-y-contain，内容不溢出时 Chrome 144 及以后会把滚轮拦在面板里，页面不动。去掉该类名后恢复；验证用的是协议注入的滚轮事件，物理滚轮待运营方确认。",
  "thread": null,
  "baseCommit": "a063a5cda",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/components/trade/tradebox/trade-panel-body-view.tsx" },
    { "path": "apps/terminal/tests/browser/trade-panel-layout.pw.ts" },
    { "path": "apps/terminal/src/lib/tests/responsive-panel-layout.test.ts" },
    { "path": "docs/desktop-grid-layout.md" },
    { "path": "docs/order-entry-layout-audit.md" },
    { "url": "https://developer.chrome.com/release-notes/144" },
    { "url": "https://bugzilla.mozilla.org/show_bug.cgi?id=1837436" },
    { "url": "https://bugs.webkit.org/show_bug.cgi?id=243452" }
  ],
  "supersedes": []
}
-->
# 桌面下单面板上方滚轮无法滚动页面

## 背景与范围

同步记录。2026-12-03 运营方在预览页（`http://localhost:3005/trade/HYPE?scope=all`，Chrome 152 / Electron 44，视口 1051×877）上标注下单面板的字段区 `[data-slot="trade-panel-fields"]`，报告「电脑端鼠标悬停在这里的时候无法上下滑动页面」，要求检查这是什么缺陷。

该预览页由工作树 `claude/account-tables-no-scrollbar`（`7045f46e9`，即 `a063a5cda` 加一个只改账户表格滚动条的提交）提供。下单面板的代码与 `main` 相同，缺陷不是那个分支引入的；`cloudfront-2026-11-30-p43` 等已发布版本也包含这行代码。

本任务在独立工作树 `fix/trade-panel-wheel-chaining` 上完成，基线 `a063a5cda`（等于当时的 `origin/main`）。没有会话导出，`thread` 记为 null。

## 结论与依据

**缺陷**：`TradePanelBodyView` 的滚动容器 `[data-slot="trade-panel-body"]` 是 `overflow-y-auto overscroll-y-contain`。默认桌面布局下表单内容不溢出（`scrollHeight == clientHeight`，这是 [桌面网格布局](../../desktop-grid-layout.md) 要求的常态），所以它是一个没有东西可滚的滚动容器。Chrome 144（2026-01-13 发布）起，`overscroll-behavior` 对没有溢出的滚动容器同样生效：滚轮落在面板上，面板自己滚不动，`contain` 又不让滚动传给页面，页面就不动。面板头部在这个容器之外，所以指针在头部时页面能滚；页面一滚，字段区移到指针下面，滚动随即停住。

**来源**：`overscroll-y-contain` 由 `014b45f41`（2026-09-08，「contain order form resizing within trading panels」）随 `overflow-y-auto` 一起加入，同一提交给每个新的内部滚动容器都加了这一对类名。提交信息、当时改动的文档与 `2026-09-12-order-entry-layout` 记录都只说明了溢出归属（表单内容不得撑大网格和页面），没有任何一处要求拦住滚轮。它不是一条被记录过的需求。

**页面实测（脚本读取）**：运营方页面上 `trade-panel-body` 的计算样式为 `overflow-y: auto`、`overscroll-behavior-y: contain`，`scrollHeight 537 == clientHeight 537`；文档 `scrollHeight 1906 > clientHeight 877`，页面本身可以纵向滚动。

**对照实验**（Playwright `page.mouse.wheel`，经浏览器协议注入的滚轮事件，不是物理滚轮；同一页面、同一视口，每次滚 300px）：

| 引擎 | 指针在字段区 | 指针在底部区（同一容器） | 内联关掉 contain 后字段区 | 把容器改成 `overflow-y: visible` |
| --- | --- | --- | --- | --- |
| Chromium 131.0.6778.33 | 页面滚 300 | 300 | 300 | 300 |
| Chromium 139.0.7258.5 | 300 | 300 | 300 | 300 |
| Chromium 147.0.7727.15 | **0** | **0** | 300 | 300 |
| Chromium 153.0.8010.12 | **0** | **0** | 300 | 300 |
| Chromium 159.0.8154.6 | **0** | **0** | 300 | 300 |
| WebKit 26.4 | 300 | 300 | 300 | 300 |

每次都有 3 个 `wheel` 事件到达页面，`defaultPrevented` 全为 false，所以不是脚本取消了事件。指针在面板头部时，受影响的三个 Chromium 版本页面只滚了 100：第一下滚动把字段区带到指针下面，后两下被拦住。把容器内容撑高到溢出后，各引擎都是面板内部先滚，这是 `contain` 原本的用途。

**浏览器依据**：Chrome 144 发布说明有「Respect `overscroll-behavior` on non-scrollable scroll containers」一条。Mozilla bug 1837436 记录 Firefox 150 做了同样的修改（本次没有在 Firefox 里实测）。WebKit bug 243452 仍未解决，与上表 WebKit 26.4 的结果一致。

**排除的其他原因**（只读审查，另有一路独立核对）：应用源码、`packages/ui`、`packages/hl-react` 以及 react-grid-layout、react-draggable、react-resizable、sonner 里都没有会取消滚轮的监听；Base UI 数字输入的滚轮调节默认关闭且应用没有开启；没有打开的弹窗锁住滚动（`html`、`body` 的 `overflow` 都是 `visible`）；滑杆的 `touch-none` 只影响触摸。

**修复**：从 `trade-panel-body` 去掉 `overscroll-y-contain`，保留 `overflow-y-auto`。面板内容不溢出时滚轮滚动页面；内容溢出时面板内部先滚，滚到尽头后的下一次滚动手势继续滚页面，与同页的账户表格和订单簿一致。

没有采用的方案：
- 只在内容确实溢出时保留 `contain`（用 ResizeObserver 量出来）。要给纯视图加状态、副作用和测量，与「行情数据不得驱动测量高度状态」「少用 effect」两条规则相抵，换来的只是「表单滚到底后不带动页面」。
- 用 CSS 条件化。`scroll-state` 容器查询只能给后代设样式，而 `overscroll-behavior` 必须设在滚动容器自身；滚动驱动动画的写法依赖离散属性动画，各引擎表现不一，本次未验证。

**同类排查**（两路审计各自复核，桌面与手机共 26 处 `overscroll-*`）：
- 桌面网格的面板里，纵向 `contain` 且常态不溢出、外层又可滚的，只有下单面板这一处。网格之外还有订单通知一处，见本列表最后一条。
- 横向条带的 `overscroll-x-contain`（收藏栏、行情概览、账户表头、市场选择器）不影响纵向滚轮。
- 资金弹窗、手机整屏框架和手机市场选择抽屉的 `contain` 是有意的：它们外面本来就不该滚动。手机历史列表在页面滚动模式下已经不加 `contain`（`962fb7a9c`）。
- `account-tables-no-scrollbar` 分支的那个提交没有新增或移除任何 `overscroll` 用法。
- 订单通知 `order-toast.tsx` 的正文区无条件带 `overflow-y-auto overscroll-contain`，见下文后续事项。

## 验证与限制

基线 `a063a5cda`，工作树 `fix/trade-panel-wheel-chaining`，2026-12-03，Node 22.15.0，macOS。

- 新增浏览器回归（`apps/terminal/tests/browser/trade-panel-layout.pw.ts`，3 条：内容不溢出时在字段区、底部区、头部滚轮都能滚动页面，1238px 与 1740px 各一条；内容溢出时面板先滚、到尽头后页面滚）。用 Playwright 自带的 Chromium 147（`CI=1`）运行。把 `overscroll-y-contain` 加回去：3 条全部失败，原文为 `Error: wheel over trade-panel-fields`、`Expected: > 0`、`Received: 0`，第三条失败在面板到尽头后页面没有滚动。修复后整个文件 8 条重复两轮，16 次通过。
- 提交前由一个独立的只读评审代理看过改动，采纳三条：`settledScrollOffsets` 原先的第一次比较是两次紧挨着的读数，现在每次比较前都等 150 ms；各检查区域之间原先没有等过 Chromium 的滚轮锁定窗口，后一个区域可能沿用上一次的滚动目标，现在每次复位后等 1 秒；溢出用例里的等待从 700 ms 调到 1 秒。上一条的失败与通过都是改完之后的结果。最后这两次运行用了一份临时配置把夹具服务换到 4279 端口（4179 当时被另一个会话的夹具服务占用），配置未入库。
- 新增源码契约（`responsive-panel-layout.test.ts`：`trade-panel-body` 带 `overflow-y-auto`，视图源码里不出现 `overscroll`）。变异：把 `overscroll-y-contain` 加回去，该用例失败（`expected … not to contain 'overscroll'`）；还原后 9 条通过。
- 其他读这个面板的浏览器套件，修复后 `CI=1` 运行：`trade-panel-all-orders.pw.ts` 7 条通过；`desktop-order-entry-layout.pw.ts`（`mobile-trade-all-orders.playwright.config.ts`）17 条通过。两份日志里都没有 `Failed to run dependency scan` 或 `No matching export`。
- `pnpm --filter @sairn/terminal typecheck` 退出 0。新工作树第一次运行报 113 个错误，全部在图表相关文件里（`Cannot find module '@/types/charting_library'` 等），原因是还没有安装仓库外的图表库；用 `node scripts/fetch-chart-library.mjs --from <主检出的副本>` 装好后为 0 个错误。
- 终端 Vitest：AGENTS.md「Desktop trading layout and order entry」分组，加上引用该视图的 `responsive-panel-layout`、`lazy-trade-settings-modals`、`i18n-reactivity-contract`，以及 `design-token-ratchet`、`chart-build-assets`，共 33 个文件 946 条，`--maxWorkers=4`，全部通过。
- 全量终端 Vitest **没有跑完**：机器同时被其他会话的测试占用（负载约 30），约 17 分钟只出了 208 个文件的结果，于是中止。中止前唯一的失败是 `chart-build-assets.test.ts` 的「pins the repository TradingView source tree to its reviewed digest manifest」，它运行时图表库还没有装进这个新工作树；装好后该文件在上面的 33 个文件里通过。全量结果留给 PR 的 CI。
- 改动的两个 `src` 文件 Biome 通过（`tests/browser` 不在 Biome 的检查范围内）；`git diff --check`、`pnpm memory:check` 通过，`pnpm memory:test` 12/12。

限制：
- 所有滚轮验证都是协议注入的事件。它证明不了物理滚轮或触控板的系统级行为（手势阶段、惯性、真实设备的滚动锁定）。运营方报告的是物理输入下的现象；修复后的版本需要运营方在自己的页面上用鼠标确认是同一个现象并已消失。
- 运营方的预览页运行的是另一个工作树的代码，本次没有改动那个工作树，所以那个页面上现象仍在，直到本分支合入或在本工作树另起开发服务器。
- 没有在 Firefox 里实测；Safari 的结论来自 Playwright 的 WebKit 26.4，不是真实的 Safari。
- 没有发布，也没有推送。

### 推送前补记（2026-12-03）

上面的结果报给运营方后，运营方指示「推送并开 PR」（这一次批准只对应这次推送和开 PR，不含合并与发布）。推送前按 [agent 手册](../../agent-handbook.md)补了两项，对象都是 `8096bf6be`：

- **全量终端 Vitest 跑完了**。上面「没有跑完」说的是第一次尝试；机器负载降到约 8 之后在同一工作树重跑 `pnpm --filter @sairn/terminal test --maxWorkers=4`：836 个文件通过、1 个跳过，13,361 条通过、1 条跳过，用时 315 秒，退出 0。
- **Codex 只读审查一轮**（`gpt-6.2-sol`，推理强度 `low`，由会话工具委派，审 `a063a5cda..8096bf6be`）。提示词要求只读；审查结束后工作树干净，`HEAD` 没有变。结论：没有 P0、P1，评分 9/10。它没有运行 Vitest 或 Playwright，下面的变异表是它的静态推演，本次也没有逐条去跑。
  - P2，已采纳：「同类排查」第一条原文是「桌面上……只有下单面板这一处」，与同一列表里的订单通知一条矛盾。现在限定为桌面网格的面板，并指向订单通知。
  - P3，未采纳：`settledScrollOffsets` 以相隔 150 ms 的两次相同读数判定稳定，审查方认为运行器卡住时，溢出用例里「页面保持为 0」可能提前通过；它没有复现。不改的理由（推断，未用测试证明）：那一步只滚 120px，面板可滚范围超过 200px，前一句断言已经确认面板滚动了，这一次滚轮不会再传给页面；旧代码下的失败也不依赖这句断言。
  - 它指出现有测试钉不住的两种写法：在 `styles.css` 里按 `data-slot` 给面板加回隔离，源码契约看不到，浏览器回归能看到（夹具引入的是真实的 `styles.css`）；在 `trade-panel.tsx` 里给视图外面再套一层会拦住滚动的容器，两者都看不到，因为夹具直接挂载 `TradePanelBodyView`。另外，源码契约不允许视图文件里出现任何 `overscroll` 字样，横向隔离或 `overscroll-auto` 也会让它失败；这是有意从严。

## 后续与替代关系

- 运营方用物理滚轮确认：指针停在下单面板的字段区和底部区时，页面可以上下滚动。
- **订单通知有同一类问题，本次没有改**（不在运营方报告的范围内，留待决定）。`apps/terminal/src/components/trade/tradebox/order-toast.tsx` 的 `scrollRegionClassName` 无条件带 `overflow-y-auto overscroll-contain`，用在通知的正文区和子订单列表区。在通知夹具（`notifications.html`，Chromium 147，协议注入的滚轮）里实测：正文区 `scrollHeight 16 == clientHeight 16`，指针在正文文字上滚轮时页面滚动 0；内联改成 `overscroll-behavior: auto` 后滚动 120；还原后又是 0；指针在页面标题上滚动 120。受影响的只是通知里的文字区域（这次是 111×16px），卡片的内边距、图标和关闭按钮不在其中，通知也会自动消失，所以影响小。建议的改法：只在已经量出的 `scrollable` 为真时加 `overscroll-contain`（该值现在只用于 `aria-label` 与 `tabIndex`），并在 `notifications.pw.ts` 加一条滚轮用例。手机上 Sonner 给通知设了 `touch-action: none`，触摸本来就不会带动页面，与这个类名无关。
- 无替代记录。下次遇到「指针在某块区域上页面滚不动」，先读该区域祖先链上的 `overflow` 与 `overscroll-behavior` 计算值，再比较 `scrollHeight` 与 `clientHeight`。
