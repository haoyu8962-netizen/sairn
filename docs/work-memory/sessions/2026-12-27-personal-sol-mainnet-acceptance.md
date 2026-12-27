<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-sol-mainnet-acceptance",
  "date": "2026-12-27",
  "title": "个人执行器主网 SOL 双向开仓、止损核对及只减仓全平",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "原主网绑定经本人在 Mac 逐笔确认，完成 SOL 多空各一次开仓和只减仓全平。两个方向均核实止损覆盖。平仓后用原编号查单并复查账户。",
  "thread": null,
  "baseCommit": "30e3c54d44a3ee87304a2c2451c9c1c815728bd8",
  "commits": [],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-personal-agent-proposals.md"},
    {"path":"docs/work-memory/sessions/2026-12-27-cloudfront-release-p50.md"},
    {"path":"docs/adr/0077-personal-agent-proposals.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/src/mcp/personal-server.ts"},
    {"path":"packages/sairn-auto/src/personal/service.ts"},
    {"path":"packages/sairn-auto/src/hyperliquid/personal-venue.ts"}
  ],
  "supersedes": []
}
-->
# 个人执行器主网 SOL 双向开仓、止损核对及只减仓全平

## 背景与范围

本人明确委托智能体在原有临时额度内拟定附止损的最小数量方案，先多后空，每次成交后核对保护并立即发起全平。本人通过 Mac 独立逐笔确认。使用本地提交 `30e3c54d4` 的个人 stdio MCP 与已经运行的原主网执行器通信。没有替换 API 钱包，没有调整授权、账户模式、杠杆或限额。执行器进程未重启，不能把客户端提交号当作运行中执行器的版本。

## 结论与依据

- 两个方向均以新行情预览并保留本次确认的价格。开仓回执均为 `filled`，未成交量为零，`protection` 为 `verified`。实际持仓与成交量一致，账户快照能看到对应方向、数量和触发价的只减仓市价止损。
- 两笔全平均按实有数量独立预览和确认，只减仓 IOC 回执均为 `filled`，未成交量为零。按四个原请求编号查单，开仓记录的保护状态在平仓后均更新为 `flat`。后一方向在确认前一方向已空仓、无挂单和无未明请求后才开始。
- 两次平仓后，按原编号查单成功，紧接着的 `get_account` 均被本地请求预算拦截，返回 `RATE_LIMIT`。待滚动窗口释放后只重新读取状态和账户，没有重发交易。最后一次读取确认主交易所无持仓和挂单，SOL 无残留止损，执行器无未明请求。

## 验证与限制

本次是本人在场的主网验收，没有用真实账户跑自动化测试。依据为当次用户指示、预览、四份提交回执、原编号回查和独立账户读取。记录为脱敏摘要，无原始会话归档，不保存身份、地址、持有金额、委托明细、请求编号或签名。两次止损均核实了挂单覆盖，未检验价格触发后的执行。所有委托均全部成交，未实测部分成交、拒绝、断线恢复和交易所异常。成交回执不含手续费。

检查范围为本机个人 MCP 和主交易所的 SOL 永续，不涵盖其他客户端登录、子账户、其他交易所、TWAP、资金划转或策略托管。未测试撤权或更换 API 钱包。按原要求保留授权和正在运行的执行器。没有发起额外交易、合并或发布。

## 后续与替代关系

补充 [个人 MCP 受托拟定参数记录](2026-12-27-personal-agent-proposals.md) 和 [p50 发布记录](2026-12-27-cloudfront-release-p50.md)。早先记录的未发单和待验收分别对应当时版本及操作阶段。本次结果只证明上述本机主网路径。
