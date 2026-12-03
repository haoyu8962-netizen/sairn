<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-deep-audit-readonly",
  "date": "2026-12-03",
  "title": "只读深度体检：6 条泳道、独立反驳与 H-08 文档漂移修复",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "hyperliquid-api", "wallet-onboarding", "account-funding", "order-entry", "jurisdiction-marketing", "docs-governance"],
  "summary": "运营方要求对 a063a5cd 做只读、证据驱动的深度体检（历史假闭环与回归、可触发缺陷、SDK 与外部协议使用）。多代理工作流跑 6 条泳道（15 个子泳道加 5 个补查区域），每条 P0–P2 候选由独立反驳者核查：P0、P1 为 0；P2 确认 4 条（条款点名的缅甸与乌克兰被占领区不在终端地区名单；手机切底部页签让已确认订单以 inactive 失败并误报；API 钱包页把发送前被拦下的失败报成可能已成功；同一 owner 短暂重连清掉未下载的一次性私钥）；另有约 74 条未经反驳的 P3 线索。同一提交修复 H-08 三处文档漂移（AGENTS.md 的 expiresAfter 受延迟保护开关控制、ADR 0057–0060 与三份专题文档的合入发布状态、ADR 0006 决策 7 的过期引用），只改文档。审计未运行任何测试、构建、浏览器、真机或真实钱包。",
  "thread": null,
  "baseCommit": "a063a5cdac031eb7e80973516aa85f8990a4d3ed",
  "commits": [],
  "sources": [
    { "path": "apps/terminal/src/config/geo.ts" },
    { "path": "legal/terms.md" },
    { "path": "apps/terminal/src/components/trade/mobile/mobile-trade-view.tsx" },
    { "path": "apps/terminal/src/domain/trade/order/entry-execution-guard.ts" },
    { "path": "apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts" },
    { "path": "apps/terminal/src/hooks/wallet/use-explicit-agent-approval.ts" },
    { "path": "packages/hl-react/src/clients.ts" },
    { "path": "apps/terminal/src/client.ts" },
    { "path": "docs/confirmation-surfaces.md" },
    { "path": "docs/work-memory/sessions/2026-11-30-cloudfront-release-p43.md" },
    { "path": "docs/work-memory/sessions/2026-12-02-origin-main-twap-merge.md" },
    { "path": "launch-review-2026-07-21.md" },
    { "path": "launch-review-2026-07-30-round2.md" },
    { "path": "review-a2e6c5b2.md" }
  ],
  "supersedes": []
}
-->
# 只读深度体检：6 条泳道、独立反驳与 H-08 文档漂移修复

## 背景与范围

同步记录，2026-12-03，Claude Code 会话，任务标识未取得（`thread: null`）。

运营方的要求：
- 对当前代码库做只读、证据驱动的深度体检，查三类问题：历史遗留未查到位、假闭环或已回归的错误；真实可触发的功能缺陷；第三方 SDK 与外部协议使用不规范。
- 审计阶段严格只读，唯一允许运行的辅助命令是 `pnpm memory:index`。
- 已修复且未回归的问题、AGENTS.md 与现行 ADR 登记的取舍不得上报；无法静态确认的一律标「未核验」。
- 证据优先级：L1 当前源码加锁定依赖与 `patches/`，L2 AGENTS.md、现行 ADR 与专题文档，L3 仓库参考与在线官方文档。

审计范围的占位没有填写，按「全部 6 条泳道」执行。运营方审阅报告后，要求把报告落盘，并在同一个纯文档 PR 里修复报告中的 H-08。

基线：
- 审计时本地 `main` 等于本地 `origin/main`，都是 `a063a5cd`；审计期间没有 fetch。落盘前按手册 `git fetch origin`，`origin/main` 仍是 `a063a5cd`。
- 最新发布 `cloudfront-2026-11-30-p43`（`13ec6b9d`），其后 `main` 上有 154 个提交没有发布。
- 落盘时开放的 PR 是 #67、#68。

编排：
- 用一次多代理工作流完成：3 路代理先把 2026-10-30 至 12-03 的审计与修复记录整理成 335 条已知台账，供各泳道去重。台账只照记录原文整理，没有逐条复核。
- 15 个子泳道并行审计。各泳道交付后，由一个完整性评审找出 5 个漏看的区域补查：边缘层与 `/api/geo`、质押、API 钱包页、仓位风险参数编辑器、K 线实时流与增量 l2。
- 原设计是每条 P0/P1 候选派 3 个视角不同的反驳者，过半判为不成立即剔除。本轮没有 P0/P1 候选，所以没有触发。每条 P2 候选由 1 名综合视角的反驳者独立读码核查，P3 不做反驳。
- 主会话对 4 条确认的 P2 逐行复核过源码。

## 结论与依据

### 统计

| 严重度 | 数量 | 说明 |
| --- | --- | --- |
| P0 | 0 | 没有发现资金损失、错误签名或越权路径 |
| P1 | 0 | 没有发现核心流程的确定性故障 |
| P2 | 4 | 10 条 P0–P2 候选中：4 条确认，4 条降为 P3，2 条证伪 |
| P3 | 约 74 | 各泳道自报 73 条，加反驳降级 4 条，去掉 3 组跨泳道重复（L2a-02 与 L1b-02、L2b-04 与 L1c-03、L4b-01 与 L2b-02）。**未经独立反驳** |

### P2-1（H-01，历史欠账，仍未修）：条款点名的缅甸与乌克兰被占领区不在终端地区名单

- **位置**：
  - `apps/terminal/src/config/geo.ts:9` 的名单是 `["US","CN","CU","IR","KP","SY"]`；
  - `geo.ts:13-15` 的地区表只有 `CA: ["ON"]`；
  - `legal/terms.md:96` 点名了 Crimea、Myanmar、Donetsk、Luhansk；
  - `apps/website/scripts/check-terminal-release.mjs:20` 与 `:69-70` 对 `MM` 只打印警告，完全不检查 UA 区域。
- **历史来源**：`launch-review-2026-07-21.md:91`、`launch-review-2026-07-30-round2.md:27/92`（B6）、`review-a2e6c5b2.md:160`，以及 `docs/website-plan.md:361` 的 T4（拟议）。B6 的另外 3 个子缺口已修，只剩这一项。p43 与 HEAD 的 `geo.ts` 没有差异，所以线上同样存在。
- **影响**：对 ipdata 判为 `MM`，或判为 `UA` 且带被占领区区域的访客，本终端的地区闸门不生效。被放行的有：新开仓、Swap、Send、入金与提款、命名 Agent 授权。
- **影响边界**：执行签名动作前，交易所的 `legalCheck` 仍是第二层（`packages/hl-react/src/internal/exchange/legal-execution.ts`）。交易所是否拦截这些 IP，在线未核验。所以实际影响是：本终端自己的合规控制与条款 §2.2 不一致，界面先放行、执行时可能才失败。
- **修复方向**：
  - `MM` 加入国家名单；
  - UA 被占领区按 ipdata 的 `region_code` 实际格式加入地区表，格式未核验，缺区域时会走 fail-closed；
  - 发布检查改为名单与条款不一致就报错，并核对 UA 区域。
- **反驳者核查**：成立，P2。

### P2-2（N-01）：手机已确认的订单，在提交前窗口内切走「交易」页签，会因 `inactive` 失败并误报

- **位置**：
  - `mobile-terminal.tsx:82` 写的是 `active={activeTab === "trade"}`，交易页签用 `invisible` 保持挂载；
  - `mobile-trade-view.tsx:400-401` 的渲染体与 `:445-450` 的 effect 都把 `orderExecutionStateRef.current.active` 写成 false；
  - `entry-execution-guard.ts:283`：`if (!state.active) failEntryExecution("inactive")`；
  - `order-submission-feedback.ts:138-140` 把 `inactive` 映射为 `market-context-mismatch`；
  - `packages/hl-react/src/hooks/useExchange.ts:276` 在调度回调里第二次执行守卫；
  - 对照：桌面 `trade-panel.tsx:325-330` 只在卸载时写 false。
- **触发**：
  1. 确认后弹窗即关，或「跳过确认」时直接执行，提交进入后台；
  2. 后台在等执行路径上的 `legalCheck`（缓存 30 秒，过期后最长 10 秒）、串行请求调度器或会话 Web Lock；
  3. 这期间用户点底部导航切到 Markets 或 Account；
  4. 第二次执行守卫读到 `active=false`，订单没有发出；
  5. 通知写「Order market context does not match the submitted asset.」。
  TWAP 的守卫也有同样的问题。
- **违反的契约**：`docs/confirmation-surfaces.md:24` 第 6 条明确允许提交期间切换移动端底部导航，并以「普通下单的提交器常驻在下单面板里」作为合规依据。这条没有登记为取舍。同根因的跨断点变体是 KB-77，仍待运营方裁定。
- **反驳者更正**：普通下单的资产锁用的是 `ifAvailable`，锁忙时直接报 blocked，不会等锁。
- **修复方向**：把执行守卫用的提交有效性与页签可见性分开，在点击时冻结；为 `inactive` 配独立文案。
- **回归测试**：渲染真实的 `MobileTerminal`，在法律复核挂起时切页签，断言恰好发出一次请求，或反馈不是 `market-context-mismatch`。

### P2-3（N-02）：API 钱包页把签名或发送前就被拦下的失败，报成「可能已成功、请勿重发」

- **位置**：
  - `use-api-wallet-controller.ts:377-384`：非白名单错误一律进入对账；
  - `:711-716`：白名单只有 `ApiRequestError`、`ValidationError`、`ExchangeActionDeadlineError`；
  - `:411-421`：只有 `conflict` 时才设置 `failure`；
  - `use-explicit-agent-approval.ts:180-217`：首次法律检查与签名前 `forceFresh` 复核会抛错；
  - `api-wallet-action-modal.tsx:296-320`：unknown 的提示文案；
  - `api-wallet-page.tsx:37`：没有协议门控，ADR 0033:102 也把它列为不门控的页面。
- **触发**：
  1. 用户在 API 钱包页确认授权或移除；
  2. 法律检查抛 `LegalActionNotAllowedError`（未接受条款、被拦、10 秒内无结果或断网），或签后恢复的地址不是 owner（`WalletAccountMismatchError` 被 SDK 包进 `AbstractWalletError.cause`）；
  3. 错误不在白名单里，于是进入 8 次 `extraAgents` 对账，必然看不到变化，落到 unknown，没有原因；
  4. 弹窗写「The signed request may have succeeded… Do not submit it again」；
  5. 用户只能关窗、丢掉本地私钥后重来，未接受条款的用户始终看不到「先接受条款」。
- **违反的契约**：ADR 0053 与 AGENTS.md 要求报告 nothing was signed or sent；ADR 0024 要求保存分类后的失败；`docs/api-wallet-redesign-notes.md:72` 只把 unknown 留给已签名、已发送但响应丢失的请求。
- **反驳者更正**：截止超时这条子论断已经登记（ADR 0053:91），正文会显示「Nothing was signed or sent」，只剩标题与签名步骤的措辞，属于 P3。identity-changed、wallet-mismatch、in-flight 三条主要靠竞态触发，可达性很低。
- **修复方向**：先用 `isExchangeRequestStoppedBeforeSending`、`LegalActionNotAllowedError`、`WalletAccountMismatchError`（含 `cause`）判断请求是否在发送前停下；命中时回到 review，并带上分类后的原因，不进对账。

### P2-4（N-03）：API 钱包页在同一 owner 短暂重连时，中止在途授权，并清掉未下载的一次性私钥

- **位置**：
  - `use-api-wallet-controller.ts:161-168`：`identityKey` 一变，就 abort lease，并清空 `credentialRef`、`generatedAddress`、`activeAction`；
  - `:107-113`、`:127-133`、`:718-725`：地址缺失时，身份键写成 `disconnected` / `no-signer`；
  - `use-wallet-session.ts:102`：`signerReady` 要求 `!isReconnecting`；
  - 正确做法的参照：`use-funds-session-key.ts:24-41`。
- **触发源**：
  - `@privy-io/wagmi` 4.0.17 的 `useSyncPrivyWallets` 在 wallets 或 user 引用变化时调用 `reconnect()`，`@wagmi/core` 3.0.0 会先写成 reconnecting（`docs/runtime-guardrails.md:193-214`）；
  - 钱包 provider 断开后又恢复（实践指南 E2）。
  回到同一账户后，这些状态没有任何恢复路径。
- **影响**：
  - 授权成功后、下载私钥之前发生：链上 Agent 已占名额，私钥无声丢失，绕过了 `closeAction`（`:255-261`）「成功未保存禁止关闭」的保护；
  - awaiting 或对账期间发生：请求被中止或结果不明，`:361/:409/:428` 静默返回，用户看不到任何反馈。
- **违反的契约**：AGENTS.md「A wallet session that is still resolving is not a disconnected one」，以及为用户发起的动作保留反馈的要求；`docs/api-wallet-redesign-notes.md:164` 只允许在 owner 或网络变化时丢弃私钥。
- **反驳者更正**：原发现引用的 E1（页面刷新）不成立，因为刷新时没有在途状态。另外，只靠「解析期间沿用身份」盖不住 E2（E2 时 `isResolving` 为假），必须同时单独保留「成功且私钥未保存」的结果。

### 历史回查代表项（P3，未经独立反驳）

| 编号 | 对应线索 | 当前状态 |
| --- | --- | --- |
| H-02 | L1a-02：LI.FI 只看 `DONE`，`REFUNDED` / `PARTIAL` 也报「Bridge complete」 | 未修，新建路由的开关默认关闭 |
| H-03 | L1c-01：KB-38，提现结果所有者随 `DepositModalHost` 卸载而丢失 | 未修 |
| H-04 | G4-03：KA-12，逐仓保证金弹窗对非 USDC 抵押的 HIP-3 仓位仍写 USDC | 半修 |
| H-05 | G4-05：杠杆与保证金模式的提交 owner 在按市场重挂载的布局分支内，`confirmation-surfaces.md:67` 却登记为满足第 6 条 | 假闭环 / 文档漂移 |
| H-06 | L1b-05：KB-43，账户类型弹窗在会话解析中显示可点击的 Connect | 未修 |
| H-07 | L5a-02、L5a-03：KB-68、KA-88，Scale 档位数输入与 Max 二分搜索 | 未修 |
| H-08 | L1b-01、L1b-02（同 L2a-02）、L1b-04：三处文档漂移 | **本提交已修**，见下文 |

### P3 线索清单（未经独立反驳）

下表是有明细的 61 条：泳道自报并列出明细的 57 条，加反驳降级的 4 条。另有 16 条只有计数、没有明细：L1c 3 条、L2b 1 条、G1 1 条、G2 8 条、G3 1 条、G4 2 条。原因是工作流要求每个泳道最多列 5 条 P3 代表项，补查泳道各自按需取舍。这些只当线索，修复前应先独立核实。

| 编号 | 类型 | 线索 | 位置 |
| --- | --- | --- | --- |
| L1a-02 | 历史 | LI.FI 路由只看 execution.status==="DONE"，退款（REFUNDED）和部分到账（PARTIAL）会被报成「Bridge complete」（仍未修，目前受功能开关遮蔽） | `apps/terminal/src/lib/lifi/use-bridge.ts:159-161`、`apps/terminal/src/lib/lifi/use-bridge.ts:175-177` |
| L1b-01 | 历史 | ADR 0057–0060 状态与三份现行专题文档仍写「未合入、未发布」，实际已合入 main 并随 p43 发布；确认面与展示规范把已实现的签名会话守卫写成缺口（H-08，本提交已修） | `docs/adr/README.md:63`、`docs/adr/README.md:64` |
| L1b-02 | 历史 | AGENTS.md 声称「Every L1 action carries expiresAfter」，但用户可在设置里关闭延迟保护，关闭后 L1 动作不带该字段（H-08，本提交已修） | `AGENTS.md:43`、`packages/hl-react/src/clients.ts:180` |
| L1b-03 | 历史 | AGENTS.md 称「no workflow ... calls a third-party API」，仓库里两个 Claude 工作流调用 Anthropic，其中 claude-code-review.yml 在每个 PR 上触发，停用只靠仓库设置 | `AGENTS.md:202`、`.github/workflows/claude-code-review.yml:3` |
| L1b-04 | 历史 | 现行 ADR 0006 决策 7 引用的钉住测试 mobile-sync-bootstrap-fragment.test.ts 已于 2026-09-24 删除，所述 client.ts 静态导入不变量也已不成立（H-08，本提交已修） | `docs/adr/0006-startup-preloads-and-edge-caching.md:22`、`apps/terminal/src/client.ts:1` |
| L1b-05 | 历史 | 账户类型弹窗在钱包会话解析中显示可点击的「Connect」，既不在「钱包会话解析中」清单也不在待处理表，且 11-17 规则后多次改动该文件未登记 | `apps/terminal/src/components/trade/tradebox/account-mode-modal.tsx:118`、`apps/terminal/src/components/trade/tradebox/account-mode-modal.tsx:240` |
| L1c-01 | 历史 | 提现在途时法律门保留期内再开资金窗，旧 DepositModalHost 被卸载，提现结果不再通知（KB-38 仍未修） | `apps/terminal/src/components/trade/components/global-modals.tsx:117-132`、`apps/terminal/src/components/trade/components/global-modals.tsx:225-231` |
| L1c-02 | 历史 | 不可读的 TWAP 证据让同一 env+user 作用域的 ID 认领一直返回 unavailable，结算被卡住直到清理（KC-38 仍未修） | `apps/terminal/src/stores/pending-twap-evidence.ts:134-169`、`apps/terminal/src/stores/pending-twap-evidence.ts:190-203` |
| L1c-03 | 历史 | 账本 CSV 导出另发的 subAccounts 请求不经共用权重节流器（KB-03 仍未修） | `apps/terminal/src/hooks/trade/use-account-ledger-csv.ts:44-56` |
| L1c-04 | 历史 | 桌面打开 Cancel all 时清掉页内撤单提示，所有委托都已在撤时确认后静默返回（KC-54 仍未修） | `apps/terminal/src/components/trade/positions/orders-tab.tsx:881-892`、`apps/terminal/src/components/trade/positions/orders-tab.tsx:720-726` |
| L1c-05 | 历史 | ADR 0055 与 ADR 0060 关于分支保护和账户表格 CI 的描述已过时，与手册和工作流矛盾（KC-109 文档漂移） | `docs/adr/0055-single-main-branch-and-release-tags.md:37`、`docs/adr/0060-terminal-visual-batch-2.md:52` |
| L2a-01 | 缺陷 | Link mobile device 直接调用 approveAgent，不检查文档规定的成功回执就进入「可显示二维码」状态 | `apps/terminal/src/hooks/wallet/use-explicit-agent-approval.ts:279`、`apps/terminal/src/hooks/wallet/use-explicit-agent-approval.ts:281` |
| L2a-02 | 历史 | AGENTS.md 写「每个 L1 动作都带 expiresAfter」，实现由「交易延迟保护」设置控制，关闭后 L1 动作不带该字段（H-08，本提交已修） | `AGENTS.md:43`、`docs/hyperliquid-signing.md:73` |
| L2b-01 | SDK | 账本（userNonFundingLedgerUpdates）翻页按基础权重 20 记账，官方限流页把它列为按返回条数加权的接口，满页实际约 45，导出与对账可能单独超出每 IP 1200/分钟（P2 候选，反驳后降为 P3） | `apps/terminal/src/lib/trade/history-walk-pacer.ts:17`、`apps/terminal/src/lib/trade/history-walk-pacer.ts:66-77` |
| L2b-02 | 缺陷 | fetchFundsActionLedger 不把 AbortSignal 传给 SDK 请求，取消或卸载后在途的账本请求不会中止 | `apps/terminal/src/components/funds-action/funds-action-ledger.ts:22`、`apps/terminal/src/components/funds-action/funds-action-ledger.ts:73-75` |
| L2b-03 | 缺陷 | Earn 利息历史翻页（userBorrowLendInterest）不经共用的历史节流器 | `apps/terminal/src/hooks/earn/use-earn-data.ts:188-207` |
| L2b-04 | 历史 | KB-03 仍未修：账本 CSV 导出另发的 subAccounts 请求不经节流器，读取失败时子账户转账悄悄降级为普通 Send 标签 | `apps/terminal/src/hooks/trade/use-account-ledger-csv.ts:55` |
| L2b-05 | SDK | QueryClient 默认 staleTime 0 且窗口聚焦就重取，未显式设置的 useInfo 查询（如 maxBuilderFee）每次切回窗口都重新请求 | `apps/terminal/src/providers/root.tsx:24-31`、`packages/hl-react/src/signing/use-agent-status.ts:375-379` |
| L2c-02 | 缺陷 | 页面隐藏期间订阅已失败时，回到前台刷新缓冲会把条目改回 active、清掉 error | `packages/hl-react/src/store.ts:369-391`、`packages/hl-react/src/store.ts:394-400` |
| L3a-01 | 缺陷 | 显式断开只清当前标签页的 sessionStorage，其他标签页里的会话级 Agent 私钥在重新登录后复活，下一次连接不会生成新 Agent | `packages/hl-react/src/signing/agent-storage.ts:192`、`packages/hl-react/src/signing/agent-storage.ts:306` |
| L3a-02 | 缺陷 | useAgentRegistration 默认 enabled=true，自身不拒绝内嵌 owner 会话和 Agent-only 会话，「邮箱会话不生成本地 Agent」「Agent-only 不签授权」只靠界面门控 | `packages/hl-react/src/signing/use-agent-registration.ts:119`、`packages/hl-react/src/signing/use-agent-registration.ts:175` |
| L3b-01 | 缺陷 | 外部钱包会话失去钱包或身份为 ambiguous 时无法断开，提示自相矛盾 | `apps/terminal/src/hooks/wallet/use-wallet-session.ts:62`、`apps/terminal/src/hooks/wallet/use-wallet-session.ts:218` |
| L3b-02 | SDK | 头部 useEnsName 未指定 chainId，在默认的 Arbitrum 链上必然抛错，ENS 名称只在钱包恰好处于以太坊主网时才显示 | `apps/terminal/src/components/trade/header/user-menu.tsx:66`、`apps/terminal/src/config/wagmi.ts:28` |
| L3b-03 | 历史 | ADR 0039 称 ADR 0033 的「登出前关闭被隐藏的 Agent-only owner」只剩跨网络情形，代码与测试却只处理同网络、明确不动跨网络（文档漂移，代码路径实际不可达） | `apps/terminal/src/hooks/wallet/use-wallet-session.ts:329`、`apps/terminal/src/hooks/wallet/use-wallet-session.ts:364` |
| L4a-01 | SDK | Circle messages 的 forwardState 被读取后丢弃：转发失败仍可能报「已提交」或无限「转发中」 | `apps/terminal/src/lib/trade/cctp-deposit-tracking.ts:745-767`、`apps/terminal/src/lib/trade/cctp-deposit-tracking.ts:753` |
| L4a-02 | 缺陷 | 设备时钟回拨超过 5 分钟时，在途存款的跟踪记录被当成损坏数据直接删除 | `apps/terminal/src/lib/trade/cctp-deposit-tracking.ts:195`、`apps/terminal/src/lib/trade/cctp-deposit-tracking.ts:1194-1206` |
| L4a-03 | 缺陷 | EIP-3009 有效窗口完全依赖设备时钟：时钟偏差超过 1 小时时，自动赞助存款反复进入「状态未知」并长时间阻断 | `apps/terminal/src/lib/hyperliquid/use-deposit.ts:1588-1605`、`apps/terminal/src/lib/trade/cctp-deposit.ts:731-735` |
| L4b-01 | 缺陷 | 资金动作账本翻页不把取消信号传给 Info 请求，金库签名后对账在卸载后仍整轮翻页 | `apps/terminal/src/components/funds-action/funds-action-ledger.ts:21-23`、`apps/terminal/src/components/funds-action/funds-action-ledger.ts:71-77` |
| L5a-02 | 历史 | Scale 档位数输入框 `Number(value) \|\| 4` 仍未修：清空或输入 0 会立刻跳回 4 | `apps/terminal/src/components/trade/tradebox/trade-form-scale.tsx:130`、`apps/terminal/src/components/trade/mobile/mobile-trade-view.tsx:1084` |
| L5a-03 | 历史 | Scale 的 Max 最大数量用倍增加二分搜索 fits，但 fits 在 Scale 下不单调，仍未修 | `apps/terminal/src/domain/trade/order/size.ts:140` |
| L5a-04 | 缺陷 | useOrderSubmit 的 onReset JSDoc 已过时：说移动端在 store 外保留 size 和 reduce-only，但两端都不传 onReset，移动端也已改用共享 useReduceOnly | `apps/terminal/src/hooks/trade/use-order-submit.ts:118`、`apps/terminal/src/hooks/trade/use-order-submit.ts:172` |
| L5b-01 | 缺陷 | 订单通知宿主用会整页重载的 createLazyComponent 懒加载：离线下单时首次弹通知会刷新页面，同一会话再遇到时整页报错（P2 候选，反驳后降为 P3） | `apps/terminal/src/components/trade/order-notification-gate.tsx:6`、`apps/terminal/src/components/trade/order-notification-gate.tsx:12-17` |
| L5b-02 | SDK | ApiRequestError 在没有可解析回执时，会把 SDK 自带的英文兜底文本当作交易所原文显示 | `apps/terminal/src/lib/errors/action-error.ts:460-465`、`apps/terminal/src/lib/errors/action-error.ts:467-481` |
| L6a-01 | 缺陷 | 持久化的 userFees（按 owner 键控）在登出或断开后仍留在 hl-rq-cache-v1，最长 24 小时 | `apps/terminal/src/hooks/trade/use-fee-rates.ts:28-34`、`apps/terminal/src/hooks/trade/use-referrals.ts:81-91` |
| L6a-02 | 缺陷 | Referral 提交后的对账读取使用默认 networkMode "online"，离线时会无限暂停，requestTimeoutMs 也不生效 | `apps/terminal/src/hooks/trade/use-referral-actions.ts:95-107`、`apps/terminal/src/hooks/trade/use-referral-actions.ts:156-163` |
| L6a-03 | 缺陷 | Referrals 页的 spotMeta observer 与 MarketsProvider 共用持久化目录键，但不带 requestTimeoutMs、retry 为 1，可能改写目录查询的 fetch 选项 | `apps/terminal/src/hooks/trade/use-referrals.ts:93-99`、`apps/terminal/src/lib/hyperliquid/markets/use-markets.tsx:258-266` |
| L6a-04 | 缺陷 | useSubscription 在渲染期替换累积缓冲 bufferRef，且在 useSub 的 generation 检查之前写缓冲，键切换或渲染被丢弃时可能混入或丢失累积项 | `packages/hl-react/src/hooks/useSubscription.ts:33-42`、`packages/hl-react/src/hooks/useSubscription.ts:51-61` |
| L6a-05 | 缺陷 | 执行路径上的超时竞速没有移除 signal 的 abort 监听，长生命周期 signal 会累积闭包 | `packages/hl-react/src/internal/exchange/legal-execution.ts:72-82`、`apps/terminal/src/components/api-wallet/api-wallet-reconciliation.ts:88` |
| L6b-01 | 缺陷 | Service Worker 图标缓存存入不透明跨域响应，写壳遇配额错误时清理范围不含该缓存，设备可能一直停在旧发布 | `apps/terminal/public/sw.js:8-9`、`apps/terminal/public/sw.js:128-130` |
| L6b-02 | 缺陷 | 手机端 Vaults、Leaderboard、Funding Comparison 的搜索框字号低于 16px，iOS 聚焦时页面会放大；mobile-input-zoom-contract 只检查固定的 13 个文件，没有覆盖这几处 | `apps/terminal/src/components/vaults/vaults-list.tsx:168-182`、`apps/terminal/src/components/leaderboard/leaderboard-view.tsx:108-109` |
| L6b-03 | 缺陷 | 简体中文目录中 Close All 说明的复数消息用 `one` 分支，zh 没有该类别所以永不命中；只有一个仓位时显示「全部 1 个未平仓位」 | `apps/terminal/src/locales/zh/messages.po:176`、`apps/terminal/src/components/trade/positions/position-close-all-modal.tsx:163-167` |
| L6b-04 | 缺陷 | 导航的缓存壳查询没有时限：Cache API 挂住时导航一直得不到回答，而同一 Worker 里资源查询已有 1.5 秒上限 | `apps/terminal/public/sw.js:134-150`、`apps/terminal/public/sw.js:416-424` |
| G1-02 | 缺陷 | 受信模式下缺少 CloudFront-Viewer-Address 时，客户端 IP 回退到 sourceIp（即 CloudFront 回源 IP）；配置一旦出错，地区判定和各项限流会静默失效，verify 也查不出 | `apps/terminal/src/edge/lambda-handler.ts:58-64`、`apps/terminal/src/edge/lambda-handler.ts:173` |
| G1-03 | 缺陷 | /api/leaderboard 路由层放行 HEAD，处理器却回 405，两层方法约定互相矛盾 | `apps/terminal/src/edge/lambda-handler.ts:146-150`、`apps/terminal/src/lib/leaderboard/leaderboard-server.ts:139-141` |
| G1-04 | 缺陷 | 源请求策略的 Comment 与 geo 预算注释已与实现脱节 | `deploy/cloudfront/distribution-config.mjs:187`、`deploy/cloudfront/distribution-config.mjs:189-201` |
| G2-01 | 缺陷 | 受控质押会话点 Back 后进入无法继续的输入页：可以改金额，但没有任何继续按钮，改过的金额也永远不会被使用（P2 候选，反驳后降为 P3） | `apps/terminal/src/components/staking/use-staking-actions.ts:427-436`、`apps/terminal/src/components/funds-action/funds-action-state.ts:32` |
| G2-02 | 缺陷 | 外部钱包签后地址不符（WalletAccountMismatchError，确定未发送）被归为 unknown：标记保留，6 次对账后仍锁住该 owner 的所有资金操作 | `apps/terminal/src/components/staking/use-staking-actions.ts:130-149`、`packages/hl-react/src/wallet.ts:48-66` |
| G2-03 | 缺陷 | unknown 结果点 Close 后，本页无法再打开 Verify again；页面提示「共享恢复面板会持续检查」与恢复宿主只在详情打开时轮询的实际行为不符 | `apps/terminal/src/components/staking/use-staking-actions.ts:302-305`、`apps/terminal/src/components/staking/use-staking-actions.ts:379-396` |
| G2-04 | 缺陷 | 质押页面层不读地区和条款状态，四类操作按钮一直可用，要到授权时才失败并给出笼统文案 | `apps/terminal/src/components/staking/staking-view.tsx:115-123`、`apps/terminal/src/components/staking/use-staking-actions.ts:402-411` |
| G2-05 | 缺陷 | 解除委托的锁定判断和「Locked until」显示只用设备时钟 Date.now()，没有用交易所估计时钟 | `apps/terminal/src/components/staking/domain/staking.ts:360-365`、`apps/terminal/src/components/staking/use-staking-actions.ts:275` |
| G3-03 | 缺陷 | 私钥 JSON 下载的 Blob URL 在 click 后的下一个宏任务就被撤销，WebKit/iOS 可能取消下载，而页面已把 credentialDownloaded 置为真并允许勾选「已保存」 | `apps/terminal/src/components/api-wallet/api-wallet-credentials.ts:40-49`、`apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts:461-480` |
| G3-04 | 缺陷 | 命名 Agent 的 valid_until 用设备本地 Date.now() 计算，设备时钟偏快时，180 天的选项可能超过协议上限而被拒 | `apps/terminal/src/components/api-wallet/api-wallet-state.ts:118-131`、`apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts:223` |
| G3-05 | 缺陷 | 确认后断网时，预检和核对用的 extraAgents refetch 在默认 networkMode "online" 下会无限期暂停，弹窗保持锁定，没有出口 | `apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts:301`、`apps/terminal/src/components/api-wallet/use-api-wallet-controller.ts:399-408` |
| G4-01 | 缺陷 | 逐仓保证金增减结果不明时写入独占资产占位 2 分钟，阻断同资产的市价/限价平仓、TP/SL、反手、全平和只减仓单，并误报「另一笔订单仍在确认」（P2 候选，反驳后降为 P3） | `apps/terminal/src/components/trade/positions/position-isolated-margin-modal.tsx:313-317`、`apps/terminal/src/components/trade/positions/position-isolated-margin-modal.tsx:329-345` |
| G4-02 | 缺陷 | activeAssetData 快照缺失或失败时，杠杆显示回落为默认 min(10,max) 倍、保证金模式回落为本地存储值，且这些回落值进入预估强平价和保证金估算，没有占位 | `apps/terminal/src/hooks/trade/use-asset-leverage.ts:162-164`、`apps/terminal/src/hooks/trade/use-asset-leverage.ts:221-229` |
| G4-03 | 历史 | 逐仓保证金弹窗对非 USDC 抵押的 HIP-3 仓位仍写死 USDC 单位与美元格式 | `apps/terminal/src/components/trade/positions/position-isolated-margin-modal.tsx:435`、`apps/terminal/src/components/trade/positions/position-isolated-margin-modal.tsx:459` |
| G4-04 | 缺陷 | 移除逐仓保证金不显示最大可移除额，也不显示变更后的强平价或杠杆，超额移除只能靠交易所原文拒绝 | `apps/terminal/src/components/trade/positions/position-isolated-margin-modal.tsx:467-510`、`apps/terminal/src/domain/trade/isolated-margin.ts:110-123` |
| G4-05 | 历史 | 杠杆与保证金模式的提交所有者位于按市场 key 重挂载的 TradePanel / MobileTradeView 布局分支内，与 AGENTS.md 及 confirmation-surfaces.md「满足第 6 条」的登记不一致 | `apps/terminal/src/components/trade/layout/main-workspace.tsx:111`、`apps/terminal/src/components/trade/mobile/mobile-trade-layout.tsx:88-89` |
| G5-01 | 缺陷 | K 线实时流自建重连没有回到前台/网络恢复处理，重订阅时也不清零失败计数，与 ADR 0050 决策 2 的 store.ts 规则不一致 | `apps/terminal/src/lib/chart/subscribe-with-reconnect.ts:56-101`、`apps/terminal/src/lib/chart/subscribe-with-reconnect.ts:172-183` |
| G5-02 | 缺陷 | 增量 l2 处理器把只有 1–5 档的合法薄盘口当作致命错误，薄市场的紧凑簿永远退回更浅的五档 fast 流并反复探测与上报 | `packages/hl-react/src/subscriptions/l2.ts:1-2`、`packages/hl-react/src/subscriptions/l2.ts:259-271` |
| G5-03 | 缺陷 | 增量 l2 主源的 5 秒无快照计时器只看离线、不看可见性，隐藏期或恢复较慢的断线也会被记为主源失败，回来后要等 60 秒以上才重新探测 | `packages/hl-react/src/hooks/useL2BookSubscription.ts:113-138`、`packages/hl-react/src/hooks/useL2BookSubscription.ts:148-158` |

### SDK 与外部协议

没有确认的 P0–P2。唯一的 SDK 类 P2 候选 L2b-01 被降为 P3：账本 `userNonFundingLedgerUpdates` 翻页按基础权重 20 记账，而官方限流页的按条加权名单写的是 `nonUserFundingUpdates`。触发需要上万条账本记录，后果是失败关闭的 429。

其余 SDK 类 P3（见上表）：

| 依赖 | 线索 |
| --- | --- |
| `@nktkas/hyperliquid@0.33.3` | L2a-01：Link mobile device 不校验 `approveAgent` 的回执；L5b-02：SDK 的兜底英文句被当作交易所原文显示；L2b-02：账本请求不透传 `signal` |
| `@tanstack/react-query@5.90.16` | L2b-05：默认 `staleTime` 0 加窗口聚焦重取；L6a-02 与 G3-05：提交后的对账读取用默认 `networkMode: "online"`，离线时无限暂停 |
| `wagmi@3.1.0` + `viem@2.42.1` | L3b-02：`useEnsName` 不指定 `chainId` |
| `@lifi/sdk@3.16.3` | L1a-02 |
| Circle Iris API | L4a-01：`forwardState` 被忽略 |
| Hyperliquid WS `l2` | G5-02：每侧少于 6 档就判为致命错误 |

四份 `patches/` 逐行核对，没有发现副作用：
- `@nktkas__hyperliquid.patch` 只放宽 `twapOrder` 的 `m` 上限；
- `@nktkas__rews@4.1.0.patch` 同步移除旧 socket 的监听；
- `@privy-io__react-auth@3.46.0.patch` 保留空数组引用，并吞掉 `fund()` 的未处理拒绝；
- `sonner@2.0.7.patch` 修正计时，并在 `pointercancel` 时复位。

### 经反驳排除的疑点

| 疑点 | 结论与依据 |
| --- | --- |
| L2c-01：最近成交的 RingBuffer 在渲染期被替换，切市场后串流 | 证伪：桌面 `OrderbookPanel` 带 `key={marketKey}`（`apps/terminal/src/components/trade/layout/main-workspace.tsx:104`），换市场会整体卸载重挂载 |
| G1-01：`/api/geo` 的每实例上游预算约 6 个网段即可耗尽 | 证伪：属于已登记边界（`2026-11-12-second-wave-fixes`「已知边界」、2026-11-14 交接、台账 KA-56） |
| L5b-01、G4-01、G2-01、L2b-01 | 降为 P3，理由见上表与各条反驳记录 |
| 签名器路由、`expiresAfter` 不进 user-signed 动作、ADR 0053 绕过、批量部分失败、跨标签页 nonce | 泳道逐项核对，没有发现缺陷：17 个 user-signed 方法与 SDK 0.33.3 对应；唯一直接调用的 `approveAgent` 也绑定了点击时刻 |
| 签后恢复签名者的覆盖面，Privy 邮箱钱包创建、精确激活、银行卡入金目的地址 | 全部覆盖，与 AGENTS.md 一致 |
| WebSocket 重连后用户流重复或丢失、紧凑通道跨重连串流 | SDK 在 open 时重订；收到 `isSnapshot` 快照先清空再写入；`compact-asset-ctxs.ts` 断线时递增世代并丢弃旧帧 |
| CCTP 的 EIP-3009 nonce 与重放、锁内复检、意图删除；金额科学计数法 | 没有问题：nonce 随机或与参数绑定；签名前与广播前都在锁内重读；意图只在锁内删除；SDK 先规范化十进制字符串，链上金额为 bigint |
| ADR 0041 自动统一账户的各项条件 | 逐条实现 |
| 合并 `619d07c9` 的冲突解决丢失守卫；A3-01 冻结前提 | 没有丢失；前提仍成立（PR #56 不在 p43 中） |
| AGENTS.md Verification 段的测试路径与点名符号 | 382 个路径全部存在，没有 `skip`；点名的函数与组件全部存在 |

### H-08 文档修复（本提交）

按 AGENTS.md 文档契约，旧文字保留，追加补记或更正，不改写历史。

1. **`expiresAfter` 的实际语义**
   - 证据：`packages/hl-react/src/clients.ts` 的 `getActionExpiry` 每次签 L1 动作前读一次 `readTransactionDelayProtection()`，关闭时返回 `undefined`，SDK 就不写该字段；`apps/terminal/src/providers/client-root.tsx:49` 注入设置读取函数；ADR 0045 决策 6 定义了这个开关。
   - 改动：AGENTS.md Wallet signing contract 改为「While Transaction Delay Protection is on (the default)… every L1 action carries `expiresAfter` … with the protection off the field is omitted」。`docs/hyperliquid-signing.md` 签名表的 Expiry 行同步改写，同一表述在正文第 75 行本来就写对了。
2. **ADR 0057–0060 的合入与发布状态**
   - 证据：`git rev-list --first-parent origin/main` 加 `git merge-base --is-ancestor` 逐一核对。各 ADR 进入 `main` 的合并提交：
     - 0057：PR #12（`ba78481a`，2026-11-20）；
     - 0058：PR #18（`ebdc7413`，2026-11-23）；
     - 0059：PR #22（`7474813c`，2026-11-27）；
     - 0060：PR #46（`278261c9`，2026-11-29）。
   - 这些 ADR 的后续修订提交也都在对应合并里，全部是 `cloudfront-2026-11-30-p43`（`13ec6b9d`）的祖先。
   - 改动：
     - 四份 ADR 的状态行追加「2026-12-03 补记」；
     - `docs/adr/README.md` 四行的状态列改为现状；
     - `docs/confirmation-surfaces.md`「发送、划转、充值、提现」行里「签名与发送边界的会话检查……尚未合入」改为指向 ADR 0058 的现行描述；
     - `docs/mobile-data-presentation.md`「资金弹窗的请求」行里的「分支……未合入」改为合入与发布状态；
     - `docs/wallet-session-reconnect-practice.md` 加文首补记（PR #17 `fa82e486` 与 PR #18 都已合入），并在三处「尚未合入 / 本分支」的说法后注明。
   - 一处注意：实践指南引用的 `df2703fe` 是分支上的提交，不在 `main` 的历史里，对应的 `main` 提交是 `e170258c`。
3. **ADR 0006 决策 7 的过期引用**
   - 证据：移动凭证清洗与 `mobile-sync-bootstrap-fragment.test.ts` 随 `1f3a81f4`（2026-09-24）删除；`client.ts` 后来加入 `lib/link-locale`（`c4f708dc`，2026-10-28）与 `lib/diagnostics/startup-milestones`（`de8b51a1`，2026-11-13）两项静态导入；现在没有测试钉住静态导入清单（`client-bootstrap-error.test.ts` 只动态导入入口，`market-catalog-bootstrap-dependency.test.ts` 只读别的文件）。
   - 改动：在决策 7 之下追加「2026-12-03 更正」。

没有修 L3b-03：它是 ADR 0039 对 ADR 0033 的转述漂移，所在代码路径实际不可达，不在 H-08 的范围内。

## 验证与限制

**审计阶段**
- 只读。只运行了 `pnpm memory:index`，审计结束时主检出 `git status` 为空。
- 没有运行任何测试、类型检查、构建、Biome、浏览器套件，没有经过真机、真实钱包或测试网，也没有重新编译 React Compiler 的产物。
- 在线文档：
  - `hyperliquid-docs` 与 `hyperliquid-sdk-docs` 可用，L1a、L2a、L2b、L2c、L4b、L5a、L5b、G2–G5 用它们核对了限流、分页、`expiresAfter`、订阅快照、TWAP 回执、l2 格式与杠杆规则；
  - `privy-docs` 已加载但基本没有查询，Privy 相关结论都基于锁定源码；
  - Circle Iris API、IPdata、AWS CloudFront/Lambda、LI.FI 官方文档没有可用来源，相关结论在线未核验。
- 各泳道自报没有覆盖或只浅读的部分：
  - `packages/hl-react/src/internal/websocket/` 下的 health、debug、chaos、batch-updater、payload-guard；
  - `request-scheduler.ts` 全文；`deploy.mjs` 的大部分；`deposit-modal` 的提现部分；
  - `docs/runtime-guardrails.md`，只做了关键词扫描；`apps/website`，只读了发布检查脚本；
  - 2026-10-13 生产就绪审计的 4 项代码遗留；
  - `DEEP_AUDIT_REPORT.md` 只在本地分支 `claude/deep-audit-2026-11-29`，只经记录里的引用间接使用。
- 静态阅读无法证明的点：
  - Hyperliquid `legalCheck` 对缅甸与被占领区 IP 的判定，ipdata 对 UA 区域的编码；
  - 交易所对账本接口是否按条数计权；
  - wagmi 与 Privy 重连闪动的真实频率；
  - Service Worker opaque 响应的配额计算与 iOS 输入框缩放；
  - Circle `forwardState` 的取值。
- 台账 335 条只照记录原文整理，只有被泳道抽查到的条目对照过当前源码。工作流的原始输出只在本机会话目录，不入库，可能被清理。

**落盘提交（分支 `docs/deep-audit-2026-12-03`，工作树 `.claude/worktrees/deep-audit-record`）**
- 只改文档，没有改任何代码。按手册属于纯文档改动，所以没有运行终端 Vitest、类型检查或构建。
- 检查（2026-12-03，工作树内，Node v24.15.0，满足 `engines` 的 `>=22.15.0`）：
  - `pnpm memory:index` 通过；
  - `pnpm memory:check` 输出「Work-memory records verified.」；
  - `pnpm memory:test` 12/12 通过；
  - `git diff --check` 无输出；
  - `INDEX.md` 没有被 Git 跟踪。
- `memory:check` 第一次失败：已有记录（如 `2026-10-08-webkit-chart-rebuild-handshake-race`）把 Git 忽略的 `apps/terminal/public/charting_library/charting_library.js` 列为来源，新工作树没有这个文件。从主检出按 APFS 克隆拷入这个被忽略的目录后通过，它不进提交。新工作树跑 `memory:check` 之前，需要先 `pnpm chart:fetch` 或同样拷入。
- 开放 PR 的重叠检查：
  - #67 改 `docs/confirmation-surfaces.md` 第 23–28 行附近，以及 `docs/mobile-data-presentation.md` 第 105、326 行附近；本提交改这两份文件的第 68 行与第 64 行，按行不重叠；
  - #68 不涉及本提交改动的文件。

## 后续与替代关系

- **四条 P2 待运营方决定是否修**，建议顺序：
  1. H-01：先核实 ipdata 对 UA 被占领区的 `region_code` 格式与 fail-closed 的影响；
  2. N-03；
  3. N-02；
  4. N-01：建议与 KB-77 合并处理。
- **P3 中优先的加固**：
  - G2-02：质押在签后地址不符时被判为 unknown，资金锁一直不释放；
  - L4a-01：Circle `forwardState`；
  - L3a-01：断开后，其他标签页的会话级 Agent 私钥会在重新登录后复活；
  - L2a-01；
  - L6b-03：`zh` 目录的复数分支用了 `one`，应改为 `=1`，一行修复；
  - L3b-02。
- **ADR 0006**：是否补一个只接受登记模块的 `client.ts` 静态导入契约测试，待决定。
- **16 条只有计数的 P3 没有明细**：需要时重跑对应泳道（L1c、L2b、G1–G4）。
- 本记录不替代任何记录，与 `2026-11-29-deep-audit-batch-1`、`2026-12-01-a-audit-batch-1-p0`、`2026-12-01-a-audit-batch-2-p1`、`2026-12-01-c-audit-p0-p1-fixes` 互补。下次排查先查本记录的「经反驳排除的疑点」，避免重复。
