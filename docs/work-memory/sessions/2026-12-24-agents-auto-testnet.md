<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-24-agents-auto-testnet",
  "date": "2026-12-24",
  "title": "本地执行器接测试网和 AI 客户端",
  "kind": "task",
  "status": "recorded",
  "topics": ["hyperliquid-api"],
  "summary": "@sairn/auto 能在测试网下现货单：本机生成钥匙、前台执行器、本机套接字、MCP 五个工具；端到端只对本机假服务器测过，还没有在测试网下过单，主网仍关闭，未合入 main",
  "thread": null,
  "baseCommit": "f53d51abcceaf979ba2e09875382c6e92e408191",
  "commits": [],
  "sources": [{"path": "docs/adr/0070-testnet-executor.md"}, {"path": "docs/adr/0066-local-executor-core.md"}, {"path": "packages/sairn-auto/README.md"}, {"path": "packages/sairn-auto/src/service.ts"}, {"path": "packages/sairn-auto/src/mcp/server.ts"}, {"path": "packages/sairn-auto/src/hyperliquid/testnet-port.ts"}],
  "supersedes": []
}
-->
# 本地执行器接测试网和 AI 客户端

## 背景与范围

同步记录，未取得任务标识。接着 [2026-12-23-agents-auto-core](2026-12-23-agents-auto-core.md)（第一步，离线核心）。运营方 2026-12-24 用「按建议」同意了第二步的四件事：

1. 运行 AI 的电脑不登录账户 B 的钱包，批准和撤销钥匙用另一台设备。
2. 先接 Claude Code、Codex CLI、Claude Desktop，各手动实测一次；网页版、手机版不接。
3. 执行器放在前台终端窗口里跑，关窗口就停。
4. 执行器可以连测试网，只限测试网和测试币；主网仍关闭。

不做：永续、主网、网页改动、推送、发布。下第一笔测试单之前，先告诉运营方要准备什么。

## 结论与依据

决策、备选方案和边界见 [ADR 0070](../../adr/0070-testnet-executor.md)，用法和各部分的分工见[包说明](../../../packages/sairn-auto/README.md)。

动手前的设计先做了一次多路评审，下面这些做法是评审之后改的：

- 中断后“接着用上次那把钥匙”改为每次都生成新的，没用上的删掉。
- 没有名字的授权不接受：它不出现在 `extraAgents` 里，到期时间和有没有别的钥匙都核对不了。
- 编号像执行器自己的成交，账本里没有，也算外部成交：有钥匙的人写得出这种编号。
- 单独的 `resolve` 命令并进 `run`：启动时先问，用户少记一个命令。
- 下单请求带提问时间，超过 50 秒不下：电脑睡醒或执行器被挂起后，旧请求不会迟到成交。
- `stop_buying` 自己先删许可文件，再告诉执行器：执行器没有反应时也停得下来。
- MCP 回答只用一个文本块：各客户端把结果的哪几部分交给模型并不一致。

测试网只读核对（2026-12-24，只读公开的 `/info`，没有钥匙、没有下单）：各种只读回答的形状和解析一致；四个市场的盘口时间一直前进。当时的现货买一和卖一：BTC 17,000 / 130,000，ETH 48 / 800，SOL 没有买盘 / 693，HYPE 99.998 / 109.99。按买入价格上限，当时一个都买不到，所以实测需要一张近价卖单。

## 验证与限制

独立评审还没有做，做完以后补在这里。

- `pnpm --filter @sairn/auto test`：803 条通过（2026-12-24，macOS，Node 24.15）。其中端到端用例启动真实的 `authorize`、`run` 和 MCP 进程，对着本机的假 Hyperliquid 服务器；没有一条测试访问外网。
- 变异检查：新代码的 143 处改动逐个改坏，第一遍有二十多处没有被测试发现，补了用例；剩下三处普通测试观察不到（钥匙文件的两次落盘，以及请求记账清理旧条目，后者只影响内存）。
- 没有做：在测试网授权、下单、撤销；三个客户端的手动实测；Linux 上的运行。

## 后续与替代关系

- 下第一笔测试单之前，先告诉运营方要准备什么；要实测的事项列在 ADR 0070 的“验证”。
- 外部成交是否改成只提醒、不挡买入，由运营方决定。
- 第三步（永续）、主网都要另外批准。
