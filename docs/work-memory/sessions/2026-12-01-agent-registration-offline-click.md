<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-agent-registration-offline-click",
  "date": "2026-12-01",
  "title": "离线点击注册 Agent，重连后须重新确认",
  "kind": "task",
  "status": "verified",
  "topics": ["wallet-onboarding", "pr-review"],
  "summary": "复现审计第 02 条。显式授权保留点击时的离线状态，普通注册、交易授权、API 钱包新增授权、桌面关联手机都要求重新点击。金库预检后要求注册时继承资金点击的离线状态。验证仅限内存替身和假时钟。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "docs/adr/0053-exchange-action-start-deadline.md" },
    { "path": "docs/trading-onboarding.md" },
    { "path": "apps/terminal/src/lib/tests/establish-connection-offline.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/vault-agent-registration-offline.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/trading-authorization.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/use-api-wallet-controller-query.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/mobile-agent-sync-modal.test.tsx" }
  ],
  "supersedes": []
}
-->
# 离线点击注册 Agent，重连后须重新确认

## 背景与范围

本条同步记录 2026-12-01 只读审计第 02 条在本地工作树的复现和修复。基线和 `origin/main` 均为 `9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea`。未取得会话标识。本次没有提交，由审核人复跑后提交。

## 结论与依据

在已打开的 Establish Connection 弹窗中，已有普通本地 key，内存交易所返回它的角色是 missing。离线点击后，真实 TanStack Query 的 `userRole` 执行查询能够暂停。5 秒后重连，基线在没有新点击时调用了一次 owner 审批替身。该测试使用真实弹窗、注册 hook、状态 hook 和 QueryClient。钱包和网络边界均为内存替身。

- `startExchangeActionDeadline` 在点击处同步读取 `onlineManager` 与 `navigator.onLine`，任一离线就在该次 deadline 上标记 `startedOffline`。普通注册和交易授权将时刻传给始终可执行的 mutation。离线时抛已有 `AgentStatusError("network")`，沿用界面现有分类。此次注册的主动查询、写入注册协调记录、生成 key 和请求签名均在检查之后。
- API Wallet 的新增授权在列表复读之前失败，保留 Generate 已经创建的凭据供在线重新确认。Link mobile device 在读取交易激活情况和生成手机 key 之前失败。手机的激活读取直调 info。测试模拟在重连后才返回已激活，未假设它走 Query 暂停。
- 金库 Deposit / Withdraw 在确定是否需要注册前先等法律、地区和 signer 资格。只读预检仍可能等到重连。随后如需注册，继承点击时刻，按已有可译失败结束。已具有可用 signer 的金库开窗沿用原流程。验证用例点击 Deposit，没有发起 vaultTransfer。
- 在线点击继续核对原 deadline、owner、epoch 和候选 key。显式入口检查覆盖的等待早于 `userRole`，因此没有改共享查询的网络模式。登录、刷新、状态订阅及签名、发送实现均未改动。

## 验证与限制

测试由当前工作树运行，使用本机 Node、pnpm 10.21.0、内存交易所和审批替身。以下恢复后的通过数属于各行的命令或测试文件，可有重叠。

| 场景 | 基线和还原证据 | 恢复后 |
| --- | --- | --- |
| 弹窗与金库 | 弹窗基线、金库基线分别实际得到 1 次审批。单独撤掉注册的 `deadline.startedOffline` 检查，弹窗的 Query 离线、浏览器离线与金库继承三项均为 `AssertionError: expected 1 to be +0 // Object.is equality` | 3 项通过。弹窗的旧点击没有消耗生成 key 的随机数、请求审批或发送，在线重新点击后建立连接。 |
| Enable | 把 `use-trading-authorization.ts` 临时还原为 HEAD，5 秒重连与同一调用栈立即重连两项失败。前者 signAgent 调用 1 次，后者 promise 成功。 | `16 passed (16)`，包含在线慢查询超过期限。 |
| API Wallet 新建、Link mobile device | 分别去掉点击处的离线检查，两项在 5 秒后均为 `AssertionError: expected 1 to be +0 // Object.is equality`。 | 两个定向用例均通过，另含 API Wallet 现有 controller 的 3 个完整文件 76 项通过。 |
| 五个入口一起验证 | 只把 `startExchangeActionDeadline()` 改回始终返回 `{ current }`，五个文件共 `7 failed \| 52 skipped (59)` | 恢复离线标记后同一命令得到 `7 passed \| 52 skipped (59)`。52 项未匹配定向过滤，完整文件另行全部运行。 |

从仓库根目录运行。最终钱包组与类型检查的 Node 环境为 `export PATH="/Users/zhixing/.nvm/versions/node/v22.15.0/bin:$PATH"`。钱包组的路径直接从 AGENTS.md 读取。原分组含一条重复路径，Vitest 去重。

```sh
pnpm memory:index
pnpm --dir apps/terminal exec vitest run src/lib/tests/establish-connection-offline.test.tsx
pnpm --dir apps/terminal exec vitest run src/lib/tests/vault-agent-registration-offline.test.tsx
pnpm --dir apps/terminal exec vitest run src/lib/tests/establish-connection-offline.test.tsx src/lib/tests/vault-agent-registration-offline.test.tsx
pnpm --dir apps/terminal exec vitest run src/lib/tests/trading-authorization.test.tsx
pnpm --dir apps/terminal exec vitest run src/lib/tests/use-api-wallet-controller-query.test.tsx src/lib/tests/mobile-agent-sync-modal.test.tsx -t 'rejects an offline approval click' --testTimeout 30000
pnpm --dir apps/terminal exec vitest run src/lib/tests/use-api-wallet-controller-query.test.tsx src/lib/tests/use-api-wallet-controller.test.tsx src/lib/tests/mobile-agent-sync-modal.test.tsx --maxWorkers 1 --testTimeout 30000
pnpm --dir apps/terminal exec vitest run src/lib/tests/position-limit-close-submit.test.tsx --testTimeout 30000
sed -n '/^# Wallet signing, onboarding and connection UI$/,/^# Mobile data presentation$/{s/^  \([^ ]*\).*$/\1/p;}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers 3 --testTimeout 30000
pnpm exec biome check packages/hl-react/src/internal/exchange/request-scheduler.ts packages/hl-react/src/signing/use-agent-registration.ts packages/hl-react/src/signing/use-trading-authorization.ts apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts apps/terminal/src/components/trade/components/mobile-agent-sync-modal.tsx apps/terminal/src/lib/tests/establish-connection-offline.test.tsx apps/terminal/src/lib/tests/vault-agent-registration-offline.test.tsx apps/terminal/src/lib/tests/trading-authorization.test.tsx apps/terminal/src/lib/tests/use-api-wallet-controller-query.test.tsx apps/terminal/src/lib/tests/mobile-agent-sync-modal.test.tsx
git ls-files -mo --exclude-standard -- '*.ts' '*.tsx' | xargs pnpm exec biome check
pnpm --dir apps/terminal exec vitest run src/lib/tests/establish-connection-offline.test.tsx src/lib/tests/vault-agent-registration-offline.test.tsx src/lib/tests/trading-authorization.test.tsx src/lib/tests/use-api-wallet-controller-query.test.tsx src/lib/tests/mobile-agent-sync-modal.test.tsx --maxWorkers 2 --testTimeout 30000 -t 'rejects a click while|does not start an Agent approval after reconnecting|rejects an offline|captures the offline click'
sed -n '/^# Wallet signing, onboarding and connection UI$/,/^# Mobile data presentation$/{s/^  \([^ ]*\).*$/\1/p;}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers 3 --testTimeout 30000 src/lib/tests/use-api-wallet-controller-query.test.tsx src/lib/tests/use-api-wallet-controller.test.tsx src/lib/tests/position-limit-close-submit.test.tsx
pnpm typecheck
pnpm memory:check
pnpm memory:test
git diff --check
```

- `pnpm memory:index` 生成本地索引。`pnpm memory:check` 输出 `Work-memory records verified.`。`pnpm memory:test` 为 `# pass 12`、`# fail 0`。`git diff --check` 退出 0，无输出。
- 钱包整组 `Test Files  75 passed (75)`、`Tests  1286 passed (1286)`。API Wallet 与限价平仓的 3 个额外文件一起跑，最终为 `Test Files  78 passed (78)`、`Tests  1345 passed (1345)`。限价平仓单跑 13 项通过。Biome 最终输出 `Checked 10 files in 44ms. No fixes applied.`。`pnpm typecheck` 的 hl-react、ui、terminal 均退出 0，伴随 website 的 workspace 提示 `Unsupported engine: wanted: {"node":">=22.23.4"} (current: {"node":"v22.15.0","pnpm":"10.21.0"})`。此命令不含 website 类型检查。
- 夹具初跑出现 `TypeError: window.matchMedia is not a function`。首次验绿时应用和包解析到不同 viem 实例，应用侧生成函数计数错误，出现 `AssertionError: expected "vi.fn()" to be called once, but got 0 times`。修订夹具后同时检查实际 WebCrypto 随机数调用、审批、模拟发送及成功回调。
- 首次手机定向运行出现 `Error: Test timed out in 5000ms.`。延长测试运行超时后得到上表的审批次数失败。三个完整文件的首次默认并发运行有 31 项失败，含 `Button not found`，输出被截断，未对每项归因。随后串行运行有 2 项失败、74 项通过：手机创建和 API Wallet 撤销的精确参数断言多出 `"startedOffline": false`。最终只给离线点击添加标记，保留在线 deadline 原有字段，两条原断言均通过。
- 未测试真实钱包提示、实际签名、链上结果、浏览器断网或真机。未请求 Hyperliquid、钱包、Privy 或 AWS，未运行构建和发布。没有修改禁改文件、被忽略的图表库或 CHANGELOG.md。

## 后续与替代关系

API Wallet 撤销也先等待 `extraAgents`，再将零地址交给审批实现（`apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts` 的 `confirmAction`）。这次只阻止新增授权的离线点击。撤销是否会在短时重连后继续尚未专门复现，交给审核人独立判断。此记录只覆盖审计第 02 条。
