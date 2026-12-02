<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-01-vault-unified-reconciliation",
  "date": "2026-12-01",
  "title": "B-04：统一账户与组合保证金账户的金库存取按账户模式取对账余额",
  "kind": "task",
  "status": "recorded",
  "topics": ["account-funding", "hyperliquid-api"],
  "summary": "协议审查 B 的 B-04（P3）。金库存取签名后的状态检查改为按账户模式取余额：统一账户与组合保证金账户取现货 USDC 可用额，其他模式取主 dex 永续 withdrawable；资金动作标记的金库基线加可选 balanceSource，存储键与版本不变。签名前只要求所用余额可读；提取不新增失败；组合保证金负余额读作 0。未在真实账户复现过误判 unknown，三项协议事实待测试网核实。Codex 复审 6.5 分后第二轮修正：签名前与锁内只等所需的一份余额，有无法识别的现货行时不推出 0，对账时账户模式读不到即该次尝试失败。只有本地提交，未推送。",
  "thread": null,
  "baseCommit": "27b92299b",
  "commits": ["a7e931c94"],
  "sources": [
    { "path": "apps/terminal/src/components/vaults/use-vault-action-controller.ts" },
    { "path": "apps/terminal/src/components/vaults/vault-action-domain.ts" },
    { "path": "apps/terminal/src/components/funds-action/funds-action-marker.ts" },
    { "path": "apps/terminal/src/components/funds-action/funds-action-reconciliation.ts" },
    { "path": "docs/leaderboard-vaults-staking-redesign-notes.md" },
    { "path": "docs/work-memory/sessions/2026-10-30-p1-vault-dashboard.md" },
    { "path": "docs/work-memory/sessions/2026-12-01-protocol-audit-b-funds-followup.md" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/trading/account-abstraction-modes" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/support/faq/portfolio-margin" }
  ],
  "supersedes": []
}
-->
# B-04：统一账户与组合保证金账户的金库存取按账户模式取对账余额

## 背景与范围

同步记录，未取得任务标识。2026-12-01（UTC+8）。来源是协议正确性审查 B 的复核记录 [`2026-12-01-protocol-audit-b-funds-followup`](2026-12-01-protocol-audit-b-funds-followup.md)：B-04 成立，严重度 P3，运营方定为「按现货余额和账本证据修复」，单独开分支。本任务由工作流编排派发，工作树 `.claude/worktrees/b04-vault-reconcile`，分支 `claude/b04-vault-unified-reconciliation`，基于本地 `main` `27b92299b`（已含 B-01、B-02 的修复）。

范围：金库存入与提取的签名前检查、锁内重读、对账基线和签名后的对账；资金动作标记的金库基线结构。存入 Max 与预检规则不变。

## 结论与依据

### 依据

- **文档（stated in docs）**：[account abstraction modes](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/account-abstraction-modes) 写明统一账户与组合保证金账户的全部余额和冻结都在现货 clearinghouse state，「Individual perp dex user states are not meaningful」。[组合保证金 FAQ](https://hyperliquid.gitbook.io/hyperliquid-docs/support/faq/portfolio-margin) 写明净余额为负表示借款多于权益。
- **官方前端包（2026-12-01 抓取，只读证据，编排已核对）**：`VaultWithdrawModal` 的存入上限对 `unifiedAccount`、`portfolioMargin` 取现货 USDC 的 `total − (spotHold ?? hold)`，对 `dexAbstraction`、`disabled` 与 `undefined`（即新账户的 `default`）取主 dex 永续 `withdrawable`，向下取到 6 位；可用额 ≤ 0 时禁用。提交后只看 `status: "ok"`，不对账。
- **本仓库代码（改动前）**：存入上限已按模式取值（2026-10-30 的 E1）；但签名前的 `confirm` 对所有动作都要求永续 `clearinghouseState` 重读成功，锁内重读的永续读取没有 `catch`，对账基线与 `reconcileMarker` 一律取主 dex 永续 `withdrawable`。对统一账户和组合保证金账户，次级检查实际只剩「金库权益方向」。

### 采用的方案

- **余额来源**：只有 `unifiedAccount`、`portfolioMargin` 取 `spot`；`disabled`、`dexAbstraction`、`default` 与任何其他值取 `perp`（与官方把 `undefined` 当永续一致）。新增 `getVaultBalanceSource` 与 `getVaultBalance`，存入上限 `getVaultDepositAvailable` 也改用 `getVaultBalance`，基线与 Max 用同一个读取函数。
- **签名前（`confirm`）**：永续读取失败只在来源为 `perp` 时致命，现货读取失败只在来源为 `spot` 时致命；出错的快照一律按缺失传给预检（React Query 刷新失败时 `data` 可能仍是旧值）。存入仍要求账户模式可读且受支持。**提取不新增失败**：模式读不到时 `getVaultBalanceSource(undefined)` 本来就是 `perp`；统一账户提取的现货余额读不到时，基线退回永续余额。这一点比编排原文（「现货读取错误只在来源为 spot 时致命」）多走了一步：照原文，统一账户提取在现货读取失败时会变成新的硬失败，与「提取不新增失败」冲突，所以选择退回永续基线；对账时模式与基线来源不一致，余额一项被忽略，只看权益。**第二轮修正（V-01）**：两份余额与其他新读取同时发起，但先等账户模式，再只等该模式所需的一份（`awaitVaultBalance`，取代 `getVaultBaselineBalanceSource`）；用不到的那份不再等待，慢的无关读取因此不会耗尽点击起算的 15 秒签名时限（ADR 0053）。时限本身不变，所需读取在时限之后才返回时仍不签名。提取在模式读不到、或现货余额不可用而退回永续时，等待永续读取。
- **锁内重读（`verifyInsideFundsLock`）**：存入的永续读取加 `.catch(() => undefined)`，与现货对称；所需快照缺失时预检照样返回 `balanceUnavailable`，失败关闭。第二轮修正：锁内同样先等模式，再用同一个 `awaitVaultBalance` 只等所需余额，无关读取挂起时不再拖到调度器的签名时限之后。
- **基线**：`stateBaseline` 的金库分支加可选 `balanceSource?: "perp" | "spot"`，新建的标记总是写入。`isStateBaseline` 只接受缺失、`"perp"`、`"spot"`；缺失按 `perp`。存储键 `sairn.funds_action.pending.v1` 与版本不变。旧版本标签页的校验不拒绝未知键，读到新标记不会判为损坏；`fundsActionReferencesEqual` 用 `JSON.stringify` 比较，写入后原样回读，测试确认往返后仍相等。
- **对账（`reconcileMarker`）**：每次尝试额外读 `userAbstraction`，余额只读基线来源那一份（现货或永续，失败按缺失）。`verifyVaultReconciliationState` 的方向规则不变（存入：权益升或余额降；提取：权益降或余额升），只在「新读的模式推出的来源与基线一致」时比较余额；模式读得到、推出的来源与基线不一致时，余额按「未变化」处理，只看权益；来源一致但余额读不到时该次尝试失败，重试后仍不满足则为 unknown。账本匹配仍是必要条件。**第二轮修正（V-03，编排裁定）**：模式读不到（或答复不是字符串）时 `verifyVaultReconciliationState` 直接判该次尝试失败，与其他必需读取失败一样；第一轮原为「模式读不到时也只看权益」，已被取代。
- **`parseSpotUsdcAvailable`**：格式正确的负 `total`（组合保证金借款）返回 `"0"`，不再返回 null，存入仍被拦下，与官方 ≤ 0 禁用一致。删去重复的孤立 JSDoc。**第二轮修正（V-02）**：只有每一行都是对象且 `coin` 为字符串时，才能由「没有 USDC 行」推出 `"0"`；有一行无法识别（`null`、缺 `coin`、`coin` 不是字符串）就返回 null，因为那一行可能就是 USDC。合法空数组与只含其他币种的数组仍为 `"0"`。这条筛选在 `main` 已存在，本分支把它接入了对账的成功判定，所以在本分支修正。

### 有意保留、不跟随官方的做法

模式未知时存入失败关闭；快照缺失时不得出「余额为 0」的结论；签名前重读并核验；签名后按账本与状态对账。未采用官方的 `Liquidator` 名称排除与提取 `usd: 0` 全额语义（后者另立任务）。

### 风险边界

第一轮此处写的是：「旧版本标签页对新标记做 **Verify again** 时，会拿永续值比较现货基线。账本的哈希、金库、用户与金额精确匹配仍是必要条件，所以错配最多让次级检查误判一次，而此时动作已被账本证实。」后半句说得过强，第二轮更正如下，原文保留以便对照。

- **账本匹配实际检查什么**：按 owner 读取的账本里，哈希不在签名前基线集合中的新条目，方向、金库与金额都相同（提取另比对 `user`）的恰好一条。SDK 的成功答复不含哈希，本次提交没有可比对的预期哈希，所以这只能证明「出现了一笔同参数的存取」，不能把它唯一归因于本次提交：同一 owner 在另一终端向同一金库提交同方向、同金额的存取，也会成为这唯一的候选。次级状态检查只是收窄这一情形，第二轮因此让模式读不到时该次尝试失败（V-03）。
- **发布窗口内的残余**：仍在运行上一版的标签页对新版写下的现货来源标记执行 **Verify again** 时，会拿自己读到的永续余额与现货基线比较（旧代码不认识 `balanceSource`，也不读账户模式）。它仍要求上述同 owner、同金库、同方向、同金额的账本候选恰好一条，所以误判成功需要另有这样一笔候选；跨来源的余额比较本身可能误判通过，也可能误判不通过。旧版本的代码无法再改，这个窗口在旧标签页刷新到新版后结束。

## 验证与限制

### 先红后绿

先写测试，在未改动的源码上运行：4 个文件 30 项失败、137 项通过（167 项，含后来为杀变异补的一项）。失败原因与预期一致，例如统一账户存入在永续重读失败时报「Fresh Vault balances and limits could not be verified.」、统一账户基线记录的是永续 `0.0` 且没有 `balanceSource`、权益小幅下降而现货下降的统一账户存入结果为 `unknown`、模式从统一账户改为 `disabled` 后旧代码仍凭永续余额判为成功、`balanceSource` 为非法值的标记未被判为损坏、负 `total` 返回 null。改动后同一组 167 项全部通过。

新增测试：

- `use-vault-action-controller.test.tsx`：统一账户存入与组合保证金账户提取在永续重读失败时仍签名；锁内永续读取抛错（mock 中值为 `Error` 时拒绝）时统一账户存入仍签名；标准账户永续读取失败（签名前与锁内）仍不签；`disabled` 与统一账户提取在永续与现货都读不到时仍不签；三种模式的基线余额与 `balanceSource`；统一账户账本匹配、权益从 100000 降到 99997.5、现货从 100 降到 95 时判为成功；模式中途改为 `disabled` 时只看权益，结果 unknown；对账时模式读不到也只看权益（第二轮已改为该次失败，见下）；模式读不到或统一账户现货读不到的提取按永续基线签名并成功对账。
- `funds-action-marker.test.ts`：无 `balanceSource` 的旧标记可读；`perp`、`spot` 往返保持并且 `fundsActionReferencesEqual` 相等；`""`、`"Spot"`、`"unifiedAccount"`、`null`、`1`、`true` 判为损坏。
- `funds-action-reconciliation.test.ts`：现货来源的存入与提取方向；无来源的旧基线按永续；模式变化或读不到时只看权益（「读不到」一半第二轮已改为判失败）。
- `vault-action-domain.test.ts`：负 `total` 返回 `"0"`、格式错误的负数仍为 null；各模式的来源；两种来源各读自己的快照。

### 变异

每处新守卫临时改回一次，运行上述 4 个文件后还原：

| 变异 | 结果 |
|---|---|
| 锁内永续读取去掉 `catch` | 2 项失败 |
| 签名前永续错误对所有来源致命 | 2 项失败 |
| 去掉「来源为 perp 时永续错误致命」 | 2 项失败 |
| 去掉「来源为 spot 时现货错误致命」 | **全部通过**：存入时预检因缺少现货快照返回 `balanceUnavailable`，报同一条文案；提取在现货读不到时已退回永续，到不了这一条。保留它是为了与永续一条对称、提前拦下，不是唯一防线 |
| 提取不退回永续 | 1 项失败 |
| 基线不写 `balanceSource` | 7 项失败 |
| 对账总是读永续 | 1 项失败 |
| 对账假定模式未变 | 1 项失败 |
| `verifyVaultReconciliationState` 不看来源是否一致 | 4 项失败 |
| 标记接受任意 `balanceSource` | 6 项失败 |
| 负 `total` 仍判为不可读 | 1 项失败 |
| 对账的模式读取去掉 `catch` | 2 项失败 |
| 读不到的模式按 `perp` 处理 | 起初全部通过，补「对账时模式读不到也只看权益」一项后 1 项失败 |

### 其他检查

- AGENTS.md「Confirmation surfaces」整组（70 个文件）、「Mobile data presentation」整组（37 个文件）加 `funds-action-marker`、`funds-action-reconciliation`、`funds-action-recovery-host`、`vault-reconciliation-paginates-ledger`、`vault-action-modal-controls`、`funds-action-state`、`vaults-domain` 与控制器测试，去重后 113 个文件：113 个文件 3068 项全部通过（`--maxWorkers=4`，工作区为提交 `815add77a` 前的同一份改动）。
- `pnpm --filter @sairn/terminal typecheck`：只剩工作树缺少授权图表库引起的错误（`chart`、`tradingview` 相关文件），与改动无关；改动文件过 Biome。
- 没有新增或修改界面文案，不涉及翻译目录。
- 没有在真实账户上复现过「小额存入因权益漂移被判为 unknown」，本次改动是按文档口径修正检查方式，不是修复已观察到的误报。未运行全量终端 Vitest、浏览器套件与生产构建，没有真实存取。

### 第二轮：Codex 复审（6.5 分）后的修正

来源：Codex 只读审查 `27b92299b..95c854555`，评分 6.5/10，3 个 P1、1 个 P2，未发现 P0：V-01 签名前与锁内的 `Promise.all` 仍等待用不到的那份余额，挂起的无关读取会耗尽签名时限；V-02 现货快照里无法识别的行被筛掉后推出 USDC 为 0；V-03 对账时模式读不到也退回只看权益，扩大了余额不可读时可以通过的范围；V-04 CHANGELOG、专题文档与本记录的措辞。编排对 V-03 的裁定是「模式读不到时该次尝试失败，只有模式读得到且来源不同时才忽略余额一项」；审查建议的「绑定本次提交的标识」没有采用，原因见上文风险边界。本轮修复与本记录更新在同一个提交里，提交号以本分支的 Git 历史为准。

**先红后绿**：在第一轮代码（`95c854555`）上先加测试，运行控制器、领域、对账、标记 4 个文件，12 项失败：控制器 6 项（V-01 两项：无关的永续读取在签名前或锁内挂起 16 秒后 `exchangeMutate` 仍是 0 次；V-02 两项、V-03 两项：结果是 `success` 而不是 `unknown`），领域测试 5 项（期望 null，实得 `"0"` 或 `"100"`），对账单元测试 1 项（`deposit 22.5 null` 期望 false，实得 true）。改动后同 4 个文件 183 项全部通过。

新增测试：

- 控制器：无关的永续读取在签名前、在锁内各挂起 16 秒时统一账户存入立即签名（可控 Promise，事后再放行）；所需的现货读取在签名前、在锁内 16 秒后才返回时不签名，报「The checks before this request took too long. Nothing was signed or sent. Try again.」；模式读不到的提取等待它退回的永续读取，永续 16 秒后才返回时同样不签名；对账时模式与余额都读不到、权益涨 0.01、账本有一条同参数候选时为 `unknown` 并保留标记，模式读不到而余额下降时同样 `unknown`，模式读得到时为 `success`（对照）；没有账本候选时 `unknown`（阴性对照）；对账时现货为 `{ balances: [null] }` 或 `{ balances: [{ total: "100", hold: "0" }] }`、权益持平、账本匹配时为 `unknown` 并保留标记。
- 领域：`null` 行、缺 `coin`、`coin` 为数字、无法识别的行与其他币种并列、与 USDC 并列，`getVaultBalance("spot")` 与统一账户的 `getVaultDepositAvailable` 都为 null；空数组、只有其他币种为 `"0"`，USDC 与其他币种并列时照常计算。
- 对账单元测试：`balanceSource` 为 null 时六种权益与余额组合全部判失败；第一轮「模式变化或读不到时只看权益」一项只保留「模式变化」。

测试替身与夹具的改动：控制器测试的 `useExchange` 替身改为在进入 `mutateAsync` 时用 `startExchangeActionDeadline` 起算、在第二次 `executionGuard` 之后用 `assertExchangeSigningDeadline` 检查，模拟 hl-react 在签名时检查的调度器时限；加上后原有 79 项仍全部通过，再加新测试。「returns the real withdrawal hash…」原先整体替换对账数据而不带账户模式，模式读不到会使对账失败，改为沿用默认的 `disabled`。第一轮的「对账时模式读不到也只看权益」被上面的三行表格测试取代；「按永续基线提取」两项在对账时的模式由读不到改为 `unifiedAccount`（来源与永续基线不同，仍只看权益）。

**变异**（每处新守卫改回一次，运行同 4 个文件后从备份还原，逐一 `diff` 确认还原）：

| 变异 | 结果 |
|---|---|
| 签名前也等待用不到的永续读取 | 1 项失败 |
| 锁内也等待用不到的永续读取 | 1 项失败 |
| 现货来源不再等待慢的现货读取 | 2 项失败 |
| 提取退回永续时不再等待永续读取 | 1 项失败 |
| 现货解析恢复旧逻辑（跳过无法识别的行） | 7 项失败 |
| 模式读不到时恢复只看权益 | 3 项失败 |
| 存入的现货读取失败时不提前返回 null，交给预检 | **全部通过**：预检因缺少快照返回 `balanceUnavailable`，报同一条文案。与永续一侧对称的冗余层，不是唯一防线，与第一轮同类存活变异相同 |

**其他检查**（工作区为本轮提交前的同一份改动）：

- `pnpm --dir apps/terminal exec vitest run --maxWorkers=4` 跑 `use-vault-action-controller`、`funds-action-marker`、`funds-action-reconciliation`、`vault-action-domain`、`vault-action-modal`、`vault-action-modal-controls`、`vault-detail-page-outcomes`、`funds-action-recovery-host`、`vault-reconciliation-paginates-ledger`、`funds-action-lock`、`use-exchange-funds-action-lock`、`mobile-data-presentation-contract`：12 个文件 384 项全部通过。
- `pnpm --filter @sairn/terminal typecheck`：113 个错误，全部在缺少授权图表库的 `chart`、`tradingview` 相关文件，与改动无关；6 个改动的 TypeScript 文件过 Biome。
- `pnpm memory:check`：「Work-memory records verified.」；`pnpm memory:test`：12 项通过、0 项失败。检查时临时放了一个空的 `apps/terminal/public/charting_library/charting_library.js`，检查后删除，未提交。
- 未运行全量终端 Vitest、AGENTS.md 的整组回归、浏览器套件与生产构建；没有真实存取。审查列出的另外几处可能存活的变异（对账读取换成别的地址、标记接受 `"PERP"` 等值）不在本轮修正范围，未补测。

### Codex 第 2 轮（`gpt-6.2-astra`，只读，强度 low）与最后一轮返工

- 第 2 轮 8.5/10，无 P0/P1；两项 P2 由编排会话修复（提交 `ce90a94b` 与随后的文档提交）：存入在新读到的账户模式不支持存入（如 `default`）时立即失败，不再等永续读取（新增 `vaultDepositModeIsSupported`，签名前与锁内各一条测试，先红后绿，删除提前返回的变异两条都会失败）；CHANGELOG 中提取那句改为只描述签名前的基线。按「最多自动返工 2 轮」到此为止；该轮列出的其余测试缺口（非字符串模式答复、标准账户挂起现货读取等）未补。确认复审（第 3 轮，8.5/10，无 P0/P1）指出 CHANGELOG 的「ends at once」说过头：不支持的模式不再等任何一份余额读取，但仍等同批的其他预检读取（账本、金库详情）；只把措辞改准，代码不再改动。

## 后续与替代关系

需要测试网账户核实的三项（核实前，不一致时仍为 unknown 并保留标记）：

1. 有持仓的统一账户，主 dex 永续 `withdrawable` 实际显示什么（审查只实测过无持仓的统一账户为 0）。
2. Info `spotClearinghouseState` 的答复是否带 `spotHold`，以及这类账户的 `hold` 是否包含永续保证金。
3. 金库提取的入账是否与账本记录同时出现在现货 `total` 里。

本记录修订 [`2026-10-30-p1-vault-dashboard`](2026-10-30-p1-vault-dashboard.md) E1 条的「对账基线不变」（该记录已追加更正链接，原文保留）。不取代任何记录。金库全额提取（`usd: 0`）仍是另立的任务。

2026-12-02 合入：按运营方要求变基到已合入 `claude/b03-b05-send-earn` 的本地 `main`（`7faa64e67`）后快进合入。只有 `CHANGELOG.md` 文本冲突，两边条目并列保留，原文不改。变基改写了提交号：`815add77a`→`a7e931c94`、`95c854555`→`27539c0f6`、`83fac8b39`→`c1c0dbce4`、`ce90a94bb`→`5c1d648ab`、`f5b1d5844`→`41235dd9f`、`8550978a8`→`36806b785`；元数据 `commits` 已改为新提交号，正文里的旧提交号指变基前的同一改动。`git range-diff` 核对：除 `CHANGELOG.md` 的上下文外逐提交一致。三个分支全部合入后的本地 `main`（`7b4c1e73f`）上，`pnpm --filter @sairn/terminal typecheck`、`pnpm memory:check`、`pnpm memory:test` 通过；合入后没有再跑 Vitest。
