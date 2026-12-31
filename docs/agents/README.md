# AI 交易：现状与索引

> 核对于：2026-12-31 · 代码基线：`9d36289b2` · 线上版本：`cloudfront-2026-12-27-p51`

开始任何和 Sairn for Agents 有关的工作，先读这一页。它只写现在是什么样、接下来做什么、细节在哪里；怎样实现由代码、测试和 [ADR](../adr/README.md) 说了算。

**冲突时以谁为准：** 代码和测试 > `AGENTS.md` 与 ADR > 本目录 > 任务记录 > 旧规划。发现本目录和代码不一致，在同一个改动里改掉本目录。

## 有哪几条路

| 路径 | 谁下单 | 网络和市场 | 状态 |
| --- | --- | --- | --- |
| **逐笔确认**：AI 给链接，用户在 Sairn 网页核对并确认 | 用户自己的终端会话 | 主网、测试网；全部主 DEX 的 USDC 永续和 4 种现货 | 已上线（p46 起），上线验收没做完 |
| **个人执行器**，本人的账户，每笔在自己电脑上确认 | 本机执行器，确认后签名 | 主网、测试网，BTC、ETH、SOL、HYPE 的现货和永续 | 网页账户码从 p50 起可用。源码可构建 Mac 测试包。主网只验收过 SOL 永续 |
| **限额内自动交易**：AI 在限额内直接下单 | 本机执行器，用专用账户 | 只有测试网，只做现货 | 代码已合入；测试网还没有成交过。主网关闭 |
| **iOS App** | 手机上本人确认 | 手动交易覆盖主要市场；AI 只起草 BTC/USDC 现货限价单 | 只在本地分支 `design/ios-agent-prototype`（0.7.0），没有推送或上架，真机和真实提交没有验收 |

远程 MCP 地址 `mcp.sairn.ai` 只读公开数据和起草链接，没有钥匙，也没有下单接口。它单独部署，不随网页发布。

个人账户按[执行器操作手册](../../packages/sairn-auto/PERSONAL.md)连接。本人启动执行器后，第二个 Mac 窗口可用 `C` 启动 Claude Code、`D` 复制 Claude Desktop 配置、`G` 启动已配置的 ChatGPT 私有隧道。本机客户端能请求逐笔提交。私有隧道只有查询与起草能力，须由本人在执行器核对草稿并提交。新的网页个人连接引导与 Mac 包尚未发布。隔离验证和登录实测分开记录在[验收清单](acceptance.md)。

## 线上是什么

- 终端两个网络都是 p51，从 `4d3abb508` 构建（[发布记录](../work-memory/sessions/2026-12-27-cloudfront-release-p51.md)）。
- `VITE_AGENTS_ENABLED` 和 `VITE_AGENTS_AUTO_ENABLED` 都开着，所以「AI 交易」和「连接本机执行器」两个入口都看得到。
- **运营方的批准只覆盖 p51。** 下次发布前要重新问这两个开关。
- 远程地址的扩容和生产报警已合入 `main`，没有部署（[ADR 0071](../adr/0071-remote-mcp-capacity.md)、[ADR 0072](../adr/0072-production-alerts-to-telegram.md)）。

## 接下来做什么

1. **处理没有合入的修复。** 本地分支 `fix/agents-audit-gaps`（`f32e39f1f`，2026-12-26）改了执行器和查单对矛盾回报的处理，动到 57 个文件，至今没有推送或合入。`main` 上没有这些修复。继续改执行器之前，先决定它合入还是放弃。
2. **补上线验收。** 三个 AI 客户端从添加地址走到成交；测试网执行器从授权走到成交、停买、撤权。
3. **补个人执行器的实测。** 止损触发、部分成交、断线恢复、撤权、现货。
4. **iOS** 按分支里的路线图（`ios-terminal-roadmap.md`）继续。合入前先改编号：它的 ADR 0076、0077 和 `main` 的不是同一份文件。

逐项清单见[验收](acceptance.md)。真实账户上的操作都由运营方本人进行，逐次授权。

## 要做的事，读哪里

| 要做的事 | 先读 | 再读 |
| --- | --- | --- |
| 查什么定了、什么没定 | [决定](decisions.md) | 表里链接的 ADR |
| 改确认链接、草稿填表、强制确认框、`/agents` 页 | [ADR 0065](../adr/0065-agents-entry-and-confirm-link.md) | [确认面契约](../confirmation-surfaces.md)、[hl-core](../../packages/hl-core/README.md) |
| 改 AI 的查询和起草工具 | [sairn-agent](../../packages/sairn-agent/README.md) | `packages/sairn-agent/src/mcp/tools/` |
| 改或部署远程地址 | [ADR 0068](../adr/0068-stateless-remote-mcp.md) | [入口](../../apps/remote-mcp/README.md)、[部署步骤](../../deploy/remote-mcp/README.md) |
| 改自动交易 | [自动交易](auto-trading.md) | [ADR 0066](../adr/0066-local-executor-core.md)、[ADR 0070](../adr/0070-testnet-executor.md)、[sairn-auto](../../packages/sairn-auto/README.md) |
| 改授权和撤权的页面 | [ADR 0074](../adr/0074-sairn-executor-approval.md) | [sairn-auto](../../packages/sairn-auto/README.md) |
| 改个人执行器 | [ADR 0075](../adr/0075-personal-account-mcp.md) | [操作手册](../../packages/sairn-auto/PERSONAL.md)、[ADR 0076](../adr/0076-personal-session-limits.md)、[ADR 0077](../adr/0077-personal-agent-proposals.md)、[快捷连接和私有草稿核对](../adr/0078-personal-client-launch-and-review.md) |
| 写依赖交易所规则的代码 | [协议事实](protocol-facts.md) | [SDK 核对流程](../hyperliquid-sdk-reference.md) |
| 做验收，或判断能不能开放主网 | [验收](acceptance.md) | 对应的任务记录 |

## 名词

| 词 | 意思 |
| --- | --- |
| **A** | 用户的日常钱包 |
| **B** | 只给自动交易用的专用账户，与 A 完全独立 |
| **C** | B 授权给一台设备的交易钥匙，Hyperliquid 叫 Agent 或 API wallet |
| **执行器** | 用户自己电脑上的程序，保管 C、执行限额、签名、记账，即 `@sairn/auto` |
| **确认链接** | AI 起草订单后给出的 Sairn 网址，打开后由用户核对并确认 |
| **甲、乙、丙档** | 钥匙的三种放法：同一用户的明文文件；同一用户、只在内存；另一个系统用户或另一台设备。现在的执行器是甲档 |

## 不能说错的几句话

- 限额由用户电脑上的程序执行，交易所不检查。读得到钥匙的程序能绕过全部限额。
- 真正的上限是那个账户里的全部资产，不是设置的额度。
- 停买、撤权、订单结果是三件事，要分别核对。关掉网页入口不会撤销授权，也不会停掉正在运行的执行器。
- 查不到订单不等于没有成交。结果不明时用原编号再查，不换编号重发。
- 授权写的到期时间不是可靠的边界，见[协议事实](protocol-facts.md)。

## 维护

- 发布、合并或验收改变了上面任何一句，就在同一个 PR 里改这一页，并更新开头的日期和基线。回滚时在线上版本后面写「（从 p<N> 回滚）」。
- 新的取舍写 ADR，过程写[任务记录](../work-memory/README.md)，这里只留结论和链接。
- 本仓库是公开的。账户地址、余额、云资源编号、未公开的安全评审和成本不写进来。
- `pnpm agents-docs:check`（也包含在 `pnpm memory:check` 里）检查这里引用的文件和 ADR 是否存在、线上版本是否等于最新的发布记录；核对日期超过 30 天只提醒，不算失败。
- 2026-12-31 以前的规划和评审原文归档在运营方本机的 oink 文档站，不公开，也不代表现状。

**代码注释里的 `plan §x`** 指那份归档的旧规划，章节号没有变。现在看这里：

| 旧章节 | 现在的位置 |
| --- | --- |
| §14 工具和返回 | [sairn-agent](../../packages/sairn-agent/README.md) |
| §15.2 行情新鲜度；§21.5 远程地址和限额 | [ADR 0068](../adr/0068-stateless-remote-mcp.md)、[ADR 0071](../adr/0071-remote-mcp-capacity.md) |
| §21.2 确认链接；§22.4 自动弹出；§22.9 坏链接的说法 | [ADR 0065](../adr/0065-agents-entry-and-confirm-link.md) |
| §23.3 客户端测试；§25.1 上线前核对 | [验收](acceptance.md) |
| 第 32 章 轻量版 | [自动交易](auto-trading.md) |
