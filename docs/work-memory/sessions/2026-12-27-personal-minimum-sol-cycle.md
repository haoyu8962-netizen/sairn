<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-minimum-sol-cycle",
  "date": "2026-12-27",
  "title": "SOL 永续最小数量与立即只减仓全平的隔离演练",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "按固定盘口验证两个方向的最小委托、止损金额边界及立即只减仓全平。止损距离会改变可下数量。主网仅通过原绑定回读状态、账户和报价，未提交委托。两向成交均来自模拟。",
  "thread": null,
  "baseCommit": "d4e551dab2127e1a6ca9a62b4f20929a17750abe",
  "commits": [],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-personal-launcher-errors.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/src/personal/plan.ts"},
    {"path":"packages/sairn-auto/src/mcp/personal-server.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-trading.test.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-fixture.ts"}
  ],
  "supersedes": []
}
-->
# SOL 永续最小数量与立即只减仓全平的隔离演练

## 背景与范围

用户要求多空分别按最小金额测试，收到成交后立即全平。通过原有个人 MCP 读取主网状态、账户与 SOL 报价，核对临时限额、逐仓设置和主交易所空仓、无挂单、无未明请求。未保存账户标识、持有金额、授权上限或其他私有数据。无适用的原始会话归档。

## 结论与依据

- 给定委托保护价和止损触发价后，取满足两个条件的最小整手数量。开仓数量乘委托价至少 10 USDC，数量乘止损触发价至少 13 USDC。后者是 [Sairn 个人执行器](../../../packages/sairn-auto/src/personal/plan.ts) 的额外要求。方向、触发价距离、精度、授权、余额和预算仍需逐项校验。
- 以本次公开报价固定测试输入，标记价 60.559、买一 60.558、卖一 60.559、数量步长 0.01。按默认 IOC 保护价和允许的触发价范围，模拟多单最低 0.22 SOL、空单 0.18 SOL。后者要求触发价相对标记价至少高约 19.26%。在两个方向均采用最近有效触发档的另一组模拟中，最低数量均为 0.22 SOL。价格或止损条件改变后不能沿用这些数值。
- 以上只作为隔离边界条件，不作为实盘参数、默认值或交易建议。最小名义金额本身不能唯一决定止损。没有更改交易逻辑、用户授权或限额。

## 验证与限制

- 以元数据所列基线加本次测试变更验证。在临时目录内使用合成账户、本地模拟交易所、模拟时钟、MCP 标准输入输出和套接字。两组模拟均完成开多、开空、同批止损核对、收到成交量后不推进时钟即发起只减仓全平。模拟交易所清除保护单并越过结算观察窗口后，分别复查空仓、空挂单及无未明请求。模拟不能证明实盘流动性、确认耗时或成交结果。
- 新增两条参数化回归用例。再减一个数量步长，即使使用最高有效止损触发价也返回 `STOP_MIN`。在最低可行数量上将触发价下调一档同样被拒绝。有效用例分别检查开仓、止损覆盖、平仓方向与数量、独立确认次数、零剩余仓位及无未明请求。
- 本机执行器类型检查、变更文件 Biome 和 3 个定向测试文件的 75 项通过。`pnpm --filter @sairn/auto test --maxWorkers=3 --reporter=dot` 全部 30 个文件、1,058 项通过。没有使用真实账户或真实签名作为自动化检查。

## 后续与替代关系

真人实盘验收仍未完成。个人执行器要求用户指定止损，开仓与平仓均须本人在本机分别确认。用户已指定最小金额、两个方向以及立即全平，尚未明确实盘触发条件。本轮未通过主网调用预览或提交，没有实盘成交、推送或发布。
