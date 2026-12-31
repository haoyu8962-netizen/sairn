<!-- work-memory
{
  "schemaVersion": 1,
  "id": "2026-12-31-personal-client-integration",
  "date": "2026-12-31",
  "title": "个人账户客户端集成和发布前核对",
  "kind": "task",
  "status": "recorded",
  "topics": ["ai-trading", "pr-review", "static-hosting"],
  "summary": "个人客户端分支同步 #151 后复测。记录推送前的版本、发布基线与独立 Mac 打包核对，未把本地检查计为客户端真人验收。",
  "thread": null,
  "baseCommit": "8522f9499741345a516d00ed6e97d95f731c6027",
  "commits": [
    "c0806e23240a4f5aaa9ae9de4b331a39645a943c"
  ],
  "sources": [
    {"path":"docs/agent-handbook.md"},
    {"path":"docs/agents/acceptance.md"},
    {"path":"docs/work-memory/sessions/2026-12-31-personal-client-connect.md"},
    {"path":"docs/work-memory/sessions/2026-12-27-cloudfront-release-p51.md"},
    {"path":"deploy/cloudfront/README.md"}
  ],
  "supersedes": []
}
-->
# 个人账户客户端集成和发布前核对

## 背景与范围

运营方要求推送、开 PR，检查通过后手动合入并发布终端，随后指导真人验收。本记录只覆盖合入前的工作。未导出原始对话。范围为 Sairn 终端和本机个人执行器源码，官网、独立远程 MCP 部署和云权限不在本次范围内。

## 结论与依据

- [功能检查记录](2026-12-31-personal-client-connect.md)对应的分支头为 `1156c6765`。因主线合入 #151，先在 `c0806e232` 合入 `origin/main` 的 19 个新提交。对照前后版本，个人执行器整包源码、网页连接页、相关配置、页面单测和锁文件都没变。14 种语言的目录各新增 3 行交易表单来源引用。
- 线上基线为 [p51](2026-12-27-cloudfront-release-p51.md)。在两网分别核对 `/agents`、`/api-wallet` 的壳和 `build-meta.json`，均与保留的 p51 产物逐字节一致。旧 Lambda 包自包含，线上代码摘要与其一致。这只证明有匹配的回滚材料，未实际演练回滚。

## 验证与限制

- Node.js 22.15.0、pnpm 10.21.0，`CHECK_JOBS=1 CHECK_REQUIRE_CHART_LIBRARY=1 npm_config_workspace_concurrency=1 bash scripts/check.sh` 在 `c0806e232` 运行 250 秒，全部执行项通过。含执行器、公开工具、协议、远程 MCP、所有终端契约和其余 49 个关联测试文件。没有单列的分支验收测试，脚本跳过该步。
- 在仓库外的新工作树按冻结锁文件安装，图表库 1,163 个文件通过清单核对。切到 Node.js 24.15.0 执行 `pnpm --filter @sairn/auto bundle:personal`，产物与 [此前验证的 Mac 测试包](2026-12-31-personal-client-connect.md) 逐字节一致，`shasum` 和 `unzip -tq` 均通过。没有发布可下载的二进制版本或进行 Apple 签名公证。
- 另按 `AGENTS.md` 的 AI 专项清单用 Vitest 复测 11 个文件，471 项全部通过。Playwright 的 `agent-draft-hint` 16 项与 `forced-order-review` 9 项全部通过，输入为隔离的 Chromium 夹具。同步后未在本机重跑整个终端 Vitest，完整套件留给 PR 的两个 CI 分片。
- 使用 `c0806e232` 和模拟 CI 发布号，在没有本地环境文件的工作树构建。移动配对、AI 草稿、本机执行器引导全开时共 3,734,082 gzip 字节，总余量 109,568 字节，最小单项余量 303 字节。首次额外运行图表产物核对时漏了参数，报 `Usage: node deploy/verify-chart-build.mjs <source-public-root> <output-public-root> <manifest-path>`。按 `.github/workflows/production-build.yml` 补齐三个路径，同一产物通过检查。
- 三个开关全关的构建为 3,727,510 gzip 字节，总余量 116,140 字节，最小单项余量 301 字节。两个开关组合的静态导入环检查、构建预算、图表产物检查和 `perf:startup` 都通过。这里验证的是 PR 候选版本。发布构建还要带正式身份再量一次。

## 后续与替代关系

合入后须以实际发布提交、正式构建身份和已确认的开关另行预检。线上状态和验收以实际发布记录与[客户端验收清单](../../agents/acceptance.md)为准。本次无个人账户登录、钱包授权、签名或实盘交易，未替代此前记录。
