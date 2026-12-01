<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-a-audit-batch-2-p1",
  "date": "2026-12-01",
  "title": "下单协议 A 路 Batch 2：P1 修复与对抗评审熔断",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "hyperliquid-api"],
  "summary": "按 A 路交叉复核定稿修 A-04（新增止盈不再撤掉市价止损）、A-05（TWAP 生命周期按事件时间归并）、A-06（改单回执与原单成交区分）、A-07（TWAP 只按回执 ID 归属），A-08 因缺可信拒单回执原文标为 BLOCKED。分支 fix/a-audit-p1，基线 origin/main 9a1b4e8e，本地提交未推送。Codex 只读对抗评审三轮、自动返工两轮后仍报 P1，按运营方规则熔断。只跑了受影响模块的类型检查与精准单测。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "docs/trading-notifications.md" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/take-profit-and-stop-loss-orders-tp-sl" }
  ],
  "supersedes": []
}
-->
# 下单协议 A 路 Batch 2：P1 修复与对抗评审熔断

## 背景与范围

同步记录，2026-12-01，没有任务标识。来源与工作规则同 Batch 1 记录（`2026-12-01-a-audit-batch-1-p0`，在分支 `fix/a-audit-p0`）。本批只做定稿中的 P1，P2 冻结。

## 结论与依据

- **A-04**：持仓 TP/SL 的已有市价腿只按触发价、数量、执行方式判断是否被编辑，保护价取整差异不再触发撤单重挂。
- **A-06**：`settleModifyReceipt` 解析单条改单回执（`resting` 记 `receiptOid`、合法 `filled` 当场结算、等待类继续对账、其余按未确认）；没有受理回执的纯减量改单需 `origSz` 替换证据；回执 OID 参与改单互斥与撤单结算；带回执 OID 的「已不在」结论只在确认窗口到期后下。
- **A-05 / A-07**：`bindTwapId` 在提升占位前绑定回执 ID（写存储失败时保留在本页内存），对账只按该 ID 认领；`selectTwapLifecycle` 按秒级时间取最新、同秒终态优先、同秒冲突终态视为未知、同秒「已启动」优先于「等待触发」；只用同账户且新鲜的活动列表；有终态时先释放该 ID 的活动占位。
- **A-08**：BLOCKED。公开文档未载明 Builder fee 授权拒单的原文，仓库内只有测试夹具假设的「未批准」文本，不足以固定分类条件。
- 改动的既有测试：TWAP 对账中 12 条依赖「无 ID 按参数认领」的用例改为先绑定与候选一致的回执 ID，原有断言不变；这改变了定稿 A-07 明确取消的行为。

## 验证与限制

- 命令：`pnpm --filter @sairn/terminal typecheck`（仅剩缺授权图表库导致的错误）；`vitest run` 精准清单最后一次 20 个文件 734 条通过。未跑全量 Vitest、构建、浏览器套件或真实交易。
- 对抗评审（Codex CLI 0.172.0，只读）：第一轮报 9 个 P1，返工修 M-01、M-02、M-03、M-04、T-02、T-03、T-06、Q-01；第二轮报残余与新项，返工修 M-04、M-01、M-03 残余与 T-09；第三轮仍报 R3-M01、R3-M02、R3-M03、R3-T01、R3-T02（均 P1），熔断。
- 待运营方裁定或后续处理：R3-M01（回执后晚到旧帧在超时时复用）、R3-M02（撤原 OID 时把在场替换单报为已撤）、R3-M03（部分成交回执显示 Filled）、R3-T01 / T-01（等锁期间到达的终态）、R3-T02 / T-05（新旧版本标签页并存时旧页认领新版无 ID 记录）、T-02 残余（断线缓存历史）、T-03 残余（占位删除失败被吞、24 小时剪枝早于活动占位到期）、T-04、T-06 跨页清理、T-08、T-10、改单回包信封校验。无 ID 的 TWAP 提交今后一律报未确认，是定稿要求的体验变化。

## 后续与替代关系

与 Batch 1 两个分支均未推送。`batchModify` 的 OID 替换策略、Builder fee 拒单原文与真实回执仍缺运行证据。
