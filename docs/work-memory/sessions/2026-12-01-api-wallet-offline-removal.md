<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-api-wallet-offline-removal",
  "date": "2026-12-01",
  "title": "API Wallet 离线撤销须在线重新确认",
  "kind": "task",
  "status": "verified",
  "topics": ["wallet-onboarding", "pr-review"],
  "summary": "复现 API Wallet 离线确认撤销后重连触发零地址审批。撤销现与新增授权共用点击时的离线检查，保留审核状态供在线重新确认。",
  "thread": null,
  "baseCommit": "929ff0b98be10e7254a4bdcfff295e9bfec8a256",
  "commits": [],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-01-agent-registration-offline-click.md" },
    { "path": "docs/api-wallet-redesign-notes.md" },
    { "path": "docs/adr/0053-exchange-action-start-deadline.md" },
    { "path": "apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts" },
    { "path": "apps/terminal/src/lib/tests/use-api-wallet-controller-query.test.tsx" }
  ],
  "supersedes": []
}
-->
# API Wallet 离线撤销须在线重新确认

## 背景与范围

接续上一条记录中尚未复现的 API Wallet 撤销问题。本次从已提交的 `929ff0b9` 开始，只处理已列出的 API Wallet 的撤销确认。未取得会话标识。

## 结论与依据

打开撤销审核后将 TanStack Query 的 `onlineManager` 置为离线，再调用确认处理函数。基线在 5 秒后重连时向审批替身传了一次零地址和原名 `grid-bot`。此次确认没有第二次点击。控制器此前只在 `current.approval` 存在时检查 `deadline.startedOffline`，撤销对象存在 `current.removal` 中，因此进入了可以暂停的 `extraAgents` 复读。

删除上述动作类型限定后，离线撤销直接返回现有的可译预检错误。列表查询处于 `idle`，审核步骤保持可操作。重连后用户再次确认才会复读列表、请求一次零地址审批并对账。

## 验证与限制

定向命令为 `pnpm --dir apps/terminal exec vitest run src/lib/tests/use-api-wallet-controller-query.test.tsx -t "rejects an offline removal click"`。原产品与临时还原 `current.approval && deadline.startedOffline` 后均为 `1 failed | 10 skipped (11)`。失败消息为 `AssertionError: expected [ { …(2) } ] to deeply equal []`，收到的唯一调用含零地址和 `grid-bot`。修复和恢复后均为 `1 passed | 10 skipped (11)`。单项过滤跳过的测试随完整文件另行运行。

从仓库根目录使用 Node v22.15.0 和 pnpm 10.21.0 运行：

```sh
pnpm exec biome check apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts apps/terminal/src/lib/tests/use-api-wallet-controller-query.test.tsx
pnpm typecheck
sed -n '/^# Wallet signing, onboarding and connection UI$/,/^# Mobile data presentation$/{s/^  \([^ ]*\).*$/\1/p;}' AGENTS.md | xargs pnpm --dir apps/terminal exec vitest run --maxWorkers 3 --testTimeout 30000 src/lib/tests/use-api-wallet-controller-query.test.tsx src/lib/tests/use-api-wallet-controller.test.tsx
git diff --check
pnpm memory:index
pnpm memory:check
pnpm memory:test
```

Biome 输出 `Checked 2 files in 80ms. No fixes applied.`。hl-react、ui、terminal 类型检查退出 0，workspace 中的 website 提示其 Node 要求为 `>=22.23.4`。钱包签名整组加两个 API Wallet 文件为 `Test Files  77 passed (77)`、`Tests  1333 passed (1333)`。

测试使用真实的查询调度、内存列表、审批替身和假时钟。没有请求真实交易所、钱包、Privy 或 AWS，没有验证真机或链上结果。

## 后续与替代关系

这条记录核实并处理了上一轮留下的撤销问题。改动留在当前工作树供审核人复跑和提交。
