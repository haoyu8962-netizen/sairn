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

## 交接：运营方裁决与收口边界（2026-12-01 晚）

运营方读完汇报后的裁决，下一会话从这里开始。本节写入时，本分支没有新增代码改动，头部仍是三个修复提交加记录。

### 裁决

- **保留**：无回执 ID 的 TWAP 一律报未确认，以及 12 条用例改为先绑定回执 ID 的做法。
- **必须修（只这四项）**：R3-M01、R3-M02、R3-M03、R3-T01。
- **冻结为 `[TECH_DEBT]`，本轮不做**：R3-T02 / T-05（新旧版本标签页并存时旧页认领新版无 ID 记录）、T-02 残余、T-03 两条残余、T-04、T-06 跨页清理、T-08、T-10、改单回包信封校验与 `statuses:{}` 的 `TypeError`。不做跨标签页或占位存储的重设计。
- **A-08**：维持 BLOCKED，等真实拒单回执原文，不得按测试夹具硬编码。
- 仍然只做本地提交，不推送、不开 PR、不跑全量 build。

### 四项的修复边界

评审原文在会话草稿目录（可能已被清理），下面是可独立复现的输入。

1. **R3-M01（`order-reconciliation.tsx`，带回执 OID 的缺行分支与失败分支）**
   - 输入一：`41` 的回执是 `resting(99)`；回执后 100 毫秒收到只含 `41` 的旧快照，此后没有新帧；15 秒超时把动作标为未确认，对账用**同一张**快照下「已不在当前委托中」的结论并删记录，第 16 秒含 `99` 的帧到达时已无法纠正。
   - 输入二：同 OID 回执，`10` 减到 `6`，回执后晚到的旧帧显示 `origSz=10, sz=8`，立即报 `failed`。
   - 边界：缺行结论要求一张在 `monotonicUnconfirmedAt` **之后收到**的帧（现有 `wasReceivedAfter`），不能复用超时前的帧；带受理回执（`accepted`）时，与目标矛盾的帧在确认窗口内继续等待，不走「订单已变化」的失败分支。不新增 `orderStatus` 查询，不改超时时长。
2. **R3-M02（`order-reconciliation.tsx` 的跳过条件与 `completeCancellation`，`use-pending-trading-action-store.ts` 的 `confirmOrderCancellation`）**
   - 输入：`41` 的回执是 `resting(99)`，改单进入未确认后用户撤 `41`；撤单回执丢失，新帧只含 `99`，`orderStatus(41)` 返回 `canceled`；现在会清掉改单记录并报「修改后的委托已被取消」，而 `99` 仍在场。
   - 边界：互斥（能否再改、能否撤）继续同时覆盖原 OID 与回执 OID（`modificationTargetsOid` 不动）；**撤单结算和删除改单记录只认 `receiptOid ?? oid`**。撤 `99` 后清记录的正向用例保持通过，补撤 `41` 的反向用例。
3. **R3-M03（`lib/trade/modify-receipt.ts`）**
   - 输入：提交数量 `6`，回执 `{filled:{oid:99,totalSz:"2",avgPx:"100"}}`，现在显示 `Filled`。
   - 边界：`totalSz` 等于请求量报成交；小于请求量按 `docs/trading-notifications.md`「结果语义与批次明细」的部分成交语义结算并保留实际数量（先确认现有队列项的 `partial` / `execution` 字段能否表达，能表达就复用，不能就停下问运营方，不新造文案）；大于请求量维持未确认。交易所对各可改单型是否真会返回部分 `filled` 没有运行证据，记录里照实写。
4. **R3-T01（`twap-reconciliation.tsx` 的 `coordinateTwapReconciliation`，`lib/trade/twap-order-asset-reservation.ts`）**
   - 输入：已绑定 `42`，先收到新鲜的 `activated`，另一标签页持有该资产锁；等待期间收到下一秒的 `terminated`；因为提交已标为正在对账，新证据被跳过，取得锁后仍按 `activated` 写 `active-twap:42`、删记录并报已启动。
   - 边界：取得资产锁之后、写占位之前，按同账户、同网络、同 ID 重读最新证据（宿主已有 `twapHistoryRef`，活动列表需要同样的引用），用最终采用的证据决定提升或释放并结算通知。回归用例要扣住锁、推送终态、再放锁。只改这一条时序，不动占位存储结构。

顺带一条不改行为的测试加固（R3-Q01）：`tracked-twap-hook.test.tsx` 在拦截第一次 `active-twap:99` 写入时断言待确认记录里已经有 `twapId=99`，锁住「先绑定后提升」的顺序。

### 与当前 `main` 的对齐点

写本节时本地 `main` 是 `27b92299b`，本分支基线仍是 `9a1b4e8e`，动手前先变基。

- **Batch 1 已在 `main`**（`5dd6ae43c` 到 `28be18a0b`，含另一会话追加的 `86cc71de1` 单位切换精确换算）。它也改了 `order-intent.ts`：持仓 TP/SL 执行限价的 tick 校验在 `buildPositionTpSlOrder`，本分支的 A-04 改在 `hasSamePositionTpSlOrder`，两处不重叠，变基后都要保留。
- **预演冲突**（`git merge-tree --write-tree main fix/a-audit-p1`）：只有 `CHANGELOG.md` 与 `order-intent.test.ts` 两处内容冲突，都是两边各自追加，并列保留即可；`order-reconciliation.tsx`、`order-reconciliation.test.tsx`、`docs/trading-notifications.md` 与各语言目录自动合并。
- **C 路的 `9062056c3`（较新的订单状态不被迟到的旧回复覆盖）** 改了 `order-reconciliation.tsx`、`use-pending-order-store.ts` 和 `packages/hl-react/src/registries/historical-orders.ts`。它动的是下单提交的子单状态合并，本分支动的是同一文件里的改单与撤单对账，文本上能自动合并，但没有人核对过语义：变基后先读它在 `order-reconciliation.tsx` 里的改动，确认 R3-M01、R3-M02 的修法不绕过它的「新状态优先」规则，再跑 `order-reconciliation.test.tsx` 与 `pending-order-store.test.ts`。
- 变基后必跑：本记录「验证与限制」里的 20 个文件清单，加 `pending-order-store.test.ts`、`order-size.test.ts`；`pnpm --filter @sairn/terminal typecheck`；`pnpm memory:check`（主检出有图表库，可直接跑；工作树里缺 `apps/terminal/public/charting_library/charting_library.js` 时该命令会因旧记录的路径检查报 ENOENT，与本任务无关）。
- 对抗评审沿用 Codex CLI 只读沙盒，调用时要关掉标准输入（`< /dev/null`），否则会一直等输入。

## 收口：四项修复（2026-12-01 夜）

同步记录，按上一节的边界执行，没有任务标识。

- **基线。** `fix/a-audit-p1` 变基到本地 `main` `27b92299b`，只有预告的两处冲突（`CHANGELOG.md`、`order-intent.test.ts`），都并列保留两边。变基后三个修复提交是 `f75ca3bfd`、`7cf72a8a6`、`7399a6096`（变基前为 `2ffcf7256`、`152a8cfbf`、`338a70546`）。
- **与 C 路 `9062056c3` 的语义核对。** 它在 `order-reconciliation.tsx` 里只把 `statusTimestamp` 传进下单子单的 `resolve`（`orderUpdates` 推送与 `orderStatus` 轮询两处）；本批改的是同文件里读 `openOrders` 快照的改单与撤单对账，不调用 `resolve`，也不碰 `use-pending-order-store.ts`，两者没有共用状态。
- **R3-M01。** 带回执 OID 的改单在确认窗口内（`awaiting`）既不下「已不在」也不下「订单已变化」的结论；窗口到期后的缺行结论要一张在 `monotonicUnconfirmedAt` 之后收到的快照。没有回执 OID 的改单（含 `waitingForFill` / `waitingForTrigger` 回执）行为不变，原有的即时「订单已变化」用例原样通过。
- **R3-M02。** 新增 `getModificationTrackedOid`（`receiptOid ?? oid`）；`confirmOrderCancellation`、`completeCancellation` 和对账的跳过条件只认它，`modificationTargetsOid` 与两处认领互斥不动。
- **R3-M03。** `filled` 回执的 `totalSz` 小于请求量时结算为 `status: partial`、`totalCount: 1`，`execution` 保留回执的实际数量、均价与 OID，通知显示既有的「Modify order · Partially filled」，没有新增文案。改单通知带标题，现有渲染不为带标题的通知输出「已成交 / 请求」数量行，所以实际数量保留在队列项里而不在文字里；要显示数量得改 `order-notification-copy.ts` 的渲染条件，留给运营方决定。交易所对各可改单型是否会返回数量小于请求的 `filled` 回执，没有运行证据。
- **R3-T01。** `reconcileTwapOrderAssetReservation` 增加 `confirmActive`，在资产锁内、写占位前调用；对账 effect 把算出的历史与新鲜活动列表候选写进模块级的 `mountedTwapEvidence`（第一版是宿主内的 ref，评审第 1 轮后改为模块级，见下），按账户、网络与 ID 重读。重读到终态时在同一把锁里清掉 `active-twap:<id>` 与待确认占位，并按终态结算；读不到本账户证据时不写、稍后重试。占位存储结构未动。
- **R3-Q01。** `tracked-twap-hook.test.tsx` 在拦截第一次 `active-twap:99` 写入时断言存储里的待确认记录已有 `twapId=99`。
- **未动。** R3-T02 / T-05、T-02 残余、T-03 两条残余、T-04、T-06 跨页清理、T-08、T-10、改单回包信封校验仍是 `[TECH_DEBT]`；A-08 仍是 BLOCKED。

### 验证

- 先红后绿：新增 8 条用例（R3-M01 四条、R3-M02 两条、R3-M03 一条、R3-T01 一条）在改业务代码前全部失败，改后通过；另加一条不依赖修复的 R3-T01 正向用例和 R3-Q01 的断言。没有 `.skip`，没有改动或删除原有断言。
- `vitest run` 精准清单最后一次 36 个文件 992 条通过（提交 `51906c6c3`；第一个修复提交 `6e2696b7a` 时是 989 条）（引用被改模块的全部测试文件，加 `pending-order-store`、`order-size`、`order-intent`、`order-history`、`order-submission-wiring`、`decimal-display-contract`）。
- `tsc --noEmit`（terminal）：只剩工作树缺授权图表库导致的错误，没有其他错误。改动文件 `biome check` 通过。
- 未跑：全量 Vitest、构建、浏览器套件、真实交易。

### 对抗评审与熔断

Codex CLI 0.172.0，只读沙盒，每轮全新会话；输入只有提交范围、四项的规格和冻结清单，本节在评审期间不在工作树里。两轮都只做静态阅读，没有运行测试。

- **第 1 轮（`6e2696b7a`）：FAIL。** R3-M01、R3-M02、R3-M03 成立。R3-T01 报两条 P1：先收到终态、等锁期间又到同秒冲突终态时仍按首帧结算（T01-1）；等锁期间宿主卸载重挂，旧回调读旧宿主的 ref（T01-2）。另有一条 P2：R3-M02 的集成用例分不出通知条件是否修对（M02-1）。
- **返工第 1 轮（`51906c6c3`）。** 先终态的路径也在锁内重读，结论未知时不结算；证据改为模块级 `mountedTwapEvidence`，宿主卸载时清空；补一条同时撤 `41` 与 `99` 的用例，把 `completeCancellation` 的条件改回双 OID 时该用例失败（已做变异核对后还原）。新增的两条 R3-T01 用例改前失败、改后通过。
- **第 2 轮（`6e2696b7a` + `51906c6c3`）：FAIL，熔断。** 三项改单修复仍判成立。R3-T01 剩两条：
  - **R3-T01-A（评审定 P0，属实，未修）。** 先终态的路径在锁内重读之前，已经用另一把锁释放了 `active-twap:<id>`（`coordinateTwapReconciliation` 里先调用的 `releaseActiveTwapOrderAssetReservation`）。等锁期间出现同秒冲突终态时，记录保留为确认中，但活动占位已被删除。要修就得把「重读、释放活动占位、释放待确认占位」放进同一把锁；现有用例「releases the active reservation of a bound TWAP that ended」断言了那次单独的调用，合并后要么改这条断言，要么保留一次多余的调用，两者都需要运营方决定。实际影响的说明：触发条件是同一个 TWAP 在同一秒出现两种不同的终态，两条证据都表示它已结束；变基前的代码在同样输入下也会删除活动占位，并且还会按首帧报结果。
  - **R3-T01-B（评审定 P1，有分歧，未修）。** 订阅已收到终态、React effect 还没执行时放锁，锁内读到的仍是上一帧。上一节的边界指定的机制就是宿主引用（`twapHistoryRef` 同样在 effect 里更新），按该机制这是预期的时序边界；要消除它得绕过 React 直接读订阅存储，`@sairn/hl-react` 目前没有这样的读取入口，属于新增接口。
- 按运营方规则（自动返工最多两轮，遇分歧立刻停）在第 2 轮评审后停下，没有做第 2 轮返工，R3-T01-A 与 R3-T01-B 等裁定。分支仍只有本地提交，未推送、未开 PR、未合入 `main`。

## 裁定后的最后一次返工（2026-12-02）

同步记录，没有任务标识。运营方对上一节三项的裁定：

- **R3-M03：维持现状。** 「Modify order · Partially filled」已够用，不改 `order-notification-copy.ts`。
- **R3-T01-A：单锁方案，允许改旧断言。** `coordinateTwapReconciliation` 不再先单独调用 `releaseActiveTwapOrderAssetReservation`；`reconcileTwapOrderAssetReservation` 新增 `endedTwapId`，取得资产锁并重读证据确认终态之后，才在这同一把锁里释放 `active-twap:<id>` 与待确认占位。重读结论未知时两种占位都不动。用例「releases the active reservation of a bound TWAP that ended」由断言那次单独调用改为先建立 `active-twap:42` 占位、再断言它被释放（这是运营方批准的唯一一处原有断言改动）；新增用例「keeps the active reservation when the ending it started from is contradicted while it waits for the asset lock (R3-T01-A)」，在旧实现上失败、改后通过。TWAP 终止确认路径（`confirmTwapCancellation`）仍用 `releaseActiveTwapOrderAssetReservation`，未动。
- **R3-T01-B：冻结为 `[TECH_DEBT]`。** 订阅已收到终态、React effect 尚未执行时放锁，锁内读到的仍是上一帧。本轮不改 `@sairn/hl-react`；消除它需要一个绕过 React 的订阅读取入口。已写入 `docs/trading-notifications.md` 的已知边界。

### 验证

- `vitest run`：受影响精准清单 31 个文件 846 条加 `order-asset-lock.test.ts` 11 条，全部通过，0 失败、0 跳过（`twap-reconciliation.test.tsx` 67 条）。
- `tsc --noEmit`（terminal）：只剩工作树缺授权图表库导致的错误。改动文件 `biome check` 通过。
- 未跑：全量 Vitest、构建、浏览器套件、真实交易。

### 最后一次复核

Codex CLI 0.172.0，只读沙盒，全新会话，只复核提交 `b2355116a`；输入写明 R3-T01-B 已由运营方冻结为 `[TECH_DEBT]`，本节在复核期间不在工作树里。静态阅读，没有运行测试。

- **结论：PASS。** R3-T01-A 已修复，没有新的 P0 / P1。复核方指出：冲突终态下「待确认资产占位保留」这一点由代码静态核实，新增用例直接断言的是活动占位与待确认提交记录。
- 之后按运营方指示变基到本地 `main` 并快进合入，合入后的提交号见 `git log`，不在此预写。
