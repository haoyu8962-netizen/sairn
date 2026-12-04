<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-03-agent-approval-receipt-and-session-key",
  "date": "2026-12-03",
  "title": "Link mobile device 回执校验与断开后会话级 Agent 私钥跨标签页复活",
  "kind": "task",
  "status": "verified",
  "topics": ["wallet-onboarding", "hyperliquid-api", "pr-review"],
  "summary": "2026-12-03 深度体检 P3 线索 L2a-01 与 L3a-01，先写复现测试再最小修复。L2a-01：固定 SDK 把 approveAgent 的 {} 等非文档回执当成功，弹窗进入可显示二维码状态；approveAgent 加入文档回执集合，弹窗对返回值做 assertExchangeActionAcknowledged。桌面 extraAgents 核验属 ADR 0015 D8 已登记边界，未加。L3a-01：B 标签页断开后同一 owner 重新登录，A 标签页 sessionStorage 里的旧私钥重新可读；新增会话密钥代（localStorage 当前代、sessionStorage 记录写入代），关闭会话时先推进代再删除。Codex 只读复审 3 项成立，均已修复。限制：无代记录的旧版密钥在升级后第一次断开前仍可读。",
  "thread": null,
  "baseCommit": "3660f232a11d737fe153267e97e510623ef6307a",
  "commits": [],
  "sources": [
    { "path": "docs/work-memory/sessions/2026-12-03-deep-audit-readonly.md" },
    { "path": "docs/hyperliquid-signing.md" },
    { "path": "docs/runtime-guardrails.md" },
    { "path": "docs/trading-onboarding.md" },
    { "path": "docs/adr/0015-link-device-alignment.md" },
    { "path": "apps/terminal/src/components/trade/components/mobile-agent-sync-modal.tsx" },
    { "path": "packages/hl-react/src/internal/exchange/action-acknowledgement.ts" },
    { "path": "packages/hl-react/src/signing/agent-storage.ts" },
    { "path": "packages/hl-react/src/signing/agent-registration-session.ts" },
    { "path": "apps/terminal/src/lib/tests/mobile-agent-sync-modal.test.tsx" },
    { "path": "apps/terminal/src/lib/tests/exchange-action-acknowledgement.test.ts" },
    { "path": "apps/terminal/src/lib/tests/agent-session-key-disconnect-cross-tab.test.ts" },
    { "path": "apps/terminal/src/lib/tests/agent-registration-session.test.ts" }
  ],
  "supersedes": []
}
-->
# Link mobile device 回执校验与断开后会话级 Agent 私钥跨标签页复活

## 背景与范围

同步记录。运营方要求核实并修复 2026-12-03 深度体检（[只读体检记录](2026-12-03-deep-audit-readonly.md)）P3 线索中的 L2a-01 与 L3a-01。体检未对 P3 做独立反驳，所以每条先写复现测试，证明问题在当前代码上存在，再做最小修复；不处理其他审查项。工作树 `.claude/worktrees/fix-p3-agent-hardening`，分支 `fix/agent-approval-and-session-key`，基线 `origin/main` = `3660f232a`。开工时开放 PR 只有 #67，它改 `use-agent-status.ts` 与 `use-trading-status.ts`，与本任务的文件不重叠。当前会话没有取得可核对的任务标识。

## 结论与依据

### L2a-01：Link mobile device 不校验 `approveAgent` 回执

- **现象**：`mobile-agent-sync-modal.tsx` 经 `useExplicitAgentApproval` 直接调用 SDK 的 `approveAgent`，拿到结果即进入 `ready`（可按住显示二维码），不看回执。固定的 `@nktkas/hyperliquid@0.33.3` 只拒绝它认识的错误形状，`{}` 等回执照样 resolve。官方文档 Approve an API wallet 写明成功回执是 `{"status":"ok","response":{"type":"default"}}`；`docs/hyperliquid-signing.md` 与 ADR 0015 D8 也写着「以交易所 `status: ok` 为成功信号」，但代码没有执行这条。
- **复现**（修复前）：`exchange-action-acknowledgement.test.ts` 证明 SDK 把 `approveAgent` 的 `{}` 当成功 resolve；同文件把 `approveAgent` 加进方法清单后，6 个「非文档回执报为未知结果」用例全部失败（`assertExchangeActionAcknowledged` 对它是空操作）。`mobile-agent-sync-modal.test.tsx` 新增 4 例（`{}`、无返回值、`{status:"ok"}`、其他 `response.type`），修复前全部失败：断言 `expected '…' not to contain 'Hold to reveal'`，也就是界面进入了可显示二维码的状态。其余 30 例通过。
- **修复**：`approveAgent` 加入 `DEFAULT_ACKNOWLEDGED_METHODS`；弹窗在中止检查之后调用 `assertExchangeActionAcknowledged("approveAgent", response)`。非文档回执显示已有译文「The request status could not be confirmed. Review your account before retrying.」，不显示二维码，可以再次批准。仓库里没有 `useExchange("approveAgent")`，所以集合变化不影响其他路径。
- **刻意不做**：
  - 不改共享钩子 `useExplicitAgentApproval`。它的另两个调用方各有核验：交易连接之后用 `userRole`，API 钱包页之后用 `extraAgents` 对账。
  - 不在桌面加 `extraAgents` 核验。ADR 0015 D8 与 `docs/hyperliquid-signing.md` 已登记「桌面不轮询 `extraAgents`」，手机导入时会核验一次。运营方指令里「核对 `extraAgents` 后再进入 ready」这一项与已登记设计边界冲突，按指令停在这里，交运营方决定。

### L3a-01：断开后其他标签页的会话级 Agent 私钥复活

- **现象**：未勾选 `Stay Connected` 时，私钥存在各标签页自己的 `sessionStorage`。标签页 B 显式断开（`closeAgentRegistrationSessionAndRemove`）只能删掉 B 自己的 sessionStorage 与共享的 localStorage，注册会话记录变为 `closed`。同一 owner 重新登录后，`session-provider.tsx` 调 `activateAgentRegistrationSession` 把记录重新置为 `active`。非待定记录只要会话 `active` 就可用，于是标签页 A 残留的旧私钥重新可读。交易所侧并未撤销这把 Agent，A 下一次连接也不会生成新 Agent。文档写的寿命是「当前标签页，或直到显式断开」，所以这不是已登记的设计边界。
- **复现**（修复前）：`agent-session-key-disconnect-cross-tab.test.ts` 给两个标签页各自独立的模块实例（`vi.resetModules` 后分别导入，`blockedAgentStorageKeys` 等进程内状态互不共享）和各自的 sessionStorage，共享 localStorage 与 Web Locks。第一版测试只换 sessionStorage、共用模块实例，B 的 `blockedAgentStorageKeys` 掩盖了缺陷，后改为独立实例。修复前 2 例失败：「B 断开 → B 重开会话 → A 读取」与「B 断开 → A 自己重开会话 → A 读取」，断言 `expected '0x…' to be null`，即 A 读回了旧私钥。另 2 例（断开后重新注册、无人断开）通过。日志 `l3a-repro-before.log` 在会话草稿目录，未入库。
- **修复**（`agent-storage.ts`、`agent-registration-session.ts`）：
  - 新增会话密钥代。localStorage `hyperliquid_agent_session_generation_{env}_{owner}` 存 owner 的当前代，由第一次会话级写入创建，此后不再为空。各标签页在 sessionStorage 的同名键记下自己那把私钥的代。
  - 写会话级记录前先准备代：必要时创建当前代，删掉本页已失效的旧记录，代不同才重写。失败就不动原记录，直接返回 `write_failed`。
  - `readStoredAgentRecords` 只把「代不同且能解析成有效 Agent 记录」的会话级记录视为不存在，并回落到共享的 `Stay Connected` 记录。删除失败留下的 `"null"` 墓碑或无效数据仍保持优先级，失败关闭。
  - `closeAgentRegistrationSessionAndRemove` 写入 `closing` 后，先在 owner 锁内推进代，再做验证删除。推进失败时什么都不删，按删除失败处理：报 `write_failed`，按 `restoreOnFailure` 恢复会话，不登出。
  - 删除时驱逐槽位里所有已存私钥的签名器，包括已失效的那把。
  - 覆盖范围：显式断开、owner 切换、重置三类调用方。自动陈旧记录清理（`cleanupAgentRegistrationIfMatches`）与取消注册（`cancelAgentRegistrationEpochAndRemove`）不推进代，这次不改。

### Codex 只读复审（1 轮）

命令按运营方指定：`codex exec -m gpt-6.2-astra -s read-only -c approval_policy='"never"' -c model_reasoning_effort='"low"'`，审未提交的工作树差异。评分 8.0/10，没有 P0、P1。成立 3 项，逐条对照代码核实后全部修复：

| 级别 | 发现 | 处理 |
|---|---|---|
| P2 | 第一次断开前写入的会话密钥没有代标记；断开后只清空 localStorage，两侧代都回到空，旧私钥重新可读（注册记录也被清掉，读取按 legacy 放行） | 第一次会话级写入即创建非空的当前代；新增用例「清空共享存储、保留 A 的 sessionStorage」 |
| P2 | 代写在记录覆盖之后，失败分支会删掉已开始提交的待定候选，之后恢复只能得到 `registration_in_progress` / `registration_reset_required` | 改为先准备代再写记录，代已一致就不重写；新增「重写当前记录不再写代」「首次建代失败保留原记录」 |
| P3 | 断开时先删除再推进代，推进失败时发起断开的标签页已丢失私钥（包括 `Stay Connected`） | 先推进代再删除；新增会话级与持久级两种「代写失败时保留发起方私钥」用例 |

修复这几项时又发现一处回归，是我自己引入的：先推进代后，删除失败写下的 sessionStorage 墓碑 `"null"` 没有代标记，会被过滤掉，于是露出 localStorage 里的已提交候选。既有用例 `keeps submitted coordination when logout storage cleanup cannot be verified` 因此失败。改为只过滤能解析成有效记录的失效项之后，该用例恢复通过。既有用例 `requires an explicit reset when a session-scoped submitted key is lost` 模拟 sessionStorage 丢失后只放回私钥记录；现在把记录和它的代一起保存、一起放回，因为两者在 sessionStorage 里是一个单元。修复后的差异没有再送 Codex 复审。

### 第二轮窄范围 Codex 复审与 2026-12-04 的后续修复

第二轮只读复审（针对第一轮修复的差异）：P0 0 / P1 0 / P2 3 / P3 1，评分 6/10。运营方 2026-12-04 裁定修 P2-2 与 P2-3，其余两条不动。

| 级别 | 发现 | 处理 |
|---|---|---|
| P2-1 | 旧版本写下、没有代标记的会话级私钥，在断开之后只清空 localStorage 时会回来 | 不修，作为升级限制登记在 `docs/runtime-guardrails.md` §1 |
| P2-2 | 首次建代时先写 localStorage 再写 sessionStorage；后者失败时共享代已改变，本标签页的无标记候选读不到，其他标签页的无标记记录也被作废 | `createFirstSessionAgentGeneration` 先写本标签页、再写共享存储，共享写失败时把本标签页的值恢复原状 |
| P2-3 | 写入前把代不一致的任何非空项都删掉，包括墓碑 `"null"` 与无效数据；之后写入失败会露出旧的 `Stay Connected` 私钥 | 预删除只针对能解析成有效记录的失效私钥（`isAgentRecordRaw`），墓碑与无效数据留到新记录覆盖 |
| P3 | 代已推进但删除失败，恢复 `active` 后其他标签页的会话候选落后一代 | 不修 |

先红后绿：新增 3 例（P2-2 一例、P2-3 墓碑与无效 JSON 各一例）在修复前失败，修复后通过。另加 2 例守住恢复分支（本标签页原来没有代、原来有较早的代）；这两例在修复前的代码上也通过，只在保留新顺序而删掉恢复时变红。

变异：预删除去掉 `isAgentRecordRaw` → P2-3 两例失败；去掉恢复 → 恢复用例失败；改回先写共享存储 → P2-2 用例失败。

内部只读对抗复审（3 个视角各自审查、逐条反驳核实；不是 Codex）：无 P0–P2。确认 1 条 P3（恢复分支在原值非空时没有测试），已补上面第二个恢复用例。被反驳的 3 条里有一条指出文档不准确：旧版本的无标记私钥不只在第一次断开后失效，本版本任一标签页第一次写会话级私钥（建立首代）时也会失效；已改正 `docs/runtime-guardrails.md` §1 的表述。另一条防御性建议未处理：会话级写入的回读失败分支删除会话项而不是写回墓碑（本任务之前就是这样，签名器不会因此可用）。

同一天把 `origin/main`（`b5122609e`）普通合并进本分支（`72403e972`），`CHANGELOG.md` 两边的条目都保留。合并后先 `pnpm install --frozen-lockfile`（`main` 更新了 Sonner 补丁，不安装时 typecheck 与 3 个卡片入金测试文件失败）。之后：改动文件 Biome 通过；`pnpm typecheck` 通过；AGENTS.md「Wallet signing」回归组 77 个文件、1380 例通过（在补最后一个恢复用例之前运行，该文件之后单独重跑通过）。没有重跑本地全量，也没有动包体预算文件。

## 验证与限制

本记录的结论只对应本工作树最终差异（提交前）。

- 变异（每次改一处源码，跑对应测试，确认变红后还原）：
  - L2a：删掉弹窗回执校验，或把 `approveAgent` 移出集合 → 4 个新增弹窗用例失败；移出集合时回执测试另有 6 例失败。
  - L3a：读侧不比较代（4 例失败）；关闭会话不推进代（6 例）；会话级写入不准备代（4 例）；不建首代（2 例）；无条件重写代（1 例）；先写记录后写代（2 例）；先删除后推进代（2 例）；删除只驱逐过滤后的记录（1 例）；墓碑失去优先级（既有用例 1 例）。
  - `mobile-agent-sync-modal` 在 Vite 冷转换时，首个用例偶发超过 5 秒超时，并连带后续用例失败（手册第 6 节已列为负载下的偶发项）。变异轮次改用 `--testTimeout=30000` 运行；正常单文件运行 34/34 通过。
- 检查：改动文件的 Biome 通过；`pnpm typecheck` 通过（新工作树先运行 `pnpm chart:fetch`）。AGENTS.md「Wallet signing」回归组加上相关文件，共 82 个文件、1481 例通过（这次运行在复审修复之前）。
- 全量：`pnpm --filter @sairn/terminal test --maxWorkers=4`
  - 复审修复前：840 个文件通过、1 个跳过，13508 例通过。
  - 复审修复后：834 个文件通过、6 个失败，37 例失败。当时本机负载均值约 97，其他会话在跑生产构建、开发服务器和测试。失败全部是超时或超时引起的连锁：`mobile-agent-sync-modal` 首例 5 秒超时后，其余 32 例报找不到按钮；`global-modals-hip3-disclaimer` 15 秒超时；另外 4 个文件各 1 例。
  - 逐个重跑：`chart-build-assets`、`positions-panel-preload`、`status-motion-surface-contract`、`transport-reconnect` 直接通过。`mobile-agent-sync-modal`（34/34）与 `global-modals-hip3-disclaimer`（31/31）在默认超时下仍超时，用 `--testTimeout=60000` 通过（首例约 3.8 秒、6.1 秒）。
  - 负载降低后没有再跑一次干净的全量。
- 未运行：浏览器套件、真实钱包、真机与真实多标签页浏览器。双标签页场景是 jsdom 中串行切换 sessionStorage 的模拟，证明不了原生 `storage` 事件投递与并发交错。

## 后续与替代关系

- 待运营方决定：桌面在显示二维码前是否加一次 `extraAgents` 核验（需改 ADR 0015 D8）。
- 同类但不在本任务范围：自动陈旧记录清理与取消注册不推进代，其他标签页的会话级私钥在这两条路径之后仍可能被重开会话读到。
- 旧版本（无代）写下的会话级私钥，在升级后第一次断开之前仍可读；那次断开之后若只清空 localStorage，它还会回来。
- 本记录不替代任何记录；它是 [只读体检记录](2026-12-03-deep-audit-readonly.md) 中 L2a-01、L3a-01 两条 P3 线索的处理结果。
