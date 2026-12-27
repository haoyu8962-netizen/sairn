<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-limit-setup",
  "date": "2026-12-27",
  "title": "个人账户绑定逐项填写限额并核对",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "首次绑定可逐项设置四个限额。输入错误时保留已选市场，确认绑定前可退出。新旧校验对比 21,993 组一致，本机执行器 1,022 项测试通过。未推送，真人主网授权和交易仍未验收。",
  "thread": null,
  "baseCommit": "965c55d52c004663242195469f847feb7278d4a4",
  "commits": [],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-personal-launcher-prompts.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/src/cli/personal-policy.ts"},
    {"path":"packages/sairn-auto/src/cli/personal-operator.ts"},
    {"path":"packages/sairn-auto/src/personal/profile.ts"},
    {"path":"packages/sairn-auto/src/personal/plan.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-policy.test.ts"}
  ],
  "supersedes": []
}
-->
# 个人账户绑定逐项填写限额并核对

## 背景与范围

[启动菜单修复](2026-12-27-personal-launcher-prompts.md)后，运营方已在本机走到选择市场环节。在原先要求一次输入四项的提示下，运营方只输入了一个试填数字，程序报格式错误后退出。根据当时的绑定顺序，该步骤发生在创建密钥和登记绑定之前。未将试填值解释为授权或杠杆，未记录账户标识、余额、签名或终端原文。未取得核实过的原始会话标题。

## 结论与依据

在[本人账户逐笔模式](../../adr/0075-personal-account-mcp.md)的首次绑定流程中，先校验市场编号，再依次询问单笔、滚动 24 小时、永续总仓位和最高杠杆。界面给出单位、上下限和含义。单值只作为当前字段处理，出错留在原步骤。保留旧版一次输入四个数的方式，首值错误或只填两三项时不采用这一行。用 `q` 可在填写阶段退出。不存草稿，不为用户推断或抬高额度。

前台复用已保存规则的精确十进制校验。限制输入和纠错均在本地完成，不重查账户。绑定前重新列出网络、账户、市场和四项限额，提醒账户级交易授权的范围。恢复和启动也展示中文限额摘要。确认词、签名、预算、只减仓、MCP 接口和交易规则未变。仍须本人明确确认后才会生成本机 API 钱包。

## 验证与限制

基于 `965c55d52` 在 macOS 用 Node 24.15.0、pnpm 10.21.0 核对本地改动。

- 在临时目录使用合成账户复现选择 SOL 永续后误填一个数。只重问单笔限额，账户预检仅一次。最终拒绝绑定后无本机 API 钱包、无绑定记录、无交易请求。另以单独的终端输入组件在伪终端中测了五条路径，含逐项更正、旧版一行输入、退出指令、Ctrl-C 和 Ctrl-D，全部通过。没有连接真实账户。
- 从基线提交载入原 `readPolicy`，与新校验对比 21,993 组金额、杠杆、市场与对象字段组合。292 组接受、21,701 组拒绝，输出和拒绝类别无差异。只覆盖所选样本。
- Opus 5.6 在增加最后两项提示前只读复核通过。按建议补充了低限额可能阻止永续开仓的说明，并在绑定前重申本机限额不代表最大亏损。开多的止损触发价低于标记价，估算金额按标记价和委托价的较高者计算。因此单笔上限不高于 13 USDC 时，止损金额达不到 13 USDC。此时只给提示，保留用户的原始选择。补充提示和对应测试由本地复验，未另发复审。
- `pnpm --filter @sairn/auto typecheck`、改动文件的 Biome 检查和 `git diff --check` 通过。`pnpm --filter @sairn/auto test --maxWorkers=3 --reporter=dot` 首轮通过 1,021 项，补充提示与回归用例后 30 个文件、1,022 项全部通过。两轮重叠，不叠加统计。

## 后续与替代关系

已在 Mac 打开本地修复后的网络选择菜单。未代选网络、账户、市场或限额，未确认绑定、启动交易或签名。此修复尚未推送，未运行远端 CI，也不改变 p50 发布树。主网真人闭环仍待本人按[个人账户手册](../../../packages/sairn-auto/PERSONAL.md)核对、授权、连接客户端并逐笔验收。
