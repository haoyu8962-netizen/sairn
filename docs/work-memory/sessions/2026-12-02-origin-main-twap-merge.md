<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-02-origin-main-twap-merge",
  "date": "2026-12-02",
  "title": "本地 main 合并 origin/main：TWAP 冲突合成、熔断后的裁定、L3 收口与 PR #66",
  "kind": "task",
  "status": "recorded",
  "topics": [
    "order-entry",
    "hyperliquid-api",
    "pr-review",
    "pairing-release",
    "i18n-runtime"
  ],
  "summary": "以合并提交 619d07c99 把 origin/main bb03ffc22（PR #54–#65）并入本地 main，TWAP 按「上游结构加本地三条更严规则」合成，只按交易所返回的 ID 结算。Codex 复核三轮、返工两轮后熔断；运营方裁定 A3-01（混版时绑定来源无法区分）冻结为技术债，前提是下一次发布必然包含本合并、不单独发布 bb03ffc22，并授权一轮只改测试与文档的返工（d801a831f、77d81e683），单点复核 PASS。以 bb03ffc22 为基线成对重测后上调总量、移动端运行时、trade-terminal-page（含运营方要求的 28 字节余量）与 vaults-page 基线（ca61d8cde），配对关与开两套 CI 等价构建和全量单测等 L3 门禁全部通过。运营方放行推送后，直推 main 被分支保护拒绝（须经 PR），改推分支 merge/origin-main-twap-l3 开 PR #66。CI 首跑 10 项中账户表格两片失败，原因是 Linux 上才有的读数（同一提交在本机 macOS 复跑通过）；运营方决定只改测试与文档，按平台精确登记这些读数，是否加宽待决。未合并。 2026-12-07 周核对更正：PR #66 已合并为 30ee11aaf，最终 head 4ff2bf4f 的 10 项检查成功；合成提交 619d07c99 已包含于 p44，原文未合并已过期。",
  "thread": null,
  "baseCommit": "0857787ecb86372970deefc48986d3381d8b50a2",
  "commits": [
    "619d07c99bf8591703c9155154e56e6a49c1c397",
    "7cfc21f22",
    "88e783d90",
    "a774fab9d",
    "d801a831f",
    "77d81e683",
    "ca61d8cde",
    "e6cde0f2b",
    "1e6fe93ea",
    "bb03ffc223921ee706dd2fdfbd931daaac43523e",
    "08e473b20"
  ],
  "sources": [
    {
      "path": "apps/terminal/src/components/trade/twap-reconciliation.tsx"
    },
    {
      "path": "apps/terminal/src/lib/trade/twap-order-asset-reservation.ts"
    },
    {
      "path": "apps/terminal/src/stores/use-pending-twap-store.ts"
    },
    {
      "path": "apps/terminal/src/stores/pending-twap-evidence.ts"
    },
    {
      "path": "apps/terminal/src/lib/tests/twap-reconciliation.test.tsx"
    },
    {
      "path": "apps/terminal/src/lib/tests/tracked-twap-hook.test.tsx"
    },
    {
      "path": "docs/trading-notifications.md"
    },
    {
      "path": "CHANGELOG.md"
    },
    {
      "path": "docs/work-memory/sessions/2026-12-02-l3-final-gate.md"
    },
    {
      "path": "docs/terminal-performance-baseline.md"
    },
    {
      "path": "scripts/check-client-bundle-budget.mjs"
    },
    {
      "path": "apps/terminal/tests/browser/account-tables.pw.ts"
    },
    {
      "path": "docs/layout-integrity.md"
    },
    {
      "path": "docs/runtime-guardrails.md"
    },
    {
      "url": "https://github.com/haoyu8962-netizen/sairn/pull/66"
    }
  ],
  "supersedes": []
}
-->
# 本地 main 合并 origin/main：TWAP 冲突合成、熔断后的裁定、L3 收口与 PR #66

## 背景与范围

同步记录，Claude Code 会话，任务标识未核对，所以 `thread` 为 null。接续 [推送前 L3 门禁记录](2026-12-02-l3-final-gate.md) 的「待运营方裁定：与新 origin/main 整合」。运营方要求在主检出用合并提交（不变基）整合 `origin/main`，TWAP 冲突合成为最严格、无回归的实现，合并后跑 TWAP 与订单对账精准组、`pnpm typecheck`、`pnpm memory:check`，再用 Codex CLI 做材料隔离的只读对抗复核，最多自动返工两轮，超过就熔断；复核 PASS 后才进入第二阶段，即以 `08e473b20` 为基线的成对预算重测、预算提交和完整 L3 门禁。全程只在本地，不推送、不开 PR。

开始时本地 `main` 是 `0857787ec`。运营方写的 `origin/main` 是 `08e473b20`（含 PR #54–#63），而本机的 `origin/main` 在 16:15 已被另一进程 fetch 到 `bb03ffc22`，多了 PR #64（客户端总量基线 +5,681）与 PR #65（纯工作记录）。`git diff 08e473b20 bb03ffc22 -- apps packages pnpm-lock.yaml package.json patches` 为空，两者的打包内容相同；对两者预演合并的冲突都是同样 7 个文件。所以按手册「同步 main」合并当前的 `origin/main`（`bb03ffc22`），以免预算脚本和性能基线文档在下一次同步时再冲突一次；测量基线仍按运营方的指示取 `08e473b20`。

熔断汇报之后，运营方当晚裁定：A3-01 冻结为 `[TECH_DEBT]`，下一次发布必然包含本次合并，不单独发布 `bb03ffc22`；授权一轮只补测试与文档措辞的最终返工，不改生产代码，经 Codex 单点复核通过后直接进入第二阶段。第二阶段的测量基线改为最新的 `origin/main` `bb03ffc22`（与 `08e473b20` 打包内容相同，并已含 PR #64 的总量基线）。全程仍只做本地提交，不推送、不开 PR。

2026-12-02 晚补记：运营方随后放行推送；直接推送被分支保护拒绝后改开 PR #66，见「推送与 PR #66」。

## 结论与依据

**合并。** `git merge --no-ff --no-commit origin/main`，冲突 7 个：`CHANGELOG.md`、`docs/trading-notifications.md`、`twap-reconciliation.tsx`、`twap-order-asset-reservation.ts`、`use-pending-twap-store.ts`、`twap-reconciliation.test.tsx`、`tracked-twap-hook.test.tsx`；`use-tracked-twap-order.ts` 自动合并后同时调用了本地的 `bindTwapId` 与上游的 `recordTwapId`。合并提交 `619d07c99`，父提交 `0857787ec` 与 `bb03ffc22`。

**TWAP 合成（规则写在 `docs/trading-notifications.md` 的「合并裁定（2026-12-02）」一段）。** 两边修的是同一组问题：本地 A 路 A-05、A-07、R3-T01、R3-T01-A，上游 PR #56 的第 03、04 项及其复核。

- **结构取上游。** `use-pending-twap-store.ts`、`pending-twap-evidence.ts` 与 `use-tracked-twap-order.ts` 与 `bb03ffc22` 逐字节相同。宿主管理可取消的等锁任务，两分钟期限在授锁时按墙钟复核，存储故障时重读，跨页接管与混版兼容。`reconcileTwapOrderAssetReservation` 改为在调用方持有的租约里同步结算。本地的 `bindTwapId`、`boundTwapIds`、`getBoundTwapId`、`confirmActive` 与模块级 `mountedTwapEvidence` 去掉，由 `recordTwapId(…, "sdk")`、内存里的 `unpersistedEvidence` 和 `useEffectEvent` 读取最近一次渲染的 `readMatch` 取代。
- **R3-T01-A 的单锁语义**由上游结构直接满足：授锁后在 `settle` 里重读，终态在同一租约里释放待确认预留与该 ID 的运行中预留，重读不明时两者都不动。
- **规则取本地的三条。** 只按交易所返回的 ID 结算，上游允许发起页两分钟内按参数认领唯一候选，这条去掉了；同参候选仍计数，用来在歧义时禁用基线，保护旧页。生命周期只由 `domain/trade/twap.ts` 的 `selectTwapLifecycle` 决定，上游的 `getLatestTwapHistoryCandidates` 改为调用它。锁前读到终态、锁内读到运行中时，这一轮不写，一秒后重读。
- **测试。** 两边的用例都保留。上游 11 条依赖发起页参数认领的用例改成只认 ID 后仍覆盖原机制，改名的在测试名里写明。本地依赖 `bindTwapId` 的用例改用 `recordTwapId(…, "sdk")`。合并提交前跑的变异：去掉锁前终态守卫有 1 条变红，恢复上游参数认领有 7 条变红。

**对抗复核（Codex CLI 0.172.0，`gpt-6.2-astra`，推理强度 `low`，`-s read-only`，每轮三路：行为证伪、规范与记录、遗漏与变异）。** 材料放在仓库外的分离工作树与 base/ours/theirs/merged 副本里，提示词写明作者意图 C1–C7 供证伪，并列出冻结项。

| 轮次 | 审查版本 | 结论 | 成立并处理的主要发现 |
|---|---|---|---|
| 1 | `619d07c99` | 三路 FAIL | P0 三条：已绑定 ID 时先按参数过滤证据、再让历史覆盖活动行，参数不符的历史终态被丢掉，滞后的活动行胜出（三路都报）；同秒冲突的代表条目取了第一条事件；历史变为过期后仍按活动行报运行中。P1 三条：守卫只测了 `activated`，同一租约释放数不出第二次取锁，截止边界只测了 +1 毫秒。P2：两条改编测试断言偏弱，三处措辞。 |
| 2 | `7cfc21f22` | 三路 FAIL，创建路径无 P0 | P0（存量）：TWAP 终止结果在同秒两条不同终态时按行序报「已终止」或「已结束」。P1：上游在删除成功、读回抛错时不发布结论（A-01）；五处测试缺口。P2：三处措辞。 |
| 3 | `88e783d90` | A FAIL、B PASS、C FAIL | 见下文「熔断时未解决的发现」。 |

- **第 1 轮返工 `7cfc21f22`。** 已绑定 ID 先按 ID 取新鲜历史、否则活动行，再核对参数，不符或冲突就保持待核实。冲突的代表条目改为最新一秒的第一条终态。不再新鲜的自有历史里已有终态或冲突时，否决按活动行得出的运行中结论。补测试，修文档。
- **第 2 轮返工 `88e783d90`。** 终止结果改用 `selectTwapLifecycle`，同秒冲突不下结论，期满报中性未确认。补测试矩阵：守卫 4 种终态 × 2 种运行态并预置待确认预留，过期历史否决覆盖 4 种终态加冲突，同一租约覆盖 ID 42 与 0 以及相邻 ID，截止前 1 毫秒，无 ID 的等待触发单，终止冲突的两种行序。A-01 不改，写进「发布结论」一段作已知边界，理由是保留上游「读回确认删除才发布」以免重复发布。
- 两轮返工共 15 个指定的单点变异，每个都至少让一条目标测试变红，源码已还原。

**熔断时未解决的发现（第 3 轮）。**

- **A3-01（行为证伪，P0）。** 跑 PR #56 代码的旧标签页在发起页按参数把同参订单的 ID 绑定进记录，之后由本次合并版本的标签页接管，并按这个 ID 结算，报出不属于本单的结果。核对结论：代码路径存在；两个父版本都不区分 ID 来源，所以不是合并引入的回归；前提是 PR #56 的构建在运行。线上最新发布 `cloudfront-2026-11-30-p43`（`13ec6b9d9`）及以前的发布都不含 PR #56（`7e861b55f` 不是这些标签的祖先）。要消除它，需要在持久化证据里记录 ID 来源，属于运营方 2026-12-01 冻结的「跨标签页或占位存储的重设计」范围。
- **C3-01 至 C3-03（遗漏与变异，P1，测试缺口）。** 复核方确认这些路径上的生产代码是正确的，只是测试钉不住对应变异。三条是：已绑定 ID 只有参数不符的活动行；无 ID 时唯一的 `stopped` 历史候选；大 ID（4294967296）与 ID 0 的释放。另有 C3-04（P2）：基线已知 ID 的排除只用一个 ID 测试。本机把这四个变异逐个打进去，138 条测试都通过，四个变异都存活，所以缺口属实，源码已还原。
- **B3-01 至 B3-03（规范与记录，P2）。** A-01 的通知也可能停在「未确认」；24 小时清理后发起页的通知不会被撤回；CHANGELOG 中终止冲突一条应限定在最新时间戳。
- 按运营方规则（自动返工最多两轮），第 3 轮后停下，没有做第三次返工，也没有进入第二阶段。运营方随后的裁定与最终返工见下一节。

## 熔断后的运营方裁定与最终返工（2026-12-02 晚）

同步记录。运营方读完熔断汇报后的裁定：

- **A3-01：接受并冻结为 `[TECH_DEBT]`，不做存储重设计。** 前提由运营方确认：下一次发布必然包含本次合并，不会单独发布 `bb03ffc22`。所以只有混跑「含 PR #56、不含本合并」的构建时才会出现；这一条同时写进了 `docs/trading-notifications.md`「已知 ID 的混版存储」的已知边界。
- **C3-01 至 C3-04 与三条措辞：授权一轮最终返工，只补测试与文档措辞，不改生产代码。** 复核通过后直接进入第二阶段。

最终返工 `d801a831f`（只改 `twap-reconciliation.test.tsx`、`CHANGELOG.md`、`docs/trading-notifications.md`；`git diff 88e783d90 d801a831f` 不含任何生产代码）：

- C3-01：新用例「does not settle a bound TWAP from an active row whose fields do not match the order」，已绑定 ID 54、只有 `minutes: 60` 的活动行，断言不请求资产锁、待确认预留还在、通知仍是确认中。
- C3-02：无 ID 的严格历史用例改为覆盖 `activated`、`waitingForTrigger`、`finished`、`terminated`、`stopped`、`error` 六种状态。
- C3-03：同一租约释放用例加上 ID `4294967296`，相邻的 `active-twap:0` 必须保留。
- C3-04：新用例「does not count a TWAP ID from the pre-submit baseline towards ambiguity」，基线 `[52]`、候选 52 与 53，用重新打开的 store 读持久化基线，必须仍是 ready。
- 三条 P2 措辞（B3-01 读回失败后通知保持原状态、B3-02 24 小时清理、B3-03 终止冲突限定在最新一秒）。
- 变异核对：四个第 3 轮变异各打两遍，每次都只让对应的新用例变红；之前的 15 个变异重打一遍也全部被拦下；源码每次都还原，提交前确认生产代码没有改动。

Codex 单点复核（`gpt-6.2-sol`，推理强度 `low`，只读，审查 `d801a831f`，提示里写明 A3-01 已冻结）：**PASS**，C3-01 至 C3-04 逐条判为已补实，没有 P0、P1。另提两条 P2（W-01：读回失败那句「直到用户关闭」说得太宽，未确认的通知可能自动消失；W-02：24 小时清理那句同理，跨页撤回仍可能撤掉通知），按其建议在 `77d81e683` 收窄措辞，只改文档。

## 第二阶段：以 bb03ffc22 为基线的成对预算重测（2026-12-02 晚）

同步记录。运营方本轮指定的基线是 `origin/main` `bb03ffc22`；它与 `08e473b20` 的打包内容相同（`apps/`、`packages/`、`patches/`、`package.json`、`pnpm-lock.yaml` 无差异），并且已经含 PR #64 的总量基线。旧补丁 `.worklog/2026-12-02/l3-budget-rebaseline/uncommitted-rebaseline-vs-9a1b4e8e.patch` 没有套用。

- **做法。** 在仓库外的两个临时分离工作树里先后构建 `bb03ffc22` 与 `77d81e683`。环境为 Node 22.15.0、pnpm 10.21.0，用 `pnpm install --frozen-lockfile --prefer-offline --ignore-scripts` 安装。图表库从主检出拷入，并经 `scripts/fetch-chart-library.mjs --check` 核对 1163 个文件与清单一致；没有 `.env.local`。两侧用同一固定身份：`SAIRN_BUILD_SHA=77d81e68…`、`SAIRN_RELEASE_ID=p43-audit-fixes-rebaseline`、`SAIRN_BUILD_TIME=2026-12-02T00:00:00.000Z`，另设 `NODE_ENV=production`、`NITRO_PRESET=node-server`。先配对关、后配对开，每次构建前清缓存，构建后跑 `perf:startup`。`bb03ffc22` 两次退出 0；`77d81e683` 两次停在预算检查，正是要上调的部分。
- **增量（配对关 / 配对开，gzip 字节）：**
  - 客户端总量 +8,478 / +7,968；
  - 静态启动 +3,296 / +3,284；
  - 移动端运行时 +1,499 / +1,510；
  - 桌面端运行时 +1,650 / +1,602；
  - `trade-terminal-page` +385 / +377；
  - `vaults-page` +454 / +457；
  - `client-root` 闭包 +1,859 / +1,847。
- **旧基线下 head 的超限情况。** 配对关超四项：总量超 337、移动端超 531、`trade-terminal-page` 超 13、`vaults-page` 超 9。配对开超三项：总量超 2,743、移动端超 542、`vaults-page` 超 7；`trade-terminal-page` 正好在允许增量上。
- **增量来源**（去掉内容哈希后逐块比较，Node `gzipSync`）：配对关净 +8,478（增 10,369、减 1,891，270 个名字变化），配对开与之逐块相差不超过 34 字节。主要来源：
  - 13 份懒加载文案目录合计 +1,968；英文目录打包在 `vendor-tanstack-router`，不在其中；
  - `history-walk-pacer` 取代 `history-pagination`，净 +559；
  - 新分块 `funds-action-ledger` +1,025，连同 Privy 入金 store、toaster、资金动作对账三个分块，构成移动端增量；
  - `client-root` +573、`use-account-abstraction-control` +569、`use-cctp-deposit` +491、`vaults-page` +454、`trade-terminal-page` +385、`vendor-tanstack-router` +366、`use-history-csv-export` −348。
- **基线改动（`ca61d8cde`，`chore(terminal): update client bundle budget baseline`）。** 惯例是每项按两态中较大的增量上调，允许增量不变：
  - 总量 +8,478，改为 3,729,161，余量关 8,141 / 开 5,735；
  - 移动端运行时 +1,510，改为 114,232，余量关 979 / 开 968；
  - `vaults-page` +457，改为 28,733，余量关 448 / 开 450；
  - `trade-terminal-page` +413，改为 128,351：实测 +385，另按运营方「留足余量」的要求加 28 字节，使协议构建余量回到 p43 裁定的 400 / 413，而不是 main 的 372 / 377。按 p43 前测得的发布构建高出 157 字节估算，发布构建约余 256。
  - 静态启动（余 1,400）与桌面端运行时（余 1,429）留在允许范围内，未调。
  - 用新基线对 head 配对开的产物复跑预算检查，退出 0。
- **文档措辞修正。** `docs/terminal-performance-baseline.md` 新增本次重定基线一节，写出完整构建命令和各读数的来源：分块数来自循环检查，闭包来自 `perf:startup`，其余来自 `analyzeClientBundle`。并把 PR #64 那节「in all 14 languages」改为 13 份懒加载目录、英文目录在 `vendor-tanstack-router`。
- 证据：脚本、日志、分析结果与四份产物副本在 Git 忽略的 `.worklog/2026-12-02/l3-budget-rebaseline-bb03ffc2/`。两个测量工作树已移除。

## L3 门禁（2026-12-02 晚，`ca61d8cde`）

**CI 等价构建。** 在仓库外的临时分离工作树里检出 `ca61d8cde`，按 `.github/workflows/production-build.yml` 的步骤执行：Node 22.15.0、pnpm 10.21.0，图表库从主检出拷入并 `--check`，`pnpm install --frozen-lockfile --prefer-offline --ignore-scripts`，没有 `.env.local`，CI 式元数据为 `SAIRN_BUILD_SHA=ca61d8cd…`（40 位）、`SAIRN_RELEASE_ID=ci-00000000000-1`、不固定构建时间、`NODE_ENV=production`、`NITRO_PRESET=node-server`。配对关与配对开先后各跑一整轮：

1. `build:lambda`、`deploy/cloudfront/deploy.mjs check-lambda`、两个入口 `node --check`；
2. `pnpm --filter @sairn/terminal build`（含循环检查与预算检查）；
3. `perf:startup`；
4. 懒加载图：用 `node --require=./deploy/referral-uri-guard.cjs` 在 `127.0.0.1:3099` 起服务，取 `/builders-perp`，再用 `deploy/resolve-client-asset.mjs` 解析 `trade-terminal-page`；
5. `deploy/verify-chart-build.mjs` 核对图表资产。

两态的每一步都退出 0，工作树无改动。

| 读数（gzip 字节） | 配对关 | 余量 | 配对开 | 余量 |
|---|---:|---:|---:|---:|
| 客户端分块（循环检查，无循环） | 468 | — | 469 | — |
| 客户端总量（基线 3,729,161 + 10,000） | 3,730,969 | 8,192 | 3,733,499 | 5,662 |
| 静态启动（基线 1,686,176 + 10,000） | 1,693,774 | 2,402 | 1,694,733 | 1,443 |
| 移动端运行时（基线 114,232 + 10,000） | 123,270 | 962 | 123,261 | 971 |
| 桌面端运行时（基线 202,683 + 10,000） | 211,257 | 1,426 | 211,161 | 1,522 |
| `trade-terminal-page`（基线 128,351 + 4,000） | 131,942 | 409 | 131,921 | 430 |
| `vaults-page`（基线 28,733 + 3,000） | 31,286 | 447 | 31,281 | 452 |

日志在 Git 忽略的 `.worklog/2026-12-02/l3-final-gate-ci/`，构建工作树已移除。

**单测与静态门禁（主检出，HEAD `ca61d8cde`，工作区干净）。** 用 CI 同款的 Node 22.15.0 依次运行，`pnpm test` 拆成四段，另加 CI 首片与 `Static Checks` 的几项：

| 项目 | 命令 | 结果 |
|---|---|---|
| OG 图 | `pnpm og:check` | 通过，两张图逐像素一致 |
| 终端全量单测 | `pnpm --dir apps/terminal exec vitest run --maxWorkers=4` | 835 个文件通过、1 个跳过（豁免的 `websocket-soak`），13,337 条通过、1 条跳过，251 秒 |
| 官网 | `pnpm --filter @sairn/website test` | 102/102 |
| 跨应用品牌 | `node --test tests/brand-cross-app.test.mjs` | 7/7 |
| 类型检查 | `pnpm typecheck`（`NODE_OPTIONS=--max-old-space-size=4096`，同 CI） | 退出 0 |
| 工作记忆 | `pnpm memory:check`、`pnpm memory:test` | 通过；12/12 |
| 脚本与发布工具 | `node --test scripts/*.test.mjs deploy/resolve-client-asset.test.mjs`、`pnpm test:cloudfront`、`pnpm brand:check` | 115/115；125/125；通过 |
| 翻译目录 | `pnpm i18n:extract` 后看 `git diff` | 没有目录文件变化 |
| Biome 全量 | `pnpm check` | 见下 |

- `pnpm check` 在主检出里退出 1，报的是「Found a nested root configuration」：主检出里有其他会话的 `.claude/worktrees/*`，每个都有自己的 `biome.json`，与代码无关。CI 的检出里没有这些目录。改在仓库外的干净分离工作树（`ca61d8cde`，`pnpm install --frozen-lockfile --prefer-offline --ignore-scripts`）里运行，结果是 `Checked 1912 files … No fixes applied.`，退出 0；该工作树已移除。
- 日志在 Git 忽略的 `.worklog/2026-12-02/l3-final-gate-tests/`。全量单测没有出现手册里那几个高负载偶发超时，运行时机器的负载均值约 20。

## 推送与 PR #66（2026-12-02 晚）

- **直接推送被分支保护拒绝。** 运营方放行把本地 `main`（`e6cde0f2b`）推到 `origin main`。推送前核对通过：`git fetch` 与 `ls-remote` 都显示 `origin/main` 仍是 `bb03ffc22`，工作区干净，可以快进，没有 pre-push 钩子，也没有会顺带推标签的配置。`git push origin main` 被拒：`GH006: Protected branch update failed for refs/heads/main.`、`Changes must be made through a pull request.`，远端没有变化。只读查询的分支保护：必须经 PR（审批数 0），对管理员也生效，没有必过检查；仓库只允许合并提交，auto-merge 关闭。[Agent 工作手册](../../agent-handbook.md) 第 19 行早有这条记载，推送前没有对照。ADR 0055 第 37 行「`main` 目前没有分支保护」已经过时，运营方要求以后单独改。另外，除 `claude.yml`（响应 issue、评论与评审事件）外，工作流只响应 PR、手动运行与发布标签；没有一个响应分支推送，所以直接推送即使成功也不会触发 CI。
- **改走 PR。** 运营方同意后，把 `e6cde0f2b` 普通推送到新分支 `merge/origin-main-twap-l3`，开 [PR #66](https://github.com/haoyu8962-netizen/sairn/pull/66)；要求不加提交、不合并，等 CI 跑完再定。
- **CI 首跑（`e6cde0f2b`）。** 10 项里 8 项通过：两套 `Production Builds`（配对关 5.3 分钟、配对开 5.4 分钟）、`Static Checks`（2.2）、`Terminal Tests` 两片（4.7 / 5.2）、`Terminal Browser Tests` 两片（15.3 / 10.8）、账户表格第 3 片（4.0）。账户表格第 1 片（1440 对照，7.2 分钟）与第 2 片（1100 对照，3.5 分钟）失败，两片里的手机盈亏检查都通过。这是账户表格套件第一次在 Linux 上跑。
- **失败来自平台差异，不是代码。** 多出来的读数：英文成交历史数量一栏下 3 处文字溢出所在单元格（只在 1100）；西班牙文委托历史价格列余量 7.0px，低于 8px 的规则，但文字没被裁切；阿拉伯文当前委托 1 处截断结果、持仓盈亏一栏下 1 处溢出。这些只是 CI 打印的汇总行，按元素的报告留在 runner 上。详细写法见 `docs/layout-integrity.md`「Linux 读数」。同一提交在本机 macOS 上复跑：1100 对照在 Chrome 与 CI 同版的无头 Chromium（chromium-headless-shell v1217，147.0.7727.15）上各通过一次，1440 对照在同版无头 Chromium 上通过。工作流不上传测试报告，CI 原始日志与本机复跑日志都存在 Git 忽略的 `.worklog/2026-12-02/pr66-account-tables/`。
- **运营方决定。** 当时给出两条路：先不合并，在 PR 上加修复提交、CI 全绿后再合并；或者先合并、再单独开 PR 修，代价是修好之前 `main` 和其他 PR 上这条工作流一直是红的。修复又有两种做法：只改测试与文档，按平台登记这些读数（建议）；或者加宽这几处列宽，这是用户可见的列宽改动，要在两个平台上重读并重新记录列宽依据，工作量和风险都更大。运营方按建议选了前者：先不合并，加一个只改测试与文档的提交，按平台精确登记，macOS 的清单不变，是否加宽待决。这偏离了 [p43 回归记录](2026-12-01-p43-i18n-regressions.md)「只对确有设计依据的 CJK 字体差异登记精确例外」的约定，已在那份记录的后续里补记。
- **修复提交 `1e6fe93ea`。** 在工作树 `.claude/worktrees/pr66-linux-account-tables`（分支 `merge/origin-main-twap-l3`）提交。`account-tables.pw.ts` 新增 `LINUX_EN_PENDING`、`LINUX_LOCALE_ONLY_PENDING`、`LINUX_COLUMN_PENDING`：字符串由脚本从 CI 原始日志逐字取出，核对过没有不可见字符；这些只是汇总行，没有照 `docs/layout-integrity.md`「待处理清单」的要求先核对定位与渲染，这一点也写进了「Linux 读数」；只在 `process.platform === "linux"` 时加入期望；列测量改为排序后再比较。`docs/layout-integrity.md` 新增「Linux 读数」，并更正局限里「拉丁文字读数各平台一致」的说法；`docs/runtime-guardrails.md` 写明 CI 用独立的三分片工作流。
- **修复提交的本机验证。** 终端 `typecheck` 通过；macOS Chrome 上全套 6 项通过（4.9 分钟）；把 `ON_LINUX` 写死为 `true` 的变异让 1100 对照在 CI 同版无头 Chromium 上失败，失败的正好是新登记的三组（英文缺 `Size` ×3，西班牙文列测量缺价格列那一条，阿拉伯文缺两条），没有别的差异；恢复后文件与改动逐字节一致。这三项跑在独立评审之前；评审之后测试文件只改了注释，`typecheck` 重跑通过，`memory:check` 与 `memory:test`（12/12）通过。修复提交在 CI 上的结果看 PR #66，本记录不再补写：按手册，CI 跑完后若只剩补记，另开文档 PR，不为补记再推一次代码分支。

## 验证与限制

- **合并提交前，在主检出的合并工作区运行，未提交。**
  - TWAP 与订单对账精准组 42 个文件 1174 条通过。清单是引用合并模块的全部测试文件，加 `pending-order-store`、`order-history`、`mobile-order-modification`、`order-intent`、`order-size`、`decimal-display-contract`，保存在本机 `.worklog/2026-12-02/twap-merge-review/focused-files.txt`。
  - `pnpm typecheck` 退出 0。`pnpm memory:check` 通过。`node --test scripts/*.test.mjs` 95 条全过。`pnpm i18n:extract` 没有改动任何目录文件。
  - 终端全量 Vitest 被一条展开失败的命令意外整体跑了一遍，用的是默认并发：835 个文件通过、1 个跳过（存量 `websocket-soak`，已豁免），13305 条通过、1 条跳过，220 秒。这次运行发生在合并提交之前，不覆盖两次返工。
- **返工提交前。** `7cfc21f22`：精准组 42 个文件 1182 条通过，终端 typecheck 通过。`88e783d90`：精准组 1198 条通过，终端 typecheck 通过，TWAP 四个测试文件 236 条通过。三次提交的 lefthook（Biome、lingui-extract、commitlint）都通过。
- **最终返工提交前（`d801a831f`，只改测试与文档）。** 精准组 42 个文件 1206 条通过，`pnpm typecheck` 退出 0，`pnpm memory:check` 通过；四个第 3 轮变异各打两遍都被拦下，之前的 15 个变异重打一遍也全部被拦下。`77d81e683` 只改两句文档，`git diff --check` 通过，lefthook 通过。
- **复核只读。** Codex 在只读沙盒里跑不了 Vitest，三轮结论都是静态阅读；测试与变异都是本机运行的。复核材料、提示词、各轮报告、返工差异与变异脚本和结果在 Git 忽略的 `.worklog/2026-12-02/twap-merge-review/`。
- **熔断时未运行、之后已补跑：** 第二阶段的成对预算重测、预算与基线文档提交、两套 CI 等价构建、全量单测与 `memory:test`，结果见上面两节（以 `bb03ffc22` 为基线，而不是熔断时写的 `08e473b20`）。
- **始终未运行：** 浏览器套件（CI 的浏览器回归与账户表格套件）、发布配置（生产 `.env.local`、发布身份）的预检构建、真实交易与钱包流程、真实多标签页验收；本机是 macOS，CI 在 Linux，本改动还没有任何 CI 运行。
  - 2026-12-02 晚补记：浏览器回归与账户表格套件已在 PR #66 的 CI 上运行，结果见「推送与 PR #66」一节；发布预检构建、真实交易与钱包流程、真实多标签页验收仍未运行。
- **PR #66 阶段的限制。** Linux 读数没有在本机复现，只来自 CI 日志里的汇总行，按元素的定位与渲染没有核对；「拉丁文字的差异来自 Linux 的文字渲染、阿拉伯文的差异来自系统字体」是推断，没有逐项核对；Windows 没有量；写这份记录时修复提交在 CI 上还没有结果。
- 上一轮的 `.worklog/2026-12-02/l3-budget-rebaseline/uncommitted-rebaseline-vs-9a1b4e8e.patch` 按运营方指示废弃，不再套用，文件保留作证据。

## 后续与替代关系

- **A3-01 已冻结为 `[TECH_DEBT]`（运营方 2026-12-02 裁定）。** 前提：下一次发布必然包含本次合并，不单独发布 `bb03ffc22`；若这个前提改变，要先处理 A3-01（在证据里记录 ID 来源，属存储重设计）。已写入 `docs/trading-notifications.md` 的已知边界。
- **合并 PR #66 等运营方确认。** 修复提交的 CI 全绿后由运营方决定是否合并（仓库只允许合并提交）；合并后本地 `main` 用 `git pull --ff-only` 跟上。正式发布按手册在发布工作树用发布配置重新构建并预检；本记录的构建都是本地预判。`trade-terminal-page` 发布余量约 256 是按 p43 前测得的 157 字节差估算的，没有实测。
- **Linux 读数是否加宽待决**（`docs/layout-integrity.md`「Linux 读数」）。决定加宽时，改列宽、在两个平台上重读，并删掉对应的 `LINUX_*` 条目。
- **核对 Linux 读数的元素与渲染。** 取得按元素的报告后再核对，必要时改写这几条登记；取得的办法例如给工作流加失败时上传报告（改工作流，需另行批准），或在 Playwright 的 Linux 镜像里跑。
- **ADR 0055 第 37 行「`main` 目前没有分支保护」已过时**，运营方要求另行修改，不放进 PR #66。ADR 0060 第 52 行「账户表格套件不在任何 CI 工作流里」也已过时（p43 起有独立工作流），一并另行修改。
- **补记**：修复提交的 CI 结果与 PR #66 的合并结果，按手册另开文档 PR，或并入下一个任务记录。
- 仍有效的冻结项：R3-T01-B、R3-T02/T-05、T-02、T-03、T-04、T-06、T-08、T-10、改单回包信封校验、A-08、A-01 读回边界（`docs/trading-notifications.md`）。
- 本记录不替代 [推送前 L3 门禁记录](2026-12-02-l3-final-gate.md)，其中 scale × quote 用例补 `quoteAmountLimit` 的后续仍然有效。

### 2026-12-07 周整理补记

PR #66 已合并，合并提交 `30ee11aaf`。2026-12-07 01:07:05 UTC 查询最终 head `4ff2bf4f4f150d12424cee17091bb4b32b6ddfcc`，10 项检查为 SUCCESS。Git 核对 `619d07c99` 与 `30ee11aaf` 均为 p44 发布提交 `767e7ac64` 的祖先，故已记录的「下一次发布必须包含本合并」前置条件已满足；这不证明混版存储技术债被消除。原文 Linux 首轮失败、后续平台登记与待决事项仍保留。

本次只核对 Git、GitHub 与发布版本标记，没有重跑该任务的业务测试。查询时间、证据与限制见[本周记录](2026-12-07-weekly-memory-review.md)。本次自动任务没有推送、合并或发布。
