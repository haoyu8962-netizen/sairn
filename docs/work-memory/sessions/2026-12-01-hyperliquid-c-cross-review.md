<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-hyperliquid-c-cross-review",
  "date": "2026-12-01",
  "title": "Hyperliquid C 路协议审计交叉复核与修复方案",
  "kind": "task",
  "status": "recorded",
  "topics": ["hyperliquid-api", "account-funding", "market-recovery", "order-entry"],
  "summary": "Gemini 4 Neon 交叉复核 C 路 12 项，最终修复清单为 1 项 P0、4 项 P1、6 项 P2。市价平仓上限收窄为预警缺口，AQAv1 新影响已确认但实施待权威市场标记。",
  "thread": null,
  "baseCommit": "9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea",
  "commits": [],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-11-29-deep-audit-batch-1.md" },
    { "path": "docs/work-memory/sessions/2026-11-19-order-math-audit-fixes.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/blob/9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea/docs/work-memory/sessions/2026-11-30-cloudfront-release-p43.md" },
    { "path": "docs/adr/0050-websocket-recovery-on-resume.md" },
    { "path": "docs/fee-display.md" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits" }
  ],
  "supersedes": []
}
-->
# Hyperliquid C 路协议审计交叉复核与修复方案

## 背景与范围

运营方要求用 Gemini 4 Neon 的默认推理强度独立复核 C 路报告，并将成立的缺陷与最终修复方案保存为一份文档。原报告在发起本次复核的对话中。Google 的后继 CLI Antigravity 以 `gemini-4-neon` 和环境默认推理级别 `high` 完成了 12 项对抗复核。本文合并该结果及主审独立复算。修复尚未实施。[C 路协议审计独立复核](t3-thread://v2/2d5c8553-4565-4539-9949-a082f929e70e/thread:delegated-task:command%3Amcp%3A9e9cb181-fe50-4054-9c49-d60aad2b8ccf%3Adelegate-task%3A7aca2919-d3d8-4ac5-8397-68b986bbe9ca)

审查基线是本地 `origin/main` `9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea`，本机执行时 `HEAD` 为 `9d99f568cb5211355ad8a8b47d442b4e1054f4ad`。`cloudfront-2026-11-30-p43` 标签指向 `13ec6b9d939449920e60952b6c8a343719fcb9c3`，与审查基线只差发布记录。以下行号均指审查基线。SDK 为锁定的 `@nktkas/hyperliquid` 0.33.3，包含仓库补丁。[p43 发布记录](https://github.com/haoyu8962-netizen/sairn/blob/9a1b4e8e10d0bb8c1a6b417ad18895133ae662ea/docs/work-memory/sessions/2026-11-30-cloudfront-release-p43.md)

## 结论与依据

修复清单共 **11 项，1 项 P0、4 项 P1、6 项 P2**。C-04 从 P1 收窄为 P2 的预警缺口。C-10 明确收窄为账本变动语义与有效事件丢失。C-12 的新增影响已核实，实现取决于能判定 AQAv1 的权威市场数据，单列于后。

### C-01 · P0 · 现货兑换可签出超出滑点容忍度的价格

**证据**　界面给出 1% 容忍度。报价以精确边界模拟深度和计算 `maxInput`，随后订单将同一边界按最近的 tick 舍入。SDK 的 `FrontendMarket` 使用订单顶层 `p` 作为价格。对 `szDecimals=3`、最优卖价 `0.00051` 的买单，`0.0005151` 被舍入至 `0.00052`。买 100,000 单位，预检上限 51.51，若 1,000 单位按最优价成交、其余落在新增的价档，成交名义可达 51.99。因超限价格进入可执行的签名载荷，按错价风险定为 P0。[报价计算 170–208](../../../apps/terminal/src/domain/trade/swap.ts) · [提交弹窗 221–232](../../../apps/terminal/src/components/trade/components/spot-swap-modal.tsx) · [执行守卫 76–97](../../../apps/terminal/src/domain/trade/spot-swap-execution-guard.ts) · [限价定义](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/order-types#order-types) · [SDK 订单规格](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/exchange/_methods/order.ts#L24-L46)

**修复与验收**　构造报价时用现有方向性精度函数一次性量化保护价，买入向下、卖出向上。若得不到正的合法 tick，报价不可用。深度、买入最大扣款和载荷复用同一个 `p`。签名前用买单实际 `p × s` 或卖单实际 `s` 核对最大扣款及当前余额。用 `spot-swap-respects-signed-slippage-bound` 验证买例签 `0.00051`、最大扣款 `51`，卖例下限由 `0.0005049` 向上至 `0.00051`。覆盖余额不足、合法部分成交和恶化一档的载荷，保留既有新鲜度与账户校验。

### C-02 · P1 · Vault 首屏分页截断使资金动作无法经正常流程结清

**证据**　Vault 签前基线、签后自动对账、手动复核及全局 Review 均只读同一起点之后的一页账本。官方时间分页要求用最后返回的时间戳推进。首屏被旧记录占满且新交易落在下一页时，后续查询看不到新哈希，即使 Vault 状态变化也无法清除待确认标记。旧 P2-01 修复了恢复弹层关闭时仍轮询的问题，缺少后续页是额外路径。[Vault 控制器 608、668、863、928](../../../apps/terminal/src/components/vaults/use-vault-action-controller.ts) · [恢复宿主 50–64](../../../apps/terminal/src/components/funds-action/funds-action-recovery-host.tsx) · [Info 分页](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint#pagination)

**修复与验收**　统一读取入口，签前和每轮对账各自冻结查询终点，下一轮重新取终点。沿包含式游标前进，按账本事件身份去重，接入 C-05 预算且每个恢复标记最多一次分页在途。保留两天时钟容忍窗口和签前截止时间。若显式锚定终点，使用可与账本时间比较的交易所时间，匹配继续依据完整基线差集，禁止按客户端 `startedAt` 硬过滤事件。分页截断或满页游标停滞时，签前结束提交，签后保留待确认标记。用 `vault-reconciliation-paginates-ledger` 验证续页成功、重复游标、截断、历史第 501 条同金额但本次未上链、客户端时钟超前及过期会话。

### C-03 · P1 · 旧 REST 回复可让较新的订单成交回退

**证据**　WS 和 REST 对账都丢弃 `statusTimestamp`，持久 store 接受不同状态覆盖。两笔全部平仓中，A 已收到 `filled@200`，后续 WS 帧替换当前数组后旧查询迟到给出 `open@100`。若 B 在确认窗结束后才成交，批次仍可停在未确认。确认窗超时分支会释放资产占位，本项影响的是结果对账和反馈。[对账入口 270、307、474–491](../../../apps/terminal/src/components/trade/order-reconciliation.tsx) · [持久 store 457–493](../../../apps/terminal/src/stores/use-pending-order-store.ts) · [SDK WS 规格](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/subscription/_methods/orderUpdates.ts#L63-L66)

**修复与验收**　WS 与 REST 贯通并校验状态时间戳，在每个子单的持久记录内将状态与时间一起写入。有时间戳时忽略较早更新，同毫秒按现有历史订单阶段排序。协议终态禁止退回 `open` 或 `triggered`，包括重新载入没有时间戳的旧记录。用 `close-all-reconciliation-ignores-late-older-rest-state` 交错 WS、REST 和确认窗口，断言 A 保持成交、B 到达后正确结清。另测同毫秒和旧记录。[已有历史订单排序](../../../packages/hl-react/src/registries/historical-orders.ts)

### C-05 · P1 · 普通历史读取绕过 REST 权重节流

**证据**　补充旧 P1-01 的 Batch 1。市场资金费图与普通账本逐页直接调用 Info。按 90 天 2,160 点模型，带重叠游标五页约 209 权重。三张未缓存图加同时段 720 权重的受控任务等于 1,347，高于每 IP 每分钟 1,200。普通账本每页另耗 20。复核还确认 `acquire()` 只看已完成记账，多条在途查询可读到同一份余量。实际 429 取决于请求时序和同 IP 流量。[市场资金费 51–66](../../../apps/terminal/src/lib/trade/market-funding-history.ts) · [普通账本 55–79](../../../apps/terminal/src/hooks/trade/use-account-ledger.ts) · [权重检查 56–76](../../../apps/terminal/src/lib/trade/info-weight-pacer.ts) · [官方限额](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits)

**修复与验收**　接入现有每网络、每标签页 720 的历史预算，覆盖两个入口及 Vault 分页。发送前原子占用保守权重，结算时按实际大小修正。发出前取消释放预留，发出后取消或不确定失败保留预留权重，重试重新入预算。无 `Retry-After` 的 429 复用 60 秒回退。用 `history-page-reads-share-rest-budget` 检查并发、重试与取消，并以预算 100、两个并发申请 60 证明第二个必须等待。出口 IP 总流量由服务端裁决。

### C-06 · P1 · 单标签页可越过共享 WebSocket 建连上限

**证据**　ADR 0050 第 147 行已登记共享端不受 24 次池预算约束。本轮补上单标签页重现路径。假 socket 验证补丁后的 SDK 能产生初连加 30 次替代连接，未触发 SDK backoff。每隔 1.5 秒网络恢复一次且替代连接在下一次前打开，45 秒内可尝试 31 次。若订单簿池已占用 24 次，同一滚动窗再有 7 次共享建连也足以越界。服务端握手拒绝形式未验证。[网络恢复 460–475](../../../packages/hl-react/src/store.ts) · [客户端工厂 82–88](../../../packages/hl-react/src/clients.ts) · [rews 补丁](../../../patches/@nktkas__rews@4.1.0.patch) · [官方限额](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits)

**修复与验收**　在物理建连边界统一计入初次、自动和显式建连，连接池和共享 socket 复用每网络、每页面最多 24 次的 60 秒预算。合并仍在握手的恢复请求，紧张时共享端优先于订单簿预热。有额度时恢复立即开始，并保留不等待旧 `close` 的语义。用 `pool-and-shared-reconnect-share-rolling-open-budget` 验证第 25 次须等待配额、池与共享端共计、正常恢复即时、旧连接晚到事件不污染新连接、离线期间取消等待。该预算只约束本页。[ADR 0050](../../adr/0050-websocket-recovery-on-resume.md)

### C-04 · P2 · 超大市价平仓没有单笔名义预警

**证据**　单仓和全平均为每仓构造一笔 `reduceOnly + FrontendMarket`，确认面无上限提示。BTC 资产最大杠杆 40× 时，公开市价档为 3,000 万。400 BTC、参考价 100,000 对应 4,000 万，按 95,000 保护价也有 3,800 万。公开资料未明确这类只减单的例外、精确限额归类和计价基准。复核确认预警缺口，撤回原报告对拒单的确定性推断。[单仓 206–217](../../../apps/terminal/src/hooks/trade/use-position-market-close-submit.ts) · [全部平仓 643–662](../../../apps/terminal/src/hooks/trade/use-position-close-all-submit.ts) · [官方合约规格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications#crypto-perps) · [SDK 上限表](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/info/_methods/maxMarketOrderNtls.ts#L17-L29)

**修复与验收**　确认面用资产 `maxLeverage` 和现有 `maxMarketOrderNtls` 表计算参考上限，按确认数量与新鲜参考价超过公开档位时给出一次「可能超出单笔限制」的提示，给出手动分批入口或说明。保留提交语义和确认范围。用 `market-close-warns-about-single-order-notional-cap` 验证资产 40×、用户 20× 时选 3,000 万档，400 BTC 提示、200 BTC 无提示、表缺失或畸形不误报。只有协议计价和覆盖范围取得单独证据，才重新决定是否需要硬拦截或经用户明确选择的拆单。

### C-07 · P2 · 全仓纯减仓预估错误地补足初始保证金

**证据**　11 月 4 日加入补足公式时不估算减仓，11 月 19 日开启减仓预估后补足条件沿用。40× 档、当前杠杆 2×、仓位多 10 手、参考价 100、账户权益 49 时，卖出 1 手并扣费 0.055，剩余 9 手权益 48.945。按强平方程得 95.75865，距标记价约 4.24%。当前函数把权益补至 450，算出 50.63291，消掉 5% 警告。此路径不需要开仓初始保证金。[投影 389–402、补足 458–461](../../../apps/terminal/src/domain/trade/order/liquidation.ts) · [11 月 19 日记录](2026-11-19-order-math-audit-fixes.md) · [保证金规则](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining#initial-margin-and-leverage) · [强平公式](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations#computing-liquidation-price)

**修复与验收**　由投影的实际成交量和闭合量计算是否有新敞口。全仓开仓、加仓及反手新开的现有补足逻辑继续生效，纯减仓直接用扣费后的权益。用 `does-not-top-up-executable-cross-reductions` 验证只减和普通反向减仓均返回约 95.75865 并告警，同时覆盖真实权益低于维持保证金、反手开仓以及恰好全平。

### C-08 · P2 · 零分母抵押池导致其他池的风险比率也被隐藏

**证据**　完整快照的 USDC 池为 `80 / 100`、USDT 池为 `1 / 0`。官方算法继续遍历并得到 `0.8`，当前函数提前返回 `null`，桌面丢失数值，手机直接回落为 `0%`，读屏也使用该文字。若只有 `1 / 0` 的池，直接照搬公式会返回初始值 `0`，同样会低估已知风险。[余额计算 416–427](../../../apps/terminal/src/domain/trade/balances.ts) · [手机概览 80、118–141](../../../apps/terminal/src/components/trade/mobile/mobile-account-view.tsx) · [官方统一账户比例](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/account-abstraction-modes#unified-account-ratio)

**修复与验收**　将有效池最大比值与「有池存在维持保证金但可用抵押非正」状态一起输出。双池仍显示 80%，异常池通过既有风险指标呈高危。只有异常池时，百分比用稳定占位并保留已确认高危。缺失或畸形快照沿用未就绪处理。风险指标视觉和读屏由同一状态产生，实施时同步限定这一项在移动数据展示规范中的例外。用 `unified-margin-ratio-keeps-other-valid-pools` 验证双池数值与危险态、单异常池无 `0%`、真正零风险及缺元数据。[移动数据规范](../../mobile-data-presentation.md)

### C-09 · P2 · Vault 提现流水将佣金加回净到账

**证据**　流水和 CSV 的 `Account Value Change` 使用 `netWithdrawnUsd + commission`，Fee 留空。官方示例净额 190、佣金 10，本机执行基线转换得 200 和 `null`。Vault 成功回执已使用净额，所以用户看到两个不同数值。[账本转换](../../../apps/terminal/src/lib/trade/account-ledger.ts) · [CSV](../../../apps/terminal/src/hooks/trade/use-account-ledger-csv.ts) · [官方净额示例](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/vaults/for-vault-depositors-legacy) · [SDK 字段](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/info/_methods/userNonFundingLedgerUpdates.ts#L239-L262)

**修复与验收**　列表和 CSV 共用 `netWithdrawnUsd`，佣金作为独立费用；平仓成本保留其独立语义。用 `vault-withdrawal-ledger-and-csv-show-net-amount` 验证回执与流水为 190、佣金为 10，并保留原有十进制精度回归。

### C-10 · P2 · 强平时权益被当成资金变动

**证据**　SDK 将 `liquidation.accountValue` 定义为强平时权益，允许有符号值。基线将正权益 `12` 映射为资金变动 `-12`，把负权益 `-1` 的记录过滤。官方说明盘口强平后仍可能保留抵押，也支持负权益情形。单个快照值不足以算出账户变动。[账本转换](../../../apps/terminal/src/lib/trade/account-ledger.ts) · [SDK 账本定义](https://github.com/nktkas/hyperliquid/blob/v0.33.3/src/api/info/_methods/userNonFundingLedgerUpdates.ts#L82-L106) · [强平](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/liquidations) · [自动减仓](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/auto-deleveraging)

**修复与验收**　账户账本上下文中保留合法的强平事件。SDK 的 delta 没有 `liquidatedUser`，事件不推断持仓接管方或被清算方。资金变化列留空，有展示需要时将 `accountValue` 单列为强平时权益。用 `liquidation-ledger-keeps-signed-equity-events` 验证正、零、负权益事件均进入列表与 CSV，金额不从权益取反得到。

### C-11 · P2 · 紧凑行情首帧拒绝官方允许的字段缺省

**证据**　官方 `midPx` 为可选，公共紧凑形状未声明 `dayBaseVlm`，终端业务也没有消费后者。基线首帧检查两者必填，缺任一项就抛 `invalid_frame`，触发整页会话回退明文流。历史采样带有扩展字段，当前线上是否省略未核对。[累积器 39–49、75–85、159–192](../../../packages/hl-react/src/subscriptions/compact-asset-ctxs.ts) · [回退 202–207](../../../apps/terminal/src/lib/hyperliquid/hooks/useMarketsInfo.ts) · [官方数据类型](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/subscriptions#data-type-definitions)

**修复与验收**　按协议必需字段判断首帧，单独处理可选的成交量与中间价。省略 `midPx` 与显式 `null` 保持各自含义。校验坏字段、索引和连接代次，重连仍清空累积器。用 `compact-context-first-snapshot-accepts-optional-fields` 验证两频道缺可选字段仍可接收后续增量，并证明坏帧仍按既有策略回退。

### C-12 · 已确认新增影响，实施待市场数据 · AQAv1 手续费折扣

**证据与裁定**　仓库已登记折扣缺失。新证据表明当前公式还影响现货净到账与两端全仓预估强平费用。普通现货卖出名义 1,000，基础 taker 0.07%、builder 0.01% 时，未折扣估算为 999.20，已确认 AQAv1 的报价币应为 999.34。AQAv2 无优惠。SDK 0.33.3 没有可靠区分两代的市场字段，本轮未核对具体市场资格，实施挂起。[既有记录](../../fee-display.md) · [净到账 198–207](../../../apps/terminal/src/domain/trade/swap.ts) · [AQA 规则](https://hyperliquid.gitbook.io/hyperliquid-docs/hypercore/aligned-quote-assets) · [费率公式](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees#fee-formula-for-developers)

**修复与验收**　取得按 token 可判定 AQAv1 的权威数据后，让下单费率、兑换费用和强平费用共用市场费率函数。用 `aligned-quote-fees-flow-through-swap-and-risk` 验证 AQAv1 净收 999.34，AQAv2 净收 999.20，builder 费用独立，HIP-3 部署者份额按官方公式处理。当前只登记影响范围。

## 验证与限制

- 通过 `git show 9a1b4e8e:<path>` 读取指定版本。主审用 Node 和 Big.js 复算 C-01，用假 WebSocket 与当前锁定 SDK 验证 C-06。还使用 TypeScript 在内存载入基线模块，检查 C-02 匹配、C-03 store 状态回退、C-07 强平公式、C-08 双池结果、C-09/C-10 账本转换和 C-11 的首帧拒绝。检查使用合成输入。未运行产品 Vitest 或浏览器回归，未访问真实交易、钱包或云账户接口。
- 文中测试名为修复验收用例，未宣称已运行。真实接口计费、服务端拒绝形式和历史保留只按可取得的文档与已有记录界定。
- 独立复核线程的执行记录列出 `gemini-4-neon`、`high` 和完成状态，运行回执未另外报告 `executedModel` 值。此次只保存本文件，未运行会写临时文件的 `memory:test`，未生成本地索引或提交。

## 后续与替代关系

先修 C-01。C-03 可独立处理，C-05 的预算改造与 C-02 的 Vault 分页按依赖顺序实施。C-06 单独验证订阅恢复。其余展示项按风险模型、账本和行情分组实施，待数据的 C-12 不进入本批。本文保留原 C-ID，替代原报告的本轮裁定与修复建议。
