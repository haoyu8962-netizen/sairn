<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-16-readonly-audit-and-fixes",
  "date": "2026-12-16",
  "title": "只读审计增量与六个问题（#102–#106 已修，#101 搁置）",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "account-funding", "hyperliquid-api", "docs-governance"],
  "summary": "对 a063a5cd 之后的增量和上次未覆盖的高风险区域做只读审计，P0、P1 为 0，确认 P2 一条、P3 五条，各建 Issue 后修复。主要一条是邮箱钱包自动存款在锁内余额读取失败后，重试定时器不唤醒宿主，自动存款停住。修复由 gpt-6.3-astra 实施，Claude Opus 5.5（xhigh）两轮验收：#102–#106 通过并提交；#101 两轮未通过，搁置待运营方裁定，代码没有进入本分支的提交。",
  "thread": null,
  "baseCommit": "4664b589705efd745ab3102791fc90010f7d81c4",
  "commits": [
    "f9a51ec4bc3d6f0e5359cd3051c867226d1f0560",
    "c6e18212705579d4d55d5276d1b0396f4ccb5322",
    "c4b1f13ac4b92270989e010c02ab409f7076b59a",
    "a9c0de76d28702408906ab3fb5c8f119a69a5ba0",
    "d9993b90d132fa0ce2e28af9fa818ecf08d9fc7a"
  ],
  "sources": [
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/101" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/102" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/103" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/104" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/105" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/issues/106" },
    { "path": "apps/terminal/src/components/trade/tradebox/embedded-deposit-auto-bridge.tsx" },
    { "path": "apps/terminal/src/components/vaults/vault-action-domain.ts" },
    { "path": "apps/terminal/src/lib/errors/action-error.ts" },
    { "path": "apps/terminal/src/lib/trade/cctp-deposit-tracking.ts" },
    { "path": "apps/website/tests/terminal-languages.test.mjs" },
    { "path": "scripts/ci-workflows.test.mjs" },
    { "path": "scripts/check-client-bundle-budget.mjs" },
    { "path": "docs/adr/0040-automatic-email-wallet-deposits.md" }
  ],
  "supersedes": []
}
-->
# 只读审计增量与六个问题（#102–#106 已修，#101 搁置）

## 背景与范围

Claude Code 会话，任务标识未取得（`thread: null`）。审计在 `a9b3efd75` 上只读进行，沿用 [12-03 审计](2026-12-03-deep-audit-readonly.md)的六条泳道，重点是 `a063a5cd` 之后的生产代码增量和上次登记为「未覆盖」的区域。运营方随后要求复核每条发现，属实的建 Issue，由 gpt-6.3-astra 修复，Claude Opus 5.5（xhigh）验收，最多两轮。

修复基线是 `origin/main` `4664b5897`（PR #99），它与审计基线的差异不涉及这六条的文件。

## 结论与依据

审计 P0、P1 为 0。六条发现经独立反驳后全部成立。下表的 #101 一行是搁置中的方案，本分支没有提交它的代码：

提交（本地分支 `fix/audit-2026-12-16-findings`，建立记录时没有推送）：#102 `f9a51ec4`、#103 `c6e18212`、#104 `c4b1f13a`、#105 `a9c0de76`、#106 `d9993b90`。

| Issue | 级别 | 结论 | 修复 |
| --- | --- | --- | --- |
| #101 | P2 | 自动存款在调用 `deposit()` 之前失败（锁内余额读失败、锁或授权检查抛错）时状态一直是 `idle`，重试到点不改变任何 effect 依赖，宿主不再尝试；提前清空尝试锁又让退避失效 | 重试到点时用现有计数器唤醒，尝试锁保留到到点；只有仍持锁的尝试可以排重试，调用 `deposit()` 后不再走这条路径 |
| #102 | P3 | 金库分类器不认 `AbstractWalletError` 包着的签名地址不符（没发出却挡住后续操作），并把含拒签短语的网关错误判为用户拒签（可能已执行却删标记） | 先判已交给 transport 的错误，再用共用谓词认发送前停下与签名不符；与质押共用一份名单 |
| #103 | P3 | 存款授权意图无法读取时提示用户允许站点存储，照做无效 | 单独的错误名和提示；仍失败关闭，不加清除路径；登记运维处理条件 |
| #104 | P3 | AGENTS.md 的费用单位描述过时 | 只改那一条 |
| #105 | P3 | 官网写 6 种语言，终端是 14 种 | 改数量，测试从终端语言表核对 |
| #106 | P3 | 官网工作流 `paths` 漏了测试读取的终端与包源码 | 补路径；契约测试从官网源码推导仓库外输入 |

被否决的做法：

- #101 改余额轮询或 `requestId` 语义：与手动弹窗共用，影响面大，只省 30 秒。把准备阶段的失败写成 `error`：会弹出并不存在的存款失败。
- #103 自动清除坏记录（有界隔离期、部分解析后查链、用户确认）：读不出可信的 `validBefore` 和 nonce，清除等于放行第二次签名。设备时钟偏差会击穿隔离期。
- #102 把任意 `AbstractWalletError` 当作未发送：金库与质押共有的已登记缺口，应一起处理，未做。
- #106 用 TypeScript 解析器按调用形状推导：约 120 行，还要按文件名写例外，换成路径字面量扫描。

过程中发现并修掉的三处，供以后参考：

- 语言测试最初写进 `copy-contract.test.mjs`。`market-pages-build` 的 R10 用例把这个文件复制到临时目录单独运行，新增的顶层导入在副本里解析不到，官网源码测试 18 项失败。执行者的沙箱不能监听端口，这些用例在那里本来就跑不了，所以没有看到。独立文件解决。
- 协调者的变异发现 `retryBeforeDeposit` 的余额键检查没有测试钉住。它防的时序是：旧读取挂起，余额跌破最低额，旧读取失败，余额恢复；去掉它同一余额会调用两次 `deposit`。已补用例。
- 去类型导入的正则会连真实导入一起删掉（第一轮验收发现），已锚定行首并加自测。

## 验证与限制

结果取自基线 `4664b5897` 加未提交的改动，2026-12-16，macOS，Node 24.15.0（另注明的除外）。「六条」含 #101，「五条」是提交的版本。

| 检查 | 结果 |
| --- | --- |
| 终端全量 Vitest（六条，`--maxWorkers=4`） | 880 个文件通过、1 个跳过；14,333 项通过、1 项跳过。五条的版本没有再跑全量 |
| 五条的相关套件（错误分类、意图存储、存款路由、自动存款、金库、质押、签名、翻译契约） | 22 个文件 1,136 项通过；终端 `typecheck` 通过 |
| 改动文件的 Biome、`git diff --check` | 通过 |
| `node --test scripts/*.test.mjs` | 106 项通过 |
| 官网 `test` / `build` / `test:dist` | 664 项通过 / 成功 / 179 项通过。CI 用 Node 22.23.4，本机没有这个版本 |
| 协调者的变异（自动存款 6、金库 2、意图 2） | 9 个被抓住、1 个存活；补用例后重跑存活的那个，被抓住 |

**包体：配对开关打开时，交易启动资源有超限风险，`main` 自身也已贴近上限。** 基线之上的允许增量是 10,000 字节。同一份代码只换构建标识，读数就会相差一两百字节：

| 构建 | `main` | 五条 | 六条 |
| --- | ---: | ---: | ---: |
| 普通构建，Node 24，未固定标识 | 未测 | 未测 | **+10,027，失败** |
| 固定标识，Node 22.15.0 | +9,718 | 未测 | +9,846 |
| CI 格式标识，验收者 A / B / C | +9,789 / 未测 / +9,851 | 未测 | +9,979 / +9,869 / **+10,096，失败** |
| CI 格式标识，协调者 1 | +9,812 | **+10,059，失败** | +9,983 |
| CI 格式标识，协调者 2 | +9,988 | +9,978 | +9,861 |
| CI 格式标识，协调者 3 | +9,765 | +9,875 | +9,909 |

验收者的构建因沙箱不能监听端口，只跑到预算脚本。配对关闭时六条读 +8,839（`main` +8,806），没有风险。没有上调预算；合入前需要运营方决定压缩启动资源还是重定基线。

本记录的初稿只写了固定标识下通过的那次，漏了先前失败的普通构建，并把标识造成的差异写成「小幅出入」。第二轮验收指出后改正。

自动存款的旧代码复现：真实宿主与真实 `useDeposit`，锁内余额读取失败一次，假时钟推进 10 分钟，签名 0 次，同期余额轮询 122 次。

**验收（Claude Opus 5.5，xhigh，独立检出）。** 第一轮：#102 9 分、#103 8.5 分、#104 9 分、#105 8 分，通过；#101 7.5 分、#106 5 分，退回。#101 的代码没有阻断项，缺的是未验证范围；验收者用真实 `useDeposit` 跑了 10 种时序，没有重复签名。#106 的阻断项是上文的正则。

第二轮：#102、#103、#104、#105 各 9 分、#106 8 分，通过；#101 7 分，退回。#101 的产品代码两轮都没有查出重复签名或重复存款，阻断项是上面的包体风险和记录漏写失败。运营方规定两轮未通过即搁置，所以没有第三轮。拆出 #101 时改了 `docs/cctp-deposits.md` 里一句依赖它的描述，并把依赖它的自动存款用例留在 #101 的补丁里；这两处没有再送验收。

没有验证：

- 真实钱包、真实浏览器（真实 Web Locks、后台标签页定时器）、真实 RPC、Circle 与 bundler、真实资金、多个真实标签页。
- 终端的浏览器套件：改动不涉及布局。
- GitHub Actions 上的构建与测试。
- 12 种非中英译文没有母语者复核。

## 后续与替代关系

- **#101 搁置，等运营方裁定。** 完整补丁在本机工作树的 `.worklog/2026-12-16-issue-101-hold/issue-101.patch`（Git 忽略，不入库），可在本分支的提交之上应用。恢复时还要处理第二轮的两条小建议：资格中断或余额变化后的退避清零没有测试钉住；ADR 0040 的补充应链接本记录。
- 配对开关打开时的启动资源上限由运营方决定怎么处理（见上表），它影响 `main` 上的任何后续改动，不只是这一批。
- #106 的检查仍会漏掉几种现在没有出现的写法：`./../` 开头的路径、`apps/website/build-steps/`、测试导入被排除的手动脚本、缺分号的 `export type { A }` 后接导入。
- 共有缺口未处理：签名器非拒签类失败（例如内嵌钱包 iframe 超时）在金库与质押都仍按结果未知处理并保留标记。
- `unwrapExchangeSignerGuardError` 对任何外层错误都解包，目前没有可达路径；若以后给交易请求传 abort signal，需要先把它限定为 `AbstractWalletError`。
- [12-03 的质押记录](2026-12-03-staking-mismatch-marker-release.md)后续里「Vault 可能有同类问题，未复现」已由 #102 复现并修复。
- 本记录不替代任何记录。
