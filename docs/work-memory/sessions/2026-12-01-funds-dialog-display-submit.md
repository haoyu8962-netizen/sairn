<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-funds-dialog-display-submit",
  "date": "2026-12-01",
  "title": "发送与内部划转弹窗的展示值与 SDK 请求核对",
  "kind": "task",
  "status": "verified",
  "topics": ["account-funding", "pr-review"],
  "summary": "用真实弹窗、输入控件、useExchange 和内存 SDK 传输核对发送、划转的金额与路由，并在锁内核验点击 Max 后余额下降时没有签名或请求。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/lib/tests/funds-dialog-display-submit.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/harness/scheduled-exchange.ts" },
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "docs/funds-dialog-outcome-plan.md" },
    { "path": "docs/number-format-setting.md" }
  ],
  "supersedes": []
}
-->
# 发送与内部划转弹窗的展示值与 SDK 请求核对

## 背景与范围

同步记录。运营方按本地深度审计报告第 3.1 节安排本项，未提供会话 ID。范围是 Send 和 Transfer，充值交给其他会话。产品代码保持基线版本。

## 结论与依据

- 两个弹窗的 Max 入口都是可点击的 Available 数额。用例在英文界面使用德式数字格式，从真实 DOM 读取余额、金额和所选资产。输入框保留点号协议串，审阅页与可用额使用本地化分隔符。
- 发送覆盖独立现货的 spotSend（含激活费审阅和勾选）、独立永续与两类共享余额模式的 sendAsset；将 BTC 映回测试元数据中的 UBTC 及代币 ID，并按地址身份比较 SDK 载荷与显示的混合大小写收款地址。划转的 usdClassTransfer 固定资产为 USDC，核对翻转前后的两个方向。
- 真实 useExchange 执行锁内收款检查、账户模式和法律状态复查、SDK 边界守卫；信息查询、余额快照、钱包、Web Locks 和传输均由本地夹具提供。余额竞争用例把最终法律检查暂停，让弹窗在同一实例上收到更小的来源余额，再释放检查。

## 验证与限制

基线为本记录元数据列出的提交。将传给 SDK 的金额暂改为 0.99，7 个提交用例直接在金额断言失败。同时删掉 spotSend 和 usdClassTransfer 的最终同步余额检查，各自的余额下降用例观察到 1 次模拟签名，预期为 0 次。合计 9 条失败。变异随后全部恢复。

- 专项命令 `pnpm --dir apps/terminal exec vitest run src/lib/tests/funds-dialog-display-submit.test.tsx`：变异时 1 文件 9 条失败。恢复产品实现且修正下述类型问题后的测试文件 1 文件 9 条通过。
- 依照 AGENTS.md 的 Confirmation surfaces 清单（71 文件），另加 `transfer-modal-controls.test.tsx`、`funds-dialogs-session-resolving.test.tsx`、`account-transfers-session-resolving.test.tsx`，从仓库根目录运行如下命令，74 文件、2263 条全部通过。三个额外文件各通过 1、79、11 条。该次分组覆盖的是处理 DOM 可空类型前的测试文件。
- `pnpm exec biome check apps/terminal/src/lib/tests/funds-dialog-display-submit.test.tsx apps/terminal/src/lib/tests/harness/scheduled-exchange.ts`：最终两文件通过。首次类型检查报告 `candidate.textContent` 与 `control.textContent` 可能为空（TS18047），以及给 `displayedTokenId` 传入可空值（TS2345）；随后处理了这三处。最终运行 `pnpm --filter @sairn/terminal typecheck`，退出码 0，无 TypeScript 诊断。pnpm 对非目标包 apps/website 发出 Node 引擎版本警告。
- `git diff --check` 通过。任务记录运行 `pnpm memory:check` 通过，`pnpm memory:test` 通过 12 条。
- 本地原始测试与类型检查输出保存在 Git 忽略的 `.worklog/funds-display/`。

```sh
awk '/^# Confirmation surfaces / {group=1; next} group && /^$/ {exit} group && /^  / {print $1}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers=3 src/lib/tests/transfer-modal-controls.test.tsx src/lib/tests/funds-dialogs-session-resolving.test.tsx src/lib/tests/account-transfers-session-resolving.test.tsx
```

## 后续与替代关系

本次覆盖的路径未复现展示值与实际发送值不一致，未登记 KNOWN MISMATCH。审核人负责更新确认面文档与变更日志并提交。本记录只覆盖 jsdom 和假定时器的离线测试，不涉及真实签名、到账、浏览器或发布验收。
