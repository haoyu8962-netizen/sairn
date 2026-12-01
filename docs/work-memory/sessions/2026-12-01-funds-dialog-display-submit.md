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

## Gemini 4 Neon 独立复核后的复现与补测

复核对象为已提交的 `0fb65df0c22f1911d981adb86d6f87ecd93bbda5`。原专项文件 9 条用例，以上首次交付的读数保留。专项从真实 DOM 读取显示值，经真实 `useExchange` 和 `ExchangeClient` 比较内存传输收到的载荷。钱包返回固定假签名，owner 夹具的 `assertCurrent()` 为空实现，专项不核验真实钱包激活、签名恢复或账户切换拦截。

- **8A 成立，已修测试夹具。** 在原清理后读 `getResolvedFormatLocale()`，单跑现货 Max 得到 `Expected: "en-US"`、`Received: "de-DE"`。删除设置键后，`syncStoredSettings()` 对缺失记录沿用内存状态。夹具现通过公开设置动作启用德式数字格式，卸载时恢复用例进入前的偏好与原始存储记录；清理末尾核对生效的数字格式。产品的跨窗口同步行为保持原样。
- **8B 四处均为专项覆盖缺口。** 划转 Max 核对显示 `100,50`、输入 `100.50` 和传输的规范串 `100.5`；发送复核页核对模拟预检费 `1.25` 在激活费句中显示为 `1,25`。收款复核页的费用没有单独的 SDK 交易参数。余额下跌矩阵补入独立永续发送、Unified 与 Portfolio Margin 发送及 Spot → Perp 划转，各自仅降低本次来源余额。另从永续账户打开 Send，用实际组合框切到现货并选择 BTC，核对两次切换都清空旧金额，收款人保留，最终提交所选资产的 Max。
- 首次新增选择用例的模拟鼠标移动与点击发生在同一 React 批次，得到 `Expected: "Spot Account"`、`Received: "Perps Account"`。真实 Select 要求选项已高亮才接受鼠标点击；分别提交两次 DOM 事件后，弹窗经实际回调更新并成功提交。

本次运行的专项命令与上文相同。原清理复现与临时撤掉夹具中的内存恢复动作各单跑 `-t 'sends the spot Max'`，均为 1 条失败，读数同为 `de-DE`。四处覆盖变异在同一轮运行，结果如下。

| 临时变异 | 观察到的失败 | 恢复后的专项 |
| --- | --- | --- |
| 将带尾零的划转金额在 SDK 边界取整 | 1 条，期望 `100.5`，收到 `100` | 1 条通过 |
| 将审阅页的手续费显示为 0 | 1 条，缺少含 `1,25` 的激活费文案 | 1 条通过 |
| 去掉 sendAsset 的同步余额复核、跳过 toPerp 的同步余额复核 | 4 条，各观察到一次本应为零的模拟签名 | 4 条通过 |
| 将用户选择的币种替换成打开弹窗时的币种 | 1 条，选择 BTC 后仍显示 USDC | 1 条通过 |

四处覆盖变异合计 7 条失败、8 条通过；全部恢复后 15 条通过。用例使用 jsdom 的 DOM 事件和假定时器，没有真实钱包、真实签名、网络请求或到账验收。原始输出在本工作树被 Git 忽略的 `.worklog/funds-display-review/`。

另对账户与币种交互用例单跑 `-t 'asset selected after changing'`：只将传给 SDK 的现货发送金额改成 `0.99`，该用例在最终载荷比较处报告预期 `2.12345678`、实际 `0.99`，恢复后 1 条通过。两次按名称运行只执行指定用例。

在复核版本上执行 `pnpm exec biome check apps/terminal/src/lib/tests/funds-dialog-display-submit.test.tsx`（1 文件通过）、`pnpm --filter @sairn/terminal typecheck`（退出码 0）和上文同一条 74 文件分组命令（2269 条通过）。三份额外回归仍分别通过 1、79、11 条。没有新增测试文件，已有分组条目继续生效。
