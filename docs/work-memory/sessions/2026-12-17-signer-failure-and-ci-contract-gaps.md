<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-17-signer-failure-and-ci-contract-gaps",
  "date": "2026-12-17",
  "title": "PR #113 登记的三条缺口：签名器失败释放、守卫拆包收紧、官网 CI 输入检查",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "account-funding", "hyperliquid-api", "docs-governance"],
  "summary": "复核 PR #113 任务记录留下的三条未处理缺口，先研究再独立反驳，三条都成立但范围各有收窄。金库与质押只在最外层是 AbstractWalletError 时按没有发出处理，其余仍按结果未知对账；unwrapExchangeSignerGuardError 只拆 AbstractWalletError 这一层；官网 CI 输入检查补上四类已知漏检和另外两类新发现的漏检。两轮独立复审：第一轮发现夹具会改写调用方仓库的 core.bare，已修；第二轮判不通过，阻断项是 CHANGELOG 一处不符合源码的例子，已改但没有再送审。",
  "thread": null,
  "baseCommit": "42098936b60a25832e226783778dcd48c4060ec4",
  "commits": [
    "8fbd1aaee11ddc29d7bc92053ccaf32836824fb9",
    "c7e6c1598e778d28ec42a5590f140d0d58c2d39a",
    "347c290f5643b7a73d602bbf52e3b19aa8cb8421"
  ],
  "sources": [
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/113" },
    { "path": "packages/hl-react/src/internal/exchange/request-scheduler.ts" },
    { "path": "apps/terminal/src/lib/errors/action-error.ts" },
    { "path": "apps/terminal/src/components/vaults/vault-action-domain.ts" },
    { "path": "apps/terminal/src/components/staking/use-staking-actions.ts" },
    { "path": "apps/terminal/src/lib/tests/exchange-signer-guard-unwrap.test.ts" },
    { "path": "apps/terminal/src/lib/tests/exchange-signer-failure-before-sending.test.ts" },
    { "path": "scripts/ci-workflows.test.mjs" },
    { "path": ".github/workflows/website-build.yml" },
    { "path": "docs/adr/0016-dev-first-pull-requests-and-ci-tiers.md" },
    { "path": "docs/adr/0024-translate-action-errors-at-render.md" },
    { "path": "docs/adr/0058-signer-session-guard.md" }
  ],
  "supersedes": []
}
-->
# PR #113 登记的三条缺口

## 背景与范围

[2026-12-16 的记录](2026-12-16-readonly-audit-and-fixes.md)在「后续」里留下三条没有处理的缺口。运营方要求先只读研究，再由独立子代理反驳，只修确认成立的部分，独立复审最多两轮，本地提交后停下等批准。

Claude Code 会话，任务标识未取得（`thread: null`）。基线是 `origin/main` `42098936b`，当时没有开放 PR，三条都没有被近期 PR 修过。研究、反驳、实施和复审由不同的子代理做，协调者核对源码、补改动并运行校验。

## 结论与依据

| 条目 | 裁定 | 处理 |
| --- | --- | --- |
| A 金库与质押：签名器失败误入结果未知 | 当前可触发的缺陷，只有一个子集能安全释放 | 最外层名为 `AbstractWalletError` 时按没有发出处理 |
| B `unwrapExchangeSignerGuardError` 对任意外层解包 | 一条当前可达、只影响 `phase` 标签的误拆；一条以后传 `AbortSignal` 才会出现的误判 | 外层必须名为 `AbstractWalletError` 才拆 |
| C 官网 CI 输入检查的四类漏检 | 契约缺口；当前没有被漏掉的显式依赖，有一个漏列的隐式输入 | 收紧现有检查，不改用 AST |

提交：B `8fbd1aaee`、A `c7e6c1598`、C `347c290f5`，在本地分支 `claude/pr-113-gap-investigation-f49353`，建立记录时没有推送。三个提交合起来与跑过全量测试的工作树逐文件一致。

**A 的依据。** 锁定的 SDK 0.33.3 按固定顺序执行：读地址、取 nonce、签名（user-signed 动作先读链 ID），然后才调用 transport，中间没有重试。`AbstractWalletError` 只在签名器、读地址、读链 ID 失败时构造，我们用到的 transport 都不抛它。用真实 hl-react 客户端加计数 transport 跑四个方法（`vaultTransfer`、`cDeposit`、`cWithdraw`、`tokenDelegate`），签名超时、断连、读地址或链 ID 失败时 transport 调用次数都是 0。

| 可以释放 | 必须保持结果未知 |
| --- | --- |
| 最外层名为 `AbstractWalletError`：签名超时、断连、读地址或链 ID 失败 | `HttpRequestError`、`TransportError`、`WebSocketRequestError`、`ExchangeResponseUnverifiedError`，包括 `cause` 是 `AbstractWalletError` 的 |
| | 普通 `Error` 包着 `AbstractWalletError` |
| | 跨标签 nonce 管理器的裸 `Error`（发生在发送前，但没有可识别的名字） |

判断顺序是先 transport、再钱包拒签、最后才是这一条，所以拒签仍是拒签。A 的安全性依赖 B：拆包不能把 `cause` 里的 `AbstractWalletError` 提到外层。两者分开提交，B 在前。前提与剩余风险写在 [ADR 0058](../../adr/0058-signer-session-guard.md) 决策 4 的两条补记里。

附带的可见变化：`cause` 名为 `HttpRequestError` 的钱包 RPC 错误不再被说成状态无法确认。这一条改在共用分类器，Earn、发送、划转、提款等界面一起生效。

**B 的依据。** 可达的一条：邮箱 owner 的 transport 层在签名后复核失败时，抛出的作废错误里套着另一个作废错误，原来拆开后阶段从 `after-signature` 变成 `before-start`。生产代码不读 `phase`，发送状态没有判错；真实浏览器里没有复现。防回归的一条：SDK 的 `HttpTransport` 被中止时抛 `HttpRequestError`，`cause` 就是中止原因，此时请求可能已经发出；若中止原因恰是守卫错误，原来会被拆成没有发出。这更正了旧记录里「目前没有可达路径」的说法。

**C 的依据。** 用 TypeScript AST 另写的扫描器核对了 `apps/website` 全部跟踪文件，显式输入与原检查的 24 项一致。漏列的隐式输入是 `apps/terminal/package.json`：官网测试直接导入终端 `.ts`，Node 按它的 `type` 决定模块格式。研究中又发现两类没有登记的漏检：内联 `import { type A }` 会执行被导入的模块却被当作纯类型导入，`@/../..` 能越出别名根。六类都已补上，细节与仍不覆盖的写法见 [ADR 0016](../../adr/0016-dev-first-pull-requests-and-ci-tiers.md) 的补记。不宣称彻底封死。

被否决的做法：

- 读错误 `message` 或沿 `cause` 链找 `AbstractWalletError`：会把已经发出的请求判成没有发出。
- 用 `instanceof` 认 SDK 错误：终端与 hl-react 各解析到一份 SDK，同名类不是同一个。
- 放开裸 `Error`：nonce 管理器的失败确实发生在发送前，但只能靠读 `message` 区分。
- 给结果未知的标记加过期时间，或先核对一次再释放：没有发出的请求必然核对不上，只是多等，风险没有降低。
- B 只补注释：拦不住以后的 `AbortSignal` 误判。
- C 改用 `es-module-lexer`：分不出类型导入，也看不到读文本的路径。改用 TypeScript AST：仍要靠猜测基准路径，约 120 行，是 #106 已否决的方案。

## 验证与限制

读数取自基线加未提交的改动，macOS，Node 24.15.0（另注明的除外）。

| 检查 | 结果 |
| --- | --- |
| 改动文件的 Biome、`pnpm typecheck`、`git diff --check` | 通过 |
| A、B 相关的 15 个测试文件 | 488 项通过 |
| `node --test scripts/*.test.mjs`（沙箱外） | 122 项通过 |
| `pnpm memory:test` | 12 项通过 |
| `pnpm memory:check` | **失败，`main` 上原本就失败**：[12-07 的官网记录](2026-12-07-website-wave2-main-sync.md)引用的 `apps/website/scripts/content-rules/protocol-use.mjs` 已被 `4a9d304d6` 删除。在干净的 `42098936b` 上报同一个错误。没有改那份记录；在隔离工作树里给缺失的文件补占位后，包括本记录在内全部通过 |
| 终端全量 Vitest，第一次（`--maxWorkers=4`） | **失败**：7 个文件 64 项失败，14,378 项通过，1 项跳过。多为超时或元素没有出现，当时负载约 350。这 7 个文件单独重跑 417 项全部通过 |
| 终端全量 Vitest，第二次 | 884 个文件、14,442 项通过，1 项跳过，0 失败 |

修复前先有失败的测试。变异：A、B 共 11 项，全部被抓住。C 共 12 项，存活 1 项，即只删 `package.json` 这一固定输入、保留工作流里那一行；第一轮复审后的三项（保留 `GIT_*`、删传递追踪、删 `GIT_CEILING_DIRECTORIES`）也全部被抓住。

**包体**（隔离工作树，没有 `.env.local`，Node 22.15.0，六次完整构建都通过预算检查，预算没有改）。单位是 gzip 字节；总量与启动资源的允许增量都是 10,000：

| 构建 | 总量超出基线，`main` → 本次 | 差值 | 总量剩余 | 交易静态启动差值 |
| --- | ---: | ---: | ---: | ---: |
| 配对开，固定标识 | +8,952 → +9,259 | +307 | 741 | +103 |
| 配对关，固定标识 | +6,034 → +6,246 | +212 | 3,754 | +83 |
| 配对开，CI 格式标识 | +8,848 → +8,893 | +45 | 1,107 | -27 |

同一份代码换构建标识就会差一两百字节，所以单次差值只能当量级看。桌面运行时增量最高 +9,531，剩 469。没有读到 CI（Linux）上的数字。

**两轮独立复审（Claude Opus 5.5，high，只读）：**

- 第一轮：A、B 通过，没有阻断项。C 不通过：夹具里的 Git 命令继承 `GIT_DIR`，从 Git 钩子里运行时会把调用方共享仓库的 `core.bare` 改成 `true`，而测试仍然通过。协调者在临时仓库复现后修复，并加了用例。真实仓库的 `core.bare` 一直是 `false`。
- 第二轮：**不通过**。代码没有阻断项，重新攻击也没有找到已发出却以 `AbstractWalletError` 为最外层的路径。阻断项是 CHANGELOG 把读不出地址的签名列为钱包无法签名的例子，与源码不符：我们的签名器先把它归为签名账户不符。已改 CHANGELOG、ADR 0024 与 redesign notes 的这处说法。两轮上限已到，改后的文字没有再送审，由运营方裁定。

没有验证或仍然存在：

- 真实钱包、WalletConnect、Privy、真机和浏览器。viem 的 `HttpRequestError` 只用同名对象模拟。
- 没有一个测试从真实 `useExchange` 一路走到控制器释放标记；两段分别有测试。
- 签名器不在 `signTypedData` 里自己联系交易所，这个前提只能靠代码审查。
- 钱包可能已经产生签名（超时后才批准，或回包丢失）。本客户端不会发送它，但持有者可以在 nonce 有效期内提交；与 ADR 0058 决策 3 是同一信任模型。
- `exchange-signer-failure-before-sending.test.ts` 里外部钱包的畸形签名一格走的是 SDK 自检，生产里先被我们自己的核对拦下。
- 没有被 SDK 包装的 `WalletAccountMismatchError`，质押仍显示资格校验文案。
- `ci-workflows.test.mjs` 单独运行从约 1.5 秒增到约 5.3 秒。CI 用的 Node 22.23.4 没有测，GitHub Actions 没有运行。

## 后续与替代关系

- `pnpm memory:check` 在 `main` 上失败，没有工作流运行它，所以合入时没有发现。要恢复它，需要更正 12-07 官网记录的来源列表。
- 跨标签 nonce 管理器的失败仍按结果未知处理并保留标记。要释放它，先在 hl-react 给它一个专属错误名。
- `vaultTransfer` 的 `expiresAfter` 要先读服务器时钟，这一步请求失败也按结果未知对账。这是原有的保守路径，没有改。
- Earn 与发送用的 `isAmbiguousExchangeActionError` 口径没有改。
- 升级 SDK、新增 transport 或重试层、让签名器自己提交时，要重新核对 ADR 0058 的三条前提。
- 2026-12-16 记录「后续」里对应的三条由本记录接手，那份记录的其他内容仍然有效。
