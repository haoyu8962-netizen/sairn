<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-cctp-replacement-handoff-and-signing-table",
  "date": "2026-12-01",
  "title": "B-02：已核验的 CCTP 替换交易交给页面通知器；签名类型表更正",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "hyperliquid-api", "pr-review"],
  "summary": "协议审查 B 复核中的 B-02 修复与签名表文档更正，分支 claude/b02-b04-deposit-vault。充值弹窗等原哈希超时、而它自己的跟踪查询已核验替换交易转发时，不再弹常驻 unknown、不再删除跟踪记录，交给页面通知器发布结果；跟踪 hook 按小写哈希查记录。docs/hyperliquid-signing.md 的签名类型表按 SDK 0.33.3 补齐为 42 个 L1、17 个 User-Signed。B-04 复核为 P3 且要改对账标记结构，未修。只有本地提交，未推送。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": ["30e7b7732", "f5b7af955", "81498fdcb", "29b771fae"],
  "sources": [
    { "path": "apps/terminal/src/components/trade/tradebox/deposit-modal.tsx" },
    { "path": "apps/terminal/src/hooks/trade/use-cctp-deposit-tracking.ts" },
    { "path": "docs/cctp-deposits.md" },
    { "path": "docs/hyperliquid-signing.md" },
    { "path": "packages/hl-react/src/registries/exchange.ts" }
  ],
  "supersedes": []
}
-->
# B-02：已核验的 CCTP 替换交易交给页面通知器；签名类型表更正

## 背景与范围

同步记录，未取得任务标识。2026-12-01（UTC+8）。整体复核结论在 B-01 分支的记录 `2026-12-01-protocol-audit-b-funds-followup` 里（与本分支各自合并）。本分支原计划同时修 B-02 和 B-04；B-04 复核为 P3，完整修法要改资金动作标记的持久化结构，属于取舍，留给运营方决定。

## 结论与依据

- `deposit-modal.tsx`：弹窗等原哈希 X 超时进入 unknown 时，如果它自己的跟踪查询对同一哈希（不分大小写）已核验为 `forward-submitted`，就不弹 unknown，保留记录后关窗，由 `CctpDepositTrackingNotifier` 发布「Deposit submitted to Hyperliquid」并清理。改动前它弹 unknown 并删记录，已核验的结果再也不会出现，违背 `docs/cctp-deposits.md` 的承诺「the page-level tracker then resolves the replacement」。其他关窗路径的删除规则不变。
- `use-cctp-deposit-tracking.ts`：显式传入的 `sourceHash` 先转小写再查存储，因为存储写入时已转小写。
- `docs/hyperliquid-signing.md`：签名类型表原来把 `cDeposit`、`cWithdraw`、`linkStakingUser`、`convertToMultiSigUser` 列为 L1，并缺少若干方法。按 SDK 0.33.3 每个 `_methods` 文件调用的是 `executeL1Action` 还是 `executeUserSignedAction` 重排，现在是 42 个 L1、17 个 User-Signed，脚本比对无缺无多；User-Signed 与 `USER_SIGNED_METHODS` 一致。

## 验证与限制

### 本机验证（`034d1da4`）

- 先红后绿：还原 `deposit-modal.tsx` 时替换交易用例失败（记录被删）；去掉转小写时大写哈希用例失败。去掉新条件、把普通关窗改为保留记录，这两种变异都有测试失败。
- 充值与通知相关 7 个 Vitest 文件 552 项通过。typecheck 只剩图表库缺失的错误（工作树未执行 `pnpm chart:fetch`）；改动文件过 Biome。`status-motion-surface-contract` 在本工作树 5 秒超时，加长超时后 17 项通过，属于机器负载。
- 未运行全量终端 Vitest、浏览器套件和生产构建。

### Codex 对抗审查（`gpt-6.2-sol`，只读，强度 low）

| 轮次 | 评分 | 处理 |
|---|---|---|
| 1 | 7 | 已核验时不再弹 unknown；签名表补 8 个 L1 方法 |
| 2 | 7 | 跟踪 hook 按小写哈希查找 |
| 3（确认） | 9.5 | 无未关闭问题；建议再补混合大小写输入和 hook 返回值的直接断言 |

## 后续与替代关系

- 关窗时还没核验、关窗之后才核验的时序下，弹窗的常驻 unknown 和通知器的成功通知会同时存在，这在 `9a1b4e8e` 已经如此。要改需要让弹窗和通知器共用同一个逻辑任务（`docs/trading-notifications.md`、ADR 0019）。
- 跟踪查询键里没有 owner（Codex 低置信度，未核实）。
- 本记录不取代任何旧记录。

## 更正（2026-12-22）

本记录原来引用的是变基前的本机提交，GitHub 上没有它们，新克隆里 `pnpm memory:check` 会失败。元数据的 `commits` 已换成 `main` 上标题相同的提交；正文保留原哈希，对应关系：`173f5d51` → `30e7b7732`、`d78ba9f8` → `f5b7af955`、`401ee78c` → `81498fdcb`、`034d1da4` → `29b771fae`。其中 `d78ba9f8`、`401ee78c` 与 `main` 上的提交改动内容不完全相同，正文里针对它的验证结果只对原提交成立。
