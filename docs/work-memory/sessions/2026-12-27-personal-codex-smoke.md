<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-codex-smoke",
  "date": "2026-12-27",
  "title": "Codex CLI 个人主网自然语言只读验收",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "Codex CLI 0.180.0 通过临时 stdio 配置完成两次中文自然语言查询。按实际工具回执核对主网状态、账户和永续报价。没有持久登记服务、切换 Claude 登录或提交交易。",
  "thread": null,
  "baseCommit": "3dc5f5f0268d37be626d89976efba4a01afaee88",
  "commits": [],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-personal-limit-setup.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/src/cli/personal-connect.ts"},
    {"path":"packages/sairn-auto/src/mcp/personal-main.ts"},
    {"path":"packages/sairn-auto/src/personal/plan.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-trading.test.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-clients.test.ts"},
    {"url":"https://developers.openai.com/codex/cli/reference/"},
    {"url":"https://developers.openai.com/codex/config-reference/"}
  ],
  "supersedes": []
}
-->
# Codex CLI 个人主网自然语言只读验收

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
- 未核对网页逐项一致性。未运行 Codex 持久注册、Claude 自然语言查询、主网预览、逐笔确认、交易提交、停机或撤权。

## 后续与替代关系

本记录只补充 [ADR 0075](../../adr/0075-personal-account-mcp.md) 的 Codex 自然语言查询证据。若要继续，需由本人明确选择下一步操作和参数。已绑定的上限不等于授权修改市场设置。未修改应用代码、推送或发布。
