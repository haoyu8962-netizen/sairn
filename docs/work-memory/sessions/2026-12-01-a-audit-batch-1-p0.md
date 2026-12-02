<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-a-audit-batch-1-p0",
  "date": "2026-12-01",
  "title": "下单协议 A 路 Batch 1：三项 P0 修复与对抗评审熔断",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "hyperliquid-api"],
  "summary": "按 A 路交叉复核定稿修 A-01（Scale 按 USD 下单不超额）、A-02（Scale 起止价 tick 校验）、A-03（持仓 TP/SL 执行限价 tick 校验），分支 fix/a-audit-p0，基线 origin/main 9a1b4e8e，三个本地提交未推送。Codex 只读对抗评审三轮，自动返工两轮后第三轮仍报 P0/P1，按运营方规则熔断，剩余项待运营方裁定。只跑了受影响模块的类型检查与精准单测，未跑全量、构建或真实交易。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "docs/order-entry-surface-parity.md" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/order-types" }
  ],
  "supersedes": []
}
-->
# 下单协议 A 路 Batch 1：三项 P0 修复与对抗评审熔断

## 背景与范围

同步记录，2026-12-01，没有任务标识。来源是运营方本地的 A 路交叉复核定稿（`2026-12-01-hyperliquid-a-cross-review`，写本记录时未并入仓库）。运营方要求：从最新 `origin/main` 切独立分支，只修 P0；先红后绿；只跑受影响模块的类型检查与精准单测；本地提交后由外部 CLI 做材料隔离的只读对抗评审，每批最多自动返工两轮，超过或遇误报分歧即熔断；不推送、不开 PR、不合并。

## 结论与依据

- **A-03**：持仓 TP/SL 的执行限价不在 tick 上时，弹窗给出同一句 tick 提示与示例（平多卖出向上、平空买入向下）并禁用确认；`buildPositionTpSlUpdatePlan` 在生成撤单计划前拒绝，合法值原样写入 `p`。
- **A-02**：Scale 起止价按原始字符串做 tick 校验（`scale-start-price-tick` / `scale-end-price-tick`，示例朝另一端取整）；`createScaleOrderLevelPlan` 对非法端点返回 `off-tick-price`，并兜底检查各档价格在闭区间内。
- **A-01**：USD 输入的 Scale 数量从换算值向下逐手核对 `getOrderEntryQuoteCostForSize` 的精确十进制成本，跳过拆不出合法档位的候选；有可拆候选却都超额时报 `Order value exceeds the amount entered` 并禁用提交；`useOrderSubmit` 按 `orderType` 在签名前再核一次 `Σ(p × s)`，跳过确认也生效。只对 Scale 注入成本回调。
- 改动的既有断言：`capSizeToQuoteAmount` 三条从「保持原数量」改为 `null`（定稿要求的阻单）；`orders.test.ts` 重复价用例换成合法端点，原断言保留。

## 验证与限制

- 命令：`pnpm --filter @sairn/terminal typecheck`（仅剩工作树缺授权图表库导致的 `charting_library` 相关错误，与本任务无关）；`vitest run` 精准清单 38 个文件全部通过（返工后 17 个文件复跑通过）。未跑全量 Vitest、构建、浏览器套件或真实下单。
- 对抗评审（Codex CLI 0.172.0，`--sandbox read-only`）：第一轮报 S-01 至 S-04（P1），返工修 S-01、S-02、S-03 与 S-05/S-07 的低成本部分；第二轮报 R2-01（P0）、R2-02、R2-03，其中 R2-01、R2-03 由第一轮「多试一手」引入，第二轮返工撤掉该做法并补测试；第三轮仍报 R3-01 至 R3-04，熔断。
- 待运营方裁定：R3-01（滑条或单位切换自动填入的 USD 低于实际拆档成本时现在会阻单，与「滑条金额与手输一视同仁」一致但较 `origin/main` 体验变差）；R3-02、R3-03、R3-04 与 S-04（数量或价格超过 2^53 量级时的精度问题，基线已有）；S-03（均价浮点可能少算一手，基线已有）；R2-02（有界搜索不保证找到所有合法拆档，失败时只阻单）。

## 运营方裁决与收口（2026-12-01）

运营方在熔断后裁决，Claude 执行并复核：

- **R3-01**：维持「拦下订单」。滑条或切换单位自动填入的 USD 金额低于实际拆档成本时，照常阻单。理由是交易与资金安全优先于顺手。拦下时表单显示「Order value exceeds the amount entered」（中文「订单价值超过输入的金额」）并禁用提交，`scale-order-commitment.test.ts` 已覆盖这次报告里的 240 例。不新增文案。
- **R3-02**（P0，基线已有）：已修。切换单位时直接用 `derived.sizeForOrder` 原串做 Big.js 换算，不再先转成 `number`（`getSizeValueForModeToggle` 接受 `Numeric`）。`order-size.test.ts` 新增 `9999999999999999` 的用例：原串换算得到 `199999999.99`，换回去不会多出一手。把实现改回 `Number(...)` 的变异会让这条用例失败。
- **R3-03**（P1，基线已有，失败时关闭）：冻结。余额超过 2^53 精度时，卖出 100% 在签名前就被执行守卫拒绝，不会发出订单，只影响体验。
- **R3-04**（P1，基线已有）：冻结。只在 2^53 以上（约 9×10^15）的整数价格才会出现，真实市场达不到这个价位。要修，需要把确认草稿的价格字段整体从 `number` 改成字符串，牵涉确认面契约，留作后续。
- **R3-05 至 R3-08**（P2）：冻结，见第 3 轮报告。
- 验证：16 个下单相关测试文件 461 项通过；`typecheck` 退出码 0（已用本地副本安装图表库）。
- 复核：Codex（`gpt-6.2-sol`，只读，推理强度 medium）结论为无 P0/P1，评分 9/10。R3-02 已关闭；R3-01 在桌面和手机都显示 `SCL_009` 提示并禁用提交。复核提出的 P2「往返断言的上界被 `Number` 放宽」已在 `680c7b906` 改成精确十进制比较。报告在工作树的 `.worklog/2026-12-01/a-p0-final-review/`。

## 后续与替代关系

Batch 2（P1）在分支 `fix/a-audit-p1`，另有记录。A-08 因缺可信的 Builder fee 拒单回执原文标为 BLOCKED。
