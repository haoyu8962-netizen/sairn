<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-twap-reconciliation-lock-wait",
  "date": "2026-12-01",
  "title": "TWAP 创建对账等资产锁时的确认期限与跨页接管",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "pr-review"],
  "summary": "第二波审计第 04 项。可控 Web Locks 和假时钟复现了资产锁忙时确认窗口失效，以及换账户或卸载后另一页不能接管。对账由可取消的宿主任务管理，在锁内复核最新证据。与第 03 项集成后通过 11 文件、283 条用例。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "docs/trading-notifications.md" },
    { "path": "docs/adr/0019-global-trading-notifications.md" },
    { "path": "docs/adr/0022-subscription-staleness-monotonic-clock.md" },
    { "path": "apps/terminal/src/components/trade/twap-reconciliation.tsx" },
    { "path": "apps/terminal/src/lib/trade/twap-order-asset-reservation.ts" },
    { "path": "apps/terminal/src/lib/tests/twap-reconciliation.test.tsx" },
    { "path": "apps/terminal/src/lib/trade/pending-submission-tab-ownership.ts" },
    { "path": "apps/terminal/src/lib/tests/pending-submission-tab-ownership.test.ts" }
  ],
  "supersedes": []
}
-->
# TWAP 创建对账等资产锁时的确认期限与跨页接管

## 背景与范围

同步记录。运营方提供的第二波审计第 04 项基于 `9a1b4e8e`。本项按要求在[第 03 项](2026-12-01-twap-creation-attribution.md)通过检查的工作树上开始。当前会话没有取得可核对的任务标识。

## 结论与依据

提交归属锁决定由哪个标签页核实创建结果。资产锁保护同一账户、网络和资产上的预留写入。旧宿主开始等待资产锁时把提交标成 `active`，超时调度器就跳过这笔提交，跨页归属层也认为它还在发送。一旦持有资产锁的标签页暂停，对账宿主换身份或卸载都无法让出提交归属。

发送中的 hook 继续持有原有标记，对账改由宿主管理工作项。到期转为未确认并取消等待。跨过确认期限后，清理与迟到核实都只尝试立即取锁。资产锁授予时复核提交、归属、候选和截止时间，通过后才在同一锁内处理 ID、预留和结果。跨页归属层还要区分本页发送和本页在等归属锁，获得归属不能清掉真正的发送标记。详见[创建对账的资产锁等待](../../trading-notifications.md#twap-创建对账的资产锁等待)。

## 验证与限制

组件测试固定墙钟、使用假定时器，并用 Web Locks 替身挂起同一资产的请求。替身可以在 AbortSignal 已取消后仍调用旧回调，以检查迟到写入。第二个独立 store 使用同一份存储和归属锁，测试分别在换账户和卸载后让它取得归属，再验证旧回调没有写入。

在 03 已修、04 未修的工作树上先写组件复现，首次选中的 4 个用例均失败。在修复后扩充同一组断言，保留新测试，临时将 04 的宿主和预留辅助函数还原到 03 检查通过时的版本。各次使用同一条命令：

```bash
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'a creation waiting for the asset lock'
```

还原前 7 条通过，还原后 7 条失败，恢复修复后相同测试得到 `7 passed | 49 skipped (56)`（`04-green.log`）。以下是还原后日志里的断言原文，完整输出保存在 Git 忽略的 `.worklog/twap-wave-two/04-red.log`。

| 验证点 | 失败数 | 还原后观察 |
| --- | ---: | --- |
| 已过两分钟，旧锁稍后才授予 | 1 | `expected 'confirming' to be 'unconfirmed'` |
| 已过绝对截止时间，超时回调尚未运行 | 1 | `expected 'success' not to be 'success'` |
| owner 切换、宿主卸载时另一页分别接管 | 2 | `expected false to be true` |
| 获锁时已没有候选 | 1 | `expected 'success' to be 'confirming'` |
| 同 ID 的历史在等锁时变为终态 | 1 | `expected undefined to be 'TWAP finished'` |
| 等锁期间曾出现两个候选，随后又只剩一个 | 1 | `expected 'success' to be 'unconfirmed'` |

第一次运行包括普通资产锁用例的 11 文件组合时，`2 failed | 279 passed (281)`（`.worklog/twap-wave-two/04-group.log`）。其中一条是第 03 项并行变异用例，当时故意绕过对另一主记录已绑定 ID 的检查，结果与修正后复跑见[第 03 项集成补记](2026-12-01-twap-creation-attribution.md#集成时补充的跨页-id-归属检查)。同阶段的 Biome 对变异暂未使用的 `persisted` 参数给出 `lint/correctness/noUnusedFunctionParameters`。另一条是真实的发送中回归，隔离后仍红：

```text
 FAIL  src/lib/tests/twap-reconciliation.test.tsx > TwapReconciliation > waits for the in-flight request to settle, then accepts a new exact active TWAP ID
AssertionError: expected false to be true // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed | 55 skipped (56)
```

共享层拿到归属时会将提交移出“被其他页挡住”的集合。两种状态都使用同一 `activeSubmissionIds` 时，这一步可能同时清掉本页正在发送的事实。同步锁内结算因此可能在发送完成前移除 pending。隔离输出见 `04-sending-red.log`。TWAP store 现在向共享层提供真正处于发送状态的提交集合。归属层据此决定拿锁后是否仍须跳过对账、换身份后是否仍可持锁。普通订单调用者沿用原有接口。

隔离发送中回归使用 `pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'waits for the in-flight request to settle'`。另用下列两份测试加 `-t 'in-flight request to settle|ownership blocker'` 核对发送保护。最终保留所有用例，只还原第 04 项的产品代码、保留第 03 项修复，执行以下命令：

```bash
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx src/lib/tests/pending-submission-tab-ownership.test.ts -t 'a creation waiting for the asset lock|reaches its retention deadline|ownership blocker'
```

原 7 条再加两条，分别是 24 小时保留期限到了停止重试和清理提交，以及已经结束本页发送后仍保留其他标签页的归属阻拦。还原后 `9 failed | 67 skipped (76)`（`04-isolated-red.log`），恢复后 `9 passed | 67 skipped (76)`（`final-focused.log`）。首次 4 条与中间 7 条都包含在最终的 9 条内。

**最终检查。** 基线为 `9a1b4e8e`，包含 03 存储补充和 04 完整修复。从当前工作树根目录执行：

```bash
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx src/lib/tests/tracked-twap-hook.test.tsx src/lib/tests/pending-twap-store.test.ts src/lib/tests/twap-cancel-hook.test.tsx src/lib/tests/twap-cancel-queue.test.tsx src/lib/tests/pending-trading-action-store.test.ts src/lib/tests/pending-submission-tab-ownership.test.ts src/lib/tests/twap-activity-hooks.test.tsx src/lib/tests/order-reconciliation.test.tsx src/lib/tests/twap-order-asset-reservation.test.ts src/lib/tests/order-asset-lock.test.ts
pnpm exec biome check apps/terminal/src/components/trade/twap-reconciliation.tsx apps/terminal/src/hooks/trade/use-tracked-twap-order.ts apps/terminal/src/stores/use-pending-twap-store.ts apps/terminal/src/stores/pending-twap-evidence.ts apps/terminal/src/lib/trade/twap-order-asset-reservation.ts apps/terminal/src/lib/tests/twap-reconciliation.test.tsx apps/terminal/src/lib/tests/pending-twap-store.test.ts apps/terminal/src/lib/tests/tracked-twap-hook.test.tsx apps/terminal/src/lib/trade/pending-submission-tab-ownership.ts apps/terminal/src/lib/tests/pending-submission-tab-ownership.test.ts
pnpm --filter @sairn/terminal typecheck
git diff --check
```

Vitest 为 `Test Files  11 passed (11)`、`Tests  283 passed (283)`。Biome 输出 `Checked 10 files in 42ms. No fixes applied.`。终端类型检查和差异检查退出码均为 0，后者无输出。`pnpm memory:check` 输出 `Work-memory records verified.`，`pnpm memory:test` 为 `# tests 12`、`# pass 12`、`# fail 0`。组合回归与类型检查仍有以下 stderr，完整输出位于 `.worklog/twap-wave-two/final-*.log`：

```text
An update to OrderReconciliation inside a test was not wrapped in act(...).
An update to Probe inside a test was not wrapped in act(...).
An update to TwapReconciliation inside a test was not wrapped in act(...).
apps/website                             |  WARN  Unsupported engine: wanted: {"node":">=22.23.4"} (current: {"node":"v22.15.0","pnpm":"10.21.0"})
```

这次覆盖创建对账的本地状态、预留和通知。没有运行真实的多标签页 Web Locks、设备休眠、交易所或钱包验收。无 Web Locks 时仍按原有方式同步超时记录，缺少资产锁时不会凭候选确认成功。

## 后续与替代关系

由审核人复跑并决定提交。本记录与第 03 项分别描述锁生命周期和候选归属，没有替代既有记录。
