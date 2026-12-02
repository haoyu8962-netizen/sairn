<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-builder-fee-cross-tab-review",
  "date": "2026-12-01",
  "title": "复核 builder fee 审批的跨页未决状态、查询缓存与签名期限",
  "kind": "task",
  "status": "recorded",
  "topics": ["wallet-onboarding", "pr-review"],
  "summary": "复现第二页授权误报失败和钱包挂起时永久持锁。签前在锁内保存尝试，在锁外等待钱包，结果未知且额度不足时持续禁止重复签名。补测旧查询、墙钟前跳和读取中止。",
  "thread": null,
  "baseCommit": "d1818ae60c094c6a7e9c972819513fad48e28fce",
  "commits": [],
  "sources": [
    { "path": "docs/trading-onboarding.md" },
    { "path": "docs/adr/0053-exchange-action-start-deadline.md" },
    { "path": "packages/hl-react/src/internal/exchange/builder-fee-approval-lock.ts" },
    { "path": "packages/hl-react/src/signing/builder-fee-submission-storage.ts" },
    { "path": "packages/hl-react/src/signing/use-builder-fee-approval.ts" },
    { "path": "apps/terminal/src/lib/tests/builder-fee-approval-cross-tab.test.tsx" }
  ],
  "supersedes": []
}
-->
# 复核 builder fee 审批的跨页未决状态、查询缓存与签名期限

## 背景与范围

2026-12-01 在独立工作树复核 Gemini 4 Neon 针对 `d1818ae6` 的四条源码审查意见。本次运行了两个独立 React root 和 QueryClient，共用可控的 Web Locks、存储与 info 替身。钱包、交易所请求和时钟均可由测试控制。另用安装的 SDK 和内存 transport 验证畸形回包。改动留在工作区供审核。

## 结论与依据

| 复核项 | 文件和处理 |
| --- | --- |
| 1 成立并修复 | `builder-fee-approval-lock.ts` 返回锁内实际观察到的额度，`use-builder-fee-approval.ts` 取消 exact query、复核身份并回写本页缓存。共用 `builder-fee-approval-cross-tab.test.tsx` 覆盖第二页独立使用公开 hook、晚到旧查询和完整 `useTradingAuthorization` 的最终确认。 |
| 2 成立并修复 | `builder-fee-approval-lock.ts` 与新 `builder-fee-submission-storage.ts` 在锁内按网络、owner、builder 写入并读回带唯一 ID 的尝试记录，再进入原显式签名路径。SDK 的 Promise 在锁外等待。失去原页也会留下记录。结算在同一锁下按尝试 ID 更新。额度不足时，活跃尝试的等待者最多用完原 15 秒，未知或已超出钱包提示时长的尝试立即提示仍在进行。已证实的失败（包括钱包明确拒绝）或协议确认成功会清理本笔记录。若先前的模糊回包已结算，后续锁内读到原申请的额度也可清理记录。低额度本身不能证明前一笔没发出。 |
| 2 的调用及错误反馈 | `use-builder-fee-approval.ts` 关闭审批自动重试，`wallet-approval-timeout.ts` 共享既有时长，`use-trading-authorization.ts` 保留 Agent 已注册的部分成功状态与 pending 原因。新 `builder-fee-approval-errors.ts`、`action-error.ts`、14 份 `messages.po` 给出进行中和协调不可用的具体提示。`action-acknowledgement.ts` 要求 builder fee 的 SDK 成功回包带明确的 default acknowledgement。SDK 可以正常 resolve 一个空对象。对应回归复用 `action-error.test.ts`、`trading-authorization.test.tsx`、`exchange-action-acknowledgement.test.ts` 和跨页测试。 |
| 3 成立，只补测试 | 分别删掉 abort 与读后期限校验，原 16 条用例两次都全绿。跨页测试现断言实际传给 SDK 的 signal 已中止，另用 `vi.setSystemTime` 令墙钟前跳，定时器不触发便返回不足额度，必须零签名。 |
| 4 成立并修复 | 同一墙钟场景返回达标额度，按 ADR 0053 决策 8 允许只读成功。仅在即将提交时执行签名前期限校验。需要审批但缺 Web Locks 时显示 builder fee 专属文案。相关测试及文件与 2、3 共用。 |

产品契约更新在 `docs/trading-onboarding.md` 的 builder fee 和回归清单。四条意见中无整条误报。全部回归都加在已有测试文件中，Verification 分组未变。

## 验证与限制

下表计数按各自筛选条件，部分测试重叠。原产品上先跑红，修后跑绿，再临时还原对应实现复红并恢复。第 3 项对产品做独立变异。完整 stdout/stderr 位于当前工作树的 Git 忽略目录。

| 还原或变异 | 失败数 | 恢复后的通过数 | 本地日志 |
| --- | ---: | ---: | --- |
| 跳过签名时不取消旧查询、不回写额度 | 3 | 3 | `.worklog/builder-fee-gemini/cache-{red,reverted,restored,final}.log` |
| 恢复旧持锁、旧超时和 Agent 包装逻辑 | 6（另 1 条通过） | 7 | `.worklog/builder-fee-gemini/pending-{red,reverted,restored}.log` |
| SDK acknowledgement 检查漏掉 approveBuilderFee | 6（另 9 条通过） | 15 | `.worklog/builder-neon-clock/ack-{red,reverted,restored}.log` |
| 结算写回只等锁 10 秒，另一页锁内慢读 12 秒 | 1 | 1 | `.worklog/builder-neon-clock/cleanup-{red,reverted,restored}.log` |
| 锁内慢读遇墙钟前跳 16 秒，已读到活跃记录却仍抛普通期限错误 | 1 | 1 | `.worklog/builder-neon-clock/pending-clock-{red,reverted,restored}.log` |
| 去掉 pending / unavailable 及部分授权的错误映射 | 3 | 3。错误展示三个文件合计 124 | `.worklog/builder-fee-neon/messages-{red,green,restored-baseline,final}.log` |
| 删掉读取到期的 controller.abort | 1（另 2 条通过） | 3 | `.worklog/builder-neon-clock/{baseline-no-abort,mutated-abort,restored-abort}.log` |
| 删掉读后、签名前期限复核 | 1（另 2 条通过，签名替身被调用 1 次） | 3 | `.worklog/builder-neon-clock/{baseline-no-deadline,mutated-deadline,restored-deadline}.log` |
| 恢复先检查签名期限、后判断已达标 | 1（另 2 条通过） | 3 | `.worklog/builder-neon-clock/{pre-fix,reverted-order,restored-order}.log` |

实际红灯的关键输出如下。更长的栈、用例名与逐项断言见表列日志。

```text
AssertionError: expected +0 to be 10 // Object.is equality
Error: Trading authorization could not be confirmed
AssertionError: expected ExchangeActionDeadlineError: Exchange req… to be an instance of BuilderFeeApprovalInProgressError
AssertionError: expected FundsActionLockUnavailableError: Secure c… to be an instance of BuilderFeeApprovalUnavailableError
AssertionError: expected false to be true // Object.is equality
AssertionError: expected undefined to be an instance of ExchangeResponseUnverifiedError
AssertionError: expected BuilderFeeApprovalInProgressError: A buil… to be AbstractWalletError: Wallet rejected sign… // Object.is equality
AssertionError: expected "vi.fn()" to not be called at all, but actually been called 1 times
AssertionError: expected ExchangeActionDeadlineError: Exchange req… to be undefined
```

开发中首次跑通等待与清理的四文件回归时还有 `1 failed | 58 passed (59)`。SDK 可能从两份依赖路径加载，改用其稳定错误名并校验响应结构后 `59 passed (59)`。慢读和明确拒签的测试在单文件也曾 `1 failed | 27 passed (28)`，修复与独立还原见上表。Biome 首轮还检出两处 `lint/correctness/noUnsafeFinally`，已重写结算路径。

从工作树根目录运行的复现与验证命令如下。使用 Node v24.15.0。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx -t 'reads two initially|pre-lock query still in flight'
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx src/lib/tests/trading-authorization.test.tsx -t 'releases the Web Lock|shared pending approval|unknown outcome|abandons the lock wait|requires Web Locks|incomplete authorization when another'
pnpm --dir apps/terminal exec vitest run src/lib/tests/exchange-action-acknowledgement.test.ts
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx -t 'clears a definite rejection'
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx -t 'aborts a locked allowance read|handles a wall-clock jump'
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx -t 'reports the pending approval when the wall clock jumps'
pnpm --dir apps/terminal exec vitest run src/lib/tests/action-error.test.ts -t 'describes builder fee coordination'
pnpm --dir apps/terminal exec vitest run --maxWorkers=2 src/lib/tests/action-error.test.ts src/lib/tests/errors.test.ts src/lib/tests/mobile-trade-approval-error-message.test.tsx
git ls-files -m -o --exclude-standard | rg '\.tsx?$' | xargs pnpm exec biome check
pnpm typecheck
pnpm --dir apps/terminal exec vitest run --maxWorkers=2 src/lib/tests/{builder-fee-approval-cross-tab.test.tsx,builder-fee-approval.test.tsx,exchange-provider-tree-retirement.test.tsx,funds-action-lock.test.ts,use-exchange-funds-action-lock.test.tsx,trading-authorization.test.tsx,exchange-action-acknowledgement.test.ts,action-error.test.ts,errors.test.ts,mobile-trade-approval-error-message.test.tsx}
awk '/^# Wallet signing, onboarding and connection UI$/ {p=1;next} /^# Mobile data presentation$/ {p=0} p && /src\/lib\/tests\// {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=2 --sequence.shuffle.files --sequence.seed=42
awk '/^# Confirmation surfaces / {p=1;next} /^# Slider gestures / {p=0} p && /\.test\.tsx?/ {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=2
pnpm --dir apps/terminal exec lingui compile
pnpm --dir apps/terminal exec lingui compile --strict
git log -1 --format=%H
git diff --check
pnpm memory:index
pnpm memory:check
pnpm memory:test
```

最终源码的定向检查为 `Test Files  10 passed (10)`、`Tests  232 passed (232)`，钱包整组为 `Test Files  74 passed (74)`、`Tests  1310 passed (1310)`，确认流程整组为 `Test Files  70 passed (70)`、`Tests  2164 passed (2164)`。Biome 输出 `Checked 12 files in 59ms. No fixes applied.`。全仓 `pnpm typecheck` 退出 0。测试分组相互有重叠，分别计数。此前最后一条墙钟与未决提示用例加入前，定向检查为 231 条、钱包组 1309 条、确认组 2164 条，均通过。部分既有组件用例写入 React act 警告。结果保存在 `.worklog/builder-fee-gemini/{focused-final,wallet-final,confirmation-final,typecheck-final,biome}.log`。

`git diff --check` 退出 0、无输出。`pnpm memory:index` 输出 `Work-memory index updated (local view).`，`pnpm memory:check` 输出 `Work-memory records verified.`，`pnpm memory:test` 输出 `pass 12`、`fail 0`。

常规 Lingui 编译输出 `Done in 1s`。两个新提示在 14 种语言都有译文。额外的全目录 `--strict` 编译失败。用 HEAD 的 14 个 PO 文件独立对照，逐语言缺译数相同。两次原始输出分别在 `.worklog/builder-fee-neon/messages-compile.log` 和 `.worklog/builder-fee-neon/messages-baseline-compile.log`。当前工作区严格编译的原始输出如下。

```text
Compiling message catalogs…
Error: Failed to compile catalog for locale id!
Missing 365 translation(s)

Error: Failed to compile catalog for locale ja!
Missing 304 translation(s)

Error: Failed to compile catalog for locale vi!
Missing 365 translation(s)

Error: Failed to compile catalog for locale zh!
Missing 3 translation(s)

Error: Failed to compile catalog for locale hi!
Missing 35 translation(s)

Error: Failed to compile catalog for locale zh-TW!
Missing 365 translation(s)

Error: Failed to compile catalog for locale tr!
Missing 365 translation(s)

Error: Failed to compile catalog for locale ko!
Missing 365 translation(s)

Error: Failed to compile catalog for locale es!
Missing 35 translation(s)

Error: Failed to compile catalog for locale fr!
Missing 35 translation(s)

Error: Failed to compile catalog for locale ru!
Missing 365 translation(s)

Error: Failed to compile catalog for locale pt!
Missing 365 translation(s)

Error: Failed to compile catalog for locale ar!
Missing 35 translation(s)

Done in 2s
```

## 后续与替代关系

本记录局部替代 [上一批审批记录](2026-12-01-builder-fee-cross-tab-approval.md) 中“钱包请求结算才放锁、未知结果后再次低额度可重签”的处理。初检已达标直接成功，仍不需要 Web Locks，也不清理未决记录。若首笔永久未结算或发起页已关闭、额度也一直不足，此后同范围的显式审批可持续被挡住。该记录不按年龄过期。协调只覆盖运行此协议、共享同源站点存储的标签页。其他设备、旧版标签页或删除站点数据不在此保证内。

未接触真实接口、钱包、Privy、AWS，未做真机或浏览器多标签验收。真实钱包挂起频率和交易所写成功后额度可见的延迟均未经实测。协议已明确确认完成后释放该尝试。其后若交易所仍读回旧低额度，现有接口无法保证全局恰好签一次。未改资金操作锁、Agent 注册或被动登录路径。共享初检仅拦查询错误和 undefined（`packages/hl-react/src/signing/use-agent-status.ts:556`），比较时可以发生隐式数值转换（`packages/hl-react/src/signing/agent-utils.ts:9`）。离线授权与初次可暂停查询的关系（`packages/hl-react/src/signing/use-trading-authorization.ts:92`）沿用上一批记录中的未验证线索。
