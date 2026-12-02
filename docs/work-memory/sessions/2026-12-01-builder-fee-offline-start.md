<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-builder-fee-offline-start",
  "date": "2026-12-01",
  "title": "builder fee 审批在离线起点结束",
  "kind": "task",
  "status": "verified",
  "topics": ["wallet-onboarding", "pr-review"],
  "summary": "复现直接离线调用和 Agent 审批完成时离线两条 builder fee 路径。两步授权保留已批准的 Agent，用户须在线重新确认剩余费率审批。",
  "thread": null,
  "baseCommit": "02e08ecd4947a6ae4263e7a4f543f15ace72bb92",
  "commits": [],
  "sources": [
    { "path": "docs/adr/0053-exchange-action-start-deadline.md" },
    { "path": "docs/trading-onboarding.md" },
    { "path": "docs/email-trading-signing.md" },
    { "path": "packages/hl-react/src/signing/use-trading-authorization.ts" },
    { "path": "packages/hl-react/src/signing/use-builder-fee-approval.ts" },
    { "path": "apps/terminal/src/lib/tests/trading-authorization.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/builder-fee-approval.test.tsx" }
  ],
  "supersedes": []
}
-->
# builder fee 审批在离线起点结束

## 背景与范围

Gemini 4 Neon 复核指出，`929ff0b9` 保护了初次点击，但直接调用 builder fee 审批或在 Agent 审批返回时开始第二步仍可能从离线恢复到签名。两条路径均在 `02e08ecd` 的本地工作树上复现。未取得会话标识。

## 结论与依据

- 两步授权中，Agent 完成时若离线且初次资格检查已确定还需批准费率，流程在第二次资格检查前返回 `TradingAuthorizationIncompleteError`，保留 `AgentStatusError("network")` 作为原因。线上重新点击 Enable 会复读状态，跳过已批准的 Agent。
- 只需 Agent 或费率已经批准时，重连可以完成只读确认。若复读才发现费率需要审批，子流程继承第二步起点的离线标记，总流程同样报告「Failed to enable trading」。
- 独立调用 `approve()` 在调用时捕获在线状态和时限，传入的时限优先。mutation 自身使用 `networkMode: "always"`，即使宿主采用默认的在线 mutation，也能在离线期间、首次读额度之前返回网络错误。

## 验证与限制

使用真实 TanStack Query 调度、可控的 `onlineManager`、假时钟及内存签名替身。基线中，Agent 审批结束时断网，5 秒后恢复会触发一次费率审批；直接离线调用在 `"always"` 和 `"online"` 两种宿主设置下重连也各触发一次。修复后旧尝试的费率审批次数均为 0，在线重新确认后为 1。

| 临时还原或变异 | 失败 | 恢复后 |
| --- | --- | --- |
| `use-trading-authorization.ts` 还原到 HEAD | `2 failed \| 18 passed (20)`。已知需要审批时发生一次签名，复读才发现需要时直接返回底层网络错误 | `20 passed (20)` |
| `use-builder-fee-approval.ts` 还原到 HEAD | `3 failed \| 7 passed (10)`。两种宿主设置在重连后均触发签名，同一调用栈内重连也使离线调用成功 | `10 passed (10)` |
| Agent 返回时只看离线标记，一律拒绝 | 两个只读确认用例均失败，`2 failed \| 18 skipped (20)` | 两个用例均随完整文件通过 |

定向命令为 `pnpm --dir apps/terminal exec vitest run src/lib/tests/trading-authorization.test.tsx src/lib/tests/builder-fee-approval.test.tsx`。两份产品文件同时还原到 HEAD 时为 `5 failed | 25 passed (30)`，恢复后为 `30 passed (30)`。只读变异在交易授权文件中用 `-t "can confirm the Agent after reconnecting"` 筛选。首次变异暴露了测试延后接收拒绝的问题，改为立即接收后再次变异，仅剩两个预期的断言失败。

从仓库根目录使用 Node v22.15.0 和 pnpm 10.21.0 运行：

```sh
pnpm exec biome check packages/hl-react/src/signing/use-trading-authorization.ts packages/hl-react/src/signing/use-builder-fee-approval.ts apps/terminal/src/lib/tests/trading-authorization.test.tsx apps/terminal/src/lib/tests/builder-fee-approval.test.tsx
pnpm typecheck
sed -n '/^# Wallet signing, onboarding and connection UI$/,/^# Mobile data presentation$/{s/^  \([^ ]*\).*$/\1/p;}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers 3 --testTimeout 30000 src/lib/tests/use-api-wallet-controller-query.test.tsx src/lib/tests/use-api-wallet-controller.test.tsx
git diff --check
pnpm memory:index
pnpm memory:check
pnpm memory:test
```

Biome 输出 `Checked 4 files in 105ms. No fixes applied.`。hl-react、ui、terminal 的 TypeScript 检查全部退出 0，workspace 中的 website 提示其 Node 要求为 `>=22.23.4`。钱包签名整组加两个 API Wallet 文件为 `Test Files  77 passed (77)`、`Tests  1340 passed (1340)`。

`git diff --check` 无输出，退出 0。`memory:index` 更新了本地索引，`memory:check` 输出 `Work-memory records verified.`，`memory:test` 为 `# pass 12`、`# fail 0`。

## 后续与替代关系

合并 `claude/quota-builder-fee-tabs` 时，保留直接入口的同步捕获和首次复读、获取锁之前的离线拒绝，同时保留该分支锁内的额度复读、身份与期限复核，以及 SDK 提交结束后才释放锁的顺序。此次验证范围为本分支的 mock 测试，不含跨分支合并、真机或链上验收。
