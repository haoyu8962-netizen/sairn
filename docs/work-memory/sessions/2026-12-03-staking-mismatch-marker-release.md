<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-staking-mismatch-marker-release",
  "date": "2026-12-03",
  "title": "质押签后地址不符时释放资金锁（G2-02），Circle forwardState 待确认（L4a-01）",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "pr-review"],
  "summary": "深度体检 P3 的 G2-02 已复现并修复：质押提交过了 SDK 边界后，钱包签名恢复出别的地址（WalletAccountMismatchError，SDK 包进 AbstractWalletError.cause）时请求确定没发出，原分类器却判为 unknown 并保留资金锁；现在与 isExchangeRequestStoppedBeforeSending 接受的错误一起按发送前失败处理并请求删除标记。Codex 复审另发现一条既有问题：HttpRequestError 的 message 带响应正文，正文像钱包拒绝时被判为 rejected 并删除标记，一并修为只读对账。L4a-01 未改：Circle 官方 Iris API 文档里 forwardState 只是 type: string，没有枚举，只有 SDK 列出 FAILED 等值，按运营方规则标记「待确认 Circle 官方 forwardState 枚举」。只跑了单元测试与变异，没有真实钱包或浏览器验证。",
  "thread": null,
  "baseCommit": "3660f232a11d737fe153267e97e510623ef6307a",
  "commits": [],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-03-deep-audit-readonly.md" },
    { "path": "apps/terminal/src/components/staking/use-staking-actions.ts" },
    { "path": "apps/terminal/src/lib/errors/action-error.ts" },
    { "path": "apps/terminal/src/components/staking/__tests__/staking-actions.test.ts" },
    { "path": "apps/terminal/src/components/staking/__tests__/use-staking-actions.test.tsx" },
    { "path": "docs/leaderboard-vaults-staking-redesign-notes.md" },
    { "path": "packages/hl-react/src/wallet.ts" },
    { "path": "packages/hl-react/src/internal/exchange/request-scheduler.ts" },
    { "path": "apps/terminal/src/components/vaults/vault-action-domain.ts" },
    { "path": "apps/terminal/src/lib/trade/cctp-deposit-tracking.ts" },
    { "path": "docs/cctp-deposits.md" },
    { "url": "https://developers.circle.com/api-reference/cctp/all/get-messages-v2" },
    { "url": "https://developers.circle.com/cctp/concepts/forwarding-service" },
    { "url": "https://www.npmjs.com/package/@circle-fin/provider-cctp-v2" },
    { "url": "https://www.npmjs.com/package/@circle-fin/provider-cctpx" }
  ],
  "supersedes": []
}
-->
# 质押签后地址不符时释放资金锁（G2-02），Circle forwardState 待确认（L4a-01）

## 背景与范围

这是同步记录。2026-12-03，运营方要求核实并修复 [只读深度体检](2026-12-03-deep-audit-readonly.md) 列为优先加固的两条 P3：G2-02 和 L4a-01。报告里的 P3 没有经过独立反驳，所以运营方要求：每条修改前，都要先复现，或者先核实官方权威文档；不得顺手修改别的项目。L4a-01 还附带一条硬性规则：Circle 官方 CCTP V2 Iris API 文档如果不能确认 `forwardState` 的枚举值，就不猜，本次只修 G2-02。

- 工作树：`.claude/worktrees/fix-p3-funds-hardening`。
- 分支：`fix/staking-mismatch-and-cctp-forward`，从 `origin/main` = `3660f232a` 新建，`--no-track`。
- 没有会话导出，`thread` 记为 null。

## 结论与依据

### G2-02：已复现并修复

**路径（观察）**：

1. 质押提交通过 SDK 边界（`lease.sdkBoundaryPassed = true`）后，SDK 请求钱包签名。签名恢复出的地址不是 owner，或者签名无法恢复时，`packages/hl-react/src/wallet.ts` 的 `assertTypedDataSignedBy` 抛出 `WalletAccountMismatchError`（第 63、65 行；内嵌 owner 经 `owner-signer-client.ts:94` 走同一函数）。另外，`useExchange.ts:200` 在边界检查之后、调用 SDK 之前，发现所选钱包已经不是 owner 时，也会抛同一个错误。
2. `@nktkas/hyperliquid@0.33.3` 的 `signTypedData` 把这个错误包进 `AbstractWalletError("Failed to sign the typed data using the wallet", { cause })`。`unwrapExchangeSignerGuardError` 只解开截止时间错误和请求失效错误，不解这一层。
3. 到这一步，传输还没有被调用，请求确定没有发出。
4. 原 `classifyStakingActionError` 只认 `isExchangeRequestNotSentError`，于是这个错误落进 `unknown`：
   - 不清除资金动作标记；
   - 做 6 次只读对账，结果仍是 `unknown`。
5. 在没有匹配的历史和余额变化时，这个标记会挡住该 owner 在该网络上的 Vault 和 Staking 提交，直到用户在恢复面板手动清除。

**复现（修复前）**：

- 纯函数测试和钩子测试都按预期变红。
- 钩子测试用真实 SDK `ExchangeClient` 和 `toHyperliquidWallet`，以另一把私钥签名，传输被调用 0 次。修复前的结果是 `unknown`，标记被保留。
- 日志位于 `.worklog/2026-12-03/fix-p3-funds-hardening/g202-repro.log` 和 `g202-probe.log`。

**修复**：

- 新增 `isWalletAccountMismatchError`（`lib/errors/action-error.ts`）。它用已有的 `hasErrorName` 匹配：可以是错误本身，也可以是 `AbstractWalletError` 下面一层的 `cause`。
- 分类器改用 `isExchangeRequestStoppedBeforeSending(error) || isWalletAccountMismatchError(error)`，判为 `preflight`，结果是 `apiError` 加 `preflightFailed`，并请求删除标记。
- `isExchangeRequestStoppedBeforeSending` 是原 `isExchangeRequestNotSentError` 的超集，多了资金锁、法律复查、预执行守卫超时和 `FundsActionFeedbackCause`，所以这些名字在 SDK 边界之后出现时，也按未发送处理。
- 推断（读代码，未单独测试）：按现在的调用顺序，资金锁和法律复查都在 `executionGuard` 设置边界标记之前运行（`useExchange.ts:246-262`、`use-staking-actions.ts:348`），所以这部分扩展目前只是防御性的。用户实际能遇到的新变化，是签后地址不符。截止时间和请求失效在修复前就已经按未发送处理。
- 修复后的日志位于 `g202-fixed.log`。

**Codex 复审发现的既有问题（P1，一并修复）**：

- SDK 的 `HttpRequestError.message` 会带上响应正文（`"${status} ${statusText} - ${detail}"`）。
- 签名后发出的请求如果收到 502，正文写着 `User rejected the request`，原分类器会被钱包拒绝正则命中，判为 `rejected`，删除标记，跳过对账。网关错误页并不能证明上游没有执行，这时重新提交可能造成第二笔资金动作。
- 修复：在 SDK 边界之后，确定拒绝（`ApiRequestError`、`ValidationError`）之后，钱包拒绝判断之前，把 `TransportError`、`HttpRequestError`、`WebSocketRequestError`、`ExchangeResponseUnverifiedError` 一律判为 `unknown`。这样会进入只读对账：历史和余额匹配就报成功，否则保留标记。
- 修复前，新加的纯函数用例和钩子用例先变红：分类为 `rejected`，对账读次数没有增加。日志位于 `.worklog/2026-12-03/fix-p3-funds-hardening/p1-repro.log`，修复后为 `p1-fixed.log`。

**没有改的**：

- 失败说明文案没有改。签后地址不符现在显示 `Request not submitted` 加通用的 `preflightFailed` 说明，见「后续」。
- `isExchangeRequestStoppedBeforeSending` 的其他调用方没有改：`api-wallet-approval-errors.ts`、`deposit-modal.tsx`、`lib/errors/format.ts`。Vault 分类器也没有改，见「后续」。
- `isWalletAccountMismatchError` 只有质押在用。

### L4a-01：未修改，待确认 Circle 官方 `forwardState` 枚举

- **官方 Iris API 参考**（`GET /v2/messages/{sourceDomainId}`，即 get-messages-v2）：
  - OpenAPI 的 `ForwardState` 是 `type: string`，描述为 "The state of the forward transaction."，只有 `example: PENDING`，没有 `enum`。
  - 两个响应示例只出现 `PENDING` 和 `COMPLETE`。
- **官方概念页和指南**：forwarding-service 概念页，以及转发、重试失败 mint、排障等 how-to 页面，都没有列出 `forwardState` 的取值，也没有说明失败状态。
- **只有 SDK 列出了枚举**：
  - `@circle-fin/provider-cctp-v2@1.14.9` 的类型声明是 `'PENDING' | 'CONFIRMED' | 'COMPLETE' | 'FAILED' | null`，其中 `FAILED` 注释为 "Relayer failed to process the mint (user may need manual mint)"。
  - `@circle-fin/provider-cctpx@1.0.10` 还多一个用于非 USDC 的 `SENT`。
  - SDK 不是 API 的权威定义，而且和 OpenAPI 示例互相矛盾：SDK 说 `forwardTxHash` 只在 `CONFIRMED` 或 `COMPLETE` 时出现，OpenAPI 的 `PENDING` 示例却带着 `forwardTxHash`。
- **结论**：按运营方规则，不猜枚举值。`cctp-deposit-tracking.ts` 和 `docs/cctp-deposits.md` 都没有改。

**2026-12-27 更正（上面的原文保留）**：Circle 官方页面现在写明了失败状态，上面「官方概念页和指南」一条不再成立，不修改的理由随之失效。

- Circle 官方的 [post-mint actions 说明](https://developers.circle.com/crosschain-transfers/post-mint-actions/how-it-works.md)写明，目标链执行失败时 `GET /v2/messages` 的 `forwardState` 是 `FAILED`，消息没有铸造，任何人都可以再次提交。官方[示例代码](https://developers.circle.com/cctp/post-mint-actions/deposit-into-vault)也直接比较 `forwardState === "FAILED"`。
- get-messages-v2 参考页里 `ForwardState` 仍是没有枚举的字符串。上述页面讲的是 post-mint executor 路径，Circle 的 HyperCore 页面没有提到这个值，也没有观察到真实的 `FAILED` 响应。
- `parseCircleCctpMessagesResponse` 现在只识别 `FAILED` 这一个值：不论有没有 `forwardTxHash`，都按「状态未知」结束跟踪并释放恢复记录，不报充值失败。其余取值的处理不变。当前规则见 [CCTP 充值文档](../../cctp-deposits.md)。下文「后续」中 L4a-01 的「待运营方决定」由此取代，`forwardTxHash` 出现时机的矛盾仍未确认。

## 验证与限制

工作区基线 `3660f232a`，改动尚未提交时运行。

| 检查 | 结果 |
|---|---|
| `pnpm exec biome check` 本任务 4 个 TS 文件 | 通过 |
| `pnpm --filter @sairn/terminal typecheck` | 通过（全量前一次，补完最后两项测试后又一次） |
| 质押两个测试文件 | 53/53 通过（最终版本） |
| `pnpm --filter @sairn/terminal test --maxWorkers=4` 全量 | 840 个文件中 8 个失败，13503 个用例中 39 个失败，均为超时或超时连带 |
| 失败的 8 个文件单独重跑，`--maxWorkers=2` | 仍超时 |
| 失败的 8 个文件，`--maxWorkers=1 --testTimeout=60000 --hookTimeout=180000` | 8/8 文件、363/363 用例通过 |

**全量测试说明**：全量运行时，本机负载均值是 83–97，主要是其他会话的 node 和 ugrep 进程。

- 失败的 8 个文件是 `chart-build-assets`、`global-modals-hip3-disclaimer`、`i18n-reactivity-contract`、`mobile-agent-sync-modal`、`positions-panel-preload`、`status-motion-surface-contract`、`subscription-limit-release`、`user-menu-recovery-cache`。
- 每个文件的第一处失败都是 `Test timed out` 或 `Hook timed out`；同一文件里后面的失败，是同一次渲染没完成造成的连带失败。
- 这些文件都不导入质押钩子。`status-motion-surface-contract` 只登记了未改动的 `staking-view.tsx`。
- 改分类器之前的第一次全量（同样 `--maxWorkers=4`），只有 `subscription-limit-release` 一个超时；它单独运行时 3.2 秒通过。
- 放宽超时后通过，只能说明这些失败与负载有关，不等于在默认超时下验证通过。默认条件下的全量绿灯，要等负载降下来后再跑，或者以 CI 为准。
- 全量跑完后，又补了三项质押测试（见下面「对抗复审」）、`isWalletAccountMismatchError` 的 JSDoc 和文档措辞，没有改任何运行时代码。这之后只重跑了质押两个测试文件和 typecheck，没有再跑全量。
- 日志在 `.worklog/2026-12-03/fix-p3-funds-hardening/` 下：`full-test-2.log`、`rerun-8.log`、`rerun-8-relaxed.log`、`typecheck2.log`、`typecheck3.log`。

**变异**：每项把源码改一处，跑质押两个测试文件，跑完恢复源码。runner 是会话临时目录里的脚本，结果已复制到 `.worklog/2026-12-03/fix-p3-funds-hardening/mutations-final.log`。12 项全部变红，每项跑完后 `git diff` 确认源码已恢复。

| 变异 | 改法 | 变红用例数 |
|---|---|---|
| G-M1 | `\|\|` 改 `&&` | 4 |
| G-M2 | 去掉 `isWalletAccountMismatchError` | 2 |
| G-M3 | 只认截止时间、请求失效两个名字 | 1 |
| G-M4 | `isWalletAccountMismatchError` 改为沿 `cause` 链无限深搜 | 1 |
| G-M5 | SDK 边界后一律 `preflight` | 8 |
| P-M1 | 去掉传输错误判断 | 2 |
| P-M2 | 名单去掉 `HttpRequestError` | 2 |
| P-M3 | 名单去掉 `WebSocketRequestError` | 1 |
| P-M4 | 名单去掉 `TransportError` | 1 |
| P-M5 | 名单去掉 `ExchangeResponseUnverifiedError` | 1 |
| R-M1 | 传输错误判断挪到边界判断之前 | 1 |
| R-M2 | 边界后的 `AbstractWalletError` 一律 `unknown` | 3 |

**Codex 复审**：

- 命令：`codex exec -m gpt-6.2-astra -s read-only -c approval_policy='"never"' -c model_reasoning_effort='"low"'`，一轮，评分 7.0/10。
- P1 ×1：上面的 502 正文问题，已修。
- P3 ×3：
  - 附注和 CHANGELOG 漏写了确定拒绝的分支，以及「对账成功」的分支：已改写。
  - 「历史永远不能确认」说得过强：已改为「在没有匹配历史与余额变化时」。
  - 删除标记的结果没有检查：没有改代码，把文档里的保证限定为删除成功时，并列为后续。
- 变异缺口：补了四类测试。
  - 「未发送错误只是 HTTP 或未核实错误的 `cause`」时保留标记；
  - 钩子测试经过生产的 `unwrapExchangeSignerGuardError`；
  - 签名后地址不符时没有对账读；
  - 钩子级 502 用例。
- 没有补「AbstractWalletError 双层包装」的用例：SDK 遇到已经是 `AbstractWalletError` 的错误会原样抛出，不会包两层。

**对抗复审**（Codex 之后，针对最终 diff）：

- 只读多代理工作流：3 个审查角度，分别是分类器安全、文档对照代码、测试强度；每条发现再交给 1 名反驳者，共 13 个代理。
- 结果：发现 10 条，全是 P3；反驳者驳回 4 条，6 条成立。成立的 6 条处理如下：
  - CHANGELOG 第一条的「wherever they are raised」说过了头。边界之后、发送之前，还有 nonce 分配失败、钱包取地址、取链 ID 或签名时的非拒绝失败，这些仍判 `unknown`。已把措辞限定到本次覆盖的情形，这类失败列入后续。
  - CHANGELOG 首句把范围说成整个资金操作，实际只有 Vault 和 Staking 读这个标记；另外用了内部术语。已改为「new Vault and Staking actions」，并改用界面名称 `Pending funds operation`、`Clear record`。
  - 附注里的括号漏了 `FundsActionFeedbackCause`，对 `WalletAccountMismatchError` 来源的描述也偏窄。已补全，JSDoc 一并改。
  - 任务记录说「见后续」，后续里却没有文案这一项。已补。
  - 没有测试钉住「边界之前的传输错误仍按 preflight 处理」。已补纯函数用例，R-M1 能使它变红。
  - 真实钱包拒绝只用手工对象测过。已补用 SDK 的 `AbstractWalletError` 包 viem `UserRejectedRequestError` 的纯函数用例和钩子用例，R-M2 能使它们变红。
- 被驳回的 4 条：
  - 附注第 (3) 点只在分类器单独调用时成立（两条）：附注本身就写明说的是这个函数，生产路径不会构造那种错误；
  - 地址不符的提示文字不是本次引入的；
  - 「Web Lock 不可用」这个例子不成立：附注只说标记会留下、恢复面板仍提供清除，这两点都成立。
- 结果 JSON：`.worklog/2026-12-03/fix-p3-funds-hardening/adversarial-review.json`。

**没有覆盖的**：

- 没有用真实外部钱包或内嵌钱包制造签后地址不符；钩子测试替换了 `useExchange`，只经过 SDK 的 `ExchangeClient` 和本仓库的钱包适配层。
- 没有浏览器、真机或发布验证。

## 后续与替代关系

- **L4a-01**：待运营方决定。要么等 Circle 官方 API 文档给出 `forwardState` 枚举，要么明确接受 SDK 定义作为依据后单独开 PR。在那之前不要按 `FAILED` 或 `CONFIRMED` 改 `parseCircleCctpMessagesResponse`。`forwardTxHash` 出现时机的矛盾也要一起确认。
- **删除标记的结果没有检查**：`handleExecutionError` 在确定失败的路径上调用 `removeFundsActionMarkerSafely`，不看返回值；新旧路径都这样。删除失败时标记会留下，恢复面板仍可清除。是否在界面上提示，待决定。
- **地址不符的提示文案**：签后地址不符目前沿用 `preflightFailed` 的通用说明「Fresh eligibility or account data could not be verified. Review and try again.」。现成的 `wallet-mismatch` 说明「Selected wallet does not match the connected account. Reconnect your wallet and try again.」（`action-error.ts`）没有用上。要不要改，待决定；改的话要动 `handleExecutionError` 和 `staking-action-feedback.ts`，还要加 i18n 文案。
- **边界之后、发送之前的其他失败仍判 `unknown`**：属于既有行为，偏安全（保留标记）。包括 `cross-tab-nonce-manager.ts` 抛的普通 `Error` 和 `storage.setItem` 失败，以及钱包取地址、取链 ID 或签名时的非拒绝失败（SDK 包成通用的 `AbstractWalletError`）。是否另外识别，待决定。
- **Vault 可能有同类问题，未复现**：`classifyVaultMutationFailure`（`components/vaults/vault-action-domain.ts`）只认顶层的 `WalletAccountMismatchError`，并且同样在传输错误之前做钱包拒绝正则判断。按运营方「不得顺手修改」的要求，本次没有动，需要单独复现。
- 本记录不替代任何记录。它补充 [只读深度体检](2026-12-03-deep-audit-readonly.md) 中 G2-02 和 L4a-01 两条线索的处理结果。
