<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-builder-fee-final-review",
  "date": "2026-12-01",
  "title": "合并后 builder fee 审批的期限竞争与未确认回执",
  "kind": "task",
  "status": "recorded",
  "topics": ["wallet-onboarding", "pr-review"],
  "summary": "复现过期审批占位挡住另一页签名、未确认回执误报通用失败，以及共享锁期限用例覆盖错误。用双页假时钟和独立变异验证了修复。",
  "thread": null,
  "baseCommit": "7c4905b827efdbf526edcf129590330970e44e7f",
  "commits": [],
  "sources": [
    { "path": "docs/trading-onboarding.md" },
    { "path": "packages/hl-react/src/internal/exchange/builder-fee-approval-lock.ts" },
    { "path": "apps/terminal/src/lib/errors/action-error.ts" },
    { "path": "apps/terminal/src/lib/tests/builder-fee-approval-cross-tab.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/action-error.test.ts" },
    { "path": "docs/work-memory/sessions/2026-12-01-builder-fee-approval-tab-liveness.md" }
  ],
  "supersedes": []
}
-->
# 合并后 builder fee 审批的期限竞争与未确认回执

## 背景与范围

本轮复核 `ffe70192` 的实现。工作树 HEAD 是 `7c4905b827efdbf526edcf129590330970e44e7f`，与审核人给出的 `aeef3323` 具有相同的两个父提交 `ffe70192`、`f234aef9` 和相同源码树 `8b56286ef5b8522f34eb4536193c672b33a3f4e2`。复现、还原和验证均在此工作树进行。

## 结论与依据

1. **过期占位。** 第一页持共享锁，第二页晚 10 秒发起审批并已排队。分别模拟第一笔读回低额度时墙钟已经过期，以及同步写记录从第 14,999 毫秒跨进第 15,000 毫秒。原实现在两种时序下都让第二页收到 `BuilderFeeApprovalInProgressError`。现在第一笔写前检查期限，若写入与读回跨过期限就在主锁内删除自己的记录。第二页在剩余期限内签一次。已读到足额的无签名成功分支和调用钱包前的复核各自保留。
2. **未确认回执。** 用真实的 `ExchangeResponseUnverifiedError("approveBuilderFee")` 经过授权按钮使用的 `formatTransferError` 复现了通用失败。增加统一的命名错误映射后，额度复核未能确认的异常进入 `request-unconfirmed`，复用现有译文。
3. **共享锁等待。** 将共享锁等待上限额外延长 60 秒，原锁等待用例仍通过。修订测试在调用 hook 前只占用 `APPROVAL_LOCK`，验证第 8,999 毫秒仍在等待，第 9,000 毫秒返回审批进行中，释放本笔尝试锁，放行后也没有签名。另测浏览器延迟授予新生成的尝试锁，原实现同样报审批进行中，现在报告本次签名期限已过。两条缓存用例也明确等待共享锁。
4. **SDK 错误样本。** 临时删除 `isDefinitiveFailure` 中 `HttpRequestError` 和 `ApiRequestError` 的分类，跨页文件仍然 39 项全部通过，恢复后也通过。该文件确有覆盖缺口。本轮保留现有分类和覆盖范围。
5. **离线合并。** `useBuilderFeeApproval` 和 `useTradingAuthorization` 在初检前拒绝离线起点。Agent 已完成后，builder fee 步骤离线或已有审批时由 `TradingAuthorizationIncompleteError` 表示部分完成。入口的 `AgentStatusError("network")` 不会进入 `submitAndVerify` 的 catch。SDK 执行前的法律网络门禁抛出已列为确定失败的 `LegalActionNotAllowedError`。因此本轮保留 `isDefinitiveFailure` 的离线分类；请求可能已发送的网络错误仍需复读额度。

## 验证与限制

按条目从 worktree 根目录运行了下列定向命令。原始输出保存在本地忽略目录 `.worklog/builder-final/`。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx -t 'lets the queued tab approve|handles a wall-clock jump'
pnpm --dir apps/terminal exec vitest run src/lib/tests/action-error.test.ts -t 'unverified builder fee acknowledgement'
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx -t 'shared approval lock wait|browser delays granting'
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx -t 'lets the queued tab approve'
```

| 还原或变异 | 失败条数 | 恢复后通过条数 | 本地日志前缀 |
| --- | ---: | ---: | --- |
| 还原第 1 条完整修复 | 2 | 4 | `1-` |
| 单独删除写入前期限检查 | 1 | 2 | `1-pre-` |
| 单独删除写入后主锁内撤回 | 1 | 2 | `1-post-` |
| 还原未确认回执映射 | 1 | 1 | `2-` |
| 延长共享锁等待 60 秒，使用旧用例 | 0（38 项通过） | 使用修订用例见下一行 | `3-old-suite-` |
| 延长共享锁等待 60 秒，使用修订用例 | 1 | 2 | `3-main-` |
| 新生成的尝试锁超时仍报审批进行中 | 1 | 2 | `3-private-` |
| 删除 SDK 的 HTTP 和 API 错误分类 | 0（39 项通过） | 39 | `4-http-` |

原始失败摘录如下。

```text
AssertionError: expected BuilderFeeApprovalInProgressError: A buil… to be undefined
AssertionError: expected [ [ …(2) ], [ …(2) ] ] to have a length of 1 but got 2
Received: "The request could not be completed. Try again."
AssertionError: expected undefined to be an instance of BuilderFeeApprovalInProgressError
AssertionError: expected BuilderFeeApprovalInProgressError: A buil… to be an instance of ExchangeActionDeadlineError
```

最终检查命令如下。分组中的重复测试按每次运行单独计数。

```sh
pnpm exec biome check packages/hl-react/src/internal/exchange/builder-fee-approval-lock.ts apps/terminal/src/lib/errors/action-error.ts apps/terminal/src/lib/tests/action-error.test.ts apps/terminal/src/lib/tests/builder-fee-approval-cross-tab.test.tsx
pnpm typecheck
awk '/^# Wallet signing, onboarding and connection UI$/ {p=1;next} /^# Mobile data presentation$/ {p=0} p && /src\/lib\/tests\// {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=2 --sequence.shuffle.files --sequence.seed=42
pnpm --dir apps/terminal exec vitest run --maxWorkers=2 src/lib/tests/action-error.test.ts src/lib/tests/catalog-completeness-contract.test.ts src/lib/tests/exchange-action-acknowledgement.test.ts src/lib/tests/builder-fee-approval-cross-tab.test.tsx
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval.test.tsx src/lib/tests/trading-authorization.test.tsx -t 'offline|reconnection'
git diff --check
pnpm memory:index
pnpm memory:check
pnpm memory:test
```

Biome 输出 `Checked 4 files in 428ms. No fixes applied.`。全仓 `pnpm typecheck` 退出 0。四个专项文件输出 `Test Files  4 passed (4)`、`Tests  202 passed (202)`，其中跨页 39 项、错误展示 102 项、语言目录完整性 46 项、交易所回执 15 项。两个离线入口文件的定向运行输出 `Tests  7 passed | 24 skipped (31)`。这些文件在整组运行时没有使用名称过滤。工作记忆检查分别输出 `Work-memory index updated (local view).`、`Work-memory records verified.`、`pass 12` 和 `fail 0`。`git diff --check` 退出 0，无输出。

钱包组首次与类型检查、专项测试同时运行。失败输出摘录如下，完整日志在 `.worklog/builder-final/wallet.log`。

```text
 FAIL  src/lib/tests/mobile-agent-sync-route.test.tsx > mobile agent sync route > shows the account the key belongs to and the same account that the import writes
Error: Hook timed out in 10000ms.
If this is a long-running hook, pass a timeout value as the last argument or configure it globally with "hookTimeout".
 ❯ src/lib/tests/mobile-agent-sync-route.test.tsx:139:2
 Test Files  1 failed | 75 passed (76)
      Tests  1 failed | 1332 passed (1333)
```

其他检查结束后原命令单独重跑，保留两个 worker、原超时和随机种子。结果为 `Test Files  76 passed (76)`、`Tests  1333 passed (1333)`，见 `.worklog/builder-final/wallet-retry.log`。

## 后续与替代关系

本记录补充[发起页关闭后的 builder fee 审批恢复](2026-12-01-builder-fee-approval-tab-liveness.md)。测试使用可控 Web Locks、假的 info 和签名实现。真实交易所跨节点读写延迟、浏览器崩溃释放锁的时序和实际钱包交互均未验收。
