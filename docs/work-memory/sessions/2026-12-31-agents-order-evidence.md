<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-31-agents-order-evidence",
  "date": "2026-12-31",
  "title": "合入执行器的订单证据核对，并修个人执行器的部分成交",
  "kind": "task",
  "status": "recorded",
  "topics": ["ai-trading", "hyperliquid-api"],
  "summary": "把 2026-12-26 审计分支的修复合入：矛盾回报、共用编号的额度、归属复查、旧余额和限频。另修个人执行器：IOC 部分成交且回包丢失时一直停在结果不明。没有真实下单。",
  "thread": null,
  "baseCommit": "ff486296c",
  "commits": [],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-26-agents-gap-audit.md" },
    { "path": "docs/adr/0070-testnet-executor.md" },
    { "path": "docs/adr/0075-personal-account-mcp.md" },
    { "path": "docs/agents/protocol-facts.md" },
    { "path": "packages/sairn-auto/src/hyperliquid/personal-receipt.ts" }
  ],
  "supersedes": []
}
-->
# 合入执行器的订单证据核对，并修个人执行器的部分成交

## 背景与范围

本地分支 `fix/agents-audit-gaps`（`f32e39f1f`，2026-12-26）的修复一直没有合入。运营方先要求只读比对，看过结果后批准合入、改好三处，并一起修个人执行器的部分成交。只在本地提交，没有推送。

## 结论与依据

- 基线 `ff486296c` 上，修复涉及的执行器核心文件从 2026-12-26 起没有变过。把分支的测试放到基线上跑，执行器有 66 项失败，只读工具 3 项，网页 2 项。执行器的 66 项里有 1 项是临时副本缺依赖，还有一些检查的是新接口。问题仍在。这些场景多数由模拟回包构造，没有见过交易所真的这样回。
- 以单独提交合入，没有用合并提交，因为分支里有三类内容不采用：`agents-readiness.md` 已被 `docs/agents/` 取代，iOS 意图语料和 §33.7 交接模拟不是修复。它们只留在那条本地分支。
- 一处 Git 不报的冲突：分支让共用的 `readAgents` 遇到重复地址就抛错，个人执行器因此把「授权有问题」说成笼统的「无法核对」。检查改放在 `readDistinctAgents`，只有测试网执行器用。个人执行器自己的唯一性核对不变。
- 个人执行器：公开数据显示，IOC 只成交一部分时状态是 `filled`，剩余量大于 0。原代码只认全部成交的 `filled`，回包丢失后查单一直是 `unknown`，挡住新的开仓，也不报已成交的数量。现在按 `partial` 结案，并沿用原有的止损核对。
- 只对 IOC 这样处理。公开数据里普通挂单也有带剩余量的 `filled`，触发单没有样本，两者都不能据此认定已经结束。个人执行器不发普通挂单，触发单保持原来的行为。

## 验证与限制

以下在基线 `ff486296c` 加本次改动的工作区上运行，2026-12-31，Node 24.15.0，macOS：

- `scripts/check.sh`（`CHECK_REQUIRE_CHART_LIBRARY=1`）：运行的 16 步全部通过，没有独立验收文件，那一步按脚本跳过。第一次运行在依赖安装时中止，原因是沙箱内外的依赖缓存目录不同，指定目录后通过。
- 四个包的全部测试通过：hl-core 106 项、只读工具 287 项、执行器 1,164 项、远程入口 342 项。
- 个人执行器的部分成交：新用例在修改前有 2 项失败，修改后通过。在临时副本里分别去掉「只限 IOC」和「成交量大于 0」两个判断，各有 1 项失败。
- 终端按 CI 参数、三个开关全开的构建和体积预算通过。没有跑全关的构建、终端全量测试和其余浏览器测试，留给 PR 的 CI。
- 浏览器测试 `agent-draft-hint` 16 项、`forced-order-review` 9 项通过（系统 Chrome，本机夹具）。

公开数据用 `recentTrades` 取近期成交的地址，再读 `historicalOrders`、`orderStatus` 和 `userFillsByTime`，只统计字段组合，没有保存地址或订单编号。样本来自当时活跃的账户，不代表所有情况。

没有做真实签名、下单或发布。个人执行器的部分成交仍要在真实账户上验收。

## 后续与替代关系

- 账本兼容：新版记下带摘要的异常成交后，旧版执行器打不开这份账本，见 [ADR 0070](../../adr/0070-testnet-executor.md)。
- 个人执行器仍按结尾文字判断撤销和拒绝，所以没见过的 `…Canceled` 会当作已撤销。测试网执行器已改用固定名单。这一处没有改，要单独决定。
- 本记录更正 [2026-12-31 文档整理记录](2026-12-31-agents-docs-source-of-truth.md)里「`fix/agents-audit-gaps` 要由运营方决定去留」一条：已决定合入。
