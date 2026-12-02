<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-builder-fee-approval-tab-liveness",
  "date": "2026-12-01",
  "title": "发起页关闭后的 builder fee 审批恢复",
  "kind": "task",
  "status": "recorded",
  "topics": ["wallet-onboarding", "pr-review"],
  "summary": "通过每笔尝试的 Web Lock 判断发起页是否还在处理审批，回收已关闭页面的记录。SDK 返回未知结果后单次直读原账户额度，并按尝试 ID 清理。",
  "thread": null,
  "baseCommit": "d1818ae60c094c6a7e9c972819513fad48e28fce",
  "commits": [],
  "sources": [
    { "path": "docs/trading-onboarding.md" },
    { "path": "packages/hl-react/src/internal/exchange/builder-fee-approval-lock.ts" },
    { "path": "packages/hl-react/src/signing/builder-fee-submission-storage.ts" },
    { "path": "apps/terminal/src/lib/tests/builder-fee-approval-cross-tab.test.tsx" },
    { "path": "docs/work-memory/sessions/2026-12-01-builder-fee-cross-tab-review.md" }
  ],
  "supersedes": []
}
-->
# 发起页关闭后的 builder fee 审批恢复

## 背景与范围

2026-12-01，审核人要求修订上一轮第 2 条。复现基线是 `d1818ae60c094c6a7e9c972819513fad48e28fce` 加上上一轮尚未提交的改动。之前持久化的记录仅靠发起页更新。浏览器关闭发起页时，这条记录会在原页消失后继续阻止同一网络、owner 和 builder 的显式审批。

## 结论与依据

发起页先取得按本次尝试 ID 命名的 Web Lock，再取得按网络、owner 和 builder 共享的主锁。在主锁内检查旧记录、探测旧尝试是否仍持锁、直读额度，必要时写入并读回自己的 ID。释放主锁后，发起页再次核对身份和期限才调用钱包。按 ID 的锁持续到 SDK 结算、处理完该笔记录。组件卸载或 UI 超时后，原页中的 SDK 仍可能返回，此时竞争页提示审批仍在进行，也不再发起签名。

浏览器关闭或崩溃会释放该页的锁。下一次显式审批可以在主锁内删除已失去持有者的记录，重新直读额度。额度足够即成功，额度不足才允许通过原有身份与时限检查后签名。只要存储或 Web Locks 无法安全协调，审批就会失败关闭。

SDK 明确拒绝时保留拒绝原因。结果不明时，发起页持有尝试锁，针对原网络、owner 与 builder 立即发起一次只读核实，最多 10 秒。这个上限与已安装的 Hyperliquid SDK 的 `HttpTransport` 默认请求超时一致。确认足额即可成功。额度不足、读失败或超时均保留原审批错误。结算最多用一轮主锁读取的 15 秒等待主锁，再按尝试 ID 清理。如果此次取锁或存储清理失败，也会释放尝试锁。其他页面在下次显式授权时仍能回收遗留记录，重新读取额度。

## 验证与限制

在改产品代码前，两个独立 hook 实例共用可控的 Web Locks 与 info 替身。第一实例挂起 SDK，随后模拟浏览器释放已关页的锁。低额度分支的原始失败为 `AssertionError: promise rejected "BuilderFeeApprovalInProgressError: A buil…" instead of resolving`。足额分支成功返回，但共享记录仍存在。首次测试结果为 `2 failed | 29 skipped (31)`，日志在 `.worklog/builder-fee-liveness/closed-red.log`。

| 基线或临时还原 | 失败 | 恢复后通过 |
| --- | --- | --- |
| 仅核对关页后的低额度和足额分支 | `2 failed` | `2 passed` |
| 上一轮未提交实现运行扩充中的跨页测试 | `8 failed \| 24 passed (32)` | 完成所有补测后 `36 passed (36)` |
| 保留本轮完整测试，将四个产品文件暂时还原到本轮开始时，再恢复 | `11 failed \| 25 passed (36)` | `36 passed (36)` |
| 在缺少 Web Locks 和随机 ID 支持的测试环境中，将实现还原为直接调用 `crypto.randomUUID()` | `1 failed \| 35 skipped (36)` | `1 passed \| 35 skipped (36)` |

还原的文件为 `builder-fee-approval-lock.ts`、`builder-fee-submission-storage.ts`、`use-builder-fee-approval.ts` 和 `wallet-approval-timeout.ts`。快照与日志均在 `.worklog/builder-fee-liveness/`。四组红绿证据分别见 `closed-red.log` / `closed-green.log`、`all-red.log` / `all-final.log`、`full-reverted.log` / `full-restored.log`、`uuid-reverted.log` / `uuid-restored.log`。开发中一次联跑还有 `2 failed | 33 passed (35)`。缺少 Web Locks 和 `crypto.randomUUID` 时抛出了 `TypeError`，旧的主锁探测用例也误选了新建的尝试锁。修正后的断言覆盖两个边界，失败输出在 `preflight.log`。

本轮以新 ID 为唯一持久字段，保留读取上一轮带其他字段的记录的能力。`use-builder-fee-approval.ts` 把未知结果后核实的足额写入当前身份的精确查询缓存。钱包 UI 保留已有时长，`wallet-approval-timeout.ts` 撤回上一轮为按年龄判定存活而增加的常量导出。回归复用现有的 `builder-fee-approval-cross-tab.test.tsx`。开通契约和本记录同步更新。没有新增界面文案。

从本工作树根目录运行了以下命令。Vitest 分组有重叠，分别计数。

```sh
pnpm --dir apps/terminal exec vitest run src/lib/tests/builder-fee-approval-cross-tab.test.tsx
git ls-files -m -o --exclude-standard | rg '\.tsx?$' | xargs pnpm exec biome check packages/hl-react/src/signing/wallet-approval-timeout.ts
pnpm typecheck
pnpm --dir apps/terminal exec vitest run --maxWorkers=2 src/lib/tests/action-error.test.ts src/lib/tests/exchange-action-acknowledgement.test.ts src/lib/tests/catalog-completeness-contract.test.ts
awk '/^# Wallet signing, onboarding and connection UI$/ {p=1;next} /^# Mobile data presentation$/ {p=0} p && /src\/lib\/tests\// {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=2 --sequence.shuffle.files --sequence.seed=42
awk '/^# Confirmation surfaces / {p=1;next} /^# Slider gestures / {p=0} p && /\.test\.tsx?/ {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=2
git diff --check
pnpm memory:index
pnpm memory:check
pnpm memory:test
```

Biome 输出 `Checked 12 files in 63ms. No fixes applied.`。全仓 `pnpm typecheck` 退出 0。三个指定测试文件输出 `Test Files  3 passed (3)`、`Tests  162 passed (162)`，其中错误展示 101 项、SDK 确认回包 15 项、语言目录完整性 46 项。钱包签名与开通整组输出 `Test Files  74 passed (74)`、`Tests  1317 passed (1317)`。确认流程组输出 `Test Files  70 passed (70)`、`Tests  2164 passed (2164)`。`git diff --check` 无输出。完整结果分别保存在前述日志目录的 `biome.log`、`typecheck.log`、`specified.log`、`wallet.log`、`confirmation.log`、`diff.log`。

工作记忆索引输出 `Work-memory index updated (local view).`，元数据检查输出 `Work-memory records verified.`，工具测试为 `pass 12`、`fail 0`。

## 后续与替代关系

本次局部替代[上一轮复核记录](2026-12-01-builder-fee-cross-tab-review.md)第 2 条里“发起页丢失后可持续阻止审批”的处理。第 1、3、4 条的缓存、期限、防止重复签名和提示规则沿用。测试使用内存替身和假时钟。未连接真实交易所、钱包、Privy 或 AWS，未验收浏览器进程崩溃或交易所跨节点的读写可见性。当原请求已经到达交易所但新额度尚不可见，关页后的新点击可能再次审批同一上限。
