<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2027-01-01-official-docs-followups",
  "date": "2027-01-01",
  "title": "图表历史补齐与官方文档不符各项的处理",
  "kind": "task",
  "status": "recorded",
  "topics": ["market-recovery", "order-entry", "account-funding", "ai-trading", "wallet-onboarding", "hyperliquid-api"],
  "summary": "深度评审留下的图表批次与 7 项官方文档不符逐项处理：图表改为就地补齐 K 线（ADR 0087）；TWAP 间隔列、改单拒绝文案、请求权重台账、AI 账户模式、钱包重连提示五项改代码；Earn 存入上限与低 LTV 阈值两项有依据地不改。",
  "thread": null,
  "baseCommit": "e15b8eb8e879b28729de404f51f32434aec9bba1",
  "commits": ["29fa0c7554f36ac84ab8153851f3cca43cbb9630", "597a3e111076a5a717fbd156a91bbae2552fd0ae", "3799bcffefe7abea69841febb7fe7cf691e24312", "e0a31d276d20396d7124b73a256010ed234e0aca", "78b98a6b764e0a983feae06ec451cd0887d496f8", "ad470a3f708b8d258364fdc7a95d26661d3c54e3", "0bf6c50dcb61504de213328d712d91964e0952e3", "978a9eb9c900f1c88cc3d7ee3d43d1b9a1652e2c", "005716f8ea01bda272c01dddbc23f386773159ba", "433ffe8a4844006d6bd7000925cf3b2f0ad1393c", "42888fa5eac35f84e4bb405c0a041130fbcb047e", "71c5f79954815faa24d44cfee62fa9c063e2d2f6", "da972a070b9fba0547b4700b995514a41cacd47e", "6dfac5dd37518796ec567ed112294877b03bc27d", "5a93b3994fdc4ab61313a5e80d73c7a7eaa5cb7a"],
  "sources": [
    { "path": "docs/adr/0087-chart-series-repair-in-place.md" },
    { "path": "docs/runtime-guardrails.md" },
    { "path": "docs/trading-toolbar-redesign.md" },
    { "path": "docs/earn.md" },
    { "path": "docs/agents/protocol-facts.md" },
    { "path": "docs/work-memory/sessions/2027-01-01-deep-review-fixes.md" }
  ],
  "supersedes": []
}
-->
# 图表历史补齐与官方文档不符各项的处理

## 背景与范围

[深度评审](2027-01-01-deep-review-fixes.md)合入后，还留下两类没有处理的问题：没通过验收的图表批次（G-2-1、b、c），以及与官方文档不符、基线已有的 7 项。运营方要求深入核对官方开发文档，研究充分且必要的方案，用合理的复杂度与性能代价完成，并由 GPT‑6.3（低强度）做对抗评审和验收。

约束不变：不接真实账户与钥匙，不签真实订单，不向任何网络提交，不部署。

每一项先由研究子任务查官方原文、SDK 类型与现有实现，再由另一个子任务反驳方案，最后定一份裁定，才开始写代码。

## 结论与依据

**图表：重写重连与失败时的处理，不再整张重载。** 旧分支（`fix/dr0101-chart`）每修一处就多一条特例，三轮验收都有回退，没有沿用。新方案只有一条规则：推送流先有一帧落在图表最新的那根上，才能追加新的一根；否则先用一次 K 线快照补齐。方案、官方依据、备选与代价在 [ADR 0087](../../adr/0087-chart-series-repair-in-place.md)。它同时删掉了原来的缓存与多处按当前市场丢弃请求的判断。

**与官方文档不符的各项**

| 项 | 官方原文的要点 | 决定 |
| --- | --- | --- |
| 桌面 TWAP 表一律写「Every 30 seconds」 | [间隔由总数量与运行时间算出，最短 30 秒](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/order-types)；没有公式，接口也不返回 | 去掉这一列 |
| 改限价单不带 `always_place` | [不带时 GTC 改单会变成 ALO，能立即成交的会被拒绝](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#modify-an-order) | 请求不变：带上它，原单没撤成也会挂新单，可能成交两份。只改拒绝时的文案，不再说用户下过 Post Only 单 |
| `reserveRequestWeight` 显示为现货的正数 | [从永续余额扣款](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint#reserve-additional-actions) | 显示为永续支出；接口给的符号没有文档，所以一律按支出显示 |
| AI 工具不认识 `dexAbstraction` | [官方仍列为可能的返回值](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint#query-a-users-abstraction-state)，没有写总额怎么算 | 认识这个模式，仍不给总额 |
| `connectWallet` 传 `suggestedAddress` | [Privy 3.0 已移除](https://docs.privy.io/basics/react/advanced/migrating-to-3.0) | 改用窗口说明文字写出应连接的地址；不知道地址时不打开窗口。地址核对仍是唯一守卫 |
| Earn 存入的 Max 不计存入上限 | 上限只写在散文里，接口没有字段，也没有写超出时怎么处理 | 不改代码，原因与复核条件写进 [earn.md](../../earn.md) |
| 抵押品 LTV 低于 50% 的清算阈值 | 组合保证金页与官方前端的公式不同；手动借款只写了 HYPE 与 BTC | 不改代码：两个网络当天都没有这样的抵押品 |

研究中另外发现并改正：TWAP 分片成交的去重只看 `tid`，与最近成交的规则不一致，改为时间、币种、`tid`。文档里把 TP/SL 修改写成 `batchModify`，实际是先撤后下，已更正。

随机时序测试另查出一处并改正：从未成交的市场在首次加载途中被离开，有了成交再回来时一直空白。同一测试起初还报过两处，已经写好修正，在真实图表上核对后发现是替身把图表库一个默认开启的开关当成关闭，真实页面不会发生，于是撤回，只把这个依赖写进 ADR 0087。教训：替身里凡是写死的第三方开关，要先在真实库上读一次实际值。

合并候选的评审再查出一处：空市场的首次加载已经结束，用户几秒内就回来，其间有了第一笔成交，再跨到下一根时，第一根 K 线会一直缺着。改为空历史只确认到请求发出时正在进行的那根，第一帧更晚就先重载一次（ADR 0087 决策 8，`6dfac5dd3`）。随机时序测试漏掉它，是因为脚本把“图表无从得知的成交”一律放行，没有再看下一笔成交之后是否补齐；现在补上了这一步。

## 验证与限制

**运行过的检查**

- 每处行为修正都先有失败的测试：图表的单测与探针场景在修正前的提交上失败，文档批次的流水与重连用例在 `fecc4f46c` 上失败。
- 真实图表库 28.3.0 的探针（`chart-history-probe.mjs`，交易所为替身）20 个场景在 Chromium 与 WebKit 都通过。改动前的代码只读过其中 18 个：Chromium 通过 1 个，WebKit 两次读数为 1 个和 2 个；新增的两个（空市场几秒内回来，1 分钟与日线）在 `8be089e61` 上失败，没有在改动前的代码上读过。
- 随机时序测试（脚本不入库）在最终图表代码上跑了 6,000 个普通种子、2,000 个沉寂市场种子和 6,000 个起初没有任何成交的种子，都没有不一致。判定口径：结束时的差别如果全部来自推送流和快照都没有告诉过图表的成交，先不算，但换到下一根、再成交一次之后必须全部正确。普通种子里有 124 个走了这条路，沉寂市场 22 个，没有成交的 80 个。
  - 上一版脚本没有后半句。那时 8,000 个种子报 1 个不一致，另有 125 次（落后的快照）、56 次（没有落后）和 1 次（两次断线之间的旧回答）差别被直接放行，所以“只有 1 个”不能当作覆盖结论。
  - 新口径下 `8be089e61` 的 1,400 个普通种子有 3 个、500 个没有成交的种子有 1 个不一致，都是上面那处；同一段里还有 1 个是脚本在订阅确认之前就报推送出错，SDK 不会这样，已改脚本。另一个种子报图表库内部错误，是脚本在图表库的回调里同步重建组件；真实组件要等一次异步加载才移除，改脚本后通过。
  - 去掉“先确认”的反证里，300 个种子有 47 个不一致（按旧口径）。
- 账户表格浏览器套件 31 项通过（在 `978a9eb9c` 上；之后没有再改这些表格）。
- 代码候选 `dee9d0410`：终端完整测试 926 个文件、16,418 项通过，另有 1 个文件按设计跳过（WebSocket 长跑，需要显式开启）。其中 `vite-development-cache` 第一次报 5173 端口被占用，当时另一个会话也在本机跑测试；单独重跑两次都通过。`hl-core`、`agent`、`auto`、`remote-mcp` 各包测试与类型检查通过。
- 两种开关状态的生产构建都通过。合并后桌面启动余量两次低于发布预检要求的 200（都是 172 字节），都靠删掉不起作用的代码解决，没有调高上限：先是行情存储里无人到达的分支（`da972a070`），再是限流提示里永远成立的请求身份比对（`5a93b3994`；请求先后已由 `classifyHistoryRequest` 判定，真实图表上核对过居中与角落两种提示和恢复后消失，两个引擎各一次）。最终余量：开关全开时桌面 278、手机 280，全关时 600 与 279；main 开关全开时桌面为 277。代码不变、只是文件名哈希变化，也会让这个数字上下浮动约 50 字节，发布前以当次构建为准。

**独立评审（GPT‑6.3，低强度，每轮新会话、固定提交、只读工作区）**

| 批次 | 轮次 | 结果 |
| --- | --- | --- |
| 图表 | `a941fca57`、`0bf6c50dc`、`41115f75e` | 三轮均不通过，依次指出 4、3、1 处问题（F8–F15），逐条确认后修正 |
| 官方文档 | `fecc4f46c`、`978a9eb9c` | 第一轮 4 条，改正后八项全部通过，另两条次要意见已处理 |
| 合并候选 | `7928b8448` | 不通过：空市场快速返回缺第一根（F16）、随机测试口径没写清（F17）；其余全部通过 |
| 合并候选 | 修正后一轮 | 评审后补记 |

**没有验证的**

- 真实的改单拒绝文本，以及改单被拒后原单是否还在：要签名并提交真实订单，留给运营方。
- `reserveRequestWeight` 台账行的真实符号；Privy 真实窗口里的地址提示。
- 手机锁屏、切换网络等真实断线，以及 Firefox。
- 图表只对 28.3.0 验证过；升级后要重跑探针，并重新核对 ADR 0087 列出的图表库行为。

## 后续与替代关系

- 没有推送、没有合入、没有发布；分支为 `fix/official-docs-followups`（含 `fix/chart-history-recovery` 与 `fix/docs-mismatches`）。
- 旧分支 `fix/dr0101-chart`（`544916b10`）由本次的图表方案取代，不再继续。
- Earn 存入上限与低 LTV 阈值没有改代码，复核条件写在 [earn.md](../../earn.md)。
- AI 下单链接证据（PR #154）属于另一个会话，本次没有改动它的分支。
- 本记录补充[深度评审记录](2027-01-01-deep-review-fixes.md)里「没有改」与「未完成」两段，其余结论不变。
