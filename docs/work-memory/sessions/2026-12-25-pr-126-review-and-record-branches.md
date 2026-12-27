<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-25-pr-126-review-and-record-branches",
  "date": "2026-12-25",
  "title": "评审 PR #126 并收拢未入库的发布记录",
  "kind": "task",
  "status": "recorded",
  "topics": ["docs-governance", "static-hosting"],
  "summary": "PR #126 没有发现阻止合并的问题，但两个会改 AWS 的新脚本不在执行前确认名单里；p46、p47、p48 发布记录、图表卸载审查和必选检查说明从五个本机分支合到一处",
  "thread": null,
  "baseCommit": "9e6d7d45b263c9954d364feba86561c3d1c97406",
  "commits": ["a335bef16", "5d5ca840c", "ef676f40e", "6ea42ed2e", "5ee6eb8b7", "d63be06b6", "51f16dd0f"],
  "sources": [
    { "path": ".claude/settings.json" },
    { "path": "docs/work-memory/sessions/2026-12-18-cloudfront-release-p46.md" },
    { "path": "docs/work-memory/sessions/2026-12-19-cloudfront-release-p47.md" },
    { "path": "docs/work-memory/sessions/2026-12-20-cloudfront-release-p48.md" },
    { "url": "https://github.com/haoyu8962-netizen/sairn/pull/126" }
  ],
  "supersedes": []
}
-->
# 评审 PR #126 并收拢未入库的发布记录

## 背景与范围

运营方要求查看近期改动、评审并验收，整理项目的 PR 仓库。基线 `origin/main` 是 `9e6d7d45b`，当时唯一打开的 PR 是 #126（`a335bef16`）。评审之后，运营方在 2026-12-25 先后点名同意两件事：用合并提交合并 PR #126（`5d5ca840c`，合并后的文件树与验过的 `a335bef16` 相同），以及推送本分支并开 PR。没有部署，没有改 GitHub 或 AWS 设置，没有删除本机的分支或工作树。

## 结论与依据

- PR #126：读了远程 MCP 入口、`@sairn/agent` 的数据读取与缓存、限速与告警两组部署脚本，没有发现阻止合并的问题。
- 缺口：`.claude/settings.json` 的 `ask` 名单只覆盖 `deploy/cloudfront/deploy.mjs` 与 `deploy/remote-mcp/operate.mjs` 的 `--execute`。PR #126 新增的 `deploy/remote-mcp/rate-limit.mjs` 与 `deploy/alerts/operate.mjs` 也用 `--execute` 改 AWS，却不在名单里，所以代理运行它们时不会触发这份名单的确认弹窗。规则禁止代理改这个文件，要由运营方补两行；补上之前不要让代理在线上执行这两个脚本。
- p46、p47、p48 的发布记录、TradingView 卸载审查和必选检查说明原来只在五个本机分支上，`main` 的手册因此仍写着没有必选检查。这里用合并提交收拢，保留原提交号。`CHANGELOG.md` 与 `docs/adr/README.md` 有冲突：ADR 0065、0068 与更新日志的 AI 交易条目取 p46 上线后的状态，ADR 0069 与官网条目取较新的一侧。合入 PR #126 之后的 `main` 时，`docs/adr/README.md` 再冲突一次：保留上面的状态，加上 0071、0072 两行，并把这两份 ADR 的状态改为已合入 `main`、未部署。2026-12-26 又合入 PR #129、#131 之后的 `main`（`ab2cdcebb`）：更新日志、ADR 0065 与 0072 的内容取 `main` 的新版本，ADR 0065 的发布记录改为直接链接，索引加入 0066 与 0070，0069 保留已实施的状态；脚本和代码与 `main` 相同。

## 验证与限制

PR #126 在 `a335bef16` 上的结果：

- GitHub 8 项检查全部通过。
- 本机：`@sairn/agent` 252 项、`@sairn/hl-core` 91 项、`@sairn/remote-mcp` 336 项、`test:cloudfront` 255 项、官网 667 项、终端的资金、签名与告警相关 18 个文件 522 项，全部通过。需要监听本机端口的套件在沙箱里因 `listen EPERM` 失败，改在沙箱外运行后通过。
- 一次性探针 4 项通过（已删除，未入库）：自有数据源失败时不改走官方地址，也不泄露地址与令牌；50 个并发请求共用一次读取，发起者中途结束后由其余请求重新读取。

没有做：本机全量终端测试（以 CI 为准）、浏览器目视检查、真机、任何线上或 AWS 操作、付费数据源、真实 Telegram 消息、线上压测。

## 后续与替代关系

- 运营方在 `ask` 名单补上两个脚本。
- 五个记录分支入库后才可以删除，删除前由运营方确认。
