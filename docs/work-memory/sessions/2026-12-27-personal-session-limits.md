<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-session-limits",
  "date": "2026-12-27",
  "title": "保留个人 API 钱包并由本人确认本次运行的金额上限",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "本地个人执行器新增前台临时金额上限。模拟验证 SOL 双向开仓、保护与平仓、滚动预算和停机恢复。主网只读取状态、账户和报价，本轮未提交实盘订单。",
  "thread": null,
  "baseCommit": "80043b89d41acca08c5d6fd5dd245bf41c6900b1",
  "commits": [],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-personal-order-cycle.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"docs/adr/0076-personal-session-limits.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/Sairn.command"},
    {"path":"packages/sairn-auto/src/cli/personal-operator.ts"},
    {"path":"packages/sairn-auto/src/cli/personal-policy.ts"},
    {"path":"packages/sairn-auto/src/personal/book.ts"},
    {"path":"packages/sairn-auto/src/personal/service.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-flow.test.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-policy.test.ts"}
  ],
  "supersedes": []
}
-->
# 保留个人 API 钱包并由本人确认本次运行的金额上限

## 背景与范围

原单笔上限下，开多和开空均无法达到最低止损金额，滚动上限也不足以在同一窗口各开一次。操作者明确保留原 API 钱包。先在隔离模拟环境验证了撤权重绑会更换绑定、保留已用预算，因此没有对真实授权使用这条路径。本轮只改本地个人执行器。无适用的原始会话归档，未导出账户信息、金额或回执编号。

## 结论与依据

- [ADR 0076](../../adr/0076-personal-session-limits.md) 补充前台启动流程。Mac 选项 5 只启动本机 MCP。本人交互输入一个金额或明确的三个上限，查看原值、临时值、滚动已用和剩余，以及既有客户端的影响。必须用专用确认词启动，复查授权、账户、期限、地区和条款。智能体没有调额方法。
- 本次上限只在内存中生效。授权、市场、杠杆上限、历史用量、未明请求与原绑定不变。预览、逐笔确认和签名前的金额复核沿用同一份本次策略。停机或启动失败后恢复原策略，不把本次上限写入日志。
- 额度估算使用本机时间，交易放行使用交易所时间。两者共用一次扫描的滚动用量计算。启动确认前不联网，模拟启动复核权重仍为 122。没有增加逐笔网络请求或后台轮询。

## 验证与限制

- 以元数据所列基线加本次工作树变更验证。第一版执行器 30 个测试文件、1,046 项通过。Opus 5.6 只读审查无阻塞。按建议增加已用和剩余显示，明确其他具名授权和私有起草限制，补充异常恢复测试。
- 修订后 3 个相关测试文件 55 项通过，`pnpm --filter @sairn/auto test --maxWorkers=3 --reporter=dot` 全部 30 个文件 1,049 项通过。执行器类型检查、10 个变更 TypeScript 文件的 Biome、`zsh -n` 及差异空白检查通过。命令行验证管道输入、额外位置参数和限额参数均被拒绝。
- 隔离模拟交易所与本机套接字覆盖同一绑定下两次分别开仓、止损核对、只减仓平仓、超额拒绝、过期预览、关闭窗口、未明结果重启查单、恢复低限额和保留预算。没有把模拟成交记作实盘证据。
- 第二轮 Opus 5.6 只读复核确认预算检查与基线等价，未发现阻塞问题。随后把未明结果测试扩展到完整的临时启动和套接字路径，断言未明金额和次数仍计入预算，并补充开仓授权期限说明。两轮审查均未运行测试。
- 旧主网进程经 MCP 只读核对，主交易所无仓位、挂单及本机未明请求，SOL 仍为逐仓 2 倍，核对时授权剩余超过 24 小时。旧进程缺少新版限额提示，按当前源码检查了原上限。只打开新版网络选择菜单，未代填金额、确认、发单、撤权、重绑或更改杠杆。

## 后续与替代关系

按[个人操作手册](../../../packages/sairn-auto/PERSONAL.md) 由本人核对授权并选择是否启用临时金额上限。真实双向订单仍需明确数量或金额、各自止损及退出安排，并分别本机确认、查单和核对仓位。主网实盘闭环待验收。本次没有发布。
