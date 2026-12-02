<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-twap-reconciliation-cross-review",
  "date": "2026-12-01",
  "title": "TWAP 回包与候选归属、无新推送的恢复及跨页接管复核",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "pr-review"],
  "summary": "跨模型复核的四条主发现经 store、提交 hook 或真实 React 宿主复现，同时验证了清理与更新交错及同秒触发事件顺序。",
  "thread": null,
  "baseCommit": "2ebfd00978be031274c11140f9edb45941dec8f3",
  "commits": [],
  "sources": [
    { "path": "docs/trading-notifications.md" },
    { "path": "docs/adr/0022-subscription-staleness-monotonic-clock.md" },
    { "path": "apps/terminal/src/stores/pending-twap-evidence.ts" },
    { "path": "apps/terminal/src/stores/use-pending-twap-store.ts" },
    { "path": "apps/terminal/src/hooks/trade/use-tracked-twap-order.ts" },
    { "path": "apps/terminal/src/components/trade/twap-reconciliation.tsx" },
    { "path": "apps/terminal/src/lib/tests/pending-twap-store.test.ts" },
    { "path": "apps/terminal/src/lib/tests/tracked-twap-hook.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/twap-reconciliation.test.tsx" }
  ],
  "supersedes": []
}
-->

# TWAP 回包与候选归属、无新推送的恢复及跨页接管复核

## 背景与范围

本记录接续[上一轮对抗复核](2026-12-01-twap-reconciliation-adversarial-followup.md)。Gemini 4 Neon 提供源码线索，本次在分支头 `2ebfd009` 使用内存 SDK、Storage、假定时器、可控 Web Locks 和真实对账宿主复现。证据仅代表该基线及其后的本地改动。行为契约见[交易通知](../../trading-notifications.md#twap-创建结果归属)。

## 结论与依据

| 条目 | 已观察到的现象 | 修复位置及依据 |
| --- | --- | --- |
| 1 | 已结算 A 占用的 73 被拒后却进入 B 的本页状态，B 不能再绑定 74。另有无关证据损坏、存储可写的情形，SDK 回包的 80 在刷新后丢失。 | `pending-twap-evidence.ts` 区分自己的归属、可用、确证冲突与无法核实。`use-tracked-twap-order.ts` 标记 SDK 回包，`use-pending-twap-store.ts` 将直接收据与可结算的排他归属分开。候选冲突不改本提交的基线。 |
| 2 | 初始历史就是 `finished`。授锁时短暂拒读，恢复后只推进时钟，旧宿主一直是 `unconfirmed`。 | `twap-reconciliation.tsx` 保留受临时读故障阻碍的任务并重读，授锁后仍核对最新候选、归属与期限。 |
| 3 | 旧接管测试直调 store。实际冷页接管符合保守规则，但原发起页退订账户、换网络、卸载或发送期间中断观察，返回后会将无 ID 请求误认成功。 | store 的 `serve` 撤回观察中断记录的参数归属资格。第二个独立模块实例和 React 根渲染真实宿主，分别验证已绑定 ID 的结算、无 ID 的超时，以及原页收到存储事件后撤回旧通知。初次 StrictMode 挂载后新发单可核实唯一候选。 |
| 4 | 主键拒写或明确拒单后，Storage 留有独立证据。未绑定且基线已禁用的记录同样会遗留。 | store 的 `add` 和 `remove` 检查确切主键已消失，再清理未绑定证据。已绑定 ID 保留在查重账本内。主键拒删时保留禁用标记。 |
| 待证实 1 | 两个真实 store 共用内存 Storage，在歧义证据写入后、主记录重读前让另一页在保留期到期时清理。旧实现重新创建了主键。 | `storeTwapEvidence` 明确更新已有主记录，读到缺失时停止，保留创建权给新增和迁移。替身验证这个顺序；独立渲染进程在一次 `getItem` 和随后 `setItem` 之间的调度未验证，Web Storage 也没有原子比较并写入接口。 |
| 待证实 2 | 对已绑定的条件 TWAP 交付同秒 `activated` 与 `waitingForTrigger`。真实历史缓冲区保留两种输入次序，原实现有一次显示仍在等待触发。 | `getLatestTwapHistoryCandidates` 在同秒采用已启动事件，终态仍优先。使用安装的 SDK 状态定义和合成的合法快照，未取得交易所生产快照或发生频率。 |

## 验证与限制

均在当前 worktree 根目录运行。各阶段的完整输出位于 Git 忽略的 `.worklog/twap-neon/`。测试扩充了已存在的套件。未新增 Verification 入口。未连接 Hyperliquid、钱包、Privy 或 AWS，未作真实浏览器多标签页测试。

- 第 1 条的两个报告路径先各自复红。临时恢复旧的 ID 绑定分支后 5 条失败；单独撤去 `resolve` 对已绑定独立证据的检查后 1 条失败。对已知撞号的 SDK 回包，再撤去发起页禁猜标记，本页在辅助基线恢复后会认领另一 ID，1 条失败。恢复后这 6 条全部通过。
- 第 2 条基线授锁时读故障的用例为 `1 failed | 1 passed`。新增主键复读、辅助证据和首次读取不可用的场景后为 `4 failed | 3 passed`。修复后仅将宿主读提交与查归属的两处不可读判定还原为无匹配，为 `6 failed | 1 passed`；恢复后 `7 passed`。通过的对照验证确实已删除的记录不会重试。
- 第 3 条原样拿到另一页的资源锁且看见同参数候选，无法证明原请求的归属。原版真实接管宿主的四个绑定／无 ID 对照通过。发起页中断服务的四个用例失败。还原 `serve` 后为 `4 failed | 5 passed`；放宽接管页无 ID 检查后两个反例误报成功，误将已绑定也限于发起页后两个正例失败。恢复后为 `9 passed`。React 开发模式若在已有无 ID 请求时重放清理，同样保守撤销资格。
- 第 4 条撤去 `add` 和 `remove` 的清理后为 `4 failed | 2 passed`，恢复后 `6 passed`。两个对照覆盖主键拒删时保留歧义，以及已绑定记录离开 pending 后 ID 仍被占用。
- 清理与更新交错的测试，改回全量写入后 1 条失败，恢复后 1 条通过。同秒触发顺序测试，撤去等待／已启动的优先关系后 1 条失败、1 条通过，恢复后 2 条通过。第一次并行运行同秒用例时，另一项正在替换证据 API，得到 `TypeError: (0 , __vite_ssr_import_5__.canUseTwapId) is not a function`。以 API 就绪、产品优先关系尚未调整时的 `tie-rerun-red.log` 作为实际复现，原始中间输出另留于 `tie-red.log`。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts src/lib/tests/tracked-twap-hook.test.tsx -t 'rejects a settled ID without changing|retains the SDK receipt across reload|duplicate SDK receipt|unverifiable snapshot candidate'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'resumes the same unconfirmed TWAP'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx src/lib/tests/tracked-twap-hook.test.tsx -t 'second reconciliation host|initiating host|host left during'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'second reconciliation host'
pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts src/lib/tests/tracked-twap-hook.test.tsx -t 'rolls back unbound evidence|discards orphan evidence|retains the disabled evidence|keeps the exchange ID attributed|surfaces a definitive HTTP rejection'
pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts -t 'removed by another tab during an ambiguity write'
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'already activated trigger TWAP'
pnpm exec biome check apps/terminal/src/components/trade/twap-reconciliation.tsx apps/terminal/src/hooks/trade/use-tracked-twap-order.ts apps/terminal/src/lib/tests/pending-twap-store.test.ts apps/terminal/src/lib/tests/tracked-twap-hook.test.tsx apps/terminal/src/lib/tests/twap-reconciliation.test.tsx apps/terminal/src/stores/pending-twap-evidence.ts apps/terminal/src/stores/use-pending-twap-store.ts
pnpm --filter @sairn/terminal typecheck
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx src/lib/tests/tracked-twap-hook.test.tsx src/lib/tests/pending-twap-store.test.ts src/lib/tests/twap-cancel-hook.test.tsx src/lib/tests/twap-cancel-queue.test.tsx src/lib/tests/pending-trading-action-store.test.ts src/lib/tests/pending-submission-tab-ownership.test.ts src/lib/tests/twap-activity-hooks.test.tsx src/lib/tests/order-reconciliation.test.tsx src/lib/tests/twap-order-asset-reservation.test.ts src/lib/tests/order-asset-lock.test.ts src/lib/tests/pending-order-store.test.ts
git diff --check
pnpm memory:index
pnpm memory:check
pnpm memory:test
```

完整相关组为 `Test Files  12 passed (12)`、`Tests  347 passed (347)`。Biome 输出 `Checked 7 files in 99ms. No fixes applied.`，终端类型检查执行 `tsc --noEmit --pretty false`，退出码 0。`git diff --check` 退出码 0，无输出。`pnpm memory:index` 输出 `Work-memory index updated (local view).`，`pnpm memory:check` 输出 `Work-memory records verified.`，`pnpm memory:test` 为 `12 passed`。完整 Vitest 输出包含部分既有用例的 React `act(...)` 警告。各条的断言失败原文及中间检查失败输出保存在 `.worklog/twap-neon/failed-checks.log`。

## 后续与替代关系

此记录补充前几次局部复核，保留当时的验证边界。审核人负责 `CHANGELOG.md`。按当前三个 TWAP 条目的顺序，建议措辞如下。

1. A terminated TWAP now shows its final status even when its history includes an earlier start. A request without an exchange ID stays unconfirmed after two minutes. Storage failures during confirmation no longer cause an update loop or duplicate confirmation.
2. A TWAP waiting for the market lock still reaches its two-minute confirmation deadline. Another tab on the same account and network can take over and confirm a saved exchange ID. Without that ID, the notification becomes unconfirmed at the deadline.
3. A later TWAP with identical parameters can no longer confirm an earlier unknown request. Only the initiating page can match a unique candidate by parameters, within two minutes and while continuously serving the same account and network. A saved exchange ID can still be verified after a reload.
