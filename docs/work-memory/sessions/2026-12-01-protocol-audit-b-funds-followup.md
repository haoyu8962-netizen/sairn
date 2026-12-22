<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-protocol-audit-b-funds-followup",
  "date": "2026-12-01",
  "title": "协议正确性审查 B 复核：B-01 至 B-05 与 B-01 修复",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "hyperliquid-api", "pr-review"],
  "summary": "基于 origin/main 9a1b4e8e 复核《协议正确性审查 B》的 B-01 至 B-05：五条机制都存在，严重度多数下调（B-01 P1、B-02 P2、B-03 P2/P3、B-04 P3、B-05 P1）。本分支修 B-01：CCTP 无哈希授权意向不再按设备时钟删除，只凭 Arbitrum 最新区块与 authorizationState 的证据解除，删除只在资金锁内的存款关卡发生，自动充值宿主只读检查。B-02 与签名表文档在 claude/b02-b04-deposit-vault 分支。B-03、B-04、B-05 待运营方拍板。只有本地提交，未推送。",
  "thread": null,
  "baseCommit": "9a1b4e8e",
  "commits": ["5191d63df", "e8c9e89d2", "3c326bc80"],
  "sources": [
    { "path": "apps/terminal/src/lib/trade/cctp-deposit-tracking.ts" },
    { "path": "apps/terminal/src/lib/hyperliquid/use-deposit.ts" },
    { "path": "apps/terminal/src/components/trade/tradebox/embedded-deposit-auto-bridge.tsx" },
    { "path": "docs/cctp-deposits.md" },
    { "path": "docs/work-memory/sessions/2026-11-19-external-wallet-deposit-recovery.md" },
    { "url": "https://github.com/circlefin/stablecoin-evm/blob/master/contracts/v2/EIP3009.sol" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/onboarding/how-to-use-the-hyperevm" }
  ],
  "supersedes": []
}
-->
# 协议正确性审查 B 复核：B-01 至 B-05 与 B-01 修复

## 背景与范围

同步记录，未取得任务标识。2026-12-01（UTC+8）。运营方要求基于 `origin/main`（`9a1b4e8e`）复核上一轮只读审查 B（报告只在聊天里，没有存档）的 B-01 至 B-05：成立且无歧义的修掉，有产品取舍的列选项。只做本地提交，不推送、不开 PR。

## 结论与依据

### 复核结论

每条由两个独立子代理复核（一个专门证伪，一个追踪并给修法），结论只当线索，关键路径已对照源码。

| 条目 | 结论 | 复核后严重度 | 处理 |
|---|---|---|---|
| B-01 无哈希授权按设备时钟解锁 | 成立 | P1：只有外部钱包手动充值能造成两笔都成功（金额不绑定全余额）；赞助与自动路径绑定全余额，最多一笔成功 | 本分支修复 |
| B-02 已核验替换交易仍报未知并删记录 | 成立 | P2：资金照常入账，结果误报 | 另一分支修复 |
| B-03 Earn 借款 Max 不含账户与全局上限 | 成立 | P2/P3：超限由交易所拒绝，不多借；SDK 0.33.3 无上限字段 | 待拍板 |
| B-04 统一账户 Vault 依赖默认永续快照 | 成立 | P3：失败全部关闭，可重试；对账基线要动标记结构 | 待拍板 |
| B-05 普通 Send 接受系统地址 | 成立 | P1：官方 HyperEVM 指南写明向 `0x2222…` 发送 HYPE 以外的资产会丢失；仓库已有测试把「USDC 发到 0x2222…」当作正常提交 | 待拍板 |

### B-01 修复

- `readCctpSponsoredAuthorizationIntent` 不再按设备时钟删除。新增只读的 `inspectCctpSponsoredAuthorizationIntent`：设备时钟未到 `validBefore` 时不发请求；之后读 Arbitrum 最新区块，并按该区块号读 USDC `authorizationState(owner, authNonce)`。已使用，或未使用且区块时间不早于 `validBefore`，才判为不能再执行；请求失败、超时，或应答带 `error` 字段、不是恰好一个 0/1 字，都保持未结清。
- `settleCctpSponsoredAuthorizationIntent` 在检查之后按 nonce 删除，只由 `use-deposit.ts` 资金锁内的关卡调用；新意向也只在这把锁内写入。
- `EmbeddedDepositAutoBridge` 只读检查；设备过期后每 30 秒（`CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS`）查一次链，锁住的失败尝试只在链上证据之后释放；重渲染不推迟、也不取消已安排或进行中的检查；链检查期间换成新 nonce 时继续锁住；存储读取失败或检查失败后 30 秒再查；卸载取消在途检查。
- 文档 `docs/cctp-deposits.md` 与 `CHANGELOG.md` 同步，旧条目「at most one hour」改为说明到期按 Arbitrum 读取。

## 验证与限制

### 本机验证（`f69cb08d`）

- 先红后绿：把三个源文件还原到 `9a1b4e8e` 时，「设备时钟先过 validBefore」和「RPC 不可用」两个用例失败，修复后通过。宿主的五处新守卫各做一次变异（不查链直接释放、去掉保留最早定时、去掉在途保护、忽略替换 nonce、不可读时不重查），都有测试失败。
- 充值相关 11 个 Vitest 文件 771 项通过（`--maxWorkers=4`）。`pnpm --filter @sairn/terminal typecheck` 只剩图表库缺失引起的错误：工作树里没有执行 `pnpm chart:fetch`，与改动无关。改动文件过 Biome。
- `status-motion-surface-contract` 在一次并行运行中超时（5 秒），单独运行通过，另一工作树加长超时后也通过，属于机器负载。
- 未运行全量终端 Vitest、浏览器套件和生产构建。

### Codex 对抗审查（`gpt-6.2-astra`，只读，强度 low）

| 轮次 | 范围 | 评分 | 处理 |
|---|---|---|---|
| 1 | `9a1b4e8e..65ab822a` | 5.0 | 宿主改为只读检查；严格解码应答；释放前先查链；保留最早定时；修文档矛盾 |
| 2 | `65ab822a..a0922b06` | 5.0 | 链检查期间换成新 nonce 继续锁住；读取失败后重查；补测试和文档 |
| 3（确认，不再返工） | `a0922b06..f69cb08d` | 7.0 | 见下方未关闭项 |

未关闭（按运营方「最多自动返工 2 轮」停在这里）：

1. P1：宿主第一次处理无哈希错误时如果存储恰好不可读，不会安排复查；只有定时器已经建立之后的读取失败才会重查。
2. P1（作者判断为理论窗口）：回执与恢复路径在锁外按 nonce 比较后删除，比较与 `removeItem` 在同一同步调用里相邻，比改动之前没有变化；Codex 认为另一个标签页的执行时间没有上界，建议这两处也进资金锁。
3. P2：两次 RPC 只按区块号绑定，没有按区块哈希绑定（EIP-1898）。公共 Arbitrum RPC 是否支持没有核实，不支持的话会永久拦截，所以没有采用；文档已写明。
4. P2：`docs/cctp-deposits.md` 中关于赞助路径的一段仍写「返回哈希后只等精确回执」，和后文按链上证据结清的描述不一致。
5. 发布窗口残余：发布前已打开的旧版本标签页仍按设备时钟删除意向，直到重新加载。换存储键会让两版互相看不到意向，更糟，所以不改。

## 运营方裁决与收口（2026-12-01）

运营方在熔断后裁决：补修剩余的两个 P1，两个 P2 冻结。Claude 实现，提交 `2f8729ef3`。

- **P1 ①**：宿主第一次处理无哈希失败时，如果授权意向的存储读不出来，现在会安排 30 秒（`CCTP_AUTHORIZATION_CHAIN_RECHECK_SECONDS`）后的复查。新增测试覆盖这个过程：首次读失败，第一次复查仍失败，存储恢复后凭链上证据释放。把这处排程关掉的变异会让测试失败。
- **P1 ②**：回执路径（`use-deposit.ts` 的 smart 与 direct 两处）和恢复路径（`use-cctp-deposit-tracking.ts` 的 queryFn 与结清 effect）共 4 处删除，改为调用新的 `removeCctpSponsoredAuthorizationIntentUnderFundsLock`。它在资金锁内比较 nonce 并删除，不阻塞结果上报；拿不到锁时保留意向，交给存款门凭 Arbitrum 证据结清。单元测试验证：持锁期间另一个标签页换上的新意向不会被删；锁不可用时保留意向。把删除挪到锁外的变异会让 3 项测试失败。
- **冻结的 P2**：两次 RPC 没有按区块哈希绑定（EIP-1898）；`docs/cctp-deposits.md` 赞助路径那一段的措辞。另外本次复核报告的「回执测试未覆盖延迟授锁」，同样冻结。
- **验证**：充值相关 9 个测试文件 646 项通过；`typecheck` 退出码 0（图表库用本地副本安装）。
- **复核**：Codex（`gpt-6.2-sol`，只读，推理强度 medium）结论为无 P0/P1，评分 9/10，两个 P1 均已关闭；报告在工作树的 `.worklog/2026-12-01/b01-final-review/`。
- **下一轮单独开分支处理**（运营方口径）：
  - B-05：直接拦截普通 Send 发往系统地址，最高优先级；
  - B-04：按现货余额和账本证据修复；
  - B-03：SDK 拿不到权威上限时禁止硬编码，界面标注为估算值。

## 后续与替代关系

B-03、B-04、B-05 的选项见当次回复；B-02 的「关窗后才核验时两条通知并存」也列为后续项。本记录不取代任何旧记录；2026-11-19 外部钱包充值恢复记录中「validBefore 到期」解除意向的说法，由本记录改为按 Arbitrum 读取。

## 更正（2026-12-22）

本记录原来引用的是变基前的本机提交，GitHub 上没有它们，新克隆里 `pnpm memory:check` 会失败。元数据的 `commits` 已换成 `main` 上标题相同的提交；正文保留原哈希，对应关系：`65ab822a` → `5191d63df`、`a0922b06` → `e8c9e89d2`、`f69cb08d` → `3c326bc80`。其中 `65ab822a` 与 `main` 上的提交改动内容不完全相同，正文里针对它的验证结果只对原提交成立。
