<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-02-origin-main-twap-merge",
  "date": "2026-12-02",
  "title": "本地 main 合并 origin/main：TWAP 冲突合成与三轮对抗复核熔断",
  "kind": "task",
  "status": "recorded",
  "topics": ["order-entry", "hyperliquid-api", "pr-review", "pairing-release"],
  "summary": "以合并提交 619d07c99 把 origin/main bb03ffc22（PR #54–#65）并入本地 main，TWAP 三份代码按「上游结构加本地三条更严规则」合成，只按交易所返回的 ID 结算。Codex 只读复核三轮、返工两轮（7cfc21f22、88e783d90），第 3 轮仍判 FAIL：一条新旧版本混跑时绑定来源无法区分的 P0（A3-01，两边父版本都有，前提是 PR #56 的构建在运行），三条测试覆盖 P1。按运营方规则熔断，第二阶段预算重测与 L3 门禁未开始，未推送。",
  "thread": null,
  "baseCommit": "0857787ecb86372970deefc48986d3381d8b50a2",
  "commits": [
    "619d07c99bf8591703c9155154e56e6a49c1c397",
    "7cfc21f22",
    "88e783d90",
    "bb03ffc223921ee706dd2fdfbd931daaac43523e",
    "08e473b20"
  ],
  "sources": [
    { "path": "apps/terminal/src/components/trade/twap-reconciliation.tsx" },
    { "path": "apps/terminal/src/lib/trade/twap-order-asset-reservation.ts" },
    { "path": "apps/terminal/src/stores/use-pending-twap-store.ts" },
    { "path": "apps/terminal/src/stores/pending-twap-evidence.ts" },
    { "path": "apps/terminal/src/lib/tests/twap-reconciliation.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/tracked-twap-hook.test.tsx" },
    { "path": "docs/trading-notifications.md" },
    { "path": "CHANGELOG.md" },
    { "path": "docs/work-memory/sessions/2026-12-02-l3-final-gate.md" }
  ],
  "supersedes": []
}
-->
# 本地 main 合并 origin/main：TWAP 冲突合成与三轮对抗复核熔断

## 背景与范围

同步记录，Claude Code 会话，任务标识未核对，所以 `thread` 为 null。接续 [推送前 L3 门禁记录](2026-12-02-l3-final-gate.md) 的「待运营方裁定：与新 origin/main 整合」。运营方要求在主检出用合并提交（不变基）整合 `origin/main`，TWAP 冲突合成为最严格、无回归的实现，合并后跑 TWAP 与订单对账精准组、`pnpm typecheck`、`pnpm memory:check`，再用 Codex CLI 做材料隔离的只读对抗复核，最多自动返工两轮，超过就熔断；复核 PASS 后才进入第二阶段，即以 `08e473b20` 为基线的成对预算重测、预算提交和完整 L3 门禁。全程只在本地，不推送、不开 PR。

开始时本地 `main` 是 `0857787ec`。运营方写的 `origin/main` 是 `08e473b20`（含 PR #54–#63），而本机的 `origin/main` 在 16:15 已被另一进程 fetch 到 `bb03ffc22`，多了 PR #64（客户端总量基线 +5,681）与 PR #65（纯工作记录）。`git diff 08e473b20 bb03ffc22 -- apps packages pnpm-lock.yaml package.json patches` 为空，两者的打包内容相同；对两者预演合并的冲突都是同样 7 个文件。所以按手册「同步 main」合并当前的 `origin/main`（`bb03ffc22`），以免预算脚本和性能基线文档在下一次同步时再冲突一次；测量基线仍按运营方的指示取 `08e473b20`。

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
- 按运营方规则（自动返工最多两轮），第 3 轮后停下，没有做第三次返工，也没有进入第二阶段。

## 验证与限制

- **合并提交前，在主检出的合并工作区运行，未提交。**
  - TWAP 与订单对账精准组 42 个文件 1174 条通过。清单是引用合并模块的全部测试文件，加 `pending-order-store`、`order-history`、`mobile-order-modification`、`order-intent`、`order-size`、`decimal-display-contract`，保存在本机 `.worklog/2026-12-02/twap-merge-review/focused-files.txt`。
  - `pnpm typecheck` 退出 0。`pnpm memory:check` 通过。`node --test scripts/*.test.mjs` 95 条全过。`pnpm i18n:extract` 没有改动任何目录文件。
  - 终端全量 Vitest 被一条展开失败的命令意外整体跑了一遍，用的是默认并发：835 个文件通过、1 个跳过（存量 `websocket-soak`，已豁免），13305 条通过、1 条跳过，220 秒。这次运行发生在合并提交之前，不覆盖两次返工。
- **返工提交前。** `7cfc21f22`：精准组 42 个文件 1182 条通过，终端 typecheck 通过。`88e783d90`：精准组 1198 条通过，终端 typecheck 通过，TWAP 四个测试文件 236 条通过。三次提交的 lefthook（Biome、lingui-extract、commitlint）都通过。
- **复核只读。** Codex 在只读沙盒里跑不了 Vitest，三轮结论都是静态阅读；测试与变异都是本机运行的。复核材料、提示词、各轮报告、返工差异与变异脚本和结果在 Git 忽略的 `.worklog/2026-12-02/twap-merge-review/`。
- **未运行：** 第二阶段的全部内容（以 `08e473b20` 为基线的成对预算重测、预算与基线文档提交、配对关与开两套 CI 等价构建、合并后的全量单测、`memory:test`）。另外，浏览器套件、真实交易与钱包流程、真实多标签页验收都没有跑。为第二阶段准备的脚本（`protocol.sh`、`compare.mjs`、`ci-gate.sh`、`lazy-graph.sh`、`analyze-build.mjs`）在 `.worklog/2026-12-02/twap-merge-review/phase2-scripts/`，没有运行过。
- 上一轮的 `.worklog/2026-12-02/l3-budget-rebaseline/uncommitted-rebaseline-vs-9a1b4e8e.patch` 按运营方指示废弃，不再套用，文件保留作证据。

## 后续与替代关系

- **待运营方裁定 A3-01。** 一个选项是按混版技术债接受：理由是不由本合并引入，前提是有 PR #56 的构建在运行，而 PR #56 尚未进入任何发布。这样就要保证下一次发布至少包含本合并，不单独发布 `bb03ffc22`。另一个选项是授权在证据里加 ID 来源，这是持久化格式变更，需要单独的设计与复审。
- **第 3 轮的测试缺口与措辞**（C3-01 至 C3-04、B3-01 至 B3-03）要另行授权修补。缺口的变异写法在 `mutations/run3.py`。
- **第二阶段**在复核通过或运营方另行裁定后执行。测量基线按运营方指示为 `08e473b20`，与 `bb03ffc22` 打包内容相同；预算脚本的当前总量基线已含 PR #64 的 +5,681（3,720,683）。
- 本记录不替代 [推送前 L3 门禁记录](2026-12-02-l3-final-gate.md)，其中的后续事项（scale × quote 用例补 `quoteAmountLimit` 等）仍然有效。未推送、未开 PR。
