<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-c-audit-p0-p1-fixes",
  "date": "2026-12-01",
  "title": "C 路审计修复：P0 与四项 P1 分两批本地提交",
  "kind": "task",
  "status": "recorded",
  "topics": ["hyperliquid-api", "account-funding", "market-recovery", "order-entry"],
  "summary": "按 C 路交叉复核定稿修复 C-01（P0，现货兑换签出超滑点价格）与 C-02、C-03、C-05、C-06（P1）。两批各自从 origin/main 9a1b4e8e 切分支、先红后绿、只跑受影响的 typecheck 与单测，再由 Codex gpt-6.2-astra 只读对抗评审。六项 P2 冻结；C-12（AQAv1 折扣）因 SDK 0.33.3 与官方文档都没有可判定 AQAv1 的市场字段而标 BLOCKED。全部只在本地，未推送、未开 PR。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": ["551edbae", "e1065737", "9062056c3", "61428b319", "7e0b66111", "5a413c8a2", "b10a8dd54", "d46e8b1ff"],
  "sources": [
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "docs/trading-notifications.md" },
    { "path": "docs/trading-toolbar-redesign.md" },
    { "path": "docs/market-funding-history.md" },
    { "path": "docs/leaderboard-vaults-staking-redesign-notes.md" },
    { "path": "docs/adr/0050-websocket-recovery-on-resume.md" },
    { "path": "docs/runtime-guardrails.md" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/aligned-quote-assets" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/hip-3-deployer-actions" }
  ],
  "supersedes": []
}
-->
# C 路审计修复：P0 与四项 P1 分两批本地提交

## 背景与范围

同步记录，2026-12-01，没有任务标识。依据是 C 路协议审计的交叉复核定稿（该定稿在发起本任务时只存在于主检出的未跟踪文件 `docs/work-memory/sessions/2026-12-01-hyperliquid-c-cross-review.md`，不在这两个分支里）。运营方要求：六项 P2 本轮冻结；P0 单独一个分支；P1 另一个分支，只做无外部依赖的项；AQAv1 折扣若拿不到权威市场标记就标 BLOCKED；每项先写失败的测试再改实现；只跑受影响的 typecheck 与精准单测；本地提交后用外部 CLI 做材料隔离的只读对抗评审，P0/P1 最多自动返工两轮；严禁推送、开 PR、合并 `main`。

两批都从 `origin/main` `9a1b4e8e` 切出，各在独立工作树（`.claude/worktrees/c-audit-p0`、`.claude/worktrees/c-audit-p1`）。授权图表库从主检出复制到两个工作树的被忽略目录，仅供 typecheck。

## 结论与依据

### Batch 1：`fix/c-audit-p0`（C-01）

- 实现：`buildSwapQuote` 新增必填 `assetId`，在报价阶段用 `formatLimitPriceForOrder` 把 1% 保护价向用户一侧量化（买向下、卖向上），得不到正的合法价格时不给报价；深度模拟、最大扣款与签名载荷共用这个价格，弹窗的 `expectedOrder.p` 直接取 `quote.limitPrice`。执行守卫在原有核对之后再按签名载荷计算最大扣款（买 `p × s`，卖 `s`），超过报价的最大扣款报 `quote-changed`，超过余额报 `balance-changed`。
- 先红后绿：`spot-swap-signed-slippage-bound.test.ts`（审计买例签 `0.00051`、最大扣款 `51`，卖例 `0.0005049` 向上到 `0.00051`，无合法价格无报价，超最大扣款、超余额与卖单超量被拒，合法部分成交放行）和 `spot-swap-modal.test.tsx` 新增用例（`24.95 × 1.01 = 25.1995` 以前签成 `25.2`，现在签 `25.199` 并通过守卫），在旧实现上 6 项失败。`swap.test.ts` 的既有用例补了 `assetId`，其中一条断言的期望值随修复由未量化的 `339.6226` 改为 `339.62`。
- 校验：上述文件加 `spot-swap-execution-guard`、`order-submission-wiring`、`decimal-display-contract`、`action-progress-label-contract` 共 82 项通过；`pnpm --filter @sairn/terminal typecheck` 通过；改动文件 Biome 通过。
- 评审：Codex `gpt-6.2-astra`，推理强度 `low`，只读。结论无 P0/P1，8.5 分。P2「现货报价入口接受永续资产 ID」在正常界面不可达，按运营方范围约束未改，留作后续；P3「CHANGELOG 把买单公式泛化到卖单」已改正（`e1065737`）。

### Batch 2：`fix/c-audit-p1`（C-03、C-05、C-02、C-06）

- C-03：`resolve` 接收并持久化 `statusTimestamp`；协议终态不再被改回 `open` / `triggered`（含无时间戳的旧记录），双方都有时间戳时较早的被忽略，同一毫秒按 `shouldReplaceHistoricalOrder` 的阶段排序，阶段未知的状态按到达顺序。`hl-react` 的历史订单注册表新增 `hasHistoricalOrderStatusPhase`。
- C-05：`createInfoWeightPacer` 的 `acquire` 在放行的同一步预留权重，`record` 结算最早的开放预留，`record(0)` 释放；`requestPaced*` 在放行后发现已取消时释放预留、不发请求。市场资金费图（每页预留 45）与普通账本列表（每页 20）接入 `getHistoryWalkPacer`，每次重试都重新入预算，无 `Retry-After` 的 429 等 60 秒。`funding-history-pacing.test.ts` 原先允许并发越过预算一页的断言收紧为不超过预算。
- C-02：新增 `components/funds-action/funds-action-ledger.ts`：`fetchFundsActionLedger` 沿包含式游标每页 500 条翻页、按时间 + 哈希 + delta 去重、不发 `endTime`（每页终点是交易所时钟）、最多 20 页，截断或坏页失败；每页经历史节流器。签前基线、签后对账、Verify again 与恢复宿主（`useFundsActionLedger`，5 秒刷新，同一查询不并发）都用它。签前读取失败不提交；签后读取失败保留标记。
- C-06：新增 `internal/websocket/connection-open-budget.ts`，每页一份 60 秒 24 次的预算（两个网络合计，沿用连接池原有的全局语义）。连接池改用注入的预算，行为不变；共享 socket 把 URL 工厂交给 `@nktkas/rews`（SDK 类型只写 `string | URL`，运行时原样传给 rews，rews 在每次建 socket 前 await 工厂），初连、自动重连与显式重连都在这里等预算。有余量时立即建连；没有余量时等待下一个空位，等待期间连接池直接失败，以免抢走空位。
- 先红后绿：`pending-order-store.test.ts` 与 `order-reconciliation.test.tsx` 的 `close-all-reconciliation-ignores-late-older-rest-state`（旧实现 5 项失败）、`history-page-reads-share-rest-budget.test.ts`（4 项失败）、`vault-reconciliation-paginates-ledger.test.ts` 与 `pool-and-shared-reconnect-share-rolling-open-budget.test.ts`（模块不存在）。既有测试只补了新增参数或 mock 的接线（`market-funding-history-fetch` 传入空节流器、恢复宿主测试 mock 新 hook 并沿用原记录结构、Vault 控制器测试每例清空节流器），没有删除断言。
- 校验：受影响文件与 AGENTS 的 WebSocket 恢复组共 31 个文件 446 项通过，另有资金费、账本、Vault、订单对账等 30 余个文件分批通过；`pnpm typecheck`（hl-react、ui、terminal）通过；改动文件 Biome 通过。
- 评审第 1 轮（Codex `gpt-6.2-astra`，`low`，只读）：6.5 分，3 项 P1。R1 升级前的旧 Vault 标记只有单页基线，完整分页后第 501 条历史记录可被当成本次转账；R2 同状态的新回报没有推进时间戳，之后更旧的不同状态仍可覆盖；R3 按 FIFO 结算会释放别的请求的预留。另有 P2：R4 同一标记可能多次分页在途、R5 取消检查后还有一次异步让出、R6 已关闭 transport 的 URL 工厂仍会占用一个槽位、R7 去重键对 delta 字段顺序敏感。
- 返工（`ca143cc2`）：完整分页得到的基线带 `paginated: true`，Vault 对账只接受这种基线，旧标记保留锁、手动两步清除；同状态更晚的回报只推进并持久化时间戳；节流器新增 `reserve()` 句柄（检查与入账同步完成，只能由该请求结算或释放），`acquire` / `record` 恢复原语义，测试替身没有 `reserve` 时回退；取消检查与发出请求放在同一同步续体；去重键改为键排序的稳定序列化。先补的 8 个用例在返工前全部失败。之后 20 个文件 470 项通过，terminal typecheck 通过。
- 评审第 2 轮：无 P0/P1，8.5 分。剩余 RR-01（取消测试没钉住检查后的微任务间隙，P2）、RR-02（过窗结算后缺余额断言，P3）、RR-03（替身回退分支在取消后仍会发请求，P3）。R4、R6 未改。

### 阻塞项

- C-12（AQAv1 手续费折扣）：SDK 0.33.3 的 `spotMeta` 代币字段只有 `isCanonical`、`evmContract`、`fullName`、`deployerTradingFeeShare` 等，没有标出 aligned quote asset；官方 Aligned quote assets 页只写资格条件，HIP-3 deployer actions 页注明 “there are currently no aligned quote assets on mainnet”。没有权威标记，不在前端硬编码，标 BLOCKED。

## 验证与限制

- 没有跑全量 Vitest、生产构建或浏览器套件；没有访问真实交易所、钱包或云接口。C-06 的服务端拒绝形式、C-05 的实际 429 与出口 IP 总流量都未实测。
- 关闭共享 transport 时仍在等待预算的工厂稍后会占用一个槽位（偏保守）。离线时的等待不取消：等待中的 socket 在预算空出后照常尝试，失败后按 SDK 重试规则再进入预算。

## 后续与替代关系

- P2 冻结项（C-04、C-07 至 C-11）与评审遗留的 SWAP-01、R4、R6、RR-01 至 RR-03 留给后续批次。
- 两个分支都只在本地，推送、开 PR 与合并等运营方决定。

## 更正（2026-12-22）

本记录原来引用的是变基前的本机提交，GitHub 上没有它们，新克隆里 `pnpm memory:check` 会失败。元数据的 `commits` 已换成 `main` 上标题相同的提交；正文保留原哈希，对应关系：`a8a06b51` → `9062056c3`、`11d941ed` → `61428b319`、`8ee93aee` → `7e0b66111`、`b2f31ca6` → `5a413c8a2`、`7237b366` → `b10a8dd54`、`ca143cc2` → `d46e8b1ff`。其中 `7237b366` 与 `main` 上的提交改动内容不完全相同，正文里针对它的验证结果只对原提交成立。
