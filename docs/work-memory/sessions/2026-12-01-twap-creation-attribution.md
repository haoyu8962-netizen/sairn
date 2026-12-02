<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-twap-creation-attribution",
  "date": "2026-12-01",
  "title": "TWAP 创建结果按交易所 ID 归属到原提交",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "pr-review"],
  "summary": "第二波只读审计第 03 项。在基线复现了同参数重试或多个候选导致错误成功，以及预留升级失败后丢失 SDK 返回 ID。含后续跨页增补的独立修复版通过 10 个文件、264 条用例，验证限于 mock、假时钟及本地存储替身。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "docs/trading-notifications.md" },
    { "path": "docs/adr/0022-subscription-staleness-monotonic-clock.md" },
    { "path": "apps/terminal/src/lib/tests/twap-reconciliation.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/tracked-twap-hook.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/pending-twap-store.test.ts" }
  ],
  "supersedes": []
}
-->
# TWAP 创建结果按交易所 ID 归属到原提交

## 背景与范围

同步记录。运营方提供的第二波只读审计以 `9a1b4e8e` 为基线，本条处理第 03 项。当前会话没有取得可核对的任务标识。第 04 项的锁等待和跨标签页接管另行记录。

## 结论与依据

旧实现将新出现且参数相同的 TWAP 都视为候选，取开始时间最新的一条。A 的结果未知，B 用相同参数重试且成功时，这个规则会让 A 也显示成功。另一条丢证据的路径是 SDK 已返回 ID，但本地写运行中资产预留失败，此时恢复出的提交只有 intent。

保留交易所 ID 能让同参数的不同提交继续区分。对于没有 ID 的请求，若已观察到多个候选或同参数重试导致归属不清，就保留未确认，即使后来只剩下一个候选。排序不能增加证据。兼容旧标签页还需让它能继续执行资产阻拦和超时处理，同时限定它按参数结算的条件。规则见[全局操作通知规范](../../trading-notifications.md#twap-创建结果归属)。

## 验证与限制

2026-12-01，在基线产品代码上运行新断言：

| 命令 | 结果 |
| --- | --- |
| `pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx -t 'only the retry succeeds\|ambiguous pair'` | `2 failed \| 47 skipped (49)`。两条均得到 `Expected: "unconfirmed"`、`Received: "success"` |
| `pnpm --dir apps/terminal exec vitest run src/lib/tests/tracked-twap-hook.test.tsx -t 'persists the returned TWAP ID'` | `1 failed \| 20 skipped (21)`。模拟运行中预留写入失败后重建 store，记录缺少返回的 `"twapId": 79` |

**修复后还原与复验。** 在已通过的工作树中保留新测试，临时还原第 03 项的产品修复，使用同一条命令验证旧行为，再恢复修复并复跑。原样命令从工作树根目录运行：

```bash
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx src/lib/tests/tracked-twap-hook.test.tsx src/lib/tests/pending-twap-store.test.ts -t 'only the retry succeeds|ambiguous pair|persists the returned TWAP ID|returned ID cannot be persisted|only its successful retry appears|keeps the pending fact readable|keeps the exchange ID attributed|persists ambiguity for both|retains pending execution facts|remembers an exact ID'
```

| 还原内容和断言 | 还原后失败 | 恢复后通过 |
| --- | ---: | ---: |
| 待确认记录与 ID 绑定的持久化，包括旧页重写、已结算 ID、同参歧义、损坏证据和写入失败 | 5 | 5 |
| 提交 hook 的同参重试、预留升级失败和返回 ID 持久化失败 | 3 | 3 |
| 对账宿主对同参重试与两个候选的归属 | 2 | 2 |

还原后为 `10 failed | 80 skipped (90)`，恢复后为 `10 passed | 80 skipped (90)`。其中两条 store 断言在旧代码报 `TypeError: actions.recordTwapId is not a function`，原始业务问题的独立证据是上表之前列出的三条基线失败。之后给损坏证据用例再加一条断言，令现有记录正文为 `{`，尝试绑定 ID 后检查仍有原文。命令 `pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts -t 'retains pending execution facts'` 在修正前得到 `expected null to be '{'`。保留不可解析的证据后，`pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts` 通过 17 条。

**完整相关组。** 每次都用了下面的文件清单。最终检查在修正损坏证据之后再次运行。

```bash
pnpm --dir apps/terminal exec vitest run src/lib/tests/twap-reconciliation.test.tsx src/lib/tests/tracked-twap-hook.test.tsx src/lib/tests/pending-twap-store.test.ts src/lib/tests/twap-cancel-hook.test.tsx src/lib/tests/twap-cancel-queue.test.tsx src/lib/tests/pending-trading-action-store.test.ts src/lib/tests/pending-submission-tab-ownership.test.ts src/lib/tests/twap-activity-hooks.test.tsx src/lib/tests/order-reconciliation.test.tsx src/lib/tests/twap-order-asset-reservation.test.ts
```

第一次输出：

```text
 FAIL  src/lib/tests/twap-cancel-hook.test.tsx > useTwapCancel > does not report a TWAP that finished after an unrecognised response as terminated
TypeError: Cannot read properties of undefined (reading 'toLowerCase')
 Test Files  1 failed | 9 passed (10)
      Tests  1 failed | 261 passed (262)
```

修复创建宿主在活动快照缺少 `user` 时的读取后，`262 passed (262)`。补充回归用例后得到 `263 passed (263)`，最后复跑 `Test Files  10 passed (10)`、`Tests  263 passed (263)`。组内 stderr 含以下三种 React 提示：

```text
An update to OrderReconciliation inside a test was not wrapped in act(...).
An update to Probe inside a test was not wrapped in act(...).
An update to TwapReconciliation inside a test was not wrapped in act(...).
```

**静态和记录检查。** 以下命令都在当前工作树根目录。Biome 输出 `Checked 8 files in 102ms. No fixes applied.`。类型检查运行 `tsc --noEmit --pretty false`，退出码 0，同时 pnpm 输出其他工作区的引擎警告。差异检查退出码 0，无输出。

```bash
pnpm exec biome check apps/terminal/src/components/trade/twap-reconciliation.tsx apps/terminal/src/hooks/trade/use-tracked-twap-order.ts apps/terminal/src/stores/use-pending-twap-store.ts apps/terminal/src/stores/pending-twap-evidence.ts apps/terminal/src/lib/trade/twap-order-asset-reservation.ts apps/terminal/src/lib/tests/twap-reconciliation.test.tsx apps/terminal/src/lib/tests/pending-twap-store.test.ts apps/terminal/src/lib/tests/tracked-twap-hook.test.tsx
pnpm --filter @sairn/terminal typecheck
git diff --check
```

```text
apps/website                             |  WARN  Unsupported engine: wanted: {"node":">=22.23.4"} (current: {"node":"v22.15.0","pnpm":"10.21.0"})
```

`pnpm memory:check` 输出 `Work-memory records verified.`。`pnpm memory:test` 输出 `# tests 12`、`# pass 12`、`# fail 0`。原始本机输出保存在 Git 忽略的 `.worklog/twap-wave-two/`，其中 `03-red.log`、`03-green.log` 保存还原前后的完整断言，`03-group-first.log` 保存首次全组失败及堆栈，`03-group-second.log`、`03-group-final.log` 保存中间两次通过，`03-check-*.log` 保存最后复跑，`03-commands.txt` 保存命令。

测试依赖模拟快照、SDK 回包、Web Locks 和浏览器存储。没有接触真实接口或钱包，没有运行真实浏览器的多标签页验收。

### 集成时补充的跨页 ID 归属检查

第 04 项集成期间，另测发送页只有辅助证据写入失败、兼容的 pending 主记录仍成功保存 ID 的情况。第二页重新打开时可以从主记录恢复该 ID。如果查重只看辅助证据和本页内存，第二页的另一提交仍可认领同一 ID。保留新增断言、临时绕过检查持久化主记录的逻辑，组件组合测试中该 store 用例报 `AssertionError: expected [ true, true ] to deeply equal [ false, false ]`（`.worklog/twap-wave-two/04-group.log`）。恢复对主记录的检查后，`pnpm --dir apps/terminal exec vitest run src/lib/tests/pending-twap-store.test.ts` 通过 18 条。上文的 263 条是开始第 04 项前的测试规模。单独切回含此增补的第 03 项版本，在上文同一 10 文件清单上通过 264 条，终端类型检查通过，8 个 TS/TSX 文件的 Biome 检查无警告。

## 后续与替代关系

按运营方要求，由审核人复查改动并决定提交。没有被本记录替代的旧记录。
