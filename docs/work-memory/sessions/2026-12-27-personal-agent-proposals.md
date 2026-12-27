<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-agent-proposals",
  "date": "2026-12-27",
  "title": "个人 MCP 支持受托拟定参数与附止损最小开仓量",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "本人可委托智能体拟定交易参数。个人 MCP 用同一次报价计算附止损的最小永续开仓量，保留用户限价。隔离成交验证了双向开平。主网用原有绑定完成多空独立预览，未发单。",
  "thread": null,
  "baseCommit": "1eff724a01896afc1d6b05da9bdc517d3745002e",
  "commits": [],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-personal-minimum-sol-cycle.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"docs/adr/0077-personal-agent-proposals.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/src/mcp/personal-server.ts"},
    {"path":"packages/sairn-auto/src/mcp/personal-proposal.ts"},
    {"path":"packages/sairn-auto/src/personal-prices.ts"},
    {"path":"packages/sairn-auto/src/personal/plan.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-proposal.test.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-clients.test.ts"}
  ],
  "supersedes": []
}
-->
# 个人 MCP 支持受托拟定参数与附止损最小开仓量

## 背景与范围

用户明确要求把数量、限价和止损的拟定交给智能体，保留本人逐笔确认。沿用已有 API 钱包、账户绑定、杠杆和运行限额。只修改个人 MCP 报价、工具说明、提示和共用价格规则。公共服务、原测试网 CLI 和网页不变。无适用的原始会话归档。

## 结论与依据

以往工具说明要求用户自行给出止损。现允许用户明确委托拟定，用户指定的条件不能被替换。最小整手量要同时覆盖委托和止损两种名义金额下限。相对止损朝标记价取整，禁止为了减少一手放宽距离。普通报价不推断方向或止损。代码复用同一次行情，不增加交易所读取。报价产生的方案没有可提交的编号。执行器只收具体参数，每次仍独立核对和确认，不生成自动订单。

## 验证与限制

- 本地工作树基于上述提交。首次类型检查发现可选止损条件收窄错误，修正后类型检查、Biome 和针对性测试 80 项通过。个人执行器包全量测试 31 个文件、1069 项通过。
- 隔离测试使用合成账户、临时目录、模拟成交和真实 stdio 协议。覆盖多空两侧的最小整手、价位取整、少一手被拒绝、按实有量只减仓退出、报价读取次数、拒绝、超限、行情变化、私有起草及预览不被报价覆盖。
- Opus 5.6 首轮静态审查指出，用户已指定最差成交价时需要保留原值，价格不合规时可以返回已获准的行情。已补齐这两项及部分成交后超量平仓被拒绝的测试。更新后 83 项针对性测试和 1072 项全量测试通过，Opus 5.6 再次静态复核通过。模型只知道实际传入工具的约束，不能替代本人核对。
- 复核后将 BTC 部分成交用例扩展至空头。两个方向都验证了未核实保护时的报告和按实际成交量预览平仓。最终 `pnpm --filter @sairn/auto test --maxWorkers=2 --reporter=dot` 通过 31 个文件、1073 项测试，类型检查和七个 TypeScript 文件的 Biome 检查通过。
- 主网通过原有个人连接核对状态、仓位、委托和报价。按同一止损距离规则在不同时间分别预览 SOL 永续开多和开空，核对了最小数量、最差价格、止损触发价及逐仓状态。两次均为 `not_submitted`。未发起本机交易确认，未签名或成交。未记录身份、地址、余额、限额和请求编号。

## 后续与替代关系

补充前次最小数量演练。用户明示委托后可以由智能体提出具体止损，执行仍需本人确认。原记录保留当时的行为和证据。本地检查不代表发布或主网闭环。
