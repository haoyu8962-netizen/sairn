<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-31-agents-docs-source-of-truth",
  "date": "2026-12-31",
  "title": "AI 交易文档改以仓库 docs/agents 为准",
  "kind": "task",
  "status": "recorded",
  "topics": ["ai-trading", "work-memory"],
  "summary": "把仓库外 6,430 行的 AI 交易开发文档拆开：现行内容写成 docs/agents 五页，旧文归档在本机，新增路径、ADR 与线上版本检查。只改文档和检查脚本，没有改产品代码。",
  "thread": null,
  "baseCommit": "39a22d1c7",
  "commits": [],
  "sources": [
    { "path": "docs/agents/README.md" },
    { "path": "docs/work-memory/sessions/2026-12-27-cloudfront-release-p51.md" },
    { "path": "docs/work-memory/sessions/2026-12-18-cloudfront-release-p46.md" },
    { "path": "docs/work-memory/sessions/2026-12-27-personal-sol-mainnet-acceptance.md" },
    { "path": "packages/sairn-auto/src/network-gate.ts" },
    { "url": "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/exchange-endpoint" }
  ],
  "supersedes": []
}
-->
# AI 交易文档改以仓库 docs/agents 为准

## 背景与范围

AI 交易的规划、决定、评审和流水一直写在仓库外的一份文档里，到 2026-12-31 有 6,430 行。现行内容和已经作废的方案混在一起，靠补「更正」维持，Agent 读一遍很贵，也容易照旧方案做。运营方批准的拆法：现行内容进仓库，内部资料和历史留在本机。

本仓库是公开的，所以安全威胁模型、成本和内部运维没有进来。

## 结论与依据

- 新增 `docs/agents/` 五页：现状、决定、自动交易、协议事实、验收。已有正本的内容（ADR、各包 README）只放链接，不重抄。
- 旧文按章节原样归档在运营方本机的 oink 站，章节号没有变。代码注释里的 `plan §x` 指它，对照表在 `docs/agents/README.md`。
- 决定分三类：已批准、待定、作废。设计者的建议没有写成批准。
- 协议事实逐条标依据。2026-12-31 重新打开过的官方页面：nonce 与 API wallet、限频、交易接口（过期、下单、撤单、定时撤单、批准）、止盈止损、账户模式、builder 费。旧文有一条已经不对：官方现在写的是带 `f: true` 的撤单优先，没有「只适用于标准账户」的限制。
- 检查放进 `pnpm memory:check` 和 `pnpm memory:test`，因为 `scripts/check.sh` 已经运行它们，而 `check.sh` 按规则不能改。

没有采用的做法：整份搬进仓库（仓库公开，旧文有内部信息）；继续单页加目录（作废内容仍会被读到）；让 oink 直接挂载工作树（工作树会被删除）。

## 验证与限制

- 旧文拆开后反向拼回，与原文逐字节一致。脚本在运营方本机，不在仓库里。
- 检查脚本有正反用例，见 `scripts/agents-docs.test.mjs`。
- 线上版本来自 2026-12-31 读取的 `build-meta.json` 和 p51 发布记录。
- 没有重做任何测试网或主网实测，标「测试网」的事实沿用 2026-12-23 和 2026-12-24 的记录。
- 检查只看引用是否存在，不判断内容对不对。

## 后续与替代关系

- `fix/agents-audit-gaps`（`f32e39f1f`）没有合入，要由运营方决定去留。
- 以后发布终端，发布记录和 `docs/agents/README.md` 的线上版本要在同一个 PR 里更新，否则 `pnpm memory:check` 失败。
- 没有替代更早的任务记录；它们仍是当时的证据。
