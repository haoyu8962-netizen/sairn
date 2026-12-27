<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-27-personal-order-cycle",
  "date": "2026-12-27",
  "title": "个人执行器主网设置与模拟双向交易验收",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry"],
  "summary": "主网单次逐仓设置收到更新回执并独立回读。未提交主网仓位订单。Codex CLI 的中文开多、开空与各自平仓仅在隔离模拟盘口完成。修复重复请求返回过时止损状态，增加双向开仓额度提示。",
  "thread": null,
  "baseCommit": "0967fafa124759171b3ae79ee07027ae405828d7",
  "commits": [],
  "sources": [
    {"path":"docs/work-memory/sessions/2026-12-27-personal-codex-smoke.md"},
    {"path":"docs/adr/0075-personal-account-mcp.md"},
    {"path":"packages/sairn-auto/PERSONAL.md"},
    {"path":"packages/sairn-auto/src/personal/plan.ts"},
    {"path":"packages/sairn-auto/src/personal/service.ts"},
    {"path":"packages/sairn-auto/src/cli/personal-policy.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-clients.test.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-fixture.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-recovery.test.ts"},
    {"path":"packages/sairn-auto/src/tests/personal-policy.test.ts"}
  ],
  "supersedes": []
}
-->
# 个人执行器主网设置与模拟双向交易验收

## 背景与范围

运营方要求继续测试个人执行器的多空交易。沿用本人启动的主网执行器与已绑定的本机 MCP，未更换绑定、修改额度或代操作确认框。未取得完整原始会话标题。记录只保留方法、判断及覆盖范围，不含个人账户、限额、交易编号、签名或原始回包。

## 结论与依据

- **主网设置已回读。** 本机 stdio 客户端先核对网络、运行状态、未明请求、账户和报价。单独的逐仓设置预览为 `not_submitted`，经执行器独立确认流程调用一次 `place_order`，返回 `updated`。原编号 `get_order` 与重新查询的 `get_quote` 均核对通过。设置请求没有开仓。未记录弹窗画面。
- **主网未开仓。** 设置前六项检查包括多空未给止损、未知请求、超额杠杆、空仓减仓和空仓止损。之后五项检查包括空仓平多与平空、双向未给止损和重复设置。均在执行器返回预期错误，没有把本机拒绝算成交易所拒单。按已绑定上限复核，[ADR 0075](../../adr/0075-personal-account-mcp.md) 的单笔与累计必要条件均不满足。未自行设定实盘数量或止损。额外核对脚本首次拼接有误，未得到结果，修正后仅使用 `get_status` 核对。新代码在本机对同一策略生成了对应提示，运行中的进程仍是原版。
- **模拟双向成交。** 独立的 Codex CLI 临时会话各运行一次中文多单和空单。每次按执行器收到的请求和 CLI 完成事件核对两轮 `preview_order`、`place_order`、`get_order`。开仓带等量反向只减仓市价止损，查单得到 `verified`，平仓为反向只减仓 IOC，两个方向各两次模拟确认、两次模拟提交，无未明请求。仅使用测试网络标记、临时目录、合成账户和内存交易所，没有访问主网或测试网交易接口。
- **缺陷与修复。** 基线在模拟止损消失并重启后，重复请求直接复用先前的 `verified`，正常查单则为 `unverified`。新测试先失败再通过。仅原回执含保护状态时，重复提交复用查单。没有第二次批准、签名或提交，正常路径不增加请求。另把单笔和滚动窗口能确定的开仓限制显示在绑定核对、启动和状态中，未改交易条件或自动提高限额。

## 验证与限制

- 2026-12-27，macOS，Node.js 24.15.0，基线 `0967fafa1` 的个人用例 131 项全部通过。Codex CLI 0.180.0 的模拟会话使用 `exec --ephemeral --ignore-user-config`，禁用 shell、网页、记忆和子代理，只开放模拟服务的预览、提交、查单。模拟专用连接固定到单独的临时 socket，并逐项核对预期动作。没有注册到持久配置。修复前后各跑一轮多空，第二轮另用模拟账户快照核对平仓及仍可见的止损。未用自然语言测试重复提交。模拟查单默认返回 `unknownOid`，服务沿用已保存的成交结果并重新核对保护。
- 在本次工作树，`pnpm --filter @sairn/auto test personal- --maxWorkers=3` 通过 138 项。新增 stdio 多空用例断开客户端、重启模拟服务、检查重复编号和保护单、平仓后仍显示模拟快照中尚未移除的止损。独立限价撤单先拒绝再预览，只移除目标。重复请求覆盖止损消失、恢复、回读失败和空仓，受保护查单耗费权重 28。阈值测试区分临界小数和现货。首次 Biome 检查报告导入排序，修正后七个 TypeScript 文件通过。执行器类型检查通过。
- 首轮执行器全部 1,033 项通过后，Claude Opus 5.6 只读复核未发现阻塞项，建议查询限流时保留原编号。已补上提示和限流回归。新增的回归验证重复请求触发限流时只返回错误与原编号，不展示旧的保护状态，仍能完成只减仓平仓。`pnpm --filter @sairn/auto test personal-recovery.test.ts` 通过 43 项，最后 `pnpm --filter @sairn/auto test --maxWorkers=3 --reporter=dot` 通过 30 个文件的 1,034 项。`pnpm --filter @sairn/auto typecheck` 与 `pnpm exec biome check` 通过。
- 本地忽略目录 `.worklog/2026-12-27/2026-12-27-personal-order-cycle/` 保留筛选后的检查结果。主网核对范围是个人执行器报告的主交易所与支持市场，不覆盖其他交易所、子账户或 TWAP。没有用模拟快照判断真实止损是否会在平仓后自动撤销。

## 后续与替代关系

本记录补充[先前的预览验收](2026-12-27-personal-codex-smoke.md)。本次未实测主网成交、保护单、平仓、撤单、停机或撤权。未在运行中的主网实例加载新代码。真实交易仍需本人决定可接受的交易条件、完成绑定及逐笔确认。此次没有推送、合并或发布。
