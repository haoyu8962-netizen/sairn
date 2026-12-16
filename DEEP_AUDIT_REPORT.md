# Sairn 生产级全库深度代码审计报告

| 项目 | 内容 |
| --- | --- |
| 审计日期 | 2026-11-29 |
| 审计对象 | `origin/main` `5da0eb3cf59f86491144a108ee4c4d20c775b9a1`（PR #33 合并提交），在独立工作树中只读审计 |
| 线上版本 | 最新发布标签 `cloudfront-2026-11-15-p42`（`ebb8dbe9`），比本次审计对象早；逐条注明了是否已在线上 |
| 范围 | `apps/terminal`（约 13.7 万行非测试 TS/TSX）、`packages/hl-react`、`packages/ui`、`deploy/`、`scripts/`、`.github/workflows/`；`apps/website` 只抽查了安全面 |
| 方法 | 4 个独立只读审计代理按维度追踪完整调用链（入口 → hook/服务 → hl-react/SDK/服务端 → 外部依赖），再由对抗式复核代理逐条尝试证伪并修订修复方案；主会话对涉及下单可用性、金额与门禁的条目逐条对照源码复核，并查阅了 Hyperliquid 官方限流文档 |
| 去重基线 | 2026-11-12 全局缺陷审查及三波修复、2026-11-19 Codex 多模型审查与 23 条修复分支、2026-11-21 至 11-28 的后续记录。已修复的旧问题经现行代码复核后不再重复报告；已登记的待决项单列在第 3 节 |
| 本次改动 | 只新增本报告，没有修改任何业务代码 |

> **公开版说明（2026-12-16）**：本仓库是公开的，按运营方的决定，这份报告删去触发步骤后才并入。共删改 5 处，原位都标了「〔公开版删去〕」：P2-02 的触发复现路径与复核说明里的一句、P2-03 的触发复现路径、第 3.2 节两条尚未验证的线索。其余正文与 2026-11-29 的原文相同，没有按后来的代码更新：文中的「线上」指当时的 p42，行号只对 `5da0eb3c` 有效。第 4 节 Batch 1 的七项修复已并入 `main`，见 [Batch 1 修复记录](docs/work-memory/sessions/2026-11-29-deep-audit-batch-1.md)；部分 Batch 2 与 Batch 3 条目的后续见 [2026-12-01 的并行处理记录](docs/work-memory/sessions/2026-12-01-codex-quota-lanes.md)。

> 证据边界：结论全部来自读代码、读依赖源码、只读 `node -e` 计算与官方文档。没有运行测试、构建或浏览器，也没有用真实钱包、真机或线上 AWS 复现。性能数字是桌面上的只读微基准，不代表手机实测。修复 diff 基于 `5da0eb3c`；部分 hunk 头以函数名定位，需要按上下文落地，落地后再跑第 4 节列出的测试。补丁里的缩进为便于展示统一写成两个空格，提交时 lefthook 的 Biome（`biome check --write`）会恢复成仓库的 tab 缩进。报告引用的文件在审计结束时的 `origin/main`（`871a9911`）上都没有变化，行号仍然有效。

---

## 1. Executive Summary

### 1.1 健康度评分：7.5 / 10

| 维度 | 评分 | 新发现 | 结论 |
| --- | --- | --- | --- |
| 业务闭环与边界条件 | 8.5 | 2（均 P2） | 下单、平仓、反手、TP/SL、撤单、改单、TWAP 终止、提现、发送、兑换的状态机各分支都有出口；结果不明的分支统一保留占位并对账，不会误报。2026-11-12 的 P1-1、P2-9、P2-11 复核为已修复 |
| 安全、鉴权与数据隔离 | 8.5 | 2（均 P2） | 精确 owner 校验、签名后恢复签名地址、Agent 密钥按网络与 owner 分键、扫码导入校验、CSP 强制脚本哈希与 `frame-ancestors 'none'`、客户端 IP 头只由适配层写入，都核对过。没有发现可利用的越权或签名绕过 |
| 性能瓶颈与系统稳定性 | 7.0 | 6（1 P1、5 P2） | WebSocket 层的上限、退避、单调时钟判过期都很扎实。主要风险是 **REST 权重预算没有全局治理**：多条历史翻页与轮询不经节流器，会挤占下单和撤单的同一 IP 配额 |
| 架构债务与测试盲区 | 7.0 | 6（均 P2） | 821 个终端 Vitest 文件在 CI 全量运行，抽查的高风险模块都有直接测试。扣分来自 CI 盲区（浏览器规格与发布门禁测试从不运行）、按文件判定的契约漏洞，以及平行实现开始漂移 |

总分取四个维度的均值并略向下取整（7.75 → 7.5），原因有两点：一是 REST 配额问题跨越多个维度、而且已在线上；二是本次覆盖范围有限（见第 5 节），未覆盖区域的风险没有计入。

**统计**：新发现 16 条，其中 **P0 0 条、P1 1 条、P2 15 条**。对抗复核结论为成立 9 条、部分成立 7 条（严重度均未变，但触发条件或修复方案有修订），完全推翻 0 条。

### 1.2 最致命的 Top 5 隐患

| # | 隐患 | 级别 | 线上 | 为什么排在前面 |
| --- | --- | --- | --- | --- |
| 1 | **资金费历史与资金费 CSV 导出不节流，可在约一分钟内耗尽同一 IP 的 REST 配额，使下单、撤单与执行前法律复核收到 429**（P1-01） | P1 | 是 | 触发门槛低：在交易页导出一次资金费 CSV 就可能触发。行情剧烈时用户约一分钟内无法止损或撤单。修复只动读取路径，成本低 |
| 2 | **公开的 CSP 报告函数 URL 没有预留并发，与主 API Lambda 共用账户并发池；`/api/*` 也没有 WAF**（P2-02，叠加已登记的 WAF 待决项） | P2 | 是 | 单点可用性风险：`/api/geo` 一旦被限流，终端按设计对全站交易与资金动作失败关闭。CloudFront 上的 WAF 覆盖不到这个函数 URL |
| 3 | **WebSocket 连接数：每个标签页最多 5 条（1 条共享加订单簿连接池 4 条），官方上限是每 IP 10 条；终端不识别「Cannot open more than」拒绝原因**（已登记待决，2026-11-12 P2-21） | 待决 | 是 | 两个标签页或同一 NAT 下的两台设备就能用满上限，之后新连接被拒，表现为行情与订单簿长时间无数据。`packages/hl-react/src/subscriptions/l2-book-transport-pool.ts:40` 仍为 `MAX_CONNECTIONS = 4` |
| 4 | **`FundsActionRecoveryHost` 在所有路由每 5 秒轮询账本或质押历史，弹层关闭时也不停**（P2-01） | P2 | 是 | 单个可见标签页就占 IP 配额约 20%，与第 1 条叠加时更容易触发 429。修复只需把查询绑定到弹层是否打开 |
| 5 | **CI 盲区：桌面网格、交易面板几何等 5 个浏览器规格，以及发布门禁脚本自己的测试，从不在 CI 运行；只改图表库拉取脚本的 PR 不触发任何测试工作流**（P2-07、P2-08） | P2 | — | `main` 没有必选检查（`docs/agent-handbook.md:19`），AGENTS.md 布局契约与发布门禁的回归在 PR 上没有兜底 |

---

## 2. 分级问题清单

编号规则：`P1-xx`、`P2-xx` 是本报告的编号；括号里是审计代理的原始编号（D1 业务闭环、D2 安全、D3 性能、D4 架构与测试），便于回查。

### 2.1 P0 线上必炸

**本次没有发现 P0。** 四个维度都把主链路读到了 SDK 边界，没有找到「现实使用下必然发生」的错单、错金额、错收款方、错签名人、资金丢失、白屏或可利用的安全漏洞。这与 2026-11-12 全局审查的结论一致，也说明之后几轮修复没有引入新的 P0。但这个结论只对第 5 节列出的覆盖范围有效。

### 2.2 P1 逻辑或安全隐患

#### P1-01（D3-01）资金费历史翻页与资金费 CSV 导出不经权重节流，可耗尽同一 IP 的 REST 配额，使下单、撤单与执行前法律复核收到 429

- **复核**：成立，维持 P1（主会话二次核实）｜**线上**：p42 上页面与导出两条路径都存在；手机方向筛选补拉在 p42 之后才合入
- **位置**：
  - `apps/terminal/src/hooks/trade/use-history-csv-export.ts:105-130` — 资金费 CSV 导出：从 epoch 翻页、无节流、429 回退 10 s，是最容易触发的路径
  - `apps/terminal/src/components/trade/positions/funding-tab.tsx:66` — 交易页桌面资金费页签的导出入口
  - `apps/terminal/src/hooks/trade/use-funding-history.ts:46-96` — 30 天窗口逐页 userFunding，无节流；staleTime 30 s
  - `apps/terminal/src/components/trade/mobile/mobile-funding-tab.tsx:100-101` — 手机方向筛选开启即补拉
  - `apps/terminal/src/components/funding-history/funding-history-page.tsx:54` — 资金费历史页启用同一查询
  - `apps/terminal/src/lib/trade/history-pagination.ts:109-128` — 页级重试：只在 429 之后等待，不预先节流
  - `apps/terminal/src/lib/query-retry.ts:3` — RATE_LIMIT_FALLBACK_MS = 10_000
  - `apps/terminal/src/lib/trade/info-weight-pacer.ts:3-78` — 已有的权重模型与滑动窗口节流器
  - `apps/terminal/src/lib/trade/user-fills.ts:17-134` — 只有 TWAP 导出接入了共享节流器
  - `packages/hl-react/src/clients.ts:54-71` — 浏览器直连 HttpTransport，交易与 Info 同一 IP
  - `packages/hl-react/src/internal/exchange/legal-execution.ts:58-66` — 执行路径上的 legalCheck 复核同样走 REST
- **问题机制**：Hyperliquid 按 IP 统计 REST 权重，每分钟 1,200。交易所动作（下单、撤单，权重从 1 起）与 Info 请求共用这一额度；`userFunding` 的基础权重是 20，每返回 20 条再加 1，所以一页 500 条是 45（官方《Rate limits and user limits》，2026-11-29 经 hyperliquid-docs 复核）。`fetchFundingHistoryWindow`（资金费历史页、手机方向筛选）和 `useFundingHistoryCsvExport` 都用 `fetchTimeRangeHistory` 背靠背翻页，页与页之间只等上一页返回，不经过任何节流器。`fetchHistoryPageWithRetry` 只在收到 429 之后才等待，按 Retry-After 或 10 秒回退，每页最多重试 3 次。导出的 `startTime` 默认是 0，也就是从 epoch 开始翻，只受 `DEFAULT_MAX_PAGES = 200` 约束，最坏约 9,000 权重。仓库里已经有 `createInfoWeightPacer`，但只有 TWAP 导出在用（预算为配额的 3/5）。浏览器直连 `api.hyperliquid.xyz`，所以下单、撤单和 `useExchange` 执行路径上的 `legalCheck` 复核，与这些读取共用同一 IP 的配额。
- **触发复现路径**：
  1. 最容易触发（复核更正）：已连接账户在交易页桌面的「Funding」页签点 `Export CSV`。导出从 epoch 起连续翻页，约 27 页（约 13,300 条资金费记录，相当于约 18.5「持仓·月」，例如 3 个仓位各持有 6 个月）就会用满整分钟的配额；在同一分钟内下单、撤单或平仓，就会收到 429。
  2. 持有约 18 个以上仓位满 30 天的账户点 `View all` 进入 `/fundingHistory/<address>`；页面的 `staleTime` 只有 30 秒，且 `refetchOnReconnect: true`，30 秒后回到页面或网络恢复时，会把 30 天窗口从头再翻一遍。
  3. 仅 main：手机资金费页签把方向筛选切到 Long 或 Short。
  4. 多标签页、同一 NAT 下的多台设备会叠加放大。
- **影响**：约一分钟内（服务端给出 Retry-After、导出继续进行时可达数分钟），同一 IP 的下单、撤单、平仓都会失败。执行前的法律复核被归类为 `rate_limited`，按失败关闭拒绝签名；`userRole`、余额快照等 REST 读取也会失败。所有失败都是失败关闭，不会下错单，但行情剧烈时用户可能无法止损或撤单。
- **复核与核实**：主会话读了 `apps/terminal/src/hooks/trade/use-funding-history.ts:46-96`、`apps/terminal/src/hooks/trade/use-history-csv-export.ts:105-130`、`apps/terminal/src/lib/trade/history-pagination.ts`、`apps/terminal/src/lib/trade/info-weight-pacer.ts`，用 grep 确认 `createInfoWeightPacer` 只有 `user-fills.ts` 一个使用方，并在官方文档确认权重规则与「交易所动作计入同一 IP 配额」。复核还发现，账本导出（`apps/terminal/src/lib/trade/account-ledger.ts:241`）和成交导出同样没有接入节流器，建议同批处理。
- **修复方案**（复核修订版：新建按网络共享的历史翻页节流器，资金费页面与导出接入，TWAP 迁入同一预算）：

```diff
--- a/apps/terminal/src/lib/trade/info-weight-pacer.ts
+++ b/apps/terminal/src/lib/trade/info-weight-pacer.ts
@@ export interface InfoWeightPacer {
-  acquire: (signal: AbortSignal) => Promise<void>;
+  /** Resolves once another request of `reserveWeight` (the pacer's default when omitted) fits the window. */
+  acquire: (signal: AbortSignal, reserveWeight?: number) => Promise<void>;
@@
-  function getDelayMs(currentTime: number): number {
+  function getDelayMs(currentTime: number, reserve: number): number {
     while (recorded.length > 0 && (recorded[0]?.time ?? currentTime) + windowMs <= currentTime) recorded.shift();
-    let excess = recorded.reduce((sum, entry) => sum + entry.weight, 0) + reserveWeight - weightPerWindow;
+    let excess = recorded.reduce((sum, entry) => sum + entry.weight, 0) + reserve - weightPerWindow;
@@
-  async function acquire(signal: AbortSignal): Promise<void> {
-    for (let delayMs = getDelayMs(now()); delayMs > 0; delayMs = getDelayMs(now())) {
+  async function acquire(signal: AbortSignal, reserve = reserveWeight): Promise<void> {
+    for (let delayMs = getDelayMs(now(), reserve); delayMs > 0; delayMs = getDelayMs(now(), reserve)) {
--- /dev/null
+++ b/apps/terminal/src/lib/trade/history-walk-pacer.ts
+import type { Network } from "@/lib/network";
+import {
+  createInfoWeightPacer,
+  getItemWeightedInfoRequestWeight,
+  INFO_REST_WEIGHT_LIMIT_PER_MINUTE,
+  type InfoWeightPacer,
+  type InfoWeightPacerOptions,
+} from "@/lib/trade/info-weight-pacer";
+
+/** Share of the per-IP REST budget that every item-weighted history walk of one tab may spend per minute together. */
+export const HISTORY_WALK_WEIGHT_PER_MINUTE = (INFO_REST_WEIGHT_LIMIT_PER_MINUTE * 3) / 5;
+export const HISTORY_WALK_RATE_LIMIT_FALLBACK_MS = 60_000;
+const historyWalkPacers = new Map<Network, InfoWeightPacer>();
+
+export function createHistoryWalkPacer(options: Pick<InfoWeightPacerOptions, "now" | "wait"> = {}): InfoWeightPacer {
+  return createInfoWeightPacer({
+    ...options,
+    reserveWeight: getItemWeightedInfoRequestWeight(500),
+    weightPerWindow: HISTORY_WALK_WEIGHT_PER_MINUTE,
+  });
+}
+
+export function getHistoryWalkPacer(network: Network): InfoWeightPacer {
+  const existing = historyWalkPacers.get(network);
+  if (existing) return existing;
+  const pacer = createHistoryWalkPacer();
+  historyWalkPacers.set(network, pacer);
+  return pacer;
+}
+
+export function clearHistoryWalkPacersForTests(): void {
+  historyWalkPacers.clear();
+}
+
+export async function requestPacedItemWeightedPage<T>(
+  pacer: InfoWeightPacer,
+  reserveItems: number,
+  request: (signal: AbortSignal) => Promise<T>,
+  signal: AbortSignal,
+): Promise<T> {
+  const reserve = getItemWeightedInfoRequestWeight(reserveItems);
+  await pacer.acquire(signal, reserve);
+  let weight = reserve;
+  try {
+    const page = await request(signal);
+    weight = getItemWeightedInfoRequestWeight(Array.isArray(page) ? page.length : 0);
+    return page;
+  } finally {
+    pacer.record(weight);
+  }
+}
--- a/apps/terminal/src/hooks/trade/use-funding-history.ts
+++ b/apps/terminal/src/hooks/trade/use-funding-history.ts
@@ export async function fetchFundingHistoryWindow(
   signal: AbortSignal,
+  pacer: InfoWeightPacer,
 ): Promise<UserFunding[]> {
@@
-      const response = await fetchHistoryPageWithRetry(
-        (requestSignal) => info.userFunding({ endTime: pageEndTime, startTime: pageStartTime, user }, requestSignal),
-        { signal: pageSignal },
-      );
+      const response = await fetchHistoryPageWithRetry(
+        (requestSignal) =>
+          requestPacedItemWeightedPage(
+            pacer,
+            500,
+            (pacedSignal) => info.userFunding({ endTime: pageEndTime, startTime: pageStartTime, user }, pacedSignal),
+            requestSignal,
+          ),
+        { rateLimitFallbackMs: HISTORY_WALK_RATE_LIMIT_FALLBACK_MS, signal: pageSignal },
+      );
@@ queryFn
-      const fundings = await fetchFundingHistoryWindow(info, address, startTime, endTime, signal);
+      const pacer = getHistoryWalkPacer(env === "Testnet" ? "testnet" : "mainnet");
+      const fundings = await fetchFundingHistoryWindow(info, address, startTime, endTime, signal, pacer);
 (refetchOnReconnect 保持 true)
--- a/apps/terminal/src/hooks/trade/use-history-csv-export.ts
+++ b/apps/terminal/src/hooks/trade/use-history-csv-export.ts
@@ useFundingHistoryCsvExport fetchPage
-            const response = await fetchHistoryPageWithRetry(
-              (requestSignal) => client.userFunding({ endTime: pageEndTime, startTime, user: address }, requestSignal),
-              { signal: pageSignal },
-            );
+            const response = await fetchHistoryPageWithRetry(
+              (requestSignal) =>
+                requestPacedItemWeightedPage(
+                  pacer,
+                  USER_FUNDING_API_PAGE_LIMIT,
+                  (pacedSignal) => client.userFunding({ endTime: pageEndTime, startTime, user: address }, pacedSignal),
+                  requestSignal,
+                ),
+              { rateLimitFallbackMs: HISTORY_WALK_RATE_LIMIT_FALLBACK_MS, signal: pageSignal },
+            );
 （`const pacer = getHistoryWalkPacer(getNetwork());` 放在 load 回调开头，与 getInfoClient() 用同一网络判断）
后续：TWAP 导出改用 `getHistoryWalkPacer` 并在 `requestPacedPage` 里 `pacer.acquire(signal, TWAP_SLICE_FILLS_EXPORT_RESERVE_WEIGHT)`，合计预算仍为 720，原有 TWAP 测试与 docs/twap-regression-tests.md 的数字不变；同一变更里更新 docs/trading-toolbar-redesign.md 资金费筛选段落，并补一条 work-memory 记录。
```

  > 复核对原方案做了几处修订：`acquire` 支持按单次请求传入预留权重，资金费一页预留 45、TWAP 一页预留 120，共用一个实例时不会超额放行；合计预算沿用已评审过的 3/5（720），TWAP 既有测试和 `docs/twap-regression-tests.md` 里的数字不用改；`refetchOnReconnect` 保持 `true`，否则手机筛选的衔接判定更常落到 Retry；网络由 hook 按 `env` 显式传入。修复后，大账户首屏加载可能延长到两分钟以上，期间保持安静的加载态（符合 mobile-data-presentation），并在 `docs/trading-toolbar-redesign.md` 记录。

- **测试用例设计**：

**审计设计**：

新建 `apps/terminal/src/lib/tests/funding-history-pacing.test.ts`：注入假时钟（`createInfoWeightPacer({ now, wait })`，或在 `getHistoryWalkPacer` 旁导出 `clearHistoryWalkPacersForTests` 与一个可注入的工厂）。用一个模拟的 `info.userFunding`：前 30 页各返回 500 条、时间严格升序，第 31 页返回 10 条。步骤：调用 `fetchFundingHistoryWindow(info, user, start, end, signal, pacer)`，推进假时钟直到完成。断言：(a) 任意 60 秒滑动窗口内记录的权重之和 ≤ 600；(b) 请求时间戳分布在多个窗口里（前约 13 页在 0 s，之后按窗口推进）；(c) 结果条数为 15,010 且降序。第二个用例并发跑页面窗口与导出两个 walker、共用同一个 pacer，断言合计仍 ≤ 600/分钟。第三个用例断言 `useFundingHistory` 的查询选项里 `refetchOnReconnect === false`（用 renderHook 加 QueryClient 读 `queryCache.find(...).options`）。必须抓住的变异：去掉 `pacer.acquire`，或把 `requestPacedHistoryPage` 换回直接调用 `info.userFunding`，(a) 断言必须失败。

**复核修正**：

提议的纯函数用例方向对：注入假时钟 pacer，任意 60 s 窗口权重 ≤ 预算，修复前所有页都在 t=0 发出，31 × 45 = 1,395 会失败。需要补几处。（1）模拟的 `info.userFunding` 必须按请求的 `startTime` 返回时间不早于它、严格升序的条目，并让每页首条与上一页末条同时间（包含式游标），否则 `fetchTimeRangeHistory` 会因 `newItems === 0` 提前结束，或抛出 `MalformedHistoryPageError`。（2）上限按修正后的 720 写断言，或改成断言 `HISTORY_WALK_WEIGHT_PER_MINUTE`。（3）删掉 `refetchOnReconnect === false` 那条用例。（4）补一个 hook 级用例，照 history-csv-twap.test.tsx 的写法：用 vitest 假定时器（setTimeout、performance）渲染 `useFundingHistoryCsvExport`，模拟 40 整页，断言 59 s 时已发页数 ≤ ⌊720/45⌋ 且还没下载，推进到 60 s 后继续发；另断言没有 Retry-After 的 429 在 59 s 内不重试、60 s 时才重试。（5）并发用例：页面窗口与导出共用一个 pacer，合计仍不超过预算，允许超出不多于一页的检查非预占误差（与 TWAP 文档已记录的限制一致）。变异检查：去掉 `pacer.acquire`、把导出的 fetchPage 换回直接调用 `client.userFunding`、把回退改回 10 s，各自都必须让对应用例变红。现有 funding-history.test.ts 调用 `fetchFundingHistoryWindow` 的 4 处要补 pacer 参数，并在 beforeEach 里调用 `clearHistoryWalkPacersForTests`。

### 2.3 P2 性能与架构债务（含低概率的逻辑与安全余量问题）

以下 15 条按「风险 × 落地收益」排序。

#### P2-01（D3-02）`FundsActionRecoveryHost` 在所有路由每 5 秒轮询账本或质押历史，弹层关闭时也不停

- **复核**：成立，P2（主会话已核对 `apps/terminal/src/components/funds-action/funds-action-recovery-host.tsx:40-62`）｜**线上**：p42 与 HEAD 相同，线上存在
- **位置**：
  - `apps/terminal/src/components/funds-action/funds-action-recovery-host.tsx:44-59` — 两个 5 s 轮询与 matchedHistory
  - `apps/terminal/src/components/funds-action/funds-action-recovery-host.tsx:126-140` — 历史只在 Review 弹层内用于一条提示
  - `apps/terminal/src/components/app-toaster.tsx:14` — 全局挂载
  - `apps/terminal/src/components/staking/use-staking-controller.ts:111-128` — 与宿主共用 delegatorHistory 查询键
  - `apps/terminal/src/components/vaults/use-vault-action-controller.ts:702-831` — 标记的写入与清除只发生在操作页
- **问题机制**：宿主由全局 `AppToaster` 挂载，所有路由都在。本地存在资金动作标记时（Vault 存取或质押的结果不明，或页面中途关闭），`userNonFundingLedgerUpdates` 与 `delegatorHistory` 两条 `useInfo` 都配置为 `retry: false, refetchInterval: 5_000`，没有其他门控条件。拉回来的历史只用于 Review 弹层里的一条匹配提示；提醒本身和「cannot be completed automatically」提示都不读它。标记没有 TTL，只能由对应页面核验或用户手动清除；`delegatorHistory` 不带时间参数，而且按条数加权。
- **触发复现路径**：在 Vault 或质押页发起动作，结果确认前关闭或刷新页面，留下标记；之后停留在任意路由（最常见的是交易页）。
- **影响**：每个可见标签页每分钟至少 12 × 20 = 240 权重，约占 IP 配额的 20%（隐藏标签页按 TanStack 默认不轮询）；质押历史长的账户更高。与 P1-01 叠加时更容易触发 429。在质押页上，它还会把共享查询键 `delegatorHistory` 的 30 秒刷新拉快到 5 秒。另外持续消耗手机流量和电量。不影响资金正确性。
- **修复方案**（复核修订版：查询只在 Review 弹层打开时启用）：

```diff
--- a/apps/terminal/src/components/funds-action/funds-action-recovery-host.tsx
+++ b/apps/terminal/src/components/funds-action/funds-action-recovery-host.tsx
@@
   const queryOwner = marker?.owner ?? zeroAddress;
+  const markerIdentity = marker ? `${marker.env}:${marker.owner.toLowerCase()}` : null;
+  const historyNeeded =
+    markerIdentity !== null &&
+    detailsIdentity === markerIdentity &&
+    Boolean(marker?.historyBaseline && marker?.stateBaseline);
   const vaultHistory = useInfo(
     "userNonFundingLedgerUpdates",
     { user: queryOwner, startTime: getFundsActionHistoryStartTime(marker?.startedAt ?? 0) },
-    { enabled: marker?.method === "vaultTransfer", retry: false, refetchInterval: 5_000 },
+    { enabled: historyNeeded && marker?.method === "vaultTransfer", retry: false, refetchInterval: 5_000 },
   );
   const stakingHistory = useInfo(
     "delegatorHistory",
     { user: queryOwner },
-    { enabled: Boolean(marker && marker.method !== "vaultTransfer"), retry: false, refetchInterval: 5_000 },
+    { enabled: historyNeeded && marker?.method !== "vaultTransfer", retry: false, refetchInterval: 5_000 },
   );
@@
   const confirmClear = confirmClearMarkerId === activeMarker.id;
-  const markerIdentity = `${activeMarker.env}:${activeMarker.owner.toLowerCase()}`;
-  const detailsOpen = detailsIdentity === markerIdentity;
+  const detailsOpen = detailsIdentity === markerIdentity;
 （setDetailsOpen 里使用的 markerIdentity 同上；可选：弹层打开时 refetchInterval 改为函数，匹配后返回 false）
```

- **测试用例设计**：

**审计设计**：

在现有 `apps/terminal/src/lib/tests/funds-action-recovery-host.test.tsx` 中，用 `vi.useFakeTimers()` 和模拟的 `info.userNonFundingLedgerUpdates` / `delegatorHistory` 计数。用例 1：写入一条带基线、历史已匹配的 vaultTransfer 标记，渲染宿主，推进 60 s，断言请求次数 ≤ 1（首查后停止）。用例 2：startedAt 为 1 小时前、历史未匹配，推进 10 分钟，断言请求次数 ≤ 6（120 s 间隔）。用例 3：缺 historyBaseline 的标记，断言 0 次请求，且提醒仍渲染。必须抓住的变异：把 refetchInterval 改回常量 5_000，用例 1 的计数变成 13、用例 2 变成 121，均失败。

**复核修正**：

提议的用例做法和现有测试的结构不符。funds-action-recovery-host.test.tsx:71-82 模拟了 `@/lib/hyperliquid` 的 `useInfo`，只记录 `{ method, params }`，不管 `enabled` 都返回数据，所以「推进 60 s、数请求次数」在这套 mock 下数不出来。改法：让 mock 同时记录第三个参数 `options`，再断言：（1）有带基线标记、弹层没打开时，最后一次 `userNonFundingLedgerUpdates` 调用的 `options.enabled === false`；（2）`openDetails()` 之后变成 `true`，匹配提示照常出现；（3）缺 `historyBaseline` 的标记即使打开弹层，`enabled` 仍为 `false`，缺基线提示照常渲染；（4）质押标记同样适用于 `delegatorHistory`。现有用例里的 `toContainEqual({ method, params })` 要改成 `expect.objectContaining`。变异检查：把 `enabled` 恢复成与弹层无关的条件，用例（1）必须失败；如果要验证真实轮询次数，另写一个用例，用真实 QueryClient 和 hl-react 的 `useInfo`，只模拟 transport，配合 vi 假定时器计数。

#### P2-02（D2-02）公开的 CSP 报告函数 URL 没有预留并发，与主 API Lambda 共用账户并发池

- **复核**：部分成立，P2｜**线上**：是（边缘配置与发布手册的现状）
- **位置**：
  - `deploy/cloudfront/functions/terminal-response.js:29-44` — report-uri 写进强制策略的响应头
  - `deploy/cloudfront/edge-config.json:2` — cspReportUri 是 AuthType=NONE 的函数 URL
  - `apps/terminal/src/edge/csp-report-lambda.ts:111-141` — 只有按实例的日志条数预算
  - `docs/adr/0007-csp-report-only-hardening.md:13` — 预留并发暂未设置
  - `docs/adr/0007-csp-report-only-hardening.md:28` — 后果一节的封顶描述与事实不符
  - `docs/adr/0007-csp-report-only-hardening.md:30` — put-function-concurrency 2 被账号并发下限拒绝
  - `deploy/cloudfront/README.md:88` — 4b 步现状：未设置预留并发
  - `deploy/cloudfront/README.md:78` — 第 4 步：主 API 没有预留并发
  - `docs/work-memory/sessions/2026-09-13-spa-shell-spike.md:349` — 已记录：实例外的限流取决于尚未设置的预留并发
  - `docs/work-memory/sessions/2026-11-12-global-defect-review.md:187` — 已记录：/api/* 是否加 WAF 待运营方决定
  - `deploy/cloudfront/distribution-config.mjs:327` — 分发没有 WAF
  - `apps/terminal/src/lib/geo/trading-region.ts:22-27` — geo 失败即失败关闭
- **问题机制**：CSP 报告接收器 `gatu-terminal-api-csp-report` 是 `AuthType=NONE` 的 Lambda 函数 URL。终端把它作为 `report-uri` 写进每个页面的 CSP 响应头，地址公开可读；它不经过 CloudFront，也挂不了 WAF。handler 只有按实例的日志条数预算（每分钟 120 条），超额时回 429，但每次调用仍然占用一个执行环境。ADR 0007 第 28 行写着「预留并发、正文上限与每分钟限额把成本封顶」，而同一文档第 13、30 行和发布手册第 88 行都记录预留并发因账号并发下限没有设置成功。两个函数在同一账户同一区域（ap-northeast-1），共用未预留的并发池，主 API 自己也没有预留并发。
- **触发复现路径**：〔公开版删去〕机制与处置方向见 [ADR 0007](docs/adr/0007-csp-report-only-hardening.md) 的 2026-11-29 更正。
- **影响**：攻击期间 `/api/geo`、`/api/referral-geo`、`/api/leaderboard` 与错误上报都可能被限流。geo 不可用时，`deriveTradingRegionVerdict` 让 `actionsBlocked` 为真，全站交易与资金动作按设计失败关闭。不会造成资金损失，但交易终端整体不可用。
- **复核与核实**：复核收窄了两点。一是这不是唯一的路径，另一条对应已登记的待决项「`/api/*` 是否加 WAF」〔公开版删去具体做法〕。接收器的独特之处在于，即使以后给 CloudFront 加了 WAF，它仍是一个绕开 WAF、直通同一并发池的入口。二是账户当前的并发配额没有用 AWS 核实。ADR 0007 第 28 行的描述与事实不符，属于确定的文档错误。
- **修复方案**（复核修订版；AWS 操作按 AGENTS.md 需要运营方逐项批准）：

先只改代码与文档，AWS 侧逐项征得运营方同意：
1. 申请提高 ap-northeast-1 的 Lambda 并发配额，然后执行 `aws lambda put-function-concurrency --function-name gatu-terminal-api-csp-report --reserved-concurrent-executions 2`。主 API 是否预留、预留多少，按实测峰值和 leaderboard 刷新时长决定，可以暂不设置。
2. 提额之前如果要临时止损：先把 edge-config.json 的 cspReportUri 置为空串，重新渲染并执行 functions --execute；再删除接收器的函数 URL 配置，或撤掉两条公开资源策略语句。只停发 report-uri 不算止损。
3. 第 1 步落地后，再加一个只读的并发检查（独立子命令，或者在 functions 发布前先只打印警告），并给 IAM 策略补上 lambda:GetFunctionConcurrency。不要在落地前让 functions 发布失败。
4. 文档：
```diff
--- a/docs/adr/0007-csp-report-only-hardening.md
+++ b/docs/adr/0007-csp-report-only-hardening.md
@@ -28 +28 @@
-- 接收器是公开端点，任何人都能写日志；预留并发、正文上限与每分钟限额把成本封顶。
+- 接收器是公开端点，任何人都能写日志；正文上限与每实例每分钟限额只限制写出的日志条数。预留并发尚未设置（账号并发上限过低），在它落地之前，接收器的调用次数只受账户并发限制，并且与 `gatu-terminal-api` 共用该区域的未预留并发池：接收器被刷会让 `/api/geo` 被限流，终端随之对交易与资金动作失败关闭。CloudFront 上的 WAF 覆盖不到这个函数 URL。
```

  > 只停发 `report-uri` 不能止损：这个 URL 从 2026-09-14 起就出现在每个响应头里，必须删除函数 URL 配置或撤掉公开权限。另外，在预留并发落地之前不要让 `functions` 发布失败，否则每次发布都会被挡住。

- **测试用例设计**：

**审计设计**：

AWS 配置无法用单测证明，用发布脚本的离线测试兜住。目标文件：deploy/cloudfront/deploy.test.mjs（或 deploy-cli.test.mjs，沿用其中假 aws 的 PATH 隔离夹具）。准备：假 aws 对 `lambda get-function-concurrency --function-name gatu-terminal-api-csp-report` 依次返回 `{}`（未设置）、`{"ReservedConcurrentExecutions":2}`、`{"ReservedConcurrentExecutions":50}`。步骤：分别运行 `node deploy/cloudfront/deploy.mjs verify`，读者为本地 edge-config.json，cspReportUri 非空。断言：未设置和 50 两种情况退出码非 0，错误信息包含函数名和期望值；返回 2 时通过；cspReportUri 为空串时不调用这条命令也能通过。要抓的变异：删除这项检查，或把阈值判断改成只判断是否存在，「未设置」或「50」用例就会变绿，测试失败。

**复核修正**：

AWS 的实际配置无法用单测证明，CI 也不能访问外部（ADR 0056），只能用假 aws 兜住脚本逻辑。建议把判断抽成纯函数，例如 assertCspReceiverConcurrency(output, cspReportUri)，在 deploy.test.mjs 里覆盖以下输入：
- `{}`、`{"ReservedConcurrentExecutions":50}` 应失败，错误信息含函数名和期望值；
- 2 应通过；
- cspReportUri 为空时不调用。
再在 deploy-cli.test.mjs 现有的假 aws 夹具（PATH 隔离）里加一条接线用例。不要挂在 verifyDeployment 上，否则还得另外伪造 fetch。要抓的变异：删掉检查，或者把条件改成只判断字段是否存在，未设置和 50 两条用例会通过，测试失败。
这组测试只能在第 1 步落地后启用；在那之前，它等于断言发布会被挡住。真正的核实是运营方手动执行 get-function-concurrency，并在测试网做一次受控的压测。

#### P2-03（D2-01）错误上报的单客户端限额按原始 IP 计，同一 IPv6 /64 换地址即可绕过，单一来源就能占满共享额度

- **复核**：成立，P2｜**线上**：p42 与 HEAD 相同
- **位置**：
  - `apps/terminal/src/lib/error-reporting/server.ts:58-64` — 按原始 IP 字符串扣单客户端额度
  - `apps/terminal/src/lib/error-reporting/server.ts:5-9` — 共享额度与单客户端额度的设定和注释
  - `apps/terminal/src/edge/lambda-handler.ts:140-145` — Lambda 把 x-sairn-client-ip 交给错误上报
  - `apps/terminal/src/edge/lambda-handler.ts:58-83` — 客户端 IP 取自 CloudFront-Viewer-Address，观众自带的头被丢弃
  - `apps/terminal/src/lib/geo/geo-api.ts:260` — 对照：推荐接口限流按 toClientIpKey().key 计
  - `apps/terminal/src/lib/geo/client-ip-key.ts:61-85` — 已有的归一函数
  - `deploy/cloudfront/distribution-config.mjs:327-329` — 没有 WAF，开启了 IPv6
- **问题机制**：`handleClientErrorReport` 先扣单客户端额度（每窗口 10 条），再扣进程级共享额度（每窗口 60 条）。单客户端额度的键直接用原始地址字符串（Lambda 上是 CloudFront-Viewer-Address 去掉端口）。一个 IPv6 用户通常拥有整段 /64，每换一个地址就是一个新键；而 geo 的同类限额器早已用 `toClientIpKey().key` 把 IPv6 归一到 /64。两处做法不一致，第 7 行注释所说的「One client cannot spend the shared budget above on its own」对 IPv6 来源并不成立。
- **触发复现路径**：〔公开版删去〕
- **影响**：受攻击的实例在每个 60 秒窗口内用完共享额度，真实用户的崩溃、白屏、存款失败上报都被 429 丢弃。错误上报是线上唯一的事后观测手段，所以这会造成监控致盲，同时用伪造记录污染日志。资金与签名不受影响。
- **复核与核实**：修复只能让单个 /64 无法独占共享额度，多个网段仍能占满；分布式消耗要靠 WAF 和告警，这两项仍是运营方待决项。复核还更正了一处时间顺序：单客户端额度是 2026-10-13 加的，`toClientIpKey` 是 2026-11-12 才引入，引入时没有回头改错误上报。
- **修复方案**：

```diff
--- a/apps/terminal/src/lib/error-reporting/server.ts
+++ b/apps/terminal/src/lib/error-reporting/server.ts
@@ -1,9 +1,10 @@
 import { APP_BUILD_COMMIT, APP_RELEASE_ID } from "@/config/app";
+import { toClientIpKey } from "@/lib/geo/client-ip-key";
 import { createFixedWindowIpLimiter, type FixedWindowIpLimiter } from "@/lib/server/fixed-window-ip-limiter";
 import { CLIENT_ERROR_REPORT_MAX_BYTES, type ClientErrorReport, parseClientErrorReport } from "./report";

 const SERVER_REPORT_LIMIT = 60;
 const SERVER_REPORT_WINDOW_MS = 60_000;
-// One client cannot spend the shared budget above on its own; the address is held in memory only for its window.
+// One client (an IPv4 address or an IPv6 /64, as for the geo limiter) cannot spend the shared budget above on its own; the key is held in memory only for its window.
 const CLIENT_REPORT_LIMIT = 10;
@@ -57,7 +58,7 @@
   const clientIp = options.resolveClientIp?.(request);
   if (clientIp) {
-    const clientLimit = (options.clientRateLimiter ?? clientRateLimiter).consume(clientIp, nowMs);
+    const clientLimit = (options.clientRateLimiter ?? clientRateLimiter).consume(toClientIpKey(clientIp).key, nowMs);
     if (!clientLimit.allowed) {
```

- **测试用例设计**：

**审计设计**：

目标文件：apps/terminal/src/lib/tests/client-error-report-server.test.ts。准备：用 createFixedWindowIpLimiter({ limit: 2, windowMs: 60_000, maxEntries: 100 }) 作为 clientRateLimiter，用一个总是放行的 rateLimiter（或 createErrorReportRateLimiter(1000, 60_000)）隔离共享额度，固定 now，write 用 vi.fn() 收集。请求要合法：Origin 与 URL 同源，Content-Type 为 application/json，body 是 createClientErrorReport 生成的合法报告。步骤：resolveClientIp 依次返回 2001:db8:1:2::1、2001:db8:1:2::2、2001:db8:1:2::3（同一 /64），连续调用三次 handleClientErrorReport。断言：前两次 202，第三次 429 且带 retry-after，write 只调用两次；再用 2001:db8:1:3::1（另一 /64）调用一次，得到 202；IPv4 的 198.51.100.7 与 198.51.100.8 互不影响。要抓的变异：把 consume 的键改回原始 clientIp，第三次会变成 202，用例失败。

**复核修正**：

设计可用：修复前第三次请求会返回 202，用例变红；修复后返回 429，用例变绿。可以照现有用例 limits one client address before it can spend the shared budget（client-error-report-server.test.ts:146-175）的写法新增一条：用 x-test-ip 头配合 resolveClientIp，clientRateLimiter 设 limit 2，rateLimiter 用 createErrorReportRateLimiter(1000, 60_000) 隔离共享额度，now 固定为 1000。断言如下：
- 2001:db8:1:2::1、2001:db8:1:2::2 返回 202，2001:db8:1:2::3 返回 429，retry-after 为 "60"；
- 2001:db8:1:3::1 返回 202；
- write 的调用次数等于 202 的次数。
建议再加两条：::ffff:198.51.100.7 与 198.51.100.7 共用一个键（limit 1 时第二条 429），说明 IPv4 映射被归一；198.51.100.7 与 198.51.100.8 互不影响。要抓的变异是把 consume 的键改回 clientIp，同一 /64 的第三条会变成 202。CI 已经跑全部终端 Vitest，这个文件会被执行。

#### P2-04（D4-04）四个持仓提交 hook 各自复制同名守卫并已漂移：有活跃 TWAP 时，市价平仓与反手报成「另一笔订单仍在确认」

- **复核**：部分成立，P2｜**线上**：p42 与 HEAD 相同（主会话已核对文案与三处抛错位置）
- **位置**：
  - `apps/terminal/src/hooks/trade/use-position-market-close-submit.ts:382-389` — 活跃 TWAP 抛 blocked-market
  - `apps/terminal/src/hooks/trade/use-position-reverse-submit.ts:436-453` — 带 60 秒年龄上限，抛 blocked-market
  - `apps/terminal/src/hooks/trade/use-position-close-all-submit.ts:476-526` — 同一事实抛 active-twap
  - `apps/terminal/src/hooks/trade/use-position-limit-close-submit.ts:228` — exclusiveAssetLock: false，与普通挂单同类
  - `apps/terminal/src/lib/trade/position-submit-feedback.ts:72-73` — 两条文案的含义不同
  - `apps/terminal/src/lib/tests/position-reverse-submit.test.tsx:570-578` — 钉住错配的文案
  - `apps/terminal/src/lib/tests/position-market-close-submit.test.tsx:874-887` — 钉住错配的文案
  - `apps/terminal/src/lib/tests/position-market-close-submit.test.tsx:1271-1295` — 在 SDK 边界钉住错配的文案
- **问题机制**：`use-position-market-close-submit.ts`、`use-position-close-all-submit.ts`、`use-position-limit-close-submit.ts`、`use-position-reverse-submit.ts` 共 2,424 行，各自定义了 `assertSessionIdentity`、`assertMarketAssetBinding`、`assertNoActiveTwap` 等 10 个同名守卫，函数体互有差异，没有共享的持仓动作守卫模块。已经出现的错配：对同一个事实「该币种有活跃 TWAP」，平全部抛 `active-twap`（「A TWAP is active for one of these markets.」），市价平仓（`:386-388`）和反手（`:450-452`）却抛 `blocked-market`（「Another order for this market is still being confirmed.」，这条文案本来是给同资产锁和待确认订单用的）。现有测试还把这条错配的文案钉成了预期。
- **触发复现路径**：用户在 BTC 上开着一个 30 分钟的 TWAP，这时在持仓行点市价平仓或反手。守卫按设计拒绝，但通知说「另一笔订单仍在确认」；用户以为稍等就好、反复重试，而 TWAP 最长可以跑 10,080 分钟。
- **影响**：失败关闭本身是对的，没有发错单；问题在于给用户的原因有误导。另外同一规则维护四份，以后改一处（例如收紧快照年龄或补 TWAP 检查），其他三处不会跟着改。
- **复核与核实**：复核撤回了原报告的两处「漂移」判断。一是限价平仓不查 TWAP，是因为它用非独占锁（`exclusiveAssetLock: false`），与普通限价下单是同一类；二是只有反手有 60 秒快照年龄上限，因为反手会开出反向敞口，而市价平仓在独占锁内会重新拉一份 REST 仓位快照（ADR 0017）。这两点只能算「规则不同且没有写进文档」。`parseAssetId` 测试替身被简化，但四个 hook 都先拒绝现货市场，实际漏测的风险很小。
- **修复方案**（复核修订版：最小修复，统一文案并更新被钉住的测试；抽取共享守卫要先由负责人确认口径）：

```diff
--- a/apps/terminal/src/hooks/trade/use-position-market-close-submit.ts
+++ b/apps/terminal/src/hooks/trade/use-position-market-close-submit.ts
@@ -386,3 +386,3 @@
   if (live.activeTwaps.data.states.some(([, state]) => state.coin === session.position.coin)) {
-    throw positionSubmitFeedbackCause("blocked-market");
+    throw positionSubmitFeedbackCause("active-twap");
   }
--- a/apps/terminal/src/hooks/trade/use-position-reverse-submit.ts
+++ b/apps/terminal/src/hooks/trade/use-position-reverse-submit.ts
@@ -450,3 +450,3 @@
   if (live.activeTwaps.data.states.some(([, state]) => state.coin === target.coin)) {
-    throw positionSubmitFeedbackCause("blocked-market");
+    throw positionSubmitFeedbackCause("active-twap");
   }
--- a/apps/terminal/src/lib/tests/position-market-close-submit.test.tsx
+++ b/apps/terminal/src/lib/tests/position-market-close-submit.test.tsx
@@ (第 886 行与第 1294 行，两处)
-    expect(queueErrorMessages().at(-1)).toBe(localizedMessage("blocked-market"));
+    expect(queueErrorMessages().at(-1)).toBe(localizedMessage("active-twap"));
--- a/apps/terminal/src/lib/tests/position-reverse-submit.test.tsx
+++ b/apps/terminal/src/lib/tests/position-reverse-submit.test.tsx
@@ -577 +577 @@
-    ).rejects.toThrow("Another order for this market is still being confirmed.");
+    ).rejects.toThrow("A TWAP is active for one of these markets.");
```
第 822 和 850 行那类「persisted pending TWAP」用例仍应报 blocked-market，那里确实是「仍在确认」，不要一起改。限价平仓是否也拦活跃 TWAP、年龄上限是否统一，先写进文档、由负责人决定；之后再抽 position-action-guards，并保留各自的选项参数。

  > 「A TWAP is active for one of these markets.」是复数措辞，放在单市场的市价平仓或反手里略显别扭。如果改用单数文案就要新增消息，`catalog-completeness-contract` 会要求所有语言都有译文，工作量要算进去。抽取共享守卫时要保留现有的有意差异（限价平仓的非独占锁、反手的年龄上限、平全部对 `collateralToken` 的比较），并把口径写进 `docs/confirmation-surfaces.md` 或 `docs/trading-toolbar-redesign.md`。

- **测试用例设计**：

**审计设计**：

(1) 新建 apps/terminal/src/lib/tests/position-action-guards.test.ts，直接测共享守卫：活跃 TWAP 落在目标币报 active-twap、落在别的币通过；快照接收年龄 = 上限时通过、上限 + 1 ms 时失败；builderPerp 的 dexIndex 或 collateralToken 不符时失败；owner 大小写不同但地址相同时通过。(2) 修改 position-reverse-submit.test.tsx:570-578 与 position-market-close-submit.test.tsx 对应用例，预期改成 localizedMessage("active-twap")。(3) 在 position-close-all-submit / market-close / limit-close / reverse 四个测试里，各保留一条不 mock parseAssetId 的用例：vi.mock 用 importOriginal 保留真实 parseAssetId，市场为 builderPerp（dexIndex=1, index=3, assetId=110003），断言能通过；assetId 改成 120003 时报 trading-data-changed。必须抓住的变异：在任一 hook 里把 active-twap 改回 blocked-market，(2) 变红；删掉共享守卫里的年龄比较，(1) 变红。

**复核修正**：

(2) 改预期的部分可行：把 hook 改回 blocked-market，这些用例会变红。(1) 共享守卫的单测在重构后才有意义，年龄边界（= 上限通过、+1 ms 失败、负年龄失败）应照搬 reverse:436-449 的现有语义。(3) 用真实 parseAssetId 的用例价值有限，perp 和 builderPerp 两支替身与真实实现一致；如果要加，用 `vi.mock("@/lib/hyperliquid", async (importOriginal) => ({ ...(await importOriginal()), useExchange: ... }))` 保留真实解码器。另外建议补一条：对 pending TWAP（持久化记录）仍断言 blocked-market，防止修复时把两种原因混在一起。

#### P2-05（D1-02）跨链桥对原生 gas 代币的 Max 与满额输入不预留 gas，报价可以通过，执行时必然因 gas 不足失败

- **复核**：成立，P2（主会话已核对 `apps/terminal/src/lib/lifi/bridge-amount.ts:30-35` 与开关）｜**线上**：只在 `VITE_LIFI_BRIDGE_CREATE_ENABLED=true` 的构建里可达，该开关默认关闭，且只影响外部钱包
- **位置**：
  - `apps/terminal/src/lib/lifi/bridge-amount.ts:30-36` — getBridgeMaxTokenAmount 返回整笔原子余额
  - `apps/terminal/src/lib/lifi/bridge-amount.ts:50-75` — resolveBridgeTokenAmount 允许 USD 输入等于全部余额
  - `apps/terminal/src/components/trade/tradebox/bridge/amount-entry-screen.tsx:67-77` — Max 直接采用该值
  - `apps/terminal/src/lib/lifi/use-quote.ts:152-161` — fromAmount 原样交给 LI.FI getQuote
  - `apps/terminal/src/lib/lifi/use-balances.ts:47-80` — 余额列表不区分原生代币
- **问题机制**：`useBridgeBalances` 把各链的原生 gas 代币（ETH、POL 等）也列为可桥资产；Max 调用 `getBridgeMaxTokenAmount`，返回整笔原子余额；手动输入等值 USD 时，`resolveBridgeTokenAmount` 也只要求不超过余额。LI.FI SDK 3.16.3 的 `checkBalance` 只比较 `fromAmount`，不计 gas；`EVMStepExecutor` 发交易时 `value` 就等于 `fromAmount`；确认页虽然显示 gas 行，但从不拿它与余额比较。
- **触发复现路径**：在开关打开的构建里，用外部钱包打开跨链桥，选 Arbitrum 上的 ETH，点 Max，Continue，拿到报价后确认。
- **影响**：钱包拒绝交易或 gas 估算失败，桥进入错误页，用户只能重新选金额。资金不会提交，没有损失；但 Max 按钮给出的是一个必然失败的金额。**必须在打开这个开关之前修复。**
- **修复方案**（复核修订版：按 `chain.nativeToken` 识别原生代币，保留 gas 代币的地址与链 ID，确认时对刷新后的报价再检查一次）：

1. lib/lifi/use-balances.ts：BridgeToken 增加 `isNative: boolean`，在 buildTokenList 中设为 `chain ? token.address.toLowerCase() === chain.nativeToken.address.toLowerCase() : isZeroAddress(token.address)`（`isZeroAddress` 从 `@lifi/sdk` 导入）。
2. lib/lifi/use-quote.ts：BridgeQuote.gasCosts 的 token 改为 `{ symbol: string; address: string; chainId: number }`，transformQuote 从 `g.token` 取这三个字段。
3. lib/lifi/bridge-amount.ts：新增 `getBridgeNativeGasShortfall(input: { token: Pick<BridgeToken,'isNative'|'chainId'|'address'|'amount'>; fromAmountAtomic: string; gasCosts: BridgeQuote['gasCosts'] }): string | null`。先筛出 `gas.token.chainId === token.chainId` 且 `gas.token.address` 与源原生代币地址相同（不区分大小写）的项，用 Big.js 计算 `need = fromAmount + ceil(Σamount × 1.2)`；`need > amount` 时返回缺口的原子单位字符串，否则返回 null。非原生源返回 null（可选扩展：用快照里的原生余额检查 Σgas）。
4. confirmation-screen.tsx：`const gasShortfall = quote ? getBridgeNativeGasShortfall({ token, fromAmountAtomic: quote.fromAmount, gasCosts: quote.gasCosts }) : null;` 不为 null 时 notice 设为新的 `"insufficient-gas"`（正文通知用新文案，如 `Leave enough {symbol} to pay network fees.`），按钮 `disabled` 增加 `gasShortfall !== null`。handleConfirm 在 `isBridgeQuoteWorse` 之后对 `result.data` 再算一次，不足时 `setFeedback({ kind: "insufficient-gas", dataUpdatedAt: result.dataUpdatedAt })` 并 return，不调用 onConfirm。
5. 可选：在正文提供「Use max after fees」，回到金额页时以 `amount − ceil(Σgas × 1.2)` 作为原子数量重新报价，不经 Number。
6. 运行 pnpm i18n:extract 抽取新文案，确保 catalog-completeness-contract 通过。在 docs/confirmation-surfaces.md 的 LiFi 行或 bridge 相关文档里记下「原生代币 Max 与 gas 余量」的规则，并把它列入 2026-11-27 记录的「Bridge 重新开启前」清单。

- **测试用例设计**：

**审计设计**：

目标文件：apps/terminal/src/lib/tests/bridge-amount-entry.test.tsx 与 bridge-confirmation.test.tsx（均已存在）。
准备：BridgeToken `{address: "0x0000000000000000000000000000000000000000", symbol: "ETH", decimals: 18, amount: "1000000000000000000", priceUSD: "3000"}`；mock `@lifi/sdk` 的 getQuote，返回 estimate.gasCosts `[{amount: "2000000000000000", amountUSD: "6", token: {symbol: "ETH", address: 零地址}}]`。
步骤：渲染 AmountEntryScreen → 点 Max → Continue → 渲染 ConfirmationScreen。
断言：确认按钮禁用，并出现预留 gas 的提示；把余额改成 ERC-20（USDC 地址）时按钮可用。
变异：去掉原生代币判断，或把 gas 求和改为 0，用例失败。

**复核修正**：

原设计要调整。bridge-confirmation.test.tsx 实际 mock 的是 `@/lib/lifi/use-quote` 模块（第 20 行 `vi.mock("@/lib/lifi/use-quote", ...)`），不是 `@lifi/sdk` 的 getQuote。所以用例应该给 useBridgeQuote 的 mock 返回带 `gasCosts: [{ amount: "2000000000000000", amountUSD: "6", token: { symbol: "ETH", address: 零地址, chainId: 42161 } }]` 的报价；token 用 `isNative: true, amount: "1000000000000000000"`，fromAmount 等于全部余额。

建议的用例：
- 纯函数单测（新建 bridge-native-gas.test.ts，或放进现有 bridge-amount 相关测试）：原生代币满额时返回缺口；余额刚好大于 fromAmount + gas × 1.2 时返回 null；ERC-20 源返回 null；gas 项的 chainId 不同时不计入。
- 组件用例：渲染 ConfirmationScreen，断言确认按钮 disabled、正文出现预留 gas 的通知，且按钮可访问名称仍是静态动词。
- 刷新路径：初始报价余量足够，refetch 返回 gas 更高的报价，点击后 onConfirm 未被调用，并显示 gas 提示。
- 对照：把 token 换成 USDC 地址、`isNative: false`，按钮可用。

变异检查：去掉原生判断或把 gas 求和改成 0，前三条会失败；去掉 handleConfirm 里的二次检查，刷新路径用例会失败。

修复前这些用例都会失败（按钮可用，onConfirm 被调用），修复后通过。注意这只是单测和 mock 层面的验证，真实钱包里的 gas 拒绝没有验证。

#### P2-06（D1-01）订单资产占位记录 JSON 损坏后不能自愈，该账户在该资产上永久失败关闭

- **复核**：部分成立，P2（主会话已核对 `apps/terminal/src/lib/trade/order-asset-lock.ts:233-253`）｜**线上**：p42 与 HEAD 相同
- **位置**：
  - `apps/terminal/src/lib/trade/order-asset-lock.ts:233-245` — readReservationsForKey：只在 parse 返回 null 时删除
  - `apps/terminal/src/lib/trade/order-asset-lock.ts:247-254` — parseReservations：JSON.parse 未捕获；version 不等于 1 一律返回 null
  - `apps/terminal/src/lib/trade/order-asset-lock.ts:100-121` — getOrderAssetReservationState 把异常吞成 unavailable
  - `apps/terminal/src/hooks/trade/use-tracked-order.ts:98` — unavailable → coordination-unavailable
  - `apps/terminal/src/hooks/trade/use-tracked-twap-order.ts:108` — TWAP 同样 fail closed
- **问题机制**：`parseReservations` 第 248 行直接调用 `JSON.parse`，外面没有 try。键值不是合法 JSON 时会抛异常，`readReservationsForKey` 里「解析失败就 `removeItem`」的分支永远走不到；上层把异常吞成 `unavailable`，`reserveOrderAssets`、`clearOrderAssetReservations`、`releaseOrderAssetReservations` 也都只吞异常、不删键。坏键没有 `expiresAt`，也不会过期。同一模块族的其他持久记录（nonce 记录、ADR 0057 的设置记录）已经采用「解析失败即删除」的自愈写法。
- **触发复现路径**：只有浏览器扩展、用户脚本或在 DevTools 里手改 `localStorage` 才能写出坏值；本模块写入前用 `JSON.stringify`，写完还会回读校验。一旦出现坏值，这台设备上这个账户对这个资产的下单、TWAP、TP/SL、逐仓保证金、反手、平仓都会报 `coordination-unavailable`，只有清掉站点数据才能恢复。
- **复核与核实**：正常 UI 操作无法触发（`trigger_reachable=false`），所以属于健壮性债务。原报告担心「旧版本标签页删掉新版本记录」，这是假设：目前只有 version 1，键名本身带 `-v1`，以后改格式更可能直接换键名。
- **修复方案**（复核修订版：先把 version 当作 unknown 读出再比较，避免类型上恒为假）：

```diff
--- a/apps/terminal/src/lib/trade/order-asset-lock.ts
+++ b/apps/terminal/src/lib/trade/order-asset-lock.ts
@@
 const ORDER_ASSET_RESERVATION_VERSION = 1;
+const NEWER_RESERVATION_RECORD = "newer";
@@ function readReservationsForKey(key: string, now: number): OrderAssetReservation[] | null {
   const serialized = window.localStorage.getItem(key);
   if (!serialized) return [];
   const parsed = parseReservations(serialized);
+  if (parsed === NEWER_RESERVATION_RECORD) return null;
   if (!parsed) {
     window.localStorage.removeItem(key);
     return null;
   }
@@
-function parseReservations(serialized: string): PersistedOrderAssetReservations | null {
-  const value: unknown = JSON.parse(serialized);
+function parseReservations(
+  serialized: string,
+): PersistedOrderAssetReservations | typeof NEWER_RESERVATION_RECORD | null {
+  let value: unknown;
+  try {
+    value = JSON.parse(serialized);
+  } catch {
+    return null;
+  }
   if (!value || typeof value !== "object") return null;
+  const version: unknown = (value as { version?: unknown }).version;
+  if (typeof version === "number" && Number.isSafeInteger(version) && version > ORDER_ASSET_RESERVATION_VERSION) {
+    return NEWER_RESERVATION_RECORD;
+  }
   const record = value as Partial<PersistedOrderAssetReservations>;
   if (record.version !== ORDER_ASSET_RESERVATION_VERSION || !Array.isArray(record.reservations)) return null;

另在 docs/runtime-guardrails.md 的 order-asset reservations 段落补一句：资产占位记录解析失败或 schema 不合法时，本次按 unavailable 处理并删除该键；版本更高的记录原样保留，本版本按 unavailable 处理，不清理、不写入。
```

- **测试用例设计**：

**审计设计**：

目标文件：apps/terminal/src/lib/tests/order-asset-lock.test.ts（已存在）。
用例 1：jsdom 下 `localStorage.setItem("sairn-order-asset-reservations-v1:mainnet:0xabc…:3", "{not json")`；用 runWithAvailableOrderAssetLocks 拿 lease（mock navigator.locks 立即授予）；第一次调用 getOrderAssetReservationState 断言为 "unavailable"，且断言该键已被删除；第二次调用断言为 "clear"，reserveOrderAssets 返回 true。
用例 2：写入 `{"version":2,"reservations":[...]}`，断言 getOrderAssetReservationState 为 "unavailable"，且 localStorage 中该键原样保留；clearOrderAssetReservations 之后键仍保留。
变异：去掉 try/catch 时用例 1 第二次断言失败（仍是 unavailable）；去掉 future 分支时用例 2 的键被删、断言失败。

**复核修正**：

设计基本可用，按下面几点修正：
- 直接复用 order-asset-lock.test.ts 里的 installExclusiveLockManager 和 IDENTITY（资产 42）。键名是 `sairn-order-asset-reservations-v1:mainnet:0x1111111111111111111111111111111111111111:42`，env 和 owner 都要小写，不是 `:3`。
- 用例 1：写入 `{not json`，在 runWithOrderAssetLocks 里第一次调用 getOrderAssetReservationState，断言返回 `unavailable`、`localStorage.getItem(key)` 为 null；在同一个或新的 lease 里第二次调用，断言返回 `clear`，且 reserveOrderAssets 返回 true。修复前 JSON.parse 抛出、键还在，删键断言会失败，第二次仍是 unavailable。
- 用例 2：写入 `{"version":2,"reservations":[...]}`，断言 getOrderAssetReservationState 为 `unavailable`、reserveOrderAssets 为 false，且 clearOrderAssetReservations 和 releaseOrderAssetReservations 之后键的原文不变。修复前这条记录会被 removeItem 删掉，断言失败。
- 建议加用例 3，钉住现有行为：version 1 但 reservations 不合法的记录会被删除并返回 unavailable。
- 这些都是 jsdom 加模拟 Web Locks 的验证，不能证明真实多标签页下的行为，记录时要写明。

#### P2-07（D4-01）5 个没有任何登记的浏览器规格从不在 CI 运行，包括桌面网格布局与交易面板几何

- **复核**：部分成立，P2（复核更正了数量）
- **位置**：
  - `.github/workflows/slider-browser.yml:77-88` — 共享配置只显式跑了 7 个规格；注释数的是列出的 6 个
  - `apps/terminal/tests/browser/playwright.config.ts:9-22` — 共享配置实选 13 个规格
  - `scripts/ci-workflows.test.mjs:194-222` — 不枚举 .pw.ts
  - `docs/layout-integrity.md:49` — 已登记探针自测只在本地运行
  - `docs/runtime-guardrails.md:1262-1265` — user-menu-recovery 只有本地命令，没有写明 CI 状态
- **问题机制**：共享 Playwright 配置 `testMatch: "*.pw.ts"` 去掉 11 个忽略项后选中 13 个规格，但 `slider-browser.yml` 只按显式路径跑了其中 7 个。`desktop-grid-layout`、`trade-panel-layout`、`trade-panel-all-orders`、`orderbook-level-pulse`、`mobile-trade-height` 这 5 个规格既不在 CI，也没有在任何文档里登记为「只在本地运行」；`git log -S` 显示它们从来没进过工作流。另外 `layout-integrity` 已在 `docs/layout-integrity.md:49` 登记为只在本地运行，`user-menu-recovery` 在多份工作记录里注明不在 CI。`ci-workflows.test.mjs` 不枚举 `.pw.ts`，新增规格漏进 CI 时没有任何报错。工作流第 77 行的注释「the other six specs」已经过时。
- **触发复现路径**：某个 PR 改了 `config/desktop-grid-layout.ts` 或 md 断点下右列堆叠的测量逻辑（ADR 0011），让交易面板底边与账户表顶边不再共线，或让八种订单表单重新出现内部滚动。Vitest 只看类名与单元逻辑，抓不到这类回归。
- **影响**：AGENTS.md「Desktop trading layout contract」和「Order entry contract」依赖的浏览器回归在 PR 上没有兜底，而 `main` 没有必选检查。不涉及资金。参数化展开后，实际漏跑的用例多于源码里数出的 31 个。
- **修复方案**（复核修订版）：

1) .github/workflows/slider-browser.yml，在共享配置那次调用里补上 5 个没有登记的规格（layout-integrity 按负责人决定加入或保留本地），并改注释：
```diff
-      # One invocation for the other six specs of the shared config, so that the single
+      # One invocation for every other CI spec of the shared config, so that the single
@@
           tests/browser/referral-code-card.pw.ts
+          tests/browser/desktop-grid-layout.pw.ts
+          tests/browser/trade-panel-layout.pw.ts
+          tests/browser/trade-panel-all-orders.pw.ts
+          tests/browser/orderbook-level-pulse.pw.ts
+          tests/browser/mobile-trade-height.pw.ts
           --config tests/browser/playwright.config.ts
```
user-menu-recovery 二选一：加一个 `--config tests/browser/user-menu-recovery.playwright.config.ts --fully-parallel --shard=${{ matrix.shard }}/2` 步骤；或者在 docs/runtime-guardrails.md 第 1265 行附近写明它只在本地运行。
2) 合并前先用 workflow_dispatch 跑两片，记录每片耗时，必要时把 timeout-minutes 从 25 调高（ci-workflows.test.mjs:218 的下限断言随之调整），并处理 Linux 字体下的读数差异。
3) scripts/ci-workflows.test.mjs 增加枚举断言，LOCAL_ONLY_BROWSER_SPECS 的每一项都写上登记它的文档位置：account-tables.pw.ts → runtime-guardrails §9，mobile-history-cards.pw.ts → runtime-guardrails §9，layout-integrity.pw.ts → layout-integrity.md「当前接入」（如果仍留在本地）。

  > 这些规格从未在 Linux CI 上跑过（`92e51f5f` 已说明同一批夹具在 Linux 字体下读数不同），先用 `workflow_dispatch` 实跑两片，按耗时调整 `timeout-minutes`，按平台修正断言。`LOCAL_ONLY` 清单里的每一项都要指向登记它的文档行。

- **测试用例设计**：

**审计设计**：

目标文件 scripts/ci-workflows.test.mjs，新增 test("runs every Playwright spec in CI or lists it as local-only")。setup：用 readdirSync 列出 apps/terminal/tests/browser/*.pw.ts；逐个读取 *.playwright.config.ts 与 playwright.config.ts，用正则取出 testMatch / testIgnore 的字符串或数组。从 slider-browser.yml 用现有的 workflowListItems / stepCommands 解析每次 `playwright test` 调用的 `--config` 与显式路径。断言：每次调用选中的集合（有显式路径时取路径与配置匹配的交集，否则取配置匹配的全部）之并集，加上 LOCAL_ONLY_BROWSER_SPECS 的键，正好等于全部 .pw.ts；LOCAL_ONLY 的每个键都对应存在的文件。必须抓住的变异：(a) 从工作流删掉 `tests/browser/orderbook-layout.pw.ts`；(b) 新增 tests/browser/foo.pw.ts 而不改工作流；(c) 删掉 user-menu-recovery 步骤。三种都应变红；当前代码上这条用例也应先红。

**复核修正**：

测试设计可行：用 readdirSync 列出全部 .pw.ts，解析每个配置的 testMatch / testIgnore，再算工作流每次调用选中的集合，断言「被选中 ∪ LOCAL_ONLY = 全集」。在当前代码上它会先变红（5 个未登记的规格），三种变异都能抓到。补两点：(1) 选中集合要按 Playwright 的规则算：显式路径要和 testMatch 求交、再减去 testIgnore。共享配置对显式路径同样应用 testIgnore，例如把 notifications.pw.ts 写进共享配置的调用，什么也不会跑。(2) 再加一条断言：LOCAL_ONLY 的每个键都要出现在登记它的文档里（读取 runtime-guardrails.md 或 layout-integrity.md，查文件名），清单才不会脱离文档漂移。

#### P2-08（D4-02）发布门禁脚本的 node 测试从不在 CI 运行；只改图表库拉取脚本的 PR 不触发任何测试工作流

- **复核**：成立，P2
- **位置**：
  - `package.json:22` — test:cloudfront 的 glob 不含 deploy/*.test.mjs
  - `.github/workflows/terminal-tests.yml:5-26` — paths 没有 fetch-chart-library
  - `.github/workflows/terminal-tests.yml:73-80` — node --test 只列了 6 个 scripts 文件
  - `.github/workflows/production-build.yml:140-141` — resolve-client-asset.mjs 作为门禁
  - `.github/workflows/claude-code-review.yml:1-10` — 没有 paths 过滤，对所有 PR 运行，但不跑测试
- **问题机制**：`.github/workflows/production-build.yml:140-141` 用 `deploy/resolve-client-asset.mjs` 判断生产构建的懒加载入口能否解析到 `trade-terminal-page` 块，可这个脚本自己的 `deploy/resolve-client-asset.test.mjs` 不在任何工作流里：`test:cloudfront` 的 glob 只覆盖 `deploy/cloudfront/`，`terminal-tests` 的 `node --test` 只列了 `scripts/` 下 6 个文件。`scripts/fetch-chart-library.mjs` 及其测试不在任何测试工作流的 `paths` 里，只改它们的 PR 只会触发 `claude-code-review`（AI 评审，不跑测试）。
- **触发复现路径**：某个 PR 放宽 `resolve-client-asset.mjs` 对 404 或 `text/plain` 的判断，让它对坏构建也返回成功；或者只改 `fetch-chart-library.mjs` 的清单比对逻辑，让校验变松但不报错。两种情况都不会有测试拦住。
- **影响**：发布前的两道自动校验（懒加载入口、图表库完整性）自身的回归没人测，问题要到发布时才暴露。不直接影响资金。
- **修复方案**：

```diff
--- a/.github/workflows/terminal-tests.yml
+++ b/.github/workflows/terminal-tests.yml
@@
       - "scripts/ci-workflows.test.mjs"
+      - "scripts/fetch-chart-library.mjs"
+      - "scripts/fetch-chart-library.test.mjs"
@@
           node --test
+          deploy/resolve-client-asset.test.mjs
           scripts/check-client-bundle-budget.test.mjs
--- a/.github/workflows/production-build.yml
+++ b/.github/workflows/production-build.yml
@@
       - "scripts/check-client-chunk-cycles.mjs"
+      - "scripts/fetch-chart-library.mjs"
```
如果更想保留 package.json 方案，就把 glob 改成 `deploy/*.test.mjs deploy/cloudfront/*.test.mjs deploy/cloudfront/functions/*.test.mjs`，效果相同。另在 ci-workflows.test.mjs 加枚举断言，LOCAL_ONLY_NODE_TESTS 至少包含 `scripts/work-memory.test.mjs`（AGENTS.md「Work memory」要求本地跑 memory:test）。apps/terminal/src/lib/tests/spot-asset-info-generator.test.mjs 是 vitest 文件，由全量 Vitest 收集，要排除，不能算进 node --test 的全集。

- **测试用例设计**：

**审计设计**：

目标文件 scripts/ci-workflows.test.mjs，新增 test("runs every node test file in a workflow or lists it as local-only")。用 `git ls-files '*.test.mjs'` 取全集（spawnSync 只读），排除 apps/website/** 与 designs/**。从所有工作流收集 `node --test` 的参数，再把 `pnpm test:cloudfront` 展开成 package.json 里的 glob（用 matchesAnyFile 判断匹配）。断言全集 = 被选中 ∪ LOCAL_ONLY。再加一条断言：terminal-tests.yml 的 node --test 参数里每个 scripts/X.test.mjs，它和对应的 scripts/X.mjs 都在该工作流的 paths 里。必须抓住的变异：把 package.json 的 glob 改回现状（deploy/resolve-client-asset.test.mjs 未被选中，应变红）；从 paths 删掉 fetch-chart-library 两行（应变红）。

**复核修正**：

测试设计基本可行，有两处要补：(1) 全集里要剔除 Vitest 收集的 .test.mjs（apps/terminal 下的 spot-asset-info-generator.test.mjs 从 vitest 导入），以及 website 测试和 tests/brand-cross-app.test.mjs。后者由 website-build.yml:56 的 `pnpm test:brand` 运行，要把 test:brand 也展开，否则会误报。(2) 「paths 包含 X.mjs 与 X.test.mjs」这条断言要把 `.github/workflows/**`、`deploy/**` 这类通配也算作覆盖。变异 (a)（去掉新增的 node --test 路径）和 (b)（删掉 paths 里 fetch-chart-library 两行）都会变红；在当前代码上，这条用例也会因为 resolve-client-asset.test.mjs 先变红。

#### P2-09（D4-03）`locale-format-contract` 按文件判定小数输入框是否规范化，同一文件里一个输入框漏了也能通过

- **复核**：成立，P2（契约盲区；当前 9 个文件实际都合规）
- **位置**：
  - `apps/terminal/src/lib/tests/locale-format-contract.test.ts:40-43` — 按整个文件判定
  - `apps/terminal/src/components/trade/mobile/mobile-order-modification-modal.tsx:131-193` — 同一文件 3 个小数输入框
  - `apps/terminal/src/components/trade/tradebox/price-input-with-percent.tsx:77-174` — 同一文件 3 个小数输入框
  - `apps/terminal/src/components/trade/tradebox/bridge/amount-entry-screen.tsx:50-118` — 用命名处理函数做规范化，原修复会误报
  - `docs/number-format-setting.md:12` — 仍写「移动端改单两个输入」
- **问题机制**：AGENTS.md 要求每个裸 `<input inputMode="decimal">` 都使用 `normalizeDecimalInput` 或 `normalizeDecimalInputEvent`。契约第 40 行按整个文件计算 `normalizes`，第 43 行据此放行文件里的每个匹配。`mobile-order-modification-modal.tsx` 与 `price-input-with-percent.tsx` 各有 3 个小数输入框，全靠这个整文件判定。
- **触发复现路径**：某次重构把手机改单窗某个输入框的 `onChange` 改成直接传 `event.target.value`，契约依旧是绿的；用户把数字格式设成以「,」作小数点，输入「1,5」。
- **影响**：原始字符串「1,5」进入改单计划，Big 解析失败，按无效价格失败关闭。不会发出错误的价格，但用户无法用自己设置的小数符号改价。另有文档漂移：`docs/number-format-setting.md:12` 写「移动端改单两个输入」，实际是三个。
- **修复方案**（复核修订版：按元素判定，并解析同文件中 `onChange={标识符}` 指向的函数，避免对 `apps/terminal/src/components/trade/tradebox/bridge/amount-entry-screen.tsx:106` 误报）：

```diff
--- a/apps/terminal/src/lib/tests/locale-format-contract.test.ts
+++ b/apps/terminal/src/lib/tests/locale-format-contract.test.ts
@@
-      const normalizes = DECIMAL_NORMALIZERS.some((token) => source.includes(token));
       for (const match of source.matchAll(DECIMAL_INPUT_PATTERN)) {
         const owner = enclosingTagName(source, match.index);
-        if (NORMALIZING_INPUT_OWNERS.has(owner) || normalizes) continue;
+        if (NORMALIZING_INPUT_OWNERS.has(owner)) continue;
+        if (elementNormalizes(source, enclosingOpeningElement(source, match.index))) continue;
         violations.push(`${relativePath}:${lineOf(source, match.index)} <${owner} inputMode="decimal">`);
@@
+function enclosingOpeningElement(source: string, index: number): string {
+  const start = source.lastIndexOf("<", index);
+  let depth = 0;
+  for (let i = start + 1; i < source.length; i += 1) {
+    const char = source[i];
+    if (depth === 0 && char === '"') {
+      i = source.indexOf('"', i + 1);
+      if (i < 0) break;
+    } else if (char === "{") depth += 1;
+    else if (char === "}") depth -= 1;
+    else if (char === ">" && depth === 0) return source.slice(start, i + 1);
+  }
+  return source.slice(start);
+}
+
+function elementNormalizes(source: string, element: string): boolean {
+  if (DECIMAL_NORMALIZERS.some((token) => element.includes(token))) return true;
+  const handler = /\bonChange=\{([A-Za-z_$][\w$]*)\}/.exec(element)?.[1];
+  if (!handler) return false;
+  const body = declarationBody(source, handler);
+  return body !== null && DECIMAL_NORMALIZERS.some((token) => body.includes(token));
+}
+
+function declarationBody(source: string, name: string): string | null {
+  const declaration = new RegExp(`(?:function\\s+${name}\\s*\\(|(?:const|let)\\s+${name}\\s*=)`).exec(source);
+  if (!declaration) return null;
+  const open = source.indexOf("{", declaration.index + declaration[0].length);
+  if (open < 0) return null;
+  let depth = 0;
+  for (let i = open; i < source.length; i += 1) {
+    if (source[i] === "{") depth += 1;
+    else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1);
+  }
+  return null;
+}
```
同时把 docs/number-format-setting.md:12 的「移动端改单两个输入」改成「三个输入」，并说明契约已改为按元素判定，同文件内的命名处理函数也会被解析。

- **测试用例设计**：

**审计设计**：

(1) 在 locale-format-contract.test.ts 增加检查器自测（仿照 number-format-reactivity-contract 的 "contract checker" 分组）：把文件扫描逻辑抽成 `findDecimalInputViolations(sources: Map<string,string>)`，输入一个合成源码，含两个 `<input inputMode="decimal" onChange={…}>`，只有一个调用了 `normalizeDecimalInputEvent(`，期望恰好 1 条违规。现行实现返回 0 条，应先红。(2) 新增 apps/terminal/src/lib/tests/mobile-order-modification-comma-input.test.tsx（jsdom）：在数字格式设置 store 里设成逗号小数，渲染真实 MobileOrderModificationModal，三个 onChange 处理器用 vi.fn()；对触发价、限价、数量三个输入框各派发 input 事件，值为「1,5」，断言三个处理器都收到 "1.5"。必须抓住的变异：删掉第 168 行的 normalizeDecimalInputEvent，(2) 变红，而现行契约仍是绿的。

**复核修正**：

(1) 检查器自测要覆盖三种合成源码：两个内联 onChange、只有一个规范化，期望 1 条违规（现行实现返回 0 条，会先红）；`onChange={handleX}` 加上同文件里 `function handleX(e) { normalizeDecimalInputEvent(e) }`，期望 0 条（防止重现 amount-entry-screen 的误报）；`onChange={handleX}` 但 handleX 不规范化，期望 1 条。(2) MobileOrderModificationModal 的逗号输入渲染测试设计可行。注意 normalizeDecimalInput 读的是 getActiveNumberSeparators()，要通过真实的数字格式设置 store 切到「,」小数点，不要 mock lib/format；三个处理器都应收到 "1.5"。删掉第 168 行的 normalizeDecimalInputEvent 时，(2) 会变红，现行契约仍是绿的，这能证明盲区存在。

#### P2-10（D3-03）Vault 列表每次按键都对全部匹配行重排，比较函数里临时构造 Big；公共 Vault 数据集请求没有超时

- **复核**：部分成立，P2（`gcTime: 0` 每次进入页面重新解析是已记录的设计决定，不计入）
- **位置**：
  - `apps/terminal/src/components/vaults/vaults-list.tsx:59-61` — query 未延迟，selectVaultRows 每次按键同步执行
  - `apps/terminal/src/components/vaults/domain/vaults.ts:302-345` — 过滤后整体排序（排序在 :338-341）
  - `apps/terminal/src/components/vaults/domain/vaults.ts:351-374` — 比较函数内反复解析 TVL 与存款
  - `packages/hl-react/src/hooks/usePublicStatsData.ts:51-60` — queryFn 在 hl-react 内部，调用方不能覆盖；gcTime 0 是既定设计
  - `packages/hl-react/src/public-stats-data.ts:301` — fetch 无超时
- **问题机制**：`VaultsList` 的 `useMemo(() => selectVaultRows(...), [account, filter, query, rows])` 在每次按键时同步执行：先过滤全部行，再用 `compareVaultDiscoveryRows` 排序。比较函数每次比较都要对两行调用 `toBig`（正则校验加 `Big()`），已连接时还要调用两次 `hasPositiveVaultEquity`。排序结果与 `query` 无关，却在每次按键时重算。`fetchPublicStatsData` 的 `fetch` 只透传 TanStack 的 signal，没有超时。
- **触发复现路径**：打开 `/vaults`，在搜索框输入第一、二个字符（例如「a」），命中大量名称时最明显。
- **影响**：复核用仓库里的 big.js 7.0.1 只读复测：8,000 行未连接约 48–64 ms、已连接约 91–139 ms（桌面）。中端手机上，每次按键可能是数百毫秒的长任务。请求卡住时首屏骨架不会自行结束，但 Retry 会取消并重发，用户可以自己解除。
- **修复方案**（复核修订版：拆出与查询无关的排序，`selectVaultRows` 保持 API 与测试不变）：

```diff
--- a/apps/terminal/src/components/vaults/domain/vaults.ts
+++ b/apps/terminal/src/components/vaults/domain/vaults.ts
+export function sortVaultDiscoveryRows(rows: readonly VaultListItem[], account: VaultAccountFactsState): VaultListItem[] {
+  return rows
+    .map((row, index) => ({
+      row,
+      index,
+      tvl: toBig(row.tvl, false),
+      deposited: account.status === "ready" && hasPositiveVaultEquity(account.facts, row.vaultAddress),
+    }))
+    .sort((left, right) => {
+      if (left.deposited !== right.deposited) return left.deposited ? -1 : 1;
+      if (left.tvl && right.tvl) {
+        const order = right.tvl.cmp(left.tvl);
+        if (order !== 0) return order;
+      }
+      return left.index - right.index;
+    })
+    .map(({ row }) => row);
+}
+
+/** Filters rows that `sortVaultDiscoveryRows` already ordered; filtering keeps their relative order. */
+export function filterVaultRows({ rows, filter, query, account }: VaultListSelectionInput): VaultListSelection {
+  （原 selectVaultRows 的可用性判断与过滤逻辑，返回 rows: filtered）
+}
+
 export function selectVaultRows(input: VaultListSelectionInput): VaultListSelection {
-  （原实现）
+  return filterVaultRows({ ...input, rows: sortVaultDiscoveryRows(input.rows, input.account) });
 }
--- a/apps/terminal/src/components/vaults/vaults-list.tsx
+++ b/apps/terminal/src/components/vaults/vaults-list.tsx
-  const selection = useMemo(() => selectVaultRows({ rows, filter, query, account }), [account, filter, query, rows]);
+  const sortedRows = useMemo(() => sortVaultDiscoveryRows(rows, account), [rows, account]);
+  const deferredQuery = useDeferredValue(query);
+  const selection = useMemo(
+    () => filterVaultRows({ rows: sortedRows, filter, query: deferredQuery, account }),
+    [account, filter, deferredQuery, sortedRows],
+  );
（可选超时放在 packages/hl-react 的 usePublicVaults 内，用手动 AbortController + setTimeout，不用 AbortSignal.any）
```

- **测试用例设计**：

**审计设计**：

`apps/terminal/src/lib/tests/vaults-domain.test.ts`：用 `vi.mock("@/lib/trade/numbers", ...)` 包一层 `toBig` 计数。构造 2,000 行（随机 TVL、部分 closed、10 行 deposited），先调用 `sortVaultDiscoveryRows(rows, account)`，再对 query 依次为 "a"、"ab"、"abc" 调用 `selectVaultRows`。断言：(a) 三次 selectVaultRows 期间 toBig 调用次数为 0；(b) 每个 query 的结果顺序与旧实现的参考结果逐项相等（参考结果在测试内用原比较函数现算）。`vaults-list` 组件测试：渲染 2,000 行，`userEvent.type` 输入三个字符，断言 `sortVaultDiscoveryRows`（spy）只调用 1 次。`use-vaults-controller.test.tsx`：模拟 fetch 永不 resolve，推进假时钟 30 s，断言进入 error 状态并渲染重试入口。必须抓住的变异：把排序放回 selectVaultRows 的比较函数里（toBig 计数约 4 万次，(a) 失败），或去掉 AbortSignal.timeout（超时用例失败）。

**复核修正**：

用 `vi.mock("@/lib/trade/numbers")` 给 toBig 计数无效：vaults.ts 用的是文件内私有的 `toBig`（:779），不是 `@/lib/trade/numbers` 的那个，mock 不到。改为行为测试加结构测试：（1）vaults-domain.test.ts 构造 2,000 行（随机 TVL、部分 closed、10 行有存款、若干 TVL 相等用来检验下标平手），对 query 为 ""、"a"、"ab" 断言 `filterVaultRows({ rows: sortVaultDiscoveryRows(rows, account), ... })` 与 `selectVaultRows(...)` 逐项相同，并与测试内用原比较函数现算的参考结果相同；（2）vaults-list 组件测试用 `vi.spyOn` 监视模块导出的 `sortVaultDiscoveryRows`（或通过模块 mock 包装），渲染后连续输入三个字符，断言它只调用 1 次。变异检查：把排序放回 filterVaultRows 或 VaultsList 的 query memo 里，（2）的计数变成 4，失败。超时用例只在实现超时后再加：模拟 fetch 永不 resolve，用假定时器推进到超时，断言进入 error 并显示重试入口。

#### P2-11（D3-04）代币选择器打开时，每个 `fastAssetCtxs` 帧（约每秒一次）都会重建全量搜索索引

- **复核**：部分成立，P2（偏低）｜原报告「市场对象每帧结构共享」的修复被否决
- **位置**：
  - `apps/terminal/src/components/trade/chart/use-token-selector.ts:283-319` — open 时每帧换身份，createSearcher 每帧重建索引
  - `apps/terminal/src/lib/hyperliquid/hooks/useMarketsInfo.ts:191-200` — fastAssetCtxs 无节流
  - `apps/terminal/src/lib/hyperliquid/hooks/useMarketsInfo.ts:229-323` — 每帧重建全部市场对象与查找表
  - `apps/terminal/src/domain/trade/market-price.ts:77-109` — receivedAt 是帧级时间，结构共享无法按币种复用
  - `apps/terminal/src/lib/hyperliquid/hooks/useMarketsInfo.ts:384-404` — 所选市场还随 activeAssetCtx 每帧换身份
  - `packages/hl-react/src/registries/subscription.ts:42-57` — 累加器每帧复制整张 Map
- **问题机制**：`fastAssetCtxs` 约每秒一帧，没有节流。`useMarketsInfoInternal` 的 `result` 在每帧对全部 perp、spot、HIP-3 市场执行 `withLivePrice` 并重建 `createMarketLookup`。代币选择器打开时，`apps/terminal/src/components/trade/chart/use-token-selector.ts:292-307` 直接透传 `filteredByScope`，于是 `createSearcher` 每帧对全部行重建一次索引，而搜索字段都是静态元数据。
- **触发复现路径**：停留在交易页并打开代币选择器搜索，低端手机上更明显。
- **影响**：每秒一次全量索引重建，叠加在输入的 transition 上，表现为周期性小卡顿。桌面上是毫秒级，没有在真机剖析。没有功能错误。
- **复核与核实**：原报告建议按币种复用市场对象，这不成立。`resolveFastMarketPrice` 对所有币种返回帧级的 `receivedAt`，按它判断要么永远不复用，要么让没变价的币种保留旧接收时间，10 秒后被判为过期，违反 `docs/hyperliquid-sdk-reference.md:78`「a per-coin staleness check is wrong for this stream」。`useSelectedMarketInfo` 每秒换身份，是「实时价带接收时间」这一设计的固有代价，不算缺陷。
- **修复方案**（复核修订版：只缓存索引，缓存键包含成员与目录身份）：

```diff
--- a/apps/terminal/src/components/trade/chart/use-token-selector.ts
+++ b/apps/terminal/src/components/trade/chart/use-token-selector.ts
-  const searcher = useMemo(
-    () => createSearcher(scopeFilteredMarkets, TOKEN_SELECTOR_SEARCH_CONFIG),
-    [scopeFilteredMarkets],
-  );
+  const catalog = useMarkets();
+  const searcherCacheRef = useRef<{
+    key: string;
+    annotations: unknown;
+    catalog: readonly unknown[];
+    searcher: Searcher<MarketRow>;
+  } | null>(null);
+  const catalogIdentity = [catalog.perp, catalog.spot, catalog.builderPerp] as const;
+  const cachedSearcher = searcherCacheRef.current;
+  if (
+    !cachedSearcher ||
+    cachedSearcher.key !== scopeKey ||
+    cachedSearcher.annotations !== perpAnnotations ||
+    cachedSearcher.catalog.some((part, index) => part !== catalogIdentity[index])
+  ) {
+    searcherCacheRef.current = {
+      key: scopeKey,
+      annotations: perpAnnotations,
+      catalog: catalogIdentity,
+      searcher: createSearcher(scopeFilteredMarkets, TOKEN_SELECTOR_SEARCH_CONFIG),
+    };
+  }
+  const searcher = searcherCacheRef.current.searcher;
（filteredMarkets 继续用当前 scopeFilteredMarkets 的 marketByName 映射回实时行；不做 useMarketsInfoInternal 的结构共享）
```

- **测试用例设计**：

**审计设计**：

`apps/terminal/src/lib/tests/token-selector-wiring.test.tsx`：`vi.mock("@/lib/search")` 包装 `createSearcher` 计数；模拟 `useMarketsInfo` 返回同一批市场名、但每次 rerender 都是价格不同的新数组；打开选择器后 rerender 3 次，断言 createSearcher 只调用 1 次，搜索 "BT" 的结果行显示最新价格。变异：依赖改回 `[scopeFilteredMarkets]`，计数变成 4，失败。`apps/terminal/src/lib/tests/use-markets-info-subscriptions.test.tsx`：推送两帧 fastAssetCtxs，只改 BTC 的 markPx，断言 `getMarketInfo("ETH")` 前后为同一引用、`getMarketInfo("BTC")` 为新引用。变异：去掉复用逻辑，ETH 引用断言失败。

**复核修正**：

token-selector-wiring.test.tsx 的用例可以保留，有两处要补：模拟的 `useMarketsInfo` 每次 rerender 返回成员相同、价格不同的新数组，同时 `useMarkets` 返回同一组目录数组；打开选择器、rerender 3 次后，断言 `createSearcher` 只调用 1 次，搜索 "BT" 的结果行显示最新价格；再让 `useMarkets` 返回新的目录数组（例如改一个 displayName），断言重建 1 次，并且能按新的显示名搜到。变异检查：依赖改回 `[scopeFilteredMarkets]`，计数变成 4；去掉目录身份比较，显示名用例失败。删除「ETH 前后同一引用」那条用例：它钉住的是一个错误的新鲜度语义。

#### P2-12（D3-05）最后标记价缓存在每次标记价变化时整体重写 `localStorage`，过期条目从不清理

- **复核**：成立，P2（偏低）｜**线上**：p42 与 HEAD 相同
- **位置**：
  - `apps/terminal/src/lib/hyperliquid/hooks/useMarketsInfo.ts:410-414` — 每次标记价变化写一次
  - `apps/terminal/src/lib/last-mark-cache.ts:100-125` — 只读时判 TTL；写时展开全部旧条目并同步 setItem
  - `apps/terminal/src/lib/last-mark-cache.ts:28-31` — 跨标签页 storage 事件清空内存快照
  - `apps/terminal/src/lib/tests/last-mark-cache.test.ts:85-96` — 现有用例钉住「同一时刻三次变化写三次」
- **问题机制**：`useSelectedMarketInfo` 的 effect 依赖 `liveMark`，每次变化都调用 `saveLastMark`：只在 `markPx` 与 `oraclePx` 都没变时跳过，否则展开整个 store，`JSON.stringify` 后同步 `setItem`。过期条目只在读取时被过滤，写入时从不删除。每次写入都会在其他同源标签页触发 `storage` 事件、清空它们的缓存，导致它们下次整体重新解析。
- **触发复现路径**：停留在交易页，标记价持续变化；长期使用、开着多个标签页时更明显。
- **影响**：主线程约每秒一次同步写入。复核把影响收窄了：条目数等于用户选中过的市场数，常见是几十条、几 KB，100–200 KB 只是选遍全部市场时的上限。缓存价只在实时价缺失时作占位，执行守卫按 `markPriceStatus` 判断，不影响正确性。
- **修复方案**（原方案，复核认可：最小写入间隔 5 秒，写入时清理过期条目）：

```diff
--- a/apps/terminal/src/lib/last-mark-cache.ts
+++ b/apps/terminal/src/lib/last-mark-cache.ts
@@
+const LAST_MARK_MIN_WRITE_INTERVAL_MS = 5_000;
@@ export function saveLastMark(network: LastMarkNetwork, coin: string, markPx: string, oraclePx?: string) {
     const key = getEntryKey(network, coin);
     const current = snapshot.store[key];
     const now = Date.now();
+    const age = current ? now - current.savedAt : Number.POSITIVE_INFINITY;
+    if (age >= 0 && age < LAST_MARK_MIN_WRITE_INTERVAL_MS) return;
     if (current?.markPx === markPx && current.oraclePx === oraclePx && now - current.savedAt <= LAST_MARK_TTL_MS) {
       return;
     }
-    const nextStore = {
-      ...snapshot.store,
-      [key]: { markPx, oraclePx, savedAt: now },
-    };
+    const nextStore: Store = {};
+    for (const [entryKey, entry] of Object.entries(snapshot.store)) {
+      if (now - entry.savedAt <= LAST_MARK_TTL_MS) nextStore[entryKey] = entry;
+    }
+    nextStore[key] = { markPx, oraclePx, savedAt: now };
```
缓存的价格最多比现在多旧 5 秒（TTL 本来就允许 1 小时），只用于占位，不影响任何守卫。

  > 注意：现有用例「persists actual mark and oracle changes」（`apps/terminal/src/lib/tests/last-mark-cache.test.ts:85-96`）在同一个 `Date.now()` 下连续保存三次并断言写入 3 次，加了间隔后一定会失败，需要在同一变更里有意改写并说明理由。切换到新币种时要保持立即写入。

- **测试用例设计**：

**审计设计**：

`apps/terminal/src/lib/tests/last-mark-cache.test.ts`：`vi.useFakeTimers()`，spy `Storage.prototype.setItem`。用例 1：1 秒内对同一币种用 10 个不同 markPx 调用 saveLastMark，断言 setItem 只调用 1 次；推进 5 s 再调用一次，断言第 2 次写入，且 `loadLastMark` 返回最新值。用例 2：预置 3 条 savedAt 为 2 小时前的条目，写入一条新条目后读取原始 JSON，断言只剩 1 条。变异：去掉写入间隔判断（用例 1 计数为 10），或去掉过期清理（用例 2 剩 4 条），均失败。

**复核修正**：

提议的两个用例有效：10 次不同 markPx 在 1 s 内只写 1 次，推进 5 s 后再写 1 次且读出最新值；2 小时前的条目在写入后被清除。注意该测试文件每个用例用 `installStorage()` 安装存储，并动态 `import` 模块来重置模块级 `cachedStore`，新用例要沿用这个模式，用 `vi.spyOn(Date, "now")` 控制时间，不要直接 spy `Storage.prototype.setItem`，以免与 harness 冲突。另外要同步修改上面那条 3 次写入的旧用例。变异检查：去掉间隔判断，计数变成 10；去掉清理，剩 4 条。

#### P2-13（D3-06）排行榜 Lambda 在比较函数里临时构造 Big，快照刷新后首次排序在百毫秒级

- **复核**：成立，P2（偏低）
- **位置**：
  - `apps/terminal/src/lib/leaderboard/leaderboard-server.ts:426-452` — getSortedIndexes：比较函数内两次构造 Big
  - `apps/terminal/src/lib/leaderboard/leaderboard-server.ts:454-457` — getLeaderboardSortValue 每次 new Big
  - `apps/terminal/src/lib/leaderboard/leaderboard-server.ts:469-474` — CloudFront s-maxage 300 + SWR 降低回源频率
- **问题机制**：`getSortedIndexes` 的比较函数每次都对左右两行调用 `getLeaderboardSortValue`，即两次 `new Big(...)`。结果按快照缓存（最多 26 个排序变体），但快照每 5 分钟刷新一次，每个新快照上每个被请求的排序键都要重算一遍。
- **触发复现路径**：快照刷新后，第一个按某个「周期 × 列 × 方向」组合请求 `/api/leaderboard` 的用户。
- **影响**：复核在 30,000 行上测得比较函数内构造约 181 ms，预解析后约 38 ms（桌面）。响应带 `s-maxage=300`，CloudFront 吸收了大部分请求；15 秒上游截止与函数超时之下余量充足。属于延迟与计费上的小债务。
- **修复方案**（复核修订版：按原下标用数组保存预解析值）：

```diff
--- a/apps/terminal/src/lib/leaderboard/leaderboard-server.ts
+++ b/apps/terminal/src/lib/leaderboard/leaderboard-server.ts
@@ function getSortedIndexes(snapshot: LeaderboardSnapshot, query: LeaderboardApiQuery): Uint32Array {
-  const sorted = new Uint32Array(snapshot.eligibleIndexes).sort((leftIndex, rightIndex) => {
-    const left = snapshot.leaderboard.data[leftIndex];
-    const right = snapshot.leaderboard.data[rightIndex];
-    if (!left || !right) return leftIndex - rightIndex;
-    const compared = getLeaderboardSortValue(left, query).cmp(getLeaderboardSortValue(right, query));
+  const values: (Big | undefined)[] = new Array(snapshot.leaderboard.data.length);
+  for (const index of snapshot.eligibleIndexes) {
+    const row = snapshot.leaderboard.data[index];
+    if (row) values[index] = getLeaderboardSortValue(row, query);
+  }
+  const sorted = new Uint32Array(snapshot.eligibleIndexes).sort((leftIndex, rightIndex) => {
+    const left = snapshot.leaderboard.data[leftIndex];
+    const right = snapshot.leaderboard.data[rightIndex];
+    const leftValue = values[leftIndex];
+    const rightValue = values[rightIndex];
+    if (!left || !right || !leftValue || !rightValue) return leftIndex - rightIndex;
+    const compared = leftValue.cmp(rightValue);
     if (compared !== 0) return query.sortDirection === "descending" ? -compared : compared;
     return left.address.localeCompare(right.address);
   });
```

- **测试用例设计**：

**审计设计**：

`apps/terminal/src/lib/tests/leaderboard-server.test.ts`：`vi.mock("big.js", async (importOriginal) => { const Big = (await importOriginal()).default; let count = 0; const Counted = function (v) { count++; return new Big(v); }; ... })` 统计构造次数。构造 2,000 行合法快照，请求一次 `sortKey=pnl&period=month`，断言 Big 构造次数 ≤ 2,000 + 资格判断的固定开销（每行 2 次），并且返回页与参考实现（测试内按预解析值排序）逐项相同。变异：恢复比较函数内构造，计数约 4 万，失败。

**复核修正**：

用 `vi.mock("big.js")` 给构造计数很脆：Big 既可以 `new Big(v)` 也可以 `Big(v)` 调用，模块里的 `isEligibleLeaderboardRow` 等处也在用，还依赖原型方法和静态属性（roundDown、NE），包装后容易破坏其他断言。建议：（1）行为用例：构造含相同值（检验按地址平手）、正负值、升降序各组合的 2,000 行快照，请求 `sortKey=pnl&period=month` 等几种组合，断言返回页与测试内按预解析值现算的参考结果逐项相同；修复前后都应通过，用来防止回归。（2）结构用例：把排序抽成可注入解析函数的纯函数（例如 `sortLeaderboardIndexes(rows, eligibleIndexes, query, parse = (value) => new Big(value))`，模块内导出），断言 `parse` 调用次数等于 eligible 行数。修复前是约 2 × 比较次数，会失败。不要在 CI 里放耗时基准。

#### P2-14（D4-05）pending 委托与 pending TWAP 两个 store 的持久化与跨标签页同步层逐字重复约 146 行

- **复核**：部分成立，P2（当前没有已分叉的行为，纯维护债务）
- **位置**：
  - `apps/terminal/src/stores/use-pending-order-store.ts:205-350` — 持久化函数
  - `apps/terminal/src/stores/use-pending-twap-store.ts:110-256` — 同一套函数
  - `apps/terminal/src/stores/use-pending-order-store.ts:538-556` — storage 监听与跨标签页归属
  - `apps/terminal/src/stores/use-pending-twap-store.ts:380-398` — 同上
  - `apps/terminal/src/lib/tests/pending-order-store.test.ts:378-460` — 已有的持久化用例
  - `apps/terminal/src/lib/tests/pending-twap-store.test.ts:161-265` — 对称的持久化用例
- **问题机制**：把 Order/Twap 名字归一后做 diff，`apps/terminal/src/stores/use-pending-order-store.ts:205-350` 与 `apps/terminal/src/stores/use-pending-twap-store.ts:110-256` 只剩两行注释不同，`storage` 事件监听块也完全相同。这两个 store 承载已签名动作的「结果不明」状态（ADR 0019、跨标签页通知收尾），它们的持久化语义（损坏条目删除、配额失败回退内存、旧键迁移、事件前缀过滤）要靠手工保持两份一致。
- **触发复现路径**：以后只修其中一个 store 的持久化缺陷，另一个没有同步修改。
- **影响**：两类待确认动作在跨标签页、刷新和存储异常下的行为可能悄悄分叉，这正是 2026-11-12 P2-11（「确认中」通知永不收尾）那类问题的复发路径。复核核对过，`pending-order-store.test.ts` 与 `pending-twap-store.test.ts` 目前两侧对称。
- **修复方案**（复核修订版）：

新建 apps/terminal/src/lib/storage/persisted-submission-collection.ts，签名为 `createPersistedSubmissionCollection<T extends { env: string; user: string; id: string; createdAt: number }>({ prefix, legacyKey, schema, migrateLegacy })`，返回 `{ read(failClosedOnInvalidRecord?), write, remove, merge, equal, subscribe(storage, onChange) }`。subscribe 只封装 storage 事件的前缀过滤、遇到 legacyKey 先迁移、读取后比较再回调；add 路径里「write 返回 false 就抛各自的 PersistenceError」留在各 store。两个 store 删除原来的 8 个函数和监听块，存储键与归属前缀保持不变。

- **测试用例设计**：

**审计设计**：

新建 apps/terminal/src/lib/tests/persisted-submission-collection.test.ts，用 describe.each 跑两组配置（order 的 schema/prefix 与 twap 的 schema/prefix），沿用 pending-submission-tab-ownership.test.ts 里的 MemoryStorage。用例：损坏 JSON 与 schema 不符的条目被跳过，其余条目保留；setItem 抛 QuotaExceededError 时 write 返回 false、内存状态不变；其他前缀的 storage 事件不触发回调；key === null（clear）时重新读取；旧键迁移执行两次结果相同，并删除旧键。必须抓住的变异：只在 TWAP 侧把前缀过滤改成 `startsWith(STORAGE_KEYS.PENDING_ORDERS)`；或去掉一侧 write 的 try/catch。参数化后任一侧变异都会变红。

**复核修正**：

describe.each 参数化两套配置的思路可行，能把「只改一侧」的变异抓出来；但已有的 pending-order-store.test.ts 和 pending-twap-store.test.ts 应保留，作为端到端回归。用例要更正：(a) 损坏 JSON 和不符合 schema 的条目应被删除（断言 storage.getItem(key) === null），failClosedOnInvalidRecord 模式下应返回 null；(b) 写入失败要分两种：add 时 setItem 抛错或回读不一致，要抛 Pending*PersistenceError，内存状态不变；mark / resolve 时写入失败，内存仍要更新（现有代码忽略返回值）。原设计写的「write 返回 false、内存状态不变」只适用于 add。

#### P2-15（D4-06）两个真实的导入环，其一经扇入很高的 `@/lib/hyperliquid` 桶文件；桶文件对 `useDeposit` 的转出已无使用者

- **复核**：成立，P2（两个环目前运行时安全）
- **位置**：
  - `apps/terminal/src/hooks/wallet/use-wallet-session.ts:10-15` — 从桶导入
  - `apps/terminal/src/lib/hyperliquid/index.ts:246` — 没有使用者的 useDeposit 转出
  - `apps/terminal/src/lib/hyperliquid/use-deposit.ts:48` — 导入 useWalletSession
  - `apps/terminal/src/lib/hyperliquid/hooks/MarketsInfoProvider.tsx:4` — 导入 useMarketsInfoInternal
  - `apps/terminal/src/lib/hyperliquid/hooks/useMarketsInfo.ts:31` — 导入 useMarketsInfoContext
  - `apps/terminal/src/lib/tests/root-route-transition.test.tsx:16` — 直接从 MarketsInfoProvider 导入 useMarketsInfoContext，迁移时要保留转出
- **问题机制**：复核用只读脚本对 921 个终端生产文件求值导入图的强连通分量，得到恰好两个环：(a) `use-deposit.ts` → `lib/hyperliquid/index.ts`（桶）→ `use-wallet-session.ts` → `use-deposit.ts`；(b) `MarketsInfoProvider.tsx` ↔ `useMarketsInfo.ts`。两个环里对方的绑定都只在函数体内使用，所以目前运行时安全。但环 (a) 把 149 处扇入的桶文件和 1,998 行的存款 hook 绑在一起，而桶里第 246 行（`apps/terminal/src/lib/hyperliquid/index.ts:246`）对 `useDeposit` 的转出没有任何生产或测试导入（两个生产调用方都直接导入 `@/lib/hyperliquid/use-deposit`）。仓库只有块级环检查（`scripts/check-client-chunk-cycles.mjs`），没有模块级的。另有 187 个测试文件 mock 这个桶，其中约 156–173 个整体替换（统计口径不同）。
- **触发复现路径**：有人在环上的模块顶层加一行立即执行的代码（例如顶层读取对方导出的常量），在环的求值顺序下会拿到未初始化的绑定（TDZ），启动白屏只在某种导入顺序下出现。
- **影响**：目前没有运行时故障，属于稳定性余量问题；整体 mock 也让测试与真实实现之间的漂移难以发现。
- **修复方案**：

```diff
--- a/apps/terminal/src/lib/hyperliquid/index.ts
+++ b/apps/terminal/src/lib/hyperliquid/index.ts
@@ -246 +245,0 @@
-export { type DepositStatus, type UseDepositResult, useDeposit } from "./use-deposit";
```
新建 apps/terminal/src/lib/hyperliquid/hooks/markets-info-context.ts，导出 `MarketsInfoContext = createContext<UseMarketsInfoReturn | null>(null)` 和 `useMarketsInfoContext()`（UseMarketsInfoReturn 用 `import type` 从 ./useMarketsInfo 导入）。useMarketsInfo.ts:31 改为从 ./markets-info-context 导入。MarketsInfoProvider.tsx 从 ./markets-info-context 导入 MarketsInfoContext，并保留 `export { useMarketsInfoContext } from "./markets-info-context";`，现有导入路径不变。

- **测试用例设计**：

**审计设计**：

新建 apps/terminal/src/lib/tests/module-import-cycle-contract.test.ts：用 harness/module-graph.ts（或 TypeScript 编译器 API）构建 apps/terminal/src、packages/hl-react/src、packages/ui/src 的值导入图，跳过 import type、全部为 type 的列表和 routeTree.gen.ts，用 Tarjan 求强连通分量，断言没有大小 >1 的分量（如需例外，登记文件对与原因）。另加一条：packages/** 不得导入 apps/**。必须抓住的变异：恢复 index.ts:246 的转出，或在 useMarketsInfo.ts 里重新从 MarketsInfoProvider 导入，都应变红。

**复核修正**：

模块级环契约的设计可行：恢复 index.ts:246，或在 useMarketsInfo.ts 里重新从 MarketsInfoProvider 导入，都会变红；在当前代码上它会先因为这两个环变红。补三点：(1) 跳过 `import()` 动态导入与 `import type`；纯副作用导入 `import "x"` 要算作值边。(2) routeTree.gen.ts 与 router.tsx 之间是类型导入，按规则本来就会跳过，不必硬编码例外。(3) packages/** 不得导入 apps/** 的断言要按解析后的路径判断，不能只看字符串前缀。

---

## 3. 已知未决项与历史问题复核

### 3.1 已登记、仍未关闭的事项（不计入新发现，但影响整体风险）

| 事项 | 来源 | 当前状态（2026-11-29 按现行代码复核） |
| --- | --- | --- |
| WebSocket 连接数：每标签页最多 5 条，官方每 IP 10 条；连接池每分钟 24 次新建，官方每 IP 30 次；终端不识别「Cannot open more than」 | 2026-11-12 审查 P2-21；ADR 0050 补记 | 仍未处理，交运营方决定。`packages/hl-react/src/subscriptions/l2-book-transport-pool.ts:40-41` 为 `MAX_CONNECTIONS = 4`、`MAX_NEW_CONNECTIONS = 24`，全仓 grep 没有该拒绝原因的识别 |
| `/api/*` 是否加 WAF 速率规则 | 2026-11-12 审查 P1-3 后续；2026-11-14 交接 | 待运营方决定。`deploy/cloudfront/distribution-config.mjs:327` `WebACLId: ""`。与 P2-02、P2-03 直接相关 |
| 轮换 IPdata 密钥；发布 IAM 策略仍含 `lambda:GetFunctionConfiguration`（可读到环境变量）；入库的 IAM JSON 含 AWS 账号标识（仓库自 2026-11-13 起公开） | 2026-11-12 P2-7、P3；2026-11-19 待决清单 | 脚本已不再打印环境变量；密钥轮换与 IAM 收紧仍待运营方决定 |
| 发送、划转、充值的「展示 → 提交」渲染级核对测试 | `docs/confirmation-surfaces.md` 资金弹层一行 | 仍未做。涉及金额与收款地址，是最该补的一类集成测试；提现有 `deposit-modal-withdrawal-routing-guard.test.tsx` 部分覆盖 |
| P2-19 巨型组件与双端重复 | 2026-11-12 审查 P2-19 | 仍未处理。`orders-tab.tsx`（1,756 行）与 `mobile-orders-tab.tsx`（1,532 行）在不少于 6 行的相同片段里共有 617 行，15 个同名内部函数逐字相同（包括撤单执行守卫）；`trade-panel.tsx` 与 `mobile-trade-view.tsx` 有 486 行相同片段，`assertModifyExecution` 两侧已不同 |
| Gemini 终审第 3 轮延后的 CCTP 通知同步三条 | 2026-11-19 总记录 | 第 1 条（弹窗状态屏确认后页面级终态通知不收回、切换语言时重新弹出）复核为仍然存在（`apps/terminal/src/components/trade/tradebox/cctp-deposit-tracking-notifier.tsx:84-128`）；第 2、3 条本次没有复核 |
| 普通撤单（`cancel`、`cancelByCloid`）是否设入队等待上限 | ADR 0053 决策 4；2026-11-19 待决 | 代码与 ADR 一致（`packages/hl-react/src/internal/exchange/request-scheduler.ts:198-200` 对撤单不设上限），属于待决策项，不是缺陷 |
| 显式 Agent 审批签名返回之后、发送之前的锁排队不接收取消信号 | 2026-11-23 交接记录后续 | 仍未处理（`apps/terminal/src/hooks/wallet/use-explicit-agent-approval.ts:262-277` 不传 signal），P3 |
| 地区无法核实时，无名交易连接 Agent 是否拒绝授权；`CHART_LIBRARY_TOKEN` 的权限范围 | 2026-11-19 待决清单 | 待运营方决定；代码符合 runtime-guardrails §2 的退出规则 |
| account-tables、mobile-history-cards 浏览器套件不在 CI | `docs/runtime-guardrails.md` §9 | 已登记为「not yet part of the CI browser shards」，仍不在 CI |
| 发布从不 `--delete`，桶内旧文件只增不减 | 2026-11-12 P3 | 第三波之后仍未处理 |
| 线上 Lambda 的超时、内存与账户并发配额；排行榜刷新时同时解析 34.5 MB 与 14.2 MB 数据集的内存余量 | ADR 0006；2026-11-13 第三波 | 都没有用 AWS 核实（运维待办） |
| 统一账户权益口径，以及市价单在执行守卫处的最低名义金额 | 2026-11-19 order-math 待证实 | 仍待证实，本次没有新证据 |

### 3.2 待证实（本次提出或沿用，需要真机、真实浏览器或线上配置才能下结论）

- **配对私钥在 URL 片段里**：`#sairn-mobile-sync=` 片段在 `replaceState` 之前可能进入浏览器全局历史，并经 Chrome Sync 或 iCloud 同步到别的设备；而 Agent 在交易所的有效期是 30 天，远长于载荷 2 分钟的导入窗口。ADR 0015 D8 有意这样设计（与官方终端一致），但没有分析历史同步。需要在真机浏览器上验证；如果成立，应用内扫码器（`apps/terminal/src/components/trade/components/mobile-agent-qr-scanner.tsx:273` 的 `window.location.assign`）可以改成在内存里交给配对路由。
- 〔公开版删去〕一条关于边缘请求头的待证实线索；CloudFront 对 `/api/geo` 的 503（`no-store`）是否按默认 10 秒做错误缓存。
- Privy 控制台是否启用了 HttpOnly cookie（当前 CSP 已强制脚本哈希，全仓没有 `dangerouslySetInnerHTML`、`innerHTML` 或 `eval` 汇点）。
- 〔公开版删去〕一条关于图表 iframe 如何渲染外部文本的待证实线索，需要拿到授权库后检查。
- `allDexsAssetCtxs` 回退频道的 512 KiB 载荷上限：按每个 ctx 约 450 B 估算，perp 资产（含 HIP-3）增长到约 1,100 个时，帧会被当作超大帧丢弃（只在不支持 `deflate-raw` 或紧凑频道失败时使用）。

### 3.3 历史问题复核为已修复（本次在现行代码上确认）

| 历史问题 | 复核依据 |
| --- | --- |
| 2026-11-12 P1-1：下单前法律复核可被无限期暂停 | `packages/hl-react/src/internal/exchange/legal-execution.ts:62-84` 改为 `networkMode: "always"`、`retry: false`，外加 10 秒 `Promise.race` 上限，并响应 abort 信号 |
| P2-9：撤单结果不明时一律报「已取消」 | `apps/terminal/src/components/trade/order-reconciliation.tsx:145-148` 对未被接受的撤单调用 `verifyCancellation`，按 `orderStatus` 区分被撤、已成交与未知 |
| P2-11：另一标签页留下永不结束的「确认中」通知 | `apps/terminal/src/components/trade/order-reconciliation.tsx:221` 调用 `withdrawNotificationsSettledElsewhere` |
| P2-13：外部钱包签名后不恢复签名地址 | `packages/hl-react/src/wallet.ts` 的 `assertTypedDataSignedBy`；`external-agent-signer.ts`、`privy-legal-signer.ts`、`owner-signer-client.ts` 都已接入 |
| P2-14：扫码导入页不显示账户、不提示会替换会话 | `apps/terminal/src/routes/mobile-agent-sync.tsx:190-198` 已显示账户并给出 `replacesSession` 警告 |
| P1-3：`/api/geo` 没有限流 | `geo-api.ts` 有按 /24、/48 的单网络额度和每实例总预算，失败时写日志（总量仍受 Lambda 并发约束，见 P2-02） |
| P3：Agent 记录用严格 schema，旧版本标签页会删掉新版本写入的密钥 | `agent-storage.ts` 用 `KNOWN_AGENT_RECORD_FIELDS` 保留未知字段并原样写回 |
| P1-4：CI 只跑手选清单 | `terminal-tests.yml` 两片跑全部终端 Vitest，`scripts/ci-workflows.test.mjs` 钉住不许过滤（浏览器规格的盲区见 P2-07） |

---

## 4. 分批修复路线图

排序原则是「最小改动成本 × 最大风险收益」。按 AGENTS.md：签名、下单、资金相关的改动各自单独开 PR；每个 PR 跑对应的契约测试组和改动文件的 Biome 与 typecheck；推送、开 PR、改 AWS 或 GitHub 设置都要先征得运营方同意，一次同意只对一个动作有效。

### Batch 1：纯代码、改动小、收益直接（建议 1–2 个工作日，6–7 个 PR）

| 顺序 | 条目 | 改动规模 | 收益 | 验证 |
| --- | --- | --- | --- | --- |
| 1 | **P1-01** 历史翻页共享节流器：资金费页面与导出接入，TWAP 导出迁入同一预算；账本导出与成交导出顺带接入 | 新增 1 个文件，修改 4–5 个文件 | 去掉线上唯一的 P1：导出不再让下单、撤单收到 429 | 新增 `funding-history-pacing.test.ts`（假时钟，任意 60 秒窗口权重 ≤ 720）；`funding-history.test.ts`、`user-fills.test.ts`、`history-csv-twap.test.tsx`；数字与日期格式化分组 |
| 2 | **P2-01** 恢复宿主的两条查询只在 Review 弹层打开时启用 | 1 个文件 | 每个可见标签页省下约 20% 的 IP 配额，与第 1 项叠加后余量明显变大 | 宿主组件测试：弹层关闭时 0 次请求，打开时按 5 秒轮询；确认面分组 |
| 3 | **P2-03** 错误上报的单客户端限额键归一到 IPv4 或 IPv6 /64 | 1 行加 1 行注释 | 单个 /64 无法让监控致盲 | `client-error-report-server.test.ts` 新增同一 /64 与 IPv4 映射用例 |
| 4 | **P2-06** 资产占位记录解析失败即删除自愈，更高版本只读不删 | 1 个文件 | 消除「清站点数据才能恢复」的死锁形态 | `order-asset-lock.test.ts` 新增三条用例；下单与确认面分组 |
| 5 | **P2-04（最小修复）** 活跃 TWAP 在市价平仓与反手里改报 `active-twap`，同步改 3 处被钉住的测试断言 | 2 个 hook、2 个测试文件 | 用户不再被误导去反复重试 | `position-market-close-submit.test.tsx`、`position-reverse-submit.test.tsx`；确认面分组 |
| 6 | **P2-08** `resolve-client-asset.test.mjs` 接入 `terminal-tests`；两个测试工作流的 `paths` 补上 `fetch-chart-library` | 2 个工作流文件 | 发布门禁有回归测试 | `node --test scripts/ci-workflows.test.mjs` |
| 7 | **P2-15（环 a）** 删除 `apps/terminal/src/lib/hyperliquid/index.ts:246` 的死转出；**P2-02（文档部分）** 更正 ADR 0007 第 28 行 | 1 行代码加 1 段文档 | 拆掉存款 hook 与桶文件之间的环；文档与事实一致 | typecheck 与全量终端 Vitest；文档改动跑 `git diff --check` |

### Batch 2：需要运营方决定、AWS 操作，或改动面较大

| 顺序 | 条目 | 前置条件 | 说明 |
| --- | --- | --- | --- |
| 1 | **P2-02（AWS 部分）** 与 `/api/*` WAF 决定一起处理：申请提高 Lambda 并发配额，给接收器预留并发 2，处置公开的函数 URL；之后再加只读的并发检查 | 运营方逐项批准 AWS 改动 | 消除「刷一个公开 URL 就能让全站交易失败关闭」的单点 |
| 2 | **WebSocket 连接上限**（已知待决）：识别「Cannot open more than」并提示关闭其他标签页；评估把订单簿连接池收进共享连接或降低每标签页上限 | 运营方决定 | Top 5 第 3 条 |
| 3 | **P2-07** 5 个浏览器规格进入 CI，并在 `ci-workflows.test.mjs` 加「每个 `.pw.ts` 要么被 CI 选中、要么在文档登记为只在本地运行」的检查 | 先用 `workflow_dispatch` 在 Linux 上试跑两片 | 布局契约在 PR 上有兜底 |
| 4 | **资金弹层「展示 → 提交」集成测试**（已知缺口）：发送、划转、充值渲染真实弹窗、走真实提交路径，比较显示值与发送值 | 无 | 金额与收款地址最该补的测试 |
| 5 | **P2-05** 跨链桥原生代币的 gas 余量 | 在打开 `VITE_LIFI_BRIDGE_CREATE_ENABLED` 之前必须完成 | 新文案需要抽取并补齐全部语言的译文 |
| 6 | **P2-09** 契约改为按元素判定，并解析命名的处理函数；同步更正 `docs/number-format-setting.md:12` | 无 | 契约要先在现行代码上零误报 |
| 7 | **P2-10、P2-11、P2-12、P2-13** 性能项 | 无 | 可以合批；P2-12 要有意改写一条既有用例 |
| 8 | **P2-04（重构）、P2-14、P2-19** 抽取持仓动作共享守卫、`createPersistedSubmissionCollection`、桌面与手机委托页签的共享层 | 负责人先确认 TWAP 检查、快照年龄等口径并写进文档 | 每次抽取前后跑同一组参数化对照测试 |
| 9 | **P2-15（环 b 与模块级环检查）** | 无 | 环检查要覆盖 `packages/hl-react` 与 `packages/ui` |

### Batch 3（建议）：对本次未覆盖的高风险区域做第二轮只读审计

范围见第 5 节，优先级依次为：手动存款执行链（`use-deposit.ts`、`deposit-session-attempt.ts`）与 CCTP 恢复扫描、自动存款宿主（ADR 0040）、Scale 与 TP/SL 下单的逐档金额与舍入、Vault/质押/Earn 控制器的最大额计算、Agent 注册与 builder fee 宿主内部的尝试计数，以及桌面与手机撤单改单代码的逐行一致性。这些区域在 2026-11-19 至 11-23 已经过多轮 Codex 与 Gemini 审查，但本次没有逐行复核。

---

## 5. 覆盖范围与限制

### 5.1 已深读的主链路

- **下单与对账**：`use-order-submit` → `use-order-confirmation` → `useExchange` → `request-scheduler` → SDK `_shell`/`execute` → `order-reconciliation`，包括 `legal-execution`、`server-clock`、`cross-tab-nonce-manager`、`order-asset-lock`、`entry-execution-guard`。
- **持仓动作**：市价平仓、平全部、反手、限价平仓、TP/SL、逐仓保证金、杠杆。
- **撤单、改单与 TWAP 终止**：以桌面版为主。
- **资金**：提现、发送、现货兑换，以及跨链桥的金额与报价。
- **服务端与边缘**：geo、推荐 geo、排行榜、错误上报、CSP 接收器、Lambda 适配层、CloudFront Functions、响应头策略、静态页中间件。
- **签名与密钥**：Agent 存储、会话、扫码导入、签名后的地址恢复、session-provider（ADR 0058）。
- **实时数据层**：订阅 store、累积流上限、订单簿连接池、压缩频道。
- **历史与仪表盘的数据获取**：资金费、成交、账本、Vault、排行榜。
- **CI 与测试**：全部工作流，以及测试与模块的静态映射。

### 5.2 未覆盖或只抽查

- `lib/hyperliquid/use-deposit.ts`（1,998 行）与 `deposit-session-attempt.ts` 的签名后单次等待与短尾闸门、`lib/trade/cctp-deposit*.ts` 的恢复扫描与结清存储、`embedded-deposit-auto-bridge.tsx`。
- `order-intent.ts` 后半与 `orders.ts buildOrders` 的 Scale 逐档拆分与舍入、`buildPositionTpSlUpdatePlan` 的金额。
- Vault、质押、Earn 控制器与 `domain/earn.ts` 的最大额；`domain/trade/balances.ts`、`account-overview.ts`、`lib/trade/account-ledger.ts` 的账户数学；`use-referral-actions.ts`。
- `use-agent-registration.ts`、`use-builder-fee-approval.ts`、`unified-account-auto-setup.tsx` 宿主内部的尝试计数与锁内复读；`agent-registration-session.ts`（1,115 行）只抽查了与安全相关的入口。
- `twap-reconciliation.tsx` 与 `use-pending-twap-store.ts` 的基线匹配；`mobile-orders-tab.tsx` 与桌面版的逐行一致性。
- `tradingview-chart.tsx` 的重建生命周期、`transport-monitor.ts`/`health.ts` 的定时器清理（ADR 0050 已多轮审查）、Service Worker 的网络优先路径。
- 契约测试只逐行审了 `locale-format-contract`；`deploy.mjs`（1,434 行）只做了 grep 级检查；`apps/website` 只看了 CSP 与唯一的 `innerHTML` 汇点。
- TradingView 授权库（不在仓库里，ADR 0054）、线上 AWS、Privy、IPdata 的实际配置、真实钱包、真机与真实多标签页行为。

### 5.3 方法上的限制

- 所有结论都来自读代码。复核代理默认以「证伪」为目标，并修订了 7 条的触发条件或修复方案；主会话只对 P1-01、P2-01、P2-04、P2-05、P2-06 以及 WebSocket 连接上限这一已知项做了二次源码核对。
- 性能数字来自桌面上用仓库自带的 big.js 7.0.1 做的只读 `node -e` 微基准，手机上的实际耗时没有测量。
- 测试与模块的映射来自静态导入图。经桶文件到达的模块只记在桶的名下；凡是判为「有测试」的都用导出名再核对过。
- 本报告只对 `5da0eb3c` 有效。修复落地后要以对应测试的实际运行结果为准，不能把本报告当作已修复或已发布的证据。
