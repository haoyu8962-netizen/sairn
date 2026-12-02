<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-builder-fee-cross-tab-approval",
  "date": "2026-12-01",
  "title": "显式 builder fee 审批的跨标签页互斥",
  "kind": "task",
  "status": "recorded",
  "topics": ["wallet-onboarding", "pr-review"],
  "summary": "两页均在初检读到额度不足时，基线提交两次审批。修复在同网络、owner、builder 的 Web Lock 内直接复读 maxBuilderFee，保留原签名前期限与钱包提示超时行为。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "docs/trading-onboarding.md" },
    { "path": "docs/adr/0053-exchange-action-start-deadline.md" },
    { "path": "packages/hl-react/src/signing/use-builder-fee-approval.ts" },
    { "path": "packages/hl-react/src/internal/exchange/builder-fee-approval-lock.ts" },
    { "path": "apps/terminal/src/lib/tests/builder-fee-approval-cross-tab.test.tsx" }
  ],
  "supersedes": []
}
-->

# 显式 builder fee 审批的跨标签页互斥

## 背景与范围

2026-12-01 在 claude/quota-builder-fee-tabs 工作树复核第二波只读审计第 06 项。两个 React root、两个 QueryClient 共享内存额度和可控 Web Locks，保留真实 useBuilderFeeApproval 与额度查询 hook，替换 SDK 读写端点。第一次运行时只写了复现测试，两个初检都在审批生效前读到不足，断言报 `expected "vi.fn()" to be called 1 times, but got 2 times`。

## 结论与依据

锁键包含网络、转小写的 owner 和 builder。审批在锁内直接请求该组合的 maxBuilderFee，避免加入取锁前已经在途的查询。按原期限限制获锁与读取，复核当前会话、owner 和配置。无 Web Locks 的浏览器在确实需要审批时失败关闭。界面的钱包超时可先结束，底层 SDK 请求结算才放锁。签后展示确认在锁外进行，另一页用自己的锁内读取核实。前一笔结果未知时，只有后续显式授权读到有效且不足的额度才可能再签同一个上限。锁和额度读取无法证明交易所的读取何时反映先前写入。

## 验证与限制

新增回归在修复前先单跑重复签名，1 项失败。补充到 13 个场景后基线 9 项失败、4 项通过。实现后，16 项新增回归与既有审批、会话和资金锁用例共 65 项通过。随后通过 git show 取出 HEAD 的两个原产品文件，暂时移去新增锁模块，原样保留测试。16 项中 12 项重新失败、4 项通过。同键签名再次得到 2；恢复产品文件后 16 项全部通过。

验证命令从工作树根目录运行。协调方的还原复跑、整组测试、Biome 和全仓类型检查使用 Node v24.15.0，首个基线复现未单独记录 Node 版本。工作记忆索引首次生成时用的是系统 Node v22.13.0，pnpm 提示项目需要 >=22.15.0。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx src/lib/tests/builder-fee-approval.test.tsx src/lib/tests/exchange-provider-tree-retirement.test.tsx src/lib/tests/funds-action-lock.test.ts src/lib/tests/use-exchange-funds-action-lock.test.tsx
pnpm exec biome check packages/hl-react/src/internal/exchange/builder-fee-approval-lock.ts packages/hl-react/src/internal/exchange/funds-action-lock.ts packages/hl-react/src/signing/use-builder-fee-approval.ts apps/terminal/src/lib/tests/builder-fee-approval-cross-tab.test.tsx apps/terminal/src/lib/tests/builder-fee-approval.test.tsx apps/terminal/src/lib/tests/exchange-provider-tree-retirement.test.tsx
pnpm typecheck
awk '/^# Wallet signing, onboarding and connection UI$/ {p=1;next} /^# Mobile data presentation$/ {p=0} p && /src\/lib\/tests\// {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run
awk '/^# Wallet signing, onboarding and connection UI$/ {p=1;next} /^# Mobile data presentation$/ {p=0} p && /src\/lib\/tests\// {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=2
awk '/^# Wallet signing, onboarding and connection UI$/ {p=1;next} /^# Mobile data presentation$/ {p=0} p && /src\/lib\/tests\// {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=1
awk '/^# Wallet signing, onboarding and connection UI$/ {p=1;next} /^# Mobile data presentation$/ {p=0} p && /src\/lib\/tests\// {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=2 --sequence.shuffle.files --sequence.seed=42
awk '/^# Confirmation surfaces / {p=1;next} /^# Slider gestures / {p=0} p && /\.test\.tsx?/ {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=2
git diff --check
pnpm memory:index
pnpm memory:check
pnpm memory:test
```

钱包签名组第一次按默认并发跑出 `3 failed | 71 passed (74)`、`31 failed | 1265 passed (1296)`，失败分布为 mobile-agent-sync-modal 29 条、legal-acceptance-modal 1 条、mobile-agent-sync-route 1 条；其中 route 的 beforeEach 报 `Hook timed out in 10000ms.`。降低并发到 2，不延长任何测试超时，上述 74 文件 1296 条全部通过。最终源码上，钱包签名组再与确认流程及类型检查并行运行时，即使用 2 个 worker，mobile-agent-sync-modal 与 mobile-agent-sync-route 仍有 30 条失败，`2 failed | 72 passed (74)`、`30 failed | 1266 passed (1296)`。日志含 `Error: Test timed out in 5000ms.`、`Error: Button not found: Approve mobile trading key` 与 `Error: Hook timed out in 10000ms.`，见 `.worklog/builder-fee-tabs/group-final.log`。全仓 typecheck 退出 0，Biome 对 6 个文件输出 `Checked 6 files in 348ms. No fixes applied.`。确认流程分组 70 文件 2163 条全部通过。

单独用 1 个 worker 跑最终源码时，移动配对弹窗从首条用例等待动态导入超时起出现 29 连败，其余 73 个文件通过（`29 failed | 1267 passed (1296)`，见 `.worklog/builder-fee-tabs/group-isolated.log`）。默认 Vitest 排序会优先运行此前失败的文件。最终整组复跑使用 2 个 worker 并以种子 42 打乱文件顺序，保留用例内部顺序和默认超时；结果为 `Test Files  74 passed (74)`、`Tests  1296 passed (1296)`。日志在 `.worklog/builder-fee-tabs/group-seed-42.log`。部分既有用例向 stderr 输出 React 的 act 警告。

`git diff --check` 无输出。工作记忆索引重新生成，`pnpm memory:check` 输出 `Work-memory records verified.`，`pnpm memory:test` 为 `pass 12`、`fail 0`。

本地临时还原的全部失败栈在 `.worklog/builder-fee-tabs/reverted-vitest.log`。首次整组的逐项标准输出在 `.worklog/builder-fee-tabs/group-vitest.log`；恢复后的单文件和低并发整组日志存放在同一目录。

## 后续与替代关系

共享的初检/最终确认仅拦住查询错误与 undefined（`packages/hl-react/src/signing/use-agent-status.ts:556`），`agent-utils.ts:9` 的比较接受 JavaScript 的隐式数值转换。非协议的数字字符串因此可能被展示为额度达标。此次锁内直读严格校验非负安全整数；未观察到真实接口返回该异常输入。另有一条未验证的离线入口线索：交易授权在 `use-trading-authorization.ts:91` 等待一次可暂停的状态查询，详情需沿 `apps/terminal/src/components/trade/tradebox/trade-panel.tsx:638` 验证实际 UI 资格。以上线索留待独立审查。

交审核人逐行复核与提交。真实钱包、主网、测试网和真实多标签页未验收。
