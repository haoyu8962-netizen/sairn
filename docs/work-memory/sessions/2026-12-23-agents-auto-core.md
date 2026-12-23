<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-23-agents-auto-core",
  "date": "2026-12-23",
  "title": "本地执行器的离线核心",
  "kind": "task",
  "status": "recorded",
  "topics": ["hyperliquid-api"],
  "summary": "新增 @sairn/auto：账本、限额、停止、到期与单实例锁，加模拟交易所和终端演示；没有钥匙、没有网络代码、不能真实下单，未合入 main",
  "thread": null,
  "baseCommit": "4e914d5249f5fc468d621484ec149799610c7e67",
  "commits": [],
  "sources": [{"path": "docs/adr/0066-local-executor-core.md"}, {"path": "packages/sairn-auto/README.md"}, {"path": "packages/sairn-auto/src/executor.ts"}, {"path": "packages/hl-core/src/auto-order-id.ts"}],
  "supersedes": []
}
-->
# 本地执行器的离线核心

## 背景与范围

同步记录，未取得任务标识。运营方 2026-12-23 批准本地执行器的第一步（「同意第一步」）：只做离线核心，只含现货。做：账本、防重发、限额、停止、到期自己停。不做：钥匙、联网、真实订单、合约、AI 客户端接入、网页改动、推送与发布。整体规划在仓库之外的 Sairn for Agents 开发文档第 32 章；测试网实测工具在另一条未推送的分支上，不属于本次改动。

## 结论与依据

决策、备选方案和边界见 [ADR 0066](../../adr/0066-local-executor-core.md)，用法、限额表和文件说明见[包说明](../../../packages/sairn-auto/README.md)。新增 `packages/sairn-auto`，在 `@sairn/hl-core` 加 `auto-order-id`，并把新包接进根目录的测试与类型检查、`scripts/check.sh` 和两个工作流。

实施中改掉的做法：

- 打开账本时先截掉写到一半的最后一行、再判断版本和网络，会改动本不该碰的文件。改为全部核对通过后才截。
- 内存里另存一份停止标记是多余的，变异检查里删掉它测试照样通过。停止只以 `buying-allowed` 文件和账本为准。
- 卖出原先也要求有卖价。改为只看标记价与最优买价，卖单一侧空着也能离场。

## 验证与限制

2026-12-23，macOS，本机，送审前的版本：

| 检查 | 结果 |
| --- | --- |
| `@sairn/auto` 测试 | 12 个文件 245 条，Node 22.15.0 与 24.15.0 都通过 |
| `@sairn/hl-core` 测试 | 96 条通过 |
| 类型检查、Biome、`scripts/ci-workflows.test.mjs`（52 条）、`pnpm install --frozen-lockfile --offline` | 通过 |
| 变异检查（每次改掉或删掉一条规则） | 139 项都有测试失败，其中 4 项表现为测试卡住直到超时。第一轮 144 项有 9 项没被发现：删掉 5 处多余代码，补 4 条测试 |
| 强制结束 | 真实进程边下单边被 `SIGKILL` 10 次：没有重复订单，交易所收到的每一笔都在账本里 |
| 写满的磁盘（8 MB 映像，手工跑一次，不在测试里） | 写不进账本就不发单，买卖都拒绝；停止仍然生效；写满时重新打开会失败；腾出空间后仍是停止状态，卖出恢复 |

没有做的：没有连接测试网或主网；没有在 Windows 上运行；没有真的断电；CI 只改了配置，没有运行。变异检查的脚本在本机临时目录，没有入库。

## 后续与替代关系

- 第二步（真实交易所的适配、钥匙、MCP 服务、授权与登记命令）要运营方另行批准，也要另行批准连接测试网。
- 接真实交易所前要在测试网核对：交易所按 `expiresAfter` 拒绝过期订单；冷清市场的 `l2Book.time` 会继续前进。
- 账本丢失后从成交记录恢复已用额度、手工下的订单对额度的影响，留在第二步。
