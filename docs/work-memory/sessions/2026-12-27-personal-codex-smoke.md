<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-codex-smoke",
  "date": "2026-12-27",
  "title": "Codex CLI 个人主网自然语言查询与设置预览验收",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "Codex CLI 0.180.0 通过临时 stdio 配置完成两次中文自然语言查询。按实际工具回执核对主网状态、账户和永续报价。另按本人指定条件完成一次逐仓杠杆设置预览，回读设置未变。没有提交交易。",
  "thread": null,
  "baseCommit": "3dc5f5f0268d37be626d89976efba4a01afaee88",
  "commits": ["07dd3924ad7b5d5c960b594072fcc1c724759a1c"],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-personal-limit-setup.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/src/cli/personal-connect.ts"},
    {"path":"packages/sairn-auto/src/mcp/personal-main.ts"},
    {"path":"packages/sairn-auto/src/personal/plan.ts"},
    {"path":"packages/sairn-auto/src/personal/service.ts"},
    {"path":"packages/sairn-auto/src/mcp/personal-server.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-trading.test.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-clients.test.ts"},
    {"url":"https://developers.openai.com/codex/cli/reference/"},
    {"url":"https://developers.openai.com/codex/config-reference/"}
  ],
  "supersedes": []
}
-->
# Codex CLI 个人主网自然语言查询与设置预览验收

## 背景与范围

上轮已[通过本机 MCP 查询账户并验证 Claude Code 加载工具](2026-12-27-personal-limit-setup.md)，但本机 Claude Code 登录已过期，未能由模型发起调用。运营方同意改用 Codex CLI 直接测试。本轮只使用已登录的本机 Codex 和本人已启动的个人主网执行器，不切换 Claude 账号，不重新授权钱包。未取得可核对的原始会话标题。

## 结论与依据

两次中文查询均由 Codex CLI 调用 `sairn-personal-mainnet` 完成。验收程序核对 JSON 事件中的服务名、参数、顺序、完成状态和工具回执，不以模型自述作为成功依据。两次均正常退出。

| 场景 | 本次会话开放的工具及实际顺序 | 核对结果 |
| --- | --- | --- |
| 账户查询 | `get_status` → `get_account` | 各一次。主网运行中、空闲、无未明请求。账户读取成功，账户模式与绑定状态一致，返回余额、仓位和订单快照。 |
| 永续报价 | `get_status` → `get_quote` | 各一次。先查本机市场范围，随后只查询指定市场。返回双边报价、精度、保证金模式和当前杠杆。 |

第二轮发现当前市场设置不满足本机开仓杠杆上限。另用相同绑定的本机 stdio 客户端只读复核。按 [plan.ts](../../../packages/sairn-auto/src/personal/plan.ts)，开仓预览检查当前杠杆，不自动修改。没有在主网构造开仓请求来复现拒绝，不将代码判断标记为已收到交易所拒单。

## 验证与限制

- macOS，基线 `3dc5f5f02`，Node.js 24.15.0，`codex --version` 为 0.180.0。仅按退出状态核对 `codex login status`。将项目生成的 `codex mcp add` 参数逐项与本机 stdio 启动参数对照，未执行持久注册。
- 在独立临时目录各运行一次 `codex exec --ignore-user-config --ephemeral --skip-git-repo-check --sandbox read-only --web-search disabled --no-subagents --no-read-memories --disable shell_tool --json`，另以 `-c` 传入当前绑定的进程参数、必需服务标记、超时和每次查询的 `enabled_tools` 白名单。未使用全局 MCP 登记、公开账户查询服务或测试网。未保存命令中的连接标识、账户数据、原始消息或工具回包。
- `pnpm --filter @sairn/auto test personal-trading.test.ts personal-clients.test.ts -t 'checks side-specific capacity|configures leverage only|generates network-pinned client settings|speaks actual stdio MCP'` 选中的 4 项通过，49 项因名称过滤未运行。覆盖合成交易所的逐仓与杠杆检查、独立设置、客户端参数及 stdio 调用。没有用合成回执代替主网成交证据。
- 上述两次查询均未运行主网预览。下列设置预览是运营方另行指定的后续步骤。

### 主网设置预览

基于 `07dd3924a`，本人指定一个已开放的永续市场、逐仓和目标倍数，只同意生成草稿。沿用 Codex CLI 0.180.0 与原绑定，未启动新的执行器。

1. 两次多步骤中文请求都在 `get_status` 后结束。检查结构化回执时各项前提均通过，但客户端没有继续调用报价和预览，原因未核实。用本机 stdio 的 `get_status` 和 `get_quote` 独立核对后，只请求预览。第一次单工具调用未取得成功回执，筛选后的日志未保留完整报错。
2. 用同一 MCP 工具定义和合成响应复现 `MCP tool call cancelled: interactive approval is unavailable in exec mode`。预览会替换之前的草稿，工具没有标记为只读。经合成验证后，仅给本次临时进程的 `enabled_tools` 指定 `preview_order`，仅为该工具配置会话级 `approval_mode`。不开放 `place_order` 或 `stop_trading`，不改持久配置和执行器确认条件。
3. 本机重新核对状态、市场和当前设置。按上述 `codex exec` 方式运行单次中文预览，CLI 正常退出。实际完成一次 `preview_order`，检查服务、网络、市场、`set_leverage`、逐仓、目标倍数和请求关联全部匹配。回执列出变更前后，状态 `not_submitted`，有效期 120 秒。随后通过独立只读查询核实实际设置未变、没有未明请求。未记录账户资料、具体设置、请求编号或预览编号。
4. 未核对网页逐项一致性，未运行 Codex 持久注册、Claude 自然语言查询、开仓预览、逐笔签名、交易提交、停机或撤权。

## 后续与替代关系

本记录只补充 [ADR 0075](../../adr/0075-personal-account-mcp.md) 的 Codex 自然语言查询和单独设置预览证据。设置草稿不能证明变更已执行，也不能代替开仓或成交验收。未修改应用代码、推送或发布。
