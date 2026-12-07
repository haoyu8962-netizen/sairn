<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-twap-reconciliation-adversarial-followup",
  "date": "2026-12-01",
  "title": "TWAP 创建对账的混版归属、历史终态和存储故障",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "pr-review"],
  "summary": "独立复核的七条 TWAP 发现均在本地复现。核对了两代提交 hook、真实的历史累积排序、等待资产锁、配额不足及删除失败时的任务结果。最终 12 份测试文件、322 条用例通过。",
  "thread": null,
  "baseCommit": "3e2c6a91bb972a786d9e076776c7de213e901af2",
  "commits": [],
  "sources": [
    { "path": "docs/trading-notifications.md" },
    { "path": "docs/adr/0022-subscription-staleness-monotonic-clock.md" },
    { "path": "apps/terminal/src/components/trade/twap-reconciliation.tsx" },
    { "path": "apps/terminal/src/stores/use-pending-twap-store.ts" },
    { "path": "apps/terminal/src/stores/pending-twap-evidence.ts" },
    { "path": "apps/terminal/src/hooks/trade/use-tracked-twap-order.ts" },
    { "path": "apps/terminal/src/lib/trade/twap-order-asset-reservation.ts" },
    { "path": "apps/terminal/src/lib/tests/twap-reconciliation.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/pending-twap-store.test.ts" },
    { "path": "apps/terminal/src/lib/tests/tracked-twap-hook.test.tsx" }
  ],
  "supersedes": []
}
-->

# TWAP 创建对账的混版归属、历史终态和存储故障

## 背景与范围

本记录接续[创建归属](2026-12-01-twap-creation-attribution.md)与[资产锁等待](2026-12-01-twap-reconciliation-lock-wait.md)。条目编号沿用运营方提供的独立复核报告。产品契约见[交易通知](../../trading-notifications.md#twap-创建结果归属)。原始 Vitest 输出在本 worktree 的 `.worklog/twap-followup/`。

## 结论与依据

- 第 5 条。授锁时严格读取失败，已退出的任务按对象身份撤销登记。新的快照可再次核实同一 ID，较早的回调不能删除接手的任务。
- 第 3 条。创建宿主保留同一 ID 事件的交易所时间，按最新时间结算。同一时间的终态优先于运行中状态。不同终态的先后无法判定时等待更新证据，该 ID 仍计入候选总数。
- 第 1 条。旧页可以在两分钟后合法重试，并在成功后删除自身记录。达到这一期限后，即使活动列表只有一个新 ID，原请求也只接受直接绑定的 ID。
- 第 2 条。主记录与独立证据分别尝试写入；刷新或跨页恢复的无 ID 提交缺少连续观察的凭据，即使只剩一个候选也停止参数认领。发起页仍可在确认窗口内核实唯一、无冲突的新候选。
- 第 6 条。新版提交 ID 带版本前缀。独立证据保存失败时才在已禁用的基线记录中保存旧 schema 能回写的精确 ID；旧格式和普通基线重复值不会被解释为绑定。证据矛盾时保留待核实事实。
- 第 7 条。直接回包和后台核实都在资产锁内确认已删除对应主键后才发布结论。删除失败时重试本地处理，重试期间若出现终态则释放该 ID 已建立的运行中预留。以主键已移除作为一次结算的依据，免去新增结算标记与待删除记录之间的同步。若主键已删除后、通知发布前页面退出，该通知可能没有展示。
- 第 8 条。本页保留已到期事实，即使持久化失败也不会被 prune 或 storage 事件回滚。持有归属时按 1 秒起、最多 30 秒的指数退避补写最初的未确认时间。

### 拆分改动的位置

下表中的文件名对应元数据的仓库路径。第 1 条的夹具目录为 `apps/terminal/tests/fixtures/twap-9a1b4e8e/`。文档位置均在 `docs/trading-notifications.md` 的「TWAP 创建结果归属」或「TWAP 创建对账的资产锁等待」。

| 项 | 产品 hunk | 测试 hunk | 文档段落 |
| --- | --- | --- | --- |
| 5 | `twap-reconciliation.tsx` 的 `creationTasks` 登记回调与 `coordinateTwapReconciliation` 的无重试退出 | `twap-reconciliation.test.tsx` 的 `resumes the same unconfirmed TWAP` | 授锁读取失败后恢复 |
| 3 | `twap-reconciliation.tsx` 的 `TwapCandidate`、`historyCandidates`、`getLatestTwapHistoryCandidates` 和最终候选的状态冲突检查 | `twap-reconciliation.test.tsx` 的 `createHistoryBuffer`、异秒与同秒的生命周期、多终态与多 ID | 历史事件时间与终态 |
| 1 | `twap-reconciliation.tsx` 的 `findMatchingCandidate` 在单候选归属时检查两分钟及 `unconfirmedAt` | `tracked-twap-hook.test.tsx` 的 `legacy tab completed a retry`，冻结的旧 hook 与旧存储协议夹具；`twap-reconciliation.test.tsx` 的发起页无 ID 对照，以及已绑定 ID 的迟到、历史文案、软隐藏与 24 小时用例 | 无 ID 的归属窗口 |
| 2 | `use-pending-twap-store.ts` 的 `storeTwapEvidence` 双写、`submittedHere` 和 `canUseTwapId` 的来源检查；`pending-twap-evidence.ts` 的 `forgetUnboundTwapEvidence` 保留已禁用证据；`findMatchingCandidate` 先报告多候选 | `pending-twap-store.test.ts` 的 `writes the ambiguity evidence`；`twap-reconciliation.test.tsx` 的 `two candidates shrink` 及旧页读回双基线的用例 | 刷新、接管与歧义 |
| 6 | `pending-twap-evidence.ts` 的版本前缀、兼容编解码和冲突 ID；`use-pending-twap-store.ts` 的 `createSubmissionId`、主键序列化、`readSubmission`、`hasPendingIdConflict`、冲突行禁止补写或结算 | `pending-twap-store.test.ts` 的旧页超时回写、普通重复基线和两个冲突来源；`twap-reconciliation.test.tsx` 的 `an older tab rewrites a partially persisted binding` | 已知 ID 的混版存储 |
| 7 | `use-pending-twap-store.ts` 的 `deleteSettledTwap` 与 `resolve`；`use-tracked-twap-order.ts` 的 SDK 直接受理分支；`twap-reconciliation.tsx` 和 `twap-order-asset-reservation.ts` 传递、清理终态的精确 ID | `pending-twap-store.test.ts` 和 `tracked-twap-hook.test.tsx` 的 `main-record deletion`；`twap-reconciliation.test.tsx` 的 `ends while settlement deletion` | 发布结论 |
| 8 | `use-pending-twap-store.ts` 的 `readCurrent`、`markUnconfirmed`、`retryUnconfirmedWrites`、`prune`、存储事件与部分更新；`twap-reconciliation.tsx` 的 `expireDue` 调度 | `twap-reconciliation.test.tsx` 的 `backs off failed unconfirmedAt writes` | 两分钟到期时的配额与退避 |

## 验证与限制

### 还原复核

以下是工作树根目录的定向命令。每次只临时撤回相应产品逻辑，保留对应测试。第 1 条首次、复红与恢复均使用完整历史 store 和冻结的真实旧 hook。留在仓库的 CI 用例保留该 hook，仅重定向 store 导入，旧 store 的替身实现用例实际经过的旧写入协议。无需 CI 检出历史提交。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/tracked-twap-hook.test.tsx -t 'legacy tab completed a retry'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'on its initiating tab unconfirmed'
pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts src/lib/tests/twap-reconciliation.test.tsx -t 'writes the ambiguity evidence|two candidates shrink'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'latest lifecycle event in the accumulated TWAP history'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'same second'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'resumes the same unconfirmed TWAP'
pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts src/lib/tests/twap-reconciliation.test.tsx -t 'a legacy tab rewrites the timeout|a repeated ordinary baseline|an older tab rewrites a partially persisted binding|conflicts with the compatibility binding'
pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts src/lib/tests/tracked-twap-hook.test.tsx -t 'main-record deletion'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'ends while settlement deletion'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'backs off failed unconfirmedAt'
```

第 1 条的旧页超时写回分支还原后误报 `success`，另一个未写回分支在该时序上本来就通过；恢复后同组 2 条通过。再隔离还原发起页的确认期限，过期后只有一个新 ID 的用例失败，恢复后连同混版及已绑定 ID 对照的 5 条通过。首次完整组合运行恰在第 1 条单 hunk 变异期间，得到 `1 failed | 319 passed (320)`，唯一失败为 `keeps an unbound TWAP on its initiating tab unconfirmed after a retry became possible`。原始结果在 `integration-initial.log`。

第 2 条初始一个 store 用例与一个组件用例失败；临时恢复旧短路写入和冷启动认领后，共 3 条失败，恢复后 3 条通过。第 3 条异秒顺序还原后 1 条失败、恢复后 1 条通过；回到只按时间取末条的中间实现时，同秒组 2 条失败、1 条通过，恢复后 3 条通过。第 5 条重新留下停止的任务后 1 条失败、恢复后 1 条通过。

第 6 条移除兼容绑定解码与冲突判断后 4 条失败、1 条通过，恢复后 5 条通过。第 7 条跳过主键删除结果检查后 2 条失败、恢复后 2 条通过；单独移除针对精确 ID 的终态预留清理后 1 条失败、恢复后 1 条通过。第 8 条撤回本页超时覆盖后 1 条因 `Maximum update depth exceeded` 失败，恢复后 1 条通过。

第 2 条还核对了健康存储的旧页读回。冷启动限制放得过早时，新宿主跳过歧义处理，旧页读回的两份基线仍为 `ready: true`。将来源限制放到单 ID 的认领检查，并在单候选期限前识别多个候选后，窗口内、刚到期两种情形都能使旧页读到双 `false`。第 6 条的有效 ID 冲突使用了人为改写的记录；正常旧页超时回写只删除未知字段。冲突测试同时核对发起页、恢复页以及对另一个提交的 ID 限制。两项补测命令如下。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'observed ambiguity for a legacy reader'
pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts -t 'conflicts with the compatibility binding'
```

第 2 条将冷启动与期限限制恢复到识别歧义之前，旧页读回组 2 条失败；恢复后 2 条通过。第 6 条还原允许本页内存 ID 覆盖冲突及直接结算的行为，原页冲突组 2 条失败；恢复后 2 条通过。审计提出的历史合并函数遇同秒事件时使用后遍历的条目，因此采用仅用于创建宿主的状态选择函数。

本次用 React 宿主、内存 SDK 和 Storage、可控 Web Locks 与假时钟核对。未进行构建、发布或真实浏览器多标签页验收，未请求 Hyperliquid、钱包、Privy 或 AWS。各项测试均扩充已有套件，新文件为历史协议夹具，没有新增 Verification 测试入口。

### 集成验证

```sh
git log -1 --format=%H
pnpm exec biome check apps/terminal/src/components/trade/twap-reconciliation.tsx apps/terminal/src/hooks/trade/use-tracked-twap-order.ts apps/terminal/src/lib/tests/pending-twap-store.test.ts apps/terminal/src/lib/tests/tracked-twap-hook.test.tsx apps/terminal/src/lib/tests/twap-reconciliation.test.tsx apps/terminal/src/lib/trade/twap-order-asset-reservation.ts apps/terminal/src/stores/pending-twap-evidence.ts apps/terminal/src/stores/use-pending-twap-store.ts apps/terminal/tests/fixtures/twap-9a1b4e8e/use-pending-twap-store.ts apps/terminal/tests/fixtures/twap-9a1b4e8e/use-tracked-twap-order.ts
pnpm --filter @sairn/terminal typecheck
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx src/lib/tests/tracked-twap-hook.test.tsx src/lib/tests/pending-twap-store.test.ts src/lib/tests/twap-cancel-hook.test.tsx src/lib/tests/twap-cancel-queue.test.tsx src/lib/tests/pending-trading-action-store.test.ts src/lib/tests/pending-submission-tab-ownership.test.ts src/lib/tests/twap-activity-hooks.test.tsx src/lib/tests/order-reconciliation.test.tsx src/lib/tests/twap-order-asset-reservation.test.ts src/lib/tests/order-asset-lock.test.ts src/lib/tests/pending-order-store.test.ts
git diff --check
pnpm memory:index
pnpm memory:check
pnpm memory:test
```

第二次完整组合得到 `5 failed | 317 passed (322)`（`integration-late-id.log`）。四个既有迟到历史用例直接将无 ID 记录标成未确认，另一个软隐藏用例将未绑定的活动快照当作最终结果。按照第 1 条契约，历史用例先持久化原请求的 ID，逐一保留原有状态、文案与换语言断言。软隐藏用例先验证只有活动快照时仍是未确认且保持隐藏，再交付精确绑定，核对最终结果重新显示。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'reports late history|hidden confirming TWAP notification again'
pnpm exec biome check --config-path=.worklog/twap-followup/fixture-biome apps/terminal/tests/fixtures/twap-9a1b4e8e/use-pending-twap-store.ts apps/terminal/tests/fixtures/twap-9a1b4e8e/use-tracked-twap-order.ts
```

这 5 个用例定向复跑 `5 passed | 65 skipped (70)`。最终完整回归 `Test Files  12 passed (12)`、`Tests  322 passed (322)`。Vitest 的 stderr 含既有用例的 React `act(...)` 提示。根 Biome 规则覆盖 8 个源码文件，输出 `Checked 8 files in 82ms. No fixes applied.`。对位于该规则范围外的两个夹具用相同配置扩大输入后，输出 `Checked 2 files in 34ms. No fixes applied.`。夹具的旧 hook 仅 store 导入不同，用 `git show 9a1b4e8e` 的原文件重定向该导入后逐字节对比一致。

## 后续与替代关系

终端 typecheck 与 `git diff --check` 均退出 0。`memory:index` 输出 `Work-memory index updated (local view).`，`memory:check` 输出 `Work-memory records verified.`，`memory:test` 输出 `tests 12`、`pass 12`、`fail 0`。完整测试套件与各次失败的原样输出分别在 `.worklog/twap-followup/final-vitest.log` 和 `.worklog/twap-followup/failed-checks.log`。

本记录补充 2026-12-01 的两份 TWAP 记录。原提交的运行结果与本次工作树的结果分别保留。第 4 条 API Wallet 撤销由另一会话处理。
