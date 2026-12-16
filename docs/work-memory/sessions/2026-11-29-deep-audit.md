<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-29-deep-audit",
  "date": "2026-11-29",
  "title": "生产级全库深度代码审计：四个维度的只读审计、对抗复核与修复路线图",
  "kind": "task",
  "status": "recorded",
  "topics": ["pr-review", "market-recovery", "static-hosting", "hyperliquid-api", "docs-governance"],
  "summary": "运营方要求做一次生产级全库深度审计，严禁修改业务代码，只写根目录的 DEEP_AUDIT_REPORT.md。四个只读审计代理分别审业务闭环、安全与数据隔离、性能与稳定性、架构债务与测试盲区，每条发现再由对抗复核代理尝试证伪。健康度 7.5/10，新发现 16 条：P0 0 条、P1 1 条、P2 15 条；复核结论成立 9 条、部分成立 7 条、推翻 0 条。唯一的 P1 是资金费历史翻页与资金费 CSV 导出不经权重节流，可在约一分钟内耗尽同一 IP 的 REST 配额，使下单、撤单与执行前法律复核收到 429（线上 p42 已存在）。结论全部来自读码与官方限流文档，没有运行测试、构建、浏览器、真机或线上 AWS。2026-12-16 以删去触发步骤的公开版并入仓库，原文只在本地审计分支。",
  "thread": null,
  "baseCommit": "5da0eb3cf59f86491144a108ee4c4d20c775b9a1",
  "commits": [],
  "sources": [
    { "path": "DEEP_AUDIT_REPORT.md" },
    { "path": "docs/work-memory/sessions/2026-11-12-global-defect-review.md" },
    { "path": "docs/work-memory/sessions/2026-11-29-deep-audit-batch-1.md" },
    { "path": "docs/adr/0007-csp-report-only-hardening.md" },
    { "path": "apps/terminal/src/hooks/trade/use-funding-history.ts" },
    { "path": "apps/terminal/src/hooks/trade/use-history-csv-export.ts" },
    { "path": "apps/terminal/src/lib/trade/info-weight-pacer.ts" },
    { "path": "apps/terminal/src/components/funds-action/funds-action-recovery-host.tsx" },
    { "path": "packages/hl-react/src/subscriptions/l2-book-transport-pool.ts" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/rate-limits-and-user-limits" }
  ],
  "supersedes": []
}
-->
# 生产级全库深度代码审计

## 背景与范围

同步记录，2026-11-29，未取得任务标识（`thread: null`）。运营方的要求是：「请对当前项目执行一次「生产级全库深度代码审计」，**严禁修改任何现有业务代码**，仅在最后将完整报告写入根目录的 `DEEP_AUDIT_REPORT.md`」，并要求并发启动四个独立的只读子代理，从四个维度追踪完整的跨文件调用链。

- 审计对象：`origin/main` `5da0eb3c`（PR #33 合并提交），在独立工作树 `.claude/worktrees/deep-audit-2026-11-29` 中只读审计。本地 `main` 当时落后 `origin/main` 62 个提交，所以按工作手册另开工作树。
- 线上版本：`cloudfront-2026-11-15-p42`（`ebb8dbe9`）。报告逐条注明了该问题在 p42 上是否存在。
- 范围：`apps/terminal`、`packages/hl-react`、`packages/ui`、`deploy/`、`scripts/`、`.github/workflows/`；`apps/website` 只抽查了安全面。报告第 5 节列出了未覆盖的区域。
- 产出：根目录 [DEEP_AUDIT_REPORT.md](../../../DEEP_AUDIT_REPORT.md)，提交 `9a637f84`，在分支 `claude/deep-audit-2026-11-29` 上。运营方 2026-11-29 决定报告留在审计分支，不复制到主检出根目录。

## 结论与依据

- **方法**：一个工作流跑四个审计代理（业务闭环与边界条件、安全鉴权与数据隔离、性能与稳定性、架构债务与测试盲区），每个代理的发现交给一个对抗复核代理，以「证伪」为目标核对源码并修订修复方案。去重基线是 2026-11-12 全局缺陷审查及三波修复、2026-11-19 的 Codex 多模型审查，以及 11-21 至 11-28 的后续记录。主会话又对 P1-01、P2-01、P2-04、P2-05、P2-06 和 WebSocket 连接上限这一已知项做了二次源码核对。
- **结果**：健康度 7.5/10，四个维度分别为 8.5、8.5、7.0、7.0。新发现 16 条，复核没有推翻任何一条；部分成立的 7 条修订了触发条件或修复方案，严重度没变。
- **P1-01**：资金费历史翻页（`use-funding-history.ts`）与资金费 CSV 导出（`use-history-csv-export.ts`）背靠背翻页，不经过 `createInfoWeightPacer`，后者当时只有 TWAP 导出在用。Hyperliquid 按 IP 统计 REST 权重，每分钟 1,200，交易所动作也计入同一额度；`userFunding` 的基础权重是 20，每返回 20 条再加 1，规则来自官方《Rate limits and user limits》，链接见 `sources`。导出从 epoch 开始翻页，约 27 整页就能用满一分钟的配额。
- **其余 Top 5**：
  - P2-02：公开的 CSP 报告函数 URL 没有预留并发，与主 API 共用账户并发池；`/api/*` 也没有 WAF。
  - WebSocket 连接上限：已登记的待决项，每个标签页最多 5 条连接，官方上限是每 IP 10 条。
  - P2-01：`FundsActionRecoveryHost` 在所有路由每 5 秒轮询一次。
  - P2-07 与 P2-08：CI 盲区，包括 5 个从不运行的浏览器规格，以及发布门禁脚本自己的测试。
- **路线图**：报告第 4 节分三批。
  - Batch 1：7 项纯代码小改动。
  - Batch 2：需要运营方决定、AWS 操作，或改动面较大的项。
  - Batch 3：对未覆盖区域做第二轮只读审计。
- **未采用的做法**：本轮没有为覆盖缺口再跑一轮补充审计工作流。缺口如实写进报告第 5 节，并作为 Batch 3 建议交给运营方决定。

## 验证与限制

- **报告自身的检查**（2026-11-29，审计工作树，基线 `5da0eb3c`）：
  - 用脚本核对报告里的 115 处 `文件:行号` 引用，全部存在且在行数范围内，问题数为 0。
  - `git diff --cached --check` 通过。
  - 提交时 lefthook 的 commitlint 通过；因为没有代码改动，Biome 与 Lingui 提取被跳过。
  - 对报告做了密钥与账户标识的文本检索，结果为空。
- 审计结束时 `origin/main` 已前进到 `871a9911`（合入 PR #29 与 #34）。用 `git diff` 核对过，报告引用的文件都没有变化。
- **证据边界**：结论来自读代码、读依赖源码、只读的 `node -e` 计算和官方文档。没有运行测试、构建或浏览器，也没有在真实钱包、真机或线上 AWS 上复现。性能数字是桌面上的只读微基准。报告不能作为任何问题已修复或已发布的证据。
- 本记录在审计完成后补写，补写时间同为 2026-11-29。

## 后续与替代关系

- Batch 1 的修复按报告第 4 节进行，每项单独开分支、单独提交，验证结果记在各自的修复记录里。
- Batch 2 中涉及 AWS 的 P2-02、WebSocket 连接上限，以及持仓守卫的抽取口径，都要运营方决定。
- Batch 3 是对未覆盖区域的第二轮只读审计，范围见报告第 5.2 节。
- 不替代任何记录。2026-11-12 全局审查中已修复的条目，本次在现行代码上复核为已修复，见报告第 3.3 节。

## 2026-12-16 补记：以公开版并入

上面各节写于 2026-11-29，除元数据外保持原样；这里记之后发生的事。

- **原来的决定**：运营方 2026-11-29 决定报告留在审计分支，所以它一直只在本地分支 `claude/deep-audit-2026-11-29`，没有推送。2026-12-16 清点本地分支时，协调会话先建议整理成 PR，推送前读全文才发现两点没有事先说明：这个旧决定，以及仓库是公开的、P2-02 写着触发步骤而 AWS 侧没有处置记录。说明之后，运营方选择「删步骤后开 PR」。
- **并入方式**：从 `origin/main` `c80de314` 新开分支 `docs/deep-audit-report-public`，以新提交加入，没有合并旧分支。旧分支的 `9a637f84` 与 `9740a3cb` 含有原文，合并会把原文带进公开历史，**以后也不要推送或合并这个分支**。因为 `9a637f84` 在远端解析不到，元数据的 `commits` 改为空。
- **删改的 5 处**，原位都标了「〔公开版删去〕」：
  - P2-02 的触发复现路径，以及复核说明里讲另一条路径做法的一句。机制本身早已写在 ADR 0007 的 2026-11-29 更正里，予以保留。
  - P2-03 的触发复现路径。单个 /64 的绕过已由 PR #37 修复；报告写明多个网段的情形仍要靠 WAF 和告警，所以步骤一并删去。
  - 第 3.2 节两条没有验证的线索（边缘请求头、图表 iframe 如何渲染外部文本）。在 `main` 的文档里按关键词没有查到它们，也没有查到后续结论。这两条不是触发步骤，由协调会话判断后删去，并告知运营方。
- **保留的安全相关内容**：IPdata 密钥是否轮换、IAM 策略、`/api/*` 的 WAF、配对链接进入浏览器历史，这些待决项在 `main` 的其他记录或文档里已经公开。
- **报告没有更新**：除顶部说明和上面 5 处外，正文与原文逐行相同，没有按现行代码重新核对。早于这次并入的记录写着报告「未并入 `main`」「只在本地分支」，是当时的事实，没有改写。
- **没有核实的**：没有访问 AWS。发布目标在 2026-11-30 换到新的 AWS 账号（ADR 0061），仓库里也没有之后处置 P2-02 的记录。
