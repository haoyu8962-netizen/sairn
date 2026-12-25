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
      "path": "packages/sairn-auto/src/cli/main.ts"
    },
    {
      "path": "packages/sairn-auto/src/tests/cli.test.ts"
    },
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

### Opus 5.6 对抗评审后复验

初评针对 `2762983b0`。评审认可授权失效和额度优先级，要求先处理两套时钟不一致时误报不可卖的问题。另一次只读复核指出无账本的命令行反馈与 MCP 不一致，并建议清理只被测试使用的准备接口。

- 用模拟交易所复现时差 −6、+6、+60 秒时 `sellable` 为零但卖单能成交。概览现在保留按默认保护价估算的数量，另报 `quoteTimeMismatch`。下单仍按新读到的交易所时间复核。盘口确实偏离交易所时间 ±5,001 毫秒的两例均拒绝，模拟交易所收到零单。概览仍用四项读取，状态不发网络请求。
- 0.0002 BTC、买一与标记价 51,000 的用例，默认保护价下金额 9.894 USDC，卖出被拒。只有模拟用户明确指定 51,000 时才通过。`sizeAtBid` 只在买一价下足额时提供，不能自动提高限价或补买。补齐买一价下恰到 10 USDC 的两处旧断言。剩余 12.20 USDC 的测试体现出本地额度允许尝试仍可能没有合适的数量步长，实际准入没有放宽。
- 模拟许可存在但账本和标志文件都丢失。CLI 先移除许可，再报告无法确认并以非零码退出。MCP 没有执行器回答且无有效账本时，即使重复停买也返回错误 `NOT_CONFIRMED`。原来的 `prepareAuthorization` 已移除，单测与命令行均从 `Executor.open` 开始授权。
- 新增或调整的 10 项边界场景在修改前失败。命令行夹具初次错用了试用版的参数名，改用测试网夹具的隔离 HOME 后单独复现两项失败。首轮修正后余下两项未核对刚好达到门槛时的 `sizeAtBid`。补全断言后四个相关文件通过 197 项。继续完善本地额度提示后复跑以上类型检查、共享包 96 项和隔离 HOME 的模拟执行器测试。测试网版全包通过 884 项。未使用真实钱包、真实授权或资金。

## 后续与替代关系

本次不推送、不发布、不做真实交易，保留既有评估和实测的版本边界。测试网真实授权、撮合、重启对账及客户端逐笔询问仍须另验。停买保留卖出，不能代替撤权。
