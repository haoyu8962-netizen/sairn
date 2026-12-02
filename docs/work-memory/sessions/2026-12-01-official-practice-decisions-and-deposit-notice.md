<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-official-practice-decisions-and-deposit-notice",
  "date": "2026-12-01",
  "title": "按官方终端与开发文档裁定审查 B 的待决项；CCTP 充值提示合并为一条通知",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "hyperliquid-api"],
  "summary": "运营方要求待决项先看 app.hyperliquid.xyz 的实践与官方开发文档再决定。读取 2026-12-01 官方生产打包代码（445 个文件，未登录、未签名）与 Hyperliquid 文档后裁定：B-05 Send 拦截全部 HyperCore 系统地址（比官方严，原因是 Sairn 没有官方独立 EVM 划转弹层的保护）；B-03 不改 Max、只更正文档并补测试；B-04 对账余额按账户模式取值；B-01 跟进 (b) 充值弹窗的「状态未知」与页面通知器的后续结果合并为同一条通知（本分支，跟随官方一笔充值一个 toast ID）。B-05/B-03 与 B-04 各在自己的分支。只做本地提交。",
  "thread": null,
  "baseCommit": "27b92299",
  "commits": ["9f23cc8d", "a81d8cd1", "5450f78a"],
  "sources": [
    { "url": "https://app.hyperliquid.xyz/trade/HYPE" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/onboarding/how-to-use-the-hyperevm" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/hyperevm/hypercore-less-than-greater-than-hyperevm-transfers" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/support/faq/manual-borrows" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/account-abstraction-modes" },
    { "path": "apps/terminal/src/components/trade/tradebox/deposit-modal.tsx" },
    { "path": "apps/terminal/src/components/trade/tradebox/cctp-deposit-tracking-notifier.tsx" },
    { "path": "apps/terminal/src/lib/trade/cctp-deposit-notice-handoff.ts" },
    { "path": "docs/cctp-deposits.md" },
    { "path": "docs/trading-notifications.md" }
  ],
  "supersedes": []
}
-->
# 按官方终端与开发文档裁定审查 B 的待决项；CCTP 充值提示合并为一条通知

## 背景与范围

同步记录，未取得任务标识。2026-12-01（UTC+8）。上一轮复核（`2026-12-01-protocol-audit-b-funds-followup`）把 B-03、B-04、B-05 以及 B-01/B-02 的跟进项列为待决。运营方要求先看官方终端 app.hyperliquid.xyz 怎样做、官方开发文档怎样建议，再决定怎样改，然后继续。

做法按 [agent handbook](../../agent-handbook.md)「对照官方终端」：只读，不连钱包，不点交易控件。下载 2026-12-01 的生产打包代码（从 `/trade/HYPE` 的壳出发按引用闭包取得 445 个 `/assets/*.js` 与中英文消息目录），按 react-intl 消息键和协议字符串定位组件；文件名带哈希，下次复查要重新找。打包内容只作为数据读取，没有执行。结论由四路研究子代理各自给出，再由四个独立核验子代理逐条对照打包原文和文档复核。

同一时段另一会话（运营方的编排会话）在本地 `main` 合入了 B-02 与 B-01，并完成了 B-01 的两项 P1（首次读取失败安排复查；两处删除移入资金锁）。本记录的分支都从合入后的本地 `main`（`27b92299`）开出，没有改动那两个分支。

## 结论与依据

| 待决项 | 官方做法（2026-12-01 打包代码 / 文档） | 裁定 |
|---|---|---|
| B-05 Send 系统地址 | `config-*.js` 中 Send 的禁用条件：目的地址是系统地址（`0x2222…2222` 或前缀 `0x200000000000000000000000`）时，除非正好是所选现货代币自己的系统地址，否则禁用；永续一律禁用。HyperCore 与 HyperEVM 之间的划转另有「EVM Transfer」弹层，带 HYPE gas 提示、精度截断、合约核实提示和排除名单。文档：向 `0x2222…` 发送 HYPE 以外的资产会丢失。 | Send 拦截全部系统地址（大小写不敏感，表单与执行守卫各判一次）。比官方严：Sairn 没有那套 EVM 划转保护，Send 文案又是「发到另一个账户」。自转账照官方不拦。分支 `claude/b03-b05-send-earn`。 |
| B-03 借款上限 | `BorrowLendPage-*.js` 的 Max 不读任何上限；info 接口与 SDK 没有上限字段；上限表只出现在文档正文。官方 supply/repay 的 Max 现在是现货 total − hold。 | 不改公式，继续发精确数量；更正 `docs/earn.md` 对官方的描述，补上限偏差和「无拒绝原文样本」，补一条未知拒绝原文逐字显示的测试。另按运营方在编排会话中给出的口径（「SDK 拿不到权威上限时禁止硬编码，界面标注为估算值」，记于 `2026-12-01-protocol-audit-b-funds-followup`），借入弹窗把 Max 标为 `Estimated max` 并加一行说明；官方前端不标注，这是有意的偏差。同一分支。 |
| B-04 Vault 统一账户 | Max 按模式取现货；提交后不对账，只看 `status: ok`。文档：统一账户和组合保证金下 "Individual perp dex user states are not meaningful"。 | 对账次级余额按模式取值（统一/组合保证金取现货，其他取永续；提取不新增硬失败），marker 加可选 `balanceSource`；统一账户存入不再被无关的永续读取失败挡住。分支 `claude/b04-vault-unified-reconciliation`。 |
| (b) 两条充值通知并存 | 一笔充值一个 toast ID，从 `Deposit pending` 原位变成 `Deposit confirmed`。 | 本分支：弹窗「状态未知」提示改由页面通知器接管，结果原位替换。 |
| (a) 锁外删除意向 | 官方没有锁，也没有意向记录。 | 编排会话已改为在资金锁内删除，不再单独处理。 |
| (c) 首次读取失败不复查 | 官方没有自动充值（Privy 账户走 Across 充值地址）。 | 编排会话已修。 |

本分支的实现：

- 新增 `lib/trade/cctp-deposit-notice-handoff.ts`：按「网络、owner、source hash」生成与通知器相同的键，登记弹窗提示的展示 ID 和是否已被关掉。
- `deposit-modal.tsx`：外部钱包充值以「状态未知」结束、有哈希且跟踪记录已保存时，提示用登记的 ID 发出。无哈希、恢复记录没存下、嵌入钱包三种情况保持原样。
- `cctp-deposit-tracking-notifier.tsx`：弹窗关闭后接管该 ID，阶段记为 `dialog-unknown`。状态不变时它保持原样，不会被「转发中」替换。转发成功、明确失败或跟踪器自己的「状态未知」都原位替换它。用户已关掉的，不因状态未变再显示；结果出来时用新的展示 ID 显示。

## 验证与限制

- Codex 只读审查（`gpt-6.2-sol`，强度 low）第 1 轮 6/10：采纳三项——重开弹窗时让出已接管的提示、跟踪记录在本页无结果时消失则撤下提示、原位更新为结果时清掉沿用的未知图标和关闭按钮，各有测试和变异；一个「结果已出则不撤」的保护经变异证明多余（结果出来后跟踪器仍保留该哈希），已删除。未采纳两项并写进 `docs/cctp-deposits.md`：同一帧内点关闭与结果替换的 Sonner 竞态（「转发中→成功」本来就有同样的竞态）；接管前切换账户或网络时弹窗提示留下（改动前即如此）。
- 第 2 轮 7/10：采纳两项——重开弹窗时隐藏已接管的提示并记为已关闭（关窗后不再以「Forwarding deposit」重现，结果用新通知）；切换账户或网络时连同尚未接管的弹窗提示一起撤下（于是第 1 轮未采纳的第二项也已解决）。各有测试和变异。同一帧关闭竞态仍不修，写明影响：失败或未知结果保持未确认，下次会再显示；已提交的成功可能丢失这一条提示。按「最多自动返工 2 轮」到此为止。

- 先红后绿：新增三个用例，用真实 `DepositModal`、真实跟踪 hook 和通知器、模拟的 Arbitrum 与 Circle。修改前两个失败（弹窗提示没有 ID）。三处新规则各做一次变异（不接管、忽略已关掉、不允许转为成功），外加一次针对失败结果的变异，都有测试失败。
- 充值与通知相关 12 个测试文件 830 项通过（`--maxWorkers=4 --testTimeout=30000`）。
- 未运行全量终端 Vitest、浏览器套件和生产构建，也没有在真实钱包上观察通知外观。
- 官方行为来自静态代码：没有登录、没有真实充值；推断「取消型替换被官方显示为已确认」等未实测。

## 后续与替代关系

- B-05/B-03、B-04 各有自己的任务记录（各自分支）。
- 本记录不取代旧记录；`2026-12-01-protocol-audit-b-funds-followup` 中「待运营方决定」的各项由本记录给出裁定。
- 2026-12-02 合入：按运营方要求变基到已合入 B-03/B-05 与 B-04 分支的本地 `main`（`36806b785`）后快进合入。只有 `CHANGELOG.md` 文本冲突，两边条目并列保留，原文不改；B-03/B-05 分支也改过的 13 个语言目录自动合并，没有冲突。变基改写了提交号：`609cf2450`→`9f23cc8d9`、`6e48c5801`→`82236aef3`、`c1af45043`→`a81d8cd11`、`1b0d0dab0`→`5450f78ad`、`be8ecc8d5`→`8befdde2b`、`5b5507653`→`7b4c1e73f`；元数据 `commits` 已改为新提交号。`git range-diff` 核对：除 `CHANGELOG.md` 的上下文外逐提交一致。三个分支全部合入后的本地 `main`（`7b4c1e73f`）上，`pnpm --filter @sairn/terminal typecheck`、`pnpm memory:check`、`pnpm memory:test` 通过；合入后没有再跑 Vitest。
