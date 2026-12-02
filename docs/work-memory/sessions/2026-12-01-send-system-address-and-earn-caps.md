<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-send-system-address-and-earn-caps",
  "date": "2026-12-01",
  "title": "协议审查 B 后续：Send 拦截 HyperCore 系统地址（B-05），Earn 借款上限只补文档与测试（B-03）",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "hyperliquid-api"],
  "summary": "B-05：普通 Send 在表单与 SDK 执行守卫两处拦截全部 HyperCore 系统地址（0x2222…2222 与 0x2000… 加代币序号，不区分大小写），比官方更严，连所选代币自己的系统地址也拦；账本改用同一判定函数；新增提示文案并翻译 13 种语言。B-03：不改 Max 公式、不写死上限，docs/earn.md 追加 2026-12-01 更正与上限偏差行，并用一条测试固定未知借贷拒绝原文原样完整显示。先红后绿与变异核对均已记录。只有本地提交，未推送。",
  "thread": null,
  "baseCommit": "27b92299b",
  "commits": ["898246e23", "3b6d76f77"],
  "sources": [
    { "path": "apps/terminal/src/domain/trade/hypercore-system-address.ts" },
    { "path": "apps/terminal/src/components/trade/positions/send-modal.tsx" },
    { "path": "apps/terminal/src/lib/trade/account-ledger.ts" },
    { "path": "apps/terminal/src/lib/tests/funds-action-balances.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/funds-destination-rules.test.ts" },
    { "path": "apps/terminal/src/lib/tests/earn-action-modal.test.tsx" },
    { "path": "docs/runtime-guardrails.md" },
    { "path": "docs/withdrawals.md" },
    { "path": "docs/earn.md" },
    { "path": "docs/work-memory/sessions/2026-12-01-protocol-audit-b-funds-followup.md" },
    { "path": "docs/work-memory/sessions/2026-10-30-full-feature-audit.md" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/onboarding/how-to-use-the-hyperevm" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/support/faq/manual-borrows" }
  ],
  "supersedes": []
}
-->
# 协议审查 B 后续：Send 拦截 HyperCore 系统地址（B-05），Earn 借款上限只补文档与测试（B-03）

## 背景与范围

同步记录，未取得任务标识。2026-12-01（UTC+8）。任务由编排脚本派发，在工作树分支 `claude/b03-b05-send-earn` 上完成，基线是本地 `main` 的 `27b92299b`（已含 B-01、B-02 的修复）。总记录是 [2026-12-01-protocol-audit-b-funds-followup](2026-12-01-protocol-audit-b-funds-followup.md)，其中 B-05 与 B-03 当时「待拍板」；运营方把这两项的决定交给编排按官方实践处理，本记录执行编排给定的决定。只做本地提交，不推送、不开 PR、不合并。

范围：

- B-05：普通 Send 拦截 HyperCore 系统地址，表单与执行边界两处都拦；账本复用同一判定；文档、CHANGELOG、2026-10-30 审查记录 D1 追加更正。
- B-03：不改 `getEarnMaxAmount`，借入与存入继续发精确数量；只更新 `docs/earn.md`，并补一条测试。

官方证据沿用编排已核实的取证（官方前端包 2026-12-01 抓取，只读）：`config-_mD74-kR.js`、`BorrowLendPage-JSAD-uZF.js`，以及研究与复核摘要。这些都是本机草稿目录里的文件，未入库。

## 结论与依据

### B-05：Send 拦截系统地址

官方做法（`config-_mD74-kR.js`，本次重新核对过原文）：

- `U8(e)` 为 `e===q6||e.startsWith("0x200000000000000000000000")`，其中 `q6` 是 `0x2222…2222`。比较的是输入原文，不转小写。
- `G8(e)`：HYPE 的 token 返回 `0x2222…2222`，其他 token 返回 `0x2000…0000 + index`。
- Send 按钮的禁用条件含 `U8(u)&&(ce===null||u!==G8(ce))`。其中 `ce` 是所选现货代币的序号（`oe===void 0?null:Ig(oe,a)`），永续账户为 `null`。所以永续发往任何系统地址都被禁用；现货只放行「所选代币自己的系统地址」。
- 「最近收款人」（`rle`）排除系统地址。
- HyperCore↔HyperEVM 另有独立的 EVM Transfer 弹层：披露 HYPE gas、按 EVM 精度截断、对 HYPE/PURR/USDC 以外的已关联代币提示核实合约，并排除部分代币。

Hyperliquid 文档《How to use the HyperEVM》写明，向 `0x2222…` 发送 HYPE 以外的资产会丢失。

决定与实现：

- 新增 `domain/trade/hypercore-system-address.ts` 的 `isHyperCoreSystemAddress`：正则 `/^0x(?:2{40}|20{23}[0-9a-f]{16})$/i`。它不区分大小写，只认完整的 40 位地址；传入 `undefined` 时 `RegExp.test` 返回 false，不抛错。
- `send-modal.tsx`：
  - 地址合法但属于系统地址时，字段显示新文案，`canSend` 为假，不调用 `preTransferCheck`。
  - `assertCurrentSendSubmission` 一开头就判断 `params.destination`，是系统地址时抛 `LocalizedActionError`（ADR 0024 的分类错误，渲染时翻译）。这个函数被 `sendAsset` 与 `spotSend` 的 `executionGuard` 调用，`preExecutionGuard` 也经 `assertCurrentSendDestination` 调用它。抛出的错误经 `rejectUnsent` 记为「未发出」：保留草稿、错误通知、关闭弹窗，不报「状态未知」。
- 与官方的有意偏差：
  - 所选代币自己的系统地址也拦，因为本终端没有 EVM 划转弹层来提供上述保护，而且 Send 的说明写的是「发送至其他 Hyperliquid 账户」。
  - 比较前统一转小写，带校验和的写法也能识别。
  - 自转账照旧放行（与官方一致）；零地址照旧拦截。
  - `isFundsDestinationAddress` 不动，提现（目的地在另一条链上）不受影响。
- 新文案：`This is a HyperCore system address used for transfers to HyperEVM. Send cannot transfer to it.` 措辞中性，不断言资金一定丢失。已翻译 zh、zh-TW、ja、ko、vi、id、hi、es、pt、fr、tr、ru、ar；因为含 `cannot`，已在 `mobile-data-presentation-registry.ts` 登记为 `input-validation`。
- `account-ledger.ts` 删掉自己的 `HYPE_SYSTEM_ADDRESS`、`SPOT_SYSTEM_ADDRESS_PREFIX`、`isSystemAddress`，改用同一函数。唯一的语义差别：以前缀开头、但不是 40 位十六进制的畸形字符串，不再标为 HyperEVM。接口给出的地址都是 40 位，账本测试全部通过。`USDC_SPOT_SYSTEM_ADDRESS` 仍留在账本，供 CCTP 桥接对照。
- 测试改动：
  - `funds-action-balances.test.tsx` 中 15 处、`funds-dialogs-session-resolving.test.tsx` 中 1 处，原先把 `0x2222…` 当普通收款人，改为 `0x4444…4444`。
  - `funds-destination-rules.test.ts` 中提现用例与 `isFundsDestinationAddress(0x2222…)` 为真的用例保留。
  - 编排要求把「统一账户发 USDC 到 0x2222」的成功用例改成拦截用例。实际做法与此不同：原用例换成中性地址后保留，因为它是唯一断言统一账户走 `sendAsset` spot→spot 的用例，直接改掉会丢失这项覆盖；「统一账户把 USDC 发往 USDC 系统地址」与「统一账户发往 0x2222」作为拦截用例，放进新增的表格测试。

### B-03：借款上限

- 结论与编排决定一致：官方 Max 不考虑账户与全局上限；info 接口（含单代币的 `borrowLendReserveState`）与 SDK 0.33.3 都没有上限字段；上限数值只写在文档的散文表格里。因此不改公式、不写死上限，借入与存入继续发精确数量。
- `docs/earn.md` 的改动：
  - 保留 2026-09-27 的取证行，并追加 2026-12-01 更正：官方存入与偿还的 Max 用 `Y8`（`function Y8(e){return e?e.total-e.hold:0}`；`BorrowLendPage` 中 `supply` 取 `w(F)`，`repay` 取 `min(I+10**-P, w(F))`），`tokenToAvailableAfterMaintenance` 只用于组合保证金清算价。原第 56 行「也直接用维持保证金后可用额」由这条更正取代；2026-09-27 的旧包不在手边，无法核对当时是否不同。
  - ADR 0021 D11 不改。
  - 偏差表新增一行：上限不可查询；上限生效时预计会被拒，尚无原文样本，原文按 ADR 0024 原样显示；官方 Max 发 `amount: null`，遇到上限时的行为没有文档说明，按静态代码，官方手动输入 0 也会发 `null`。
  - 「未做」补两项：上限拒绝原文没有样本，拿到真实原文前不加翻译；借入或存入发 `null` 遇到上限时的协议行为未知。
  - 写明 USDH 是官方包里唯一写死的借贷限制，本页已对齐。
- `earn-action-modal.test.tsx` 新增一条用例：借入 Max 被拒，拒绝原文是一条超过 200 字符、标明「test-only, not an exchange sample」的未知 `Borrow/Lend error: …`；断言通知原样完整显示这段文本，并核对实际发送的精确数量。这条用例在改动前后都通过，只用来固定已有行为。

与总记录中运营方口径的差异：总记录写的是「B-03：SDK 拿不到权威上限时禁止硬编码，界面标注为估算值」。实现子代理按编排给定的决定只改了文档并加一条测试；编排随后按运营方口径补上界面标注：借入弹窗的 Max 标为 `Estimated max`，金额下方一行灰字说明估算依据和读不到的上限（13 种语言已翻译），存入、提取、偿还不变。先红后绿：标注测试在改动前失败，改动后通过。

## 验证与限制

本机验证，基线 `27b92299b` 加本分支改动。

先红后绿：

- 在未改源码时先写测试：`pnpm exec vitest run src/lib/tests/funds-destination-rules.test.ts src/lib/tests/funds-action-balances.test.tsx --maxWorkers=4`。
  - `funds-destination-rules.test.ts` 因找不到 `@/domain/trade/hypercore-system-address` 整个文件失败。
  - `funds-action-balances.test.tsx` 有 11 项失败、111 项通过：7 个表单拦截用例拿不到字段错误；预执行守卫用例收到的是 `ExchangeRequestInvalidatedError`，不是系统地址错误；3 个 SDK 边界用例的通知是「The active wallet or network changed…」，请求也没有发出，但原因不对。
- 实现之后，同一命令加上 `account-ledger.test.ts`：3 个文件 192 项全部通过。

变异核对（每次只改一处，跑完即还原，还原后 `git diff` 只剩本任务的改动）：

| 变异 | 结果 |
| --- | --- |
| 去掉 `assertCurrentSendSubmission` 开头的系统地址判断 | 4 项失败：预执行守卫 1 项、SDK 边界 3 项 |
| 去掉 `canSend` 里的 `!isSystemDestination` | 7 个表单拦截用例全部失败 |
| 去掉字段错误分支 | 7 个表单拦截用例全部失败 |
| 正则去掉 `i` 标志 | 4 项失败（校验和与大写形式） |
| 正则去掉 HYPE 分支 | 2 项失败 |
| 正则改为前缀后接任意字符（旧账本语义） | 3 项失败（只有前缀、位数过多、非十六进制） |
| Earn：未知交易所原文截到 160 字 | 新用例失败 |
| Earn：`getFailureText` 对未知原文改返回兜底文案 | 新用例失败 |

分组运行（均带 `--maxWorkers=4`）：

- AGENTS.md「Confirmation surfaces」组：70 个文件、2207 项通过。
- 「Mobile data presentation」组：37 个文件、775 项通过。
- 翻译、账本与相关契约（Runtime translation 组全部，加上 `account-ledger`、`account-ledger-number-format`、`mobile-account-transfers-layout`、`account-ledger-export-availability`、`dialog-notice-radius-contract`、`mobile-input-zoom-contract`、`global-modals-funds-session`、`balances-tab-layout`、`decimal-display-contract`、`locale-format-contract`、`locale-font-subset-contract`、`status-motion-surface-contract`）：30 个文件、869 项通过。其中包括 `catalog-completeness-contract` 与 `i18n-reactivity-contract`。
- `pnpm --filter @sairn/terminal typecheck`：113 个错误，全部位于图表相关文件（`chart-datafeed.test.ts`、`chart-store.test.ts`、`components/trade/chart/*`、`lib/chart/*`、`config/chart.ts`、`tradingview-*`），原因是工作树里没有授权图表库，与改动无关；没有其他错误。
- 改动的 TS/TSX 文件全部通过 Biome。`pnpm i18n:extract` 之后，14 个 `.po` 文件各新增一条消息。
- `pnpm memory:check` 通过，`pnpm memory:test` 12 项通过。运行时临时创建了空的 `apps/terminal/public/charting_library/charting_library.js` 占位文件，检查后已删除，未提交。`git diff --check` 无输出。

限制：

- 没有访问任何真实网络或钱包。协议对以下情形的实际处理没有实测：永续发往系统地址、代币发往自己的系统地址、`spotSend` 发往系统地址。
- 系统地址的 `preTransferCheck` 应答仍然不知道；现在系统地址在询问之前就被拦下，这个问题对 Send 已无影响。
- `funds-action-balances.test.tsx` 替换了 `useExchange`：只在桩函数前后调用 `executionGuard` 与 `preExecutionGuard`。新守卫没有经过真实请求队列、资金锁与签名路径；那些路径由已有的 `installScheduledExchange` 用例覆盖。
- 没有运行全量终端 Vitest、浏览器套件和生产构建，也没有真人走查。
- B-03 没有任何上限拒绝原文样本；测试里的那段原文是测试专用文本，不是交易所样本。

### Codex 对抗审查（`gpt-6.2-astra`，只读，强度 low）

- 第 1 轮 8.5/10，两项 P2 都已修：没有估算值时（例如无持仓代币的预言机价格为 0）不再显示上限说明（新增测试先红后绿，删除条件的变异会失败）；法语译文改为「inférieur ou égal」，覆盖等于估算值的情形。另把「其他操作不标注」的测试扩为存入、提取、偿还三种。未发现系统地址发送的绕过路径。

## 后续与替代关系

- 本记录不取代任何旧记录。
  - [2026-10-30 全功能审查](2026-10-30-full-feature-audit.md) D1 中「系统地址是否会被接受未证实」，已在该记录末尾追加 2026-12-01 更正，指向本记录。
  - `docs/earn.md` 第 56 行关于官方 Max 的说法，由同文件新增的 2026-12-01 更正取代，原句保留。
  - 总记录 [2026-12-01-protocol-audit-b-funds-followup](2026-12-01-protocol-audit-b-funds-followup.md) 中 B-05、B-03「待拍板」的状态，由本记录落实。
- B-03 的界面标注已按运营方口径补上（见上文），不再待确认。
- B-03 拿到真实上限拒绝原文后，在 `lib/errors/exchange-error-text.ts` 加精确匹配，并在 `action-error.test.ts` 和 `earn-action-modal.test.tsx` 补用例。组合保证金的 `Borrow Cap Used` / `PM Cap Used` 留到组合保证金开放之前处理。
- 如果以后要做 HyperCore→HyperEVM 划转，应另做独立弹层：披露 HYPE gas、按 EVM 精度截断、提示核实合约、排除部分代币，并强制走 `sendAsset` spot→spot。在那之前，Send 继续拦截所有系统地址。
- B-04 不在本分支。
- 2026-12-02 合入：本分支的基线就是当时的本地 `main`，变基无改动，按运营方要求快进合入，提交号不变。随后 B-04 与充值提示两个分支变基后依次合入。三个分支全部合入后的本地 `main`（`7b4c1e73f`）上，`pnpm --filter @sairn/terminal typecheck`、`pnpm memory:check`、`pnpm memory:test` 通过；合入后没有再跑 Vitest。
