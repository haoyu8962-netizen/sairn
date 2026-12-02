<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-hyperliquid-a-cross-review",
  "date": "2026-12-01",
  "title": "Hyperliquid 下单协议 A 路交叉复核与修复定稿",
  "kind": "task",
  "status": "verified",
  "topics": ["order-entry", "hyperliquid-api"],
  "summary": "Gemini 4 Neon 对 A 路 11 项发现完成一轮只读复核，9 项成立、2 项部分成立。定稿按原审查的后果定级保留 3 项 P0、5 项 P1、3 项 P2，部分成立项仅保留 Builder fee 拒单后不刷新授权、GTC 安全改单未披露 ALO 转换。对 Scale、仓位 TP/SL、TWAP 和改单的关键反例运行基线纯函数。修法已整理，业务代码未改，未访问真实交易接口。",
  "thread": { "id": "c54fbb6e-1e66-4355-ae90-605cf6ee1c0e", "title": "审查下单协议与官方规则一致性" },
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": ["13ec6b9d939449920e60952b6c8a343719fcb9c3"],
  "sources": [
    { "path": "docs/order-entry-surface-parity.md" },
    { "path": "docs/trading-toolbar-redesign.md" },
    { "path": "docs/work-memory/sessions/2026-11-29-deep-audit-batch-1.md" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/order-types" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/builder-codes" }
  ],
  "supersedes": []
}
-->
# Hyperliquid 下单协议 A 路交叉复核与修复定稿

## 背景与范围

本记录用于排期修复 A 路审查确认的 11 个问题。基线是 `origin/main` `9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea`，本地 `HEAD` 为 `9d99f568cb5211355ad8a8b47d442b4e1054f4ad`。发布标签 `cloudfront-2026-11-30-p43` 指向 `13ec6b9d939449920e60952b6c8a343719fcb9c3`，到审查基线之间仅新增发布记录。

Gemini 4 Neon 通过 Antigravity CLI 入口以模型默认 `high` 独立复核一轮。11 项中 9 项成立，2 项部分成立。以下方案覆盖部分成立项中有证据的一段，状态为待实施。 [Gemini 4 Neon 只读交叉复核下单协议报告](t3-thread://v2/2d5c8553-4565-4539-9949-a082f929e70e/thread:delegated-task:command%3Amcp%3A985432f7-9b99-4fa3-8220-c06c870bdc58%3Adelegate-task%3A6ed149bf-46ff-4aed-95ee-3deb35281813)

## 结论与依据

定稿按原审查的后果定级，共 3 项 P0、5 项 P1、3 项 P2。Gemini 建议将 A-01 至 A-03 降为 P1，理由包括默认确认、真实余额守卫、off-tick 输入条件和偏差较小。基线确认弹窗未列出 Scale 报价总额，账户余额守卫只保护可用余额。A-02 的精度临界值在开启确认时仍会出现显示价与签名价分歧。A-03 可从持仓弹窗直接签发越过输入边界的限价。三项均符合原审查的错单 P0 标准。Gemini 也建议将 A-07、A-08 降为 P2，定稿保留 P1，分别对应误报交易结果和拒单后原页面无法主动恢复。 [确认弹窗行](../../../apps/terminal/src/domain/trade/order-confirmation.ts#L67) · [执行余额守卫](../../../apps/terminal/src/domain/trade/order/entry-execution-guard.ts#L236)

### A-01 P0 Scale 报价金额超出用户输入

**已确认。** `capSizeToQuoteAmount` 遇到不可估价的候选或搜索耗尽时恢复原数量。整手现货买入 `100 → 75`、两档、偏斜 `4`、报价输入 `240`，基线按加权价 `80` 得 `3` 手，拆出 `1×100 + 2×75 = 250`。`2` 手使首档为零，函数恢复 `3` 手。余额充足时订单可进入签名。原仓库记录已说明回退，本例补证了超额载荷。官方静态包的 `EY` 对各档分别取整，`kY` 会拦截此例的零数量档。 [金额回退](../../../apps/terminal/src/domain/trade/order/size.ts#L199) · [提交数量](../../../apps/terminal/src/domain/trade/order/derive.ts#L145) · [既有说明](../../order-entry-surface-parity.md#L114) · [官方前端静态包](https://app.hyperliquid.xyz/assets/config-_mD74-kR.js) · [官方现货逐笔最低额](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/error-responses)

**最终修法。** 保留整手最大余数分配。报价模式下，用 `Big.js` 逐一检查有界搜索中的合法候选，跳过无有效拆档的候选。未找到符合金额上限的计划时，返回明确的校验错误并禁用提交。候选成本可能非单调，仍以逐个验证为准。将原始报价金额随确认草稿绑定，在签名前以实际各档 `Σ(p × s)` 再核对一次，保留独立的余额与保证金检查。基础币数量输入和只减仓选量沿用各自的口径。

**验收。** `scale_quote_budget_rejects_when_no_valid_plan_fits` 覆盖 `240` 拦截、`250` 放行、搜索耗尽、合法性空洞与成本非单调。双端含跳过确认，断言超预算或执行参数被替换时零签名、零发送。

### A-02 P0 Scale 价格越过输入范围或确认价格

**已确认。** Scale 起止价未走 tick 校验。永续 `szDecimals=2`，买入两档 `99 → 100.006` 实签 `99` 和 `100.01`。另有一条独立的确认分歧。卖单下限 `100.004999999999999` 转 `number` 得 `100.005`，确认显示 `100.01`，原字符串构造的签名价为 `100`。官方定义的 Scale 在用户设定的价格范围内。 [Scale 输入](../../../apps/terminal/src/components/trade/tradebox/trade-form-scale.tsx#L77) · [拆档定价](../../../apps/terminal/src/domain/trade/orders.ts#L275) · [确认格式](../../../apps/terminal/src/domain/trade/order-confirmation.ts#L261) · [官方 Scale 定义](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/order-types) · [官方 tick](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size)

**最终修法。** 双端和领域构造器都以原始十进制字符串校验起止 tick，向区间内给出合法价示例并拒绝非法端点。把通过校验的 `ScaleOrderLevelPlan` 当作确认、逐档价值和签名的共同输入。执行时核对当前草稿身份及发单各档，合法 tick 和原始高精度字符串始终保真。

**验收。** `scale_bounds_match_confirmed_and_signed_prices` 覆盖买卖、升降序、跳过确认、半入临界值和跨数量级。合法计划逐档核对确认和载荷，所有价都在闭区间内。非法端点零签名。

### A-03 P0 持仓 TP/SL 签出更差的执行限价

**已确认。** 两个执行限价输入只检查与触发价的相对关系，失焦后保留原值，提交时却按半入改写价格。`szDecimals=2` 时，多仓 SL 触发 `101`、卖限价 `100.004` 签成 `100`。空仓 SL 触发 `100`、买限价 `100.006` 签成 `100.01`。补充仓库文档失焦归一化说明遗漏的字段。 [表单校验](../../../apps/terminal/src/components/trade/positions/position-tpsl-modal.tsx#L854) · [限价构造](../../../apps/terminal/src/domain/trade/order-intent.ts#L484) · [既有说明](../../order-entry-surface-parity.md#L116) · [官方限价保护说明](https://hyperliquid.gitbook.io/hyperliquid-docs/support/faq/trade-outcome-looks-incorrect/my-tp-sl-did-not-execute-correctly)

**最终修法。** 在持仓弹窗和 `buildPositionTpSlUpdatePlan` 中共用精确 tick 校验，提示买侧向下、卖侧向上的可选合法价。非法执行限价在构造撤单计划前直接拒绝，合法 tick 以原数值写入 `p`，保留触发方向和现有数量检查。

**验收。** `position_tpsl_rejects_off_tick_limit_before_cancel` 覆盖多空的 TP、SL、新建及替换。off-tick 输入禁用确认且零撤单、零签名，合法值的 `p` 与用户所见一致。

### A-04 P1 新增止盈误撤未编辑的市价止损

**已确认。** `hasSamePositionTpSlOrder` 会比对已有市价腿的 `limitPx` 与重算的 `p`。官方前端创建的空仓 SL `triggerPx=123.46`、`limitPx=135.80`，Sairn 重算为 `135.81`。添加 TP `90` 会因此生成替换 SL 的计划。撤单成功后，标记价到达 `123.46` 或补单提交失败时，原止损已被移除。 [腿相等比较](../../../apps/terminal/src/domain/trade/order-intent.ts#L278) · [先撤后挂](../../../apps/terminal/src/components/trade/positions/position-tpsl-modal.tsx#L1138) · [官方 TP/SL](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/take-profit-and-stop-loss-orders-tp-sl) · [官方前端静态包](https://app.hyperliquid.xyz/assets/config-_mD74-kR.js)

**最终修法。** 市价腿以用户可修改的 `triggerPx`、数量及执行模式判断是否编辑，未编辑时保留原 `oid` 和保护价。限价腿继续比较执行限价。原有撤后补单流程只处理用户确实修改的腿。

**验收。** `adding_position_tp_keeps_existing_market_sl` 用上述旧 SL 断言只发送 TP、零撤单。再覆盖无编辑、数量变化、触发价变化和 `market → limit`。

### A-05 P1 TWAP 旧事件覆盖订单终态

**已确认。** 历史累积器按 `time` 倒序保留同 ID 的多条事件，对账丢掉事件时间，逐条覆盖。ID `42` 的 `[terminated@102, activated@100]` 被误报为运行中，并可能建立活跃资产占位。现有历史归并的 `>=` 在同秒也会受遍历顺序影响。 [订阅累积器](../../../packages/hl-react/src/registries/subscription.ts#L124) · [对账选择](../../../apps/terminal/src/components/trade/twap-reconciliation.tsx#L385) · [历史归并](../../../apps/terminal/src/lib/trade/order-history.ts#L80) · [SDK 历史事件时间](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/info/_methods/twapHistory.ts#L25-L49)

**最终修法。** 共享同 ID 的生命周期归并。先按秒级事件时间选新状态，同秒终态优先于非终态，互相冲突且无序的终态保留状态不明。已知终态优先于落后的活动快照，且应撤销已建立的本地活跃占位。只使用同 owner、同网络的证据。

**验收。** `twap_reconciliation_keeps_latest_terminal_event` 覆盖乱序、同秒、不同终态和旧活动帧。对应已知终态时，反馈准确且无活跃占位。

### A-06 P1 原单部分成交误报改单成功

**已确认。** OID `41` 原 `origSz=10`、`sz=10`。减量到 `6` 的请求超时且未执行，原单成交 `4`，收到 `origSz=10`、`sz=6` 的快照后仍可能报 `Modified`。双端也丢了成功回包的 `resting.oid` 和 `filled` 证据。 [桌面改单](../../../apps/terminal/src/components/trade/positions/orders-tab.tsx#L994) · [移动改单](../../../apps/terminal/src/components/trade/mobile/mobile-orders-tab.tsx#L779) · [剩余量比较](../../../apps/terminal/src/components/trade/order-reconciliation.tsx#L428) · [SDK 改单回包](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/exchange/_methods/batchModify.ts)

**最终修法。** 共用回包解析，保留原 `oid`、`origSz` 与明确的受理状态。`resting` 按回执给出的 OID 跟踪，`filled` 直接结算成交，等待类回执继续对账。无回执的纯减量，只凭剩余数量命中时保持未确认。`origSz` 用于识别原单成交证据，回执标识用于确认替换。

**验收。** `modify_timeout_does_not_treat_old_order_fill_as_success` 覆盖上述原单成交。双端再覆盖同 OID、新 OID、`filled` 和无有效状态回执。

### A-07 P1 TWAP 同参数订单被错误归属

**已确认。** 拿到明确 `twapId` 后，资产占位提升失败会丢弃这个 ID。超时时，系统也会用不在旧基线的参数匹配直接认领订单，即使该订单在提交前已由另一设备启动。`twapOrder` 没有 `cloid`，只有一条、时间相近的同参数候选也无法证明归属。 [回执处理](../../../apps/terminal/src/hooks/trade/use-tracked-twap-order.ts#L160) · [基线与匹配](../../../apps/terminal/src/components/trade/twap-reconciliation.tsx#L385) · [官方 TWAP 请求和回执](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#place-a-twap-order)

**最终修法。** 先把已知 `twapId` 绑定至待确认记录，再提升占位。持久化暂时失败时保留当前进程的准确 ID，旧记录恢复后仍按无 ID 的规则处理。有 ID 只按该 ID 对账。无 ID 时，用提交时钟与新鲜度排除旧候选，用可能的同参数订单作中性提示，保留未确认状态及现有防重、到期和人工核对路径。没有确切归属的候选不能提升为本次提交的活跃占位。

**验收。** `twap_reconciliation_requires_authoritative_order_identity` 覆盖 `99` 回执后提升失败、迟到的提交前 `42`、窗口内单个及多个同参数候选。只有明确归属的 ID 可以报告本单成功。

### A-08 P1 Builder fee 拒单后旧授权没有主动恢复

**部分成立。** 旧页使用缓存批准上限 `10` 发送 `f=10`，另一设备已把批准上限改为 `5` 时会遇到协议授权边界。可确认的客户端缺陷是 `order` 的失败路径未主动刷新该授权，持续停留的页面仍可能重复提交原费率，直接市价平仓也走该路径。此条是交易可用性问题，链上批准是收费上限。 [授权状态](../../../packages/hl-react/src/signing/use-agent-status.ts#L340) · [费率注入](../../../packages/hl-react/src/hooks/useExchange.ts#L189) · [官方 Builder codes](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/builder-codes)

**最终修法。** 在带 builder 参数的 `order` 收到明确的授权拒绝时，按网络、owner、builder 精确作废当前批准证据，启动一次合并、节流、有界的后台刷新。刷新失败保留未知状态，低于当前费率时让 owner 会话回到显式审批提示，Agent-only 走桌面审批提示。正常下单与撤单增加零个 REST 请求，维持 15 秒开始签名期限，任何失败都不自动重发。拒单分类使用可核验的真实回执夹具。公开文档未载明错误字符串，实施时先取得可信的回执证据，再固定分类条件。

**验收。** `builder_rejection_refreshes_only_affected_approval` 覆盖 `10 → 5`、失败刷新、重复拒单的合并、非授权错误、网络或 owner 切换和 Agent-only。验证正常下单与撤单零新增查询，拒单后无自动签名。

### A-09 P2 GTC 安全改单未披露 ALO 转换

**部分成立。** 普通限价改单故意省略 `a`，避免撤原单失败时再发一笔。官方规定符合条件的 GTC 替换会以 ALO 上盘。双端没有在改单时披露这项转换，成功只提示 `Modified`。已在盘口挂单后的被动成交仍可正常发生。 [构造分支](../../../apps/terminal/src/domain/trade/open-order-modification.ts#L446) · [既有决策](../../trading-toolbar-redesign.md#L84) · [官方改单条件](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#modify-an-order)

**最终修法。** 保留 `a` 的现有行为。桌面行内和移动端改单时，向 GTC 用户说明替换只挂单、成功后在交易所记为 ALO。已读到替换单真实 TIF 时用实际值作反馈，并同步更新交易工具栏说明。

**验收。** `gtc_default_modify_discloses_alo_replacement` 断言双端提示、请求仍省略 `a`，触发单与原 ALO 订单无此转换提示。

### A-10 P2 TWAP 随机化遗漏子单数量说明

**已确认。** `Randomize timing` 与 SDK 注释一致，界面却未说明官方文档写明的子单数量最多 ±20% 波动。`twap.t` 的参数映射正确。 [表单标签](../../../apps/terminal/src/components/trade/tradebox/trade-form-twap.tsx#L216) · [确认标签](../../../apps/terminal/src/domain/trade/order-confirmation.ts#L156) · [官方 TWAP 随机化](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/order-types)

**最终修法与验收。** 双端改用 `Randomize`，在表单和确认中交代官方描述的数量波动，更新所有启用语言。`twap_randomization_discloses_slice_size_variation` 断言标签、说明和 `twap.t` 布尔映射，保持其他载荷字段。

### A-11 P2 非 USDC 现货最低额误写美元

**已确认。** 普通现货最低额按 `10 {quote_token}`，现行校验的数字正确，报错字符串固定为 `Min order $10`。例如报价为 USDH 的订单名义 `9.99 USDH` 时，显示单位没有反映真实门槛。Gemini 还指出现货 TWAP 存在独立的 `$100` 提示，官方对 TWAP 也写 `$100`，本次仅确认普通现货逐单最低额的单位缺陷。 [现货校验](../../../apps/terminal/src/lib/errors/definitions/spot-input.ts#L30) · [官方逐单错误](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/error-responses) · [官方 TWAP 最低额](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/order-types#twap-details)

**最终修法与验收。** 将真实 `quoteToken` 与数字格式器传入共享现货校验提示，统一显示 `10 {quoteToken}`，保留比较条件。`spot_minimum_is_displayed_in_the_market_quote_token` 覆盖 `9.99 USDH`、`10 USDH`、USDC 和至少一种不同数字格式，确认双端一致。

## 验证与限制

- 用 `git diff --name-only 'cloudfront-2026-11-30-p43^{commit}' 9a1b4e8e` 确认只差发布记录。Gemini 核对了官方 GitBook、已安装 `@nktkas/hyperliquid` 0.33.3 与官方前端静态包。静态包在复核时为 HTTP `200`。
- Codex 从指定基线用 `git show` 读取 TypeScript，经 `transpileModule` 在内存中执行相关纯函数，退出码均为 `0`。复算得到 A-01 的 `250` 与回退 `3` 手、A-02 的 `100.01` 超界及显示/签名价分歧、A-03 的卖限价 `100`、A-04 的旧 SL 进入 `modifies`。摘取三个对账函数，以构造快照复算出 A-05 选择 `activated`、A-06 比较命中、A-07 选择早于提交的 ID。纯函数算例不覆盖真实浏览器、签名或服务器执行。
- 未运行 Vitest、构建或真实接口。`batchModify` 替换 OID 的具体服务端策略、Builder fee 拒单原文以及市价 TP/SL 的实际成交边界仍缺运行证据。文中的验收项均为拟加测试。

## 后续与替代关系

1. 先处理 A-03、A-04。两项共用持仓 TP/SL 的输入、计划和先撤后挂边界，合并验证旧保护单的保留条件。
2. 紧接处理 A-01、A-02。在 Scale 的确认和执行统一使用一份精确计划后，再同时验收预算和价格区间。
3. A-05、A-07 同批处理 TWAP 证据和状态归并。A-06 走独立的双端改单回执修复，保持撤单对账路径。
4. A-08 单独调整授权刷新与拒单反馈。A-09 至 A-11 同批处理前端提示及目录翻译。

本记录细化聊天中的 A 路初版结论。实施时应按各批同步更新相关契约与 CHANGELOG，逐项记录实际测试和发布状态。
