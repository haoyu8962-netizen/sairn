<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-order-toast-wheel-chaining",
  "date": "2026-12-03",
  "title": "订单通知文字区域拦住滚轮：只在内容可滚时保留 overscroll-contain",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "order-entry"
  ],
  "summary": "桌面端指针停在订单通知文字上时页面滚不动：正文与批次明细两个区域固定带 overflow-y-auto 与 overscroll-contain，内容放得下时也截住滚轮。改为只在量出区域确实可滚时加 overscroll-contain，并在通知浏览器套件里加两条滚轮用例。未修复代码在 Playwright 内置 Chromium 上稳定复现，在本机 Chrome 158 上不复现。",
  "thread": null,
  "baseCommit": "a063a5cda",
  "commits": [],
  "sources": [
    {
      "path": "apps/terminal/src/components/trade/tradebox/order-toast.tsx"
    },
    {
      "path": "apps/terminal/tests/browser/notifications.pw.ts"
    },
    {
      "path": "docs/trading-notifications.md"
    },
    {
      "path": "CHANGELOG.md"
    }
  ],
  "supersedes": []
}
-->
# 订单通知文字区域拦住滚轮

## 背景与范围

同步记录。运营方在电脑端反馈：鼠标停在某处时页面无法上下滚动。排查中在订单通知上量到同类现象，运营方确认没有修复过后要求另开一个小 PR。独立工作树 `.claude/worktrees/order-toast-wheel`，分支 `fix/order-toast-wheel-chaining`，基线 `origin/main` `a063a5cda`。PR #67（`604a2f39c`，未合并）也改 `order-toast.tsx`，但没有动滚动区域的类名，合并顺序上会有同文件的相邻改动。

## 结论与依据

- **原因。** `order-toast.tsx` 的 `scrollRegionClassName` 给正文区和批次明细区固定加 `overflow-y-auto overscroll-contain`。两者是滚动容器，`overscroll-behavior: contain` 在没有可滚内容时也阻止滚轮传给页面。
- **修复。** 类名常量去掉 `overscroll-contain`；两个区域各自在 `useScrollableRegion` 量出 `scrollable` 为真时才加上。内容超出时的行为不变：滚轮留在区域内，滚到底也不带动页面。
- **用例。** `notifications.pw.ts` 新增「wheel scrolling over a card」两条：内容放得下时指针停在摘要文字上滚轮，页面 `scrollY` 大于 0；二十条拒绝原因时滚轮滚到区域底部后页面 `scrollY` 仍为 0。输入路径是 Playwright 注入的滚轮事件（`page.mouse.wheel`），不是实体滚轮。

## 验证与限制

版本为工作树未提交改动，基线 `a063a5cda`。

- 修复前，Playwright 1.59.1 内置 Chromium（`CI=1`）：第一条用例重复 3 次全部失败，`scrollY` 为 0；第二条通过。
- 修复前，本机 Google Chrome 158.0.8127.89（配置的本地默认通道）：第一条用例在夹具热身后通过，即这个版本的 Chrome 上没有复现。运营方实际遇到问题的浏览器版本未核对。
- 修复后，内置 Chromium 跑整个通知套件：21 条全过。
- 修复后，本机 Chrome 跑整个套件：20 条通过，1 条失败。失败的是文件里第一条既有用例（`updates one card in place across repeated lazy host mounts under StrictMode`），停在等第一张通知出现（15 秒内数量为 0）。同一现象在修复前的本地 Chrome 运行里也落在当时排第一的用例上，判断为夹具冷启动，未进一步查证。
- `biome check` 两个改动文件通过；`order-toast-placement`、`order-toast-number-format`、`sonner-focus-stack`、`design-token-ratchet` 共 37 条通过。
- `pnpm --filter @sairn/terminal typecheck` 通过（先 `pnpm chart:fetch`；没拉图表库时报 113 个错误，全部在图表相关文件）。`pnpm memory:check` 通过，`pnpm memory:test` 通过。

## 后续与替代关系

- 没有用实体鼠标或触控板在真实页面上确认；没有在 Safari 或 Firefox 上量。
- 本机 Chrome 上通知套件首条用例冷启动失败的原因没有查。
- 运营方最初标注的那个悬停位置是另一个问题，不在本记录范围内。
