<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-twap-first-snapshot-storage",
  "date": "2026-12-01",
  "title": "TWAP 首帧读故障恢复与结算时的独立证据",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "pr-review"],
  "summary": "在真实 React 宿主复现三类首帧读故障，并用旧版 store 写回记录验证结算前的归属检查。",
  "thread": null,
  "baseCommit": "a6ee4d8a91e073bdfc1881204e6fa76a41f337ed",
  "commits": [],
  "sources": [
    {"path": "docs/trading-notifications.md"},
    {"path": "docs/adr/0022-subscription-staleness-monotonic-clock.md"},
    {"path": "apps/terminal/src/components/trade/twap-reconciliation.tsx"},
    {"path": "apps/terminal/src/stores/pending-twap-evidence.ts"},
    {"path": "apps/terminal/src/stores/use-pending-twap-store.ts"},
    {"path": "apps/terminal/src/lib/tests/twap-reconciliation.test.tsx"},
    {"path": "apps/terminal/src/lib/tests/pending-twap-store.test.ts"}
  ],
  "supersedes": []
}
-->

# TWAP 首帧读故障恢复与结算时的独立证据

## 背景与范围

本次复核接续[上轮 TWAP 复核](2026-12-01-twap-reconciliation-cross-review.md)。当前分支已包含 `a6ee4d8a`。本轮仅更改第 1、2 条对应的宿主、store、测试和[交易通知契约](../../trading-notifications.md#twap-创建结果归属)。第 3 条仅作源码判断。

## 结论与依据

1. 发起页没有 ID、本页因配额不足仅保留内存 ID、旧页重写后精确 ID 仅存于暂不可读的独立证据，这三类提交均能在已有终态快照的第一次读取失败后错过结算。修复后业务参数相符的快照可以启动定时重读。只有严格读取恢复并通过原有归属检查后才确定候选并取资产锁。本页的 `prune`、超时处理和存储事件沿用同一份内存收据。故障期间已经看见的 ID 按活动与历史来源分别记下，恢复后结合持久化基线判断歧义。当前快照中已消失的 ID 不能用于结算。发起页见到歧义即撤回按参数认领的资格，即使随后禁用基线的存储读取也失败。
2. 旧版 store 去掉主键中的 ID 后，独立证据拒读或 JSON 损坏都曾使直接调用 `resolve` 删除主记录。独立键丢失也能复现。现在结算严格读取目标提交的证据，要求有精确 ID 且独立归属检查返回 `owned`。健康但尚未绑定的提交同样保留。两处生产调用点都先要求 `recordTwapId` 成功，本次在 store API 复现了提前删除，未复现生产通知重复结算。

## 验证与限制

基线首轮宿主定向测试为 `5 failed | 1 passed`。三个发起页故障分别针对主键、本提交独立键和同账户另一条独立键。存储恢复后只推进假时钟，通知仍为 `confirming` 或 `unconfirmed`。旧实现还把只存在于内存的 SDK ID 抹成了 `undefined`。额外对照显示，存储故障时出现两个候选、恢复后缩到一个，基线会误报成功。第一次修复后再拒绝执行禁猜时的主键读取，另一条测试仍误报成功（`1 failed | 7 passed`）。store 最初的拒读与非法 JSON 两例均返回了已删除记录，新增缺键和健康无 ID 两条对照后为 `4 failed`。本地原始输出在 Git 忽略的 `.worklog/twap-final/`。

使用 jsdom、内存 Storage、可控 Web Locks、假定时器和仓库现有的旧版 store 夹具。未连接 Hyperliquid、钱包、Privy 或 AWS。没有执行真实浏览器多标签页测试。测试均追加到原有 Verification 套件。

在当前 worktree 根目录运行的命令如下。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'recovers the first finished snapshot'
pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts -t 'requires readable own evidence|returns the persisted submission exactly once'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx src/lib/tests/pending-twap-store.test.ts -t 'recovers the first finished snapshot|requires readable own evidence|returns the persisted submission exactly once'
pnpm exec biome check apps/terminal/src/components/trade/twap-reconciliation.tsx apps/terminal/src/stores/use-pending-twap-store.ts apps/terminal/src/stores/pending-twap-evidence.ts apps/terminal/src/lib/tests/twap-reconciliation.test.tsx apps/terminal/src/lib/tests/pending-twap-store.test.ts
pnpm --filter @sairn/terminal typecheck
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx src/lib/tests/tracked-twap-hook.test.tsx src/lib/tests/pending-twap-store.test.ts src/lib/tests/twap-cancel-hook.test.tsx src/lib/tests/twap-cancel-queue.test.tsx src/lib/tests/pending-trading-action-store.test.ts src/lib/tests/pending-submission-tab-ownership.test.ts src/lib/tests/twap-activity-hooks.test.tsx src/lib/tests/order-reconciliation.test.tsx src/lib/tests/twap-order-asset-reservation.test.ts src/lib/tests/order-asset-lock.test.ts src/lib/tests/pending-order-store.test.ts
git diff --check
pnpm memory:index
pnpm memory:check
pnpm memory:test
```

| 条目 | 临时还原的产品代码 | 还原后 | 恢复后 |
| --- | --- | --- | --- |
| 1 | 恢复原宿主的首帧 ID 限制、store 的旧读取合并和禁猜分支，保留新的结算守卫 | `7 failed \| 2 passed` | `9 passed` |
| 2 | 恢复原 `resolve` 与独立证据的非严格解析，保留新的首帧恢复行为 | `4 failed` | `4 passed` |

恢复后的定向组合为 `13 passed`，完整相关组为 `Test Files  12 passed (12)`、`Tests  359 passed (359)`。既有用例输出 React `act(...)` 警告。Biome 输出 `Checked 5 files in 91ms. No fixes applied.`。终端类型检查执行 `tsc --noEmit --pretty false`，退出码 0。`git diff --check` 退出码 0，无输出。失败原文汇总在 `.worklog/twap-final/failures.log`，完整测试输出在 `.worklog/twap-final/vitest.log`。

## 后续与替代关系

第 3 条的清理调度缺口在所给空闲页面条件下成立。查重读取会因仍存在的损坏证据返回不可用，每秒重查并不清理证据；宿主的下一次清理按 pending 提交的期限和待补写超时标记安排，没有单独纳入旧证据的到期时间。若期间没有其他动作或 store 更新触发清理，旧键可以持续阻碍新提交直到新提交也到期。这是源码判断，本轮未修改清理策略，也未实测轮询次数。
