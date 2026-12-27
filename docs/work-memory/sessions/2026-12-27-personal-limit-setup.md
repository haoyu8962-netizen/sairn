<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-limit-setup",
  "date": "2026-12-27",
  "title": "个人账户绑定逐项填写限额并核对",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "首次绑定可逐项设置四个限额。输入错误时保留已选市场，确认绑定前可退出。新旧校验对比 21,993 组一致，执行器 1,025 项测试通过。主网个人 MCP 实测查状态和账户成功，Claude Code 能加载七个工具。自然语言查询遇到未登录，实盘交易与撤权未验收。提示修复未推送。",
  "thread": null,
  "baseCommit": "965c55d52c004663242195469f847feb7278d4a4",
  "commits": ["4f46c40aa9b85ab9c02649efd4a04c73348ffe96"],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-personal-launcher-prompts.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/src/cli/personal-policy.ts"},
    {"path":"packages/sairn-auto/src/cli/personal-operator.ts"},
    {"path":"packages/sairn-auto/src/cli/personal-connect.ts"},
    {"path":"packages/sairn-auto/src/personal/profile.ts"},
    {"path":"packages/sairn-auto/src/personal/plan.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-policy.test.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-flow.test.ts"}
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

在 `4f46c40aa` 后补充了恢复、状态和客户端提示。未完成的绑定在 `SHOW` 前也列出原市场和限额，避免继续使用不合适的配置。交互式 `status` 增加中文限额和未明请求数，保留原始结果。输入 `claude` 后说明应保留执行器窗口、到另一个可信终端运行命令、通过 `/mcp` 核对当前网络。后来运营方在另一会话找不到个人服务，故生成的 Claude Code 命令用 `--name` 明示网络，让本人能辨认新窗口。其他客户端配置、协议工具、签名条件和已运行的进程未变。

- 在各自修改前，回归测试分别复现 `SHOW` 前缺少限额、`claude` 缺少第二个终端提示和 `status` 缺少中文限额。修改后定向测试通过。合成账户中，拒绝重显不会生成请求，重新显示使用同一钱包、同一限额。核对状态和生成启动命令没有增加交易所请求或提交订单。另测客户端停止新签名后，已有未明结果仍显示原编号和查单提示，未重复提交。这些追加提示没有单独提交 Opus 复审。
- 本机 Claude Code 2.1.358 的帮助信息列出所用选项。在 zsh 和 bash 中只解析两网合成配置的命令参数，四种组合均保留受限选项、空的内置工具列表、带中文路径的 MCP 配置和所选网络。对带网络名称的最终命令再次完成四组检查。参数解析测试没有启动 Claude。测试套件中的 stdio 连接使用合成账户、临时目录和模拟交易所。
- 在修复 `SHOW` 后，执行器全量测试通过 1,023 项。再补上 `status`、`claude` 提示后，`pnpm --filter @sairn/auto typecheck`、`pnpm exec biome check`（当时三个改动的 TypeScript 文件）、`git diff --check` 通过，`pnpm --filter @sairn/auto test --maxWorkers=3 --reporter=dot` 通过 30 个文件、1,024 项。

- 加入未明请求回归后，一次执行把给证据文件用的 `umask 077` 也施加到了测试进程，导致日志目录权限用例中原拟创建的 0644 合成文件实际为 0600，1,024 项通过、1 项失败。保留用例原样，把掩码限定到证据文件写入端。在本机原有 `umask 022` 下单独复查该用例及全套均通过。会话名回归在改动前失败，改动后通过。最终四个 TypeScript 文件的 Biome（初次报告一处换行，格式化后复验）、类型检查、`git diff --check` 与上述执行器全量 30 个文件、1,025 项均通过。

## 实机只读核对

- 专用终端到达主网启动步骤。运营方反馈已核对限额，并报告 `/mcp` 显示连接。随后用于询问的会话里只有其他服务，现场进程检查也未检出个人 MCP 子进程。不能用普通会话的连接列表推断专用会话的实际状态。按 [Claude Code 命令行说明](https://code.claude.com/docs/en/cli-reference)，`--strict-mcp-config` 配合 `--mcp-config` 只加载显式传入的外部配置，无须全局登记。
- 运营方要求在终端直接测试。使用本人提供的连接配置，通过项目真实 stdio 入口和已启动的主网执行器依次调用 `get_status`、`get_account`，各一次。状态核对通过，账户信息结构完整，账户模式一致。没有独立核对网页数据，不将这一结果当作交易验收。
- 用实际安装的 Claude Code 2.1.358 初始化并查询 MCP 连接状态。原命令和带会话名的最终命令都显示个人主网服务已连接，七个工具可见，未加载其他 Sairn 服务。原命令的独立自然语言只读测试中，客户端报告已连接但结束前未调用任何工具。普通进程、登录 Shell 和新开的 Mac 终端中，`claude auth status` 均返回未登录。Claude Code 的登录状态和 Sairn 授权是两个独立条件。
- 仅保留检查结论，未记录账户标识、金额、连接标识、终端原文或登录信息。未代选市场及限额，未代用户登录或签名。未发起预览、下单、调杠杆、撤单或停机。

## 后续与替代关系

本轮提示修复只在本地，未推送、未运行远端 CI，不改变 p50 发布树。待运营方本人完成 Claude Code 登录后再复测自然语言只读查询。主网逐笔操作和撤权仍待本人按[个人账户手册](../../../packages/sairn-auto/PERSONAL.md)验收。
