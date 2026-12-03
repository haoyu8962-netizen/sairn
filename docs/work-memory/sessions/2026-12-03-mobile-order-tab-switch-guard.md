<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-mobile-order-tab-switch-guard",
  "date": "2026-12-03",
  "title": "N-01：手机切底部页签不再让已确认的订单因 inactive 失败",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "pr-review"],
  "summary": "2026-12-03 深度体检 N-01 的修复，只做这一项，没有合并 KB-77。MobileTradeView 的执行守卫存活标志与页签可见性解耦，卸载时由 layout effect 清理同步置假；inactive 的反馈码改为独立的 order-form-closed，14 个语言目录补齐；TWAP 守卫对未挂载表单先报 inactive。先写测试确认 8 项全红，7 个变异全部被拦住。Codex 只读复审一轮 8.0 分，1 项 major、1 项 minor、1 项 nit 均成立并已修。合并 origin/main 3660f232 后全量单测通过。包体：配对开时 trade startup 实测增量 +196，对旧基线只剩 11 字节，运营方批准后上调 365 字节；随后 #67 合入并重组启动块，余量恢复到 5 kB 以上，上调已撤回，本 PR 不改任何基线。早先「main 自身已超 17 字节」的说法来自未设置配对开关的构建，不成立，正文已更正。",
  "thread": null,
  "baseCommit": "bb270585d1a9901d9aa26c5779e413a44fc3d69b",
  "commits": ["16bf7ae2b", "2a8551ce9"],
  "sources": [
    {"path": "docs/work-memory/sessions/2026-12-03-deep-audit-readonly.md"},
    {"path": "apps/terminal/src/components/trade/mobile/mobile-trade-view.tsx"},
    {"path": "apps/terminal/src/components/trade/mobile/mobile-terminal.tsx"},
    {"path": "apps/terminal/src/domain/trade/order/entry-execution-guard.ts"},
    {"path": "apps/terminal/src/lib/trade/order-submission-feedback.ts"},
    {"path": "apps/terminal/src/lib/tests/mobile-terminal-order-tab-switch.test.tsx"},
    {"path": "packages/hl-react/src/hooks/useExchange.ts"},
    {"path": "docs/confirmation-surfaces.md"},
    {"path": "scripts/check-client-bundle-budget.mjs"},
    {"path": "docs/terminal-performance-baseline.md"}
  ],
  "supersedes": []
}
-->
# N-01：手机切底部页签不再让已确认的订单因 inactive 失败

## 背景与范围

- 同步记录，在 Claude Code 会话（T3 Code）中进行，没有取得任务标识。运营方要求修复 2026-12-03 深度体检的 N-01（[体检记录](2026-12-03-deep-audit-readonly.md) P2-2），只修这一项：不合并重构 KB-77（跨 1000px 断点），不顺手修其他 P3。
- 问题：`mobile-terminal.tsx` 把 `active={activeTab === "trade"}` 传给保持挂载的 `MobileTradeLayout`，`mobile-trade-view.tsx` 把它写进执行守卫读取的 `orderExecutionStateRef.current.active`。订单确认后在等执行路径上的 `legalCheck`、请求调度器或会话锁时，用户切到 Markets 或 Account，`useExchange` 调度回调里的第二次守卫就拦下订单，通知写成「Order market context does not match the submitted asset.」。
- 基线 `origin/main` `bb270585`；工作树 `.claude/worktrees/fix-n01-mobile-order-tab`，分支 `fix/mobile-order-tab-switch-guard`（`--no-track`）。开工时开放的 PR 是 #67、#68、#70。#67 也改 `mobile-terminal.tsx` 与 `mobile-trade-view.tsx`，但改的是页头容器和授权按钮，与本改动不在同一处；它与本分支在 `CHANGELOG.md`、各语言目录和 `docs/confirmation-surfaces.md` 上可能有文本冲突。任务期间 #68、#70、#73 合入，本分支已合并 `origin/main` `3660f232`，只有 `CHANGELOG.md` 一处冲突（两边都在 Fixed 顶部加条目，两条都保留）。

## 结论与依据

- 实现（提交 `16bf7ae2b`）：
  - `mobile-trade-view.tsx`：存活标志渲染时恒为真，由空依赖的 `useLayoutEffect` 在卸载时置假；页签可见性 `active` 不再写入。限价预填、滑点估算与现货触发单回退到 market 的 effect 仍只在 `active` 时运行，没有改。
  - `entry-execution-guard.ts`：TWAP 守卫对 `!state.active` 先报 `inactive`。此前它把「未激活」与「资产不符」写在同一分支，直接报 `market-context-mismatch`。
  - `order-submission-feedback.ts`：`inactive` → 新反馈码 `order-form-closed`，英文「The order was not sent because the order form closed first. Review the order and submit it again.」。仓库有 14 个语言目录（指令写的是 7 种），13 个非英语目录都补了译文。
- 会话或账户变化没有改动，也不靠这个标志：`useOrderSubmit` 在进入 `handleSubmit` 时核对草稿令牌，已排队的请求由 `useExchange` 的请求代次、会话租约与签名前的身份检查拦截。这是读代码得出的，本任务没有为它新写测试。
- 桌面 `trade-panel.tsx` 仍用被动 effect 清理同一个标志，Codex 指出的调度窗口在桌面同样存在；它不在 N-01 范围内，没有改，列在后续。

## 验证与限制

- 先写测试：`mobile-terminal-order-tab-switch.test.tsx` 在未修复的代码上 8 项全红（切签后 0 次请求，反馈码 `market-context-mismatch`），修复后通过；复审后扩到 11 项。它渲染真实的 `MobileTerminal`、`MobileBottomNav`、`MobileTradeLayout`、`MobileTradeView`、`useOrderSubmit`、订单跟踪与 `useExchange`。替身：页签状态与路由市场名（外部 store）、行情与账户数据 hook、Web Locks、SDK 客户端、`getSkipOrderConfirmation` 恒为 true。所以它不证明真实路由导航、确认弹窗、签名，也不证明真实订阅在隐藏期间继续送达数据。
- 变异（逐个改源码、跑该文件、确认变红后还原）：
  | 变异 | 结果 |
  | --- | --- |
  | 恢复旧的 `active` 写法（复审前后各做一次） | 4 项切签用例红；第二次另有 2 项余额用例红 |
  | 卸载清理把标志写成 true | 4 项卸载用例红 |
  | `inactive` 映射回 `market-context-mismatch` | 4 项卸载用例红 |
  | TWAP 守卫对未挂载表单报回 `market-context-mismatch` | 2 项 TWAP 卸载用例红 |
  | `useLayoutEffect` 改回 `useEffect` | 「卸载的那次提交内撤销」1 项红 |
  | 隐藏时不再刷新守卫快照 | 2 项余额不足用例红 |
- Codex 只读复审一轮（`gpt-6.2-astra`、`read-only`、`approval_policy=never`、`low`），8.0 分，审的是合并 `origin/main` 之前的未提交改动：
  - major：卸载用被动 effect 清理，切到 Account 后再离开页面时，卸载已提交而清理未执行的窗口里守卫仍放行。成立，改为 `useLayoutEffect`，并加一条在同一次提交的 layout effect 里调用守卫的用例。
  - minor：数据替身恒为可交易值，钉不住「隐藏后沿用旧快照」。成立，加了切签后可用额降到不足的反向用例（普通单与 TWAP）。
  - nit：文档把旧 TWAP 的失败原因写错，会话说明不够准确。成立，已改。
  修复后没有再送审；缩短英文文案也发生在复审之后。
- 合并 `origin/main` `3660f232` 之后（`2a8551ce9`）：改动文件 Biome 通过；`pnpm --filter @sairn/terminal typecheck` 通过；`pnpm --filter @sairn/terminal test --maxWorkers=4` 840 个文件通过、1 个跳过，13,509 项通过、1 项跳过。合并之前的同一命令是 838 个文件、13,425 项通过。
- 浏览器套件只在合并之前、复审修复之前跑过（`CI=1`）：`mobile-trade-all-orders` 81 项、`order-type-locales` 5 项、默认配置下的 `trade-panel-all-orders`、`mobile-trade-height`、`desktop-order-entry-layout` 共 14 项，全部通过。之后的改动是 `useEffect` → `useLayoutEffect`、文案与测试，没有重跑。
- 包体，第一次读数（2026-12-03，本机 Node 24.15.0，**没有设置** `VITE_MOBILE_PAIRING_ENABLED`）：`origin/main` `3660f232` 的 trade startup 读 +10,017（109 个资产），本分支 +10,165，两份都因超限失败。当时据此向运营方报告「`main` 自身已超 17 字节」。这个结论不成立：CI 总是显式设置该开关，未设置不是 CI 构建的状态。
- 包体，正式测量（2026-12-04，Node 22.15.0，固定元数据，无 `.env.local`，每次构建前清缓存，配对关与开各一份）：
  | trade startup | `origin/main` `3660f232` | 本分支 `2a8551ce` | 差 |
  | --- | --- | --- | --- |
  | 配对关 | 1,695,050（+8,874） | 1,695,215 | +165 |
  | 配对开 | 1,695,969（+9,793） | 1,696,165 | +196 |
  对旧基线四份都通过，但配对开时本分支只剩 11 字节，CI 元数据读数更高（#73 的 CI 在 #68、#70 合入前已读 +9,953）。运营方 2026-12-03 批准上调：基线 1,686,176 → 1,686,541（+365，其中 +196 是实测增量，+169 是余量）。批准时的算式是 17 + 148 + 200，前两个数来自上面那组未设置开关的构建，本记录不把它们当作测量。上调后本分支读 +8,674（关）与 +9,624（开）；配对开用 `perf:budget` 在同一份产物上核对，配对关清缓存后重新构建，都通过。完整表格见[性能基线](../../terminal-performance-baseline.md)。没有用 CI 元数据构建，没有在 Linux 上量。
- 2026-12-04 推送前 `origin/main` 合入 #67（`b5122609`），再次合并（`77db59ad`）：`CHANGELOG.md`、`docs/confirmation-surfaces.md`、`docs/terminal-performance-baseline.md` 三处冲突，两边都保留。合并后 typecheck 通过，全量单测 844 个文件通过、1 个跳过（13,620 项通过）。#67 重新分组了启动块：同样输入下 trade startup 读 1,689,975（关）与 1,690,763（开），对原基线 1,686,176 是 +3,799 与 +4,587，上调不再需要，所以撤回，基线回到 1,686,176（上调提交 `5867f32b` 已推送，撤回是新提交，没有强推）。撤回后只用 `perf:budget` 在配对开的产物上核对过，配对关没有重新构建，按读数是 +3,799。合并后偏紧的是桌面运行时增量：配对关 +9,913（剩 87），配对开 +9,760；`main` `b5122609` 本身没有在这里构建，本分支在其中的份额只有此前成对测量的 +58 与 +67。
- 没有做真机验证，没有发布。

## 后续与替代关系

- 包体预算的上调已撤回（见上）。桌面运行时增量在 #67 之后只剩约 87 字节，CI 若在这一项失败，需要运营方另行决定。
- 桌面 `trade-panel.tsx` 的存活标志仍由被动 effect 清理，与本次移动端修掉的调度窗口相同，未改。
- KB-77（跨 1000px 断点时两个表单互相卸载）未处理：那时订单仍失败关闭，通知现在是 `order-form-closed` 的准确说明。
- 提交后等待运营方批准推送与开 PR；不开启 auto-merge。
