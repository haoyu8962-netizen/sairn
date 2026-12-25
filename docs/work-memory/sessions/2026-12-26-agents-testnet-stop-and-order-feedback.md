<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-26-agents-testnet-stop-and-order-feedback",
  "date": "2026-12-26",
  "title": "测试网执行器停买与下单反馈",
  "kind": "task",
  "status": "verified",
  "topics": [
    "hyperliquid-api"
  ],
  "summary": "试用分支的停止修正单独移入，保持仅测试网。让状态识别已知额度不足，按交易规则预估可卖数量。",
  "thread": null,
  "baseCommit": "d98332bc0140f079f93045c524b3a1450bfb458a",
  "commits": [
    "2762983b0f8fbc0599bc5d4c7946851c8ca7e636"
  ],
  "sources": [
    {
      "path": "docs/adr/README.md"
    },
    {
      "path": "docs/adr/0066-local-executor-core.md"
    },
    {
      "path": "docs/adr/0070-testnet-executor.md"
    },
    {
      "path": "packages/sairn-auto/README.md"
    },
    {
      "path": "packages/sairn-auto/src/executor.ts"
    },
    {
      "path": "packages/sairn-auto/src/status.ts"
    },
    {
      "path": "packages/sairn-auto/src/account-view.ts"
    },
    {
      "path": "packages/sairn-auto/src/tests/person-commands.test.ts"
    },
    {
      "path": "packages/sairn-auto/src/tests/service.test.ts"
    },
    {
      "path": "packages/sairn-auto/src/tests/mcp.test.ts"
    }
  ],
  "supersedes": []
}
-->
# 测试网执行器停买与下单反馈

## 背景与范围

运营方要求修复 12 月 25 日评估中复现的问题，控制复杂度和性能代价，交给 Opus 5.6 对抗评审。同步记录，未取得可核对的任务标识。从 `feat/agents-auto-testnet` 的干净起点新建独立工作树 `fix/agents-testnet-safety`。试用分支的停止修正单独移入，保持仅测试网。让状态识别已知额度不足，按交易规则预估可卖数量。

## 结论与依据

用账本中已计算的滚动用量和已读的行情，在现有精度、价格保护与最低金额规则下给出提示。实际下单仍独立复核，不新增网络请求或后台轮询。

- 从试用线移入停买作废旧授权窗口的处理，未带入试用网络开关。进一步复现了重新授权时在第一次异步对账中停买仍能获批。现在授权在第一次对账前占用已有的本地许可，停买会撤下它，旧窗口不能完成。缺失或无法核对账本时仍优先停止，报告无法核对未决买入，不能断言没有未决请求。
- `get_status` 将市场列表、单笔金额、滚动金额、买入笔数和提交次数不足分开。最短间隔仍单独计时。已有余额、可用数量、通过精度与最低金额检查的可卖量分别显示。按买一与标记价计算的受保护限价下，部分成交或冻结资金可能让可用部分不足一笔，不建议补买。无有效价格时也不报能卖出。

- 测试网 MCP 离线状态遇到主网账本会报 `WRONG_NETWORK`，不给错误的启动和授权命令。命令行从主网账本报告状态时注明当前构建无法在主网交易，撤权提示指向主网。
- `Ledger.unresolved` 会遍历全账本。权限、撤权提醒和列表现在共用一次过滤，未缓存跨查询状态。用 Node 24 的 `--experimental-strip-types` 调 `describeStatus`，喂入 10,000 条合成的被拒卖单，统计模拟账本的 `unresolved` 取值次数，两个分支均从 3 次降至 1 次。计数、未决列表和 `allowed` 一致。第一次探针把有效期定在恰好 24 小时，按预期得到 `expiring`，调为 7 天后复比。这里只比较过滤次数。

## 验证与限制

基于 `d98332bc0` 的本地工作树，Node 24.15.0、隔离 HOME、模拟交易所及本地进程。新增用例在修正前观察到停买成功后旧窗口退出码仍为 0、余额精度取整后仍低于最低额、额度不足时还提示可买、停买时缺失账本却报无未决请求。修正后测试覆盖等待确认与恢复中的停买、重复停买、未知结果、额度滚动恢复、最低 10 USDC 边界、冻结资金与缺价。

`pnpm --filter @sairn/hl-core --filter @sairn/auto run typecheck`、`pnpm --filter @sairn/hl-core test --maxWorkers=3`（96 项）、在 `packages/sairn-auto` 运行隔离 HOME 的 `vitest run --maxWorkers=3`（876 项）通过。另做主网错放目录和撤权提示回归，先有 2 项失败，修正后相关 70 项通过。主网未启用。`pnpm exec biome check packages/sairn-auto`、`pnpm memory:index`、`pnpm memory:check`、`pnpm memory:test`（13 项）与 `git diff --check` 通过。此处 verified 只指本地验证，已发起 Opus 5.6 对抗评审，结论另记。

核对 ADR 0070 与索引时，发现索引仍称测试网从未发单。已按 12 月 24 日发单记录校正，标明正文首条状态的时点。那笔买单未成交，本轮也没有增加实盘证据。

## 后续与替代关系

本次不推送、不发布、不做真实交易，保留既有评估和实测的版本边界。测试网真实授权、撮合、重启对账及客户端逐笔询问仍须另验。停买保留卖出，不能代替撤权。
