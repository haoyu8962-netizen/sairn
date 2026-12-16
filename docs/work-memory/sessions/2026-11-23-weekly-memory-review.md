<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-11-23-weekly-memory-review",
  "date": "2026-11-23",
  "title": "周整理：迁仓后接续工作记忆、p42 与后续修复、自动任务指向更正",
  "kind": "task",
  "status": "recorded",
  "topics": ["work-memory", "docs-governance", "pr-review", "static-hosting", "market-recovery"],
  "summary": "旧任务仍指向已暂停账号的 gatu 仓库；已按迁仓证据把原每周任务改为维护 sairn，保留禁止自动推送、合并、部署和主分支提交的限制。核对 p42 版本标记及新仓库 #9/#10/#11/#12 的实际 head 与检查结果，补正四份旧摘要的阶段和测试结论。当前主克隆在 main，本次五份记忆文件留待提交；真实钱包、真机和综合修复后的发布验收仍无新增证据。",
  "thread": {"id": "01a08f6b-26ae-7642-a9a5-a074d906c899", "title": "启动3006端口开发服务器"},
  "baseCommit": "ba78481aaff9ea2f4dc706feb1783b078445b91f",
  "commits": ["ebb8dbe9", "2b6ff807", "fbc72929", "75b18fc0", "00d369f3", "79b268ea", "ba78481a", "f0f789bc", "a7e470bc"],
  "sources": [
    {"path": "docs/work-memory/README.md"},
    {"path": "docs/work-memory/legacy-commits.txt"},
    {"path": "docs/work-memory/sessions/2026-11-12-ios-resume-websocket-recovery.md"},
    {"path": "docs/work-memory/sessions/2026-11-12-global-defect-review.md"},
    {"path": "docs/work-memory/sessions/2026-11-12-first-wave-fix-integration.md"},
    {"path": "docs/work-memory/sessions/2026-11-12-second-wave-fixes.md"},
    {"path": "docs/work-memory/sessions/2026-11-13-repository-move-and-chart-library.md"},
    {"path": "docs/work-memory/sessions/2026-11-13-third-wave-fixes.md"},
    {"path": "docs/work-memory/sessions/2026-11-14-orchestration-handover.md"},
    {"path": "docs/work-memory/sessions/2026-11-15-cloudfront-release-p42.md"},
    {"path": "docs/work-memory/sessions/2026-11-17-mobile-presentation-contract-registry.md"},
    {"path": "docs/work-memory/sessions/2026-11-17-mobile-presentation-pending-fixes.md"},
    {"path": "docs/work-memory/sessions/2026-11-17-wallet-session-resolving-presentation.md"},
    {"path": "docs/work-memory/sessions/2026-11-19-codex-review-claude-fixes.md"},
    {"path": "docs/adr/0055-single-main-branch-and-release-tags.md"},
    {"path": "docs/adr/0056-no-external-requests-from-automation.md"},
    {"url": "https://github.com/haoyu8962-netizen/sairn/pull/12"},
    {"url": "https://app.sairn.ai/build-meta.json"},
    {"url": "https://testnet.sairn.ai/build-meta.json"}
  ],
  "supersedes": []
}
-->
# 周整理：迁仓后接续工作记忆

## 背景与范围

本次为 11 月 23 日自动维护，接续可核对的 11 月 9 日整理。旧克隆保留提交 `1cd40360`；没有找到 11 月 16 日完成整理的记录，不补造一次成功运行。11 月 12 日以后各任务的原始会话标识多为未取得，仍保留 `thread: null`，不把本次会话标识写给来源任务。

起始旧工作树为 `codex/work-memory-2026-11-09@1cd40360`，干净。先按原任务检查 `zora4523-bot/gatu-app`：SSH fetch 明确返回账号已暂停；PR 查询无法解析仓库，旧定时工作流查询返回 404。空的 PR 搜索结果不能解释成没有新增开发。

顺着本项目旧克隆的 `0992030c` 启动入口发现 `~/我的项目/sairn`，再读迁仓记录、交接和当前手册，确认是同一项目。仅核对该关联克隆与项目记录，没有扫描其他项目或导出其他任务的会话。旧克隆的远端跟踪引用没有刷新成功，不能代表 11 月 23 日远端状态。

## 结论与依据

### 迁仓与自动任务

来源记录说明：11 月 13 日迁到 `haoyu8962-netizen/sairn`，移除图表库和历史敏感文件后重写 Git 历史；新仓库只有 main，图表库独立存放。旧仓库 PR 编号不能套用到新仓库。提交对照由 `legacy-commits.txt` 管理，例如旧 `61505614` 对应新 `9ac903f4`，旧 p41 `766a8566` 对应新 `875bd2c4`。本次没有改写映射表，也没有搬运旧历史对象。

已通过应用的自动化工具更新原任务 `gatu`，名称改为「整理 Sairn 工作记忆」，目标目录改为新克隆、GitHub 查询目标改为新仓库。原每周一 09:00 时间安排和会话不变，仍禁止自动推送、开自动合并、合并、部署、向主分支提交或移动主分支指针。新增迁仓检索说明和 ADR 0056 约束；没有创建第二个定时任务。

ADR 0056 已取消每日行情检查，CI 测试不访问第三方交易接口。不能继续把旧工作流不存在视为待恢复的故障。本次未抓取交易所行情，未恢复定时工作流。

### 已交付与已合入的范围

| 范围 | 可核对的证据 | 本次的验证边界 |
| --- | --- | --- |
| p41 恢复路径 | 旧克隆 `be6db234` 经 #157/#158，旧 p41 树与 `810a45db` 相同；来源发布记录有主网 15/15、测试网 16/16、CSP 33 步、2 跳过、0 违规 | 来源报告，不是本次重跑；原手机现象未复现、真机未验收 |
| 三波审查修复与 p42 | 新仓库 [p42 记录](2026-11-15-cloudfront-release-p42.md)报告三波修复随 `ebb8dbe9` 发布；来源 verify 15/15、16/16，CSP 33 步、2 跳过、0 违规 | 11 月 23 日 01:05:22 UTC 两网 HTTPS 版本端点均返回 `cloudfront-2026-11-15-p42`、`ebb8dbe911637eff3f5ddb4eca6e798aa070310f`，构建时间 `2026-11-15T11:18:09.740Z`。本次只验证版本元数据，没有比较壳或重做功能验收 |
| 移动端被动展示及会话解析 | 新 #9 契约登记、#10 过期数据提示与空结论、#11 会话解析，分别合入 `75b18fc0`、`00d369f3`、`79b268ea` | 本次核对实际 PR head 和检查汇总；不等于真机验收 |
| 11 月 19 日综合修复 | [总记录](2026-11-19-codex-review-claude-fixes.md)汇总 23 条修复分支、29 个非合并提交，后有三轮终审与修复。新 #12 合入 `ba78481a` | 源报告终审 8.4 / 8.9 / 9.5；本次只核对记录与 GitHub，没有重新做审查、应用测试或部署 |
| 官网快照 | 新克隆缓存的 `origin/main@f0f789bc` 包含 #16 合并对象，父分支 `a7e470bc` 的快照为 `2026-11-20T13:50:05.998Z` | 主检出 `ba78481a` 仍是 11 月 13 日快照；本次没有切换或快进 main。#16 首次实时查询失败，01:37:09 UTC 重查成功：已合并、5 SUCCESS；未部署官网或请求交易所数据 |

p42 之后的 #9/#10/#11/#12 不在 `ebb8dbe9` 中，因此不能说它们已随 p42 发布。线上元数据只是有限的版本证据，不证明所有静态资源与服务端完全一致。

### 阶段与失败结论的补正

本次更新四份旧记录的检索摘要并追加补记，保留原正文和来源标识：

- iOS 恢复记录的「未推送、未发布」是初始阶段；后续已经 p41 交付。初版用任意帧结束探测、未给连接池心跳探测的做法，随后已被只认 pong 和连接池探测替代，以当前 ADR 0050 为准。
- 第一、第二波在旧仓库分别经 #160、#161 合入 dev，迁仓后又随 p42 交付；不能因为来源记录结尾停在本地阶段就判断仍未提交。
- **第二波摘要的「全量单测通过」不成立。** 正文记载最后一次全量 10,404 项通过、1 项失败，相关文件单独重跑 35 项通过；之后没有再跑全量。来源归因为负载超时，本次没有复现，不把归因当成失败消失的证据。
- 原全局审查的六项 P1 与十四项 P2 是发现时的清单，不是当前开放数量。第三波已经改为 CI 全量并增加诊断；11 月 17 日、19 日又有后续修复，不能复用旧清单断言全部未修。

### GitHub 查询范围

新仓库查询显式指定 `haoyu8962-netizen/sairn`，于 **2026-11-23 01:34:15–01:34:23 UTC** 发起。下面是查询时对相应 head 的汇总，不追溯为全流程始终成功。无检查项不等于通过。

| PR | 实际 head | 状态 | 检查汇总 |
| --- | --- | --- | --- |
| #7 发布记录 | `2b6ff807459d11be31e913f471d8e058634278f9` | 已合并 | 无检查项 |
| #9 | `6c45e83a8d59b2929c0deafe19f66da9313103cd` | 已合并 | 7 SUCCESS |
| #10 | `f86f7896704ad0088abb27ef04a74ccdacc783f5` | 已合并 | 7 SUCCESS |
| #11 | `6aee8aef8f047042b56f7bf987a5875f836c2180` | 已合并 | 7 SUCCESS |
| #12 | `8e0068b8e25ca0cd676f8d265a8bf7e941d62b36` | 已合并 | 8 SUCCESS |

新 #16 于 **01:37:09 UTC** 重查成功，实际 head `a7e470bc31ef3aa78a46152aeec4602a2c34509f`，已于 11 月 20 日合并，5 SUCCESS。首次查询失败仍保留。两次结果分别保存，不用旧 run 的结果填补新 head 的空缺。

于 **01:37:04 UTC** 核对开放 PR：#13（dashboard 框架，`826d75af4c2bb2f3b1f81cdb578cab2c6ffeaca8`）、#14（TWAP 子页签，`0cd3f7379bc92530340279045f4dcfda2b7b82f2`）、#15（UI 规范修复，`dbe65bceb5b799a15ce0fbff469597f5a14e7d1d`），均以 main 为目标，尚未合并。本次只查其列表和 head，没有核验其 CI 或实现，不为它们声明验证通过，也没有替它们推送或合并。

## 验证与限制

本次仅修改记忆文件与原自动任务配置，没有业务代码、签名、资金、GitHub 设置或部署动作。新克隆检查前是干净的 `main@ba78481a`；按本次自动任务的明确限制，不在 main 自动提交，也不移动它的指针。

应用工具曾成功建立旧仓库的隔离工作树，但发现迁仓后未在其写入记忆文件。随后请求新仓库的工作树未返回结果，结束等待后在附件和 Git 工作树列表均未看到新工作树；没有重复发起同一请求或把它报告成成功。整理结果留在新克隆待提交，未暂存。

在 `ba78481a` 加本次记忆改动的工作区上，`pnpm memory:index`、`pnpm memory:check`、`pnpm memory:test`、`git diff --check` 均通过；记忆测试 12/12 通过、0 失败、0 跳过。另核对原正文与来源标识未改变、相对链接存在、索引未被 Git 跟踪、校验期间 HEAD 和任务文件内容哈希稳定。只运行文档相关验证，没有运行应用测试、构建、真实钱包或真机检查。

本地证据分两处：

- 原会话的初始目录属于旧克隆，因此允许事件快照仍归档在旧克隆 `.worklog/2026-11-23/01a08f6b-26ae-7642-a9a5-a074d906c899/snapshot-KWJ7Gc/`，未找到相同源边界才创建。边界 233365420 字节、16507 行，导出 2551 个允许事件，末事件 `2026-11-23T01:06:03.253Z`，SHA-256 `e49386976c893940291c3a381c3a1f2eb8859826f7cc23cb749eec64d4eb204b`。本次核对了字段白名单和哈希，没有导出推理、参数、原始输出或其他任务。
- 新克隆同日同任务下的 `weekly-review/` 仅保存审查后的 Git、GitHub 和版本查询证据、自动任务更新核对及记忆检查结果。复用前面的快照，不为迁仓再复制同一份对话。来源任务的测试与发布原始日志没有批量复制，本次只使用其仓库摘要。

## 后续与替代关系

1. 五份记忆文件在新克隆留待提交；后续交互任务或有可用独立工作树的维护任务可核对后提交。禁止本次自动运行把它们直接提交到 main 或合并任何 PR。
2. 最新综合修复的源报告留下三项存款结果通知问题：从弹窗确认结果后原通知未消失、回滚时重复失败反馈、关闭旧结果屏可能清掉另一笔新完成存款的跟踪。它们仍需单独业务任务复核，不在记忆任务顺手修复。
3. 真机、真实钱包、跨标签页、真实 RPC 回包、回滚演练及发布配置的包体余量仍需按具体提交验收。不能把 CI 汇总或审查评分替代这些验证。
4. 11 月 14 日交接中「旧克隆没有尚未迁移工作」不能扩展成删除旧克隆的授权：旧克隆仍保存 11 月 9 日记忆提交和本地证据。未逐一证明已迁移前保留；本次没有清理旧记录或私有历史仓库。
5. 本记录局部更新迁仓、交付阶段与验证结论，不整体废弃来源记录，也不恢复任何历史提交、推送、合并或发布授权。
